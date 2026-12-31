// Desistência e dúvida — módulo puro (pacote ChefBot, área 2/12).
// Listas completas de ~/workspace/chefbot/palavras-desistencia.md (aprovado 2026-12-30).
// Sem rede, sem Redis, sem envio: só classifica e decide. Integração é da área 12.
//
// Correção pós-auditoria (F1–F5): frase curta/ambígua ("não quero",
// "não precisa", "cancela", "deixa", "esquece"...) NÃO casa por contenção
// solta. Ela só vale se o trecho for ela mesma, com no máximo palavras de
// abertura ("eu", "então", "infelizmente"...) antes e fecho ("obrigado",
// "aí", "por favor", "hoje"...) depois. Seguida de objeto/item
// ("não quero cebola", "cancela a coca", "não precisa de troco",
// "não precisa entregar, eu busco", "deixa a pizza na portaria") é pedido
// normal, não desistência. As listas e os textos aprovados não mudaram;
// mudou a regra de casamento. Na dúvida entre matar um pedido e deixar o
// fluxo normal/atendente resolver, este módulo escolhe NÃO matar.
//
// Segunda correção (reauditoria F9/F10): TODO padrão/conjunto comparado com
// texto normalizado é escrito já normalizado ou passa por `conjunto()`
// (que normaliza cada entrada). "encerrar"->"encerar", "encerra"->"encera",
// "posso"->"poso", "possível"->"posivel": padrão sem colapso nunca casava e
// "não quero encerrar" / "posso encerrar?" viravam certeza. Pedido de novo
// ("quero pizza", "manda uma pizza", "só a pizza", "manda logo",
// "desisti não") vence desistência anterior, no mesmo trecho ou no anterior.
//
// Terceira correção (reauditoria 2, F12): desistência curta e clara caía em
// "nenhum" — "sim" de abertura/fecho ("cancela sim", "sim cancela",
// "hoje não sim"), "manda/traz (logo) cancelar/encerrar/desistir" lido
// como pedido de novo (o objeto é o verbo de desistência, não item) e
// adversativa sem vírgula ("quero pizza mas/porém/só que cancela"), que
// agora separa trecho como a vírgula. Correção de quem quer (F10) e
// objeto/item (F1) continuam vencendo: "cancela a coca sim",
// "manda cancelar a coca" e "desisti mas quero pizza" seguem "nenhum".

export const MENSAGEM_DESPEDIDA =
  "Tudo bem, eu entendo. Quando precisar, é só chamar de novo, tá? Tenha uma ótima noite 😊💛";

export const MENSAGEM_DUVIDA =
  "🙏 Entendi sua pressa. A atendente, no momento, está muito ocupada. Pelo link você pede na hora e não fica esperando: chefedapizza.com.br/cardapio";

// CERTEZA — para na hora (lista completa do arquivo).
export const FRASES_CERTEZA: readonly string[] = [
  "desisti", "desistir", "desisto", "vou desistir", "cancela", "cancelar",
  "cancela aí", "pode cancelar", "quero cancelar", "não quero mais",
  "nao quero mais", "não vou querer", "não vou pedir", "não quero pedir",
  "não precisa mais", "não precisa", "pode parar", "para por aí", "encerra",
  "pode encerrar", "já pedi em outro lugar", "pedi em outro lugar",
  "já comprei em outro lugar", "vou pedir em outro lugar", "não vou esperar",
  "cansei de esperar", "desisti de esperar", "deixa quieto", "deixa pra lá",
  "deixa para lá", "esquece isso", "pode esquecer", "não quero",
  "não vou querer não", "hoje não vou pedir", "fica pra outro dia",
  "fica para outro dia", "outro dia eu peço", "não vai dar",
  "não vai dar pra mim", "não vai dar para mim",
];

// DÚVIDA — nunca perguntar se quer encerrar; acolher e voltar ao link.
export const FRASES_DUVIDA: readonly string[] = [
  "esquece", "deixa", "tá demorando", "ta demorando", "demorando demais",
  "muito demorado", "ninguém responde", "ninguem responde",
  "cadê a atendente", "cade a atendente", "vou sair", "tô saindo",
  "to saindo", "depois eu vejo", "depois eu peço", "mais tarde eu peço",
  "agora não", "hoje não", "obrigado mesmo assim", "valeu mesmo assim",
];

