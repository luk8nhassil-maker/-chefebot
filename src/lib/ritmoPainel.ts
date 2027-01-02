import { estaAbertoConfig, lerSemana, type ConfigHorario } from "./horarioFuncionamento";

/**
 * Modo econômico do painel da equipe.
 *
 * Com a loja aberta nada muda. Com a loja fechada e sem movimento, as
 * consultas automáticas ficam espaçadas. Na dúvida (horário desconhecido,
 * erro de leitura, pedido mexido há pouco), vale sempre o ritmo normal.
 */
export const INTERVALO_LENTO_MS = 30_000;
const MINUTO = 60_000;
const ANTES_DE_ABRIR_MS = 30 * MINUTO;
const DEPOIS_DE_FECHAR_MS = 60 * MINUTO;
const ATIVIDADE_MS = 10 * MINUTO;
// Fechada, relê o horário a cada minuto: abrir fora de hora pelas
// Configurações devolve o ritmo normal sem recarregar a tela.
const RELER_FECHADA_MS = MINUTO;
const RELER_ABERTA_MS = 10 * MINUTO;
const PRAZO_LEITURA_MS = 8_000;

export function lojaParada(config: ConfigHorario | null, agora: number): boolean {
  if (!config || !lerSemana(config)) return false;
  return ![agora, agora + ANTES_DE_ABRIR_MS, agora - DEPOIS_DE_FECHAR_MS]
    .some(momento => estaAbertoConfig(config, momento));
}

async function lerConfigDoServidor(): Promise<ConfigHorario | null> {
  const resposta = await fetch("/api/configuracoes", {
    cache: "no-store",
    credentials: "same-origin",
    signal: AbortSignal.timeout(PRAZO_LEITURA_MS),
  });
  if (!resposta.ok) return null;
  const dados: unknown = await resposta.json();
  return dados && typeof dados === "object" && !Array.isArray(dados) ? dados as ConfigHorario : null;
}

export function criarRitmoPainel(
  lerConfig: () => Promise<ConfigHorario | null> = lerConfigDoServidor,
  relogio: () => number = Date.now,
) {
  let config: ConfigHorario | null = null;
  let lidaEm: number | null = null;
  let lendo = false;
  let atividadeEm: number | null = null;

  const reler = async () => {
    lendo = true;
    try {
      config = await lerConfig();
    } catch {
      config = null;
    } finally {
      lidaEm = relogio();
      lendo = false;
    }
  };

  const emRitmoLento = (): boolean => {
    const agora = relogio();
    const parada = lojaParada(config, agora);
    const validade = parada ? RELER_FECHADA_MS : RELER_ABERTA_MS;
    if (!lendo && (lidaEm === null || agora - lidaEm >= validade)) void reler();
    return parada && (atividadeEm === null || agora - atividadeEm >= ATIVIDADE_MS);
  };

  return {
    emRitmoLento,
    registrarAtividade: () => { atividadeEm = relogio(); },
    /** Para timers fixos: devolve uma função que diz se este disparo deve consultar. */
    criarFiltro: () => {
      let ultimaEm = relogio();
      return (): boolean => {
        const agora = relogio();
        // Meio segundo de folga para o atraso natural dos timers.
        if (emRitmoLento() && agora - ultimaEm < INTERVALO_LENTO_MS - 500) return false;
        ultimaEm = agora;
        return true;
      };
    },
  };
}

/** Um só por aba: todos os componentes dividem a mesma leitura do horário. */
export const ritmoPainel = criarRitmoPainel();
