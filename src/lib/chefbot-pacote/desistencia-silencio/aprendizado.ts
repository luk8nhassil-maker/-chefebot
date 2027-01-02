// Aprendizado de vocabulário de desistência (aprovado 2026-12-30).
// Guarda SÓ a frase, sem nome nem número. Para contar "3 clientes
// diferentes" sem guardar número, o chamador passa um identificador opaco
// (hash do número); este módulo recusa identificador com cara de telefone.
// Armazenamento é interface injetável — aqui não há Redis real.
//
// Travas pós-auditoria (F7): confirmar/registrar recusa frase já conhecida
// das listas, frase de uma palavra só e frase só de palavras comuns de
// pedido ("pizza", "quero uma pizza") — palavra comum promovida mataria
// todo pedido que a contém. Nome/rua não são guardados: trecho com
// marcador de identidade/endereço é descartado e frase longa é recusada.
// A integração deve mandar SÓ a frase de desistência, não a mensagem
// inteira. Concorrência: obter->salvar não é atômico; a implementação em
// Redis da integração precisa de operação atômica/lock por frase para
// confirmações simultâneas não perderem ponto.
//
// Segunda correção (reauditoria F11): saudação/conversa comum ("boa noite",
// "tudo bem", "pizza grande", "troco pra cem") nunca promove — frase só de
// palavras comuns, frase de conversa conhecida ou frase sem nenhum sinal
// de desistência/adiamento é recusada, e registro antigo assim é filtrado.
// Nome minúsculo sem marcador ("maria silva fica pra depois", no começo,
// meio ou fim) não é guardado: nome conhecido sai, prefixo desconhecido
// antes do núcleo da frase sai, e resto desconhecido depois de fecho
// completo ("fica pra depois xuxa menezes") sai. Guarda só a frase.

import { classificarDesistencia, normalizar } from "./desistencia";

export const PONTOS_PARA_CERTEZA = 3;

export interface RegistroVocabulario {
  /** Frase normalizada, sem nome/número/link. É a chave. */
  frase: string;
  pontos: number;
  /** Hashes opacos dos clientes que confirmaram (nunca o número). */
  clientesQueConfirmaram: string[];
  confirmadaPorAtendente: boolean;
  estado: "candidata" | "certeza";
}

export interface ArmazenamentoVocabulario {
  obter(frase: string): Promise<RegistroVocabulario | null> | RegistroVocabulario | null;
  salvar(registro: RegistroVocabulario): Promise<void> | void;
  listar(): Promise<RegistroVocabulario[]> | RegistroVocabulario[];
}

/** Implementação em memória para testes e uso local. */
export function criarArmazenamentoMemoria(): ArmazenamentoVocabulario {
  const mapa = new Map<string, RegistroVocabulario>();
  return {
    obter: (frase) => {
      const r = mapa.get(frase);
      return r ? { ...r, clientesQueConfirmaram: [...r.clientesQueConfirmaram] } : null;
    },
    salvar: (registro) => {
      mapa.set(registro.frase, { ...registro, clientesQueConfirmaram: [...registro.clientesQueConfirmaram] });
    },
    listar: () => [...mapa.values()].map((r) => ({ ...r, clientesQueConfirmaram: [...r.clientesQueConfirmaram] })),
  };
}

// Conjuntos comparados com palavras JÁ normalizadas: cada entrada passa
// pela mesma normalização ("pizza"->"piza", "mussarela"->"musarela",
// "whatsapp"->"whatsap"), igual à correção F9 em desistencia.ts.
function conjunto(palavras: readonly string[]): Set<string> {
  return new Set(palavras.map((p) => normalizar(p)));
}

// Trecho com qualquer destes marcadores é identidade/endereço, não frase
// de desistência: descartado inteiro ("sou a Maria Silva da rua das
// Flores, fica pra depois" guarda só "fica pra depois").
const MARCADORES_IDENTIDADE = conjunto([
  "rua", "avenida", "alameda", "travessa", "estrada", "rodovia", "bairro",
  "endereço", "moro", "mora", "morando", "sou", "chamo", "nome", "número",
  "telefone", "celular", "whatsapp", "apartamento", "apto", "bloco",
  "quadra", "lote", "cep", "casa",
]);