// Jeitos errados e abreviações aceitos — certeza, exceto "eskese/esqueçe",
// que são o "esquece" da dúvida escrito errado (não o "esquece isso").
// (Decisão do agente 2 registrada para o Lucas confirmar — auditoria F8.)
export const FRASES_CERTEZA_ESCRITA_ERRADA: readonly string[] = [
  "desistí", "dezisti", "desitir", "desistiir", "cansela", "cancella",
  "cancelah", "canselar", "cancelarr", "nao qero mais", "não qero mais",
  "nao quero mas", "não quero mas", "n quero mais", "ñ quero mais",
  "naum quero mais", "num quero mais", "deixa pra la", "dexa pra lá",
  "dexa pra la", "nao vou pedi", "não vou pedi",
  "nao precisa mas", "não precisa mas", "pode para", "ja pedi em outro luga",
  "já pedi em outro luga", "cansei d espera", "cansei de espera",
  "nao vou espera", "não vou espera",
];

export const FRASES_DUVIDA_ESCRITA_ERRADA: readonly string[] = ["eskese", "esqueçe"];

/**
 * Normaliza para comparar: minúsculas, sem acento, sem pontuação,
 * letras repetidas juntadas ("desistiii" -> "desisti", "cancelaaa" -> "cancela").
 * A mesma normalização é aplicada às listas, então "cancella" e "cancela"
 * caem na mesma forma.
 */
