import { buscarComanda, comRodadasNormalizadas } from "./comandas";
import { redis } from "./redis";
import { executarMutacaoComContaAbertaSalao } from "./salaoConta.server";
import { envioInicialSalaoProtegido } from "./salaoEnvioInicial.server";

type Reserva = { token: string; rodadaId: string; tipo?: "oficial" };
const TTL_SEGUNDOS = 90;
const chave = (id: string) => `salao:edicao:v1:${id}`;
const conflito = { ok: false as const, status: 409, code: "edicao_conflito", error: "Esta comanda está sendo editada em outro aparelho ou a edição expirou. Abra o pedido novamente." };
const indisponivel = { ok: false as const, status: 503, error: "Não foi possível confirmar a edição agora. Tente novamente." };

// Legacy drafts and official orders share the reservation key. Fence legacy
// writers too: a paused request must not clear/replace the official lease
// acquired after its account mutex expires.
const RESERVAR_EDICAO_RASCUNHO_LUA = `
if redis.call("GET", KEYS[1]) ~= ARGV[1] then return 0 end
local valor = redis.call("GET", KEYS[2])
if valor then
  local atual = cjson.decode(valor)
  if atual.tipo == "oficial" then return 0 end
  if atual.token ~= ARGV[2] or atual.rodadaId ~= ARGV[3] then
    if ARGV[4] == "liberar" then return 1 end
    return 0
  end
elseif ARGV[4] == "renovar" then return 0 end
if ARGV[4] == "liberar" then
  redis.call("DEL", KEYS[2])
  return 1
end
redis.call("SET", KEYS[2], ARGV[5], "EX", ARGV[6])
return 1
`;

async function gravarReservaRascunho(id: string, rodadaId: string, token: string, acao: string, contaToken: string) {
  return await redis.eval(
    RESERVAR_EDICAO_RASCUNHO_LUA, [`salao:conta:lock:v1:${id}`, chave(id)],
    [contaToken, token, rodadaId, acao, JSON.stringify({ token, rodadaId }), String(TTL_SEGUNDOS)],
  ) === 1;
}

export function lerTokenEdicaoSalao(valor: unknown): string | undefined {
  if (valor === undefined) return undefined;
  if (typeof valor === "string" && /^[a-zA-Z0-9_-]{16,100}$/.test(valor)) return valor;
  return ""; // token inválido nunca cai no caminho legado (sem token)
}

/**
 * Toda leitura/escrita desta reserva acontece sob o MESMO lock da conta que
 * serializa salvamentos e a reivindicação de envio. O Redis expira reservas
 * abandonadas; renovar uma reserva perdida nunca reabre edição desatualizada.
 */
export async function reservarEdicaoSalao(
  id: string, rodadaId: string, token: string, acao: "abrir" | "renovar" | "liberar",
) {
  try {
    const resultado = await executarMutacaoComContaAbertaSalao(id, async (contaToken) => {
      const atual = await redis.get<Reserva>(chave(id));
      if (atual?.tipo === "oficial") return conflito;
      if (acao === "liberar") {
        return await gravarReservaRascunho(id, rodadaId, token, acao, contaToken) ? { ok: true as const } : conflito;
      }
      if ((atual && (atual.token !== token || atual.rodadaId !== rodadaId)) || (!atual && acao === "renovar")) return conflito;
      const comanda = await buscarComanda(id);
      if (!comanda) return { ok: false as const, status: 404, error: "Comanda não encontrada." };
      const rodada = comRodadasNormalizadas(comanda).rodadas?.find(r => r.id === rodadaId);
      if (comanda.status === "fechada" || !rodada || rodada.status === "enviada" || rodada.status === "enviando") return conflito;
      if (rodada.numero === 1 && !atual && await envioInicialSalaoProtegido(id, false)) return conflito;
      const gravado = await gravarReservaRascunho(id, rodadaId, token, acao, contaToken);
      return gravado ? { ok: true as const, comanda: comRodadasNormalizadas(comanda) } : conflito;
    });
    return resultado.ok ? resultado.valor : resultado;
  } catch {
    return indisponivel;
  }
}

type OpcoesEdicao = { token?: string; rodadaId?: string; inicial?: boolean; envio?: boolean };
export async function executarMutacaoComEdicaoSalao<T>(
  id: string, opcoes: OpcoesEdicao, fn: () => Promise<T>,
) {
  try {
    const resultado = await executarMutacaoComContaAbertaSalao(id, async () => {
      const atual = await redis.get<Reserva>(chave(id));
      // Clientes antigos continuam funcionando sem lease, mas nunca podem
      // editar nem enviar por cima de um terminal cujo editor está aberto.
      if (atual?.tipo === "oficial") return conflito;
      if (atual ? atual.token !== opcoes.token || (opcoes.rodadaId !== undefined && atual.rodadaId !== opcoes.rodadaId) : opcoes.token !== undefined) return conflito;
      if (opcoes.inicial && !opcoes.envio && (opcoes.rodadaId !== undefined || (await buscarComanda(id))?.status === "aberta") && await envioInicialSalaoProtegido(id)) {
        return { ok: false as const, status: 409, error: "O pedido inicial está sendo enviado ou já foi enviado." };
      }
      return { ok: true as const, valor: await fn() };
    });
    return resultado.ok ? resultado.valor : resultado;
  } catch {
    return indisponivel;
  }
}
