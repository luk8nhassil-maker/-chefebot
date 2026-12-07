// A fonte atual é um único JSON, não uma LIST. O script somente lê: devolve
// até 30 mensagens e evita transferir todo o histórico do Redis a cada poll.
// Quando a versão é idêntica, nem decodifica o array. A escrita original,
// o TTL do fallback e o conteúdo do histórico permanecem intocados.
export const LER_HISTORICO_LUA = `
local completa = redis.call('GET', KEYS[1])
local curta = not completa and redis.call('GET', KEYS[2]) or false
local raw = completa or curta or '[]'
local origem = completa and 'full:' or (curta and 'short:' or 'null:')
local versao = redis.sha1hex(origem .. raw)
local antes = tonumber(ARGV[1])
local ancora = ARGV[2]
local conhecido = ARGV[3]
local limite = tonumber(ARGV[4])
if not antes and conhecido == versao then
  return cjson.encode({versao = versao, inalterado = true})
end
local todas = cjson.decode(raw)
if type(todas) ~= 'table' then return redis.error_reply('historico_invalido') end

-- O cursor verifica o prefixo. Mensagens novas no final não mudam páginas
-- antigas nem causam duplicatas na virada. Se o teto rotativo descartou uma
-- parte desse prefixo ou houve reordenação, o cursor expira explicitamente.
local function resumoPrefixo(posicao)
  local fatia = {}
  for i = 1, posicao do
    local msg = todas[i]
    if type(msg) == 'table' then
      fatia[i] = redis.sha1hex(cjson.encode({msg.autor or '', msg.texto or '', msg.ts or cjson.null}))
    else
      fatia[i] = redis.sha1hex(cjson.encode(msg))
    end
  end
  return redis.sha1hex(origem .. table.concat(fatia, ':'))
end

local fim = #todas
if antes then
  if antes > fim or resumoPrefixo(antes) ~= ancora then
    return cjson.encode({expirado = true})
  end
  fim = antes - 1
end
local inicio = math.max(1, fim - limite + 1)
local mensagens = {}
for i = inicio, fim do
  local msg = todas[i]
  if type(msg) == 'table' and type(msg.texto) == 'string' and
      (msg.autor == 'bot' or msg.autor == 'atendente' or msg.autor == 'cliente') then
    mensagens[#mensagens + 1] = {
      autor = msg.autor, texto = msg.texto,
      ts = type(msg.ts) == 'number' and msg.ts or nil
    }
  end
end
local proximo = inicio > 1 and tostring(inicio) .. '.' .. resumoPrefixo(inicio) or nil
return cjson.encode({versao = versao, mensagens = mensagens, proximo = proximo})
`