export function normalizar(texto: string): string {
  return texto
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/(.)\1+/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Conjunto comparado com palavras JÁ normalizadas: cada entrada passa pela
 * mesma normalização (F9). Escrever "posso"/"encerrar"/"encerrou" aqui é
 * seguro porque vira "poso"/"encerar"/"encerou" antes de comparar.
 */
function conjunto(palavras: readonly string[]): Set<string> {
  return new Set(palavras.map((p) => normalizar(p)));
}

// Palavras de abertura aceitas ANTES de frase curta/ambígua no mesmo trecho
// ("eu não quero mais", "então cancela", "infelizmente hoje não").
// Qualquer outra palavra antes (item, nome, verbo de pedido) impede o
// casamento da frase curta: "cebola eu não quero" é recusar item.
const ABERTURA_OK = conjunto([
  "eu", "voce", "vc", "gente", "a", "o", "oi", "ola", "bom", "dia", "tarde",
  "noite", "entao", "mas", "e", "por", "favor", "desculpa", "infelizmente",
  "sinceramente", "realmente", "olha", "ei", "ah", "eh", "poxa", "nossa",
  "cara", "mano", "amigo", "amiga", "senhor", "senhora", "moco", "moca",
  "atendente", "hoje", "agora", "ja", "ainda", "so", "apenas", "melhor",
  "acho", "que", "pode", "vou", "quero", "preciso", "tenho", "decidi",
  "prefiro", "gostaria", "queria", "de", "pra", "para", "mim", "neste", "nesse",
  "momento", "aqui", "tava", "estava", "esperando", "esperei", "faz",
  "tempo", "demorou", "demais", "muito", "cansei", "cansado", "cansada",
  "esperar", "sabe", "entende", "sim", "ta", "demorando",
]);

// Fecho aceito DEPOIS da frase no mesmo trecho ("cancela aí, obrigado",
// "não quero mais hoje", "desisti de esperar"). Qualquer palavra fora do
// fecho (objeto/item: cebola, coca, troco, portaria, entregar, buscar...)
// impede o casamento.
const FECHO_OK = conjunto([
  "obrigado", "obrigada", "valeu", "ai", "por", "favor", "ta", "ok",
  "entao", "mesmo", "assim", "hoje", "agora", "desculpa", "tchau", "flw",
  "abraco", "abracos", "nada", "nao", "mais", "ja", "logo", "viu", "ne",
  "pelo", "amor", "deus", "de", "vez", "jeito", "nenhum", "nenhuma",
  "isso", "disso", "tudo", "pra", "para", "la", "depois", "mim", "aqui",
  "gente", "demais", "muito", "posso", "consigo", "esperar", "aguardar",
  "pedir", "continuar", "ficar", "saber", "nem", "so", "somente", "apenas",
  "verdade", "enquanto", "nesse", "neste", "momento", "outro", "dia",
  "amanha", "sim",
]);

// "cancela o pedido / minha compra / a conta" é desistência de verdade;
// "cancela a coca" é cancelar item. Só estes substantivos podem seguir a
// frase (com artigo/possessivo opcional), além do fecho.
const SUBSTANTIVO_PEDIDO = conjunto(["pedido", "compra", "conta"]);
const ARTIGO_OK = conjunto([
  "o", "a", "meu", "minha", "esse", "essa", "este", "esta", "aquele", "aquela",
]);

// Frases curtas/ambíguas: abertura E fecho estritos (normalizadas).
const ESTRITAS = conjunto([
  // certeza
  "desisti", "dezisti", "desistir", "desitir", "desisto", "vou desistir",
  "cancela", "cansela", "cancelah", "cancelar", "canselar", "cancela ai",
  "pode cancelar", "quero cancelar", "nao quero", "nao quero mais",
  "nao qero mais", "nao quero mas", "n quero mais", "naum quero mais",
  "num quero mais", "nao vou querer", "nao vou querer nao", "nao vou pedir",
  "nao vou pedi", "nao quero pedir", "nao precisa", "nao precisa mais",
  "nao precisa mas", "pode parar", "pode para", "para por ai", "encerra",
  "pode encerrar", "pode esquecer", "nao vou esperar", "nao vou espera",
  "hoje nao vou pedir", "nao vai dar",
  // dúvida
  "esquece", "eskese", "deixa", "vou sair", "to saindo", "agora nao",
  "hoje nao",
]);
// As demais frases das listas são inequívocas ("já pedi em outro lugar",
// "cansei de esperar", "tá demorando"...): abertura livre, mas o fecho
// continua estrito ("deixa pra lá a coca" não encerra tudo).

// Palavras que NUNCA casam por aproximação (F3/F4): pagar ≠ parar,
// deixo ≠ deixa, esqueci ≠ esquece, terceira pessoa ≠ desistência do cliente.
const NUNCA_APROXIMADA = conjunto([
  "pagar", "pago", "paga", "paguei", "pagando", "pagamento",
  "desistiu", "desistiram", "desiste", "desistem", "cancelou", "cancelaram",
  "cancela", "encerrou", "deixo", "deixei", "deixou", "esqueci", "esqueceu",
  "esqueceram", "cair", "caiu", "passar", "passa", "passando",
  "encerraram", "encerrando", "cancelando", "desistindo",
]);

// Verbos de desistência NA FORMA NORMALIZADA (F9): encerrar->encerar,
// encerra->encera, encerre->encere, encerro->encero, encerrei->encerei,
// encerraria->enceraria. Padrão escrito "encerrar" nunca casa o texto
// normalizado — foi assim que "não quero encerrar" virou certeza.
const VERBO_CANCELAR =
  "(?:cancelar|cancela|cancele|cancelei|cancelarei|cancelaria|cancelo" +
  "|desistir|desisti|desisto|desista|desistirei|desistiria" +
  "|encerar|encera|encere|encero|encerei|encerarei|enceraria" +
  "|parar|pare|paro|pararei|pararia)";
// Palavras que podem ficar entre a negação e o verbo:
// "não quero mais cancelar", "não quero que você cancele",
// "não pretendo encerrar", "nunca vou desistir", "sem encerrar",
// "não tenho intenção de encerrar", "nem pensar em desistir".
// "posso" normalizado é "poso".
const MEIO_NEGACAO =
  "(?:quero|quer|queria|queremos|vou|vai|vamos|ia|iria|pretendo|pretendia|penso|pensando|pensar|pensava|preciso|precisa|mais|que|voce|vc|eu|gente|de|em|jeito|forma|maneira|nenhum|nenhuma|alguma|tenho|intencao|e|era|pra|para|pode|poso|consigo|devo|deveria|cogito|tava|estava|ainda|agora|hoje|so|mesmo)";

// Negações/correções que NÃO são desistência (F2/F4/F9/F10), por trecho.
const PADROES_CORRECAO: readonly RegExp[] = [
  new RegExp(`\\b(nao|nunca|jamais|sem|nem)(?:\\s+${MEIO_NEGACAO}){0,5}\\s+${VERBO_CANCELAR}\\b`),
  new RegExp(`\\b${VERBO_CANCELAR}\\s+(nada|nunca|jamais|nem\\s+pensar)\\b`),
  // "de jeito nenhum vou encerrar" / "nem pensar em encerrar".
  new RegExp(`\\bde\\s+(jeito|forma|maneira)\\s+(nenhum|nenhuma|alguma)\\b.*\\b${VERBO_CANCELAR}\\b`),
  new RegExp(`\\bnem\\s+pensar\\b.*\\b${VERBO_CANCELAR}\\b`),
  // "não manda cancelar" / "não pode mandar encerrar" (F12): negar o
  // comando de cancelar é correção, não desistência.
  new RegExp(`\\b(nao|nunca|jamais|nem)\\s+(pode\\s+)?(manda|mandar|traz|trazer)\\s+(logo\\s+)?${VERBO_CANCELAR}\\b`),
  // "desisti não" / "cancela não" / "desisti não quero pizza" (F10):
  // o "não" logo depois do verbo desfaz, não confirma. Com vírgula
  // ("desisti, não quero mais") são trechos separados e continua certeza.
  /^(sim\s+)?(desisti|desisto|desistir|cancela|cancelar|encera|encerar|para|parar)\s+nao(\s+sim)?(\s+(quero|queria|manda|traz|vou|pode)\b.*)?$/,
  /\bainda\s+(quero|vou\s+pedir|vou\s+querer)\b(?!\s+(cancelar|desistir|encerar|parar))/,
  /\b(quero|vou)\s+continuar\b/,
  /\bcontinuo\s+querendo\b/,
  /\bmudei\s+de\s+ideia\b/,
  /\b(voltei|volta)\s+atras\b/,
  // "não esquece a coca" / "não deixa na portaria": é o contrário de desistir.
  /\bnao\s+(esquece|esqueca|deixa|deixe)\b/,
  // "não vou sair" / "não tô saindo": cliente fica.
  /\bnao\s+(vou\s+sair|to\s+saindo|estou\s+saindo)\b/,
  // "não tá demorando": sem reclamação, sem dúvida.
  /\bnao\s+(ta\s+|esta\s+)?demorando\b/,
];

// Pergunta/hipótese sobre cancelar não é desistência consumada (F5/F9):
// "posso encerrar?", "como encerra/encerro?", "dá pra encerrar?",
// "e se eu encerrar, perco?". "posso"->"poso", "possível"->"posivel".
// Segue fluxo normal/atendente.
const PADROES_PERGUNTA_HIPOTESE: readonly RegExp[] = [
  new RegExp(`\\b(e\\s+)?se\\b.*\\b(${VERBO_CANCELAR}|nao\\s+quiser|nao\\s+quero)\\b`),
  new RegExp(`\\b(poso|consigo|como|da\\s+pra|da\\s+para|tem\\s+como|e\\s+posivel|queria\\s+saber|gostaria\\s+de\\s+saber|duvida)\\b.*\\b${VERBO_CANCELAR}\\b`),
  /\bcaso\s+(eu\s+)?(desista|cancele|encere|pare)\b/,
];

// Cliente pedindo de novo vence desistência anterior (F10), no trecho
// seguinte ou no mesmo trecho depois dela: "desisti, quero pizza",
// "cancela, manda uma pizza", "não quero mais nada, só a pizza",
// "cansei de esperar, manda logo", "deixa pra lá quero só pizza".
// Itens na forma normalizada: pizza->piza, mussarela->musarela.
// Sozinho, pedido é só pedido normal (não marca aindaQuer).
const ITEM_PEDIDO =
  "(?:piza|coca|refrigerante|refri|calabresa|musarela|frango|catupiry|lanche|bebida|suco|guarana|acai)";
const PADROES_PEDIDO_DE_NOVO: readonly RegExp[] = [
  /\b(quero|queria|vou)\s+(uma|um|pedir|mais)\b(?!\s+(cancelar|desistir|encerar|parar))/,
  new RegExp(`\\b(quero|queria|vou\\s+querer|vou\\s+pedir)\\s+(so\\s+)?(a\\s+|o\\s+|uma\\s+|um\\s+|minha\\s+|meu\\s+)?${ITEM_PEDIDO}\\b`),
  // "quero só" (só isso) — mas não "quero só cancelar".
  /\b(quero|queria)\s+so\b(?!\s+(cancelar|desistir|encerar|parar))/,
  new RegExp(`\\b(manda|traz|entrega|coloca|bota|pode\\s+mandar|pode\\s+trazer|pode\\s+entregar|me\\s+manda|me\\s+traz)\\s+(logo\\s+)?(uma\\s+|um\\s+|a\\s+|o\\s+|minha\\s+|meu\\s+|so\\s+)?${ITEM_PEDIDO}\\b`),
  // Pressa de quem quer: "manda logo" / "traz logo" / "entrega logo".
  // Mas "manda logo cancelar" é desistência (F12): o objeto é o verbo
  // de cancelar, não item — não conta como pedido de novo.
  /\b(manda|traz|entrega)\s+logo\b(?!\s+(cancelar|desistir|encerar|parar|cancela|encera)\b)/,
  /\bpode\s+(mandar|trazer|entregar)\b(?!\s+(logo\s+)?(cancelar|desistir|encerar|parar|cancela|encera)\b)/,
  // "só a pizza" / "só pizza" / "só uma coca": o item que fica.
  new RegExp(`\\bso\\s+(a\\s+|o\\s+|uma\\s+|um\\s+)?${ITEM_PEDIDO}\\b`),
];

// "só a pizza, não quero mais nada": o "mais nada" é o resto do pedido,
// não desistência — só vale se um item já apareceu antes (F10).
const PADRAO_NAO_MAIS_NADA =
  /\bnao\s+(quero|preciso|precisa|vou\s+querer|vou\s+precisar)\s+(de\s+)?(mais\s+nada|nada\s+mais|nada)\b/;

// Dúvida fraca sozinha antes do item ("deixa só a pizza") é instrução de
// pedido, não correção: não marca aindaQuer.
const FRASES_DUVIDA_FRACA = conjunto([
  "deixa", "esquece", "eskese", "esqueçe", "vou sair", "tô saindo",
  "agora não", "hoje não",
]);

/**
 * Posição do pedido-de-novo mais cedo no trecho, ou -1. Pedido negado
 * ("não quero pizza", "hoje não quero pizza", "não manda pizza") não é
 * pedido: a negação colada antes do verbo cancela o padrão.
 */
function posicaoPedidoDeNovo(norm: string): number {
  if (norm.includes("outro lugar")) return -1;
  let menor = -1;
  for (const padrao of PADROES_PEDIDO_DE_NOVO) {
    const m = padrao.exec(norm);
    if (!m) continue;
    const antes = norm.slice(0, m.index).trimEnd();
    if (/\b(nao|nunca|jamais|nem|sem)$/.test(antes)) continue;
    if (menor === -1 || m.index < menor) menor = m.index;
  }
  return menor;
}

interface Trecho {
  norm: string;
  palavras: string[];
  /** Trecho terminava em "?" ("pode encerrar?" é pergunta, não ordem). */
  pergunta?: boolean;
}

function dividirTrechos(textoBruto: string): Trecho[] {
  const partes = textoBruto.split(/([,.;!?…\n]+)/);
  const trechos: Trecho[] = [];
  for (let i = 0; i < partes.length; i += 2) {
    // Adversativa sem vírgula separa trecho como a vírgula (F12):
    // "quero pizza mas cancela" / "desisti porém quero pizza" /
    // "quero pizza só que cancela". "mais" não é "mas" e "só queijo"
    // não é "só que" (fronteira de palavra nos dois lados).
    const subpartes = (partes[i] ?? "").split(/\b(?:mas|por[ée]m|s[óo]\s+que)\b/i);
    subpartes.forEach((subparte, indice) => {
      const norm = normalizar(subparte);
      if (!norm) return;
      trechos.push({
        norm,
        palavras: norm.split(" "),
        // O "?" fecha o trecho de pontuação inteiro: só a última
        // subparte é a pergunta ("quero pizza mas cancela?").
        pergunta:
          indice === subpartes.length - 1 &&
          (partes[i + 1] ?? "").includes("?"),
      });
    });
  }
  return trechos;
}

function fechoOk(depois: string[]): boolean {
  let resto = depois;
  // "o pedido" / "minha compra" / "a conta" logo depois da frase.
  if (resto.length >= 2 && ARTIGO_OK.has(resto[0]) && SUBSTANTIVO_PEDIDO.has(resto[1])) {
    resto = resto.slice(2);
  } else if (resto.length >= 1 && SUBSTANTIVO_PEDIDO.has(resto[0])) {
    resto = resto.slice(1);
  }
  return resto.every((p) => FECHO_OK.has(p));
}

function aberturaOk(antes: string[], estrita: boolean): boolean {
  if (estrita) return antes.every((p) => ABERTURA_OK.has(p));
  // Frase inequívoca: abertura livre, exceto terceira pessoa colada
  // ("ele tá demorando" é o entregador, não o cliente desistindo).
  const ultima = antes[antes.length - 1];
  return !(ultima === "ele" || ultima === "ela" || ultima === "eles" || ultima === "elas");
}

// "manda/traz (logo) cancelar/encerrar/desistir/parar" (F12): comando
// cujo objeto é o verbo de desistência — certeza, não pedido de novo.
// Abertura estrita antes do comando ("então manda cancelar", "sim manda
// cancelar", "pode mandar cancelar", "me manda cancelar") e fecho
// estrito depois do verbo ("manda cancelar aí/sim/o pedido/tudo");
// objeto/item depois continua nenhum ("manda cancelar a coca", F1).
// Devolve a frase da lista correspondente, ou null.
const COMANDO_MANDA = conjunto([
  "manda", "mandar", "traz", "trazer", "entrega", "entregar",
]);
const VERBO_MANDA_CANCELAR: Record<string, string> = {
  cancelar: "cancelar",
  cancela: "cancela",
  desistir: "desistir",
  encerar: "pode encerrar",
  encera: "encerra",
  parar: "pode parar",
};
function casaMandaCancelar(palavrasTrecho: string[]): string | null {
  for (let i = 0; i < palavrasTrecho.length; i++) {
    if (!COMANDO_MANDA.has(palavrasTrecho[i])) continue;
    let j = i + 1;
    if (palavrasTrecho[j] === "logo") j++;
    const frase = VERBO_MANDA_CANCELAR[palavrasTrecho[j] ?? ""];
    if (!frase) continue;
    // "pode/me" colados antes do comando fazem parte dele.
    const antes = palavrasTrecho.slice(0, i);
    while (antes.length > 0 && (antes[antes.length - 1] === "pode" || antes[antes.length - 1] === "me")) {
      antes.pop();
    }
    // Antes também pode ser outra desistência no mesmo trecho
    // ("desisti manda logo cancelar"): certeza + certeza não vira nenhum.
    const antesOk = antes.every(
      (p) => ABERTURA_OK.has(p) || p in VERBO_MANDA_CANCELAR || p === "desisti" || p === "desisto",
    );
    if (!antesOk) continue;
    if (!fechoOk(palavrasTrecho.slice(j + 1))) continue;
    return frase;
  }
  return null;
}

// Distância de edição com transposição (Damerau simplificado).
function distancia(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const d: number[][] = Array.from({ length: m + 1 }, (_, i) =>
    Array.from({ length: n + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)),
  );
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const custo = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + custo);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
  }
  return d[m][n];
}

