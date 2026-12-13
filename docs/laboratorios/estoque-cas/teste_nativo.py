"""Testa as primitivas em Lua 5.4 com cjson/Redis simulados. Nunca conecta ao Redis."""
import ctypes as C
import json
from pathlib import Path
P=C.c_void_p
lib=C.CDLL("liblua5.4.so.0")
lib.luaL_newstate.restype=P
for func,args in {
 "luaL_openlibs":[P],"luaL_loadstring":[P,C.c_char_p],"lua_pcallk":[P,C.c_int,C.c_int,C.c_int,C.c_int64,P],
 "lua_pushboolean":[P,C.c_int],"lua_createtable":[P,C.c_int,C.c_int],
 "lua_tolstring":[P,C.c_int,P],"lua_setglobal":[P,C.c_char_p],"lua_close":[P],
}.items():
 getattr(lib,func).argtypes=args
lib.lua_tolstring.restype=C.c_char_p
CB=C.CFUNCTYPE(C.c_int,P)
lib.lua_pushcclosure.argtypes=[P,CB,C.c_int]

@CB
def decoder(L):
  try:
    value=json.loads(lib.lua_tolstring(L,1,None),parse_constant=lambda v: (_ for _ in ()).throw(ValueError(v)))
    valid=type(value) in (list,dict)
  except (TypeError,ValueError):
    valid=False
  lib.lua_pushboolean(L,int(valid))
  return 1

code=r"""
local data,types={},{}
local writes=0
unpack=table.unpack
redis={error_reply=function(message)return {err=message} end}
function redis.call(op, ...)
 local args={...}
 if op=='GET' then
  if types[args[1]]=='list' then error('WRONGTYPE') end
  if data[args[1]]==nil then return false end
  return data[args[1]]
 elseif op=='MSET' then
  if #args%2~=0 then error('odd MSET') end
  writes=writes+1
  for i=1,#args,2 do data[args[i]]=args[i+1] end
  return 'OK'
 end
 error('unknown redis op '..op)
end
cjson={decode=function(v) if not parse_shape(v) then error('invalid JSON') end;return {} end}
local keys={'fake:names','fake:meta','fake:items','fake:rev'}
local a='aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
local b='bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'
local c='cccccccccccccccccccccccccccccccc'
local function run(script,k,args) KEYS=k;ARGV=args;return assert(load(script))() end
local cas=[==[CAS]==]
local ss=[==[SNAP]==]
local function snap()return run(ss,keys,{}) end
local function apply(s,rev,updates,ks)
 local args={s[1],s[2],s[3],s[4],rev}
 for i=1,3 do
  table.insert(args,updates[i] and '1' or '0')
  table.insert(args,updates[i] or '')
 end
 return run(cas,ks or keys,args)
end
local n=0
local function ok(x,tag) assert(x,tag);n=n+1 end
local function err(x)return type(x)=='table' and type(x.err)=='string' end
local empty=snap()
ok(table.concat(empty,' ' )=='0 0 0 0' and writes==0,'snapshot inicial não grava')
local s0=snap()
ok(apply(s0,a,{'["produto"]','{}','{"x":true}'})==1 and writes==1 and data[keys[4]]==a,'MSET inicial único')
ok(snap()[1]=='1:["produto"]' and snap()[3]=='1:{"x":true}','snapshot preserva bytes')
ok(apply(s0,b,{'[]'})==0 and writes==1,'perdeu corrida a partir de ausente')
local s1=snap()
ok(apply(s1,b,{[3]='{"x":true,"y":true}'})==1 and writes==2 and data[keys[1]]=='["produto"]','só muda chave declarada')
local s2=snap()
ok(apply(s2,c,{[3]='{"x":true}'})==1 and writes==3,'restaura mesmos bytes para cenário ABA')
ok(apply(s1,b,{[3]='{}'})==0 and writes==3,'ABA recusado pelo token')
local s3=snap()
data[keys[2]]='{"legacy":true}'
ok(apply(s3,b,{'[]'})==0 and data[keys[2]]=='{"legacy":true}' and writes==3,'gravador legado detectado por bytes')
local good=snap()
ok(apply(good,b,{})==2 and writes==3 and data[keys[4]]==c,'sem alteração não renova token')
ok(err(apply(good,c,{'[]'})) and writes==3,'reuso de revisão rejeitado')
ok(err(apply(good,'x',{'[]'})) and writes==3,'rev inválida rejeitada')
ok(err(apply(good,b,{'[]','{}','{bad}'})) and writes==3 and data[keys[1]]=='["produto"]','terceira chave inválida não grava as duas primeiras')
ok(err(apply(good,b,{[2]='[]'})) and writes==3,'array não substitui objeto')
ok(err(apply(good,b,{'[]'},{keys[1],keys[1],keys[3],keys[4]})) and writes==3,'chave duplicada')
ok(err(run(ss,{keys[1],keys[1],keys[3],keys[4]},{})) and writes==3,'não aceita snapshot com chaves duplicadas')
data[keys[3]]='null'
ok(snap()[3]=='1:null' and err(apply(snap(),b,{[3]='{}'})) and writes==3,'JSON null não se confunde com ausente')
data[keys[3]]='{}'; types[keys[3]]='list'
local safe=pcall(function()apply(good,b,{[3]='{}'})end)
ok(not safe and writes==3,'tipo Redis incorreto falha antes de escrita')
print(n..' cenários aprovados em Lua nativo com armazenamento simulado')
""".replace("CAS",Path("estoque-cas.lua").read_text()).replace("SNAP",Path("estoque-snapshot.lua").read_text())

L=lib.luaL_newstate()
try:
  lib.luaL_openlibs(L)
  lib.lua_pushcclosure(L,decoder,0)
  lib.lua_setglobal(L,b"parse_shape")
  if lib.luaL_loadstring(L,code.encode()) or lib.lua_pcallk(L,0,0,0,0,None):
    raise RuntimeError(lib.lua_tolstring(L,-1,None))
finally:
  lib.lua_close(L)
