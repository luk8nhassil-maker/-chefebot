// Lease conjunto do pedido oficial e da comanda no Salão.
// O endpoint padrão fica desligado. A expiração é
// pedido para o controle de edição já usado pela rota de cozinha.
export const RESERVA_EDICAO_OFICIAL_SALAO_LUA = `
-- KEYS: mutex pedidos, mutex comanda, mutex conta, conta, pedidos, comandas,
-- revisão pedidos, claim impressão, lease Salão.
-- ARGV: três mutexes, SHA1 bruto pedidos, IDs pedido/comanda/rodada,
-- acao, sessão, vencimento numérico, JSON dos pedidos com metadados novos.
if redis.call("GET", KEYS[1]) ~= ARGV[1]
  or redis.call("GET", KEYS[2]) ~= ARGV[2]
  or redis.call("GET", KEYS[3]) ~= ARGV[3] then return "mutex_perdido" end
local acao = ARGV[8]
if acao ~= "abrir" and acao ~= "renovar" and acao ~= "cancelar" then return "acao_invalida" end
local contaBruta = redis.call("GET", KEYS[4])
if contaBruta then
  local conta = cjson.decode(contaBruta)
  if conta.comandaId ~= ARGV[6] or conta.status ~= "aberta" then return "conta_bloqueada" end
end
local pedidosBrutos = redis.call("GET", KEYS[5])
local comandasBrutas = redis.call("GET", KEYS[6])
if not pedidosBrutos or not comandasBrutas or redis.sha1hex(pedidosBrutos) ~= ARGV[4] then return "dados_mudaram" end
local function unicoPedido(bruto)
  local encontrado
  for _, p in ipairs(cjson.decode(bruto)) do
    if p.id == ARGV[5] then
      if encontrado then return nil end
      encontrado = p
    end
  end
  return encontrado
end
local pedido = unicoPedido(pedidosBrutos)
if not pedido or pedido.tipoEntrega ~= "dine_in" or pedido.pagamento ~= "Comanda em aberto"
  or pedido.status ~= "novo" or pedido.isArchived == true or pedido.preparoIniciadoEm or pedido.preparoConcluidoEm
  or pedido.horarioInicio or pedido.pix or pedido.pixConfirmado == true or pedido.resgateId
  or pedido.recompensaJornadaId or pedido.premioRankingId then return "pedido_nao_editavel" end
if redis.call("EXISTS", KEYS[8]) ~= 0 then return "impressao_ja_reivindicada" end
local vinculado = 0
for _, comanda in ipairs(cjson.decode(comandasBrutas)) do
  if type(comanda.rodadas) == "table" and #comanda.rodadas > 0 then
    for _, rodada in ipairs(comanda.rodadas) do
      if rodada.pedidoId == ARGV[5] then
        if comanda.id ~= ARGV[6] or comanda.status ~= "enviada" or rodada.id ~= ARGV[7] or rodada.status ~= "enviada" then return "vinculo_invalido" end
        vinculado = vinculado + 1
      end
    end
  elseif comanda.pedidoId == ARGV[5] then
    -- Primeira rodada de uma comanda enviada antes de gravarmos rodadas.
    -- Aceita somente a identidade determinística usada na leitura oficial.
    if comanda.id ~= ARGV[6] or comanda.status ~= "enviada"
      or "rodada_" .. comanda.id .. "_1" ~= ARGV[7] then return "vinculo_invalido" end
    vinculado = vinculado + 1
  end
end
if vinculado ~= 1 then return "vinculo_invalido" end
local tempo = redis.call("TIME")
local agoraMs = tonumber(tempo[1]) * 1000 + math.floor(tonumber(tempo[2]) / 1000)
local reservaBruta = redis.call("GET", KEYS[9])
local reserva = reservaBruta and cjson.decode(reservaBruta) or nil
local mesmo = reserva and reserva.tipo == "oficial" and reserva.pedidoId == ARGV[5] and reserva.rodadaId == ARGV[7]
  and reserva.token == ARGV[9] and pedido.editStatus == "editing" and pedido.editSessionId == ARGV[9]
  and type(pedido.salaoEditExpiresAtMs) == "number" and pedido.salaoEditExpiresAtMs > agoraMs
if acao == "abrir" then
  if mesmo then return "ja_reservado" end
  if reserva or (pedido.editStatus == "editing" and
    (type(pedido.salaoEditExpiresAtMs) ~= "number" or pedido.salaoEditExpiresAtMs > agoraMs)) then return "edicao_concorrente" end
elseif not mesmo then return "edicao_expirada"
end
local novo = unicoPedido(ARGV[11])
if not novo or novo.status ~= pedido.status or novo.revision ~= pedido.revision
  or novo.pagamento ~= pedido.pagamento or novo.total ~= pedido.total then return "metadados_invalidos" end
if acao == "cancelar" then
  if novo.editStatus ~= "none" or novo.editSessionId ~= nil or novo.salaoEditExpiresAtMs ~= nil then return "metadados_invalidos" end
  redis.call("INCR", KEYS[7])
  redis.call("SET", KEYS[5], ARGV[11])
  redis.call("DEL", KEYS[9])
  return "cancelado"
end
local expiraMs = tonumber(ARGV[10])
if not expiraMs or expiraMs % 1 ~= 0 or expiraMs < agoraMs + 1000 or expiraMs > agoraMs + 95000
  or (acao == "renovar" and expiraMs <= pedido.salaoEditExpiresAtMs)
  or novo.editStatus ~= "editing" or novo.editSessionId ~= ARGV[9] or novo.salaoEditExpiresAtMs ~= expiraMs
  or type(novo.editExpiresAt) ~= "string" then return "metadados_invalidos" end
local lease = cjson.encode({ tipo = "oficial", token = ARGV[9], pedidoId = ARGV[5], rodadaId = ARGV[7] })
redis.call("INCR", KEYS[7])
redis.call("MSET", KEYS[5], ARGV[11], KEYS[9], lease)
redis.call("PEXPIREAT", KEYS[9], expiraMs)
return "reservado"
`;
