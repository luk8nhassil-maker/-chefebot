// Demora do pedido (área 11/12 do pacote ChefBot) — módulo puro, sem envio,
// sem Redis, sem link. Só decide; quem chama (integração) envia/avisa.
//
// Regras aprovadas por Lucas (2026-12-30, palavras-desistencia.md):
// - Só responder se o cliente PERGUNTAR da demora. Nada sozinho/proativo.
// - Identificar o pedido pelo número do WhatsApp (link, ou manual quando a
//   atendente gravou o número do cliente no pedido).
// - Olhar estado + cronômetro e comparar com o tempo prometido configurado.
// - Normal: acalma. Perto: sem "quase"/"logo" (falsa resposta). Passou do
//   tempo: reconhece a demora e deixa aviso pra atendente.
// - Já saiu pra entrega: robô NÃO repete (a atendente já informa a saída).
// - Sem link em nenhuma resposta desta área.
// - Atendente assumiu a conversa: robô quieto.
//
// Estados reais da base: "novo" | "em_preparo" | "saiu_entrega" |
// "entregue" | "cancelado" (src/app/api/whatsapp/route.ts, pedidoStatusPublico).
// "agendado" ainda não existe na base (é outra área do pacote); o módulo já
// aceita o estado + `agendadoPara` para não precisar mudar quando entrar.
//
// Cronômetro real da base: `preparoIniciadoEm` (gravado na virada
// novo -> em_preparo em /api/orders), `statusAtualizadoEm`, `criadoEm`,
// id de 13 dígitos (timestamp) e `horarioInicio`/`horario` em "HH:mm".
// Tempo prometido real da base: texto configurável
// config.tempoEntregaDelivery ("40-60 minutos") / tempoEntregaRetirada
// ("20-30 minutos") — ver CONFIG_PADRAO em src/app/api/whatsapp/route.ts.

import { telefonesCorrespondem } from "../../telefone";

// ---------------------------------------------------------------------------
// Textos aprovados (exatos — não alterar sem aprovação de Lucas)
// ---------------------------------------------------------------------------

export const TEXTO_DEMORA_NORMAL =
  "Seu pedido tá sendo preparado, tá? Ainda tá dentro do tempo previsto.";

export const TEXTO_DEMORA_PERTO =
  "Seu pedido ainda tá sendo preparado na cozinha, tá? A cozinha tá com bastante pedido agora.";

export const TEXTO_DEMORA_ATRASADO =
  "Você tem razão, tá demorando mais que o normal. Seu pedido ainda tá sendo preparado e já deixei o aviso aqui pra atendente olhar.";

// PENDENTE DE APROVAÇÃO: não há texto aprovado para pedido agendado que
// ainda não entrou no preparo (os três textos acima diriam "sendo
// preparado", o que seria falso). Proposta curta no mesmo tom; Lucas aprova
// ou troca antes de ligar.
export const TEXTO_DEMORA_AGENDADO_PENDENTE_APROVACAO =
  "Seu pedido tá agendado, tá? Ele entra pra preparo no horário que você escolheu.";

// ---------------------------------------------------------------------------
// Tipos
// ---------------------------------------------------------------------------

export type StatusPedidoDemora =
  | "novo"
  | "em_preparo"
  | "agendado"
  | "saiu_entrega"
  | "entregue"
  | "cancelado";

/** Forma estrutural mínima do pedido (espelha os campos reais da base). */
export type PedidoDemoraFonte = {
  id: string;
  numero?: number;
  telefone?: string | null;
  /** Número do cliente gravado pela atendente num pedido manual. */
  telefoneContato?: string | null;
  telefoneManual?: string | null;
  semTelefone?: boolean;
  status: string;
  tipoEntrega?: string | null;
  /** "Retirada na loja" / "Consumo no local" também definem retirada na base. */
  endereco?: string | null;
  isArchived?: boolean;
  escalonado?: boolean;
  total?: number;
  itens?: string[];
  criadoEm?: string | null;
  horario?: string | null;
  horarioInicio?: string | null;
  preparoIniciadoEm?: string | null;
  statusAtualizadoEm?: string | null;
  /** Gravado pela base na virada para entregue (/api/orders). */
  entregueEm?: string | null;
  /** ISO do horário escolhido (área de agendamento; ainda não existe na base). */
  agendadoPara?: string | null;
};

export type TempoPrometido = { minMinutos: number; maxMinutos: number };

export type FaixaDemora =
  | "normal"
  | "perto"
  | "atrasado"
  | "agendado"
  | "saiu"
  | "entregue"
  | "cancelado"
  | "sem_cronometro"
  | "sem_pedido"
  | "nao_e_pergunta"
  | "atendente_assumiu";

export type MotivoAvisoDemora =
  | "atrasado"
  | "insistencia"
  | "insistencia_apos_saida"
  | "insistencia_apos_entrega"
  | "pedido_cancelado"
  | "sem_cronometro"
  | "agendado_sem_horario";

export type DecisaoDemora = {
  acao: "responder" | "silencio";
  faixa: FaixaDemora;
  /** Texto exato a enviar quando acao === "responder"; senão null. Nunca tem link. */
  texto: string | null;
  /** Deixar aviso agrupado pra atendente (quem chama grava; aqui só decide). */
  avisarAtendente: boolean;
  motivoAviso: MotivoAvisoDemora | null;
  pedidoId: string | null;
  numeroPedido: number | null;
  /** Minutos no cronômetro (desde o início do preparo/criação), se deu pra medir. */
  decorridoMinutos: number | null;
  prometido: TempoPrometido | null;
};

export type EntradaDemora = {
  /** Texto da mensagem do cliente (já transcrito, se áudio). */
  mensagem: string;
  /** Número do WhatsApp de quem perguntou. */
  telefoneCliente: string;
  /** Pedidos candidatos (a integração passa a lista lida; aqui só filtra). */
  pedidos: readonly PedidoDemoraFonte[];
  /** Tempos configurados da loja, no formato real da base. */
  configTempos?: {
    tempoEntregaDelivery?: string | null;
    tempoEntregaRetirada?: string | null;
  };
  /** Atendente assumiu a conversa (manual:{phone}) ou bot pausado: quieto. */
  atendenteAssumiu?: boolean;
  /**
   * Quantas perguntas de demora este cliente já fez na janela recente
   * (a integração conta; ex.: últimos 30 min). >= 1 = insistência.
   */
  perguntasDemoraAnteriores?: number;
  /** Agora injetável (testes/relógio). Padrão: Date.now(). */
  agoraMs?: number;
  /** Margem "perto" quando o prometido é um valor único (ex.: "50 minutos"). */
  margemPertoMinutos?: number;
  /**
   * Janela para ainda considerar pedido saiu/entregue/cancelado como "o
   * pedido dele" — contada da saída/entrega/cancelamento
   * (statusAtualizadoEm/entregueEm), não da criação. A mesma janela separa
   * pedido ativo atual de ativo esquecido (velho não mascara o certo;
   * sozinho, ainda é selecionado e avisa como atrasado).
   */
  janelaPedidoFinalizadoHoras?: number;
  /** Fuso da loja p/ interpretar "HH:mm" (Fortaleza = -180). */
  deslocamentoFusoMinutos?: number;
};

// ---------------------------------------------------------------------------
// Detector: o cliente perguntou da demora?
// ---------------------------------------------------------------------------

