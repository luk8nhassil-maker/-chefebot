// Reclamação / xingamento (aprovado por Lucas em 2026-12-30):
// para o link, aviso urgente pra atendente, resposta curta de acolhimento.
// O robô não discute e não promete desconto/brinde/estorno.

import { normalizarTexto } from "./intencaoUrgente";

/**
 * Resposta do robô, montada a partir do resumo aprovado
 * ("responder entendi, deixei a atendente olhar").
 * ATENÇÃO integração: confirmar o texto palavra por palavra com Lucas
 * antes de ligar — nas anotações não há a frase literal entre aspas.
 */
export const RESPOSTA_RECLAMACAO =
  "Entendi, me desculpa por isso 🙏 Já deixei aqui pra atendente olhar pra você, tá?";

// Palavras já na forma normalizada (sem acento, letras repetidas juntas:
// "horrível" -> "horivel", "péssimo" -> "pesimo", "burro" -> "buro").
const XINGAMENTOS = [
  "porcaria",
  "merda",
  "lixo",
  "horivel",
  "pesimo",
  "pesima",
  "vergonha",
  "palhacada",
  "absurdo",
  "nojo",
  "nojento",
  "idiota",
  "imbecil",
  "buro",
  "incompetente",
  "droga de",
  "que droga",
  "sacanagem",
  "desrespeito",
  "ridiculo",
  "ridicula",
];

const FRASES_RECLAMACAO = [
  "veio errado",
  "veio trocado",
  "chegou frio",
  "chegou fria",
  "veio frio",
  "veio fria",
  "veio crua",
  "veio cru",
  "veio queimada",
  "veio queimado",
  "faltou o",
  "faltou a",
  "faltou item",
  "veio faltando",
  "atrasou muito",
  "muito atraso",
  "demorou demais",
  "nunca mais peco",
  "nunca mais compro",
  "nunca mais",
  "quero meu dinheiro de volta",
  "dinheiro de volta",
  "nao veio",
  "nao chegou",
  "cade meu pedido",
  "cadê meu pedido",
  "reclamacao",
  "quero reclamar",
  "to insatisfeito",
  "estou insatisfeito",
  "insatisfeita",
  "decepcionado",
  "decepcionada",
];

export interface ReclamacaoDetectada {
  motivo: string;
  trecho: string;
}

export function detectarReclamacao(texto: string): ReclamacaoDetectada | null {
  let norm = normalizarTexto(texto);
  if (!norm) return null;
  // Negação não é reclamação: "não chegou frio, chegou ótimo" /
  // "não é porcaria" — retira a ocorrência negada antes de procurar.
  for (const frase of FRASES_RECLAMACAO) {
    const f = normalizarTexto(frase);
    if (!f.startsWith("nao ")) norm = norm.split(`nao ${f}`).join(" ");
  }
  for (const palavra of XINGAMENTOS) {
    norm = norm
      .split(`nao e ${palavra}`)
      .join(" ")
      .split(`nao foi ${palavra}`)
      .join(" ");
  }
  norm = norm.replace(/\s+/g, " ").trim();
  const achou =
    XINGAMENTOS.some((p) => new RegExp(`\\b${p}\\b`).test(norm)) ||
    FRASES_RECLAMACAO.some((p) => norm.includes(normalizarTexto(p)));
  if (!achou) return null;
  return {
    motivo: `Reclamação do cliente: "${texto.trim()}"`,
    trecho: texto.trim(),
  };
}

export type DecisaoReclamacao =
  | {
      acao: "parar-link-avisar-urgente";
      urgente: true;
      enviarLink: false;
      discutir: false;
      prometerDesconto: false;
      responder: string;
      tipoAviso: "reclamacao";
      motivoAviso: string;
      destinoAviso: "card" | "agrupado";
      expiraEm: null;
    }
  | { acao: "nao-e-reclamacao" };

export function decidirReclamacao(
  texto: string,
  contexto: { pedidoId?: string } = {},
): DecisaoReclamacao {
  const reclamacao = detectarReclamacao(texto);
  if (!reclamacao) return { acao: "nao-e-reclamacao" };
  return {
    acao: "parar-link-avisar-urgente",
    urgente: true,
    enviarLink: false,
    discutir: false,
    prometerDesconto: false,
    responder: RESPOSTA_RECLAMACAO,
    tipoAviso: "reclamacao",
    motivoAviso: reclamacao.motivo,
    destinoAviso: contexto.pedidoId ? "card" : "agrupado",
    expiraEm: null,
  };
}
