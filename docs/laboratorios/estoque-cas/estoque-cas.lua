-- KEYS: legacy list, legacy review metadata, structured stock, revision.
-- ARGV: expected tagged raw strings x4; new revision; write flag + new JSON x3.
if #KEYS ~= 4 or #ARGV ~= 11 then return redis.error_reply('estoque contrato CAS invalido') end
local function valido(i,v)
  if i==4 then return #v==32 and string.match(v,'^[0-9a-f]+$')~=nil end
  local ok,decoded=pcall(cjson.decode,v)
  return string.match(v,'^%s*(.)')==(i==1 and '[' or '{') and ok and type(decoded)=='table'
end
local seen={}
for i,key in ipairs(KEYS) do
  if key=='' or seen[key] then return redis.error_reply('estoque chaves CAS invalidas') end
  seen[key]=true
  local expected=ARGV[i]
  if expected~='0' and string.sub(expected,1,2)~='1:' then
    return redis.error_reply('estoque expectativa CAS invalida')
  end
  local atual=redis.call('GET',key)
  if atual~=false and not valido(i,atual) then return redis.error_reply('estoque origem CAS invalida') end
  local tagged=atual==false and '0' or ('1:'..atual)
  if tagged~=expected then return 0 end
end
local rev=ARGV[5]
if not valido(4,rev) or ARGV[4]==('1:'..rev) then return redis.error_reply('estoque revisao CAS invalida') end
local out={}
for i=1,3 do
  local flag,val=ARGV[4+2*i],ARGV[5+2*i]
  if (flag~='0' and flag~='1') or (flag=='0' and val~='') then
    return redis.error_reply('estoque escrita CAS invalida')
  end
  if flag=='1' then
    if not valido(i,val) then return redis.error_reply('estoque escrita JSON invalida') end
    table.insert(out,KEYS[i]); table.insert(out,val)
  end
end
if #out==0 then return 2 end
table.insert(out,KEYS[4]); table.insert(out,rev)
redis.call('MSET',unpack(out))
return 1
