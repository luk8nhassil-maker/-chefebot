// Pedir atendente/dono/gerente/responsável, mudar ou cancelar o pedido.
// Regras aprovadas por Lucas em 2026-12-30:
// - Intenção urgente passa NA FRENTE de status do pedido, link e loja fechada.
// - Para o robô (não manda link, não responde status, não diz "fechado").
// - Aviso urgente no card do pedido (ou no agrupado, se ainda não há pedido),
//   com o motivo escrito. TODAS as intenções da mensagem viram aviso
//   (decidirFluxo.avisos), não só a de maior prioridade.
// - Não expira sozinho (corrige o TTL de 10min atual).
// - Quem decide é a atendente: aceitar a mudança / não dá mais / cancelar.
//   "Não dá mais" vale também pra cancelar (ex.: já saiu pra entrega).
// - O robô NÃO promete nada ("já cancelei", "já mudei" — nunca).
// - Pix pago e pedido cancelado -> estorno pendente (aviso inteiro, id
//   determinístico por pedido) até confirmarEstornoDevolvido remover do
//   estado. Responder ao cliente NÃO apaga estorno nem decisão pendente
//   (ver TIPOS_PROTEGIDOS em avisos.ts).
// - Negação é POR INTENÇÃO: "não quero cancelar, quero mudar o sabor"
//   gera só mudar. Dono/atendente só disparam com pedido de verdade
//   ("chama o dono"), não com menção ("a atendente foi ótima").

import {
  adicionarAviso,
  normalizarTelefone,
  removerEstornoConfirmado,
  resolverAviso,
  type Aviso,
  type EstadoAvisos,
  type TipoAviso,
} from "./avisos";

export type TipoIntencaoUrgente =
  | "pedir-atendente"
  | "pedir-dono"
  | "mudar-pedido"
  | "cancelar-pedido";

export interface IntencaoUrgente {
  tipo: TipoIntencaoUrgente;
  /** Motivo escrito que vai no aviso do card/agrupado. */
  motivo: string;
  /** Trecho original do cliente (pra atendente ler o que ele escreveu). */
  trecho: string;
}

/** Sem acento, minúsculo, sem pontuação, letras repetidas juntas ("cancelaaa" -> "cancela"). */
export function normalizarTexto(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/([a-z])\1+/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Negações POR INTENÇÃO (texto já normalizado). A frase negada é retirada
 * do texto antes de testar aquela intenção — assim a negação de uma não
 * desliga a outra, e uma segunda ocorrência positiva continua valendo.
 */
const NEGACOES_POR_TIPO: Record<TipoIntencaoUrgente, string[]> = {
  "cancelar-pedido": [
    "nao quero mais cancelar",
    "nao quero cancelar",
    "nao quero o cancelamento",
    "nao quero cancelamento",
    "nao e pra cancelar",
    "nao e para cancelar",
    "nao cancela",
    "nao cancelar",
    "nao vai cancelar",
    "nao precisa cancelar",
    "sem cancelar",
    "sem cancelamento",
    "nao desisti",
    "ainda quero o pedido",
    "ainda quero a piza",
  ],
  "mudar-pedido": [
    "nao quero mais mudar",
    "nao quero mudar",
    "nao quero trocar",
    "nao quero alterar",
    "nao e pra mudar",
    "nao e para mudar",
    "nao muda",
    "nao mudar",
    "nao troca",
    "nao trocar",
    "nao altera",
    "nao alterar",
    "sem mudar",
    "sem trocar",
    "sem alterar",
  ],
  "pedir-dono": ["nao quero falar com o dono", "nao quero falar com o gerente", "nao chama o dono", "nao chama o gerente"],
  "pedir-atendente": [
    "nao quero falar com a atendente",
    "nao quero atendente",
    "nao chama a atendente",
    "nao precisa de atendente",
    "nao quero atendimento",
    "nao quero ser atendido",
    "nao quero ser atendida",
    "nao precisa me atender",
    "nao precisa ser atendido",
    "nao precisa ser atendida",
  ],
};

// Negação por PADRÃO (não só lista finita): "não vou/precisa mais/
// pretendo/quero mais/e pra ... cancelar" e pares de mudar/trocar/
// alterar. A lista acima cobre frases especiais; este padrão cobre a
// classe inteira de variantes (reauditoria, furo 3).
// "mais" vale depois de QUALQUER auxiliar ("não vou mais cancelar",
// "não pretendo mais mudar", "não ia mais cancelar" — reauditoria 2,
// furo 1: antes só "quero mais"/"precisa mais" eram aceitos) e o
// auxiliar pode vir em cadeia ("não vou mais querer cancelar").
// Sinônimos de cancelar (anular/desfazer/desistir do pedido, decisão
// registrada na reauditoria 2 item 4) entram nos verbos negáveis: a
// negação deles também não dispara ("não quero anular" não cancela).
const VERBOS_NEGAVEIS: Partial<Record<TipoIntencaoUrgente, string>> = {
  "cancelar-pedido":
    "(?:cancelar|cancela|cancele|cancelem|cancelamento|canselar|cansela|cansele|canselem|canselamento|anular|anula|anule|anulem|anulamento|desfazer|desfaz|desfaca|desfacam|desistir|desisto|desisti|desista|desistam)",
  "mudar-pedido":
    "(?:mudar|muda|mude|mudem|trocar|troca|troque|troquem|alterar|altera|altere|alterem)",
};
// Auxiliar de obrigação "tem que" e afins (reauditoria 10, furo 1):
// "não tem que cancelar/ligar…" é a mesma negação com auxiliar que
// "não precisa/vai/quer…"; fora da lista, apagava o positivo
// ("quero cancelar nao tem que ligar pra ninguem" -> []) ou invertia
// ("quero mudar nao tem que chamar o dono" -> pedir-dono).
const AUXILIAR_NEGACAO =
  "(?:(?:vai ter que|tem que|tenho que|temos que|tinha que|tera que|e preciso|era preciso|quero|queremos|queria|vou|vamos|ia|precisa|preciso|precisamos|precisava|pretendo|pretendia|vai|deve|devia|pode|podia|tava|estava|to|estou|consigo)(?: mais)?|e(?: mais)? (?:pra|para)|era (?:pra|para))?";

// Negação POSPOSTA (reauditoria 2, furo 2; reauditoria 3, furo 1):
// "quero cancelar não, quero mudar o sabor" / "cancela não, muda o
// sabor" — e COM OBJETO entre o verbo e o "não": "muda pra calabresa
// não, cancela meu pedido", "cancela a pizza não, muda o sabor",
// "cancela meu pedido não" sozinho. O "não" nega o verbo ANTES dele,
// não a oração seguinte. Sem isto, o padrão preposto casava "não
// cancela" atravessando a oração: disparava o negado e apagava o
// positivo. A retirada é universal (todos os verbos, em qualquer
// tipo): tirar "cancelar ... não" também protege o mudar que vem
// depois, e tirar "muda ... não" protege o cancelar seguinte.
//
// A PONTUAÇÃO decide quando existe (normalizarComClausulas marca a
// fronteira de oração com "|"): "muda o sabor, não cancela" é mudar
// positivo + cancelar negado (o "|" barra o objeto de atravessar até
// o "não"), enquanto "muda o sabor não, cancela" é o contrário.
// Sem pontuação, "verbo + objeto + não + verbo" é lido como posposta
// (a correção "X não, Y" digitada sem vírgula), EXCETO quando o "não"
// é seguido de auxiliar + verbo ("muda pra calabresa não quero
// cancelar" = mudar positivo, cancelar negado: "não quero cancelar"
// é unidade de negação preposta; com vírgula depois do "não" —
// "muda pra calabresa não, quero cancelar" — volta a ser posposta).
// O objeto não pode conter outro verbo de intenção, auxiliar,
// "e/mas/só" nem atravessar "|" — senão não é objeto, é outra oração.
// Um "não" preposto colado no mesmo verbo sai junto ("não cancela
// meu pedido não, só muda" -> só mudar; sem isso o "não" que sobrava
// casava com o verbo positivo seguinte e apagava ele).
const VERBOS_POSPOSTA =
  "(?:cancelar|cancela|cancele|cancelem|cancelamento|canselar|cansela|cansele|canselem|canselamento|anular|anula|anule|anulem|anulamento|desfazer|desfaz|desfaca|desfacam|desistir|desisto|desisti|desista|desistam|mudar|muda|mude|mudem|trocar|troca|troque|troquem|alterar|altera|altere|alterem)";
const OBJETO_POSPOSTA =
  `(?!(?:e|mas|so|nao|nem|tem|tenho|quero|queria|vou|ia|precisa|preciso|precisava|pretendo|pretendia|vai|pode|deve|${VERBOS_POSPOSTA.slice(3, -1)})\\b)[a-z0-9]+`;
const POSPOSTA = new RegExp(
  `(?:\\bnao (?:nem )?(?:${AUXILIAR_NEGACAO} )?)?\\b${VERBOS_POSPOSTA}\\b(?: ${OBJETO_POSPOSTA}){0,8} nao\\b` +
    // "tem que"/"nem" depois do "não" também é negação preposta, não
    // posposta (reauditoria 10, furo 1): "muda o sabor nao tem que
    // cancelar" é mudar positivo; sem isto a posposta comia o mudar
    // e sobrava o cancelar negado (inversão).
    `(?!\\s+(?:nem|tem|tenho|quero|queria|vou|ia|precisa|preciso|precisava|pretendo|pretendia|vai|pode|deve|e pra|e para|e preciso)\\b)`,
  "g",
);

/**
 * Como normalizarTexto, mas preservando a fronteira de oração da
 * pontuação como " | " — é ela que distingue "muda X não, cancela"
 * de "muda X, não cancela". Só a detecção de intenção usa; o "|"
 * nunca chega aos padrões (semNegacoes troca por espaço depois de
 * tratar a posposta). normalizarTexto segue como era pros outros usos.
 */
function normalizarComClausulas(texto: string): string {
  return texto
    .split(/[,.;:!?…\n]+/)
    .map((parte) => normalizarTexto(parte))
    .filter(Boolean)
    .join(" | ");
}

/**
 * "Urgente"/"por favor"/"agora" são ENFEITE transparente na detecção
 * (reauditoria 8, furo 1; "agora" idem na reauditoria 9, furo 3): a
 * posição não muda a intenção. No fim do chamado ancorado já valiam
 * ("atendente urgente", "atendente agora", "tem alguem ai urgente"
 * — reauditoria 7), mas ANTES dele derrubavam o chamado inteiro
 * ("urgente atendente", "agora atendente", "agora alguem ai",
 * "agora tem alguem ai", "agora humano online", "agora me ajuda
 * atendente", "oi urgente atendente", "por favor alguem ai" -> []).
 * Em vez de repetir o enfeite em cada padrão ancorado (seco/
 * saudação, alguém-aí, pessoa-online, vocativo de ajuda, espelho do
 * par com "não"), ele sai do texto de detecção antes dos padrões —
 * vale prefixo, meio ("tem urgente alguem ai", "ajuda por favor
 * atendente") e termo negado ("quero cancelar nao urgente atendente"
 * continua cancelar). Menção/pergunta comum/ajuda genérica continuam
 * fora porque o que as barra permanece: artigo ("urgente a atendente
 * foi otima", "agora a atendente foi otima", "agora o dono online
 * pediu pizza"), conteúdo fora da âncora ("urgente alguem sabe o
 * preco", "urgente tem alguem vegetariano ai") e falta de pessoa
 * ("urgente preciso de ajuda", "agora preciso de ajuda", "por favor
 * me ajuda gente").
 * A fronteira "|" órfã do enfeite removido é limpa (começo/fim/
 * dobrada); "|" entre conteúdo fica ("atendente nao, urgente
 * cancela" continua correção posposta).
 */
function semEnfeites(norm: string): string {
  const tokens = norm.split(" ").filter(Boolean);
  const limpos: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i] === "urgente" || tokens[i] === "agora") continue;
    if (tokens[i] === "por" && tokens[i + 1] === "favor") {
      i++;
      continue;
    }
    limpos.push(tokens[i]);
  }
  return limpos
    .join(" ")
    .replace(/(?:^|\s)\|(?:\s\|)+(?=\s|$)/g, " |")
    .replace(/^\|\s*/, "")
    .replace(/\s*\|$/, "")
    .trim();
}