// Saudação/conversa comum nunca é vocabulário de desistência (F11):
// trecho só disso é descartado e frase igual a uma destas não aprende,
// nem por marca da atendente ("boa noite" sozinho não vira despedida).
const FRASES_CONVERSA_COMUM = conjunto([
  "obrigado", "obrigada", "muito obrigado", "muito obrigada",
  "obrigado mesmo", "obrigada mesmo", "obrigado tchau", "obrigada tchau",
  "valeu", "valeu mesmo", "valeu gente", "por favor", "tchau", "até logo",
  "até mais", "oi", "olá", "e aí", "fala aí", "bom dia", "boa tarde",
  "boa noite", "tudo bem", "tudo certo", "como vai", "fica bem",
  "fique bem", "boa sorte", "bom apetite", "boa refeição", "de nada",
  "por nada", "imagina", "disponha", "com prazer", "seja bem vindo",
  "seja bem vinda", "bem vindo", "bem vinda", "boa viagem",
  "bom trabalho", "boa semana", "bom fim de semana", "feliz natal",
  "feliz ano novo", "feliz aniversário", "parabéns", "tamo junto",
  "beleza", "combinado", "fechado", "perfeito", "ótimo", "legal",
]);

// Nomes próprios comuns (minúsculos também são nome — F11). Nome conhecido
// sai da frase guardada em qualquer posição, com o sobrenome colado, e
// registro antigo com nome é filtrado em fraseAprendizavel.
const NOMES_PROPRIOS = conjunto([
  "maria", "ana", "joana", "juliana", "fernanda", "patricia", "aline",
  "amanda", "bruna", "camila", "carla", "cristina", "daniela", "debora",
  "eduarda", "eliane", "fabiana", "gabriela", "helena", "isabela",
  "isabella", "jessica", "julia", "karina", "larissa", "leticia",
  "luciana", "luana", "marcela", "mariana", "michele", "natalia", "paula",
  "raquel", "renata", "roberta", "sandra", "silvia", "simone", "tatiana",
  "vanessa", "viviane", "vitoria", "beatriz", "alice", "laura", "manuela",
  "sofia", "sophia", "valentina", "lorena", "livia", "antonia",
  "francisca", "josefa", "raimunda", "tereza", "rita", "vera", "sonia",
  "regina", "fatima", "conceicao", "aparecida", "luzia", "sebastiana",
  "joao", "jose", "antonio", "francisco", "carlos", "paulo", "pedro",
  "lucas", "luiz", "luis", "marcos", "rafael", "daniel", "marcelo",
  "bruno", "eduardo", "felipe", "rodrigo", "andre", "fernando", "fabio",
  "alexandre", "ricardo", "roberto", "gustavo", "leonardo", "vinicius",
  "thiago", "tiago", "matheus", "mateus", "gabriel", "guilherme",
  "henrique", "diego", "igor", "caio", "joaquim", "manuel", "raimundo",
  "sebastiao", "vicente", "jorge", "mario", "sergio", "claudio", "renato",
  "adriano", "cristiano", "mauricio", "leandro", "wesley", "jefferson",
  "everton", "alan", "allan", "denis", "cleiton", "edson", "gilberto",
  "valdir", "osvaldo", "benedito", "domingos", "inacio", "lourenco",
  "otavio", "augusto", "cesar", "hugo", "samuel", "davi", "miguel",
  "arthur", "artur", "bernardo", "heitor", "theo", "lorenzo", "enzo",
  "gael", "ravi", "noah", "elias", "isaac", "benjamin",
]);

/** Alguma palavra é nome próprio conhecido ou marca de endereço/identidade? */
export function temNomeOuEndereco(texto: string): boolean {
  return normalizar(texto ?? "").split(" ").some((p) => NOMES_PROPRIOS.has(p) || MARCADORES_IDENTIDADE.has(p));
}

// Núcleo de desistência/adiamento: prefixo desconhecido antes dele
// ("maria silva fica pra depois", "xuxa menezes não vai rolar") é nome ou
// contexto, não frase — sai. Prefixo só de abertura segura fica.
const NUCLEO_FRASE = conjunto([
  "fica", "deixa", "esquece", "cancela", "desisti", "desisto", "encerra",
  "não", "nunca", "jamais", "nem", "sem", "hoje", "amanhã", "agora",
  "depois", "outro", "outra", "semana", "mês", "próxima", "próximo",
  "vez", "vou", "preciso", "tenho", "tô", "estou", "cansei", "melhor",
  "talvez", "fora", "passo",
]);
const PREFIXO_SEGURO = conjunto([
  "eu", "você", "vc", "gente", "então", "mas", "e", "desculpa",
  "infelizmente", "sinceramente", "realmente", "olha", "ei", "ah", "eh",
  "poxa", "nossa", "cara", "mano", "amigo", "amiga", "senhor", "senhora",
  "moço", "moça", "atendente", "acho", "que",
]);
// Palavra que pode continuar a frase depois de um fecho ("fica pra depois
// do almoço", "semana que vem eu peço"): resto fora disso depois de fecho
// completo é nome/contexto e sai ("fica pra depois xuxa menezes").
const CONTINUACAO_OK = conjunto([
  "que", "vem", "eu", "peço", "outro", "outra", "dia", "semana", "mês",
  "vez", "hoje", "amanhã", "depois", "mais", "tarde", "agora", "mesmo",
  "assim", "obrigado", "obrigada", "valeu", "tchau", "por", "favor",
  "gente", "viu", "tá", "ok", "não", "nada", "tudo", "isso", "de", "do",
  "da", "pra", "para", "com", "sem", "e", "a", "o", "um", "uma", "meu",
  "minha", "você", "vc", "então", "já", "logo", "bem", "mal", "cedo",
  "noite", "manhã",
]);
const FECHO_COMPLETO = conjunto([
  "depois", "hoje", "amanhã", "agora", "vez", "dia", "semana", "mês",
  "vem", "tarde", "dá", "rolar", "lá", "quieto", "isso", "nada", "mais",
]);

