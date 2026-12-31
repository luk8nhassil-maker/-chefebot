/**
 * Emprego — modelo de vaga e candidatura (pacote ChefBot, área 10).
 *
 * Regras de Lucas (2026-12-30):
 * - O dono abre vagas e o tipo no painel.
 * - O candidato clica na vaga disponível e se candidata com
 *   nome / telefone / experiência / vaga escolhida.
 * - A candidatura aparece pra loja entrar em contato.
 * - Sem vaga aberta, pode deixar contato + experiência (banco de talentos).
 * - Aviso pra loja SEM urgência.
 *
 * Módulo puro: sem banco, sem rede. A persistência (Redis/banco, como o
 * resto do ChefBot) é ponto de integração documentado no relatório —
 * aqui só tipos, validação e regras de estado.
 */

import { normalizarTelefoneBrasil, telefonesCorrespondem } from "../../telefone";

/** Tipos que o dono escolhe no painel; "outro" usa o título livre. */
export const TIPOS_VAGA = [
  "pizzaiolo",
  "entregador",
  "atendente",
  "garcom",
  "cozinheiro",
  "auxiliar",
  "outro",
] as const;
export type TipoVaga = (typeof TIPOS_VAGA)[number];

export const ROTULO_TIPO_VAGA: Record<TipoVaga, string> = {
  pizzaiolo: "Pizzaiolo(a)",
  entregador: "Entregador(a)",
  atendente: "Atendente",
  garcom: "Garçom / garçonete",
  cozinheiro: "Cozinheiro(a)",
  auxiliar: "Auxiliar",
  outro: "Outro",
};

export type StatusVaga = "aberta" | "fechada";

export interface Vaga {
  id: string;
  /** Título que o candidato vê, ex.: "Pizzaiolo — noite". */
  titulo: string;
  tipo: TipoVaga;
  descricao?: string;
  status: StatusVaga;
  criadaEm: string; // ISO
  fechadaEm?: string; // ISO
}

export type StatusCandidatura = "novo" | "contatado" | "arquivado";

export interface Candidatura {
  id: string;
  nome: string;
  /** Telefone como digitado (exibição). */
  telefone: string;
  /** DDD + número, só dígitos — chave p/ contato/dedupe. */
  telefoneNacional: string;
  /** Pode ser "" — quem não tem experiência não é barrado. */
  experiencia: string;
  /** null = interesse geral / sem vaga aberta (banco de talentos). */
  vagaId: string | null;
  /** Título da vaga na hora da candidatura (sobrevive a fechar/excluir). */
  vagaTitulo: string | null;
  status: StatusCandidatura;
  origem: "cardapio" | "whatsapp-link";
  criadaEm: string; // ISO
}

let contadorId = 0;
function gerarId(prefixo: string): string {
  contadorId += 1;
  return `${prefixo}-${Date.now().toString(36)}-${contadorId.toString(36)}`;
}

/* ------------------------------- Vagas ------------------------------- */

export interface EntradaVaga {
  titulo: string;
  tipo: TipoVaga;
  descricao?: string;
}

export function validarVaga(entrada: EntradaVaga): { ok: boolean; erros: Record<string, string> } {
  const erros: Record<string, string> = {};
  const titulo = String(entrada?.titulo ?? "").trim();
  if (titulo.length < 3) erros.titulo = "Escreva o nome da vaga (ex.: Pizzaiolo — noite).";
  if (titulo.length > 80) erros.titulo = "Nome da vaga muito longo (máx. 80 letras).";
  if (!TIPOS_VAGA.includes(entrada?.tipo)) erros.tipo = "Escolha o tipo da vaga.";
  if (String(entrada?.descricao ?? "").length > 500) erros.descricao = "Descrição muito longa (máx. 500 letras).";
  return { ok: Object.keys(erros).length === 0, erros };
}

export function criarVaga(
  entrada: EntradaVaga,
  opcoes?: { agora?: Date; id?: string },
): { ok: true; vaga: Vaga } | { ok: false; erros: Record<string, string> } {
  const { ok, erros } = validarVaga(entrada);
  if (!ok) return { ok: false, erros };
  return {
    ok: true,
    vaga: {
      id: opcoes?.id ?? gerarId("vaga"),
      titulo: entrada.titulo.trim(),
      tipo: entrada.tipo,
      descricao: entrada.descricao?.trim() || undefined,
      status: "aberta",
      criadaEm: (opcoes?.agora ?? new Date()).toISOString(),
    },
  };
}

/** Fecha a vaga (candidaturas já feitas continuam no painel). */
export function fecharVaga(vaga: Vaga, agora = new Date()): Vaga {
  if (vaga.status === "fechada") return vaga;
  return { ...vaga, status: "fechada", fechadaEm: agora.toISOString() };
}

export function reabrirVaga(vaga: Vaga): Vaga {
  if (vaga.status === "aberta") return vaga;
  const { fechadaEm: _fechadaEm, ...resto } = vaga;
  return { ...resto, status: "aberta" };
}

export function vagasAbertas(vagas: Vaga[]): Vaga[] {
  return vagas.filter((v) => v.status === "aberta");
}

