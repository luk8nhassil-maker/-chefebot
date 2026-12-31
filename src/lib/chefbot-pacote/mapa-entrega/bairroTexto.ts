import { normalizarBairroDoPino } from "../../bairroPinoDeclarado";
import {
  aliasesDoBairro,
  chaveBairro,
  type BairroCobertura,
  type CoberturaVigente,
} from "./fonte";

export type ResultadoBairroTexto =
  | {
      tipo: "atendido";
      bairro: BairroCobertura;
      /** "nome" = nome oficial; "alias" = Ville/Jerumenha/Posto Recreio etc. */
      via: "nome" | "alias";
    }
  /** Erro de digitação / nome parcial: confirmar ANTES de falar taxa. */
  | { tipo: "confirmar_candidato"; candidato: BairroCobertura; digitado: string }
  /** Dois bairros igualmente parecidos/citados: perguntar qual, sem chutar. */
  | { tipo: "ambiguo"; candidatos: BairroCobertura[]; digitado: string }
  /** Bairro nomeado que não está na lista vigente: não entrega. */
  | { tipo: "fora"; digitado: string }
  /** Não deu para identificar bairro nenhum no texto. */
  | { tipo: "nao_identificado" };

/** Normaliza para comparação: sem acento/caixa/pontuação, espaços únicos. */
export function normalizarTexto(texto: string): string {
  return normalizarBairroDoPino(texto)
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Tokens do texto preservando vírgula/ponto-e-vírgula como separador de
 * cláusula — é o que permite saber que "não moro no Centro, moro no Tucum"
 * nega o Centro e afirma o Tucum, e não o contrário.
 */
function tokenizar(texto: string): string[] {
  return normalizarBairroDoPino(texto ?? "")
    .replace(/[,;]/g, " , ")
    .replace(/[^\p{L}\p{N}\s,]/gu, " ")
    .split(/\s+/)
    .filter(Boolean);
}

type ContextoOcorrencia = "limpa" | "negada" | "rua" | "referencia";
type Ocorrencia = {
  bairro: BairroCobertura;
  via: "nome" | "alias";
  forma: string;
  inicio: number;
  fim: number; // exclusivo
  contexto: ContextoOcorrencia;
};

const NEGACAO = new Set(["nao", "nunca", "jamais", "nem"]);
const VIA = new Set(["rua", "avenida", "av", "travessa", "alameda", "estrada", "rodovia", "via"]);
const REFERENCIA = new Set([
  "perto", "pertinho", "pertinha", "proximo", "proxima", "proximos", "proximas",
  "vizinho", "vizinha", "atras", "depois", "antes", "caminho", "sentido",
  "rumo", "lado", "longe", "distante", "afastado", "afastada", "fora",
  "passando", "passou", "frente", "defronte", "junto", "junta", "encostado",
  "encostada", "colado", "colada", "atravessando", "cruzando", "seguindo",
  "alem", "aquem", "beirando", "la", "ca",
  // "moro nos arredores/nas imediações/na divisa/na entrada do Centro":
  // pode estar dentro ou fora — confirma candidato, nunca nega nem promete.
  "arredores", "imediacoes", "divisa", "entrada", "redondezas",
  "proximidades", "entorno", "borda", "fronteira", "limite", "margem",
]);

/** Tokens da mesma cláusula antes da ocorrência (para trás, no máximo `max`). */
function antesNaClausula(tokens: string[], inicio: number, max: number): string[] {
  const antes: string[] = [];
  for (let i = inicio - 1; i >= 0 && antes.length < max; i--) {
    if (tokens[i] === "," || tokens[i] === "mas" || tokens[i] === "porem") break;
    antes.push(tokens[i]);
  }
  return antes;
}

function classificar(tokens: string[], inicio: number, fim: number, forma: string): ContextoOcorrencia {
  // Cláusula inteira, sem janela curta: "não moro de jeito nenhum aqui no
  // Centro" nega, "rua muito longa principal do Centro" é rua e "antes eu
  // morava no Centro" é passado/referência — distância não limpa a menção.
  const antes = antesNaClausula(tokens, inicio, tokens.length);
  // "perto do posto recreio" / "proximo ao posto recreio" são o nome falado
  // oficial: a referência da forma fica dentro da ocorrência, não em `antes`.
  void forma;
  // "não sei se entregam no Centro": incerteza, não negação do bairro —
  // confirma antes de prometer, sem negar o cliente.
  const incerteza = antes.some((t, i) => t === "sei" && antes[i + 1] === "nao");
  // "de jeito nenhum é Centro" / "de forma alguma é Centro": negação sem
  // "não" — a locução inteira na cláusula nega a menção.
  const negacaoLocucao =
    antes.some((t) => t === "nenhum" || t === "nenhuma" || t === "alguma") &&
    antes.some((t) => t === "jeito" || t === "maneira" || t === "forma");
  if (!incerteza && (antes.some((t) => NEGACAO.has(t)) || negacaoLocucao)) return "negada";
  // "Centro não" / "não é Centro não" / "Centro não, é Tucum": negação
  // colada depois também nega. Mas "moro no Centro não no Tucum" nega o
  // Tucum (o "não" vem antes dele), não o Centro.
  if (
    (tokens[fim] === "nao" || tokens[fim] === "nunca") &&
    (fim + 1 >= tokens.length || [",", "e", "mas", "porem"].includes(tokens[fim + 1]))
  ) {
    return "negada";
  }
  // "Rua Centro", "rua do Centro", "rua dr joao": nome de rua não é bairro.
  if (antes.some((t) => VIA.has(t))) return "rua";
  if (antes.some((t) => REFERENCIA.has(t))) {
    return "referencia";
  }
  if (incerteza) return "referencia";
  return "limpa";
}

/**
 * Todas as ocorrências de nome oficial/alias/rótulo como palavra(s) inteira(s),
 * com contexto. Forma mais longa vence sobre a contida nela ("Assentamento da
 * Matinha" suprime o "Matinha" de dentro; ocorrências separadas contam as duas).
 */
function ocorrencias(tokens: string[], cobertura: CoberturaVigente): Ocorrencia[] {
  const candidatas: Ocorrencia[] = [];
  for (const bairro of cobertura.bairros) {
    const formas: Array<{ forma: string; via: "nome" | "alias" }> = [
      { forma: bairro.chave, via: "nome" },
      // Rótulo renomeado no editor ("Centro Novo") também é nome válido;
      // a chave continua sendo a da área (ver montarCobertura).
      ...(chaveBairro(bairro.nome) !== bairro.chave
        ? [{ forma: chaveBairro(bairro.nome), via: "nome" as const }]
        : []),
      ...aliasesDoBairro(bairro.chave).map((forma) => ({ forma, via: "alias" as const })),
    ];
    for (const { forma, via } of formas) {
      const partes = forma.split(" ").filter(Boolean);
      if (partes.length === 0) continue;
      for (let i = 0; i + partes.length <= tokens.length; i++) {
        if (partes.every((p, j) => tokens[i + j] === p)) {
          candidatas.push({
            bairro, via, forma,
            inicio: i, fim: i + partes.length,
            contexto: classificar(tokens, i, i + partes.length, forma),
          });
        }
      }
    }
  }
  candidatas.sort(
    (a, b) => b.fim - b.inicio - (a.fim - a.inicio) || b.forma.length - a.forma.length,
  );
  const aceitas: Ocorrencia[] = [];
  for (const c of candidatas) {
    if (!aceitas.some((a) => c.inicio < a.fim && a.inicio < c.fim)) aceitas.push(c);
  }
  return aceitas.sort((a, b) => a.inicio - b.inicio);
}

/** Palavras da pergunta que não fazem parte do nome do bairro. */
const FILLER = new Set([
  "voces", "voce", "entrega", "entregam", "entregar", "entregando", "delivery",
  "faz", "fazem", "tem", "no", "na", "em", "pro", "pra", "para", "o", "a",
  "meu", "minha", "seu", "sua", "seus", "suas", "bairro", "aqui", "moro", "fica", "ai", "e", "de", "do",
  "da", "quanto", "qual", "taxa", "custa", "valor", "ola", "oi", "dia",
  "tarde", "noite", "por", "favor", "queria", "saber", "se", "atende",
  "atendem", "chega", "vai", "ate", "perto", "proximo", "proxima", "ao",
  "nao", "nunca", "jamais", "nem", "mas", "sei", "rua", "avenida", "av",
  "cep", "endereco", "numero", "casa", "quadra", "lote", "bloco", "apto",
  "apartamento", "complemento", "ou",
  // Verbos de moradia/trabalho, tempo e conversa comum: não são nome de bairro.
  "morava", "morei", "morando", "resido", "residindo", "trabalho", "trabalhando",
  "estudo", "estudando", "agora", "atualmente", "antes", "antigamente", "sou",
  "estou", "fica", "ficando", "hoje", "amanha", "ontem", "obrigado", "obrigada",
  "valeu", "mesmo", "mesma", "tambem", "ainda", "ja", "so", "quero", "pizza",
  "pedido", "pedir", "cardapio", "menu", "cidade", "sim", "isso", "esse",
  "essa", "confirmado", "confirmo", "aham", "uhum", "ok", "beleza", "certo",
  "correto", "perfeito", "claro", "verdade", "fechado", "combinado", "positivo",
  "exatamente", "com", "certeza", "longe", "fora", "frente", "passando", "passou", "junto",
  "lado", "depois", "atras", "sentido", "caminho", "la", "ca", "outro", "outra",
  "jeito", "maneira", "forma", "nenhum", "nenhuma", "algum", "alguma", "muito", "bem",
  "retirada", "retirar", "mandar", "enviar",
]);

function extrairCandidato(tokens: string[]): string {
  return tokens
    .join(" ")
    .replace(/\b(bom dia|boa tarde|boa noite)\b/g, " ")
    .split(" ")
    .filter((p) => p && p !== "," && !FILLER.has(p) && !/^\d+$/.test(p))
    .join(" ")
    .trim();
}

function distanciaEdicao(a: string, b: string, limite: number): number {
  // Poda: diferença de tamanho maior que o limite já estoura a distância —
  // texto gigante não vira DP quadrática contra todos os bairros.
  if (Math.abs(a.length - b.length) > limite) return limite + 1;
  let anterior = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const atual = [i];
    let minimoLinha = i;
    for (let j = 1; j <= b.length; j++) {
      atual[j] = Math.min(
        anterior[j] + 1,
        atual[j - 1] + 1,
        anterior[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      minimoLinha = Math.min(minimoLinha, atual[j]);
    }
    if (minimoLinha > limite) return limite + 1;
    anterior = atual;
  }
  return anterior[b.length];
}

function limiteFuzzy(candidato: string): number {
  if (candidato.length <= 4) return 1;
  if (candidato.length <= 8) return 2;
  return 3;
}

const distintos = (lista: BairroCobertura[]): BairroCobertura[] =>
  lista.filter((b, i) => lista.findIndex((x) => x.chave === b.chave) === i);

/** Formas aceitas de todos os bairros (chave, rótulo renomeado e aliases). */
function formasAtendidas(cobertura: CoberturaVigente): string[] {
  const formas: string[] = [];
  for (const b of cobertura.bairros) {
    formas.push(b.chave);
    if (chaveBairro(b.nome) !== b.chave) formas.push(chaveBairro(b.nome));
    formas.push(...aliasesDoBairro(b.chave));
  }
  return formas;
}

/**
 * Nome declarado é bairro atendido? Exato, ou forma atendida + resto só de
 * conversa ("Centro da cidade"). "Centro Azul" não é: sobra nome de verdade.
 */
function nomeAtendido(nome: string, cobertura: CoberturaVigente): boolean {
  return formasAtendidas(cobertura).some((forma) => {
    if (nome === forma) return true;
    if (!nome.startsWith(`${forma} `)) return false;
    // Resto só de conversa ("Centro bom", sem vírgula) não é outro bairro.
    return nome.slice(forma.length + 1).split(" ").every((t) => FILLER.has(t) || CONVERSA.has(t));
  });
}

/** Lugares genéricos que não são nome de bairro declarado. */
const GENERICOS = new Set([
  "cidade", "casa", "apartamento", "apto", "sitio", "chacara", "fazenda",
  "padaria", "mercado", "escola", "igreja", "praca", "esquina", "farmacia",
  "loja", "pizzaria", "empresa", "trabalho", "esse", "essa", "este", "esta", "aqui", "ai", "numero",
  "quadra", "lote", "bloco", "complemento", "cep",
]);

const PARA_NOME = new Set([
  ",", "mas", "porem", "trabalho", "trabalhando", "estudo", "entrega",
  "entregam", "entregar", "moro", "resido", "fica",
]);

/**
 * Captura o nome depois de uma declaração ("moro no ___", "bairro é ___"):
 * até 4 tokens, para em vírgula/referência/negação/verbo. Rua, número e
 * genérico ("moro na rua das Flores", "moro em casa") não declaram bairro.
 */
function capturarNome(tokens: string[], inicio: number): string | null {
  let j = inicio;
  while (j < tokens.length && ["o", "a", "e", "do", "da", "de", "no", "na", "em"].includes(tokens[j])) j++;
  if (VIA.has(tokens[j])) return null; // "moro na rua dr joao": rua, não bairro
  const nome: string[] = [];
  while (
    j < tokens.length && nome.length < 4 && !PARA_NOME.has(tokens[j]) &&
    !REFERENCIA.has(tokens[j]) && !NEGACAO.has(tokens[j]) && !/^\d+$/.test(tokens[j])
  ) {
    nome.push(tokens[j]);
    j++;
  }
  const limpo = extrairCandidato(nome);
  if (!limpo) return null;
  const primeiro = limpo.split(" ")[0];
  if (VIA.has(primeiro) || GENERICOS.has(primeiro)) return null;
  return limpo;
}

/** A cláusula do padrão tem negação antes dele? ("não moro no Jardim Azul") */
function negadoAntes(tokens: string[], inicio: number): boolean {
  return antesNaClausula(tokens, inicio, tokens.length).some((t) => NEGACAO.has(t));
}

const PREP = new Set(["no", "na", "em", "nos", "nas"]);
const VERBOS_MORADIA = new Set(["moro", "moramos", "resido", "residimos", "morando", "residindo"]);

/**
 * Moradia declarada explicitamente, em qualquer forma comum: "meu bairro é
 * Jardim Azul", "moro no Jardim Azul", "agora é Jardim Azul", "sou do Jardim
 * Azul", "minha casa fica no Jardim Azul". Vale o declarado sobre menção
 * limpa de passagem ("trabalho no Centro, moro no Jardim Azul" → fora, não
 * Centro; "antes eu morava no Centro, agora é Jardim Azul" → fora).
 * Passado ("morava/morei") não declara moradia atual.
 */
function declaracoesResidencia(tokens: string[]): string[] {
  const nomes: string[] = [];
  const juntar = (nome: string | null) => {
    if (nome && !nomes.includes(nome)) nomes.push(nome);
  };
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (negadoAntes(tokens, i)) continue;
    if (t === "bairro") {
      juntar(capturarNome(tokens, i + 1));
    } else if (VERBOS_MORADIA.has(t)) {
      // "moro atualmente/hoje/aqui no X"; "moro perto/longe do X" é referência.
      let j = i + 1;
      while (["atualmente", "hoje", "aqui", "bem", "mesmo", "agora"].includes(tokens[j])) j++;
      if (PREP.has(tokens[j])) juntar(capturarNome(tokens, j + 1));
    } else if (t === "agora" || t === "atualmente") {
      let j = i + 1;
      if (["e", "estou", "fico", "moro", "resido"].includes(tokens[j])) j++;
      else if (!PREP.has(tokens[j])) continue;
      if (PREP.has(tokens[j])) j++;
      juntar(capturarNome(tokens, j));
    } else if (t === "sou" && ["do", "da", "de"].includes(tokens[i + 1])) {
      juntar(capturarNome(tokens, i + 2));
    } else if ((t === "casa" || t === "endereco") && ["fica", "e"].includes(tokens[i + 1])) {
      let j = i + 2;
      if (PREP.has(tokens[j])) j++;
      juntar(capturarNome(tokens, j));
    }
  }
  return nomes;
}

/**
 * Cláusula solta "no Jardim Azul" depois de falar de moradia ("moro longe do
 * Centro, no Jardim Azul"): o lugar de moradia é o da cláusula solta.
 * Endereço sem moradia ("Rua X, 123, no Jardim Azul, perto do Centro") não
 * entra aqui — continua confirmando candidato, como a auditoria pediu.
 */
function clausulaSoltaDeMoradia(
  tokens: string[],
  cobertura: CoberturaVigente,
): string | null {
  if (!tokens.some((t) => VERBOS_MORADIA.has(t) || t === "casa" || t === "fica")) {
    return null;
  }
  for (let i = 0; i < tokens.length; i++) {
    const inicioClausula = i === 0 || tokens[i - 1] === "," || tokens[i - 1] === "mas";
    if (!inicioClausula || !PREP.has(tokens[i])) continue;
    const nome = capturarNome(tokens, i + 1);
    if (nome && !nomeAtendido(nome, cobertura)) return nome;
  }
  return null;
}

/**
 * Conversa comum que sobra depois de confirmar ("tá bom", "sim senhor",
 * "sim, pode mandar", "ok então", "sim entendi"): não é nome de lugar.
 * Fora do FILLER global de propósito — "bom" em "bom tempo"/"Bom Jesus"
 * continua fazendo parte do nome quando ele é o candidato.
 */
const CONVERSA = new Set([
  "bom", "boa", "senhor", "senhora", "moco", "moca", "amigo", "amiga",
  "gente", "pessoal", "manda", "traz", "trazer", "vem", "entao", "ne",
  "viu", "entendi", "entendido", "fechou", "show", "legal", "otimo",
  "tranquilo", "suave", "logo", "mais", "esta", "to", "tou",
]);

/**
 * Tokens que sobram tirando menções de bairro, cláusula de rua e conversa
 * comum. Sobra nome de verdade = outro lugar citado ("trabalho no Centro,
 * Jardim Azul"): perguntar, nunca prometer o bairro limpo direto.
 */
function residuoDeLugar(tokens: string[], achadas: Ocorrencia[]): string[] {
  const emOcorrencia = new Set<number>();
  for (const o of achadas) for (let i = o.inicio; i < o.fim; i++) emOcorrencia.add(i);
  const emRua = new Set<number>();
  let clausula: number[] = [];
  const fechar = () => {
    if (clausula.some((i) => VIA.has(tokens[i]))) clausula.forEach((i) => emRua.add(i));
    clausula = [];
  };
  tokens.forEach((t, i) => {
    if (t === "," || t === "mas" || t === "porem") fechar();
    else clausula.push(i);
  });
  fechar();
  return tokens.filter(
    (t, i) =>
      !emOcorrencia.has(i) && !emRua.has(i) && t !== "," &&
      !FILLER.has(t) && !CONVERSA.has(t) && !REFERENCIA.has(t) && !NEGACAO.has(t) &&
      !GENERICOS.has(t) && !/^\d+$/.test(t),
  );
}

/**
 * Avalia uma pergunta de bairro em texto contra a cobertura vigente.
 * Exato limpo responde direto; negação/rua descartam a menção; referência
 * ("perto de") e dois bairros citados perguntam antes de prometer; nome
 * curto falado ("são josé", "bom tempo", "recreio") e erro de digitação
 * confirmam candidato sem taxa; nomeado fora da lista é "fora".
 */
export function avaliarBairroTexto(
  texto: string,
  cobertura: CoberturaVigente,
): ResultadoBairroTexto {
  // Teto de tamanho: mensagem gigante não trava a resposta nem vira promessa.
  const tokens = tokenizar((texto ?? "").slice(0, 2000));
  if (tokens.length === 0) return { tipo: "nao_identificado" };

  const achadas = ocorrencias(tokens, cobertura);
  const limpas = achadas.filter((o) => o.contexto === "limpa");
  const referencias = achadas.filter((o) => o.contexto === "referencia");
  const descartadas = achadas.filter(
    (o) => o.contexto === "negada" || o.contexto === "rua",
  );

  // Moradia declarada fora da lista manda sobre menção limpa de passagem
  // ("trabalho no Centro, moro no Jardim Azul" → fora; "antes eu morava no
  // Centro, agora é Jardim Azul" → fora). Parecido com atendido confirma.
  for (const declarado of declaracoesResidencia(tokens)) {
    if (nomeAtendido(declarado, cobertura)) continue;
    return avaliarCandidato(declarado, cobertura);
  }
  const solta = clausulaSoltaDeMoradia(tokens, cobertura);
  if (solta) return avaliarCandidato(solta, cobertura);

  const bairrosLimpos = distintos(limpas.map((o) => o.bairro));
  const bairrosReferencia = distintos(
    referencias.map((o) => o.bairro).filter((b) => !bairrosLimpos.some((l) => l.chave === b.chave)),
  );

  if (bairrosLimpos.length >= 2) {
    // Dois bairros atendidos citados: perguntar qual, nunca prometer um deles.
    return { tipo: "ambiguo", candidatos: bairrosLimpos, digitado: extrairCandidato(tokens) };
  }
  if (bairrosLimpos.length === 1 && bairrosReferencia.length > 0) {
    // "moro no Tucum, perto do Centro": dois citados, confirmar qual é o dele.
    return {
      tipo: "ambiguo",
      candidatos: [bairrosLimpos[0], ...bairrosReferencia],
      digitado: extrairCandidato(tokens),
    };
  }
  if (bairrosLimpos.length === 1) {
    const ocorrencia = limpas[0];
    // Outro lugar nomeado sobrando ("trabalho no Centro, Jardim Azul",
    // "entregam no Centro e no Jardim Azul?"): perguntar, nunca prometer.
    const residuo = residuoDeLugar(tokens, achadas);
    // Nome curto também é outro lugar ("trabalho no Centro, Sul"): resíduo
    // já vem sem conversa comum, então 3 letras bastam para perguntar.
    if (residuo.length >= 2 || (residuo.length === 1 && residuo[0].length >= 3)) {
      return {
        tipo: "confirmar_candidato",
        candidato: ocorrencia.bairro,
        digitado: residuo.join(" "),
      };
    }
    // Nome curtíssimo ("DR") casa fácil com rua/título: confirma sem taxa.
    if (ocorrencia.forma.length <= 2) {
      return {
        tipo: "confirmar_candidato",
        candidato: ocorrencia.bairro,
        digitado: ocorrencia.forma,
      };
    }
    return { tipo: "atendido", bairro: ocorrencia.bairro, via: ocorrencia.via };
  }
  if (bairrosReferencia.length === 1) {
    // Só referência ("perto do Centro"): confirma, nunca promete direto.
    return {
      tipo: "confirmar_candidato",
      candidato: bairrosReferencia[0],
      digitado: referencias[0].forma,
    };
  }
  if (bairrosReferencia.length > 1) {
    return { tipo: "ambiguo", candidatos: bairrosReferencia, digitado: extrairCandidato(tokens) };
  }

  // Sem menção aproveitável: avalia o que sobrou, sem as menções descartadas
  // ("não moro no Centro, moro no Jardim Azul" → Jardim Azul → fora;
  //  "não é Centro não" / "rua dr joao" → nada sobra → perguntar o bairro).
  const restantes = tokens.filter(
    (_, i) => !descartadas.some((o) => i >= o.inicio && i < o.fim),
  );
  // Segmento de rua sem bairro ("Rua das Flores, 123") não é nome de bairro:
  // corta do marcador de via até o separador quando nada foi declarado.
  const semRua = cortarSegmentoDeRua(restantes);
  const candidato = extrairCandidato(semRua);
  if (!candidato) return { tipo: "nao_identificado" };
  return avaliarCandidato(candidato, cobertura);
}

function cortarSegmentoDeRua(tokens: string[]): string[] {
  const resultado: string[] = [];
  let emRua = false;
  for (const t of tokens) {
    if (VIA.has(t)) { emRua = true; continue; }
    if (t === ",") { emRua = false; continue; }
    if (!emRua) resultado.push(t);
  }
  return resultado;
}

/** Nome parcial/curto falado e erro de digitação: confirmar antes da taxa. */
function avaliarCandidato(
  candidato: string,
  cobertura: CoberturaVigente,
): ResultadoBairroTexto {
  // Candidato longo demais não é nome de bairro: fora sem DP cara.
  if (candidato.length > 60) return { tipo: "fora", digitado: candidato.slice(0, 60) };

  // Parcial por prefixo ("picarreira", "santa") ou pelo nome curto falado,
  // que é o sufixo significativo ("são josé" = Povoado São José,
  // "bom tempo" = Entrada do bom tempo, "recreio" = Posto Recreio).
  if (candidato.length >= 4) {
    const parciais = cobertura.bairros.filter(
      (b) =>
        b.chave.startsWith(`${candidato} `) ||
        b.chave.endsWith(` ${candidato}`) ||
        chaveBairro(b.nome).endsWith(` ${candidato}`) ||
        aliasesDoBairro(b.chave).some(
          (a) => a.startsWith(`${candidato} `) || a.endsWith(` ${candidato}`),
        ),
    );
    if (parciais.length === 1) {
      return { tipo: "confirmar_candidato", candidato: parciais[0], digitado: candidato };
    }
    if (parciais.length > 1) {
      return { tipo: "ambiguo", candidatos: parciais, digitado: candidato };
    }
  }

  const limite = limiteFuzzy(candidato);
  const semLigacao = (s: string) =>
    s.split(" ").filter((p) => !["de", "do", "da", "e"].includes(p)).join(" ");
  const pontuados = cobertura.bairros
    .map((bairro) => ({
      bairro,
      d: Math.min(
        distanciaEdicao(candidato, bairro.chave, limite),
        distanciaEdicao(candidato, semLigacao(bairro.chave), limite),
        ...aliasesDoBairro(bairro.chave).map((a) => distanciaEdicao(candidato, a, limite)),
      ),
    }))
    .filter((p) => p.d <= limite)
    .sort((x, y) => x.d - y.d);

  if (pontuados.length === 0) return { tipo: "fora", digitado: candidato };
  if (pontuados.length > 1 && pontuados[1].d === pontuados[0].d) {
    return {
      tipo: "ambiguo",
      candidatos: pontuados.filter((p) => p.d === pontuados[0].d).map((p) => p.bairro),
      digitado: candidato,
    };
  }
  return { tipo: "confirmar_candidato", candidato: pontuados[0].bairro, digitado: candidato };
}

const CONFIRMA_TOKENS = new Set([
  "sim", "isso", "esse", "essa", "correto", "certo", "aham", "uhum", "pode",
  "confirmo", "confirmado", "ok", "beleza", "perfeito", "exatamente",
  "positivo", "claro", "verdade", "fechado", "combinado", "ta", "tá",
]);
const RECUSA_TOKENS = new Set([
  "nao", "nunca", "jamais", "errado", "errada", "outro", "outra", "negativo",
]);

/**
 * Resposta do cliente à confirmação de candidato ("Você quis dizer Centro?").
 * Confirmação/recusa falada dentro da frase vale ("é sim", "sim, é esse",
 * "isso aí", "beleza"); "não sei"/resposta não reconhecida é `indefinido`
 * (perguntar de novo), nunca "não entrega". Outro bairro escrito vale o novo.
 */
export function avaliarConfirmacaoCandidato(
  texto: string,
  candidatoNome: string,
  cobertura: CoberturaVigente,
): ResultadoBairroTexto | { tipo: "recusado" } | { tipo: "indefinido" } {
  const tokensComVirgula = tokenizar((texto ?? "").slice(0, 2000));
  const tokens = tokensComVirgula.filter((t) => t !== ",");
  const normalizado = tokens.join(" ");
  const bairro = cobertura.bairros.find(
    (b) => b.chave === chaveBairro(candidatoNome) || chaveBairro(b.nome) === chaveBairro(candidatoNome),
  );
  // Candidato saiu da cobertura entre a pergunta e o "sim": não promete,
  // volta a perguntar o bairro (sem loop de confirmação).
  if (!bairro) return { tipo: "nao_identificado" };
  if (!normalizado) return { tipo: "indefinido" };

  // Incerteza em qualquer ponto da frase nunca libera nem nega: perguntar
  // de novo mantendo o candidato. Vale sem "que" ("acho esse", "parece
  // esse") e nas formas comuns ("deve ser esse", "creio que é esse",
  // "imagino que sim", "penso que é esse") — o resíduo da frase de dúvida
  // não é nome de bairro fora.
  if (/\b(nao sei|sei la|talvez|acho|parece|pode ser|deve ser|creio|imagino|penso|suponho|quem sabe|provavelmente|provavel|possivelmente)\b/.test(normalizado)) {
    return { tipo: "indefinido" };
  }

  // Cliente corrigiu escrevendo outro bairro (atendido ou parecido): vale o novo.
  // "não é Centro, é Tucum" cai aqui pela negação de contexto.
  const novo = avaliarBairroTexto(texto, cobertura);
  if (
    (novo.tipo === "atendido" && novo.bairro.chave !== bairro.chave) ||
    novo.tipo === "confirmar_candidato" ||
    novo.tipo === "ambiguo"
  ) {
    // Mas "é esse aí" não é bairro novo: só vale se houver menção de bairro
    // ou nome parecido de verdade, o que os tipos acima já garantem.
    if (!(novo.tipo === "confirmar_candidato" && novo.candidato.chave === bairro.chave &&
          tokens.some((t) => CONFIRMA_TOKENS.has(t)))) {
      return novo;
    }
  }

  // Correção explícita para bairro fora vence token de confirmação:
  // "sim, mas meu bairro é Jardim Azul", "confirmado, Jardim Azul",
  // "aham, é Jardim Azul" são fora — nunca liberam o candidato. Vale também
  // sem vírgula e com nome de uma palavra só, do jeito que o cliente digita
  // no WhatsApp: "sim Alvorada", "ok Alvorada", "isso Alvorada" corrigem o
  // candidato, não confirmam. Resíduo já vem sem conversa comum ("tá bom",
  // "sim senhor", "sim, pode mandar" continuam liberando).
  if (novo.tipo === "fora") {
    const residuo = residuoDeLugar(tokensComVirgula, ocorrencias(tokensComVirgula, cobertura))
      .filter((t) => !CONFIRMA_TOKENS.has(t) && !RECUSA_TOKENS.has(t));
    const explicita =
      declaracoesResidencia(tokensComVirgula).length > 0 ||
      tokens.some((t) => t === "mas" || t === "porem") ||
      // "é Jardim Azul": cópula seguida do nome que sobrou
      tokens.some((t, i) => t === "e" && residuo.includes(tokens[i + 1])) ||
      // "confirmado, Jardim Azul": nome solto em cláusula própria
      (tokensComVirgula.includes(",") && residuo.length > 0) ||
      // "sim Alvorada" / "com certeza Alvorada": nome de lugar sobrando
      // após confirmação (token ou locução) é correção, não confirmação
      (residuo.length > 0 &&
        (tokens.some((t) => CONFIRMA_TOKENS.has(t)) || /\bcom certeza\b/.test(normalizado))) ||
      residuo.length >= 2;
    if (explicita && residuo.length > 0) {
      return { tipo: "fora", digitado: residuo.join(" ") };
    }
  }

  const temRecusa = tokens.some((t) => RECUSA_TOKENS.has(t));
  const temConfirma =
    tokens.some((t) => CONFIRMA_TOKENS.has(t)) ||
    /\bcom certeza\b/.test(normalizado) ||
    (novo.tipo === "atendido" && novo.bairro.chave === bairro.chave);
  if (temRecusa && !/\bsim\b/.test(normalizado)) return { tipo: "recusado" };
  if (temConfirma && !temRecusa) return { tipo: "atendido", bairro, via: "nome" };
  if (temRecusa) return { tipo: "recusado" };

  // Correção explícita para bairro fora da lista ("moro no Jardim Azul",
  // "é Jardim Azul"): aí sim é fora. Resposta solta não reconhecida, não.
  if (
    novo.tipo === "fora" &&
    (/\b(moro|bairro)\b/.test(normalizado) || novo.digitado.includes(" "))
  ) {
    return novo;
  }
  return { tipo: "indefinido" };
}