const MAX_PALAVRAS_GUARDADAS = 6;
const MAX_CARACTERES_GUARDADOS = 48;

/**
 * Tira nome/contexto de um trecho já normalizado (F11), guardando só a
 * frase: nome conhecido sai com o sobrenome colado em qualquer posição;
 * prefixo desconhecido antes do núcleo sai inteiro; resto desconhecido
 * depois de fecho completo sai. Nome desconhecido sozinho, sem núcleo
 * ("xuxa menezes"), não passa depois em fraseAprendizavel (sem sinal).
 */
function tirarNomeEContexto(trecho: string): string {
  let palavras = trecho.split(" ").filter(Boolean);
  // Nome conhecido + sobrenome colado (se o próximo não for núcleo).
  const semNome: string[] = [];
  for (let i = 0; i < palavras.length; i++) {
    if (NOMES_PROPRIOS.has(palavras[i])) {
      const proxima = palavras[i + 1];
      if (proxima && !NUCLEO_FRASE.has(proxima) && !CONTINUACAO_OK.has(proxima)) i++;
      continue;
    }
    semNome.push(palavras[i]);
  }
  palavras = semNome;
  // Prefixo desconhecido antes do núcleo sai ("xuxa menezes fica...").
  const idxNucleo = palavras.findIndex((p) => NUCLEO_FRASE.has(p));
  if (idxNucleo > 0 && !palavras.slice(0, idxNucleo).every((p) => PREFIXO_SEGURO.has(p))) {
    palavras = palavras.slice(idxNucleo);
  }
  // Resto desconhecido depois de fecho completo sai
  // ("fica pra depois xuxa menezes", "hoje não vai dar xuxa menezes").
  for (let i = 0; i < palavras.length - 1; i++) {
    if (FECHO_COMPLETO.has(palavras[i]) && !CONTINUACAO_OK.has(palavras[i + 1])) {
      palavras = palavras.slice(0, i + 1);
      break;
    }
  }
  if (palavras.length >= 4) {
    const [a, b] = palavras.slice(-2);
    const antesDoPar = palavras[palavras.length - 3];
    const desconhecida = (p: string) =>
      !CONTINUACAO_OK.has(p) && !NUCLEO_FRASE.has(p) && !FECHO_COMPLETO.has(p);
    if (desconhecida(a) && desconhecida(b) && FECHO_COMPLETO.has(antesDoPar)) {
      palavras = palavras.slice(0, -2);
    }
  }
  return palavras.join(" ");
}

/**
 * Limpa a frase para guardar: tira link, e-mail, @menção e qualquer
 * sequência de dígitos (telefone, número de pedido); descarta trecho de
 * saudação, trecho com marcador de identidade/endereço e palavra
 * capitalizada no meio do trecho; tira nome minúsculo/contexto guardando
 * só a frase (F11). Devolve null se não sobrar frase aproveitável ou se
 * for longa demais para ser vocabulário (frase longa pode carregar
 * nome/rua — recusa em vez de guardar).
 */