/* ---------------------------- Candidaturas ---------------------------- */

export interface EntradaCandidatura {
  nome: string;
  telefone: string;
  experiencia?: string;
  /** Vaga escolhida; null/ausente = interesse geral (banco de talentos). */
  vagaId?: string | null;
  origem?: Candidatura["origem"];
}

export type ResultadoValidacaoCandidatura =
  | { ok: true; dados: { nome: string; telefone: string; telefoneNacional: string; experiencia: string; vaga: Vaga | null } }
  | { ok: false; erros: Record<string, string> };

/** DDDs que existem no Brasil (00/10/20/30… não existem). */
const DDDS_VALIDOS = new Set([
  11, 12, 13, 14, 15, 16, 17, 18, 19, 21, 22, 24, 27, 28,
  31, 32, 33, 34, 35, 37, 38, 41, 42, 43, 44, 45, 46, 47, 48, 49,
  51, 53, 54, 55, 61, 62, 63, 64, 65, 66, 67, 68, 69,
  71, 73, 74, 75, 77, 79, 81, 82, 83, 84, 85, 86, 87, 88, 89,
  91, 92, 93, 94, 95, 96, 97, 98, 99,
]);

/**
 * Telefone do candidato, validação de verdade (campo é WhatsApp):
 * - só dígitos e pontuação de telefone (letra no meio barra);
 * - estrangeiro barra: "+" só se for +55 (senão o wa.me chamaria outra pessoa);
 * - DDD precisa existir; celular de 9 dígitos começa com 9;
 * - celular antigo de 8 dígitos (começa 6–9, sem o 9) entra e é gravado
 *   já com o 9 (mesma pessoa na duplicada);
 * - fixo (8 dígitos começando 2–5) barra: botão "Chamar no WhatsApp"
 *   pode não existir nesse número;
 * - repetido/placeholder óbvio barra (99999-9999, 90000-0000,
 *   91111-1111, 98888-8888, 123456789…);
 * - aceita zero de tronco ("0 86 …") e "+ 55" com espaço.
 * Retorna o nacional canônico (DDD + 9 + número) ou null.
 */
export function validarTelefoneCandidato(bruto: string): { nacional: string } | null {
  const texto = String(bruto ?? "").trim();
  if (!texto || /[a-zA-Z]/.test(texto) || !/^[+()\-.\s\d]+$/.test(texto)) return null;
  if (texto.startsWith("+") && !/^\+ ?55[\s().-]*\d/.test(texto)) return null;

  // Zero de tronco nacional ("0 86 98888-7777") não é DDD: tira antes.
  const digitos = texto.replace(/\D/g, "");
  const paraNormalizar =
    !texto.startsWith("+") && /^0\d{10,11}$/.test(digitos) ? digitos.slice(1) : texto;
  const tel = normalizarTelefoneBrasil(paraNormalizar);
  if (!tel || !DDDS_VALIDOS.has(Number(tel.ddd))) return null;

  let local = tel.local;
  if (local.length === 9) {
    if (!local.startsWith("9")) return null;
  } else {
    // 8 dígitos: só celular antigo sem o 9 (6–9); fixo 2–5 e resto barram.
    if (!/^[6-9]/.test(local)) return null;
    local = `9${local}`;
  }
  // Placeholder/repetido: tudo igual, par repetido, sequência óbvia — e
  // 9 seguido de repetido (90000-0000, 91111-1111, 98888-8888, 91212-1212),
  // que escapava porque o 9 quebrava o "tudo igual".
  if (/^(\d)\1+$/.test(local) || /^(\d\d)\1+$/.test(local)) return null;
  if (/^9(\d)\1{7}$/.test(local) || /^9(\d\d)\1{3}$/.test(local)) return null;
  if (local === "912345678" || local === "987654321" || local === "123456789") return null;

  return { nacional: `${tel.ddd}${local}` };
}

export function validarCandidatura(
  entrada: EntradaCandidatura,
  vagas: Vaga[],
): ResultadoValidacaoCandidatura {
  const erros: Record<string, string> = {};

  const nome = String(entrada?.nome ?? "").trim().replace(/\s+/g, " ");
  // Nome de gente: só letras/espaço/hífen/apóstrofo ("Li" vale; "123 Maria !!!"
  // e "<script>…" não — o nome vai pro aviso da loja, sem lixo junto).
  if (
    nome.replace(/[^a-zà-ÿ]/gi, "").length < 2 ||
    !/^[a-zà-öø-ÿ'’.-]+( [a-zà-öø-ÿ'’.-]+)*$/i.test(nome)
  ) {
    erros.nome = "Escreva seu nome.";
  } else if (nome.length > 80) {
    erros.nome = "Nome muito longo.";
  }

  const telefoneBruto = String(entrada?.telefone ?? "").trim();
  const tel = validarTelefoneCandidato(telefoneBruto);
  if (!tel) {
    // Exemplo precisa ser um número que a própria validação aceita.
    erros.telefone = "Escreva seu celular (WhatsApp) com DDD (ex.: 86 98888-7777).";
  }

  const experiencia = String(entrada?.experiencia ?? "").trim();
  if (experiencia.length > 1000) {
    erros.experiencia = "Texto muito longo (máx. 1000 letras). Resuma um pouquinho.";
  }

  let vaga: Vaga | null = null;
  const vagaId = entrada?.vagaId ?? null;
  if (vagaId) {
    vaga = vagas.find((v) => v.id === vagaId) ?? null;
    if (!vaga) {
      erros.vaga = "Essa vaga não existe mais. Escolha outra ou deixe seu contato.";
    } else if (vaga.status !== "aberta") {
      erros.vaga = "Essa vaga acabou de fechar. Você pode deixar seu contato mesmo assim.";
      vaga = null;
    }
  }

  if (Object.keys(erros).length > 0 || !tel) return { ok: false, erros };
  return {
    ok: true,
    dados: { nome, telefone: telefoneBruto, telefoneNacional: tel.nacional, experiencia, vaga },
  };
}