/**
 * Casa a frase dentro do trecho respeitando abertura/fecho.
 * Aproximada (erro pequeno de escrita): mesma quantidade de palavras,
 * palavra curta (<=3 letras) exata, palavra >=4 aceita 1 erro, >=8 aceita
 * 2, total <=2, primeira letra igual e palavra fora da lista
 * NUNCA_APROXIMADA ("pode pagar" nunca vira "pode parar").
 */
function casaNoTrecho(
  palavrasTrecho: string[],
  fraseNorm: string,
  estrita: boolean,
  aproximada: boolean,
): boolean {
  const palavrasFrase = fraseNorm.split(" ");
  if (palavrasFrase.length > palavrasTrecho.length) return false;
  for (let inicio = 0; inicio + palavrasFrase.length <= palavrasTrecho.length; inicio++) {
    const antes = palavrasTrecho.slice(0, inicio);
    const depois = palavrasTrecho.slice(inicio + palavrasFrase.length);
    if (!aberturaOk(antes, estrita) || !fechoOk(depois)) continue;
    let erros = 0;
    let ok = true;
    for (let k = 0; k < palavrasFrase.length; k++) {
      const alvo = palavrasFrase[k];
      const palavra = palavrasTrecho[inicio + k];
      if (alvo === palavra) continue;
      if (!aproximada) { ok = false; break; }
      if (alvo.length <= 3 || palavra[0] !== alvo[0] || NUNCA_APROXIMADA.has(palavra)) {
        ok = false; break;
      }
      const limite = alvo.length >= 8 ? 2 : 1;
      const dist = distancia(palavra, alvo);
      if (dist > limite) { ok = false; break; }
      erros += dist;
      if (erros > 2) { ok = false; break; }
    }
    if (ok && (!aproximada || erros > 0)) return true;
  }
  return false;
}

