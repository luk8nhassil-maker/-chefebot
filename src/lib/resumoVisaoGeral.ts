import type { Nivel } from "./sinalWhatsapp";
import { descreverProximaAberturaConfig, formatarHora, horarioAbertoAgora, type ConfigHorario } from "./horarioFuncionamento";

// Junta o veredito de cada tela em "está tudo bem na loja?". Função pura,
// sem I/O. Regra: o que não deu para conferir nunca fica verde.

/** `espera` = ainda conferindo; `neutro` = informação, não conta no veredito. */
export type NivelArea = Nivel | "neutro" | "espera";
export type Area = { nome: string; nivel: NivelArea; texto: string; href?: string; titulo?: string; acao?: string | null; botao?: string };
export type LogSistema = { nivel: "erro" | "aviso" | "info"; mensagem: string; detalhe?: string; data: string };
/** `undefined` = ainda lendo; `null` = a leitura falhou. */
export type Leitura<T> = T | null | undefined;
type Veredito = { nivel: Nivel; titulo: string; acao: string | null };

const DIA = 24 * 60 * 60_000;
const SUPORTE = "Avise o suporte.";
const ESPERE = "Espere alguns minutos e toque em Atualizar. Se continuar, avise o suporte.";
const plural = (n: number, um: string, varios: string) => `${n.toLocaleString("pt-BR")} ${n === 1 ? um : varios}`;

/** A base de toda área: lendo, falhou, ou o que a função disser. */
function area<T>(fixo: Pick<Area, "nome" | "href" | "botao">, lido: Leitura<T>, falhou: string, montar: (v: T) => Omit<Area, "nome" | "href" | "botao">): Area {
  if (lido === undefined) return { ...fixo, nivel: "espera", texto: "Conferindo…" };
  if (lido === null) return { ...fixo, nivel: "atencao", texto: "Não deu para conferir agora", titulo: falhou, acao: ESPERE };
  return { ...fixo, ...montar(lido) };
}

export function areaLoja(horario: ConfigHorario | null, agora: number): Area {
  const nome = "Horário da loja";
  if (!horario) return { nome, nivel: "neutro", texto: "Não deu para ler o horário" };
  const aberta = horarioAbertoAgora(horario, agora);
  const abre = descreverProximaAberturaConfig(horario, agora);
  return { nome, nivel: "neutro", texto: aberta ? `Aberta agora. Fecha às ${formatarHora(aberta.fim)}` : abre ? `Fechada agora. Abre ${abre}` : "Fechada agora" };
}

export function areaPedidos(saude: Leitura<{ redis: string; orders: string }>): Area {
  return area({ nome: "Pedidos", href: "#pedidos-dev", botao: "Ver o que houve" }, saude, "Não consegui conferir os pedidos", (s) =>
    s.redis === "ok" && s.orders === "ok"
      ? { nivel: "ok", texto: "O sistema está lendo os pedidos" }
      : { nivel: "problema", texto: "O sistema não está lendo os pedidos", titulo: "O sistema não consegue ler os pedidos", acao: SUPORTE });
}

export function areaVeredito(fixo: { nome: string; href: string; botao: string; falhou: string; tudoBem: string }, lido: Leitura<Veredito>): Area {
  const { falhou, tudoBem, ...resto } = fixo;
  return area(resto, lido, falhou, (v) => ({ nivel: v.nivel, texto: v.nivel === "ok" ? tudoBem : v.titulo, titulo: v.titulo, acao: v.acao }));
}

/** A leitura do bloqueio diz "livre" quando a memória cai: só vale se ela respondeu. */
export function areaPlano(travada: Leitura<boolean>, memoriaOk: Leitura<boolean>): Area {
  const lido = travada === undefined || memoriaOk === undefined ? undefined : travada === null || !memoriaOk ? null : { travada };
  return area({ nome: "Plano da loja", href: "#plano-dev", botao: "Ver o bloqueio" }, lido, "Não consegui conferir se a loja está travada", (v) =>
    v.travada
      ? { nivel: "atencao", texto: "Travada para cobrar o plano", titulo: "A loja está travada para cobrar o plano", acao: "Se o plano já foi pago, destrave." }
      : { nivel: "ok", texto: "Liberada, sem bloqueio" });
}

export function areaErros(logs: Leitura<LogSistema[]>, agora: number): Area {
  return area({ nome: "Erros do sistema", href: "#erros-dev", botao: "Ver os erros" }, logs, "Não consegui conferir os erros", (l) => {
    const n = l.filter((i) => i.nivel === "erro" && agora - Date.parse(i.data) <= DIA).length;
    const quantos = `${plural(n, "erro", "erros")} nas últimas 24 horas`;
    return n
      ? { nivel: "atencao", texto: quantos, titulo: quantos, acao: "Veja o que aconteceu. Se repetir, avise o suporte." }
      : { nivel: "ok", texto: "Nenhum nas últimas 24 horas" };
  });
}