// Par de INFINITIVOS com "não" no meio (reauditoria 4, furo 1):
// "quero mudar nao cancelar", "quero cancelar nao mudar", "é pra
// cancelar não mudar", "cancelar não mudar", "pra cancelar não pra
// mudar", "só mudar não cancelar" — a leitura natural é o PRIMEIRO
// positivo e o segundo negado ("quero mudar, não cancelar" digitado
// sem vírgula). Sem isto, a posposta abaixo apagava o primeiro
// ("mudar nao") e sobrava só o negado — invertia — ou nada detectável
// ("é pra mudar" sozinho não casa padrão de mudar) — apagava o
// urgente. A distinção é o infinitivo: conjugado continua posposta
// ("cancela nao muda o sabor" -> mudar; "muda pra calabresa nao
// cancela" -> cancelar), e vírgula depois do "não" também ("quero
// mudar não, cancelar" -> cancelar: o "|" barra o par). Objeto entre
// o primeiro infinitivo e o "não" vale ("quero mudar o sabor nao
// cancelar"); "não quero <verbo>" não é par (segundo não é infinitivo
// colado) e segue negação preposta. O "do pedido" acrescentado é só
// interno (texto de detecção): infinitivo seco de mudar/anular/
// desistir não casa padrão nenhum sozinho e o par nunca pode dar [].
const INFINITIVOS_INTENCAO =
  "(?:cancelar|canselar|anular|desfazer|desistir|mudar|trocar|alterar)";
const PAR_INFINITIVOS = new RegExp(
  `\\b(${INFINITIVOS_INTENCAO})\\b((?: ${OBJETO_POSPOSTA}){0,8}) nao (?:pra |para )?${INFINITIVOS_INTENCAO}\\b`,
  "g",
);

// Par com "não" envolvendo PESSOA (reauditoria 5, furo 1): a mesma
// leitura do par de infinitivos vale quando um dos lados é
// atendente/dono/humano — "quero cancelar nao atendente" é cancelar
// (atendente negado), "quero mudar nao dono" é mudar, "cancela meu
// pedido nao chama atendente" é cancelar, "so atendente, nao cancela"
// / "so humano nao cancela" / "so cancelar nao atendente" é o
// positivo de antes do "não". Sem isto, a posposta apagava o verbo
// antes do "não" e sobrava só o negado (inversão) ou o chamado seco
// com o "não cancela" colado não casava âncora nenhuma (apagava tudo).
// Regra por construção: o termo DEPOIS do "não" é o negado e sai; o
// positivo ANTES fica, com e sem vírgula antes do "não" ("|" ou
// "e/mas" de ligação), em qualquer ordem cancelar/mudar/atendente/
// dono/humano. Vírgula DEPOIS do "não" continua correção posposta
// ("cancelar nao, atendente" -> atendente): o "|" barra o par.
// Distinções preservadas das reauditorias 2-4: conjugado + "não" +
// conjugado continua posposta ("cancela nao muda" -> mudar) — o par
// de verbo conjugado só entra quando o negado é pessoa (ou com "só"
// marcando o positivo: "so cancela nao muda" -> cancelar); infinitivo
// antes do "não" é sempre o positivo, negue ele verbo ou pessoa.
// Pessoa antes do "não" só é positivo com marca de pedido ("só/
// quero/preciso/chama/falar com/cadê/por favor/saudação") ou vocativo
// no começo da mensagem — menção ("a atendente nao cancela pedidos")
// continua sem disparar. O positivo é reescrito em forma detectável
// ("quero <pessoa>", "<verbo> <objeto> do pedido": interno, só texto
// de detecção) pra o par nunca dar [].
const LISTA_PESSOAS_INTENCAO =
  "atendente|humano|humana|atendimento|dono|dona|gerente|responsavel|proprietario|proprietaria|patrao";
const PESSOAS_INTENCAO = `(?:${LISTA_PESSOAS_INTENCAO})`;
// Pessoa GENÉRICA no lado negado do par (reauditoria 7, furo 1):
// "alguém/uma pessoa/ninguém" são a forma central de pedir humano
// ("tem alguém aí", "falar com pessoa"), mas fora da lista do par o
// "quero cancelar nao me passa pra alguem" invertia (a posposta
// apagava "cancelar nao" e sobrava o negado disparando),
// "quero cancelar nao me passa pra ninguem" apagava tudo e a negação
// sozinha ("nao falar com alguem") disparava o que ela nega.
// ("pessoa" normalizado vira "pesoa": letras repetidas juntas.)
const PESSOAS_NEGADAS = `(?:${LISTA_PESSOAS_INTENCAO}|alguem|ninguem|pesoa)`;
// Pedido direto negado (reauditoria 7, furo 2): "me atende" é a marca
// canônica de pedido direto (reauditoria 3) e "me liga/me chama" são
// a mesma classe — fora do termo negado, "quero cancelar nao me
// atende" invertia, "so dono nao me atende" e "quero cancelar nao
// atende/me liga/me chama" apagavam tudo ([]).
// Slots de verbo de chamada/pedido, TODAS as conjugações comuns
// (reauditoria 10, furo 2): manda/mande/mandem/mandar, traz/traga/
// tragam/trazer, coloca/coloque/coloquem/colocar, pede/peça/peçam/
// pedir ("peca"/"pecam" sem acento), telefona/telefone/telefonem/
// telefonar, liga/ligue/liguem/ligar, chama/chame/chamem/chamar,
// passa/passe/passem/passar ("pasa"/"pase"/"pasem"/"pasar": letras
// repetidas juntas), transfere/transfira/transfiram/transferir.
// Antes só singular/infinitivo entravam: "quero cancelar nao mandem
// atendente" invertia e "so cancelar nao mandem atendente" apagava.
const VERBOS_LIGACAO =
  "(?:ligar|liga|ligue|liguem|telefonar|telefona|telefone|telefonem|falar|fala|fale|falem)";
const VERBOS_PEDIDO_DIRETO =
  "(?:chamar|chama|chame|chamem|mandar|manda|mande|mandem|trazer|traz|traga|tragam|colocar|coloca|coloque|coloquem|pedir|pede|peca|pecam)";