interface FraseLista { original: string; norm: string; estrita: boolean }
function preparar(frases: readonly string[]): FraseLista[] {
  return frases
    .map((f) => {
      const norm = normalizar(f);
      return { original: f, norm, estrita: ESTRITAS.has(norm) };
    })
    .sort((a, b) => b.norm.length - a.norm.length);
}
const CERTEZA_NORM = preparar([...FRASES_CERTEZA, ...FRASES_CERTEZA_ESCRITA_ERRADA]);
const DUVIDA_NORM = preparar([...FRASES_DUVIDA, ...FRASES_DUVIDA_ESCRITA_ERRADA]);

export type TipoDesistencia = "certeza" | "duvida" | "nenhum";

export interface Classificacao {
  tipo: TipoDesistencia;
  /** Frase da lista (ou aprendida) que casou; null se nenhum. */
  fraseCorrespondente: string | null;
  via: "exata" | "aproximada" | "aprendida" | "negacao" | "nenhum";
  /** Cliente disse que ainda quer / negou o cancelamento / corrigiu. */
  aindaQuer: boolean;
  normalizado: string;
}

interface ResultadoTrecho {
  tipo: TipoDesistencia;
  frase: string | null;
  via: Classificacao["via"];
}

function classificarTrecho(
  trecho: Trecho,
  frasesAprendidasCerteza: readonly string[],
): ResultadoTrecho {
  // Certeza antes da dúvida ("esquece isso" > "esquece";
  // "hoje não vou pedir" > "hoje não").
  for (const f of CERTEZA_NORM) {
    if (casaNoTrecho(trecho.palavras, f.norm, f.estrita, false)) {
      return { tipo: "certeza", frase: f.original, via: "exata" };
    }
  }
  // "manda cancelar" e família (F12), antes da dúvida.
  const mandaCancelar = casaMandaCancelar(trecho.palavras);
  if (mandaCancelar) {
    return { tipo: "certeza", frase: mandaCancelar, via: "exata" };
  }
  // Aprendida: casamento estrito de trecho inteiro (defesa extra — palavra
  // comum promovida por engano não mata "quero uma pizza").
  for (const aprendida of frasesAprendidasCerteza) {
    const norm = normalizar(aprendida);
    if (norm && casaNoTrecho(trecho.palavras, norm, true, false)) {
      return { tipo: "certeza", frase: aprendida, via: "aprendida" };
    }
  }
  for (const f of DUVIDA_NORM) {
    if (casaNoTrecho(trecho.palavras, f.norm, f.estrita, false)) {
      return { tipo: "duvida", frase: f.original, via: "exata" };
    }
  }
  for (const f of CERTEZA_NORM) {
    if (casaNoTrecho(trecho.palavras, f.norm, f.estrita, true)) {
      return { tipo: "certeza", frase: f.original, via: "aproximada" };
    }
  }
  for (const f of DUVIDA_NORM) {
    if (casaNoTrecho(trecho.palavras, f.norm, f.estrita, true)) {
      return { tipo: "duvida", frase: f.original, via: "aproximada" };
    }
  }
  return { tipo: "nenhum", frase: null, via: "nenhum" };
}