/** Veredito da loja: vale a pior área; empate fica com a primeira da lista. */
export function resumirLoja(areas: Area[]): { nivel: Nivel | "neutro"; titulo: string; acao: string | null; link: { href: string; texto: string } | null } {
  const ruins = [...areas.filter((a) => a.nivel === "problema"), ...areas.filter((a) => a.nivel === "atencao")];
  const pior = ruins[0];
  if (pior) {
    const outros = ruins.length - 1;
    return {
      nivel: pior.nivel as Nivel,
      titulo: pior.titulo ?? pior.texto,
      acao: [pior.acao, outros ? `E tem ${plural(outros, "outro aviso", "outros avisos")} na lista abaixo.` : ""].filter(Boolean).join(" ") || null,
      link: pior.href ? { href: pior.href, texto: pior.botao ?? "Ver o que houve" } : null,
    };
  }
  if (areas.some((a) => a.nivel === "espera")) return { nivel: "neutro", titulo: "Conferindo a loja…", acao: null, link: null };
  return { nivel: "ok", titulo: "Está tudo bem na loja", acao: null, link: null };
}

const COMPROVANTE = "Um comprovante de Pix";
const FRASES: Array<[string, string]> = [
  ["Robô novo travou ao responder", "O robô travou ao responder um cliente"],
  ["Áudio do cliente não baixou", "O robô não conseguiu abrir o áudio de um cliente"],
  ["Arquivo do cliente não baixou", "O robô não conseguiu abrir a foto ou o arquivo de um cliente"],
  ["Serviço que ouve áudio falhou", "O serviço que ouve os áudios não respondeu. Peça ao suporte para conferir o crédito"],
  ["Serviço que lê comprovante falhou", "O serviço que lê os comprovantes não respondeu. Peça ao suporte para conferir o crédito"],
  ["Erro no webhook WhatsApp", "O robô travou ao ler uma mensagem do WhatsApp"],
  ["Erro ao processar comprovante", `${COMPROVANTE} deu erro na leitura`],
  ["Erro ao baixar comprovante", `${COMPROVANTE} não abriu`],
  ["Download comprovante falhou", `${COMPROVANTE} não abriu`],
  ["Comprovante sem base64", `${COMPROVANTE} não abriu`],
  ["Comprovante Pix sem pedido", `${COMPROVANTE} chegou, mas não havia pedido esperando pagamento`],
  ["Comprovante Pix reutilizado", `${COMPROVANTE} já tinha sido usado antes`],
  ["Comprovante Pix anterior", `${COMPROVANTE} era mais antigo que o pedido`],
  ["Comprovante Pix marcado como", `${COMPROVANTE} ficou marcado para a equipe conferir`],
  ["WhatsApp connection.update: connected", "O WhatsApp conectou"],
  ["WhatsApp connection.update: disconnected", "O WhatsApp desconectou"],
  ["WhatsApp connection.update", "A conexão do WhatsApp mudou"],
  ["Pix confirmado automaticamente", "Um Pix foi confirmado sozinho"],
  ["Pix texto confirmado", "Um Pix foi confirmado pelo texto do comprovante"],
  ["Canário WhatsApp: roundtrip_ok", "O teste do WhatsApp deu certo"],
  ["Canário WhatsApp: transporte inconclusivo", "Não deu para saber se a mensagem de teste do WhatsApp saiu"],
  ["Canário WhatsApp: falha ao processar inbound", "O teste do WhatsApp deu erro ao ler a resposta"],
  ["Canário WhatsApp", "O teste do WhatsApp deixou um aviso"],
];

/** Frase comum para o registro; `null` quando o sistema não conhece a mensagem. */
export function traduzirLog(mensagem: string): string | null {
  return FRASES.find(([inicio]) => mensagem.startsWith(inicio))?.[1] ?? null;
}

export type LogJunto = { nivel: LogSistema["nivel"]; frase: string; vezes: number; ultima: string; suporte: string };

/** Junta anotações iguais numa linha só, da mais nova para a mais antiga. */
export function juntarLogs(logs: LogSistema[]): LogJunto[] {
  const juntos = new Map<string, LogJunto>();
  for (const l of logs) {
    const traduzida = traduzirLog(l.mensagem);
    const frase = traduzida ?? l.mensagem;
    const chave = `${l.nivel}|${frase}`;
    const ja = juntos.get(chave);
    if (!ja) juntos.set(chave, { nivel: l.nivel, frase, vezes: 1, ultima: l.data, suporte: [traduzida && l.mensagem, l.detalhe].filter(Boolean).join(" · ") });
    else {
      ja.vezes++;
      if (Date.parse(l.data) > Date.parse(ja.ultima)) ja.ultima = l.data;
    }
  }
  return [...juntos.values()].sort((a, b) => Date.parse(b.ultima) - Date.parse(a.ultima));
}
