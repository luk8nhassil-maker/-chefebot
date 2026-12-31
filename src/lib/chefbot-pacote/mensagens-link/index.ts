// Área 1/12 — Mensagens e link (pacote ChefBot, construção separada).
// Módulo PURO: sem Redis, sem rede, sem setTimeout. Tempo (`agoraMs`),
// hora local e aleatoriedade entram por parâmetro; quem integra
// (route.ts/linkAutomatico) persiste a sessão e executa as ações.
// Regras: sequência de 9 aprovada por Lucas em 2026-12-30 (texto exato),
// loop 6→7→8→9, códigos irmãos, mensagens picadas, regra por estado,
// link enviado pelo cliente e tipos de entrada que contam insistência.
//
// Correções pós-auditoria (areas/auditoria-mensagens-link.md):
// alertas (pagamento/mapa/desconhecido/chamada/reclamação/urgente/cancelar)
// NUNCA são engolidos por cozinha/saiu/quieto — o estado só suprime o link.
// Desistência/dúvida usam o classificador completo da área 2
// (desistencia-silencio), com mensagem final sem link e dúvida acolhida.

import {
  classificarDesistencia, MENSAGEM_DESPEDIDA, MENSAGEM_DUVIDA,
} from "../desistencia-silencio/desistencia";

export { MENSAGEM_DESPEDIDA, MENSAGEM_DUVIDA };

export const LINK_OFICIAL = "chefedapizza.com.br/cardapio";
export const SILENCIO_DESISTENCIA_MS = 30 * 60 * 1000;
export const LIMIAR_CORRENTES_QUIETO = 3; // "várias correntes" (ajustável)
export const QUIETO_CORRENTES_MS = 30 * 60 * 1000; // duração do quieto (ajustável)
export const JANELA_RAJADA_CHAMADA_MS = 60 * 1000; // chamadas juntas = rajada
export const TRAVA_POS_RESPOSTA_MS = 20 * 1000; // picadas: sem outro link por ~20s
export const COOLDOWN_ENCERRADA_MS = 30 * 60 * 1000; // pós-desistência: "obrigado" não ressuscita link
export const JANELA_AVISO_GRUPO_MS = 30 * 60 * 1000; // anti-spam do aviso de grupo
export const COOLDOWN_AVISO_URGENTE_CHAMADA_MS = 30 * 60 * 1000;
export const MAX_CODIGOS_VIVOS = 20; // teto de códigos irmãos vivos por conversa
export const TENTATIVAS_CODIGO = 50; // teto de tentativas anti-colisão (nunca loop infinito)

export type StatusPedido = "sem_pedido" | "cozinha" | "saiu" | "entregue";
export type MotivoFimCodigos = "pedido" | "atendente" | "desistencia" | "30min";

export interface CodigoIrmao {
  codigo: string;
  criadoEmMs: number;
  vivo: boolean;
}

export interface SessaoConversa {
  numero: string; // número do WhatsApp dono da conversa (como recebido)
  /** Quantas mensagens da sequência já foram enviadas (0 = próxima é a 1ª). */
  etapaEnviada: number;
  atendenteAssumiu: boolean;
  statusPedido: StatusPedido;
  codigos: CodigoIrmao[];
  /** Última atividade que conta p/ o relógio de 30min (mensagem contável ou pedido do dono). Abrir link NÃO conta. */
  ultimaAtividadeMs: number | null;
  reagiuFigurinha: boolean; // reação emoji em figurinha/GIF: uma vez por conversa
  chamadasNaoAtendidas: number;
  ultimaChamadaMs: number | null;
  correntesSeguidas: number;
  quietoAteMs: number | null;
  // Campos novos (opcionais p/ sessões persistidas antigas continuarem válidas):
  /** Pós-desistência: até quando texto comum não ressuscita a sequência. */
  encerradaAteMs?: number | null;
  ultimoAvisoGrupoMs?: number | null;
  primeiraChamadaRajadaMs?: number | null;
  ultimoAvisoUrgenteChamadaMs?: number | null;
}

export type Acao =
  | { tipo: "enviar"; texto: string; etapa?: number; link?: string }
  | { tipo: "enviar_so_link"; link: string }
  | { tipo: "reagir"; emoji: string }
  | { tipo: "avisar_atendente"; motivo: string; urgente?: boolean }
  | { tipo: "guardar_localizacao"; url: string }
  | { tipo: "digitando" }
  | { tipo: "silencio"; motivo: string };

export interface Resultado {
  sessao: SessaoConversa;
  acoes: Acao[];
  /**
   * ÚNICA contagem de insistência do contrato: quem integra soma SÓ isto.
   * tickRajada não conta nada (só libera o texto junto p/ decidirResposta).
   */
  contouInsistencia: boolean;
}

export interface Opcoes {
  /** Hora local 0–23 p/ saudação. Sem ela, deriva de agoraMs em UTC-3 (Fortaleza). */
  horaLocal?: number;
  /** Fonte de aleatoriedade p/ código: devolve n bytes. Padrão: crypto do runtime. */
  aleatorio?: (n: number) => Uint8Array;
  /**
   * Gancho da área 5 (intenções urgentes: pedir atendente/dono, mudar,
   * cancelar...). Se devolver motivo, avisa urgente na frente de
   * cozinha/saiu/quieto/cooldown (sem link). Não fura atendente
   * assumiu: aí já tem humano na conversa e a regra é silêncio. Vale
   * também p/ entrada `link`: o gancho recebe a entrada link (com
   * `textoJunto`) e, se devolver null e houver `textoJunto`, é chamado
   * de novo com esse texto como entrada `texto` — urgente junto de
   * link nunca é engolido, e as ações-base do link (mapa guarda,
   * desconhecido/pagamento avisam) são preservadas. O gancho deve ser
   * puro (classificador, sem efeito colateral). Só chamada não passa
   * pelo gancho: ela tem aviso próprio. Mesmo SEM este gancho,
   * cancelar/desistir com pedido em andamento avisa a atendente
   * (default seguro desta área) — o gancho só acrescenta motivos.
   */
  intencaoUrgente?: (entrada: Entrada) => string | null;
}

export type Entrada =
  | { tipo: "texto"; texto: string; encaminhada?: boolean; textoProprio?: string }
  | { tipo: "figurinha" }
  | { tipo: "gif" }
  | { tipo: "emoji"; emoji: string }
  | { tipo: "pontuacao"; texto: string } // "?", "...", "???"
  | { tipo: "chamada_nao_atendida" }
  | { tipo: "produto_catalogo"; produtoId?: string }
  | { tipo: "resposta_status"; intencao: "quer_pedir" | "elogio" | "reclamacao" }
  | { tipo: "grupo" }
  | { tipo: "encaminhada"; texto?: string; textoProprio?: string }
  | { tipo: "link"; url: string; textoJunto?: string };

// ---------------------------------------------------------------- utilidades

export function normalizarNumero(numero: string): string {
  const d = String(numero || "").replace(/\D/g, "");
  return d.startsWith("55") && d.length > 11 ? d.slice(2) : d;
}
/**
 * Mesmo número exige número COMPLETO com DDD (≥10 dígitos após tirar o 55).
 * Número de pedido só com 8/9 dígitos (sem DDD) NÃO confere de propósito:
 * a integração deve passar o número completo do pedido.
 */
export function mesmoNumero(a: string, b: string): boolean {
  const na = normalizarNumero(a);
  const nb = normalizarNumero(b);
  return na.length >= 10 && na === nb;
}

function semAcento(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}
function normalizarTexto(s: string): string {
  return semAcento(s)
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/(.)\1{2,}/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

// "Quer pedir" DE VERDADE (não qualquer palavra de intenção solta):
// "meu endereço"/"já vou pagar"/"pix" junto de link NÃO é querer pedir.
const FRASES_QUER_PEDIR = [
  "quero pedir", "quero fazer um pedido", "quero fazer pedido",
  "quero um pedido", "vou pedir", "quero comprar", "quero pizza",
  "quero uma pizza", "quero pizzas", "quero cardapio", "quero o cardapio", "quero menu",
  "quero o link", "manda o link", "manda link", "manda o cardapio",
  "me manda o cardapio", "manda o menu",
];
// Negação na frase ("não quero pedir", "quero pedir não", "nunca vou
// pedir") NÃO é querer pedir — inclusive com palavra no meio: "nunca
// mais quero pedir", "não mais vou pedir", "nem pensar quero pedir",
// "de jeito nenhum manda o link". A análise é por trecho (separado por
// vírgula/ponto): "não quero cancelar, quero pedir" e "não quero pizza
// quero pedir" têm querer pedir positivo e contam; "para de mandar
// link, nunca mais quero pedir" não. Negação FORTE (nunca/jamais,
// "nunca/não/jamais mais", "nem pensar", "de jeito nenhum"...) negando
// pedir/comprar/link/cardápio/pizza é desistência; negação simples de
// item/link ("não quero pizza", "não manda o link") só não é querer.
const NEGACOES_QUER_PEDIR = new Set(["nao", "nunca", "jamais", "nem", "n", "naum", "num"]);
// Palavras que podem ficar entre a negação e a frase sem quebrar a
// negação ("nunca mais eu quero", "nem pensar quero", "de jeito nenhum
// eu vou"). Qualquer outra palavra no meio quebra ("não quero pizza
// quero pedir": pizza/quero no meio da segunda frase).
const PREENCHIMENTO_NEGACAO = new Set([
  "mais", "mas", "eu", "pensar", "jeito", "nenhum", "nenhuma", "forma",
  "alguma", "algum", "maneira", "modo", "hipotese", "circunstancia",
  "condicao", "tempo", "momento", "hora", "ocasiao", "caso",
  "situacao", "instante", "segundo", "motivo", "razao",
  "de", "a", "pau", "na", "vida", "mesmo", "agora",
  "sequer", "em", "sob", "esse", "essa", "isso", "obrigado", "obrigada",
  "valeu", "aqui", "ai", "voce", "voces", "me", "por", "favor", "o",
]);
// Negação forte é CONSTRUÇÃO, não lista de frases: trocar o substantivo
// ou o quantificador não escapa — "de forma/maneira/jeito/modo
// alguma/nenhuma/algum/nenhum", "em/sob hipótese/circunstância/tempo/
// momento alguma/nenhum" (reauditoria 41: "em momento algum/nenhum" é
// o mesmo substantivo vizinho de tempo/hipótese na mesma construção;
// reauditoria 42: hora/ocasião/caso/situação/instante/segundo são os
// substantivos comuns da mesma construção — "em hora alguma", "em
// nenhuma ocasião", "em caso algum" encerram igual momento/tempo e o
// item veta igual: "em hora alguma quero pizza" fica fora),
// "nunca/não/jamais mais", "nem pensar/a pau",
// "nunca/jamais na vida" (e "jamais em tempo algum" cai na construção
// "em tempo algum"). Qualquer combinação dessas peças casa.
// A ordem invertida só nega com nenhum/nenhuma antes do substantivo
// ("em nenhum momento/hora", "de nenhuma forma"): algum/alguma antes
// é existencial positivo (reauditoria 42: "em algum momento/hora me
// liguem mais" é alguma hora, positivo, não encerra) — a negação do
// algum/alguma é a posposta ("em momento/hora algum/alguma").
// Reauditoria 43: motivo/razão são os substantivos comuns da mesma
// construção com a preposição comum dela — "por motivo algum",
// "por nenhum motivo", "por razão alguma", "por nenhuma razão"
// encerram igual em hora/momento alguma nos mesmos restos, com o
// resto decidindo (guardas pedir/link/saber/cardápio encerrando,
// item vetando: "por motivo algum quero pizza" fica fora) e o
// positivo fora ("por algum motivo/alguma razão me liguem mais").
const SUBSTANTIVOS_NEGACAO_FORTE = new Set([
  "forma", "maneira", "jeito", "modo", "hipotese", "circunstancia",
  "condicao", "tempo", "momento", "hora", "ocasiao", "caso",
  "situacao", "instante", "segundo", "motivo", "razao",
]);
const QUANTIFICADORES_NEGACAO = new Set(["alguma", "nenhuma", "algum", "nenhum"]);
function ehConstrucaoIntensificadorForte(
  a: string, b: string, c: string,
): boolean {
  return ["de", "em", "sob", "por"].includes(a)
    && ((SUBSTANTIVOS_NEGACAO_FORTE.has(b)
      && QUANTIFICADORES_NEGACAO.has(c))
      || (["nenhum", "nenhuma"].includes(b)
        && SUBSTANTIVOS_NEGACAO_FORTE.has(c)));
}
function localizarNegacaoForte(palavras: string[]): { inicio: number; fim: number } | null {
  for (let i = 0; i < palavras.length; i++) {
    const [a, b, c] = [palavras[i], palavras[i + 1], palavras[i + 2]];
    if (["nunca", "nao", "jamais"].includes(a) && b === "mais") return { inicio: i, fim: i + 2 };
    if (a === "nem" && (b === "pensar" || (b === "a" && c === "pau"))) {
      return { inicio: i, fim: b === "pensar" ? i + 2 : i + 3 };
    }
    if (["nunca", "jamais"].includes(a) && b === "na" && c === "vida") return { inicio: i, fim: i + 3 };
    if (ehConstrucaoIntensificadorForte(a, b ?? "", c ?? "")) {
      return { inicio: i, fim: i + 3 };
    }
  }
  return null;
}
function temNegacaoForte(palavras: string[]): boolean {
  return localizarNegacaoForte(palavras) !== null;
}
// Intensificador forte é só a construção de|em|sob + substantivo +
// quantificador (também invertida), sem "não": "de jeito nenhum",
// "em hipótese/momento alguma/algum", "de nenhuma forma". É essa
// construção que vale como o "não" da guarda (reauditoria 40) — e,
// como o "não", ela não transforma item em desistência
// (reauditoria 41): "de jeito nenhum quero/mandem pizza" e "de
// jeito nenhum quero cardápio" ficam fora igual "não quero/mandem
// pizza" e "não quero cardápio", igual coca já ficava. Outra
// negação forte (nunca/jamais, nunca/não/jamais mais, nem pensar)
// continua desistência como sempre ("nunca mais quero uma pizza"),
// e pedir/comprar/link/saber de pizza no trecho também ("de jeito
// nenhum quero pedir/manda o link/quero saber de pizza" encerram).
function temIntensificadorForte(palavras: string[]): boolean {
  for (let i = 0; i + 2 < palavras.length; i++) {
    if (ehConstrucaoIntensificadorForte(palavras[i],
      palavras[i + 1], palavras[i + 2])) {
      return true;
    }
  }
  return false;
}
function temOutraNegacaoForte(palavras: string[]): boolean {
  if (palavras.some((p) => ["nunca", "jamais"].includes(p))) {
    return true;
  }
  for (let i = 0; i < palavras.length; i++) {
    if (palavras[i] === "nao" && palavras[i + 1] === "mais") {
      return true;
    }
    if (palavras[i] === "nem"
      && (palavras[i + 1] === "pensar"
        || (palavras[i + 1] === "a" && palavras[i + 2] === "pau"))) {
      return true;
    }
  }
  return false;
}
// Item pizza/cardápio no slot de querer/mandar, igual o veto de
// item com "não": quero/queria/querer/desejo/pretendo + (uma/o/a)
// pizza/cardápio/menu ("quero mais pizza" idem; "quero mais
// cardápio" NÃO, igual "não quero mais cardápio" já encerrava),
// manda/mandem/mandar/envia/enviem/enviar + (mais/uma/a) pizza
// ("mandem cardápio/manda o cardápio" NÃO: cardápio ali é objeto
// de opt-out/link, como com "não"), ou o item sozinho no trecho,
// com ou sem artigo/determinante (reauditoria 42: "de jeito
// nenhum uma/a pizza", "um/o cardápio", "o menu" vetam igual o
// item sem artigo e igual "uma coca" já ficava fora; "pizza, de
// jeito nenhum" idem). Pedir/comprar/link/saber/interesse no
// trecho é o sinal forte de sempre e não veta.
// Reauditoria 43: o determinante completo é o mesmo slot de
// uma/essa — aquela/aquele/outra/outro (e a sequência uma outra/
// essa outra/aquela outra) vetam igual no item sozinho e nos
// slots querer/mandar ("de jeito nenhum aquela/outra pizza",
// "em hora alguma quero aquela pizza", "mandem outra pizza"
// ficam fora, sem despedida), e a guarda de outra negação vale
// igual com eles ("jamais quero aquela/outra pizza" encerra
// igual jamais quero uma pizza; "não quero mais aquela pizza"
// segue fora igual não quero mais uma pizza, e com cardápio
// encerra igual não quero mais o cardápio). Possessivo no item
// segue menor sem decisão, como estava.
// Reauditoria 44: o item COMPLETO é o mesmo slot do item
// sozinho — modificador depois dele (tamanho/novo: pizza
// grande/pequena, cardápio/menu novo, pizzas grandes,
// cardápios novos; sabor: pizza de calabresa/quatro queijos,
// também grande de calabresa) veta igual no intensificador,
// com/sem determinante e topicalizado, e o plural do item
// veta igual o singular (cardápios/menus idem). Sinal de
// contato/pedir depois do modificador não é modificador e
// continua decidindo ("pizza grande me liguem mais" encerra),
// querer mais cardápio novo e mandem cardápio novo seguem
// guarda encerrando, e saudação/vocativo junto sem vírgula
// ("oi/boa noite/chefe de jeito nenhum uma pizza" — a picada
// "oi" + item vetado juntada na rajada) é preenchimento do
// mesmo slot, não conteúdo: o veto vale igual na rajada.
// Reauditoria 45: o modificador é o slot em geral, não lista
// fechada de tamanho/novo/"de" + sabor — sabor sem "de"
// (pizza portuguesa/marguerita/calabresa), adjetivo comum
// (especial/tradicional/doce, cardápio atualizado/digital/
// completo, menu atualizado) e complemento comum (pizza da
// casa/com catupiry/sem cebola, cardápio da casa, menu do
// dia), no plural e combinados, vetam igual no intensificador,
// topicalizado e na picada "oi". O que quebra o modificador
// continua quebrando: sinal de contato/pedir depois do item
// ("pizza portuguesa me liguem mais" encerra), escopo
// hoje/essa semana/terceiro, comida/menor (só hoje, pra minha
// mãe, qualquer/mesma/possessivo no item, sem mimo/rodízio,
// zero pizza) e querer/mandem o item vetando igual, com
// querer mais/mandem cardápio/menu completo, nunca mais/nem
// pensar, não quero mais cardápio/menu completo e jamais
// quero encerrando como sempre.
// Reauditoria 46: o mesmo slot nas construções comuns do
// modificador — grau (pizza bem/muito recheada, com muito
// queijo, cardápio bem completo/todo atualizado), complemento
// temporal (cardápio/menu/pizza da semana, do mês), finalidade
// e lugar (pizza pra viagem/para entrega, menu para almoço,
// pizza no forno, cardápio em foto/no site, menu no whatsapp)
// e conteúdo do item (menu com sobremesa, cardápio com
// desconto/promoções/ofertas) — veta igual no intensificador,
// topicalizado e na picada "oi", e a guarda não quero mais
// cardápio/menu lê o mesmo slot (da semana/com sobremesa/em
// pdf/para almoço encerram). Sinal depois do item completo
// continua encerrando, escopo hoje/essa semana/terceiro
// continua fora, comida/opt-out solto e menor sem decisão
// continuam quebrando fora do complemento, e querer pedir
// junto continua vencendo com link.
const DETERMINANTES_ITEM = ["uma", "um", "o", "a", "umas", "uns",
  "os", "as", "essa", "esse", "esta", "este", "essas", "esses",
  "estas", "estes", "aquela", "aquele", "aquelas", "aqueles",
  "outra", "outro", "outras", "outros"];
// Palavra que NÃO é modificador do item: sinal de contato/
// pedir, objeto de opt-out, pessoa/terceiro, pronome e menor
// sem decisão (qualquer/mesma/certa/tal/própria/possessivo),
// escopo de tempo, verbo/auxiliar, outra comida/bebida e
// preposição que não é complemento do item (pra/para/pro,
// sobre, entre...). Qualquer outra palavra de conteúdo depois
// de pizza/cardápio/menu é sabor/adjetivo do item completo.
const NAO_MODIFICADOR_ITEM = new Set([
  "liguem", "ligue", "ligar", "ligando", "ligacao", "ligacoes",
  "telefone", "telefones", "telefonem", "telefonar",
  "telefonando", "chama", "chamem", "chamar", "chamando",
  "chamada", "chamadas", "manda", "mandem", "mandar",
  "mandando", "mensagem", "mensagens", "msg", "envia",
  "enviem", "enviar", "enviando", "fala", "falem", "falar",
  "falando", "procura", "procurem", "procurar", "procurando",
  "escreve", "escrevam", "escrever", "contato", "contatos",
  "propaganda", "propagandas", "spam", "oferta", "ofertas",
  "novidade", "novidades", "divulgacao", "publicidade",
  "marketing", "promocao", "promocoes", "cupom", "cupons",
  "desconto", "descontos", "convite", "convites", "catalogo",
  "catalogos", "texto", "textos", "audio", "audios", "voz",
  "video", "videos", "foto", "fotos", "imagem", "imagens",
  "lista", "listas", "mailing", "mailings", "cadastro",
  "cadastros", "conta", "contas", "perfil", "perfis", "dados",
  "dado", "nome", "nomes", "numero", "numeros", "celular",
  "celulares", "whatsapp", "zap", "grupo", "grupos", "canal",
  "canais", "sistema", "sistemas", "base", "bases", "registro",
  "registros", "ficha", "fichas", "historico", "historicos",
  "endereco", "enderecos", "assinatura", "assinaturas",
  "inscricao", "inscricoes", "conversa", "conversas", "chat",
  "chats", "relacao", "vinculo", "parceria", "cliente",
  "clientes", "fregues", "fregueses", "usuario", "usuarios",
  "login", "acesso", "participacao", "pedido", "pedidos",
  "entrega", "entregas", "retirada", "retiradas", "troco",
  "pagamento", "pagamentos", "pix", "cartao", "dinheiro",
  "gerente", "gerentes", "motoboy", "motoboys", "entregador",
  "entregadores", "atendente", "atendentes", "mae", "maes",
  "pai", "pais", "filho", "filha", "filhos", "filhas",
  "esposa", "esposo", "marido", "mulher", "homem", "namorada",
  "namorado", "amigo", "amiga", "amigos", "amigas", "chefe",
  "chefes", "moca", "moco", "galera", "pessoal", "gente",
  "pessoa", "pessoas", "vizinho", "vizinha", "dono", "dona",
  "senhor", "senhora", "voces", "voce", "mim", "comigo", "nos",
  "eles", "elas", "ele", "ela", "isso", "isto", "aquilo",
  "qualquer", "quaisquer", "mesma", "mesmo", "mesmas",
  "mesmos", "certa", "certo", "certas", "certos", "tal",
  "tais", "propria", "proprio", "proprias", "proprios",
  "minha", "meu", "minhas", "meus", "sua", "seu", "suas",
  "seus", "nossa", "nosso", "nossas", "nossos", "dela", "dele",
  "delas", "deles", "hoje", "amanha", "ontem", "semana",
  "semanas", "mes", "meses", "ano", "anos", "agora", "depois",
  "antes", "sempre", "nunca", "jamais", "so", "somente",
  "apenas", "vez", "vezes", "fim", "comeco", "inicio",
  "quero", "queria", "querer", "desejo", "pretendo", "vou",
  "vai", "vamos", "podem", "pode", "podia", "continuem",
  "desisti", "desistir", "desisto", "cancela", "cancelar",
  "cancelem", "encerra", "encerrar", "encerrem", "bloqueia",
  "bloquear", "remove", "remover", "exclui", "excluir",
  "tira", "tirar", "apaga", "apagar",
  "continua", "continuar", "parem", "para", "pare", "parar",
  "chega", "deixa", "deixe", "basta", "evitem", "evite",
  "proibido", "proibida", "nao", "nem", "mais", "menos",
  "muito", "muita", "muitos", "muitas", "pouco", "pouca",
  "bem", "mal", "ja", "ainda", "tambem", "preciso", "precisa",
  "gostaria", "adoro", "amo", "odeio", "detesto", "prefiro",
  "comida", "comidas", "mimo", "mimos", "rodizio", "rodizios",
  "coca", "cocas", "refrigerante", "refrigerantes", "suco",
  "sucos", "cerveja", "cervejas", "lanche", "lanches",
  "hamburguer", "hamburgueres", "esfirra", "esfirras",
  "pastel", "pasteis", "salada", "saladas", "sobremesa",
  "sobremesas", "bolo", "bolos", "sorvete", "sorvetes",
  "agua", "aguas", "cafe", "cafes", "vinho", "vinhos",
  "pra", "pro", "por", "em", "no", "na", "nos", "nas", "ao",
  "aos", "pelo", "pela", "pelos", "pelas", "sobre", "entre",
  "ate", "desde", "contra", "que", "se", "como", "quando",
  "onde", "porque", "pois", "mas", "ou", "nenhum", "nenhuma",
  "algum", "alguma", "alguns", "algumas", "todo", "toda",
  "todos", "todas", "nada", "tudo", "algo", "oi", "ola", "opa",
  "ei", "alo", "bom", "boa", "obrigado", "obrigada", "valeu",
  "favor", "eu", "me",
]);
// Nome que só é modificador como complemento preposicional
// do item (da casa, do dia, da noite, da loja): solto depois
// do item é escopo/saudação, não sabor/adjetivo.
const COMPLEMENTO_SO_ITEM = new Set([
  "casa", "casas", "dia", "dias", "noite", "noites", "tarde",
  "tardes", "manha", "manhas", "madrugada", "madrugadas",
  "loja", "lojas", "pizzaria", "pizzarias",
]);
const PREPOSICOES_COMPLEMENTO_ITEM = ["de", "da", "do", "das",
  "dos", "com", "sem"];
// Grau do modificador (reauditoria 46): bem/muito/pouco/todo/
// mais/menos/mal + adjetivo ou nome (pizza bem/muito recheada,
// com muito queijo, sem muito molho, cardápio bem completo/
// todo atualizado, pizza toda recheada). Grau solto ou grau +
// sinal/pessoa/escopo/menor quebra igual antes.
const GRAU_ITEM = new Set([
  "bem", "mal", "muito", "muita", "muitos", "muitas", "pouco",
  "pouca", "poucos", "poucas", "todo", "toda", "todos",
  "todas", "mais", "menos",
]);
// Conteúdo do item que solto é comida/objeto de opt-out e só
// é modificador DENTRO do complemento (menu com sobremesa,
// cardápio com desconto/promoções/ofertas, pizza com
// desconto, cardápio em foto, menu no whatsapp): solto depois
// do item continua quebrando igual antes.
const CONTEUDO_COMIDA_ITEM = new Set([
  "comida", "comidas", "coca", "cocas", "refrigerante",
  "refrigerantes", "suco", "sucos", "cerveja", "cervejas",
  "lanche", "lanches", "hamburguer", "hamburgueres",
  "esfirra", "esfirras", "pastel", "pasteis", "salada",
  "saladas", "sobremesa", "sobremesas", "bolo", "bolos",
  "sorvete", "sorvetes", "agua", "aguas", "cafe", "cafes",
  "vinho", "vinhos",
]);
const CONTEUDO_OFERTA_ITEM = new Set([
  "oferta", "ofertas", "promocao", "promocoes", "cupom",
  "cupons", "desconto", "descontos",
]);
const CONTEUDO_MEIO_ITEM = new Set([
  "foto", "fotos", "video", "videos", "imagem", "imagens",
]);
const CONTEUDO_CANAL_ITEM = new Set([
  "whatsapp", "zap", "celular", "celulares", "telefone",
  "telefones",
]);
const CONTEUDO_LISTA_ITEM = new Set([
  "lista", "listas", "texto", "textos", "audio", "audios",
  "catalogo", "catalogos",
]);
const CONTEUDO_PEDIDO_ITEM = new Set([
  "pedido", "pedidos", "entrega", "entregas", "retirada",
  "retiradas",
]);
// Temporal do complemento (da semana, do mês, desta semana,
// de hoje): solto é escopo (pizza hoje/essa semana fora como
// sempre) e com/sem + temporal não é construção do item.
const TEMPORAL_COMPLEMENTO_ITEM = new Set([
  "semana", "semanas", "mes", "meses", "ano", "anos",
  "quinzena", "quinzenas", "semestre", "semestres",
  "trimestre", "trimestres", "estacao", "estacoes",
  "temporada", "temporadas",
]);
const TEMPORAL_SO_DE_ITEM = new Set([
  "hoje", "amanha", "ontem", "vez", "vezes", "fim", "comeco",
  "inicio",
]);
// Tipo do complemento pela preposição: origem/conteúdo
// (de/da/do/com/sem e demonstrativo temporal desta/desse),
// finalidade (pra/para/pro), lugar/meio (em/no/na/pelo/pela/
// por/ao/a — pizza pra viagem/para entrega, menu para
// almoço, pizza no forno a lenha, cardápio em foto/no site,
// menu no whatsapp).
type TipoComplementoItem = "origem" | "com_sem" | "finalidade"
  | "lugar";
const PREPOSICOES_TIPO_ITEM = new Map<string, TipoComplementoItem>([
  ["de", "origem"], ["da", "origem"], ["do", "origem"],
  ["das", "origem"], ["dos", "origem"],
  ["desta", "origem"], ["deste", "origem"], ["dessa", "origem"],
  ["desse", "origem"], ["nesta", "origem"], ["neste", "origem"],
  ["nessa", "origem"], ["nesse", "origem"],
  ["daquela", "origem"], ["daquele", "origem"],
  ["com", "com_sem"], ["sem", "com_sem"],
  ["pra", "finalidade"], ["para", "finalidade"],
  ["pro", "finalidade"],
  ["em", "lugar"], ["no", "lugar"], ["na", "lugar"],
  ["nos", "lugar"], ["nas", "lugar"], ["pelo", "lugar"],
  ["pela", "lugar"], ["pelos", "lugar"], ["pelas", "lugar"],
  ["por", "lugar"], ["ao", "lugar"], ["aos", "lugar"],
  ["a", "lugar"],
]);
function palavraModificadorItem(p: string, complemento: boolean): boolean {
  if (COMPLEMENTO_SO_ITEM.has(p)) return complemento;
  if (["bom", "boa", "bons", "boas"].includes(p)) return true;
  if (NAO_MODIFICADOR_ITEM.has(p)
    || DETERMINANTES_ITEM.includes(p)
    || SUBSTANTIVOS_NEGACAO_FORTE.has(p)
    || QUANTIFICADORES_NEGACAO.has(p)) return false;
  return p.length >= 2 || /^[0-9]$/.test(p);
}
// Nome dentro do complemento: nome comum, complemento-só
// (casa/dia/noite/loja), temporal na construção certa (da
// semana/do mês/de hoje, para a semana, na semana; com semana
// não) e conteúdo do item na construção certa (com sobremesa/
// desconto, em foto, no whatsapp, para entrega/pedidos).
// Sinal/pessoa/possessivo/qualquer/mesma/escopo solto/verbo
// quebra em qualquer complemento ("pizza pra minha mãe",
// "menu com sobremesa me liguem mais" encerram como sempre).
function palavraComplementoItem(
  p: string, tipo: TipoComplementoItem, posicao = 0,
  primeiroNome = "",
): boolean {
  if (COMPLEMENTO_SO_ITEM.has(p)) return true;
  if (TEMPORAL_COMPLEMENTO_ITEM.has(p)) {
    // Temporal é o nome do complemento (da semana, da
    // próxima semana), não escopo depois dele (da casa hoje,
    // da semana hoje seguem escopo fora na guarda).
    return tipo !== "com_sem" && (posicao === 0
      || (posicao === 1 && ["proxima", "proximo", "passada",
        "passado", "ultima", "ultimo"].includes(primeiroNome)));
  }
  if (TEMPORAL_SO_DE_ITEM.has(p)) {
    return tipo === "origem" && posicao === 0;
  }
  if (CONTEUDO_COMIDA_ITEM.has(p)) return tipo !== "lugar";
  if (CONTEUDO_OFERTA_ITEM.has(p)) return tipo !== "finalidade";
  if (CONTEUDO_MEIO_ITEM.has(p)) return true;
  if (CONTEUDO_CANAL_ITEM.has(p)) return true;
  if (CONTEUDO_LISTA_ITEM.has(p)) {
    return tipo === "origem" || tipo === "lugar";
  }
  if (CONTEUDO_PEDIDO_ITEM.has(p)) return true;
  return palavraModificadorItem(p, true);
}
function conteudoCoordenadoItem(p: string): boolean {
  return CONTEUDO_COMIDA_ITEM.has(p) || CONTEUDO_OFERTA_ITEM.has(p)
    || CONTEUDO_MEIO_ITEM.has(p) || CONTEUDO_CANAL_ITEM.has(p)
    || CONTEUDO_LISTA_ITEM.has(p) || CONTEUDO_PEDIDO_ITEM.has(p);
}
/**
 * Modificador do item completo, por construção: sequência de
 * sabor/adjetivo comum (com grau: bem/muito/todo + adjetivo),
 * complemento preposicional + nome curto (da casa, do dia, da
 * semana, do mês, com catupiry, com muito queijo, com
 * sobremesa/desconto, sem cebola, pra viagem, para almoço, no
 * forno, em foto, no whatsapp, de quatro queijos), coordenado
 * com "e" entre conteúdos (com desconto e ofertas). Sinal/
 * escopo/menor/comida solta no meio quebra.
 */
function modificadorItemCompleto(modificador: string[]): boolean {
  if (modificador.length > 16) return false;
  let i = 0;
  let aposE = false;
  let ultimoComplemento = false;
  while (i < modificador.length) {
    const p = modificador[i];
    if (p === "e") {
      if (i === 0 || i === modificador.length - 1 || aposE) {
        return false;
      }
      aposE = true;
      i++;
      continue;
    }
    const tipo = PREPOSICOES_TIPO_ITEM.get(p);
    if (tipo !== undefined) {
      i++;
      // Determinante/quantificador interno do complemento
      // (para o almoço, com uma sobremesa, em uma foto, sem
      // nenhuma cebola); essa/esta/aquela/outra/qualquer/
      // possessivo dentro continua quebrando (para essa
      // semana é escopo, pra minha mãe é menor).
      if (["o", "a", "um", "uma", "os", "as"]
        .includes(modificador[i] ?? "")) i++;
      if (["nenhum", "nenhuma", "algum", "alguma", "alguns",
        "algumas"].includes(modificador[i] ?? "")) i++;
      // Grau dentro do complemento (com muito queijo, sem
      // muito molho, com bem pouco molho).
      let grau = 0;
      while (GRAU_ITEM.has(modificador[i] ?? "")) {
        i++;
        grau++;
        if (grau > 3) return false;
      }
      let nomes = 0;
      const primeiroNome = modificador[i] ?? "";
      while (i < modificador.length
        && modificador[i] !== "e"
        && !PREPOSICOES_TIPO_ITEM.has(modificador[i])
        && !GRAU_ITEM.has(modificador[i])) {
        // Temporal relativo (da semana que vem, do mês que
        // passou) é o mesmo complemento temporal.
        if (modificador[i] === "que" && nomes > 0
          && ["vem", "passou", "vier"].includes(
            modificador[i + 1] ?? "")) {
          i += 2;
          nomes++;
          break;
        }
        if (!palavraComplementoItem(
          modificador[i], tipo, nomes, primeiroNome)) {
          return false;
        }
        i++;
        nomes++;
        if (nomes > 5) return false;
      }
      if (nomes === 0) return false;
      aposE = false;
      ultimoComplemento = true;
    } else if (GRAU_ITEM.has(p)) {
      let grau = 0;
      while (GRAU_ITEM.has(modificador[i] ?? "")) {
        i++;
        grau++;
        if (grau > 3) return false;
      }
      const nome = modificador[i] ?? "";
      if (!palavraModificadorItem(nome, false)
        && !conteudoCoordenadoItem(nome)) return false;
      i++;
      if (!aposE) ultimoComplemento = false;
      aposE = false;
    } else {
      // Conteúdo coordenado só herda o complemento anterior
      // (com desconto e ofertas); comida/opt-out solto ou
      // coordenado sem complemento quebra como sempre.
      if (!palavraModificadorItem(p, false)
        && !(aposE && ultimoComplemento
          && conteudoCoordenadoItem(p))) return false;
      if (!aposE) ultimoComplemento = false;
      aposE = false;
      i++;
    }
  }
  return !aposE;
}
function itemPizzaCardapioVetado(palavras: string[]): boolean {
  if (palavras.some((p) => ["pedir", "comprar", "link", "saber",
    "interesse"].includes(p))) return false;
  const QUERO_ITEM = ["quero", "queria", "querer", "desejo",
    "pretendo"];
  const MANDA_ITEM = ["manda", "mandem", "mandar", "envia",
    "enviem", "enviar"];
  const ITENS_VETADOS = ["pizza", "pizzas", "cardapio",
    "cardapios", "menu", "menus"];
  for (let i = 0; i < palavras.length; i++) {
    if (QUERO_ITEM.includes(palavras[i])) {
      let j = i + 1;
      if (palavras[j] === "mais") {
        j++;
        while (DETERMINANTES_ITEM.includes(palavras[j] ?? "")) j++;
        if (["pizza", "pizzas"].includes(palavras[j] ?? "")) {
          return true;
        }
        continue;
      }
      while (DETERMINANTES_ITEM.includes(palavras[j] ?? "")) j++;
      if (ITENS_VETADOS.includes(palavras[j] ?? "")) return true;
    }
    if (MANDA_ITEM.includes(palavras[i])) {
      let j = i + 1;
      for (let k = 0; k < 4
        && ["mais", ...DETERMINANTES_ITEM]
          .includes(palavras[j] ?? ""); k++) j++;
      if (["pizza", "pizzas"].includes(palavras[j] ?? "")) {
        return true;
      }
    }
  }
  // Item sozinho no trecho, completo: sai o intensificador,
  // determinante, saudação/vocativo e preenchimento; o que
  // sobra tem que ser só o item + modificador em geral
  // (sabor/adjetivo/complemento comum), sem sinal de
  // contato/pedir no meio. Dia/tarde/noite/madrugada depois
  // de preposição de complemento é conteúdo do item (menu
  // do dia, pizza da noite, menu para noite), não saudação:
  // só sai na saudação (bom dia, boa noite). Em/por/mais/
  // bom/boa do item ficam (cardápio em foto, pizza por
  // encomenda, pizza mais recheada, cardápio bem bom); os do
  // intensificador/sinal/saudação saem (em hora alguma, por
  // motivo algum, me liguem mais, boa noite).
  const depoisDoItem = (i: number): boolean =>
    ITENS_VETADOS.includes(palavras[i - 1] ?? "")
    || GRAU_ITEM.has(palavras[i - 1] ?? "")
    || PREPOSICOES_TIPO_ITEM.has(palavras[i - 1] ?? "")
    || (i >= 2 && palavras.slice(0, i).some((q) =>
      ITENS_VETADOS.includes(q))
      && (palavras[i - 1] === "e"
        || palavraModificadorItem(palavras[i - 1] ?? "", true)
        || conteudoCoordenadoItem(palavras[i - 1] ?? "")
        || COMPLEMENTO_SO_ITEM.has(palavras[i - 1] ?? "")
        || TEMPORAL_COMPLEMENTO_ITEM.has(palavras[i - 1] ?? "")));
  const nucleo = palavras.filter((p, i) => {
    // "a" de lugar/meio do item fica (menu a noite, pizza a
    // lenha); artigo antes do item sai como sempre.
    if (p === "a" && depoisDoItem(i)
      && !PREPOSICOES_TIPO_ITEM.has(palavras[i - 1] ?? "")
      && (COMPLEMENTO_SO_ITEM.has(palavras[i + 1] ?? "")
        || TEMPORAL_COMPLEMENTO_ITEM.has(palavras[i + 1] ?? "")
        || conteudoCoordenadoItem(palavras[i + 1] ?? ""))) {
      return true;
    }
    if (["sob", "favor", "obrigado", "obrigada", "valeu",
      "eu", "me", "oi", "ola", "opa", "ei", "alo", "chefe",
      "moca", "galera", "pessoal", "gente", "amigo", "amiga",
      "atendente", ...DETERMINANTES_ITEM].includes(p)) {
      return false;
    }
    if (["em", "por"].includes(p)) {
      return depoisDoItem(i)
        && !SUBSTANTIVOS_NEGACAO_FORTE.has(palavras[i + 1] ?? "")
        && !QUANTIFICADORES_NEGACAO.has(palavras[i + 1] ?? "");
    }
    if (p === "mais") {
      return depoisDoItem(i)
        && (palavraModificadorItem(palavras[i + 1] ?? "", false)
          || conteudoCoordenadoItem(palavras[i + 1] ?? ""));
    }
    if (["bom", "boa"].includes(p)) {
      return depoisDoItem(i)
        && !["dia", "tarde", "noite", "madrugada"]
          .includes(palavras[i + 1] ?? "");
    }
    if (["dia", "tarde", "noite", "madrugada"].includes(p)
      && !PREPOSICOES_TIPO_ITEM.has(palavras[i - 1] ?? "")) {
      return false;
    }
    return !SUBSTANTIVOS_NEGACAO_FORTE.has(p)
      && !QUANTIFICADORES_NEGACAO.has(p);
  });
  // O "de" do intensificador ("de jeito nenhum") sai; o "de"
  // do complemento ("pizza de calabresa", "cardápio com
  // desconto de hoje") fica, depois do item e antes do nome.
  const semDeIntensificador = nucleo.filter((p, i) =>
    !(p === "de" && (i === 0 || i === nucleo.length - 1)));
  if (!ITENS_VETADOS.includes(semDeIntensificador[0] ?? "")) {
    return false;
  }
  const modificador = semDeIntensificador.slice(1);
  // Escopo depois do item completo continua fora, não vira
  // desistência: pizza grande hoje/essa semana, cardápio
  // novo hoje, pizza de calabresa hoje, pizza pro gerente
  // vetam igual o item sem escopo (hoje/essa semana/terceiro
  // preservados como sempre).
  for (;;) {
    const ultimo = modificador[modificador.length - 1] ?? "";
    const penultimo = modificador[modificador.length - 2] ?? "";
    if (ultimo === "de") {
      // "de" solto no fim é o intensificador topicalizado
      // ("outra pizza de jeito nenhum", "pizza grande de
      // jeito nenhum"), não sabor sem nome.
      modificador.pop();
    } else if (["hoje", "amanha", "ontem", "semana", "mes",
        "ano"].includes(ultimo)
        && ["pra", "para", "pro"].includes(penultimo)) {
      // Escopo com finalidade solta (pizza bem recheada pra
      // hoje, cardápio pra essa semana) fora igual o escopo
      // solto; o temporal do item é da semana/do mês/de hoje.
      modificador.splice(-2);
    } else if (["hoje", "amanha", "ontem", "semana", "mes",
        "ano"].includes(ultimo)
        && !["de", "da", "do", "das", "dos", "desta", "deste",
          "dessa", "desse", "nesta", "neste", "nessa", "nesse",
          "em", "no", "na", "nos", "nas"].includes(penultimo)) {
      // Escopo solto no fim (pizza bem recheada hoje, menu
      // com sobremesa essa semana, cardápio da semana essa
      // semana) sai; da semana/do mês/de hoje/na semana é
      // complemento do item e fica pro modificador.
      modificador.pop();
    } else if (["gerente", "motoboy", "entregador", "chefe"]
        .includes(ultimo)
        && ["pro", "pra", "para", "do", "da", "de"]
          .includes(penultimo)) {
      modificador.splice(-2);
    } else break;
  }
  return modificadorItemCompleto(modificador);
}
// "Quero + determinante + item" p/ a guarda de outra negação
// (reauditoria 43): jamais/nunca quero aquela/outra/essa/uma
// outra pizza encerra igual jamais quero uma pizza, que a frase
// exata já pegava — com determinante no meio a frase não casa.
// "Quero mais" só conta com cardápio/menu, igual o veto acima
// ("jamais quero mais pizza" segue fora, "jamais quero mais
// outro cardápio" encerra igual com o cardápio).
function queroItemComDeterminante(palavras: string[]): boolean {
  if (palavras.some((p) => ["pedir", "comprar", "link", "saber",
    "interesse"].includes(p))) return false;
  for (let i = 0; i < palavras.length; i++) {
    if (palavras[i] !== "quero") continue;
    let j = i + 1;
    if (palavras[j] === "mais") {
      j++;
      while (DETERMINANTES_ITEM.includes(palavras[j] ?? "")) j++;
      if (["cardapio", "cardapios", "menu", "menus"]
        .includes(palavras[j] ?? "")) {
        return true;
      }
      continue;
    }
    while (DETERMINANTES_ITEM.includes(palavras[j] ?? "")) j++;
    if (["pizza", "pizzas", "cardapio", "cardapios", "menu",
      "menus"].includes(palavras[j] ?? "")) return true;
  }
  return false;
}
// "Não quero mais cardápio/menu completo" encerra igual o
// item sozinho/novo (reauditorias 45/46): o complemento comum
// (da casa, do dia, da semana, do mês, com sobremesa, em pdf,
// para almoço, bem completo, todo atualizado) caía no
// qualificador de escopo do opt-out e escapava, enquanto o
// adjetivo (atualizado) encerrava. Pizza segue fora igual
// sempre ("não quero mais pizza portuguesa"), escopo depois
// do item segue fora (hoje/essa semana/pro gerente/só hoje/
// pra minha mãe) e o menor sem decisão segue como estava
// (estes/estas/uns/umas no determinante não entram nesta
// guarda).
function naoQueroMaisCardapioMenuCompleto(palavras: string[]): boolean {
  if (palavras.some((p) => ["pedir", "comprar", "link", "saber",
    "interesse"].includes(p))) return false;
  const DETERMINANTES_GUARDA = DETERMINANTES_ITEM.filter((p) =>
    !["uns", "umas", "estes", "estas"].includes(p));
  for (let i = 0; i + 2 < palavras.length; i++) {
    if (palavras[i] !== "nao" || palavras[i + 1] !== "quero"
      || palavras[i + 2] !== "mais") continue;
    let j = i + 3;
    while (DETERMINANTES_GUARDA.includes(palavras[j] ?? "")) j++;
    if (!["cardapio", "cardapios", "menu", "menus"]
      .includes(palavras[j] ?? "")) continue;
    if (modificadorItemCompleto(palavras.slice(j + 1))) {
      return true;
    }
  }
  return false;
}
// Letra dobrada por digitação ("nuunca", "naao", "maais") não escapa:
// se juntar a letra repetida cair numa palavra conhecida da análise,
// usa a palavra certa. Só p/ vocabulário conhecido ("pizza" não vira
// "piza" porque "piza" não está no vocabulário).
const VOCABULARIO_NEGACAO = new Set([
  ...NEGACOES_QUER_PEDIR, ...PREENCHIMENTO_NEGACAO,
  "quero", "vou", "queria", "querer", "pedir", "comprar", "compro",
  "peco", "manda", "mandem", "mandar", "link", "cardapio", "menu",
  "pizza", "pedido", "parem", "para", "parar", "pare",
  // vocabulário do opt-out (letra dobrada não escapa: "menssagem",
  // "cardaapio", "interesse" com ss legítimo fica como está)
  "mensagem", "mensagens", "msg", "interesse", "insista", "insistir",
  "lista", "numero", "receber", "enviar", "envia", "chama", "chamar",
  "remove", "remover", "exclui", "excluir", "tira", "tirar", "saber",
  "nada", "chega", "contato", "spam", "propaganda",
  // vocabulário das famílias novas do opt-out (reauditoria 5)
  "incomodar", "incomoda", "importunar", "importuna", "encher", "enche",
  "saco", "deleta", "deletar", "exclusao", "cadastro", "aguento",
  "suporto", "autorizo", "cliente", "coisas", "encerra", "encerrar",
  "fecha", "fechar",
  // vocabulário das famílias da reauditoria 6 (plural/alvo/canal/
  // marketing/consentimento/conversa/inscrição)
  "excluam", "removam", "apaguem", "deletem", "tirem", "retirem",
  "encerrem", "fechem", "cancelem", "telefone", "celular", "dados",
  "nome", "esquece", "desativa", "contatar", "contate", "telefonar",
  "telefona", "ligacao", "ligacoes", "chamada", "chamadas", "oferta",
  "ofertas", "novidade", "novidades", "divulgacao", "publicidade",
  "consentimento", "permissao", "autorizacao", "revogo", "retiro",
  "consinto", "recuso", "conversa", "conversar", "grupo", "bloquear",
  "bloqueia", "inscricao", "cancelamento", "desinscreve", "qualquer",
  // vocabulário da reauditoria 7 (objeto/alvo/verbo/canal novos)
  "notificacao", "aviso", "lembrete", "cupom", "desconto", "conta",
  "perfil", "email", "limpa", "risca", "corta", "suspende", "inativa",
  "desabilita", "zera", "baixa", "interrompe", "cessa", "papo",
  "assunto", "dispenso", "concordo", "aprovo", "discordo", "aborda",
  "abordar", "aciona", "acionar", "instagram", "telegram", "fregues",
  "volto", "questao", "faco",
  // vocabulário da reauditoria 9 (objeto/alvo/verbo novos)
  "texto", "catalogo", "atualizacao", "convite", "marketing",
  "informacao", "informacoes", "panfleto", "folheto", "folder",
  "lixo", "besteira", "sorteio", "pesquisa", "localizacao",
  "usuario", "login", "acesso", "participacao", "base", "sistema",
  "canal", "perseguir", "persegue", "pressionar", "pressiona",
  "sossegado", "sossegada", "piso", "apareco", "autorizei",
  "retirei", "perturbado", "perturbada",
  // vocabulário da reauditoria 11 (consentimento passado/reportar/
  // paciência/post/comercial/rg/desfaz/anula/inscrevi)
  "reportar", "reportei", "paciencia", "torraram", "encheram",
  "post", "posts", "comercial", "comerciais", "desfaz", "anula",
  "inscrevi", "contatado", "chamado", "whatsapp", "cansado",
  "cansada", "farto", "farta", "insistencia",
  // vocabulário da reauditoria 12 (usar/chat/paciência/tanta/
  // perdendo/vontade)
  "usar", "usarem", "chat", "esgotou", "chegou", "perdi", "tanta",
  "tantas", "tanto", "tantos", "perdendo", "vontade", "denunciar",
  "denunciei",
  // vocabulário da reauditoria 13 (deixei/compartilhar/que usem,
  // marcar conversa spam, paciência zerou/esgotada/foi embora,
  // vontade de ser cliente, falem comigo, acabou contato, em paz)
  "deixei", "compartilhar", "compartilharem", "usem", "marcar",
  "marquei", "zerou", "zerada", "esgotada", "embora", "assinante",
  "falem", "acabou", "paz",
  // vocabulário da reauditoria 15 (relação/vínculo/rompi/cessem/
  // exclusão formal/tratamento/encher canal/encheção/venham)
  "relacao", "vinculo", "rompi", "rompemos", "cessem", "interrompam",
  "suspendam", "solicito", "tratamento", "enchecao", "venham", "venha",
  "ouvir", "assim",
  // vocabulário da reauditoria 16 (escutar/relação-ligação/dados/
  // lotar-inundar/lista/descontinuar/optar)
  "escutar", "encerrei", "cortei", "mantenho", "coleta",
  "armazenamento", "compartilhamento", "processamento", "lotar",
  "inundar", "incluam", "coloquem", "adicionem", "descontinuem",
  "descontinuar", "acabem", "opto", "escolho",
  // vocabulário da reauditoria 17 (advérbio/cansaço-escutar/proibir/
  // voltar/palavra-chave/desejo/encher canal/figurar/fim total)
  "definitivamente", "imediatamente", "permanentemente", "cansei",
  "proibo", "proibido", "proibidos", "volte", "voltem", "sair", "stop",
  "desejo", "figurar", "constar", "desliguei", "finalizem", "terminem",
  "entupiram", "sobrecarregaram", "lotam", "enchem", "param", "existe",
  "parte", "tudo", "entre", "gente", "fim", "ponham",
  // vocabulário da reauditoria 18 (atormentar/oferecer/mailing/
  // participar/acabou entre/finalizar contato/evitar/tornar/
  // escutar isso/proibido invertido/cadastro/atendo-respondo)
  "atormentar", "atormenta", "atormentem", "atormentado", "oferecer",
  "oferecam", "ofereca", "oferecem", "mailing", "participar",
  "participo", "finalizem", "finaliza", "acabem", "evitem", "evita",
  "evitar", "tornem", "torne", "tornar", "isso", "proibida",
  "proibidas", "atendo", "respondo", "atender", "responder",
  // vocabulário da reauditoria 19 (irritar/aborrecer/estressar/
  // chatear, mostrar/vender/empurrar, manter lista, integrar/
  // pertencer, relação entre nós, romper/quebrar, falar comigo,
  // escutar daí, perfil/ninguém daí)
  "irritar", "irritem", "irritado", "aborrecer", "aborrecam",
  "aborrecido", "estressar", "estressem", "estressado", "chatear",
  "chateiem", "chateado", "mostrar", "mostrem", "vender", "vendam",
  "empurrar", "empurrem", "mantenham", "mantem", "integrar",
  "pertencer", "pertenco", "participacao", "relacao", "comercial",
  "rompam", "quebra", "quebrar", "falar", "comigo", "escutar",
  "perfil", "ninguem", "dai",
  // vocabulário da reauditoria 20 (enervar/tirar do sério, ofertar,
  // segurar/prender/deixar lista, parceria/de vez, alvo aí, hoje/
  // ontem/motoboy)
  "enervar", "enervem", "enervado", "serio", "ofertar", "ofertem",
  "segurem", "prendam", "parceria", "ficha", "registro",
  "assinatura", "hoje", "ontem", "motoboy",
  // vocabulário da reauditoria 21 (tirar/perder paciência, nervoso,
  // ser+particípio, lista/cadastro/nome, parceria invertida/fim,
  // histórico/endereço aí, ofertar qualquer/tentar vender,
  // qualificador amanhã/essa semana/esse mês/item)
  "nervoso", "nervosa", "cadastrado", "cadastrada", "historico",
  "endereco", "amanha", "semana", "mes", "preso", "presa",
  "manter", "mantenham", "perder", "tirado", "tirada", "quebrou",
  "rompeu", "tentar", "coca",
  // vocabulário da reauditoria 23 (cadeia negada + infinitivo de
  // consentimento, advérbio enfático, cpf/rg/documento/dado meu,
  // guardado, esgotem paciência)
  "aceitar", "autorizar", "permitir", "concordar", "aprovar",
  "consentir", "pretendo", "totalmente", "completamente",
  "absolutamente", "cpf", "rg", "documento", "dado", "guardado",
  "guardados", "esgotem", "esgote",
  // vocabulário da reauditoria 24 (flexão futuro/condicional/
  // gerúndio do consentimento, cessativo/penso, advérbio comum,
  // seja/mantido/armazenado)
  "aceitarei", "autorizarei", "permitirei", "concordarei",
  "aprovarei", "consentirei", "aceitaria", "autorizaria",
  "permitiria", "concordaria", "aprovaria", "consentiria",
  "aceitando", "autorizando", "permitindo", "concordando",
  "aprovando", "deixo", "paro", "parei", "penso",
  "categoricamente", "terminantemente", "mantido", "armazenado",
  "seja", "sejam", "sempre",
  // vocabulário da reauditoria 25 (pensei/pensando, imperfeito,
  // estarei + gerúndio)
  "pensei", "pensando", "aceitava", "autorizava", "permitia",
  "concordava", "aprovava", "consentia", "estarei", "estaremos",
]);
function corrigirLetraDobrada(palavras: string[]): string[] {
  return palavras.map((p) => {
    if (VOCABULARIO_NEGACAO.has(p)) return p;
    const junta = p.replace(/(.)\1+/g, "$1");
    return VOCABULARIO_NEGACAO.has(junta) ? junta : p;
  });
}
/** Negação antes da frase (posição i), com preenchimento no meio. */
function negacaoAntes(palavras: string[], i: number): { negada: boolean; forte: boolean } {
  const janela = palavras.slice(Math.max(0, i - 7), i);
  const forte = localizarNegacaoForte(janela);
  if (forte
    && janela.slice(forte.inicio)
      .every((p) => PREENCHIMENTO_NEGACAO.has(p)
        || NEGACOES_QUER_PEDIR.has(p))) {
    return { negada: true, forte: true };
  }
  for (let j = i - 1; j >= Math.max(0, i - 5); j--) {
    if (!NEGACOES_QUER_PEDIR.has(palavras[j])) continue;
    const meio = palavras.slice(j + 1, i);
    if (!meio.every((p) => PREENCHIMENTO_NEGACAO.has(p))) continue;
    const forte = palavras[j] === "nunca" || palavras[j] === "jamais"
      || meio.some((p) => ["mais", "mas", "pensar", "nenhum", "nenhuma", "alguma"].includes(p));
    return { negada: true, forte };
  }
  return { negada: false, forte: false };
}
/**
 * Negação depois da frase ("quero pedir não", "manda o link nunca mais").
 * Mas se depois da negação vem um ITEM ("quero pedir nunca mais coca",
 * "quero pedir, nunca mais coca" — este último é trecho seguinte), a
 * negação é do item, não do pedir: continua positivo. Item é qualquer
 * palavra com conteúdo que não seja do próprio pedir/link nem
 * preenchimento/lugar ("nunca mais aqui/de vocês/obrigado" nega).
 */
function restoNegaItem(resto: string[]): boolean {
  const doPedir = new Set(["pedir", "comprar", "pedido", "link", "cardapio", "menu"]);
  return resto.some((p) => !PREENCHIMENTO_NEGACAO.has(p)
    && !NEGACOES_QUER_PEDIR.has(p) && !doPedir.has(p));
}
function negacaoDepois(palavras: string[], fim: number): { negada: boolean; forte: boolean } {
  const janela = palavras.slice(fim, fim + 7);
  const forte = localizarNegacaoForte(janela);
  if (forte
    && janela.slice(0, forte.inicio).every((p) => PREENCHIMENTO_NEGACAO.has(p))
    && !restoNegaItem(palavras.slice(fim + forte.fim))) {
    return { negada: true, forte: true };
  }
  for (let j = fim; j < Math.min(palavras.length, fim + 4); j++) {
    if (!NEGACOES_QUER_PEDIR.has(palavras[j])) continue;
    const meio = palavras.slice(fim, j);
    if (!meio.every((p) => PREENCHIMENTO_NEGACAO.has(p))) continue;
    if (restoNegaItem(palavras.slice(j + 1))) continue;
    const ehForte = palavras[j] === "nunca" || palavras[j] === "jamais"
      || ["mais", "mas", "pensar"].includes(palavras[j + 1] ?? "");
    return { negada: true, forte: ehForte };
  }
  return { negada: false, forte: false };
}
// Frases de pedir/comprar negadas sozinhas são desistência ("quero pedir
// não, obrigado"); recusar item/link ("não quero pizza/link") não é —
// salvo negação forte ("nunca mais quero uma pizza/manda o link").
const FRASES_PEDIR_NUCLEO = new Set([
  "quero pedir", "quero fazer um pedido", "quero fazer pedido",
  "quero um pedido", "vou pedir", "quero comprar",
]);
// Negação forte + palavra de pedir no trecho, mesmo sem a frase exata
// ("nem pensar em pedir", "nunca mais vou querer pedir", "de jeito
// nenhum manda esse link", "não peço mais aqui"): desistência.
// Plural do item é o mesmo item (reauditoria 44): nunca
// mais/nem pensar pizzas/cardápios/menus encerra igual o
// singular; no intensificador o veto do item (singular e
// plural, com modificador) continua barrando antes daqui.
const PALAVRAS_PEDIR_FORTE = new Set([
  "pedir", "pedido", "peco", "comprar", "compro", "cardapio",
  "cardapios", "menu", "menus", "link", "pizza", "pizzas",
]);
// Cadeia verbal negada, qualquer ordem das peças: negação + (mais/eu) +
// vou/quero/queria/querer/pretendo/voltar a + (mais) + pedir/comprar
// (com "mais" antes, no meio ou depois: "não vou mais pedir", "não vou
// comprar mais", "não quero mais comprar", "jamais vou comprar"), ou
// compro/peço como verbo principal ("jamais compro aqui", "não compro
// mais aqui"). Palavra fora da cadeia quebra ("não quero pizza/cancelar
// quero pedir" não é cadeia: o objeto no meio é outra coisa). Compro/
// peço + item com "não" simples ("não compro pizza") é recusar item,
// não desistência; com nunca/jamais ou "mais/aqui/nada" é desistência.
const CADEIA_VERBAL = new Set([
  "mais", "eu", "ja", "vou", "quero", "queria", "querer", "pretendo",
  "voltar", "a", "pedir", "comprar", "compro", "peco",
]);
function cadeiaVerbalNegada(palavras: string[]): boolean {
  for (let i = 0; i < palavras.length; i++) {
    if (!NEGACOES_QUER_PEDIR.has(palavras[i])) continue;
    const cadeia: string[] = [];
    for (let j = i + 1; j < Math.min(palavras.length, i + 8)
      && CADEIA_VERBAL.has(palavras[j]); j++) cadeia.push(palavras[j]);
    const idxInfinitivo = cadeia.findIndex((p) => p === "pedir" || p === "comprar");
    if (idxInfinitivo >= 0) {
      const antes = cadeia.slice(0, idxInfinitivo);
      if (antes.some((p) => ["vou", "quero", "queria", "querer", "pretendo", "voltar", "mais"].includes(p))
        || cadeia.includes("mais")
        || ["nunca", "jamais"].includes(palavras[i])) return true;
    }
    const idxPrincipal = cadeia.findIndex((p) => p === "compro" || p === "peco");
    if (idxPrincipal >= 0) {
      const depois = palavras[i + 1 + idxPrincipal + 1];
      if (cadeia.includes("mais") || ["nunca", "jamais"].includes(palavras[i])
        || depois === undefined
        || ["aqui", "nada", "de", "nesse", "neste", "ai"].includes(depois)) return true;
    }
  }
  // Invertido: "pedir eu não quero", "comprar não vou", "quero não"
  // (sem objeto depois — "quero não coca, quero pizza" tem positivo).
  if (palavras.some((p, i) => (p === "pedir" || p === "comprar")
    && palavras.slice(i + 1, i + 5).some((q, k, arr) =>
      NEGACOES_QUER_PEDIR.has(q)
      && ["quero", "vou", "compro", "peco"].includes(arr[k + 1] ?? "")))) return true;
  const idxQueroNao = palavras.findIndex((p, i) => p === "quero"
    && NEGACOES_QUER_PEDIR.has(palavras[i + 1] ?? ""));
  if (idxQueroNao >= 0 && !restoNegaItem(palavras.slice(idxQueroNao + 2))) return true;
  return false;
}
// Recusa forte de link (explícita: "mais/nenhum/nem/parem"): no mínimo
// nunca mandar link — cai em desistência/despedida sem link. Recusa
// simples ("não manda o link", "não quero receber link") segue a
// decisão registrada anterior e NÃO entra aqui.
function recusaForteDeLink(palavras: string[]): boolean {
  const tem = (...ps: string[]) => ps.some((p) => palavras.includes(p));
  if (!tem("link")) return false;
  // "parem/para/pare/parar de mandar link", "para com esse link"
  if (tem("parem", "para", "pare", "parar")
    && (tem("mandar", "enviar", "com"))) return true;
  // "link não(, obrigado)"
  if (palavras[0] === "link" && NEGACOES_QUER_PEDIR.has(palavras[1] ?? "")
    && !restoNegaItem(palavras.slice(2))) return true;
  // "não/nem (me) manda/mandem/mandar (mais) (o/esse) link",
  // "não quero link nenhum", "link nenhum" com negação no trecho
  const idxNeg = palavras.findIndex((p) => NEGACOES_QUER_PEDIR.has(p));
  if (idxNeg >= 0) {
    const resto = palavras.slice(idxNeg + 1);
    if (resto.includes("nenhum") || resto.includes("nenhuma")) return true;
    if (palavras[idxNeg] === "nem" && resto.some((p) =>
      ["manda", "mandem", "mandar", "envia", "enviem", "quero"].includes(p))) return true;
    if (resto.includes("mais") && resto.some((p) =>
      ["manda", "mandem", "mandar", "envia", "enviem", "quero"].includes(p))) return true;
  }
  return false;
}
function analisarQuerPedir(texto: string): {
  positivo: boolean; negadoPedir: boolean; vetoItemUnico: boolean;
} {
  let positivo = false;
  let negadoPedir = false;
  const vetoPorTrecho: boolean[] = [];
  const trechos = String(texto || "").split(/[,.;!?…\n]+/)
    .map((trecho) => corrigirLetraDobrada(
      normalizarTexto(trecho).split(" ").filter(Boolean)))
    .filter((palavras) => palavras.length > 0);
  // Trecho SÓ de negação (forte, ou "não/nunca/jamais" sozinho com
  // preenchimento): nega a frase do trecho vizinho, antes OU depois —
  // "nunca mais, quero pedir" e "quero pedir, nunca mais" /
  // "manda o link, de jeito nenhum" são a mesma recusa. Com item no
  // trecho ("quero pedir, nunca mais coca") não é só negação: o item
  // é que foi negado, o pedir continua positivo.
  // Antes da frase, só negação FORTE nega ("não, quero pedir sim" é
  // positivo); depois da frase, até "não" sozinho é correção do que
  // acabou de dizer ("quero pedir, não").
  const soNegacao = (palavras: string[], depoisDaFrase: boolean): boolean =>
    palavras.length > 0
    && palavras.every((p) => PREENCHIMENTO_NEGACAO.has(p)
      || NEGACOES_QUER_PEDIR.has(p))
    && (temNegacaoForte(palavras)
      || (palavras.length === 1 && ["nunca", "jamais"].includes(palavras[0]))
      || (depoisDaFrase
        && palavras.some((p) => ["nao", "nunca", "jamais", "nem"].includes(p))));
  for (let t = 0; t < trechos.length; t++) {
    const palavras = trechos[t];
    const trechoAnterior = trechos[t - 1] ?? [];
    const trechoSeguinte = trechos[t + 1] ?? [];
    // "Nunca mais, quero pedir" / "de jeito nenhum, manda o link": trecho
    // anterior SÓ de negação forte nega a frase no começo do seguinte.
    // "Não, quero pedir sim" não ("não" sozinho não é forte) e "nunca
    // mais quero coca, quero pedir pizza" também não (trecho anterior
    // negava a coca, não o pedir seguinte).
    const forteAnterior = soNegacao(trechoAnterior, false);
    const forteSeguinte = soNegacao(trechoSeguinte, true);
    // Veto de item no intensificador (reauditoria 41): a única
    // negação forte é a construção de|em|sob + substantivo +
    // quantificador (no trecho ou no vizinho só-negação) e o
    // trecho é querer/mandar pizza ou querer cardápio — fica fora
    // igual com "não", sem virar querer positivo. Outra negação
    // forte no trecho/vizinho (nunca mais, nem pensar) e
    // pedir/comprar/link/saber no trecho decidem como sempre.
    const vetoItemIntensificador =
      (temIntensificadorForte(palavras)
        || (forteAnterior && temIntensificadorForte(trechoAnterior))
        || (forteSeguinte && temIntensificadorForte(trechoSeguinte)))
      && !temOutraNegacaoForte(palavras)
      && !(forteAnterior && temOutraNegacaoForte(trechoAnterior))
      && !(forteSeguinte && temOutraNegacaoForte(trechoSeguinte))
      && itemPizzaCardapioVetado(palavras);
    vetoPorTrecho[t] = vetoItemIntensificador;
    for (const frase of FRASES_QUER_PEDIR) {
      const fp = frase.split(" ");
      for (let i = 0; i + fp.length <= palavras.length; i++) {
        if (!fp.every((p, k) => palavras[i + k] === p)) continue;
        const antes = negacaoAntes(palavras, i);
        const depois = negacaoDepois(palavras, i + fp.length);
        const negada = antes.negada || depois.negada
          || (forteAnterior && i <= 1) || forteSeguinte;
        if (negada) {
          if (!vetoItemIntensificador
            && (FRASES_PEDIR_NUCLEO.has(frase) || antes.forte || depois.forte
              || (forteAnterior && i <= 1) || forteSeguinte)) {
            negadoPedir = true;
          }
        } else {
          positivo = true;
        }
      }
    }
    if (!vetoItemIntensificador && temNegacaoForte(palavras)
      && palavras.some((p) => PALAVRAS_PEDIR_FORTE.has(p))) negadoPedir = true;
    // Guarda de outra negação com determinante no item
    // (reauditoria 43): jamais/nunca quero aquela/outra/essa
    // pizza encerra igual jamais quero uma pizza — a frase
    // exata não casa com o determinante no meio. Querer pedir
    // positivo junto continua vencendo em ehDesistencia.
    if (!vetoItemIntensificador
      && palavras.some((p) => ["nunca", "jamais"].includes(p))
      && queroItemComDeterminante(palavras)) negadoPedir = true;
    // Guarda não quero mais cardápio/menu completo
    // (reauditoria 45), igual o item novo/sozinho.
    if (naoQueroMaisCardapioMenuCompleto(palavras)) {
      negadoPedir = true;
    }
    // "Link, nunca mais" / "pizza, de jeito nenhum": palavra de pedir
    // no trecho + trecho seguinte só de negação forte (item pizza/
    // cardápio com intensificador veta, como acima).
    if (!vetoItemIntensificador && forteSeguinte
      && palavras.some((p) => PALAVRAS_PEDIR_FORTE.has(p))) negadoPedir = true;
    if (cadeiaVerbalNegada(palavras)) negadoPedir = true;
    if (recusaForteDeLink(palavras)) negadoPedir = true;
  }
  // Veto do item como único conteúdo (reauditoria 46): trecho
  // vetado + só saudação/preenchimento ou vizinho só-negação
  // topicalizado. Conteúdo do item que solto é opt-out (sem
  // desconto/oferta dentro do item completo) não encerra por
  // outro caminho; opt-out claro em outro trecho decide como
  // sempre ("de jeito nenhum cardápio sem desconto, parem de
  // me ligar" encerra pelo segundo trecho).
  const vetoComSemConteudo = trechos.some((palavras, t) =>
    vetoPorTrecho[t] && palavras.some((p, i) => p === "sem"
      && palavras.slice(i + 1, i + 4).some((q) =>
        CONTEUDO_OFERTA_ITEM.has(q) || CONTEUDO_MEIO_ITEM.has(q)
        || CONTEUDO_CANAL_ITEM.has(q)
        || CONTEUDO_LISTA_ITEM.has(q))));
  const vetoItemUnico = vetoComSemConteudo
    && trechos.every((palavras, t) => vetoPorTrecho[t]
      || soNegacao(palavras, true)
      || palavras.every((p) => ["oi", "ola", "opa", "ei", "alo",
        "bom", "boa", "dia", "tarde", "noite", "madrugada",
        "chefe", "moca", "galera", "pessoal", "gente", "amigo",
        "amiga", "atendente", "obrigado", "obrigada", "valeu",
        "por", "favor"].includes(p)));
  return { positivo, negadoPedir, vetoItemUnico };
}
export function querPedirDeVerdade(texto: string): boolean {
  return analisarQuerPedir(texto).positivo;
}

// ------------------------------------------------------- sequência de 9

export function saudacaoPorHora(horaLocal: number): "Bom dia" | "Boa tarde" | "Boa noite" {
  if (horaLocal >= 5 && horaLocal < 12) return "Bom dia";
  if (horaLocal >= 12 && horaLocal < 18) return "Boa tarde";
  return "Boa noite";
}
function horaDe(agoraMs: number, opcoes?: Opcoes): number {
  if (opcoes?.horaLocal !== undefined) return opcoes.horaLocal;
  return new Date(agoraMs - 3 * 60 * 60 * 1000).getUTCHours(); // America/Fortaleza
}

/** Etapa efetiva: 1–9 normal; depois da 9ª, loop só 6→7→8→9→6... */
export function etapaEfetiva(etapa: number): number {
  if (etapa <= 9) return Math.max(1, etapa);
  return 6 + ((etapa - 10) % 4);
}

/** Texto EXATO aprovado (2026-12-30). `link` já vem com ?c=codigo quando houver. */
export function textoSequencia(etapa: number, link: string, horaLocal: number): string {
  switch (etapaEfetiva(etapa)) {
    case 1: return `😊 ${saudacaoPorHora(horaLocal)}! Pra pedir mais rápido, toca no link e escolhe o que você quer: ${link}`;
    case 2: return `🙏 Tá chegando muito pedido agora, e a atendente pode demorar pra te responder. Pelo link você já adianta tudo: ${link}`;
    case 3: return `😓 Ela ainda tá ocupada com os pedidos. Pra não ficar esperando, toca aqui e escolhe o que você quer: ${link}`;
    case 4: return `🥺 Por aqui pode demorar um pouquinho, viu? Pelo link é mais rápido: ${link}`;
    case 5: return `😅 Tem muita gente falando aqui agora. Pelo link você pede na hora: ${link}`;
    case 6: return `⏳ A atendente, no momento, está muito ocupada. Pelo link você pede na hora: ${link}`;
    case 7: return `⚡ A atendente, no momento, ainda está ocupada. Toca no link e já confirma: ${link}`;
    case 8: return `👀 A atendente, no momento, não consegue responder. Pelo link seu pedido entra na hora: ${link}`;
    default: return `💛 A atendente, no momento, continua muito ocupada. Pra resolver agora, toca no link: ${link}`;
  }
}

// ------------------------------------------------------- códigos irmãos

const ALFABETO_CODIGO = "abcdefghjkmnpqrstuvwxyz23456789"; // sem i/l/o/0/1 (confusão)
export const TAMANHO_CODIGO = 8; // curto, mas 31^8 ≈ 8,5e11: difícil de adivinhar

function bytesPadrao(n: number): Uint8Array {
  const b = new Uint8Array(n);
  globalThis.crypto.getRandomValues(b);
  return b;
}
export function gerarCodigo(aleatorio: (n: number) => Uint8Array = bytesPadrao): string {
  let bytes = aleatorio(TAMANHO_CODIGO);
  if (!bytes || bytes.length === 0) bytes = bytesPadrao(TAMANHO_CODIGO); // fonte vazia não gera "undefined"
  let codigo = "";
  for (let i = 0; i < TAMANHO_CODIGO; i++) {
    codigo += ALFABETO_CODIGO[bytes[i % bytes.length] % ALFABETO_CODIGO.length];
  }
  return codigo;
}
export function montarLink(codigo?: string): string {
  return codigo ? `${LINK_OFICIAL}?c=${codigo}` : LINK_OFICIAL;
}

export function criarSessao(numero: string): SessaoConversa {
  return {
    numero, etapaEnviada: 0, atendenteAssumiu: false, statusPedido: "sem_pedido",
    codigos: [], ultimaAtividadeMs: null, reagiuFigurinha: false,
    chamadasNaoAtendidas: 0, ultimaChamadaMs: null, correntesSeguidas: 0, quietoAteMs: null,
    encerradaAteMs: null, ultimoAvisoGrupoMs: null,
    primeiraChamadaRajadaMs: null, ultimoAvisoUrgenteChamadaMs: null,
  };
}

/**
 * Emite código novo irmão (mesmo número/conversa), sem matar os anteriores
 * vivos — mas com teto: no máximo MAX_CODIGOS_VIVOS vivos (o mais antigo
 * morre) e códigos mortos são podados (array persistido não cresce sem fim).
 * Colisão tem teto de tentativas; fonte aleatória travada/repetida cai num
 * desvio determinístico que sempre termina.
 */
export function emitirCodigo(
  sessao: SessaoConversa, agoraMs: number, opcoes?: Opcoes,
): { sessao: SessaoConversa; codigo: string; link: string } {
  const vivos = sessao.codigos.filter((c) => c.vivo);
  const ocupados = new Set(vivos.map((c) => c.codigo));
  let codigo = gerarCodigo(opcoes?.aleatorio);
  let tentativas = 0;
  while (ocupados.has(codigo) && tentativas < TENTATIVAS_CODIGO) {
    codigo = gerarCodigo(opcoes?.aleatorio);
    tentativas++;
  }
  if (ocupados.has(codigo)) {
    // Fonte repetindo os mesmos bytes: varia os 2 últimos chars (31² saídas,
    // teto de vivos é 20) até achar livre. Termina sempre.
    const base = codigo.slice(0, TAMANHO_CODIGO - 2);
    for (let n = 0; ; n++) {
      const candidato = base
        + ALFABETO_CODIGO[Math.floor(n / ALFABETO_CODIGO.length) % ALFABETO_CODIGO.length]
        + ALFABETO_CODIGO[n % ALFABETO_CODIGO.length];
      if (!ocupados.has(candidato)) { codigo = candidato; break; }
    }
  }
  const mantidos = vivos.slice(-(MAX_CODIGOS_VIVOS - 1));
  const nova = { ...sessao, codigos: [...mantidos, { codigo, criadoEmMs: agoraMs, vivo: true }] };
  return { sessao: nova, codigo, link: montarLink(codigo) };
}

/** Todos os códigos irmãos morrem juntos. */
export function matarCodigos(sessao: SessaoConversa): SessaoConversa {
  return { ...sessao, codigos: sessao.codigos.map((c) => ({ ...c, vivo: false })) };
}
function codigoVivo(sessao: SessaoConversa, codigo: string): boolean {
  return sessao.codigos.some((c) => c.vivo && c.codigo === codigo);
}

/**
 * Abrir o link NÃO prova clique do dono e NÃO zera o relógio de 30min.
 * Código morto/desconhecido: abre cardápio normal, sem mexer no relógio.
 */
export function resolverAberturaLink(sessao: SessaoConversa, codigo: string | null) {
  const valido = !!codigo && codigoVivo(sessao, codigo);
  return {
    sessao, // inalterada de propósito
    valido,
    destino: valido ? ("cardapio_com_codigo" as const) : ("cardapio_normal" as const),
    provaCliqueDoDono: false as const,
    zeraRelogio: false as const,
  };
}

/**
 * Pedido feito usando um código irmão: só conta como atividade do dono se o
 * número do pedido for igual ao dono do código (número completo com DDD —
 * ver mesmoNumero). Amigo com outro número: pedido é dele, não interfere
 * (sessão do dono intacta). Pedido do dono: todos os códigos morrem juntos,
 * a sequência zera e o status vira "cozinha" (próxima mensagem NÃO recebe
 * etapa 1 com link; recebe regra de pedido em andamento).
 */
export function registrarPedidoComCodigo(
  sessao: SessaoConversa, codigo: string, numeroDoPedido: string, agoraMs: number,
): { sessao: SessaoConversa; contouParaDono: boolean; motivo: string } {
  if (!codigoVivo(sessao, codigo)) {
    return { sessao, contouParaDono: false, motivo: "codigo_morto_ou_desconhecido" };
  }
  if (normalizarNumero(numeroDoPedido).length < 10) {
    return { sessao, contouParaDono: false, motivo: "numero_sem_ddd_nao_confere" };
  }
  if (!mesmoNumero(numeroDoPedido, sessao.numero)) {
    return { sessao, contouParaDono: false, motivo: "pedido_de_outro_numero" };
  }
  const encerrada = matarCodigos({
    ...sessao, etapaEnviada: 0, ultimaAtividadeMs: agoraMs, statusPedido: "cozinha",
    chamadasNaoAtendidas: 0, ultimaChamadaMs: null, primeiraChamadaRajadaMs: null,
    correntesSeguidas: 0, quietoAteMs: null, encerradaAteMs: null,
  });
  return { sessao: encerrada, contouParaDono: true, motivo: "pedido_do_dono" };
}

/**
 * Fim da conversa (pedido/atendente/desistência/30min): códigos morrem e
 * ZERA TUDO — etapa, relógio de 30min, correntes, quieto, chamadas e reação
 * de figurinha. Zerar o relógio torna verificarSilencio30min idempotente.
 * Desistência com `agoraMs` arma o cooldown anti-ressurreição.
 */
export function encerrarConversa(
  sessao: SessaoConversa, motivo: MotivoFimCodigos, agoraMs?: number,
): SessaoConversa {
  return matarCodigos({
    ...sessao, etapaEnviada: 0, chamadasNaoAtendidas: 0, ultimaChamadaMs: null,
    primeiraChamadaRajadaMs: null, ultimoAvisoUrgenteChamadaMs: null,
    ultimaAtividadeMs: null, correntesSeguidas: 0, quietoAteMs: null,
    reagiuFigurinha: false,
    encerradaAteMs: motivo === "desistencia" && agoraMs !== undefined
      ? agoraMs + COOLDOWN_ENCERRADA_MS : null,
  });
}

/**
 * 30min sem mensagem contável e sem pedido do dono = desistiu: zera, mata
 * códigos, NÃO manda nada sozinho. Em cozinha/saiu, silêncio é espera.
 * Idempotente: depois de encerrar, o relógio está zerado e chamar de novo
 * devolve desistiu:false (cron de varredura não repete o evento).
 */
export function verificarSilencio30min(
  sessao: SessaoConversa, agoraMs: number,
): { sessao: SessaoConversa; desistiu: boolean; acoes: Acao[] } {
  if (sessao.statusPedido === "cozinha" || sessao.statusPedido === "saiu") {
    return { sessao, desistiu: false, acoes: [] };
  }
  if (sessao.ultimaAtividadeMs === null || agoraMs - sessao.ultimaAtividadeMs < SILENCIO_DESISTENCIA_MS) {
    return { sessao, desistiu: false, acoes: [] };
  }
  return { sessao: encerrarConversa(sessao, "30min"), desistiu: true, acoes: [] };
}

/** Atendente respondeu (qualquer tipo, celular ou painel): para, zera, desbloqueia quieto/cooldown. */
export function atendenteRespondeu(sessao: SessaoConversa): SessaoConversa {
  return { ...encerrarConversa(sessao, "atendente"), atendenteAssumiu: true };
}

/** Entregue: volta à 1ª mensagem e ao automático. */
export function pedidoEntregue(sessao: SessaoConversa): SessaoConversa {
  return { ...encerrarConversa(sessao, "pedido"), atendenteAssumiu: false, statusPedido: "entregue" };
}

// ------------------------------------------------------- desistência/dúvida (área 2)

// Opt-out claro de WhatsApp, por CONSTRUÇÃO (não lista de frases):
// trocar o verbo/objeto não escapa — "para/chega de mandar/enviar +
// mensagem/msg/cardápio/coisas", "não (me) manda/envia/chama/liga mais +
// mensagem/nada", "não quero receber (mais) nada/mensagem", "me
// tira/remove/exclui/deleta da lista / exclui meu número", "exclusão do
// meu número/cadastro", "encerra/fecha meu cadastro", "(não tenho/sem)
// interesse" e "interesse zero" sem item, "não insista", "não quero mais
// esse cardápio/saber de pizza", "já falei que não quero", "me deixa em
// paz", "para de incomodar/importunar/encher o saco", "não me incomoda
// mais", "não aguento/suporto mais receber (mensagem/isso)", "não
// autorizo (mais) contato/mensagens/envio de mensagens", "não quero
// (mais) ser cliente / não sou mais cliente". Reauditoria 6, mesmos
// slots verbo/objeto/alvo/canal: imperativo plural de vocês
// ("excluam/removam/apaguem/encerrem/cancelem meu número/cadastro/
// telefone/dados"), alvo telefone/celular/zap/dados/nome/inscrição
// ("apaga meu telefone", "tira meu nome", "esquece meu número",
// "desativa meu cadastro", "cancelamento do meu cadastro", "me
// desinscreve"), contatar/telefonar/ligações/chamadas com canal
// depois ("não me contatem mais", "não quero ser contatado", "não
// quero receber ligações", "não me chama mais no whatsapp"), objeto
// marketing ("para de mandar/fazer oferta/novidade/divulgação/
// publicidade", "não quero nenhum tipo de mensagem/qualquer
// coisa"), consentimento ("revogo/retiro meu consentimento", "não
// dei permissão pra mandar", "não consinto em receber", "recuso
// receber mensagens", "não autorizo uso do meu número/vocês a me
// mandarem mensagem"), conversa/sair/bloquear ("não quero mais
// conversa/falar com vocês", "quero sair disso/do grupo", "me tira
// disso", "deixem de mandar mensagem", "vou bloquear esse número",
// "me bloqueia") e interesse+receber ("não tenho interesse em
// receber mensagens"). Reauditoria 7, mesmos slots estendidos:
// objeto notificação/aviso/lembrete/cupom/sms/e-mail/desconto, alvo
// conta/perfil/e-mail, verbo limpa/risca/corta/suspende/inativa/
// desabilita/zera/dá baixa + alvo, interromper/suspender/cessar o
// envio de mensagens, recusa direta ("sem/zero contato", "nada de
// mensagem", "dispenso ofertas", "não faço questão de receber"),
// papo/assunto/conversa encerrada, consentimento ("não concordo/
// aprovo o envio", "discordo do envio"), abordar/acionar, canal
// instagram/telegram e freguês/"não volto mais aqui". Reauditoria 8,
// mesmos slots estendidos: objeto recado/alerta/comunicado/campanha/
// conteúdo/disparo, alvo registro/ficha/histórico/endereço/assinatura
// (exclusão/cancelamento e plural; "do pedido anterior" é escopo),
// assinante no slot de cliente, verbo elimina/destrói/some com + alvo,
// "não salva/guarda meu número/dados", "apaga tudo meu", escrever/
// disparar no slot de contato/envio ("não me escreve mais", "para de
// disparar mensagem", "parem com os disparos"), recusa ("prefiro não
// receber mensagens/contato", "rejeito mensagens/contato", "cancela o
// recebimento de mensagens") e "não quero estar na lista".
// Reauditoria 9, mesmos slots estendidos: objeto texto/catálogo/
// atualização/convite/marketing/informação/panfleto/folheto/folder/
// lixo/besteira/sorteio/pesquisa ("texto de voz" e "catálogo velho"
// são escopo, como "mensagem de voz"/"cardápio velho"), alvo
// informações/localização/usuário/login/acesso/participação e
// base/cadastro/sistema/canal ("sair da base/do canal", "me tira da
// base", "me coloca/quero ficar fora da lista"), verbo esquece de
// mim/perseguir/pressionar ("para de me perseguir", "não me
// pressiona mais"), "me deixa sossegado", encerra/fecha meu perfil,
// "não piso/apareço mais aqui" e consentimento passado ("eu não
// autorizei receber mensagens/esse contato", "retirei minha
// autorização/meu consentimento", "não quero ser perturbado").
// Reauditoria 10, mesmos slots estendidos: objeto bilhete/circular/
// postagem/publicação/story/stories/abordagem/insistência ("bilhete de
// rifa, quero pedir" continua com link — querer pedir vence), alvo
// cpf/documento/foto/vínculo/conversa(s) em apaga/remove/exclui/
// excluam/cancelamento/encerra ("apaga nossas conversas/a conversa";
// alvo "do pedido anterior" é escopo), verbo descarta/descartem e
// "joga fora" + alvo, "bloqueia meu cadastro", consentimento ("não
// dei meu ok/liberdade pra mandar", "sem meu ok", "não liberei
// contato/vocês a mandar", "não pedi pra receber/esse contato", "não
// solicitei mensagens/contato", "nunca me cadastrei pra receber isso",
// "não assinei nada"; troco/pedido depois quebra), cliente
// ("perderam um cliente", "deixei/parei de comprar aqui", "não tenho
// vontade de receber mensagem"), "me deixem quieto/quero ficar
// quieto/me deixa tranquilo/sai do meu pé" ("me deixa quieto que vou
// escolher, manda o link" continua com link), "vou denunciar/
// denunciei/marcar/marquéi como spam" e "para/parem de torrar minha
// paciência/não torra minha paciência". Reauditoria 11, mesmos
// slots estendidos: consentimento passado negado ("nunca autorizei
// vocês a mandar", "não dei meu consentimento pra receber", "nunca
// permiti que mandassem mensagem", "não pedi pra ser contatado",
// "não solicitei ser chamado", "nunca me inscrevi pra receber
// isso/em nada/nisso", "não fiz cadastro pra receber mensagem",
// "não autorizei o uso do meu whatsapp" — resto do consentimento
// por construção, item/terceiro/entrega quebra), reportar =
// denunciar ("vou reportar como spam/vocês", "reportei esse número
// como spam"; reportar o motoboy fora), paciência ("já torraram/
// encheram minha paciência", "minha paciência acabou com vocês",
// "estou sem paciência pra essas mensagens", "não enche/para de
// encher minha paciência"; paciência com a demora fora), objeto
// post/comercial e cansado/cansada/farto dessa insistência, alvo
// rg e nossa conversa ("apaga/exclui meu rg", "encerra/fecha nossa
// conversa por aqui"; rg/conversa do pedido anterior fora), verbo
// desfaz/anula + cadastro (tranca/congela cadastro e fecha conta
// seguem fora) e cliente ("acabaram/acabou de perder um cliente",
// "não tenho/sem vontade de comprar aqui"). Reauditoria 12, mesmos
// slots: usar/usarem + alvo pessoal no consentimento ("não
// autorizei usar meu número/vocês usarem meu whatsapp"), denunciar/
// reportar + conversa/chat como objeto direto ("vou denunciar essa
// conversa/esse chat"; motoboy/problema/pedido fora), paciência
// acabou/perdi/se esgotou/chegou ao fim + complemento de contato/
// mensagens/de vez ("acabou a paciência com essas mensagens";
// demora/espera fora), tanta/tantas como preenchimento em cansado/
// farto de + objeto ("farta de tanta insistência"; tanta demora
// fora) e cliente ("estão perdendo um cliente", "perdi a vontade
// de comprar/pedir aqui"; comprar item/hoje quebra). Reauditoria
// 13, mesmos slots: consentimento deixei/autorizei/consinto/
// permito negado + verbo de uso no subjuntivo/infinitivo
// (usarem/compartilharem/venderem/passarem, que+usem) + alvo
// pessoal ("nunca deixei usarem meu número", "não consinto que
// usem meu telefone"; cartão/foto do pedido anterior fora),
// marcar + conversa/chat/número/vocês como spam ("vou marcar essa
// conversa como spam"; pedido/pizza fora), paciência zerou/
// zerada/esgotada/foi embora + complemento de contato/mensagens/
// vocês ("minha paciência zerou com vocês"; demora/espera fora),
// perdi/sem vontade de ser/continuar cliente/freguês/assinante
// ("perdi a vontade de ser cliente"; hoje quebra) e contato/paz
// ("não falem mais comigo", "acabou o contato comigo", "deixem
// meu número em paz"; pedido em paz e falar com atendente fora).
// Reauditoria 16, mesmos slots por sinônimo de classe: escutar =
// ouvir ("não quero escutar (nada) de vocês"), relação/vínculo/
// ligação/contato com encerrei/cortei/terminei/não mantenho/acabou/
// não tenho (ligação exige vocês/loja/nenhum — telefônica fora),
// operação de dados no consentimento (coleta/armazenamento/
// compartilhamento/processamento/uso/tratamento + meus dados),
// lotar/inundar meu canal e encheção de saco (copo/caixa fora),
// inclusão negada em lista (incluam/coloquem/adicionem; lista de
// compras/pedido fora), descontinuar/acabar com + objeto de
// contato e optar/escolher/decidir não receber/sair (sair de casa
// fora). Reauditoria 17, mesmos slots por construção: advérbio de
// definitivo (definitivamente/imediatamente/permanentemente, agora
// mesmo) é preenchimento em qualquer slot ("interrompam
// definitivamente as mensagens", "parem definitivamente de mandar");
// cansaço + escutar/ouvir vocês (cansei/cansado/farto/não aguento/
// suporto — "cansei de vocês" sozinho segue menor fora); proibir
// contato (proíbo/proibido(s) + me mandar/contatar/ligar, mandar
// mensagem pra mim); não volte(m) a + contato; palavra-chave sozinha
// na mensagem inteira (PARAR/SAIR/STOP, "quero parar" — "para"
// sozinho e "sair de casa" fora); não desejo ser contatado/chamado/
// ligado/procurado; encher/lotar/entupir/sobrecarregar meu canal no
// presente/passado e "param de lotar" (copo/caixa/terceiro fora);
// figurar/constar em lista negado (lista de compras fora);
// informações = dados na operação do consentimento ("não autorizo
// guardar/coletar minhas informações", armazenamento das minhas
// informações); fim total sem substantivo do slot (desliguei de
// vocês, não faço mais parte disso, acabou tudo entre nós, encerrei
// tudo com vocês, não existe relação entre a gente, sem vínculo/
// relação nenhuma, pôr fim/finalizar/terminar com + objeto de
// contato, deixa/deixem eu em paz). Reauditoria 18, mesmos slots
// por construção: atormentar no slot incomodar/perturbar (particípio
// atormentado idem); oferecer negado/para de oferecer + genérico
// nada/coisa/oferta (item específico/hoje quebra, querer pedir
// vence); mailing = lista em objeto/alvo/sair/estar/incluir/
// figurar/desligar/faço parte; não quero mais fazer parte/
// participar, não participo (mais) disso, deixei de participar/
// fazer parte disso (lista de compras/pedido quebra); acabou/
// terminou/encerrou entre nós/a gente sem exigir "tudo";
// finalizar/acabar com + contato comigo (comigo é preenchimento no
// resto do fim); evitar + sinal de contato; tornar a = voltar a e
// "nunca (mais)" posposto é preenchimento no sinal; cansaço +
// escutar/ouvir isso de vocês; objeto + proibido invertido
// (contato proibido comigo, mensagem proibida pra mim); não quero
// cadastro/inscrição aí/com vocês e me cadastrar/inscrever; não
// atendo/respondo (mais) vocês e não vou atender/responder vocês.
// Reauditoria 19, mesmos slots por construção: irritar/aborrecer/
// estressar/chatear no slot incomodar (particípio idem; terceiro e
// sem "mais" sozinho quebram); mostrar/vender/empurrar + genérico
// no slot oferecer, incl. tentar me vender (item/hoje quebra);
// não manter na lista/mailing; integrar/pertencer/sair da
// participação (lista de compras/pedido quebra); acabou/terminou
// entre mim e vocês e relação/vínculo entre nós/comercial;
// romper/quebrar/encerrar de vez + contato comigo (motoboy/pedido
// quebra); evitar/voltar/tornar a falar comigo; chega de escutar
// isso de vocês e ouvir isso daí; não quero perfil/meu cadastro
// aí, ninguém daí, deixei/parei de atender/responder vocês.
// Vazamentos de escopo fechados: "tira meu nome da lista de
// compras" (e sair/fora da lista de compras) e "não quero oferta
// hoje" sozinhos não são despedida; com querer pedir, link volta.
// Reauditoria 20, mesmos slots por construção: enervar (particípio
// enervado idem) e tirar do sério no slot incomodar (terceiro e
// enervar sem "mais" quebram); ofertar + genérico no slot oferecer
// e chega/para de ofertar sem objeto (item/hoje quebra); segurar/
// prender/deixar negado + lista/mailing (lista de compras/pedido
// quebra); parceria como sujeito de acabou/terminou/encerrou e
// "de vez" no meio (acabou de vez entre mim e vocês/com vocês;
// terceiro/pedido quebra); nome/número/ficha/registro/assinatura/
// conta no alvo "aí" com de novo (hoje quebra, sem aí fora como
// cadastro). Vazamento fechado: qualificador hoje/ontem/motoboy/
// pedido anterior depois do objeto quebra em TODOS os verbos de
// oferta/mensagem (dispenso/recuso/sem/chega de/mandem/receber/
// aceito/evitem/proibido/voltar/cessem/interesse/saber/ser +
// particípio), não só no "não quero" direto; com querer pedir
// junto, o link volta.
// Reauditoria 21, mesmos slots por construção: tirar/perder a
// paciência e deixar/ficar nervoso (terceiro/hoje/demora quebra),
// cansado/farto/aguento/suporto + ser + particípio de incomodar
// (incl. tirado do sério); segurar/prender/deixar/manter negado ou
// deixem/chega de me manter/segurar + lista/cadastro/cadastrado/
// preso, ficar/estar cadastrado ou no cadastro, nome nessa/na
// lista e nome fora da lista (lista de compras/pedido quebra);
// parceria invertida (parceria com vocês/entre nós acabou/
// terminou), rompeu/quebrou a parceria e fim da parceria
// (terceiro/pedido quebra); histórico/endereço no alvo "aí/com
// vocês" e não deixem meu número aí (hoje quebra); ofertar
// qualquer coisa/promoção e tentar vender pra mim (item/hoje
// quebra). Vazamento fechado: qualificador amanhã/essa semana/
// esse mês/semana que vem e item "da coca/da pizza" depois do
// objeto quebra em TODOS os verbos de oferta/mensagem, como
// hoje/ontem; com querer pedir junto, o link volta.
// Reauditoria 22, mesmo slot do alvo pessoal: verbo de recusa que
// já vale no objeto (não aceito/autorizo/permito/concordo/aprovo/
// consinto, discordo, dispenso/recuso/rejeito e formas vizinhas)
// + alvo pessoal (histórico/endereço/nome/cadastro/perfil/número/
// ficha/registro/assinatura/conta/telefone/celular/zap/contato/
// e-mail/dados, inscrição/whatsapp do mesmo slot) + aí/aqui/com
// vocês (mais/nenhum antes e lista/cadastro depois são o mesmo
// sinal do "não quero meu nome aí"). Hoje/ontem/item/motoboy/
// pedido anterior/lista de compras no resto quebra, sem sinal
// segue fora e querer pedir junto vence com link.
// NÃO entram os menores
// ambíguos: figurinha/áudio/vídeo/foto como OBJETO (foto só é alvo de
// remoção), cobrança/venda, arquiva, "para de me alugar", "quem
// autorizou/deu meu número", "não quero meu login aí/com vocês"
// (login fora do slot do alvo pessoal, sem decisão).
// Escopo que NÃO é opt-out: objeto qualificado ("mensagem de voz",
// "cardápio velho" — quer outro canal/cardápio novo), item específico
// ("sem interesse na coca", "tira a coca", "não manda mais coca") e a
// recusa simples de link já registrada ("não manda o link", "não quero
// receber link" — link não é objeto aqui). Com "quero pedir" positivo
// no mesmo texto, o pedir vence (precedente: "pode parar de mandar
// link, quero pedir", "desisti da coca, quero pedir só pizza").
const OBJETOS_OPTOUT = new Set([
  "mensagem", "mensagens", "msg", "msgs", "cardapio", "menu", "nada",
  "isso", "disso", "spam", "propaganda", "propagandas",
  "promocao", "promocoes",
  "anuncio", "anuncios", "contato", "contatos",
  // Objeto genérico: "para de mandar/enviar (essas) coisas".
  "coisa", "coisas",
  // Marketing: "para de mandar/fazer oferta/novidade/divulgação/
  // publicidade", "não quero (receber) oferta/promoção".
  "oferta", "ofertas", "novidade", "novidades", "divulgacao",
  "divulgacoes", "publicidade", "publicidades",
  // Ligação/chamada e conversa: "não quero receber ligações/chamadas",
  // "não quero mais conversa".
  "ligacao", "ligacoes", "chamada", "chamadas", "conversa", "conversas",
  // Reauditoria 7: mesmo slot de mensagem/oferta — "para/chega/parem
  // de mandar/enviar aviso/cupom/sms/e-mail", "não quero receber
  // notificação/lembrete/desconto", "recuso receber aviso".
  // "e-mail" normaliza p/ "e mail" ("e" é preenchimento, "mail" é o
  // objeto); "email" junto também entra.
  "notificacao", "notificacoes", "aviso", "avisos", "lembrete",
  "lembretes", "cupom", "cupons", "sms", "email", "emails", "mail",
  "desconto", "descontos",
  // Reauditoria 8: mesmo slot de mensagem/oferta — "para/chega/parem
  // de mandar/enviar recado/alerta/comunicado/campanha/conteúdo",
  // "não quero receber", "não me manda mais", "dispenso", "recuso
  // receber", "sem recado/alerta/...". Disparo idem ("chega de
  // disparo", "parem com os disparos", "não quero disparo").
  "recado", "recados", "alerta", "alertas", "comunicado", "comunicados",
  "campanha", "campanhas", "conteudo", "conteudos",
  "disparo", "disparos",
  // Reauditoria 9: mesmo slot de mensagem/oferta — "para/chega/parem
  // de mandar/enviar texto/catálogo/atualização/convite/marketing/
  // informação/panfleto/folheto/folder/lixo/besteira/sorteio/
  // pesquisa", "não quero receber", "não me manda mais", "dispenso",
  // "recuso receber", "sem texto/catálogo/...". Escopo em
  // objetoOptOutEm: "texto de voz" (outro canal), "catálogo velho"
  // (quer o novo) e objeto p/ terceiro não são opt-out.
  "texto", "textos", "catalogo", "catalogos",
  "atualizacao", "atualizacoes", "convite", "convites", "marketing",
  "informacao", "informacoes", "panfleto", "panfletos",
  "folheto", "folhetos", "folder", "folders", "lixo", "lixos",
  "besteira", "besteiras", "sorteio", "sorteios",
  "pesquisa", "pesquisas",
  // Perseguição/pressão, substantivo do verbo perseguir/pressionar:
  // "chega de perseguição/pressão", "não quero pressão".
  "perseguicao", "pressao",
  // Papo/assunto: "não quero mais papo/assunto com vocês", "sem papo".
  "papo", "assunto", "assuntos",
  // Reauditoria 10: mesmo slot de mensagem/oferta — "para/chega/parem
  // de mandar/enviar/fazer bilhete/circular/postagem/publicação/
  // story/abordagem/insistência", "não quero (receber) stories",
  // "dispenso/recuso/sem bilhete/...". "Bilhete de rifa, quero pedir"
  // continua com link: querer pedir positivo vence o opt-out.
  "bilhete", "bilhetes", "circular", "circulares",
  "postagem", "postagens", "publicacao", "publicacoes",
  "story", "stories", "abordagem", "abordagens",
  "insistencia", "insistencias",
  // Reauditoria 11: post/comercial, mesmo slot de mensagem/oferta
  // ("para de mandar post pra mim", "não quero comercial de vocês";
  // post pro motoboy é terceiro e não entra, via objetoOptOutEm).
  "post", "posts", "comercial", "comerciais",
  // Reauditoria 15: encheção, mesmo slot ("chega dessa encheção de
  // mensagens", "chega de encheção", "para com essa encheção").
  // Encheção de item é escopo (objetoOptOutEm).
  "enchecao", "enchecoes",
  // Reauditoria 18: mailing = lista, mesmo slot ("não quero mailing
  // de vocês", "para de mandar mailing", "sem mailing").
  "mailing", "mailings",
]);
// Objetos que já são opt-out sem o "mais" ("não me manda mensagem").
// Cardápio/menu/isso/contato exigem "mais"/"nenhum" no caminho do
// mandar ("não manda esse cardápio" é recusa simples, como o link).
const OBJETOS_OPTOUT_SEM_MAIS = new Set([
  "mensagem", "mensagens", "msg", "msgs", "nada", "spam", "propaganda",
  "propagandas",
  "promocao", "promocoes", "anuncio", "anuncios", "coisa", "coisas",
  "oferta", "ofertas", "novidade", "novidades", "divulgacao",
  "divulgacoes", "publicidade", "publicidades",
  "ligacao", "ligacoes", "chamada", "chamadas",
  "notificacao", "notificacoes", "aviso", "avisos", "lembrete",
  "lembretes", "cupom", "cupons", "sms", "email", "emails", "mail",
  "desconto", "descontos", "papo", "assunto", "assuntos",
  "recado", "recados", "alerta", "alertas", "comunicado", "comunicados",
  "campanha", "campanhas", "conteudo", "conteudos",
  "disparo", "disparos",
  "texto", "textos", "catalogo", "catalogos",
  "atualizacao", "atualizacoes", "convite", "convites", "marketing",
  "informacao", "informacoes", "panfleto", "panfletos",
  "folheto", "folhetos", "folder", "folders", "lixo", "lixos",
  "besteira", "besteiras", "sorteio", "sorteios",
  "pesquisa", "pesquisas", "perseguicao", "pressao",
  "bilhete", "bilhetes", "circular", "circulares",
  "postagem", "postagens", "publicacao", "publicacoes",
  "story", "stories", "abordagem", "abordagens",
  "insistencia", "insistencias",
  // Reauditoria 11: post/comercial, mesmo slot de mensagem/oferta
  // ("para de mandar post pra mim", "não quero comercial de vocês";
  // post pro motoboy é terceiro e não entra, via objetoOptOutEm).
  "post", "posts", "comercial", "comerciais",
  "enchecao", "enchecoes", "mailing", "mailings",
]);
const VERBOS_ENVIAR = new Set([
  "manda", "mandem", "mande", "mandar", "mandando", "mandarem", "mandam",
  "envia", "enviem", "envie", "enviar", "enviando", "enviarem", "enviam",
  // Disparar: "para de disparar mensagem", "não dispara mais
  // mensagem pra mim", "não me dispara mais".
  "dispara", "dispare", "disparem", "disparar", "disparando", "dispararem",
  "disparam",
  // Subjuntivo passado: "nunca permiti que mandassem/enviassem
  // mensagem", "não autorizei que me mandassem".
  "mandassem", "enviassem", "disparassem",
]);
const VERBOS_CONTATO = new Set([
  "chama", "chamem", "chame", "chamar", "chamando", "chamarem", "chamam",
  "liga", "liguem", "ligue", "ligar", "ligando", "ligarem", "ligam",
  "procura", "procure", "procurem", "procurar", "procurando", "procuram",
  // Contatar/telefonar: "não me contate(m) mais", "parem de me
  // contatar", "não me telefona mais", "para de me telefonar".
  "contata", "contate", "contatem", "contatar", "contatando", "contatarem",
  "contatam",
  "telefona", "telefone", "telefonem", "telefonar", "telefonando",
  "telefonam",
  // Abordar/acionar: "não me aborda/aciona mais", "parem de me
  // abordar/acionar", "não quero ser abordado/acionado".
  "aborda", "aborde", "abordem", "abordar", "abordando", "abordarem",
  "abordam",
  "aciona", "acione", "acionem", "acionar", "acionando", "acionarem",
  "acionam",
  // Escrever: "não me escreve mais", "para/parem de me escrever",
  // "não quero que me escrevam".
  "escreve", "escreva", "escrevam", "escrever", "escrevendo", "escrevem",
  // Subjuntivo passado: "não permiti que me ligassem/chamassem/
  // contatassem", "não pedi que me escrevessem".
  "chamassem", "ligassem", "contatassem", "telefonassem",
  "abordassem", "acionassem", "escrevessem", "procurassem",
]);
const VERBOS_INSISTIR = new Set([
  "insista", "insiste", "insistir", "insistindo", "insistem", "insistam",
]);
const PREENCHIMENTO_OPTOUT = new Set([
  "de", "da", "do", "das", "dos", "dessa", "desse", "dessas", "desses",
  "nessa", "nesse", "nessas", "nesses", "obrigado", "obrigada", "valeu",
  "essa", "esse", "essas", "esses", "esta", "este", "o", "a", "os", "as",
  // Determinante completo (reauditoria 43): aquela/aquele/outra/
  // outro é o mesmo preenchimento de essa/esse no caminho do
  // objeto/alvo — "não quero mais aquele/outro cardápio" encerra
  // igual com o cardápio, "não quero outra mensagem" igual essa
  // mensagem. Escopo continua decidindo antes dos slots (aquela/
  // outra semana, hoje, terceiro seguem fora).
  "aquela", "aquele", "aquelas", "aqueles",
  "outra", "outro", "outras", "outros",
  "um", "uma", "me", "mais", "fica", "ficam", "ficando", "ficar", "fique", "fiquem",
  "esteja", "estejam",
  "com",
  "que", "voce", "voces", "pra", "para", "por", "favor", "ja", "agora",
  "aqui", "ai", "mim", "novo", "novamente", "e", "eh", "precisa",
  "precisam", "queria", "quero", "tenho", "nenhum", "nenhuma", "muito",
  // Quantificador: "qualquer coisa", "nenhum tipo de mensagem",
  // "cansado/farto de tanta/tantas mensagem/insistência" (reauditoria
  // 12: tanta/tanto é preenchimento, o objeto depois decide —
  // "cansado de tanta demora" continua fora, demora não é objeto).
  "qualquer", "quaisquer", "tipo", "tipos", "toda", "todas", "todo", "todos",
  "tanta", "tantas", "tanto", "tantos", "muita", "muitas", "muitos",
  // Canal/posse no caminho do objeto/alvo: "no whatsapp", "pelo zap",
  // "meu número", "minha inscrição".
  "no", "na", "nos", "nas", "pelo", "pela", "em", "ao",
  "meu", "minha", "meus", "minhas",
  // Posse nossa: "encerra/fecha nossa conversa (por aqui)" —
  // "conversa do pedido anterior" segue escopo no slot de encerrar.
  "nosso", "nossa", "nossos", "nossas",
  // Advérbio de definitivo normalizado (reauditoria 25): de vez/
  // de uma vez por todas/pra sempre/para sempre vira "totalmente"
  // em trechoOptOut e é preenchimento em qualquer slot (caminho e
  // resto), sem virar sinal — "dispenso totalmente meu nome" sem
  // aí/com vocês continua fora.
  "totalmente",
]);
/**
 * Qualificador temporal de escopo em qualquer ponto do resto
 * (reauditorias 20/21/27): hoje/ontem/amanhã, demonstrativo/
 * contração/próxima/última + semana/mês/ano/dia da semana/feriado
 * (essa/nessa/nesta/dessa semana, esse/nesse/neste mês/ano,
 * próximo domingo, última segunda), semana/mês/ano que vem/
 * passada(o)/retrasada(o), fim/final/começo/início/meio de
 * semana/mês/ano, dia da semana e feriado com preposição (no
 * domingo, de domingo, na segunda, no feriado), …-feira, véspera,
 * aniversário, data comemorativa, dia das mães/pais/namorados/
 * crianças, festa nomeada (natal/páscoa/carnaval/réveillon) e mês
 * nomeado com preposição ("oferta amanhã", "mensagem nessa
 * semana", "oferta semana retrasada", "promoção da semana") é
 * recusa daquele dia/período, não sair da conversa. Nessa lista/
 * nesse mailing NÃO são período (lista/mailing não são cauda) e
 * última vez não é período (vez não é cauda): claro continua.
 */
const DIAS_SEMANA = [
  "domingo", "domingos", "sabado", "sabados", "segunda", "terca",
  "quarta", "quinta", "sexta",
];
const FESTAS_TEMPORAIS = [
  "feriado", "feriados", "feriadao", "feriadoes", "vespera",
  "vesperas", "aniversario", "aniversarios", "natal", "pascoa",
  "carnaval", "reveillon", "halloween",
];
const MESES_NOMEADOS = [
  "janeiro", "fevereiro", "marco", "abril", "maio", "junho",
  "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
];
// Período nomeado (reauditoria 28): quinzena/bimestre/trimestre/
// semestre/período/época/temporada/fase são a mesma cauda de
// semana/mês/ano depois de demonstrativo/preposição/ordinal e
// antes de seguinte/atual/passada — "nessa quinzena", "nesse
// período", "naquela época", "primeira semana", "mês seguinte".
const PERIODOS_TEMPORAIS = [
  "semana", "semanas", "mes", "meses", "ano", "anos",
  "quinzena", "quinzenas", "bimestre", "bimestres",
  "trimestre", "trimestres", "semestre", "semestres",
  "periodo", "periodos", "epoca", "epocas",
  "temporada", "temporadas", "fase", "fases", "decada", "decadas",
];
// Hora do dia (reauditoria 28): de madrugada/manhã/tarde/noite,
// à noite, durante a noite, nessa noite — recusa daquela hora.
// Manhã/tarde/noite soltos não valem (saudação "boa noite");
// madrugada solta é sem ambiguidade.
const HORAS_DIA = [
  "madrugada", "madrugadas", "manha", "manhas",
  "tarde", "tardes", "noite", "noites",
];
const DEMONSTRATIVOS_TEMPORAIS = [
  "essa", "esse", "essas", "esses", "esta", "este", "estas",
  "estes", "nessa", "nesse", "nessas", "nesses", "nesta", "neste",
  "nestas", "nestes", "dessa", "desse", "dessas", "desses",
  "desta", "deste", "destas", "destes", "aquela", "aquele",
  "aquelas", "aqueles", "naquela", "naquele", "naquelas",
  "naqueles", "daquela", "daquele", "daquelas", "daqueles",
  "proxima", "proximo", "proximas", "proximos", "ultima",
  "ultimo", "ultimas", "ultimos",
];
const ORDINAIS_TEMPORAIS = [
  "primeira", "primeiro", "segunda", "segundo", "terceira",
  "terceiro", "quarta", "quarto", "quinta", "quinto", "sexta",
  "sexto", "setima", "setimo", "oitava", "oitavo", "nona",
  "nono", "decima", "decimo", "penultima", "penultimo",
  "antepenultima", "antepenultimo",
];
/**
 * Nomes que NÃO são qualificador de escopo depois de preposição/
 * demonstrativo (reauditorias 28/29, por construção): alvo/canal/
 * sinal já estabelecido (lista/mailing/cadastro/grupo/base/canal/
 * sistema, whatsapp/zap/celular/telefone, loja/pizzaria, vocês/
 * mim/gente, objeto de opt-out, "em paz", "de jeito nenhum",
 * infinitivo de contato/pedido) decide pelo slot de sempre.
 * Qualquer outro substantivo depois de em/no/na/de (item/
 * situação), demonstrativo nesse/nessa/desse (período qualquer:
 * verão/inverno/ciclo/etapa/estação) ou pro/pra/para/ao
 * (terceiro qualquer: gerente/namorada/chefe/síndico/babá, hora
 * ao entardecer/amanhecer) é qualificador e quebra o trecho —
 * sem lista fechada de itens/períodos/papéis.
 */
const NOMES_SEM_ESCOPO = new Set([
  "lista", "listas", "mailing", "mailings", "cadastro",
  "cadastros", "grupo", "grupos", "base", "canal", "canais",
  "sistema", "sistemas", "inscricao", "inscricoes",
  "whatsapp", "zap", "celular", "celulares", "telefone",
  "telefones", "numero", "numeros", "contato", "contatos",
  "nome", "nomes", "dados", "historico", "historicos",
  "endereco", "enderecos", "ficha", "fichas", "registro",
  "registros", "perfil", "perfis", "conta", "contas",
  "assinatura", "assinaturas", "email", "emails", "mail",
  "loja", "pizzaria", "voces", "voce", "mim", "ai", "aqui",
  "conversa", "conversas", "chat", "chats", "instagram",
  "insta", "telegram", "app", "aplicativo", "site", "paz",
  "jeito", "forma", "maneira", "modo", "verdade", "novo",
  "nova", "vez", "totalmente", "favor", "obrigado", "obrigada",
  "hipotese", "circunstancia", "condicao", "tempo", "momento",
  // Substantivo da construção do intensificador (reauditoria
  // 42) não é qualificador depois de preposição: "evitem me
  // ligar em hora/ocasião alguma" decide como em momento algum.
  // Motivo/razão idem (reauditoria 43): "evitem me ligar por
  // motivo algum/nenhuma razão" decide pelo intensificador.
  "hora", "ocasiao", "situacao", "instante", "segundo",
  "motivo", "razao",
  "definitivo", "receber",
  "mandar", "enviar", "ligar", "chamar", "falar", "conversar",
  // Gerúndio do próprio opt-out depois de preposição não é
  // item/situação (reauditoria 35): parem de fazendo/mandando/
  // ligando propaganda/mensagem, não voltem a fazendo
  // propaganda decidem pelo slot do objeto, igual o
  // infinitivo; fazendo comida continua situação pelo
  // ehGerundioSituacao.
  "fazendo", "mandando", "enviando", "disparando", "ligando",
  "chamando", "falando", "conversando", "contatando",
  "telefonando", "procurando", "abordando", "acionando",
  "escrevendo", "insistindo", "oferecendo", "ofertando",
  "vendendo", "mostrando", "empurrando", "incomodando",
  "perturbando", "perseguindo", "pressionando", "atormentando",
  "irritando", "aborrecendo", "estressando", "chateando",
  "enervando", "importunando", "enchendo", "lotando",
  "inundando",
  "participar", "saber", "pedir", "comprar", "ser", "ficar",
  "estar", "ter", "fazer", "deixar", "aceitar", "autorizar",
  // Infinitivo pessoal do aspectual (reauditoria 44) é o
  // mesmo aspectual depois de preposição: nada de/parem de
  // continuarem/ficarem/estarem/voltarem/tornarem + sinal
  // decide pelo slot, igual continuar/ficar/voltar; sem
  // sinal depois (voltarem a casa, continuarem fazendo
  // comida) continua fora no resto/qualificador.
  "continuarem", "ficarem", "estarem", "voltarem", "tornarem",
  "permitir", "concordar", "aprovar", "consentir", "dispensar",
  "recusar", "rejeitar", "usar", "usarem", "utilizar",
  "utilizarem", "compartilhar", "compartilharem", "vender",
  "venderem", "passar", "passarem", "divulgar", "divulgarem",
  "repassar", "repassarem", "ceder", "cederem", "expor",
  "exporem", "guardar", "guardarem", "coletar", "coletarem",
  "tratar", "tratarem", "armazenar", "armazenarem",
  "processar", "processarem", "arquivar", "arquivarem",
  // Alvo pessoal/canal e idiom já estabelecido não é item:
  // "baixa no meu usuário/cpf", "paciência chegou no limite",
  // "encheção de saco", "acabou entre nós assim" (nós = nos).
  "usuario", "usuarios", "cpf", "rg", "documento", "documentos",
  "localizacao", "informacao", "informacoes", "limite",
  "saco", "assim", "cima", "frente", "pe", "serio", "acesso",
  "insistir", "oferecer", "ofertar", "vender", "tentar",
  "perturbar", "incomodar", "encher", "torrar", "aparecer",
  "pisar", "voltar", "tornar", "manter", "segurar", "prender", "graca",
  "importunar", "disparar", "perder", "continuar", "lotar",
  "escutar", "ouvir", "tirar", "esgotar", "enervar", "irritar",
  "aborrecer", "estressar", "chatear", "perseguir",
  "pressionar", "abordar", "acionar", "contatar", "telefonar",
  "escrever", "procurar", "baixa", "login", "foto", "fotos",
  "exclusao", "remocao", "cancelamento", "encerramento",
  "cliente", "clientes", "fregues", "assinante", "paciencia",
  "envio", "recebimento", "participacao", "vinculo",
  "tratamento", "armazenamento", "coleta", "compartilhamento",
  "processamento", "arquivamento", "utilizacao", "uso",
  "inundar", "atormentar", "responder", "parceria", "relacao",
  "consentimento", "permissao", "autorizacao", "liberdade",
  "atender",
  // Guardas das construções da reauditoria 29: sinal/canal/alvo
  // e idiom já estabelecido não é terceiro/período/situação —
  // "pra mim/gente/vocês/ninguém", "pro meu celular", "nessa
  // lista/conversa", "desse jeito/caso", "chegou ao fim/limite",
  // "foi pro espaço", "daqui pra frente", "para de/com",
  // "pra nunca/mais" e infinitivo de contato/pedido depois de
  // pra ("pra mandar/receber/pedir/mostrar") continuam decidindo
  // pelo slot de sempre; terceiro/período qualquer fora daqui
  // quebra (gerente/namorada/verão/ciclo/entardecer...).
  "espaco", "frente", "diante", "tras", "baixo", "dentro", "fora",
  "ninguem", "gente", "vos", "la", "caso", "sentido", "mesmo",
  "mesma", "contrario", "fim", "final", "nao", "nunca", "jamais",
  "nem", "ok", "mostrar", "empurrar",
  // Verbo estar não é nome depois de demonstrativo ("essa está
  // esgotada") nem advérbio solto ("está bem/sem paciência").
  "esta", "este", "estes", "estas", "estou", "estamos", "estao",
  "bem", "mal", "sem",
  ...OBJETOS_OPTOUT,
]);

// Gerúndio de situação limitadora (reauditoria 29, por
// construção): dormindo/trabalhando/estudando/descansando/
// cozinhando/comendo/viajando e qualquer outro gerúndio de
// circunstância quebra o trecho, com/sem advérbio e
// topicalizado. Gerúndio do próprio opt-out não quebra:
// contato/recusa/consentimento/paciência ("ficam insistindo/
// ligando/mandando", "não estou aceitando/autorizando/
// dispensando meu nome aí", "estão perdendo um cliente",
// "não estou querendo/pensando em aceitar") e palavra que só
// termina igual (quando/pretendo/atendo/lindo) decidem pelo
// slot de sempre. "Voltando a mandar" idem; "voltando" solto
// é situação. "Saindo da lista" idem; "saindo" solto, situação.
const GERUNDIOS_SEM_ESCOPO = new Set([
  "quando", "sendo", "pretendo", "atendo", "entendo", "compreendo",
  // Continuando é o aspectual do próprio opt-out (reauditoria
  // 43), igual ficando/estando: o sinal depois dele decide.
  "lindo", "ficando", "estando", "continuando", "tendo", "querendo",
  "podendo", "precisando", "pensando", "deixando", "parando",
  "aceitando", "autorizando", "permitindo", "concordando",
  "aprovando", "consentindo", "dispensando", "recusando",
  "rejeitando", "discordando", "insistindo", "mandando",
  "enviando", "disparando", "chamando", "ligando", "procurando",
  "contatando", "telefonando", "abordando", "acionando",
  "escrevendo", "falando", "conversando", "oferecendo",
  "ofertando", "vendendo", "mostrando", "empurrando", "tentando",
  "perturbando", "incomodando", "enchendo", "torrando",
  "perseguindo", "pressionando", "atormentando", "irritando",
  "enervando", "aborrecendo", "estressando", "chateando",
  "lotando", "inundando", "aparecendo", "usando",
  "compartilhando", "divulgando", "repassando", "cedendo",
  "guardando", "coletando", "tratando", "armazenando",
  "processando", "arquivando", "utilizando", "mantendo",
  "segurando", "prendendo", "perdendo", "revogando",
  "denunciando", "reportando", "recebendo", "digitando",
  "cadastrando", "inscrevendo", "participando", "sabendo",
  "generalizando", "importunando", "pedindo", "comprando",
  "avisando", "alertando", "notificando", "comunicando",
  "informando", "reclamando", "xingando", "cancelando",
  "encerrando", "excluindo", "apagando", "removendo", "tirando",
  "bloqueando", "desbloqueando",
]);
function ehGerundioSituacao(palavras: string[], i: number): boolean {
  const x = palavras[i] ?? "";
  if (x === "indo") return true;
  // Fazendo + objeto qualquer (reauditoria 30): fazendo comida/
  // bolo/faxina/compras/almoço é situação e quebra em todos os
  // slots e topicalizado. Fazendo + objeto de opt-out/alvo já
  // estabelecido não quebra: fazendo propaganda/marketing/
  // oferta, fazendo questão/parte/favor, fazendo eu/me perder a
  // paciência decidem pelo slot de sempre.
  if (x === "fazendo") {
    let j = i + 1;
    while (["totalmente", "agora", "ja", "me", "eu", "a", "o",
      "um", "uma", "meu", "minha", "seu", "sua", "esse", "essa"]
      .includes(palavras[j] ?? "")) j++;
    const nome = palavras[j] ?? "";
    if (!nome) return true;
    return !OBJETOS_OPTOUT.has(nome)
      && !NOMES_SEM_ESCOPO.has(nome)
      && !PREENCHIMENTO_OPTOUT.has(nome)
      && !["questao", "parte", "comigo", "voce", "voces"]
        .includes(nome);
  }
  if (!/(ando|endo|indo)$/.test(x) || x.length < 5) return false;
  if (GERUNDIOS_SEM_ESCOPO.has(x)) return false;
  if (x === "voltando" && palavras[i + 1] === "a") return false;
  if (x === "vindo" && palavras[i - 1] === "bem") return false;
  if (x === "dando" && OBJETOS_OPTOUT.has(palavras[i + 1] ?? "")) {
    return false;
  }
  if (x === "saindo"
    && ["de", "da", "do", "dessa", "nessa", "desse", "nesse"]
      .includes(palavras[i + 1] ?? "")
    && ["lista", "listas", "mailing", "cadastro", "grupo", "base",
      "canal", "conversa", "chat"].includes(palavras[i + 2] ?? "")) {
    return false;
  }
  return true;
}
function temQualificadorTemporal(palavras: string[]): boolean {
  // Dia/festa/mês nomeado sem ambiguidade valem soltos ("sem
  // mensagem domingo/feriado/feriadão/dezembro"); segunda…sexta
  // soltos são ordinal e só valem com preposição/demonstrativo/
  // próxima/última ou com "-feira". Situação limitadora solta
  // (férias/viajando) e limitador temporário (temporariamente/
  // provisoriamente) idem: é recusa limitada, não sair.
  if (palavras.some((x) => ["hoje", "ontem", "anteontem", "amanha",
    "entardecer", "amanhecer", "anoitecer", "domingo",
    "domingos", "sabado", "sabados", "madrugada", "madrugadas",
    "ferias", "viajando", "temporariamente", "provisoriamente",
    "momentaneamente", ...FESTAS_TEMPORAIS, ...MESES_NOMEADOS]
    .includes(x))) {
    return true;
  }
  // Enquanto + cláusula qualquer (reauditoria 30): enquanto eu
  // não voltar/chegar/avisar/pedir, enquanto estiver trabalhando,
  // enquanto isso — é recusa enquanto aquilo, não sair. Por
  // enquanto já era limitador; a conjunção sozinha também limita.
  if (palavras.includes("enquanto")) return true;
  for (let k = 0; k < palavras.length; k++) {
    const x = palavras[k];
    const prox = palavras[k + 1] ?? "";
    // Limitador temporário (reauditoria 28): por enquanto/por
    // ora/por agora, no/neste/nesse momento, por um tempo — com
    // ou sem advérbio de definitivo, antes ou depois dele.
    if (x === "por" && ["enquanto", "ora", "agora"].includes(prox)) {
      return true;
    }
    if (x === "por" && prox === "um" && palavras[k + 2] === "tempo") {
      return true;
    }
    if (["no", "neste", "nesse", "nesta", "nessa"].includes(x)
      && prox === "momento") return true;
    // Limitador de duração (reauditoria 29, por construção):
    // por/durante + quantificador/número/artigo + unidade de
    // tempo (por uns dias/algumas semanas/dois dias/15 dias/
    // uns meses/algumas horas/uma semana, durante uns dias/
    // duas semanas/um mês) e por/durante + unidade direto (por
    // tempo limitado, por período curto) é recusa limitada —
    // com/sem advérbio, antes ou depois dele. Por favor/aqui/
    // completo e opto por não/sair não são duração (favor/aqui/
    // completo/não/sair não são unidade nem quantificador).
    if (x === "por" || x === "durante") {
      const UNIDADES = [...PERIODOS_TEMPORAIS, ...HORAS_DIA,
        "dia", "dias", "hora", "horas", "minuto", "minutos",
        "tempo", "tempos"];
      const QUANT = ["um", "uma", "uns", "umas", "dois", "duas",
        "tres", "quatro", "cinco", "seis", "sete", "oito", "nove",
        "dez", "onze", "doze", "treze", "quatorze", "quinze",
        "dezesseis", "dezessete", "dezoito", "dezenove", "vinte",
        "trinta", "quarenta", "cinquenta", "sessenta", "setenta",
        "oitenta", "noventa", "cem", "mil", "algum", "alguma",
        "alguns", "algumas", "poucos", "poucas", "varios", "varias",
        "muitos", "muitas", "tantos", "tantas", "curto", "curta",
        "breve", "pequeno", "pequena",
        // Fração (reauditoria 30): por meia hora/meio dia/meia
        // semana/meio mês, durante meia hora — mesma duração.
        "meio", "meia"];
      let j = k + 1;
      if (palavras[j] === "totalmente") j++;
      const q = palavras[j] ?? "";
      const u = palavras[j + 1] ?? "";
      if (UNIDADES.includes(q)) return true;
      if ((QUANT.includes(q) || /^\d+$/.test(q))
        && UNIDADES.includes(u)) return true;
    }
    // Quantificador indefinido + unidade solto e tempo limitado
    // (reauditoria 29): "uns dias/algumas semanas sem ligação",
    // "tempo limitado" é a mesma duração sem o por/durante.
    if (["uns", "umas", "alguns", "algumas", "poucos", "poucas",
      "varios", "varias", "meio", "meia"].includes(x)
      && [...PERIODOS_TEMPORAIS, ...HORAS_DIA, "dia", "dias",
        "hora", "horas", "minuto", "minutos", "tempo", "tempos"]
        .includes(prox)) return true;
    if (x === "tempo"
      && ["limitado", "limitada", "indeterminado", "indeterminada",
        "curto", "curta"].includes(prox)) return true;
    // Até limitador (reauditoria 29, por construção): até +
    // qualquer complemento (até eu voltar/avisar/chegar/pedir,
    // até segunda ordem, até novo aviso, até lá, até amanhã) é
    // recusa até lá, não sair. Despedida até mais/logo/breve/já
    // e até que enfim não limitam; até o fim/final sozinho
    // também não (até o fim do mês quebra pelo fim do mês).
    if (x === "ate" && prox
      && !["mais", "logo", "breve", "ja", "que"].includes(prox)
      && !(["o", "a"].includes(prox)
        && ["fim", "final"].includes(palavras[k + 2] ?? ""))) {
      return true;
    }
    // Daqui a X (reauditoria 29): daqui a pouco/uma semana/um
    // mês/dias/ano é recusa daqui a X. Daqui pra frente/diante
    // e sai/some daqui não são daqui a (sem o "a" não quebra).
    if (x === "daqui" && prox === "a" && palavras[k + 2]) return true;
    // Daqui sem "a" (reauditoria 30): daqui uns dias/um mês/uma
    // semana/poucos dias/meia hora, topicalizado ou posposto, é
    // o mesmo daqui a X. Daqui pra frente/em diante já virou
    // "totalmente" antes do veto e sai/some/tira daqui sem
    // quantificador+unidade não quebra.
    if (x === "daqui") {
      let j = k + 1;
      if (palavras[j] === "totalmente") j++;
      const UNIDADES_DAQUI = [...PERIODOS_TEMPORAIS, ...HORAS_DIA,
        "dia", "dias", "hora", "horas", "minuto", "minutos",
        "tempo", "tempos", "pouco"];
      if (UNIDADES_DAQUI.includes(palavras[j] ?? "")) return true;
      if ((["um", "uma", "uns", "umas", "algum", "alguma",
          "alguns", "algumas", "poucos", "poucas", "varios",
          "varias", "meio", "meia", "dois", "duas", "tres",
          "quatro", "cinco", "seis", "sete", "oito", "nove",
          "dez"].includes(palavras[j] ?? "")
          || /^\d+$/.test(palavras[j] ?? ""))
        && UNIDADES_DAQUI.includes(palavras[j + 1] ?? "")) {
        return true;
      }
    }
    // Antes/depois + que + cláusula (reauditoria 30): sem
    // ligação depois que eu chegar/voltar, antes que eu saia —
    // mesmo complemento topicalizado, posposto sem vírgula.
    if (["antes", "depois"].includes(x) && prox === "que") {
      return true;
    }
    // Só/somente/apenas + temporal (reauditoria 30): só agora/
    // hoje/amanhã/nessa semana/depois é limitador daquele
    // momento, em todos os slots e topicalizado. Só + objeto/
    // negação ("só não me liguem", "só isso") não é temporal.
    if (["so", "somente", "apenas", "unicamente"].includes(x)
      && (["agora", "depois", "antes", "cedo", "logo", "momento",
          "tarde", "noite", "manha", "madrugada"]
          .includes(prox)
        || temQualificadorTemporal(palavras.slice(k + 1, k + 5)))) {
      return true;
    }
    // Ao + nome qualquer (reauditoria 29): ao entardecer/
    // amanhecer/anoitecer (hora do dia) e ao gerente (terceiro)
    // quebram; ao fim/limite/celular/whatsapp/número e ao mesmo
    // tempo/ao contrário são guarda já estabelecida.
    if (x === "ao" && prox !== "mesmo") {
      let j = k + 1;
      if (palavras[j] === "totalmente") j++;
      if (["o", "a", "os", "as", "meu", "minha", "meus", "minhas",
        "seu", "sua", "seus", "suas"].includes(palavras[j] ?? "")) j++;
      const nome = palavras[j] ?? "";
      if (nome && !NOMES_SEM_ESCOPO.has(nome)
        && !PREENCHIMENTO_OPTOUT.has(nome)) return true;
    }
    if (DEMONSTRATIVOS_TEMPORAIS.includes(x)
      && [...PERIODOS_TEMPORAIS, "dia", "dias", "momento",
        ...DIAS_SEMANA, ...FESTAS_TEMPORAIS, ...MESES_NOMEADOS,
        ...HORAS_DIA].includes(prox)) return true;
    if ([...PERIODOS_TEMPORAIS, ...DIAS_SEMANA].includes(x)
      && ((prox === "que" && palavras[k + 2] === "vem")
        || ["passada", "passado", "passadas", "passados",
          "retrasada", "retrasado", "retrasadas", "retrasados",
          "anterior", "anteriores", "proxima", "proximo",
          "proximas", "proximos", "seguinte", "seguintes",
          "atual", "atuais", "corrente", "correntes", "vigente",
          "vigentes", "presente", "presentes", "letivo", "letiva"]
          .includes(prox))) return true;
    if (["de", "da", "do", "das", "dos", "na", "no", "nas", "nos",
      "em", "a", "pela", "pelo"].includes(x)
      && [...PERIODOS_TEMPORAIS, "amanha", "dia", "dias",
        "ferias", "folga", "viagem", ...DIAS_SEMANA,
        ...FESTAS_TEMPORAIS, ...MESES_NOMEADOS, ...HORAS_DIA]
        .includes(prox)) {
      return true;
    }
    // "durante a noite/tarde/semana": durante + artigo + hora/
    // período (o par artigo+hora já quebra; durante + período
    // direto também).
    if (x === "durante"
      && [...PERIODOS_TEMPORAIS, ...HORAS_DIA, "dia", "dias"]
        .includes(prox)) return true;
    if (["fim", "final", "comeco", "inicio", "meio", "virada"]
      .includes(x)
      && ["de", "da", "do"].includes(prox)
      && PERIODOS_TEMPORAIS.includes(palavras[k + 2] ?? "")) {
      return true;
    }
    // Ordinal + período/dia ("primeira semana", "segunda
    // quinzena", "primeiro dia"): é daquela semana/quinzena.
    if (ORDINAIS_TEMPORAIS.includes(x)
      && [...PERIODOS_TEMPORAIS, "dia", "dias"].includes(prox)) {
      return true;
    }
    // Recorrência ("toda noite", "todos os dias", "toda semana").
    if (["toda", "todas", "todo", "todos"].includes(x)) {
      const alvo = ["os", "as"].includes(prox)
        ? (palavras[k + 2] ?? "") : prox;
      if ([...HORAS_DIA, "dia", "dias", "semana", "semanas"]
        .includes(alvo)) return true;
    }
    if (["segunda", "terca", "quarta", "quinta", "sexta"].includes(x)
      && prox === "feira") return true;
    if (x === "ano" && prox === "novo") return true;
    if (x === "data"
      && ["comemorativa", "comemorativas"].includes(prox)) return true;
    if (x === "dia" && ["das", "dos"].includes(prox)
      && ["maes", "pais", "namorados", "criancas"]
        .includes(palavras[k + 2] ?? "")) return true;
    // Data nomeada: dia 25, dia primeiro, dia do cliente/da mãe
    // (dia do/da + nome, menos vocês/loja) e festa nomeada
    // (são joão, festa junina, black friday).
    if (x === "dia" && (/^\d+$/.test(prox) || prox === "primeiro"
      || (["do", "da"].includes(prox)
        && !["voces", "voce", "loja", "pizzaria", ""]
          .includes(palavras[k + 2] ?? "")))) return true;
    if (x === "dia" && ["util", "uteis"].includes(prox)) return true;
    if (x === "sao" && prox === "joao") return true;
    if (x === "festa" && ["junina", "juninas"].includes(prox)) {
      return true;
    }
    if (x === "black" && prox === "friday") return true;
  }
  return false;
}
// Item específico depois do objeto (reauditoria 21): "oferta da
// coca/da pizza", "promoção do combo" é recusa daquele item, não
// sair da conversa. Pizzaria/loja/vocês não são item.
// Comida/item do cardápio (reauditoria 33, por construção): a
// categoria inteira — salgado, doce, pizza e afins, bebida,
// prato, fruta/legume e adicional — nunca é alvo de opt-out nas
// famílias zero/saber/interesse ("zero coxinha de verdade pra
// sempre", "sem interesse em coxinha de verdade", "não quero
// saber de quibe/empada/enroladinho/churros/pudim/brigadeiro"
// é recusa do item, não sair da conversa), igual coca/esfirra/
// suco/açaí/sobremesa/bolo já ficavam fora. O veto é este mesmo
// conjunto em todos os caminhos (trecho, qualificador depois do
// objeto, item qualquer e topicalizado). Pizza/combo seguem a
// exceção já aprovada só no saber/interesse genérico ("não
// quero saber de pizza" encerra; "zero pizza de vez" fora —
// menor registrado sem decisão, não unificado). Rodízio não é
// comida aqui: zero/saber de rodízio já encerrava e continua.
const ITENS_ESCOPO = new Set([
  "coca", "pizza", "pizzas", "refrigerante", "refrigerantes",
  "refri", "guarana", "suco", "sucos", "borda", "bordas",
  "queijo", "queijos", "calabresa", "frango", "bacon",
  "combo", "combos", "lanche", "lanches", "hamburguer",
  "hamburgueres", "batata", "batatas", "fritas", "sobremesa",
  "sobremesas", "cerveja", "cervejas", "bebida", "bebidas",
  "esfiha", "esfihas", "esfirra", "esfirras", "pastel", "pasteis",
  "salgado", "salgados",
  "doce", "doces", "chocolate", "chocolates", "sorvete",
  "sorvetes", "acai", "vinho", "vinhos", "agua", "aguas",
  // Sabores/adicionais do mesmo slot de item ("desconto na
  // calabresa/mussarela", "oferta do catupiry").
  "mussarela", "portuguesa", "marguerita", "pepperoni", "catupiry",
  "cheddar", "presunto", "milho", "azeitona", "palmito", "atum",
  "cebola", "tomate", "oregano", "nuggets",
  // Salgado/doce do cardápio (reauditoria 33): coxinha/quibe/
  // empada/enroladinho/churros/pudim/brigadeiro e os afins da
  // mesma categoria, singular/plural e variante de grafia.
  "coxinha", "coxinhas", "quibe", "quibes", "kibe", "kibes",
  "empada", "empadas", "empadinha", "empadinhas",
  "enroladinho", "enroladinhos", "enroladinha", "enroladinhas",
  "churros", "churro", "pudim", "pudins", "brigadeiro",
  "brigadeiros", "risole", "risoles", "risolis", "croquete",
  "croquetes", "bolinha", "bolinhas", "pastelzinho",
  "pastelzinhos", "esfirrinha", "esfirrinhas", "joelho",
  "joelhos", "beijinho", "beijinhos", "cajuzinho", "cajuzinhos",
  "quindim", "quindins", "pave", "paves", "mousse", "mousses",
  "brownie", "brownies", "cookie", "cookies", "cupcake",
  "cupcakes", "donut", "donuts", "rosquinha", "rosquinhas",
  "torta", "tortas", "bolo", "bolos", "picole", "picoles",
  "gelato", "gelatos", "milkshake", "milkshakes", "vitamina",
  "vitaminas", "pacoca", "pacocas", "rapadura", "rapaduras",
  "cocada", "cocadas", "canjica", "canjicas", "curau",
  "pamonha", "pamonhas", "nutella", "acucar", "mel",
  // Prato/lanche/comida em geral do mesmo slot.
  "comida", "comidas", "almoco", "almocos", "janta", "jantas",
  "jantar", "jantares", "refeicao", "refeicoes", "prato",
  "pratos", "marmita", "marmitas", "sanduiche", "sanduiches",
  "bauru", "baurus", "beirute", "beirutes", "wrap", "wraps",
  "crepe", "crepes", "tapioca", "tapiocas", "cuscuz",
  "acaraje", "acarajes", "vatapa", "caruru", "moqueca",
  "moquecas", "feijoada", "feijoadas", "feijao", "arroz",
  "farofa", "farofas", "pirao", "angu", "polenta", "lasanha",
  "lasanhas", "macarrao", "espaguete", "nhoque", "nhoques",
  "talharim", "penne", "fusilli", "ravioli", "capelete",
  "calzone", "calzones", "focaccia", "bruschetta", "salada",
  "saladas", "sopa", "sopas", "caldo", "caldos", "canja",
  "pure", "escondidinho", "escondidinhos", "risoto", "risotos",
  "paella", "paellas", "strogonoff", "estrogonofe", "fricasse",
  "parmegiana", "milanesa", "empanado", "empanados", "sushi",
  "sashimi", "temaki", "temakis", "yakisoba", "poke", "uramaki",
  "hossomaki", "niguiri", "gyoza", "lamen", "ramen", "burrito",
  "burritos", "taco", "tacos", "nachos", "guacamole",
  "quesadilla", "quesadillas", "shawarma", "kebab", "falafel",
  "homus", "tabule", "rolinho", "rolinhos", "hotdog", "burger",
  "burguer", "pao", "paes",
  // Carne/peixe/queijo do mesmo slot.
  "carne", "carnes", "peixe", "peixes", "camarao", "camaroes",
  "lula", "lulas", "polvo", "polvos", "siri", "siris",
  "caranguejo", "caranguejos", "ostra", "ostras", "marisco",
  "mariscos", "mexilhao", "mexilhoes", "salmao", "sardinha",
  "sardinhas", "bacalhau", "tilapia", "tilapias", "picanha",
  "picanhas", "alcatra", "maminha", "contrafile", "costela",
  "costelas", "cupim", "fraldinha", "bisteca", "bistecas",
  "lombo", "lombos", "pernil", "mortadela", "salame", "salames",
  "panceta", "linguica", "linguicas", "salsicha", "salsichas",
  "paio", "charque", "galinha", "galinhas", "peru", "pato",
  "patos", "cordeiro", "cabrito", "porco", "porcos", "leitao",
  "provolone", "parmesao", "gorgonzola", "requeijao", "ricota",
  "coalho", "brie", "gouda", "emmental",
  // Fruta/legume/tempero do mesmo slot.
  "morango", "morangos", "banana", "bananas", "maca", "macas",
  "pera", "peras", "uva", "uvas", "laranja", "laranjas",
  "limao", "limoes", "abacaxi", "abacaxis", "manga", "mangas",
  "mamao", "mamoes", "melancia", "melancias", "melao", "meloes",
  "kiwi", "kiwis", "pessego", "pessegos", "ameixa", "ameixas",
  "cereja", "cerejas", "framboesa", "framboesas", "amora",
  "amoras", "mirtilo", "mirtilos", "maracuja", "maracujas",
  "goiaba", "goiabas", "caju", "cajus", "coco", "cocos",
  "abacate", "abacates", "alho", "pimenta", "pimentas",
  "pimentao", "pimentoes", "cenoura", "cenouras", "mandioca",
  "aipim", "macaxeira", "inhame", "abobora", "aboboras",
  "abobrinha", "abobrinhas", "berinjela", "berinjelas",
  "pepino", "pepinos", "alface", "rucula", "couve", "espinafre",
  "brocolis", "ervilha", "ervilhas", "vagem", "vagens",
  "quiabo", "quiabos", "jilo", "maxixe", "chuchu", "beterraba",
  "beterrabas", "rabanete", "nabo", "salsa", "cebolinha",
  "coentro", "manjericao", "alecrim", "hortela", "gengibre",
  "maionese", "mostarda", "ketchup", "barbecue",
  // Bebida do mesmo slot.
  "pepsi", "fanta", "sprite", "tubaina", "caipirinha",
  "caipirinhas", "caipiroska", "gin", "whisky", "uisque",
  "vodka", "vodca", "tequila", "rum", "cachaca", "pinga",
  "energetico", "energeticos", "cafe", "cafes", "cappuccino",
  "expresso", "espresso", "cha", "chas", "leite", "iogurte",
  "iogurtes", "coalhada", "kefir", "kombucha", "isotonico",
  // Afins do mesmo cardápio (sonda de construção da
  // reauditoria 33): lanche/doce/prato/bebida comuns que
  // ainda encerravam como item qualquer.
  "sonho", "sonhos", "misto", "mistos", "cachorro", "cachorros",
  "waffle", "waffles", "panqueca", "panquecas", "omelete",
  "omeletes", "bolinho", "bolinhos", "croissant", "croissants",
  "brioche", "brioches", "quiche", "quiches", "fondue",
  "fondues", "tiramisu", "cheesecake", "macaron", "macarons",
  "sundae", "ceviche", "ceviches", "empanada", "empanadas",
  "arepa", "arepas", "charuto", "charutos", "mojito", "mojitos",
  "margarita", "margaritas", "chopp", "chopps", "chope",
  "geladinho", "geladinhos", "sacole", "sacoles", "espetinho",
  "espetinhos", "espeto", "espetos", "churrasco", "churrascos",
  "chipa", "chipas", "tamal", "tamales", "baiao", "galinhada",
  "mocoto", "rabada", "buchada", "sarapatel", "panelada",
  "xinxim", "abara", "udon", "soba", "tempura", "karaage",
  "tonkatsu", "curry", "samosa", "naan", "matcha", "refresco",
  "refrescos", "limonada", "laranjada", "tamarindo", "umbu",
  "seriguela", "pitanga", "jabuticaba", "acerola", "caja",
  "graviola", "pinha", "jenipapo", "bacuri", "cupuacu",
  "pupunha", "tucuma", "buriti", "pequi", "baru", "mangaba",
  "murici", "taioba", "bertalha", "vinagreira",
]);
/**
 * Qualificador de escopo depois do objeto (reauditorias 20/21):
 * temporal (hoje/ontem/amanhã/essa semana/esse mês/semana que
 * vem) em qualquer ponto do resto, motoboy/entregador depois, ou
 * "de/do/da + terceiro/pedido/entrega/item" colado no objeto
 * ("oferta hoje", "mensagem de ontem", "desconto do motoboy",
 * "mensagem do pedido anterior", "oferta da coca/da pizza") é
 * recusa daquele dia/daquele terceiro/daquele pedido/daquele
 * item, não sair da conversa — em TODOS os verbos que passam pelo
 * objeto (dispenso/recuso/sem/chega de/mandem/receber/não quero/
 * aceito/evitem/proibido/voltar/cessem...), não só no "não quero"
 * direto. Com querer pedir junto, o pedir positivo vence, como
 * sempre.
 */
function qualificadorEscopoDepois(palavras: string[], i: number): boolean {
  const resto = palavras.slice(i + 1);
  // Resto inteiro pela mesma construção do trecho (reauditoria
  // 29): duração/até/daqui a/ao, período demonstrativo, terceiro
  // pro/pra/para e gerúndio de situação depois do objeto quebram
  // igual em qualquer slot que passa pelo objeto.
  if (temQualificadorEscopoTrecho(resto)) return true;
  if (temQualificadorTemporal(resto)) return true;
  if (resto.some((x) => ["motoboy", "entregador"].includes(x))) return true;
  if (resto.some((x, k) => ["pedido", "entrega", "compra"].includes(x)
    && ["anterior", "anteriores", "passado", "passada",
      "retrasado", "retrasada"].includes(resto[k + 1] ?? ""))) {
    return true;
  }
  if (resto.some((x, k) => ["ultimo", "ultima"].includes(x)
    && ["pedido", "entrega", "compra"].includes(resto[k + 1] ?? ""))) {
    return true;
  }
  if (["de", "do", "da", "dos", "das"].includes(palavras[i + 1] ?? "")
    && (["motoboy", "entregador", "atendente", "ele", "ela", "eles",
      "elas", "cliente", "clientes", "irmao", "irma", "marido",
      "esposa", "vizinho", "vizinha", "filho", "filha", "mae", "pai",
      "amigo", "amiga", "pedido", "entrega", "hoje", "ontem", "amanha"]
      .includes(palavras[i + 2] ?? "")
      || ITENS_ESCOPO.has(palavras[i + 2] ?? ""))) return true;
  if (ITENS_ESCOPO.has(palavras[i + 1] ?? "")) return true;
  if (["dele", "dela", "deles", "delas"].includes(palavras[i + 1] ?? "")) {
    return true;
  }
  return false;
}
/**
 * Qualificador de escopo em QUALQUER ponto do trecho quebra o
 * opt-out do trecho inteiro (reauditorias 26/27, por construção):
 * temporal (hoje/ontem/amanhã/essa/nessa/nesta semana, esse/
 * nesse/neste mês/ano, semana/mês/ano passado/retrasado, dia da
 * semana, feriado, véspera...), item (na coca/da pizza/do
 * combo...), motoboy/entregador, anterior/passado/retrasado
 * (pedido anterior), último/última pedido/entrega/compra,
 * terceiro (pro/com/do motoboy/atendente/ele...), do/da
 * pedido/entrega/compra e lista de compras/pedido — com ou sem
 * advérbio de definitivo
 * (de vez/pra sempre/totalmente), antes ou depois dele, em
 * TODOS os slots. Antes a quebra só valia colada no objeto
 * (qualificadorEscopoDepois) ou no resto limpo de algumas
 * famílias, e vazava onde o resto aceitava preenchimento:
 * "zero desconto de vez na coca", "não me enviem mensagem na
 * coca de vez", "parem de me ligar de vez essa semana", "me
 * removam de vez da lista essa semana", "parem de me telefonar
 * pra sempre hoje/pro motoboy" viravam despedida sem link.
 * Outro trecho separado por vírgula decide sozinho ("não me
 * liguem de vez, hoje não" continua opt-out no 1º trecho) e
 * querer pedir positivo no mesmo texto continua vencendo
 * (ehDesistencia). Pizza genérica depois de saber/interesse
 * ("não quero mais saber de pizza", "sem interesse em pizza")
 * NÃO é qualificador: é o complemento genérico já aprovado —
 * "oferta da pizza"/"desconto na pizza" continua quebrando.
 * Idem saber/interesse de/em pedido. A certeza aprovada fora
 * do opt-out ("hoje não vou pedir", lista da área 2) não passa
 * por aqui e segue valendo.
 */
function temQualificadorEscopoTrecho(palavras: string[]): boolean {
  if (temQualificadorTemporal(palavras)) return true;
  // Só + alvo é escopo em qualquer posição (reauditoria 35,
  // menor): só pra mim/nós/gente/ninguém, só comigo/conosco/
  // com a gente, só a gente e só pra/com terceiro quebram o
  // trecho inteiro, topicalizado ou não e em todos os verbos
  // — "só pra nós não liguem de vez" fora igual "não chamem
  // só pra nós de vez" e "não mandem só pra mim de vez" já
  // ficavam. Só + negação/objeto não é escopo: "só não me
  // liguem mais" e "só isso" continuam decidindo pelo slot.
  for (let i = 0; i < palavras.length; i++) {
    if (!["so", "somente", "apenas", "unicamente"]
      .includes(palavras[i])) continue;
    const prox = palavras[i + 1] ?? "";
    const prox2 = palavras[i + 2] ?? "";
    if (["mim", "comigo"].includes(prox)) return true;
    if (prox === "a" && prox2 === "gente") return true;
    if (["pra", "para", "com"].includes(prox)
      && ["mim", "comigo", "gerente", "motoboy", "entregador",
        "atendente", "ele", "ela", "eles", "elas", "cliente",
        "clientes", "irmao", "irma", "marido", "esposa",
        "vizinho", "vizinha", "filho", "filha", "mae", "pai",
        "amigo", "amiga", "chefe", "namorado", "namorada"]
        .includes(prox2)) return true;
  }
  // Contexto saber/interesse + preposição + nome (reauditoria
  // 30): saber de/em/na/no/da/do X, interesse em X e interesse
  // zero/nenhum em X — o nome é complemento genérico/item
  // qualquer, não qualificador de escopo por si.
  const contextoSaberInteresse = (idxNome: number): boolean =>
    ["de", "em", "na", "no", "nas", "nos", "da", "do", "das",
      "dos"].includes(palavras[idxNome - 1] ?? "")
    && (["saber", "interesse"].includes(palavras[idxNome - 2] ?? "")
      || (palavras[idxNome - 3] === "interesse"
        && ["zero", "nenhum", "nenhuma"]
          .includes(palavras[idxNome - 2] ?? "")));
  for (let i = 0; i < palavras.length; i++) {
    const x = palavras[i];
    if (["motoboy", "motoboys", "entregador", "entregadores",
      "anterior", "anteriores", "passado", "passada", "passados",
      "passadas", "retrasado", "retrasada", "retrasados",
      "retrasadas", "dele", "dela", "deles", "delas"].includes(x)) {
      return true;
    }
    // Último/última + pedido/entrega/compra (reauditoria 27):
    // "dispenso propaganda de vez do último pedido", "zero cupom
    // pra sempre da última entrega", "oferta da última compra" é
    // daquele pedido/entrega/compra, não sair da conversa. Última
    // vez não entra (vez não é cauda): aviso claro continua.
    if (["ultimo", "ultima", "ultimos", "ultimas"].includes(x)
      && ["pedido", "pedidos", "entrega", "entregas", "compra",
        "compras", "encomenda", "encomendas"]
        .includes(palavras[i + 1] ?? "")) {
      return true;
    }
    // Penúltimo/antepenúltimo + pedido/entrega/compra (reauditoria
    // 28): mesmo slot do último — "mensagem do penúltimo pedido",
    // "lista da penúltima entrega" é daquele pedido/entrega.
    if (["penultimo", "penultima", "penultimos", "penultimas",
      "antepenultimo", "antepenultima", "antepenultimos",
      "antepenultimas"].includes(x)
      && ["pedido", "pedidos", "entrega", "entregas", "compra",
        "compras", "encomenda", "encomendas", "pizza", "pizzas",
        "lanche", "lanches"].includes(palavras[i + 1] ?? "")) {
      return true;
    }
    if (ITENS_ESCOPO.has(x)) {
      // Saber/interesse de/em pizza/combo (reauditoria 30) é o
      // complemento genérico/promocional que encerra, como saber
      // de oferta; saber/interesse de item de comida (coca/
      // esfirra/suco) continua escopo do item.
      const genericoPizza = ["pizza", "pizzas", "combo", "combos"]
        .includes(x) && contextoSaberInteresse(i);
      if (!genericoPizza) return true;
    }
    // "do/da/na/no pedido/entrega/compra" qualifica o objeto/
    // alvo/lista ("mensagem de vez do pedido", "removam da lista
    // do pedido", "oferta da compra"); saber/interesse de/em
    // pedido/compra é genérico, como pizza acima.
    if (["pedido", "pedidos", "entrega", "entregas", "compra",
      "compras", "encomenda", "encomendas"].includes(x)
      && ["de", "do", "da", "dos", "das", "na", "no", "nas", "nos",
        "em"].includes(palavras[i - 1] ?? "")) {
      const genericoPedido = (x.startsWith("pedido")
        || x.startsWith("compra")) && contextoSaberInteresse(i);
      if (!genericoPedido) return true;
    }
    // Lista/mailing/participação de compras/pedido/entrega/preço
    // é escopo em qualquer slot, com o advérbio no meio também
    // ("removam de vez da lista de compras").
    if (["lista", "listas", "mailing", "participacao"].includes(x)) {
      let j = i + 1;
      if (palavras[j] === "totalmente") j++;
      if (["de", "da", "do", "das", "dos"].includes(palavras[j] ?? "")
        && ["compras", "compra", "pedido", "pedidos", "entrega",
          "entregas", "preco", "precos"].includes(palavras[j + 1] ?? "")) {
        return true;
      }
    }
    // Terceiro depois de preposição ("pro/pra/para/com/de/do/da
    // + o/a/meu/minha/seu/sua + motoboy/atendente/ele/cliente/
    // irmão/marido/vizinho/filho/mãe/pai/amigo..."): é recado
    // sobre o terceiro, não opt-out de quem fala. "Com vocês/
    // pra mim" continua sendo o sinal de sempre.
    if (["pro", "pra", "para", "com", "de", "do", "da", "dos",
      "das"].includes(x)) {
      let j = i + 1;
      if (palavras[j] === "totalmente") j++;
      if (["o", "a", "os", "as", "meu", "minha", "seu", "sua",
        "esse", "essa"].includes(palavras[j] ?? "")) j++;
      if (["motoboy", "entregador", "atendente", "ele", "ela",
        "eles", "elas", "cliente", "clientes", "irmao", "irma",
        "marido", "esposa", "vizinho", "vizinha", "filho", "filha",
        "mae", "pai", "amigo", "amiga"].includes(palavras[j] ?? "")) {
        return true;
      }
    }
  }
  // Item/situação qualquer depois de preposição (reauditoria 28,
  // por construção, sem lista fechada de itens): "sem desconto
  // na maionese", "oferta de morango", "cupom no trabalho",
  // "mensagem de férias/no feriadão" é recusa daquele item/
  // daquela situação, não sair da conversa — em qualquer slot,
  // com/sem advérbio. Em/no/na/nos/nas e de/do/da/dos/das +
  // substantivo que não é alvo/canal/sinal já estabelecido
  // (lista/mailing/cadastro/grupo/base/canal/sistema,
  // whatsapp/zap/celular/telefone, loja/pizzaria, vocês/mim,
  // objeto de opt-out, "em paz", verbo no infinitivo) é
  // qualificador ("oferta de morango", "parem de me ligar de
  // morango"; "propaganda de vocês" não: vocês é o sinal).
  // Saber/interesse de/em pizza/pedido/compra/desconto/cupom
  // continua genérico aprovado, e negação forte ("mensagem de
  // jeito nenhum") não é item.
  const genericoSaberInteresse = contextoSaberInteresse;
  // Gerúndio de situação em qualquer ponto do trecho
  // (reauditoria 29): dormindo/trabalhando/estudando/
  // descansando/cozinhando/comendo quebra em todos os slots,
  // com/sem advérbio e antes ou depois dele; gerúndio do
  // próprio opt-out (insistindo/ligando/aceitando...) não.
  for (let i = 0; i < palavras.length; i++) {
    if (ehGerundioSituacao(palavras, i)) return true;
  }
  for (let i = 0; i < palavras.length; i++) {
    const x = palavras[i];
    if (["em", "no", "na", "nos", "nas"].includes(x)
      // "entre nós" é pronome (nós normaliza p/ nos), não escopo.
      && !(["nos", "nas"].includes(x)
        && palavras[i - 1] === "entre")) {
      let j = i + 1;
      if (["meu", "minha", "meus", "minhas", "o", "a", "os", "as",
        "esse", "essa", "este", "esta", "um", "uma"]
        .includes(palavras[j] ?? "")) j++;
      const nome = palavras[j] ?? "";
      if (nome && !NOMES_SEM_ESCOPO.has(nome)
        && !PREENCHIMENTO_OPTOUT.has(nome)
        && !genericoSaberInteresse(j)) return true;
    }
    if (["de", "do", "da", "dos", "das"].includes(x)) {
      let j = i + 1;
      if (["meu", "minha", "meus", "minhas", "o", "a", "os", "as",
        "esse", "essa", "este", "esta", "um", "uma"]
        .includes(palavras[j] ?? "")) j++;
      const nome = palavras[j] ?? "";
      if (nome && !NOMES_SEM_ESCOPO.has(nome)
        && !PREENCHIMENTO_OPTOUT.has(nome)
        && !genericoSaberInteresse(j)) return true;
    }
    // Período demonstrativo qualquer (reauditoria 29, por
    // construção, sem lista fechada de períodos): nesse/nessa/
    // neste/nesta/desse/dessa/esse/essa + substantivo que não é
    // alvo/canal/sinal/objeto já estabelecido (nessa lista/
    // conversa, nesse mailing/whatsapp, dessa loja, desse
    // jeito/caso, essa insistência/mensagem) é recusa daquele
    // período — nesse verão/inverno/primavera/outono/ciclo/
    // etapa/estação/quadrimestre/semestre, em qualquer slot,
    // com/sem advérbio. Última vez não quebra (vez é guarda).
    if (["nesse", "nessa", "nesses", "nessas", "neste", "nesta",
      "nestes", "nestas", "desse", "dessa", "desses", "dessas",
      "deste", "desta", "destes", "destas", "esse", "essa",
      "esses", "essas", "este", "esta", "estes", "estas",
      "naquele", "naquela", "naqueles", "naquelas", "daquele",
      "daquela", "daqueles", "daquelas", "aquele", "aquela",
      "aqueles", "aquelas"].includes(x)) {
      let j = i + 1;
      if (palavras[j] === "totalmente") j++;
      if (["mesmo", "mesma"].includes(palavras[j] ?? "")) j++;
      const nome = palavras[j] ?? "";
      // "Está perdendo/esgotada/cansada" é verbo estar +
      // gerúndio/particípio, não demonstrativo + período;
      // "esta etapa/semana" continua quebrando.
      const verboEstar = ["este", "esta", "estes", "estas"]
        .includes(x)
        && /(ando|endo|indo|ado|ada|ados|adas|ido|ida|idos|idas)$/
          .test(nome);
      if (nome && !verboEstar && !NOMES_SEM_ESCOPO.has(nome)
        && !PREENCHIMENTO_OPTOUT.has(nome)) return true;
    }
    // Terceiro qualquer depois de pro/pra/para (reauditoria 29,
    // por construção, sem lista fechada de papéis): pro gerente/
    // chefe/síndico, pra namorada/babá/secretária/professor/
    // diarista/mulher é recado sobre o terceiro, não opt-out de
    // quem fala. Sinal/canal/objeto já estabelecido não quebra:
    // pra mim/gente/vocês/ninguém, pro meu celular/whatsapp,
    // pra minha conta, pra essa mensagem, para o envio, para
    // de/com (para verbo), pra mandar/receber/pedir (infinitivo
    // de contato/pedido), pro espaço, daqui pra frente.
    if (["pro", "pra", "para"].includes(x)) {
      let j = i + 1;
      if (palavras[j] === "totalmente") j++;
      if (["meu", "minha", "meus", "minhas", "seu", "sua", "seus",
        "suas", "o", "a", "os", "as", "esse", "essa", "esses",
        "essas", "este", "esta", "um", "uma", "mesmo", "mesma",
        "nosso", "nossa"].includes(palavras[j] ?? "")) j++;
      const nome = palavras[j] ?? "";
      if (nome && !NOMES_SEM_ESCOPO.has(nome)
        && !PREENCHIMENTO_OPTOUT.has(nome)) return true;
    }
    // Terceiro com crase à/ao qualquer (reauditoria 30): "à"
    // normaliza p/ "a" (sem acento), então a + nome qualquer é
    // o mesmo terceiro de pro/pra/para/ao — à gerente/namorada/
    // secretária/babá, ao gerente/chefe, em todos os slots e
    // topicalizado. Artigo + objeto/alvo/sinal já estabelecido
    // não quebra: a propaganda/oferta/conversa/conta/lista,
    // a última vez, a nossa conversa, a sua propaganda, a
    // paciência, a partir de agora, a gente, voltar a mandar
    // decidem pelo slot de sempre.
    if (x === "a") {
      let j = i + 1;
      if (palavras[j] === "totalmente") j++;
      if (["meu", "minha", "meus", "minhas", "seu", "sua", "seus",
        "suas", "nosso", "nossa", "nossos", "nossas", "esse",
        "essa", "esses", "essas", "este", "esta", "estes",
        "estas", "aquele", "aquela", "mesmo", "mesma", "ultima",
        "ultimo", "ultimas", "ultimos", "proxima", "proximo",
        "primeira", "primeiro", "segunda", "segundo", "terceira",
        "terceiro", "minima", "minimo"].includes(palavras[j] ?? "")) {
        j++;
      }
      const nome = palavras[j] ?? "";
      if (nome && !NOMES_SEM_ESCOPO.has(nome)
        && !PREENCHIMENTO_OPTOUT.has(nome)
        && !["questao", "parte", "partir", "comigo", "vontade"]
          .includes(nome)) return true;
    }
  }
  return false;
}
/** Objeto de opt-out na posição i, sem qualificador de escopo depois. */
function objetoOptOutEm(palavras: string[], i: number): boolean {
  if (!OBJETOS_OPTOUT.has(palavras[i])) return false;
  if (qualificadorEscopoDepois(palavras, i)) return false;
  const depois = palavras[i + 1];
  // "cardápio velho/antigo", "mensagem de voz/áudio", "coisas/mensagem
  // errada(s)": quer o novo/outro canal ou reclama do item errado, não
  // sair da conversa.
  if (["velho", "velha", "antigo", "antiga",
    "errada", "erradas", "errado", "errados",
    // "conversa/mensagem anterior": escopo do que já passou, não sair.
    "anterior", "anteriores", "passada", "passado"].includes(depois ?? "")) return false;
  if (depois === "de" && ["voz", "audio", "audios"].includes(palavras[i + 2] ?? "")) return false;
  // "encheção de coca/item": escopo do item; "encheção de mensagens"
  // e "encheção de saco" (reauditoria 16) são o objeto de contato.
  if (["enchecao", "enchecoes"].includes(palavras[i]) && depois === "de"
    && !OBJETOS_OPTOUT.has(palavras[i + 2] ?? "")
    && palavras[i + 2] !== "saco") return false;
  // Objeto p/ terceiro: "para de mandar aviso pro motoboy" é recado
  // sobre o entregador, não opt-out de quem fala. "pra mim" continua.
  if (["pro", "pra", "para"].includes(depois ?? "")) {
    let t = i + 2;
    if (["o", "a", "os", "as", "meu", "minha", "seu", "sua"].includes(palavras[t] ?? "")) t++;
    if (["motoboy", "entregador", "ele", "ela", "eles", "elas",
      "atendente", "cliente", "clientes", "irmao", "irma", "marido",
      "esposa", "vizinho", "vizinha", "filho", "filha", "mae", "pai",
      "amigo", "amiga"].includes(palavras[t] ?? "")) return false;
  }
  return true;
}
/**
 * Primeiro objeto de opt-out numa janela, pulando só
 * preenchimento e a cadeia ficar/estar + fazer/fazendo
 * (reauditoria 35): fazer/fazendo + objeto é o mesmo slot em
 * todas as cabeças — não façam ficar fazendo propaganda,
 * parem de fazer fazendo propaganda e não mandem fazer
 * propaganda acham o objeto igual não façam/fiquem fazendo
 * propaganda. Item depois da cadeia continua quebrando
 * (fazer comida/coca não tem objeto de opt-out).
 */
function achaObjetoOptOut(palavras: string[], inicio: number, janela = 6): number {
  for (let i = inicio; i < Math.min(palavras.length, inicio + janela); i++) {
    if (objetoOptOutEm(palavras, i)) return i;
    if (!PREENCHIMENTO_OPTOUT.has(palavras[i])
      && !["estar", "estando", "fazer", "fazendo", "faca",
        "facam", "faz", "fazem"].includes(palavras[i])) {
      return -1; // item/conteúdo quebra
    }
  }
  return -1;
}
// Oferecer (reauditoria 18), mesmo slot de mandar: oferecer negado/
// para de oferecer + genérico (nada/coisa/oferta/promoção/desconto/
// cupom/novidade/mensagem/propaganda) é opt-out; item específico
// depois ("oferecer coca/pizza", "ofereçam coca hoje") quebra e
// querer pedir junto continua vencendo. Sem objeto, só com "me"
// antes ("parem de me oferecer", "não me ofereçam mais").
const VERBOS_OFERECER = new Set([
  "oferecer", "oferece", "oferecem", "ofereca", "oferecam",
  "oferecendo", "oferecerem", "oferecessem",
  // Mostrar/vender/empurrar (reauditoria 19), mesmo slot genérico:
  // "não me mostrem mais oferta", "não me vendam mais nada",
  // "parem de me empurrar oferta", "parem de tentar me vender
  // coisa". Item específico/hoje depois quebra no helper
  // ("vender pizza", "mostrem coca hoje"); sem objeto só com "me"
  // ("parem de me vender"). Apresentar/propor seguem fora.
  "mostrar", "mostra", "mostre", "mostrem", "mostrando", "mostram",
  "vender", "vende", "venda", "vendam", "vendendo", "vendem",
  "venderem",
  "empurrar", "empurra", "empurre", "empurrem", "empurrando",
  "empurram",
  // Ofertar (reauditoria 20), verbo da própria oferta, mesmo slot
  // genérico: "não me ofertem mais nada", "parem de me ofertar
  // promoção", "não me oferta mais nada" ("oferta" aqui é o verbo;
  // como objeto continua no slot de objeto e o resto decide).
  // Item/hoje depois quebra no helper.
  "ofertar", "oferta", "oferte", "ofertem", "ofertando", "ofertam",
  "ofertarem", "ofertassem",
]);
const GENERICOS_OFERECER = new Set([
  "nada", "coisa", "coisas", "oferta", "ofertas", "promocao",
  "promocoes", "desconto", "descontos", "cupom", "cupons",
  "novidade", "novidades", "mensagem", "mensagens", "propaganda",
  "propagandas", "spam", "publicidade", "divulgacao", "anuncio",
  "anuncios",
]);
// Canal estabelecido não é conteúdo de terceiro em nenhum slot
// sem objeto (reauditoria 35, menor): enviar/oferecer pra mim no
// whatsapp/zap/instagram/telegram/celular/telefone encerra igual
// chamar/ligar pra mim no mesmo canal; terceiro/item/hoje no
// resto continua quebrando.
const CANAIS_OPTOUT = new Set(["whatsapp", "celular", "telefone",
  "zap", "instagram", "insta", "telegram"]);
function oferecerOptOutEm(
  palavras: string[], idxVerbo: number, temMe: boolean,
  semObjetoOk = false,
): boolean {
  let k = idxVerbo + 1;
  // Quantificador é preenchimento antes do genérico (reauditoria
  // 21): "ofertar qualquer coisa/promoção", "oferecer qualquer
  // coisa". Item depois do quantificador quebra ("ofertar
  // qualquer coca" não tem genérico e o resto não é limpo).
  while (["mais", "nenhum", "nenhuma", "qualquer", "quaisquer",
    "toda", "todas", "todo", "todos", "um", "uma",
    // "não me ofertem de vez nada" (reauditoria 25): o advérbio
    // definitivo normalizado é preenchimento no caminho também.
    "totalmente"].includes(palavras[k] ?? "")) k++;
  if (GENERICOS_OFERECER.has(palavras[k] ?? "")
    && objetoOptOutEm(palavras, k)) {
    return palavras.slice(k + 1).every((x) =>
      PREENCHIMENTO_OPTOUT.has(x) || OBJETOS_OPTOUT.has(x)
      || CANAIS_OPTOUT.has(x)
      || NEGACOES_QUER_PEDIR.has(x) || x === "comigo");
  }
  // "chega/para de ofertar (oferecer)" sem objeto (reauditoria 20):
  // ofertar/oferecer já dizem o objeto; mostrar/vender/empurrar sem
  // objeto continuam exigindo o "me" — ou o "pra mim/comigo"
  // (reauditoria 21: "parem de tentar vender pra mim", "não vendam
  // pra mim"). Item/hoje/amanhã no resto quebra.
  const verboOferta = ["ofertar", "oferta", "oferte", "ofertem",
    "ofertando", "ofertam", "ofertarem", "ofertassem",
    "oferecer", "oferece", "oferecem", "ofereca", "oferecam",
    "oferecendo", "oferecerem", "oferecessem"]
    .includes(palavras[idxVerbo]);
  const restoSemObjeto = palavras.slice(idxVerbo + 1);
  return (temMe || (semObjetoOk && verboOferta)
      || restoSemObjeto.some((x) => ["mim", "comigo"].includes(x)))
    && restoSemObjeto.every((x) =>
      PREENCHIMENTO_OPTOUT.has(x) || NEGACOES_QUER_PEDIR.has(x)
      || CANAIS_OPTOUT.has(x) || x === "comigo");
}
const GENERICOS_OPTOUT = new Set([
  "pizza", "cardapio", "menu", "isso", "disso", "nisso", "aqui",
  "voces", "voce", "conversa", "promocao", "propaganda", "mensagem",
  "mensagens", "pedido", "pedir", "comprar", "contato", "spam", "nada",
  "grupo", "lista", "mailing", "coisa", "coisas",
  "oferta", "ofertas", "novidade", "novidades", "divulgacao",
  "publicidade", "ligacao", "ligacoes", "chamada", "chamadas",
  // Anúncio/msg são a mesma comunicação de propaganda/mensagem
  // (reauditoria 35): saber/interesse de anúncio encerra igual
  // saber de propaganda e zero anúncio de vez já encerrava.
  "anuncio", "msg", "msgs",
  "notificacao", "aviso", "lembrete", "cupom", "sms", "email", "mail",
  "desconto", "papo", "assunto",
  "recado", "alerta", "comunicado", "campanha", "conteudo", "disparo",
  "texto", "catalogo", "atualizacao", "convite", "marketing",
  "informacao", "informacoes", "panfleto", "folheto", "folder",
  "lixo", "besteira", "sorteio", "pesquisa", "perseguicao", "pressao",
  "bilhete", "circular", "postagem", "publicacao", "story", "stories",
  "abordagem", "insistencia", "post", "posts", "comercial",
  "comerciais", "enchecao",
]);
/**
 * Item genérico RECONHECIDO de opt-out (reauditorias 30/31;
 * lógica INVERTIDA na reauditoria 34, por construção): o mesmo
 * substantivo vale no saber/interesse ("não quero saber de
 * brinde/voucher/clube/rifa", "sem interesse em cashback") e no
 * zero + advérbio definitivo ("zero brinde permanentemente",
 * "zero voucher definitivamente") — é o mesmo genérico de
 * oferta/cupom/desconto. Antes qualquer substantivo fora das
 * listas de veto encerrava, e comida fora da lista (canelone/
 * goiabada/empadão/broa/cuca/dadinho/rondelli/champanhe e
 * qualquer outra) virava despedida falsa. Agora o padrão é
 * NÃO encerrar: só encerra objeto reconhecido como item
 * genérico/promo/comunicação (categorias abaixo, singular/
 * plural por construção) ou forma já aprovada nos outros
 * slots. Comida/desconhecido/terceiro (motoboy/gerente),
 * menor sem decisão (figurinha/áudio/vídeo/cobrança/venda/
 * login), alvo/canal já estabelecido (lista/cadastro/whatsapp),
 * entrega/encomenda, temporal, pronome, número, gerúndio e
 * infinitivo (alugar/trabalhar) continuam fora/escopo — os
 * vetos antigos seguem por cima da lista reconhecida.
 * Pedido/compra são o genérico já estabelecido no
 * saber/interesse e valem igual no zero; rodízio idem (saber de
 * rodízio já encerrava, zero rodízio de vez também). Pizza/
 * combo são item de comida no zero (zero pizza/combo de vez
 * continua fora; o genérico de pizza/combo é só do saber, no
 * complementoEhOptOut, e não entra nesta lista).
 */
const TERCEIROS_ITEM_QUALQUER = ["motoboy", "motoboys", "entregador",
  "entregadores", "entregadora", "atendente", "gerente",
  "chefe", "sindico", "namorado", "namorada", "baba",
  "secretaria", "secretario", "diarista", "professor",
  "professora", "mulher", "homem", "irmao", "irma",
  "marido", "esposa", "vizinho", "vizinha", "filho",
  "filha", "mae", "pai", "amigo", "amiga", "cliente",
  "clientes", "ele", "ela", "eles", "elas", "pessoa",
  "dono", "dona", "funcionario", "funcionaria", "vendedor",
  "vendedora", "garcom", "cozinheiro", "cozinheira",
  "porteiro", "zelador", "motorista", "tecnico", "suporte",
  "equipe", "gente", "ninguem"];
const MENORES_ITEM_QUALQUER = ["figurinha", "figurinhas", "audio",
  "audios", "video", "videos", "cobranca", "cobrancas",
  "venda", "vendas", "aluguel", "troco", "cartao",
  "alergia", "comida", "comidas", "almoco", "janta",
  "jantar", "bolo", "bolos", "refeicao", "prato", "marmita",
  "entrega", "entregas", "encomenda", "encomendas",
  "hoje", "ontem", "amanha", "anteontem",
  ...PERIODOS_TEMPORAIS, ...HORAS_DIA, ...DIAS_SEMANA,
  ...FESTAS_TEMPORAIS, ...MESES_NOMEADOS];
// Categorias reconhecidas do item genérico (reauditoria 34):
// promo/benefício, comunicação/divulgação e mercadoria de
// brinde, no singular — o plural é derivado por construção em
// nomeItemQualquerOptOut (brindes/bonés/promoções etc.).
// Objeto de opt-out/comunicação já estabelecido (mensagem/
// oferta/cupom/propaganda...) também está aqui, mas os vetos
// abaixo (NOMES_SEM_ESCOPO inclui OBJETOS_OPTOUT) mantêm o
// comportamento antigo dele: quem encerra é o slot do objeto/
// genérico, não este. Comida não está em categoria nenhuma:
// desconhecido não encerra.
const ITENS_GENERICOS_RECONHECIDOS = new Set([
  // Promo/benefício já aprovado + sinônimos da mesma categoria.
  "brinde", "mimo", "voucher", "vale", "cashback", "clube",
  "rifa", "amostra", "selo", "ponto", "bonus", "premio",
  "presente", "lembrancinha", "souvenir", "recompensa",
  "vantagem", "beneficio", "credito", "fidelidade", "rodizio",
  "pedido", "compra", "kit", "ingresso", "frete", "vip",
  "evento", "live", "transmissao",
  // Comunicação/divulgação da mesma categoria do objeto.
  "oferta", "promocao", "desconto", "novidade", "divulgacao",
  "publicidade", "propaganda", "spam", "mensagem", "anuncio",
  // Abreviatura é a mesma comunicação (reauditoria 36, menor):
  // saber/interesse de msgs encerra igual saber de msg/mensagens
  // e zero msgs de vez — o plural da abreviatura não derivava
  // porque msg não estava no reconhecido.
  "msg", "msgs",
  "notificacao", "aviso", "lembrete", "campanha", "marketing",
  "convite", "bilhete", "panfleto", "folheto", "folder",
  "flyer", "banner", "poster", "cartaz", "encarte", "outdoor",
  "newsletter", "broadcast", "push", "comercial", "post",
  "story", "publicacao", "postagem", "circular", "texto",
  "recado", "alerta", "comunicado", "conteudo", "disparo",
  "catalogo", "atualizacao", "informacao", "pesquisa",
  "abordagem", "insistencia", "perseguicao", "pressao",
  "enchecao", "mailing", "ligacao", "chamada", "conversa",
  "papo", "assunto", "contato", "cardapio", "menu", "cupom",
  "sorteio", "besteira", "lixo", "coisa", "nada",
  // Mercadoria de brinde (guarda da reauditoria 33: chaveiro/
  // boné/imã/adesivo/copo encerrando) + afins da categoria.
  "chaveiro", "adesivo", "bone", "ima", "copo", "caneca",
  "camiseta", "camisa", "garrafa", "squeeze", "sacola",
  "ecobag", "calendario", "agenda", "caneta", "lapis",
  "caderno", "bloco", "broche", "botton", "pin", "patch",
  "flamula", "balao", "bexiga", "regua", "estojo", "mochila",
  "bolsa", "toalha", "chinelo", "meia", "luva", "cachecol",
  "gorro", "viseira", "avental", "cracha", "cordao",
  "pulseira",
]);
/**
 * Formas-base por construção morfológica (reauditoria 35):
 * plural e diminutivo derivam do singular reconhecido, igual
 * nos dois — brindes/bonés/promoções/cupons/mensagens/stories
 * e propagandinha/ofertinha/cuponzinho/brindinho/
 * mensagenzinha/promoçãozinha/anunciozinho/recadinho/
 * chaveirinho/copinho/canecinha/pulseirinha são a mesma
 * palavra do singular, não nome novo. Diminutivo -inho/-inha
 * troca a vogal final (propagand+a, brind+e, recad+o, cop+o),
 * -zinho/-zinha cola no singular (anuncio, bone, mimo,
 * promocao) e -m vira -nzinho (cupon→cupom,
 * mensagen→mensagem). Só deriva quem cai numa categoria
 * reconhecida/objeto: comida diminutivo (coxinhinha→coxinha,
 * pizzinha→pizza, esfirrinha, pastelzinho, brigadeirinho,
 * suquinho, cervejinha), menor (figurinhinha, audiozinho,
 * cobrancinha), terceiro/temporal e desconhecido
 * (trombexinho, zarnilinho) não têm base reconhecida e
 * continuam fora, como o singular deles.
 */
function candidatosFormaBase(nome: string): string[] {
  const formas: string[] = [];
  // Diminutivo primeiro: propagandinhas/cuponzinhos derivam
  // do singular, não do plural propagandinha/cuponzinho.
  for (const sufixo of ["zinhos", "zinhas", "inhos", "inhas",
    "zinho", "zinha", "inho", "inha"]) {
    if (!nome.endsWith(sufixo)) continue;
    const radical = nome.slice(0, -sufixo.length);
    if (radical.length < 2) continue;
    // Sem break: cartazinho é cartaz+inho e também casa
    // -zinho (carta), só o radical cartaz é a base. Grafia
    // qu/gu do diminutivo volta p/ c/g: bloquinho→bloco,
    // canequinha→caneca, bexiguinha→bexiga,
    // cataloguinho→catalogo, ecobaguinha→ecobag.
    const radicais = [radical];
    if (radical.endsWith("qu")) {
      radicais.push(`${radical.slice(0, -2)}c`);
    }
    if (radical.endsWith("gu")) {
      radicais.push(`${radical.slice(0, -2)}g`);
    }
    for (const r of radicais) {
      formas.push(r, `${r}a`, `${r}o`, `${r}e`);
      if (r.endsWith("n")) formas.push(`${r.slice(0, -1)}m`);
    }
  }
  // Plural: brindes→brinde, bonés→bone, promoções→promocao,
  // cupons→cupom, mensagens→mensagem, comerciais→comercial,
  // cartazes→cartaz, stories→story, folders/emails/msgs idem.
  if (nome.endsWith("oes")) formas.push(`${nome.slice(0, -3)}ao`);
  if (nome.endsWith("ens")) formas.push(`${nome.slice(0, -3)}em`);
  if (nome.endsWith("ons")) formas.push(`${nome.slice(0, -3)}om`);
  if (nome.endsWith("ais")) formas.push(`${nome.slice(0, -3)}al`);
  if (nome.endsWith("eis")) formas.push(`${nome.slice(0, -3)}el`);
  if (nome.endsWith("ois")) formas.push(`${nome.slice(0, -3)}ol`);
  if (nome.endsWith("ies")) formas.push(`${nome.slice(0, -3)}y`);
  if (nome.endsWith("es")) formas.push(nome.slice(0, -2));
  if (nome.endsWith("s")) formas.push(nome.slice(0, -1));
  return formas;
}
function nomeItemQualquerOptOut(nome: string): boolean {
  if (!nome || /^\d+$/.test(nome)) return false;
  const formas = [nome, ...candidatosFormaBase(nome)];
  // Veto duro por cima: comida/terceiro/menor sem decisão/
  // temporal/pizza/combo/gerúndio nunca são o item, mesmo se
  // uma forma derivada cair numa categoria reconhecida.
  const vetoDuro = (x: string): boolean =>
    ITENS_ESCOPO.has(x)
    || TERCEIROS_ITEM_QUALQUER.includes(x)
    || MENORES_ITEM_QUALQUER.includes(x)
    || ["eu", "comigo", "pizza", "combo"].includes(x)
    || /(ando|endo|indo)$/.test(x);
  if (vetoDuro(nome)) return false;
  // Reconhecido encerra uniforme singular/plural/diminutivo
  // (reauditoria 35): comunicação reconhecida (promoção/
  // propaganda/anúncio/cupom/notificação...) vale no
  // saber/interesse no plural e no diminutivo igual ao zero
  // e ao singular — estar em NOMES_SEM_ESCOPO/OBJETOS_OPTOUT
  // (sinal já estabelecido) não veta o próprio reconhecido.
  // Alvo/canal/menor/comida/desconhecido não são reconhecidos
  // e continuam fora pelo veto abaixo.
  if (formas.some((x) => ITENS_GENERICOS_RECONHECIDOS.has(x)
    && !vetoDuro(x))) return true;
  return false;
}
/**
 * Complemento de interesse/saber/insistir: sem complemento ou com
 * genérico ("em pizza", "disso", "aqui") é opt-out; com item
 * específico ("na coca") é recusa do item, não da conversa.
 */
function complementoEhOptOut(palavras: string[], inicio: number): boolean {
  // "por favor/obrigado" no fim não é complemento ("não insista por
  // favor", "não tenho interesse obrigado" continuam opt-out).
  let fim = palavras.length;
  while (fim > inicio && ["por", "favor", "obrigado", "obrigada",
    "valeu", "ta", "bom", "ok", "agora", "ja", "mesmo"].includes(palavras[fim - 1])) fim--;
  let i = inicio;
  while (i < fim && ["nenhum", "nenhuma", "mais", "muito"].includes(palavras[i])) i++;
  if (i >= fim) return true;
  // Reauditoria 14 — insistir + comigo: "para de insistir comigo",
  // "não insista (mais) comigo", "chega de insistir comigo". Depois do
  // "comigo" só preenchimento/negação posposta; item depois quebra
  // ("insistir comigo na coca" é sobre o item) e "quero pedir"
  // positivo no mesmo texto vence, como sempre.
  if (palavras[i] === "comigo") {
    // Reauditoria 15: complemento de modo depois do comigo também é
    // preenchimento — "insistir comigo desse jeito/assim/dessa forma".
    // Item depois continua quebrando ("insistir comigo na coca").
    return palavras.slice(i + 1, fim).every((x) =>
      PREENCHIMENTO_OPTOUT.has(x) || NEGACOES_QUER_PEDIR.has(x)
      || ["assim", "jeito", "forma", "maneira", "modo"].includes(x));
  }
  if (["em", "na", "no", "nas", "nos", "por", "de", "da", "do",
    "das", "dos", "a"].includes(palavras[i])) {
    let j = i + 1;
    while (j < fim && ["nenhum", "nenhuma", "mais"].includes(palavras[j])) j++;
    if (j >= fim) return true;
    // Interesse + receber: "interesse em receber mensagens/nada" é
    // opt-out; "em receber coca" é do item e quebra.
    if (palavras[j] === "receber") {
      return achaObjetoOptOut(palavras.slice(0, fim), j + 1, 5) >= 0
        || palavras.slice(j + 1, fim)
          .every((x) => PREENCHIMENTO_OPTOUT.has(x));
    }
    // Genérico com qualificador de escopo depois não é opt-out
    // (reauditoria 20): "interesse em oferta hoje", "saber de
    // mensagem do pedido anterior", "interesse em desconto do
    // motoboy" são daquele dia/terceiro/pedido.
    if (GENERICOS_OPTOUT.has(palavras[j])
      || ["combo", "combos"].includes(palavras[j])) {
      return !qualificadorEscopoDepois(palavras.slice(0, fim), j);
    }
    // Saber/interesse de item genérico reconhecido
    // (reauditorias 30/34, lógica invertida): saber
    // de brinde/combo/voucher/cashback/amostra, interesse em
    // brinde/combo é o mesmo genérico de saber de oferta/cupom
    // e encerra, com/sem advérbio. Item de comida (coca/
    // esfirra/suco), terceiro (motoboy/gerente), menor sem
    // decisão (figurinha/áudio/vídeo/cobrança/venda/login),
    // alvo/canal já estabelecido e infinitivo (alugar/
    // trabalhar) continuam fora/escopo, e qualificador depois
    // (hoje/do motoboy) quebra como no genérico.
    return nomeItemQualquerOptOut(palavras[j])
      && !qualificadorEscopoDepois(palavras.slice(0, fim), j);
  }
  // "não me interessa mais receber nada/mensagens": receber + objeto
  // de opt-out (ou nada depois) direto no complemento.
  if (palavras[i] === "receber") {
    return achaObjetoOptOut(palavras.slice(0, fim), i + 1, 5) >= 0
      || palavras.slice(i + 1, fim)
        .every((x) => PREENCHIMENTO_OPTOUT.has(x));
  }
  return (GENERICOS_OPTOUT.has(palavras[i])
      && !qualificadorEscopoDepois(palavras.slice(0, fim), i))
    || PREENCHIMENTO_OPTOUT.has(palavras[i]);
}
/**
 * Advérbio de definitivo normalizado p/ "totalmente"
 * (reauditorias 17/25/30): de vez/de uma vez (por todas)/pra
 * sempre/para sempre e definitivamente/imediatamente/
 * permanentemente viram "totalmente" antes dos slots, igual em
 * todos — zero oferta/cupom/desconto permanentemente/
 * definitivamente encerra como zero cupom de vez/pra sempre.
 * Eternamente NÃO vira totalmente: é menor inconsistente sem
 * decisão (zero cupom eternamente segue fora). "De vez em
 * quando" NÃO passa por aqui sem a guarda
 * de quem chama (trechoOptOut quebra antes; o topicalizado trata
 * como qualificador ocasional).
 * Intensificador (reauditorias 32/33) é guarda que não muda o
 * sentido, igual por favor/até mais: mesmo/mesma/próprio/
 * própria (e plurais), "de verdade" e os sinônimos do mesmo
 * slot realmente/de fato/pra valer/sério (e plurais, dobrado,
 * qualquer posição — medial, final ou prefixo) saem antes dos
 * slots — "não mandem pra mim mesmo/realmente/de fato/pra
 * valer/sério de vez", "não enviem pra gente pra valer", "não
 * telefonem pra mim sério mesmo de vez" encerram igual sem o
 * intensificador, no slot mandem/enviem/liguem/telefonem +
 * pra mim/ninguém/gente/nós sem objeto e nos vizinhos (me +
 * verbo, parem de, com objeto, zero/saber de item qualquer).
 * O resto continua decidindo: só pra mim/nós, hoje/essa
 * semana, terceiro (pra minha própria mãe, pra minha mãe
 * sério — o nome de escopo continua visível p/ o veto),
 * fazendo + objeto, de vez em quando e eternamente quebram
 * como sem o intensificador, e zero + item sem advérbio
 * definitivo continua fora (intensificador não é o advérbio).
 * "Ao mesmo tempo" e "mesmo/assim mesmo" são guarda já
 * estabelecida e viram "por favor", não somem p/ virar escopo.
 * "Tirar do sério" é idiom próprio, não intensificador: o
 * sério depois de "do" fica e o slot dele decide como sempre.
 */
function normalizarDefinitivoOptOut(pBrutoOriginal: string[]): string[] {
  // Abreviatura "cmg" é o mesmo alvo comigo (reauditoria 37,
  // menor): não falem cmg, cmg não falem, sem falar cmg e
  // não fiquem falando cmg decidem igual a forma inteira, em
  // todos os slots — escopo continua vetando (só cmg, cmg
  // hoje seguem fora, como só comigo/comigo hoje).
  const pOriginal = pBrutoOriginal.map((x) =>
    x === "cmg" ? "comigo" : x);
  const FRASES_DEFINITIVO_OPTOUT: string[][] = [
    ["de", "uma", "vez", "por", "todas"],
    ["de", "vez", "por", "todas"],
    ["uma", "vez", "por", "todas"],
    ["de", "uma", "vez"], ["de", "vez"],
    ["pra", "sempre"], ["para", "sempre"],
    // Daqui pra frente / de agora em diante (reauditoria 29) é
    // o mesmo definitivo, não daqui a X: "não me liguem daqui
    // pra frente" encerra; "daqui a uma semana" quebra.
    ["daqui", "pra", "frente"], ["daqui", "para", "frente"],
    ["daqui", "em", "diante"], ["de", "agora", "em", "diante"],
  ];
  // "Com a gente" é conosco e "a gente" objeto é pra gente
  // (reauditoria 35), o mesmo alvo uniforme em todos os
  // verbos/cabeças: não falem/conversem com a gente, parem/
  // chega/deixa de conversar com a gente, evitem/não voltem
  // a/proibido falar com a gente viram comigo; não chamem/
  // liguem/telefonem/contatem/procurem/abordem/acionem/
  // escrevam/mandem/enviem a gente e parem/evitem/não voltem
  // a/proibido chamar a gente viram mim, igual pra gente/
  // pra nós/conosco. Escopo continua visível e veta como
  // sempre: só com a gente/só a gente (só + alvo), com a
  // gente hoje/essa semana, a gente pra gerente e de vez em
  // quando seguem fora; sem negação/cabeça não é opt-out
  // (falem com a gente segue fora). "Entre a gente" e "a
  // gente" sujeito (a gente quer pedir, e/que a gente...)
  // não são objeto e ficam como estão; "toda a gente"
  // (todo mundo) idem, é escopo de terceiro.
  const pAlvo: string[] = [];
  const verboOuObjetoAGente =
    /^(mand|envi|dispar|lig|telefon|cham|contat|escrev|procur|abord|acion|fal|convers|insist|incomod|perturb|importun|atorment|irrit|aborrec|enerv|estress|chate|persegu|pression|ofert|oferec|mostr|vend|empurr|tir|remov|exclu|apag|retir|cancel|deix|bloque|mensag|propagand|promoc|anunci|cupom|cupon|descont|avis|recad|ligac|chamad|text|catalog|convit|bilhet|postag|comunicad|alert|lembret|notificac|divulgac|publicidad|marketing|spam|cois|brind|voucher|sortei|novidad|campanh|conteud|folder|panflet|folhet|pesquis|informac|atualizac|publicac|circular|comercial|post|story|mailing|enchec|abordag|insistenc|assunt|pap)/;
  for (let i = 0; i < pOriginal.length;) {
    // Sujeito a gente/nós + não quer/queremos é o mesmo não
    // quero de quem fala (reauditoria 35): a gente/nós não
    // quer/queremos saber de promoções/receber propaganda/
    // mais mensagem encerra igual não quero saber/receber.
    // "Não quer" sozinho (ele/ela) não vira quero.
    if (((pOriginal[i] === "a" && pOriginal[i + 1] === "gente"
          && pOriginal[i + 2] === "nao"
          && ["quer", "queremos"].includes(pOriginal[i + 3] ?? ""))
        || (pOriginal[i] === "nos" && pOriginal[i + 1] === "nao"
          && ["quer", "queremos"].includes(pOriginal[i + 2] ?? "")))) {
      pAlvo.push("nao", "quero");
      i += pOriginal[i] === "a" ? 4 : 3;
    } else if ((pOriginal[i] === "a" && pOriginal[i + 1] === "gente"
          && ["dispensa", "dispensamos"].includes(pOriginal[i + 2] ?? ""))
        || (pOriginal[i] === "nos"
          && pOriginal[i + 1] === "dispensamos")) {
      // Sujeito dispensa é o mesmo dispenso de quem fala
      // (reauditoria 36, menor): a gente dispensa/nós
      // dispensamos propaganda/mensagens encerra igual dispenso
      // propaganda. "Ele dispensa" (terceiro) não vira dispenso,
      // e objeto/escopo decidem como sempre (dispensa pizza/
      // mimo/hoje continua fora pelo slot do objeto/trecho).
      pAlvo.push("dispenso");
      i += pOriginal[i] === "a" ? 3 : 2;
    } else if (pOriginal[i] === "com" && pOriginal[i + 1] === "a"
      && pOriginal[i + 2] === "gente") {
      pAlvo.push("comigo");
      i += 3;
    } else if (pOriginal[i] === "a" && pOriginal[i + 1] === "gente") {
      const antes = pOriginal[i - 1] ?? "";
      let objeto = ["pra", "para", "so", "somente", "apenas",
        "unicamente"].includes(antes);
      if (!objeto && !["entre", "toda", "todo", "todas",
          "todos"].includes(antes)) {
        let j = i - 1;
        while (j >= 0 && ["mais", "nunca", "jamais", "so",
            "somente", "apenas", "unicamente", "vez", "sempre"]
            .includes(pOriginal[j])) j--;
        // Advérbio definitivo no meio: chamar de vez/pra
        // sempre a gente — pula o de/pra da frase também.
        if (j >= 0 && ["de", "pra", "para"].includes(pOriginal[j])
          && ["vez", "sempre"].includes(pOriginal[j + 1] ?? "")) j--;
        objeto = j >= 0 && verboOuObjetoAGente.test(pOriginal[j]);
      }
      if (objeto) pAlvo.push("mim");
      else pAlvo.push("a", "gente");
      i += 2;
    } else {
      pAlvo.push(pOriginal[i]);
      i++;
    }
  }
  // Plural/diminutivo do reconhecido/objeto vira o singular
  // antes dos slots (reauditoria 35, candidatosFormaBase):
  // promoções/propagandinha/cupons/cuponzinho/mensagens/
  // mensagenzinha encerram em todos os slots igual promoção/
  // propaganda/cupom/mensagem — zero, saber/interesse,
  // mandar/fazer/sem/dispenso/não quero, fazendo e chega de.
  // Comida/menor/terceiro/temporal/desconhecido no plural ou
  // diminutivo não têm base reconhecida e ficam como estão,
  // fora como o singular (pizzas/pizzinha, coxinhas/
  // coxinhinha, figurinhas/figurinhinha, telefones, listas).
  const pBase = pAlvo.map((x) => {
    if (ITENS_GENERICOS_RECONHECIDOS.has(x)
      || OBJETOS_OPTOUT.has(x)) return x;
    return candidatosFormaBase(x).find((c) =>
      ITENS_GENERICOS_RECONHECIDOS.has(c)
      || OBJETOS_OPTOUT.has(c)) ?? x;
  });
  // Pra ninguém/gente é o mesmo sinal de pra mim (reauditoria
  // 29): "não liguem pra ninguém/gente de vez" encerra igual,
  // não é terceiro. Pra nós/nós mesmos é o mesmo alvo
  // (reauditoria 33): "não mandem/enviem pra nós (mesmos) de
  // vez" encerra igual liguem/telefonem pra nós já encerravam,
  // em todos os verbos, com/sem intensificador (mesmos/mesmas
  // sai na guarda abaixo). Mesmo alvo nas formas vizinhas sem
  // risco: pra a gente, a nós (crase), pra nós dois/duas (o
  // número é aposto do alvo e sai como mesmo), conosco =
  // comigo e o clítico "não nos mandem/liguem mais" = não me
  // mandem/liguem (nos depois da negação e antes de verbo de
  // contato). "Nos" solto (em + os) não vira alvo: só nessas
  // posições. Terceiro depois continua no trecho e veta como
  // sempre ("pra nós pra gerente" segue fora).
  const pSinal = pBase.map((x, i) => {
    const antes = pBase[i - 1] ?? "";
    const antes2 = pBase[i - 2] ?? "";
    if (["ninguem", "gente", "nos"].includes(x)
      && ["pra", "para"].includes(antes)) return "mim";
    if (x === "gente" && antes === "a"
      && ["pra", "para"].includes(antes2)) return "mim";
    if (x === "nos" && antes === "a") return "mim";
    if (["dois", "duas", "tres", "quatro", "cinco"].includes(x)
      && ["nos", "gente"].includes(antes)
      && ["pra", "para"].includes(antes2)) return "mesmo";
    if (x === "conosco") return "comigo";
    if (x === "nos"
      && ["nao", "nunca", "jamais", "nem"].includes(antes)
      && /^(mand|envi|lig|telefon|cham|fal|escrev|procur|contat|dispar|incomod|perturb|importun|atorment|irrit|aborrec|enerv|estress|chate|persegu|pression|abord|acion|ofert|oferec|mostr|vend|empurr)/
        .test(pBase[i + 1] ?? "")) return "me";
    return x;
  });
  // Guarda intensificadora (reauditorias 32/33): mesmo/mesma/
  // próprio/própria (+ plurais), "de verdade" e os sinônimos
  // realmente/de fato/pra valer/sério (+ plurais) saem em
  // qualquer posição, dobrados também; "ao mesmo tempo"/"mesmo
  // assim"/"assim mesmo" viram a guarda "por favor".
  // Nome/escopo continua no trecho e decide como sempre
  // (pra minha mãe sério, nessa semana realmente, na casa
  // sério seguem fora pelo nome, não pelo intensificador).
  // "Do sério" (tirar do sério) não sai: é o idiom do slot de
  // incomodar, não reforço.
  const pSemIntensificador: string[] = [];
  for (let i = 0; i < pSinal.length;) {
    if (pSinal[i] === "ao" && pSinal[i + 1] === "mesmo"
      && pSinal[i + 2] === "tempo") {
      pSemIntensificador.push("por", "favor");
      i += 3;
    } else if ((pSinal[i] === "mesmo" && pSinal[i + 1] === "assim")
      || (pSinal[i] === "assim" && pSinal[i + 1] === "mesmo")) {
      pSemIntensificador.push("por", "favor");
      i += 2;
    } else if (pSinal[i] === "de"
      && ["verdade", "fato", "facto"].includes(pSinal[i + 1] ?? "")) {
      i += 2;
    } else if (["pra", "para"].includes(pSinal[i])
      && pSinal[i + 1] === "valer") {
      i += 2;
    } else if ((["falando", "falar"].includes(pSinal[i])
        && ["serio", "seria"].includes(pSinal[i + 1] ?? ""))
      || (pSinal[i] === "e" && pSinal[i + 1] === "verdade")
      || (pSinal[i] === "na" && pSinal[i + 1] === "real")
      || (pSinal[i] === "sem"
        && ["brincadeira", "brincar"].includes(pSinal[i + 1] ?? ""))) {
      // Frase intensificadora do mesmo slot: falando sério, é
      // verdade, na real, sem brincadeira — reforço, não escopo.
      i += 2;
    } else if (["mesmo", "mesma", "mesmos", "mesmas", "proprio",
      "propria", "proprios", "proprias", "realmente",
      "verdadeiramente", "sinceramente", "francamente",
      "honestamente"].includes(pSinal[i])) {
      i++;
    } else if (["serio", "seria", "serios", "serias"]
      .includes(pSinal[i]) && pSinal[i - 1] !== "do") {
      i++;
    } else {
      pSemIntensificador.push(pSinal[i]);
      i++;
    }
  }
  const pBruto = pSemIntensificador
    .map((x) => ["definitivamente", "imediatamente",
      "permanentemente"].includes(x) ? "totalmente" : x);
  const p: string[] = [];
  for (let i = 0; i < pBruto.length;) {
    const frase = FRASES_DEFINITIVO_OPTOUT.find((fr) =>
      fr.every((x, m) => pBruto[i + m] === x));
    if (frase) { p.push("totalmente"); i += frase.length; }
    else { p.push(pBruto[i]); i++; }
  }
  return p;
}
function trechoOptOut(pOriginal: string[], coordProfundidade = 0): boolean {
  // Reauditoria 15 — negação forte posposta/preposta é preenchimento
  // nos slots de opt-out, qualquer verbo: "não me chamem/liga/escrevam/
  // manda mais de jeito nenhum", "não me liguem/procurem de forma
  // alguma", "para de insistir comigo de maneira alguma". A construção
  // (de|em|sob + forma/maneira/jeito/modo/... + alguma/nenhum, também
  // invertida) vira "mais" antes dos slots (o sinal que eles já
  // aceitam: "não me manda/fala de jeito nenhum" sem objeto); o resto
  // decide —
  // terceiro/item/hoje continuam quebrando ("não chama o motoboy de
  // jeito nenhum", "não me manda coca de forma alguma", "não me chama
  // hoje de jeito nenhum" não são opt-out).
  // Reauditoria 17 — advérbio de definitivo é preenchimento em
  // qualquer slot: definitivamente/imediatamente/permanentemente e
  // "agora mesmo" saem antes dos slots ("interrompam definitivamente
  // as mensagens", "cessem imediatamente o contato", "parem agora
  // mesmo de mandar mensagem"). O resto decide: item/terceiro/hoje
  // continuam quebrando ("parem definitivamente de mandar coca",
  // "interrompam definitivamente a entrega" não são opt-out).
  // Reauditoria 25 — "de vez em quando" é ocasional, não definitivo:
  // quebra o opt-out do trecho em qualquer família ("não me liguem/
  // mandem mensagem de vez em quando", "dispenso meu nome aí de vez
  // em quando"). Outro trecho separado por vírgula decide sozinho.
  for (let i = 0; i + 3 < pOriginal.length; i++) {
    if (pOriginal[i] === "de" && pOriginal[i + 1] === "vez"
      && pOriginal[i + 2] === "em" && pOriginal[i + 3] === "quando") {
      return false;
    }
  }
  // Reauditoria 25 — advérbio de definitivo comum é preenchimento
  // em TODOS os slots de opt-out (caminho e resto), não só no alvo
  // pessoal: de vez/de uma vez/de uma vez por todas/uma vez por
  // todas/de vez por todas/pra sempre/para sempre vira
  // "totalmente" (preenchimento geral, sem virar sinal) antes dos
  // slots — "não me liguem de vez", "não me chamem mais de vez",
  // "parem de insistir comigo de vez", "não me ofertem nada de
  // vez", "parem de me vender coisa pra sempre", "não me procurem
  // mais pra sempre". O resto continua decidindo: hoje/item/
  // motoboy/pedido anterior quebram como sem o advérbio.
  const p = normalizarDefinitivoOptOut(pOriginal);
  // Reauditoria 26 — qualificador de escopo quebra o trecho em
  // TODOS os slots, com/sem o advérbio e antes ou depois dele
  // (temQualificadorEscopoTrecho): temporal/item/motoboy/pedido
  // anterior/terceiro/do pedido/lista de compras em qualquer
  // ponto do trecho é recusa limitada, não sair da conversa —
  // "zero desconto de vez na coca", "parem de me ligar de vez
  // essa semana", "parem de me telefonar pra sempre pro
  // motoboy" seguem a sequência/link normal. Opt-out claro sem
  // qualificador continua encerrando em todas as famílias.
  // (O veto roda depois do prefixo de guarda abaixo: "olha
  // só comigo não falem" é guarda, não só+alvo de escopo; o
  // resto sem o prefixo recheca o qualificador na recursão
  // e aqui, então boa noite só comigo/hoje continua fora.)
  // Prefixo de guarda/saudação SEM vírgula (ou com dois-pontos,
  // que a normalização apaga) é o mesmo prefixo com vírgula
  // (reauditoria 37), por construção: o prefixo sai e o resto
  // decide sozinho como o trecho depois da vírgula já decidia
  // — "boa noite comigo não falem mais", "oi comigo não falem
  // mais", "última vez: com a gente não conversem mais",
  // "então comigo não falem mais" encerram igual "boa noite,
  // comigo não falem mais" e igual a ordem normal, em todos
  // os alvos topicalizados e cabeças (não falem/conversem,
  // não fiquem falando, parem/evitem/proibido falar). Guarda
  // composta/dobrada sai repetindo (boa noite por favor
  // comigo...). Escopo no resto continua vetando na recursão
  // (boa noite só comigo não falem, oi comigo não falem hoje/
  // essa semana, última vez: só com a gente não conversem,
  // boa noite pra gerente não falem seguem fora) e sem sinal
  // no resto continua fora (boa noite comigo vocês podem
  // falar). Só/hoje/essa semana/terceiro NÃO são prefixo de
  // guarda e não saem.
  // Reauditoria 38 — vocativo/saudação comum sem vírgula é o
  // mesmo prefixo: moça/galera/salve/peraí/pera aí/espera aí/
  // mano/cara/irmão/chefe/dona/eae/oie e os vizinhos da classe
  // (rapaz/senhora/atendente/turma/querida/povo/meninas/boa/
  // parceiro/seu moço/minha filha/amor/vida/bem/véi/fala/hey,
  // composto repetindo: boa noite galera, oi moça, fala aí
  // chefe) + topicalizado encerra igual com vírgula e igual a
  // ordem normal ("pera aí não falem comigo mais" idem).
  // Alongamento/grafia do prefixo conhecido é o mesmo prefixo
  // (bom diaa, boa noitee, boaa noite, olhaa, galeraa, oii,
  // porfavor): a forma com letra repetida colapsada casa.
  // E por construção, sem depender da lista: prefixo curto
  // (1–3 palavras, nome qualquer: Maria, dona Maria, seu João)
  // antes do alvo topicalizado sai como o trecho antes da
  // vírgula já saía, e o resto decide sozinho. Prefixo de
  // escopo/cláusula NÃO sai: só/hoje/amanhã/essa semana/
  // depois/pra gerente/com o motoboy/pizza antes do alvo
  // continua fora, escopo no resto veta na recursão e sem
  // sinal no resto continua fora (galera comigo vocês podem
  // falar).
  // Reauditoria 39 — a partícula vocativa "ô" (normaliza p/
  // "o", "ôô" p/ "oo", alongado colapsa igual) é o mesmo
  // prefixo de guarda: "ô/o/ôô moça/galera/chefe/Maria Clara/
  // dona Maria Clara/seu João Pedro comigo não falem mais"
  // encerra igual com vírgula, igual "ô" sozinho, igual ei/aí
  // + vocativo e igual a ordem normal — o prefixo sai e o
  // resto decide sozinho, composto repetindo também (boa
  // noite ô moça, ô boa noite galera, ô meu amigo/povo).
  // Escopo continua no resto e veta na recursão (ô moça só
  // comigo/hoje/essa semana, ô moça pra gerente, ô hoje/pizza
  // comigo seguem fora) e sem sinal no resto continua fora.
  {
    const FRASES_GUARDA_PREFIXO: string[][] = [
      ["pela", "ultima", "vez"], ["de", "jeito", "nenhum"],
      ["de", "forma", "alguma"], ["de", "maneira", "alguma"],
      ["presta", "atencao"], ["e", "o", "seguinte"],
      ["bom", "dia"], ["boa", "tarde"], ["boa", "noite"],
      ["boa", "madrugada"], ["por", "favor"],
      ["por", "gentileza"], ["ultima", "vez"],
      ["olha", "so"], ["olha", "aqui"], ["escuta", "aqui"],
      ["me", "escuta"], ["veja", "bem"], ["o", "seguinte"],
      ["oi", "gente"], ["oi", "pessoal"], ["oi", "voces"],
      ["ola", "gente"], ["ola", "pessoal"], ["ola", "voces"],
      ["e", "ai"], ["fala", "ai"], ["com", "licenca"],
      ["ate", "mais"], ["ate", "logo"], ["ta", "bom"],
      ["tudo", "bem"], ["pera", "ai"], ["espera", "ai"],
      ["meu", "amigo"], ["minha", "amiga"], ["meu", "filho"],
      ["minha", "filha"], ["seu", "moco"], ["sua", "moca"],
      ["meu", "povo"], ["meu", "rei"], ["minha", "rainha"],
      ["gente", "boa"], ["meu", "parceiro"],
      ["minha", "parceira"], ["meu", "irmao"],
      ["minha", "irma"],
    ];
    const PALAVRAS_GUARDA_PREFIXO = new Set([
      "oi", "ola", "opa", "ei", "alo", "entao", "olha",
      "escuta", "atencao", "obrigado", "obrigada", "valeu",
      "enfim", "seguinte", "mas", "porem", "agora", "ja",
      "ok", "certo", "desculpa", "perdao", "gente", "pessoal",
      "voces", "vcs", "amigo", "amiga", "tchau", "adeus",
      "favor", "porfavor", "totalmente",
      // Vocativo/saudação comum (reauditoria 38):
      "salve", "perai", "espera", "moca", "moco", "rapaz",
      "senhora", "senhor", "atendente", "galera", "turma",
      "querida", "querido", "povo", "meninas", "meninos",
      "boa", "irmao", "irma", "parceiro", "parceira",
      "chefe", "dona", "amor", "vida", "bem", "cara",
      "mano", "vei", "eae", "eai", "fala", "hey", "oie",
      "colega", "patrao", "patroa", "jovem", "garota",
      "garoto", "mulher", "homem", "tia", "tio", "prima",
      "primo",
      // Partícula vocativa ô/o/ôô (reauditoria 39; "oo"
      // colapsa p/ "o" em formaPrefixo) e vizinhos da classe:
      "o", "oh", "vizinho", "vizinha", "princesa",
      "principe", "doutor", "doutora", "menino", "menina",
      "camarada", "parca", "truta", "mocinha", "mocinho",
      "galerinha", "maninho", "maninha", "rei", "rainha",
    ]);
    // Alongamento: letra repetida colapsada é a mesma palavra
    // de prefixo (diaa→dia, noitee→noite, olhaa→olha,
    // galeraa→galera, peraai→perai).
    const formaPrefixo = (x: string): string =>
      x.replace(/(.)\1+/g, "$1");
    // Intensificador forte é a negação da guarda (reauditoria
    // 40): "de jeito nenhum/forma alguma/maneira nenhuma me
    // liguem/telefonem/chamem/falem mais" sem "não" encerra
    // igual "não me liguem mais" — a construção (de|em|sob +
    // forma/maneira/jeito/modo/... + alguma/nenhuma/algum/
    // nenhum, também invertida) vale como o "não" e o resto
    // decide sozinho, no início (com vocativo antes/depois),
    // no meio ou no fim do trecho. Alvo topicalizado recebe
    // o "não" depois do alvo ("de jeito nenhum comigo falem
    // mais" = "comigo não falem mais"). Escopo no resto veta
    // na recursão (hoje/essa semana/terceiro/item seguem
    // fora) e querer pedir positivo junto vence em
    // ehDesistencia, como sempre.
    const ehNegacaoForteEm = (pos: number): boolean => {
      const a = formaPrefixo(p[pos] ?? "");
      const b = formaPrefixo(p[pos + 1] ?? "");
      const c = formaPrefixo(p[pos + 2] ?? "");
      return ehConstrucaoIntensificadorForte(a, b, c);
    };
    const comNegacaoGuarda = (resto: string[]): boolean => {
      if (trechoOptOut(["nao", ...resto],
        coordProfundidade)) return true;
      const alvo = ["comigo", "conosco"].includes(resto[0] ?? "") ? 1
        : (["pra", "para"].includes(resto[0] ?? "")
          && ["mim", "nos", "gente"].includes(resto[1] ?? "")) ? 2
        : (resto[0] === "a" && resto[1] === "gente") ? 2
        : (resto[0] === "com" && resto[1] === "a"
          && resto[2] === "gente") ? 3 : 0;
      return alvo > 0 && resto.length > alvo
        && resto[alvo] !== "nao"
        && trechoOptOut([...resto.slice(0, alvo), "nao",
          ...resto.slice(alvo)], coordProfundidade);
    };
    let inicio = 0;
    let negacaoFortePrefixo = false;
    while (inicio < p.length) {
      if (ehNegacaoForteEm(inicio)) {
        negacaoFortePrefixo = true;
        inicio += 3;
        continue;
      }
      const frase = FRASES_GUARDA_PREFIXO.find((fr) =>
        fr.every((x, m) =>
          formaPrefixo(p[inicio + m] ?? "") === x));
      if (frase) { inicio += frase.length; continue; }
      if (PALAVRAS_GUARDA_PREFIXO.has(formaPrefixo(p[inicio]))) {
        inicio++;
        continue;
      }
      break;
    }
    if (inicio > 0 && inicio < p.length
      && (trechoOptOut(p.slice(inicio), coordProfundidade)
        || (negacaoFortePrefixo
          && comNegacaoGuarda(p.slice(inicio))))) return true;
    // Intensificador forte fora do prefixo (meio/fim) é a
    // mesma negação: sai a construção e o resto decide com
    // o "não" da guarda ("me liguem mais de jeito nenhum",
    // "falem comigo de forma alguma").
    for (let i = 0; i + 2 < p.length; i++) {
      if (!ehNegacaoForteEm(i)) continue;
      const semFrase = [...p.slice(0, i), ...p.slice(i + 3)];
      if (semFrase.length > 0 && comNegacaoGuarda(semFrase)) {
        return true;
      }
    }
    // Nome/vocativo qualquer + topicalizado, por construção:
    // o prefixo curto antes do alvo sai como o trecho antes
    // da vírgula; escopo/cláusula no prefixo não sai.
    const NAO_VOCATIVO_PREFIXO = new Set([
      "so", "somente", "apenas", "unicamente", "hoje",
      "ontem", "amanha", "depois", "antes", "essa", "esse",
      "nessa", "nesse", "nesta", "neste", "semana", "mes",
      "ano", "dia", "noite", "tarde", "manha", "madrugada",
      "feriado", "segunda", "terca", "quarta", "quinta",
      "sexta", "sabado", "domingo", "quando", "enquanto",
      "durante", "apos", "ate", "desde", "pra", "para",
      "pro", "com", "em", "no", "na", "nos", "nas", "de",
      "do", "da", "dos", "das", "se", "caso", "nao",
      "nunca", "jamais", "nem", "quero", "quer", "vou",
      "vai", "parem", "evitem", "proibido", "chega",
      "deixa", "sem", "nada", "zero", "dispenso", "pode",
      "podem", "comigo", "mim", "a", "o", "um", "uma",
    ]);
    for (let fimPrefixo = 1;
      fimPrefixo <= 4 && fimPrefixo < p.length; fimPrefixo++) {
      const alvo = p[fimPrefixo] === "comigo" ? 1
        : (["pra", "para"].includes(p[fimPrefixo] ?? "")
          && p[fimPrefixo + 1] === "mim") ? 2
        : (p[fimPrefixo] === "a"
          && p[fimPrefixo + 1] === "gente") ? 2 : 0;
      if (!alvo) continue;
      const prefixo = p.slice(0, fimPrefixo);
      if (prefixo.some((x) =>
        NAO_VOCATIVO_PREFIXO.has(formaPrefixo(x))
        || /(ando|endo|indo)$/.test(x))) continue;
      if (temQualificadorEscopoTrecho(prefixo)) continue;
      if (trechoOptOut(p.slice(fimPrefixo),
        coordProfundidade)) return true;
    }
  }
  // Vocativo no FIM do trecho (reauditoria 39) é ignorado
  // como o de falar já era, em todos os verbos e nas duas
  // ordens: "pra mim não liguem/chamem/telefonem mais chefe/
  // moça/galera", "comigo/com a gente/pra nós não liguem mais
  // chefe", "pra mim não liguem de vez chefe" e a ordem
  // normal "não liguem/chamem/telefonem pra mim mais chefe"
  // encerram igual sem o vocativo final — o vocativo sai e o
  // resto decide sozinho, composto/nome repetindo também
  // (Maria Clara, dona Maria Clara, seu João Pedro, meu
  // amigo/povo, gente boa, ô chefe, chefe por favor saem
  // palavra a palavra na recursão). Nome qualquer no fim é o
  // mesmo vocativo do prefixo curto, sem depender da lista.
  // Escopo NÃO sai: hoje/essa semana/tarde/item/menor/objeto
  // no fim continua quebrando (não liguem pra mim mais hoje/
  // tarde/pizza/essa semana seguem fora), terceiro depois de
  // preposição não é vocativo (não liguem mais pra chefe/pra
  // gerente segue fora), escopo no resto veta na recursão
  // (não liguem hoje chefe, não liguem pra gerente chefe) e
  // sem sinal/positivo continua fora (vocês liguem pra mim
  // chefe, sem mimo chefe).
  {
    const FRASES_VOCATIVO_FINAL: string[][] = [
      ["boa", "noite"], ["boa", "tarde"], ["bom", "dia"],
      ["por", "favor"], ["gente", "boa"],
    ];
    const VOCATIVOS_FINAIS = new Set([
      "o", "oh", "oi", "ola", "opa", "ei", "alo", "salve",
      "moca", "moco", "rapaz", "senhora", "senhor",
      "atendente", "galera", "turma", "querida", "querido",
      "povo", "meninas", "meninos", "boa", "irmao", "irma",
      "parceiro", "parceira", "chefe", "dona", "amor",
      "vida", "bem", "cara", "mano", "vei", "colega",
      "patrao", "patroa", "jovem", "garota", "garoto",
      "mulher", "homem", "tia", "tio", "prima", "primo",
      "vizinho", "vizinha", "princesa", "principe",
      "doutor", "doutora", "menino", "menina", "camarada",
      "parca", "truta", "mocinha", "mocinho", "galerinha",
      "maninho", "maninha", "rei", "rainha", "gente",
      "pessoal", "amigo", "amiga", "filho", "filha",
      "obrigado", "obrigada", "valeu", "favor",
      // Determinante do vocativo composto, depois que o nome
      // saiu na recursão (seu João, dona Maria, meu povo):
      "seu", "sua", "meu", "minha",
    ]);
    const NAO_VOCATIVO_FINAL = new Set([
      "so", "somente", "apenas", "unicamente", "hoje",
      "ontem", "amanha", "depois", "antes", "cedo",
      "essa", "esse", "nessa", "nesse", "nesta", "neste",
      "semana", "semanas", "mes", "meses", "ano", "anos",
      "dia", "dias", "noite", "noites", "tarde", "tardes",
      "manha", "manhas", "madrugada", "madrugadas",
      "feriado", "feriados", "segunda", "terca", "quarta",
      "quinta", "sexta", "sabado", "domingo", "quando",
      "enquanto", "durante", "apos", "ate", "desde",
      "pra", "para", "pro", "com", "em", "no", "na",
      "nos", "nas", "de", "do", "da", "dos", "das", "a",
      "ao", "um", "uma", "se", "caso", "que", "e", "ou",
      "nem", "mas", "como", "porque", "pois", "por",
      "nao", "nunca", "jamais", "mais", "menos", "muito",
      "totalmente", "quero", "quer", "vou", "vai", "pode",
      "podem", "parem", "evitem", "proibido", "chega",
      "deixa", "sem", "nada", "zero", "dispenso",
      "comigo", "mim", "voces", "voce", "eu", "ele",
      "ela", "eles", "elas", "isso", "disso", "nisso",
      "comida", "comidas", "mimo", "mimos", "rodizio",
      "figurinha", "figurinhas", "audio", "audios",
      "video", "videos", "cobranca", "venda", "login",
      "foto", "fotos", "pedido", "pedidos", "entrega",
      "entregas", "compra", "compras", "lista", "listas",
      "mailing", "cadastro", "cadastros", "conta",
      "contas", "nome", "nomes", "numero", "numeros",
      "telefone", "telefones", "celular", "celulares",
      "whatsapp", "zap", "instagram", "insta", "telegram",
      "canal", "canais", "grupo", "grupos", "base",
      "sistema", "sistemas", "inscricao", "inscricoes",
      "historico", "historicos", "dados", "email",
      "emails", "endereco", "enderecos", "perfil",
      "perfis", "ficha", "fichas", "registro", "registros",
      "assinatura", "assinaturas", "loja", "pizzaria",
      "conversa", "conversas", "chat", "chats",
      // Escopo/menor já estabelecido no fim não é vocativo:
      // eternamente (menor sem decisão), demora/problema/
      // dúvida/troco/copo/hora/ora/feira/vem, adjetivo de
      // item velho/antigo/novo/errado e quantificador.
      "eternamente", "demora", "demoras", "problema",
      "problemas", "duvida", "duvidas", "troco", "copo",
      "copos", "hora", "horas", "ora", "feira", "feiras",
      "vem", "velho", "velha", "velhos", "velhas",
      "antigo", "antiga", "antigos", "antigas", "novo",
      "nova", "novos", "novas", "errado", "errada",
      "errados", "erradas", "alguma", "algum", "algumas",
      "alguns", "meia", "meio", "receber", "saco",
      "quinzena", "quinzenas", "bimestre", "trimestre",
      "semestre", "periodo", "epoca", "temporada", "fase",
      "decada", "verao", "inverno", "primavera", "outono",
      "ciclo", "etapa", "estacao",
    ]);
    const formaFinal = (x: string): string =>
      x.replace(/(.)\1+/g, "$1");
    // Frase de guarda no fim sai inteira (boa noite/tarde
    // não é o temporal solto, que continua quebrando).
    for (const frase of FRASES_VOCATIVO_FINAL) {
      if (p.length - frase.length >= 1
        && frase.every((x, m) =>
          formaFinal(p[p.length - frase.length + m]) === x)
        && trechoOptOut(p.slice(0, p.length - frase.length),
          coordProfundidade)) return true;
    }
    const ultimo = p[p.length - 1] ?? "";
    const antesUltimo = p[p.length - 2] ?? "";
    // Vocativo conhecido sai em qualquer cauda (depois de
    // mais/mim/comigo, do verbo ou do objeto), menos depois
    // de preposição, onde é terceiro/objeto.
    if (p.length >= 2 && ultimo
      && !["pra", "para", "pro", "com", "de", "do", "da",
        "dos", "das", "em", "no", "na", "ao"].includes(antesUltimo)
      && (VOCATIVOS_FINAIS.has(ultimo)
        || VOCATIVOS_FINAIS.has(formaFinal(ultimo)))
      && trechoOptOut(p.slice(0, -1),
        coordProfundidade)) return true;
    // Nome qualquer (Maria Clara, dona Maria Clara, seu
    // João Pedro) só sai como vocativo depois da cláusula
    // completa: sinal mais/totalmente/mim/comigo ou verbo
    // de contato antes do nome. Nome solto depois de
    // artigo/preposição/objeto/quantificador é conteúdo do
    // trecho (encher o copo, tirar uma dúvida, reportar um
    // problema, cardápio velho, por meia hora, semana que
    // vem, com a demora seguem fora como sempre).
    const ANTES_NOME_FINAL = new Set([
      "mais", "totalmente", "mim", "comigo",
      "ligar", "chamar", "telefonar", "falar", "conversar",
      "escrever", "contatar", "procurar", "mandar",
      "enviar", "disparar", "abordar", "acionar",
      "incomodar", "perturbar", "importunar", "insistir",
      "liguem", "chamem", "telefonem", "falem", "conversem",
      "escrevam", "contatem", "procurem", "mandem",
      "enviem", "ligando", "chamando", "telefonando",
      "falando", "conversando", "escrevendo", "contatando",
      "procurando", "mandando", "enviando",
    ]);
    const palavraNomeFinal = (x: string): boolean =>
      VOCATIVOS_FINAIS.has(x)
      || VOCATIVOS_FINAIS.has(formaFinal(x))
      || (x.length >= 2 && !/^\d+$/.test(x)
        && !NAO_VOCATIVO_FINAL.has(x)
        && !NAO_VOCATIVO_FINAL.has(formaFinal(x))
        && !ITENS_ESCOPO.has(x) && !OBJETOS_OPTOUT.has(x)
        && !/(ando|endo|indo|mente)$/.test(x)
        && !temQualificadorEscopoTrecho([x]));
    for (let tam = 3; tam >= 1; tam--) {
      if (p.length - tam < 2) continue;
      if (!ANTES_NOME_FINAL.has(p[p.length - tam - 1] ?? "")) {
        continue;
      }
      if (!p.slice(p.length - tam).every(palavraNomeFinal)) {
        continue;
      }
      if (trechoOptOut(p.slice(0, p.length - tam),
        coordProfundidade)) return true;
    }
  }
  if (temQualificadorEscopoTrecho(p)) return false;
  // Coordenação de gerúndios com "e" (reauditoria 37), por
  // construção: cada gerúndio coordenado decide como sinal
  // na mesma cabeça — evitem/proibido/não fiquem ficar
  // ligando e falando comigo encerra igual parem de ficar
  // ligando e falando comigo e igual cada gerúndio sozinho
  // na mesma cabeça, em todos os pares/cabeças (ligando e
  // chamando a gente, mandando e ligando pra mim, não
  // fiquem me ligando e incomodando, falando comigo e
  // ligando, ligando pra mim e falando, nem/também idem).
  // A variante sem o 2º gerúndio mantém o resto depois dele
  // e a variante sem o 1º mantém o 2º com o resto, então
  // escopo/comida/menor depois continua quebrando (ligando
  // e falando comigo hoje, ligando e fazendo comida,
  // ligando pra mim e fazendo comida seguem fora; hoje/
  // essa semana/terceiro já vetaram o trecho acima) e sem
  // cabeça o positivo continua fora (vocês ficam ligando e
  // falando comigo). Complemento entre o 1º gerúndio e o
  // "e" só de alvo/objeto limpo; conteúdo ali não coordena.
  // Reauditoria 38 — o conector vizinho é a mesma
  // coordenação, uniforme em todas as cabeças: ou, e ainda,
  // também e, ou então (e também ou/e então/ou ainda)
  // encerram igual e/nem — evitem ficar ligando ou falando
  // comigo, não fiquem ligando e ainda falando comigo,
  // proibido ficar ligando também e falando comigo igual
  // parem/chega/deixa de ficar nos mesmos pares. E a mista
  // infinitivo/conjugado + ficar/estar gerúndio é o mesmo
  // elemento coordenado nas cabeças fortes: evitem/proibido
  // ligar e ficar falando comigo, evitem falar comigo e
  // ficar ligando pra mim, não liguem e fiquem falando
  // comigo encerram igual parem/chega de ligar e ficar
  // falando e igual a mista inversa (ficar ligando e
  // falar). Escopo/comida/positivo quebram como sempre
  // (evitem ligar e ficar falando comigo hoje, evitem ligar
  // e ficar fazendo comida, vocês ligam e ficam falando
  // comigo seguem fora).
  // Reauditoria 39 — a forma escrita é a mesma coordenação,
  // uniforme em todas as cabeças fortes (evitem/proibido
  // ficar/estar ou direto, não fiquem/estejam, não voltem a
  // ficar, sem/nada de, topicalizado, mista) igual parem/
  // chega/deixa: "e/ou" e "ou/e" (a barra some na
  // normalização e vira sequência de conectores), a barra
  // sozinha (ligando/falando, liguem/falem, ligar/falar,
  // ligar/ficar falando — segundo elemento direto depois do
  // primeiro/complemento limpo, sem conector) e os formais
  // bem como/assim como/tanto quanto (tanto ligando quanto
  // falando idem)/nem tampouco/então e (e os vizinhos da
  // mesma sequência de palavras de ligação: como também,
  // mas também) decidem cada elemento como sinal na mesma
  // cabeça. Escopo/comida/positivo preservados como sempre:
  // hoje/essa semana/terceiro já vetaram o trecho, o resto
  // mantido nas variantes quebra (ligando e/ou fazendo
  // comida, ligando/fazendo comida, bem como fazendo
  // comida seguem fora) e sem cabeça o positivo continua
  // fora (vocês ficam ligando e/ou falando comigo).
  {
    const COORDENAVEIS_OPTOUT = new Set([
      "ligando", "telefonando", "contatando", "procurando",
      "abordando", "acionando", "escrevendo", "chamando",
      "mandando", "enviando", "disparando", "falando",
      "conversando", "incomodando", "perturbando",
      "importunando", "enchendo", "lotando", "inundando",
      "atormentando", "irritando", "aborrecendo",
      "estressando", "chateando", "enervando", "perseguindo",
      "pressionando", "insistindo", "oferecendo", "ofertando",
      "vendendo", "mostrando", "empurrando", "fazendo",
      "ligar", "telefonar", "contatar", "procurar", "abordar",
      "acionar", "escrever", "chamar", "mandar", "enviar",
      "disparar", "falar", "conversar", "incomodar",
      "perturbar", "importunar", "encher", "lotar", "inundar",
      "atormentar", "irritar", "aborrecer", "estressar",
      "chatear", "enervar", "perseguir", "pressionar",
      "insistir", "oferecer", "ofertar", "vender", "mostrar",
      "empurrar", "fazer",
    ]);
    const complementoCoordLimpo = (x: string): boolean =>
      PREENCHIMENTO_OPTOUT.has(x) || OBJETOS_OPTOUT.has(x)
      || NEGACOES_QUER_PEDIR.has(x)
      || ["comigo", "voces", "voce", "saco", "isso", "disso",
        "nisso", "nada", "vez", "whatsapp", "celular",
        "telefone", "zap", "instagram", "insta", "telegram"]
        .includes(x);
    // Elemento coordenado (reauditoria 38): gerúndio/
    // infinitivo, conjugado do mesmo verbo (não liguem e
    // fiquem falando) ou ficar/estar + gerúndio (ligar e
    // ficar falando), com me opcional — cada elemento decide
    // como sinal na mesma cabeça, na mista também.
    const FICAR_ESTAR_COORD = new Set([
      "ficar", "ficarem", "fiquem", "fica", "fique", "ficam",
      "estar", "estarem", "estejam", "esteja", "esta", "estao",
    ]);
    const CONJUGADOS_COORD = new Set([
      "liguem", "liga", "ligue", "ligam", "falem", "fala",
      "fale", "falam", "conversem", "conversa", "converse",
      "conversam", "chamem", "chama", "chame", "chamam",
      "mandem", "manda", "mande", "mandam", "enviem",
      "envia", "envie", "enviam", "telefonem", "telefona",
      "telefone", "telefonam", "contatem", "contata",
      "contate", "contatam", "procurem", "procura",
      "procure", "procuram", "escrevam", "escreve",
      "escreva", "escrevem", "abordem", "aborda", "abordam",
      "acionem", "aciona", "acionam", "incomodem",
      "incomoda", "incomodam", "perturbem", "perturba",
      "perturbam", "importunem", "importuna", "encham",
      "enche", "lotem", "lota", "inundem", "inunda",
      "atormentem", "atormenta", "irritem", "irrita",
      "aborrecam", "aborrece", "estressem", "estressa",
      "chateiem", "chateia", "enervem", "enerva",
      "persigam", "persegue", "pressionem", "pressiona",
      "insistam", "insiste", "insistem", "oferecam",
      "ofereca", "oferecem", "ofertem", "oferta",
      "vendam", "venda", "vendem", "mostrem", "mostra",
      "mostram", "empurrem", "empurra", "facam", "faca",
      "fazem",
    ]);
    const elementoCoord = (pos: number):
      { inicio: number; fim: number } | null => {
      if (p[pos] === "me"
        && (COORDENAVEIS_OPTOUT.has(p[pos + 1] ?? "")
          || CONJUGADOS_COORD.has(p[pos + 1] ?? ""))) {
        return { inicio: pos, fim: pos + 1 };
      }
      if (FICAR_ESTAR_COORD.has(p[pos] ?? "")) {
        const g = p[pos + 1] === "me" ? pos + 2 : pos + 1;
        return COORDENAVEIS_OPTOUT.has(p[g] ?? "")
          ? { inicio: pos, fim: g } : null;
      }
      // Continuar/voltar a é o mesmo elemento aspectual de
      // ficar/estar (reauditoria 43): tanto continuar ligando,
      // como falando / tanto voltar a ficar ligando, como
      // falando decide cada elemento na mesma cabeça, igual
      // tanto ficar ligando. Sem sinal depois não é elemento
      // (continuar fazendo comida quebra no resto/qualificador,
      // voltar a casa não coordena).
      if (["continuar", "continuarem", "continuando"]
        .includes(p[pos] ?? "")) {
        let g = pos + 1;
        if (p[g] === "a" || p[g] === "me") g++;
        if (p[g] === "me") g++;
        return COORDENAVEIS_OPTOUT.has(p[g] ?? "")
          ? { inicio: pos, fim: g } : null;
      }
      if (["voltar", "voltarem", "tornar", "tornarem"]
        .includes(p[pos] ?? "") && p[pos + 1] === "a") {
        let g = pos + 2;
        if (FICAR_ESTAR_COORD.has(p[g] ?? "")) g++;
        if (p[g] === "me") g++;
        return COORDENAVEIS_OPTOUT.has(p[g] ?? "")
          ? { inicio: pos, fim: g } : null;
      }
      if (COORDENAVEIS_OPTOUT.has(p[pos] ?? "")
        || CONJUGADOS_COORD.has(p[pos] ?? "")) {
        return { inicio: pos, fim: pos };
      }
      return null;
    };
    // Conector é sequência de palavras de ligação entre os
    // elementos (reauditorias 38/39): e/ou/nem, ou, e ainda,
    // também e, ou então, e/ou, ou/e, bem como, assim como,
    // tanto quanto/quanto, nem tampouco, então e, como
    // também, mas também — qualquer sequência dessas palavras
    // entre dois elementos coordenáveis é a mesma
    // coordenação. Sem palavra nenhuma é a barra
    // (ligando/falando): segundo elemento direto.
    const CONECTORES_COORD = new Set([
      "e", "ou", "nem", "tambem", "ainda", "entao", "bem",
      "como", "assim", "tanto", "quanto", "tampouco", "mas",
    ]);
    for (let i = 0; i < p.length; i++) {
      const primeiro = elementoCoord(i);
      if (!primeiro) continue;
      for (let j = primeiro.fim + 1;
        j < Math.min(p.length, primeiro.fim + 7); j++) {
        let k = j;
        if (CONECTORES_COORD.has(p[k] ?? "")) {
          while (k < p.length
            && CONECTORES_COORD.has(p[k])) k++;
        } else if (!elementoCoord(j)) {
          if (!complementoCoordLimpo(p[j])) break;
          continue;
        } else if (CONJUGADOS_COORD.has(p[j] ?? "")
          && !COORDENAVEIS_OPTOUT.has(p[j] ?? "")
          && !CONJUGADOS_COORD.has(p[primeiro.fim] ?? "")) {
          // Barra é elemento do mesmo tipo: conjugado solto
          // depois de infinitivo/gerúndio é substantivo
          // homógrafo, não coordenação (fazer venda/oferta
          // decide pelo objeto/menor, como sempre).
          break;
        }
        const segundo = elementoCoord(k);
        if (!segundo) break;
        // "Tanto X quanto/como Y" (reauditorias 40/42: a
        // correlativa vizinha tanto…como, com/sem vírgula, é a
        // mesma coordenação em todas as cabeças): o "tanto"
        // antes do 1º elemento é metade do conector, não
        // conteúdo da cabeça — sai das duas variantes, então
        // cada elemento decide como sinal na mesma cabeça em
        // TODAS as cabeças, igual "ligando tanto quanto
        // falando" já decidia (proibido estar, não voltem a
        // ficar e sem/nada de (de ficar ou direto) incluídas,
        // em gerúndio e infinitivo). O resto depois do 2º
        // elemento continua nas variantes, então comida/
        // escopo ali segue quebrando, e sem cabeça o positivo
        // continua fora.
        const tantoAntes = p[i - 1] === "tanto"
          && (p.slice(j, k).includes("quanto")
            || p.slice(j, k).includes("como"));
        const semTanto = (variante: string[]): string[] =>
          tantoAntes
            ? [...variante.slice(0, i - 1),
              ...variante.slice(i)]
            : variante;
        const semSegundo = semTanto([...p.slice(0, j),
          ...p.slice(segundo.fim + 1)]);
        const semPrimeiro = semTanto(
          [...p.slice(0, i), ...p.slice(k)]);
        // Profundidade limitada: coordenação tripla/quádrupla
        // decide; texto longo com muitos gerúndios não vira
        // explosão de variantes.
        if (coordProfundidade < 4
          && (trechoOptOut(semSegundo, coordProfundidade + 1)
            || trechoOptOut(semPrimeiro,
              coordProfundidade + 1))) return true;
        break;
      }
    }
  }
  // Alvo topicalizado SEM vírgula no início do trecho é o
  // mesmo alvo com vírgula (reauditoria 36), por construção:
  // comigo/conosco/com a gente/pra mim/gente/nós/ninguém/
  // a gente + resto decide como o vizinho só-alvo com vírgula
  // já decidia (o alvo entra no resto como pra mim) — comigo
  // não falem/conversem de vez, comigo parem/evitem falar,
  // pra mim/a gente não chamem encerram igual a forma com
  // vírgula e a ordem normal, em todos os verbos/cabeças.
  // Escopo já vetou acima (só comigo, comigo hoje, pra
  // gerente) e o resto recheca o qualificador; sem sinal no
  // resto (comigo vocês podem falar, a gente quer pedir)
  // continua fora como sem o alvo.
  {
    const alvoInicio = p[0] === "comigo" ? 1
      : (["pra", "para"].includes(p[0] ?? "") && p[1] === "mim") ? 2
      : (p[0] === "a" && p[1] === "gente") ? 2 : 0;
    if (alvoInicio > 0 && p.length - alvoInicio >= 2
      && trechoOptOut([...p.slice(alvoInicio), "pra", "mim"],
        coordProfundidade)) {
      return true;
    }
  }
  // Reauditoria 17 — palavra-chave de opt-out sozinha: a mensagem
  // inteira é só PARAR/SAIR/STOP (ou "quero parar/sair", com por
  // favor/obrigado/agora de preenchimento). Complemento qualquer
  // quebra: "sair de casa/pra entrega" e "para" sozinho (ambíguo)
  // seguem fora; "cancelar/cancela" sozinhos já eram desistência.
  if (p.length > 0
    && p.every((x) => ["parar", "sair", "stop", "quero", "por", "favor",
      "obrigado", "obrigada", "valeu", "agora", "ja", "mesmo",
      "totalmente"].includes(x))
    && p.some((x) => ["parar", "sair", "stop"].includes(x))) return true;
  for (let i = 0; i + 2 < p.length; i++) {
    if (ehConstrucaoIntensificadorForte(p[i], p[i + 1], p[i + 2])) {
      p.splice(i, 3, "mais");
      i = -1;
    }
  }
  // Lista/mailing/participação de compras/pedido/entrega é escopo
  // em qualquer slot (reauditoria 19: "tira meu nome da lista de
  // compras", "quero sair/fora da lista de compras" não são
  // despedida; com querer pedir junto o link volta, como sempre).
  const listaEscopoPedido = (idxLista: number): boolean =>
    ["de", "da", "do", "das", "dos"].includes(p[idxLista + 1] ?? "")
    && ["compras", "compra", "pedido", "pedidos", "entrega",
      "entregas", "preco", "precos"].includes(p[idxLista + 2] ?? "");
  const temListaEscopoDepois = (idx: number): boolean =>
    p.slice(idx + 1, idx + 7).some((x, m) =>
      ["lista", "listas", "mailing"].includes(x)
      && listaEscopoPedido(idx + 1 + m));
  // Verbo de recusa + alvo pessoal + sinal (reauditorias 22/23),
  // mesmo slot do "não quero/desejo meu histórico aí/com vocês":
  // os verbos que já valem diante do objeto (não aceito/autorizo/
  // permito/concordo/aprovo/consinto e passados, discordo, não
  // faço questão de, dispenso/recuso/rejeito e formas vizinhas —
  // nós, passado, infinitivo, gerúndio) também valem diante do
  // alvo pessoal com aí/aqui/com vocês. Reauditoria 23, mesmo
  // slot por construção: cadeia negada + infinitivo de
  // consentimento ("jamais/nunca vou aceitar/autorizar meu
  // cadastro aí", "não quero/pretendo/desejo aceitar meu nome
  // aí" — dispensar/recusar negado é o contrário e não entra),
  // cabeça não quero/pretendo/desejo diante do alvo ("não quero
  // que meu nome fique aí", "não desejo que meu histórico fique
  // com vocês", como já valia com permito/autorizo/aceito),
  // advérbio/enfático no caminho ou no resto ("dispenso
  // totalmente/completamente meu cadastro", "dispenso meu nome
  // totalmente aí", "dispenso sim meu nome aí", "não aceito meu
  // histórico aí não"), "ter" no caminho ("dispenso/recuso/
  // rejeito ter meu nome aí"), alvo cpf/rg/documento e
  // quantificador + "dado meu" ("dispenso meu cpf aí", "não
  // aceito nenhum dado meu aí", "dispenso qualquer dado meu com
  // vocês"), particípio guardado/salvo/cadastrado no resto ("não
  // quero meu nome guardado aí", "não quero meus dados guardados
  // com vocês") e alvo topicalizado antes do verbo ("meu
  // histórico aí eu não aceito", "meu nome com vocês eu
  // dispenso", "aí meu histórico eu não aceito"). Sinal e resto
  // espelham o slot do "não quero": mais/nenhum antes do alvo e
  // nenhum/lista/mailing/cadastro depois também são sinal; resto
  // só com preenchimento/enfático/guardado/lista/cadastro/grupo/
  // base/canal/sistema, então hoje/ontem/amanhã/essa semana,
  // item, motoboy/entregador, pedido anterior e lista de
  // compras/pedidos quebram em todas as formas novas. Sem sinal
  // segue fora ("não aceito/dispenso meu histórico", "dispenso
  // totalmente meu nome" não entram), positivo também ("aceito/
  // autorizo meu nome com vocês", "meu nome aí eu aceito") e
  // login continua fora do alvo (menor sem decisão). Querer
  // pedir positivo junto vence, como sempre (ehDesistencia).
  // Reauditoria 24, mesmo slot por construção: flexão futuro/
  // condicional/gerúndio do mesmo verbo de consentimento
  // ("jamais aceitarei/autorizaria meu cadastro aí", "não estou/
  // vou ficar aceitando meu nome aí", topicalizado igual),
  // cessativo/intenção + infinitivo ("deixo/paro/deixei/parei de
  // autorizar meu nome aí", "não penso em aceitar meu nome aí" —
  // negado é o contrário: "não vou deixar de autorizar" fora) e
  // advérbio comum no slot de totalmente ("dispenso de vez/de
  // uma vez por todas/pra sempre meu nome aí", "recuso meu
  // cadastro aí de vez"). A locução advérbial vira "totalmente"
  // em p (reauditoria 25, todos os slots); aqui em q só restam
  // por completo/mesmo assim. "De vez em quando" quebra o trecho.
  // Menores vizinhos: categoricamente/terminantemente/
  // mesmo assim, seja/sejam + particípio e mantido/armazenado
  // ("não quero que meu nome seja guardado/mantido aí", "meu
  // nome armazenado aí eu dispenso"). Escopo hoje/item/motoboy/
  // pedido anterior, sem sinal, positivo e contrário seguem
  // fora nas formas novas (resto limpo decide, como antes).
  const FRASES_ENFATICAS_RECUSA: string[][] = [
    ["de", "uma", "vez", "por", "todas"],
    ["uma", "vez", "por", "todas"],
    ["de", "uma", "vez"], ["de", "vez"],
    ["pra", "sempre"], ["para", "sempre"],
    ["por", "completo"], ["mesmo", "assim"],
  ];
  const q: string[] = [];
  for (let i = 0; i < p.length;) {
    const frase = FRASES_ENFATICAS_RECUSA.find((fr) =>
      fr.every((x, m) => p[i + m] === x));
    if (frase) { q.push("totalmente"); i += frase.length; }
    else { q.push(p[i]); i++; }
  }
  const temListaEscopoDepoisQ = (idx: number): boolean =>
    q.slice(idx + 1, idx + 7).some((x, m) =>
      ["lista", "listas", "mailing"].includes(x)
      && ["de", "da", "do", "das", "dos"].includes(q[idx + 2 + m] ?? "")
      && ["compras", "compra", "pedido", "pedidos", "entrega",
        "entregas", "preco", "precos"].includes(q[idx + 3 + m] ?? ""));
  const ALVOS_PESSOAIS_RECUSA = new Set([
    "historico", "historicos", "endereco", "enderecos",
    "nome", "nomes", "cadastro", "cadastros", "perfil", "perfis",
    "numero", "numeros", "ficha", "fichas", "registro", "registros",
    "assinatura", "assinaturas", "conta", "contas",
    "telefone", "telefones", "celular", "celulares",
    "zap", "whatsapp", "contato", "contatos",
    "email", "emails", "mail", "dados",
    // Inscrição é o cadastro do mesmo slot ("não quero minha
    // inscrição aí"); login não entra (menor sem decisão).
    "inscricao", "inscricoes",
    // Cpf/rg/documento (reauditoria 23, documento era menor
    // vizinho): já eram alvo direto do consentimento ("não
    // autorizo meu cpf com vocês"); agora também diante de
    // dispenso/recuso/rejeito e nas formas novas. "Dado" singular
    // é o alvo do quantificador ("nenhum/qualquer dado meu aí").
    "cpf", "rg", "documento", "documentos", "dado",
  ]);
  const ENFATICOS_RECUSA = ["totalmente", "completamente",
    "absolutamente", "inteiramente", "plenamente", "sim", "mesmo",
    "categoricamente", "terminantemente"];
  const PARTICIPIOS_RECUSA = ["guardado", "guardada", "guardados",
    "guardadas", "salvo", "salva", "salvos", "salvas",
    "cadastrado", "cadastrada", "cadastrados", "cadastradas",
    "inscrito", "inscrita", "inscritos", "inscritas",
    "registrado", "registrada", "registrados", "registradas",
    "mantido", "mantida", "mantidos", "mantidas",
    "armazenado", "armazenada", "armazenados", "armazenadas"];
  const FICAR_RECUSA = ["permaneca", "permanecam", "permanecer",
    "permanecendo", "continue", "continuem", "continuar",
    "continuando", "continua", "continuam"];
  const INF_CONSENTIMENTO = ["aceitar", "autorizar", "permitir",
    "concordar", "aprovar", "consentir"];
  // Cabeça pensar flexionada (reauditoria 25): penso/pensei/
  // pensando/pensava em + infinitivo de consentimento — "nunca/
  // jamais pensei em aceitar/autorizar meu nome aí", "não pensei
  // em autorizar meu cadastro aí", topicalizado igual. Positivo
  // ("pensei em aceitar meu nome aí") segue fora.
  const PENSAR_RECUSA = ["penso", "pensei", "pensando", "pensava",
    "pensamos", "pensar", "pensaria", "pensarei"];
  // Estar flexionado + gerúndio (reauditoria 25, menor vizinho):
  // "não estarei aceitando meu nome aí", "jamais estarei
  // autorizando meu cadastro com vocês", topicalizado igual.
  const ESTAR_RECUSA = ["estou", "esta", "estamos", "estao",
    "estarei", "estara", "estaremos", "estarao",
    "estaria", "estariamos", "estava", "estavamos"];
  // Caminho entre a cabeça e o alvo: só preenchimento, enfático,
  // particípio, ficar/permanecer, ter/receber, infinitivo de
  // consentimento ("recuso aceitar meu nome aí") e negação
  // enfática ("dispenso não meu nome aí"); item/terceiro/hoje no
  // meio quebra.
  const caminhoRecusa = (x: string): boolean =>
    PREENCHIMENTO_OPTOUT.has(x) || ENFATICOS_RECUSA.includes(x)
    || PARTICIPIOS_RECUSA.includes(x) || FICAR_RECUSA.includes(x)
    || INF_CONSENTIMENTO.includes(x) || NEGACOES_QUER_PEDIR.has(x)
    || ["ter", "receber", "eu", "seja", "sejam", "ser"].includes(x);
  const restoRecusaLimpo = (resto: string[]): boolean =>
    resto.every((x) => PREENCHIMENTO_OPTOUT.has(x)
      || ENFATICOS_RECUSA.includes(x)
      || PARTICIPIOS_RECUSA.includes(x) || FICAR_RECUSA.includes(x)
      || NEGACOES_QUER_PEDIR.has(x)
      || ["seja", "sejam", "ser"].includes(x)
      || ["lista", "listas", "mailing", "cadastro", "cadastros",
        "grupo", "base", "canal", "sistema"].includes(x));
  const alvoPessoalRecusaEm = (inicio: number): boolean => {
    for (let k = inicio; k < Math.min(q.length, inicio + 7); k++) {
      if (ALVOS_PESSOAIS_RECUSA.has(q[k])) {
        const resto = q.slice(k + 1);
        const sinalAntes = q.slice(inicio, k).some((x) =>
          ["mais", "nenhum", "nenhuma"].includes(x));
        return (sinalAntes || resto.some((x) =>
            ["ai", "aqui", "voces", "voce", "nenhum", "nenhuma",
              "lista", "listas", "mailing", "cadastro"].includes(x)))
          && !temListaEscopoDepoisQ(k)
          && restoRecusaLimpo(resto);
      }
      if (!caminhoRecusa(q[k])) return false;
    }
    return false;
  };
  const GERUNDIOS_CONSENTIMENTO = ["aceitando", "autorizando",
    "permitindo", "concordando", "aprovando", "consentindo"];
  const VERBOS_RECUSA_NEGADOS = new Set([
    "aceito", "autorizo", "permito", "concordo", "aprovo",
    "aceitei", "autorizei", "permiti", "concordei", "aprovei",
    "aceitamos", "autorizamos", "permitimos", "concordamos",
    "aprovamos",
    "consinto", "consentir", "consentindo", "consenti", "consentimos",
    // Futuro/condicional/gerúndio do mesmo verbo (reauditoria 24):
    // "jamais aceitarei/autorizaria meu cadastro aí", "não
    // aceitando meu nome aí" (com estar/ficar, na cadeia).
    "aceitarei", "autorizarei", "permitirei", "concordarei",
    "aprovarei", "consentirei",
    "aceitaremos", "autorizaremos", "permitiremos", "concordaremos",
    "aprovaremos", "consentiremos",
    "aceitaria", "autorizaria", "permitiria", "concordaria",
    "aprovaria", "consentiria",
    "aceitariamos", "autorizariamos", "permitiriamos",
    "concordariamos", "aprovariamos", "consentiriamos",
    // Imperfeito do mesmo verbo (reauditoria 25, menor vizinho):
    // "não aceitava meu nome aí", "jamais autorizava meu cadastro
    // aí", topicalizado igual. Positivo segue fora.
    "aceitava", "autorizava", "permitia", "concordava",
    "aprovava", "consentia",
    "aceitavamos", "autorizavamos", "permitiamos",
    "concordavamos", "aprovavamos", "consentiamos",
    ...GERUNDIOS_CONSENTIMENTO,
  ]);
  const VERBOS_RECUSA_DIRETOS = new Set([
    "dispenso", "dispensando", "dispensamos", "dispensei", "dispensar",
    "recuso", "recusar", "recusando", "recusei", "recusamos",
    "rejeito", "rejeita", "rejeitar", "rejeitando", "rejeitei",
    "rejeitamos",
    "discordo", "discordando",
    // Futuro/condicional direto, mesmo slot: "dispensarei/
    // recusaria meu nome aí" (negado é o contrário, como sempre).
    "dispensarei", "recusarei", "rejeitarei", "discordarei",
    "dispensaremos", "recusaremos", "rejeitaremos",
    "dispensaria", "recusaria", "rejeitaria", "discordaria",
    // Imperfeito direto, mesmo slot: "dispensava meu nome aí"
    // (negado continua o contrário: "não dispensava meu nome aí"
    // fora, como "não dispenso").
    "dispensava", "recusava", "rejeitava", "discordava",
  ]);
  // Cessativo + infinitivo de consentimento (reauditoria 24):
  // "deixo/paro/deixei/parei/deixarei de autorizar meu nome aí".
  // Negado é o contrário ("não deixo/vou deixar de autorizar").
  const CESSATIVOS_RECUSA = ["deixo", "deixei", "deixamos",
    "deixando", "deixar", "deixarei", "deixaria", "deixa",
    "deixava", "deixavamos",
    "paro", "parei", "paramos", "parando", "parar", "pararei",
    "pararia", "para", "pare", "parem", "parava", "paravamos"];
  const INF_DIRETO_RECUSA = ["dispensar", "recusar", "rejeitar"];
  const GERUNDIOS_DIRETOS = ["dispensando", "recusando",
    "rejeitando", "discordando"];
  // Depois de uma cabeça cessativa: (enfático/agora/já) de +
  // infinitivo de consentimento; devolve o índice depois do
  // infinitivo ou -1. Agora/já é preenchimento comum da fala no
  // slot (reauditoria 25): "deixo agora/já de autorizar meu nome
  // aí", "paro agora de aceitar meu cadastro aí", topicalizado
  // igual; negado continua o contrário.
  const fimCessativoRecusa = (inicio: number): number => {
    const puloCessativo = (x: string): boolean =>
      ENFATICOS_RECUSA.includes(x)
      || ["mais", "agora", "ja"].includes(x);
    let k = inicio;
    while (k < q.length && puloCessativo(q[k])) k++;
    if (q[k] !== "de") return -1;
    k++;
    while (k < q.length && puloCessativo(q[k])) k++;
    return INF_CONSENTIMENTO.includes(q[k] ?? "") ? k + 1 : -1;
  };
  const negadoAntesRecusa = (i: number): boolean =>
    q.slice(Math.max(0, i - 3), i).some((x) =>
      NEGACOES_QUER_PEDIR.has(x));
  const CABECA_QUERER_RECUSA = ["quero", "queria", "querendo",
    "querer", "pretendo", "pretendia", "desejo", "desejava"];
  // Depois de vou/quero/pretendo/desejo negado: infinitivo de
  // consentimento + alvo ("não vou/quero aceitar meu nome aí",
  // "não vou querer autorizar meu cadastro com vocês"), pulando
  // mais/enfático no meio.
  const cadeiaInfinitivoRecusa = (inicio: number): boolean => {
    let k = inicio;
    while (k < q.length && ((PREENCHIMENTO_OPTOUT.has(q[k])
        && !["ficar", "estar"].includes(q[k]))
      || ENFATICOS_RECUSA.includes(q[k]))) k++;
    if (INF_CONSENTIMENTO.includes(q[k] ?? "")) {
      return alvoPessoalRecusaEm(k + 1);
    }
    // Menor da reauditoria 26: deixar + alvo pessoal na cadeia
    // negada/pensar é o mesmo slot ("nunca pensei em deixar meu
    // nome aí", "não quero/vou deixar meu cadastro com vocês").
    // "Deixar de + infinitivo" é o cessativo contrário e NÃO
    // entra ("não quero/vou deixar de autorizar meu nome aí",
    // "não pensei em deixar de aceitar meu nome aí" seguem fora);
    // positivo ("pensei em deixar meu nome aí") e sem sinal
    // ("nunca pensei em deixar meu nome") também seguem fora —
    // quem decide é a negação da cabeça + o sinal do alvo.
    if (q[k] === "deixar") {
      if (q[k + 1] === "de"
        && [...INF_CONSENTIMENTO, ...INF_DIRETO_RECUSA]
          .includes(q[k + 2] ?? "")) return false;
      return alvoPessoalRecusaEm(k + 1);
    }
    if (CABECA_QUERER_RECUSA.includes(q[k] ?? "")) {
      return alvoPessoalRecusaEm(k + 1)
        || cadeiaInfinitivoRecusa(k + 1);
    }
    // Gerúndio com ficar/estar na cadeia negada: "não vou ficar/
    // estar aceitando meu nome aí", "jamais vou estar
    // autorizando meu cadastro aí".
    if (["ficar", "estar"].includes(q[k] ?? "")) {
      let m = k + 1;
      while (m < q.length && (PREENCHIMENTO_OPTOUT.has(q[m])
        || ENFATICOS_RECUSA.includes(q[m]))) m++;
      return GERUNDIOS_CONSENTIMENTO.includes(q[m] ?? "")
        && alvoPessoalRecusaEm(m + 1);
    }
    // Intenção na cadeia: "não estou pensando em aceitar meu
    // nome aí" (pensando/penso + em + infinitivo).
    if (PENSAR_RECUSA.includes(q[k] ?? "")) {
      return cadeiaInfinitivoRecusa(k + 1);
    }
    return false;
  };
  for (let i = 0; i < q.length; i++) {
    if (NEGACOES_QUER_PEDIR.has(q[i])) {
      for (let j = i + 1; j < Math.min(q.length, i + 6); j++) {
        if (VERBOS_RECUSA_NEGADOS.has(q[j])) {
          if (alvoPessoalRecusaEm(j + 1)) return true;
          break;
        }
        // "não faço questão do meu histórico aí", mesmo slot do
        // "não faço questão de oferta".
        if (q[j] === "faco" && q[j + 1] === "questao") {
          if (alvoPessoalRecusaEm(j + 2)) return true;
          break;
        }
        // Cabeça não quero/pretendo/desejo diante do alvo e da
        // cadeia com infinitivo: "não quero meu nome guardado
        // aí", "não quero que meu nome fique aí", "não pretendo/
        // desejo aceitar meu nome aí".
        if (CABECA_QUERER_RECUSA.includes(q[j])) {
          if (alvoPessoalRecusaEm(j + 1)
            || cadeiaInfinitivoRecusa(j + 1)) return true;
          break;
        }
        // Cadeia negada com vou/voltar: "jamais/nunca vou
        // aceitar/autorizar meu cadastro aí", "não vou mais
        // aceitar meu histórico aí", "não volto a autorizar meu
        // nome com vocês".
        if (["vou", "voltar"].includes(q[j])) {
          if (cadeiaInfinitivoRecusa(j + 1)) return true;
          break;
        }
        // Gerúndio com estar e intenção negada (reauditoria 24):
        // "não estou aceitando meu nome aí", "não estou pensando
        // em aceitar meu nome aí", "não/jamais penso em aceitar/
        // autorizar meu nome aí".
        if (ESTAR_RECUSA.includes(q[j])) {
          // "não estarei mais aceitando meu nome aí" (reaud. 25).
          let k = j + 1;
          while (ENFATICOS_RECUSA.includes(q[k] ?? "")
            || q[k] === "mais") k++;
          if (GERUNDIOS_CONSENTIMENTO.includes(q[k] ?? "")
            && alvoPessoalRecusaEm(k + 1)) return true;
          if (q[k] === "pensando"
            && cadeiaInfinitivoRecusa(k + 1)) return true;
          break;
        }
        if (PENSAR_RECUSA.includes(q[j])) {
          if (cadeiaInfinitivoRecusa(j + 1)) return true;
          break;
        }
        if (!PREENCHIMENTO_OPTOUT.has(q[j])
          && !ENFATICOS_RECUSA.includes(q[j]) && q[j] !== "eu") break;
      }
    }
    // Direto sem negação: "dispenso/recuso/rejeito/discordo meu
    // nome aí". Negado é o contrário ("não dispenso/recuso/
    // discordo meu nome aí") e não entra neste slot.
    if (VERBOS_RECUSA_DIRETOS.has(q[i])
      && !negadoAntesRecusa(i)
      && alvoPessoalRecusaEm(i + 1)) return true;
    // Cessativo sem negação (reauditoria 24): "deixo/paro/
    // deixei/parei de autorizar meu nome aí", também com vou/
    // quero/pretendo/desejo na frente ("vou/quero deixar de
    // autorizar meu nome aí"). Negado é o contrário e não entra
    // ("não vou deixar de autorizar meu nome aí").
    if (!negadoAntesRecusa(i)) {
      if (CESSATIVOS_RECUSA.includes(q[i])) {
        const fim = fimCessativoRecusa(i + 1);
        if (fim > 0 && alvoPessoalRecusaEm(fim)) return true;
      }
      if (["vou", ...CABECA_QUERER_RECUSA].includes(q[i])
        && CESSATIVOS_RECUSA.includes(q[i + 1] ?? "")) {
        const fim = fimCessativoRecusa(i + 2);
        if (fim > 0 && alvoPessoalRecusaEm(fim)) return true;
      }
    }
  }
  // Alvo topicalizado antes do verbo (reauditoria 23): "meu
  // histórico aí eu não aceito", "meu nome com vocês eu dispenso",
  // "aí meu histórico eu não aceito", "meus dados aí eu dispenso".
  // Antes do alvo só preenchimento/saudação/enfático; entre alvo e
  // verbo só sinal (aí/aqui/com vocês/lista) e preenchimento —
  // hoje/item/motoboy/pedido no meio ou depois do verbo quebra;
  // sem sinal ("meu nome eu dispenso") e positivo ("meu nome aí
  // eu aceito") seguem fora, e negado direto é o contrário ("meu
  // nome aí eu não dispenso").
  const cabecaRecusaEm = (j: number): number => {
    // Devolve o índice logo depois da cabeça, ou -1. Complemento
    // ter/receber/infinitivo colado na cabeça é consumido ("meu
    // nome aí eu não quero aceitar", "meu nome aí eu dispenso
    // ter"); o resto depois dele decide.
    const comComplemento = (fim: number): number => {
      let k = fim;
      while (k < q.length && (ENFATICOS_RECUSA.includes(q[k])
        || q[k] === "mais")) k++;
      return ["ter", "receber", ...INF_CONSENTIMENTO]
        .includes(q[k] ?? "") ? k + 1 : fim;
    };
    // Negado direto é o contrário também topicalizado ("meu nome
    // aí eu não dispenso/recuso").
    if (VERBOS_RECUSA_DIRETOS.has(q[j] ?? "")) {
      return negadoAntesRecusa(j) ? -1 : comComplemento(j + 1);
    }
    // Cessativo topicalizado (reauditoria 24): "meu nome aí eu
    // deixo/paro de autorizar", "meu nome aí eu vou/quero deixar
    // de autorizar", "meu nome aí eu vou dispensar". Negado é o
    // contrário ("meu nome aí eu não vou deixar de autorizar").
    if (CESSATIVOS_RECUSA.includes(q[j] ?? "")) {
      return negadoAntesRecusa(j) ? -1 : fimCessativoRecusa(j + 1);
    }
    if (["vou", ...CABECA_QUERER_RECUSA].includes(q[j] ?? "")
      && !negadoAntesRecusa(j)) {
      // "meu nome aí eu vou agora deixar de autorizar" (reaud. 25).
      let k = j + 1;
      while (["agora", "ja", "mais"].includes(q[k] ?? "")
        || ENFATICOS_RECUSA.includes(q[k] ?? "")) k++;
      if (CESSATIVOS_RECUSA.includes(q[k] ?? "")) {
        return fimCessativoRecusa(k + 1);
      }
      if (q[j] === "vou" && INF_DIRETO_RECUSA.includes(q[k] ?? "")) {
        return k + 1;
      }
      if (q[j] === "vou" && ["ficar", "estar"].includes(q[k] ?? "")
        && GERUNDIOS_DIRETOS.includes(q[k + 1] ?? "")) return k + 2;
    }
    if (ESTAR_RECUSA.includes(q[j] ?? "")
      && !negadoAntesRecusa(j)
      && GERUNDIOS_DIRETOS.includes(q[j + 1] ?? "")) return j + 2;
    if (!NEGACOES_QUER_PEDIR.has(q[j] ?? "")) return -1;
    for (let m = j + 1; m < Math.min(q.length, j + 5); m++) {
      if (VERBOS_RECUSA_NEGADOS.has(q[m])
        || CABECA_QUERER_RECUSA.includes(q[m])) return comComplemento(m + 1);
      if (q[m] === "faco" && q[m + 1] === "questao") return m + 2;
      // "meu nome aí eu não estou aceitando/pensando em aceitar",
      // "meu nome aí eu não penso em aceitar".
      if (ESTAR_RECUSA.includes(q[m])) {
        let g = m + 1;
        while (ENFATICOS_RECUSA.includes(q[g] ?? "")
          || q[g] === "mais") g++;
        if (GERUNDIOS_CONSENTIMENTO.includes(q[g] ?? "")) return g + 1;
        if (q[g] === "pensando") {
          let k = g + 1;
          while (k < q.length && (PREENCHIMENTO_OPTOUT.has(q[k])
            || ENFATICOS_RECUSA.includes(q[k]))) k++;
          // Deixar + alvo topicalizado igual ("meu nome aí eu
          // não estou pensando em deixar"); resto limpo decide,
          // "deixar de autorizar" no resto quebra.
          return [...INF_CONSENTIMENTO, "deixar"]
            .includes(q[k] ?? "") ? k + 1 : -1;
        }
        return -1;
      }
      if (PENSAR_RECUSA.includes(q[m])) {
        let k = m + 1;
        while (k < q.length && (PREENCHIMENTO_OPTOUT.has(q[k])
          || ENFATICOS_RECUSA.includes(q[k]))) k++;
        return [...INF_CONSENTIMENTO, "deixar"]
          .includes(q[k] ?? "") ? k + 1 : -1;
      }
      if (["vou", "voltar"].includes(q[m])) {
        let k = m + 1;
        while (k < q.length && ((PREENCHIMENTO_OPTOUT.has(q[k])
            && !["ficar", "estar"].includes(q[k]))
          || ENFATICOS_RECUSA.includes(q[k]))) k++;
        if ([...INF_CONSENTIMENTO, "deixar"].includes(q[k] ?? "")
          || CABECA_QUERER_RECUSA.includes(q[k] ?? "")) return k + 1;
        // "meu nome aí eu não vou pensar em aceitar" (reaud. 25).
        if (PENSAR_RECUSA.includes(q[k] ?? "")) {
          let t = k + 1;
          while (t < q.length && (PREENCHIMENTO_OPTOUT.has(q[t])
            || ENFATICOS_RECUSA.includes(q[t]))) t++;
          return [...INF_CONSENTIMENTO, "deixar"]
            .includes(q[t] ?? "") ? t + 1 : -1;
        }
        // "meu nome aí eu não vou ficar/estar aceitando".
        if (["ficar", "estar"].includes(q[k] ?? "")
          && GERUNDIOS_CONSENTIMENTO.includes(q[k + 1] ?? "")) {
          return k + 2;
        }
        return -1;
      }
      if (!PREENCHIMENTO_OPTOUT.has(q[m])
        && !ENFATICOS_RECUSA.includes(q[m]) && q[m] !== "eu") return -1;
    }
    return -1;
  };
  for (let k = 0; k < q.length; k++) {
    if (!ALVOS_PESSOAIS_RECUSA.has(q[k])) continue;
    const antes = q.slice(0, k);
    if (!antes.every((x) => caminhoRecusa(x)
      || ["oi", "ola", "bom", "boa", "dia", "tarde", "noite",
        "entao", "olha", "veja", "sabe"].includes(x))) continue;
    const sinalAntes = antes.some((x) =>
      ["ai", "aqui", "voces", "voce", "nenhum", "nenhuma", "mais",
        "lista", "listas", "mailing"].includes(x));
    for (let j = k + 1; j < Math.min(q.length, k + 8); j++) {
      const fimCabeca = cabecaRecusaEm(j);
      if (fimCabeca >= 0) {
        const sinalEntre = q.slice(k + 1, j).some((x) =>
          ["ai", "aqui", "voces", "voce", "nenhum", "nenhuma",
            "lista", "listas", "mailing", "cadastro"].includes(x));
        // Cabeça com infinitivo/quero depois do vou ainda pede o
        // alvo já topicalizado: resto depois da cabeça é só
        // preenchimento/enfático ("meu nome aí eu não vou aceitar
        // não"); hoje/item depois quebra.
        if ((sinalAntes || sinalEntre)
          && !temListaEscopoDepoisQ(k)
          && restoRecusaLimpo(q.slice(fimCabeca))) return true;
        break;
      }
      if (!caminhoRecusa(q[j])
        && !["lista", "listas", "mailing", "cadastro", "cadastros",
          "grupo", "base", "canal", "sistema"].includes(q[j])) break;
    }
  }
  // "me descadastra/desinscreve" / "quero sair da lista" / "me deixa em paz"
  if (p.some((x) => x.startsWith("descadastr")
    || x.startsWith("desinscrev"))) return true;
  // Sair + alvo de conversa: "quero sair disso/do grupo/da conversa/
  // da lista/da base/do cadastro/do sistema/do canal". Sair p/ outro
  // lugar ("sair pra entrega") não entra. Reauditoria 14: canal meu
  // no mesmo slot ("sai do meu zap/whatsapp/número/celular/
  // telefone"); alvo de terceiro quebra ("sai do zap/número do
  // motoboy") e "sai daqui motoboy" é sobre o terceiro, não opt-out
  // de quem fala. Menores "sai da minha vida"/"some daqui"/
  // "desaparece daqui" seguem fora (sem alvo de conversa/canal).
  for (let i = 0; i < p.length; i++) {
    if (!["sair", "sai", "saia", "saiam"].includes(p[i])) continue;
    for (let j = i + 1; j < Math.min(p.length, i + 5); j++) {
      if (["lista", "mailing", "grupo", "conversa", "disso", "nisso", "dai", "daqui",
        "whatsapp", "zap", "numero", "celular", "telefone", "base",
        "cadastro", "sistema", "canal", "inscricao",
        // "quero sair dessa participação" (reauditoria 19).
        "participacao", "participacoes"].includes(p[j])) {
        if (["lista", "listas", "mailing", "participacao",
            "participacoes"].includes(p[j])
          && listaEscopoPedido(j)) break;
        const depoisAlvo = p.slice(j + 1, j + 5);
        const terceiroDepois = depoisAlvo.some((y) =>
          ["motoboy", "entregador", "atendente"].includes(y));
        if (terceiroDepois
          && (["dai", "daqui"].includes(p[j])
            || depoisAlvo.some((y) => ["de", "do", "da"].includes(y)))) break;
        return true;
      }
      // "quero sair de vez/logo/definitivamente da base/canal":
      // de vez/logo/definitivamente é preenchimento.
      if (!PREENCHIMENTO_OPTOUT.has(p[j])
        && !["vez", "logo", "definitivamente"].includes(p[j])) break;
    }
  }
  // Romper contato/relação (reauditoria 14): "rompo/rompe/romper
  // contato (com vocês/comigo)", "quero romper contato", "rompo
  // relação com vocês". Terceiro/item depois quebra ("rompo contato
  // com o motoboy", "romper contato com o pedido anterior").
  // Reauditoria 15: romper direto com vocês, sem objeto — "rompi/
  // rompemos com vocês", "rompi com essa pizzaria". Terceiro/hoje
  // depois quebra ("rompi com o motoboy", "rompi hoje").
  for (let i = 0; i < p.length; i++) {
    if (!["rompo", "rompe", "rompem", "romper", "rompendo", "rompi",
      "rompeu", "rompemos", "romperam",
      // Rompam/quebrar (reauditoria 19), mesmo slot: "rompam o
      // contato comigo", "quebra esse contato comigo". Contato com
      // motoboy/pedido quebra no resto limpo.
      "rompa", "rompam",
      "quebra", "quebre", "quebrem", "quebrar", "quebrando",
      "quebrei", "quebramos",
      // Passado (reauditoria 21): "rompeu/quebrou a parceria entre
      // nós/com vocês". Terceiro/pedido depois quebra no resto.
      "quebrou", "quebraram"].includes(p[i])) continue;
    const restoRomper = p.slice(i + 1);
    if (restoRomper.some((x) => ["voces", "voce", "comigo", "pizzaria",
        "loja"].includes(x))
      && restoRomper.every((x) => PREENCHIMENTO_OPTOUT.has(x)
        || ["comigo", "pizzaria", "loja", "vez", "assim"].includes(x))) return true;
    for (let j = i + 1; j < Math.min(p.length, i + 5); j++) {
      if (["contato", "contatos", "relacao", "relacoes",
        "vinculo", "vinculos", "ligacao", "ligacoes",
        // "rompam a parceria comigo" (reauditoria 20).
        "parceria", "parcerias"].includes(p[j])) {
        if (p.slice(j + 1).every((x) => PREENCHIMENTO_OPTOUT.has(x)
          || ["comigo", "pizzaria", "loja", "vez", "assim",
            // "rompeu a parceria entre nós/a gente" (reauditoria 21).
            "entre", "nos", "gente", "comercial", "comerciais"]
            .includes(x))) {
          return true;
        }
        break;
      }
      if (!PREENCHIMENTO_OPTOUT.has(p[j]) && p[j] !== "vez") break;
    }
  }
  // Relação/vínculo/ligação/contato (reauditorias 15/16, mesmo slot
  // por construção): verbo de fim + substantivo ("acabou qualquer
  // relação com vocês", "encerrei minha relação/vínculo", "cortei
  // relação/o vínculo", "acabou minha ligação com vocês", "terminei
  // minha relação"), substantivo + fim ("relação/vínculo acabou/
  // encerrada") e negado tenho/mantenho ("não tenho (mais) relação/
  // vínculo/ligação (com vocês)", "não mantenho relação/vínculo/
  // contato"). Ligação exige sinal de vocês/loja/nenhum no resto:
  // ligação telefônica sozinha ("acabou a ligação", "não tenho
  // ligação pra fazer") não entra. Terceiro/pedido anterior depois
  // quebra ("acabou a ligação/relação com o motoboy", "não tenho
  // relação com o pedido anterior").
  const SUBST_RELACAO = ["relacao", "relacoes", "vinculo", "vinculos",
    "ligacao", "ligacoes", "contato", "contatos",
    // Parceria (reauditoria 20), mesmo sujeito de relação/vínculo:
    // "acabou a parceria entre nós", "terminou a parceria com
    // vocês", "parceria encerrada". Terceiro/pedido depois quebra
    // no resto limpo.
    "parceria", "parcerias"];
  const restoRelacaoOk = (inicio: number, subst: string): boolean => {
    const resto = p.slice(inicio);
    if (!resto.every((x) => PREENCHIMENTO_OPTOUT.has(x)
      || ["comigo", "pizzaria", "loja", "nenhum", "nenhuma", "algum",
        "alguma", "assim", "vez",
        // "acabou a relação/o vínculo entre nós/a gente", "acabou
        // nossa relação comercial" (reauditoria 19). Terceiro/
        // pedido depois quebra; ligação continua exigindo sinal
        // de vocês/loja/nenhum (telefônica fora).
        "entre", "nos", "gente", "comercial", "comerciais"]
        .includes(x))) return false;
    if (["ligacao", "ligacoes"].includes(subst)) {
      return resto.some((x) => ["voces", "voce", "pizzaria", "loja",
        "nenhum", "nenhuma", "algum", "alguma"].includes(x));
    }
    return true;
  };
  for (let i = 0; i < p.length; i++) {
    if (["acabou", "acabaram", "encerra", "encerre", "encerrem",
      "encerrar", "encerrei", "encerramos", "encerrou",
      "cortei", "cortamos", "cortou", "corta", "corte", "cortem",
      "cortar", "terminei", "terminamos", "terminou", "termina",
      "termine", "terminem", "terminar"].includes(p[i])) {
      for (let j = i + 1; j < Math.min(p.length, i + 5); j++) {
        if (SUBST_RELACAO.includes(p[j])) {
          if (restoRelacaoOk(j + 1, p[j])) return true;
          break;
        }
        if (!PREENCHIMENTO_OPTOUT.has(p[j]) && p[j] !== "vez") break;
      }
    }
    if (SUBST_RELACAO.includes(p[i])
      && ["acabou", "encerrada", "encerrado", "terminou", "terminada",
        "terminado", "cortada", "cortado"].includes(p[i + 1] ?? "")
      && restoRelacaoOk(i + 2, p[i])) return true;
    // Parceria/relação invertida (reauditoria 21): substantivo +
    // complemento (com vocês/entre nós/a gente/comigo/pizzaria) +
    // fim — "parceria com vocês acabou/terminou", "parceria entre
    // nós acabou", "nossa parceria com vocês acabou", "parceria
    // chegou ao fim". Terceiro/pedido no meio ou depois quebra
    // ("parceria com o motoboy acabou", "parceria do pedido
    // acabou"); ligação continua exigindo sinal (telefônica fora).
    if (SUBST_RELACAO.includes(p[i])) {
      for (let j = i + 1; j < Math.min(p.length, i + 7); j++) {
        const fimInvertido = ["acabou", "acabaram", "terminou",
            "terminaram", "encerrou", "encerraram", "rompeu",
            "quebrou", "cortou", "encerrada", "encerrado",
            "terminada", "terminado"].includes(p[j])
          || (p[j] === "fim" && p.slice(i + 1, j).some((x) =>
            ["chegou", "atingiu"].includes(x)));
        if (fimInvertido) {
          // Resto limpo; ligação exige sinal de vocês/loja/entre
          // no complemento ou no resto (telefônica fora).
          if (p.slice(j + 1).every((x) => PREENCHIMENTO_OPTOUT.has(x)
              || ["comigo", "pizzaria", "loja", "nenhum", "nenhuma",
                "algum", "alguma", "assim", "vez", "entre", "nos",
                "gente", "comercial", "comerciais"].includes(x))
            && (!["ligacao", "ligacoes"].includes(p[i])
              || p.slice(i + 1).some((x) => ["voces", "voce",
                "pizzaria", "loja", "entre", "nenhum", "nenhuma"]
                .includes(x)))) return true;
          break;
        }
        if (!PREENCHIMENTO_OPTOUT.has(p[j])
          && !["entre", "nos", "gente", "comigo", "pizzaria", "loja",
            "comercial", "comerciais", "chegou", "atingiu", "ao"]
            .includes(p[j])) break;
      }
    }
    // Fim da parceria/relação (reauditoria 21): "fim da parceria
    // (com vocês/entre nós)", "é o fim da parceria", "quero o fim
    // da parceria com vocês", "chegou ao fim nossa parceria".
    // Terceiro/pedido depois quebra no resto; "fim do pedido" não
    // tem substantivo de relação e "fim da ligação" sem sinal de
    // vocês/entre segue telefônica fora.
    if (p[i] === "fim") {
      for (let j = i + 1; j < Math.min(p.length, i + 5); j++) {
        if (SUBST_RELACAO.includes(p[j])) {
          if (restoRelacaoOk(j + 1, p[j])) return true;
          break;
        }
        if (!PREENCHIMENTO_OPTOUT.has(p[j])) break;
      }
    }
    if (NEGACOES_QUER_PEDIR.has(p[i])) {
      for (let j = i + 1; j < Math.min(p.length, i + 5); j++) {
        if (["tenho", "temos", "mantenho", "mantemos", "mantem",
          "possuo", "possuimos"].includes(p[j])) {
          for (let k = j + 1; k < Math.min(p.length, j + 5); k++) {
            if (SUBST_RELACAO.includes(p[k])) {
              if (restoRelacaoOk(k + 1, p[k])) return true;
              break;
            }
            if (!PREENCHIMENTO_OPTOUT.has(p[k])) break;
          }
          break;
        }
        if (!PREENCHIMENTO_OPTOUT.has(p[j])) break;
      }
    }
  }
  // Fora da lista: "me coloca/põe/deixa/mantém fora da lista (da
  // base/do canal/do grupo)", "quero ficar/permanecer/estar fora da
  // lista". Com "quero pedir" junto o pedir positivo vence (ex.:
  // fora da lista de espera, quero pedir). "Me coloca na lista" sem
  // "fora" não entra.
  for (let i = 0; i < p.length; i++) {
    if (p[i] !== "fora") continue;
    const idxFora = p.slice(i + 1, i + 5).findIndex((y) =>
      ["lista", "listas", "mailing", "base", "canal", "grupo", "cadastro",
        "sistema", "disso", "nisso"].includes(y));
    if (idxFora < 0) continue;
    if (["lista", "listas", "mailing"].includes(p[i + 1 + idxFora])
      && listaEscopoPedido(i + 1 + idxFora)) continue;
    // Verbo colado no "fora" ("me coloca fora", "quero ficar fora");
    // item no meio ("deixa a coca fora da lista") não entra.
    const VERBOS_FORA = ["coloca", "coloque", "coloquem", "colocar",
      "poe", "ponha", "ponham", "por", "deixa", "deixe", "deixem",
      "deixar", "mantem", "mantenha", "mantenham", "manter",
      "fica", "ficar", "ficando", "permanecer", "permaneca",
      "estar", "estou", "to", "quero", "queria", "prefiro",
      "preferia"];
    for (let k = i - 1; k >= Math.max(0, i - 5); k--) {
      if (!VERBOS_FORA.includes(p[k])) continue;
      // Alvo pessoal no meio (reauditoria 21): "deixem/quero meu
      // nome fora dessa lista". Item no meio continua quebrando.
      if (p.slice(k + 1, i).every((x) =>
        ["bem", "me", "eu", "logo", "de", "vez", "totalmente",
          "meu", "minha", "meus", "minhas", "nome", "numero",
          "contato", "cadastro"].includes(x))) return true;
      break;
    }
    // Nome/número fora da lista sem verbo (reauditoria 21): "meu
    // nome fora dessa lista", "nome fora da lista". Item antes
    // ("coca fora da lista") não tem alvo pessoal e não entra;
    // lista de compras já quebrou acima.
    if (p.slice(Math.max(0, i - 3), i).some((x) =>
        ["nome", "numero", "contato", "cadastro"].includes(x))
      && p.slice(Math.max(0, i - 3), i).every((x) =>
        ["meu", "minha", "meus", "minhas", "o", "a", "nome",
          "numero", "contato", "cadastro"].includes(x))) return true;
  }
  // "Esquece/esqueçam de mim", "me esquece/esqueçam": esquecer da
  // pessoa é sair. Item depois ("esquece a coca") não entra aqui
  // (alvo de remoção cobre "esquece meu número").
  for (let i = 0; i < p.length; i++) {
    if (!["esquece", "esqueca", "esquecam", "esquecer", "esquecendo"]
      .includes(p[i])) continue;
    if (p[i - 1] === "me") return true;
    const resto = p.slice(i + 1, i + 5);
    if (resto.includes("mim")
      && resto.slice(0, resto.indexOf("mim"))
        .every((x) => ["de", "por", "favor"].includes(x))) return true;
    // "esquece/esqueçam que eu existo".
    if (resto.includes("existo")
      && resto.slice(0, resto.indexOf("existo"))
        .every((x) => ["que", "eu", "por", "favor"].includes(x))) return true;
  }
  // "Me deixa/deixem em paz" e, reauditoria 13, alvo pessoal no
  // meio: "deixa/deixem meu número/telefone/whatsapp/zap/celular/
  // contato/dados em paz" (sossegado/quieto/tranquilo mesmo slot).
  // Item no meio quebra: "deixa meu pedido em paz" não entra.
  for (let i = 0; i < p.length; i++) {
    if (!["deixa", "deixe", "deixar", "deixem"].includes(p[i])) continue;
    for (let j = i + 1; j < Math.min(p.length, i + 8); j++) {
      if (p[j] === "em" && p[j + 1] === "paz") return true;
      if (["sossegado", "sossegada", "quieto", "quieta",
        "tranquilo", "tranquila"].includes(p[j])
        && p.slice(i + 1, j).some((x) =>
          ["numero", "telefone", "whatsapp", "zap", "celular",
            "contato", "dados", "email", "mail"].includes(x))) return true;
      // "deixa/deixem eu em paz" (reauditoria 17): eu é
      // preenchimento só neste slot ("deixa eu pedir" não tem
      // em paz e segue fora; eu não vira preenchimento global).
      if (!PREENCHIMENTO_OPTOUT.has(p[j]) && p[j] !== "eu"
        && !["numero", "telefone", "whatsapp", "zap", "celular",
          "contato", "dados", "email", "mail"].includes(p[j])) break;
    }
  }
  // "Me deixa/deixem sossegado(a)", "deixa eu sossegado": mesmo slot
  // de "me deixa em paz".
  if (p.some((x, i) => ["deixa", "deixe", "deixar", "deixem",
    "fica", "ficar", "estar"].includes(x)
    && p.slice(i + 1, i + 5).some((y) =>
      ["sossegado", "sossegada", "sossegados", "sossegadas"].includes(y)))) {
    return true;
  }
  // "Me deixem quieto", "quero ficar quieto", "me deixa tranquilo":
  // mesmo slot de "me deixa sossegado/em paz". "Fica tranquilo"
  // sozinho (tranquilizar a atendente) não entra: exige deixa
  // (me/eu) ou querer ficar/estar. Com "manda o link" junto
  // ("me deixa quieto que vou escolher, manda o link") o querer
  // pedir positivo vence, como sempre.
  const QUIETO_TRANQUILO = ["quieto", "quieta", "quietos", "quietas",
    "tranquilo", "tranquila", "tranquilos", "tranquilas"];
  for (let i = 0; i < p.length; i++) {
    if (["deixa", "deixe", "deixem", "deixar"].includes(p[i])) {
      for (let j = i + 1; j < Math.min(p.length, i + 5); j++) {
        if (QUIETO_TRANQUILO.includes(p[j])) return true;
        if (!["me", "eu", "bem", "logo"].includes(p[j])
          && !PREENCHIMENTO_OPTOUT.has(p[j])) break;
      }
    }
    if (["ficar", "ficando", "estar"].includes(p[i])
      && p.slice(Math.max(0, i - 3), i).some((x) =>
        ["quero", "queria", "prefiro", "preferia"].includes(x))
      && p.slice(i + 1, i + 5).some((x) =>
        QUIETO_TRANQUILO.includes(x))) return true;
    // "Sai/saiam do meu pé": sair de cima da pessoa é sair.
    if (["sai", "saia", "saiam"].includes(p[i])) {
      for (let j = i + 1; j < Math.min(p.length, i + 6); j++) {
        if (p[j] === "pe") return true;
        if (!["do", "da", "meu", "minha", "logo", "por", "favor"]
          .includes(p[j])) break;
      }
    }
  }

  // Bloquear: "vou bloquear esse número/vocês", "me bloqueia",
  // "bloqueia meu número". Item depois ("bloquear a coca") não entra.
  for (let i = 0; i < p.length; i++) {
    if (!["bloquear", "bloqueia", "bloqueie", "bloqueiem", "bloqueando",
      "bloqueei"].includes(p[i])) continue;
    if (p[i - 1] === "me"
      && p.slice(i + 1).every((x) => PREENCHIMENTO_OPTOUT.has(x))) return true;
    if (p.slice(i + 1, i + 6).some((x) =>
      ["numero", "contato", "telefone", "celular", "zap", "whatsapp",
        "cadastro", "cadastros", "voces", "voce"].includes(x))) return true;
  }

  // Reauditoria 7 — recusa direta, sem verbo de mandar: "sem/zero
  // contato", "contato zero", "nenhum contato mais", "sem mensagens",
  // "nada de mensagem/propaganda/oferta", "dispenso mensagens/
  // contato/ofertas/propaganda", "não faço questão de receber
  // mensagens". Mesmo slot de objeto: item quebra ("dispenso a
  // coca", "sem demora" não têm objeto de opt-out).
  for (let i = 0; i < p.length; i++) {
    // "sem + objeto", "zero contato/mensagem", "nenhum contato
    // mais" e "nada de + objeto". Zero/nenhum sem "mais" só p/
    // contato/mensagem: "zero desconto"/"nenhum cupom" pode ser
    // reclamação do benefício, não recusa de contato.
    if (p[i] === "sem" && achaObjetoOptOut(p, i + 1, 4) >= 0) return true;
    if (["zero", "nenhum", "nenhuma"].includes(p[i])) {
      const idx = achaObjetoOptOut(p, i + 1, 4);
      if (idx >= 0 && (["contato", "mensagem", "mensagens", "propaganda",
        "spam", "ligacao", "ligacoes", "chamada", "chamadas"].includes(p[idx])
        // Advérbio definitivo em qualquer posição do trecho
        // (reauditoria 30): zero oferta permanentemente/
        // definitivamente, permanentemente zero oferta e zero
        // totalmente oferta encerram como zero cupom de vez.
        || p.includes("totalmente")
        || p.slice(idx + 1).includes("mais"))) {
        return true;
      }
      // Zero + item genérico reconhecido + advérbio definitivo
      // (reauditorias 31/34, lógica invertida): zero brinde/
      // voucher/clube/rifa permanentemente/definitivamente/de
      // vez/pra sempre/totalmente é o mesmo genérico de zero
      // cupom de vez e de saber de brinde — a mesma abertura do
      // saber/interesse (nomeItemQualquerOptOut), advérbio em
      // qualquer posição do trecho (permanentemente zero
      // brinde, zero totalmente voucher) e mesmo slot nenhum/
      // nenhuma. Sem advérbio continua fora (zero brinde pode
      // ser reclamação do benefício); comida/terceiro/menor
      // continuam fora/escopo e qualificador depois (hoje/
      // nessa semana/pra gerente) já vetou o trecho inteiro.
      if (p.includes("totalmente")) {
        let j = i + 1;
        while (j < Math.min(p.length, i + 5)
          && PREENCHIMENTO_OPTOUT.has(p[j])) j++;
        if (j < p.length && nomeItemQualquerOptOut(p[j])
          && !qualificadorEscopoDepois(p, j)) return true;
      }
    }
    // Item genérico reconhecido + zero + advérbio definitivo
    // (reauditorias 31/34): brinde/voucher/sorteio/cupom zero,
    // mesmo slot invertido de contato zero — sem advérbio
    // continua fora (cupom/desconto zero é reclamação) e
    // comida/terceiro/menor idem (nomeItemQualquerOptOut).
    if ((nomeItemQualquerOptOut(p[i]) || OBJETOS_OPTOUT.has(p[i]))
      && ["zero", "nenhum", "nenhuma"].includes(p[i + 1] ?? "")
      && p.includes("totalmente")
      && !qualificadorEscopoDepois(p, i)) return true;
    if (p[i] === "nada" && p[i + 1] === "de"
      && achaObjetoOptOut(p, i + 2, 4) >= 0) return true;
    // "contato/mensagem (é) zero/nenhum(a)": objeto + zero depois
    // (só contato/mensagem/propaganda: "desconto zero" é reclamação).
    if (["contato", "mensagem", "mensagens", "propaganda", "spam"]
      .includes(p[i]) && objetoOptOutEm(p, i)) {
      let j = i + 1;
      if (p[j] === "e") j++;
      if (["zero", "nenhum", "nenhuma"].includes(p[j] ?? "")) return true;
    }
    // "dispenso (receber) + objeto".
    if (["dispenso", "dispensando"].includes(p[i])) {
      const inicio = p[i + 1] === "receber" ? i + 2 : i + 1;
      if (achaObjetoOptOut(p, inicio, 5) >= 0) return true;
    }
    // "não faço questão de receber + objeto / de + objeto".
    if (NEGACOES_QUER_PEDIR.has(p[i]) && p[i + 1] === "faco"
      && p[i + 2] === "questao") {
      const resto = p.slice(i + 3);
      if (resto.every((x) => PREENCHIMENTO_OPTOUT.has(x))) return true;
      const idxReceber = resto.indexOf("receber");
      if (idxReceber >= 0
        && achaObjetoOptOut(p, i + 3 + idxReceber + 1, 5) >= 0) return true;
      if (achaObjetoOptOut(p, i + 3, 5) >= 0) return true;
    }
    // Papo/conversa encerrada: "acabou a conversa", "conversa
    // encerrada/fechada/acabou", "papo encerrado". "Conversa
    // anterior" não entra (qualificador em objetoOptOutEm).
    if (p[i] === "acabou"
      && p.slice(i + 1, i + 5).some((x, k) =>
        ["conversa", "conversas", "papo", "assunto"].includes(x)
        && objetoOptOutEm(p, i + 1 + k))) return true;
    if (["conversa", "conversas", "papo", "assunto"].includes(p[i])
      && objetoOptOutEm(p, i)
      && ["encerrada", "encerrado", "fechada", "fechado", "acabou"]
        .includes(p[i + 1] ?? "")) return true;
    // Contato acabou/encerra (reauditoria 13): "acabou o contato
    // (comigo/com vocês/por aqui)", "acabou nosso contato",
    // "contato acabou/encerrado", "encerra/encerrem o contato".
    // Terceiro/pedido depois quebra: "acabou o contato com o
    // motoboy", "acabou o contato do pedido anterior", "acabou o
    // troco" não entram.
    const restoContatoOk = (inicio: number): boolean =>
      p.slice(inicio).every((x) => PREENCHIMENTO_OPTOUT.has(x)
        || ["comigo", "assim", "vez"].includes(x));
    if (["acabou", "acabaram", "encerra", "encerre", "encerrem",
      "encerrar"].includes(p[i])) {
      for (let j = i + 1; j < Math.min(p.length, i + 6); j++) {
        if (["contato", "contatos"].includes(p[j])) {
          if (restoContatoOk(j + 1)) return true;
          break;
        }
        // "encerrem de vez esse contato comigo" (reauditoria 19).
        if (!PREENCHIMENTO_OPTOUT.has(p[j]) && p[j] !== "vez") break;
      }
    }
    if (["contato", "contatos"].includes(p[i])
      && ["acabou", "encerrado", "encerrada"].includes(p[i + 1] ?? "")
      && restoContatoOk(i + 2)) return true;
  }

  // Interromper o envio: "interrompe/suspende/cessa/para/cancela/
  // encerra/bloqueia o envio de mensagens" (singular/plural, objeto
  // trocável). "Envio do pedido/da entrega" é escopo do pedido e
  // não entra; envio sozinho no fim ("interrompe o envio") entra.
  const VERBOS_INTERROMPER_ENVIO = new Set([
    "interrompe", "interrompa", "interrompam", "interromper",
    "suspende", "suspenda", "suspendam", "suspender",
    "cessa", "cesse", "cessem", "cessar",
    "para", "pare", "parem", "parar",
    "cancela", "cancele", "cancelem", "cancelar",
    "encerra", "encerre", "encerrem", "encerrar",
    "bloqueia", "bloqueie", "bloqueiem", "bloquear",
    // Descontinuar/acabar com (reauditoria 16), mesmo slot objeto:
    // "descontinuem/descontinua as mensagens (pra mim)", "acabem com
    // as mensagens/os disparos pra mim". Item/pedido depois quebra
    // ("descontinuem o pedido", "acabem com a coca" sem objeto).
    "descontinua", "descontinue", "descontinuem", "descontinuar",
    "descontinuando", "descontinuam",
    "acaba", "acabe", "acabem", "acabar", "acabando", "acabam",
    // Substantivo do mesmo slot: "interrupção/suspensão do envio".
    "interrupcao", "suspensao", "cessacao", "descontinuacao",
  ]);
  for (let i = 0; i < p.length; i++) {
    if (!VERBOS_INTERROMPER_ENVIO.has(p[i])) continue;
    for (let j = i + 1; j < Math.min(p.length, i + 5); j++) {
      if (p[j] === "envio" || p[j] === "envios") {
        const resto = p.slice(j + 1);
        if (resto.every((x) => PREENCHIMENTO_OPTOUT.has(x))) return true;
        if (achaObjetoOptOut(p, j + 1, 5) >= 0) return true;
        break; // envio de pedido/entrega/item: escopo, não opt-out
      }
      // Reauditoria 15: mesmo verbo + objeto de contato direto, não
      // só envio — "cessem/interrompam/suspendam as mensagens (pra
      // mim)", "cessem o contato/as ligações/os disparos",
      // "interrupção das mensagens". Objeto p/ terceiro quebra via
      // objetoOptOutEm ("cessem as mensagens pro motoboy"); item/
      // entrega depois também ("interrompam a entrega", "suspendam
      // a coca" não têm objeto de contato).
      if (OBJETOS_OPTOUT.has(p[j]) && objetoOptOutEm(p, j)
        && !["cardapio", "menu", "isso", "disso", "coisa", "coisas"]
          .includes(p[j])) {
        // "acabem com esse contato comigo" (reauditoria 18):
        // comigo no resto é preenchimento; terceiro quebra.
        if (p.slice(j + 1).every((x) => PREENCHIMENTO_OPTOUT.has(x)
          || OBJETOS_OPTOUT.has(x)
          || ["assim", "comigo", "vez"].includes(x))) {
          return true;
        }
        break;
      }
      if (!PREENCHIMENTO_OPTOUT.has(p[j]) && p[j] !== "vez") break;
    }
  }

  // "Dá baixa" + alvo: "dá/deem/dar baixa no meu cadastro/número/
  // nome/contato" (alvo no mesmo slot de remoção, abaixo). Baixa de
  // item/pedido ("dá baixa no pedido") não tem alvo e não entra.
  for (let i = 0; i < p.length; i++) {
    if (p[i] !== "baixa") continue;
    if (!["da", "de", "dar", "deem", "dei", "dando"].includes(p[i - 1] ?? "")) continue;
    if (p.slice(i + 1, i + 7).some((x, m) =>
      !temListaEscopoDepois(i + 1 + m)
      && ["cadastro", "cadastros", "numero", "numeros", "nome", "nomes",
        "contato", "contatos", "inscricao", "conta", "perfil",
        "registro", "ficha", "historico", "endereco", "assinatura",
        "informacao", "informacoes", "localizacao", "usuario",
        "login", "acesso", "participacao", "base", "sistema", "canal",
        "cpf", "rg", "documento", "documentos", "foto", "fotos",
        "vinculo", "vinculos", "conversa", "conversas"]
        .includes(x))) return true;
  }

  // Tirar/remover/excluir/deletar/esquecer/desativar + alvo, no
  // singular E no plural de vocês ("excluam/removam/apaguem/deletem/
  // tirem/retirem/cancelem meu número/cadastro/telefone/dados/da
  // lista"). Item no lugar do alvo ("deleta a coca do pedido",
  // "excluam a coca do pedido") não entra: alvo é só
  // número/telefone/celular/zap/dados/nome/lista/contato/cadastro/
  // inscrição/whatsapp/consentimento. Alvo qualificado pelo pedido
  // ("apaga meus dados do pedido anterior") é escopo do item — com
  // "quero pedir" junto o pedir positivo já vence; sozinho também
  // não vira opt-out.
  const VERBOS_REMOVER = new Set([
    "tira", "tire", "tirem", "tirar", "remove", "remova", "removam", "remover",
    "exclui", "exclua", "excluam", "excluir", "apaga", "apague", "apaguem", "apagar",
    "retira", "retire", "retirem", "retirar", "retiro", "retirei",
    "retirando",
    "deleta", "delete", "deletem", "deletar", "deletando",
    "esquece", "esqueca", "esquecam", "esquecer",
    "desativa", "desative", "desativem", "desativar",
    "revoga", "revogue", "revoguem", "revogar", "revogo", "revogando",
    "revoguei",
    // Reauditoria 7: mesmo slot alvo, verbo trocado — "limpa/risca/
    // corta/suspende/inativa/desabilita/zera meu cadastro/número/
    // nome/contato" (singular e plural de vocês). Item no lugar do
    // alvo não entra: "limpa a mesa", "corta a pizza", "suspende a
    // entrega de hoje" não têm alvo e seguem fora.
    "limpa", "limpe", "limpem", "limpar",
    "risca", "risque", "risquem", "riscar",
    "corta", "corte", "cortem", "cortar",
    "suspende", "suspenda", "suspendam", "suspender",
    "inativa", "inative", "inativem", "inativar",
    "desabilita", "desabilite", "desabilitem", "desabilitar",
    "zera", "zere", "zerem", "zerar",
    // Reauditoria 8: mesmo slot alvo, verbo trocado — "elimina/
    // eliminem meu cadastro", "destrói meus dados", "some/sumam com
    // meu número". Item no lugar do alvo não entra ("elimina a coca
    // do pedido", "some com a coca").
    "elimina", "elimine", "eliminem", "eliminar", "eliminando",
    "destroi", "destrua", "destruam", "destruir", "destruindo",
    "some", "sumam", "sumir", "sumindo",
    // Reauditoria 10: mesmo slot alvo — "descarta/descartem meu
    // cadastro/número". Item no lugar do alvo não entra ("descarta a
    // coca").
    "descarta", "descarte", "descartem", "descartar", "descartando",
    "descartam",
    // Reauditoria 11: mesmo slot alvo — "desfaz/desfazem meu
    // cadastro", "anula/anulem meu cadastro/inscrição/vínculo".
    // Item/pedido no lugar do alvo não entra ("desfaz o pedido",
    // "anula a coca"). Tranca/congela cadastro e fecha conta
    // seguem fora (menores não incluídos).
    "desfaz", "desfaca", "desfacam", "desfazem", "desfazer",
    "desfazendo", "anula", "anule", "anulem", "anulam", "anular",
    "anulando",
  ]);
  const ALVOS_REMOVER = new Set([
    "lista", "mailing", "numero", "contato", "cadastro", "whatsapp",
    "telefone", "celular", "zap", "dados", "nome", "inscricao",
    "consentimento", "autorizacao", "permissao",
    // Alvo conta/perfil/e-mail: "exclui minha conta", "apaga meu
    // perfil", "remove meu e-mail" (plural de vocês já no verbo).
    "conta", "contas", "perfil", "perfis", "email", "emails", "mail",
    // Alvos no plural: "limpem meus cadastros/números/contatos".
    "cadastros", "numeros", "nomes", "contatos", "listas",
    "telefones", "celulares", "inscricoes",
    // Reauditoria 8: alvo registro/ficha/histórico/endereço/
    // assinatura, singular e plural ("apaga meu registro", "excluam
    // minhas fichas", "cancelamento da minha assinatura").
    "registro", "registros", "ficha", "fichas", "historico", "historicos",
    "endereco", "enderecos", "assinatura", "assinaturas",
    // Reauditoria 9: alvo informações/localização/usuário/login/
    // acesso/participação ("apaga minhas informações", "exclui minha
    // localização", "cancela meu login/acesso", "remove meu usuário")
    // e base/sistema/canal ("me tira da base/do canal", "remove do
    // sistema").
    "informacao", "informacoes", "localizacao", "localizacoes",
    "usuario", "usuarios", "login", "logins", "acesso", "acessos",
    "participacao", "participacoes", "base", "bases",
    "sistema", "sistemas", "canal", "canais",
    // Reauditoria 10: alvo cpf/documento/foto/vínculo/conversa(s) —
    // "apaga meu cpf/documento", "exclui minha foto", "excluam meu
    // vínculo", "apaga nossas conversas/a conversa". Foto aqui é
    // ALVO de remoção; como objeto de mandar continua fora.
    "cpf", "cpfs", "rg", "rgs", "documento", "documentos", "foto", "fotos",
    "vinculo", "vinculos", "conversa", "conversas",
  ]);
  const ALVOS_COM_ESCOPO_PEDIDO = new Set([
    "telefone", "celular", "zap", "dados", "nome", "mailing",
    // "conta/perfil/e-mail do pedido": escopo do item (com "quero
    // pedir" junto o pedir já vence; sozinho também não é opt-out).
    "conta", "contas", "perfil", "email", "mail",
    // "registro/ficha/histórico/endereço/assinatura do pedido
    // anterior": escopo do pedido que passou, não sair da conversa.
    "registro", "registros", "ficha", "fichas", "historico", "historicos",
    "endereco", "enderecos", "assinatura", "assinaturas",
    // "informações/localização/usuário/login/acesso/participação do
    // pedido anterior": escopo do pedido que passou, não sair.
    "informacao", "informacoes", "localizacao", "localizacoes",
    "usuario", "usuarios", "login", "logins", "acesso", "acessos",
    "participacao", "participacoes", "perfil", "perfis",
    // "cpf/documento/foto/vínculo/conversa do pedido anterior":
    // escopo do pedido que passou, não sair da conversa.
    "cpf", "cpfs", "rg", "rgs", "documento", "documentos", "foto", "fotos",
    "vinculo", "vinculos", "conversa", "conversas",
  ]);
  for (let i = 0; i < p.length; i++) {
    const ehCancelarAlvo = ["cancela", "cancele", "cancelem", "cancelar",
      "cancelo"].includes(p[i]);
    if (!VERBOS_REMOVER.has(p[i]) && !ehCancelarAlvo) continue;
    const depois = p.slice(i + 1, i + 7);
    for (let k = 0; k < depois.length; k++) {
      if (!ALVOS_REMOVER.has(depois[k])) continue;
      // "tira meu nome da lista de compras" (reauditoria 19):
      // lista de compras depois do alvo é escopo, não despedida.
      if (listaEscopoPedido(i + 1 + k)
        || temListaEscopoDepois(i + 1 + k)) continue;
      // "dados/nome/telefone do pedido/da entrega": escopo do item.
      if (ALVOS_COM_ESCOPO_PEDIDO.has(depois[k])
        && ["de", "do", "da"].includes(depois[k + 1] ?? "")
        && ["pedido", "entrega"].includes(depois[k + 2] ?? "")) continue;
      // "apaga a conversa/documento anterior": escopo do que passou.
      if (["anterior", "anteriores", "passada", "passado"]
        .includes(depois[k + 1] ?? "")) continue;
      return true;
    }
    // "apaga/exclui/elimina tudo meu / tudo o que é meu / tudo de
    // mim": apagar tudo que é da pessoa é sair. "Apaga tudo do
    // pedido (anterior)" sem "meu" é escopo do item e não entra.
    const idxTudo = depois.indexOf("tudo");
    if (idxTudo >= 0 && !depois.includes("pedido")
      && depois.slice(idxTudo + 1).some((x) =>
        ["meu", "minha", "meus", "minhas", "mim"].includes(x))) return true;
    // "me exclui/remove/tira (daí/disso)": sem item depois, é sair da
    // conversa. "me tira uma dúvida/foto" tem conteúdo e não entra.
    if (p[i - 1] === "me" && !ehCancelarAlvo
      && depois.every((x) => PREENCHIMENTO_OPTOUT.has(x)
        || ["dai", "daqui", "conversa", "grupo", "disso", "nisso"]
          .includes(x))) return true;
  }

  // "Joga fora meu cadastro/número", "joga meu número fora",
  // "joguem fora meu cadastro": jogar fora + alvo de remoção.
  // Item ("joga fora a coca") não tem alvo e não entra; alvo "do
  // pedido anterior"/"anterior" é escopo, como na remoção.
  for (let i = 0; i < p.length; i++) {
    if (!["joga", "jogue", "joguem", "jogar", "jogando"].includes(p[i])) {
      continue;
    }
    const janela = p.slice(i + 1, i + 8);
    if (!janela.includes("fora")) continue;
    if (p[i - 1] === "me"
      && janela.every((x) => PREENCHIMENTO_OPTOUT.has(x) || x === "fora")) {
      return true;
    }
    for (let k = 0; k < janela.length; k++) {
      if (!ALVOS_REMOVER.has(janela[k])) continue;
      if (listaEscopoPedido(i + 1 + k)
        || temListaEscopoDepois(i + 1 + k)) continue;
      if (ALVOS_COM_ESCOPO_PEDIDO.has(janela[k])
        && ["de", "do", "da"].includes(janela[k + 1] ?? "")
        && ["pedido", "entrega"].includes(janela[k + 2] ?? "")) continue;
      if (["anterior", "anteriores", "passada", "passado"]
        .includes(janela[k + 1] ?? "")) continue;
      return true;
    }
  }

  // Substantivo de remoção/encerramento + alvo: "(quero/solicito a)
  // exclusão/remoção do meu número/cadastro/contato", "encerramento/
  // fechamento do meu cadastro". Exclusão de item ("exclusão da coca")
  // não tem alvo e não entra.
  const ALVOS_EXCLUSAO = new Set([
    "lista", "mailing", "numero", "contato", "cadastro", "whatsapp",
    "telefone", "celular", "zap", "dados", "nome", "inscricao",
    // "exclusão/cancelamento da minha conta/do meu perfil/e-mail".
    "conta", "contas", "perfil", "perfis", "email", "emails", "mail",
    "cadastros", "numeros", "nomes", "contatos", "inscricoes",
    // "exclusão/cancelamento do meu registro/da minha ficha/do meu
    // histórico/endereço/da minha assinatura" (plural também).
    "registro", "registros", "ficha", "fichas", "historico", "historicos",
    "endereco", "enderecos", "assinatura", "assinaturas",
    // "exclusão/cancelamento das minhas informações/da minha
    // localização/do meu usuário/login/acesso/da minha participação"
    // e consentimento/autorização/permissão ("retirada/revogação da
    // minha autorização/do meu consentimento").
    "informacao", "informacoes", "localizacao", "localizacoes",
    "usuario", "usuarios", "login", "logins", "acesso", "acessos",
    "participacao", "participacoes", "base", "sistema", "canal",
    "consentimento", "autorizacao", "permissao",
    // "cancelamento/exclusão do meu cpf/documento/da minha foto/do
    // meu vínculo/da conversa" (plural também).
    "cpf", "cpfs", "rg", "rgs", "documento", "documentos", "foto", "fotos",
    "vinculo", "vinculos", "conversa", "conversas",
  ]);
  for (let i = 0; i < p.length; i++) {
    // "cancelamento do meu cadastro/número/inscrição" (solicito/quero
    // o cancelamento...) entra no mesmo slot de exclusão/remoção.
    // Retirada/revogação, mesmo slot ("retirada da minha autorização").
    const alvos = ["exclusao", "remocao", "cancelamento",
      "retirada", "revogacao", "descarte",
      // "anulação/desfazimento do meu cadastro" (reauditoria 11).
      "anulacao", "desfazimento"].includes(p[i])
      ? ALVOS_EXCLUSAO
      : ["encerramento", "fechamento"].includes(p[i])
        ? new Set(["cadastro", "inscricao", "perfil", "acesso",
          "participacao", "usuario", "login", "vinculo", "conversa",
          "cpf", "documento", "foto"]) : null;
    if (!alvos) continue;
    const depois = p.slice(i + 1, i + 7);
    for (let k = 0; k < depois.length; k++) {
      if (!alvos.has(depois[k])) continue;
      if (listaEscopoPedido(i + 1 + k)
        || temListaEscopoDepois(i + 1 + k)) continue;
      // "exclusão do meu registro do pedido anterior": escopo do
      // pedido que passou (mesma regra do verbo de remoção).
      if (ALVOS_COM_ESCOPO_PEDIDO.has(depois[k])
        && ["de", "do", "da"].includes(depois[k + 1] ?? "")
        && ["pedido", "entrega"].includes(depois[k + 2] ?? "")) continue;
      if (["anterior", "anteriores", "passada", "passado"]
        .includes(depois[k + 1] ?? "")) continue;
      return true;
    }
    // Exclusão formal sem alvo (reauditoria 15): "solicito minha/a
    // exclusão", "quero minha exclusão", "pedido de exclusão",
    // "solicito minha remoção" — pedido formal ou posse antes, e
    // nada de item depois ("solicito a exclusão da coca do pedido"
    // é do item e não entra; cancelamento sem alvo segue fora, pode
    // ser do pedido).
    if (["exclusao", "remocao"].includes(p[i])
      && p.slice(Math.max(0, i - 4), i).some((x) =>
        ["solicito", "solicitar", "solicitando", "quero", "queria",
          "peco", "pedir", "pedido", "faco", "fazer", "minha", "meu"]
          .includes(x))
      && p.slice(i + 1).every((x) => PREENCHIMENTO_OPTOUT.has(x)
        || ALVOS_EXCLUSAO.has(x) || ["assim", "vez"].includes(x))) {
      return true;
    }
  }

  // Encerra/fecha + cadastro/inscrição/conversa/perfil, singular e
  // plural de vocês ("encerrem/fechem meu cadastro/perfil",
  // "encerra/fecha essa conversa"). Só esses alvos: "encerra o pedido
  // anterior" e "fecha a conta" são do pedido/conta; "conversa/perfil
  // anterior" é escopo do que passou (qualificador, não encerra o de
  // agora).
  const VERBOS_ENCERRAR_CADASTRO = new Set([
    "encerra", "encerre", "encerrem", "encerrar", "encerrando", "encerrou",
    "fecha", "feche", "fechem", "fechar", "fechando", "fechou",
  ]);
  for (let i = 0; i < p.length; i++) {
    if (!VERBOS_ENCERRAR_CADASTRO.has(p[i])) continue;
    for (let j = i + 1; j < Math.min(p.length, i + 5); j++) {
      if (["cadastro", "cadastros", "inscricao", "inscricoes",
        "conversa", "conversas", "papo", "assunto",
        "perfil", "perfis", "acesso", "participacao", "usuario",
        "login", "vinculo", "vinculos", "cpf", "documento",
        "documentos", "foto", "fotos"].includes(p[j])) {
        if (["anterior", "anteriores", "passada", "passado"]
          .includes(p[j + 1] ?? "")) break;
        // "encerra meu vínculo/perfil do pedido anterior": escopo.
        if (["de", "do", "da"].includes(p[j + 1] ?? "")
          && ["pedido", "entrega"].includes(p[j + 2] ?? "")) break;
        return true;
      }
      if (!PREENCHIMENTO_OPTOUT.has(p[j])) break; // pedido/conta/item quebra
    }
  }

  // Incomodar/importunar/encher (o saco)/perseguir/pressionar: "para
  // de incomodar/me perseguir/me pressionar", "parem de encher o
  // saco", "não me incomoda/importuna/enche/persegue/pressiona mais",
  // "não enche o saco". Conteúdo de terceiro depois ("incomodar/
  // perseguir o motoboy") não entra; "não me incomoda/persegue"
  // sozinho também não (pode ser "tá tudo bem" — exige "mais" ou
  // "saco").
  const VERBOS_INCOMODAR = new Set([
    "incomodar", "incomoda", "incomode", "incomodem", "incomodando", "incomodam",
    "importunar", "importuna", "importune", "importunem", "importunando",
    "encher", "enche", "enchem", "encham", "enchendo", "perturbando",
    // Lotar/inundar (reauditoria 16), sinônimo de encher no mesmo
    // slot: "para de lotar meu whatsapp", "para de inundar meu zap
    // de mensagem", "não lotem/inunda meu whatsapp". Copo/caixa e
    // canal de terceiro continuam fora (resto limpo decide).
    "lotar", "lota", "lote", "lotem", "lotando", "lotam",
    "inundar", "inunda", "inunde", "inundem", "inundando", "inundam",
    "perturbar", "perturba", "perturbe", "perturbem",
    "perseguir", "persegue", "persiga", "persigam", "perseguindo",
    "perseguem",
    "pressionar", "pressiona", "pressione", "pressionem", "pressionando",
    "pressionam",
    // Atormentar (reauditoria 18), sinônimo de incomodar/perturbar no
    // mesmo slot: "não me atormentem mais", "parem de me atormentar".
    // Terceiro depois quebra no resto limpo; sem "mais" sozinho não
    // entra, como incomodar.
    "atormentar", "atormenta", "atormente", "atormentem",
    "atormentando", "atormentam",
    // Irritar/aborrecer/estressar/chatear (reauditoria 19),
    // sinônimos no mesmo slot: "não me irritem mais", "chega de
    // me aborrecer", "parem de me estressar/chatear". Terceiro
    // depois quebra no resto limpo; sem "mais" sozinho não entra.
    // Apoquentar segue fora (menor raro registrado).
    "irritar", "irrita", "irrite", "irritem", "irritando", "irritam",
    "aborrecer", "aborrece", "aborreca", "aborrecam", "aborrecendo",
    "aborrecem",
    "estressar", "estressa", "estresse", "estressem", "estressando",
    "estressam",
    "chatear", "chateia", "chateie", "chateiem", "chateando",
    "chateiam",
    // Enervar (reauditoria 20), sinônimo no mesmo slot: "não me
    // enervem mais", "parem/chega de me enervar". Terceiro depois
    // quebra no resto limpo; sem "mais" sozinho não entra.
    "enervar", "enerva", "enerve", "enervem", "enervando", "enervam",
  ]);
  const restoIncomodarLimpo = (inicio: number): boolean =>
    p.slice(inicio).every((x) => PREENCHIMENTO_OPTOUT.has(x)
      || OBJETOS_OPTOUT.has(x)
      || ["saco", "meu", "minha", "comigo", "isso", "disso",
        "pedir", "comprar", "a", "assim",
        // Canal meu (reauditoria 15): "para de encher meu whatsapp/
        // zap", "não enche meu whatsapp". Copo/garrafa e canal de
        // terceiro continuam fora ("encher o copo/a garrafa", "encher
        // o whatsapp do motoboy" têm conteúdo fora do slot).
        "whatsapp", "zap", "celular", "telefone", "instagram",
        "telegram"].includes(x));
  for (let i = 0; i < p.length; i++) {
    // "param de lotar/encher meu whatsapp" (reauditoria 17): param
    // é cabeça do mesmo slot de para/parem.
    if (!["para", "pare", "parem", "param", "parar", "chega", "basta",
      "deixa", "deixe", "deixem"].includes(p[i])) continue;
    for (let j = i + 1; j < Math.min(p.length, i + 9); j++) {
      if (VERBOS_INCOMODAR.has(p[j])) {
        // "chega de estresse" (substantivo) não é o verbo.
        if (p[j] === "estresse"
          && !p.slice(i + 1, j).includes("me")) break;
        if (restoIncomodarLimpo(j + 1)) return true;
        break;
      }
      // Voltar a/continuar aspectual é preenchimento até o
      // sinal (reauditoria 43), igual ficar/estar.
      if (!PREENCHIMENTO_OPTOUT.has(p[j])
        && !["estar", "estarem", "estando", "ficarem",
          "voltar", "voltarem", "tornar", "tornarem",
          "continuar", "continuarem", "continuando"]
          .includes(p[j])) break;
    }
  }
  for (let i = 0; i < p.length; i++) {
    if (!NEGACOES_QUER_PEDIR.has(p[i])) continue;
    for (let j = i + 1; j < Math.min(p.length, i + 9); j++) {
      if (VERBOS_INCOMODAR.has(p[j])) {
        if (p[j] === "estresse"
          && !p.slice(i + 1, j).includes("me")) break;
        // "não enche/lota/inunda meu whatsapp/zap" (reauditorias
        // 15/16): encher/lotar/inundar + meu/minha + canal dispensa
        // o mais/saco. "Não enche/lota o copo" segue fora.
        const canalMeu = ["encher", "enche", "enchem", "encham",
          "enchendo", "lotar", "lota", "lote", "lotem", "lotando",
          "inundar", "inunda", "inunde", "inundem", "inundando"]
          .includes(p[j])
          && p.slice(j + 1).some((x, k) =>
            ["meu", "minha"].includes(x)
            && ["whatsapp", "zap", "celular", "telefone", "instagram",
              "telegram"].includes(p[j + 2 + k] ?? ""));
        // Ficar/estar + gerúndio de incomodar é cabeça forte
        // (reauditoria 36, menor): não fiquem/estejam me
        // incomodando, não fiquem incomodando a gente encerra
        // igual evitem/parem de/não voltem a/proibido/chega de
        // ficar incomodando, sem exigir "mais" — o ficar/estar
        // aspectual já é o sinal, como nos outros gerúndios.
        // Sem ficar/estar, "não me incomodem" sozinho continua
        // fora; terceiro/hoje no resto quebra como sempre.
        const ficarEstarGerundio =
          /(ando|endo)$/.test(p[j])
          && p.slice(i + 1, j).some((x) =>
            ["fica", "ficam", "ficando", "ficar", "ficarem",
              "fique", "fiquem", "esteja", "estejam", "estar",
              "estarem", "estando",
              // Continuar/voltar aspectual é o mesmo sinal
              // (reauditoria 43): não continuem incomodando.
              // Pessoal idem (reauditoria 44).
              "continuar", "continuarem", "continuando",
              "continue", "continuem", "continua", "continuam",
              "voltar", "voltarem", "tornar", "tornarem"]
              .includes(x));
        if ((p.slice(j + 1).some((x) =>
              ["mais", "saco", "totalmente"].includes(x))
            || canalMeu || ficarEstarGerundio)
          && restoIncomodarLimpo(j + 1)) return true;
        break;
      }
      if (!PREENCHIMENTO_OPTOUT.has(p[j])
        && !["estar", "estarem", "estando", "ficarem",
          "continuar", "continuarem", "continuando",
          "continue", "continuem", "continua", "continuam",
          "voltar", "voltarem", "tornar", "tornarem"]
          .includes(p[j])) break;
    }
  }

  // Tirar do sério (reauditoria 20), mesmo slot de incomodar:
  // cabeça negada/parar/chega/basta/deixa/evitar/proibir/voltar/
  // tornar + (me) tirar/tire/tirem/tira do sério, e "não quero ser
  // tirado do sério". A construção já é o sinal (não exige "mais":
  // "não me tirem do sério"); terceiro/item entre o verbo e o
  // "do sério" quebra ("tirar o motoboy/a coca do sério") e resto
  // com hoje/terceiro depois também ("não me tirem do sério hoje").
  for (let i = 0; i < p.length; i++) {
    if (!["tirar", "tira", "tire", "tirem", "tirando", "tiram",
      "tirado", "tirada", "tirados", "tiradas"].includes(p[i])) continue;
    if (!(p[i + 1] === "do" && p[i + 2] === "serio")) continue;
    if (!p.slice(i + 3).every((x) => PREENCHIMENTO_OPTOUT.has(x)
      || NEGACOES_QUER_PEDIR.has(x))) continue;
    const CABECAS_TIRAR_SERIO = ["para", "pare", "parem", "param",
      "parar", "chega", "basta", "deixa", "deixe", "deixem", "deixar",
      "evita", "evite", "evitem", "evitar", "proibo", "proibe",
      "proibem", "proibido", "proibida", "proibidos", "proibidas",
      "volte", "voltem", "volta", "voltam", "voltar",
      "torne", "tornem", "torna", "tornam", "tornar",
      // Cansaço (reauditoria 21): "cansado/farto de ser tirado do
      // sério", "cansei de ser tirada do sério".
      "cansado", "cansada", "farto", "farta", "cansei", "cansamos"];
    for (let k = i - 1; k >= Math.max(0, i - 7); k--) {
      if (NEGACOES_QUER_PEDIR.has(p[k])
        || CABECAS_TIRAR_SERIO.includes(p[k])) {
        if (p.slice(k + 1, i).every((x) => PREENCHIMENTO_OPTOUT.has(x)
          || ["ser", "desejo", "pretendo", "querendo",
            "tentar", "tenta", "tente", "tentem", "tentando",
            "tentam",
            // "não aguento/suporto (mais) ser tirado do sério",
            // "não pedi/solicitei pra ser tirado do sério",
            // "prefiro/opto não ser tirado do sério" (reaud. 21).
            "aguento", "suporto", "aguentando", "suportando",
            "pedi", "solicitei", "autorizei", "consinto", "permito",
            "prefiro", "preferia", "opto", "escolho", "decido"]
            .includes(x))) return true;
        break;
      }
      if (!PREENCHIMENTO_OPTOUT.has(p[k])
        && !["ser", "desejo", "pretendo", "querendo",
          "aguento", "suporto", "aguentando", "suportando",
          "pedi", "solicitei", "autorizei", "consinto", "permito",
          "prefiro", "preferia", "opto", "escolho", "decido"]
          .includes(p[k])) break;
    }
  }

  // Tirar/perder a paciência e deixar/ficar nervoso (reauditoria
  // 21), mesmo slot de incomodar/tirar do sério: cabeça negada/
  // parar/chega/basta/deixem de/evitar/proibir/voltar/cansado +
  // tirar/perder (minha/a) paciência, deixar/ficar/fazer ficar +
  // nervoso(a) (e particípio de incomodar como adjetivo). A
  // construção já é o sinal (não exige "mais"); terceiro/item no
  // meio ("deixar o motoboy nervoso", "tirar a paciência do
  // motoboy"), hoje/amanhã e demora/espera depois quebram, e sem
  // cabeça ("ele me tira a paciência") não entra.
  const CABECAS_PACIENCIA_NERVOSO = ["para", "pare", "parem", "param",
    "parar", "chega", "basta", "deixa", "deixe", "deixem", "deixar",
    "evita", "evite", "evitem", "evitar", "proibo", "proibe",
    "proibem", "proibido", "proibida", "proibidos", "proibidas",
    "volte", "voltem", "volta", "voltam", "voltar",
    "torne", "tornem", "torna", "tornam", "tornar",
    "cansado", "cansada", "farto", "farta", "cansei", "cansamos"];
  const MEIO_PACIENCIA_NERVOSO = ["ser", "desejo", "pretendo",
    "querendo", "quero", "queria", "fazer", "faca", "facam", "faz",
    "fazem", "fazendo", "eu", "tentar", "tenta", "tente", "tentem",
    "tentando", "tentam", "aguento", "suporto", "prefiro",
    "preferia", "opto", "escolho", "decido"];
  const cabecaAntes = (idxVerbo: number): boolean => {
    for (let k = idxVerbo - 1; k >= Math.max(0, idxVerbo - 7); k--) {
      if (NEGACOES_QUER_PEDIR.has(p[k])
        || CABECAS_PACIENCIA_NERVOSO.includes(p[k])) {
        return p.slice(k + 1, idxVerbo).every((x) =>
          PREENCHIMENTO_OPTOUT.has(x)
          || MEIO_PACIENCIA_NERVOSO.includes(x));
      }
      if (!PREENCHIMENTO_OPTOUT.has(p[k])
        && !MEIO_PACIENCIA_NERVOSO.includes(p[k])) return false;
    }
    return false;
  };
  const restoPacienciaNervosoOk = (inicio: number): boolean =>
    !temQualificadorTemporal(p.slice(inicio))
    && p.slice(inicio).every((x) => PREENCHIMENTO_OPTOUT.has(x)
      || NEGACOES_QUER_PEDIR.has(x)
      || ["comigo", "isso", "disso", "nisso", "vez", "assim"]
        .includes(x));
  for (let i = 0; i < p.length; i++) {
    if (p[i] === "paciencia") {
      // Verbo tirar/perder logo antes, só posse/artigo no meio.
      for (let j = i - 1; j >= Math.max(0, i - 4); j--) {
        if (["tirar", "tira", "tire", "tirem", "tirando", "tiram",
          "perder", "perca", "percam", "perdendo", "perde", "perdem"]
          .includes(p[j])) {
          if (cabecaAntes(j) && restoPacienciaNervosoOk(i + 1)) {
            return true;
          }
          break;
        }
        if (!PREENCHIMENTO_OPTOUT.has(p[j])) break;
      }
    }
    if (["nervoso", "nervosa", "nervosos", "nervosas",
      "irritado", "irritada", "estressado", "estressada",
      "chateado", "chateada", "aborrecido", "aborrecida",
      "enervado", "enervada", "atormentado", "atormentada"]
      .includes(p[i])) {
      // Deixar/ficar logo antes, só me/eu/mais no meio.
      for (let j = i - 1; j >= Math.max(0, i - 4); j--) {
        if (["deixa", "deixe", "deixem", "deixar", "deixando",
          "deixam", "ficar", "ficando", "fique", "fica", "ficam"]
          .includes(p[j])) {
          if (cabecaAntes(j) && restoPacienciaNervosoOk(i + 1)) {
            return true;
          }
          break;
        }
        if (!["me", "eu", "mais", "bem", "logo"].includes(p[j])
          && !PREENCHIMENTO_OPTOUT.has(p[j])) break;
      }
    }
  }

  // Não aguento/suporto (mais) receber (mensagem/isso) e variantes do
  // mesmo slot: objeto de opt-out direto ("não aguento mais essas
  // mensagens"), "cansado/farto de receber + objeto". Conteúdo fora
  // do slot quebra: "não aguento mais esperar/a demora" é reclamação
  // da espera, não opt-out.
  const scanReceberOptOut = (inicio: number): boolean => {
    for (let k = inicio; k < Math.min(p.length, inicio + 6); k++) {
      if (p[k] === "receber") {
        // Depois de receber: objeto de opt-out, ou só preenchimento
        // ("não aguento mais receber"). Item ("receber coca") não.
        for (let m = k + 1; m < Math.min(p.length, k + 6); m++) {
          if (objetoOptOutEm(p, m)) return true;
          if (!PREENCHIMENTO_OPTOUT.has(p[m])) return false;
        }
        return true;
      }
      if (objetoOptOutEm(p, k)) return true;
      if (!PREENCHIMENTO_OPTOUT.has(p[k])) return false;
    }
    return false;
  };
  for (let i = 0; i < p.length; i++) {
    if (NEGACOES_QUER_PEDIR.has(p[i])) {
      for (let j = i + 1; j < Math.min(p.length, i + 5); j++) {
        if (["aguento", "suporto", "aguentando", "suportando"].includes(p[j])) {
          if (scanReceberOptOut(j + 1)) return true;
          // "não aguento mais de vez" (reauditoria 25): definitivo
          // sem objeto também é sair; hoje/item no resto quebra.
          if (p.slice(j + 1).includes("totalmente")
            && p.slice(j + 1).every((x) =>
              PREENCHIMENTO_OPTOUT.has(x))) return true;
          break;
        }
        if (!PREENCHIMENTO_OPTOUT.has(p[j])
          && !["estou", "to", "tou"].includes(p[j])) break;
      }
    }
    // "Cansado/cansada/farto/farta dessa insistência/de mensagem/
    // com essas mensagens/de vocês": mesmo slot, objeto de opt-out
    // direto (não só "de receber + objeto"). Demora/espera/item
    // depois quebra ("cansado da demora/de esperar/dessa pizza"
    // não é opt-out).
    if (["cansado", "cansada", "farto", "farta"].includes(p[i])) {
      for (let k = i + 1; k < Math.min(p.length, i + 7); k++) {
        if (p[k] === "receber") {
          if (scanReceberOptOut(k)) return true;
          break;
        }
        if (objetoOptOutEm(p, k)) return true;
        if (["voces", "voce", "isso", "disso", "nisso"].includes(p[k])
          && p.slice(i + 1, k).some((x) =>
            ["de", "dessa", "desse", "com"].includes(x))) return true;
        if (!PREENCHIMENTO_OPTOUT.has(p[k])) break;
      }
    }
  }

  // Consentimento negado + objeto de contato: "não autorizo (mais)
  // contato/mensagens/envio de mensagens", mesmo slot com permito/
  // aceito ("não aceito mais mensagens") e invertido ("contato não
  // autorizado"). Objeto fora do slot quebra: "não autorizo a entrega
  // sem troco", "não aceito cartão" não são opt-out.
  const OBJETOS_CONSENTIMENTO = new Set([
    "contato", "contatos", "mensagem", "mensagens", "msg", "msgs", "envio",
    "ligacao", "ligacoes", "chamada", "chamadas", "spam", "propaganda",
    "propagandas",
    "cardapio", "menu", "coisa", "coisas",
    "oferta", "ofertas", "novidade", "novidades", "divulgacao",
    "publicidade", "promocao", "promocoes",
    "notificacao", "notificacoes", "aviso", "avisos", "lembrete",
    "lembretes", "cupom", "cupons", "sms", "email", "emails", "mail",
    "desconto", "descontos", "papo", "assunto",
    "recado", "recados", "alerta", "alertas", "comunicado", "comunicados",
    "campanha", "campanhas", "conteudo", "conteudos",
    "disparo", "disparos",
    "texto", "textos", "catalogo", "catalogos",
    "atualizacao", "atualizacoes", "convite", "convites", "marketing",
    "informacao", "informacoes", "panfleto", "panfletos",
    "folheto", "folhetos", "folder", "folders", "lixo", "lixos",
    "besteira", "besteiras", "sorteio", "sorteios",
    "pesquisa", "pesquisas", "perseguicao", "pressao",
    "bilhete", "bilhetes", "circular", "circulares",
    "postagem", "postagens", "publicacao", "publicacoes",
    "story", "stories", "abordagem", "abordagens",
    "insistencia", "insistencias",
  // Reauditoria 11: post/comercial, mesmo slot de mensagem/oferta
  // ("para de mandar post pra mim", "não quero comercial de vocês";
  // post pro motoboy é terceiro e não entra, via objetoOptOutEm).
  "post", "posts", "comercial", "comerciais", "enchecao", "enchecoes",
  ]);
  const NOMES_CONSENTIMENTO = new Set([
    "consentimento", "permissao", "autorizacao",
    // "não dei meu ok pra mandar", "sem meu ok (não manda)".
    "ok",
  ]);
  // "sem meu/minha consentimento/permissão/autorização (não manda)".
  if (p.some((x, i) => x === "sem"
    && p.slice(i + 1, i + 4).some((y) => NOMES_CONSENTIMENTO.has(y)))) {
    return true;
  }
  // "minha autorização/meu consentimento foi retirada/revogado",
  // "autorização retirada": consentimento passado retirado.
  if (p.some((x, i) => NOMES_CONSENTIMENTO.has(x)
    && p.slice(i + 1, i + 5).some((y) =>
      ["retirada", "retirado", "revogada", "revogado", "cancelada",
        "cancelado"].includes(y)))) return true;
  // Resto do consentimento negado, por construção (reauditoria 11):
  // depois de autorizo/autorizei/permito/permiti/aceito/concordo/
  // aprovo, dei/dou/tem + nome de consentimento, consinto e
  // discordo, o complemento decide — receber/mandar/ligar (com
  // objeto de contato ou só preenchimento/canal depois: "nunca
  // autorizei vocês a mandar", "não dei meu consentimento pra
  // receber", "nunca permiti que mandassem mensagem"), ser
  // contatado/chamado/ligado, objeto de contato, uso + alvo pessoal
  // ("não autorizei o uso do meu whatsapp/cpf/rg") e alvo pessoal
  // direto ("não autorizo meu número/whatsapp") são opt-out.
  // Item/terceiro/entrega depois quebra: "não autorizo a entrega
  // sem troco", "não dei consentimento pra receber troco", "não
  // autorizo vocês a chamar o motoboy", "não aceito cartão" e
  // "não concordo com o preço" não entram. Sem sinal nenhum
  // ("não autorizo vocês", "não aceito" sozinho) também não;
  // dei+nome e consinto já são o sinal (resto vazio entra).
  const PARTICIPIOS_CONTATO = new Set([
    "contatado", "contatada", "chamado", "chamada", "ligado", "ligada",
    "procurado", "procurada", "abordado", "abordada", "acionado",
    "acionada", "perturbado", "perturbada", "incomodado", "incomodada",
    "importunado", "importunada", "perseguido", "perseguida",
    "pressionado", "pressionada", "atormentado", "atormentada",
    "irritado", "irritada", "aborrecido", "aborrecida",
    "estressado", "estressada", "chateado", "chateada",
    "enervado", "enervada",
  ]);
  // Cansaço + ser + particípio (reauditoria 21), mesmo slot do
  // "não quero ser enervado": "cansado/farto/cansei de ser
  // enervado/irritado", "não aguento/suporto (mais) ser enervado",
  // "chega/basta de ser enervado" (tirado do sério idem, no slot
  // de tirar do sério acima). Hoje/amanhã/motoboy/demora depois
  // quebra; "não tolero ser enervado" segue menor fora.
  for (let i = 0; i < p.length; i++) {
    let inicioSer = -1;
    if (["cansado", "cansada", "farto", "farta", "cansei",
      "cansamos", "chega", "basta"].includes(p[i])) {
      if (p.slice(Math.max(0, i - 3), i).some((x) =>
        NEGACOES_QUER_PEDIR.has(x))) continue;
      inicioSer = i + 1;
    } else if (NEGACOES_QUER_PEDIR.has(p[i])) {
      for (let j = i + 1; j < Math.min(p.length, i + 5); j++) {
        if (["aguento", "suporto", "aguentando", "suportando"]
          .includes(p[j])) { inicioSer = j + 1; break; }
        if (!PREENCHIMENTO_OPTOUT.has(p[j])
          && !["estou", "to", "tou"].includes(p[j])) break;
      }
    }
    if (inicioSer < 0) continue;
    for (let k = inicioSer; k < Math.min(p.length, inicioSer + 4); k++) {
      if (p[k] === "ser") {
        const idxPart = p[k + 1] === "mais" ? k + 2 : k + 1;
        if (PARTICIPIOS_CONTATO.has(p[idxPart] ?? "")
          && !temQualificadorTemporal(p.slice(idxPart + 1))
          && p.slice(idxPart + 1).every((x) =>
            PREENCHIMENTO_OPTOUT.has(x)
            || ["comigo", "isso", "disso", "nisso", "vez", "assim"]
              .includes(x))) return true;
        break;
      }
      if (!PREENCHIMENTO_OPTOUT.has(p[k])) break;
    }
  }
  const ALVOS_USO_PESSOAL = new Set([
    "numero", "dados", "telefone", "celular", "zap", "whatsapp",
    "contato", "cadastro", "nome", "email", "mail", "cpf", "rg",
    "documento", "documentos", "foto", "fotos", "perfil", "conta",
    "endereco", "registro", "historico", "localizacao",
    "informacao", "informacoes",
  ]);
  // Verbos de uso do alvo pessoal (reauditoria 13): infinitivo,
  // infinitivo pessoal, subjuntivo presente/passado e gerúndio de
  // usar/compartilhar/vender/passar/divulgar/repassar/ceder/expor —
  // "não autorizei compartilharem meu número", "não consinto que
  // usem meu telefone", "nunca deixei usarem meu número". O alvo
  // pessoal depois decide; item ("usem meu cartão", "vender
  // pizza") quebra.
  const VERBOS_USO_PESSOAL = new Set([
    "usar", "usarem", "usando", "usasse", "usassem", "usem", "use",
    "utilizar", "utilizarem", "utilizando", "utilizem", "utilize",
    "compartilhar", "compartilharem", "compartilhando",
    "compartilhasse", "compartilhassem", "compartilhem", "compartilhe",
    "vender", "venderem", "vendendo", "vendesse", "vendessem",
    "vendam", "venda",
    "passar", "passarem", "passando", "passasse", "passassem",
    "passem", "passe",
    "divulgar", "divulgarem", "divulgando", "divulgassem",
    "divulguem", "divulgue",
    "repassar", "repassarem", "repassando", "repassassem",
    "repassem", "repasse",
    "ceder", "cederem", "cedendo", "cedessem", "cedam", "ceda",
    "expor", "exporem", "expondo", "expusessem", "exponham", "exponha",
  ]);
  const restoConsentimento = (inicio: number, sinalInicial: boolean): boolean => {
    for (let k = inicio; k < p.length; k++) {
      const x = p[k];
      // Operação de dados (reauditorias 15/16), mesmo slot: "não
      // autorizo/consinto/permito (com) o tratamento/a coleta/o
      // armazenamento/o compartilhamento/o processamento dos meus
      // dados", "não autorizo tratar/coletar/armazenar/processar/
      // guardar meus dados", "discordo da coleta de dados".
      // Informações = dados no mesmo slot (reauditoria 17): "não
      // autorizo guardar/coletar minhas informações", "não autorizo
      // o armazenamento das minhas informações". Dados/informações
      // do pedido/entrega ou de terceiro é escopo; operação sem
      // dados/informações não entra.
      if (["tratamento", "tratar", "tratarem", "tratem", "trate",
        "tratando",
        "coleta", "coletar", "coletarem", "coletem", "colete",
        "coletando",
        "armazenamento", "armazenar", "armazenarem", "armazenem",
        "armazene", "armazenando",
        "compartilhamento",
        "processamento", "processar", "processarem", "processem",
        "processe", "processando",
        "arquivamento", "arquivar", "arquivarem", "arquivem",
        "guardar", "guardarem", "guardem", "guarde", "guardando",
      ].includes(x)) {
        for (let m = k + 1; m < Math.min(p.length, k + 7); m++) {
          if (["dados", "informacao", "informacoes"].includes(p[m])) {
            if (["de", "do", "da"].includes(p[m + 1] ?? "")
              && ["pedido", "entrega", "motoboy", "entregador",
                "atendente", "cliente", "clientes"].includes(p[m + 2] ?? "")) {
              return false;
            }
            return true;
          }
          if (!PREENCHIMENTO_OPTOUT.has(p[m])) return false;
        }
        return false;
      }
      if (OBJETOS_CONSENTIMENTO.has(x)
        && (x === "envio"
          ? !qualificadorEscopoDepois(p, k)
          : objetoOptOutEm(p, k))) return true;
      if (["uso", "utilizacao"].includes(x)) {
        for (let m = k + 1; m < Math.min(p.length, k + 7); m++) {
          if (!ALVOS_USO_PESSOAL.has(p[m])) continue;
          // "uso da minha foto/do meu rg do pedido anterior": escopo.
          if (["de", "do", "da"].includes(p[m + 1] ?? "")
            && ["pedido", "entrega"].includes(p[m + 2] ?? "")) return false;
          return true;
        }
        return false; // uso de outra coisa ("uso do cartão")
      }
      // Usar/usarem + alvo pessoal, mesmo slot do "uso do meu"
      // (reauditoria 12): "não autorizei usar meu número pra isso",
      // "não permiti usar meu whatsapp", "não autorizei vocês
      // usarem meu número/cpf/rg/contato". Reauditoria 13: verbo de
      // uso trocável e que+subjuntivo ("não autorizei
      // compartilharem meu número", "não consinto que usem meu
      // telefone" — "que" é preenchimento no caminho). Alvo fora
      // do slot quebra ("usar meu cartão") e alvo do pedido
      // anterior é escopo.
      if (VERBOS_USO_PESSOAL.has(x)) {
        for (let m = k + 1; m < Math.min(p.length, k + 7); m++) {
          if (ALVOS_USO_PESSOAL.has(p[m])) {
            if (["de", "do", "da"].includes(p[m + 1] ?? "")
              && ["pedido", "entrega"].includes(p[m + 2] ?? "")) return false;
            return true;
          }
          // "usar pra mandar mensagem/no meu número": o verbo de
          // contato depois decide, como no resto do consentimento.
          if (p[m] === "receber" || VERBOS_ENVIAR.has(p[m])
            || VERBOS_CONTATO.has(p[m])) {
            if (achaObjetoOptOut(p, m + 1, 5) >= 0) return true;
            return p.slice(m + 1).every((y) => PREENCHIMENTO_OPTOUT.has(y)
              || ALVOS_USO_PESSOAL.has(y)
              || ["whatsapp", "zap", "instagram", "insta",
                "telegram"].includes(y));
          }
          if (!PREENCHIMENTO_OPTOUT.has(p[m])) return false;
        }
        return false; // usar sem alvo pessoal ("usar pra isso")
      }
      if (x === "ser"
        && PARTICIPIOS_CONTATO.has(
          p[k + 1] === "mais" ? (p[k + 2] ?? "") : (p[k + 1] ?? ""))
        && !temQualificadorTemporal(p.slice(k + 2))
        && !p.slice(k + 2).some((x) =>
          ["motoboy", "entregador"].includes(x))) {
        return true; // "não pedi/autorizei pra ser contatado/chamado"
      }
      if (x === "receber" || VERBOS_ENVIAR.has(x) || VERBOS_CONTATO.has(x)) {
        if (achaObjetoOptOut(p, k + 1, 5) >= 0) return true;
        // Verbo sem objeto, só preenchimento/canal/alvo depois:
        // "autorizo vocês a mandar", "consentimento pra receber",
        // "permiti que me ligassem no whatsapp". Item/terceiro
        // depois ("receber troco", "chamar o motoboy") quebra.
        return p.slice(k + 1).every((y) => PREENCHIMENTO_OPTOUT.has(y)
          || ["whatsapp", "celular", "telefone", "zap", "instagram",
            "insta", "telegram", "numero", "contato"].includes(y));
      }
      if (["isso", "disso", "nisso", "nada"].includes(x)) return true;
      // Alvo pessoal direto ("não autorizo meu número/whatsapp"):
      // qualificador de escopo depois quebra, como no slot do alvo
      // "aí" (reauditoria 22) — "não aceito meu número aí hoje/da
      // coca/do pedido anterior" é daquele dia/item/pedido.
      if (["whatsapp", "zap", "celular", "telefone", "numero",
        "dados", "email", "mail", "cpf", "rg"].includes(x)) {
        return !qualificadorEscopoDepois(p, k)
          && !temListaEscopoDepois(k)
          && !p.slice(k + 1).some((y) => ITENS_ESCOPO.has(y));
      }
      if (!PREENCHIMENTO_OPTOUT.has(x)
        && !NOMES_CONSENTIMENTO.has(x)) return false;
    }
    return sinalInicial;
  };
  // "recuso receber mensagens/ligações", "recuso contato": recusar +
  // receber/objeto de contato. Item ("recuso a coca") quebra.
  for (let i = 0; i < p.length; i++) {
    if (!["recuso", "recusar", "recusando", "recusei",
      // Rejeitar, mesmo slot: "rejeito mensagens/contato/oferta",
      // "rejeito receber mensagens". Item ("rejeito a coca/troco")
      // quebra.
      "rejeito", "rejeita", "rejeitar", "rejeitando", "rejeitei"]
      .includes(p[i])) continue;
    for (let k = i + 1; k < Math.min(p.length, i + 7); k++) {
      if (OBJETOS_CONSENTIMENTO.has(p[k]) && objetoOptOutEm(p, k)) return true;
      if (!PREENCHIMENTO_OPTOUT.has(p[k]) && p[k] !== "receber") break;
    }
  }
  for (let i = 0; i < p.length; i++) {
    if (OBJETOS_CONSENTIMENTO.has(p[i]) && objetoOptOutEm(p, i)
      && NEGACOES_QUER_PEDIR.has(p[i + 1] ?? "")
      && ["autorizado", "autorizada", "autorizados", "autorizadas"]
        .includes(p[i + 2] ?? "")) return true;
    if (!NEGACOES_QUER_PEDIR.has(p[i])) continue;
    for (let j = i + 1; j < Math.min(p.length, i + 5); j++) {
      // "não dei/dou permissão/autorização/consentimento pra mandar",
      // "não têm minha permissão pra me mandar mensagem": negação +
      // dei/dou/tem + nome de consentimento; o que vem depois precisa
      // ser contato (mandar/enviar/chamar/ligar/contatar/objeto/isso)
      // ou nada — "não dei permissão pra entregar" sozinho não entra.
      if (["dei", "dou", "tem", "tenho"].includes(p[j])) {
        let k = j + 1;
        while (k < p.length && PREENCHIMENTO_OPTOUT.has(p[k])) k++;
        // "não dei liberdade pra mandar": liberdade só neste slot
        // (com dei/dou + contato depois), não em "sem liberdade".
        if (NOMES_CONSENTIMENTO.has(p[k] ?? "") || p[k] === "liberdade") {
          // "não dei meu consentimento pra receber (mensagem)",
          // "não dei permissão pra ser chamado/mandar": o resto
          // decide (receber troco/entregar quebra).
          if (restoConsentimento(k + 1, true)) return true;
        }
        break;
      }
      // "nunca deixei usarem meu número", "não deixei vocês
      // compartilharem meu whatsapp" (reauditoria 13): deixei negado
      // só entra com verbo de uso + alvo pessoal logo depois —
      // "não deixei meu número/mensagem" (não deixei recado) e
      // "não deixei usarem meu cartão" não entram.
      if (["deixei", "deixamos"].includes(p[j])) {
        let k = j + 1;
        while (k < p.length && PREENCHIMENTO_OPTOUT.has(p[k])) k++;
        if (VERBOS_USO_PESSOAL.has(p[k] ?? "")) {
          for (let m = k + 1; m < Math.min(p.length, k + 7); m++) {
            if (ALVOS_USO_PESSOAL.has(p[m])) {
              if (["de", "do", "da"].includes(p[m + 1] ?? "")
                && ["pedido", "entrega"].includes(p[m + 2] ?? "")) break;
              return true;
            }
            if (!PREENCHIMENTO_OPTOUT.has(p[m])) break;
          }
        }
        break;
      }
      // "não consinto em receber (mensagens)": consentir negado +
      // receber/contato/objeto, ou nada depois.
      if (["consinto", "consentir", "consentindo", "consenti",
        "consentimos"].includes(p[j])) {
        if (restoConsentimento(j + 1, true)) return true;
        break;
      }
      // "não concordo em/com receber/envio", "não aprovo o envio":
      // mesmo slot de autorizo/permito/aceito (objeto de contato
      // depois decide; "não concordo com o preço" quebra). Passado,
      // mesmo slot: "eu não autorizei receber mensagens/esse
      // contato", "não permiti/aceitei/concordei/aprovei contato".
      if (["autorizo", "permito", "aceito", "concordo", "aprovo",
        "autorizei", "permiti", "aceitei", "concordei", "aprovei",
        "autorizamos", "permitimos"].includes(p[j])) {
        if (restoConsentimento(j + 1, false)) return true;
        break;
      }
      if (!PREENCHIMENTO_OPTOUT.has(p[j])) break;
    }
  }

  // "Discordo do envio de mensagens / de receber mensagens / do
  // contato": discordar + objeto de contato no mesmo slot. Item/
  // preço depois ("discordo do preço") quebra e não entra.
  for (let i = 0; i < p.length; i++) {
    if (!["discordo", "discordando"].includes(p[i])) continue;
    if (restoConsentimento(i + 1, false)) return true;
  }

  // Consentimento passado negado: "não liberei contato/vocês a
  // mandar", "não pedi pra receber/esse contato", "não solicitei
  // mensagens/contato", "nunca me cadastrei pra receber isso", "não
  // assinei nada", "não pedi pra ser contatado", "não solicitei ser
  // chamado", "nunca me inscrevi pra receber isso/em nada/nisso",
  // "não fiz cadastro/inscrição pra receber mensagem". O
  // complemento decide: receber/ser contatado/objeto de contato/
  // mandar p/ mim é opt-out; troco/pedido/item depois quebra ("não
  // liberei o troco", "não pedi pra receber troco", "não assinei o
  // pedido", "não me inscrevi pra receber troco", "não fiz cadastro
  // no pedido anterior" não entram; "não fiz cadastro" sozinho,
  // sem complemento, também não). "Quem autorizou/deu meu número"
  // é pergunta e não entra (autorizou/deu não estão neste slot).
  const VERBOS_CONSENTIMENTO_PASSADO = new Set([
    "liberei", "liberamos", "pedi", "pedimos",
    "solicitei", "solicitamos", "cadastrei", "cadastramos",
    "assinei", "assinamos",
    // Inscrevi/fiz cadastro, mesmo slot (reauditoria 11).
    "inscrevi", "inscrevemos", "fiz", "fizemos",
  ]);
  for (let i = 0; i < p.length; i++) {
    if (!NEGACOES_QUER_PEDIR.has(p[i])) continue;
    for (let j = i + 1; j < Math.min(p.length, i + 5); j++) {
      if (VERBOS_CONSENTIMENTO_PASSADO.has(p[j])) {
        let parar = false;
        let viuCadastroInscricao = false;
        for (let k = j + 1; k < Math.min(p.length, j + 10) && !parar; k++) {
          if (["cadastro", "inscricao"].includes(p[k])) {
            viuCadastroInscricao = true;
            continue;
          }
          // "não pedi pra ser contatado", "não solicitei ser
          // chamado/ligado": ser + particípio de contato.
          if (p[k] === "ser"
            && PARTICIPIOS_CONTATO.has(
              p[k + 1] === "mais" ? (p[k + 2] ?? "") : (p[k + 1] ?? ""))
            && !temQualificadorTemporal(p.slice(k + 2))
        && !p.slice(k + 2).some((x) =>
          ["motoboy", "entregador"].includes(x))) {
            return true;
          }
          // "não me inscrevi/cadastrei em lista/grupo/canal/base
          // nenhuma": alvo de inscrição é o complemento.
          if (["lista", "listas", "grupo", "canal", "base"].includes(p[k])
            && ["inscrevi", "inscrevemos", "cadastrei", "cadastramos"]
              .includes(p[j])) return true;
          if (p[k] === "receber") {
            if (achaObjetoOptOut(p, k + 1, 5) >= 0) return true;
            if (p.slice(k + 1).every((x) =>
              PREENCHIMENTO_OPTOUT.has(x))) return true;
            parar = true;
          } else if (OBJETOS_CONSENTIMENTO.has(p[k])
            && objetoOptOutEm(p, k)) {
            return true;
          } else if (["nada", "isso", "nisso", "disso",
            "nenhum", "nenhuma"].includes(p[k])
            && (["assinei", "assinamos", "cadastrei", "cadastramos",
              "inscrevi", "inscrevemos"].includes(p[j])
              // "não fiz cadastro nenhum/em nada": só com cadastro/
              // inscrição antes ("não fiz nada" sozinho não entra).
              || viuCadastroInscricao)) {
            return true;
          } else if (VERBOS_ENVIAR.has(p[k]) || VERBOS_CONTATO.has(p[k])) {
            // "não liberei vocês a mandar (mensagem)".
            if (achaObjetoOptOut(p, k + 1, 5) >= 0) return true;
            if (p.slice(k + 1).every((x) =>
              PREENCHIMENTO_OPTOUT.has(x)
              || ["whatsapp", "celular", "telefone", "zap",
                "instagram", "insta", "telegram", "numero",
                "contato"].includes(x))) return true;
            parar = true;
          } else if (!PREENCHIMENTO_OPTOUT.has(p[k])
            && !["numero", "dados", "cadastro", "nome", "telefone",
              "celular", "zap", "email", "mail"].includes(p[k])) {
            parar = true; // troco/pedido/item quebra
          }
        }
        // "não fiz nenhum cadastro/inscrição": nenhum antes do
        // cadastro também é o sinal (sem escopo de pedido/troco).
        if (viuCadastroInscricao
          && p.slice(j + 1).some((x) =>
            ["nenhum", "nenhuma"].includes(x))
          && !p.slice(j + 1).some((x) =>
            ["pedido", "entrega", "troco"].includes(x))) return true;
        break;
      }
      if (!PREENCHIMENTO_OPTOUT.has(p[j])) break;
    }
  }

  const EH_CLIENTE = (x: string | undefined): boolean =>
    x === "cliente" || x === "clientes" || x === "fregues" || x === "fregueses"
    || x === "freguesa" || x === "freguesas"
    // Assinante, mesmo slot: "não quero mais ser assinante", "quero
    // deixar de ser assinante", "não sou mais assinante".
    || x === "assinante" || x === "assinantes";
  // Cliente perdido / parou de comprar / sem vontade de receber:
  // "perderam um cliente", "vocês perderam um cliente", "acabaram/
  // acabou de perder um cliente", "estão perdendo um cliente
  // assim" (reauditoria 12), "deixei/parei de comprar aqui",
  // "não tenho vontade de receber mensagem/comprar aqui", "sem
  // vontade de comprar aqui", "perdi a vontade de comprar/pedir
  // aqui/de vocês". Item/adiamento quebra ("parei de
  // comprar coca/hoje", "vontade de receber troco/comprar coca",
  // "acabaram de perder um motoboy", "perdi a vontade de comprar
  // coca/hoje"); com "quero pedir" junto o pedir vence.
  for (let i = 0; i < p.length; i++) {
    if (["perderam", "perdeu", "perderao"].includes(p[i])
      || (["perder", "perdendo"].includes(p[i])
        && p.slice(Math.max(0, i - 3), i).some((x) =>
          ["vao", "vai", "acabaram", "acabou", "acabam", "acaba",
            "acabando",
            // "estão/está/tão perdendo um cliente/freguês"
            "estao", "esta", "tao", "estamos", "vem", "veem"]
            .includes(x)))) {
      for (let j = i + 1; j < Math.min(p.length, i + 6); j++) {
        if (["cliente", "clientes", "fregues", "fregueses",
          "freguesa", "freguesas",
          "assinante", "assinantes"].includes(p[j])) return true;
        if (!["um", "uma", "mais", "outro", "outra"].includes(p[j])
          && !PREENCHIMENTO_OPTOUT.has(p[j])) break;
      }
    }
    if (["deixei", "parei"].includes(p[i]) && p[i + 1] === "de"
      && ["comprar", "pedir"].includes(p[i + 2] ?? "")
      && p.slice(i + 3).every((x) => PREENCHIMENTO_OPTOUT.has(x)
        || ["dai", "daqui"].includes(x))) return true;
    if (p[i] === "vontade"
      && (p.slice(Math.max(0, i - 4), i).some((x) =>
        x === "sem" || NEGACOES_QUER_PEDIR.has(x)
        // "perdi (a) vontade de comprar aqui", "perdendo a vontade
        // de pedir de vocês" (reauditoria 12).
        || ["perdi", "perdendo"].includes(x))
        // "minha vontade de ser cliente acabou/zerou".
        || p.slice(i + 1, i + 9).some((x) =>
          ["acabou", "zerou", "esgotou"].includes(x)))) {
      for (let k = i + 1; k < Math.min(p.length, i + 8); k++) {
        // "perdi/sem vontade de ser/continuar (sendo) cliente/
        // freguês/assinante" (reauditoria 13). Adiamento depois
        // quebra: "vontade de ser cliente hoje" não entra.
        if (["ser", "continuar", "seguir", "sendo"].includes(p[k])) {
          for (let m = k + 1; m < Math.min(p.length, k + 6); m++) {
            if (EH_CLIENTE(p[m])) {
              if (p.slice(m + 1).every((x) =>
                PREENCHIMENTO_OPTOUT.has(x)
                || ["dai", "daqui", "assim", "acabou", "zerou",
                  "esgotou", "embora", "foi"].includes(x))) return true;
              break;
            }
            if (!PREENCHIMENTO_OPTOUT.has(p[m])
              && !["ser", "sendo", "continuar", "seguir", "como"]
                .includes(p[m])) break;
          }
          break;
        }
        // "vontade de comprar/pedir aqui/de vocês" (ou nada depois):
        // item/adiamento depois quebra ("comprar coca/hoje").
        if (["comprar", "pedir"].includes(p[k])) {
          if (p.slice(k + 1).every((x) => PREENCHIMENTO_OPTOUT.has(x)
            || ["dai", "daqui", "assim"].includes(x))) return true;
          break;
        }
        if (p[k] === "receber") {
          if (achaObjetoOptOut(p, k + 1, 5) >= 0) return true;
          if (p.slice(k + 1).every((x) =>
            PREENCHIMENTO_OPTOUT.has(x))) return true;
          break;
        }
        if (OBJETOS_CONSENTIMENTO.has(p[k]) && objetoOptOutEm(p, k)) {
          return true;
        }
        if (!PREENCHIMENTO_OPTOUT.has(p[k])) break;
      }
    }
  }

  // Cliente/freguês: "não quero (mais) ser cliente/freguês (daí)",
  // "não sou mais cliente/freguês", "não sou cliente/freguês daí/de
  // vocês", "quero deixar de ser cliente/freguês", "não quero
  // continuar sendo cliente", "não volto mais aqui". "Não sou
  // cliente/freguês" sozinho não entra (pode ser só correção); com
  // "mais" ou complemento de lugar ("daí/de vocês/aqui") é sair.
  for (let i = 0; i < p.length; i++) {
    if (["deixar", "deixei", "deixo", "deixamos", "deixando",
        "parar", "parei", "paro", "paramos", "parando"].includes(p[i])) {
      let k = i + 1;
      while (["agora", "ja", "totalmente", "mais"].includes(p[k] ?? "")) k++;
      if (p[k] === "de" && p[k + 1] === "ser" && EH_CLIENTE(p[k + 2])) {
        return true;
      }
    }
    if (!NEGACOES_QUER_PEDIR.has(p[i])) continue;
    for (let j = i + 1; j < Math.min(p.length, i + 6); j++) {
      // "não volto mais aqui/daí", "não vou voltar mais aqui",
      // "nunca mais volto": voltar negado + lugar ou fim depois do
      // "mais". "Não volto mais hoje" sozinho não entra (adiamento).
      if (["volto", "voltarei"].includes(p[j])
        || (p[j] === "vou" && p[j + 1] === "voltar")) {
        const resto = p.slice(p[j] === "vou" ? j + 2 : j + 1);
        if (resto.some((x) => ["aqui", "dai", "daqui", "voces",
          "pizzaria", "loja"].includes(x))) return true;
        if (resto.every((x) => PREENCHIMENTO_OPTOUT.has(x))
          && (resto.some((x) => ["mais", "totalmente"].includes(x))
            || p.slice(i, j).some((x) =>
              ["mais", "totalmente"].includes(x))
            || ["nunca", "jamais"].includes(p[i]))) return true;
        break;
      }
      if (p[j] === "sou") {
        let k = j + 1;
        const temMais = ["mais", "totalmente"].includes(p[k] ?? "");
        if (temMais) k++;
        if (EH_CLIENTE(p[k])
          && (temMais || p.slice(k + 1).some((x) =>
            ["dai", "daqui", "aqui", "voces", "voce",
              // "não sou cliente de vez/pra sempre" (reaud. 25).
              "totalmente"].includes(x)))) return true;
        break;
      }
      if (["quero", "queria", "pretendo"].includes(p[j])) {
        let viuSer = false;
        for (let k = j + 1; k < Math.min(p.length, j + 7); k++) {
          if (["ser", "sendo", "como", "continuar", "seguir"].includes(p[k])) {
            viuSer = true;
            continue;
          }
          if (EH_CLIENTE(p[k]) && viuSer) return true;
          if (!PREENCHIMENTO_OPTOUT.has(p[k])) break;
        }
        break;
      }
      if (!PREENCHIMENTO_OPTOUT.has(p[j]) && p[j] !== "vou") break;
    }
  }

  // "Não piso/apareço mais aqui", "nunca mais piso/apareço aqui/daí":
  // pisar/aparecer negado + lugar, ou "mais" sem conteúdo depois
  // (mesmo slot de "não volto mais aqui"). Adiamento não entra:
  // "não apareço mais hoje" tem conteúdo (hoje) e não é sair.
  for (let i = 0; i < p.length; i++) {
    if (!NEGACOES_QUER_PEDIR.has(p[i])) continue;
    for (let j = i + 1; j < Math.min(p.length, i + 6); j++) {
      if (["piso", "pisar", "apareco", "aparecer"].includes(p[j])) {
        const resto = p.slice(j + 1);
        if (resto.some((x) => ["aqui", "dai", "daqui", "ai", "voces",
          "pizzaria", "loja"].includes(x))
          && resto.every((x) => PREENCHIMENTO_OPTOUT.has(x)
            || NEGACOES_QUER_PEDIR.has(x)
            || ["aqui", "dai", "daqui", "ai", "voces", "pizzaria",
              "loja"].includes(x))) return true;
        if (resto.every((x) => PREENCHIMENTO_OPTOUT.has(x)
          || NEGACOES_QUER_PEDIR.has(x))
          && (resto.some((x) => ["mais", "totalmente"].includes(x))
            || p.slice(i, j).some((x) =>
              ["mais", "totalmente"].includes(x))
            || ["nunca", "jamais"].includes(p[i]))) return true;
        break;
      }
      if (!PREENCHIMENTO_OPTOUT.has(p[j]) && p[j] !== "vou") break;
    }
  }

  // Reauditoria 8 — "não salva/guarda meu número/dados": negação +
  // salvar/guardar (singular/plural de vocês) + alvo pessoal. Item
  // no lugar do alvo não entra ("não guarda troco", "não salva a
  // coca"); alvo qualificado pelo pedido é escopo, como na remoção.
  const VERBOS_SALVAR = new Set([
    "salva", "salve", "salvem", "salvar", "salvando",
    "guarda", "guarde", "guardem", "guardar", "guardando",
    "armazena", "armazene", "armazenem", "armazenar",
    "mantem", "mantenha", "mantenham", "manter",
  ]);
  const ALVOS_SALVAR = new Set([
    "numero", "numeros", "dados", "telefone", "celular", "zap",
    "contato", "contatos", "cadastro", "nome", "endereco", "registro",
    "ficha", "historico", "assinatura", "conta", "perfil", "email", "mail",
    "informacao", "informacoes", "localizacao", "usuario", "login",
    "acesso", "participacao", "cpf", "rg", "documento", "foto", "vinculo",
    "conversa",
    // "não me mantenham na lista de vocês", "não me mantém no
    // mailing" (reauditoria 19): manter negado + lista/mailing.
    // Lista de compras quebra na guarda abaixo.
    "lista", "listas", "mailing",
  ]);
  for (let i = 0; i < p.length; i++) {
    if (!NEGACOES_QUER_PEDIR.has(p[i])) continue;
    for (let j = i + 1; j < Math.min(p.length, i + 6); j++) {
      if (VERBOS_SALVAR.has(p[j])) {
        const depois = p.slice(j + 1, j + 7);
        for (let k = 0; k < depois.length; k++) {
          if (!ALVOS_SALVAR.has(depois[k])) continue;
          if (listaEscopoPedido(j + 1 + k)
            || temListaEscopoDepois(j + 1 + k)) continue;
          if (ALVOS_COM_ESCOPO_PEDIDO.has(depois[k])
            && ["de", "do", "da"].includes(depois[k + 1] ?? "")
            && ["pedido", "entrega"].includes(depois[k + 2] ?? "")) continue;
          return true;
        }
        break;
      }
      if (!PREENCHIMENTO_OPTOUT.has(p[j])) break;
    }
  }

  // Segurar/prender/deixar/manter na lista/cadastro (reauditorias
  // 20/21), mesmo alvo do manter negado: cabeça negada ou
  // deixem/chega/para de + segurar/prender/deixar/manter +
  // (preso/cadastrado) nessa/na lista, no mailing/cadastro (de
  // vocês), cadastrado/inscrito sozinho, ou alvo pessoal aí/com
  // vocês ("não me deixem preso nessa lista", "não me prendam/
  // segurem no cadastro de vocês", "não me deixem cadastrado",
  // "não me mantenham/segurem cadastrado", "deixem de me manter/
  // segurar nessa lista", "não deixem meu número/nome aí/nessa
  // lista"). Lista de compras/pedido é escopo e resto com hoje/
  // item/terceiro quebra; sem cabeça ("me segurem nessa lista",
  // "me deixem cadastrado") não entra.
  const VERBOS_SEGURAR_LISTA = new Set([
    "segura", "segure", "segurem", "segurar", "segurando", "seguram",
    "prende", "prenda", "prendam", "prender", "prendendo", "prendem",
    "deixa", "deixe", "deixem", "deixar", "deixando", "deixam",
    "mantem", "mantenha", "mantenham", "manter", "mantendo", "mantem",
  ]);
  const ALVOS_LISTA_CADASTRO = ["lista", "listas", "mailing",
    "cadastro", "cadastros", "inscricao", "inscricoes", "grupo",
    "base", "canal", "sistema"];
  const ESTADOS_CADASTRO = ["cadastrado", "cadastrada", "cadastrados",
    "cadastradas", "inscrito", "inscrita", "inscritos", "inscritas",
    "preso", "presa", "presos", "presas"];
  const ALVOS_PESSOAIS_AI = ["numero", "numeros", "nome", "nomes",
    "contato", "contatos", "telefone", "telefones", "celular",
    "celulares", "zap", "whatsapp", "email", "emails", "mail",
    "dados", "historico", "historicos", "endereco", "enderecos",
    "ficha", "fichas", "registro", "registros", "perfil", "perfis",
    "conta", "contas", "assinatura", "assinaturas"];
  const cabecaSegurarLista = (idxVerbo: number): boolean => {
    for (let k = idxVerbo - 1; k >= Math.max(0, idxVerbo - 7); k--) {
      if (NEGACOES_QUER_PEDIR.has(p[k])
        || ["para", "pare", "parem", "param", "parar", "chega",
          "basta", "deixa", "deixe", "deixem", "deixar", "evita",
          "evite", "evitem", "evitar", "proibo", "proibe", "proibem",
          "proibido", "proibida", "proibidos", "proibidas", "volte",
          "voltem", "volta", "voltam", "voltar", "torne", "tornem",
          "torna", "tornam", "tornar"].includes(p[k])) {
        return p.slice(k + 1, idxVerbo).every((x) =>
          PREENCHIMENTO_OPTOUT.has(x)
          || ["quero", "queria", "desejo", "pretendo", "querendo"]
            .includes(x));
      }
      if (!PREENCHIMENTO_OPTOUT.has(p[k])
        && !["quero", "queria", "desejo", "pretendo", "querendo"]
          .includes(p[k])) return false;
    }
    return false;
  };
  for (let j = 0; j < p.length; j++) {
    if (!VERBOS_SEGURAR_LISTA.has(p[j])) continue;
    if (!cabecaSegurarLista(j)) continue;
    for (let k = j + 1; k < Math.min(p.length, j + 7); k++) {
      const ehListaCadastro = ALVOS_LISTA_CADASTRO.includes(p[k]);
      const ehEstado = ESTADOS_CADASTRO.includes(p[k]);
      const ehAlvoPessoal = ALVOS_PESSOAIS_AI.includes(p[k]);
      if (ehListaCadastro || ehEstado || ehAlvoPessoal) {
        if (listaEscopoPedido(k) || temListaEscopoDepois(k)) break;
        const resto = p.slice(k + 1);
        // Alvo pessoal só com sinal aí/aqui/com vocês/nessa lista;
        // estado/lista/cadastro já são o sinal. Resto limpo:
        // preenchimento + lista/cadastro/estado; hoje/item/
        // terceiro/pedido depois quebra.
        const sinal = (ehAlvoPessoal
            ? resto.some((x) => ["ai", "aqui", "voces", "voce",
              "lista", "listas", "mailing", "cadastro"].includes(x))
            : ["preso", "presa", "presos", "presas"].includes(p[k])
              // Preso só com lista/cadastro depois ("preso nessa
              // lista"); "não me deixem preso" sozinho é ambíguo.
              ? resto.some((x) => ALVOS_LISTA_CADASTRO.includes(x))
              : true);
        if (sinal && resto.every((x) => PREENCHIMENTO_OPTOUT.has(x)
            || ALVOS_LISTA_CADASTRO.includes(x)
            || ESTADOS_CADASTRO.includes(x))) return true;
        break;
      }
      if (!PREENCHIMENTO_OPTOUT.has(p[k])
        && ![...ESTADOS_CADASTRO, "nessa", "nesse", "nessas",
          "nesses"].includes(p[k])) break;
    }
  }

  // Reauditoria 8 — "prefiro não receber mensagens/contato": preferir
  // + negação + receber + objeto de opt-out (ou nada depois), ou ser
  // contatado. Item depois de receber quebra ("prefiro não receber
  // troco/a coca" é do pedido, não da conversa).
  for (let i = 0; i < p.length; i++) {
    if (!["prefiro", "preferia", "preferimos", "preferir"].includes(p[i])) continue;
    let j = i + 1;
    while (j < p.length && PREENCHIMENTO_OPTOUT.has(p[j])
      && !NEGACOES_QUER_PEDIR.has(p[j])) j++;
    if (!NEGACOES_QUER_PEDIR.has(p[j] ?? "")) continue;
    for (let k = j + 1; k < Math.min(p.length, j + 5); k++) {
      if (p[k] === "receber") {
        if (achaObjetoOptOut(p, k + 1, 5) >= 0) return true;
        if (p.slice(k + 1).every((x) => PREENCHIMENTO_OPTOUT.has(x))) return true;
        break;
      }
      if (p[k] === "ser"
        && ["contatado", "contatada", "chamado", "chamada", "ligado",
          "abordado", "abordada", "acionado", "acionada",
          "perturbado", "perturbada", "perseguido", "perseguida",
          "pressionado", "pressionada", "incomodado", "incomodada",
          "importunado", "importunada", "irritado", "irritada",
          "aborrecido", "aborrecida", "estressado", "estressada",
          "chateado", "chateada", "enervado", "enervada"]
          .includes(p[k + 1] === "mais" ? (p[k + 2] ?? "") : (p[k + 1] ?? ""))
        && !temQualificadorTemporal(p.slice(k + 2))
        && !p.slice(k + 2).some((x) =>
          ["motoboy", "entregador"].includes(x))) return true;
      if (!PREENCHIMENTO_OPTOUT.has(p[k])) break;
    }
  }

  // Reauditoria 8 — cancelar o recebimento: "quero cancelar/cancela/
  // cancele/cancelem o recebimento de mensagens", "cancelamento do
  // recebimento de mensagens", "cancela meu recebimento". Objeto de
  // opt-out depois decide; recebimento de pedido/item não entra
  // ("cancela o recebimento do pedido/da coca/troco").
  const VERBOS_CANCELAR_RECEBIMENTO = new Set([
    "cancela", "cancele", "cancelem", "cancelar", "cancelo", "cancelamento",
    "interrompe", "interrompa", "interrompam", "interromper",
    "suspende", "suspenda", "suspendam", "suspender",
    "encerra", "encerre", "encerrem", "encerrar",
    "para", "pare", "parem", "parar",
  ]);
  for (let i = 0; i < p.length; i++) {
    if (!["recebimento", "recebimentos"].includes(p[i])) continue;
    if (!p.slice(Math.max(0, i - 4), i)
      .some((x) => VERBOS_CANCELAR_RECEBIMENTO.has(x))) continue;
    if (achaObjetoOptOut(p, i + 1, 5) >= 0) return true;
    if (p.slice(i + 1).every((x) => PREENCHIMENTO_OPTOUT.has(x))) return true;
  }

  // Reauditoria 8 — "não quero estar na lista": negação + querer +
  // estar/ficar/permanecer/continuar + lista (nessa/em nenhuma/de
  // vocês). Reauditoria 21, mesmo slot: cadastro/grupo/base/canal
  // e estado cadastrado/inscrito/preso — "não quero ficar
  // cadastrado aí", "não quero ficar no cadastro de vocês", "não
  // quero estar cadastrado aí", "não quero ficar preso nessa
  // lista". Lista de compras e hoje depois quebram. "Quero estar
  // na lista" sem negação não entra; com "quero pedir" junto o
  // pedir positivo vence, como sempre.
  for (let i = 0; i < p.length; i++) {
    if (!NEGACOES_QUER_PEDIR.has(p[i])) continue;
    let viuQuerer = false;
    for (let j = i + 1; j < Math.min(p.length, i + 8); j++) {
      if (["quero", "queria", "pretendo", "desejo", "querendo"].includes(p[j])) {
        viuQuerer = true;
        continue;
      }
      if (viuQuerer
        && ["estar", "ficar", "permanecer", "continuar", "seguir",
          "ser"].includes(p[j])) {
        for (let k = j + 1; k < Math.min(p.length, j + 7); k++) {
          if ([...ALVOS_LISTA_CADASTRO, ...ESTADOS_CADASTRO]
            .includes(p[k])) {
            // Lista/mailing de compras/pedido é escopo, como na
            // inclusão negada abaixo; hoje/item depois também.
            if (listaEscopoPedido(k) || temListaEscopoDepois(k)) break;
            if (["preso", "presa", "presos", "presas"].includes(p[k])
              && !p.slice(k + 1).some((x) =>
                ALVOS_LISTA_CADASTRO.includes(x))) break;
            if (p.slice(k + 1).every((x) =>
              PREENCHIMENTO_OPTOUT.has(x)
              || ALVOS_LISTA_CADASTRO.includes(x)
              || ESTADOS_CADASTRO.includes(x))) return true;
            break;
          }
          if (!PREENCHIMENTO_OPTOUT.has(p[k])
            && !["nessa", "nesse", "nessas", "nesses"].includes(p[k])) break;
        }
        break;
      }
      if (!PREENCHIMENTO_OPTOUT.has(p[j])
        && !["estou", "to", "tou", "vou"].includes(p[j])) break;
    }
  }

  // Reauditoria 16 — inclusão negada em lista: "não me incluam/
  // coloquem/adicionem/botem/ponham/inscrevam/cadastrem em lista
  // (nenhuma/de vocês)", "não quero ser incluído/colocado/
  // adicionado em lista". Lista qualificada do pedido ("lista de
  // compras/do pedido/da entrega") é escopo e não entra; com
  // "quero pedir" junto o pedir positivo vence, como sempre.
  const VERBOS_INCLUIR_LISTA = new Set([
    "incluam", "inclua", "incluir", "inclui", "incluindo",
    "coloquem", "coloque", "colocar", "coloca", "colocando",
    "adicionem", "adicione", "adicionar", "adiciona", "adicionando",
    "botem", "bote", "botar", "bota", "botando",
    "ponham", "ponha", "por", "poe", "pondo",
    "inscrevam", "inscreva", "inscrever", "inscreve", "inscrevendo",
    "cadastrem", "cadastre", "cadastrar", "cadastra", "cadastrando",
    "registrem", "registre", "registrar", "registra",
  ]);
  // Complemento de participar/fazer parte (reauditoria 18): disso/
  // de vocês/da lista/do mailing/do grupo é sair; lista de compras,
  // pedido e item depois quebram ("não participo da lista de
  // compras", "fazer parte do pedido" não são opt-out). Sem
  // complemento só vale no "não quero participar/fazer parte";
  // "não participo/deixei de participar" exige o sinal.
  const complementoParticipar = (
    inicio: number, exigeSinal = false,
  ): boolean => {
    const resto = p.slice(inicio);
    const SINAL = ["disso", "nisso", "isso", "dai", "voces", "voce", "grupo",
      "conversa", "lista", "listas", "mailing", "base", "canal",
      "cadastro", "sistema", "inscricao", "nada"];
    if (exigeSinal && !resto.some((x) => SINAL.includes(x))) return false;
    if (resto.some((x, m) => ["lista", "listas", "mailing"].includes(x)
      && listaEscopoPedido(inicio + m))) return false;
    return resto.every((x) => PREENCHIMENTO_OPTOUT.has(x)
      || SINAL.includes(x) || x === "assim");
  };
  for (let i = 0; i < p.length; i++) {
    if (!NEGACOES_QUER_PEDIR.has(p[i])) continue;
    for (let j = i + 1; j < Math.min(p.length, i + 8); j++) {
      const ehIncluir = VERBOS_INCLUIR_LISTA.has(p[j])
        || (p[j] === "ser" && ["incluido", "incluida", "colocado",
          "colocada", "adicionado", "adicionada", "inscrito",
          "inscrita", "cadastrado", "cadastrada"]
          .includes(p[j + 1] ?? ""));
      if (ehIncluir) {
        for (let k = j + 1; k < Math.min(p.length, j + 7); k++) {
          if (["lista", "listas", "mailing"].includes(p[k])) {
            if (!listaEscopoPedido(k)) return true;
            break;
          }
          if (!PREENCHIMENTO_OPTOUT.has(p[k])
            && !["nessa", "nesse", "nessas", "nesses", "incluido",
              "incluida", "colocado", "colocada", "adicionado",
              "adicionada", "inscrito", "inscrita", "cadastrado",
              "cadastrada"].includes(p[k])) break;
        }
        break;
      }
      if (!PREENCHIMENTO_OPTOUT.has(p[j])
        && !["quero", "queria", "pretendo", "desejo", "ser"]
          .includes(p[j])) break;
    }
  }

  // Reauditoria 16 — optar/escolher/decidir não receber ou sair:
  // "opto/escolho/decido por não receber mensagens/nada/contato",
  // "opto por não ser contatado", "opto/escolho por sair (da
  // lista/disso/do grupo)". Item depois quebra ("escolho não
  // receber troco/a coca") e sair p/ outro lugar também ("opto
  // por sair de casa/pra entrega" não entra).
  for (let i = 0; i < p.length; i++) {
    if (!["opto", "optar", "optando", "optei", "escolho", "escolher",
      "escolhendo", "escolhi", "decido", "decidir", "decidi",
      "opcao", "escolha"].includes(p[i])) continue;
    let j = i + 1;
    while (j < p.length && ["por", "e", "eh"].includes(p[j])) j++;
    if (NEGACOES_QUER_PEDIR.has(p[j] ?? "")) {
      let k = j + 1;
      while (["mais", "nunca", "jamais"].includes(p[k] ?? "")) k++;
      if (p[k] === "receber") {
        if (achaObjetoOptOut(p, k + 1, 5) >= 0) return true;
        if (p.slice(k + 1).every((x) =>
          PREENCHIMENTO_OPTOUT.has(x))) return true;
      }
      if (p[k] === "ser"
        && ["contatado", "contatada", "chamado", "chamada", "ligado",
          "procurado", "incomodado", "incomodada", "abordado",
          "abordada", "acionado", "acionada", "perturbado",
          "perturbada", "atormentado", "atormentada",
          "irritado", "irritada", "aborrecido", "aborrecida",
          "estressado", "estressada", "chateado", "chateada", "enervado", "enervada"].includes(
            p[k + 1] === "mais" ? (p[k + 2] ?? "") : (p[k + 1] ?? ""))
        && !temQualificadorTemporal(p.slice(k + 2))
        && !p.slice(k + 2).some((x) =>
          ["motoboy", "entregador"].includes(x))) {
        return true;
      }
      continue;
    }
    if (["sair", "saia"].includes(p[j] ?? "")
      && p.slice(j + 1).every((x) => PREENCHIMENTO_OPTOUT.has(x)
        || ["lista", "listas", "mailing", "grupo", "conversa", "disso", "nisso",
          "base", "canal", "cadastro", "sistema", "inscricao",
          "vez", "logo", "definitivamente"].includes(x))) return true;
  }

  // Participar negado/deixei de participar (reauditoria 18): "não
  // participo (mais) disso/de vocês", "deixei/parei de participar
  // disso", "deixei de fazer parte disso", "quero deixar de
  // participar disso". Sinal disso/vocês/lista/mailing obrigatório;
  // lista de compras/pedido quebra no complemento.
  for (let i = 0; i < p.length; i++) {
    if (NEGACOES_QUER_PEDIR.has(p[i])) {
      for (let j = i + 1; j < Math.min(p.length, i + 5); j++) {
        if (["participo", "participamos",
          // "não pertenço mais a isso", "não integro essa lista"
          // (reauditoria 19), mesmo complemento com sinal.
          "pertenco", "pertencemos", "integro", "integramos"]
          .includes(p[j])) {
          let k = j + 1;
          if (p[k] === "mais") k++;
          if (complementoParticipar(k, true)) return true;
          break;
        }
        if (!PREENCHIMENTO_OPTOUT.has(p[j])) break;
      }
    }
    if (["deixei", "deixamos", "parei", "paramos", "deixar",
        "deixo", "paro", "deixando", "parando", "parar"]
        .includes(p[i])) {
      let j = i + 1;
      while (["agora", "ja", "totalmente", "mais"]
        .includes(p[j] ?? "")) j++;
      if (p[j] === "de") j++;
      if (p[j] === "participar"
        && complementoParticipar(j + 1, true)) return true;
      if (p[j] === "fazer" && p[j + 1] === "parte"
        && complementoParticipar(j + 2, true)) return true;
    }
  }

  // Denunciar/reportar / marcar como spam: "vou denunciar",
  // "denunciei", "vou reportar como spam/vocês", "reportei vocês/
  // esse número como spam", "vou marcar/marcar/marquéi como spam"
  // (reportar = denunciar, mesmo slot) e conversa/chat como objeto
  // direto (reauditoria 12: "vou denunciar essa conversa/esse
  // chat", "denunciei/reportei essa conversa"). Denunciar/reportar
  // terceiro ("vou denunciar/reportar o motoboy") e reportar
  // problema/erro/pedido não entram ("reportei um problema nessa
  // conversa": conversa não é o objeto direto); com "quero pedir"
  // junto o pedir positivo vence, como sempre.
  for (let i = 0; i < p.length; i++) {
    if (["denunciar", "denunciei", "denuncio", "denunciando",
      "denunciaram", "denunciou", "denunciamos",
      "reportar", "reportei", "reporto", "reportando", "reportaram",
      "reportou", "reportamos",
      // Substantivo, mesmo slot: "vou fazer denúncia dessa
      // conversa", "fiz denúncia" (motoboy/problema/pedido fora).
      "denuncia", "denuncias"].includes(p[i])) {
      const resto = p.slice(i + 1);
      const terceiro = resto.some((x) =>
        ["motoboy", "entregador", "ele", "ela", "eles", "elas"]
          .includes(x));
      if (!terceiro || resto.includes("spam")) {
        if (resto.every((x) => PREENCHIMENTO_OPTOUT.has(x))
          || resto.some((x) => ["voces", "voce", "numero", "contato",
            "spam", "whatsapp", "isso", "disso"].includes(x))) return true;
        // Conversa/chat objeto direto: só demonstrativo/artigo/
        // posse entre o verbo e conversa/chat. Conversa anterior/
        // passada é escopo do que já passou.
        let j = i + 1;
        while (j < p.length && ["essa", "esse", "essas", "esses",
          "esta", "este", "estas", "estes", "a", "o", "as", "os",
          "nossa", "nosso", "nossas", "nossos", "minha", "meu",
          "dessa", "desse", "desta", "deste"].includes(p[j])) j++;
        if (["conversa", "conversas", "chat", "chats"].includes(p[j] ?? "")
          && !["anterior", "anteriores", "passada", "passado"]
            .includes(p[j + 1] ?? "")) return true;
      }
    }
    // Marcar como spam (reauditoria 13): objeto conversa/chat/
    // número/vocês no meio — "vou marcar essa conversa/esse chat
    // como spam", "marquei essa conversa como spam". Item quebra:
    // "marcar o pedido/a pizza como spam" não entra.
    if (["marca", "marcar", "marco", "marquei", "marcaram", "marcando",
      "marquem", "marcarei", "marcaria"].includes(p[i])) {
      for (let j = i + 1; j < Math.min(p.length, i + 8); j++) {
        if (p[j] === "spam") return true;
        if (!PREENCHIMENTO_OPTOUT.has(p[j])
          && !["como", "numero", "contato", "conversa", "conversas",
            "chat", "chats", "telefone", "celular", "whatsapp", "zap"]
            .includes(p[j])) break;
      }
    }
    // "Para/parem de torrar/encher minha paciência", "não torra/
    // enche minha paciência", "já torraram/encheram minha
    // paciência": torrar/encher/esgotar (presente e passado) +
    // paciência. Item ("torrar a pizza", "enche a coca") não tem
    // paciência e não entra; paciência com a demora é escopo da
    // espera ("torraram minha paciência com a demora" não entra).
    if (["torra", "torre", "torrem", "torrar", "torrando",
      "torraram", "torrou",
      "enche", "encher", "encham", "enchem", "enchendo",
      "encheram", "encheu",
      "esgota", "esgote", "esgotem", "esgotar", "esgotando",
      "esgotam", "esgotaram", "esgotou",
    ].includes(p[i])) {
      for (let j = i + 1; j < Math.min(p.length, i + 9); j++) {
        if (p[j] === "paciencia") {
          if (p.slice(j + 1, j + 6).some((x) =>
            ["demora", "espera", "atraso"].includes(x))
            || temQualificadorTemporal(p.slice(j + 1))) break;
          return true;
        }
        // "vocês esgotaram de vez/de uma vez por todas minha
        // paciência" (reauditoria 24, menor vizinho).
        if (!PREENCHIMENTO_OPTOUT.has(p[j])
          && !["vez", "uma", "todas"].includes(p[j])) break;
      }
    }
  }

  // Paciência acabou / sem paciência: "minha paciência acabou com
  // vocês", "acabou minha paciência", "perdi a paciência com vocês",
  // "estou sem paciência pra essas mensagens", "não tenho paciência
  // pra mensagem/com vocês" e, reauditoria 12, complemento de
  // contato/mensagens/de vez com acabou/perdi/se esgotou/chegou ao
  // fim ("minha paciência se esgotou com vocês", "acabou a
  // paciência com essas mensagens", "minha paciência chegou ao fim
  // com vocês", "já perdi a paciência com essas mensagens", "minha
  // paciência acabou de vez"). Paciência com a demora/espera é
  // pergunta/reclamação da espera, não opt-out ("minha paciência
  // acabou com a demora", "sem paciência pra demora" não entram);
  // "sem/não tenho paciência" sozinho, sem complemento, também não.
  for (let i = 0; i < p.length; i++) {
    if (p[i] !== "paciencia") continue;
    if (p.slice(i + 1, i + 7).some((x) =>
      ["demora", "espera", "atraso"].includes(x))
      || p.slice(Math.max(0, i - 6), i).some((x) =>
        ["demora", "atraso"].includes(x))) continue;
    const antes = p.slice(Math.max(0, i - 6), i);
    const depois = p.slice(i + 1);
    // Complemento depois do fim/perdi: só preenchimento, objeto de
    // contato/mensagem, isso/disso, de vez, assim ("com vocês",
    // "com essas mensagens", "de vez"). Item/demora quebra.
    const complementoOk = (inicio: number): boolean =>
      p.slice(inicio).every((x, k) => PREENCHIMENTO_OPTOUT.has(x)
        || objetoOptOutEm(p, inicio + k)
        || ["isso", "disso", "nisso", "vez", "assim", "chat",
          "whatsapp", "zap", "fim", "limite"].includes(x));
    // Acabou/esgotou/terminou depois ("paciência acabou com vocês",
    // "paciência se esgotou", "paciência chegou ao fim/limite") ou
    // antes ("acabou a paciência com essas mensagens").
    // Reauditoria 13: zerou/zerada/esgotada/foi embora/foi pro
    // espaço/sumiu no mesmo slot — "minha paciência zerou com
    // vocês", "paciência esgotada com essas mensagens", "minha
    // paciência foi embora com essas mensagens", "minha paciência
    // está esgotada". Complemento de contato/mensagens/vocês (ou
    // nada); demora/espera já foi cortada acima.
    let idxFim = -1;
    let fimAte = 0;
    for (let k = 0; k < depois.length; k++) {
      const x = depois[k];
      if (["acabou", "esgotou", "terminou", "zerou", "perdi",
        "esgotada", "esgotado", "zerada", "zerado", "sumiu"]
        .includes(x)) { idxFim = k; fimAte = k + 1; break; }
      if (["chegou", "atingiu"].includes(x)
        && depois.slice(k + 1, k + 4).some((y) =>
          ["fim", "limite"].includes(y))) { idxFim = k; fimAte = k + 1; break; }
      if (x === "foi" && depois[k + 1] === "embora") {
        idxFim = k; fimAte = k + 2; break;
      }
      if (x === "foi" && ["pro", "pra", "para"].includes(depois[k + 1] ?? "")
        && ["espaco", "ralo"].includes(depois[k + 2] ?? "")) {
        idxFim = k; fimAte = k + 3; break;
      }
    }
    if (idxFim >= 0
      && depois.slice(0, idxFim).every((x) =>
        PREENCHIMENTO_OPTOUT.has(x)
        || ["se", "ta", "to", "ficou", "anda", "estava"].includes(x))
      && complementoOk(i + 1 + fimAte)) return true;
    if ((antes.some((x) =>
      ["acabou", "esgotou", "terminou", "perdi", "zerou", "embora"]
        .includes(x))
      || (antes.some((x) => ["chegou", "atingiu"].includes(x))
        && antes.some((x) => ["fim", "limite"].includes(x))))
      && complementoOk(i + 1)) return true;
    // Sem/não tenho paciência + complemento de contato.
    if (antes.includes("sem")
      || antes.some((x) => NEGACOES_QUER_PEDIR.has(x))) {
      for (let k = i + 1; k < Math.min(p.length, i + 8); k++) {
        if (p[k] === "receber") {
          if (achaObjetoOptOut(p, k + 1, 5) >= 0) return true;
          if (p.slice(k + 1).every((x) =>
            PREENCHIMENTO_OPTOUT.has(x))) return true;
          break;
        }
        if (objetoOptOutEm(p, k)) return true;
        if (["voces", "voce", "isso", "disso", "nisso"].includes(p[k])
          && p.slice(i + 1, k).some((x) =>
            ["com", "pra", "para"].includes(x))) return true;
        if (!PREENCHIMENTO_OPTOUT.has(p[k])) break;
      }
    }
  }

  // Parar/chega/basta/deixa(m) de mandar/enviar/fazer/chamar/ligar/
  // contatar/telefonar/insistir + objeto, ou direto no objeto
  // ("chega de mensagem/oferta", "para com esse cardápio",
  // "deixem de enviar mensagem", "parem de fazer publicidade").
  // Canal depois do verbo não quebra ("para de me chamar no
  // whatsapp"); conteúdo de terceiro quebra ("chamar o motoboy").
  // Canal depois do verbo não quebra: whatsapp/celular/telefone/zap
  // e instagram/telegram ("não me chama mais no instagram", "não me
  // ligue mais pelo telegram").
  const CANAIS = new Set(["whatsapp", "celular", "telefone", "zap",
    "instagram", "insta", "telegram"]);
  for (let i = 0; i < p.length; i++) {
    // Cessar/interromper/suspender no mesmo slot de parar (reauditoria
    // 15): "cessem de mandar mensagem", "interrompam de me ligar",
    // "suspendam de enviar oferta". Item/entrega depois quebra nos
    // slots abaixo ("suspendam a entrega de hoje" não entra).
    if (!["para", "pare", "parem", "param", "parar", "chega", "cheguem",
      "basta", "deixa", "deixe", "deixem", "deixar",
      // Cessativo 1ª pessoa (reauditoria 25): "paro já de mandar
      // mensagem", "deixo agora de mandar oferta" — agora/já é
      // preenchimento no caminho, item/hoje depois quebra.
      "paro", "parei", "deixo", "deixei",
      "cessa", "cesse", "cessem", "cessar",
      "interrompe", "interrompa", "interrompam", "interromper",
      "suspende", "suspenda", "suspendam", "suspender"].includes(p[i])) continue;
    // Deixar + alvo pessoal contato/telefone (reauditoria 28):
    // "pensei em deixar meu contato aí", "quero/vou deixar meu
    // telefone aí", "jamais pensei em deixar meu contato" é
    // deixar o contato (positivo/sem sinal), não o cessativo
    // "deixa de mandar" — contato é objeto e telefone é verbo
    // de contato neste slot, e vazava. Quem decide o claro é a
    // cadeia negada ("não quero deixar meu contato aí", "nunca
    // pensei em deixar meu contato aí" continuam encerrando).
    if (["deixa", "deixe", "deixem", "deixar", "deixo", "deixei"]
      .includes(p[i])) {
      let j = i + 1;
      if (["meu", "minha", "meus", "minhas", "o", "a", "esse",
        "essa", "este", "esta"].includes(p[j] ?? "")) j++;
      if (["contato", "contatos", "telefone", "telefones"]
        .includes(p[j] ?? "")) continue;
    }
    if (achaObjetoOptOut(p, i + 1, 4) >= 0) return true;
    for (let j = i + 1; j < Math.min(p.length, i + 9); j++) {
      if (VERBOS_INSISTIR.has(p[j])) return complementoEhOptOut(p, j + 1);
      // "parem de (me) oferecer coisa/nada/oferta" (reauditoria 18),
      // "chega/para de ofertar" sem objeto (reauditoria 20); item/
      // hoje depois quebra no helper.
      if (VERBOS_OFERECER.has(p[j])) {
        if (oferecerOptOutEm(p, j, p.slice(i + 1, j).includes("me"), true)) {
          return true;
        }
        break;
      }
      // Gerúndio é o mesmo sinal do infinitivo (reauditoria
      // 36): parem/para/chega/deixa de ficar/estar falando/
      // conversando comigo/com a gente encerra igual parem de
      // falar/conversar e igual ficar ligando/chamando/
      // mandando nas mesmas cabeças. Terceiro depois (falando
      // com o motoboy) não tem alvo e não entra; hoje/essa
      // semana/só comigo já vetaram o trecho.
      if (["falar", "conversar", "falando", "conversando"].includes(p[j])
        && (p.slice(j + 1, j + 5).some((x) =>
          // Alvo uniforme (reauditoria 34): comigo/conosco e
          // pra mim/nós/gente/ninguém são o mesmo sinal.
          ["comigo", "voces", "mim"].includes(x))
          // "para de me falar (mais nunca)": falar sobre mim, mesmo
          // slot de para de me chamar/ligar.
          || p.slice(i + 1, j).includes("me"))) return true;
      if (VERBOS_CONTATO.has(p[j])) {
        const resto = p.slice(j + 1);
        // "para de chamar o motoboy" é sobre terceiro; "para de me
        // chamar/ligar/contatar/telefonar" ou só canal depois é
        // opt-out de contato. Alvo uniforme (reauditoria 34):
        // pra mim/nós/gente/ninguém (mim) e comigo/conosco são
        // o mesmo sinal em TODOS os verbos de contato, chamar
        // incluído — resto só de preenchimento/canal/alvo.
        if (p.slice(i + 1, j).includes("me")
          || p[j].startsWith("lig") || p[j].startsWith("procur")
          || p[j].startsWith("contat") || p[j].startsWith("telefon")
          // "para de escrever mensagem/recado pra mim": escrever +
          // objeto de opt-out (terceiro quebra via objetoOptOutEm).
          || (p[j].startsWith("escrev")
            && (achaObjetoOptOut(p, j + 1) >= 0 || resto.includes("mim")))
          || resto.every((x) => PREENCHIMENTO_OPTOUT.has(x)
            || CANAIS.has(x) || x === "comigo")) return true;
        break;
      }
      if (VERBOS_ENVIAR.has(p[j]) || p[j] === "receber"
        || ["fazer", "fazendo", "faca", "facam", "faz", "fazem"]
          .includes(p[j])) {
        if (achaObjetoOptOut(p, j + 1) >= 0) return true;
        // "para de mandar" sozinho (só preenchimento depois): parar de
        // mandar o que quer que seja. Com item ("coca") não entra.
        // Comigo/conosco é o mesmo alvo de pra mim/nós, e canal
        // depois não é conteúdo (reauditoria 35, menor): parem
        // de mandar pra mim/no whatsapp encerra igual parem de
        // chamar/ligar no canal.
        if (p.slice(j + 1).every((x) => PREENCHIMENTO_OPTOUT.has(x)
          || CANAIS.has(x) || x === "comigo")) return true;
        break;
      }
      // "parem de tentar me vender coisa" (reauditoria 19):
      // tentar é preenchimento só neste caminho; item depois do
      // verbo de oferecer quebra no helper. Estar aspectual
      // idem (reauditoria 35): parem de estar fazendo/ligando/
      // mandando igual parem de ficar fazendo.
      // Voltar/tornar a e continuar aspectual idem
      // (reauditoria 43): parem/chega/deixa/pare/para de voltar
      // a ficar/estar ligando, de voltar a ligar/falar comigo e
      // de continuar ligando/falando comigo encerram igual
      // parem de ficar ligando/ligar e igual sem/evitem voltar
      // a ligar — o aspectual é preenchimento até o sinal, e
      // sem sinal depois continua fora (voltar a casa/pedir
      // pizza, continuar fazendo comida, hoje/terceiro no
      // resto quebram como sempre).
      if (!PREENCHIMENTO_OPTOUT.has(p[j])
        && !["tentar", "tenta", "tente", "tentem", "tentando",
          "tentam", "estar", "estarem", "estando", "ficarem",
          "voltar", "voltarem", "voltando",
          "tornar", "tornarem", "tornando",
          "continuar", "continuarem", "continuando"]
          .includes(p[j])) break;
    }
  }

  // Negação + mandar/enviar/chamar/ligar/contatar/telefonar/insistir/
  // falar/conversar com vocês/comigo, ser contatado.
  for (let i = 0; i < p.length; i++) {
    if (!NEGACOES_QUER_PEDIR.has(p[i])) continue;
    for (let j = i + 1; j < Math.min(p.length, i + 8); j++) {
      if (VERBOS_INSISTIR.has(p[j])) {
        if (complementoEhOptOut(p, j + 1)) return true;
        break;
      }
      // "não me ofereçam mais nada", "não quero que me ofereçam
      // nada" (reauditoria 18); item depois quebra no helper.
      if (VERBOS_OFERECER.has(p[j])) {
        if (oferecerOptOutEm(p, j, p.slice(i + 1, j).includes("me"))) {
          return true;
        }
        break;
      }
      // "não quero ser contatado/chamado/ligado/procurado/abordado/
      // acionado/perturbado/perseguido/pressionado" ("ser mais
      // perturbado" também).
      if (p[j] === "ser"
        && ["contatado", "contatada", "chamado", "chamada", "ligado",
          "procurado", "incomodado", "incomodada", "importunado",
          "importunada", "abordado", "abordada", "acionado", "acionada",
          "perturbado", "perturbada", "perseguido", "perseguida",
          "pressionado", "pressionada", "atormentado", "atormentada",
          "irritado", "irritada", "aborrecido", "aborrecida",
          "estressado", "estressada", "chateado", "chateada", "enervado", "enervada"]
          .includes(p[j + 1] === "mais" ? (p[j + 2] ?? "") : (p[j + 1] ?? ""))
        && !temQualificadorTemporal(p.slice(j + 2))
        && !p.slice(j + 2).some((x) =>
          ["motoboy", "entregador"].includes(x))) return true;
      // "não falo/converso mais com vocês", "não quero falar/
      // conversar com vocês", "não fala/falem mais comigo"
      // (reauditoria 13: plural falem). Gerúndio com ficar/
      // estar idem (reauditoria 36): não fiquem/estejam/fica/
      // fique/esteja falando/conversando comigo/com a gente
      // encerra igual o infinitivo e igual não fiquem ligando/
      // chamando/mandando — ficar/estar já é preenchimento no
      // caminho, faltava falando/conversando na lista.
      // Terceiro quebra: "não falem com o motoboy", "não fiquem
      // falando com o motoboy", "quero falar com o atendente"
      // (sem negação nem comigo/vocês) não entram; hoje/essa
      // semana/só comigo já vetaram o trecho.
      if (["fala", "fale", "falem", "falar", "falando", "falo",
        "conversa", "converse", "conversem", "conversar",
        "conversando", "converso"].includes(p[j])) {
        // Alvo uniforme (reauditoria 34): comigo/conosco e pra
        // mim/nós/gente/ninguém são o mesmo sinal de vocês.
        if (p.slice(j + 1, j + 5).some((x) =>
          ["comigo", "voces", "mim"].includes(x))) return true;
        // Alvo topicalizado SEM vírgula é o mesmo alvo com
        // vírgula (reauditoria 36): comigo/conosco/com a gente/
        // pra mim/gente/nós/ninguém/a gente + não falem/
        // conversem + de vez/mais encerra igual "comigo, não
        // falem de vez" (que entra pelo vizinho só-alvo) e igual
        // a ordem normal. Só + alvo, hoje/essa semana e
        // terceiro já vetaram o trecho inteiro; resto com
        // conteúdo (com o motoboy) quebra no resto limpo.
        const antesNeg = p.slice(0, i);
        const alvoTopicalizado = antesNeg.some((x, k) =>
            ["comigo", "mim"].includes(x)
            || (x === "a" && antesNeg[k + 1] === "gente"))
          && antesNeg.every((x) => PREENCHIMENTO_OPTOUT.has(x)
            || ["comigo", "gente"].includes(x));
        if (alvoTopicalizado
          && p.slice(j + 1).every((x) =>
            PREENCHIMENTO_OPTOUT.has(x)
            || NEGACOES_QUER_PEDIR.has(x) || CANAIS.has(x)
            || ["comigo", "voces"].includes(x))) return true;
        // Reauditoria 14: "não me fala mais nunca/nunca mais" —
        // falar sobre mim + mais/nunca posposto, mesmo slot do
        // contato negado abaixo. Terceiro depois quebra ("não me
        // fala mais nunca do motoboy" tem conteúdo fora do slot).
        const restoFala = p.slice(j + 1);
        if (p.slice(i + 1, j).includes("me")
          && restoFala.some((x) => ["mais", "nunca", "jamais",
            "totalmente"].includes(x))
          && restoFala.every((x) => PREENCHIMENTO_OPTOUT.has(x)
            || NEGACOES_QUER_PEDIR.has(x) || OBJETOS_OPTOUT.has(x)
            || CANAIS.has(x))) return true;
        break;
      }
      // Fazer + objeto de opt-out (reauditoria 34): "não fiquem
      // fazendo propaganda pra gente de fato" é a mesma guarda
      // de "parem de fazer propaganda"/"para de ficar fazendo
      // propaganda" — negação (+ ficar/fiquem/ficam de
      // preenchimento) + fazer/fazendo/façam/fazem + objeto.
      // Fazendo comida/hoje/pro motoboy quebra no objeto
      // (objetoOptOutEm/qualificador), como no parem de.
      if (["fazer", "fazendo", "faca", "facam", "faz", "fazem"]
        .includes(p[j])) {
        if (achaObjetoOptOut(p, j + 1) >= 0) return true;
        break;
      }
      if (VERBOS_CONTATO.has(p[j])) {
        const resto = p.slice(j + 1);
        // Canal depois não é conteúdo de terceiro: "não me chama
        // mais no whatsapp", "não me ligue mais no celular".
        // Reauditoria 14: negação posposta também não é terceiro —
        // "não me liga/chama/escreve/procura/contata mais nunca",
        // "não me liga/chama nunca mais", "não liga mais nunca pra
        // mim" (qualquer verbo de contato). Terceiro de verdade
        // continua quebrando: "não liga pro motoboy mais nunca",
        // "não chama o atendente nunca mais".
        // Alvo uniforme (reauditoria 34): pra mim/nós/gente/
        // ninguém (mim) e comigo/conosco são o mesmo sinal em
        // TODOS os verbos de contato — "não chamem pra nós de
        // vez" e "não liguem conosco de vez" encerram igual
        // liguem/telefonem/mandem pra nós já encerravam; comigo
        // não é conteúdo de terceiro. Só pra nós/hoje/terceiro
        // no resto continua quebrando (só/hoje/terceiro é
        // conteúdo fora do slot e/ou qualificador do trecho).
        const conteudoTerceiro = resto.some((x) =>
          !PREENCHIMENTO_OPTOUT.has(x) && !OBJETOS_OPTOUT.has(x)
          && !CANAIS.has(x) && !NEGACOES_QUER_PEDIR.has(x)
          && x !== "comigo");
        // "não me chama/liga/contata/telefona mais": opt-out.
        // "não chama o motoboy mais": conteúdo de terceiro, não entra.
        if (!conteudoTerceiro
          && (p.slice(i + 1, j).includes("me") || resto.includes("mais")
            || resto.includes("mim") || resto.includes("comigo")
            || p[j].startsWith("lig") || p[j].startsWith("procur")
            || p[j].startsWith("contat") || p[j].startsWith("telefon")
            // "não quero que escrevam mensagem pra mim".
            || (p[j].startsWith("escrev")
              && (achaObjetoOptOut(p, j + 1) >= 0 || resto.includes("mim"))))) return true;
        break;
      }
      if (VERBOS_ENVIAR.has(p[j])) {
        // Reauditoria 14: negação posposta no slot de enviar também
        // ("não me manda mais nunca", "não manda nunca mais
        // mensagem", "não me manda nunca mais cardápio"): pula
        // mais/nunca/jamais antes do objeto e eles contam como o
        // "mais" que cardápio/menu/isso exigem.
        let inicioObjeto = j + 1;
        while (["mais", "nunca", "jamais"].includes(p[inicioObjeto] ?? "")) {
          inicioObjeto++;
        }
        const idxObjeto = achaObjetoOptOut(p, inicioObjeto);
        if (idxObjeto >= 0) {
          if (OBJETOS_OPTOUT_SEM_MAIS.has(p[idxObjeto])) return true;
          if (p.slice(i + 1).some((x) => ["mais", "nunca", "jamais"]
              .includes(x))
            || ["nenhum", "nenhuma"].includes(p[idxObjeto + 1] ?? "")) return true;
        } else if ((p.slice(j + 1).some((x) => ["mais", "nunca", "jamais"]
              .includes(x))
            // Sinal pra mim/ninguém/gente sem objeto (reauditoria
            // 31, por construção): não mandem/enviem/manda/envia
            // pra mim/ninguém, com ou sem advérbio definitivo, é
            // o mesmo sinal de não liguem/telefonem pra ninguém
            // e de não mandem mensagem pra ninguém — vale em
            // todos os verbos de envio (pra ninguém/gente já
            // virou pra mim na normalização do definitivo).
            // Terceiro pra gerente/motoboy já vetou o trecho e
            // item/hoje no resto quebra no resto limpo abaixo.
            // Comigo/conosco é o mesmo alvo (reauditoria 34):
            // "não mandem/enviem conosco de vez" idem.
            || p.slice(j + 1).includes("mim")
            || p.slice(j + 1).includes("comigo"))
          // Canal depois não é conteúdo (reauditoria 35,
          // menor): não mandem/enviem pra mim/gente/nós no
          // whatsapp/zap/instagram/telegram/celular/telefone
          // de vez encerra igual não chamem/liguem no canal.
          && p.slice(j + 1).every((x) => PREENCHIMENTO_OPTOUT.has(x)
            || CANAIS.has(x)
            || NEGACOES_QUER_PEDIR.has(x) || x === "comigo")) {
          return true; // "não (me) manda mais (nunca)"/"não mandem pra mim" sem objeto
        }
        break;
      }
      // Reauditoria 15: venha/venham é preenchimento no caminho do
      // verbo negado — "não venha/venham insistir comigo", "não
      // venham me insistir/chamar/ligar". Terceiro/item depois do
      // verbo continua quebrando nos slots acima. Estar
      // aspectual idem (reauditoria 35): não estar fazendo/
      // ligando/mandando igual não estejam/fiquem fazendo.
      if (!PREENCHIMENTO_OPTOUT.has(p[j]) && p[j] !== "mais"
        && !["venha", "venham", "estar", "estarem", "estando",
          "ficarem", "voltarem", "tornarem",
          // Continuar aspectual é o mesmo preenchimento de
          // ficar/estar (reauditoria 43): não continuem/
          // continua/continue (me) ligando/falando comigo,
          // não continuem a ligar encerram igual não fiquem/
          // estejam ligando; fazendo comida/hoje/terceiro no
          // resto quebra nos slots acima, positivo sem negação
          // (podem continuar ligando) continua fora.
          "continuar", "continuarem", "continuando",
          "continue", "continuem", "continua", "continuam",
          // "não tentem me vender nada" (reauditoria 19).
          "tentar", "tenta", "tente", "tentem", "tentando", "tentam"]
          .includes(p[j])) break;
    }
  }

  // Não quero (mais) receber/saber/objeto; não vou mais querer nada.
  for (let i = 0; i < p.length; i++) {
    if (!NEGACOES_QUER_PEDIR.has(p[i])) continue;
    const janela = p.slice(i + 1, i + 5);
    const idxQuero = janela.findIndex((x) => ["quero", "querer", "queria", "desejo", "pretendo"].includes(x));
    if (idxQuero >= 0 && janela.slice(0, idxQuero)
      .every((x) => PREENCHIMENTO_OPTOUT.has(x) || x === "vou")) {
      const depois = i + 1 + idxQuero + 1;
      if (p[depois] === "receber" || p[depois + 1] === "receber") {
        const inicioObjeto = p[depois] === "receber" ? depois + 1 : depois + 2;
        const idxObjeto = achaObjetoOptOut(p, inicioObjeto, 5);
        if (idxObjeto >= 0) return true; // link não é objeto: recusa simples segue
      }
      // "não quero (mais) participar/fazer parte disso/de vocês"
      // (reauditoria 18: o "mais" no meio não quebra o slot).
      {
        let depoisParte = depois;
        if (p[depoisParte] === "mais") depoisParte++;
        if (["participar",
            // "não quero (mais) integrar isso/a lista", "não quero
            // pertencer a isso/essa lista" (reauditoria 19), mesmo
            // complemento; lista de compras/pedido quebra.
            "integrar", "pertencer"].includes(p[depoisParte] ?? "")
          || (p[depoisParte] === "fazer" && p[depoisParte + 1] === "parte")) {
          const idxParte = p[depoisParte] === "fazer"
            ? depoisParte + 1 : depoisParte;
          if (complementoParticipar(idxParte + 1)) return true;
        }
        // "não quero/desejo (mais) cadastro aí/com vocês",
        // "não quero me cadastrar aí" (reauditoria 18): cadastro/
        // inscrição/cadastrar + sinal aí/aqui/com vocês/nenhum/mais.
        // Hoje/pedido depois quebra ("não quero cadastro hoje").
        let depoisCadastro = depois;
        let sinalCadastro = false;
        while (["mais", "nenhum", "nenhuma"].includes(p[depoisCadastro] ?? "")) {
          sinalCadastro = true;
          depoisCadastro++;
        }
        if (["meu", "minha", "meus", "minhas"]
          .includes(p[depoisCadastro] ?? "")) depoisCadastro++;
        if (["cadastro", "cadastros", "inscricao", "inscricoes",
            // "não quero perfil aí", "não quero meu cadastro/perfil
            // aí" (reauditoria 19), mesmo sinal aí/com vocês/mais.
            "perfil", "perfis",
            // Alvo "aí" completo (reauditorias 20/21): "não quero
            // minha ficha/assinatura/conta aí (de novo)", "não
            // quero meu registro/nome/número/histórico/endereço
            // aí/com vocês", "não quero meu nome nessa/na lista
            // (de vocês)", mesmo sinal aí/com vocês/mais/nenhum/
            // lista; hoje no resto e lista de compras quebram e
            // sozinho sem aí segue fora como cadastro ("não quero
            // minha conta/ficha/nome/histórico" não entra, fecha
            // conta é menor fora).
            "ficha", "fichas", "registro", "registros",
            "assinatura", "assinaturas", "conta", "contas",
            "nome", "nomes", "numero", "numeros",
            "telefone", "telefones", "celular", "celulares",
            "zap", "whatsapp", "contato", "contatos",
            "email", "emails", "mail", "dados",
            "historico", "historicos", "endereco", "enderecos"]
          .includes(p[depoisCadastro] ?? "")) {
          const resto = p.slice(depoisCadastro + 1);
          if ((sinalCadastro || resto.some((x) =>
              ["ai", "aqui", "voces", "voce", "nenhum", "nenhuma",
                "lista", "listas", "mailing", "cadastro"]
                .includes(x)))
            && !temListaEscopoDepois(depoisCadastro)
            && resto.every((x) => PREENCHIMENTO_OPTOUT.has(x)
              || ["lista", "listas", "mailing", "cadastro",
                "cadastros", "grupo", "base", "canal", "sistema"]
                .includes(x))) return true;
        }
        const idxCadastrar = p[depoisCadastro] === "me"
          ? depoisCadastro + 1 : depoisCadastro;
        if (["cadastrar", "inscrever"].includes(p[idxCadastrar] ?? "")
          && p.slice(idxCadastrar + 1).every((x) =>
            PREENCHIMENTO_OPTOUT.has(x))) return true;
      }
      if (p[depois] === "saber" || (p[depois] === "mais" && p[depois + 1] === "saber")) {
        const idxSaber = p[depois] === "saber" ? depois : depois + 1;
        if (complementoEhOptOut(p, idxSaber + 1)) return true;
      }
      // Reauditoria 14 — não quero (mais) + relação/canal/número:
      // "não quero (mais) ouvir falar de vocês/disso", "não quero
      // (mais) vocês no meu zap/whatsapp/número/celular" (ou vocês
      // aqui), "não quero (mais) esse número me chamando/ligando/
      // escrevendo", "não quero (mais) relação (nenhuma) com
      // vocês". Item/terceiro quebra: "não quero ouvir falar de
      // coca", "não quero mais pizza", "não quero relação com o
      // pedido anterior" não entram; "quero pedir" positivo junto
      // vence, como sempre.
      {
        let k = depois;
        while (["mais", "nenhum", "nenhuma"].includes(p[k] ?? "")) k++;
        // Ouvir/escutar (falar) de vocês: "falar" é opcional
        // (reauditoria 15) e escutar é sinônimo de ouvir no mesmo
        // slot (reauditoria 16) — "não quero (mais) ouvir/escutar
        // (nada) de vocês (nunca mais)", "não quero mais escutar
        // vocês". Item/terceiro depois quebra ("ouvir de coca/do
        // motoboy", "escutar música" sem vocês não entra).
        if (["ouvir", "escutar", "escute", "escutando", "ouvindo"]
          .includes(p[k] ?? "")) {
          const inicioOuvir = p[k + 1] === "falar" ? k + 2 : k + 1;
          if (p.slice(inicioOuvir, inicioOuvir + 5).some((x) =>
              ["voces", "voce", "disso", "nisso", "dai", "daqui"]
                .includes(x))
            && !p.slice(inicioOuvir, inicioOuvir + 5).some((x) =>
              ["motoboy", "entregador", "atendente", "coca", "pizza",
                "musica", "audio"].includes(x))) return true;
        }
        if (["voces", "voce"].includes(p[k] ?? "")) {
          const restoVoces = p.slice(k + 1, k + 7);
          if (restoVoces.some((x) => ["zap", "whatsapp", "numero",
              "celular", "telefone", "aqui"].includes(x))
            && restoVoces.every((x) => PREENCHIMENTO_OPTOUT.has(x)
              || ["zap", "whatsapp", "numero", "celular", "telefone",
                "aqui", "hoje"].includes(x))) return true;
        }
        if (["numero", "telefone", "celular", "zap", "whatsapp",
            "contato"]
            .includes(p[k] ?? "")
          || (["esse", "essa", "este", "esta", "o", "a"].includes(p[k] ?? "")
            && ["numero", "telefone", "celular", "zap", "whatsapp",
              "contato"]
              .includes(p[k + 1] ?? ""))) {
          const idxCanal = ["numero", "telefone", "celular", "zap",
            "whatsapp", "contato"].includes(p[k] ?? "") ? k : k + 1;
          const restoCanal = p.slice(idxCanal + 1, idxCanal + 6);
          if (restoCanal.includes("me")
            && restoCanal.some((x) => VERBOS_CONTATO.has(x)
              || VERBOS_ENVIAR.has(x))) return true;
          // Esse número no meu canal (reauditoria 15): "não quero
          // esse número no meu zap/whatsapp", "esse telefone aqui".
          // Terceiro/item depois quebra ("esse número do motoboy no
          // meu zap"); hoje sozinho não entra (adiamento).
          if (restoCanal.some((x) => ["zap", "whatsapp", "celular",
              "telefone", "numero", "instagram", "telegram", "aqui"]
              .includes(x))
            && restoCanal.every((x) => PREENCHIMENTO_OPTOUT.has(x)
              || ["zap", "whatsapp", "celular", "telefone", "numero",
                "instagram", "telegram", "aqui", "hoje"].includes(x))) {
            return true;
          }
        }
        // Relação/vínculo/ligação/contato: "não quero (mais)
        // (manter) relação/vínculo/ligação/contato (nenhum) com
        // vocês"; nenhum/nenhuma sozinho também é o sinal. Pedido
        // anterior/terceiro depois quebra.
        const idxRelacao = ["manter", "mantendo"].includes(p[k] ?? "")
          ? k + 1 : k;
        if (["relacao", "relacoes", "vinculo", "vinculos",
            "ligacao", "ligacoes", "contato", "contatos",
            // "não quero parceria com vocês" (reauditoria 20).
            "parceria", "parcerias"]
          .includes(p[idxRelacao] ?? "")) {
          const restoRelacao = p.slice(idxRelacao + 1, idxRelacao + 7);
          if ((restoRelacao.some((x) => ["voces", "voce", "pizzaria",
                "loja"].includes(x))
              || restoRelacao.some((x) => ["nenhuma", "nenhum",
                "alguma", "algum"].includes(x)))
            && restoRelacao.every((x) => PREENCHIMENTO_OPTOUT.has(x)
              || ["voces", "voce", "pizzaria", "loja", "nenhuma",
                "nenhum", "alguma", "algum"].includes(x))) return true;
        }
      }
      // Objeto direto: "não quero oferta/novidade/publicidade/
      // ligações/chamadas/conversa/qualquer coisa/nenhum tipo de
      // mensagem" (quantificador é preenchimento no caminho).
      // Cardápio/isso sem "mais" segue recusa simples registrada.
      const idxObjeto = achaObjetoOptOut(p, depois, 5);
      if (idxObjeto >= 0
        && (p.slice(depois).some((x) =>
            ["mais", "totalmente"].includes(x))
          || OBJETOS_OPTOUT_SEM_MAIS.has(p[idxObjeto])
          || ["contato", "conversa", "conversas"].includes(p[idxObjeto]))
        // "não quero oferta hoje" sozinho é escopo do dia
        // (reauditoria 19), não despedida; com querer pedir o
        // link já voltava e continua voltando.
        && !p.slice(idxObjeto + 1).includes("hoje")) {
        return true;
      }
      if (p[depois] === "mais"
        && ["aqui", "disso", "nisso"].includes(p[depois + 1] ?? "")) return true;
    }
    // "não vou/pretendo (mais) querer nada/aqui"
    const idxVou = janela.findIndex((x) => ["vou", "pretendo"].includes(x));
    if (idxVou >= 0) {
      const depois = p.slice(i + 1 + idxVou + 1, i + 1 + idxVou + 6);
      const idxReceber = depois.indexOf("receber");
      if (idxReceber >= 0
        && achaObjetoOptOut(p, i + 1 + idxVou + 1 + idxReceber + 1, 5) >= 0) return true;
      if (depois.includes("querer")
        && (depois.includes("nada") || depois.includes("aqui")
          || achaObjetoOptOut(p, i + 1 + idxVou + 1, 6) >= 0)) return true;
    }
  }

  // Interesse sem item: "(não tenho/sem/zero) interesse", invertido
  // "interesse (é) zero/nenhum", "não me interessa (mais)". Com item
  // ("interesse zero na coca") é recusa do item, não da conversa.
  for (let i = 0; i < p.length; i++) {
    if (p[i] === "interesse") {
      let j = i + 1;
      if (p[j] === "e") j++; // "interesse é zero" (normalizado sem acento)
      if (["zero", "nenhum", "nenhuma"].includes(p[j] ?? "")
        && complementoEhOptOut(p, j + 1)) return true;
      if (p.slice(Math.max(0, i - 4), i).some((x) =>
        ["sem", "zero", "nenhum", "nenhuma", "tenho", "perdi"].includes(x)
        || NEGACOES_QUER_PEDIR.has(x))) {
        if (complementoEhOptOut(p, i + 1)) return true;
      }
    }
    if (p[i] === "interessa"
      && p.slice(Math.max(0, i - 3), i).some((x) => NEGACOES_QUER_PEDIR.has(x))) {
      if (complementoEhOptOut(p, i + 1)) return true;
    }
  }

  // "já falei/disse/avisei que não quero (mais)" sem item depois.
  for (let i = 0; i < p.length; i++) {
    if (!["falei", "disse", "avisei"].includes(p[i])) continue;
    const resto = p.slice(i + 1, i + 7);
    const idxNeg = resto.findIndex((x) => NEGACOES_QUER_PEDIR.has(x));
    if (idxNeg < 0) continue;
    const depoisNeg = resto.slice(idxNeg + 1);
    if (depoisNeg.length === 0) return true; // "já disse que não"
    if (depoisNeg[0] !== "quero") continue;
    const depoisQuero = depoisNeg.slice(1);
    if (depoisQuero.every((x) => PREENCHIMENTO_OPTOUT.has(x)
      || OBJETOS_OPTOUT.has(x))) return true;
  }

  // Reauditoria 17 — cansaço + escutar/ouvir vocês: cansei/cansamos/
  // cansado/farto e não aguento/suporto + escutar/ouvir + vocês/de
  // vocês/dis so. Sinal vocês/disso é obrigatório: "cansei de
  // escutar música" e "cansei de vocês" sozinho (menor) não entram;
  // negação antes da cabeça também não ("não cansei de escutar
  // vocês" é o contrário).
  const ESCUTAR_OUVIR = ["escutar", "escute", "escutando", "ouvir",
    "ouvindo", "ouvi"];
  for (let i = 0; i < p.length; i++) {
    let inicioCansaco = -1;
    if (["cansei", "cansamos", "cansado", "cansada", "farto", "farta",
      // "chega de escutar isso de vocês" (reauditoria 19): chega/
      // basta/para de escutar/ouvir, mesmo sinal obrigatório —
      // "chega/cansei de vocês" sozinho segue menor fora.
      "chega", "basta", "para", "pare", "parem"].includes(p[i])) {
      const antes = p.slice(Math.max(0, i - 3), i)
        .filter((x) => !["estou", "to", "tou", "estava", "eu"].includes(x));
      if (antes.some((x) => NEGACOES_QUER_PEDIR.has(x))) continue;
      inicioCansaco = i + 1;
    } else if (NEGACOES_QUER_PEDIR.has(p[i])) {
      for (let j = i + 1; j < Math.min(p.length, i + 5); j++) {
        if (["aguento", "suporto", "aguentando", "suportando"]
          .includes(p[j])) { inicioCansaco = j + 1; break; }
        if (!PREENCHIMENTO_OPTOUT.has(p[j])
          && !["estou", "to", "tou"].includes(p[j])) break;
      }
    }
    if (inicioCansaco < 0) continue;
    for (let k = inicioCansaco;
      k < Math.min(p.length, inicioCansaco + 5); k++) {
      if (ESCUTAR_OUVIR.includes(p[k])) {
        const resto = p.slice(k + 1);
        if (resto.some((x) => ["voces", "voce", "disso", "nisso",
            // "cansei de ouvir isso daí" (reauditoria 19).
            "dai", "daqui"].includes(x))
          && resto.every((x) => PREENCHIMENTO_OPTOUT.has(x)
            // "escutar/ouvir isso de vocês" (reauditoria 18): isso
            // no meio é preenchimento; sinal vocês/disso continua
            // obrigatório e música/motoboy depois quebra.
            || ["disso", "nisso", "nada", "falar", "isso", "dai",
              "daqui"].includes(x))) {
          return true;
        }
        break;
      }
      if (!PREENCHIMENTO_OPTOUT.has(p[k])) break;
    }
  }

  // Reauditoria 17 — proibir contato e não voltar a contatar, mesmo
  // sinal de contato: me + mandar/enviar/chamar/ligar/contatar/
  // escrever (objeto de opt-out ou só preenchimento depois — item
  // quebra: "proíbo me mandar coca", "não voltem a mandar coca"),
  // mandar/enviar + objeto/pra mim, contatar/ligar/chamar pra mim
  // ou só preenchimento (terceiro quebra: "chamar o motoboy").
  const sinalContatoEm = (k: number): boolean => {
    // "nunca (mais)" posposto é preenchimento (reauditoria 18):
    // "não volte a me contatar nunca", "não voltem a me chamar
    // nunca mais" — terceiro/item depois continua quebrando.
    const restoLimpo = (resto: string[]): boolean =>
      resto.every((x) => PREENCHIMENTO_OPTOUT.has(x)
        || CANAIS.has(x) || NEGACOES_QUER_PEDIR.has(x)
        // Alvo uniforme (reauditoria 34): comigo/conosco =
        // pra mim/nós no resto limpo.
        || x === "comigo");
    // Ficar/estar aspectual é preenchimento entre a cabeça e
    // o sinal (reauditoria 35): não voltem/tornem a ficar/
    // estar fazendo propaganda encerra igual evitem/parem de
    // ficar fazendo e não voltem a fazer, uniforme fazer/
    // fazendo em todas as cabeças — e o mesmo p/ ficar
    // mandando/ligando/falando. Fazendo comida/hoje/pro
    // motoboy continua quebrando no objeto/qualificador.
    if (["ficar", "ficarem", "fica", "ficam", "ficando",
      "fique", "fiquem", "estar", "estarem", "estando",
      "esteja", "estejam"].includes(p[k] ?? "")) {
      return sinalContatoEm(k + 1);
    }
    // Voltar/tornar a é o mesmo aspectual (reauditoria 42):
    // sem/nada de voltar a ficar ligando e sem voltar a ligar
    // encerram igual sem ficar ligando/sem ligar e igual não
    // voltem a ficar ligando, em todas as cabeças que usam
    // este sinal (sem/nada de, evitem, proibido) e na
    // coordenação tanto…quanto/como. Sem sinal depois não
    // entra ("sem voltar a casa/pedir" segue fora no resto).
    if (["voltar", "voltarem", "tornar", "tornarem"]
      .includes(p[k] ?? "")
      && ["a", "de"].includes(p[k + 1] ?? "")) {
      return sinalContatoEm(k + 2);
    }
    // Continuar é o mesmo aspectual de ficar/estar/voltar
    // (reauditoria 43), em todas as cabeças que usam este
    // sinal: sem/nada de continuar ligando, sem/nada de
    // continuar a ligar/falar comigo, evitem/proibido/evite
    // continuar ligando/falando comigo encerram igual sem
    // ficar ligando/evitem ficar ligando, e na coordenação
    // tanto…como/quanto. Sem sinal depois não entra (sem
    // continuar fazendo comida/pedir pizza segue fora no
    // resto), hoje/terceiro quebra e positivo sem cabeça
    // continua fora.
    if (["continuar", "continuarem", "continuando"]
      .includes(p[k] ?? "")) {
      return sinalContatoEm(p[k + 1] === "a" ? k + 2 : k + 1);
    }
    if (p[k] === "me"
      && (VERBOS_ENVIAR.has(p[k + 1] ?? "")
        || VERBOS_CONTATO.has(p[k + 1] ?? "")
        || VERBOS_INCOMODAR.has(p[k + 1] ?? ""))) {
      const resto = p.slice(k + 2);
      return achaObjetoOptOut(p, k + 2, 5) >= 0
        || restoLimpo(resto);
    }
    if (p[k] === "me" && VERBOS_OFERECER.has(p[k + 1] ?? "")) {
      return oferecerOptOutEm(p, k + 1, true);
    }
    // Me falar/conversar é o mesmo sinal de me chamar/ligar
    // (reauditoria 37, menor): evitem/proibido/sem me falar
    // (mais/de vez) encerra igual para de me falar; terceiro/
    // item no resto quebra (me falar do motoboy/sobre pizza).
    if (p[k] === "me"
      && ["fala", "fale", "falem", "falar", "falando",
        "conversa", "converse", "conversem", "conversar",
        "conversando"].includes(p[k + 1] ?? "")) {
      return p.slice(k + 2).every((x) =>
        PREENCHIMENTO_OPTOUT.has(x) || CANAIS.has(x)
        || NEGACOES_QUER_PEDIR.has(x) || OBJETOS_OPTOUT.has(x)
        || ["comigo", "vez"].includes(x));
    }
    // "evitem/proibido ofertar", "não voltem a ofertar" sem objeto,
    // mesmo sinal (reauditoria 20); item/hoje quebra no helper.
    if (VERBOS_OFERECER.has(p[k])) return oferecerOptOutEm(p, k, false, true);
    if (VERBOS_ENVIAR.has(p[k])) {
      // Enviar sem objeto + canal (reauditoria 35, menor):
      // evitem/não voltem a/proibido mandar pra mim no
      // whatsapp — e mandar no whatsapp com a cabeça forte —
      // encerra igual chamar/ligar no canal; terceiro/item/
      // hoje no resto quebra no resto limpo.
      return achaObjetoOptOut(p, k + 1, 5) >= 0
        || ((p.slice(k + 1).includes("mim")
            || p.slice(k + 1).includes("comigo")
            || p.slice(k + 1).some((x) => CANAIS.has(x)))
          && restoLimpo(p.slice(k + 1)));
    }
    // Fazer + objeto (reauditoria 34), mesmo sinal: "evitem
    // fazer propaganda", "não voltem a fazer propaganda".
    if (["fazer", "fazendo", "faca", "facam", "faz", "fazem"]
      .includes(p[k])) {
      return achaObjetoOptOut(p, k + 1, 5) >= 0;
    }
    if (VERBOS_CONTATO.has(p[k])) {
      const resto = p.slice(k + 1);
      return resto.every((x) => PREENCHIMENTO_OPTOUT.has(x)
        || CANAIS.has(x) || OBJETOS_OPTOUT.has(x)
        || NEGACOES_QUER_PEDIR.has(x) || x === "comigo");
    }
    // Incomodar/perturbar/perseguir... com a cabeça forte
    // (reauditoria 35): evitem/não voltem a/proibido incomodar
    // a gente encerra igual parem de incomodar a gente e não
    // incomodem a gente de vez — resto limpo decide, terceiro/
    // item/hoje quebra. "Estresse" substantivo sozinho não é
    // o verbo, como no parem/chega de.
    if (VERBOS_INCOMODAR.has(p[k])) {
      if (p[k] === "estresse") return false;
      return restoIncomodarLimpo(k + 1);
    }
    if (VERBOS_INSISTIR.has(p[k])) return complementoEhOptOut(p, k + 1);
    // Falar/conversar comigo (reauditoria 19), mesmo sinal p/
    // evitar/voltar/tornar/proibir: "evitem falar comigo", "não
    // voltem/tornem a falar comigo (nunca)". Gerúndio idem
    // (reauditoria 36): evitem/não voltem a/proibido ficar/
    // estar falando/conversando comigo/com a gente encerra
    // igual o infinitivo e igual ficar ligando/chamando — o
    // ficar/estar acima já é preenchimento, faltava o gerúndio
    // na lista. Terceiro/hoje depois quebra ("falar com o
    // motoboy", "falando comigo hoje").
    if (["fala", "fale", "falem", "falar", "falando", "conversa",
        "converse", "conversem", "conversar", "conversando"]
        .includes(p[k])) {
      const resto = p.slice(k + 1);
      // Alvo uniforme: comigo/conosco = pra mim/nós.
      return (resto.includes("comigo") || resto.includes("mim"))
        && resto.every((x) => PREENCHIMENTO_OPTOUT.has(x)
          || NEGACOES_QUER_PEDIR.has(x)
          || ["comigo", "vez"].includes(x));
    }
    // "evitem/proibido tentar me vender coisa": tentar é
    // preenchimento antes do sinal.
    if (["tentar", "tenta", "tente", "tentem", "tentando", "tentam"]
      .includes(p[k])) return sinalContatoEm(k + 1);
    return false;
  };
  // Proibir: "proíbo vocês de me mandar mensagem", "estão proibidos
  // de me contatar", "fica proibido me mandar mensagem/mandar
  // mensagem pra mim", "proibido contato". Terceiro antes do sinal
  // quebra ("proíbo o motoboy de me chamar"); item sem sinal também
  // ("fica proibido fumar aqui", "proíbo vocês de mandar coca").
  for (let i = 0; i < p.length; i++) {
    if (!["proibo", "proibe", "proibem", "proibindo", "proibido",
      "proibida", "proibidos", "proibidas", "proibicao"].includes(p[i])) {
      continue;
    }
    for (let k = i + 1; k < Math.min(p.length, i + 9); k++) {
      if (["motoboy", "entregador", "atendente", "ele", "ela", "eles",
        "elas"].includes(p[k])) break;
      if (sinalContatoEm(k)) return true;
      if ((OBJETOS_OPTOUT_SEM_MAIS.has(p[k])
          || ["contato", "conversa", "conversas"].includes(p[k]))
        && objetoOptOutEm(p, k)) {
        return true; // "fica proibido contato/mensagem"
      }
      if (!PREENCHIMENTO_OPTOUT.has(p[k])
        && !["estao", "esta", "ficam", "ficou", "ser", "de"].includes(p[k])) {
        break;
      }
    }
  }
  // Não voltar/tornar a: "não voltem a me chamar/ligar/escrever",
  // "não voltem a mandar mensagem pra mim", "não volte a me
  // chamar", "não tornem/torne a me chamar/ligar" (reauditoria 18:
  // tornar a = voltar a; o "a" é opcional). Item/terceiro depois
  // quebra nos sinais acima; "não voltem a pedir/comprar" não tem
  // sinal de contato.
  for (let i = 0; i < p.length; i++) {
    if (!NEGACOES_QUER_PEDIR.has(p[i])) continue;
    for (let j = i + 1; j < Math.min(p.length, i + 5); j++) {
      if (["volte", "voltem", "volta", "voltam", "voltar",
        "voltarem", "torne", "tornem", "torna", "tornam",
        "tornar", "tornarem"].includes(p[j])) {
        let k = j + 1;
        if (["a", "de"].includes(p[k] ?? "")) k++;
        if (sinalContatoEm(k)) return true;
        break;
      }
      if (!PREENCHIMENTO_OPTOUT.has(p[j])) break;
    }
  }

  // Evitar contato (reauditoria 18), mesmo sinal do proibir/voltar:
  // "evitem/evita/evite me contatar/ligar", "evitem mandar mensagem
  // pra mim", "evitem contato comigo". Terceiro/item depois quebra
  // no sinal ("evitem chamar o motoboy", "evitem mandar coca").
  for (let i = 0; i < p.length; i++) {
    if (!["evita", "evite", "evitem", "evitar", "evitando", "evitam"]
      .includes(p[i])) continue;
    if (NEGACOES_QUER_PEDIR.has(p[i - 1] ?? "")) continue;
    for (let k = i + 1; k < Math.min(p.length, i + 5); k++) {
      if (sinalContatoEm(k)) return true;
      if ((OBJETOS_OPTOUT_SEM_MAIS.has(p[k])
          || ["contato", "conversa", "conversas"].includes(p[k]))
        && objetoOptOutEm(p, k)
        && p.slice(k + 1).every((x) => PREENCHIMENTO_OPTOUT.has(x)
          || CANAIS.has(x) || x === "comigo")) return true;
      if (!PREENCHIMENTO_OPTOUT.has(p[k])
        && !["estar", "estando"].includes(p[k])) break;
    }
  }
  // Sem/nada de + sinal de contato (reauditoria 37, menor),
  // mesma cabeça forte de evitem/proibido: "sem falar
  // comigo", "nada de falar comigo", "sem conversar com a
  // gente", "nada de ficar conversando com a gente", "sem
  // falar cmg", "sem ligar pra mim", "nada de mandar
  // mensagem pra mim" encerram igual evitem falar comigo.
  // Terceiro/item/hoje quebra no sinal/qualificador (sem
  // falar com o motoboy, nada de pizza, sem falar comigo
  // hoje seguem fora) e menor sem decisão não abre (sem
  // mimo continua fora: mimo não é sinal de contato).
  for (let i = 0; i < p.length; i++) {
    let k = p[i] === "sem" ? i + 1
      : (p[i] === "nada" && p[i + 1] === "de") ? i + 2 : -1;
    // "sem/nada de vocês continuarem/ficarem ligando" é a
    // mesma cabeça de "evitem vocês continuarem ligando"
    // (reauditoria 44): vocês é preenchimento antes do sinal.
    while (k >= 0 && ["voces", "voce"].includes(p[k] ?? "")) k++;
    if (k >= 0 && k < p.length && sinalContatoEm(k)) return true;
  }
  // Proibido invertido (reauditoria 18): objeto + proibido(a) +
  // resto limpo — "contato proibido (comigo)", "mensagem/ligação
  // proibida pra mim". Terceiro depois quebra ("mensagem proibida
  // pro motoboy"); item não é objeto do slot.
  for (let i = 0; i + 1 < p.length; i++) {
    if (!(OBJETOS_OPTOUT_SEM_MAIS.has(p[i])
        || ["contato", "conversa", "conversas"].includes(p[i]))
      || !objetoOptOutEm(p, i)) continue;
    if (!["proibido", "proibida", "proibidos", "proibidas"]
      .includes(p[i + 1])) continue;
    if (p.slice(i + 2).every((x) => PREENCHIMENTO_OPTOUT.has(x)
      || CANAIS.has(x) || x === "comigo")) return true;
  }
  // Não atendo/respondo vocês (reauditoria 18): "não atendo/respondo
  // mais vocês", "não vou (mais) atender/responder vocês". Sinal
  // vocês/ninguém obrigatório; motoboy/pedido/hoje depois quebra.
  for (let i = 0; i < p.length; i++) {
    if (!NEGACOES_QUER_PEDIR.has(p[i])) continue;
    for (let j = i + 1; j < Math.min(p.length, i + 6); j++) {
      if (["atendo", "atendemos", "respondo", "respondemos",
        "atender", "responder"].includes(p[j])) {
        const resto = p.slice(j + 1);
        if (resto.some((x) => ["voces", "voce", "ninguem"].includes(x))
          && resto.every((x) => PREENCHIMENTO_OPTOUT.has(x)
            || NEGACOES_QUER_PEDIR.has(x)
            // "não atendo/respondo (mais) ninguém daí", "não vou
            // mais responder ninguém daí" (reauditoria 19).
            || ["ninguem", "dai", "daqui"].includes(x))) {
          return true;
        }
        break;
      }
      if (!PREENCHIMENTO_OPTOUT.has(p[j])
        && !["vou", "vamos"].includes(p[j])) break;
    }
  }

  // Deixei/parei de atender/responder vocês (reauditoria 19):
  // sinal vocês/ninguém/daí obrigatório; motoboy/pedido/hoje
  // depois quebra, sem sinal não entra.
  for (let i = 0; i < p.length; i++) {
    if (!["deixei", "deixamos", "parei", "paramos"].includes(p[i])) {
      continue;
    }
    let j = i + 1;
    if (p[j] === "de") j++;
    if (!["atender", "responder"].includes(p[j] ?? "")) continue;
    const resto = p.slice(j + 1);
    if (resto.some((x) => ["voces", "voce", "ninguem", "dai", "daqui"]
        .includes(x))
      && resto.every((x) => PREENCHIMENTO_OPTOUT.has(x)
        || NEGACOES_QUER_PEDIR.has(x)
        || ["ninguem", "dai", "daqui"].includes(x))) return true;
  }

  // Reauditoria 17 — desejo ser contatado: não desejo/quero/queria/
  // pretendo ser contatado/chamado/ligado/procurado (e os outros
  // particípios do slot), negação antes do verbo ou entre verbo e
  // ser ("desejo não ser chamado"). Sem negação não entra ("quero
  // ser chamado" é o contrário); "não desejo pizza" não tem ser.
  for (let i = 0; i < p.length; i++) {
    if (!["quero", "desejo", "queria", "pretendo", "querendo"]
      .includes(p[i])) continue;
    let negado = p.slice(Math.max(0, i - 3), i)
      .some((x) => NEGACOES_QUER_PEDIR.has(x));
    for (let k = i + 1; k < Math.min(p.length, i + 5); k++) {
      if (NEGACOES_QUER_PEDIR.has(p[k])) { negado = true; continue; }
      if (p[k] === "ser" && negado
        && PARTICIPIOS_CONTATO.has(
          p[k + 1] === "mais" ? (p[k + 2] ?? "") : (p[k + 1] ?? ""))
        && !temQualificadorTemporal(p.slice(k + 2))
        && !p.slice(k + 2).some((x) =>
          ["motoboy", "entregador"].includes(x))) {
        return true;
      }
      if (!PREENCHIMENTO_OPTOUT.has(p[k])) break;
    }
  }

  // Reauditoria 17 — encher/lotar/entupir/sobrecarregar meu canal
  // no presente/passado: "vocês lotam/enchem meu whatsapp (de
  // mensagem)", "encheu/entupiram meu whatsapp de mensagem",
  // "sobrecarregaram meu zap de mensagem, parem". Meu/minha + canal
  // é o sinal; copo/caixa/loja e canal de terceiro não entram, item
  // depois do canal quebra ("lotam meu whatsapp de coca").
  const VERBOS_ENCHER_CANAL = new Set([
    "enche", "enchem", "encheu", "encheram",
    "lota", "lotam", "lotou", "lotaram",
    "inunda", "inundam", "inundou", "inundaram",
    "entupe", "entupem", "entupiu", "entupiram",
    "sobrecarrega", "sobrecarregam", "sobrecarregou",
    "sobrecarregaram",
  ]);
  for (let i = 0; i < p.length; i++) {
    if (!VERBOS_ENCHER_CANAL.has(p[i])) continue;
    for (let j = i + 1; j < Math.min(p.length, i + 5); j++) {
      if (["meu", "minha"].includes(p[j]) && CANAIS.has(p[j + 1] ?? "")) {
        if (p.slice(j + 2).every((x) => PREENCHIMENTO_OPTOUT.has(x)
          || OBJETOS_OPTOUT.has(x)
          || ["parem", "param", "pare", "para", "chega", "basta",
            "assim"].includes(x))) return true;
        break;
      }
      if (!PREENCHIMENTO_OPTOUT.has(p[j])) break;
    }
  }

  // Reauditoria 17 — figurar/constar em lista negado: "não quero
  // figurar/constar em lista nenhuma", "não quero constar na lista
  // de vocês". Sem negação não entra ("quero figurar na lista");
  // lista de compras/pedido é escopo, como na inclusão negada.
  for (let i = 0; i < p.length; i++) {
    if (!["figurar", "constar", "figuro", "consto", "figurando",
      "constando", "figure", "conste"].includes(p[i])) continue;
    if (!p.slice(Math.max(0, i - 6), i).some((x) =>
      NEGACOES_QUER_PEDIR.has(x))) continue;
    for (let k = i + 1; k < Math.min(p.length, i + 6); k++) {
      if (["lista", "listas", "mailing"].includes(p[k])) {
        if (!listaEscopoPedido(k)) return true;
        break;
      }
      if (!PREENCHIMENTO_OPTOUT.has(p[k])
        && !["nessa", "nesse", "nessas", "nesses"].includes(p[k])) break;
    }
  }

  // Reauditoria 17 — fim total sem o substantivo do slot:
  // desliguei/desligar de vocês (ou da lista/base/canal — "desliguei
  // o celular/a ligação" não entra), não faço mais parte disso
  // (pedido/lista de compras quebra), acabou/encerrei tudo entre
  // nós/com vocês (terceiro quebra), não existe relação entre a
  // gente e sem vínculo/relação nenhuma (ligação exige sinal de
  // vocês/nenhum/entre — telefônica fora), pôr fim/finalizar/
  // terminar com + objeto de contato (pedido/item/demora quebra).
  for (let i = 0; i < p.length; i++) {
    if (["desliguei", "desligamos", "desligar", "desliga", "desligue",
      "desliguem", "desligando"].includes(p[i])) {
      for (let k = i + 1; k < Math.min(p.length, i + 6); k++) {
        if (["voces", "voce", "disso", "nisso", "dai", "grupo",
          "conversa", "base", "canal", "cadastro", "sistema",
          "inscricao"].includes(p[k])) return true;
        if (["lista", "listas", "mailing"].includes(p[k])) {
          if (!listaEscopoPedido(k)) return true;
          break;
        }
        if (!PREENCHIMENTO_OPTOUT.has(p[k])) break;
      }
    }
    if (["acabou", "acabaram", "encerrei", "encerramos", "encerrou",
      "terminei", "terminamos", "terminou", "cortei", "cortamos",
      "rompi", "rompemos"].includes(p[i])) {
      // "acabou/terminou/encerrou (de vez) entre nós/a gente" sem o
      // "tudo" (reauditorias 18/20: "de vez" no meio também é
      // preenchimento); terceiro/pedido depois quebra no resto.
      let baseEntre = i + 1;
      // "de vez/pra sempre" já virou "totalmente" (reauditoria 25).
      if (p[baseEntre] === "totalmente") baseEntre += 1;
      if (p[baseEntre] === "de" && p[baseEntre + 1] === "vez") {
        baseEntre += 2;
      }
      if (["acabou", "terminou", "encerrou"].includes(p[i])
        && p[baseEntre] === "entre"
        && (p[baseEntre + 1] === "nos"
          || (p[baseEntre + 1] === "a" && p[baseEntre + 2] === "gente"))) {
        const resto = p.slice(p[baseEntre + 1] === "nos"
          ? baseEntre + 2 : baseEntre + 3);
        if (resto.every((x) => PREENCHIMENTO_OPTOUT.has(x)
          || ["assim", "vez"].includes(x))) return true;
      }
      // "acabou/terminou/encerrou (de vez) entre mim e vocês/a
      // pizzaria" (reauditorias 19/20); terceiro/pedido quebra.
      if (["acabou", "terminou", "encerrou"].includes(p[i])
        && p[baseEntre] === "entre" && p[baseEntre + 1] === "mim"
        && p[baseEntre + 2] === "e") {
        const resto = p.slice(baseEntre + 3);
        if (resto.some((x) => ["voces", "voce", "pizzaria", "loja"]
            .includes(x))
          && resto.every((x) => PREENCHIMENTO_OPTOUT.has(x)
            || ["pizzaria", "loja", "vez", "assim"].includes(x))) {
          return true;
        }
      }
      // "acabou/terminou/encerrou (de vez) com vocês/comigo/a
      // pizzaria" (reauditoria 20), mesmo fim total; terceiro/
      // pedido/item depois quebra no resto limpo.
      if (["acabou", "terminou", "encerrou"].includes(p[i])
        && p[baseEntre] === "com") {
        const resto = p.slice(baseEntre + 1);
        if (resto.some((x) => ["voces", "voce", "comigo", "pizzaria",
            "loja"].includes(x))
          && resto.every((x) => PREENCHIMENTO_OPTOUT.has(x)
            || ["comigo", "pizzaria", "loja", "vez", "assim"]
              .includes(x))) return true;
      }
      for (let j = i + 1; j < Math.min(p.length, i + 5); j++) {
        if (p[j] === "tudo") {
          const resto = p.slice(j + 1);
          if (resto.some((x) => ["entre", "comigo", "voces", "voce",
              "pizzaria", "loja", "gente", "nos"].includes(x))
            && resto.every((x) => PREENCHIMENTO_OPTOUT.has(x)
              || ["entre", "comigo", "pizzaria", "loja", "gente", "nos",
                "assim", "vez"].includes(x))) return true;
          break;
        }
        if (!PREENCHIMENTO_OPTOUT.has(p[j]) && p[j] !== "vez") break;
      }
    }
  }
  for (let i = 0; i < p.length; i++) {
    // "não faço/fazemos (mais) parte disso/de vocês/da lista".
    if (!NEGACOES_QUER_PEDIR.has(p[i])) continue;
    for (let j = i + 1; j < Math.min(p.length, i + 5); j++) {
      if (["faco", "fazemos"].includes(p[j])) {
        let k = j + 1;
        if (p[k] === "mais") k++;
        if (p[k] === "parte"
          && p.slice(k + 1).every((x) => PREENCHIMENTO_OPTOUT.has(x)
            || ["disso", "nisso", "dai", "grupo", "conversa", "lista",
              "listas", "mailing", "base", "canal", "assim"].includes(x))
          && !p.slice(k + 1).some((x, m) =>
            ["lista", "listas", "mailing"].includes(x)
            && listaEscopoPedido(k + 1 + m))) return true;
        break;
      }
      if (!PREENCHIMENTO_OPTOUT.has(p[j])) break;
    }
    // "não existe/há (mais) relação/vínculo/ligação/contato entre a
    // gente/com vocês/nenhum".
    for (let j = i + 1; j < Math.min(p.length, i + 5); j++) {
      if (["existe", "existir", "ha", "haver"].includes(p[j])) {
        for (let k = j + 1; k < Math.min(p.length, j + 5); k++) {
          if (SUBST_RELACAO.includes(p[k])) {
            const resto = p.slice(k + 1);
            if (resto.every((x) => PREENCHIMENTO_OPTOUT.has(x)
                || ["entre", "gente", "nos", "comigo", "pizzaria",
                  "loja", "nenhum", "nenhuma", "algum", "alguma",
                  "assim", "vez"].includes(x))
              && (!["ligacao", "ligacoes"].includes(p[k])
                || resto.some((x) => ["entre", "voces", "voce",
                  "pizzaria", "loja", "nenhum", "nenhuma"].includes(x)))) {
              return true;
            }
            break;
          }
          if (!PREENCHIMENTO_OPTOUT.has(p[k])) break;
        }
        break;
      }
      if (!PREENCHIMENTO_OPTOUT.has(p[j])) break;
    }
  }
  // "sem vínculo/relação/contato nenhum(a) (com vocês)": sem +
  // substantivo de relação + sinal nenhum/vocês/entre. Terceiro/
  // pedido depois quebra no resto limpo.
  for (let i = 0; i < p.length; i++) {
    if (p[i] !== "sem") continue;
    for (let k = i + 1; k < Math.min(p.length, i + 5); k++) {
      if (SUBST_RELACAO.includes(p[k])) {
        const resto = p.slice(k + 1);
        if (resto.some((x) => ["nenhum", "nenhuma", "voces", "voce",
            "entre", "comigo", "pizzaria", "loja"].includes(x))
          && resto.every((x) => PREENCHIMENTO_OPTOUT.has(x)
            || ["entre", "gente", "nos", "comigo", "pizzaria", "loja",
              "nenhum", "nenhuma", "algum", "alguma", "assim"]
              .includes(x))) return true;
        break;
      }
      if (!PREENCHIMENTO_OPTOUT.has(p[k])) break;
    }
  }
  // Pôr fim/finalizar/terminar (com) + objeto de contato: "ponham
  // fim às mensagens pra mim", "finalizem as mensagens pra mim",
  // "terminem com essas mensagens/isso". Cardápio/menu/coisa seguem
  // recusa simples; pedido/item/demora não é objeto e quebra.
  const objetoFimEm = (inicio: number): boolean => {
    for (let k = inicio; k < Math.min(p.length, inicio + 6); k++) {
      if ((OBJETOS_OPTOUT.has(p[k]) && objetoOptOutEm(p, k)
          && !["cardapio", "menu", "coisa", "coisas"].includes(p[k]))
        || ["disso", "nisso"].includes(p[k])) {
        // "finalizem esse contato comigo" (reauditoria 18).
        return p.slice(k + 1).every((x) => PREENCHIMENTO_OPTOUT.has(x)
          || OBJETOS_OPTOUT.has(x)
          || ["assim", "comigo", "vez"].includes(x));
      }
      if (!PREENCHIMENTO_OPTOUT.has(p[k]) && p[k] !== "vez") return false;
    }
    return false;
  };
  for (let i = 0; i < p.length; i++) {
    if (["por", "poe", "ponha", "ponham", "puseram", "coloca",
      "coloque", "coloquem"].includes(p[i])) {
      for (let j = i + 1; j < Math.min(p.length, i + 4); j++) {
        if (p[j] === "fim") {
          if (objetoFimEm(j + 1)) return true;
          break;
        }
        if (!PREENCHIMENTO_OPTOUT.has(p[j])) break;
      }
    }
    if (["finaliza", "finalize", "finalizem", "finalizar",
      "finalizando", "termina", "termine", "terminem", "terminar",
      "terminando"].includes(p[i])) {
      if (objetoFimEm(i + 1)) return true;
    }
  }
  return false;
}
/**
 * Trecho topicalizado que é SÓ qualificador de escopo
 * (reauditoria 27): "essa semana", "nessa semana", "na coca",
 * "no domingo", "do último pedido", "no feriado", "pro motoboy",
 * "de vez em quando" — sem verbo/negação/objeto, só
 * preposição/demonstrativo/artigo/posse + o qualificador (e
 * por favor/obrigado de preenchimento). Vizinho de um trecho de
 * opt-out, ele qualifica aquele trecho ("essa semana, parem de
 * me ligar de vez" / "parem de me ligar de vez, essa semana" é
 * recusa da semana, não sair da conversa). Trecho com negação/
 * verbo decide sozinho como sempre ("não me liguem de vez, hoje
 * não" continua opt-out: "hoje não" não é qualificador puro) e
 * pizza solta não é qualificador puro (genérico aprovado; "na
 * pizza" com preposição é item, como "na coca").
 */
function trechoSoQualificadorEscopo(pOriginal: string[]): boolean {
  if (pOriginal.length === 0) return false;
  const ocasional = pOriginal.some((x, i) => x === "de"
    && pOriginal[i + 1] === "vez" && pOriginal[i + 2] === "em"
    && pOriginal[i + 3] === "quando");
  const p = ocasional ? pOriginal : normalizarDefinitivoOptOut(pOriginal);
  const permitidas = new Set([
    "de", "da", "do", "das", "dos", "na", "no", "nas", "nos", "em",
    "pro", "pra", "para", "com", "o", "a", "os", "as", "um", "uma",
    "meu", "minha", "meus", "minhas", "seu", "sua", "seus", "suas",
    "essa", "esse", "essas", "esses", "esta", "este", "estas",
    "estes", "nessa", "nesse", "nessas", "nesses", "nesta", "neste",
    "nestas", "nestes", "dessa", "desse", "dessas", "desses",
    "desta", "deste", "destas", "destes", "aquela", "aquele",
    "aquelas", "aqueles", "naquela", "naquele", "naquelas",
    "naqueles", "daquela", "daquele", "daquelas", "daqueles",
    "proxima", "proximo", "proximas", "proximos", "ultima",
    "ultimo", "ultimas", "ultimos", "hoje", "ontem", "anteontem",
    "amanha", "entardecer", "amanhecer", "anoitecer",
    "que", "vem", "passada", "passado", "passadas", "passados",
    "retrasada", "retrasado", "retrasadas", "retrasados",
    "anterior", "anteriores", "seguinte", "seguintes", "atual",
    "atuais", "corrente", "vigente", "presente", "fim", "final",
    "comeco", "inicio", "meio", "virada", "feira", "novo", "data",
    "comemorativa", "comemorativas", "dia", "dias", "maes", "pais",
    "namorados", "criancas", "util", "uteis", "vez", "quando",
    "totalmente", "por", "favor", "obrigado", "obrigada", "valeu",
    // Limitador/hora do dia/situação/festa topicalizados
    // (reauditoria 28): "por enquanto, ...", "de madrugada, ...",
    // "de férias, ...", "no feriadão, ...", "são joão, ...".
    "enquanto", "ora", "agora", "momento", "tempo", "um", "uma",
    "temporariamente", "provisoriamente", "momentaneamente",
    "ferias", "folga", "viagem", "viajando", "trabalho",
    "expediente", "servico", "sao", "joao", "festa", "junina",
    "black", "friday", "durante", "pela", "pelo", "toda", "todas",
    "todo", "todos", "penultimo", "penultima", "penultimos",
    "penultimas", "antepenultimo", "antepenultima",
    "pedido", "pedidos", "entrega", "entregas", "compra", "compras",
    "encomenda", "encomendas", "lista", "listas", "mailing",
    "participacao", "motoboy", "motoboys", "entregador",
    "entregadores", "atendente", "ele", "ela", "eles", "elas",
    "cliente", "clientes", "irmao", "irma", "marido", "esposa",
    "vizinho", "vizinha", "filho", "filha", "mae", "pai", "amigo",
    "amiga", "dele", "dela", "deles", "delas",
    ...PERIODOS_TEMPORAIS, ...HORAS_DIA, ...ORDINAIS_TEMPORAIS,
    ...DIAS_SEMANA, ...FESTAS_TEMPORAIS, ...MESES_NOMEADOS,
    ...[...ITENS_ESCOPO].filter((x) => x !== "pizza" && x !== "pizzas"),
  ]);
  // Topicalizado das classes da reauditoria 29: trecho curto
  // só do qualificador — "até eu voltar/segunda ordem/novo
  // aviso/lá", "daqui a uma semana/pouco", "ao entardecer/
  // amanhecer", "pro gerente/pra namorada", "nesse verão/nessa
  // etapa/nesse ciclo", "dormindo/trabalhando" — veta o opt-out
  // ao lado, antes ou depois. Guarda não veta: até mais/logo/
  // breve/já (despedida), pra mim/vocês, pro meu celular,
  // nessa lista/mailing/conversa, desse jeito, ao fim/limite,
  // gerúndio do próprio opt-out (insistindo).
  const q = p.filter((x) => !["favor", "obrigado", "obrigada",
    "valeu", "totalmente"].includes(x));
  const nomeLivre = (nome: string): boolean => !!nome
    && !NOMES_SEM_ESCOPO.has(nome)
    && !PREENCHIMENTO_OPTOUT.has(nome);
  // Alvo + temporal/terceiro topicalizado (reauditoria 35):
  // "com a gente hoje, não liguem de vez", "pra nós hoje,
  // não liguem", "a gente essa semana, não chamem" e "com a
  // gente do gerente, não falem" vetam o vizinho igual hoje/
  // essa semana/gerente topicalizados sozinhos — o alvo não
  // apaga o qualificador. Alvo sozinho continua sinal, não
  // qualificador ("pra nós/com a gente, não chamem" encerra),
  // e "hoje não"/"boa noite" topicalizados seguem guarda.
  const TERCEIROS_TOPICALIZADO = ["gerente", "chefe", "namorado",
    "namorada", "motoboy", "motoboys", "entregador",
    "entregadores", "atendente", "ele", "ela", "eles", "elas",
    "cliente", "clientes", "irmao", "irma", "marido", "esposa",
    "vizinho", "vizinha", "filho", "filha", "mae", "pai",
    "amigo", "amiga"];
  if (q.length >= 2 && q.length <= 6
    && q.some((x) => ["mim", "comigo", "gente", "ninguem"]
      .includes(x))
    && (temQualificadorTemporal(q)
      || q.some((x) => TERCEIROS_TOPICALIZADO.includes(x)))
    && q.every((x) => permitidas.has(x)
      || ["mim", "comigo", "gente", "ninguem", "voces", "voce",
        ...TERCEIROS_TOPICALIZADO].includes(x))) return true;
  if (q[0] === "ate" && q.length >= 2 && q.length <= 6
    && !["mais", "logo", "breve", "ja", "que"].includes(q[1])) {
    return true;
  }
  if (q[0] === "daqui" && q[1] === "a" && q.length >= 3
    && q.length <= 7) return true;
  // Topicalizado das classes da reauditoria 30: "daqui uns dias/
  // um mês/uma semana" sem "a", "à gerente/namorada" (a + nome
  // qualquer), "só hoje/agora/nessa semana", "enquanto eu não
  // voltar" e "antes/depois do almoço/da janta/das seis/de
  // almoçar/que eu voltar" vetam o opt-out ao lado, antes ou
  // depois, com/sem advérbio (q já sem totalmente). Guarda não
  // veta: a propaganda/conversa/lista, só isso, depois de vocês.
  if (q[0] === "daqui" && q.length >= 2 && q.length <= 5
    && temQualificadorTemporal(q)) return true;
  if (["a", "ao"].includes(q[0] ?? "") && q.length <= 4
    && q[1] !== "mesmo") {
    let j = 1;
    if (["o", "a", "os", "as", "meu", "minha", "meus", "minhas",
      "seu", "sua", "seus", "suas", "nosso", "nossa", "esse",
      "essa", "este", "esta", "ultima", "ultimo", "proxima",
      "proximo", "mesma", "mesmo"].includes(q[j] ?? "")) j++;
    if (nomeLivre(q[j] ?? "")
      && !["questao", "parte", "partir", "vontade"]
        .includes(q[j] ?? "")) {
      return true;
    }
  }
  if (["so", "somente", "apenas", "unicamente"].includes(q[0] ?? "")
    && q.length >= 2 && q.length <= 5
    && (["agora", "depois", "antes", "cedo", "logo", "momento",
        "tarde", "noite", "manha", "madrugada"].includes(q[1])
      || temQualificadorTemporal(q.slice(1)))) return true;
  // Só + alvo topicalizado (reauditoria 35, menor): "só pra
  // mim/nós/gente/ninguém, não liguem de vez", "só comigo/
  // com a gente, não falem" e "só pra gerente, não liguem"
  // vetam o vizinho em todos os verbos, igual a posição
  // normal — liguem sozinho não encerra mais por cima do só.
  if (["so", "somente", "apenas", "unicamente"].includes(q[0] ?? "")
    && q.length >= 2 && q.length <= 5
    && (["mim", "comigo"].includes(q[1])
      || (q[1] === "a" && q[2] === "gente")
      || (["pra", "para", "com"].includes(q[1])
        && ["mim", "comigo", "gerente", "motoboy", "entregador",
          "atendente", "ele", "ela", "eles", "elas", "cliente",
          "clientes", "irmao", "irma", "marido", "esposa",
          "vizinho", "vizinha", "filho", "filha", "mae", "pai",
          "amigo", "amiga", "chefe", "namorado", "namorada"]
          .includes(q[2] ?? "")))) return true;
  if (q[0] === "enquanto" && q.length <= 7) return true;
  if (["antes", "depois"].includes(q[0] ?? "")
    && q.length >= 3 && q.length <= 7) {
    if (q[1] === "que") return true;
    if (["de", "do", "da", "das", "dos", "a", "ao", "em", "no",
      "na"].includes(q[1])) {
      let j = 2;
      if (["o", "a", "os", "as", "meu", "minha", "seu", "sua",
        "esse", "essa", "um", "uma"].includes(q[j] ?? "")) j++;
      if (nomeLivre(q[j] ?? "")) return true;
    }
  }
  if (["pro", "pra", "para"].includes(q[0] ?? "") && q.length <= 5) {
    let j = 1;
    if (["meu", "minha", "meus", "minhas", "seu", "sua", "o", "a",
      "os", "as", "esse", "essa", "esses", "essas", "este", "esta",
      "um", "uma", "mesmo", "mesma", "nosso", "nossa"]
      .includes(q[j] ?? "")) j++;
    if (nomeLivre(q[j] ?? "")) return true;
  }
  if (["nesse", "nessa", "nesses", "nessas", "neste", "nesta",
    "nestes", "nestas", "desse", "dessa", "desses", "dessas",
    "deste", "desta", "destes", "destas", "esse", "essa",
    "esses", "essas", "este", "esta", "estes", "estas",
    "naquele", "naquela", "naqueles", "naquelas", "daquele",
    "daquela", "daqueles", "daquelas", "aquele", "aquela",
    "aqueles", "aquelas", "proxima", "proximo", "ultima",
    "ultimo"].includes(q[0] ?? "") && q.length <= 4) {
    let j = 1;
    if (["mesmo", "mesma"].includes(q[j] ?? "")) j++;
    const verboEstar = ["este", "esta", "estes", "estas"]
      .includes(q[0] ?? "")
      && /(ando|endo|indo|ado|ada|ados|adas|ido|ida|idos|idas)$/
        .test(q[j] ?? "");
    if (!verboEstar && nomeLivre(q[j] ?? "")) return true;
  }
  // Gerúndio de situação topicalizado com complemento curto
  // ("dormindo", "cuidando das crianças", "assistindo tv",
  // "chegando em casa", "enquanto dormindo"): trecho curto
  // começando pelo gerúndio (ou enquanto/eu/agora + gerúndio),
  // sem negação/objeto de opt-out. Gerúndio do próprio opt-out
  // topicalizado ("insistindo comigo", "aceitando meu nome
  // aí") não veta.
  if (q.length >= 1 && q.length <= 5
    && (ehGerundioSituacao(q, 0)
      || (["enquanto", "eu", "agora", "estando"].includes(q[0] ?? "")
        && ehGerundioSituacao(q, 1)))
    && !q.some((x) => OBJETOS_OPTOUT.has(x)
      || NEGACOES_QUER_PEDIR.has(x))) {
    return true;
  }
  if ((q[0] === "por" || q[0] === "durante") && q.length <= 5
    && temQualificadorTemporal(q)) return true;
  if (q.length <= 3
    && ["uns", "umas", "alguns", "algumas", "poucos", "poucas",
      "varios", "varias", "meio", "meia"].includes(q[0] ?? "")
    && [...PERIODOS_TEMPORAIS, ...HORAS_DIA, "dia", "dias",
      "hora", "horas", "tempo", "tempos"].includes(q[1] ?? "")) {
    return true;
  }
  // Item/situação topicalizado sem lista fechada (reauditoria
  // 28): trecho curto só de preposição + nome ("na maionese",
  // "no trabalho", "em casa") qualifica o opt-out ao lado.
  // Sinal/alvo/canal já estabelecido não é qualificador ("na
  // lista", "no cadastro", "de vocês", "em paz" não vetam) e
  // trecho com negação/objeto/verbo decide sozinho.
  if (p.length >= 2 && p.length <= 5
    && ["em", "no", "na", "nos", "nas", "de", "da", "do", "das",
      "dos", "por", "durante"].includes(p[0])
    && !p.some((x) => OBJETOS_OPTOUT.has(x)
      || NEGACOES_QUER_PEDIR.has(x)
      || ["lista", "listas", "mailing", "cadastro", "cadastros",
        "grupo", "base", "canal", "sistema", "inscricao",
        "whatsapp", "zap", "celular", "telefone", "numero",
        "contato", "nome", "dados", "loja", "pizzaria", "voces",
        "voce", "mim", "paz", "favor", "quero", "vou", "parem",
        "para", "chega", "ai", "aqui", "novo", "nova",
        "definitivo", "verdade"].includes(x))) {
    return true;
  }
  for (let i = 0; i < p.length; i++) {
    if (permitidas.has(p[i])) continue;
    // "na/da pizza" topicalizado é item; pizza solta é genérico.
    if (["pizza", "pizzas"].includes(p[i])
      && ["de", "da", "do", "das", "dos", "na", "no", "nas", "nos",
        "em"].includes(p[i - 1] ?? "")) continue;
    return false;
  }
  if (ocasional) return true;
  if (temQualificadorEscopoTrecho(p)) return true;
  // Período/dia solto topicalizado ("semana, ...", "segunda, ...")
  // também só qualifica; sem o gatilho de par, o trecho inteiro
  // precisa ser só isso (preposição/artigo/demonstrativo + nome).
  return p.some((x) => ["semana", "semanas", "mes", "meses", "ano",
    "anos", ...DIAS_SEMANA].includes(x));
}
function optOutClaro(texto: string): boolean {
  // "Tanto X, quanto/como Y" (reauditorias 41/42): a vírgula (ou
  // ponto e vírgula) antes do "quanto"/"como" é a pontuação
  // padrão da construção e não muda a decisão de cada elemento
  // em nenhuma cabeça — o trecho volta pro trecho do "tanto" e a
  // coordenação decide igual à forma sem vírgula, em gerúndio,
  // infinitivo, conjugado, tripla e com vocativo antes. O resto
  // continua no trecho juntado (comida/hoje/essa semana/terceiro
  // ali seguem quebrando, positivo sem cabeça segue fora) e
  // escopo/querer pedir em outro trecho decidem como sempre
  // (vizinho só-qualificador veta, querer pedir junto vence).
  const partes = String(texto || "").split(/([,.;!?…\n]+)/);
  const trechos: string[][] = [];
  partes.forEach((parte, idx) => {
    if (idx % 2 === 1) return;
    const palavras = corrigirLetraDobrada(
      normalizarTexto(parte).split(" ").filter(Boolean));
    if (palavras.length === 0) return;
    const separadorAntes = idx === 0 ? "" : partes[idx - 1];
    const anterior = trechos[trechos.length - 1];
    if (anterior && ["quanto", "como"].includes(palavras[0])
      && anterior.includes("tanto")
      && /^[,;]+$/.test(separadorAntes)) {
      anterior.push(...palavras);
    } else {
      trechos.push([...palavras]);
    }
  });
  // Vizinho só-qualificador (pulando trecho só de preenchimento,
  // "essa semana, por favor, parem...") veta o opt-out ao lado;
  // qualquer outro trecho decide sozinho, como sempre.
  const soPreenchimento = (palavras: string[]): boolean =>
    palavras.every((x) => ["por", "favor", "obrigado", "obrigada",
      "valeu", "ta", "bom", "ok"].includes(x));
  // Intensificador forte sozinho no trecho vizinho é a
  // negação da guarda do trecho ao lado (reauditoria 40),
  // igual sem vírgula: "de jeito nenhum, me liguem mais" e
  // "me liguem mais, de forma alguma" encerram igual "não
  // me liguem mais"; não é qualificador de escopo (o veto
  // pula esse trecho e olha o seguinte, então hoje/essa
  // semana depois dele continua vetando) e escopo/querer
  // pedir decidem como sempre no trecho juntado.
  const soNegacaoForte = (palavras: string[]): boolean => {
    // "Por" só sai como metade de "por favor": em "por motivo
    // algum, me liguem mais" (reauditoria 43) ele é a
    // preposição do intensificador topicalizado.
    const p = palavras.filter((x, idx) =>
      !(x === "favor"
        || (x === "por" && palavras[idx + 1] === "favor")
        || ["obrigado", "obrigada", "valeu", "ta", "bom", "ok"]
          .includes(x)));
    return p.length === 3
      && ehConstrucaoIntensificadorForte(p[0], p[1], p[2]);
  };
  const vizinhoQualifica = (idx: number, passo: number): boolean => {
    for (let j = idx + passo; j >= 0 && j < trechos.length; j += passo) {
      if (soPreenchimento(trechos[j])
        || soNegacaoForte(trechos[j])) continue;
      return trechoSoQualificadorEscopo(trechos[j]);
    }
    return false;
  };
  // Alvo topicalizado (reauditoria 33): trecho só do alvo
  // sinal — "pra nós, não mandem de vez", "não mandem de vez,
  // pra mim/gente/ninguém" — é o mesmo sinal do trecho ao
  // lado, não qualificador. O alvo entra no trecho vizinho e
  // o resto decide como sempre (item/terceiro/hoje no vizinho
  // continua quebrando; pra gerente topicalizado continua
  // vetando pelo vizinho só-qualificador).
  const soAlvoSinal = (palavras: string[]): boolean => {
    const p = normalizarDefinitivoOptOut(palavras);
    // Comigo/conosco/com a gente e a gente objeto topicalizados
    // são o mesmo alvo sinal de pra mim/nós/gente/ninguém
    // (reauditoria 35): "com a gente, não falem de vez",
    // "a gente, não chamem de vez", "conosco, não liguem".
    // Só + alvo não é sinal: é escopo e veta pelo vizinho
    // só-qualificador, como na posição normal.
    return (p.includes("mim") || p.includes("comigo")
        || (p.includes("a") && p.includes("gente")))
      && p.every((x) => ["pra", "para", "mim", "comigo", "a",
        "gente", "totalmente",
        "por", "favor", "obrigado", "obrigada", "valeu"]
        .includes(x));
  };
  const vizinhoAlvoSinal = (idx: number): boolean => {
    for (const passo of [-1, 1]) {
      for (let j = idx + passo; j >= 0 && j < trechos.length;
        j += passo) {
        if (soPreenchimento(trechos[j])) continue;
        if (soAlvoSinal(trechos[j])) return true;
        break;
      }
    }
    return false;
  };
  const palavrasEfetivas = (palavras: string[],
    idx: number): string[] => {
    let efetivas = vizinhoAlvoSinal(idx)
      ? [...palavras, "pra", "mim"] : [...palavras];
    for (const passo of [-1, 1]) {
      for (let j = idx + passo; j >= 0 && j < trechos.length;
        j += passo) {
        if (soPreenchimento(trechos[j])) continue;
        if (soNegacaoForte(trechos[j])) {
          efetivas = passo < 0
            ? [...trechos[j], ...efetivas]
            : [...efetivas, ...trechos[j]];
        }
        break;
      }
    }
    return efetivas;
  };
  return trechos.some((palavras, idx) =>
    trechoOptOut(palavrasEfetivas(palavras, idx))
    && !vizinhoQualifica(idx, -1) && !vizinhoQualifica(idx, 1));
}

/**
 * Só certeza (lista completa + jeitos errados da área 2) e opt-out
 * claro por construção. Dúvida ("tá demorando") NÃO encerra. "Pode
 * parar de mandar link, quero pedir" não é desistência: ele quer
 * pedir, só não quer o link repetido — querer pedir positivo no mesmo
 * texto vence o opt-out ("para de mandar mensagem de voz, quero
 * pedir", "sem interesse na coca, quero pedir pizza").
 */
export function ehDesistencia(texto: string): boolean {
  const quer = analisarQuerPedir(texto);
  if (quer.positivo
    && /pode parar|parar de mandar|parem de mandar|para de mandar|para com esse link|pare de mandar/.test(normalizarTexto(texto))) return false;
  // Item completo vetado no intensificador como único
  // conteúdo não encerra por outro caminho (sem desconto
  // dentro do item não é o "sem desconto" solto do opt-out).
  if (quer.vetoItemUnico && !quer.positivo) return false;
  if (optOutClaro(texto) && !quer.positivo) return true;
  if (classificarDesistencia(texto).tipo === "certeza") return true;
  // "Quero pedir não, obrigado": negação depois da frase a área 2 não
  // pega; sem nenhum trecho positivo de querer pedir, é desistência
  // (nunca mandar link/etapa 1 para quem disse que não quer pedir).
  return quer.negadoPedir && !quer.positivo;
}
export function ehDuvida(texto: string): boolean {
  return classificarDesistencia(texto).tipo === "duvida";
}

// ------------------------------------------------------- mensagens picadas

export interface EstadoRajada {
  inicioMs: number;
  textos: string[];
  prazoMs: number;
  digitando: boolean;
  encerrada: boolean;
  motivoFim?: "respondida" | "desistencia" | "atendente";
  /** Trava pós-resposta (~20s sem outro link): vale p/ esta rajada segurar. */
  travaAteMs?: number | null;
}

export interface OpcoesRajada {
  /** Trava da resposta anterior (de tickRajada): segura a nova rajada até lá. */
  travaAteMs?: number | null;
  /** Pedido em cozinha/saiu: desistência na rajada avisa atendente, sem despedida. */
  pedidoEmAndamento?: boolean;
}

/**
 * Completa = dá pra responder direto, sem esperar continuação picada.
 * Palavra solta ("quero", "link", "preço") e saudação longa NÃO são
 * completas. Completa é: querer pedir de verdade, pergunta com "?" e
 * 3+ palavras, ou frase com intenção clara (quero/manda/preciso + objeto).
 */
export function mensagemCompleta(texto: string): boolean {
  const bruto = texto.trim();
  const t = normalizarTexto(texto);
  if (!t) return false;
  if (querPedirDeVerdade(texto)) return true;
  const palavras = t.split(" ");
  if (bruto.includes("?") && palavras.length >= 3) return true;
  const temVerbo = palavras.some((p) => ["quero", "manda", "preciso", "queria"].includes(p));
  const temObjeto = palavras.some((p) =>
    ["pedir", "pedido", "cardapio", "menu", "link", "pizza", "entrega", "endereco"].includes(p));
  return temVerbo && temObjeto;
}

function prazoRajada(inicioMs: number, quantidade: number): number {
  // 1ª curta: espera 2s. 2ª junta/reanalisa: até 4s da primeira.
  // 3ª em diante: teto absoluto 5s desde a primeira (nunca reinicia).
  if (quantidade <= 1) return inicioMs + 2000;
  if (quantidade === 2) return inicioMs + 4000;
  return inicioMs + 5000;
}

function acoesDesistenciaRajada(opcoes?: OpcoesRajada): Acao[] {
  // Certeza fura a trava. Com pedido em andamento, quem resolve é a
  // atendente (aviso urgente, sem despedida); senão, mensagem final
  // aprovada sem link — e a integração NÃO chama decidirResposta de novo
  // p/ esta rajada (senão a despedida sai duas vezes).
  return opcoes?.pedidoEmAndamento
    ? [{ tipo: "avisar_atendente", motivo: "cancelar_pedido_em_andamento", urgente: true },
       { tipo: "silencio", motivo: "desistencia_pedido_em_andamento" }]
    : [{ tipo: "enviar", texto: MENSAGEM_DESPEDIDA }];
}

export function iniciarRajada(
  texto: string, agoraMs: number, opcoes?: OpcoesRajada,
): { estado: EstadoRajada; acoes: Acao[] } {
  if (ehDesistencia(texto)) {
    return {
      estado: { inicioMs: agoraMs, textos: [texto], prazoMs: agoraMs, digitando: false, encerrada: true, motivoFim: "desistencia" },
      acoes: acoesDesistenciaRajada(opcoes),
    };
  }
  const trava = opcoes?.travaAteMs ?? null;
  if (trava !== null && agoraMs < trava) {
    // Logo depois da resposta: segura até a trava acabar (sem outro link
    // em ~20s), sem perder o texto. Desistência acima já furou a trava.
    return {
      estado: { inicioMs: agoraMs, textos: [texto], prazoMs: trava, digitando: true, encerrada: false, travaAteMs: trava },
      acoes: [{ tipo: "digitando" }],
    };
  }
  if (mensagemCompleta(texto)) {
    return {
      estado: { inicioMs: agoraMs, textos: [texto], prazoMs: agoraMs, digitando: false, encerrada: false },
      acoes: [], // responder direto: tickRajada(estado, agoraMs) já libera
    };
  }
  return {
    estado: { inicioMs: agoraMs, textos: [texto], prazoMs: prazoRajada(agoraMs, 1), digitando: true, encerrada: false },
    acoes: [{ tipo: "digitando" }],
  };
}

export function adicionarNaRajada(
  estado: EstadoRajada, texto: string, agoraMs: number, opcoes?: OpcoesRajada,
): { estado: EstadoRajada; acoes: Acao[] } {
  if (estado.encerrada) {
    if (estado.motivoFim === "respondida") {
      // Mensagem logo depois da resposta: entra na trava (ou rajada nova
      // se a trava já venceu), nunca vira segundo link imediato.
      return iniciarRajada(texto, agoraMs, { ...opcoes, travaAteMs: opcoes?.travaAteMs ?? estado.travaAteMs ?? null });
    }
    return { estado, acoes: [{ tipo: "silencio", motivo: "rajada_encerrada" }] };
  }
  if (agoraMs > estado.prazoMs) {
    // Rajada vencida (timer atrasado/falho) NÃO junta com mensagem nova:
    // integração chama tickRajada primeiro (responde a antiga) e só então
    // inicia rajada nova com este texto. Nada se perde nem se mistura.
    return { estado, acoes: [{ tipo: "silencio", motivo: "rajada_vencida_tick_antes" }] };
  }
  const textos = [...estado.textos, texto];
  if (ehDesistencia(texto) || ehDesistencia(textos.join(" "))) {
    return {
      estado: { ...estado, textos, digitando: false, encerrada: true, motivoFim: "desistencia" },
      acoes: acoesDesistenciaRajada(opcoes),
    };
  }
  const conjuntoCompleto = mensagemCompleta(textos.join(" "));
  const trava = estado.travaAteMs ?? null;
  const prazoBase = conjuntoCompleto ? agoraMs : prazoRajada(estado.inicioMs, textos.length);
  const novo: EstadoRajada = {
    ...estado, textos,
    // conjunto virou completo: responde antes; senão estende até o teto da
    // vez — mas nunca antes do fim da trava pós-resposta.
    prazoMs: trava !== null && trava > prazoBase ? trava : prazoBase,
    digitando: !(conjuntoCompleto && (trava === null || agoraMs >= trava)),
  };
  return { estado: novo, acoes: novo.digitando ? [{ tipo: "digitando" }] : [] };
}

/** Atendente respondeu no meio da rajada: cancela, nada é enviado. */
export function cancelarRajadaPorAtendente(estado: EstadoRajada): EstadoRajada {
  return { ...estado, digitando: false, encerrada: true, motivoFim: "atendente" };
}

/**
 * Relógio injetável: quem integra agenda um único timer p/ prazoMs e chama
 * isto. Libera UMA resposta com o texto junto e arma a trava de ~20s
 * (estado.travaAteMs — passe em iniciarRajada/adicionarNaRajada seguinte).
 * NÃO conta insistência: a única contagem é decidirResposta.contouInsistencia
 * sobre o textoJunto (somar os dois contava dobrado).
 */
export function tickRajada(
  estado: EstadoRajada, agoraMs: number,
): { estado: EstadoRajada; responder: boolean; textoJunto: string | null } {
  if (estado.encerrada || agoraMs < estado.prazoMs) {
    return { estado, responder: false, textoJunto: null };
  }
  return {
    estado: {
      ...estado, digitando: false, encerrada: true, motivoFim: "respondida",
      travaAteMs: agoraMs + TRAVA_POS_RESPOSTA_MS,
    },
    responder: true, textoJunto: estado.textos.join("\n"),
  };
}

// ------------------------------------------------------- link do cliente

export type ClasseLinkCliente = "oficial" | "mapa" | "pagamento" | "encurtado" | "desconhecido";

const DOMINIOS_PAGAMENTO = [
  "mercadopago.com.br", "mercadopago.com", "nubank.com.br", "picpay.com",
  "pagseguro.uol.com.br", "pagseguro.com.br", "infinitepay.io",
  "bancointer.com.br", "c6bank.com.br", "itau.com.br", "bradesco.com.br",
  "santander.com.br", "caixa.gov.br", "bb.com.br",
];
const DOMINIOS_ENCURTADO = [
  "bit.ly", "tinyurl.com", "t.co", "goo.gl", "rebrand.ly", "cutt.ly",
  "is.gd", "s.id", "encurtador.dev", "shorturl.at",
];
// Host de mapa do Google: lista FECHADA de sufixos reais, casada por
// igualdade/subdomínio (hostEh) — nunca prefixo aberto. Prefixo
// "maps.google." aceitava maps.google.com.evil.com como mapa seguro e
// guardava a URL do atacante. País fora da lista cai em desconhecido
// (avisa atendente, não guarda) — direção segura.
const DOMINIOS_MAPA_GOOGLE = [
  "maps.google.com", "maps.google.com.br", "maps.google.co.uk",
  "maps.google.com.mx", "maps.google.com.ar", "maps.google.com.co",
  "maps.google.com.pe", "maps.google.com.cl", "maps.google.com.ve",
  "maps.google.com.py", "maps.google.com.uy", "maps.google.com.ec",
  "maps.google.com.bo", "maps.google.pt", "maps.google.es",
  "maps.google.fr", "maps.google.de", "maps.google.it",
  "maps.google.nl", "maps.google.be", "maps.google.ch",
  "maps.google.at", "maps.google.pl", "maps.google.se",
  "maps.google.no", "maps.google.dk", "maps.google.fi",
  "maps.google.ie", "maps.google.ca", "maps.google.com.au",
  "maps.google.co.nz", "maps.google.co.jp", "maps.google.co.kr",
  "maps.google.co.in", "maps.google.com.sg", "maps.google.com.hk",
  "maps.google.com.tw",
];

function hostEh(host: string, dominio: string): boolean {
  return host === dominio || host.endsWith("." + dominio);
}

/**
 * Classifica por HOST de verdade (parse de URL), nunca por substring:
 * pixel.com/pixabay não é pagamento, evil.com/?x=maps.google.com não é
 * mapa, chefedapizza.com.br/cardapio-falso não é oficial. `urlSegura` só
 * vem p/ mapa (href normalizado, sem usuário/senha) — é a única URL que
 * pode ir p/ guardar_localizacao/painel. Nunca abre link nenhum.
 */
export function analisarUrlCliente(url: string): { classe: ClasseLinkCliente; urlSegura: string | null } {
  const bruto = String(url || "").trim();
  if (!bruto) return { classe: "desconhecido", urlSegura: null };
  if (/^geo:/i.test(bruto)) {
    return /^geo:-?\d+(\.\d+)?,-?\d+(\.\d+)?([?;].*)?$/i.test(bruto)
      ? { classe: "mapa", urlSegura: bruto }
      : { classe: "desconhecido", urlSegura: null };
  }
  const esquema = bruto.match(/^([a-z][a-z0-9+.-]*):/i);
  if (esquema && !/^https?$/i.test(esquema[1])) return { classe: "desconhecido", urlSegura: null };
  let u: URL;
  try {
    u = new URL(esquema ? bruto : `https://${bruto}`);
  } catch {
    return { classe: "desconhecido", urlSegura: null };
  }
  const host = u.hostname.toLowerCase().replace(/\.$/, "").replace(/^www\./, "");
  const caminho = u.pathname.toLowerCase();
  if (!host.includes(".")) return { classe: "desconhecido", urlSegura: null };

  if (host === "chefedapizza.com.br") {
    return caminho === "/" || caminho === "/cardapio" || caminho === "/cardapio/"
      ? { classe: "oficial", urlSegura: null }
      : { classe: "desconhecido", urlSegura: null };
  }
  const ehMapa =
    DOMINIOS_MAPA_GOOGLE.some((d) => hostEh(host, d)) ||
    ((hostEh(host, "google.com") || hostEh(host, "google.com.br")) && caminho.startsWith("/maps")) ||
    host === "maps.app.goo.gl" || host === "maps.apple.com" ||
    hostEh(host, "waze.com") || hostEh(host, "openstreetmap.org");
  if (ehMapa) {
    u.username = ""; u.password = "";
    return { classe: "mapa", urlSegura: u.href };
  }
  const rotulos = host.split(".");
  const segmentos = caminho.split("/").filter(Boolean);
  if (DOMINIOS_PAGAMENTO.some((d) => hostEh(host, d))
    || rotulos.includes("pix") || segmentos.includes("pix")) {
    return { classe: "pagamento", urlSegura: null };
  }
  if (DOMINIOS_ENCURTADO.some((d) => hostEh(host, d))) {
    return { classe: "encurtado", urlSegura: null };
  }
  return { classe: "desconhecido", urlSegura: null };
}

/** Classifica SEM abrir o link. Desconhecido/encurtado nunca é aberto. */
export function classificarLinkCliente(url: string): ClasseLinkCliente {
  return analisarUrlCliente(url).classe;
}

// ------------------------------------------------------- decisão principal

function avancarSequencia(
  sessao: SessaoConversa, agoraMs: number, opcoes: Opcoes | undefined, extras: Acao[] = [],
): Resultado {
  const emitido = emitirCodigo(sessao, agoraMs, opcoes);
  const etapa = sessao.etapaEnviada + 1;
  const nova: SessaoConversa = {
    ...emitido.sessao, etapaEnviada: etapa, ultimaAtividadeMs: agoraMs,
    correntesSeguidas: 0, encerradaAteMs: null,
  };
  return {
    sessao: nova, contouInsistencia: true,
    acoes: [...extras, { tipo: "enviar", etapa: etapaEfetiva(etapa), link: emitido.link, texto: textoSequencia(etapa, emitido.link, horaDe(agoraMs, opcoes)) }],
  };
}

function silencio(sessao: SessaoConversa, motivo: string, extras: Acao[] = []): Resultado {
  return { sessao, acoes: [...extras, { tipo: "silencio", motivo }], contouInsistencia: false };
}

const EMOJI_RAIVA = ["😡", "🤬", "😠", "👎"];
const EMOJI_CORACAO = ["❤️", "❤", "💛", "🥰", "😍"];

/**
 * Pergunta sobre o pedido em andamento ("cadê meu pedido?", "tá
 * demorando"...). Palavra de status SOZINHA não basta: exige contexto
 * de pedido (meu pedido/minha pizza, entregador/motoboy + saiu/
 * chegando/cadê, previsão de entrega, dúvida aprovada, ou pergunta
 * curta de status "já saiu?"/"cadê?"). "O motoboy tem troco?",
 * "vocês têm coca pronta?", "qual a previsão do tempo?", "status do
 * meu cadastro", "a pizza saiu do forno?", "chegou coca nova?" são
 * perguntas genéricas: avisam a atendente, nunca recebem o texto de
 * preparo/caminho nem somem.
 */
function perguntaStatusPedido(texto: string): boolean {
  const t = normalizarTexto(texto);
  const palavras = t.split(" ").filter(Boolean);
  const tem = (...ps: string[]) => ps.some((p) => palavras.includes(p));
  // Assunto genérico explícito nunca é status, mesmo com palavra da lista.
  if (tem("aceita", "troco", "pix", "cartao", "dinheiro", "maquininha",
    "abrir", "abrem", "abre", "abriu", "fecha", "fecham", "fechou",
    "funciona", "funcionamento", "horario",
    "cadastro", "cardapio", "novo", "nova", "forno")) return false;
  if (tem("previsao") && tem("tempo", "clima", "chuva")) return false;
  // Pedido de outro dia não é o status do pedido de agora:
  // "minha pizza de ontem tava pronta?" avisa a atendente.
  if (tem("ontem", "anteontem")) return false;
  const meuPedido = t.includes("meu pedido") || t.includes("minha pizza")
    || t.includes("meu lanche") || t.includes("minha entrega");
  // Item solto não é o pedido: "coca pronta?" avisa; "meu pedido com
  // coca tá pronto?" é status.
  if (!meuPedido && tem("coca", "refrigerante", "refri", "suco",
    "cerveja", "sobremesa")) return false;
  if (ehDuvida(texto)) return true; // "tá demorando" etc. (área 2)
  const palavraStatus = tem("cade", "pronto", "pronta", "saiu", "chegou",
    "chegando", "demorando", "demora", "previsao", "status", "onde",
    "quando") || t.includes("a caminho");
  if (meuPedido && (palavraStatus || tem("ta", "esta", "ja"))) return true;
  // Entregador/motoboy vindo BUSCAR/pegar/retirar não é status da
  // entrega ("o motoboy vem buscar?" avisa); vindo entregar/chegando é.
  if (tem("entregador", "motoboy") && !tem("buscar", "pegar", "retirar")
    && (tem("saiu", "chegando", "chegou", "cade", "onde", "vem", "vindo", "ja")
      || t.includes("a caminho"))) return true;
  if (tem("previsao")
    && (tem("entrega", "entregar", "chegada", "pedido") || palavras.length <= 2)) return true;
  if (tem("cade") && tem("pedido", "entrega", "entregador", "motoboy")) return true;
  if (t.includes("a caminho") && tem("pedido", "entrega", "entregador", "motoboy")) return true;
  if (tem("demora", "demorando")
    && tem("entrega", "entregar", "pedido", "quanto", "muito")) return true;
  if (tem("onde", "quando")
    && tem("chega", "chegar", "entrega", "pedido", "entregador", "motoboy")) return true;
  // Pergunta CURTA de status: só é status se TODAS as palavras forem
  // de status — sujeito/verbo genérico quebra ("onde vocês ficam?",
  // "quando começa?", "chegou alguém?", "cadê vocês?", "onde é?",
  // "a caminho de onde?" avisam a atendente, sem texto de status).
  // "já saiu?", "cadê?", "tá pronto?", "onde tá?", "quando chega?",
  // "tá a caminho?", "qual o status?" continuam status.
  const vocabularioStatus = new Set([
    "ja", "ta", "esta", "saiu", "chegou", "chegando", "pronto", "pronta",
    "status", "cade", "onde", "quando", "chega", "chegar", "vem", "vindo",
    "demora", "demorando", "previsao", "entrega", "a", "caminho", "o",
    "qual", "meu", "pedido", "quanto", "tempo", "muito", "falta", "pouco",
    "pra", "para", "sai", "fica",
  ]);
  const curtaDeStatus = palavras.length > 0 && palavras.length <= 4
    && palavras.every((p) => vocabularioStatus.has(p))
    && tem("saiu", "chegou", "chegando", "pronto", "pronta", "status",
      "cade", "demora", "demorando", "previsao", "falta")
    || (palavras.length > 0 && palavras.length <= 4
      && palavras.every((p) => vocabularioStatus.has(p))
      && ((tem("onde", "quando")
        && tem("ta", "esta", "chega", "chegar", "vem", "sai"))
        || t.includes("a caminho")));
  return curtaDeStatus;
}

/**
 * Texto em cozinha/saiu que a atendente precisa ver: pergunta com ou
 * sem "?", de 1 palavra ("coca?", "preço") ou pedido/declaração com
 * conteúdo ("vocês têm coca", "quero pedir mais", "meu endereço é rua
 * x"). Saudação/agradecimento/confirmação curta ("oi", "obrigado",
 * "tá bom") continua em silêncio, sem aviso e sem texto de status.
 */
function textoSubstantivoEmAndamento(texto: string): boolean {
  // O "?" sozinho não torna saudação substantiva: "oi?", "obrigado?",
  // "tá bom?" seguem silêncio sem aviso; "coca?", "preço?" avisam
  // porque a PALAVRA tem conteúdo.
  const palavras = normalizarTexto(texto).split(" ").filter(Boolean);
  if (!palavras.length) return false;
  const semConteudo = new Set([
    "oi", "ola", "opa", "eae", "e", "ai", "bom", "boa", "dia", "tarde",
    "noite", "obrigado", "obrigada", "muito", "valeu", "ok", "beleza",
    "ta", "entendi", "perfeito", "show", "sim", "nao", "tchau", "ate",
    "pela", "pelo", "atencao", "gente",
  ]);
  return palavras.some((p) => !semConteudo.has(p));
}

/**
 * Decide a resposta p/ uma entrada já agrupada (picadas resolvidas antes
 * via rajada). Não envia nada: devolve ações p/ a integração executar.
 * Ordem: grupo/encaminhada → atendente assumiu → alertas (urgente,
 * cancelar/desistir, link, chamada, reclamação, raiva) → cozinha/saiu →
 * quieto → cooldown pós-desistência → dúvida → sequência.
 * Cozinha/saiu/quieto só suprimem o LINK, nunca o alerta.
 */
export function decidirResposta(
  sessaoOriginal: SessaoConversa, entrada: Entrada, agoraMs: number, opcoes?: Opcoes,
): Resultado {
  // Texto próprio junto de encaminhada segue a intenção do texto próprio —
  // vale p/ tipo "encaminhada" E p/ tipo "texto" com encaminhada:true.
  // Texto próprio só de espaços não conta como texto próprio.
  const textoProprioBruto =
    entrada.tipo === "encaminhada" || entrada.tipo === "texto" ? entrada.textoProprio : undefined;
  const textoProprio = textoProprioBruto?.trim() ? textoProprioBruto.trim() : undefined;
  const soEncaminhada =
    (entrada.tipo === "encaminhada" && !textoProprio) ||
    (entrada.tipo === "texto" && entrada.encaminhada && !textoProprio);
  const entradaEfetiva: Entrada = textoProprio && (entrada.tipo === "encaminhada" || entrada.tipo === "texto")
    ? { tipo: "texto", texto: textoProprio }
    : entrada;

  // Grupo: silêncio no grupo + aviso de entrada p/ atendente, com
  // anti-spam (1 aviso por janela). Atendente assumiu: nem aviso.
  if (entradaEfetiva.tipo === "grupo") {
    if (sessaoOriginal.atendenteAssumiu) return silencio(sessaoOriginal, "atendente_assumiu");
    const ultimo = sessaoOriginal.ultimoAvisoGrupoMs ?? null;
    if (ultimo !== null && agoraMs - ultimo < JANELA_AVISO_GRUPO_MS) {
      return silencio(sessaoOriginal, "grupo_anti_spam");
    }
    return silencio(
      { ...sessaoOriginal, ultimoAvisoGrupoMs: agoraMs }, "grupo",
      [{ tipo: "avisar_atendente", motivo: "entrada_grupo" }],
    );
  }

  // Encaminhada forte: só encaminhada ignora (não conta, não zera 30min,
  // não aprende). Várias correntes SEGUIDAS: quieto temporário (sem
  // prorrogar enquanto já está quieto). Com atendente assumiu, nem conta.
  if (soEncaminhada) {
    if (sessaoOriginal.atendenteAssumiu) return silencio(sessaoOriginal, "atendente_assumiu");
    const correntes = sessaoOriginal.correntesSeguidas + 1;
    const jaQuieto = sessaoOriginal.quietoAteMs !== null && agoraMs < sessaoOriginal.quietoAteMs;
    const sessao: SessaoConversa = {
      ...sessaoOriginal, correntesSeguidas: correntes,
      quietoAteMs: correntes >= LIMIAR_CORRENTES_QUIETO && !jaQuieto
        ? agoraMs + QUIETO_CORRENTES_MS : sessaoOriginal.quietoAteMs,
      // ultimaAtividadeMs NÃO muda de propósito
    };
    return silencio(sessao, "encaminhada_ignorada");
  }

  // Atendente assumiu: silêncio total (inclusive link do cliente).
  if (sessaoOriginal.atendenteAssumiu) return silencio(sessaoOriginal, "atendente_assumiu");

  // 30min de silêncio antes desta mensagem: desistiu e zerou; volta é 1ª.
  // Entrada real quebra a sequência de correntes ("seguidas" de verdade).
  let sessao = verificarSilencio30min(sessaoOriginal, agoraMs).sessao;
  sessao = { ...sessao, correntesSeguidas: 0 };
  if (sessao.quietoAteMs !== null && agoraMs >= sessao.quietoAteMs) {
    sessao = { ...sessao, quietoAteMs: null };
  }
  if (sessao.encerradaAteMs != null && agoraMs >= sessao.encerradaAteMs) {
    sessao = { ...sessao, encerradaAteMs: null };
  }
  const emAndamento = sessao.statusPedido === "cozinha" || sessao.statusPedido === "saiu";
  const quietoAtivo = sessao.quietoAteMs !== null && agoraMs < sessao.quietoAteMs;
  const cooldownAtivo = sessao.encerradaAteMs != null && agoraMs < sessao.encerradaAteMs;
  const suprimirLink = emAndamento || quietoAtivo;
  const ativa = { ...sessao, ultimaAtividadeMs: agoraMs };

  // Intenção urgente (área 5) na frente de cozinha/saiu/quieto/cooldown.
  // Link trata a sua no ramo do link (precisa preservar as ações-base:
  // mapa guarda, desconhecido/pagamento avisam). Chamada tem aviso próprio.
  const urgente = entradaEfetiva.tipo !== "link" && entradaEfetiva.tipo !== "chamada_nao_atendida"
    ? opcoes?.intencaoUrgente?.(entradaEfetiva) ?? null : null;
  if (urgente) {
    return silencio(ativa, "intencao_urgente",
      [{ tipo: "avisar_atendente", motivo: urgente, urgente: true }]);
  }

  // Desistência/cancelar em texto (link trata a sua junto, abaixo).
  if (entradaEfetiva.tipo === "texto" && ehDesistencia(entradaEfetiva.texto)) {
    if (emAndamento) {
      // Cancelar pedido na cozinha/a caminho NUNCA some em silêncio, mesmo
      // sem o gancho da área 5: avisa urgente, não encerra nem mata código.
      return silencio(ativa, "cancelar_pedido_em_andamento",
        [{ tipo: "avisar_atendente", motivo: "cancelar_pedido_em_andamento", urgente: true }]);
    }
    if (cooldownAtivo) return silencio(sessao, "desistencia_ja_encerrada"); // sem repetir despedida
    // Fura o quieto: para na hora, mata códigos, última mensagem sem link.
    return {
      sessao: encerrarConversa(sessao, "desistencia", agoraMs), contouInsistencia: false,
      acoes: [{ tipo: "enviar", texto: MENSAGEM_DESPEDIDA }],
    };
  }

  // Link enviado pelo cliente: alerta nunca é engolido por cozinha/quieto;
  // estado só suprime mandar a sequência com link de volta.
  if (entradaEfetiva.tipo === "link") {
    const { classe, urlSegura } = analisarUrlCliente(entradaEfetiva.url);
    const junto = entradaEfetiva.textoJunto ?? "";
    const querPedir = !!junto && querPedirDeVerdade(junto);
    const base: Acao[] =
      classe === "mapa" && urlSegura
        ? [{ tipo: "guardar_localizacao", url: urlSegura },
           { tipo: "avisar_atendente", motivo: "localizacao_recebida" }]
        : classe === "pagamento"
          ? [{ tipo: "avisar_atendente", motivo: "link_pagamento_nao_confirmar", urgente: true }]
          : classe === "oficial"
            ? []
            : [{ tipo: "avisar_atendente", motivo: `link_${classe}` }];
    // Urgente junto de link NUNCA é engolido: o gancho da área 5 recebe
    // a entrada link (textoJunto) e, se não reconhecer link, o texto
    // junto como texto. Preserva as ações-base e soma o aviso urgente,
    // sem sequência/link, em normal/cozinha/saiu/quieto/cooldown —
    // mesma prioridade do texto puro (urgente antes de desistência e
    // de querer pedir). Atendente assumiu já saiu em silêncio acima.
    const urgenteLink = opcoes?.intencaoUrgente
      ? opcoes.intencaoUrgente(entradaEfetiva)
        ?? (junto.trim()
          ? opcoes.intencaoUrgente({ tipo: "texto", texto: junto })
          : null)
      : null;
    if (urgenteLink) {
      const jaAvisou = base.some((a) =>
        a.tipo === "avisar_atendente" && a.motivo === urgenteLink);
      return silencio(ativa, "intencao_urgente", [
        ...base,
        ...(jaAvisou ? [] : [{
          tipo: "avisar_atendente", motivo: urgenteLink, urgente: true,
        } as Acao]),
      ]);
    }
    if (junto && ehDesistencia(junto)) {
      if (emAndamento) {
        return silencio(ativa, "cancelar_pedido_em_andamento",
          [...base, { tipo: "avisar_atendente", motivo: "cancelar_pedido_em_andamento", urgente: true }]);
      }
      if (cooldownAtivo) return silencio(sessao, "desistencia_ja_encerrada", base);
      return {
        sessao: encerrarConversa(sessao, "desistencia", agoraMs), contouInsistencia: false,
        acoes: [...base, { tipo: "enviar", texto: MENSAGEM_DESPEDIDA }],
      };
    }
    if (classe === "oficial") {
      if (suprimirLink) {
        // Querer pedir mais com pedido em andamento não some: avisa.
        return emAndamento && querPedir
          ? silencio(ativa, "quer_pedir_em_andamento",
            [{ tipo: "avisar_atendente", motivo: "quer_pedir_em_andamento" }])
          : silencio(ativa, "link_oficial_sem_sequencia");
      }
      return avancarSequencia(sessao, agoraMs, opcoes); // código irmão novo
    }
    // Mapa/pagamento/desconhecido: guarda/avisa sempre; sequência com link
    // só se junto houver "quer pedir" de verdade (e estado permitir) —
    // inclusive desconhecido/encurtado, sem nunca abrir o link dele.
    if (querPedir && !suprimirLink) return avancarSequencia(sessao, agoraMs, opcoes, base);
    return silencio(ativa, `link_${classe}_tratado_sem_cardapio`, base);
  }

  // Chamada não atendida: aviso nunca é engolido; cozinha/quieto só tiram
  // o link. Rajada = janela desde a PRIMEIRA chamada (não agrupa p/ sempre
  // com chamada a cada 50s); aviso urgente tem cooldown (sem spam).
  if (entradaEfetiva.tipo === "chamada_nao_atendida") {
    const primeira = sessao.primeiraChamadaRajadaMs ?? null;
    const emRajada = primeira !== null && agoraMs - primeira < JANELA_RAJADA_CHAMADA_MS
      && sessao.ultimaChamadaMs !== null && agoraMs - sessao.ultimaChamadaMs < JANELA_RAJADA_CHAMADA_MS;
    const total = sessao.chamadasNaoAtendidas + 1;
    const ultimoUrgente = sessao.ultimoAvisoUrgenteChamadaMs ?? null;
    const urgenteDevido = total >= 3
      && (ultimoUrgente === null || agoraMs - ultimoUrgente >= COOLDOWN_AVISO_URGENTE_CHAMADA_MS);
    const base: SessaoConversa = {
      ...ativa, chamadasNaoAtendidas: total, ultimaChamadaMs: agoraMs,
      primeiraChamadaRajadaMs: emRajada ? primeira : agoraMs,
      ultimoAvisoUrgenteChamadaMs: urgenteDevido ? agoraMs : ultimoUrgente,
    };
    const avisoUrgente: Acao[] = urgenteDevido
      ? [{ tipo: "avisar_atendente", motivo: "chamada_insistente", urgente: true }] : [];
    if (emRajada) return silencio(base, "chamada_rajada_agrupada", avisoUrgente);
    if (suprimirLink) {
      return silencio(base, "chamada_sem_link",
        avisoUrgente.length ? avisoUrgente : [{ tipo: "avisar_atendente", motivo: "chamada_nao_atendida" }]);
    }
    if (total === 1) {
      // 1ª pode ser engano: link curto + aviso, sem avançar a sequência.
      const emitido = emitirCodigo(base, agoraMs, opcoes);
      return {
        sessao: emitido.sessao, contouInsistencia: false,
        acoes: [
          { tipo: "avisar_atendente", motivo: "chamada_nao_atendida" },
          { tipo: "enviar_so_link", link: emitido.link },
        ],
      };
    }
    return avancarSequencia(base, agoraMs, opcoes, avisoUrgente);
  }

  // Resposta a status: reclamação avisa sempre (mesmo cozinha/quieto) e
  // responde acolhendo sem link; elogio reage; quer pedir segue abaixo.
  if (entradaEfetiva.tipo === "resposta_status" && entradaEfetiva.intencao === "reclamacao") {
    return {
      sessao: ativa, contouInsistencia: false,
      acoes: [
        { tipo: "avisar_atendente", motivo: "reclamacao_status", urgente: true },
        { tipo: "enviar", texto: "Entendi, deixei a atendente olhar. 🙏" },
      ],
    };
  }
  if (entradaEfetiva.tipo === "resposta_status" && entradaEfetiva.intencao === "elogio") {
    return { sessao: ativa, contouInsistencia: false, acoes: [{ tipo: "reagir", emoji: "💛" }] };
  }

  // Emoji: raiva avisa sempre; coração/alegre reage sem link e sem contar
  // (dentro ou fora do pós-entrega).
  if (entradaEfetiva.tipo === "emoji") {
    const e = entradaEfetiva.emoji;
    if (EMOJI_CORACAO.some((c) => e.includes(c.replace("️", "")))) {
      return { sessao: ativa, contouInsistencia: false, acoes: [{ tipo: "reagir", emoji: "💛" }] };
    }
    if (EMOJI_RAIVA.some((r) => e.includes(r))) {
      const aviso: Acao[] = [{ tipo: "avisar_atendente", motivo: "cliente_bravo" }];
      if (suprimirLink || cooldownAtivo) return silencio(ativa, "cliente_bravo_sem_link", aviso);
      return avancarSequencia(sessao, agoraMs, opcoes, aviso);
    }
    // emoji comum segue p/ cozinha/quieto/cooldown/sequência abaixo
  }

  // Cozinha/saiu: sem link. Só responde status p/ pergunta de status
  // com contexto; figurinha/emoji/"obrigado" não recebem texto de status.
  if (emAndamento) {
    if (entradaEfetiva.tipo === "texto" && perguntaStatusPedido(entradaEfetiva.texto)) {
      const texto = sessao.statusPedido === "cozinha"
        ? "Seu pedido está na cozinha sendo preparado. 🍕"
        : "Seu pedido saiu para entrega. 🛵";
      return { sessao: ativa, contouInsistencia: false, acoes: [{ tipo: "enviar", texto }] };
    }
    // Querer pedir mais (produto do catálogo, resposta a status, texto)
    // com pedido em andamento não some em silêncio nem recebe o texto
    // de status: avisa a atendente, sem link.
    if (entradaEfetiva.tipo === "produto_catalogo"
      || (entradaEfetiva.tipo === "resposta_status" && entradaEfetiva.intencao === "quer_pedir")) {
      return silencio(ativa, "quer_pedir_em_andamento",
        [{ tipo: "avisar_atendente", motivo: "quer_pedir_em_andamento" }]);
    }
    // Pergunta genérica com pedido em andamento ("vocês têm coca?",
    // "qual o preço da pizza", "coca?", "preço?", "???"): o robô não
    // responde com texto de status nem some com a pergunta — avisa a
    // atendente (sem urgência) e fica em silêncio com o cliente, sem
    // link. Vale com ou sem "?", inclusive 1 palavra e pontuação "?".
    if ((entradaEfetiva.tipo === "texto" && textoSubstantivoEmAndamento(entradaEfetiva.texto))
      || (entradaEfetiva.tipo === "pontuacao" && entradaEfetiva.texto.includes("?"))) {
      return silencio(ativa, "pergunta_em_andamento",
        [{ tipo: "avisar_atendente", motivo: "pergunta_em_andamento" }]);
    }
    return silencio(ativa, "pedido_em_andamento_sem_pergunta");
  }

  // Quieto por correntes: alertas acima já furaram; o resto espera.
  if (quietoAtivo) return silencio(sessao, "quieto_correntes");

  // Cooldown pós-desistência: "obrigado"/figurinha não ressuscita a
  // saudação com link; querer pedir de verdade reabre na hora.
  if (cooldownAtivo) {
    const reabre =
      (entradaEfetiva.tipo === "texto" && querPedirDeVerdade(entradaEfetiva.texto)) ||
      entradaEfetiva.tipo === "produto_catalogo" ||
      (entradaEfetiva.tipo === "resposta_status" && entradaEfetiva.intencao === "quer_pedir");
    if (!reabre) return silencio(sessao, "conversa_encerrada_cooldown");
    sessao = { ...sessao, encerradaAteMs: null };
  }

  switch (entradaEfetiva.tipo) {
    case "texto": {
      // Dúvida ("tá demorando"): acolhe com a mensagem aprovada (link com
      // código irmão) e já cai no ciclo 6–9; insistindo, gira 6–9.
      if (ehDuvida(entradaEfetiva.texto)) {
        if (sessao.etapaEnviada >= 6) return avancarSequencia(sessao, agoraMs, opcoes);
        const emitido = emitirCodigo(sessao, agoraMs, opcoes);
        return {
          sessao: {
            ...emitido.sessao, etapaEnviada: 6, ultimaAtividadeMs: agoraMs,
            correntesSeguidas: 0, encerradaAteMs: null,
          },
          contouInsistencia: true,
          acoes: [{
            tipo: "enviar", etapa: 6, link: emitido.link,
            texto: MENSAGEM_DUVIDA.replace(LINK_OFICIAL, emitido.link),
          }],
        };
      }
      return avancarSequencia(sessao, agoraMs, opcoes);
    }

    case "figurinha":
    case "gif": {
      const extras: Acao[] = sessao.reagiuFigurinha ? [] : [{ tipo: "reagir", emoji: "😊" }];
      const r = avancarSequencia(sessao, agoraMs, opcoes, extras);
      return { ...r, sessao: { ...r.sessao, reagiuFigurinha: true } };
    }

    case "emoji":
    case "pontuacao":
      return avancarSequencia(sessao, agoraMs, opcoes);

    case "produto_catalogo": {
      // Só link do cardápio, sem pré-escolher produto. Conta insistência.
      const emitido = emitirCodigo(sessao, agoraMs, opcoes);
      return {
        sessao: {
          ...emitido.sessao, etapaEnviada: sessao.etapaEnviada + 1,
          ultimaAtividadeMs: agoraMs, correntesSeguidas: 0, encerradaAteMs: null,
        },
        contouInsistencia: true,
        acoes: [{ tipo: "enviar_so_link", link: emitido.link }],
      };
    }

    case "resposta_status": // quer_pedir (elogio/reclamação tratados acima)
      return avancarSequencia(sessao, agoraMs, opcoes);

    default:
      return silencio(sessao, "entrada_nao_tratada");
  }
}