/**
 * Classifica a mensagem trecho a trecho, na ordem. Correção posterior
 * ("cancela? não, quero continuar") vence o trecho anterior; certeza
 * posterior ("ainda quero, cancela aí") vence a correção anterior.
 * `frasesAprendidasCerteza` são as do aprendizado já promovidas.
 */
export function classificarDesistencia(
  texto: string,
  frasesAprendidasCerteza: readonly string[] = [],
): Classificacao {
  const trechos = dividirTrechos(texto ?? "");
  let atual: ResultadoTrecho = { tipo: "nenhum", frase: null, via: "nenhum" };
  let aindaQuer = false;
  // Item já pedido nesta mensagem ("só a pizza"): um "não quero mais nada"
  // depois dele é o resto do pedido, não desistência (F10).
  let viuPedidoItem = false;
  const restantes: string[] = [];

  for (const trecho of trechos) {
    if (PADROES_CORRECAO.some((p) => p.test(trecho.norm))) {
      atual = { tipo: "nenhum", frase: null, via: "negacao" };
      aindaQuer = true;
      continue;
    }
    if (
      PADROES_PERGUNTA_HIPOTESE.some((p) => p.test(trecho.norm)) ||
      // "pode encerrar?" / "cancela?" / "manda cancelar?" / "cancela sim?"
      // com "?" é pergunta, não ordem; sem "?", continuam certeza.
      (trecho.pergunta &&
        new RegExp(
          `^(sim\\s+)?((pode\\s+)?(manda|mandar|traz|trazer)\\s+(logo\\s+)?|pode\\s+|poso\\s+|consigo\\s+)?${VERBO_CANCELAR}(\\s+sim)?$`,
        ).test(trecho.norm))
    ) {
      restantes.push(trecho.norm);
      continue;
    }
    restantes.push(trecho.norm);
    const resultado = classificarTrecho(trecho, frasesAprendidasCerteza);
    const posPedido = posicaoPedidoDeNovo(trecho.norm);

    if (posPedido >= 0) {
      // Pedido depois de desistência no MESMO trecho, sem vírgula:
      // "desisti quero pizza", "não quero mais nada só a pizza",
      // "cansei de esperar manda logo". O que vem antes do pedido é
      // classificado sozinho; certeza (ou dúvida forte, "tá demorando
      // manda logo") antes + pedido depois = cliente quer.
      const prefixo = trecho.norm.slice(0, posPedido).trim();
      const antes = prefixo
        ? classificarTrecho(
            { norm: prefixo, palavras: prefixo.split(" ") },
            frasesAprendidasCerteza,
          )
        : null;
      const duvidaFraca =
        antes?.tipo === "duvida" &&
        antes.frase !== null &&
        FRASES_DUVIDA_FRACA.has(normalizar(antes.frase));
      if (antes && antes.tipo !== "nenhum" && !duvidaFraca) {
        atual = { tipo: "nenhum", frase: null, via: "negacao" };
        aindaQuer = true;
        viuPedidoItem = true;
        continue;
      }
      if (resultado.tipo === "nenhum") {
        // Pedido em trecho próprio desfaz certeza/dúvida anterior:
        // "desisti, manda uma pizza" / "não quero mais nada, só a pizza".
        if (atual.tipo !== "nenhum") {
          atual = { tipo: "nenhum", frase: null, via: "negacao" };
          aindaQuer = true;
        }
        viuPedidoItem = true;
        continue;
      }
      // Pedido antes e desistência depois no mesmo trecho
      // ("quero pizza cancela"): a desistência posterior vence, abaixo.
    } else if (viuPedidoItem && PADRAO_NAO_MAIS_NADA.test(trecho.norm)) {
      atual = { tipo: "nenhum", frase: null, via: "negacao" };
      aindaQuer = true;
      continue;
    }

    if (resultado.tipo === "certeza") {
      atual = resultado;
      aindaQuer = false;
      viuPedidoItem = false;
    } else if (resultado.tipo === "duvida") {
      if (atual.tipo !== "certeza") atual = resultado;
    }
  }

  return {
    tipo: atual.tipo,
    fraseCorrespondente: atual.frase,
    via: atual.via,
    aindaQuer,
    normalizado: restantes.join(" "),
  };
}