const VERBOS_TRANSFERENCIA =
  "(?:pasar|pasa|pase|pasem|transferir|transfere|transfira|transfiram)";
// Caudas até a pessoa, com "nem" transparente (reauditoria 10, furo
// 1): "nao precisa nem ligar pra ninguem", "sem nem chamar ninguem",
// "nao manda nem atendente", "nao precisa ligar nem pra ninguem" —
// o "nem" em qualquer slot do termo negado não pode apagar o par.
const CAUDA_PREPOSICAO = " (?:nem )?(?:me )?(?:pra|para|pro|ao|com) (?:o |a |um |uma )?";
const CAUDA_DIRETA = " (?:nem )?(?:me )?(?:pra |para )?(?:o |a |um |uma )?";
const CAUDA_TRANSFERENCIA =
  " (?:nem )?(?:me )?(?:(?:pra|para|pro|ao|com) )?(?:o |a |um |uma )?";
// Cadeia de pedido (reauditoria 10, furo 2): "manda chamar/ligar/
// falar <pessoa>", "pede pra chamar/ligar <pessoa>" disparam
// positivo, mas negados invertiam ("quero cancelar nao manda
// chamar atendente" -> pedir-atendente, "nao pede pra chamar o
// dono" -> pedir-dono). A cadeia inteira entra no termo negado:
// verbo de pedido + (pra) + verbo de chamada + cauda até a pessoa.
const CADEIA_PEDIDO =
  `(?:${VERBOS_PEDIDO_DIRETO}) (?:nem )?(?:pra |para )?(?:nem )?(?:me )?` +
  `(?:chamar|chama|chame|chamem|ligar|liga|ligue|liguem|telefonar|telefona|telefone|telefonem|falar|fala|fale|falem|${VERBOS_TRANSFERENCIA.slice(3, -1)})` +
  CAUDA_TRANSFERENCIA;
const NEGADO_DIRETO =
  "(?:me (?:atende|atenda|atendam|atender|liga|ligue|liguem|ligar|chama|chame|chamem|chamar)|atende|atenda|atendam|atender|liga|ligue|liguem|ligar|chama|chame|chamem|chamar|manda|mande|mandem|mandar|traz|traga|tragam|trazer|coloca|coloque|coloquem|colocar|pede|peca|pecam|pedir|telefona|telefone|telefonem|telefonar|pasa|pase|pasem|pasar|transfere|transfira|transfiram|transferir)";
const VERBOS_INTENCAO_TODOS =
  "(?:cancelar|cancela|cancele|cancelem|cancelamento|canselar|cansela|cansele|canselem|canselamento|anular|anula|anule|anulem|anulamento|desfazer|desfaz|desfaca|desfacam|desistir|desisto|desisti|desista|desistam|mudar|muda|mude|mudem|trocar|troca|troque|troquem|alterar|altera|altere|alterem)";
// "(me) passa/transfere pra <pessoa>" negado (reauditoria 6, furo 1):
// "quero cancelar nao me passa pra atendente" invertia (disparava o
// negado, apagava o positivo) e "so atendente nao me passa pro dono"
// apagava tudo, porque a introdução negada não cobria o "me" nem o
// "pra/pro" solto antes da pessoa ("passa" normalizado vira "pasa").
// A transferência negada entra inteira na introdução: (me) pasa/
// pasar/pase/transfere/transfira/transferir + pra/para/pro/ao +
// artigo opcional, e a pessoa logo depois é o termo negado do par.
// "Ligar pra <pessoa>" negado (reauditoria 8, furo 2): a forma
// infinitiva do "me liga" (reauditoria 7) fora da introdução negada
// invertia ("quero mudar nao ligar pra alguem" -> pedir-atendente,
// "quero cancelar nao ligar pra atendente" idem) ou apagava tudo
// ("quero cancelar nao ligar pra ninguem", "so dono nao ligar pra
// ninguem" -> []). Entra inteira na introdução, igual à
// transferência: (me) ligar/liga/ligue (e chamar/chama/chame, mesma
// forma) + pra/para/pro/ao + artigo opcional, pessoa logo depois
// como termo negado. Só o termo NEGADO: "ligar pra atendente" solto
// não vira chamado novo.
// Auxiliar + ligar/chamar/falar e "sem" no lugar do "não"
// (reauditoria 9, furo 1): "so gerente nao precisa ligar pra
// ninguem", "so atendente nao vai ligar pro gerente", "so dono nao
// precisa falar com ninguem", "so dono sem ligar pra alguem" (com e
// sem vírgula/"mas" antes do "não") apagavam tudo ([]), embora sem
// o auxiliar ("so gerente nao ligar pra ninguem") e com verbo
// positivo ("so cancelar nao precisa ligar pra ninguem") já
// funcionassem. O auxiliar (precisa/vai/quer/pretende/e pra...,
// com "mais" opcional) entra na introdução negada junto do verbo
// de chamada; o "sem" entra na ligação do par (LIGACAO_NAO).
// "Manda/traz/coloca/pede <pessoa>" e "telefonar pra <pessoa>"
// negados (reauditoria 9, furo 2): "quero cancelar nao manda
// atendente" invertia, "cancela meu pedido nao manda gerente" /
// "so cancelar nao traz atendente" / "so dono nao telefonar pra
// atendente" apagavam tudo. São verbos de pedido estabelecidos em
// alguma forma ("manda atendente ai", "quero que mande a
// atendente", "quero telefonar pra atendente/pro dono" chamam) —
// entram inteiros na introdução negada, pessoa logo depois como
// termo negado. Só o termo NEGADO: "traz o dono"/"coloca um
// humano"/"pede a atendente"/"telefonar pra atendente" soltos não
// viram chamado novo.
// Auxiliar com "tem que" (reauditoria 10, furo 1) e passar/
// transferir COM auxiliar (idem): "so gerente nao vai passar pra
// atendente" invertia, "nao precisa passar/transferir/me passar
// pra atendente" apagava — a transferência só entrava sem auxiliar.
// Agora o slot do auxiliar aceita os mesmos verbos (ligação, cadeia,
// pedido direto e transferência), com "nem" antes/depois dele.
const AUXILIAR_CHAMADA_NEGADA =
  "(?:vai ter que|tem que|tenho que|temos que|tinha que|tera que|e preciso|era preciso|precisa|preciso|precisamos|precisava|precisar|vai|vou|vamos|ia|quer|quero|queremos|queria|querer|pretende|pretendo|pretendia|pode|podia|deve|devia|e pra|e para|era pra|era para)(?: mais)?";
const INTRO_NEGADO =
  `(?:nem )?(?:${AUXILIAR_CHAMADA_NEGADA} (?:nem )?(?:${CADEIA_PEDIDO}|(?:me )?${VERBOS_LIGACAO}${CAUDA_PREPOSICAO}|(?:me )?${VERBOS_PEDIDO_DIRETO}${CAUDA_DIRETA}|(?:me )?${VERBOS_TRANSFERENCIA}${CAUDA_TRANSFERENCIA}|de (?:o |a |um |uma )?|(?:o |a |um |uma )?)?` +
  `|${CADEIA_PEDIDO}` +
  `|(?:me )?${VERBOS_LIGACAO}${CAUDA_PREPOSICAO}` +
  `|(?:me )?${VERBOS_PEDIDO_DIRETO}${CAUDA_DIRETA}` +
  `|tem (?:algum |alguma |um |uma )?|(?:me )?${VERBOS_TRANSFERENCIA}${CAUDA_TRANSFERENCIA}|(?:e|era) (?:pra |para )?|pra |para )?`;
const ARTIGO_NEGADO = "(?:o |a |um |uma |pro |pra o |pra a )?";
// Ajuda negada (reauditoria 10, furo 1): "so gerente nao precisa de
// ajuda", "so atendente nao quero ajuda", "so gerente sem ajuda"
// apagavam tudo — "ajuda" não é pessoa nem verbo de intenção, então
// o par não casava e o "só <pessoa>" sumia. Ajuda negada (com ou sem
// auxiliar/"de"/pessoa depois) é termo negado como os outros; ajuda
// genérica POSITIVA continua sem disparar ("preciso de ajuda").
const NEGADO_AJUDA =
  `(?:nem )?(?:${AUXILIAR_CHAMADA_NEGADA} )?(?:nem )?(?:me )?(?:de |da |do |a |esa |esta )?` +
  `(?:ajuda|ajudar|ajude|ajudem)` +
  `(?: (?:de|da|do|com) (?:o |a |um |uma )?${PESSOAS_NEGADAS}| (?:o |a |um |uma )?${PESSOAS_NEGADAS})?`;
// Termo negado SEM pessoa no fim: cadeia/auxiliar + verbo de chamada
// solto ("so gerente nao manda chamar", "nao vai ligar", "nao tem
// que mandar") também não pode apagar o positivo do par.
const NEGADO_SEM_PESSOA =
  `(?:nem )?(?:${AUXILIAR_CHAMADA_NEGADA} )?(?:nem )?(?:` +
  `(?:${VERBOS_PEDIDO_DIRETO}) (?:nem )?(?:pra |para )?(?:nem )?(?:me )?` +
  `(?:chamar|chama|chame|chamem|ligar|liga|ligue|liguem|telefonar|telefona|telefone|telefonem|falar|fala|fale|falem|${VERBOS_TRANSFERENCIA.slice(3, -1)})` +
  `|${NEGADO_DIRETO})`;
