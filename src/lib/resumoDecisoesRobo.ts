import type { DiaDecisoes } from "./decisoesRobo";

// Traduz as decisões do robô em "o que ele fez com as mensagens". Função pura.
// O robô mandar o cardápio não prova que ele entendeu: por isso é grupo próprio.

export type GrupoRobo = "respondeu" | "cardapio" | "pedido" | "pessoa" | "comprovante" | "naoEntendeu" | "erro" | "quieto" | "fechada" | "outros";
export type DadosRobo = { dias: DiaDecisoes[]; ligado: boolean | null; geradoEm: number };

const GRUPOS: Array<{ grupo: GrupoRobo; nome: string; texto: string }> = [
  { grupo: "respondeu", nome: "Respondeu a pergunta", texto: "Entrega, horário, demora do pedido, chave Pix" },
  { grupo: "cardapio", nome: "Mandou o link do cardápio", texto: "Para a pessoa fazer o pedido pelo site" },
  { grupo: "pedido", nome: "Seguiu um pedido já começado", texto: "A conversa continuou de onde estava" },
  { grupo: "comprovante", nome: "Passou um comprovante para conferir", texto: "Foto, arquivo ou aviso de Pix pago. A equipe confirma" },
  { grupo: "pessoa", nome: "Chamou o atendente", texto: "Reclamação, mudança, cancelamento ou pedido para falar com alguém" },
  { grupo: "naoEntendeu", nome: "Não entendeu", texto: "Áudio sem dar para ouvir ou tipo de mensagem que ele não conhece" },
  { grupo: "erro", nome: "Travou", texto: "Deu erro no meio da resposta" },
];
const FORA: Array<{ grupo: GrupoRobo; nome: string; texto: string }> = [
  { grupo: "fechada", nome: "Com a loja fechada", texto: "Avisou o horário uma vez e esperou" },
  { grupo: "quieto", nome: "Ficou quieto de propósito", texto: "O atendente estava na conversa, o robô estava pausado ou não havia o que responder" },
  { grupo: "outros", nome: "Outras", texto: "Ainda sem nome nesta tela" },
];

const FRASES: Array<[RegExp, GrupoRobo, string]> = [
  [/^erro$/, "erro", "O robô travou ao responder"],
  [/atendente[-_]assumiu$/, "quieto", "O atendente já estava na conversa"],
  [/numero-bloqueado$/, "quieto", "Número bloqueado pela loja"],
  [/^bot-pausado/, "quieto", "O robô estava pausado"],
  [/^(picada-juntada|apagada|editada|entrada-reacao|audio-ignorar_silencioso|mapa-silencio|localizacao-silencio)$/, "quieto", "Mensagem picada, editada, apagada ou só uma reação"],
  [/^loja-|^audio-(avisar|quieto)_fechado$/, "fechada", "Escreveu com a loja fechada"],
  [/^urgente-pedir-atendente$/, "pessoa", "Pediu para falar com o atendente"],
  [/^urgente-pedir-dono$/, "pessoa", "Pediu para falar com o dono"],
  [/^urgente-mudar-pedido$/, "pessoa", "Quis mudar o pedido"],
  [/^urgente-cancelar-pedido$/, "pessoa", "Quis cancelar o pedido"],
  [/^reclamacao$/, "pessoa", "Reclamou de algo"],
  [/^(mapa|localizacao)-chamar_atendente$/, "pessoa", "Dúvida de entrega que o robô não resolveu"],
  [/^audio-registrar_para_atendente$/, "pessoa", "Áudio guardado para o atendente ouvir"],
  [/^(urgente-|entrada-|sequencia-grupo$)/, "pessoa", "Mandou algo para o atendente ver"],
  [/^comprovante-/, "comprovante", "Mandou comprovante de Pix, foto ou arquivo"],
  [/^audio-(pedir_texto|curto_demais|transcrever|reusar_cache)$/, "naoEntendeu", "Áudio que não deu para entender"],
  [/^tipo-desconhecido-legado$/, "naoEntendeu", "Tipo de mensagem que o robô não conhece"],
  [/^avaliacao-ou-resolvendo-legado$/, "pedido", "Deu nota ou estava resolvendo um pedido"],
  [/-legado$/, "pedido", "Continuou um pedido já começado"],
  [/^sequencia-/, "cardapio", "Conversou e recebeu o link do cardápio"],
  [/^endereco-horario$/, "respondeu", "Perguntou endereço ou horário"],
  [/^chave-pix-manual$/, "respondeu", "Pediu a chave Pix"],
  [/^(demora-|audio-(responder|quieto)_status$)/, "respondeu", "Perguntou do pedido que já fez"],
  [/^(mapa|localizacao)-/, "respondeu", "Perguntou de entrega, taxa ou bairro"],
  [/^emprego$/, "respondeu", "Perguntou de vaga de emprego"],
  [/^precos$/, "respondeu", "Perguntou preço"],
  [/^desistencia-/, "respondeu", "Disse que não ia pedir agora"],
];

