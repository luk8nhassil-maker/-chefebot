// Commit da edição oficial do Salão. O endpoint padrão fica desligado.
// A confirmação durável permite repetir depois de uma resposta perdida.
// Os arrays completos são serializados pelo chamador: cjson.encode no Redis
// não preserva todos os arrays vazios e alteraria pedidos alheios à comanda.
export const SALVAR_EDICAO_OFICIAL_SALAO_LUA = `
-- KEYS: mutex pedidos, mutex comandas, mutex conta, conta, pedidos,
-- comandas, revisão pedidos, claim de impressão (deste pedido), lease e confirmação.
-- ARGV: três tokens, hashes SHA1 dos dois valores brutos lidos sob locks,
-- IDs pedido/comanda/rodada, token da edição, pedidos/comandas novos, fingerprint.
local confirmacao = redis.call("GET", KEYS[10])
if confirmacao then
  local comprovante = cjson.decode(confirmacao)
  if comprovante.pedidoId == ARGV[6] and comprovante.comandaId == ARGV[7] and comprovante.rodadaId == ARGV[8]
    and comprovante.sessao == ARGV[9] and comprovante.fingerprint == ARGV[12] then return "ja_atualizado" end
  return "repeticao_divergente"
end
if redis.call("GET", KEYS[1]) ~= ARGV[1]
  or redis.call("GET", KEYS[2]) ~= ARGV[2]
  or redis.call("GET", KEYS[3]) ~= ARGV[3] then return "mutex_perdido" end
if redis.call("EXISTS", KEYS[8]) ~= 0 then return "impressao_ja_reivindicada" end
local contaBruta = redis.call("GET", KEYS[4])
if contaBruta then
  local conta = cjson.decode(contaBruta)
  if conta.comandaId ~= ARGV[7] or conta.status ~= "aberta" then return "conta_bloqueada" end
end
local pedidosBrutos = redis.call("GET", KEYS[5])
local comandasBrutas = redis.call("GET", KEYS[6])
if not pedidosBrutos or not comandasBrutas
  or redis.sha1hex(pedidosBrutos) ~= ARGV[4]
  or redis.sha1hex(comandasBrutas) ~= ARGV[5] then return "dados_mudaram" end
local pedido
for _, p in ipairs(cjson.decode(pedidosBrutos)) do
  if p.id == ARGV[6] then
    if pedido then return "vinculo_invalido" end
    pedido = p
  end
end
if not pedido or pedido.tipoEntrega ~= "dine_in" or pedido.pagamento ~= "Comanda em aberto"
  or pedido.status ~= "novo" or pedido.isArchived == true or pedido.preparoIniciadoEm or pedido.preparoConcluidoEm
  or pedido.horarioInicio or pedido.pix or pedido.pixConfirmado == true or pedido.resgateId
  or pedido.recompensaJornadaId or pedido.premioRankingId then return "pedido_nao_editavel" end
local vinculado = 0
for _, comanda in ipairs(cjson.decode(comandasBrutas)) do
  if type(comanda.rodadas) == "table" and #comanda.rodadas > 0 then
    for _, rodada in ipairs(comanda.rodadas) do
      if rodada.pedidoId == ARGV[6] then
        if comanda.id ~= ARGV[7] or comanda.status ~= "enviada" or rodada.id ~= ARGV[8] or rodada.status ~= "enviada" then return "vinculo_invalido" end
        vinculado = vinculado + 1
      end
    end
  elseif comanda.pedidoId == ARGV[6] then
    -- Primeira rodada de uma comanda enviada antes de gravarmos rodadas.
    -- Aceita somente a identidade determinística usada na leitura oficial.
    if comanda.id ~= ARGV[7] or comanda.status ~= "enviada"
      or "rodada_" .. comanda.id .. "_1" ~= ARGV[8] then return "vinculo_invalido" end
    vinculado = vinculado + 1
  end
end
if vinculado ~= 1 then return "vinculo_invalido" end
local tempo = redis.call("TIME")
local agoraMs = tonumber(tempo[1]) * 1000 + math.floor(tonumber(tempo[2]) / 1000)
if pedido.editStatus ~= "editing" or pedido.editSessionId ~= ARGV[9]
  or type(pedido.salaoEditExpiresAtMs) ~= "number" or pedido.salaoEditExpiresAtMs <= agoraMs then return "edicao_expirada" end
local reservaBruta = redis.call("GET", KEYS[9])
if not reservaBruta then return "edicao_expirada" end
local reserva = cjson.decode(reservaBruta)
if reserva.tipo ~= "oficial" or reserva.token ~= ARGV[9] or reserva.rodadaId ~= ARGV[8]
  or reserva.pedidoId ~= ARGV[6] then return "edicao_expirada" end
local revisao = (pedido.revision or 1) + 1
local novo
for _, p in ipairs(cjson.decode(ARGV[10])) do
  if p.id == ARGV[6] then
    if novo then return "metadados_invalidos" end
    novo = p
  end
end
if not novo or novo.revision ~= revisao or novo.status ~= pedido.status or novo.pagamento ~= pedido.pagamento
  or novo.editStatus ~= "edited" or novo.editSessionId ~= nil or novo.lastEditSessionId ~= ARGV[9]
  or novo.salaoEditExpiresAtMs ~= nil then return "metadados_invalidos" end
local confirmado = cjson.encode({
  pedidoId = ARGV[6], comandaId = ARGV[7], rodadaId = ARGV[8], sessao = ARGV[9], fingerprint = ARGV[12], revisao = revisao
})
-- A confirmação é gravada junto com os dois registros. Repetição cujo
-- retorno se perdeu consulta a confirmação, mesmo após a perda dos locks.
redis.call("INCR", KEYS[7])
redis.call("MSET", KEYS[5], ARGV[10], KEYS[6], ARGV[11], KEYS[10], confirmado)
redis.call("EXPIRE", KEYS[10], 86400)
redis.call("DEL", KEYS[9])
return "atualizado"
`;