const NEGADO_PAR =
  `(?:${INTRO_NEGADO}${ARTIGO_NEGADO}(?:${VERBOS_INTENCAO_TODOS}|${PESSOAS_NEGADAS}|ser (?:atendido|atendida))|${NEGADO_AJUDA}|${NEGADO_SEM_PESSOA})\\b`;
const NEGADO_PESSOA =
  `(?:${INTRO_NEGADO}${ARTIGO_NEGADO}(?:${PESSOAS_NEGADAS}|ser (?:atendido|atendida))|${NEGADO_AJUDA}|${NEGADO_SEM_PESSOA})\\b`;
// "Sem" liga o par igual ao "não" (reauditoria 9, furo 1): "so dono
// sem ligar pra alguem", "so gerente sem chamar ninguem", "quero
// cancelar sem manda atendente" — o termo depois do "sem" é o
// negado e o positivo antes fica, com e sem vírgula/"mas".
const LIGACAO_NAO = "(?: \\|| e| mas)? (?:nao|sem) ";
const PREFIXO_PEDIDO_PESSOA =
  // "Manda/traz/coloca/pede <pessoa>" e "telefonar/ligar pra
  // <pessoa>" também marcam o positivo do par (reauditoria 9, furo
  // 2, espelho): "manda atendente ai nao traz gerente" e "telefonar
  // pra atendente nao cancela" não podem apagar o positivo.
  // Artigo depois do "só" (reauditoria 10, furo 1): "so o gerente
  // nao precisa ligar pra ninguem" / "so a atendente nao manda
  // gerente" apagavam tudo — é a mesma marca de pedido, só com
  // artigo. Menção continua fora: sem o "só", "o gerente nao
  // precisa ligar pra ninguem" não casa prefixo nenhum.
  // Conjugações plurais e cadeia no positivo (reauditoria 10, furo
  // 2, espelho): "mandem atendente nao cancela", "manda chamar
  // atendente nao cancela", "pede pra chamar o dono nao cancela".
  `(?:(?:so|somente|apenas|por favor) (?:o |a |um |uma )?|quero (?:falar com |so (?:o |a |um |uma )?)?(?:o |a |um |uma )?|preciso (?:de |falar com )?(?:o |a |um |uma )?|chama (?:o |a |um |uma )?|falar com (?:o |a |um |uma )?|cade (?:o |a )?|tem (?:algum |alguma |um |uma |o |a )?|${CADEIA_PEDIDO}|(?:me )?${VERBOS_PEDIDO_DIRETO}${CAUDA_DIRETA}|(?:me )?${VERBOS_LIGACAO}${CAUDA_PREPOSICAO}|(?:me )?${VERBOS_TRANSFERENCIA}${CAUDA_TRANSFERENCIA}|(?:e pra|pra|para|pro) (?:o |a |um |uma )?|(?:oi|ola|ei|opa|alo|e ai|bom dia|boa tarde|boa noite|pesoal|gente) (?:tudo (?:bem|bom) )?)`;
const PAR_PESSOA_POSITIVA = new RegExp(
  `(?:^(?:${PREFIXO_PEDIDO_PESSOA})?|\\s(?:${PREFIXO_PEDIDO_PESSOA}))(${PESSOAS_INTENCAO})(?: so| ai| agora| por favor| urgente| online| hoje| disponivel)*${LIGACAO_NAO}${NEGADO_PAR}`,
  "g",
);
// Chamado ANCORADO positivo no par (reauditoria 7, furo 2, espelho):
// "atendente me ajuda nao cancela meu pedido", "me ajuda atendente
// nao cancela" e "tem alguem ai nao cancela" apagavam tudo ([])
// porque o vocativo de ajuda e o "alguém aí" são ancorados na
// mensagem inteira e o "nao cancela" colado quebrava a âncora — em
// qualquer leitura existe um urgente positivo. O chamado positivo
// (ajuda com pessoa nomeada, alguém aí/online/ajuda, só uma pessoa)
// é reescrito em forma detectável e o negado depois do "não" sai,
// igual aos outros pares. Ancorado no começo (saudação/vocativo de
// enfeite) pra não ressuscitar trecho negado no meio da frase
// ("quero cancelar nao atendente me ajuda nao dono": o par de verbo
// roda antes e consome o trecho negado).
const PREFIXO_CHAMADO =
  "(?:(?:oi|ola|ei|opa|alo|e ai|bom dia|boa tarde|boa noite)(?: tudo (?:bem|bom))? |pesoal |gente |por favor |(?:so|somente|apenas) (?:o |a |um |uma )?)(?:\\| )?";
const ENFEITE_CHAMADO =
  "(?: ai| online| disponivel| agora| hoje| urgente| rapidinho| rapido| logo| por favor| gente| pesoal)";
const PAR_ALGUEM_POSITIVO = new RegExp(
  `^(?:${PREFIXO_CHAMADO})*(?:tem )?(?:algum |alguma )?alguem` +
    `(?:${ENFEITE_CHAMADO}| me ajuda| ajuda| preciso de ajuda| pra atender| para atender| pra me atender| para me atender| pra falar| para falar)*` +
    `${LIGACAO_NAO}${NEGADO_PAR}`,
  "g",
);
const PAR_PESSOA_GENERICA_POSITIVA = new RegExp(
  // Marca de pedido obrigatória: "uma pessoa nao cancela pedidos"
  // (menção) não vira chamado; "so/quero uma pessoa nao cancela" sim.
  `^(?:(?:oi|ola|ei|opa|alo|e ai|bom dia|boa tarde|boa noite|pesoal|gente)(?: tudo (?:bem|bom))? (?:\\| )?)*` +
    `(?:so |somente |apenas |quero (?:falar com )?|preciso (?:de |falar com )?|chama |falar com )(?:uma |um |a )?pesoa` +
    `(?:${ENFEITE_CHAMADO})*${LIGACAO_NAO}${NEGADO_PAR}`,
  "g",
);
function parAjudaPositiva(pessoas: string): RegExp {
  return new RegExp(
    `^(?:${PREFIXO_CHAMADO})*(?:` +
      `${pessoas} (?:urgente )?(?:me ajuda|ajuda|preciso de ajuda|pode me ajudar|pode ajudar)` +
      `(?:${ENFEITE_CHAMADO}| com [a-z0-9 ]{1,30}?| no [a-z0-9 ]{1,30}?)*` +
      `|(?:me )?ajuda (?:aqui |ai |agora |urgente |rapidinho |rapido |logo )?${pessoas}(?:${ENFEITE_CHAMADO})*` +
      `|(?:preciso de ajuda|pode me ajudar)(?: urgente| rapidinho| agora)? ${pessoas}(?:${ENFEITE_CHAMADO})*` +
      `)${LIGACAO_NAO}${NEGADO_PAR}`,
    "g",
  );
}
const PAR_AJUDA_ATENDENTE = parAjudaPositiva("(?:atendente|humano|humana)");
const PAR_AJUDA_DONO = parAjudaPositiva(
  "(?:dono|dona|gerente|responsavel|proprietario|proprietaria|patrao)",
);
const VERBOS_CONJUGADOS_INTENCAO =
  "(?:cancela|cancele|cancelem|cansela|cansele|canselem|muda|mude|mudem|troca|troque|troquem|altera|altere|alterem|anula|anule|anulem|desfaz|desfaca|desfacam|desisto|desisti|desista|desistam)";
const PAR_SO_CONJUGADO = new RegExp(
  `\\b(?:so|somente|apenas) (${VERBOS_CONJUGADOS_INTENCAO})\\b((?: ${OBJETO_POSPOSTA}){0,8})${LIGACAO_NAO}${NEGADO_PAR}`,
  "g",
);
const PAR_INFINITIVO_POSITIVO = new RegExp(
  `\\b(${INFINITIVOS_INTENCAO}|cancelamento|canselamento|anulamento)\\b((?: ${OBJETO_POSPOSTA}){0,8})${LIGACAO_NAO}${NEGADO_PAR}`,
  "g",
);
const PAR_CONJUGADO_PESSOA_NEGADA = new RegExp(
  `\\b(${VERBOS_CONJUGADOS_INTENCAO})\\b((?: ${OBJETO_POSPOSTA}){0,8})${LIGACAO_NAO}${NEGADO_PESSOA}`,
  "g",
);

// Espelho com o negado ANTES e "só <pessoa>" depois (mesma classe
// dos furos 1-2 da reauditoria 9): "nao precisa ligar pra ninguem
// so gerente", "nao manda atendente so dono", "sem falar com
// alguem so atendente" — o "só <pessoa>" é o positivo marcado e
// não pode sumir só porque o negado veio primeiro. Só com "só/
// somente/apenas" depois do negado: menção ("nao cancela a
// atendente chegou") continua fora.
const PAR_NEGADO_ANTES_SO_PESSOA = new RegExp(
  `(?:^| \\| | e | mas )(?:nao|sem) ${NEGADO_PAR}(?: \\|| e| mas)? (?:so|somente|apenas) (?:o |a |um |uma )?(${PESSOAS_INTENCAO})\\b`,
  "g",
);