/** Áudio que virou texto e frase ensinada contam pelo que a pessoa quis. */
export function traduzirMotivo(motivo: string): { grupo: GrupoRobo; frase: string } {
  const m = motivo.replace(/^(audio-transcrito:|ensinado:)+/, "");
  const achou = FRASES.find(([r]) => r.test(m));
  return achou ? { grupo: achou[1], frase: achou[2] } : { grupo: "outros", frase: "Outro assunto" };
}

/** Com menos mensagens que isso, a conta ainda não diz nada. */
const MINIMO = 20;
const LIMITE_RUIM = 20;

export function resumirRobo({ dias, ligado }: DadosRobo) {
  const porGrupo = {} as Record<GrupoRobo, number>;
  const porAssunto = new Map<string, number>();
  for (const { motivos } of dias) for (const [motivo, n] of Object.entries(motivos)) {
    const { grupo, frase } = traduzirMotivo(motivo);
    porGrupo[grupo] = (porGrupo[grupo] ?? 0) + n;
    if (grupo !== "quieto") porAssunto.set(frase, (porAssunto.get(frase) ?? 0) + n);
  }
  const linha = (g: (typeof GRUPOS)[number]) => ({ nome: g.nome, texto: g.texto, valor: porGrupo[g.grupo] ?? 0 });
  const grupos = GRUPOS.map(linha);
  const total = grupos.reduce((s, g) => s + g.valor, 0);
  const sozinho = (porGrupo.respondeu ?? 0) + (porGrupo.cardapio ?? 0) + (porGrupo.pedido ?? 0);
  const ruins = (porGrupo.naoEntendeu ?? 0) + (porGrupo.erro ?? 0);
  const de100 = (n: number) => Math.round((n / total) * 100);
  const primeiro = dias.find((d) => Object.keys(d.motivos).length)?.dia ?? null;
  const parado = ligado === false ? "O robô novo está desligado agora, então a contagem está parada." : null;

  const veredito = (): { nivel: "ok" | "atencao" | "neutro"; titulo: string; acao: string | null } => {
    if (!total) return { nivel: "neutro", titulo: primeiro ? "Nenhuma mensagem para o robô responder ainda" : "Nenhuma mensagem contada ainda", acao: parado ?? "Os números aparecem aqui sozinhos quando um cliente escrever." };
    if (total < MINIMO) return { nivel: "neutro", titulo: `${total} ${total === 1 ? "mensagem contada" : "mensagens contadas"} até agora`, acao: parado ?? "Ainda é pouco para dizer se ele está indo bem." };
    if (de100(ruins) >= LIMITE_RUIM) return { nivel: "atencao", titulo: `O robô não conseguiu responder ${de100(ruins)} de cada 100 mensagens`, acao: parado ?? "Veja abaixo se foi erro ou áudio. Se for erro, avise o suporte." };
    return { nivel: parado ? "neutro" : "ok", titulo: `O robô cuidou sozinho de ${de100(sozinho)} de cada 100 mensagens`, acao: parado };
  };

  return {
    ...veredito(), total, primeiro, grupos,
    fora: FORA.map(linha).filter((g) => g.valor > 0),
    assuntos: [...porAssunto].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([nome, valor]) => ({ nome, valor })),
    porDia: dias.map((d) => ({
      dia: d.dia,
      valor: primeiro && d.dia >= primeiro
        ? Object.entries(d.motivos).reduce((s, [m, n]) => s + (GRUPOS.some((g) => g.grupo === traduzirMotivo(m).grupo) ? n : 0), 0)
        : null,
    })),
  };
}