export interface DecisaoMensagem {
  classificacao: Classificacao;
  acao: "parar-ciclo" | "acolher-e-continuar" | "seguir-fluxo-normal" | "sem-resposta";
  /** Texto a enviar; null = não enviar nada por esta área. */
  mensagem: string | null;
  contemLink: boolean;
  zerarContagem: boolean;
  encerrarConversa: boolean;
  /** Dúvida continua no ciclo 6–9; nunca perguntar se quer encerrar. */
  continuaCiclo69: boolean;
  perguntarEncerrar: false;
}

export function avaliarMensagem(
  texto: string,
  frasesAprendidasCerteza: readonly string[] = [],
): DecisaoMensagem {
  const classificacao = classificarDesistencia(texto, frasesAprendidasCerteza);
  if (classificacao.tipo === "certeza") {
    return {
      classificacao, acao: "parar-ciclo", mensagem: MENSAGEM_DESPEDIDA,
      contemLink: false, zerarContagem: true, encerrarConversa: true,
      continuaCiclo69: false, perguntarEncerrar: false,
    };
  }
  if (classificacao.tipo === "duvida") {
    return {
      classificacao, acao: "acolher-e-continuar", mensagem: MENSAGEM_DUVIDA,
      contemLink: true, zerarContagem: false, encerrarConversa: false,
      continuaCiclo69: true, perguntarEncerrar: false,
    };
  }
  return {
    classificacao, acao: "seguir-fluxo-normal", mensagem: null,
    contemLink: false, zerarContagem: false, encerrarConversa: false,
    continuaCiclo69: false, perguntarEncerrar: false,
  };
}

/** Editada para desistência para na hora; edição comum não gera resposta nova. */
export function avaliarMensagemEditada(
  textoNovo: string,
  frasesAprendidasCerteza: readonly string[] = [],
): DecisaoMensagem {
  const decisao = avaliarMensagem(textoNovo, frasesAprendidasCerteza);
  if (decisao.classificacao.tipo === "certeza") return decisao;
  return { ...decisao, acao: "sem-resposta", mensagem: null, contemLink: false, continuaCiclo69: false };
}

/** Apagada: sem resposta, sem link, não zera relógio nem contagem. */
export function avaliarMensagemApagada(): DecisaoMensagem {
  return {
    classificacao: { tipo: "nenhum", fraseCorrespondente: null, via: "nenhum", aindaQuer: false, normalizado: "" },
    acao: "sem-resposta", mensagem: null, contemLink: false,
    zerarContagem: false, encerrarConversa: false, continuaCiclo69: false,
    perguntarEncerrar: false,
  };
}