/** Aplica o par com "não" até estabilizar (cadeia "X nao Y nao Z"). */
function aplicarParesComNao(texto: string): string {
  let atual = texto;
  for (let i = 0; i < 3; i++) {
    // Verbo positivo antes de pessoa positiva: na cadeia "quero
    // cancelar nao me passa pra atendente nao dono", o par de pessoa
    // casava o "atendente nao dono" DENTRO do trecho negado e
    // ressuscitava a atendente negada (reauditoria 6, furo 1).
    const proximo = atual
      .replace(PAR_SO_CONJUGADO, "so $1$2 do pedido")
      .replace(PAR_INFINITIVO_POSITIVO, "$1$2 do pedido")
      .replace(PAR_CONJUGADO_PESSOA_NEGADA, "$1$2 do pedido")
      .replace(PAR_ALGUEM_POSITIVO, "quero alguem")
      .replace(PAR_PESSOA_GENERICA_POSITIVA, "quero uma pesoa")
      .replace(PAR_AJUDA_ATENDENTE, "quero atendente")
      .replace(PAR_AJUDA_DONO, "quero dono")
      .replace(PAR_PESSOA_POSITIVA, " quero $1")
      // Negado-antes por último: "so atendente nao cancela so dono"
      // é o par de pessoa positiva (atendente), não negado-antes.
      .replace(PAR_NEGADO_ANTES_SO_PESSOA, " quero $1");
    if (proximo === atual) break;
    atual = proximo;
  }
  return atual;
}

// Pessoa posposta com vírgula DEPOIS do "não" é correção, igual ao
// verbo posposto: "atendente nao, me passa pro dono" / "dono nao,
// atendente" — o "não" nega a pessoa ANTES dele e o positivo é o que
// vem depois da vírgula. Sem isto, a remoção por tipo lia "nao me
// passa pro dono" como transferência negada e apagava os dois ([]).
// Idem o chamado ancorado (reauditoria 7, furo 2): "tem alguem ai
// nao, cancela", "atendente me ajuda nao, cancela" e "me atende nao,
// cancela" são correção — vale o que vem depois da vírgula, não o
// chamado de antes.
const POSPOSTA_PESSOA = new RegExp(
  `(?:` +
    `\\b(?:(?:so|somente|apenas|quero|preciso|chama|falar com) )?(?:o |a |um |uma )?${PESSOAS_INTENCAO}(?: so| ai| agora| urgente| online| hoje| disponivel)*` +
    `|\\b(?:tem )?(?:algum |alguma )?alguem(?:${ENFEITE_CHAMADO}| me ajuda| ajuda| preciso de ajuda)*` +
    `|\\b${PESSOAS_INTENCAO} (?:urgente )?(?:me ajuda|ajuda|preciso de ajuda|pode me ajudar|pode ajudar)(?:${ENFEITE_CHAMADO}| com [a-z0-9 ]{1,30}?| no [a-z0-9 ]{1,30}?)*` +
    `|\\b(?:me )?ajuda (?:aqui |ai |agora |urgente |rapidinho |rapido |logo )?${PESSOAS_INTENCAO}(?:${ENFEITE_CHAMADO})*` +
    `|\\bme (?:atende|atenda|atender)(?: ai| agora| urgente| por favor)*` +
    `|\\b(?:atende|atenda) (?:ai|aqui|agora|urgente|por favor)` +
    `) nao \\| `,
  "g",
);

function semNegacoes(norm: string, tipo: TipoIntencaoUrgente): string {
  // Par de infinitivos ANTES da posposta: nele o "não" nega o segundo
  // infinitivo, não o primeiro. Depois a posposta: o "não" dela não
  // pode ser lido como negação da oração seguinte pelo padrão
  // preposto abaixo. Depois o "|" vira espaço e o resto segue igual.
  let texto = ` ${aplicarParesComNao(norm)
    .replace(POSPOSTA_PESSOA, " ")
    .replace(PAR_INFINITIVOS, "$1$2 do pedido")
    .replace(POSPOSTA, " ")
    .replace(/\|/g, " ")} `;
  // Chamada de pessoa negada SOZINHA ou antes do positivo também não
  // dispara (reauditoria 9, furos 1-2): "nao vai chamar a atendente",
  // "sem falar com atendente", "nao manda atendente ai", "nao
  // telefonar pro dono quero cancelar" — sem isto o verbo de pedido
  // dentro do trecho negado ("chamar/falar/manda... ai") disparava a
  // pessoa negada junto do positivo ou sozinha. Remoção estruturada
  // (verbo + pessoa logo depois, sem atravessar até um positivo
  // seguinte): "nao manda atendente quero dono" mantém o dono.
  // Mesmos slots do par (reauditoria 10): artigo/"nem"/"tem que"/
  // passar-transferir com auxiliar/ajuda negada/conjugações plurais/
  // cadeia negada sozinhos ou antes do positivo também não disparam
  // ("nao vai passar pra atendente", "nao mandem atendente quero
  // cancelar", "nao manda chamar atendente", "nao precisa de ajuda
  // da atendente quero cancelar" -> só o positivo, ou nenhum).
  texto = texto.replace(
    new RegExp(
      `\\b(?:nao|sem) (?:nem )?(?:${AUXILIAR_CHAMADA_NEGADA} )?(?:nem )?(?:me )?(?:` +
        `${CADEIA_PEDIDO}${PESSOAS_NEGADAS}` +
        `|${VERBOS_LIGACAO}${CAUDA_PREPOSICAO}${PESSOAS_NEGADAS}` +
        `|${VERBOS_PEDIDO_DIRETO}${CAUDA_DIRETA}${PESSOAS_NEGADAS}` +
        `|${VERBOS_TRANSFERENCIA}${CAUDA_TRANSFERENCIA}${PESSOAS_NEGADAS}` +
        `|(?:de |da |do |a |esa |esta )?(?:ajuda|ajudar|ajude|ajudem)(?: (?:de|da|do|com) (?:o |a |um |uma )?${PESSOAS_NEGADAS}| (?:o |a |um |uma )?${PESSOAS_NEGADAS})?` +
        `)\\b`,
      "g",
    ),
    " ",
  );
  for (const negacao of NEGACOES_POR_TIPO[tipo]) {
    texto = texto.split(` ${negacao} `).join(" ");
    // negação no fim da frase (sem espaço depois no texto original)
    if (texto.trimEnd().endsWith(` ${negacao}`)) {
      texto = texto.trimEnd().slice(0, -negacao.length);
    }
  }
  const verbos = VERBOS_NEGAVEIS[tipo];
  if (verbos) {
    texto = texto.replace(
      // "(querer|precisar)?" = auxiliar em cadeia: "não vou mais querer cancelar"
      new RegExp(
        `\\bnao (?:nem )?${AUXILIAR_NEGACAO} ?(?:nem )?(?:querer |precisar )?${verbos}\\b`,
        "g",
      ),
      " ",
    );
    texto = texto.replace(new RegExp(`\\bsem ${verbos}\\b`, "g"), " ");
  }
  if (tipo === "pedir-atendente") {
    // Negação do pedido direto de atender: "não quero mais ser
    // atendido", "não precisa me atender", "não precisa atender",
    // "não atende aqui" não chamam ninguém.
    texto = texto.replace(
      new RegExp(
        `\\bnao (?:nem )?${AUXILIAR_NEGACAO} ?(?:nem )?(?:ser (?:atendido|atendida)|(?:me )?(?:atende|atenda|atendam|atender)|atendimento|atendente|humano|humana)\\b`,
        "g",
      ),
      " ",
    );
    // "não me passa/transfere/chama pra atendente" também não chama
    // ("passa" normalizado vira "pasa": letras repetidas juntas).
    // Idem pessoa genérica (reauditoria 7, furo 1): a negação sozinha
    // "nao me passa pra uma pessoa" / "nao chama ninguem" disparava
    // ou apagava — o alvo genérico sai junto com a transferência,
    // sem atravessar até um positivo depois ("nao chama o gerente
    // quero atendente" mantém a atendente pedida).
    texto = texto.replace(
      /\bnao (?:nem )?(?:quero |queria |preciso |precisa |vou |ia |vai |quer |tem que |tenho que )?(?:nem )?(?:me )?(?:pasa|pase|pasem|pasar|transfere|transfira|transfiram|transferir|chama|chame|chamem|chamar|ligar|liga|ligue|liguem) (?:por favor )?(?:nem )?(?:pra |para |pro |ao )?(?:o |a |um |uma )?(?:atendente|humano|humana|alguem|ninguem|pesoa)\b/g,
      " ",
    );
    // Pessoa negada solta ("nao e atendente", "nao pra humano",
    // cadeia "quero dono nao cancelar nao atendente") não chama.
    // Idem genérica com/sem auxiliar e "falar com" (reauditoria 7,
    // furo 1): "nao falar com alguem", "nao quero falar com alguem",
    // "nao quero uma pessoa" não chamam ninguém.
    texto = texto.replace(
      new RegExp(
        `\\bnao (?:nem )?${AUXILIAR_NEGACAO} ?(?:nem )?(?:falar com |fala com |e |era |pra |para )?(?:o |a |um |uma )?(?:atendente|humano|humana|atendimento|alguem|ninguem|pesoa)\\b`,
        "g",
      ),
      " ",
    );
  }
  if (tipo === "pedir-dono") {
    texto = texto.replace(
      /\bnao (?:nem )?(?:quero |queria |preciso |precisa |vou |ia |vai |quer |tem que |tenho que )?(?:nem )?(?:me )?(?:pasa|pase|pasem|pasar|transfere|transfira|transfiram|transferir|chama|chame|chamem|chamar|ligar|liga|ligue|liguem)\b.{0,25}?\b(?:dono|dona|gerente|responsavel|proprietario|proprietaria|patrao)\b/g,
      " ",
    );
    // Idem dono/gerente negado solto: "não quero dono", "não é o
    // dono", "quero atendente nao dono" não chamam o dono (antes o
    // "quero" da outra intenção casava atravessando até o "dono").
    texto = texto.replace(
      new RegExp(
        `\\bnao (?:nem )?${AUXILIAR_NEGACAO} ?(?:nem )?(?:falar com )?(?:o |a |um |uma )?(?:dono|dona|gerente|responsavel|proprietario|proprietaria|patrao)\\b`,
        "g",
      ),
      " ",
    );
    texto = texto.replace(
      /\bnao (?:nem )?(?:e |era |pra |para |falar com )?(?:o |a |um |uma )?(?:dono|dona|gerente|responsavel|proprietario|proprietaria|patrao)\b/g,
      " ",
    );
  }
  return texto.replace(/\s+/g, " ").trim();
}

