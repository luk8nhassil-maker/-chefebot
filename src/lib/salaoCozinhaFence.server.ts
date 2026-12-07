import { CHAVE_MUTEX_PEDIDOS, CHAVE_REVISAO_PEDIDOS } from "./pedidosConcorrencia";
import { chaveMutexEdicaoPedido } from "./pedidoEdicao";
import { chaveClaimImpressaoAutomatica } from "./impressaoAutomatica";
import { emPreviewVercel } from "./previewSafety";
import { redis } from "./redis";

// O status, a revisão e o direito de imprimir são decididos na mesma execução.
// Um writer acordando depois do TTL não consegue sobrescrever outro terminal,
// reivindicar impressão sem iniciar preparo ou reportar sucesso atrasado.
export const PERSISTIR_STATUS_COZINHA_SALAO_LUA = `
if redis.call("GET", KEYS[1]) ~= ARGV[1]
  or redis.call("GET", KEYS[2]) ~= ARGV[2] then return 0 end
local dados = redis.call("GET", KEYS[3])
if not dados then return 0 end
local encontrado
for _, pedido in ipairs(cjson.decode(dados)) do
  if pedido.id == ARGV[3] then
    if encontrado then return 0 end
    encontrado = pedido
  end
end
if not encontrado or encontrado.tipoEntrega ~= "dine_in"
  or encontrado.pagamento ~= "Comanda em aberto"
  or encontrado.status ~= ARGV[4]
  or tostring(encontrado.revision or 1) ~= ARGV[5] then return 0 end
-- A rota já fez a validação em JS sob os mesmos dois locks. A checagem do
-- lease numérico protege também o novo modo Salão sem depender do relógio
-- do Node quando a reserva está sendo renovada em outro terminal.
if encontrado.editStatus == "editing" and type(encontrado.salaoEditExpiresAtMs) == "number" then
  local horario = redis.call("TIME")
  local agora = tonumber(horario[1]) * 1000 + math.floor(tonumber(horario[2]) / 1000)
  if encontrado.salaoEditExpiresAtMs > agora then return 0 end
end
local autoriza = encontrado.status == "novo" and ARGV[6] ~= "" and redis.call("EXISTS", KEYS[5]) == 0
redis.call("INCR", KEYS[4])
if autoriza then
  redis.call("MSET", KEYS[3], ARGV[7], KEYS[5], ARGV[6])
  return 2
end
redis.call("SET", KEYS[3], ARGV[7])
return 1
`;

export async function persistirStatusCozinhaSalao<T>(args: {
  pedidos: T[];
  pedidoId: string;
  statusAnterior: string;
  revisaoAnterior?: number;
  tokenGlobal: string;
  tokenEdicao: string;
  solicitarImpressao: boolean;
}): Promise<{ ok: true; podeImprimir: boolean } | { ok: false }> {
  const resultado = await redis.eval(
    PERSISTIR_STATUS_COZINHA_SALAO_LUA,
    [CHAVE_MUTEX_PEDIDOS, chaveMutexEdicaoPedido(args.pedidoId), "pedidos", CHAVE_REVISAO_PEDIDOS, chaveClaimImpressaoAutomatica(args.pedidoId)],
    [args.tokenGlobal, args.tokenEdicao, args.pedidoId, args.statusAnterior, String(args.revisaoAnterior ?? 1),
      args.solicitarImpressao && !emPreviewVercel() ? String(Date.now()) : "", JSON.stringify(args.pedidos)],
  );
  if (resultado !== 1 && resultado !== 2) return { ok: false };
  return { ok: true, podeImprimir: resultado === 2 };
}