export function criarCandidatura(
  entrada: EntradaCandidatura,
  vagas: Vaga[],
  opcoes?: { agora?: Date; id?: string },
): { ok: true; candidatura: Candidatura } | { ok: false; erros: Record<string, string> } {
  const validacao = validarCandidatura(entrada, vagas);
  if (!validacao.ok) return { ok: false, erros: validacao.erros };
  const { dados } = validacao;
  return {
    ok: true,
    candidatura: {
      id: opcoes?.id ?? gerarId("cand"),
      nome: dados.nome,
      telefone: dados.telefone,
      telefoneNacional: dados.telefoneNacional,
      experiencia: dados.experiencia,
      vagaId: dados.vaga?.id ?? null,
      vagaTitulo: dados.vaga?.titulo ?? null,
      status: "novo",
      origem: entrada.origem ?? "cardapio",
      criadaEm: (opcoes?.agora ?? new Date()).toISOString(),
    },
  };
}

/**
 * Já existe candidatura da mesma pessoa (telefone) pra mesma vaga
 * (ou interesse geral) ainda não arquivada? Evita duplicar no painel.
 * Decisão (reauditoria 2026-12-31, item 7): interesse geral (vagaId null)
 * NÃO bloqueia candidatura depois numa vaga específica — quem deixou
 * contato pode se candidatar à vaga quando ela abrir; a integração pode
 * reaproveitar/mesclar o registro geral no painel se quiser uma linha só.
 */
export function candidaturaDuplicada(
  candidaturas: Candidatura[],
  telefoneNacional: string,
  vagaId: string | null,
): Candidatura | null {
  return (
    candidaturas.find(
      (c) =>
        // com/sem o 9 é a mesma pessoa (telefonesCorrespondem do repo);
        // igualdade direta cobre registro antigo fora do formato.
        (c.telefoneNacional === telefoneNacional ||
          telefonesCorrespondem(c.telefoneNacional, telefoneNacional)) &&
        c.vagaId === vagaId &&
        c.status !== "arquivado",
    ) ?? null
  );
}

/** Lista do painel: mais recentes primeiro, com filtro opcional. */
export function listarCandidatosPainel(
  candidaturas: Candidatura[],
  filtro?: { vagaId?: string | null; status?: StatusCandidatura },
): Candidatura[] {
  return candidaturas
    .filter((c) => filtro?.vagaId === undefined || c.vagaId === filtro.vagaId)
    .filter((c) => !filtro?.status || c.status === filtro.status)
    .slice()
    .sort((a, b) => b.criadaEm.localeCompare(a.criadaEm));
}

export function marcarCandidatura(c: Candidatura, status: StatusCandidatura): Candidatura {
  return { ...c, status };
}

/** Link p/ a loja chamar o candidato no WhatsApp (painel). */
export function linkWhatsAppCandidato(c: Pick<Candidatura, "telefoneNacional">): string {
  return `https://wa.me/55${c.telefoneNacional}`;
}

/**
 * Aviso pra loja: SEM urgência (regra de Lucas). Entra no aviso agrupado
 * do painel como item calmo — nunca destaca como pedido/reclamação.
 */
export function avisoLojaCandidatura(c: Candidatura): {
  urgencia: "baixa";
  titulo: string;
  texto: string;
} {
  const destino = c.vagaTitulo ? `pra vaga ${c.vagaTitulo}` : "sem vaga aberta (deixou contato)";
  return {
    urgencia: "baixa",
    titulo: "Nova candidatura",
    texto: `${c.nome} se candidatou ${destino}. Quando puder, olhe no painel em Vagas e candidatos.`,
  };
}

export function resumoPainelEmprego(vagas: Vaga[], candidaturas: Candidatura[]) {
  return {
    vagasAbertas: vagasAbertas(vagas).length,
    vagasFechadas: vagas.filter((v) => v.status === "fechada").length,
    candidatosNovos: candidaturas.filter((c) => c.status === "novo").length,
    candidatosTotal: candidaturas.length,
    semVaga: candidaturas.filter((c) => c.vagaId === null && c.status !== "arquivado").length,
  };
}