export function limparFraseParaGuardar(texto: string): string | null {
  const trechosLimpos: string[] = [];
  for (const trechoBruto of (texto ?? "").split(/[,;]/)) {
    const semIdentificadores = trechoBruto
      .replace(/https?:\/\/\S+/gi, " ")
      .replace(/\S+\.(com|br|net|org|io)\S*/gi, " ")
      .replace(/\S+@\S+/g, " ")
      .replace(/@\S+/g, " ")
      .replace(/\+?\d[\d\s().-]{5,}\d/g, " ")
      .replace(/\d+/g, " ");
    // Palavra capitalizada fora do início do trecho costuma ser nome
    // próprio ("fica pra depois Maria Silva"): sai antes de normalizar.
    const semNomeProprio = semIdentificadores
      .trim()
      .split(/\s+/)
      .filter((palavra, i) => i === 0 || !/^[A-ZÀ-ÖØ-Þ][a-zà-öø-ÿ]+$/.test(palavra))
      .join(" ");
    const trecho = normalizar(semNomeProprio);
    if (!trecho || FRASES_CONVERSA_COMUM.has(trecho)) continue;
    if (trecho.split(" ").some((p) => MARCADORES_IDENTIDADE.has(p))) continue;
    const limpo = tirarNomeEContexto(trecho);
    if (!limpo || FRASES_CONVERSA_COMUM.has(limpo)) continue;
    trechosLimpos.push(limpo);
  }
  const frase = trechosLimpos.join(" ");
  if (!frase) return null;
  if (frase.split(" ").length > MAX_PALAVRAS_GUARDADAS) return null;
  if (frase.length > MAX_CARACTERES_GUARDADOS) return null;
  return frase;
}

// Palavras comuns de pedido/conversa: frase formada SÓ por elas nunca é
// vocabulário de desistência (F11: "pizza grande", "coca gelada",
// "troco pra cem", "entrega rápida", "boa noite", "tudo bem").
const PALAVRAS_COMUNS = conjunto([
  // Pedido/item/pagamento/entrega.
  "pizza", "coca", "refrigerante", "refri", "calabresa", "mussarela",
  "frango", "catupiry", "borda", "cebola", "troco", "pix", "cartão",
  "entrega", "entregar", "endereço", "cardápio", "pedido",
  "grande", "média", "pequena", "gelada", "gelado", "quente", "rápida",
  "rápido", "cem", "cinquenta", "vinte", "dez", "reais", "real",
  "crédito", "débito", "retirada", "buscar", "portaria", "sabor",
  "sabores", "metade", "inteira", "fatia", "pedaço",
  // Saudação/conversa/cortesia.
  "oi", "olá", "bom", "boa", "dia", "tarde", "noite", "tudo", "bem",
  "mal", "certo", "tchau", "até", "logo", "obrigado", "obrigada",
  "valeu", "desculpa", "licença", "feliz", "natal", "ano", "novo",
  "aniversário", "parabéns", "sorte", "apetite", "refeição", "viagem",
  "semana", "fim", "gente", "beleza", "combinado",
  "fechado", "perfeito", "ótimo", "legal", "show", "imagina",
  "disponha", "prazer", "vindo", "vinda", "junto", "fala", "como",
  "vai",
  // Verbos/genéricos de pedido e ligação.
  "quero", "quer", "querer", "vou", "preciso", "tenho", "tô", "estou",
  "uma", "um", "mais", "por", "favor", "pode", "mandar", "manda",
  "traz", "coloca", "sem", "com", "de", "da", "do", "a", "o", "e",
  "pra", "para", "hoje", "agora", "depois", "então", "tá", "ok",
  "sim", "não", "dá", "fome",
]);

// Sinal de desistência/adiamento: sem nenhum destes, a frase não aprende
// (nome desconhecido sozinho, saudação e item comum ficam de fora).
// Não aprender é seguro; aprender errado mata pedido de quem quer.
const SINAIS_DESISTENCIA = conjunto([
  "fica", "deixa", "esquece", "cancela", "desisti", "desisto", "encerra",
  "para", "parar", "não", "nunca", "jamais", "nem", "sem", "depois",
  "outro", "outra", "semana", "mês", "próxima", "próximo", "vez",
  "hoje", "amanhã", "agora", "vou", "preciso", "tenho", "tô", "estou",
  "cansei", "cansado", "cansada", "melhor", "talvez", "fora", "passo",
  "dessa", "desse", "jeito", "nenhum", "nenhuma", "chance", "condições",
  "rolar", "dá", "consigo", "esperar", "tempo", "sair", "saindo",
  "dormir", "embora", "compromisso", "imprevisto", "problema",
  "emergência", "ocupado", "ocupada", "dinheiro", "grana", "sono",
]);

/**
 * Frase pode entrar no aprendizado? Não pode: já conhecida das listas
 * (certeza OU dúvida — confirmar "esquece" não fura a lista aprovada),
 * uma palavra só, saudação/conversa comum, só palavras comuns, com nome
 * próprio, ou sem nenhum sinal de desistência/adiamento (F11).
 */