// Verbos de pedido: dono/atendente só com um destes (ou "por favor/ai/agora").
// Menção solta ("a atendente foi ótima", "o dono da casa pediu",
// "responsável pela entrega chegou?") NÃO para o robô.
// ("pessoa" normalizado vira "pesoa": letras repetidas juntas)
// ATENÇÃO: texto normalizado junta letras repetidas — "passa" vira
// "pasa", "passar" vira "pasar", "passe" vira "pase". Com "passa" na
// lista, "me passa pra atendente" (frase canônica de transferência)
// nunca casava e sumia quieta (reauditoria 4, furo 2). Idem
// transfere/transfira/transferir, que nem estavam na lista.
// Conjugações do mesmo verbo de pedido (reauditoria 10, furo 2):
// chame/chamem, fale/falem, passem ("pasem"), transfiram valem igual
// ao singular já estabelecido ("chamem o gerente" = "chama o
// gerente"). Manda/traz/coloca/pede/telefona soltos continuam fora
// (menor registrado): só entram no par negado e nos positivos já
// estabelecidos ("manda atendente ai", "manda chamar atendente"
// pelo "chamar" daqui).
const VERBO_PEDIDO =
  "(?:quero|preciso|chama|chame|chamem|chamar|falar|fala|fale|falem|pasa|pasar|pase|pasem|transfere|transfira|transfiram|transferir|cade|atendimento)";

// Chamado COM SAUDAÇÃO (reauditoria 2, furo 3): "oi atendente",
// "boa noite atendente", "atendente boa noite", "gerente, boa noite" é
// pedido, não menção — era a forma natural e sumia quieta. Só vale com
// a mensagem INTEIRA sendo saudação + chamado (+ "tudo bem"/"por
// favor"): menção em frase ("oi, a atendente foi ótima", "boa noite, o
// dono da casa pediu") continua sem disparar.
const SAUDACAO = "(?:oi|ola|ei|opa|alo|e ai|bom dia|boa tarde|boa noite)";
const CHAMADO_DONO =
  "(?:dono|dona|gerente|responsavel|proprietario|proprietaria|patrao)";
const CHAMADO_ATENDENTE = "(?:atendente|humano|humana|atendimento)";
// "Urgente" no fim do chamado ancorado (reauditoria 7, furo 3): é o
// advérbio canônico já aceito no vocativo de ajuda ("atendente me
// ajuda urgente"), mas nos padrões ancorados ele derrubava o chamado
// inteiro ("tem alguem ai urgente", "atendente online urgente" ->
// []). Entra como enfeite final repetível ("atendente por favor
// urgente", "oi gerente urgente") sem abrir menção/pergunta comum,
// que continuam fora da âncora.
const FIM_CHAMADO = "(?: (?:por favor|tudo bem|tudo bom|urgente))*";
function chamadoComSaudacao(chamado: string): string {
  return (
    // Vocativo "pessoal/gente" idem saudação ("gente atendente",
    // "pessoal gerente"): mesmo vocativo já aceito em volta do
    // "tem alguem ai" (reauditoria 6). Artigo continua barrando a
    // menção ("gente a atendente foi otima" não dispara).
    `^(?:(?:${SAUDACAO}|pesoal|gente)(?: tudo (?:bem|bom))? )+(?:por favor )?${chamado}(?: ${SAUDACAO})?${FIM_CHAMADO}$` +
    `|^${chamado}(?: ${SAUDACAO})+${FIM_CHAMADO}$` +
    `|^(?:por favor )?${chamado}${FIM_CHAMADO}$`
  );
}

// Vocativo com ajuda (reauditoria 5, furo 2): "atendente me ajuda",
// "ajuda atendente", "me ajuda atendente", "atendente ajuda aqui" é
// chamado, não menção — e sumia quieto. Ancorado na mensagem inteira
// (saudação opcional): menção continua fora ("a atendente me ajuda
// sempre", "atendente ajuda os clientes", "ajuda a atendente" —
// ajudar A atendente —, "atendente me ajudou"). Ajuda genérica sem
// pessoa ("me ajuda", "preciso de ajuda") continua menor, sem aviso.
function vocativoAjuda(pessoas: string): string {
  // Advérbio de urgência no vocativo (reauditoria 6, furo 2):
  // "atendente me ajuda urgente", "ajuda urgente atendente",
  // "atendente me ajuda agora urgente/rapidinho" é o mesmo chamado —
  // antes só aqui/aí/agora/por favor/com…/no… eram aceitos e sumia.
  // Ajuda genérica sem pessoa ("preciso de ajuda urgente") continua
  // fora: toda forma aqui exige a pessoa nomeada.
  const enfeite = "(?: aqui| ai| agora| urgente| rapidinho| rapido| logo| por favor)";
  // Saudação/vocativo antes de TODAS as formas ("oi me ajuda
  // atendente", "gente ajuda gerente"): antes só a forma
  // pessoa-primeiro aceitava, e "oi urgente me ajuda atendente"
  // (combinação dos enfeites da reauditoria 8) sumia. Ajuda
  // genérica continua fora: toda forma exige a pessoa nomeada
  // ("oi me ajuda", "gente preciso de ajuda" não disparam) e
  // ajudar A pessoa também ("oi ajuda a atendente").
  const vocativo = `(?:(?:${SAUDACAO}|pesoal|gente) )*`;
  return (
    `^${vocativo}${pessoas} (?:urgente )?(?:me ajuda|ajuda|preciso de ajuda|pode me ajudar|pode ajudar)(?:${enfeite}| com [a-z0-9 ]{1,30}| no [a-z0-9 ]{1,30})*$` +
    `|^${vocativo}(?:me )?ajuda (?:aqui |ai |agora |urgente |rapidinho |rapido |logo )?${pessoas}(?:${enfeite})*$` +
    `|^${vocativo}(?:preciso de ajuda|pode me ajudar)(?: urgente| rapidinho| agora)? ${pessoas}(?:${enfeite})*$`
  );
}

// Chamado central "alguém aí?" (reauditoria 5, furo 2): "tem alguem
// ai?", "alguem ai?", "oi tem alguem?", "alguem online" é o cliente
// chamando um humano quando o robô não resolve. Ancorado na mensagem
// inteira (saudação/por favor/pra atender de enfeite): "tem alguem"
// dentro de pergunta comum NÃO dispara ("tem alguem alergico ai?",
// "alguem sabe o preco?", "tem alguem com troco?").
// Vocativo "pessoal/gente" em volta do chamado e "hoje" no fim
// (reauditoria 6, furo 2): "oi pessoal tem alguem ai", "gente tem
// alguem ai", "alguem ai pessoal", "tem alguem ai hoje" sumiam.
// Causa raiz de "pessoal": a normalização junta letras repetidas
// ("pessoal" -> "pesoal") e o sufixo tinha "pessoal" sem normalizar
// — mesma classe do "passa"->"pasa". Ancorado na mensagem inteira:
// pergunta comum ("gente tem alguem vegetariano ai", "pessoal alguem
// quer sobremesa") continua sem disparar.
const VOCATIVO = `(?:${SAUDACAO}(?: tudo (?:bem|bom))? |pesoal |gente )*`;
const CHAMADO_ALGUEM =
  `^${VOCATIVO}(?:tem )?(?:algum |alguma )?alguem` +
  `(?: ai| online| disponivel| agora| hoje| urgente| por favor| pra atender| para atender| pra me atender| para me atender| pra falar| para falar| gente| pesoal| me ajuda| ajuda| preciso de ajuda)*$`;

// Pessoa nomeada + "online" (reauditoria 6, furo 2): "tem atendente
// online", "atendente/humano online", "tem gerente online", "dono
// online" é combinação de duas formas já centrais ("tem atendente?",
// "alguém online", chamado seco) e sumia quieta. Ancorado na
// mensagem inteira (saudação/vocativo de enfeite): menção continua
// fora ("a atendente online atendeu bem ontem", "a atendente esta
// online" — artigo/esta não entram na âncora).
function chamadoPessoaOnline(pessoas: string): string {
  return (
    `^${VOCATIVO}(?:tem (?:algum |alguma |um |uma |o |a )?|(?:algum|alguma) )?${pessoas}` +
    `(?: (?:ai|hoje|agora|urgente))? online(?: (?:ai|disponivel|agora|hoje|por favor|urgente))*$`
  );
}

