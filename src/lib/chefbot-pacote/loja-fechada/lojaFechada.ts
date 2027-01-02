// Loja fechada e bloqueios — módulo puro (pacote ChefBot, área 6).
//
// Regras (aprovadas por Lucas, ver ~/workspace/chefbot/palavras-desistencia.md):
// - Fora do horário / fechar agora / feriado: avisa UMA vez, sem link, e
//   fica quieto nas insistências (qualquer tipo de entrada).
// - Cozinha/entrega e intenção urgente (área 5) continuam normais mesmo
//   com a loja fechada. Quem já tinha itens na sacola pode continuar.
// - Atendente assumiu: robô quieto.
// - Número bloqueado no painel: robô TOTALMENTE quieto — sem link, sem
//   aviso ao atendente, sem contar insistência. Desbloqueou, volta normal.
// - Endereço/horário da loja: aberto responde curto + link, sem atendente;
//   fechado avisa fechado sem link (mesma regra de uma vez só).
// - Horário inválido: NÃO inventa horário reserva (o código atual cai no
//   padrão 18h–23h); avisa fechado sem faixa de horário.
//
// O horário em si reaproveita a regra única existente
// (src/lib/horarioFuncionamento.ts): minutos, madrugada até 3h, 24h,
// fuso America/Sao_Paulo. Aqui só entram as decisões novas.

import {
  descreverSemana,
  formatarHora,
  horarioParaSalvar,
  lerDiasDiferentes,
  lerHorario,
  lerSemana,
  type ConfigHorario,
  type Horario,
  type HorarioSalvo,
} from "../../horarioFuncionamento";

export const FUSO_LOJA = "America/Sao_Paulo";
/** Virada do expediente: antes disso ainda é "madrugada do dia anterior". */
const VIRADA_MIN = 3 * 60;
const DIA_MS = 24 * 60 * 60 * 1000;

// ---------------------------------------------------------------- tipos

export type TipoEntrada =
  | "texto" | "audio" | "foto" | "pdf" | "documento" | "figurinha"
  | "localizacao" | "video" | "gif" | "contato" | "reacao" | "enquete"
  | "chamada" | "outro";

/** Traduz o tipo cru da Evolution/Baileys (ou um nome simples) p/ TipoEntrada. */
export function normalizarTipoEntrada(bruto: unknown): TipoEntrada {
  const t = String(bruto ?? "").toLowerCase();
  if (!t) return "outro";
  if (/(^|[^a-z])(texto|text)([^a-z]|$)|conversation|extendedtext/.test(t)) return "texto";
  if (/audio|ptt|voice/.test(t)) return "audio";
  if (/sticker|figurinha/.test(t)) return "figurinha";
  if (/location|localiza/.test(t)) return "localizacao";
  if (/video|vídeo/.test(t)) return "video";
  if (/gif/.test(t)) return "gif";
  if (/image|foto|photo|picture/.test(t)) return "foto";
  if (/pdf/.test(t)) return "pdf";
  if (/document|arquivo|file/.test(t)) return "documento";
  if (/contact|contato|vcard/.test(t)) return "contato";
  if (/reaction|rea[cç][aã]o/.test(t)) return "reacao";
  if (/poll|enquete/.test(t)) return "enquete";
  if (/call|chamada|liga[cç][aã]o/.test(t)) return "chamada";
  return "outro";
}

export type FecharAgora = {
  ativo: boolean;
  /** Quando o dono apertou "fechar agora" (ms). Novo aperto = novo aviso. */
  desde?: number;
  /** Motivo interno do painel; NÃO vai para o cliente. */
  motivo?: string;
};

/**
 * Exceção de uma data (feriado ou dia fechado / horário especial).
 * `data` é o dia em que o turno COMEÇA: feriado dia 25 com turno
 * 18h–1h30 fecha também a madrugada do dia 26, mas não corta a
 * madrugada do dia 25 (que é o turno do dia 24).
 */
export type ExcecaoData = {
  data: string; // "2026-12-25"
  tipo: "feriado" | "fechado" | "horario-especial";
  /** Nome público opcional, ex.: "Natal". Só este vai para o cliente. */
  motivoPublico?: string;
  /** Só para tipo "horario-especial". Inválido = fechado, sem inventar. */
  horarioEspecial?: Partial<HorarioSalvo> | null;
};

export type ConfigLoja = {
  /** Config salva da loja: horário único ou por dia + dias diferentes. */
  horario?: ConfigHorario | null;
  fecharAgora?: FecharAgora | boolean | null;
  excecoes?: ExcecaoData[] | null;
  nomeLoja?: string;
  enderecoLoja?: string;
  linkCardapio?: string;
};

export type EstadoLoja =
  | "aberta"
  | "fechada-horario"
  | "fechada-agora"
  | "fechada-feriado"
  | "fechada-excecao"
  | "horario-invalido";

export type AvaliacaoLoja = {
  estado: EstadoLoja;
  aberta: boolean;
  /** Horário válido vigente (especial do dia, se houver); null se inválido. */
  horario: Horario | null;
  /**
   * "das 18h às 23h" / "24 horas"; null quando não dá para afirmar.
   * É a faixa do DIA: em dia de horário especial (antes, durante ou logo
   * depois do turno especial) é a faixa especial, não a normal.
   */
  faixaHorario: string | null;
  /** Hoje vale horário especial válido (a faixa acima é a especial). */
  especialHoje: boolean;
  /** Quando este fechamento contínuo começou (ms); null sem como saber. */
  inicioPeriodoFechadoMs: number | null;
  proximaAberturaMs: number | null;
  /** "hoje às 18h" / "amanhã às 18h" / "dia 26/12 às 18h"; null sem previsão. */
  proximaAberturaTexto: string | null;
  /** Mensagem de fechado pronta, SEM link; null quando aberta. */
  mensagemFechado: string | null;
  /**
   * Identidade deste período fechado. Guardar por número e passar de
   * volta em `chaveAvisoFechadoGuardada`. A comparação
   * (`jaAvisadoNesteFechamento`, com a config atual) NÃO trata a
   * abertura prevista como abertura de verdade: se a config atual
   * mostra um turno aberto entre o fechamento avisado e o início do
   * fechamento atual (soltou o "fechar agora" cedo, removeu o feriado,
   * corrigiu o horário, estendeu o especial), é fechamento NOVO e
   * avisa de novo — inclusive quando a chave guardada não tinha fim
   * previsto (sem fim não vale como infinito). Trocar só o MOTIVO sem
   * reabrir (horário 23h30 → fechar agora 23h40 → solta 23h50) segue
   * um aviso só, e "fechar agora" segurando além da abertura e
   * soltando de manhã também. Limite honesto: o módulo não sabe a
   * hora em que o dono soltou/removeu/corrigiu; se ele só soltou
   * depois do fechamento pelo horário, o cliente pode receber um
   * segundo aviso naquela noite — preferimos avisar a calar um
   * fechamento novo (zero aviso é pior que aviso repetido).
   * Formato: `fechado:v3:<família>:<início>:<fim>:<confirmadoEm>:<id>`
   * (início/fim vazios = sem previsão; confirmadoEm = quando avisou ou
   * renovou na insistência quieta); chaves `fechado:v2:` e antigas
   * `abre:`/`agora:`/`sem-previsao:` também são entendidas.
   */
  chavePeriodoFechado: string | null;
  /** Quanto tempo guardar a chave (segundos), até a próxima abertura. */
  ttlAvisoSegundos: number | null;
};

