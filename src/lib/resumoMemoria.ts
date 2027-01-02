import type { AggregateHealth } from "./healthChecks";

// Traduz a saúde do Redis em "a memória do sistema está funcionando?".
// Os números de uso são amostra interna, nunca a conta oficial da Upstash.

export type DadosMemoria = {
  health: AggregateHealth;
  memoria: { lastError: { type: string; at: number } | null };
  amostra: { mesAtual: Record<string, number>; diaAtual: Record<string, number> };
  tendencia: { amostraObservada: number; limiteReferencia: number; percentualDaAmostra: number };
  geradoEm: number;
};
type Nivel = "ok" | "atencao" | "problema";

const LENTO_MS = 1000;
/** Falha só vira aviso se for mais de 1 em cada 100 idas, e pelo menos 20. */
const FALHAS_MIN = 20;
const SUPORTE = "Avise o suporte.";
const n = (v: number) => v.toLocaleString("pt-BR");

const ASSUNTOS: Record<string, string> = {
  orders: "Pedidos", orders_lock: "Mudança de pedido", loyalty: "Pontos e prêmios", whatsapp: "Conversas", pix_coordination: "Pix",
  mcp: "Estudo antigo", config: "Cardápio e ajustes", push: "Avisos no celular", telemetry: "Esta contagem", healthcheck: "Conferências", other: "Outros",
};
const FALHA: Record<string, string> = { quota: "o limite do plano acabou", timeout: "demorou demais", network: "a conexão caiu", other: "motivo não identificado" };

export function resumirMemoria({ health, memoria, amostra, tendencia }: DadosMemoria) {
  const { redis, orders, whatsapp } = health;
  const segundos = ((redis.latencyMs ?? 0) / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 });
  const lenta = (redis.latencyMs ?? 0) > LENTO_MS;
  const idas = amostra.diaAtual.total ?? 0;
  const falhas = amostra.diaAtual.errors ?? 0;
  const falhando = falhas >= FALHAS_MIN && falhas > idas / 100;

  const itens: Array<{ nome: string; nivel: Nivel | "neutro"; texto: string }> = [
    redis.status !== "ok"
      ? { nome: "Memória", nivel: "problema", texto: "Não está respondendo" }
      : lenta
        ? { nome: "Memória", nivel: "atencao", texto: `Respondendo devagar: ${segundos} segundo${segundos === "1" ? "" : "s"}` }
        : { nome: "Memória", nivel: "ok", texto: "Respondendo rápido" },
    orders.status === "ok"
      ? { nome: "Lista de pedidos", nivel: "ok", texto: "O sistema consegue ler" }
      : { nome: "Lista de pedidos", nivel: "problema", texto: "O sistema não está conseguindo ler" },
    idas === 0
      ? { nome: "Falhas de hoje", nivel: "neutro", texto: "Sem contagem ainda hoje" }
      : { nome: "Falhas de hoje", nivel: falhando ? "atencao" : "ok", texto: falhas ? `${n(falhas)} em ${n(idas)} idas à memória${falhando ? "" : ". Quase nada"}` : `Nenhuma em ${n(idas)} idas à memória` },
    whatsapp.status === "ok"
      ? { nome: "Endereço do WhatsApp", nivel: "ok", texto: "Cadastrado. A conexão aparece na Central WhatsApp" }
      : { nome: "Endereço do WhatsApp", nivel: "problema", texto: "Não está cadastrado no servidor" },
  ];

  const veredito: { nivel: Nivel; titulo: string; acao: string | null } =
    redis.status !== "ok" ? { nivel: "problema", titulo: "A memória do sistema não está respondendo", acao: `Os pedidos podem parar. ${SUPORTE}` }
    : orders.status !== "ok" ? { nivel: "problema", titulo: "O sistema não consegue ler os pedidos", acao: SUPORTE }
    : whatsapp.status !== "ok" ? { nivel: "problema", titulo: "Falta cadastrar o WhatsApp no servidor", acao: SUPORTE }
    : falhando ? { nivel: "atencao", titulo: "A memória falhou várias vezes hoje", acao: `Se os pedidos estiverem travando, avise o suporte.` }
    : lenta ? { nivel: "atencao", titulo: "A memória está lenta agora", acao: "Pode ser só neste momento. Toque em Atualizar. Se continuar, avise o suporte." }
    : { nivel: "ok", titulo: "A memória do sistema está funcionando", acao: null };

  // Com a memória fora, zero não é "sem uso": é não ter lido.
  const leu = redis.status === "ok";
  return {
    ...veredito, itens,
    assuntos: leu ? Object.entries(amostra.diaAtual).filter(([k, v]) => k.startsWith("group:") && v > 0)
      .map(([k, valor]) => ({ nome: ASSUNTOS[k.slice(6)] ?? "Outros", valor })).sort((a, b) => b.valor - a.valor) : [],
    uso: leu ? { mes: n(tendencia.amostraObservada), referencia: n(tendencia.limiteReferencia), de100: Math.round(tendencia.percentualDaAmostra) } : null,
    ultimaFalha: memoria.lastError ? { em: memoria.lastError.at, motivo: FALHA[memoria.lastError.type] ?? FALHA.other } : null,
    suporte: `Redis ${redis.latencyMs ?? "?"} ms: ${redis.detail}. Pedidos ${orders.latencyMs ?? "?"} ms: ${orders.detail}.`,
  };
}