const PADROES: Array<{ tipo: TipoIntencaoUrgente; rotulo: string; regex: RegExp }> = [
  {
    tipo: "cancelar-pedido",
    rotulo: "Cliente quer cancelar o pedido",
    // texto já normalizado: letras repetidas juntas ("pizza" vira "piza")
    // DECISÃO (reauditoria 2, item 4): "anular", "desfazer" e "desistir"
    // DO PEDIDO são cancelar-pedido (mesma decisão da atendente, mesmo
    // estorno se Pix pago) — não são mudar. Formas soltas só as de
    // chamado ("anula aí", "quero anular", "quero desistir", "desisti"
    // sozinho); "anula a borda"/"desfaz isso" sem pedido não entram
    // aqui (isso é tirar item, não cancelar o pedido inteiro).
    regex:
      /\b(cancela|cancele|cancelem|cancelar|cancelamento|cansela|cansele|canselem|canselar|canselamento)\b|\b(anula|anule|anulem|anular|anulamento|desfaz|desfaca|desfacam|desfazer)\b.{0,20}\b(pedido|compra)\b|\b(desistir|desisto|desisti|desista|desistam) (do|de|dese|deste|da) (pedido|compra)\b|\bquero (anular|desfazer|desistir)\b|\b(anula|anule|anulem|desfaz|desfaca|desfacam) ai\b|^(anula|anule|anulem|desisto|desisti)$/,
  },
  {
    tipo: "mudar-pedido",
    rotulo: "Cliente quer mudar o pedido",
    // "Muda/troca pra <sabor>" (reauditoria 2, furo 4) é frase central de
    // pizzaria e não tem substantivo da lista: verbo + pra/para dispara,
    // e a lista de substantivos ganha ponto/carne/molho/etc.
    // ("altera o ponto da carne").
    regex:
      /\b(mudar|muda|mude|mudem|trocar|troca|troque|troquem|alterar|altera|altere|alterem)\b.{0,30}\b(pedido|sabor|endereco|item|piza|borda|tamanho|refrigerante|bebida|ponto|carne|molho|queijo|ingrediente|recheio|masa|entrega|horario|pagamento)\b|\b(mudar|muda|mude|mudem|trocar|troca|troque|troquem|alterar|altera|altere|alterem)\b.{0,25}\b(pra|para|por)\b|\bquero (mudar|trocar|alterar)\b|\bda pra (mudar|trocar|alterar)\b|\b(muda|mude|mudem|troca|troque|troquem|altera|altere|alterem) ai\b|\bso (mudar|trocar|alterar)\b/,
  },
  {
    tipo: "pedir-dono",
    rotulo: "Cliente quer falar com o dono/gerente",
    // Chamado seco (mensagem é só a palavra: "dono", "gerente!") também
    // dispara — decisão consciente da reauditoria: palavra sozinha no
    // WhatsApp é chamado, não menção. Menção em frase continua fora.
    // Chamado com saudação ("oi dono", "gerente, boa noite") idem.
    regex: new RegExp(
      `\\b${VERBO_PEDIDO}\\b.{0,25}\\b${CHAMADO_DONO}\\b` +
        `|\\b${CHAMADO_DONO} (por favor|ai|agora)\\b` +
        `|\\btem (?:algum |alguma )?${CHAMADO_DONO}(?: (?:ai|disponivel|hoje|agora|por favor|online|urgente))*$` +
        `|${chamadoComSaudacao(CHAMADO_DONO)}` +
        `|${chamadoPessoaOnline(CHAMADO_DONO)}` +
        `|${vocativoAjuda(CHAMADO_DONO)}`,
    ),
  },
  {
    tipo: "pedir-atendente",
    rotulo: "Cliente quer falar com a atendente",
    // Idem chamado seco: "atendente", "humano", "quero atendimento",
    // "atendimento" sozinho disparam; "a atendente foi ótima" não.
    // Chamado com saudação ("oi atendente", "atendente boa noite") idem.
    // Pedido direto com o verbo "atender" (reauditoria 3, furo 2;
    // reauditoria 4, furo 2): "me atende", "pode me atender?",
    // "quero/preciso ser atendido", "alguém me atende?", "atende por
    // favor", "tem alguém pra me atender?" — e SEM o "me": "pode/
    // consegue/dá pra atender?", "atende aqui/eu/a gente/logo/agora",
    // "atende-me/atenda-me" (normalizado "atende me"), "tem (algum)
    // atendente?" disparam. Transferência ("me passa/transfere pra
    // atendente/humano") entra pelo VERBO_PEDIDO corrigido acima.
    // Menção continua fora: "fui bem atendido" (sem "ser"), "a
    // atendente me atendeu bem", "vocês atendem até que horas?"
    // ("atendem" não casa e "atende" solto só com por favor/aí/aqui/
    // eu/a gente/logo/agora/me ou mensagem inteira), "a loja tem
    // atendente bom" ("tem atendente" só com aí/disponível/pra/por
    // favor/agora ou fim da mensagem).
    regex: new RegExp(
      `\\b${VERBO_PEDIDO}\\b.{0,25}\\b(atendente|humano|humana|atendimento|pesoa de verdade|alguem|uma pesoa)\\b` +
        `|${chamadoComSaudacao(CHAMADO_ATENDENTE)}` +
        `|\\b(atendente|humano|humana) (por favor|ai|agora)\\b` +
        `|^(atendente|humano|humana|atendimento)$` +
        `|^suporte humano( por favor)?$` +
        `|\\bquero atendimento\\b` +
        `|\\bfalar com (alguem|uma pesoa|pesoa|gente|voces)\\b` +
        `|\\bchama (a moca|o moco)\\b` +
        `|\\bpessoa de verdade\\b` +
        `|\\bme (atende|atenda|atender)\\b` +
        `|\\bser (atendido|atendida)\\b` +
        `|\\b(pode|consegue|da pra|tem como) (me )?atender\\b` +
        `|\\b(atende|atenda) (por favor|por gentileza|ai|aqui|eu|a gente|nos|logo|agora|me)\\b` +
        `|^(atende|atenda)$` +
        `|\\b(alguem|algum) (pra|para) (me )?atender\\b` +
        `|\\btem (algum |alguma )?(atendente|humano|humana)(?: (?:ai|disponivel|hoje|agora|por favor|online|urgente))*$` +
        `|\\btem (algum |alguma )?(atendente|humano|humana) (pra|para) (falar|atender|me)\\b` +
        `|${chamadoPessoaOnline("(?:atendente|humano|humana)")}` +
        `|${CHAMADO_ALGUEM}` +
        `|${vocativoAjuda("(?:atendente|humano|humana)")}`,
    ),
  },
];

/** Prioridade quando vem mais de uma intenção na mesma mensagem. */
const PRIORIDADE: TipoIntencaoUrgente[] = [
  "cancelar-pedido",
  "mudar-pedido",
  "pedir-dono",
  "pedir-atendente",
];

/**
 * Detecta todas as intenções urgentes da mensagem, da mais forte pra mais fraca.
 * "quero cancelar, chama o dono" -> [cancelar, dono].
 * Negação é por intenção: "não quero cancelar, quero mudar" -> [mudar].
 */
export function detectarIntencoesUrgentes(texto: string): IntencaoUrgente[] {
  const norm = semEnfeites(normalizarComClausulas(texto));
  if (!norm) return [];

  const achadas: IntencaoUrgente[] = [];
  for (const padrao of PADROES) {
    if (padrao.regex.test(semNegacoes(norm, padrao.tipo))) {
      achadas.push({
        tipo: padrao.tipo,
        motivo: `${padrao.rotulo}: "${texto.trim()}"`,
        trecho: texto.trim(),
      });
    }
  }
  return achadas.sort(
    (a, b) => PRIORIDADE.indexOf(a.tipo) - PRIORIDADE.indexOf(b.tipo),
  );
}

export function detectarIntencaoUrgente(texto: string): IntencaoUrgente | null {
  return detectarIntencoesUrgentes(texto)[0] ?? null;
}

/**
 * O que o robô responde: acolhe e diz que deixou pra atendente olhar.
 * Não promete cancelar/mudar, não manda link.
 */
export const RESPOSTA_ROBO_INTENCAO =
  "Entendi 🙏 Já deixei aqui pra atendente olhar pra você, tá? Um instante.";

export interface ContextoFluxo {
  lojaFechada?: boolean;
  /** Pedido em andamento (novo/cozinha/saiu) — status não pode barrar a intenção. */
  statusPedido?: "novo" | "em_preparo" | "saiu_entrega" | "entregue" | null;
  pedidoId?: string;
}

