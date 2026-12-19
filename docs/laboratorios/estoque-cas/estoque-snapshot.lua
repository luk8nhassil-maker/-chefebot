-- Read-only, four named keys. Prefix keeps raw JSON strings out of automatic JSON decoding.
if #KEYS ~= 4 or #ARGV ~= 0 then return redis.error_reply('estoque contrato snapshot invalido') end
local seen, out = {}, {}
for i,key in ipairs(KEYS) do
  if key == '' or seen[key] then return redis.error_reply('estoque chaves snapshot invalidas') end
  seen[key]=true
  local value=redis.call('GET',key)
  out[i]=value==false and '0' or ('1:'..value)
end
return out