export function fraseAprendizavel(frase: string): boolean {
  const norm = normalizar(frase ?? "");
  const palavras = norm.split(" ").filter(Boolean);
  if (palavras.length < 2) return false;
  if (FRASES_CONVERSA_COMUM.has(norm)) return false;
  if (palavras.some((p) => NOMES_PROPRIOS.has(p))) return false;
  if (palavras.every((p) => PALAVRAS_COMUNS.has(p))) return false;
  if (!palavras.some((p) => SINAIS_DESISTENCIA.has(p))) return false;
  if (classificarDesistencia(norm).tipo !== "nenhum") return false;
  return true;
}

function validarClienteHash(clienteHash: string): void {
  const digitos = (clienteHash ?? "").replace(/\D/g, "").length;
  // Telefone puro ou telefone com letra colada ("86999998888abc") não é hash.
  if (!clienteHash || (digitos >= 8 && digitos / clienteHash.length >= 0.6)) {
    throw new Error("clienteHash deve ser identificador opaco (hash), nunca o número do cliente");
  }
}

/**
 * Registra uma frase nova desconhecida como candidata (0 pontos).
 * Frase já conhecida, curta demais ou comum de pedido não aprende.
 */
export async function registrarFraseNova(
  armazenamento: ArmazenamentoVocabulario,
  texto: string,
): Promise<RegistroVocabulario | null> {
  const frase = limparFraseParaGuardar(texto);
  if (!frase || !fraseAprendizavel(frase)) return null;
  const existente = await armazenamento.obter(frase);
  if (existente) return existente;
  const registro: RegistroVocabulario = {
    frase, pontos: 0, clientesQueConfirmaram: [],
    confirmadaPorAtendente: false, estado: "candidata",
  };
  await armazenamento.salvar(registro);
  return registro;
}

/**
 * Ponto quando o cliente confirma a desistência ou a atendente marca.
 * Mesmo cliente confirmando de novo não soma (precisa 3 diferentes) e
 * também não repromove frase que o "ainda quero" tirou da certeza —
 * promoção exige ponto novo nesta chamada (ou marca nova da atendente).
 * Atendente confirmando promove a certeza na hora.
 * Frase conhecida/curta/comum é recusada (null), igual ao registro.
 */
export async function confirmarDesistenciaAprendida(
  armazenamento: ArmazenamentoVocabulario,
  texto: string,
  confirmacao: { origem: "cliente-confirmou"; clienteHash: string } | { origem: "atendente" },
): Promise<RegistroVocabulario | null> {
  const frase = limparFraseParaGuardar(texto);
  if (!frase || !fraseAprendizavel(frase)) return null;
  const registro = (await armazenamento.obter(frase)) ?? {
    frase, pontos: 0, clientesQueConfirmaram: [],
    confirmadaPorAtendente: false, estado: "candidata" as const,
  };
  if (confirmacao.origem === "atendente") {
    if (!registro.confirmadaPorAtendente) {
      registro.confirmadaPorAtendente = true;
      registro.pontos += 1;
    }
    registro.estado = "certeza";
  } else {
    validarClienteHash(confirmacao.clienteHash);
    let pontoNovo = false;
    if (!registro.clientesQueConfirmaram.includes(confirmacao.clienteHash)) {
      registro.clientesQueConfirmaram.push(confirmacao.clienteHash);
      registro.pontos += 1;
      pontoNovo = true;
    }
    if (pontoNovo && registro.pontos >= PONTOS_PARA_CERTEZA) {
      registro.estado = "certeza";
    }
  }
  await armazenamento.salvar(registro);
  return registro;
}

/** "Ainda quero": a frase perde um ponto e sai da certeza. */
export async function registrarAindaQuer(
  armazenamento: ArmazenamentoVocabulario,
  texto: string,
): Promise<RegistroVocabulario | null> {
  const frase = limparFraseParaGuardar(texto);
  if (!frase) return null;
  const registro = await armazenamento.obter(frase);
  if (!registro) return null;
  registro.pontos = Math.max(0, registro.pontos - 1);
  registro.confirmadaPorAtendente = false;
  registro.estado = "candidata";
  await armazenamento.salvar(registro);
  return registro;
}

/**
 * Frases aprendidas já promovidas, para passar a classificarDesistencia.
 * Registro antigo que hoje não passaria nas travas (palavra comum, frase
 * conhecida) é filtrado aqui e não volta a matar pedido.
 */
export async function frasesAprendidasCerteza(
  armazenamento: ArmazenamentoVocabulario,
): Promise<string[]> {
  const todos = await armazenamento.listar();
  return todos
    .filter((r) => r.estado === "certeza" && fraseAprendizavel(r.frase))
    .map((r) => r.frase);
}