function normalizar(texto: string): string {
  return String(texto || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    // "demorandooo" -> "demorando", "chegaaa" -> "chega" (só 3+ repetidas,
    // para não quebrar palavra normal com letra dobrada: "passou" fica).
    .replace(/(.)\1{2,}/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

// Sujeito da demora generalizado: pronome ou determinante (artigo/
// demonstrativo/possessivo, inclusive juntos: "esse meu pedido", "o
// meu lanche") + nome de pedido (o mesmo nome vizinho que o escape de
// preço já reconhece: lanche/encomenda/comida…), ou quem traz
// (motoboy/entregador). Vale na condicional ("se esse pedido/meu
// lanche demorar…"), na indireta ("queria saber se esse pedido vai
// atrasar"), no "quanto tempo ainda até + sujeito" e no objeto de
// "vocês entregam meu lanche quando?".
const NOME_PEDIDO_DEMORA = String.raw`(?:pedidos?|pizzas?|encomendas?|lanches?|entregas?|combos?|comidas?|refeic(?:ao|oes)|jantar|almoco|bebidas?|refrigerantes?|refris?|sucos?|sobremesas?|bolos?|marmitas?|pratos?|compras?|itens|item|porc(?:ao|oes)|esfihas?|sanduiches?|hamburguer(?:es)?|pasteis|pastel)`;
const SUJEITO_DEMORA = String.raw`(?:(?:voces|vcs|ele|ela|eles|elas)|(?:(?:o|a|os|as|esse|essa|esses|essas|este|esta|estes|estas|aquele|aquela|aqueles|aquelas) )?(?:(?:meu|minha|meus|minhas|nosso|nossa|nossos|nossas|seu|sua|seus|suas) )?(?:motoboys?|entregador(?:es)?|${NOME_PEDIDO_DEMORA}))`;
// Verbo fechado do "até + sujeito", com infinitivo pessoal plural:
// "até eles saírem/chegarem/virem", "até as pizzas ficarem/estarem
// prontas" (paralelo a entregarem/mandarem/trazerem/enviarem).
// Passiva e levar vizinhos no mesmo slot: "até meu pedido/a pizza
// ser entregue", "até as pizzas serem entregues", "até vocês
// levarem" (verbo fechado: "até eles fecharem/a pizzaria abrir" não
// casa). Particípio dos outros verbos fechados idem, gênero/plural
// no mesmo slot: "até meu pedido ser enviado/mandado/levado/
// trazido", "até minha pizza ser enviada/mandada/levada/trazida",
// "até as pizzas serem enviadas/mandadas/levadas/trazidas".
// Inserção entre auxiliar e verbo principal, slot já estabelecido
// ("quando vocês vão mesmo mandar?"): mesmo/aí/só/ainda/já/logo/
// realmente, em sequência. Vale na passiva do "até" ("ser mesmo/
// logo/já/aí/só/realmente enviado", "serem mesmo enviadas/
// entregues", inserção também entre ter/terem e "sido": "ter mesmo
// sido enviado", "terem mesmo sido enviadas"), na condicional tirada
// ("se forem mesmo/realmente demorar", "se realmente forem demorar")
// e na indireta ("queria saber se forem mesmo/realmente demorar").
// Paradigma da mesma passiva no mesmo slot: seja/sejam, for/forem e
// fosse/fossem junto de ser/serem, e tenha/tenham sido junto de
// ter/terem sido, com inserção nos dois lados do "sido" ("até que
// meu pedido seja/fosse/tenha mesmo sido enviado", "até meu pedido
// for mesmo enviado", "até as pizzas forem/fossem/tenham sido
// enviadas"; o "que" depois do "até" entra nos padrões abaixo;
// particípio fechado: "até a loja ter mesmo sido fechada / até que
// a loja seja/fosse/tenha sido fechada / meu pedido seja/tenha sido
// cancelado" não casa).
const INSERCAO_DEMORA = String.raw`(?:(?:mesmo|ai|so|ainda|ja|logo|realmente) )*`;
// Paradigma seguinte do mesmo slot: tivesse/tivessem sido junto de
// tenha/tenham sido, subjuntivo esteja/estejam/fique/fiquem +
// pronto/entregue (forma canônica depois de "até que": "até que meu
// pedido esteja/fique pronto", "até que as pizzas estejam/fiquem
// prontas", "até que fique pronto", "até que esteja pronto meu
// pedido", "até que meu pedido esteja entregue") e tenha/tivesse
// ficado pronto — pronto/entregue fechados, guarda da loja segue
// ("até que a loja esteja aberta / tenha ficado fechada / tivesse
// sido fechada", "as pizzas tivessem sido canceladas" não casam).
// Subjuntivo dos outros verbos fechados idem ("até que meu pedido
// chegue/saia", "até que vocês entreguem/mandem"; "até que a loja
// feche" não casa). Particípio fechado vizinho no mesmo slot do
// esteja/fique pronto/entregue ("até que meu pedido esteja/fique
// enviado/preparado/despachado", "até que as pizzas estejam
// enviadas") e perfeito ativo do mesmo paradigma, sem sido/ficado
// ("até que vocês tenham entregado/enviado/preparado meu pedido",
// "até que meu pedido tenha/tivesse saído/chegado") — guarda da
// loja segue ("até que a loja esteja/fique fechada / tenha fechado/
// aberto", "meu pedido tenha sido cancelado" não casam).
// Perfeito infinitivo do mesmo paradigma (ter/terem + particípio
// fechado, sem sido: "até vocês terem entregado meu pedido", "até
// meu pedido ter saído/chegado") e estar/ficar pelado com guarda do
// particípio barrado ("até meu pedido estar/ficar enviado/pronto"
// responde; "estar/ficar cancelado/fechado" e "terem cancelado/ter
// fechado" não casam; escape separado segue).
const VERBO_ATE_DEMORA = String.raw`(?:chegar|chegarem|chegue|cheguem|sair|sairem|saia|saiam|vir|virem|venha|venham|entregar|entregarem|entregue|entreguem|mandar|mandarem|mande|mandem|trazer|trazerem|traga|tragam|enviar|enviarem|envie|enviem|(?:levar|levarem|leve|levem)(?!\s+(?:pra|para)\s+(?:fechar|abrir)\b)|(?:ficar|ficarem|estar|estarem)(?!\s+(?:(?:mesmo|ai|so|ainda|ja|logo|realmente)\s+)*(?:cancelad[oa]s?|fechad[oa]s?|abert[oa]s?)\b)|(?:esteja|fique) ${INSERCAO_DEMORA}(?:pront[oa]|entregue|entregad[oa]|enviad[oa]|mandad[oa]|levad[oa]|trazid[oa]|despachad[oa]|preparad[oa])|(?:estejam|fiquem) ${INSERCAO_DEMORA}(?:pront[oa]s|entregues|entregad[oa]s|enviad[oa]s|mandad[oa]s|levad[oa]s|trazid[oa]s|despachad[oa]s|preparad[oa]s)|(?:esteja|fique) ${INSERCAO_DEMORA}(?:ficando|estando) ${INSERCAO_DEMORA}(?:pront[oa]|entregue|enviad[oa])|(?:estejam|fiquem) ${INSERCAO_DEMORA}(?:ficando|estando) ${INSERCAO_DEMORA}(?:pront[oa]s|entregues|enviad[oa]s)|(?:tenha|tivesse|tenham|tivessem|ter|terem) ${INSERCAO_DEMORA}(?:entregado|entregue|enviado|mandado|levado|trazido|despachado|preparado|saido|chegado)|(?:ter|terem) ${INSERCAO_DEMORA}(?:ficado|estado) ${INSERCAO_DEMORA}(?:pront[oa]s?|entregues?|entregad[oa]s?)|(?:tenha|tivesse) ${INSERCAO_DEMORA}(?:ficado|estado) ${INSERCAO_DEMORA}(?:pront[oa]|entregue|entregad[oa])|(?:tenham|tivessem) ${INSERCAO_DEMORA}(?:ficado|estado) ${INSERCAO_DEMORA}(?:pront[oa]s|entregues|entregad[oa]s)|(?:(?:ser|seja|for|fosse) |(?:ter|tenha|tivesse) ${INSERCAO_DEMORA}sido )${INSERCAO_DEMORA}(?:entregue|entregad[oa]|enviad[oa]|mandad[oa]|levad[oa]|trazid[oa]|despachad[oa]|preparad[oa])|(?:(?:serem|sejam|forem|fossem) |(?:terem|tenham|tivessem) ${INSERCAO_DEMORA}sido )${INSERCAO_DEMORA}(?:entregues|entregad[oa]s|enviad[oa]s|mandad[oa]s|levad[oa]s|trazid[oa]s|despachad[oa]s|preparad[oa]s))`;
// Existencial da demora/atraso, forma falada plural/futura/gerúndio
// no mesmo slot do "houve/teve": "houveram/tiveram atrasos?",
// "está/tá/estava/estão havendo atraso(s)?", "vai haver atraso?",
// "haverá atraso?", "havia atraso?" (vizinhos tendo/vai ter/terá/
// tinha idem). Paradigma condicional do mesmo verbo e modal futuro
// no mesmo slot: "haveria/teria atraso?", "teriam/haveriam atrasos?",
// "haveria/teria atraso se eu pedir agora?", "atraso haveria?",
// "poderá/poderão haver atraso(s)?", "poderá haver atraso hoje?".
// Negado/invertido é tirado abaixo no mesmo slot
// ("não houveram atrasos", "atrasos não houveram/tiveram", "não
// está/estão havendo atraso(s)", "não vai haver/haverá/havia/
// haveria/teria/poderá haver atraso" não respondem; escape separado
// segue pergunta).
// "atraso" e "demora" são o mesmo substantivo neste slot: inserção
// (mesmo/aí/só/ainda/já/logo/realmente: "houve realmente atraso?",
// "tá realmente havendo atraso?"), quantificador (vários/poucos/
// muitos/alguns…) e advérbio de tempo (hoje/ontem/amanhã/agora)
// entre o verbo e o substantivo, modal ("pode/deve/poderá haver/ter
// atraso?") e ordem invertida positiva ("atrasos houveram?",
// "atraso vai haver?", "atraso houve?") valem pros dois — não só pra
// "demora" (que casava pelo padrão genérico). O mesmo slot alimenta
// positivo, negação (direta e invertida), exceção da guarda da loja
// e a remoção do ligado à loja ("houve atraso pra fechar/abrir a
// loja" e o substantivo "houve atraso/demora no fechamento/na
// abertura (da loja)?" não respondem; escape separado e ligado à
// entrega/pedido seguem). Verbos vizinhos baratos no mesmo slot:
// existe/existem, ocorreram/aconteceram, anda/vem/continua havendo.
// Quantificador composto/vizinho no mesmo slot, uniforme demora/
// atraso: sequência de quantificadores ("mais uma demora", "mais
// um atraso") e outra/outro, tanta/tanto, pouca/pouco (plural
// idem) — alimenta existencial positivo/negado, hipótese
// houver/tiver/der, nominal havendo/em caso de e a cauda da
// indireta ("se houver mais uma/outra/tanta/pouca demora eu
// cancelo", "em caso de outra demora", "se der mais uma demora",
// "não houve outra demora" não respondem; indireta positiva e
// escape seguem). Locução quantitativa e ordinal vizinho do
// "outra" no mesmo substantivo, uniforme demora/atraso: "um pouco
// de / mais um pouco de / só um pouco de / um pouco mais de demora"
// e "uma segunda/terceira demora" ("um segundo/terceiro atraso"
// idem) na hipótese houver/tiver/der, nominal, negado e cauda da
// indireta não respondem; indireta/existencial positiva e escape
// seguem ("queria saber se houver um pouco de atraso/uma segunda
// demora", "houve um pouco de demora?" respondem). "qualquer"
// no mesmo quantificador: hipótese/nominal/der/negado silenciam e
// indireta/existencial positiva respondem ("queria saber se houver
// qualquer demora/atraso", "houve/tá havendo qualquer demora?").
const QUANTIFICADOR_EXISTENCIAL_DEMORA = String.raw`(?:muito|muita|muitos|muitas|algum|alguma|alguns|algumas|varios|varias|poucos|poucas|pouco|pouca|quantos|quantas|bastantes?|diversos|diversas|mais|uma|um|outr[oa]s?|tant[oa]s?|qualquer|quaisquer|(?:primeir|segund|terceir|quart|quint)[oa]s?|tod[oa]s?|ess[ea]s?)`;
const INSERCAO_EXISTENCIAL_DEMORA = String.raw`(?:(?:mesmo|ai|so|ainda|ja|logo|realmente|hoje|ontem|amanha|agora|${QUANTIFICADOR_EXISTENCIAL_DEMORA}) )*`;
const VERBO_EXISTENCIAL_DEMORA = String.raw`(?:houve|houveram|teve|tiveram|ha|havia|haviam|havera|haverao|haveria|haveriam|tera|terao|teria|teriam|tem|tinha|tinham|existe|existem|existiu|existiram|ocorreu|ocorreram|aconteceu|aconteceram|(?:pode|podem|poderia|poderiam|podera|poderao|deve|devem|deveria|deveriam|devera|deverao|(?:vai|vao|ira|irao) poder) ${INSERCAO_EXISTENCIAL_DEMORA}(?:haver|ter|(?:ta|esta|estao|estar) (?:havendo|tendo))|(?:ta|esta|estao|tava|estava|estavam|tavam|anda|andam|vem|segue|seguem|continua|continuam) ${INSERCAO_EXISTENCIAL_DEMORA}(?:havendo|tendo)|(?:vai|vao|ira|irao) ${INSERCAO_EXISTENCIAL_DEMORA}(?:haver|ter))`;
const SUBSTANTIVO_EXISTENCIAL_DEMORA = String.raw`(?:(?:(?:mais|so) )?um (?:pouco|pouquinho|tanto)(?: mais)? de (?:demoras?|atrasos?)|(?:${QUANTIFICADOR_EXISTENCIAL_DEMORA} )*(?:demoras?|atrasos?))`;
const EXISTENCIAL_DEMORA = String.raw`(?:${VERBO_EXISTENCIAL_DEMORA} ${INSERCAO_EXISTENCIAL_DEMORA}${SUBSTANTIVO_EXISTENCIAL_DEMORA}|${SUBSTANTIVO_EXISTENCIAL_DEMORA} ${INSERCAO_EXISTENCIAL_DEMORA}${VERBO_EXISTENCIAL_DEMORA})`;
// Hipótese do mesmo existencial, uniforme com o verbo da condicional:
// houver/tiver (+ paradigma houvesse/tivesse, plural falado) +
// demora/atraso no mesmo substantivo, inserção/quantificador e ordem
// invertida idem ("se houver/tiver demora/atraso eu cancelo", "se
// houver mesmo/muitos atrasos", "queria saber se houver atraso").
// Alimenta os três ramos da condicional tirada e a cauda da indireta
// (positiva responde, negada é tirada no mesmo slot; escape separado
// segue pergunta) — sem isso "demora" disparava sozinha na hipótese
// e "atraso" silenciava até a indireta positiva.
// Quantificador vizinho no mesmo substantivo ("se houver mais/uma
// demora eu cancelo", "queria saber se houver mais atraso") e
// existencial falado "der" (= houver) no mesmo slot, uniforme nos
// três ramos da condicional e na cauda da indireta ("se der
// demora/atraso eu cancelo", "me avisa se der demora" não respondem;
// "queria saber se der atraso" responde; escape separado segue).
// Subjuntivo vizinho "tenha/tenham" no mesmo slot ("caso tenha
// demora/um pouco de demora/uma segunda demora me avisa", "se tenha
// demora eu cancelo", "me avisa se tenha demora", "não queria saber
// se tenha demora" não respondem; uniforme demora/atraso, indireta
// positiva "queria saber se tenha demora/atraso/qualquer demora" e
// escape seguem). Subjuntivo do próprio haver e dos verbos vizinhos
// do existencial positivo no mesmo slot: "caso haja/exista/ocorra/
// aconteça demora/um pouco de demora/uma segunda demora me avisa",
// "se/me avisa/não queria saber se haja/exista/ocorra/aconteça
// demora" não respondem; uniforme demora/atraso e plural idem
// ("caso hajam/existam/ocorram/aconteçam atrasos me avisa"),
// indireta positiva "queria saber/me diz se haja/exista/ocorra/
// aconteça demora/atraso/qualquer demora", "queria saber se hajam
// demoras" e escape seguem respondendo. Futuro do subjuntivo dos
// mesmos verbos vizinhos no mesmo slot: "se existir/ocorrer/
// acontecer demora eu cancelo", "quando/me avisa/não queria saber
// se existir demora", "se não existir demora eu espero" não
// respondem (inserção/quantificador/locução/ordinal/qualquer e
// plural existirem/ocorrerem/acontecerem idem); indireta positiva
// "queria saber/me diz/me fala se existir/ocorrer/acontecer
// demora/atraso" e escape seguem respondendo. Subjuntivo imperfeito
// dos mesmos verbos no mesmo slot: "se existisse/ocorresse/
// acontecesse demora eu cancelava" (caso/quando/me avisa/não queria
// saber/não me avisa/se não existisse, inserção/qualquer/plural
// idem) não responde; indireta positiva "queria saber/me diz/me
// fala se existisse atraso" e escape seguem. Futuro falado composto
// no mesmo slot: "se vai/for ter/haver/existir/ocorrer/acontecer
// demora/atraso eu cancelo" (caso/quando/me avisa/não queria saber/
// não me avisa idem) não responde; indireta positiva "queria saber/
// me diz/me fala se vai/for existir/ocorrer atraso" e escape seguem.
const HIPOTESE_EXISTENCIAL_DEMORA = String.raw`(?:(?:houver|houverem|houvesse|houvessem|tiver|tiverem|tivesse|tivessem|tenha|tenham|haja|hajam|exista|existam|ocorra|ocorram|aconteca|acontecam|existir|existirem|ocorrer|ocorrerem|acontecer|acontecerem|existisse|existissem|ocorresse|ocorressem|acontecesse|acontecessem|der|derem) ${INSERCAO_DEMORA}${SUBSTANTIVO_EXISTENCIAL_DEMORA}|(?:vai|vao|ira|irao|for|forem|fosse|fossem) ${INSERCAO_DEMORA}(?:ter|haver|existir|ocorrer|acontecer) ${INSERCAO_DEMORA}${SUBSTANTIVO_EXISTENCIAL_DEMORA}|${SUBSTANTIVO_EXISTENCIAL_DEMORA} ${INSERCAO_DEMORA}(?:houver|houverem|houvesse|houvessem|tiver|tiverem|tivesse|tivessem|tenha|tenham|haja|hajam|exista|existam|ocorra|ocorram|aconteca|acontecam|existir|existirem|ocorrer|ocorrerem|acontecer|acontecerem|existisse|existissem|ocorresse|ocorressem|acontecesse|acontecessem|der|derem))`;
// Forma nominal da mesma hipótese, tirada como a condicional:
// "havendo demora eu cancelo/me avisa", "em/no caso de demora (na
// entrega) eu cancelo/me avisa" (atraso idem, quantificador idem;
// escape separado segue). "tá/está/estão havendo demora?" é
// existencial positivo, não hipótese — o lookbehind barra tirar
// esse "havendo".
const HIPOTESE_NOMINAL_DEMORA = String.raw`(?:(?<!\b(?:ta|esta|estao|tava|estava|estavam|tavam|estar|anda|andam|vem|segue|seguem|continua|continuam) (?:(?:mesmo|ai|so|ainda|ja|logo|realmente) )?)(?:nao )?havendo|(?:em|no) caso de(?: (?:nao )?(?:haver|ter))?) ${INSERCAO_DEMORA}${SUBSTANTIVO_EXISTENCIAL_DEMORA}`;
// Pergunta indireta com "se": prefixo de saber ("queria saber",
// "dá pra saber", "tem como saber", "sabe", "pode/consegue me
// confirmar/responder/dizer…") ou verbo de informar com auxiliar de
// estado/futuro ("me confirma/responde/diz se vai/tá demorar/
// atrasar"). Subjuntivo de hipótese não entra ("me avisa/fala se
// demorar/atrasar" segue condicional, tirado abaixo). Inserções no
// mesmo slot: "só" entre querer e saber ("queria só saber se vai
// demorar"), confirmar/responder sem "me" depois de dá pra/tem como
// ("dá pra confirmar/responder se vai demorar?", paralelo a "dá pra
// saber"/"pode confirmar"), "aí/só" entre o verbo de informar e o
// "se" ("me diz aí se vai demorar", "me confirma aí se vai
// atrasar"), "ainda" e "aí" do sujeito antes do auxiliar ("queria
// saber se ainda vai demorar/se esse pedido ainda vai demorar/se
// esse pedido aí vai demorar") e auxiliar plural ("queria saber se
// vocês estão demorando", paralelo ao singular tá/está).
const PREFIXO_QUERER_SABER_DEMORA = String.raw`(?:(?:queria|quero|quer|preciso)(?: so)?|gostaria(?: so)? de(?: so)?) (?:saber|ver|olhar|checar|entender|confirmar)`;
const PREFIXO_DA_PRA_DEMORA = String.raw`(?:da pra|da para|tem como|tem jeito de) (?:saber|ver|olhar|checar|confirmar|responder|me (?:dizer|falar|contar|informar|avisar|confirmar|responder))`;
// Paradigma do mesmo auxiliar na indireta: fosse/fossem junto de
// for/forem ("queria saber se fosse/forem mesmo demorar", "se não
// forem demorar" responde; a negada é tirada no mesmo slot), "não"
// antes/depois do sujeito e inserção mesmo/aí/só/realmente entre
// auxiliar e infinitivo — sem isso a condicional tirada abaixo
// comeria a indireta positiva nova. Mesmo slot, uniforme nos três
// ramos da condicional e na cauda da indireta (positiva e negada):
// "for/forem/fosse/fossem pra + infinitivo" ("se for pra demorar eu
// cancelo", "queria saber se for pra demorar"), "começar a" com ou
// sem vai/vão/irá/irão na frente e inserção entre começar e o "a"
// ("quando começar a demorar me avisa", "se começar mesmo a demorar
// eu cancelo", "se vai começar a demorar eu cancelo", "queria saber
// se começar a demorar"), paradigma estivesse/estivessem junto de
// estiver/estiverem ("se estivesse demorando eu cancelava",
// "queria saber se estivesse demorando") e inserção entre sujeito e
// "não" ("se vocês mesmo/ainda/já/realmente não forem demorar eu
// espero", "queria saber se vocês mesmo não forem demorar").
// Composições dos mesmos auxiliares no mesmo slot: inserção entre
// "for" e o "pra" ("se for mesmo/realmente/aí/só pra demorar eu
// cancelo"), "for começar a" ("se for mesmo começar a demorar eu
// cancelo", como o "vai começar a"), "estiver/tiver pra +
// infinitivo" ("se estiver/tiver pra demorar eu cancelo", "se meu
// pedido estiver pra demorar") e "for estar + gerúndio" ("se for
// estar demorando eu cancelo") — indireta positiva e escape seguem
// respondendo com as mesmas formas ("queria saber/me diz se for
// mesmo pra/começar a/estiver pra/for estar demorando").
const AUX_INDIRETA_DEMORA = String.raw`(?:for|forem|fosse|fossem|vai|vao|ira|irao|tiver|tiverem|estiver|estiverem|estivesse|estivessem|esteve|estiveram|ta|esta|estao|tava|estava|estavam|tavam)`;
const FOR_DEMORA = String.raw`(?:for|forem|fosse|fossem)`;
const ESTIVER_TIVER_DEMORA = String.raw`(?:estiver|estiverem|estivesse|estivessem|tiver|tiverem|tivesse|tivessem)`;
const COMECAR_A_DEMORA = String.raw`(?:(?:vai|vao|ira|irao) ${INSERCAO_DEMORA})?(?:comecar|comecarem|comece|comecem|comeca|comecam|comecou|comecaram|comecava|comecavam|comecasse|comecassem|comecara|comecarao|comecaria|comecariam) ${INSERCAO_DEMORA}a`;
const COMECAR_A_SUBJUNTIVO_DEMORA = String.raw`(?:comecar|comecarem|comece|comecem|comeca|comecam|comecou|comecaram|comecava|comecavam|comecasse|comecassem|comecara|comecarao|comecaria|comecariam) ${INSERCAO_DEMORA}a`;
// Aspectual vizinho "voltar a" no mesmo desenho do "começar a":
// condicional/indireta negada silenciam ("se/caso voltar a demorar/
// atrasar eu cancelo/me avisa", "não queria saber se voltar a
// demorar", "se vai voltar a demorar eu cancelo"); instrução
// positiva "me avisa se voltar/começar a demorar/atrasar" e indireta
// positiva respondem (ramo positivo abaixo; negada tirada no mesmo
// slot: "não me avisa se voltar/começar a demorar" não responde).
const VOLTAR_A_DEMORA = String.raw`(?:(?:vai|vao|ira|irao) ${INSERCAO_DEMORA})?(?:voltar|voltarem|voltem|volte|volta|voltam|voltou|voltaram|voltava|voltavam|voltasse|voltassem|voltara|voltarao|voltaria|voltariam) ${INSERCAO_DEMORA}a`;
const VOLTAR_A_SUBJUNTIVO_DEMORA = String.raw`(?:voltar|voltarem|voltem|volte|volta|voltam|voltou|voltaram|voltava|voltavam|voltasse|voltassem|voltara|voltarao|voltaria|voltariam) ${INSERCAO_DEMORA}a`;
// Composição dos mesmos slots: "for pra estar + gerúndio" ("se for
// pra estar demorando eu cancelo", "me avisa se for pra estar
// demorando" não respondem; indireta positiva e escape seguem) e
// "vai/vão pra + infinitivo" ("se vai/vão pra demorar eu cancelo",
// "caso/quando vai pra demorar me avisa", indireta negada idem não
// respondem; "queria saber/me avisa se vai pra demorar" seguem
// pergunta — o "vai pra" entra só na construção geral, não na de
// hipótese do ramo "me avisa/fala se").
// Auxiliar vizinho "ficar" no mesmo slot do "estar": "for pra
// ficar / vai ficar / for ficar demorando" na condicional tirada e
// na indireta negada, todos os ramos (indireta positiva e "me
// avisa se vai ficar demorando" seguem pergunta). "Ficar" sozinho
// no subjuntivo e auxiliar vizinho "continuar" (permanecer idem)
// em todas as composições no mesmo slot: "se ficar/fique/ficarem
// demorando/atrasado eu cancelo", "se continuar / vai continuar /
// for (pra) continuar demorando eu cancelo", "me avisa se ficar/
// continuar pra demorar", indireta negada idem não respondem;
// indireta positiva com gerúndio/atrasado e escape seguem ("me
// avisa/queria saber se ficar/continuar/vai continuar demorando").
// Sinônimo vizinho "seguir" (= continuar) no mesmo slot, todas as
// composições: "se seguir/siga/seguirem demorando/atrasando eu
// cancelo", "se vai/for/for pra seguir demorando", "se vai seguir
// atrasado", "me avisa se seguir pra demorar", "não me avisa se vai
// seguir demorando", "se não seguir demorando eu espero", "se meu
// pedido/as pizzas seguirem demorando", "quando seguir demorando
// me avisa", indireta negada idem não respondem; positiva "me
// avisa/queria saber se seguir demorando" e escape seguem.
// Presente do indicativo dos mesmos auxiliares no mesmo slot (forma
// falada da condicional, paralela a "se tá demorando eu cancelo"):
// "se segue/seguem/continua/continuam/fica/ficam/permanece/
// permanecem demorando/atrasando/atrasado eu cancelo", "se meu
// pedido segue/as pizzas seguem demorando", "caso/quando segue/
// continua demorando me avisa", "não queria saber se segue/
// continua demorando", "não me avisa se segue demorando", "se não
// segue demorando eu espero" não respondem; positiva "queria
// saber/me avisa se segue/continua/fica demorando", "me avisa se
// segue atrasado" e escape seguem respondendo (reclamação solta
// "meu pedido segue demorando" idem, sem condicional).
// Passado dos mesmos auxiliares/aspectuais no mesmo slot (futuro/
// condicional escritos idem, barato junto): "se começou/voltou/
// continuou a demorar/atrasar eu cancelo", "se seguiu/continuou/
// ficou/permaneceu demorando/atrasado eu cancelo", caso/quando/
// negada/"não me avisa"/"se não começou" e "começou a ficar
// atrasado" idem não respondem; positiva "me avisa/queria saber/
// me fala se começou a demorar / seguiu demorando", reclamação
// solta e escape seguem respondendo. Imperfeito e subjuntivo
// imperfeito dos mesmos auxiliares/aspectuais no mesmo slot: "se
// começava/voltava/continuava a demorar", "se seguia/continuava/
// ficava/permanecia demorando/atrasado", "se começasse/voltasse/
// continuasse/seguisse a demorar", "se permanecesse demorando/
// atrasado" e "começava/começasse a ficar atrasado" (caso/quando/
// negada/"não me avisa"/"se não seguia" idem) não respondem;
// positiva/reclamação solta/escape seguem. Perfeito de estar idem:
// "se esteve/estiveram demorando/atrasado eu cancelo" não responde;
// "queria saber/me avisa se esteve demorando" segue pergunta.
const AUX_FICAR_CONTINUAR_DEMORA = String.raw`(?:ficar|ficarem|fique|fiquem|ficasse|ficassem|fica|ficam|ficou|ficaram|ficava|ficavam|ficara|ficarao|ficaria|ficariam|continuar|continuarem|continue|continuem|continuasse|continuassem|continua|continuam|continuou|continuaram|continuava|continuavam|continuara|continuarao|continuaria|continuariam|permanecer|permanecerem|permaneca|permanecam|permanece|permanecem|permaneceu|permaneceram|permanecia|permaneciam|permanecesse|permanecessem|permanecera|permanecerao|permaneceria|permaneceriam|seguir|seguirem|sigam|siga|seguisse|seguissem|segue|seguem|seguiu|seguiram|seguia|seguiam|seguira|seguirao|seguiria|seguiriam)`;
const AUX_BASE_FICAR_CONTINUAR_DEMORA = String.raw`(?:ficar|continuar|permanecer|seguir)`;
// "Continuar a + infinitivo" no mesmo desenho do começar/voltar a,
// vizinhos seguir/permanecer/ficar a idem, paradigma e presente
// incluídos: "se continuar/seguir/permanecer/ficar a demorar/
// atrasar eu cancelo", "caso continuar a demorar me avisa", "não
// queria saber se continuar a demorar", "não me avisa se continuar
// a demorar", "se vai/for/for pra continuar a demorar eu cancelo",
// "se meu pedido continuar a demorar", "se continua a demorar eu
// cancelo" não respondem; instrução positiva "me avisa/me fala/
// queria saber se continuar a demorar" e escape seguem. Composição
// com "ficar atrasado" no verbo da cauda idem: "se começar/voltar/
// continuar a ficar atrasado eu cancelo", "caso comece a ficar
// atrasado me avisa", "não queria saber se começar a ficar
// atrasado" não respondem; "me avisa/queria saber se começar/
// voltar/continuar a ficar atrasado" respondem.
const AUX_A_BASE_DEMORA = String.raw`(?:continuar|seguir|permanecer|ficar) ${INSERCAO_DEMORA}a`;
const AUX_A_SUBJUNTIVO_DEMORA = String.raw`(?:continuar|continuarem|continue|continuem|continua|continuam|continuou|continuaram|continuava|continuavam|continuasse|continuassem|continuara|continuarao|continuaria|continuariam|seguir|seguirem|siga|sigam|segue|seguem|seguiu|seguiram|seguia|seguiam|seguisse|seguissem|seguira|seguirao|seguiria|seguiriam|permanecer|permanecerem|permaneca|permanecam|permanece|permanecem|permaneceu|permaneceram|permanecia|permaneciam|permanecesse|permanecessem|permanecera|permanecerao|permaneceria|permaneceriam|ficar|ficarem|fique|fiquem|fica|ficam|ficou|ficaram|ficava|ficavam|ficasse|ficassem|ficara|ficarao|ficaria|ficariam) ${INSERCAO_DEMORA}a`;
const AUX_A_DEMORA = String.raw`(?:(?:vai|vao|ira|irao) ${INSERCAO_DEMORA})?${AUX_A_SUBJUNTIVO_DEMORA}`;
const PRA_DEMORA = String.raw`(?:pra|para)(?: ${INSERCAO_DEMORA}(?:(?:comecar|comecarem|comece|comecem) ${INSERCAO_DEMORA}a|(?:voltar|voltarem|voltem|volte) ${INSERCAO_DEMORA}a|${AUX_A_BASE_DEMORA}|estar|${AUX_BASE_FICAR_CONTINUAR_DEMORA}))?`;
const CONSTRUCAO_AUX_DEMORA = String.raw`(?:(?:${FOR_DEMORA}|${ESTIVER_TIVER_DEMORA}) ${INSERCAO_DEMORA}${PRA_DEMORA}|(?:vai|vao|ira|irao) ${INSERCAO_DEMORA}${PRA_DEMORA}|${FOR_DEMORA} ${INSERCAO_DEMORA}${COMECAR_A_SUBJUNTIVO_DEMORA}|${FOR_DEMORA} ${INSERCAO_DEMORA}${VOLTAR_A_SUBJUNTIVO_DEMORA}|${FOR_DEMORA} ${INSERCAO_DEMORA}${AUX_A_SUBJUNTIVO_DEMORA}|${FOR_DEMORA} ${INSERCAO_DEMORA}(?:estar|${AUX_BASE_FICAR_CONTINUAR_DEMORA})|${AUX_A_DEMORA}|(?:vai|vao|ira|irao) ${INSERCAO_DEMORA}(?:estar|${AUX_BASE_FICAR_CONTINUAR_DEMORA})|${AUX_FICAR_CONTINUAR_DEMORA}(?: ${INSERCAO_DEMORA}(?:pra|para))?|${COMECAR_A_DEMORA}|${VOLTAR_A_DEMORA}|${AUX_INDIRETA_DEMORA})`;
// Ramo "me avisa/fala se": só hipótese (subjuntivo), como antes —
// "me avisa se vai demorar" segue indireta positiva; entram for pra
// (com inserção), for começar a, estiver/tiver pra, for estar/
// ficar, começar a (sem vai) e estiver/tiver no mesmo slot.
const CONSTRUCAO_AUX_HIPOTESE_DEMORA = String.raw`(?:(?:${FOR_DEMORA}|${ESTIVER_TIVER_DEMORA}) ${INSERCAO_DEMORA}${PRA_DEMORA}|${FOR_DEMORA} ${INSERCAO_DEMORA}${COMECAR_A_SUBJUNTIVO_DEMORA}|${FOR_DEMORA} ${INSERCAO_DEMORA}${VOLTAR_A_SUBJUNTIVO_DEMORA}|${FOR_DEMORA} ${INSERCAO_DEMORA}${AUX_A_SUBJUNTIVO_DEMORA}|${FOR_DEMORA} ${INSERCAO_DEMORA}(?:estar|${AUX_BASE_FICAR_CONTINUAR_DEMORA})|${AUX_FICAR_CONTINUAR_DEMORA}(?: ${INSERCAO_DEMORA}(?:pra|para))?|${COMECAR_A_SUBJUNTIVO_DEMORA}|${VOLTAR_A_SUBJUNTIVO_DEMORA}|${AUX_A_SUBJUNTIVO_DEMORA}|${FOR_DEMORA}|${ESTIVER_TIVER_DEMORA})`;
const VERBO_INDIRETA_DEMORA = String.raw`(?:demorarem|demorassem|demorar|demorem|demore|demorando|demorasse|atrasarem|atrasassem|atrasar|atrasem|atrase|atrasando|atrasasse|(?:ficar|ficarem) ${INSERCAO_DEMORA}(?:atrasados?|atrasadas?)|atrasados?|atrasadas?)`;
// Núcleo da cauda: auxiliar + verbo ou hipótese existencial
// (houver/tiver + demora/atraso), o mesmo nos três ramos da
// condicional e na indireta — só muda o auxiliar permitido
// (hipótese no ramo "me avisa/fala se").
const NUCLEO_CAUDA_DEMORA = String.raw`(?:(?:${CONSTRUCAO_AUX_DEMORA} )?${INSERCAO_DEMORA}${VERBO_INDIRETA_DEMORA}|${HIPOTESE_EXISTENCIAL_DEMORA})`;
const NUCLEO_CAUDA_HIPOTESE_DEMORA = String.raw`(?:(?:${CONSTRUCAO_AUX_HIPOTESE_DEMORA} )?${INSERCAO_DEMORA}${VERBO_INDIRETA_DEMORA}|${HIPOTESE_EXISTENCIAL_DEMORA})`;
// "Me diz se" com auxiliar/existencial é indireta positiva ("me diz
// se houver atraso/for mesmo pra/estiver pra demorar"); subjuntivo
// pelado segue condicional ("me diz se demorar" não responde), e
// "me avisa/fala se" com as mesmas formas segue hipótese tirada
// abaixo — por isso o "diz" sai do ramo dos outros verbos de
// informar, que só contam com auxiliar de estado/futuro.
const NUCLEO_CAUDA_COM_AUX_DEMORA = String.raw`(?:${CONSTRUCAO_AUX_DEMORA} ${INSERCAO_DEMORA}${VERBO_INDIRETA_DEMORA}|${HIPOTESE_EXISTENCIAL_DEMORA})`;
const CAUDA_INDIRETA_DEMORA = String.raw`se (?:nao )?${INSERCAO_DEMORA}(?:${SUJEITO_DEMORA} ${INSERCAO_DEMORA})?(?:nao )?${INSERCAO_DEMORA}${NUCLEO_CAUDA_DEMORA}`;
const INDIRETA_SE_DEMORA = String.raw`(?:(?:${PREFIXO_QUERER_SABER_DEMORA}|sabe|sabem|sei|(?:consegue|conseguiria|pode|poderia) (?:ver|olhar|checar|saber|confirmar|responder|me (?:dizer|falar|contar|informar|avisar|confirmar|responder))|${PREFIXO_DA_PRA_DEMORA})\b[^,;?]*\b${CAUDA_INDIRETA_DEMORA}|(?:me (?:conta|fala|informa|avisa|confirma|responde)|(?:conta|fala|informa|avisa|confirma|responde) pra mim)(?: ai| so)? se (?:nao )?${INSERCAO_DEMORA}(?:${SUJEITO_DEMORA} ${INSERCAO_DEMORA})?(?:nao )?${INSERCAO_DEMORA}(?:(?:(?:vai|vao|ira|irao) (?:${INSERCAO_DEMORA}(?:(?:comecar|comecarem) ${INSERCAO_DEMORA}a|(?:voltar|voltarem) ${INSERCAO_DEMORA}a|${AUX_A_BASE_DEMORA}|estar|${AUX_BASE_FICAR_CONTINUAR_DEMORA}|(?:pra|para)(?: ${INSERCAO_DEMORA}(?:(?:comecar|comecarem) ${INSERCAO_DEMORA}a|(?:voltar|voltarem) ${INSERCAO_DEMORA}a|${AUX_A_BASE_DEMORA}|estar|${AUX_BASE_FICAR_CONTINUAR_DEMORA}))?) )?|(?:ta|esta|estao|tava|estava|estavam|tavam) (?:${INSERCAO_DEMORA}(?:comecar|comecarem) ${INSERCAO_DEMORA}a )?)${INSERCAO_DEMORA}(?:demorar|demorando|atrasar|atrasando|(?:ficar|ficarem) ${INSERCAO_DEMORA}(?:atrasados?|atrasadas?)|atrasados?|atrasadas?)|${AUX_FICAR_CONTINUAR_DEMORA} ${INSERCAO_DEMORA}(?:demorando|atrasando|atrasados?|atrasadas?)|(?:${COMECAR_A_SUBJUNTIVO_DEMORA}|${VOLTAR_A_SUBJUNTIVO_DEMORA}|${AUX_A_SUBJUNTIVO_DEMORA}) ${INSERCAO_DEMORA}(?:demorar|atrasar|(?:ficar|ficarem) ${INSERCAO_DEMORA}(?:atrasados?|atrasadas?)))|(?:me (?:fala|conta|informa|confirma|responde)|(?:avisa|fala|conta|informa|confirma|responde) pra mim)(?: ai| so)? se (?:nao )?${INSERCAO_DEMORA}(?:${SUJEITO_DEMORA} ${INSERCAO_DEMORA})?(?:nao )?${INSERCAO_DEMORA}${HIPOTESE_EXISTENCIAL_DEMORA}|(?:me diz|diz pra mim)(?: ai| so)? se (?:nao )?${INSERCAO_DEMORA}(?:${SUJEITO_DEMORA} ${INSERCAO_DEMORA})?(?:nao )?${INSERCAO_DEMORA}${NUCLEO_CAUDA_COM_AUX_DEMORA}|(?:me (?:fala|conta|informa|confirma|responde|diz)|(?:avisa|fala|conta|informa|confirma|responde|diz) pra mim)(?: ai| so)? se (?:nao )?${INSERCAO_DEMORA}(?:${SUJEITO_DEMORA} ${INSERCAO_DEMORA})?(?:nao )?${INSERCAO_DEMORA}(?:demorasse|atrasasse|estivesse ${INSERCAO_DEMORA}(?:demorando|atrasando|atrasados?|atrasadas?))|(?:me (?:avisa|fala|conta|informa|confirma|responde)|(?:avisa|fala|conta|informa|confirma|responde) pra mim)(?: ai| so)? se ${INSERCAO_DEMORA}(?:${SUJEITO_DEMORA} ${INSERCAO_DEMORA})?${INSERCAO_DEMORA}(?:estiver|estiverem|esteve|estiveram|tiver|tiverem) ${INSERCAO_DEMORA}(?:(?:muito|demais|bastante) )?(?:demorando|atrasando|atrasados?|atrasadas?)(?: (?:muito|demais|bastante|ainda|mesmo|realmente))?)`;
// "Me fala/conta/diz/confirma se demorasse/atrasasse/estivesse
// demorando" (e "avisa/diz pra mim se demorasse") é indireta
// positiva como "queria saber se demorasse": responde; instrução
// "me avisa se demorasse/estivesse demorando" segue hipótese tirada
// abaixo e a negada ("não me fala se demorasse") é tirada no mesmo
// slot.
// "Me fala/conta/confirma/responde se tiver/houver/haja demora/
// atraso" (e "avisa/fala/conta pra mim se…", sujeito/inserção/
// qualquer idem) é indireta positiva como "me diz/queria saber
// se…": responde; instrução "me avisa se tiver/haja demora"
// segue hipótese tirada abaixo e a negada ("não me fala se tiver
// demora") é tirada na indireta negada no mesmo slot.
// "Me avisa/fala se estiver (mesmo/realmente) demorando (muito)" é
// indireta positiva do estado atual, não hipótese: responde (o
// ramo acima, gerúndio/atrasado fechado; "tiver" falado = estiver
// no mesmo slot: "me avisa/fala se tiver (mesmo) demorando/
// atrasando/atrasado", "meu pedido tiver demorando"; "me avisa se
// estiver/tiver pra demorar" e "me avisa se demorar" seguem
// hipótese tirada abaixo, "se estiver/tiver demorando me avisa"
// idem). Pedido negado da mesma forma é tirado na indireta negada
// abaixo ("não me avisa se estiver/tiver demorando/vai demorar"
// não responde; escape segue).
// Indireta negada não é pergunta ("nem/não queria saber se vai
// demorar", "nem dá pra saber se vai atrasar", "não sei se vai
// demorar"): tira a construção e julga o resto (escape separado
// segue pergunta). Mesmo slot da indireta positiva, auxiliar plural
// incluído: "nem queria saber se vocês estão demorando" e "não
// quero saber se estão demorando" não respondem (controle positivo
// "queria saber se vocês estão demorando" segue pergunta); "só"
// inserido e dá pra confirmar/responder negados idem ("nem queria
// só saber se vai demorar", "não dá pra confirmar se vai demorar").
const INDIRETA_NEGADA_DEMORA = String.raw`(?:\b(?:nao|nem|nunca|jamais) (?:${PREFIXO_QUERER_SABER_DEMORA}|${PREFIXO_DA_PRA_DEMORA}|sei|sabe|sabem)\b[^,;?]*\b${CAUDA_INDIRETA_DEMORA}\b|\b(?:nao|nem) (?:me (?:avisa|fala|conta|informa|confirma|responde|diz)|(?:avisa|fala|conta|informa|confirma|responde|diz) pra mim)(?: ai| so)? se ${INSERCAO_DEMORA}(?:${SUJEITO_DEMORA} ${INSERCAO_DEMORA})?${INSERCAO_DEMORA}(?:demorasse|atrasasse|(?:(?:(?:vai|vao|ira|irao)(?: ${INSERCAO_DEMORA}(?:(?:comecar|comecarem) ${INSERCAO_DEMORA}a|(?:voltar|voltarem) ${INSERCAO_DEMORA}a|${AUX_A_BASE_DEMORA}|estar|${AUX_BASE_FICAR_CONTINUAR_DEMORA}|(?:pra|para)(?: ${INSERCAO_DEMORA}(?:(?:comecar|comecarem) ${INSERCAO_DEMORA}a|(?:voltar|voltarem) ${INSERCAO_DEMORA}a|${AUX_A_BASE_DEMORA}|estar|${AUX_BASE_FICAR_CONTINUAR_DEMORA}))?))?|(?:ta|esta|estao|tava|estava|estavam|tavam)|(?:estiver|estiverem|esteve|estiveram|estivesse|estivessem|tiver|tiverem)|${AUX_FICAR_CONTINUAR_DEMORA}(?: ${INSERCAO_DEMORA}(?:pra|para))?) ${INSERCAO_DEMORA}(?:(?:muito|demais|bastante) )?(?:demorar|demorando|demorasse|demorassem|atrasar|atrasando|atrasasse|atrasassem|(?:ficar|ficarem) ${INSERCAO_DEMORA}(?:atrasados?|atrasadas?)|atrasados?|atrasadas?)(?: (?:muito|demais|bastante))?|(?:${COMECAR_A_SUBJUNTIVO_DEMORA}|${VOLTAR_A_SUBJUNTIVO_DEMORA}|${AUX_A_SUBJUNTIVO_DEMORA}) ${INSERCAO_DEMORA}(?:demorar|atrasar|(?:ficar|ficarem) ${INSERCAO_DEMORA}(?:atrasados?|atrasadas?))))\b|\b(?:nao|nem) (?:me (?:avisa|fala|conta|informa|confirma|responde|diz)|(?:avisa|fala|conta|informa|confirma|responde|diz) pra mim)(?: ai| so)? se ${INSERCAO_DEMORA}(?:${SUJEITO_DEMORA} ${INSERCAO_DEMORA})?${INSERCAO_DEMORA}${HIPOTESE_EXISTENCIAL_DEMORA}\b)`;

const PADROES_PERGUNTA_DEMORA: readonly RegExp[] = [
  // vai demorar / tá demorando / demora muito / demorou demais;
  // idem atrasar ("vai atrasar?", "tá atrasando", "atrasou muito") —
  // negação/condicional/instrução de atrasar são tiradas abaixo, como
  // as de demorar ("não vai atrasar", "se atrasar eu cancelo", "sem
  // atrasar" não respondem)
  /\bdemor(a|ando|ado|ada|ar|ou|am)\b/,
  /\batras(a|am|ando|ar|ou|aram)\b/,
  // "houve/teve atraso?" (paralelo a "houve demora?"); plural do
  // substantivo/quantificador no mesmo slot ("houve atrasos?",
  // "teve atrasos na entrega?", "houve muitas demoras?") e plural/
  // futuro/gerúndio do verbo existencial idem ("houveram/tiveram
  // atrasos?", "está/estão havendo atraso(s)?", "vai haver/haverá/
  // havia atraso?"); negado e ordem invertida são tirados abaixo
  // ("não houve/houveram atraso(s)", "demora(s) não houve/tiveram",
  // "não está havendo atraso" não respondem)
  new RegExp(String.raw`\b${EXISTENCIAL_DEMORA}\b`),
  // Pergunta indireta com "se" é pergunta por si ("queria saber/me
  // diz se houver atraso/for mesmo pra/estiver pra demorar") — sem
  // isto a forma com "atraso" não casava nenhum padrão final, só a
  // com "demora" (pelo genérico). Indireta negada e condicional já
  // foram tiradas antes e o resto é julgado sozinho.
  new RegExp(String.raw`\b${INDIRETA_SE_DEMORA}\b`),
  // "ainda" também entre "quanto tempo" e pra/até: "quanto tempo ainda
  // pra chegar/sair/ficar pronta/minha pizza ficar pronta?", "quanto
  // tempo ainda até chegar?" (paralelo a "quantos minutos ainda pra…").
  // Sujeito entre "até" e o verbo e vírgula depois de "ainda" idem:
  // "quanto tempo ainda até vocês entregarem/o motoboy chegar/minha
  // pizza ficar pronta/ela chegar?", "quanto tempo ainda, pra chegar?".
  // Demonstrativo/nome de pedido e infinitivo pessoal plural idem:
  // "até esse pedido sair/meu lanche ficar pronto/eles saírem pra
  // entrega/eles chegarem aqui/as pizzas ficarem prontas?"
  // (verbo fechado: "até vocês fecharem/a loja fechar" não casa).
  // "aí" inserido entre sujeito e verbo e passiva no mesmo slot:
  // "quanto tempo ainda até esse pedido aí sair/meu pedido ser
  // entregue/a pizza ser entregue/as pizzas serem entregues?".
  new RegExp(
    String.raw`\bquanto tempo,? (?:(?:mais )?(?:ainda )?(?:vai )?(?:falta|faltar|demora|demorar|leva|levar)|(?:ainda,? )?(?:pra|para|ate(?: que)? (?:${SUJEITO_DEMORA} ${INSERCAO_DEMORA})?${VERBO_ATE_DEMORA}))\b`,
  ),
  // "quanto tempo mais?" / "mais quanto tempo?" / "quantos minutos mais?"
  // (elipse do verbo; a guarda da loja barra "quanto tempo mais pra fechar?")
  /\b(?:mais (?:quanto tempo|quantos minutos)|(?:quanto tempo|quantos minutos) mais)\b/,
  /\bquanto mais (?:tempo )?(?:vai )?(?:levar|demorar|falta|faltar)\b/,
  // "quanto falta?" / "quanto falta pra chegar?" (a guarda da loja abaixo
  // barra "quanto falta pra fechar/fecharem?")
  /\bquanto falta\b/,
  /\bfalta(m)? (muito|muitos|pouco|poucos|quanto)\b/,
  // "faltam quantos minutos?" / "falta quantos minutos?"
  /\bfalta(m)? quantos minutos\b/,
  /\bainda falta(m)?\b/,
  // que horas sai / que hora chega / que horas (vai) fica(r)/estar pronta
  // — auxiliar inserido não pode cair fora: "quando vai ficar pronta?",
  // "que horas vai estar pronta?", "vai ficar pronta quando?"
  // "mesmo" inserido e auxiliar plural idem: "que horas mesmo
  // chega?", "quando mesmo sai meu pedido?", "sai mesmo quando?",
  // "chega mesmo que horas?", "quando vão/irão sair pra entrega?"
  // Ordem "mesmo é que" (paralela a "é que mesmo") e "mesmo" entre
  // auxiliar e infinitivo no mesmo slot: "quando mesmo é que sai
  // meu pedido?", "que horas mesmo é que chega?", "quando vão mesmo
  // sair pra entrega?", "quando vai mesmo levar meu pedido?"
  // (levar ligado a pra fechar/abrir não casa).
  /\bque horas? (?:que |mesmo e que |mesmo )?(sai|chega|(?:vai |deve )?(?:ficar|fica|ficara|estar|esta|estara) pront(?:[oa]|inh[oa])|(?:vai|vao|ira|irao) (?:mesmo )?(?:sair|chegar|vir|entregar|levar(?!\s+(?:pra|para)\s+(?:fechar|abrir)\b))|entrega|vem)\b/,
  /\b(sai|chega|(?:vai |deve )?(?:ficar|fica|ficara|estar|esta|estara) pront(?:[oa]|inh[oa])|vem|entrega|(?:vai|vao|ira|irao) (?:mesmo )?(?:sair|chegar|vir|entregar|levar(?!\s+(?:pra|para)\s+(?:fechar|abrir)\b)))(?: mesmo)? que horas?\b/,
  // quando sai / quando chega / quando vai sair / quando vai ficar pronta
  /\bquando (?:mesmo e que |mesmo )?(sai|chega|(?:vai |deve )?(?:ficar|fica|ficara|estar|esta|estara) pront(?:[oa]|inh[oa])|(?:vai|vao|ira|irao) (?:mesmo )?(?:sair|chegar|vir|entregar|levar(?!\s+(?:pra|para)\s+(?:fechar|abrir)\b))|entrega|vem)\b/,
  /\bquando que (?:mesmo )?(sai|chega|(?:vai |deve )?(?:ficar|fica|ficara|estar|esta|estara) pront(?:[oa]|inh[oa])|(?:vai|vao|ira|irao) (?:mesmo )?(?:sair|chegar|vir|entregar|levar(?!\s+(?:pra|para)\s+(?:fechar|abrir)\b))|entrega|vem)\b/,
  // sujeito "vocês" + verbo no plural, nas duas ordens: "quando/que
  // horas vocês entregam/mandam (meu pedido)?", "vocês entregam
  // quando?", "vocês mandam meu pedido que horas?", "quando vcs vão
  // entregar?"; elipse do sujeito idem ("quando entregam?", "mandam
  // que horas?"), paralelo ao singular "quando entrega/vem". Elipse
  // com "vão + infinitivo" e "é que" inserido idem: "quando vão
  // entregar/mandar meu pedido?", "que horas vão mandar?", "quando é
  // que vocês entregam/entregam?", "que horas é que vocês mandam?".
  // Complemento antes do objeto idem: "vocês entregam pra mim meu
  // pedido quando?". "mesmo" inserido e futuro "irão" idem, nas duas
  // ordens: "quando mesmo vocês entregam/vão entregar?", "que horas
  // mesmo vocês mandam?", "vocês entregam mesmo quando?", "quando
  // irão entregar?", "vocês irão entregar quando?" (verbo fechado:
  // "quando mesmo vocês fecham?", "quando irão fechar?" não casam).
  // "mesmo" uma posição adiante, entre auxiliar e infinitivo, ordem
  // "mesmo é que" e levar/levam no verbo fechado, no mesmo slot:
  // "quando vocês vão mesmo entregar?", "vocês vão mesmo entregar
  // quando?", "quando irão mesmo mandar?", "quando mesmo é que
  // vocês entregam?", "quando vocês levam meu pedido?", "quando vão
  // levar meu pedido?", "quando mesmo vocês levam?" (levar/levam
  // ligado a pra fechar/abrir não casa: "quanto tempo vocês levam
  // pra fechar?" segue fora).
  new RegExp(
    String.raw`\b(?:quando|que horas?)(?: mesmo e que| e que| que)? (?:mesmo )?(?:(?:voces|vcs) )?(?:mesmo )?(?:entregam|mandam|trazem|enviam|levam(?!\s+(?:pra|para)\s+(?:fechar|abrir)\b)|(?:vao|irao) (?:mesmo )?(?:entregar|mandar|trazer|enviar|levar(?!\s+(?:pra|para)\s+(?:fechar|abrir)\b)))\b`,
  ),
  new RegExp(
    String.raw`\b(?:(?:voces|vcs) )?(?:mesmo )?(?:entregam|mandam|trazem|enviam|levam(?!\s+(?:pra|para)\s+(?:fechar|abrir)\b)|(?:vao|irao) (?:mesmo )?(?:entregar|mandar|trazer|enviar|levar(?!\s+(?:pra|para)\s+(?:fechar|abrir)\b)))(?: mesmo)?(?: (?:(?:${SUJEITO_DEMORA})(?: (?:na loja|na pizzaria|aqui|ai|pra mim|pra gente|pra nos))?|(?:na loja|na pizzaria|aqui|ai|pra mim|pra gente|pra nos)(?: (?:${SUJEITO_DEMORA}))?))?(?: mesmo)? (?:quando|que horas?)\b`,
  ),
  // interrogativo + sujeito + verbo, em qualquer ordem:
  // "quando meu pedido vai ficar pronto?", "minha pizza vai ficar pronta
  // quando?", "o motoboy chega quando?"
  /\bquando\b.*\b(pedido|pizza|entrega|motoboy|entregador)\b.*\b(chega|chegar|sai|sair|(?:vai |deve )?(?:ficar|fica|estar|esta) pront(?:[oa]|inh[oa])|entrega|vem)\b/,
  /\b(pedido|pizza|entrega|motoboy|entregador)\b.*\b(chega|chegar|sai|sair|(?:vai |deve )?(?:ficar|fica|estar|esta) pront(?:[oa]|inh[oa])|entrega|vem)\b.*\bquando\b/,
  /\b(chega|sai|vem|entrega|(?:vai|vao|ira|irao) (?:mesmo )?(?:chegar|sair|vir|entregar|levar(?!\s+(?:pra|para)\s+(?:fechar|abrir)\b))|(?:vai |deve )?(?:ficar|fica|estar|esta) pront(?:[oa]|inh[oa]))(?: mesmo)?\s+quando\b/,
  // interrogativo e "pronta" na mesma oração, com o que houver no meio:
  // "quando que vai ficar pronta?", "vai ficar pronta em quanto tempo?"
  /\b(quando|que horas?)\b[^,;?]*\b(?:vai |deve )?(?:ficar|fica|ficara|estar|esta|estara) pront(?:[oa]|inh[oa])\b/,
  /\b(?:vai |deve )?(?:ficar|fica|ficara|estar|esta|estara) pront(?:[oa]|inh[oa])\b[^,;?]*\b(quando|que horas?|quanto tempo|quantos minutos)\b/,
  // cadê meu pedido / cadê a pizza / cadê o motoboy / cadê o meu pedido
  // (artigo + possessivo juntos também: slot "(o|a)? (meu|minha)?")
  /\bcade (?:(?:o|a) )?(?:(?:meu|minha) )?(pedido|pizza|entrega|motoboy|entregador)\b/,
  // já saiu? / já chegou? / saiu pra entrega? / já tá pronto?
  // Inversão/elipse do núcleo: sujeito (pedido/pizza/motoboy/entregador)
  // ou complemento (da loja/daí) em qualquer ordem — "saiu meu pedido?",
  // "meu pedido saiu da loja?", "chegou meu pedido?", "a pizza já
  // chegou?", "saiu daí?". Cliente em 1ª pessoa não casa ("já saí de
  // casa", "já cheguei pra retirar": saí/cheguei ≠ saiu/chegou).
  /\bja (saiu|chegou)\b(?!\s+a hora\b)/,
  /\b(saiu|chegou) ja\b/,
  // sujeito com artigo + possessivo juntos: "saiu o meu pedido?",
  // "chegou a minha pizza?" (slot "(o|a)? (meu|minha)?", não um dos dois)
  /\b(saiu|chegou) (?:ja )?(?:(?:o|a) )?(?:(?:meu|minha) )?(pedido|pizza|entrega|motoboy|entregador)\b/,
  /\b(pedido|pizza|entrega|motoboy|entregador) (?:ja )?(saiu|chegou)\b/,
  // complemento de origem/destino: "saiu de lá/da cozinha/da loja?",
  // "chegou na minha casa/no meu endereço/na loja/aqui em casa?"
  /\b(saiu|chegou) (?:ja )?(?:de la|da (?:loja|pizzaria|cozinha|restaurante)|do restaurante|dai|daqui|ai|aqui(?: em casa)?|na (?:minha casa|loja|pizzaria|cozinha)|no meu endereco|em casa)\b/,
  /\bsaiu (ja|pra entrega|para entrega)\b/,
  // advérbio/elipse do futuro, paralelo a "saiu?"/"chegou?"/"vai sair
  // já?": "saiu ainda?", "chegou ou não?", "saiu/chegou ou ainda não?"
  // (combinação das duas formas), "vai sair?", "vai chegar?", "tá pra
  // sair?", "tá pra chegar?" (cliente "tô pra sair de casa" / "vou sair
  // agora" não casa: tô/vou ≠ tá/vai)
  /\b(saiu|chegou) (?:ainda|ou (?:ainda )?nao)\b(?!\s+a hora\b)/,
  /\bvai (sair|chegar)\b/,
  /\b(ta|esta) (?:pra|para) (sair|chegar)\b/,
  // "saiu?" / "chegou?" sozinho / no fim da frase
  /(^|\s)(saiu|chegou)\s*\?\s*$/,
  // alguma previsão do meu pedido? / qual a previsão de entrega?
  /\b(alguma|qual) previsao\b/,
  /\bprevisao\b.*\b(pedido|entrega|chegada|chegar|sair|pront(?:[oa]|inh[oa]))\b/,
  // "previsão de chegada?" (sem "qual/alguma/tem" na frente)
  /\bprevisao de chegada\b/,
  // "que horas meu pedido chega?" (pedido no meio, ordem natural)
  /\bque horas?\b.*\b(pedido|pizza|entrega|motoboy|entregador)\b.*\b(chega|chegar|sai|sair|vem|entrega|(?:vai |deve )?(?:ficar|fica|estar|esta) pront(?:[oa]|inh[oa]))\b/,
  // reclamação de que ainda não chegou/veio/saiu — "saiu" (o verbo do
  // estado saiu_entrega) entra na mesma negação, com sujeito
  // antes/depois: "ainda não saiu", "não saiu ainda meu pedido",
  // "meu pedido não saiu ainda", "a pizza ainda não saiu". A guarda da
  // loja abaixo barra "ainda não saiu ninguém pra abrir a loja".
  /\bainda nao (chegou|veio|saiu)\b(?!\s+a hora\b)/,
  /\bnao (chegou|veio|saiu) ainda\b/,
  /\b(pedido|pizza|entrega|motoboy|entregador)\b.*\bnao (chegou|veio|saiu)\b/,
  /\bnao (chegou|veio|saiu)\b.*\b(pedido|pizza|entrega|motoboy|entregador)\b/,
  // "já tá a caminho?" / "meu pedido tá a caminho?"
  /\b(ta|esta|vem|veio) a caminho\b/,
  /\b(pedido|pizza|motoboy|entregador)\b.*\ba caminho\b/,
  // "tem previsão?" (não "tem previsão de chuva") / "previsão?" sozinho
  /\btem previsao\b(?!\s+(de\s+)?(chuva|tempo)\b)/,
  /^\s*previsao\s*\??\s*$/,
  /\b(ja )?(ta|esta|ficou|ficara|estara) pront(?:[oa]|inh[oa])\b/,
  // pronta elíptica: "minha pizza pronta?", "pronta já?", "já pronta?",
  // "vai ficar pronta logo?"
  /\b(pedido|pizza) (?:ja )?pront(?:[oa]|inh[oa])\b/,
  /\bpront(?:[oa]|inh[oa]) ja\b/,
  /\bja pront(?:[oa]|inh[oa])\b/,
  /^\s*pront(?:[oa]|inh[oa])(?: ja)?\s*\?\s*$/,
  /\b(vai|deve) (ficar|estar) pront(?:[oa]|inh[oa])\b/,
  // tá atrasado / que atraso
  /\batrasad[oa]\b/,
  /\bque atrasos?\b/,
  // tô esperando meu pedido / esperando faz tempo / há 40 minutos
  /\besperando (?:(?:o|a) )?(?:(?:meu|minha) )?(pedido|pizza)\b/,
  /\besperando (faz|ha) (tempo|muito|tempao|\d|uma?\b|meia\b)/,
  // "esperando a 40 minutos" ("a" por "há"); "esperando a uma pizza" não
  /\besperando a (\d|uma hora|meia hora|muito tempo|tempao)/,
  // "faz 1 hora que pedi" / "tem 40 minutos que fiz o pedido"
  /\b(faz|tem) (?:ja )?(\d+h\d{1,2}|\d+\s*(?:min|minutos?|horas?|h)|uma hora|meia hora|muito tempo|tempo|tempao) que (eu )?(pedi|pediu|pedimos|fiz(?:emos)? (o )?pedido)\b/,
  // "pedi já faz uma hora" / "fiz o pedido já faz 40 minutos"
  /\b(pedi|pediu|pedimos|fiz(?:emos)? (o )?pedido) (?:ja )?faz (\d|uma hora|meia hora|tempo|muito|tempao)/,
  // "quanto tempo" no fim/invertido e com auxiliar: "chega em quanto
  // tempo?", "em quanto tempo vai chegar?", "vai levar quanto tempo?",
  // "quanto tempo vai levar?", "fica pronta em quanto tempo?"
  /\b(chega|sai|vem|entrega|leva|(?:vai |deve )?(?:ficar|fica|estar|esta) pront(?:[oa]|inh[oa])) (em )?(quanto tempo|quantos minutos)\b/,
  /\b(?:vai|deve) (chegar|sair|vir|entregar|levar|demorar) (em )?(quanto tempo|quantos minutos)\b/,
  /\bem (quanto tempo|quantos minutos) (?:vai |deve )?(chega|chegar|sai|sair|vem|vir|entrega|entregar|(?:ficar|fica|estar|esta) pront(?:[oa]|inh[oa]))\b/,
  // "quanto" elíptico (sem "tempo"), nas duas ordens: "chega em quanto?",
  // "sai em quanto?", "fica pronta em quanto?", "em quanto chega/sai?"
  /\b(chega|sai|vem|entrega|leva|(?:vai |deve )?(?:ficar|fica|estar|esta) pront(?:[oa]|inh[oa])|(?:vai|deve) (?:chegar|sair|vir|entregar|levar|demorar)) em quanto\b/,
  /\bem quanto (?:vai |deve )?(chega|chegar|sai|sair|vem|vir|entrega|entregar|(?:ficar|fica|estar|esta) pront(?:[oa]|inh[oa]))\b/,
  // inserção "pra mim/gente/nós" entre "em quanto" e o verbo ou entre o
  // verbo e "em quanto": "em quanto pra mim chega meu pedido?",
  // "chega pra mim em quanto meu pedido?" (a guarda de preço abaixo tira
  // antes a versão com objeto de preço: "em quanto pra mim sai a pizza?")
  /\b(?:em quanto (?:pra|para) (?:mim|(?:a )?gente|nos|voce|voces|vc|vcs|ti) (?:(?:vai|deve) )?(?:chega|chegar|sai|sair|vem|vir|entrega|entregar)|(?:chega|sai|vem|entrega|(?:vai|deve) (?:chegar|sair|vir|entregar)) (?:pra|para) (?:mim|(?:a )?gente|nos|voce|voces|vc|vcs|ti) em quanto)\b/,
  // "em quantos minutos chega?" / "vai chegar em quantos minutos?" /
  // "quantos minutos faltam?" / "quantos minutos até chegar?"
  /\b(chega|sai|vem|entrega|vai (?:chegar|sair|vir|entregar)|(?:vai |deve )?(?:ficar|fica|estar|esta) pront(?:[oa]|inh[oa])) em quantos minutos\b/,
  // sujeito entre "até" e o verbo idem: "quantos minutos ainda até
  // minha pizza ficar pronta/o motoboy chegar/vocês entregarem?"
  new RegExp(
    String.raw`\bquantos minutos,? (?:ainda,? )?(?:falta|faltam|demora|demorar|leva|levar|(?:vai )?(?:levar|demorar|chegar|sair)|pra|para|ate(?: que)? (?:${SUJEITO_DEMORA} ${INSERCAO_DEMORA})?${VERBO_ATE_DEMORA})\b`,
  ),
  // sujeito entre "quanto" e o verbo (slot só do pedido — "em quanto
  // tempo vocês fecham?" / "quanto tempo vocês levam pra fechar?" não
  // casa): "em quanto tempo meu pedido sai?", "em quanto meu pedido
  // chega?", "em quanto tempo a pizza fica pronta?", "quanto tempo meu
  // pedido leva?", "quantos minutos meu pedido leva?", "quanto tempo a
  // pizza leva pra ficar pronta?" (verbo fechado: "quanto meu pedido
  // custa?" é preço, não casa)
  /\b(?:em )?(?:quanto tempo|quantos minutos|quanto) (?:(?:o|a) )?(?:(?:meu|minha) )?(pedido|pizza|entrega|motoboy|entregador) (?:ainda )?(?:vai )?(sai|chega|vem|entrega|leva|levar|demora|demorar|(?:ficar|fica|estar|esta) pront(?:[oa]|inh[oa]))\b/,
  // verbo do núcleo direto depois da marca de tempo, sem sujeito
  // (paralelo a "quanto tempo meu pedido leva?" e "em quanto tempo
  // sai?"): "quanto tempo sai/chega/vem/entrega/fica pronta?",
  // "quantos minutos ainda chega?", "quanto tempo sai pra entrega?",
  // "quanto tempo chega aqui?". A guarda da loja abaixo barra
  // "quanto tempo sai/chega alguém pra abrir/fechar a loja?".
  /\b(?:quanto tempo|quantos minutos) (?:ainda )?(?:(?:vai|deve) (?:sair|chegar|vir|entregar|(?:ficar|estar) pront(?:[oa]|inh[oa]))|sai|chega|vem|entrega|(?:fica|esta) pront(?:[oa]|inh[oa]))(?: ainda)?\b/,
  // "quanto fica pronta/pronto?" elíptico (sem "tempo"): preço não casa
  // ("quanto fica a pizza?" não tem pront[oa] depois do verbo)
  /\bquanto (?:ainda )?(?:(?:vai|deve) (?:ficar|estar)|fica|esta) pront(?:[oa]|inh[oa])\b/,
  // elipse de "quanto leva": "quanto leva?", "quanto vai levar?",
  // "quanto ainda vai levar?", "quanto leva pra chegar?"
  /\bquanto (?:ainda )?(?:vai )?(leva|levar)\b/,
  // "daqui a quanto tempo chega?" / "chega daqui a quantos minutos?" —
  // a marca de tempo vale nas duas ordens
  /\bdaqui (?:a )?(quanto tempo|quantos minutos)\b/,
  // "daqui a quanto" elíptico nas duas ordens: "daqui a quanto chega?",
  // "chega daqui a quanto?", "daqui a quanto sai?" (verbo fechado:
  // "daqui a quanto vocês fecham?" não casa)
  /\bdaqui a quanto (?:(?:o|a) )?(?:(?:meu|minha) )?(?:(?:pedido|pizza|entrega|motoboy|entregador) )?(?:vai )?(chega|sai|vem|entrega|(?:ficar|fica|estar|esta) pront(?:[oa]|inh[oa]))\b/,
  /\b(chega|sai|vem|entrega|(?:ficar|fica|estar|esta) pront(?:[oa]|inh[oa])) daqui a quanto\b/,
  // "pedi há/a 40 minutos" ("a" por "há" é grafia comum no WhatsApp;
  // "pedi a tempo" é outra coisa e não casa), "fiz o pedido há 1 hora",
  // passiva "pedido feito há 40 minutos" / "meu pedido foi há 40 minutos"
  /\b(?:pedi|pediu|pedimos|fiz(?:emos)? (?:o )?pedido) (?:ha (?:\d+h\d{1,2}|\d+\s*(?:min|minutos?|horas?|h)|uma hora|meia hora|muito tempo|tempo|tempao|horas|tempos)|a (?:\d+h\d{1,2}|\d+\s*(?:min|minutos?|horas?|h)|uma hora|meia hora|muito tempo|tempao|horas|tempos))\b/,
  /\b(?:pedido|pizza) (?:foi )?(?:feit[oa] )?(?:ha (?:\d+h\d{1,2}|\d+\s*(?:min|minutos?|horas?|h)|uma hora|meia hora|muito tempo|tempo|tempao|horas|tempos)|a (?:\d+h\d{1,2}|\d+\s*(?:min|minutos?|horas?|h)|uma hora|meia hora|muito tempo|tempao|horas|tempos))\b/,
  /\bfoi (?:pedido|feito o pedido|feito) (?:ha|a) (?:\d+h\d{1,2}|\d+\s*(?:min|minutos?|horas?|h)|uma hora|meia hora|muito tempo|tempao|horas|tempos)\b/,
  // "tá vindo/chegando/saindo?" / "o motoboy tá saindo?" / "já tá
  // saindo?" (tô/estou chegando/saindo é o cliente, não casa: só tá/está)
  /\b(ja )?(ta|esta) (vindo|chegando|saindo)\b/,
  /\b(pedido|pizza|motoboy|entregador)\b.*\b(vindo|chegando|saindo)\b/,
  /\bvem (chegando|vindo)\b/,
  /\b(saindo|vindo|chegando) ja\b/,
  // verbo + "já" no fim, paralelo a "já vem?"/"saindo já?":
  // "vai sair já?", "vem já?", "chega já?", "sai já?" (cliente "já saí"
  // não casa: saí ≠ sai já)
  /\b(vai (?:sair|chegar|vir|entregar)|vem|chega|sai|entrega) ja\b/,
  /\bja vem\b/,
  /\bvem ai\b/,
  // meu pedido tá onde / onde tá meu pedido
  /\bmeu pedido (ta|esta) onde\b/,
  /\bonde (ta|esta) (?:(?:o|a) )?(?:(?:meu|minha) )?pedido\b/,
];

// Preço no slot elíptico "em quanto" (sem "tempo/minutos"): objeto
// nomeado depois de sai/vem/chega é preço, não demora — "em quanto sai
// a pizza/tudo?", "em quanto vem a conta/o pedido?", "sai/vem em quanto
// a pizza/a conta?", "chega em quanto a conta?" (a conta chega a
// quanto). Por construção, não lista de frases: qualquer objeto nomeado
// (determinante/possessivo opcional + nome, "tudo/isso") no slot conta,
// inclusive "meu pedido" com sai/vem ("em quanto sai/vem meu pedido?" é
// o preço dele). Inserção entre verbo/"em quanto" e objeto não fura:
// "em quanto sai pra mim/pra gente a pizza?", "vem pra nós a conta",
// "chega pra mim a conta", "sai no total a pizza" — e o gerúndio idem:
// "tá saindo/vindo/chegando em quanto a pizza/a conta?". Só escapa quem
// não é objeto de preço: "chega + possessivo + nome de PEDIDO" é o
// pedido dele chegando ("em quanto chega meu pedido/minha pizza/minha
// encomenda/meu lanche?", também com inserção/gerúndio: "chega pra mim
// meu pedido", "tá chegando em quanto meu pedido") — possessivo + nome
// de PREÇO não escapa ("em quanto chega minha conta/nosso total/minha
// fatura/meu valor?" é preço, nas duas ordens e com vai/deve chegar);
// quem vem é pessoa (motoboy/entregador); e complemento de
// origem/destino/tempo não é objeto ("em quanto sai daí/pra entrega?",
// "em quanto chega aqui/na minha casa?" seguem demora). Com
// "tempo/minutos" a construção nem casa ("em quanto tempo sai a
// pizza?", "sai em quanto tempo?", "em quantos minutos sai a pizza?",
// "tá saindo em quanto tempo a pizza?" seguem demora).
const PALAVRA_OBJETO_PRECO = String.raw`(?!(?:aqui|ai|dai|daqui|la|ca|logo|ja|hoje|agora|ainda|pra|para|pro|da|do|das|dos|de|em|na|no|nas|nos|muito|pouco|mais|menos|cedo|tarde|amanha|ontem|bem|mal|mesm[oa]|tempo|minutos?|pront[oa]|demorando|demora|atrasad[oa])\b)[a-z]+`;
const MODIFICADOR_OBJETO_PRECO = String.raw`(?!(?:mas|e|ta|esta|demorando|demora|quanto|quando|que|pra|para|pro|de|da|do|em|na|no|aqui|ai|logo|ja|hoje|agora|ainda|voces|vcs|fecham|fechar|abrem|abrir|por|com|sem)\b)[a-z]+`;
const OBJETO_PRECO_EM_QUANTO = String.raw`(?:tudo(?: isso)?|isso|aquilo|(?:\d+ )?(?:(?:a|o|as|os|um|uma|uns|umas|esse|essa|esses|essas|este|esta|aquele|aquela) )?(?:(?:meu|minha|meus|minhas|seu|sua|seus|suas|nosso|nossa|nossos|nossas) )?${PALAVRA_OBJETO_PRECO}(?: ${MODIFICADOR_OBJETO_PRECO})?)`;
const PESSOA_QUE_VEM = String.raw`(?:(?:o|a|meu|minha|nosso|nossa|esse|essa) )?(?:motoboy|entregador)\b`;
// Nome de pedido no slot do escape: só ele escapa com chega +
// possessivo; nome de preço (conta/total/fatura/valor/preço/nota…)
// fica fora da classe e cai na construção de preço.
const NOME_PEDIDO_QUE_CHEGA = NOME_PEDIDO_DEMORA;
const POSSESSIVO_PEDIDO_QUE_CHEGA = String.raw`(?:(?:o|a|os|as) )?(?:meu|minha|meus|minhas|nosso|nossa|nossos|nossas) ${NOME_PEDIDO_QUE_CHEGA}\b`;
// Inserção natural no slot, antes/depois de "em quanto" ou entre verbo
// e objeto: "pra mim/pra gente/pra nós/para você", "no total/fim".
const INSERCAO_PRECO = String.raw`(?: (?:(?:pra|para) (?:mim|(?:a )?gente|nos|voce|voces|vc|vcs|ti|senhor|senhora|ele|ela|eles|elas|todos|todas|familia|turma|galera)(?: mesm[oa])?|(?:no|na) (?:total|fim|final)|ao todo|mesm[oa]))*`;
const VERBO_PRECO_SAI_VEM = String.raw`(?:(?:vai|deve) (?:sair|vir)|(?:ta|esta) (?:saindo|vindo)|sai|vem|sair|vir)`;
const VERBO_PRECO_CHEGA = String.raw`(?:(?:vai|deve) chegar|(?:ta|esta) chegando|chega|chegar)`;
const PRECO_EM_QUANTO = new RegExp(
  String.raw`\b(?:em quanto${INSERCAO_PRECO} ${VERBO_PRECO_SAI_VEM}${INSERCAO_PRECO} (?!(?:${PESSOA_QUE_VEM}))${OBJETO_PRECO_EM_QUANTO}|em quanto${INSERCAO_PRECO} ${VERBO_PRECO_CHEGA}${INSERCAO_PRECO} (?!(?:${PESSOA_QUE_VEM}|${POSSESSIVO_PEDIDO_QUE_CHEGA}))${OBJETO_PRECO_EM_QUANTO}|${VERBO_PRECO_SAI_VEM}${INSERCAO_PRECO} em quanto${INSERCAO_PRECO} (?!(?:${PESSOA_QUE_VEM}))${OBJETO_PRECO_EM_QUANTO}|${VERBO_PRECO_CHEGA}${INSERCAO_PRECO} em quanto${INSERCAO_PRECO} (?!(?:${PESSOA_QUE_VEM}|${POSSESSIVO_PEDIDO_QUE_CHEGA}))${OBJETO_PRECO_EM_QUANTO})\b`,
  "g",
);

export function detectarPerguntaDemora(mensagem: string): boolean {
  const n = normalizar(mensagem);
  if (!n) return false;
  // Tira a construção de preço e julga o resto sozinho, como na guarda
  // de instrução: "em quanto sai a pizza?" = false, mas "em quanto sai
  // a pizza, mas tá demorando" / "em quanto vem a conta, quanto falta?"
  // seguem pergunta pela reclamação separada.
  PRECO_EM_QUANTO.lastIndex = 0;
  if (PRECO_EM_QUANTO.test(n)) {
    const resto = n.replace(PRECO_EM_QUANTO, " ").replace(/\s+/g, " ").trim();
    return detectarPerguntaDemora(resto);
  }
  // Existencial/substantivo ligado a pra abrir/fechar (a loja) não é
  // demora do pedido, com atraso ou demora no mesmo slot: "houve/
  // houveram/tá havendo/vai haver/haverá/tem/há/pode haver atraso pra
  // fechar?", "houve atraso pra abrir a loja?", "atrasos houveram pra
  // fechar?" não respondem ("…atraso pra entregar?" segue pergunta).
  // Substantivo da loja no mesmo slot idem: "houve atraso no
  // fechamento da loja?", "houve atraso na abertura da loja?",
  // "houve demora no fechamento?", "tá havendo atraso no
  // fechamento?", "pode haver atraso no fechamento?" não respondem
  // ("houve atraso na entrega/no meu pedido?" seguem pergunta).
  // Tira a construção e julga o resto sozinho: escape separado segue
  // ("houve atraso pra fechar? cadê meu pedido?", "houve atraso no
  // fechamento? cadê meu pedido?").
  const existencialLoja = new RegExp(
    String.raw`\b(?:(?:${EXISTENCIAL_DEMORA}|demoras?|atrasos?)\b[^,;?]*?\b(?:(?:pra|para) (?:(?:a|o) )?(?:(?:loja|pizzaria|restaurante|estabelecimento|voces|vcs) )?(?:abrir|fechar|abrirem|fecharem)|(?:no|na|nos|nas|com (?:o|a)|do|da|por causa d(?:o|a)) (?:fechamento|abertura)(?: d(?:a|o|as|os) (?:loja|pizzaria|restaurante|estabelecimento))?)\b|(?:(?:no|na|nos|nas|com (?:o|a)|por causa d(?:o|a)) )?(?:fechamento|abertura)(?: d(?:a|o|as|os) (?:loja|pizzaria|restaurante|estabelecimento))?\b[^,;?]*?\b(?:${EXISTENCIAL_DEMORA}|demoras?|atrasos?)\b)`,
    "g",
  );
  if (existencialLoja.test(n)) {
    const resto = n.replace(existencialLoja, " ").replace(/\s+/g, " ").trim();
    return detectarPerguntaDemora(resto);
  }
  // Reclamação ligada a abrir/fechar a loja não é demora do pedido, mesmo
  // com palavra forte: "a loja tá demorando pra abrir?", "tá atrasado pra
  // abrir?", "ainda não chegou ninguém pra abrir a loja", "ainda não saiu
  // ninguém pra abrir a loja", "não saiu ainda ninguém pra fechar a
  // loja", "vai sair alguém pra abrir a loja?". Só vale sem
  // referência a pedido/pizza/entrega; reclamação separada segue valendo
  // ("tá demorando, vocês fecham que horas?" / "tá demorando pra chegar
  // meu pedido"). A forma nova de P e o verbo de N ligados a
  // pra abrir/fechar caem aqui também ("saiu ou ainda não pra abrir a
  // loja?", "quanto tempo sai/chega alguém pra abrir a loja?").
  if (!/\b(pedido|pizza|entrega|motoboy|entregador)\b/.test(n)) {
    // Sujeito entre pra/para e abrir/fechar não fura a guarda:
    // "tá demorando para a loja abrir", "demorando pra pizzaria fechar",
    // "pra vocês abrirem tá demorando".
    const praAbrirFechar =
      "(?:pra|para) (?:(?:a|o) )?(?:(?:loja|pizzaria|restaurante|estabelecimento|voces|vcs) )?(?:abrir|fechar|abrirem|fecharem)";
    if (
      new RegExp(
        `\\b(demorando|demorou|demora|demorar|demoram|atrasad[oa]|atrasando|atrasou|atrasar|atrasam|(?:vai|vao) (?:atrasar|demorar)|nao (chegou|veio|saiu)|vai (sair|chegar)|(ta|esta) (pra|para) (sair|chegar)|(saiu|chegou) (ainda|ou (ainda )?nao)|(?:quanto tempo|quantos minutos) (ainda )?(sai|chega|vem|entrega)|quanto (fica|esta) pront[oa])\\b[^,;?]*\\b${praAbrirFechar}\\b`,
      ).test(n) ||
      new RegExp(
        `\\b${praAbrirFechar}\\b[^,;?]*\\b(demorando|atrasad[oa]|atrasando)\\b`,
      ).test(n) ||
      /\b(abrir|fechar) (?:a |o )?(loja|pizzaria|restaurante)\b[^,;?]*\b(demorando|atrasad[oa]|atrasando)\b/.test(n) ||
      /\b(abertura|fechamento)\b[^,;?]*\b(demorando|atrasad[oa]|atrasando)\b/.test(n) ||
      (/\b(loja|pizzaria|restaurante)\b[^,;?]*\b(demorando|atrasad[oa]|atrasando)\b/.test(n) &&
        !/\b(pra|para) (entregar|chegar|sair|fazer)\b/.test(n))
    ) {
      return false;
    }
  }
  // Horário da loja não é demora do pedido: "falta muito pra fechar?",
  // "quanto tempo falta pra vocês fecharem?", "falta muito pra vocês
  // abrirem?", "vocês demoram pra abrir?" — fechar/abrir em qualquer
  // conjugação natural. Só escapa da guarda quem fala do
  // pedido/pizza/entrega na mesma frase, ou traz reclamação forte de
  // demora ("tá demorando, vocês fecham que horas?").
  if (
    /\b(fechar|fecharem|fecharam|fecham|fecha|fechou|fechava|fechando|fechado|fechada|fechara|fechamento|abrir|abrirem|abriram|abrem|abre|abriu|abria|abrindo|aberto|aberta|abrira|abertura|loja|pizzaria|restaurante)\b/.test(
      n,
    ) &&
    !/\b(pedido|pizza|entrega|motoboy|entregador)\b/.test(n) &&
    !/\b(demorando|atrasad[oa]|cade|esperando)\b/.test(n) &&
    !new RegExp(
      String.raw`\b(ainda nao (chegou|veio|saiu)|nao (chegou|veio|saiu) ainda|(ta|esta) (a caminho|vindo|chegando|saindo)|(ta|esta) (pra|para) (sair|chegar)|vai (sair|chegar)|(saiu|chegou) (ainda|ou (ainda )?nao)|(ta|esta|ficou|vai ficar|vai estar) pront(?:[oa]|inh[oa])|pront(?:[oa]|inh[oa]) ja|(pedi|pediu|pedimos|fiz(?:emos)? (o )?pedido) (ha|a) (\d+|uma hora|meia hora)|(pedido|pizza) (foi )?(feit[oa] )?(ha|a) (\d+|uma hora|meia hora)|ja (saiu|chegou)(?! a hora)|(saiu|chegou) (?:ainda |ou (?:ainda )?nao )?(da loja|da pizzaria|na loja|na pizzaria|dai)|daqui a quanto (chega|sai|vem)|(chega|sai|vem) daqui a quanto|quanto (?:ainda )?(?:vai )?(leva|levar) pra (sair|chegar)|(?:em )?(?:quanto tempo|quantos minutos) (?:ainda )?(?:sai|chega|vem|entrega|(?:fica|esta) pront(?:[oa]|inh[oa]))|quanto (?:ainda )?(?:fica|esta) pront(?:[oa]|inh[oa])|(vai (sair|chegar|vir|entregar)|vem|chega|sai) ja|(?:quanto tempo|quantos minutos),? (?:ainda,? )?(?:pra|para|ate(?: que)?) (?:${SUJEITO_DEMORA} ${INSERCAO_DEMORA})?${VERBO_ATE_DEMORA}|(?:quando|que horas?)(?: mesmo e que| e que| que)? (?:mesmo )?(?:(?:voces|vcs) )?(?:mesmo )?(?:entregam|mandam|trazem|enviam|levam(?!\s+(?:pra|para)\s+(?:fechar|abrir)\b)|(?:vao|irao) (?:mesmo )?(?:entregar|mandar|trazer|enviar|levar(?!\s+(?:pra|para)\s+(?:fechar|abrir)\b)))|(?:(?:voces|vcs) )?(?:mesmo )?(?:entregam|mandam|trazem|enviam|levam(?!\s+(?:pra|para)\s+(?:fechar|abrir)\b)|(?:vao|irao) (?:mesmo )?(?:entregar|mandar|trazer|enviar|levar(?!\s+(?:pra|para)\s+(?:fechar|abrir)\b)))(?: mesmo)?(?: (?:(?:${SUJEITO_DEMORA})(?: (?:na loja|na pizzaria|aqui|ai|pra mim|pra gente|pra nos))?|(?:na loja|na pizzaria|aqui|ai|pra mim|pra gente|pra nos)(?: (?:${SUJEITO_DEMORA}))?))?(?: mesmo)? (?:quando|que horas?)|(?:quando|que horas?)(?: mesmo e que| que| mesmo)? (?:sai|chega|vem|entrega|(?:vai|vao|ira|irao) (?:mesmo )?(?:sair|chegar|vir|entregar|levar(?!\s+(?:pra|para)\s+(?:fechar|abrir)\b)))|(?:sai|chega|vem|entrega|(?:vai|vao|ira|irao) (?:mesmo )?(?:sair|chegar|vir|entregar|levar(?!\s+(?:pra|para)\s+(?:fechar|abrir)\b)))(?: mesmo)? (?:quando|que horas?)|${INDIRETA_SE_DEMORA}|${EXISTENCIAL_DEMORA}|(?:vai|vao|ira|irao) atrasar|atrasou)\b`,
    ).test(n)
  ) {
    return false;
  }
  // Negação e condicional do núcleo não são pergunta: elogio/
  // tranquilizar ("não tá demorando", "não está demorando não", "não
  // demorou nada", "não tá atrasado", "não foi demorado", "nem
  // demorou", "tá demorando não", "demorou nada") e hipótese/instrução
  // ("se demorar eu cancelo", "se demorar muito me avisa", "se demorar
  // mais eu desisto", "se for demorar me fala", "me avisa se demorar").
  // Substantivo e intensificador no slot idem: "não houve/teve demora
  // (nenhuma)", "não tá nem um pouco demorando", "não vai demorar".
  // Sujeito entre se/caso e o verbo idem: "se meu pedido/a pizza/o
  // motoboy demorar…", "se minha pizza for demorar…", "se meu pedido
  // estiver atrasado…", "quando demorar me avisa" (hipótese com ordem
  // na principal; "quando vai demorar?" sem principal segue pergunta).
  // Demonstrativo/nome de pedido no sujeito idem: "se esse pedido/
  // meu lanche demorar eu cancelo", "quando esse pedido demorar me
  // avisa" não respondem. Ordem invertida da negação idem: "demora
  // não houve" não responde (paralelo a "não houve demora").
  // Auxiliar plural na negação, paralelo ao singular tá/está/tava/
  // estava: "não estão/estavam demorando/atrasando", "eles não estão
  // demorando", "vocês não estão atrasando" não respondem (escape
  // separado segue: "não estão demorando, mas cadê meu pedido?/
  // mas tá atrasando"); plural do substantivo idem ("não houve
  // atrasos/demoras", "atrasos não houve"). "ainda" inserido na
  // condicional, paralelo ao "mesmo" inserido do D: "se esse pedido
  // ainda demorar eu cancelo", "se ainda demorar eu cancelo",
  // "quando esse pedido ainda demorar me avisa", "me avisa se esse
  // pedido ainda demorar" não respondem (escape separado segue).
  // Auxiliar plural "forem" no mesmo slot do singular "for": "se
  // (ainda) forem demorar/atrasar eu cancelo", "quando ainda forem
  // demorar me avisa", "me avisa se ainda forem demorar", "caso
  // ainda forem demorar me avisa" não respondem (escape separado
  // segue; indireta positiva "queria saber se forem demorar" segue
  // pergunta e a negada é tirada no mesmo slot).
  // Tira a construção e julga o resto sozinho, como no preço/instrução:
  // escape separado segue pergunta ("não tá demorando, mas cadê meu
  // pedido?", "não houve demora, mas tá demorando", "se demorar eu
  // cancelo, tá demorando já", "não, tá demorando demais"). Negação de
  // chegada/saída NÃO entra aqui ("não chegou ainda", "ainda não saiu"
  // seguem reclamação), nem "não quero demora, mas tá demorando"
  // (instrução abaixo). Pergunta indireta também não é condicional:
  // "sabe se vai demorar?", "queria saber se vai/tá demorando", "me
  // diz/conta se vai demorar", "consegue ver se tá demorando?" seguem
  // pergunta — o verbo de informar só conta com auxiliar de estado/
  // futuro ("me diz se vai demorar"), não com subjuntivo de hipótese
  // ("me fala/avisa se demorar" segue condicional). Prefixo/verbo
  // vizinhos e "vai atrasar" idem: "dá pra saber/tem como saber se
  // vai demorar?", "me confirma/responde se vai demorar", "pode me
  // confirmar se tá demorando?", "queria saber/me diz/sabe se vai
  // atrasar" respondem; indireta negada não ("nem queria saber se
  // vai demorar" é tirada antes e o resto é julgado sozinho).
  const indiretaNegada = new RegExp(INDIRETA_NEGADA_DEMORA, "g");
  if (indiretaNegada.test(n)) {
    const resto = n.replace(indiretaNegada, " ").replace(/\s+/g, " ").trim();
    return detectarPerguntaDemora(resto);
  }
  const perguntaIndiretaSe = new RegExp(
    String.raw`\b${INDIRETA_SE_DEMORA}\b`,
  ).test(n);
  if (!perguntaIndiretaSe) {
    const negacaoDemora = new RegExp(
      String.raw`\b(?:(?:nao|nem|nunca|jamais) (?:${VERBO_EXISTENCIAL_DEMORA} ${INSERCAO_EXISTENCIAL_DEMORA}(?:(?:nenhumas?|nenhuns?) )?${SUBSTANTIVO_EXISTENCIAL_DEMORA}(?: (?:nenhumas?|nenhuns?|algumas?|alguns?))?|(?:vai|vao|ira|irao) (?:demorar|atrasar)|(?:segue|seguem|seguiu|seguiram|seguia|seguiam|seguisse|seguissem|seguira|seguirao|seguiria|seguiriam|continua|continuam|continuou|continuaram|continuava|continuavam|continuasse|continuassem|continuara|continuarao|continuaria|continuariam|fica|ficam|ficou|ficaram|ficava|ficavam|ficasse|ficassem|ficara|ficarao|ficaria|ficariam|permanece|permanecem|permaneceu|permaneceram|permanecia|permaneciam|permanecesse|permanecessem|permanecera|permanecerao|permaneceria|permaneceriam|esteve|estiveram) (?:demorando|atrasando|atrasados?|atrasadas?)|(?:comecou|comecaram|comecava|comecavam|comecasse|comecassem|voltou|voltaram|voltava|voltavam|voltasse|voltassem|continuou|continuaram|continuava|continuavam|continuasse|continuassem|comecara|comecarao|voltara|voltarao|continuara|continuarao|comecaria|comecariam|voltaria|voltariam|continuaria|continuariam) ${INSERCAO_DEMORA}a (?:demorar|atrasar|(?:ficar|ficarem) ${INSERCAO_DEMORA}(?:atrasados?|atrasadas?))|(?:(?:ta|esta|estao|tava|estava|estavam|tavam|foi|e|era) )?(?:(?:nem um pouco|nem um pouquinho|muito|nada|tao|bem) )?(?:demorando|demorou|demoraram|demorados?|demoradas?|atrasando|atrasados?|atrasadas?|atrasou|atrasaram)(?: (?:nada|muito|tanto|nem um pouco|nem um pouquinho))?(?: nao)?)|(?:(?:nenhumas?|nenhuns?) )?${SUBSTANTIVO_EXISTENCIAL_DEMORA}(?: (?:nenhumas?|nenhuns?|algumas?|alguns?))? ${INSERCAO_EXISTENCIAL_DEMORA}nao ${VERBO_EXISTENCIAL_DEMORA}(?: (?:nenhumas?|nenhuns?|algumas?|alguns?))?|(?:ta|esta|estao|tava|estava|estavam|tavam) (?:(?:nem um pouco|nem um pouquinho|nada) (?:demorando|atrasando|atrasados?|atrasadas?)(?: nao)?|(?:demorando|atrasando|atrasados?|atrasadas?) nao)|(?:demorando|demorou|demorados?|demoradas?|atrasando|atrasou|atrasados?|atrasadas?) (?:nada|nem um pouco|nem um pouquinho|nao(?: (?:ta|esta|estao|foi|e))?))\b`,
    );
    // Inserção mesmo/aí/só/ainda/já/logo entre auxiliar e infinitivo,
    // "não" antes/depois do sujeito e paradigma fosse/fossem do mesmo
    // auxiliar, nos três ramos: "se forem mesmo/aí/só demorar eu
    // cancelo", "se não forem/for demorar eu espero", "se fosse/
    // fossem demorar eu cancelava", "se estiverem mesmo demorando"
    // não respondem (escape separado e indireta positiva seguem).
    // Mesmo núcleo da cauda da indireta: composições for+inserção+pra,
    // for começar a, estiver/tiver pra e for estar, e hipótese
    // existencial houver/tiver + demora/atraso, nos três ramos
    // ("se for mesmo pra/for começar a/estiver pra/for estar
    // demorando eu cancelo", "se houver/tiver demora eu cancelo",
    // "me avisa se houver atraso" não respondem).
    const condicionalDemora = new RegExp(
      String.raw`\b(?:(?:se|caso) (?:nao )?${INSERCAO_DEMORA}(?:${SUJEITO_DEMORA} ${INSERCAO_DEMORA})?(?:nao )?${INSERCAO_DEMORA}${NUCLEO_CAUDA_DEMORA}(?: (?:mais um pouco|muito|mais|demais|tanto|um pouco|mais ainda|ainda mais|ainda))?|quando (?:nao )?${INSERCAO_DEMORA}(?:${SUJEITO_DEMORA} ${INSERCAO_DEMORA})?(?:nao )?${INSERCAO_DEMORA}${NUCLEO_CAUDA_DEMORA}(?: (?:mais um pouco|muito|mais|demais|tanto|um pouco|mais ainda|ainda mais|ainda))?,? (?:me (?:avisa|chama|fala|liga)|eu (?:vou )?(?:cancelo|cancelar|desisto|desistir|reclamo|reclamar|ligo|ligar)|avisa|chama|cancela|desiste)|(?:me )?(?:avisa|chama|fala|conta|informa|confirma|responde)(?: ai| so)? se (?:nao )?${INSERCAO_DEMORA}(?:${SUJEITO_DEMORA} ${INSERCAO_DEMORA})?(?:nao )?${INSERCAO_DEMORA}${NUCLEO_CAUDA_HIPOTESE_DEMORA}|${HIPOTESE_NOMINAL_DEMORA})\b`,
    );
    for (const construcao of [negacaoDemora, condicionalDemora]) {
      if (construcao.test(n)) {
        const resto = n
          .replace(new RegExp(construcao.source, "g"), " ")
          .replace(/\s+/g, " ")
          .trim();
        return detectarPerguntaDemora(resto);
      }
    }
  }
  // Instrução, não pergunta, em qualquer posição: "manda sem demora",
  // "manda sem demorar, por favor", "sem demorar tá?", "não demora pra
  // mandar, por favor", "não demora, tá?", "por favor não demora",
  // "não demora muito", "tomara que não demore", "não quero/aceito/
  // admito/tolero/gosto de demora", "dispenso/detesto/odeio demora",
  // "nada de demora", "zero demora", "demora não/zero", "evita demora,
  // por favor". Tira a instrução da frase e só conta se o
  // resto, sozinho, for pergunta/reclamação de demora ("não demora, mas
  // tá demorando" / "sem demorar, quanto falta?" / "não quero demora,
  // mas tá demorando" seguem true).
  // Quantificador inserido não fura a guarda: "não quero/aceito/tolero
  // nenhuma/qualquer demora", "dispenso/odeio/evita qualquer demora",
  // "nenhuma demora, por favor", "demora alguma não" (alguma só posposta
  // com "não"; "alguma demora?" sozinho é pergunta). Expandido idem:
  // "(nenhum|nenhuma|qualquer|todo|toda) (tipo|espécie) de demora"
  // ("todo" concorda com "tipo", não com "demora"), "nem demora", "nem
  // um pouco/minuto de demora", "zero de demora", "toda demora" após
  // verbo de rejeição — mesmo esquema de tirar a instrução e julgar o
  // resto ("não quero nenhum/todo tipo de demora, mas tá demorando" /
  // "todo tipo de demora, quanto falta?" / "não quero nem um pouco de
  // demora, mas ainda não saiu" seguem true). "não quero mais demora"
  // segue pergunta/reclamação de propósito (ambíguo: atraso atual).
  // Rejeição reforçada idem: "nunca/jamais/de jeito nenhum quero
  // demora", "demora de jeito nenhum" (escape separado segue true).
  // "Qualquer demora/atraso" solto é instrução, mas como complemento
  // do existencial/indireta é pergunta ("houve/tá havendo qualquer
  // demora?", "queria saber se houver qualquer atraso"): a guarda
  // solta não come esse slot (hipótese/nominal/der/negado já foram
  // tirados antes; "qualquer tipo de demora" segue instrução).
  // Imperativa vizinha de "não demora" idem: "nunca demora", "nunca
  // mais demora (pra mandar)", "jamais demora" (escape separado segue
  // true: "nunca demora, mas tá demorando").
  const quantificadorDemora =
    "(?:(?:nenhum|nenhuma|qualquer|todo|toda)(?: (?:tipo|especie) de)? |nem um (?:pouco|pouquinho|minuto|segundo) de |nem )";
  const instrucaoDemora = new RegExp(
    `\\b(?:(?:sem (?:${quantificadorDemora}|mais uma |mais um |outra |outro |tanta |tanto |pouca |pouco |um pouco de |uma segunda |um segundo |uma terceira |um terceiro )?|nao )(?:demora|demorar|demore|demorem|atraso|atrasar|atrase|atrasem|atrasa)|(?:nunca(?: mais)?|jamais) (?:demora|demorar|demore|demorem|atrasa|atrasar|atrase|atrasem)|(?:nao|nunca(?: mais)?|jamais|de jeito nenhum) (?:quero|aceito|admito|tolero|suporto|aguento|gosto(?: de)?) (?:saber de )?(?:a |de )?(?:${quantificadorDemora}|alguma |algum |mais uma |mais um |um pouco de |uma segunda |um segundo |uma terceira |um terceiro |uma |um |outra |outro |tanta |tanto |pouca |pouco )?(?:demora|demorar|que demore|que demorem|atraso|atrasar|que atrase|que atrasem)|(?:dispens(?:o|a|em|ar)|detest(?:o|a|am|ar)|odei(?:o|a|am|ar)|evit(?:a|e|em|am|ar|o)) (?:a )?(?:${quantificadorDemora}|alguma |algum |mais uma |mais um |um pouco de |uma segunda |um segundo |uma terceira |um terceiro |uma |um |outra |outro |tanta |tanto |pouca |pouco )?(?:demora|demorar|atraso|atrasar)|nada de (?:${quantificadorDemora})?(?:demora|demorar|atraso|atrasar)|zero (?:de )?(?:${quantificadorDemora})?(?:demora|demorar|atraso|atrasar)|(?:(?<!\\b(?:houver|houverem|houvesse|houvessem|houve|houveram|havendo|tiver|tiverem|tivesse|tivessem|teve|tiveram|tenha|tenham|haja|hajam|exista|existam|ocorra|ocorram|aconteca|acontecam|existir|existirem|ocorrer|ocorrerem|acontecer|acontecerem|existisse|existissem|ocorresse|ocorressem|acontecesse|acontecessem|der|derem|havera|havia|haviam|tem|ha|existe|existem|existiu|existiram|ocorreu|ocorreram|aconteceu|aconteceram|(?:vai|vao|ira|irao|for|forem|fosse|fossem)(?: (?:mesmo|ai|so|ainda|ja|logo|realmente))* (?:ter|haver|existir|ocorrer|acontecer))(?: (?:mesmo|ai|so|ainda|ja|logo|realmente|hoje|ontem|amanha|agora))* )qualquer(?= (?:demoras?|atrasos?)\\b)|qualquer(?= (?:demorar|atrasar)\\b)|(?:nenhum|nenhuma|qualquer|todo|toda)(?: (?:tipo|especie) de)|(?:nenhum|nenhuma|todo|toda)|nem um (?:pouco|pouquinho|minuto|segundo) de|nem|zero de) (?:demora|demorar|atraso|atrasar)|(?:demora|atraso) (?:zero|nenhuma|nenhum|alguma nao|algum nao|qualquer nao)|(?:demora|atraso) (?:eu )?(?:nao (?:aceito|quero|gosto(?: de)?)|detesto|dispenso|odeio)|(?:demora|atraso) de jeito nenhum|de jeito nenhum (?:demora|demorar|atraso|atrasar)|(?:demora|atraso) nao(?=\\s*(?:,|\\?|!|$|ta\\b|viu\\b|por favor\\b)))\\b`,
  );
  if (instrucaoDemora.test(n)) {
    const resto = n
      .replace(new RegExp(instrucaoDemora.source, "g"), " ")
      .replace(/\s+/g, " ")
      .trim();
    // Julga o resto pela regra inteira (guardas incluídas), não só
    // pelos padrões: resto que é negação/condicional/loja não vira
    // pergunta só por acompanhar uma instrução.
    return detectarPerguntaDemora(resto);
  }
  return PADROES_PERGUNTA_DEMORA.some((p) => p.test(n));
}

// ---------------------------------------------------------------------------
// Tempo prometido configurado ("40-60 minutos", "50 minutos", "1 hora"...)
// ---------------------------------------------------------------------------

export const TEMPO_PROMETIDO_PADRAO_DELIVERY: TempoPrometido = {
  minMinutos: 40,
  maxMinutos: 60,
};
export const TEMPO_PROMETIDO_PADRAO_RETIRADA: TempoPrometido = {
  minMinutos: 20,
  maxMinutos: 30,
};

type LadoTempo = {
  valor: number;
  /** Unidade declarada no lado; null = herda do outro lado (ou minutos). */
  unidade: "h" | "min" | null;
  /** Minutos colados depois da hora: "1h30", "1h30min", "1 hora e meia". */
  restoMinutos: number | null;
  /** "meia hora" = 30, valor fechado. */
  minutosFixo: number | null;
};

/** Um lado de faixa: "40", "60 minutos", "1h30", "1h30min", "meia hora". */
function analisarLadoTempo(lado: string): LadoTempo | null {
  const t = lado.trim();
  if (t === "meia hora") {
    return { valor: 0, unidade: "h", restoMinutos: null, minutosFixo: 30 };
  }
  const m = t.match(
    /^(\d+(?:[.,]\d+)?)\s*(horas?|h|minutos?|min)?(?:\s+e\s+(meia|\d{1,2})(?:\s*(?:minutos?|min))?|\s*(\d{1,2})(?:\s*(?:minutos?|min))?)?$/,
  );
  if (!m) return null;
  const resto = m[3] ?? m[4];
  return {
    valor: Number(m[1].replace(",", ".")),
    unidade: m[2]
      ? m[2] === "h" || m[2] === "hora" || m[2] === "horas"
        ? "h"
        : "min"
      : null,
    restoMinutos:
      resto === undefined ? null : resto === "meia" ? 30 : Number(resto),
    minutosFixo: null,
  };
}

function minutosDoLadoTempo(
  lado: LadoTempo,
  unidadeOutroLado: "h" | "min" | null,
): number | null {
  if (lado.minutosFixo !== null) return lado.minutosFixo;
  // Minutos colados ("1h30") só fazem sentido em hora; sem unidade
  // declarada, o resto já diz que o lado é em horas.
  const unidade =
    lado.unidade ??
    (lado.restoMinutos !== null ? "h" : (unidadeOutroLado ?? "min"));
  if (lado.restoMinutos !== null && unidade !== "h") return null;
  const total = Math.round(
    lado.valor * (unidade === "h" ? 60 : 1) + (lado.restoMinutos ?? 0),
  );
  return total > 0 ? total : null;
}

/**
 * Minutos de um lado da faixa olhando o outro lado inteiro.
 * Número solto (sem unidade) ao lado de um lado com unidade NÃO herda a
 * unidade cegamente: "45 a 1h" é 45–60 (não 60–2700), "1h a 90" é 60–90,
 * "1 a 90 minutos" é 60–90 — número grande ao lado de hora é minutos, e
 * número pequeno ao lado de minutos grandes é hora. A leitura escolhida
 * é a que fica plausível perto do outro lado (menor razão entre os dois
 * valores): preserva "1-2 horas" 60–120, "1,5 a 2 horas" 90–120 e
 * "40-60 minutos" 40–60, e nunca gera prometido de milhares de minutos
 * que esconderia o atrasado. Empate fica com a unidade herdada.
 * Sem unidade em nenhum lado, os dois são minutos ("40-60").
 */
function minutosDoLadoFaixa(lado: LadoTempo, outro: LadoTempo): number | null {
  const outroTemUnidade =
    outro.unidade !== null ||
    outro.restoMinutos !== null ||
    outro.minutosFixo !== null;
  const ehSolto =
    lado.unidade === null &&
    lado.restoMinutos === null &&
    lado.minutosFixo === null;
  if (!ehSolto || !outroTemUnidade) {
    return minutosDoLadoTempo(
      lado,
      outro.unidade ?? (outro.restoMinutos !== null ? "h" : null),
    );
  }
  const minutosOutro = minutosDoLadoTempo(outro, null);
  if (minutosOutro === null || lado.valor <= 0) return null;
  const comoMinutos = Math.round(lado.valor);
  const comoHoras = Math.round(lado.valor * 60);
  if (comoHoras <= 0) return null;
  if (comoMinutos <= 0) return comoHoras;
  const razao = (v: number) =>
    Math.max(v, minutosOutro) / Math.min(v, minutosOutro);
  if (razao(comoMinutos) < razao(comoHoras)) return comoMinutos;
  if (razao(comoHoras) < razao(comoMinutos)) return comoHoras;
  // Empate: herda a unidade do outro lado, como antes.
  const unidadeOutro =
    outro.unidade ??
    (outro.restoMinutos !== null || outro.minutosFixo !== null ? "h" : "min");
  return unidadeOutro === "h" ? comoHoras : comoMinutos;
}

export function parseTempoPrometido(
  texto: string | null | undefined,
): TempoPrometido | null {
  const n = normalizar(String(texto ?? ""));
  if (!n) return null;
  const num = (v: string) => Number(v.replace(",", "."));

  // Faixa: "40-60 minutos", "40/60 minutos", "40 a 60 min", "1-2 horas",
  // "1h30 a 2h", "1h15 a 1h45", "1h30min a 2h", "meia hora a 1 hora",
  // "30 minutos a meia hora", "45min-1h", "45 a 1h", "1h a 90". Cada
  // lado é lido inteiro (minutos colados/meia hora nos DOIS lados —
  // nunca aplicar a unidade do outro lado nos minutos colados:
  // "1h30 a 2h" é 90-120, não 120-1800). Número solto ao lado de hora/
  // minutos é lido pela plausibilidade perto do outro lado
  // (minutosDoLadoFaixa): "45 a 1h" = 45-60, nunca 60-2700.
  const LADO = String.raw`(?:meia hora|\d+(?:[.,]\d+)?\s*(?:horas?|h|minutos?|min)?(?:\s+e\s+(?:meia|\d{1,2}(?:\s*(?:minutos?|min))?)|\s*\d{1,2}(?:\s*(?:minutos?|min))?)?)`;
  const faixa = n.match(
    new RegExp(`(${LADO})\\s*(?:-|\\/|\\bate\\b|\\ba\\b)\\s*(${LADO})`),
  );
  if (faixa) {
    const ladoA = analisarLadoTempo(faixa[1]);
    const ladoB = analisarLadoTempo(faixa[2]);
    if (!ladoA || !ladoB) return null;
    const a = minutosDoLadoFaixa(ladoA, ladoB);
    const b = minutosDoLadoFaixa(ladoB, ladoA);
    if (a === null || b === null) return null;
    return { minMinutos: Math.min(a, b), maxMinutos: Math.max(a, b) };
  }

  // "meia hora" = 30
  if (/\bmeia hora\b/.test(n)) return { minMinutos: 30, maxMinutos: 30 };

  // "1 hora e meia" / "1 hora e 30" / "1h30" / "1,5 hora" / "2 horas"
  const horas = n.match(
    /(\d+(?:[.,]\d+)?)\s*(?:horas?|h)\s*(?:e\s*(meia|\d{1,2})|(\d{1,2}))?/,
  );
  if (horas) {
    let total = num(horas[1]) * 60;
    if (horas[2] === "meia") total += 30;
    else if (horas[2]) total += Number(horas[2]);
    else if (horas[3]) total += Number(horas[3]);
    total = Math.round(total);
    if (total > 0) return { minMinutos: total, maxMinutos: total };
  }

  // "50 minutos" / "50 min" / número solto
  const minutos = n.match(/(\d{1,3})\s*(?:min|minutos?)?\b/);
  if (minutos) {
    const v = Number(minutos[1]);
    if (v > 0) return { minMinutos: v, maxMinutos: v };
  }
  return null;
}

function prometidoDoPedido(
  pedido: PedidoDemoraFonte,
  config: EntradaDemora["configTempos"],
): TempoPrometido {
  const tipo = normalizar(String(pedido.tipoEntrega ?? ""));
  const endereco = normalizar(String(pedido.endereco ?? ""));
  // Mesma convenção da base (pedidos/page.tsx): sem tipoEntrega = retirada;
  // endereco "Retirada na loja"/"Consumo no local" também é retirada/local,
  // mesmo se o tipo vier delivery. Consumo no local usa o tempo de
  // retirada como referência (não há tempo próprio para dine_in).
  const ehRetirada =
    !tipo ||
    tipo === "pickup" ||
    tipo === "retirada" ||
    tipo === "dine_in" ||
    endereco === "retirada na loja" ||
    endereco === "consumo no local";
  if (ehRetirada) {
    return (
      parseTempoPrometido(config?.tempoEntregaRetirada) ??
      TEMPO_PROMETIDO_PADRAO_RETIRADA
    );
  }
  return (
    parseTempoPrometido(config?.tempoEntregaDelivery) ??
    TEMPO_PROMETIDO_PADRAO_DELIVERY
  );
}

// ---------------------------------------------------------------------------
// Cronômetro do pedido
// ---------------------------------------------------------------------------

function parseIsoMs(valor: string | null | undefined): number | null {
  if (!valor || typeof valor !== "string") return null;
  const ts = Date.parse(valor);
  return Number.isFinite(ts) ? ts : null;
}

/**
 * Timestamp no futuro além da tolerância (relógio torto) não é cronômetro:
 * descarta e quem chama tenta a próxima fonte; sem fonte válida, é
 * "sem cronômetro" (silêncio + aviso), nunca decorrido 0 "dentro do tempo".
 * Futuro dentro da tolerância (skew pequeno) conta como agora.
 */
const TOLERANCIA_FUTURO_MS = 5 * 60_000;
function validarPassadoMs(ts: number | null, agoraMs: number): number | null {
  if (ts === null) return null;
  if (ts > agoraMs + TOLERANCIA_FUTURO_MS) return null;
  return Math.min(ts, agoraMs);
}

/** "HH:mm" no fuso da loja -> timestamp. Espelha timestampDeHoraLocal da base. */
function timestampHoraLocal(
  hhmm: string | null | undefined,
  agoraMs: number,
  deslocamentoFusoMinutos: number,
): number | null {
  // Fuso ilegível (NaN/infinito) invalida a fonte "HH:mm": sem medir,
  // nunca afirmar demora/dentro do tempo (só horarioInicio com fuso
  // NaN é sem_cronometro + aviso; fonte ISO não depende do fuso).
  if (!Number.isFinite(deslocamentoFusoMinutos)) return null;
  if (!hhmm || typeof hhmm !== "string") return null;
  const m = hhmm.trim().match(/^(\d{1,2}):(\d{2})/);
  if (!m) return null;
  const hora = Number(m[1]);
  const minuto = Number(m[2]);
  if (hora > 23 || minuto > 59) return null;
  const deslocamentoMs = deslocamentoFusoMinutos * 60_000;
  const agoraLocal = new Date(agoraMs + deslocamentoMs);
  let ts =
    Date.UTC(
      agoraLocal.getUTCFullYear(),
      agoraLocal.getUTCMonth(),
      agoraLocal.getUTCDate(),
      hora,
      minuto,
      0,
    ) - deslocamentoMs;
  // Hora "no futuro" além da tolerância é de ontem (pedido da noite anterior).
  if (ts > agoraMs + 15 * 60_000) ts -= 24 * 60 * 60_000;
  return Number.isFinite(ts) ? ts : null;
}

/** Quando o pedido nasceu (para ordenar e para a janela de finalizados). */
export function nascimentoPedidoMs(
  pedido: PedidoDemoraFonte,
  agoraMs: number,
  deslocamentoFusoMinutos = -180,
): number | null {
  const porCriacao = validarPassadoMs(parseIsoMs(pedido.criadoEm), agoraMs);
  if (porCriacao !== null) return porCriacao;
  if (/^\d{13}$/.test(String(pedido.id))) {
    const ts = validarPassadoMs(Number(pedido.id), agoraMs);
    if (ts !== null) return ts;
  }
  return timestampHoraLocal(pedido.horario, agoraMs, deslocamentoFusoMinutos);
}

/**
 * Início do cronômetro que o cliente sente: entrada na cozinha quando há
 * (preparoIniciadoEm / statusAtualizadoEm em preparo / horarioInicio);
 * senão o nascimento do pedido (novo ainda esperando a cozinha também
 * conta espera — é o tempo que o cliente está aguardando).
 */
export function inicioCronometroMs(
  pedido: PedidoDemoraFonte,
  agoraMs: number,
  deslocamentoFusoMinutos = -180,
): number | null {
  const preparo = validarPassadoMs(
    parseIsoMs(pedido.preparoIniciadoEm),
    agoraMs,
  );
  if (preparo !== null) return preparo;
  if (pedido.status === "em_preparo") {
    const statusEm = validarPassadoMs(
      parseIsoMs(pedido.statusAtualizadoEm),
      agoraMs,
    );
    if (statusEm !== null) return statusEm;
    const inicio = timestampHoraLocal(
      pedido.horarioInicio,
      agoraMs,
      deslocamentoFusoMinutos,
    );
    if (inicio !== null) return inicio;
  }
  return nascimentoPedidoMs(pedido, agoraMs, deslocamentoFusoMinutos);
}

// ---------------------------------------------------------------------------
// Seleção do pedido daquele número
// ---------------------------------------------------------------------------

const STATUS_ATIVOS: ReadonlySet<string> = new Set([
  "novo",
  "em_preparo",
  "agendado",
]);
const STATUS_FINALIZADOS: ReadonlySet<string> = new Set([
  "saiu_entrega",
  "entregue",
  "cancelado",
]);

function pedidoEhDoCliente(
  pedido: PedidoDemoraFonte,
  telefoneCliente: string,
): boolean {
  // Manual: número que a atendente gravou casa mesmo se o pedido nasceu
  // semTelefone (ela gravou depois). Link: telefone do pedido — mas
  // semTelefone não casa pelo telefone solto.
  if (
    telefonesCorrespondem(pedido.telefoneContato, telefoneCliente) ||
    telefonesCorrespondem(pedido.telefoneManual, telefoneCliente)
  ) {
    return true;
  }
  if (pedido.semTelefone) return false;
  return telefonesCorrespondem(pedido.telefone, telefoneCliente);
}

/**
 * Quando o pedido saiu/entregou/cancelou: statusAtualizadoEm (a base grava
 * a cada troca de status) / entregueEm; nascimento só de reserva. É dessa
 * hora que a janela do finalizado conta — pedido criado há 13h que saiu
 * há 10 min continua sendo "o pedido dele" (senão cai no fluxo com link).
 */
export function referenciaFinalizadoMs(
  pedido: PedidoDemoraFonte,
  agoraMs: number,
  deslocamentoFusoMinutos = -180,
): number | null {
  const entregue = validarPassadoMs(parseIsoMs(pedido.entregueEm), agoraMs);
  if (pedido.status === "entregue" && entregue !== null) return entregue;
  const statusEm = validarPassadoMs(
    parseIsoMs(pedido.statusAtualizadoEm),
    agoraMs,
  );
  if (statusEm !== null) return statusEm;
  if (entregue !== null) return entregue;
  return nascimentoPedidoMs(pedido, agoraMs, deslocamentoFusoMinutos);
}

/** Último sinal de vida do ativo (criação/preparo/status), p/ janela. */
function referenciaAtivoMs(
  pedido: PedidoDemoraFonte,
  agoraMs: number,
  fuso: number,
): number | null {
  const candidatos = [
    nascimentoPedidoMs(pedido, agoraMs, fuso),
    validarPassadoMs(parseIsoMs(pedido.preparoIniciadoEm), agoraMs),
    validarPassadoMs(parseIsoMs(pedido.statusAtualizadoEm), agoraMs),
  ].filter((v): v is number => v !== null);
  return candidatos.length ? Math.max(...candidatos) : null;
}

export function selecionarPedidoDemora(
  pedidos: readonly PedidoDemoraFonte[],
  telefoneCliente: string,
  agoraMs: number,
  opcoes?: {
    janelaPedidoFinalizadoHoras?: number;
    deslocamentoFusoMinutos?: number;
  },
): PedidoDemoraFonte | null {
  const fuso = opcoes?.deslocamentoFusoMinutos ?? -180;
  // Janela ilegível (NaN/infinito) cai no padrão 12h, como margem NaN
  // cai em 10: NaN não pode ressuscitar entregue de 48h como assunto.
  // Janela negativa mantém o comportamento: finalizado fica fora.
  const janelaHoras = opcoes?.janelaPedidoFinalizadoHoras;
  const janelaMs =
    (janelaHoras !== undefined && Number.isFinite(janelaHoras)
      ? janelaHoras
      : 12) *
    60 *
    60_000;

  const doCliente = pedidos.filter(
    (p) =>
      !p.isArchived &&
      (STATUS_ATIVOS.has(p.status) || STATUS_FINALIZADOS.has(p.status)) &&
      pedidoEhDoCliente(p, telefoneCliente),
  );
  if (doCliente.length === 0) return null;

  // Prioridade por estado, não só por nascimento — ativo velho/agendado
  // futuro não mascara o pedido certo:
  //  0 novo/em_preparo atual (ou agendado cuja hora já passou, recente)
  //  1 saiu_entrega recente (janela contada da saída)
  //  2 agendado futuro (o mais próximo primeiro)
  //  3 entregue/cancelado recente, agendado sem horário legível
  //  4 ativo esquecido (sem sinal dentro da janela) — só se não há outro;
  //    sozinho ainda responde atrasado + aviso em vez de cair no link.
  // Finalizado fora da janela (da saída/entrega) não entra.
  type Candidato = { pedido: PedidoDemoraFonte; nivel: number; sub: number; ordem: number };
  const candidatos: Candidato[] = [];
  for (const pedido of doCliente) {
    const nascimento = nascimentoPedidoMs(pedido, agoraMs, fuso) ?? 0;
    if (pedido.status === "novo" || pedido.status === "em_preparo") {
      const ref = referenciaAtivoMs(pedido, agoraMs, fuso);
      const atual = ref === null || agoraMs - ref <= janelaMs;
      candidatos.push({ pedido, nivel: atual ? 0 : 4, sub: 0, ordem: nascimento });
    } else if (pedido.status === "agendado") {
      const para = parseIsoMs(pedido.agendadoPara);
      if (para !== null && para > agoraMs) {
        // Mais próximo primeiro: ordem invertida no desempate decrescente.
        candidatos.push({ pedido, nivel: 2, sub: 0, ordem: -para });
      } else if (para !== null && agoraMs - para <= janelaMs) {
        candidatos.push({ pedido, nivel: 0, sub: 1, ordem: nascimento });
      } else if (para !== null) {
        candidatos.push({ pedido, nivel: 4, sub: 1, ordem: nascimento });
      } else {
        candidatos.push({ pedido, nivel: 3, sub: 1, ordem: nascimento });
      }
    } else {
      // saiu_entrega / entregue / cancelado
      const ref = referenciaFinalizadoMs(pedido, agoraMs, fuso);
      if (ref === null || agoraMs - ref > janelaMs) continue;
      candidatos.push({
        pedido,
        nivel: pedido.status === "saiu_entrega" ? 1 : 3,
        sub: 0,
        ordem: ref,
      });
    }
  }
  if (candidatos.length === 0) return null;
  candidatos.sort((a, b) => {
    if (a.nivel !== b.nivel) return a.nivel - b.nivel;
    if (a.sub !== b.sub) return a.sub - b.sub;
    if (b.ordem !== a.ordem) return b.ordem - a.ordem;
    return (b.pedido.numero ?? 0) - (a.pedido.numero ?? 0);
  });
  return candidatos[0].pedido;
}

// ---------------------------------------------------------------------------
// Faixa pelo cronômetro x prometido
// ---------------------------------------------------------------------------

export function classificarFaixaDemora(
  decorridoMinutos: number,
  prometido: TempoPrometido,
  margemPertoMinutos = 10,
): "normal" | "perto" | "atrasado" {
  // Sem medida (NaN/infinito) ou prometido ilegível nunca acalma como
  // "dentro do tempo": classifica atrasado, que reconhece e avisa.
  if (
    !Number.isFinite(decorridoMinutos) ||
    !Number.isFinite(prometido.minMinutos) ||
    !Number.isFinite(prometido.maxMinutos) ||
    prometido.maxMinutos <= 0
  ) {
    return "atrasado";
  }
  // Comparação pelo tempo real (fração de minuto conta): 60:01 com
  // prometido até 60 já passou, não é "perto". Quem chama passa o
  // decorrido preciso; o truncado é só para exibir/registrar.
  if (decorridoMinutos > prometido.maxMinutos) return "atrasado";
  const margem = Number.isFinite(margemPertoMinutos)
    ? Math.max(0, margemPertoMinutos)
    : 10;
  // Faixa configurada ("40-60"): entrou na faixa = perto do fim prometido.
  // Valor único ("50"): perto nos últimos `margemPertoMinutos`.
  const inicioPerto =
    prometido.minMinutos < prometido.maxMinutos
      ? prometido.minMinutos
      : Math.max(0, prometido.maxMinutos - margem);
  return decorridoMinutos >= inicioPerto ? "perto" : "normal";
}

// ---------------------------------------------------------------------------
// Decisão completa
// ---------------------------------------------------------------------------

function silencio(
  faixa: FaixaDemora,
  extra?: Partial<DecisaoDemora>,
): DecisaoDemora {
  return {
    acao: "silencio",
    faixa,
    texto: null,
    avisarAtendente: false,
    motivoAviso: null,
    pedidoId: null,
    numeroPedido: null,
    decorridoMinutos: null,
    prometido: null,
    ...extra,
  };
}

export function decidirDemoraPedido(entrada: EntradaDemora): DecisaoDemora {
  // Relógio injetado ilegível (NaN/infinito) cai no relógio real — nunca
  // mede NaN e classifica como "dentro do tempo".
  const agoraMs =
    entrada.agoraMs !== undefined && Number.isFinite(entrada.agoraMs)
      ? entrada.agoraMs
      : Date.now();
  const fuso = entrada.deslocamentoFusoMinutos ?? -180;
  const insistiu = (entrada.perguntasDemoraAnteriores ?? 0) >= 1;

  // 1) Só responde se perguntar. Sem pergunta, esta área não existe.
  if (!detectarPerguntaDemora(entrada.mensagem)) {
    return silencio("nao_e_pergunta");
  }

  // 2) Atendente assumiu (ou bot pausado): robô quieto, sem aviso novo —
  // ela já está vendo a conversa.
  if (entrada.atendenteAssumiu) {
    return silencio("atendente_assumiu");
  }

  // 3) Pedido daquele número (link ou manual com número gravado).
  const pedido = selecionarPedidoDemora(
    entrada.pedidos,
    entrada.telefoneCliente,
    agoraMs,
    {
      janelaPedidoFinalizadoHoras: entrada.janelaPedidoFinalizadoHoras,
      deslocamentoFusoMinutos: fuso,
    },
  );
  if (!pedido) {
    // Sem pedido andando pode ser pergunta de antes de pedir: não inventa
    // resposta de demora e deixa o fluxo normal seguir.
    return silencio("sem_pedido");
  }

  const base = {
    pedidoId: pedido.id,
    numeroPedido: pedido.numero ?? null,
  };

  // 4) Já saiu: a atendente já informa a saída; robô não repete.
  // Insistiu depois de sair, aí sim deixa aviso (motoboy pode ter atrasado).
  if (pedido.status === "saiu_entrega") {
    return silencio("saiu", {
      ...base,
      avisarAtendente: insistiu,
      motivoAviso: insistiu ? "insistencia_apos_saida" : null,
    });
  }

  // 5) Entregue: nada a informar de demora. Insistência vira aviso
  // (pode ser "não chegou" — quem resolve é a atendente, não o robô).
  if (pedido.status === "entregue") {
    return silencio("entregue", {
      ...base,
      avisarAtendente: insistiu,
      motivoAviso: insistiu ? "insistencia_apos_entrega" : null,
    });
  }

  // 6) Cancelado: robô não promete nada; atendente olha.
  if (pedido.status === "cancelado") {
    return silencio("cancelado", {
      ...base,
      avisarAtendente: true,
      motivoAviso: "pedido_cancelado",
    });
  }

  // 7) Agendado que ainda não chegou a hora: não está sendo preparado.
  if (pedido.status === "agendado") {
    const agendadoParaMs = parseIsoMs(pedido.agendadoPara);
    if (agendadoParaMs !== null && agendadoParaMs > agoraMs) {
      return {
        acao: "responder",
        faixa: "agendado",
        texto: TEXTO_DEMORA_AGENDADO_PENDENTE_APROVACAO,
        avisarAtendente: insistiu,
        motivoAviso: insistiu ? "insistencia" : null,
        ...base,
        decorridoMinutos: null,
        prometido: null,
      };
    }
    // Hora do agendamento passou e não entrou: cai no cálculo normal
    // abaixo, com o cronômetro contando desde o horário agendado.
    if (agendadoParaMs !== null) {
      const prometido = prometidoDoPedido(pedido, entrada.configTempos);
      // Classifica pelo tempo real; truncado só para registrar.
      const decorridoPreciso = Math.max(0, (agoraMs - agendadoParaMs) / 60_000);
      const decorridoMinutos = Math.floor(decorridoPreciso);
      return responderPorFaixa(
        classificarFaixaDemora(
          decorridoPreciso,
          prometido,
          entrada.margemPertoMinutos,
        ),
        { ...base, decorridoMinutos, prometido, insistiu },
      );
    }
    // Agendado sem horário legível: não dá pra dizer que tá preparando nem
    // que tá atrasado. Silêncio + aviso pra atendente olhar.
    return silencio("agendado", {
      ...base,
      avisarAtendente: true,
      motivoAviso: "agendado_sem_horario",
    });
  }

  // 8) Novo / na cozinha: cronômetro x tempo prometido configurado.
  const prometido = prometidoDoPedido(pedido, entrada.configTempos);
  const inicioMs = inicioCronometroMs(pedido, agoraMs, fuso);
  // Classifica pelo tempo real (60:01 já passou do prometido 60);
  // decorridoMinutos truncado é só para registrar/exibir.
  const decorridoPreciso =
    inicioMs === null ? null : Math.max(0, (agoraMs - inicioMs) / 60_000);
  const decorridoMinutos =
    decorridoPreciso === null ? null : Math.floor(decorridoPreciso);

  if (decorridoMinutos === null) {
    // Sem cronômetro legível (ou só timestamp no futuro além da tolerância)
    // não afirma "dentro do tempo" sem ter medido: silêncio + aviso pra
    // atendente olhar. Nunca inventa tempo nem manda link (integração:
    // faixa sem_cronometro não cai no fluxo normal).
    return silencio("sem_cronometro", {
      ...base,
      avisarAtendente: true,
      motivoAviso: "sem_cronometro",
      prometido,
    });
  }

  return responderPorFaixa(
    classificarFaixaDemora(
      decorridoPreciso ?? Number.NaN,
      prometido,
      entrada.margemPertoMinutos,
    ),
    { ...base, decorridoMinutos, prometido, insistiu },
  );
}

function responderPorFaixa(
  faixa: "normal" | "perto" | "atrasado",
  ctx: {
    pedidoId: string;
    numeroPedido: number | null;
    decorridoMinutos: number;
    prometido: TempoPrometido;
    insistiu: boolean;
  },
): DecisaoDemora {
  const texto =
    faixa === "normal"
      ? TEXTO_DEMORA_NORMAL
      : faixa === "perto"
        ? TEXTO_DEMORA_PERTO
        : TEXTO_DEMORA_ATRASADO;
  // Atrasado sempre avisa. Normal/perto só avisa se insistiu (2ª pergunta).
  const avisarAtendente = faixa === "atrasado" || ctx.insistiu;
  return {
    acao: "responder",
    faixa,
    texto,
    avisarAtendente,
    motivoAviso: !avisarAtendente
      ? null
      : faixa === "atrasado"
        ? "atrasado"
        : "insistencia",
    pedidoId: ctx.pedidoId,
    numeroPedido: ctx.numeroPedido,
    decorridoMinutos: ctx.decorridoMinutos,
    prometido: ctx.prometido,
  };
}