// ------------------------------------------------------------ datas (SP)

type PartesLocais = { data: string; minuto: number };

const formatadorLocal = new Intl.DateTimeFormat("en-CA", {
  timeZone: FUSO_LOJA, year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

export function partesLocais(agoraMs: number): PartesLocais {
  const partes = formatadorLocal.formatToParts(agoraMs);
  const pegar = (tipo: string) => partes.find((p) => p.type === tipo)?.value ?? "";
  return {
    data: `${pegar("year")}-${pegar("month")}-${pegar("day")}`,
    minuto: Number(pegar("hour")) * 60 + Number(pegar("minute")),
  };
}

const DATA_RE = /^\d{4}-\d{2}-\d{2}$/;

export function dataValida(data: unknown): data is string {
  if (typeof data !== "string" || !DATA_RE.test(data)) return false;
  const [a, m, d] = data.split("-").map(Number);
  const dt = new Date(Date.UTC(a, m - 1, d));
  return dt.getUTCFullYear() === a && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function somarDias(data: string, dias: number): string {
  const [a, m, d] = data.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, d + dias)).toISOString().slice(0, 10);
}

function diferencaDias(de: string, ate: string): number {
  const ms = (s: string) => {
    const [a, m, d] = s.split("-").map(Number);
    return Date.UTC(a, m - 1, d);
  };
  return Math.round((ms(ate) - ms(de)) / DIA_MS);
}

/** Instante (ms) de um minuto do dia local; minuto pode passar de 1440. */
export function instanteLocal(data: string, minutoDoDia: number): number {
  const [a, m, d] = data.split("-").map(Number);
  const chuteUtc = Date.UTC(a, m - 1, d, 0, minutoDoDia);
  // Deslocamento do fuso naquele instante, via Intl (sem tabela fixa).
  const deslocamento = (ts: number) => {
    const p = partesLocais(ts);
    const [pa, pm, pd] = p.data.split("-").map(Number);
    return Date.UTC(pa, pm - 1, pd, 0, p.minuto) - Math.floor(ts / 60000) * 60000;
  };
  let ts = chuteUtc - deslocamento(chuteUtc);
  ts = chuteUtc - deslocamento(ts); // refina perto de viradas de fuso
  return ts;
}

function textoHora(minuto: number): string {
  if (minuto === 0 || minuto === 1440) return "à meia-noite";
  return `às ${formatarHora(minuto)}`;
}

export function faixaDoHorario(horario: Horario): string {
  if (horario.inicio === 0 && horario.fim === 1440) return "24 horas";
  return `das ${formatarHora(horario.inicio)} às ${formatarHora(horario.fim)}`;
}

/** "das 18h às 23h" se todo dia é igual; senão diz os dias ("segunda a sábado, das…"). */
function faixaNormal(config: ConfigLoja): string | null {
  const semana = lerSemana(config.horario);
  const primeiro = semana?.find(Boolean);
  if (!semana || !primeiro) return null;
  if (semana.every((d) => d?.inicio === primeiro.inicio && d.fim === primeiro.fim)) return faixaDoHorario(primeiro);
  const texto = descreverSemana(semana);
  return texto[0].toLowerCase() + texto.slice(1);
}

// ------------------------------------------------------------- avaliação

type Turno = {
  data: string; // dia em que o turno começa
  excecao: ExcecaoData | null;
  horario: Horario | null; // efetivo (especial ou normal)
  especialInvalido: boolean;
  inicioMs: number | null;
  fimMs: number | null;
};

/** Horário normal daquele dia da semana; null = dia sem expediente ou config inválida. */
function horarioDoDia(config: ConfigLoja, data: string): Horario | null {
  return lerSemana(config.horario)?.[new Date(`${data}T12:00:00Z`).getUTCDay()] ?? null;
}

/** Exceção que vale na data: a do painel/dia diferente ou o dia da semana marcado como fechado. */
function excecaoEm(config: ConfigLoja, excecoes: Map<string, ExcecaoData>, data: string): ExcecaoData | undefined {
  const propria = excecoes.get(data);
  if (propria) return propria;
  const semana = lerSemana(config.horario);
  return semana?.some(Boolean) && !horarioDoDia(config, data) ? { data, tipo: "fechado" } : undefined;
}

function excecoesValidas(config: ConfigLoja): Map<string, ExcecaoData> {
  const mapa = new Map<string, ExcecaoData>();
  for (const d of lerDiasDiferentes(config.horario) ?? []) {
    mapa.set(d.data, d.horario
      ? { data: d.data, tipo: "horario-especial", horarioEspecial: horarioParaSalvar(d.horario) }
      : { data: d.data, tipo: "fechado" });
  }
  for (const e of config.excecoes ?? []) {
    if (e && dataValida(e.data)) mapa.set(e.data, e); // última da data vence
  }
  return mapa;
}

/** Dias à frente varridos atrás da próxima abertura (recesso longo). */
const VARREDURA_DIAS = 62;

function montarTurnos(config: ConfigLoja, hoje: string, ateDias = 14): Turno[] {
  const semana = lerSemana(config.horario);
  const excecoes = excecoesValidas(config);
  const turnos: Turno[] = [];
  for (let i = -1; i <= ateDias; i++) {
    const data = somarDias(hoje, i);
    const excecao = excecaoEm(config, excecoes, data) ?? null;
    const base = horarioDoDia(config, data);
    let horario = base;
    let especialInvalido = false;
    if (excecao?.tipo === "horario-especial") {
      horario = lerHorario(excecao.horarioEspecial);
      especialInvalido = horario === null;
    }
    // Janela do turno: com exceção fechada/inválida usa o horário normal
    // só para saber a que turno o instante pertence (nunca p/ prometer).
    const janela = horario ?? base ?? semana?.find(Boolean) ?? null;
    turnos.push({
      data, excecao, horario, especialInvalido,
      inicioMs: janela ? instanteLocal(data, janela.inicio) : null,
      fimMs: janela ? instanteLocal(data, janela.fim) : null,
    });
  }
  return turnos;
}

function textoProximaAbertura(hoje: string, turno: Turno): string {
  const dias = diferencaDias(hoje, turno.data);
  const quando = dias <= 0 ? "hoje" : dias === 1 ? "amanhã" : `dia ${turno.data.slice(8, 10)}/${turno.data.slice(5, 7)}`;
  return `${quando} ${textoHora(turno.horario!.inicio)}`;
}

/** Turno que abre de verdade (não é feriado/fechado nem especial inválido). */
function turnoAbre(t: Turno): boolean {
  return t.horario !== null && !t.especialInvalido
    && t.excecao?.tipo !== "feriado" && t.excecao?.tipo !== "fechado";
}

/** Exceção que fecha o dia (especial válido abre, não entra). */
function excecaoFecha(e: ExcecaoData | undefined): boolean {
  if (!e) return false;
  if (e.tipo === "feriado" || e.tipo === "fechado") return true;
  return e.tipo === "horario-especial" && lerHorario(e.horarioEspecial) === null;
}

/**
 * Início do fechamento contínuo atual: fim do último turno que abriu de
 * verdade. Num recesso longo (feriados seguidos), anda para trás pela
 * sequência de exceções até o último dia aberto — o início fica estável
 * dia após dia, mesmo com recesso maior que a varredura de turnos.
 */
function inicioFechamentoContinuo(
  config: ConfigLoja, turnos: Turno[], hoje: string, agoraMs: number,
): number | null {
  let inicio: number | null = null;
  for (const t of turnos) {
    if (turnoAbre(t) && t.fimMs !== null && t.fimMs <= agoraMs) {
      inicio = Math.max(inicio ?? 0, t.fimMs);
    }
  }
  // Sequência de dias fechados terminando hoje (ou ontem, se hoje ainda
  // não abriu): o fechamento começou no fim do turno anterior a ela.
  const excecoes = excecoesValidas(config);
  const turnoHoje = turnos.find((t) => t.data === hoje);
  let fimSequencia: string | null = null;
  const excecaoDe = (data: string) => excecaoEm(config, excecoes, data);
  if (excecaoFecha(excecaoDe(hoje))) fimSequencia = hoje;
  else if (excecaoFecha(excecaoDe(somarDias(hoje, -1)))
    && (turnoHoje?.inicioMs == null || agoraMs < turnoHoje.inicioMs)) {
    fimSequencia = somarDias(hoje, -1);
  }
  if (fimSequencia) {
    let comeco = fimSequencia;
    while (excecaoFecha(excecaoDe(somarDias(comeco, -1)))) comeco = somarDias(comeco, -1);
    const diaAnterior = somarDias(comeco, -1);
    const excecaoAnterior = excecaoDe(diaAnterior);
    const horarioAnterior = excecaoAnterior?.tipo === "horario-especial"
      ? lerHorario(excecaoAnterior.horarioEspecial)
      : horarioDoDia(config, diaAnterior);
    const inicioSequencia = horarioAnterior
      ? instanteLocal(diaAnterior, horarioAnterior.fim)
      : instanteLocal(comeco, 0);
    inicio = inicio === null ? inicioSequencia : Math.min(inicio, inicioSequencia);
  }
  return inicio;
}

// ------------------------------------------------- chave do período

type FamiliaFechamento = "horario" | "agora" | "feriado" | "excecao" | "invalido";
type ChavePeriodo = {
  familia: FamiliaFechamento;
  inicio: number | null; // null = desde sempre / não dá para saber
  fim: number | null; // próxima abertura prevista; null = sem previsão
  /** Quando avisou/renovou (ms); null em chaves antigas. */
  confirmadoEm: number | null;
  identidade: string; // agora: desde; invalido: config; resto: ""
};

function montarChavePeriodo(c: ChavePeriodo): string {
  return `fechado:v3:${c.familia}:${c.inicio ?? ""}:${c.fim ?? ""}:${c.confirmadoEm ?? ""}:${encodeURIComponent(c.identidade)}`;
}

function lerChavePeriodo(bruta: string | null | undefined): ChavePeriodo | null {
  if (!bruta) return null;
  const v3 = /^fechado:v3:(horario|agora|feriado|excecao|invalido):(\d*):(\d*):(\d*):(.*)$/.exec(bruta);
  if (v3) {
    return {
      familia: v3[1] as FamiliaFechamento,
      inicio: v3[2] ? Number(v3[2]) : null,
      fim: v3[3] ? Number(v3[3]) : null,
      confirmadoEm: v3[4] ? Number(v3[4]) : null,
      identidade: decodeURIComponent(v3[5] ?? ""),
    };
  }
  const v2 = /^fechado:v2:(horario|agora|feriado|excecao|invalido):(\d*):(\d*):(.*)$/.exec(bruta);
  if (v2) {
    return {
      familia: v2[1] as FamiliaFechamento,
      inicio: v2[2] ? Number(v2[2]) : null,
      fim: v2[3] ? Number(v2[3]) : null,
      confirmadoEm: null,
      identidade: decodeURIComponent(v2[4] ?? ""),
    };
  }
  // Chaves do formato anterior (guardadas antes desta correção).
  const abre = /^abre:(\d+)$/.exec(bruta);
  if (abre) return { familia: "horario", inicio: null, fim: Number(abre[1]), confirmadoEm: null, identidade: "" };
  const agora = /^agora:(.+)$/.exec(bruta);
  if (agora) {
    const desde = /^\d+$/.test(agora[1]) ? Number(agora[1]) : null;
    // Sem o fim guardado, limita a 1 dia: cobre a troca de motivo na
    // mesma noite sem calar o fechamento da noite seguinte.
    return { familia: "agora", inicio: desde, fim: desde === null ? null : desde + DIA_MS, confirmadoEm: desde, identidade: agora[1] };
  }
  const semPrevisao = /^sem-previsao:(\d{4}-\d{2}-\d{2}):(.*)$/.exec(bruta);
  if (semPrevisao) {
    return { familia: "invalido", inicio: instanteLocal(semPrevisao[1], 0), fim: null, confirmadoEm: null, identidade: semPrevisao[2] };
  }
  return null;
}

/** Turnos (pela config ATUAL) que cobrem o intervalo [deMs, ateMs]. */
function turnosEntre(config: ConfigLoja, deMs: number, ateMs: number): Turno[] {
  if (ateMs <= deMs) return [];
  // TTL da chave é no máximo 90 dias; 400 é teto de segurança.
  const de = Math.max(deMs, ateMs - 400 * DIA_MS);
  const dataDe = partesLocais(de).data;
  const dias = diferencaDias(dataDe, partesLocais(ateMs).data);
  return montarTurnos(config, dataDe, dias);
}

/**
 * Houve turno aberto (pela config atual) entre o fechamento avisado e
 * o início do fechamento atual? Conta turno que terminou dentro da
 * janela e turno que começou dentro dela (ex.: apertou "fechar agora"
 * no meio de um turno que só existe depois da correção do horário).
 * Turno que já tinha acabado quando o fechamento avisado começou, ou
 * que é feriado/fechado na config atual, não conta.
 */
function houveTurnoAbertoEntre(config: ConfigLoja, deMs: number, ateMs: number): boolean {
  return turnosEntre(config, deMs, ateMs).some(
    (t) => turnoAbre(t) && t.inicioMs !== null && t.fimMs !== null
      && t.fimMs > deMs && t.inicioMs < ateMs
      && (t.fimMs <= ateMs || t.inicioMs > deMs),
  );
}

/** Alguma abertura prevista caiu em (deMs, ateMs] pela config atual? */
function houveAberturaEntre(config: ConfigLoja, deMs: number, ateMs: number): boolean {
  return turnosEntre(config, deMs, ateMs).some(
    (t) => turnoAbre(t) && t.inicioMs !== null && t.inicioMs > deMs && t.inicioMs <= ateMs,
  );
}

/**
 * Já avisou neste fechamento contínuo?
 *
 * A abertura PREVISTA guardada na chave não é prova de que a loja
 * ficou fechada até lá: o dono pode soltar o "fechar agora" cedo,
 * remover o feriado, corrigir o horário ou estender o especial, a
 * loja reabre e fecha de novo dentro do intervalo previsto — e esse
 * fechamento novo tem que avisar. Por isso, com `contexto` (config
 * atual + agora, sempre passado por `decidirEntrada`), a pergunta é:
 * a config atual mostra um turno aberto entre o fechamento avisado e
 * o início do fechamento atual? Se sim, reabriu: avisa de novo.
 * Chave guardada SEM fim previsto também não cala o futuro: sem fim
 * não é infinito — durante o recesso o início é estável (quieto),
 * mas depois de reabrir e fechar o início muda / há turno aberto
 * entre um e outro (avisa).
 *
 * Segue quieto na troca só de motivo sem reabrir (horário → fechar
 * agora → horário; feriado ↔ fechar agora com o feriado ainda na
 * config; inválido ↔ fechar agora com a mesma config) e no "fechar
 * agora" segurando além de uma abertura prevista e soltando de
 * manhã (cliente chega antes da abertura de hoje e houve abertura
 * prevista entre o aperto e o início deste fechamento: a loja nunca
 * reabriu de verdade nesse meio). Novo aperto de "fechar agora"
 * (desde novo) e config inválida nova também avisam.
 *
 * Limite: sem saber a hora em que soltou/removeu/corrigiu, soltar só
 * depois do fechamento pelo horário é indistinguível de soltar cedo
 * e reabrir; nesses casos avisa de novo (pode repetir uma vez)
 * em vez de calar um fechamento novo.
 */
export function jaAvisadoNesteFechamento(
  chaveGuardada: string | null | undefined,
  chaveAtual: string | null | undefined,
  contexto?: { config: ConfigLoja; agoraMs: number },
): boolean {
  if (!chaveGuardada || !chaveAtual) return false;
  if (chaveGuardada === chaveAtual) return true;
  const g = lerChavePeriodo(chaveGuardada);
  const a = lerChavePeriodo(chaveAtual);
  if (!g || !a) return false;
  if (g.familia === a.familia && (g.familia === "agora" || g.familia === "invalido")) {
    // Novo aperto / config inválida nova avisa; mesmo aperto/config
    // (incl. "fechar agora" sem `desde`, config antiga) não repete.
    return g.identidade === a.identidade;
  }
  if (g.inicio !== null && g.inicio === a.inicio) {
    // Mesmo início contínuo: quieto (véspera → feriado → manhã,
    // recesso durante, especial encerrado → manhã). Exceção: chave
    // guardada sem fim previsto e agora outra família COM fim — a
    // abertura nunca foi prevista no aviso (ex.: recesso >62 dias,
    // cliente volta na manhã do dia em que reabre): avisa.
    if (g.fim === null && a.fim !== null && g.familia !== a.familia && a.familia !== "agora") return false;
    return true;
  }
  const de = g.inicio ?? g.confirmadoEm;
  const ate = a.inicio ?? contexto?.agoraMs ?? a.confirmadoEm;
  if (contexto && de !== null && ate !== null && ate > de
    && houveTurnoAbertoEntre(contexto.config, de, ate)) {
    // Reabriu entre um fechamento e outro — salvo "fechar agora"
    // segurando além da abertura e soltando de manhã: cliente antes
    // da abertura de hoje e uma abertura prevista caiu entre o
    // aperto e o início deste fechamento (nunca reabriu de verdade).
    const desde = g.familia === "agora" && /^\d+$/.test(g.identidade)
      ? Number(g.identidade) : null;
    if (desde !== null && a.inicio !== null && a.fim !== null
      && partesLocais(a.fim).data === partesLocais(contexto.agoraMs).data
      && houveAberturaEntre(contexto.config, desde, a.inicio)) return true;
    return false;
  }
  if (!contexto && g.inicio !== null && a.inicio !== null && a.inicio > g.inicio
    && a.familia !== "agora") {
    // Sem config p/ conferir turno: início agendado que avançou é
    // fechamento novo (soltou cedo/removeu feriado/estendeu especial).
    return false;
  }
  if (g.fim === null && a.fim !== null) {
    // Guardada sem previsão, atual com previsão, sem turno aberto
    // entre os dois: troca de motivo durante o mesmo fechamento
    // (recesso sem previsão → fechar agora perto do fim) fica quieta.
    // Mas inválido corrigido + novo aperto é fechamento novo.
    if (g.familia === "invalido" && a.familia === "agora") return false;
    if (!contexto && a.familia !== "agora") return false;
    if (de === null) return false;
    return true;
  }
  if (a.fim === null || g.fim === null) {
    // Atual sem previsão (ou os dois) e nenhum turno aberto entre:
    // troca de motivo durante o mesmo fechamento, quieto.
    return true;
  }
  const inicioG = g.inicio ?? Number.NEGATIVE_INFINITY;
  const inicioA = a.inicio ?? Number.NEGATIVE_INFINITY;
  return inicioG < a.fim && inicioA < g.fim;
}

export function avaliarLoja(config: ConfigLoja, agoraMs: number): AvaliacaoLoja {
  const { data: hoje, minuto } = partesLocais(agoraMs);
  const base = horarioDoDia(config, hoje);
  const fecharAgora = config.fecharAgora === true
    ? { ativo: true } as FecharAgora
    : (config.fecharAgora || null);

  let turnos = montarTurnos(config, hoje);
  const achar = () => ({
    turnoAtual: turnos.find(
      (t) => t.inicioMs !== null && t.fimMs !== null && agoraMs >= t.inicioMs && agoraMs < t.fimMs,
    ) ?? null,
    proximoTurno: turnos.find((t) => t.inicioMs !== null && agoraMs < t.inicioMs) ?? null,
    // Próxima abertura de verdade: pula feriado/fechado/especial inválido.
    proximaAbertura: turnos.find(
      (t) => t.inicioMs !== null && agoraMs < t.inicioMs && turnoAbre(t),
    ) ?? null,
  });
  let { turnoAtual, proximoTurno, proximaAbertura } = achar();
  if (!proximaAbertura) {
    // Recesso longo: varre mais longe antes de dizer "sem previsão"
    // (férias coletivas passam de 14 dias fácil).
    turnos = montarTurnos(config, hoje, VARREDURA_DIAS);
    ({ turnoAtual, proximoTurno, proximaAbertura } = achar());
  }

  const turnoHoje = turnos.find((t) => t.data === hoje) ?? null;
  const especialHojeTurno = turnoHoje?.excecao?.tipo === "horario-especial" && turnoHoje.horario
    ? turnoHoje : null;
  // Faixa do DIA: especial de hoje manda (antes, durante e logo depois
  // do turno especial); sem especial, a normal. Especial inválido hoje
  // não inventa faixa.
  const especialHoje = especialHojeTurno !== null
    || (turnoAtual?.excecao?.tipo === "horario-especial" && turnoAtual.horario !== null);
  const faixa = especialHojeTurno
    ? faixaDoHorario(especialHojeTurno.horario!)
    : turnoAtual?.excecao?.tipo === "horario-especial" && turnoAtual.horario
      ? faixaDoHorario(turnoAtual.horario)
      : turnoHoje?.especialInvalido && !(turnoAtual && turnoAtual.data !== hoje)
        ? null
        : faixaNormal(config);
  const aberturaTexto = proximaAbertura ? textoProximaAbertura(hoje, proximaAbertura) : null;
  const aberturaMs = proximaAbertura?.inicioMs ?? null;
  const inicioContinuo = inicioFechamentoContinuo(config, turnos, hoje, agoraMs);
  const horarioVigente = turnoAtual?.horario ?? especialHojeTurno?.horario
    ?? proximoTurno?.horario ?? base;

  const montar = (
    estado: EstadoLoja, mensagemFechado: string | null,
    periodo?: { familia: FamiliaFechamento; inicio: number | null; identidade?: string },
  ): AvaliacaoLoja => {
    const aberta = estado === "aberta";
    let chave: string | null = null;
    let ttl: number | null = null;
    let inicioPeriodo: number | null = null;
    if (!aberta && periodo) {
      inicioPeriodo = periodo.inicio;
      chave = montarChavePeriodo({
        familia: periodo.familia, inicio: periodo.inicio, fim: aberturaMs,
        confirmadoEm: agoraMs, identidade: periodo.identidade ?? "",
      });
      // TTL passa da próxima abertura: se o motivo mudar depois dela
      // sem a loja abrir (fechar agora segurando), a chave ainda está
      // lá p/ comparar o intervalo e não repetir o aviso.
      ttl = aberturaMs !== null
        ? Math.min(90 * 24 * 3600, Math.max(7 * 24 * 3600, Math.ceil((aberturaMs - agoraMs) / 1000) + 7 * 24 * 3600))
        : periodo.familia === "invalido" ? 7 * 24 * 3600 : 90 * 24 * 3600;
    }
    return {
      estado, aberta,
      horario: horarioVigente,
      faixaHorario: faixa,
      especialHoje,
      inicioPeriodoFechadoMs: inicioPeriodo,
      proximaAberturaMs: aberta ? null : aberturaMs,
      proximaAberturaTexto: aberta ? null : aberturaTexto,
      mensagemFechado, chavePeriodoFechado: chave, ttlAvisoSegundos: ttl,
    };
  };

  // 1) Fechar agora (emergência) vence tudo, sem prometer hora de voltar.
  if (fecharAgora?.ativo) {
    const linhas = ["Olá! Estamos fechados no momento."];
    if (faixa) linhas.push(especialHoje
      ? `Hoje nosso horário especial é ${faixa}.`
      : `Nosso horário normal é ${faixa}.`);
    const abertoPeloHorario = turnoAtual !== null && turnoAbre(turnoAtual);
    const inicio = fecharAgora.desde !== undefined
      ? Math.min(fecharAgora.desde, agoraMs)
      : abertoPeloHorario ? agoraMs : inicioContinuo;
    return montar("fechada-agora", linhas.join("\n"), {
      familia: "agora", inicio,
      identidade: fecharAgora.desde !== undefined ? String(fecharAgora.desde) : "sem-desde",
    });
  }

  // 2) Dentro da janela de um turno.
  if (turnoAtual) {
    const e = turnoAtual.excecao;
    if (e?.tipo === "feriado" || e?.tipo === "fechado") {
      return montar(e.tipo === "feriado" ? "fechada-feriado" : "fechada-excecao",
        mensagemExcecao(e, aberturaTexto),
        { familia: e.tipo === "feriado" ? "feriado" : "excecao", inicio: inicioContinuo });
    }
    if (turnoAtual.especialInvalido) {
      return montar("horario-invalido", mensagemSemHorario(), {
        familia: "invalido", inicio: inicioContinuo,
        identidade: JSON.stringify(config.horario ?? null),
      });
    }
    return montar("aberta", null);
  }

  // 3) Fora da janela. Horário especial de HOJE já encerrado: já abriu
  //    e fechou — nunca "ainda não abrimos", e a faixa é a especial.
  if (especialHojeTurno && especialHojeTurno.fimMs !== null && agoraMs >= especialHojeTurno.fimMs) {
    const linhas = [aberturaTexto
      ? `Olá! Já encerramos por hoje. Abrimos ${aberturaTexto}.`
      : "Olá! Já encerramos por hoje."];
    if (faixa) linhas.push(`Hoje nosso horário especial foi ${faixa}.`);
    return montar("fechada-horario", linhas.join("\n"),
      { familia: "horario", inicio: especialHojeTurno.fimMs });
  }

  // Especial inválido de hoje fecha o dia todo, sem inventar horário.
  if (turnoHoje?.especialInvalido) {
    return montar("horario-invalido", mensagemSemHorario(), {
      familia: "invalido", inicio: inicioContinuo,
      identidade: JSON.stringify(config.horario ?? null),
    });
  }

  // 4) Exceção do próximo turno só manda no motivo se for HOJE. Feriado
  //    ou especial de amanhã não antecipa a frase na véspera: quem
  //    fechou esta noite foi o horário (a abertura já pula o feriado).
  const e = proximoTurno?.data === hoje ? proximoTurno.excecao : null;
  if (e?.tipo === "feriado" || e?.tipo === "fechado") {
    return montar(e.tipo === "feriado" ? "fechada-feriado" : "fechada-excecao",
      mensagemExcecao(e, aberturaTexto),
      { familia: e.tipo === "feriado" ? "feriado" : "excecao", inicio: inicioContinuo });
  }
  if (!base && !proximoTurno?.horario) {
    // Horário inválido/ausente: fechado, sem inventar faixa reserva.
    // Chave estável (sem o dia): não reavisa todo dia.
    return montar("horario-invalido", mensagemSemHorario(), {
      familia: "invalido", inicio: inicioContinuo,
      identidade: JSON.stringify(config.horario ?? null),
    });
  }
  if (e?.tipo === "horario-especial" && proximoTurno?.horario) {
    const linhas = [`Olá! ${capitalizar(aberturaTexto ?? "")} abrimos (horário especial).`];
    if (faixa) linhas.push(`Hoje nosso horário especial é ${faixa}.`);
    return montar("fechada-excecao", linhas.join("\n"),
      { familia: "excecao", inicio: inicioContinuo });
  }

  // 5) Fechada pelo horário normal. Frase certa na madrugada: antes das
  //    3h o turno que acabou é o de ontem — "já encerramos, abrimos hoje",
  //    nunca "ainda não abrimos hoje" (erro do código atual pós-meia-noite).
  const horario = base ?? proximoTurno!.horario!;
  const turnoHojeEncerrado = turnoHoje !== null && turnoHoje.fimMs !== null
    && agoraMs >= turnoHoje.fimMs && turnoAbre(turnoHoje);
  const madrugada = minuto < VIRADA_MIN && minuto < horario.inicio;
  const jaEncerrou = turnoHojeEncerrado || madrugada || minuto >= horario.fim;
  const linhas: string[] = [];
  if (jaEncerrou) {
    const porHoje = aberturaTexto && !aberturaTexto.startsWith("hoje") ? " por hoje" : "";
    linhas.push(aberturaTexto
      ? `Olá! Já encerramos${porHoje}. Abrimos ${aberturaTexto}.`
      : `Olá! Já encerramos${porHoje}.`);
  } else {
    linhas.push(aberturaTexto
      ? `Olá! Ainda não abrimos. Abrimos ${aberturaTexto}.`
      : "Olá! Ainda não abrimos.");
  }
  if (faixa) linhas.push(`Nosso horário é ${faixa}.`);
  return montar("fechada-horario", linhas.join("\n"),
    { familia: "horario", inicio: inicioContinuo });
}

function capitalizar(s: string): string {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

function mensagemSemHorario(): string {
  // Sem faixa: não inventa horário que não está configurado certo.
  return "Olá! Estamos fechados no momento.";
}

function mensagemExcecao(e: ExcecaoData, aberturaTexto: string | null): string {
  // Motivo é texto do painel: tira link p/ manter o "fechado sem link".
  const motivo = e.motivoPublico?.replace(/https?:\/\/\S+|www\.\S+/gi, "").replace(/\s+/g, " ").trim();
  const cabeca = e.tipo === "feriado"
    ? `Olá! Estamos fechados neste feriado${motivo ? ` (${motivo})` : ""}.`
    : `Olá! Hoje estamos fechados${motivo ? ` (${motivo})` : ""}.`;
  return aberturaTexto ? `${cabeca}\nAbrimos ${aberturaTexto}.` : cabeca;
}

// ------------------------------------------------- endereço / horário

const normalizarTexto = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/** Pergunta de endereço/horário da loja (não é endereço de entrega). */
export function detectarPerguntaEnderecoHorario(texto: string): boolean {
  const t = ` ${normalizarTexto(texto ?? "")} `;
  const padroes = [
    /\b(onde|qual)\b[^?.!]*\b(fica|endereco|localizacao)\b/,
    /\bendereco da (loja|pizzaria)\b/,
    /\blocalizacao da (loja|pizzaria)\b/,
    /\bhorario (de funcionamento|da loja|da pizzaria|de voces)\b/,
    /\bque horas\b[^?.!]*\b(abre|abrem|fecha|fecham|funciona|funcionam)\b/,
    /\b(abre|fecha|abrem|fecham) que horas\b/,
    /\bate que horas\b[^?.!]*\b(funciona|funcionam|fica|ficam|aberto|abertos)\b/,
    /\b(esta|estao|ta|tao) abertos?\b/,
    /\bfunciona (hoje|amanha|no feriado)\b/,
  ];
  return padroes.some((p) => p.test(t));
}

/** Resposta curta de endereço/horário com link (só quando aberta). */
export function mensagemEnderecoHorario(config: ConfigLoja, avaliacao: AvaliacaoLoja): string {
  const linhas: string[] = [];
  const endereco = config.enderecoLoja?.trim();
  if (endereco) linhas.push(`Estamos na ${endereco}.`);
  if (avaliacao.faixaHorario === "24 horas") linhas.push("Funcionamos 24 horas.");
  else if (avaliacao.faixaHorario) linhas.push(avaliacao.especialHoje
    ? `Hoje nosso horário especial é ${avaliacao.faixaHorario}.`
    : `Nosso horário é ${avaliacao.faixaHorario}.`);
  const link = config.linkCardapio?.trim();
  if (link) linhas.push(link);
  return linhas.join("\n");
}

// ------------------------------------------------------------ bloqueios

/**
 * Telefone canônico p/ comparar painel x WhatsApp: só dígitos, com 55.
 * 10/11 dígitos é SEMPRE DDD+número — inclusive DDD 55 ("55 99999-9999"
 * vira "5555999999999", igual ao WhatsApp). Tira zero de operadora
 * ("0 11 99999-9999", "0 21 11 99999-9999") e o 00 internacional.
 * Número já guardado no formato errado antigo canoniza certo aqui.
 */
export function normalizarTelefone(bruto: unknown): string {
  let digitos = String(bruto ?? "").replace(/\D/g, "");
  if (digitos.startsWith("00") && digitos.length > 11) digitos = digitos.slice(2);
  if (digitos.startsWith("0")) {
    // 0+DDD+número (11/12) ou 0+operadora+DDD+número (13/14).
    if (digitos.length === 11 || digitos.length === 12) digitos = digitos.slice(1);
    else if (digitos.length === 13 || digitos.length === 14) digitos = digitos.slice(3);
  }
  if (digitos.length === 10 || digitos.length === 11) return `55${digitos}`;
  return digitos;
}

export function telefoneValidoParaBloqueio(bruto: unknown): boolean {
  const t = normalizarTelefone(bruto);
  // 55 + DDD (não começa com 0) + 8/9 dígitos.
  return (t.length === 12 || t.length === 13) && t.startsWith("55") && t[2] !== "0";
}

export type NumeroBloqueado = {
  telefone: string; // canônico
  bloqueadoEm?: number;
  motivo?: string; // interno, nunca vai ao cliente
};

export function estaBloqueado(
  telefone: unknown,
  bloqueados: readonly (NumeroBloqueado | string)[] | null | undefined,
): boolean {
  const alvo = normalizarTelefone(telefone);
  if (!alvo) return false;
  return (bloqueados ?? []).some(
    (b) => normalizarTelefone(typeof b === "string" ? b : b?.telefone) === alvo,
  );
}

/** Bloqueia (ou atualiza) sem duplicar. Puro: devolve lista nova. */
export function bloquearNumero(
  bloqueados: readonly NumeroBloqueado[] | null | undefined,
  telefone: unknown, agoraMs: number, motivo?: string,
): NumeroBloqueado[] {
  const canonico = normalizarTelefone(telefone);
  const resto = (bloqueados ?? []).filter((b) => normalizarTelefone(b.telefone) !== canonico);
  return [...resto, { telefone: canonico, bloqueadoEm: agoraMs, ...(motivo ? { motivo } : {}) }];
}

/** Desbloqueia: a partir daí o número volta ao fluxo normal. */
export function desbloquearNumero(
  bloqueados: readonly NumeroBloqueado[] | null | undefined,
  telefone: unknown,
): NumeroBloqueado[] {
  const alvo = normalizarTelefone(telefone);
  return (bloqueados ?? []).filter((b) => normalizarTelefone(b.telefone) !== alvo);
}

// ------------------------------------------------- controles do painel

export type ControlesLoja = {
  fecharAgora: FecharAgora;
  excecoes: ExcecaoData[];
  bloqueados: NumeroBloqueado[];
};

export function alternarFecharAgora(
  controles: ControlesLoja, fechar: boolean, agoraMs: number, motivo?: string,
): ControlesLoja {
  return {
    ...controles,
    fecharAgora: fechar
      ? { ativo: true, desde: agoraMs, ...(motivo ? { motivo } : {}) }
      : { ativo: false },
  };
}

/** Adiciona/substitui a exceção da data. Devolve erro simples ou null. */
export function definirExcecao(
  controles: ControlesLoja, excecao: ExcecaoData,
): { controles: ControlesLoja; erro: string | null } {
  if (!dataValida(excecao?.data)) return { controles, erro: "Escolha uma data certa." };
  if (excecao.tipo === "horario-especial" && !lerHorario(excecao.horarioEspecial)) {
    return { controles, erro: "Horário especial inválido. Fechamento depois da abertura; madrugada só até as 3h." };
  }
  const resto = controles.excecoes.filter((e) => e.data !== excecao.data);
  const excecoes = [...resto, excecao].sort((a, b) => a.data.localeCompare(b.data));
  return { controles: { ...controles, excecoes }, erro: null };
}

export function removerExcecao(controles: ControlesLoja, data: string): ControlesLoja {
  return { ...controles, excecoes: controles.excecoes.filter((e) => e.data !== data) };
}

// ------------------------------------------------------------- decisão

export type EntradaDecisao = {
  agoraMs: number;
  config: ConfigLoja;
  /** Tipo cru ou já normalizado; TODOS respeitam fechado/bloqueado. */
  tipoEntrada?: unknown;
  telefone?: unknown;
  bloqueados?: readonly (NumeroBloqueado | string)[] | null;
  /** Atendente assumiu a conversa: robô quieto. */
  atendenteAssumiu?: boolean;
  /** Pedido em cozinha/entrega: status continua normal mesmo fechado. */
  statusCozinhaEntrega?: boolean;
  /** Intenção urgente da área 5 (atendente/cancelar/mudar): fura o fechado. */
  intencaoUrgente?: boolean;
  /** Já tinha itens na sacola antes de fechar: pode continuar (regra atual). */
  temItensSacola?: boolean;
  /** Perguntou endereço/horário da loja. */
  perguntaEnderecoHorario?: boolean;
  /** Chave do período fechado já avisado a este número (guardada fora). */
  chaveAvisoFechadoGuardada?: string | null;
};

export type AcaoDecisao =
  | "seguir-normal"
  | "avisar-fechado-uma-vez"
  | "responder-endereco-horario"
  | "quieto";

export type DecisaoLoja = {
  acao: AcaoDecisao;
  motivo:
    | "numero-bloqueado" | "atendente-assumiu" | "status-cozinha-entrega"
    | "intencao-urgente" | "ja-tinha-itens" | "loja-aberta"
    | "endereco-horario" | "loja-fechada" | "insistencia-fechado";
  tipoEntrada: TipoEntrada;
  estadoLoja: EstadoLoja;
  /** Mensagem pronta p/ enviar; null = não enviar nada. */
  mensagem: string | null;
  incluirLink: boolean;
  /** Insistência p/ sequência do link: fechado/bloqueado NÃO conta. */
  contarInsistencia: boolean;
  avisarAtendente: boolean;
  /**
   * Guardar esta chave p/ este número (com o TTL) sempre que vier
   * preenchida — ao avisar E na insistência quieta, p/ renovar o fim
   * previsto/TTL se o fechamento se estender (ex.: fechar agora
   * segurando além da hora de abrir).
   */
  chaveAvisoParaGuardar: string | null;
  ttlAvisoSegundos: number | null;
  avaliacao: AvaliacaoLoja;
};

export function decidirEntrada(entrada: EntradaDecisao): DecisaoLoja {
  const avaliacao = avaliarLoja(entrada.config, entrada.agoraMs);
  const tipoEntrada = normalizarTipoEntrada(entrada.tipoEntrada ?? "texto");
  const base: Omit<DecisaoLoja, "acao" | "motivo"> = {
    tipoEntrada, estadoLoja: avaliacao.estado, mensagem: null,
    incluirLink: false, contarInsistencia: false, avisarAtendente: false,
    chaveAvisoParaGuardar: null, ttlAvisoSegundos: null, avaliacao,
  };

  // 1) Bloqueado: totalmente quieto. Vence até status/urgente — bloqueio
  //    é decisão do painel contra abuso; desbloquear volta ao normal.
  if (estaBloqueado(entrada.telefone, entrada.bloqueados)) {
    return { ...base, acao: "quieto", motivo: "numero-bloqueado" };
  }
  // 2) Atendente assumiu: silêncio do robô.
  if (entrada.atendenteAssumiu) {
    return { ...base, acao: "quieto", motivo: "atendente-assumiu" };
  }
  // 3) Cozinha/entrega e urgente continuam normais mesmo fechado.
  if (entrada.statusCozinhaEntrega) {
    return { ...base, acao: "seguir-normal", motivo: "status-cozinha-entrega" };
  }
  if (entrada.intencaoUrgente) {
    return { ...base, acao: "seguir-normal", motivo: "intencao-urgente" };
  }
  // 4) Já tinha itens antes de fechar: pode continuar (regra atual).
  if (!avaliacao.aberta && entrada.temItensSacola) {
    return { ...base, acao: "seguir-normal", motivo: "ja-tinha-itens" };
  }
  // 5) Aberta.
  if (avaliacao.aberta) {
    if (entrada.perguntaEnderecoHorario) {
      const mensagem = mensagemEnderecoHorario(entrada.config, avaliacao);
      if (mensagem) {
        return {
          ...base, acao: "responder-endereco-horario", motivo: "endereco-horario",
          mensagem, incluirLink: Boolean(entrada.config.linkCardapio?.trim()),
        };
      }
    }
    return { ...base, acao: "seguir-normal", motivo: "loja-aberta" };
  }
  // 6) Fechada (horário, fechar agora, feriado, exceção, inválido):
  //    avisa uma vez sem link — inclusive pergunta de endereço/horário —
  //    e depois quieto em qualquer tipo de entrada. Trocar o motivo sem
  //    reabrir (horário → fechar agora → horário) NÃO avisa de novo, mas
  //    fechamento novo depois de reabrir (mesmo dentro da abertura
  //    prevista guardada, ou após chave sem fim previsto) avisa: a
  //    comparação usa a config atual p/ saber se houve turno aberto
  //    entre o fechamento avisado e este.
  if (jaAvisadoNesteFechamento(
    entrada.chaveAvisoFechadoGuardada, avaliacao.chavePeriodoFechado,
    { config: entrada.config, agoraMs: entrada.agoraMs },
  )) {
    return {
      ...base, acao: "quieto", motivo: "insistencia-fechado",
      chaveAvisoParaGuardar: avaliacao.chavePeriodoFechado,
      ttlAvisoSegundos: avaliacao.ttlAvisoSegundos,
    };
  }
  return {
    ...base, acao: "avisar-fechado-uma-vez", motivo: "loja-fechada",
    mensagem: avaliacao.mensagemFechado,
    chaveAvisoParaGuardar: avaliacao.chavePeriodoFechado,
    ttlAvisoSegundos: avaliacao.ttlAvisoSegundos,
  };
}