export type DecisaoFluxo =
  | {
      acao: "parar-robo-avisar";
      intencao: IntencaoUrgente;
      todas: IntencaoUrgente[];
      urgente: true;
      enviarLink: false;
      responderStatus: false;
      responderFechado: false;
      responder: string;
      destinoAviso: "card" | "agrupado";
      /** Intenção de maior prioridade (atalho). */
      tipoAviso: TipoAviso;
      motivoAviso: string;
      /**
       * TODAS as intenções pra gravar como aviso (uma por tipo, id
       * sugerido por mensagem+tipo). Gravar só tipoAviso perde a segunda
       * intenção (ex.: cancelar + dono).
       */
      avisos: Array<{ tipoAviso: TipoAviso; motivoAviso: string }>;
      /** Nunca expira sozinho. */
      expiraEm: null;
    }
  | { acao: "seguir-fluxo-normal" };

/**
 * Intenção urgente passa na frente de tudo: mesmo com loja fechada, mesmo com
 * pedido na cozinha/entrega, mesmo no meio da sequência do link.
 * Sem intenção, o fluxo normal (status/link/fechado) segue como já é.
 * Vale pra texto comum E pra texto de editada/citada/legenda — quem recebe
 * esses formatos deve rodar esta detecção também (entradas.ts já roda).
 */
export function decidirFluxo(texto: string, contexto: ContextoFluxo = {}): DecisaoFluxo {
  const todas = detectarIntencoesUrgentes(texto);
  const intencao = todas[0];
  if (!intencao) return { acao: "seguir-fluxo-normal" };
  void contexto.lojaFechada; // fechado NÃO barra intenção urgente
  void contexto.statusPedido; // status NÃO barra intenção urgente
  return {
    acao: "parar-robo-avisar",
    intencao,
    todas,
    urgente: true,
    enviarLink: false,
    responderStatus: false,
    responderFechado: false,
    responder: RESPOSTA_ROBO_INTENCAO,
    destinoAviso: contexto.pedidoId ? "card" : "agrupado",
    tipoAviso: intencao.tipo,
    motivoAviso: intencao.motivo,
    avisos: todas.map((i) => ({ tipoAviso: i.tipo, motivoAviso: i.motivo })),
    expiraEm: null,
  };
}

// ---------------------------------------------------------------------------
// Decisão da atendente (ela decide, o robô não promete)
// ---------------------------------------------------------------------------

export type DecisaoAtendente = "aceitar-mudanca" | "nao-da-mais" | "cancelar";

export interface PedidoParaDecisao {
  pedidoId: string;
  /** Telefone do cliente (qualquer formato; normalizado no aviso). */
  telefone: string;
  nome?: string;
  pixPago: boolean;
  valorPix?: number;
  /** Relógio da decisão (epoch ms). Sem ele, usa Date.now(). */
  agora?: number;
}

export type ResultadoDecisao =
  | {
      ok: true;
      pedidoId: string;
      resultado:
        | "mudanca-aceita"
        | "mudanca-recusada"
        | "cancelado"
        | "cancelamento-recusado";
      /** Só quando cancelou com Pix pago: fica pendente até devolver. */
      estornoPendente: boolean;
      /**
       * Aviso INTEIRO e adicionável ao EstadoAvisos (id determinístico
       * "estorno:<pedidoId>": decidir cancelar duas vezes não gera dois
       * estornos — adicionarAviso dedupe pelo id).
       */
      avisoEstorno?: Aviso & { urgente: true; expiraEm: null };
    }
  | { ok: false; motivo: string };

export function decidirPedidoCliente(
  pedido: PedidoParaDecisao,
  intencao: "mudar-pedido" | "cancelar-pedido",
  decisao: DecisaoAtendente,
): ResultadoDecisao {
  if (
    pedido.pixPago &&
    pedido.valorPix != null &&
    (!Number.isFinite(pedido.valorPix) || pedido.valorPix <= 0)
  ) {
    return {
      ok: false,
      motivo: "Valor do Pix inválido (zero, negativo ou não-número): conferir antes de cancelar",
    };
  }
  if (intencao === "mudar-pedido" && decisao === "aceitar-mudanca") {
    return {
      ok: true,
      pedidoId: pedido.pedidoId,
      resultado: "mudanca-aceita",
      estornoPendente: false,
    };
  }
  if (decisao === "nao-da-mais") {
    // Vale pra mudar E pra cancelar (ex.: pedido já saiu pra entrega):
    // sem essa saída, o aviso urgente de cancelar nunca saía pela decisão.
    return {
      ok: true,
      pedidoId: pedido.pedidoId,
      resultado: intencao === "mudar-pedido" ? "mudanca-recusada" : "cancelamento-recusado",
      estornoPendente: false,
    };
  }
  if (decisao === "cancelar") {
    const estornoPendente = pedido.pixPago;
    return {
      ok: true,
      pedidoId: pedido.pedidoId,
      resultado: "cancelado",
      estornoPendente,
      avisoEstorno: estornoPendente
        ? {
            id: `estorno:${pedido.pedidoId}`,
            telefone: normalizarTelefone(pedido.telefone),
            nome: pedido.nome,
            tipo: "estorno-pendente",
            criadoEm: pedido.agora ?? Date.now(),
            motivo:
              pedido.valorPix != null
                ? `Estorno pendente: devolver R$ ${pedido.valorPix.toFixed(2).replace(".", ",")} do Pix`
                : "Estorno pendente: devolver o Pix pago",
            pedidoId: pedido.pedidoId,
            urgente: true,
            expiraEm: null,
          }
        : undefined,
    };
  }
  return {
    ok: false,
    motivo:
      intencao === "cancelar-pedido"
        ? "Cliente pediu cancelar: a atendente pode cancelar ou dizer que não dá mais (não 'aceitar mudança')"
        : "Decisão não combina com o pedido do cliente",
  };
}

export type ResultadoAplicarDecisao =
  | {
      ok: true;
      estado: EstadoAvisos;
      resultado:
        | "mudanca-aceita"
        | "mudanca-recusada"
        | "cancelado"
        | "cancelamento-recusado";
      estornoPendente: boolean;
      avisoEstorno?: Aviso & { urgente: true; expiraEm: null };
    }
  | { ok: false; estado: EstadoAvisos; motivo: string };

/**
 * Decisão COMPLETA sobre um aviso de mudar/cancelar, num passo só —
 * é o contrato que a integração deve chamar (card E agrupado):
 * valida a decisão, REMOVE o aviso original do estado e, se cancelou
 * pedido com Pix pago, ADICIONA o aviso de estorno. Antes o contrato
 * mandava decidir + adicionar estorno e não escrevia o passo de
 * resolver o aviso original: seguido ao pé da letra, o protegido
 * ficava pendente para sempre (reauditoria, furos 1 e 4).
 * - Com pedido: passar `pedido` (pedidoId/telefone/pixPago/valorPix).
 * - SEM pedido (protegido no agrupado): passar só estado+aviso+decisão.
 *   "cancelar" sem pedido não gera estorno (sem pedido não há Pix deste
 *   módulo); se houve Pix pago fora de pedido, a integração precisa
 *   passar o pedido — registrado aqui, não inventado.
 * Decisão inválida: ok:false e estado volta igual (aviso continua).
 */
export function aplicarDecisao(
  estado: EstadoAvisos,
  aviso: Aviso,
  decisao: DecisaoAtendente,
  pedido?: PedidoParaDecisao | null,
): ResultadoAplicarDecisao {
  if (aviso.tipo !== "mudar-pedido" && aviso.tipo !== "cancelar-pedido") {
    return {
      ok: false,
      estado,
      motivo: "Decisão só vale pra aviso de mudar/cancelar pedido",
    };
  }
  if (!estado.avisos.some((a) => a.id === aviso.id)) {
    return { ok: false, estado, motivo: "Aviso não está mais pendente" };
  }
  const pedidoEfetivo: PedidoParaDecisao = pedido ?? {
    pedidoId: aviso.pedidoId ?? "",
    telefone: aviso.telefone,
    nome: aviso.nome,
    pixPago: false,
  };
  const r = decidirPedidoCliente(pedidoEfetivo, aviso.tipo, decisao);
  if (!r.ok) return { ok: false, estado, motivo: r.motivo };
  // O passo que faltava no contrato: o aviso original sai do estado.
  let novo = resolverAviso(estado, aviso.id);
  if (r.avisoEstorno) novo = adicionarAviso(novo, r.avisoEstorno);
  return {
    ok: true,
    estado: novo,
    resultado: r.resultado,
    estornoPendente: r.estornoPendente,
    avisoEstorno: r.avisoEstorno,
  };
}

/**
 * Estorno só sai quando a atendente confirma que devolveu: remove o aviso
 * do estado (e lembra o id, pra reentrega não ressuscitar).
 * Sem aviso de estorno com esse id no estado, NÃO resolve nada
 * (resolvido: false) — nunca confirma devolução do que não está pendente.
 */
export function confirmarEstornoDevolvido(
  estado: EstadoAvisos,
  avisoId: string,
): { estado: EstadoAvisos; resolvido: boolean; estornoPendente: boolean } {
  const aviso = estado.avisos.find((a) => a.id === avisoId);
  if (!aviso || aviso.tipo !== "estorno-pendente") {
    return {
      estado,
      resolvido: false,
      estornoPendente: estado.avisos.some((a) => a.tipo === "estorno-pendente"),
    };
  }
  const novoEstado = removerEstornoConfirmado(estado, avisoId);
  return {
    estado: novoEstado,
    resolvido: true,
    estornoPendente: novoEstado.avisos.some(
      (a) => a.tipo === "estorno-pendente" && a.pedidoId === aviso.pedidoId,
    ),
  };
}
