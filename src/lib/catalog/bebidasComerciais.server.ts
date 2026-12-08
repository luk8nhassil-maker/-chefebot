import "server-only";
import { redis } from "@/lib/redis";
import { CATALOGO_BEBIDAS_VAZIO, REVISAO_BEBIDAS_PADRAO, validarEstadoBebidas, type CatalogoBebidasComerciais } from "./bebidasComerciais";

export const CHAVE_BEBIDAS_COMERCIAIS = "cardapio:bebidas-comerciais:v1";
export const CHAVE_LOG_BEBIDAS = "cardapio:bebidas-comerciais:auditoria:v1";

export function bebidasComerciaisAtivas(): boolean {
  return process.env.CHEFEBOT_BEBIDAS_COMERCIAIS === "1";
}

export async function lerBebidasComerciais(): Promise<CatalogoBebidasComerciais> {
  const valor = await redis.get<unknown>(CHAVE_BEBIDAS_COMERCIAIS);
  if (valor === null) return CATALOGO_BEBIDAS_VAZIO;
  if (!validarEstadoBebidas(valor)) throw new Error("Catálogo comercial de bebidas indisponível");
  return valor;
}

const GRAVAR_BEBIDAS_LUA = `
local raw = redis.call("GET", KEYS[1])
local revisao = ARGV[1]
if raw then
  local ok, registro = pcall(cjson.decode, raw)
  if not ok or type(registro) ~= "table" or registro.schema ~= 1 or type(registro.revisao) ~= "string" then
    return redis.error_reply("catalogo comercial invalido")
  end
  revisao = registro.revisao
end
if revisao ~= ARGV[2] then return 0 end
local tipoLog = redis.call("TYPE", KEYS[2]).ok
if tipoLog ~= "none" and tipoLog ~= "list" then
  return redis.error_reply("auditoria do catalogo invalida")
end
redis.call("SET", KEYS[1], ARGV[3])
redis.call("LPUSH", KEYS[2], ARGV[4])
redis.call("LTRIM", KEYS[2], 0, 499)
return 1
`;

export async function gravarBebidasComerciais(params: {
  anterior: string; proximo: CatalogoBebidasComerciais;
  evento: { data: string; admin: string; acao: string; id: string; precoAntes?: number; precoDepois?: number };
}): Promise<boolean> {
  if (!bebidasComerciaisAtivas()) return false;
  return (await redis.eval<string[], number>(GRAVAR_BEBIDAS_LUA, [CHAVE_BEBIDAS_COMERCIAIS, CHAVE_LOG_BEBIDAS], [
    REVISAO_BEBIDAS_PADRAO, params.anterior, JSON.stringify(params.proximo), JSON.stringify(params.evento),
  ])) === 1;
}
