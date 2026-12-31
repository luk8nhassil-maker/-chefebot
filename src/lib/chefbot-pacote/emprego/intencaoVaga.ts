/**
 * Emprego — detecção de intenção de vaga no WhatsApp (pacote ChefBot, área 10).
 *
 * Regra aprovada por Lucas (2026-12-30): reconhecer "tão precisando de
 * alguém pra trabalhar?", "tem vaga?" e parecidas regionais; o WhatsApp
 * manda o link DIRETO do formulário Trabalhe conosco (sem link de pedido).
 * Só emprego — fornecedor NÃO entra aqui.
 *
 * Módulo puro e testável: nenhuma chamada de rede, nenhum envio real.
 * A integração (área 12) chama `detectarIntencaoVaga` antes do fluxo de
 * pedido e, se positivo, responde `respostaWhatsappVaga(...)` uma vez,
 * sem entrar na sequência de link do cardápio e sem contar insistência
 * de pedido.
 */

/**
 * Link direto do formulário. Domínio oficial já usado pelo bot
 * (LINK_CARDAPIO_DIGITAL em src/lib/bot.ts = chefedapizza.com.br/cardapio);
 * a âncora #trabalhe-conosco é a seção do formulário dentro do cardápio
 * (componente FormularioTrabalheConosco renderiza id="trabalhe-conosco").
 * Nenhum domínio novo inventado.
 */
export const LINK_TRABALHE_CONOSCO =
  "https://chefedapizza.com.br/cardapio#trabalhe-conosco";

export interface ResultadoIntencaoVaga {
  ehVaga: boolean;
  /** Motivo legível p/ log/painel, ex.: "tem-vaga", "quer-trabalhar". */
  motivo: string | null;
  /** Trecho normalizado que casou (sem nome/número), p/ depuração. */
  termo: string | null;
}

const NAO: ResultadoIntencaoVaga = { ehVaga: false, motivo: null, termo: null };

/** Minúsculas, sem acento/pontuação, letras repetidas 3+ colapsadas. */
export function normalizarTextoVaga(texto: string): string {
  return String(texto ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/(.)\1{2,}/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

/** Distância de edição simples (erro pequeno de escrita). */
function distancia(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > 2) return 99;
  const dp = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
  }
  return dp[m][n];
}

/** Token igual ou com 1 erro de escrita (só p/ palavras de 5+ letras). */
function tokenParece(token: string, alvo: string): boolean {
  if (token === alvo) return true;
  if (alvo.length < 5 || token.length < 4) return false;
  return distancia(token, alvo) <= 1;
}

/** Cargo/gente no singular E no plural, no mesmo slot (reauditoria 6
 *  item 2): "estão selecionando funcionários / admitindo entregadores /
 *  fichando entregadores" é candidato igual ao singular. Objeto de
 *  pedido/cardápio continua fora ("selecionando pedido/sabores" não
 *  casa: o objeto precisa ser gente/cargo). */
const CARGOS =
  "copeiros|copeiras|cumins|faxineiros|faxineiras|masseiros|masseiras|salgadeiros|salgadeiras|confeiteiros|confeiteiras|saladeiros|saladeiras|lavadores de pratos|lavadoras de pratos|operadores de caixa|operadoras de caixa|estoquistas|repositores|repositoras|churrasqueiros|churrasqueiras|baristas|sushimans|sushiwomans|montadores de pizza|montadoras de pizza|fritadores|fritadoras|assadores|assadoras|esfiheiros|esfiheiras|ajudantes gerais|auxiliares gerais|chefes de cozinha|gerentes|supervisores|supervisoras|encarregados|encarregadas|merendeiros|merendeiras|cantineiros|cantineiras|forneiros|forneiras|padeiros|padeiras|ajudantes de forno|auxiliares de forno|operadores de forno|operadoras de forno|pizzaiolos|pizzaiolas|entregadores|entregadoras|motoboys|atendentes|garcons|garconetes|cozinheiros|cozinheiras|chapeiros|chapeiras|auxiliares|ajudantes|caixas|balconistas|funcionarios|funcionarias|aprendizes|estagiarios|estagiarias|pessoas|copeiro|copeira|cumim|faxineiro|faxineira|masseiro|masseira|salgadeiro|salgadeira|confeiteiro|confeiteira|saladeiro|saladeira|lavador de pratos|lavadora de pratos|operador de caixa|operadora de caixa|estoquista|repositor|repositora|churrasqueiro|churrasqueira|barista|sushiman|sushiwoman|montador de pizza|montadora de pizza|fritador|fritadora|assador|assadora|esfiheiro|esfiheira|ajudante geral|auxiliar geral|chefe de cozinha|gerente|supervisor|supervisora|encarregado|encarregada|merendeiro|merendeira|cantineiro|cantineira|forneiro|forneira|padeiro|padeira|ajudante de forno|auxiliar de forno|operador de forno|operadora de forno|pizzaiolo|pizzaiola|entregador|entregadora|motoboy|atendente|garcom|garconete|cozinheiro|cozinheira|chapeiro|chapeira|auxiliar|ajudante|caixa|balconista|funcionario|funcionaria|aprendiz|estagiario|estagiaria|pessoa|alguem|gente";
/** Cargo de verdade depois de "vaga de/pra": sem pessoa/alguém/gente —
 *  "vaga pra gente almoçar/sentar" é reserva, não vaga-de-cargo.
 *  Plural de cargo conta ("vaga pra 2 entregadores" é vaga); plural de
 *  gente não ("vaga pra 10 pessoas" continua reserva). */
const CARGOS_VAGA =
  "copeiros|copeiras|cumins|faxineiros|faxineiras|masseiros|masseiras|salgadeiros|salgadeiras|confeiteiros|confeiteiras|saladeiros|saladeiras|lavadores de pratos|lavadoras de pratos|operadores de caixa|operadoras de caixa|estoquistas|repositores|repositoras|churrasqueiros|churrasqueiras|baristas|sushimans|sushiwomans|montadores de pizza|montadoras de pizza|fritadores|fritadoras|assadores|assadoras|esfiheiros|esfiheiras|ajudantes gerais|auxiliares gerais|chefes de cozinha|gerentes|supervisores|supervisoras|encarregados|encarregadas|merendeiros|merendeiras|cantineiros|cantineiras|forneiros|forneiras|padeiros|padeiras|ajudantes de forno|auxiliares de forno|operadores de forno|operadoras de forno|pizzaiolos|pizzaiolas|entregadores|entregadoras|motoboys|atendentes|garcons|garconetes|cozinheiros|cozinheiras|chapeiros|chapeiras|auxiliares|ajudantes|caixas|balconistas|funcionarios|funcionarias|aprendizes|estagiarios|estagiarias|copeiro|copeira|cumim|faxineiro|faxineira|masseiro|masseira|salgadeiro|salgadeira|confeiteiro|confeiteira|saladeiro|saladeira|lavador de pratos|lavadora de pratos|operador de caixa|operadora de caixa|estoquista|repositor|repositora|churrasqueiro|churrasqueira|barista|sushiman|sushiwoman|montador de pizza|montadora de pizza|fritador|fritadora|assador|assadora|esfiheiro|esfiheira|ajudante geral|auxiliar geral|chefe de cozinha|gerente|supervisor|supervisora|encarregado|encarregada|merendeiro|merendeira|cantineiro|cantineira|forneiro|forneira|padeiro|padeira|ajudante de forno|auxiliar de forno|operador de forno|operadora de forno|pizzaiolo|pizzaiola|entregador|entregadora|motoboy|atendente|garcom|garconete|cozinheiro|cozinheira|chapeiro|chapeira|auxiliar|ajudante|caixa|balconista|funcionario|funcionaria|aprendiz|estagiario|estagiaria";

/** Parente no possessivo (reauditoria 22): currículo/veículo do meu
 *  filho, da minha filha/esposa, moto do meu irmão/pai — mesmo slot
 *  de posse em retorno ausente e veículo declarado. */
const PARENTES_POSSE =
  "filha|filho|esposa|marido|mulher|esposo|irmao|irma|mae|pai|sobrinho|sobrinha|primo|prima|tio|tia|neto|neta|avo|cunhado|cunhada|sogro|sogra|namorado|namorada|companheiro|companheira|genro|nora";
/** Currículo com possessivo ou de parente: meu currículo, currículo
 *  da minha filha, currículo do meu filho (reauditoria 22 item 1). */
const CURRICULO_POSSE = `(?:(?:o\\s+meu|meu|o|esse|este)\\s+)?curriculos?(?:\\s+(?:do|da|de)\\s+(?:(?:meu|minha)\\s+)?(?:${PARENTES_POSSE}))?`;
const RETORNO_CURRICULO =
  "retorno|resposta|noticias|noticia|novidades|novidade|ligacao|contato|posicao";
/** Veículo declarado por posse/empréstimo (reauditoria 22 item 1):
 *  tenho (uma) bike/bicicleta/moto/carro (própria/emprestada), minha
 *  bike tá boa/é própria, uso/ando de moto do meu irmão, moto
 *  emprestada/do meu pai, só bicicleta. Sem veículo declarado,
 *  "posso fazer as entregas aí?" continua fora. */
const VEICULO_DECLARADO = `(?:tenho\\s+(?:habilitacao|cnh|experiencia(?:\\s+(?:com|de|em)\\s+(?:entregas?|delivery|entregador|motoboy))?|carteira(?:\\s+de\\s+(?:motorista|moto|habilitacao))?)\\s+e\\s+(?:uma\\s+|um\\s+)?(?:bike|bicicleta|moto|carro|biz|pop|scooter)|(?:a\\s+|o\\s+)?(?:bike|bicicleta|moto|carro|biz|pop|scooter)\\s+(?:e|eh)\\s+(?:minha|meu|propria|proprio)|(?:so\\s+tenho|tenho\\s+so|tenho)\\s+(?:uma\\s+|um\\s+)?(?:bike|bicicleta|moto|carro|biz|pop|scooter)(?:\\s+(?:propria|proprio|emprestada|emprestado|nova|novo|boa|bom))?|(?:minha|meu)\\s+(?:bike|bicicleta|moto|carro|biz|pop|scooter)(?:\\s+(?:ta|esta|e))?(?:\\s+(?:boa|bom|nova|novo|propria|proprio|emprestada|emprestado))?|(?:uso|usando|ando\\s+de|ando)\\s+(?:a\\s+|o\\s+|uma\\s+|um\\s+)?(?:bike|bicicleta|moto|carro|biz|pop|scooter)(?:\\s+(?:do|da|de)\\s+(?:meu|minha)\\s+(?:${PARENTES_POSSE}))?|(?:a\\s+|o\\s+)?(?:bike|bicicleta|moto|carro|biz|pop|scooter)\\s+(?:e\\s+|ta\\s+|esta\\s+)?(?:emprestada|emprestado|propria|proprio|(?:do|da|de)\\s+(?:meu|minha)\\s+(?:${PARENTES_POSSE}))|(?:bike|bicicleta|moto|carro|biz|pop|scooter)\\s+(?:do|da|de)\\s+(?:meu|minha)\\s+(?:${PARENTES_POSSE})|so\\s+(?:uma\\s+|um\\s+)?(?:bike|bicicleta|moto|carro|biz|pop|scooter))`;
/** Modal + ação de entrega no mesmo slot veículo: posso/consigo/dá
 *  pra/serve (pra) entregar, fazer (a/as) entrega(s), ser
 *  entregador — teste sem cargo continua fora. */
const ACAO_ENTREGA_VEICULO = `(?:posso|consigo|da\\s+pra|serve(?:\\s+pra)?|pode)\\s+(?:fazer\\s+(?:a\\s+|as\\s+|uma\\s+|umas\\s+)?entregas?|entregar|ser\\s+(?:entregador|entregadora|motoboy))`;
/** Quem trabalha/entra/começa/for contratado (reauditoria 22
 *  item 1): registro pra quem..., registram quem... — mesmo slot
 *  de vínculo de carteira assinada. */
const QUEM_TRABALHA = `(?:quem\\s+(?:trabalha|trabalham|trabalhando|ta\\s+trabalhando|esta\\s+trabalhando|entra|entrar|entrou|comeca|comecar|comecou|for\\s+(?:contratado|contratada|admitido|admitida|fichado|fichada|registrado|registrada)|e\\s+(?:contratado|contratada|admitido|admitida)))`;

/** Profissão singular da casa / atividade interna (reauditoria 23
 *  item 1): sou garçom/pizzaiolo/cozinheiro/entregador/atendente/
 *  chapeiro, trabalho de garçom, faço faxina/limpeza em cozinha —
 *  com a âncora seca "(vocês) precisam aí?" (sem "tão") é candidato
 *  igual "sou garçom, tão precisando aí?". Singular de propósito:
 *  coletivo/plural de serviço ("nossa equipe faz faxina / vendemos
 *  farinha / a gente atende restaurantes, precisam aí?") continua
 *  barrado pelo fornecedor antes das frases fortes. */
const CARGOS_CASA_SINGULAR =
  "masseiro|masseira|salgadeiro|salgadeira|confeiteiro|confeiteira|saladeiro|saladeira|lavador de pratos|lavadora de pratos|operador de caixa|operadora de caixa|estoquista|repositor|repositora|churrasqueiro|churrasqueira|barista|sushiman|sushiwoman|montador de pizza|montadora de pizza|fritador|fritadora|assador|assadora|esfiheiro|esfiheira|ajudante geral|auxiliar geral|chefe de cozinha|gerente|supervisor|supervisora|encarregado|encarregada|merendeiro|merendeira|cantineiro|cantineira|forneiro|forneira|padeiro|padeira|ajudante de forno|auxiliar de forno|operador de forno|operadora de forno|pizzaiolo|pizzaiola|entregador|entregadora|motoboy|atendente|garcom|garconete|cozinheiro|cozinheira|chapeiro|chapeira|auxiliar de cozinha|auxiliar|ajudante de cozinha|ajudante|caixa|balconista|funcionario|funcionaria|aprendiz|estagiario|estagiaria|faxineiro|faxineira|copeiro|copeira|cumim|diarista";
/** Experiência com anos interveniente (reauditoria 24 item 1):
 *  tenho 3 anos de experiência como pizzaiolo / de garçom e tenho
 *  experiência de 3 anos como pizzaiolo — mesmo slot de tenho
 *  experiência de pizzaiolo. Sei fazer/montar pizza idem (monto
 *  pizza já entrava). */
/** Experiência/trabalho em local da casa (reauditoria 25 item 1):
 *  tenho experiência em/de pizzaria, sou experiente em restaurante,
 *  já trabalhei (3 anos) em lanchonete/bar/cozinha/forno, trabalho
 *  em pizzaria faz 3 anos — mesmo slot de profissão da casa que
 *  recebe a âncora precisam/precisa/precisando aí, nas duas ordens.
 *  Local singular/plural só com em/de/na/no/numa (experiência e
 *  passado) e singular no presente: "trabalho com pizzarias/
 *  restaurantes" (fornecedor) não entra — sem "com" + local, e
 *  curso/escola fora do slot. Passado pelado sem âncora continua
 *  fora (o slot só dispara com a âncora). Local de comida vizinho
 *  (reauditoria 26 item 1: hamburgueria/padaria/pastelaria/
 *  marmitaria/espetaria/açaiteria/sorveteria/cafeteria/rotisseria/
 *  delivery) entra no mesmo slot, igual pizzaria/restaurante. */
const LOCAIS_CASA =
  "pizzarias?|restaurantes?|lanchonetes?|hamburguerias?|padarias?|pastelarias?|marmitarias?|espetarias?|acaiterias?|sorveterias?|cafeterias?|rotisserias?|esfiharias?|churrascarias?|confeitarias?|docerias?|bares|bar|cozinhas?|fornos?|delivery";
const LOCAIS_CASA_SINGULAR =
  "pizzaria|restaurante|lanchonete|hamburgueria|padaria|pastelaria|marmitaria|espetaria|acaiteria|sorveteria|cafeteria|rotisseria|esfiharia|churrascaria|confeitaria|doceria|bar|cozinha|forno|delivery";
/** Função interna da casa (reauditoria 26 item 1): balcão/caixa/
 *  entrega(s)/atendendo mesa/clientes/atendimento ao público no
 *  MESMO slot de experiência/trabalho em local — tenho experiência
 *  no balcão/no caixa/na entrega/atendendo mesa, já trabalhei no
 *  balcão/com entregas/atendendo clientes/com atendimento ao
 *  público, trabalho no caixa/na entrega/atendendo mesa, sou
 *  experiente no balcão, 2 anos no caixa + precisam aí, nas duas
 *  ordens. Sem atravessar negação (ocorrência negada/segmento
 *  temperado), passado pelado sem âncora nem fornecedor
 *  "trabalho com entrega pra pizzarias" (destino B2B barra antes). */
/** Função em gerúndio comum + objeto, POR CONSTRUÇÃO (reauditoria
 *  28 item 2): tenho experiência/já trabalhei/trabalho + gerúndio
 *  de função interna qualquer (fritando pastel, lavando louça,
 *  limpando o salão, despachando/conferindo/recebendo pedidos,
 *  repondo mercadoria, organizando o estoque, fechando o caixa,
 *  cozinhando, entregando pizza e o próximo gerúndio comum) +
 *  âncora precisam aí é candidato sem depender de lista fechada
 *  de gerúndios. Gerúndio de oferta de fornecedor/serviço externo
 *  no presente (vendendo/fornecendo/distribuindo/abastecendo/
 *  dedetizando/consertando/instalando/pintando/fotografando/
 *  filmando/criando sites/gerenciando redes…) fica fora do slot
 *  genérico: vendendo/entregando/fazendo/cuidando/gerenciando só
 *  entram com objeto da casa (vendendo/entregando pizza, fazendo
 *  massa, cuidando do forno), e destino de clientela (pra
 *  pizzarias/lojas/clientela) continua barrado antes no
 *  SINAL_FORNECEDOR. Passado fechado (já trabalhei/trabalhava)
 *  aceita gerúndio qualquer: experiência passada em outra área
 *  + precisam aí é candidato, não pitch. Negação derruba pelo
 *  motivo negável, passado pelado sem âncora não dispara e
 *  curso/escola ao lado barram pelo motivo central. */
const OBJETO_CASA_GERUNDIO =
  "pizzas?|massas?|lanches?|salgados?|pasteis|pastel|frangos?|pedidos?|caixa|salao|cozinha|forno|balcao|mesas?|clientes?|publico|telefone|whatsapp|estoque|mercadorias?|loucas?|pratos?|delivery|entregas?|comida|alimentos?|bebidas?|doces?|bolos?|esfihas?|hamburgueres|hamburguer|marmitas?|refeicoes|almoco|janta|cafe|suco|acai|sorvete|pano|roupas?|cartao";
const OBJETO_GERUNDIO =
  "(?:\\s+(?:o|a|os|as|um|uma|uns|umas|meu|minha|meus|minhas)\\s+(?!(?:precisam|precisa|precisando)\\b)[a-z]+|\\s+(?!(?:precisam|precisa|precisando|curso|festa|nao|pra|para|pro|com)\\b)[a-z]+)?(?:\\s+(?:de|do|da|dos|das|no|na|nos|nas|em)\\s+(?:o\\s+|a\\s+|os\\s+|as\\s+)?[a-z]+)?";
const GERUNDIO_FORA_DO_SLOT =
  "vendendo|fornecendo|distribuindo|abastecendo|dedetizando|higienizando|consertando|reparando|instalando|pintando|reformando|fotografando|filmando|gravando|editando|criando|desenvolvendo|gerenciando|administrando|recrutando|treinando|capacitando|selecionando|formando|prestando|oferecendo|representando|transportando|alugando|imprimindo|confeccionando|captando|divulgando|afiando|costurando|fazendo|cuidando|mexendo|levando|entregando|procurando|buscando|esperando|passando|chegando|indo|vindo|ficando|estando|trabalhando|precisando|querendo|tentando|pensando|olhando|falando|conversando|estudando|aprendendo|ensinando|dando";
const FUNCAO_GERUNDIO_CASA = `(?:(?:vendendo|entregando|fazendo|cuidando|gerenciando|administrando|mexendo|levando|trazendo|servindo|atendendo|montando|preparando|abrindo|anotando|tirando|passando)\\s+(?:o\\s+|a\\s+|os\\s+|as\\s+|um\\s+|uma\\s+|do\\s+|da\\s+|de\\s+)?(?:${OBJETO_CASA_GERUNDIO})|(?!(?:${GERUNDIO_FORA_DO_SLOT})\\b)[a-z]{3,}ndo${OBJETO_GERUNDIO})`;
const FUNCAO_GERUNDIO_PASSADO = `(?:(?!(?:procurando|buscando|esperando|chegando|indo|vindo|ficando|estando|trabalhando|precisando|querendo|tentando|estudando|dando)\\b)[a-z]{3,}ndo${OBJETO_GERUNDIO})`;
const FUNCAO_INTERNA_CASA = `(?:(?:no|na|em|de)\\s+(?:balcao|caixa|entrega|entregas|delivery|salao|telefone|montagem(?:\\s+de\\s+pizzas?)?)|com\\s+(?:entregas?|pedidos?(?:\\s+no\\s+balcao)?|telefone|atendimento(?:\\s+ao\\s+publico)?|publico)|atendendo\\s+(?:no\\s+|na\\s+)?(?:mesas?|clientes?|publico|balcao|telefone|pedidos?)|servindo\\s+(?:mesas?|clientes?|publico)|(?:montando|preparando|assando)\\s+(?:pizzas?|massa(?:\\s+de\\s+pizza)?)|abrindo\\s+massa(?:\\s+de\\s+pizza)?|(?:anotando|tirando)\\s+pedidos?|atendimento\\s+ao\\s+publico|${FUNCAO_GERUNDIO_CASA})`;
/** Local comum qualquer (reauditoria 27 item 2), por construção:
 *  experiência/trabalhei/trabalho em <local> + âncora precisam aí
 *  é candidato sem depender de lista fechada (mercado/açougue/
 *  food truck/conveniência/farmácia/loja de roupa e o próximo
 *  local comum). Singular (plural = carteira de fornecedor,
 *  "trabalho em pizzarias/mercados" não entra), fora curso/
 *  escola/faculdade (formação, não emprego) e casa/festa.
 *  O slot só dispara com a âncora precisam/precisa/precisando
 *  aí: passado pelado sem âncora continua fora, negação derruba
 *  pelo motivo negável e pitch de fornecedor (trabalho com
 *  pizzarias, trabalho em <local> com dedetização/vendendo
 *  bebidas + precisam aí) barra antes no SINAL_FORNECEDOR. */
const LOCAL_GENERICO_CASA =
  "(?!(?:curso|cursos|escola|escolas|faculdade|universidade|treinamento|aula|aulas|casa|festa|festas|salao de festa|dedetizacao|manutencao|instalacao|pintura|reforma|fotografia|marketing|divulgacao|publicidade|propaganda|contabilidade|consultoria|seguranca|transporte|aluguel|locacao|distribuicao|logistica|eletrica|hidraulica|climatizacao|refrigeracao|jardinagem|portaria|lavanderia|recrutamento|gestao)\\b)(?:[a-z]{2,}[^s\\s]|[a-z])(?:\\s+(?:de|da|do|das|dos)\\s+[a-z]+)?";
/** Cargo da casa QUALQUER, por construção (reauditoria 29 item 1):
 *  sou/trabalho como/tenho experiência como <cargo> + precisam aí
 *  é candidato sem depender de lista fechada (masseiro era o cargo
 *  central que faltava; o próximo cargo comum entra pelo mesmo
 *  slot). Profissão externa/serviço/fornecedor/cliente/família
 *  fica fora do slot genérico: sou eletricista/encanador/pintor/
 *  vendedor/cliente + precisam aí continua fora (sou externa +
 *  tem vaga continua candidato pelas frases fortes) e negação
 *  derruba pelo motivo negável. */
const CARGO_EXTERNO_FORA =
  "eletricista|encanador|pintor|pintora|pedreiro|marceneiro|serralheiro|vidraceiro|chaveiro|jardineiro|mecanico|borracheiro|funileiro|gesseiro|azulejista|soldador|torneiro|tapeceiro|estofador|tecnico|tecnica|instalador|instaladora|dedetizador|dedetizadora|fotografo|fotografa|videomaker|designer|programador|programadora|desenvolvedor|desenvolvedora|contador|contadora|advogado|advogada|professor|professora|corretor|corretora|consultor|consultora|gestor|gestora|vendedor|vendedora|representante|fornecedor|fornecedora|distribuidor|distribuidora|revendedor|revendedora|promotor|promotora|influencer|influenciador|influenciadora|freelancer|autonomo|autonoma|empresario|empresaria|comerciante|lojista|dono|dona|proprietario|proprietaria|socio|socia|cliente|vizinho|vizinha|amigo|amiga|conhecido|conhecida|parente|irmao|irma|filho|filha|mae|pai|esposa|marido|mulher|namorado|namorada|primo|prima|tio|tia|sobrinho|sobrinha|taxista|mototaxista|uber|baba|domestica|cuidador|cuidadora|enfermeiro|enfermeira|medico|medica|dentista|farmaceutico|farmaceutica|veterinario|veterinaria|arquiteto|arquiteta|engenheiro|engenheira|jornalista|locutor|locutora|treinador|treinadora|recrutador|recrutadora|publicitario|publicitaria|equipe|agencia|empresa|firma|grupo|cooperativa|time|uma|um|segunda|terca|quarta|quinta|sexta|sabado|domingo|hoje|amanha|noite|dia|tarde|manha|madrugada|social|marketing";
const CARGO_GENERICO_CASA = `(?!(?:${CARGO_EXTERNO_FORA})(?:e?s)?\\b)[a-z]{3,}(?:\\s+(?:de|do|da|dos|das)\\s+(?!(?:precisam|precisa|precisando|ai|hoje|agora)\\b)[a-z]+(?:\\s+(?!(?:precisam|precisa|precisando|ai|hoje|agora)\\b)[a-z]+)?|\\s+(?:geral|administrativo|administrativa))?`;
/** Escola/colégio/faculdade como LOCAL DE TRABALHO (reauditoria 29
 *  menor, decisão consistente): experiência/trabalho em escola
 *  (merendeira, cantina) + precisam aí é emprego real, igual
 *  experiência cozinhando na escola; escola DE culinária/
 *  gastronomia/pizzaria e curso continuam formação, fora do slot
 *  (sinal de curso abaixo barra o gerúndio na escola de culinária). */
const LOCAL_ESCOLA_TRABALHO =
  "(?:escolas?|colegios?|faculdades?|universidades?|creches?)(?!\\s+(?:de|da|do)\\s+(?:culinaria|gastronomia|pizzaria|hamburgueria|cozinha|confeitaria|panificacao|ingles|musica|danca|artes|informatica|idiomas?)\\b)";
const LOCAL_ESCOLA_TRABALHO_SINGULAR =
  "(?:escola|colegio|faculdade|universidade|creche)(?!\\s+(?:de|da|do)\\s+(?:culinaria|gastronomia|pizzaria|hamburgueria|cozinha|confeitaria|panificacao|ingles|musica|danca|artes|informatica|idiomas?)\\b)";
const ANOS_EXP =
  "(?:\\d+|um|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|muitos|varios)";
const EXPERIENCIA_LOCAL_CASA = `(?:(?:tenho|temos)\\s+(?:${ANOS_EXP}\\s+anos\\s+(?:de\\s+)?)?experiencia(?:\\s+de\\s+${ANOS_EXP}\\s+anos)?\\s+(?:trabalhando\\s+)?(?:em|de|na|no|numa|num)\\s+(?:uma\\s+|um\\s+)?(?:(?:${LOCAIS_CASA}|${LOCAL_ESCOLA_TRABALHO}|${LOCAL_GENERICO_CASA}))|experiencia\\s+(?:trabalhando\\s+)?(?:em|de|na|no|numa|num)\\s+(?:uma\\s+|um\\s+)?(?:(?:${LOCAIS_CASA}|${LOCAL_ESCOLA_TRABALHO}|${LOCAL_GENERICO_CASA}))(?:\\s+(?:eu\\s+)?tenho)?|(?:sou|somos)\\s+experientes?\\s+(?:em|de|na|no|numa|num)\\s+(?:uma\\s+|um\\s+)?(?:(?:${LOCAIS_CASA}|${LOCAL_ESCOLA_TRABALHO}|${LOCAL_GENERICO_CASA}))|experientes?\\s+(?:em|de|na|no|numa|num)\\s+(?:uma\\s+|um\\s+)?(?:(?:${LOCAIS_CASA}|${LOCAL_ESCOLA_TRABALHO}|${LOCAL_GENERICO_CASA}))|(?:ja\\s+)?(?:trabalhei|trabalhava|trabalhamos)\\s+(?:(?:por\\s+)?${ANOS_EXP}\\s+anos\\s+|anos\\s+)?(?:em|na|no|numa|num)\\s+(?:uma\\s+|um\\s+)?(?:(?:${LOCAIS_CASA}|${LOCAL_ESCOLA_TRABALHO}|${LOCAL_GENERICO_CASA}))|(?:ja\\s+)?trabalhei\\s+com\\s+(?:forno|cozinha)|(?:trabalho|trabalhamos)\\s+(?:em|na|no|numa|num)\\s+(?:uma\\s+|um\\s+)?(?:${LOCAIS_CASA_SINGULAR}|${LOCAL_ESCOLA_TRABALHO_SINGULAR}|${LOCAL_GENERICO_CASA})|(?:sao\\s+)?${ANOS_EXP}\\s+anos\\s+(?:em|de|na|no|numa|num)\\s+(?:uma\\s+|um\\s+)?(?:(?:${LOCAIS_CASA}|${LOCAL_ESCOLA_TRABALHO}|${LOCAL_GENERICO_CASA}))|(?:tenho|temos)\\s+(?:${ANOS_EXP}\\s+anos\\s+(?:de\\s+)?)?experiencia(?:\\s+de\\s+${ANOS_EXP}\\s+anos)?\\s+(?:trabalhando\\s+)?${FUNCAO_INTERNA_CASA}|experiencia\\s+(?:trabalhando\\s+)?${FUNCAO_INTERNA_CASA}(?:\\s+(?:eu\\s+)?tenho)?|(?:sou|somos)\\s+experientes?\\s+${FUNCAO_INTERNA_CASA}|experientes?\\s+${FUNCAO_INTERNA_CASA}|(?:ja\\s+)?(?:trabalhei|trabalhava)\\s+(?:(?:por\\s+)?${ANOS_EXP}\\s+anos\\s+|anos\\s+)?(?:${FUNCAO_INTERNA_CASA}|${FUNCAO_GERUNDIO_PASSADO})|trabalhamos\\s+${FUNCAO_INTERNA_CASA}|trabalho\\s+(?:atualmente\\s+)?${FUNCAO_INTERNA_CASA}|(?:estou|to|tou|ando)\\s+trabalhando\\s+${FUNCAO_INTERNA_CASA}|(?:sao\\s+)?${ANOS_EXP}\\s+anos\\s+${FUNCAO_INTERNA_CASA})`;
const PROFISSAO_SINGULAR_CASA = `(?:(?:a\\s+|minha\\s+|nossa\\s+)?(?:empresa|pizzaria|restaurante|lanchonete|loja|mercado|padaria|bar|hamburgueria|pastelaria|esfiharia)(?:\\s+onde\\s+(?:eu\\s+)?(?:trabalhava|trabalho|trabalhei))?\\s+(?:fechou|faliu)|onde\\s+(?:eu\\s+)?trabalhava\\b[^.]{0,24}\\b(?:fechou|faliu)|(?:sou|trabalho de|trabalho como|atuo como|ja fui|era|fui|ja trabalhei de|ja trabalhei como|trabalhei de|trabalhei como)\\s+(?:um\\s+|uma\\s+)?(?:${CARGOS_CASA_SINGULAR})(?:\\s+(?:de balcao|de cozinha|de delivery|de mesas?|de salao|do salao))?|(?:sou|trabalho de|trabalho como|atuo como|ja fui|era|fui|ja trabalhei de|ja trabalhei como|trabalhei de|trabalhei como)\\s+(?:um\\s+|uma\\s+)?(?:${CARGO_GENERICO_CASA})|faco\\s+(?:faxina|limpeza)(?:\\s+(?:em|de|na|no)\\s+(?:cozinha|pizzaria|restaurante|loja|salao))?|limpo\\s+(?:cozinha|forno|coifa|salao)|trabalho\\s+(?:na cozinha|no balcao|no delivery|com limpeza|com faxina)|monto\\s+pizzas?|sei\\s+(?:fazer|montar|preparar)\\s+pizzas?|tenho\\s+(?:(?:\\d+|um|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|muitos|varios)\\s+anos\\s+(?:de\\s+)?)?experiencia(?:\\s+de\\s+(?:\\d+|um|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez)\\s+anos)?\\s+(?:de|como|em|com)\\s+(?:${CARGOS_CASA_SINGULAR}|cozinha|entregas|delivery|atendimento|forno)|tenho\\s+(?:(?:\\d+|um|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|muitos|varios)\\s+anos\\s+(?:de\\s+)?)?experiencia(?:\\s+de\\s+(?:\\d+|um|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez)\\s+anos)?\\s+(?:de|como)\\s+(?:${CARGO_GENERICO_CASA})|experiencia\\s+(?:de|como)\\s+(?:${CARGO_GENERICO_CASA})(?:\\s+(?:eu\\s+)?tenho)?|(?:sou|somos)\\s+experientes?\\s+(?:de|como)\\s+(?:${CARGO_GENERICO_CASA})|experiencia\\s+(?:de|como|em|com)\\s+(?:${CARGOS_CASA_SINGULAR})(?:\\s+(?:eu\\s+)?tenho)?|(?:sou|somos)\\s+experientes?\\s+(?:de|como|em|com)\\s+(?:${CARGOS_CASA_SINGULAR})|experientes?\\s+(?:de|como)\\s+(?:${CARGOS_CASA_SINGULAR})|${EXPERIENCIA_LOCAL_CASA})`;
/** Profissão plural da casa (reauditoria 24 item 1): somos
 *  garçons/pizzaiolos/cozinheiros/atendentes/entregadores +
 *  "precisam aí?" sem "tão" é grupo candidato, igual singular e
 *  igual "somos garçons, tão precisando aí?". Profissão externa
 *  plural continua fora do slot (fornecedor somos + externa). */
const CARGOS_CASA_PLURAL =
  "masseiros|masseiras|salgadeiros|salgadeiras|confeiteiros|confeiteiras|saladeiros|saladeiras|lavadores de pratos|lavadoras de pratos|operadores de caixa|operadoras de caixa|estoquistas|repositores|repositoras|churrasqueiros|churrasqueiras|baristas|sushimans|sushiwomans|montadores de pizza|montadoras de pizza|fritadores|fritadoras|assadores|assadoras|esfiheiros|esfiheiras|ajudantes gerais|auxiliares gerais|chefes de cozinha|gerentes|supervisores|supervisoras|encarregados|encarregadas|merendeiros|merendeiras|cantineiros|cantineiras|forneiros|forneiras|padeiros|padeiras|ajudantes de forno|auxiliares de forno|operadores de forno|operadoras de forno|pizzaiolos|pizzaiolas|entregadores|entregadoras|motoboys|atendentes|garcons|garconetes|cozinheiros|cozinheiras|chapeiros|chapeiras|auxiliares de cozinha|auxiliares|ajudantes de cozinha|ajudantes|caixas|balconistas|funcionarios|funcionarias|aprendizes|estagiarios|estagiarias|faxineiros|faxineiras|copeiros|copeiras|cumins|diaristas";
const PROFISSAO_PLURAL_CASA = `(?:(?:somos|ja fomos|fomos)\\s+(?:dois\\s+|duas\\s+|tres\\s+|quatro\\s+)?(?:${CARGOS_CASA_PLURAL})(?:\\s+(?:de balcao|de cozinha|de delivery|de mesas?|de salao|do salao))?|trabalhamos\\s+(?:de|como)\\s+(?:${CARGOS_CASA_PLURAL}|${CARGOS_CASA_SINGULAR})|(?:somos|ja fomos|fomos)\\s+(?:dois\\s+|duas\\s+|tres\\s+|quatro\\s+)?(?:${CARGO_GENERICO_CASA})|trabalhamos\\s+(?:de|como)\\s+(?:${CARGO_GENERICO_CASA}))`;
/** Âncora seca de contratação (reauditoria 24 item 1): precisam/
 *  precisa/precisando (de mim/de nós) aí, com ou sem tão/vocês —
 *  mesmo slot do "precisam aí?" singular da correção 24. Exige
 *  aí/aqui ou de mim/de nós: "precisando" solto sem destino não
 *  ancora. */
const ANCORA_PRECISAM_AI =
  "(?:(?:tao|estao|esta|ta|voces|vcs)\\s+)?(?:precisam|precisa|precisando)(?:\\s+de\\s+(?:mim|nos))?(?:\\s+(?:hoje|agora))?\\s+(?:ai|aqui|na loja|na pizzaria)|(?:(?:tao|estao|esta|ta|voces|vcs)\\s+)?(?:precisam|precisa|precisando)\\s+de\\s+(?:mim|nos)|(?:voces\\s+|vcs\\s+)?precisam(?=\\s*$)";
/** Experiência de entrega com veículo (reauditoria 23 item 2):
 *  já fiz/faço/trabalho/entregava entregas de moto/carro/bike —
 *  mesmo slot de veículo declarado, não suprime o "tem vaga aí?"
 *  explícito e sustenta o posso entregar. */
const EXPERIENCIA_ENTREGA_VEICULO =
  "(?:(?:ja\\s+)?(?:fiz|faco|trabalho|trabalhei|entrego|entregava|fazia)\\s+(?:as\\s+)?entregas?\\s+de\\s+(?:moto|carro|bike|bicicleta|biz|pop|scooter)|(?:ja\\s+)?(?:entrego|entregava|trabalho|trabalhei)\\s+de\\s+(?:moto|carro|bike|bicicleta|biz|pop|scooter))";

/** Frases fortes: casam mesmo se a mensagem também falar de outra coisa. */
const FRASES_FORTES: Array<{ re: RegExp; motivo: string }> = [
  { re: /\btrabalhe conosco\b/, motivo: "trabalhe-conosco" },
  { re: /\b(tem|teria|ha|existe|alguma|algum|abriu|aberta|abertas|disponivel|disponiveis|sobrou)\b[^.]{0,24}\bvagas?\b/, motivo: "tem-vaga" },
  { re: new RegExp(`\\bvagas?\\b[^.]{0,20}\\b(de|pra|para|pro)\\b[^.]{0,12}\\b(emprego|trabalho|${CARGOS})\\b`), motivo: "vaga-de" },
  // "vaga pra trabalhar como entregador, tem?" / "tem vaga pra
  // trabalhar de motoboy?" (reauditoria 8 item 3): trabalhar como/de
  // <cargo> é o mesmo slot de vaga de/pra <cargo>.
  { re: new RegExp(`\\bvagas?\\b[^.]{0,24}\\b(pra|para|pro)\\s+trabalhar\\s+(como|de|na funcao de|no cargo de)\\s+(${CARGOS_VAGA})\\b`), motivo: "vaga-de" },
  // Grupo "trabalharmos" sem "tem" (reauditoria 25 item 2, menor):
  // "vaga pra mim e minha esposa trabalharmos domingo?", "vaga pra
  // nós trabalharmos aí tem?", "queremos uma vaga pra trabalharmos
  // aí", "vaga pra turma trabalhar domingo tem?" — o verbo de
  // emprego no grupo ancora; reserva grupo+dia sem trabalhar/
  // trabalharmos continua barrada. Motivo vaga-de (guardas de
  // curso/reserva/pedido iguais vaga pra trabalhar como cargo).
  { re: /\bvagas?\b[^.]{0,40}\btrabalharmos\b|\bvagas?\b[^.]{0,40}\b(turma|galera|familia|nos|a gente)\b[^.]{0,24}\btrabalhar\b/, motivo: "vaga-de" },
  // "tão pegando funcionário novo? / pegam currículo?" = vaga.
  // ("tão pegando pedido?" não casa: objeto precisa ser gente/cargo/currículo.)
  { re: new RegExp(`\\b(pegando|pegar|pegam|pega)\\b[^.]{0,20}\\b(${CARGOS}|curriculo)\\b`), motivo: "pegando-funcionario" },
  // Objeto gente/cargo no mesmo slot, também mão de obra
  // (reauditoria 8 item 3): "precisando de mão de obra?", "aceitando/
  // aceitam gente nova?", "vocês ficham entregador aí?" disparam igual
  // "pegando gente nova/fichando entregadores". Objeto de pedido
  // continua fora ("aceitando/fichando pedido" não casa).
  { re: new RegExp(`\\b(precisando|precisa|precisam|contratando|contrata|contratam|fichando|ficham|ficha|admitindo|admitem|selecionando|selecionam|querendo|querem)\\b[^.]{0,20}\\b(${CARGOS}|ajuda|maozinha|mao de obra)\\b`), motivo: "precisando-de-alguem" },
  // "tão contratando?" / "tão precisando?" SEM objeto (ou só "aí/agora/
  // na pizzaria") = vaga, também em frase longa ("boa noite, a pizzaria
  // está contratando no momento?"). Com objeto depois, não casa aqui:
  // "contratando pizza/buffet pra festa" é cliente contratando
  // serviço/pedido, e "precisando DE <coisa>" só vale se a coisa for
  // gente/cargo (frase acima) — "precisando de troco/queijo" não é vaga.
  // "tão precisando de reforço na equipe/cozinha/aí?", "vocês precisam
  // de reforço?" (reauditoria 10 item 3): reforço no mesmo slot de
  // ajuda/gente. Motivo central: curso/festa ao lado barram.
  { re: /\b(precisando|precisa|precisam|querem|necessitando|necessitam)\b[^.]{0,24}\breforco\b|\breforco\b[^.]{0,24}\b(equipe|cozinha)\b[^.]{0,24}\b(precisam|precisa|precisando)\b/, motivo: "reforco-equipe" },
  // "tem lugar/lugarzinho pra mim (aí) na equipe?", "sobra um lugar
  // pra mim na equipe?" — lugar NA EQUIPE é vaga; lugar pra sentar/
  // mesa/família sábado não casa (exige equipe/time).
  // Mesmo slot com destino de emprego (reauditoria 11 item 2): "tem
  // (um) lugar(zinho) pra mim aí na loja/pizzaria/com vocês?", "sobra
  // um lugar pra mim aí na loja?" — exige "pra mim" + destino (loja/
  // pizzaria/com vocês/equipe), ou "pra mim aí" fechando a frase sem
  // dia depois ("tem lugar pra mim aí sábado?" é mesa, não casa).
  // Lugar pra sentar/família continua fora (sem destino de emprego).
  // Espaço/espaçinho/cantinho no MESMO slot de lugar (reauditoria 12
  // item 2): "tem espaço/espaçinho/cantinho pra mim na equipe/loja?"
  // dispara igual "lugar pra mim"; "espaço pra família sábado" e
  // "espaço pra sentar" continuam fora (sem destino de emprego).
  { re: /\b(tem|teria|ha|sobra|sobrou|existe|algum|um|uma)?\s*(lugarzinho|lugar|espacinho|espaco|cantinho)\b[^.]{0,40}\b(equipe|time)\b|\b(tem|teria|ha|sobra|sobrou|existe)\s+(um\s+|uma\s+|algum\s+)?(lugarzinho|lugar|espacinho|espaco|cantinho)\s+pra mim\b(?:(?!\b(familia|amigos|amigas|sentar|mesa|esposa|marido|mulher|filhos|filhas|pais)\b)[^.]){0,32}\b(na loja|na pizzaria|com voces|com vcs|na equipe|no time|na cozinha|no delivery)\b|\b(tem|teria|ha|sobra|sobrou|existe)\s+(um\s+|uma\s+|algum\s+)?(lugarzinho|lugar|espacinho|espaco|cantinho)\s+(na loja|na pizzaria|com voces|com vcs|na equipe|no time|na cozinha|no delivery)\s+pra mim\b|\b(tem|teria|ha|sobra|sobrou|existe)\s+(um\s+|uma\s+)?(lugarzinho|lugar|espacinho|espaco|cantinho)\s+pra mim\s+ai(?!\s+(hoje|amanha|a noite|segunda|terca|quarta|quinta|sexta|sabado|domingo|pra sentar|pra familia)\b)|\b(sobra|sobrou)\s+(um\s+|uma\s+)?(lugarzinho|lugar|espacinho|espaco|cantinho)\s+pra mim$/, motivo: "lugar-equipe" },
  // "falta gente/alguém na equipe aí?", "tá faltando gente na
  // equipe/entregador aí?" (reauditoria 11 item 2): falta/faltando +
  // gente/alguém/cargo + destino (equipe/aí/loja/pizzaria) ou
  // fechando a frase. Motivo central: curso/festa ao lado barram e
  // negação derruba ("não tá faltando gente na equipe").
  { re: new RegExp(`\\b(ta|esta|estao|tao)?\\s*(faltando|falta|faltam)\\b[^.]{0,32}\\b(${CARGOS}|ajuda|reforco|mao de obra)\\b[^.]{0,32}\\b(equipe|time|cozinha|delivery|ai|na loja|na pizzaria|com voces|com vcs)\\b|\\b(ta|esta|estao|tao)?\\s*(faltando|falta|faltam)\\s+(um\\s+|uma\\s+)?(${CARGOS}|ajuda|reforco)$`), motivo: "falta-gente" },
  // "cabe mais um/mais uma pessoa/eu na equipe?" (reauditoria 12
  // item 2): cabe + gente nova + destino de emprego é o mesmo slot
  // de lugar-equipe; "cabe mais um na mesa sábado" não casa (mesa/
  // família/sentar no segmento temperado, destino é equipe/loja ou
  // "aí" fechando sem dia depois).
  { re: /\bcabe\s+(mais\s+(um|uma)(\s+(pessoa|funcionario|funcionaria|entregador|garcom|pizzaiolo|atendente))?|eu)\b(?:(?!\b(mesa|familia|sentar|cadeira|cadeiras|salao|amigos|amigas)\b)[^.]){0,32}\b(na equipe|no time|na loja|na pizzaria|na cozinha|no delivery|com voces|com vcs)\b|\bcabe\s+(mais\s+(um|uma)|eu)\s+ai(?!\s+(hoje|amanha|a noite|segunda|terca|quarta|quinta|sexta|sabado|domingo|na mesa|pra sentar)\b)|\bcabe\s+mais\s+(um|uma)\s+(pra|para)\s+ajudar\b/, motivo: "lugar-equipe" },
  // Menores da reauditoria 12 no mesmo slot de falta-gente:
  // "a equipe tá desfalcada aí?", "precisam completar a equipe/o
  // quadro de funcionários?", "querem mais um pra ajudar na
  // cozinha?". Motivo central: curso/festa ao lado barram e negação
  // derruba (segmento temperado não atravessa "não").
  { re: /\b(equipe|time|quadro)\b(?:(?!\bnao\b)[^.]){0,24}\bdesfalcad[oa]s?\b|\bdesfalcad[oa]s?\b(?:(?!\bnao\b)[^.]){0,24}\b(equipe|time|quadro)\b|\b(precisam|precisa|precisando|querem|quer|necessitam)\b[^.]{0,20}\bcompletar\s+(a\s+|o\s+)?(equipe|time|quadro|cozinha)\b|\b(querem|precisam|precisa|precisando)\s+mais\s+(um|uma)\b[^.]{0,32}\b(ajudar|na equipe|na cozinha|no delivery|ai)\b/, motivo: "falta-gente" },
  // Arranja espacinho/lugarzinho pra mim aí (reauditoria 15 item 1)
  // no mesmo slot de arruma/consegue espacinho pra mim.
  // Espaço pra mais um/gente/cargo e cabe mais gente (reauditoria 13
  // item 1), mesmo slot de lugar-equipe: destino de emprego (cozinha/
  // loja/equipe/aí) ou cargo no objeto; mesa/família/sentar no
  // segmento temperado continuam fora.
  { re: new RegExp(`\\b(tem|teria|ha|sobra|sobrou|existe|arrumam|arruma|conseguem|consegue)\\s+(um\\s+|uma\\s+|algum\\s+)?(espacinho|espaco|lugarzinho|lugar|cantinho)\\s+(pra|para)\\s+(mais\\s+(um|uma|gente|pessoas?|alguem)|um\\s+(${CARGOS_VAGA})|uma\\s+(${CARGOS_VAGA})|outro\\s+(${CARGOS_VAGA})|outra\\s+(${CARGOS_VAGA})|outra\\s+pessoa)\\b(?:(?!\\b(mesa|familia|sentar|cadeira|cadeiras|salao|amigos|amigas)\\b)[^.]){0,32}\\b(na cozinha|na loja|na pizzaria|na equipe|no time|no delivery|com voces|com vcs|ai)\\b|\\b(tem|teria|ha|sobra|sobrou|existe)\\s+(um\\s+|uma\\s+)?(espacinho|espaco|lugarzinho|lugar|cantinho)\\s+(pra|para)\\s+(um|uma|outro|outra)\\s+(${CARGOS_VAGA})$|\\b(arrumam|arruma|arranja|arranjam|conseguem|consegue|descola|descolam)\\s+(um\\s+|uma\\s+)?(espacinho|espaco|lugarzinho|lugar|cantinho)\\s+pra mim\\b(?:(?!\\b(familia|sentar|mesa)\\b)[^.]){0,32}\\b(na loja|na pizzaria|na equipe|no time|com voces|com vcs)\\b|\\b(arrumam|arruma|arranja|arranjam|conseguem|consegue|descola|descolam)\\s+(um\\s+|uma\\s+)?(espacinho|espaco|lugarzinho|lugar|cantinho)\\s+pra mim\\s+ai(?!\\s+(hoje|amanha|a noite|segunda|terca|quarta|quinta|sexta|sabado|domingo|pra sentar|pra familia)\\b)|\\b(arranja|arranjam|descola|descolam)\\s+(um\\s+|uma\\s+)?(espacinho|espaco|lugarzinho|lugar|cantinho)\\s+pra mim$`), motivo: "lugar-equipe" },
  { re: new RegExp(`\\bcabe\\s+mais\\s+(gente|pessoas?|um\\s+(${CARGOS_VAGA})|uma\\s+(${CARGOS_VAGA}))\\b(?:(?!\\b(mesa|familia|sentar|cadeira|cadeiras|salao|amigos|amigas)\\b)[^.]){0,32}\\b(na equipe|no time|na loja|na pizzaria|na cozinha|no delivery|com voces|com vcs)\\b|\\bcabe\\s+mais\\s+(gente|um\\s+(${CARGOS_VAGA})|uma\\s+(${CARGOS_VAGA}))\\s+ai(?!\\s+(hoje|amanha|a noite|segunda|terca|quarta|quinta|sexta|sabado|domingo|na mesa|pra sentar)\\b)`), motivo: "lugar-equipe" },
  // Cabe outra pessoa/mais alguém/outro cargo (reauditoria 14 item 1),
  // mesmo slot de lugar-equipe: destino de emprego ou "aí" sem dia
  // depois; mesa/família/sentar no segmento temperado continuam fora
  // ("cabe outra pessoa na mesa?" não casa).
  { re: new RegExp(`\\bcabe\\s+(mais\\s+alguem|outra\\s+pessoa|outro\\s+(${CARGOS_VAGA})|outra\\s+(${CARGOS_VAGA}))\\b(?:(?!\\b(mesa|familia|sentar|cadeira|cadeiras|salao|amigos|amigas)\\b)[^.]){0,32}\\b(na equipe|no time|na loja|na pizzaria|na cozinha|no delivery|com voces|com vcs)\\b|\\bcabe\\s+(mais\\s+alguem|outra\\s+pessoa|outro\\s+(${CARGOS_VAGA})|outra\\s+(${CARGOS_VAGA}))\\s+ai(?!\\s+(hoje|amanha|a noite|segunda|terca|quarta|quinta|sexta|sabado|domingo|na mesa|pra sentar)\\b)|\\bcabe\\s+(outro\\s+(${CARGOS_VAGA})|outra\\s+(${CARGOS_VAGA}))$`), motivo: "lugar-equipe" },
  // Encaixa eu/mais um cargo (reauditoria 16 item 1), mesmo slot de
  // cabe eu/mais um: "encaixa eu na equipe aí?", "encaixam mais um
  // entregador/mais uma atendente/mais gente aí?", "encaixam eu na
  // cozinha aí?" — destino de emprego ou "aí" sem dia depois;
  // mesa/família/sentar no segmento temperado continuam fora.
  { re: new RegExp(`\\b(encaixa|encaixam|encaixar)\\s+(eu|mais\\s+(um|uma|gente|alguem|pessoas?)(\\s+(pessoas?|${CARGOS_VAGA}))?|um\\s+(${CARGOS_VAGA})|uma\\s+(${CARGOS_VAGA}))\\b(?:(?!\\b(mesa|familia|sentar|cadeira|cadeiras|salao|amigos|amigas)\\b)[^.]){0,32}\\b(na equipe|no time|na loja|na pizzaria|na cozinha|no delivery|com voces|com vcs)\\b|\\b(encaixa|encaixam)\\s+(eu|mais\\s+(um|uma|gente|alguem|pessoas?)(\\s+(pessoas?|${CARGOS_VAGA}))?)\\s+ai(?!\\s+(hoje|amanha|a noite|segunda|terca|quarta|quinta|sexta|sabado|domingo|na mesa|pra sentar)\\b)|\\b(encaixa|encaixam)\\s+(mais\\s+(um|uma)\\s+(${CARGOS_VAGA}))$`), motivo: "lugar-equipe" },
  // Profissão singular da casa + "precisam aí?" seco, nas duas
  // ordens (reauditoria 23 item 1): "sou garçom/pizzaiolo/
  // cozinheiro/entregador/atendente/chapeiro, precisam aí?",
  // "faço faxina/limpeza em cozinha, precisam aí?", "sou garçom,
  // vocês precisam aí?" — igual "tão precisando aí?" e "precisam
  // de garçom/gente aí?". Motivo central/negável: curso/festa/
  // reserva/pedido ao lado e negação ("não sou garçom, precisam
  // aí?") barram; fornecedor coletivo/insumo/destino com
  // "precisam aí?" já saiu antes pelo SINAL_FORNECEDOR.
  // Mesmo slot (reauditoria 24 item 1): plural da casa (somos
  // garçons/pizzaiolos/…, (vocês) precisam aí?) e âncora vizinha
  // precisando/precisa aí e precisam de mim aí, nas duas ordens.
  { re: new RegExp(`\\b(?:${PROFISSAO_SINGULAR_CASA}|${PROFISSAO_PLURAL_CASA})\\b(?:(?!\\b(?:curso|festa|nao)\\b)[^.]){0,32}\\b(?:${ANCORA_PRECISAM_AI})\\b(?:\\s+(?:ai|aqui))?\\s*$|\\b(?:${ANCORA_PRECISAM_AI})\\b(?:(?!\\b(?:curso|festa|nao)\\b)[^.]){0,32}\\b(?:${PROFISSAO_SINGULAR_CASA}|${PROFISSAO_PLURAL_CASA})\\b`), motivo: "profissao-precisam" },
  { re: /\b(tao|estao|esta|ta|voces|vcs)\b[^.]{0,20}\bcontratando(?:\s+(?:ai|agora|hoje|atualmente|no momento|na pizzaria|na loja|pra loja|pra pizzaria))?$|^contratando(?:\s+(?:ai|agora|hoje|atualmente|no momento|na pizzaria|na loja))?$/, motivo: "precisando-contratando" },
  { re: /\b(tao|estao|esta|ta|voces|vcs)\b[^.]{0,16}\bprecisando(?:\s+(?:ai|agora|hoje|atualmente|no momento|na pizzaria|na loja))?$|^precisando(?:\s+(?:ai|agora|hoje|atualmente|no momento|na pizzaria|na loja))?$/, motivo: "precisando-contratando" },
  // Selecionando/admitindo/fichando: sem objeto ou com gente/cargo.
  // ("tão selecionando pedido?" não casa: objeto precisa ser gente/cargo.)
  { re: new RegExp(`\\b(selecionando|admitindo|fichando)\\b[^.]{0,24}\\b(${CARGOS}|curriculo)\\b`), motivo: "selecionando" },
  { re: /\b(tao|estao|esta|ta|voces|vcs)\b[^.]{0,20}\b(selecionando|admitindo|fichando)(?:\s+(?:ai|agora|hoje|atualmente|no momento|na pizzaria|na loja))?$|^(selecionando|admitindo|fichando)(?:\s+(?:ai|agora|hoje|atualmente|no momento|na pizzaria|na loja))?$/, motivo: "selecionando" },
  { re: /\b(precisando|contratando)\b[^.]{0,24}\b(pra|para|pro)\s+trabalhar\b/, motivo: "precisando-pra-trabalhar" },
  { re: /\bquero\s+(muito\s+)?trabalhar\b/, motivo: "quero-trabalhar" },
  // Vocabulário central do candidato: "como faço pra me candidatar?",
  // "onde eu me candidato?", "tem processo seletivo aberto aí?".
  { re: /\b(me candidatar|me candidato|candidatar|candidato|candidata|processo seletivo)\b/, motivo: "candidatar" },
  // "preciso trabalhar urgente, tem alguma coisa?" (sem a palavra emprego).
  { re: /\b(preciso|precisando|necessito)\s+(muito\s+)?(de\s+)?trabalhar\b/, motivo: "preciso-trabalhar" },
  // Diminutivo regional: "tem vaguinha aí pra mim?" / "tem um empreguinho?".
  { re: /\b(vaguinha|vaguinhas|empreguinho|empreguinhos)\b/, motivo: "diminutivo" },
  // "quero entrar pra equipe de vocês" / "como faço pra fazer parte da equipe?".
  { re: /\b(quero|queria|como|posso|gostaria)\b[^.]{0,24}\b(entrar|fazer parte)\b[^.]{0,16}\b(equipe|time)\b/, motivo: "entrar-equipe" },
  // "procuro uma colocação aí".
  { re: /\b(procuro|procurando|busco|buscando|tem|alguma|quero|queria)\b[^.]{0,16}\bcolocacao\b/, motivo: "colocacao" },
    // Passar/despachar currículo (reauditoria 17 item 1) no mesmo slot
  // de repassar/compartilhar: "como/onde passo meu currículo?".
  { re: /\b(como|onde)\b[^.]{0,20}\b(faco|posso|deixo|deixar|mando|mandar|envio|enviar|entregar|entrega|levar|levo|trazer|trago|encaminhar|encaminho|encaminha|anexar|anexo|anexa|repassar|repasso|repassa|compartilhar|compartilho|compartilha|subir|subo|protocolar|protocolo|passar|passo|passa|despachar|despacho|despacha)\b[^.]{0,20}\b(curriculo|trabalhar)\b/, motivo: "como-trabalhar-curriculo" },
  // Currículo com qualquer verbo de entrega (reauditoria 13 item 1):
  // levar/trazer/deixar/entregar/mandar/enviar, em qualquer pessoa —
  // "posso levar/trazer meu currículo aí?", "levo/trago meu currículo
  // amanhã pode?", "levar meu currículo aí pode?". Mesmo slot com
  // encaminhar/anexar (reauditoria 15 item 1): "posso encaminhar meu
  // currículo pra vocês?", "encaminho meu currículo pra onde?",
  // "posso anexar meu currículo aqui/nessa conversa?". Motivo central:
  // curso/festa ao lado e negação continuam barrando.
  // Mesmo slot com repassar/compartilhar (reauditoria 16 item 1) e
  // os menores subir/protocolar: qualquer verbo comum de
  // entrega/envio + currículo é candidato ("posso repassar/
  // compartilhar meu currículo?", "compartilho por aqui pode?").
    // Mesmo slot com passar (reauditoria 17 item 1) e o menor
  // despachar: "posso passar meu currículo pra vocês?", "te passo
  // meu currículo por aqui?", "passo meu currículo pra quem aí?" —
  // objeto currículo obrigatório ("passar pedido/pra pegar pizza"
  // não casa).
  { re: /\b(levar|levo|leva|trazer|trago|traz|deixar|deixo|deixa|entregar|entrego|entrega|mandar|mando|manda|enviar|envio|envia|apresentar|apresento|apresenta|encaminhar|encaminho|encaminha|anexar|anexo|anexa|repassar|repasso|repassa|compartilhar|compartilho|compartilha|subir|subo|sobe|protocolar|protocolo|protocola|cadastrar|cadastro|cadastra|passar|passo|passa|passe|despachar|despacho|despacha)\b[^.]{0,20}\bcurriculos?\b/, motivo: "mandar-curriculo" },
  // Ir com currículo / currículo pronto / querem meu currículo
  // (reauditoria 14 item 1), mesmo slot de mandar-currículo: ida com
  // currículo (passo/vou/apareço/venho/chego aí com meu currículo),
  // currículo em mãos/na mão, currículo pronto + pra onde/quem mando
  // e querem (que eu mande) meu currículo. Motivo central: curso/
  // festa ao lado e negação continuam barrando, e a palavra currículo
  // não salva a si mesma.
  { re: /\b(passo|passar|vou|ir|apareco|aparecer|venho|vir|chego|chegar|compareco|comparecer|encosto|encostar)\b[^.]{0,24}\bcom\s+(meu\s+|o\s+|um\s+)?curriculos?\b|\bcurriculos?\s+(ta\s+|esta\s+|ja\s+ta\s+|ja\s+esta\s+)?(impressos?\s+)?(em maos|na mao|em mao)\b|\bcurriculos?\b[^.]{0,40}\b(pra onde|para onde|pra quem|para quem|onde|quem)\b[^.]{0,20}\b(mando|mandar|envio|enviar|entrego|entregar|deixo|deixar|levo|levar|encaminho|encaminhar|anexo|anexar|repasso|repassar|compartilho|compartilhar|passo|passar|despacho|despachar)\b|\bcurriculos?\b[^.]{0,40}\b(mando|envio|entrego|deixo|levo|encaminho|anexo|repasso|compartilho|passo|despacho)\s+(pra|para)\s+(onde|quem)\b|\b(querem|quer)\b[^.]{0,24}\bcurriculos?\b|\b(querem|quer)\s+que\s+eu\s+(mande|leve|envie|entregue|deixe|apresente|encaminhe|anexe|repasse|compartilhe|suba|protocole|passe|despache)\b[^.]{0,20}\bcurriculos?\b/, motivo: "mandar-curriculo" },
  // Currículo impresso/na mão + ida (reauditoria 15 item 1), mesmo
  // slot: "tenho (o) currículo impresso, passo/levo/vou aí amanhã?",
  // "currículo impresso na mão, passo aí amanhã?" — o impresso antes
  // do verbo de ida/levar dispara igual "levo meu currículo impresso".
  { re: /\bcurriculos?\s+(ta\s+|esta\s+|ja\s+ta\s+)?impressos?\b(?:(?!\bnao\b)[^.]){0,48}\b(passo|passar|levo|levar|vou|ir|apareco|aparecer|venho|chego|chegar|trago|trazer|entrego|entregar|deixo|deixar|encosto|encostar|compareco|comparecer)\b|\b(passo|passar|levo|levar|vou|apareco|venho|chego|trago|entrego|deixo)\b[^.]{0,32}\bcurriculos?\s+impressos?\b/, motivo: "mandar-curriculo" },
  // Currículo pronto/prontinho ou imprimi + ida (reauditoria 16
  // item 1), mesmo slot mandar-currículo: "meu currículo tá/já tá
  // pronto, levo/passo aí amanhã?", "currículo prontinho aqui, levo
  // aí?", "imprimi (o/meu) currículo, passo/levo aí hoje?" — igual
  // currículo impresso + ida. Motivo central: curso/festa ao lado e
  // negação continuam barrando.
  // Mesmo slot (reauditoria 17 item 1): currículo separado/na mão e
  // preparação em qualquer tempo (separei/tirei cópia/xerox/imprimi
  // passado, vou imprimir/separar/tirar cópia e imprimo/separo
  // futuro) + ida — "já separei meu currículo, levo aí amanhã?",
  // "tirei cópia do currículo, levo aí hoje?", "vou imprimir meu
  // currículo e levar aí amanhã, pode?", "amanhã imprimo meu
  // currículo e levo aí". Motivo central: curso/festa ao lado e
  // negação continuam barrando.
  { re: /\bcurriculos?\s+(ta\s+|esta\s+|ja\s+ta\s+|ja\s+esta\s+)?(pront(inh)?[oa]s?|separad(inh)?[oa]s?|impressos?|na minha mao|na mao|em maos|em mao|aqui comigo|comigo aqui|comigo|aqui)\b(?:(?!\bnao\b)[^.]){0,48}\b(passo|passar|levo|levar|vou|ir|apareco|aparecer|venho|vir|chego|chegar|trago|trazer|entrego|entregar|deixo|deixar|encosto|encostar|compareco|comparecer)\b|\b(ja\s+)?(separei|imprimi|tirei\s+(uma\s+)?(copia|xerox)|vou\s+(imprimir|separar|tirar\s+(uma\s+)?(copia|xerox))|imprimo|separo|tiro\s+(uma\s+)?(copia|xerox)|imprimir|separar)\b[^.]{0,28}\bcurriculos?\b(?:(?!\bnao\b)[^.]){0,48}\b(passo|passar|levo|levar|vou|ir|apareco|aparecer|venho|vir|chego|chegar|trago|trazer|entrego|entregar|deixo|deixar|encosto|encostar|compareco|comparecer)\b|\b(copia|xerox)\b[^.]{0,20}\bcurriculos?\b(?:(?!\bnao\b)[^.]){0,48}\b(passo|passar|levo|levar|vou|ir|apareco|aparecer|venho|vir|chego|chegar|trago|trazer|entrego|entregar|deixo|deixar|encosto|encostar|compareco|comparecer)\b|\b(passo|passar|levo|levar|vou|apareco|venho|chego|trago|entrego|deixo)\b[^.]{0,32}\bcurriculos?\s+(pront(inh)?[oa]s?|separad(inh)?[oa]s?|impressos?)\b/, motivo: "mandar-curriculo" },
  // Currículo já entregue + retorno e tô com currículo + ida
  // (reauditoria 18 item 1), mesmo slot mandar-currículo: passado de
  // entrega (deixei/entreguei/passei/mandei/enviei/levei…) + retorno/
  // resposta/novidade/chamam/ligam, e tô/estou/ando com currículo
  // (aqui/comigo/na mão) + ida. Motivo central: curso/festa ao lado
  // e negação continuam barrando.
  // Mesmo slot (reauditoria 19 itens 1-2 + menor gerente): passiva
  // "currículo (já) foi/tá entregue/deixado/mandado…" + retorno, nas
  // duas ordens; retorno ausente (ninguém chamou/ligou, ainda não
  // chamaram/me chamaram, não tive retorno/resposta, sem retorno) e
  // gerente/ele já retornou/ligou/chamou depois da entrega ativa ou
  // passiva. "Currículo não foi entregue" não casa (nao entre
  // currículo e foi) e o segmento do retorno ausente não atravessa
  // outro "não" ("não deixei currículo, ninguém chamou" continua
  // fora pela negação da entrega).
  { re: /\b(ja\s+)?(deixei|entreguei|passei|mandei|enviei|levei|trouxe|apresentei|encaminhei|anexei|repassei|compartilhei|despachei|protocolei|subi|cadastrei)\b[^.]{0,24}\bcurriculos?\b(?:(?!\bnao\b)[^.]){0,64}\b(retorno|resposta|novidade|novidades|noticia|noticias|posicao|chamam|chama|ligam|liga|retornam|retorna|chamaram|ligaram|retornaram|retornou|ligou|chamou|deu retorno|deu resposta|entraram em contato|vao chamar|vao ligar|vao retornar)\b|\b(retorno|resposta|novidade|novidades|noticia|noticias)\b[^.]{0,48}\b(deixei|entreguei|passei|mandei|enviei|levei|trouxe|apresentei|encaminhei|anexei|repassei|compartilhei|despachei|protocolei|subi|cadastrei)\b[^.]{0,24}\bcurriculos?\b|\bcurriculos?\s+(que\s+)?(ja\s+)?(foi|ta|esta|ficou)\s+(ja\s+)?(entregues?|deixados?|mandados?|enviados?|encaminhados?|passados?|apresentados?|anexados?|repassados?|compartilhados?|despachados?|protocolados?|subidos?|cadastrados?|levados?|trazidos?)\b(?:(?!\bnao\b)[^.]){0,64}\b(retorno|resposta|novidade|novidades|noticia|noticias|posicao|chamam|chama|ligam|liga|retornam|retorna|chamaram|ligaram|retornaram|retornou|ligou|chamou|deu retorno|deu resposta|entraram em contato|vao chamar|vao ligar|vao retornar)\b|\b(foi|ta|esta)\s+(entregue|deixado|mandado|enviado|encaminhado|passado|apresentado|anexado|repassado|compartilhado|despachado|protocolado|cadastrado|levado|trazido)\s+(meu\s+|o\s+|um\s+)?curriculos?\b(?:(?!\bnao\b)[^.]){0,64}\b(retorno|resposta|novidade|novidades|noticia|noticias|chamam|ligam|retornam|chamaram|ligaram|retornaram|retornou|ligou|chamou)\b|\b(retorno|resposta|novidade|novidades|noticia|noticias|chamam|ligam|retornam)\b(?:(?!\bnao\b)[^.]){0,48}\bcurriculos?\s+(que\s+)?(ja\s+)?(foi|ta|esta|ficou)\s+(ja\s+)?(entregues?|deixados?|mandados?|enviados?|encaminhados?|passados?|apresentados?|anexados?|repassados?|compartilhados?|despachados?|protocolados?|cadastrados?|levados?|trazidos?)\b|(?:\b(ja\s+)?(deixei|entreguei|passei|mandei|enviei|levei|trouxe|apresentei|encaminhei|anexei|repassei|compartilhei|despachei|protocolei|subi|cadastrei)\b[^.]{0,24}\bcurriculos?\b|\bcurriculos?\s+(que\s+)?(ja\s+)?(foi|ta|esta|ficou)\s+(ja\s+)?(entregues?|deixados?|mandados?|enviados?|encaminhados?|passados?|apresentados?|anexados?|repassados?|compartilhados?|despachados?|protocolados?|cadastrados?|levados?|trazidos?)\b)(?:(?!\b(nao|ninguem)\b)[^.]){0,64}\b(ninguem\s+(chamou|ligou|retornou|deu retorno|deu resposta|entrou em contato)|(ainda\s+)?nao\s+(me\s+)?(chamaram|ligaram|retornaram|chamou|ligou|retornou)|nao\s+tive\s+(retorno|resposta)|sem\s+(retorno|resposta))\b|\b(ninguem\s+(chamou|ligou|retornou)|(ainda\s+)?nao\s+(me\s+)?(chamaram|ligaram|retornaram)|nao\s+tive\s+(retorno|resposta)|sem\s+(retorno|resposta))\b(?:(?!\bnao\b)[^.]){0,48}\b(deixei|entreguei|passei|mandei|enviei|levei|trouxe|apresentei|encaminhei|anexei|repassei|compartilhei|despachei|protocolei|subi|cadastrei)\b[^.]{0,24}\bcurriculos?\b|\b(to|tou|estou|ando)\s+com\s+(meu\s+|o\s+|um\s+)?curriculos?\b(?:(?!\bnao\b)[^.]){0,48}\b(passo|passar|levo|levar|vou|ir|apareco|aparecer|venho|vir|chego|chegar|trago|trazer|entrego|entregar|deixo|deixar|encosto|encostar|compareco|comparecer)\b/, motivo: "mandar-curriculo" },
  // Currículo em estado/posse e particípio solto + retorno, retorno
  // ausente e formulário/cadastro/candidatei + retorno (reauditoria
  // 20 itens 1-2 + menor), mesmo slot mandar-currículo: currículo
  // (do filho/da filha) já tá/está/ficou/chegou/segue aí ou com
  // vocês (segue no mesmo slot de estado, menor da reauditoria 21),
  // vocês têm/estão com meu currículo, já tem currículo meu aí,
  // currículo (já) entregue/deixado/mandado/enviado aí/pra vocês,
  // nas duas ordens com retorno/resposta/novidade/chamam; retorno
  // ausente não recebi resposta/retorno/ligação/notícia, não tive
  // notícia, sem notícias, até hoje/agora nada, nada de chamarem
  // depois de entrega ativa/estado/particípio (e antes dela); e
  // me candidatei/preenchi o formulário/fiz cadastro ou inscrição/
  // me inscrevi + retorno. Segmento temperado não atravessa "não"
  // (currículo não tá/entregue, não deixei currículo continua fora)
  // nem pedido/pizza no formulário; curso/festa ao lado barram pelo
  // motivo central.
  { re: /(?:\bcurriculos?\b(?:(?!\bnao\b)[^.]){0,24}?\b(?:ja\s+)?(?:ta|esta|ficou|chegou|continua|permanece|segue|seguem)\b[^.]{0,24}\b(?:ai|com voces|com vcs|pra voces|para voces|na loja|na pizzaria)\b|\b(?:ja\s+)?(?:ficou|chegou)\s+(?:meu\s+|o\s+|um\s+)?curriculos?\b[^.]{0,20}\b(?:ai|com voces|com vcs)\b|\b(?:voces|vcs)\s+(?:ja\s+)?(?:tem|tenham|estao com|ta com|ficaram com|ficou com|receberam|guardaram)\b[^.]{0,24}\bcurriculos?\b|\bja\s+tem\s+curriculos?\b[^.]{0,16}\b(?:ai|com voces|com vcs)\b|\btem\s+curriculos?\s+(?:meu|minha)\b[^.]{0,16}\b(?:ai|com voces|com vcs)\b|\bcurriculos?\b(?:(?!\bnao\b)[^.]){0,24}?\b(?:ja\s+)?(?:entregues?|deixad[oa]s?|mandad[oa]s?|enviad[oa]s?|encaminhad[oa]s?|passad[oa]s?|apresentad[oa]s?|anexad[oa]s?|repassad[oa]s?|compartilhad[oa]s?|despachad[oa]s?|protocolad[oa]s?|cadastrad[oa]s?|levad[oa]s?|trazid[oa]s?)\b[^.]{0,32}\b(?:ai|pra voces|para voces|com voces|com vcs|na loja|na pizzaria|semana passada|ontem)\b|\b(?:ja\s+)?(?:deixei|entreguei|passei|mandei|enviei|levei|trouxe|apresentei|encaminhei|anexei|repassei|compartilhei|despachei|protocolei|subi|cadastrei)\b[^.]{0,24}\bcurriculos?\b|\bcurriculos?\b[^.]{0,20}\b(?:que\s+)?(?:deixei|entreguei|mandei|enviei|passei|levei|apresentei|encaminhei)\b)(?:(?!\bnao\b)[^.]){0,64}\b(?:(retorno|resposta|novidade|novidades|noticia|noticias|posicao|chamam|chama|ligam|liga|retornam|retorna|chamaram|ligaram|retornaram|retornou|ligou|chamou|deu retorno|deu resposta|entraram em contato|vao chamar|vao ligar|vao retornar)|(nao recebi\s+(nenhum\s+|nenhuma\s+|ainda\s+)?(retorno|resposta|ligacao|noticia|noticias|contato)(\s+nenhum|\s+nenhuma)?|nao tive\s+(noticia|noticias|retorno|resposta)(\s+nenhuma)?|nao\s+(me\s+)?(chamaram|ligaram|retornaram|chamou|ligou|retornou)|ninguem\s+(chamou|ligou|retornou|entrou em contato)|sem\s+(noticias|noticia|retorno|resposta)|ate\s+(hoje|agora)\s+nada|nada\s+ate\s+(hoje|agora)|nada\s+de\s+(chamarem|ligarem|retornarem|chamar|ligar|retornar)|ainda\s+nada|nada\s+ainda))\b|\b(?:(retorno|resposta|novidade|novidades|noticia|noticias|posicao|chamam|chama|ligam|liga|retornam|retorna|chamaram|ligaram|retornaram|retornou|ligou|chamou|deu retorno|deu resposta|entraram em contato|vao chamar|vao ligar|vao retornar)|(nao recebi\s+(nenhum\s+|nenhuma\s+|ainda\s+)?(retorno|resposta|ligacao|noticia|noticias|contato)(\s+nenhum|\s+nenhuma)?|nao tive\s+(noticia|noticias|retorno|resposta)(\s+nenhuma)?|nao\s+(me\s+)?(chamaram|ligaram|retornaram|chamou|ligou|retornou)|ninguem\s+(chamou|ligou|retornou|entrou em contato)|sem\s+(noticias|noticia|retorno|resposta)|ate\s+(hoje|agora)\s+nada|nada\s+ate\s+(hoje|agora)|nada\s+de\s+(chamarem|ligarem|retornarem|chamar|ligar|retornar)|ainda\s+nada|nada\s+ainda))\b(?:(?!\bnao\b)[^.]){0,48}(?:(?:\bcurriculos?\b(?:(?!\bnao\b)[^.]){0,24}?\b(?:ja\s+)?(?:ta|esta|ficou|chegou|continua|permanece|segue|seguem)\b[^.]{0,24}\b(?:ai|com voces|com vcs|pra voces|para voces|na loja|na pizzaria)\b|\b(?:ja\s+)?(?:ficou|chegou)\s+(?:meu\s+|o\s+|um\s+)?curriculos?\b[^.]{0,20}\b(?:ai|com voces|com vcs)\b|\b(?:voces|vcs)\s+(?:ja\s+)?(?:tem|tenham|estao com|ta com|ficaram com|ficou com|receberam|guardaram)\b[^.]{0,24}\bcurriculos?\b|\bja\s+tem\s+curriculos?\b[^.]{0,16}\b(?:ai|com voces|com vcs)\b|\btem\s+curriculos?\s+(?:meu|minha)\b[^.]{0,16}\b(?:ai|com voces|com vcs)\b|\bcurriculos?\b(?:(?!\bnao\b)[^.]){0,24}?\b(?:ja\s+)?(?:entregues?|deixad[oa]s?|mandad[oa]s?|enviad[oa]s?|encaminhad[oa]s?|passad[oa]s?|apresentad[oa]s?|anexad[oa]s?|repassad[oa]s?|compartilhad[oa]s?|despachad[oa]s?|protocolad[oa]s?|cadastrad[oa]s?|levad[oa]s?|trazid[oa]s?)\b[^.]{0,32}\b(?:ai|pra voces|para voces|com voces|com vcs|na loja|na pizzaria|semana passada|ontem)\b|\b(?:ja\s+)?(?:deixei|entreguei|passei|mandei|enviei|levei|trouxe|apresentei|encaminhei|anexei|repassei|compartilhei|despachei|protocolei|subi|cadastrei)\b[^.]{0,24}\bcurriculos?\b|\bcurriculos?\b[^.]{0,20}\b(?:que\s+)?(?:deixei|entreguei|mandei|enviei|passei|levei|apresentei|encaminhei)\b)|(?:\b(?:me\s+)?candidatei\b|\bpreenchi\b[^.]{0,24}\bformulario\b|\bfiz\b[^.]{0,20}\b(?:cadastro|inscricao)\b|\bme\s+inscrevi\b))|(?:\b(?:me\s+)?candidatei\b|\bpreenchi\b[^.]{0,24}\bformulario\b|\bfiz\b[^.]{0,20}\b(?:cadastro|inscricao)\b|\bme\s+inscrevi\b)(?:(?!\b(nao|pedido|pizza)\b)[^.]){0,64}\b(?:(retorno|resposta|novidade|novidades|noticia|noticias|posicao|chamam|chama|ligam|liga|retornam|retorna|chamaram|ligaram|retornaram|retornou|ligou|chamou|deu retorno|deu resposta|entraram em contato|vao chamar|vao ligar|vao retornar)|(nao recebi\s+(nenhum\s+|nenhuma\s+|ainda\s+)?(retorno|resposta|ligacao|noticia|noticias|contato)(\s+nenhum|\s+nenhuma)?|nao tive\s+(noticia|noticias|retorno|resposta)(\s+nenhuma)?|nao\s+(me\s+)?(chamaram|ligaram|retornaram|chamou|ligou|retornou)|ninguem\s+(chamou|ligou|retornou|entrou em contato)|sem\s+(noticias|noticia|retorno|resposta)|ate\s+(hoje|agora)\s+nada|nada\s+ate\s+(hoje|agora)|nada\s+de\s+(chamarem|ligarem|retornarem|chamar|ligar|retornar)|ainda\s+nada|nada\s+ainda))\b(?!\s+(do|da|de)\s+(pedido|pizza)\b)/, motivo: "mandar-curriculo" },
  // Retorno ausente + possessivo (reauditoria 22 item 1), mesmo
  // slot mandar-currículo: não recebi/tive (nenhum) retorno/
  // resposta/notícia/ligação do meu currículo / do currículo da
  // minha filha (ainda em qualquer posição), sem retorno do meu
  // currículo, ninguém deu/não me deram retorno, retorno do meu
  // currículo ainda não chegou, cadê/alguma notícia/tem retorno do
  // meu currículo. Pedido/pizza não casa (currículo obrigatório);
  // curso/festa barram pelo motivo central.
  { re: new RegExp(`\\b(?:ainda\\s+)?nao\\s+(?:recebi|tive|obtive)\\s+(?:nenhum\\s+|nenhuma\\s+|ainda\\s+)?(?:${RETORNO_CURRICULO})(?:\\s+(?:nenhum|nenhuma|ainda))*\\s+(?:do|da|de|sobre|referente\\s+(?:ao|a))\\s+${CURRICULO_POSSE}\\b|\\b(?:estou\\s+|to\\s+|tou\\s+|ando\\s+|fiquei\\s+)?sem\\s+(?:nenhum\\s+|nenhuma\\s+)?(?:${RETORNO_CURRICULO})\\s+(?:do|da|de|sobre)\\s+${CURRICULO_POSSE}\\b|\\bninguem\\s+(?:deu\\s+(?:${RETORNO_CURRICULO})|retornou|respondeu|ligou|chamou|entrou\\s+em\\s+contato)\\s+(?:do|da|de|sobre)\\s+${CURRICULO_POSSE}|\\bnao\\s+(?:me\\s+)?(?:ligaram|chamaram|retornaram)\\s+(?:do|da|de|sobre)\\s+${CURRICULO_POSSE}|\\b${CURRICULO_POSSE}\\b(?:(?!\\bnao\\b)[^.]){0,24}\\b(?:nao\\s+(?:recebi|tive)\\s+(?:nenhum\\s+|nenhuma\\s+|ainda\\s+)?(?:${RETORNO_CURRICULO})|sem\\s+(?:${RETORNO_CURRICULO})|nenhuma\\s+(?:noticia|resposta|novidade)|nada\\s+de\\s+(?:retorno|resposta|noticia))\\b\\b|\\bnao\\s+(?:me\\s+)?(?:deram|deu)\\s+(?:${RETORNO_CURRICULO})\\s+(?:do|da|de|sobre)\\s+${CURRICULO_POSSE}\\b|\\bnao\\s+(?:veio|chegou|saiu)\\s+(?:nenhum\\s+|nenhuma\\s+)?(?:${RETORNO_CURRICULO})\\s+(?:do|da|de|sobre)\\s+${CURRICULO_POSSE}\\b|\\b(?:o\\s+|a\\s+)?(?:${RETORNO_CURRICULO})\\s+(?:do|da|de|sobre)\\s+${CURRICULO_POSSE}\\b[^.]{0,24}\\bnao\\s+(?:veio|chegou|saiu)\\b|\\b(?:cade|alguma|algum|tem|teve|chegou|veio|saiu)\\s+(?:o\\s+|a\\s+)?(?:${RETORNO_CURRICULO})\\s+(?:do|da|de|sobre)\\s+${CURRICULO_POSSE}\\b`), motivo: "mandar-curriculo" },
  // Retorno ausente vizinho (reauditoria 23 item 3), mesmo slot
  // mandar-currículo: nunca recebi/tive retorno/resposta do meu
  // currículo, deixei/mandei currículo faz tempo/um mês/uma
  // semana e nada (nas duas ordens), não (me) responderam
  // (sobre) meu currículo. Currículo obrigatório (pedido/pizza
  // não casa); curso/festa barram pelo motivo central e negação
  // da entrega ("não deixei currículo faz tempo e nada") derruba.
  // Mesmo slot (reauditoria 24 item 1): até agora/hoje nada do meu
  // currículo (nas duas ordens), mandei/deixei currículo (semana
  // passada) e não/ninguém respondeu, já faz tempo/um mês que
  // deixei/mandei meu currículo aí (sem precisar do "e nada").
  { re: new RegExp(`\\bnunca\\s+(?:recebi|tive|obtive)\\s+(?:nenhum\\s+|nenhuma\\s+)?(?:${RETORNO_CURRICULO})(?:\\s+(?:nenhum|nenhuma))*\\s+(?:do|da|de|sobre|referente\\s+(?:ao|a))\\s+${CURRICULO_POSSE}\\b|\\bnunca\\s+(?:me\\s+)?(?:responderam|retornaram|ligaram|chamaram)\\s+(?:sobre\\s+|do\\s+|da\\s+|de\\s+)?${CURRICULO_POSSE}\\b|\\b(?:nao|ninguem)\\s+(?:me\\s+)?(?:responderam|respondeu|retornaram|retornou)(?:\\s+ainda)?\\s+(?:sobre\\s+|do\\s+|da\\s+|de\\s+)?${CURRICULO_POSSE}(?:\\s+ainda)?\\b|\\b(?:deixei|mandei|enviei|entreguei|passei|levei|apresentei|encaminhei)\\b[^.]{0,20}\\bcurriculos?\\b[^.]{0,24}\\bfaz\\s+(?:tempo|muito tempo|um tempao|um mes|uma semana|duas semanas|uns dias|alguns dias|\\d+\\s+dias)\\b[^.]{0,24}\\b(?:e\\s+)?(?:nada|ate hoje nada|nenhum retorno|nenhuma resposta|ninguem chamou|ninguem ligou)\\b|\\bfaz\\s+(?:tempo|muito tempo|um tempao|um mes|uma semana|duas semanas|uns dias|alguns dias|\\d+\\s+dias)\\s+que\\s+(?:deixei|mandei|enviei|entreguei|passei|levei|apresentei|encaminhei)\\b[^.]{0,20}\\bcurriculos?\\b[^.]{0,24}\\b(?:e\\s+)?(?:nada|ate hoje nada|nenhum retorno|nenhuma resposta|ninguem chamou|ninguem ligou)\\b|\\bate\\s+(?:agora|hoje)\\s+nada\\s+(?:do|da|de|sobre)\\s+${CURRICULO_POSSE}\\b|\\bnada\\s+(?:do|da|de|sobre)\\s+${CURRICULO_POSSE}\\b[^.]{0,16}\\bate\\s+(?:agora|hoje)\\b|\\b(?:deixei|mandei|enviei|entreguei|passei|levei|apresentei|encaminhei)\\b[^.]{0,20}\\bcurriculos?\\b[^.]{0,40}\\b(?:nao|ninguem)\\s+(?:me\\s+)?(?:responderam|respondeu|retornaram|retornou|ligaram|ligou|chamaram|chamou)\\b|\\b(?:ja\\s+)?faz\\s+(?:tempo|muito tempo|um tempao|um mes|uma semana|duas semanas|uns dias|alguns dias|\\d+\\s+dias)\\s+que\\s+(?:deixei|mandei|enviei|entreguei|passei|levei|apresentei|encaminhei)\\b[^.]{0,20}\\bcurriculos?\\b(?:\\s+(?:ai|aqui|pra voces|para voces|com voces|com vcs|na loja|na pizzaria))?\\s*$|\\b(?:deixei|mandei|enviei|entreguei|passei|levei|apresentei|encaminhei)\\b[^.]{0,20}\\bcurriculos?\\b[^.]{0,24}\\bfaz\\s+(?:tempo|muito tempo|um tempao|um mes|uma semana|duas semanas|uns dias|alguns dias|\\d+\\s+dias)(?:\\s+(?:ai|aqui))?\\s*$`), motivo: "mandar-curriculo" },
  // Não/ninguém chamaram pra entrevista ainda (reauditoria 23
  // item 3), mesmo slot entrevista: retorno ausente sem precisar
  // repetir o currículo. Curso/festa ao lado barram pelo motivo
  // central.
  { re: /\b(?:ainda\s+)?(?:nao|ninguem)\s+(?:me\s+)?(?:chamaram|chamou|ligaram|ligou|retornaram|retornou|convocaram|convocou)\s+(?:pra|para|pro)\s+entrevista(?:\s+(?:ainda|ate hoje))?\b|\bainda\s+ninguem\s+(?:me\s+)?(?:chamou|ligou|retornou)\s+(?:pra|para|pro)\s+entrevista\b/, motivo: "entrevista-vaga" },
  // Retorno de entrevista feita / currículo em análise / tempo +
  // nada (reauditoria 26 item 2), por construção nos mesmos slots
  // entrevista/currículo: fiz entrevista (aí) semana passada/
  // retrasada + já escolheram/decidiram alguém / e nada; já
  // fizeram a entrevista, escolheram alguém?; ainda estão
  // analisando meu currículo / meu currículo tá em análise ainda;
  // deixei meu currículo aí semana retrasada/passada e nada.
  // Entrevista/currículo obrigatórios (retorno de pedido/pizza
  // não casa); curso/festa barram pelo motivo central e negação
  // da entrevista feita ("não fiz entrevista, escolheram
  // alguém?") derruba pelo motivo negável.
  { re: /\b(?:ja\s+)?(?:fiz|fizemos|fizeram|fez)\s+(?:a\s+|uma\s+|minha\s+|o\s+)?entrevistas?\b[^.]{0,48}\b(?:(?:ja\s+)?(?:escolheram|decidiram|selecionaram|escolheu|decidiu)(?:\s+(?:alguem|outra pessoa|o candidato|a candidata))?|(?:e\s+)?nada(?:\s+ate\s+(?:agora|hoje))?|ainda\s+nada|nada\s+ainda|alguma\s+(?:resposta|novidade|noticia|posicao)|(?:me\s+)?(?:chamaram|ligaram|retornaram)|fui\s+(?:aprovado|aprovada)|passei(?:\s+na\s+entrevista)?)\b|\b(?:(?:ja\s+)?(?:escolheram|decidiram|selecionaram)(?:\s+alguem)?|alguma\s+(?:resposta|novidade|noticia))\b[^.]{0,48}\bentrevistas?\s+(?:que\s+)?(?:eu\s+)?(?:fiz|fizemos)\b|\bminha\s+entrevista\s+(?:foi|era)\b[^.]{0,40}\b(?:(?:ja\s+)?(?:escolheram|decidiram|selecionaram)(?:\s+alguem)?|(?:e\s+)?nada(?:\s+ate\s+(?:agora|hoje))?|alguma\s+(?:resposta|novidade|noticia))\b/, motivo: "entrevista-vaga" },
  // Passei pela/na entrevista + espera (reauditoria 27 item 4),
  // mesmo slot entrevista: passei pela entrevista semana passada,
  // e aí, decidiram? / passei na entrevista, alguma resposta? —
  // entrevista + espera obrigatórios (retorno de pedido fora).
  { re: /\b(?:ja\s+)?passei\s+(?:pela|na|da|de)\s+(?:a\s+|uma\s+|minha\s+)?entrevistas?\b[^.]{0,48}\b(?:(?:ja\s+)?(?:escolheram|decidiram|selecionaram|escolheu|decidiu)(?:\s+(?:alguem|outra pessoa))?|alguma\s+(?:resposta|novidade|noticia|posicao)|(?:e\s+)?nada(?:\s+ate\s+(?:agora|hoje))?|ainda\s+nada|nada\s+ainda|(?:me\s+)?(?:chamaram|ligaram|retornaram)|fui\s+(?:aprovado|aprovada))\b/, motivo: "entrevista-vaga" },
  { re: /\b(?:ainda\s+)?(?:estao|tao|esta|ta|estou)?\s*analisando\s+(?:o\s+|os\s+|as\s+|meu\s+|meus\s+|nosso\s+|nossos\s+|esse\s+|esses\s+|este\s+|estes\s+)?curriculos?\b|\bcurriculos?\b[^.]{0,24}\b(?:em\s+analise|analisando)\b|\b(?:ainda\s+)?nao\s+(?:analisaram|analisou|olharam|olhou)\s+(?:o\s+|os\s+|meu\s+|meus\s+)?curriculos?\b/, motivo: "mandar-curriculo" },
  // Retorno de currículo enviado + já viram/receberam/olharam
  // (reauditoria 28 item 3), mesmo slot mandar-currículo: mandei/
  // enviei/deixei (meu) currículo ontem/aí, já viram? — e já
  // viram/receberam meu currículo? Currículo obrigatório
  // (retorno de pedido fora); curso/festa barram pelo motivo
  // central e negação da entrega derruba.
  { re: /\b(?:ja\s+)?(?:deixei|entreguei|passei|mandei|enviei|levei|trouxe|apresentei|encaminhei|anexei|repassei|compartilhei|despachei|protocolei|subi|cadastrei)\b[^.]{0,24}\bcurriculos?\b(?:(?!\bnao\b)[^.]){0,64}\b(?:ja\s+)?(?:viram|viu|receberam|recebeu|olharam|olhou|analisaram|analisou|deram uma olhada|deu uma olhada|conseguiram\s+(?:ver|olhar|analisar|receber|dar uma olhada)|conseguiu\s+(?:ver|olhar|analisar|receber|dar uma olhada))\b|\b(?:ja\s+)?(?:viram|viu|receberam|recebeu|olharam|olhou|analisaram|analisou)\b[^.]{0,24}\bcurriculos?\b|\b(?:conseguiram|conseguiu)\s+(?:ver|olhar|analisar)\b[^.]{0,24}\bcurriculos?\b|\b(?:deram|deu)\s+uma\s+olhada\b[^.]{0,24}\bcurriculos?\b/, motivo: "mandar-curriculo" },
  { re: /\b(?:ja\s+)?(?:deixei|mandei|enviei|entreguei|passei|levei|apresentei|encaminhei)\b[^.]{0,24}\bcurriculos?\b[^.]{0,40}\b(?:semana\s+(?:passada|retrasada)|mes\s+passado|ontem|faz\s+(?:tempo|uma\s+semana|duas\s+semanas|um\s+mes|uns\s+dias|alguns\s+dias|\d+\s+dias))\b[^.]{0,32}\b(?:(?:e\s+)?nada(?:\s+ate\s+(?:agora|hoje))?|(?:ja\s+)?(?:escolheram|decidiram|selecionaram)(?:\s+alguem)?)\b|\b(?:semana\s+(?:passada|retrasada)|mes\s+passado)\b[^.]{0,32}\b(?:deixei|mandei|enviei|entreguei|passei|levei)\b[^.]{0,24}\bcurriculos?\b[^.]{0,32}\b(?:(?:e\s+)?nada(?:\s+ate\s+(?:agora|hoje))?|(?:ja\s+)?(?:escolheram|decidiram|selecionaram)(?:\s+alguem)?)\b/, motivo: "mandar-curriculo" },
  // Menor da reauditoria 26: agendar entrevista ou só chegar, no
  // mesmo slot entrevista — "precisa agendar entrevista ou é só
  // chegar?", "a entrevista é só chegar ou agenda antes?".
  // Entrevista obrigatória (agendar entrega/pedido não casa).
  { re: /\b(?:precisa|preciso|tem\s+que|necessita|e\s+preciso)\s+(?:agendar|marcar)\s+(?:a\s+|uma\s+)?entrevistas?\b[^.]{0,32}\b(?:chegar|aparecer|ir|comparecer)\b|\bentrevistas?\b[^.]{0,24}\b(?:so\s+)?(?:chegar|aparecer)\b[^.]{0,24}\b(?:agendar|agenda|marcar|marca)\b|\bentrevistas?\b[^.]{0,24}\b(?:agendar|agenda|marcar|marca)\b[^.]{0,24}\b(?:so\s+)?(?:chegar|aparecer)\b|\b(?:agendar|marcar)\s+(?:a\s+|uma\s+)?entrevistas?\s+ou\s+(?:e\s+)?so\s+(?:chegar|aparecer)\b/, motivo: "entrevista-vaga" },
  { re: /\b(curriculo)\b[^.]{0,20}\b(vaga|emprego|trabalho|trabalhar)\b/, motivo: "curriculo-vaga" },
  { re: /\b(procuro|procurando|procurar|procurarmos|procuramos|busco|buscando|buscar|buscarmos|buscamos|preciso|precisando|precisamos|quero|queria|queremos|queriamos|atras de|arranja|arruma|consegue|conseguir)\b[^.]{0,16}\b(emprego|trabalho|vaga)\b/, motivo: "procuro-emprego" },
  // Candidato central sem cargo (reauditoria 4 item 3): "tem trabalho
  // aí pra mim?" / "tem emprego aí pra mim?" — mesmo âncora do serviço
  // (pra mim/aí/com vocês/na loja); "tem trabalho de eletricista" e
  // pedido meu são barrados nas guardas do loop.
  { re: /\b(tem|teria|ha|algum|alguma|sobrou)\b[^.]{0,20}\b(trabalho|emprego)\b[^.]{0,24}\b(pra mim|ai|com voces|com vcs|na loja|na pizzaria)\b|\b(trabalho|emprego)\s+pra mim\b/, motivo: "tem-trabalho" },
  // "tenho interesse na vaga (que vocês anunciaram)" / "interesse em
  // trabalhar aí" — também com saudação na frente ("boa noite, ...").
  { re: /\b(tenho|tive)\s+interesse\b[^.]{0,20}\b(vaga|vagas|emprego|trabalho|trabalhar)\b/, motivo: "interesse-vaga" },
  // "vi o anúncio da vaga, ainda dá tempo?" / "sobre a vaga que
  // anunciaram" / "boa noite, sobre a vaga".
  { re: /\b(vi\s+(o\s+)?anuncio|anuncio)\b[^.]{0,16}\b(vaga|vagas|emprego|trabalho)\b|\bvagas?\b[^.]{0,20}\b(anunciaram|anunciou|publicaram|postaram|divulgaram|anunciada|anunciado)\b|\bsobre\s+(a|essa|esta)\s+vaga\b/, motivo: "anuncio-vaga" },
  // "estou em busca de emprego/uma vaga/trabalho" / "em busca de trabalho".
  { re: /\b(estou|to|tou|ando)\s+em\s+busca\s+de\b[^.]{0,16}\b(emprego|vaga|trabalho|servico|oportunidade|colocacao)\b|^em\s+busca\s+de\b[^.]{0,16}\b(emprego|vaga|trabalho|servico|oportunidade|colocacao)\b/, motivo: "em-busca" },
  // "como faço pra me inscrever pra vaga?" / "quero me inscrever pra
  // vaga" (inscrever no curso não casa: exige vaga/emprego/processo).
  { re: /\b(quero|queria|posso|vou)?\s*(me inscrever|me inscrevo|inscrever|inscrevo|inscricao)\b[^.]{0,20}\b(vaga|vagas|emprego|processo seletivo|trabalhar)\b/, motivo: "inscrever-vaga" },
  // Candidato central (reauditoria 5 item 3): aceitando/recebendo
  // currículo (também com saudação/advérbio: "boa noite, vocês estão
  // aceitando currículo ainda?"); objeto currículo obrigatório —
  // "aceitando pedido ainda?" não casa.
  { re: /\b(aceitando|recebendo|pegando|aceitam|recebem|pegam)\b[^.]{0,16}\bcurriculos?\b/, motivo: "aceitando-curriculo" },
  // "estão aceitando gente nova?" / "vocês aceitam gente nova?"
  // (reauditoria 8 item 3): mesmo slot de pegando gente nova.
  // Motivo central: curso/reserva ao lado barram ("aceitando gente
  // pro curso/pra festa" não é vaga; a palavra currículo da frase
  // vizinha também não salva, igual aceitando-currículo).
  { re: new RegExp(`\\b(aceitando|aceitam|aceita|recebendo|recebem)\\b[^.]{0,20}\\b(${CARGOS}|mao de obra)\\b`), motivo: "aceitando-gente" },
  // Seleção/concorrer: "quero participar da seleção", "como faço pra
  // concorrer à vaga?", "tem seleção aberta aí?", "estão fazendo seleção
  // de funcionários?". Seleção de sabores/pizzas/cardápio/rodízio (menu)
  // não casa — lookahead barra o objeto de cardápio.
  { re: /\b(participar|participo|participando|entrar)\b[^.]{0,20}\bselecao\b(?!\s+de\s+(sabores|sabor|pizzas|pizza|cardapio|rodizio|ingredientes|bebidas|sobremesas)\b)/, motivo: "selecao" },
  { re: /\b(tem|ha|abriu|aberta|aberto|fazendo|fazer|realizando|realizar)\b[^.]{0,24}\bselecao\b(?!\s+de\s+(sabores|sabor|pizzas|pizza|cardapio|rodizio|ingredientes|bebidas|sobremesas)\b)|\bselecao\s+(aberta|aberto)\b/, motivo: "selecao" },
  { re: /\b(concorrer|concorrendo)\b[^.]{0,20}\b(vaga|vagas|emprego|selecao|cargo)\b|\b(quero|queria|posso|como faco pra|como faco para)\s+concorrer(?:\s+(ai|na loja|na pizzaria))?$/, motivo: "selecao" },
  // "vocês contratam?" / "vocês contratam aí na pizzaria?" sem objeto
  // (ancorado no fim, igual "tão contratando?"): "vocês contratam
  // buffet pra festa?" não casa.
  { re: /\b(voces|vcs)\s+(contratam|admitem)(?:\s+(?:ai|agora|hoje|atualmente|no momento|na pizzaria|na loja|ai na pizzaria|ai na loja))?$/, motivo: "contratam" },
  // "tem contratação aberta aí?" / "tem contratação de entregador aberta?"
  { re: new RegExp(`\\bcontratacao\\s+(esta\\s+)?(aberta|aberto)\\b|\\bcontratacao\\s+de\\b[^.]{0,24}\\b(${CARGOS_VAGA})\\b|\\b(tem|ha|abriu)\\s+contratacao(?:\\s+(?:ai|na loja|na pizzaria|agora|hoje))?$`), motivo: "contratacao-aberta" },
  // Candidato central (reauditoria 8 item 3), mesmo slot de
  // vaga/contratação aberta: "tem algum cargo aberto aí?", "tem cargo
  // aberto de entregador?", "algum cargo aberto na loja?". Motivo
  // central: reserva/curso/pedido ao lado continuam barrando.
  { re: new RegExp(`\\b(tem|teria|ha|existe|algum|alguma|abriu|sobrou)\\b[^.]{0,24}\\bcargos?\\b[^.]{0,20}\\b(aberto|aberta|abertos|abertas|disponivel|disponiveis|vago|vaga|ai|pra mim|na loja|na pizzaria|de\\s+(${CARGOS_VAGA}))\\b|\\bcargos?\\s+(aberto|aberta|disponivel|vago)\\b`), motivo: "cargo-aberto" },
  // "é fichado aí?" / "o serviço é fichado?" (reauditoria 12 item 2):
  // fichado é o mesmo slot de carteira assinada.
  // "vocês assinam carteira?" / "assina carteira aí?" / "é de carteira
  // assinada?" — pergunta de vínculo, é candidato. Mesmo slot com o
  // verbo comum da reauditoria 9: "vocês registram em/na carteira?",
  // "registra em carteira?", "a vaga registra em carteira?",
  // "é registrado em carteira?", "registro em carteira?".
  { re: /\b(assinam|assina|assinando|registram|registra|registrando|ficham|ficha)\s+(em\s+|na\s+|a\s+)?carteira\b|\bcarteira\s+(assinada|registrada)\b|\b(registrado|registrada|registro)\s+(e\s+)?(em|na)\s+carteira\b|\b(e|servico|trabalho|emprego|vaga)\s+(e\s+)?fichad[oa]\b|\bfichad[oa]\s+(ai|na loja|na pizzaria|com voces|com vcs)\b|\bficham\s+ai\b|^(e\s+)?fichad[oa]$|\b(e|emprego|trabalho|servico|vaga)\b(?:(?!\bnao\b)[^.]){0,20}\bregistrad[oa]\b|\bregistrad[oa]\s+(o emprego|o trabalho)\b|\bregistram\s+ai\b|\b(contratam|contrata|admitem|aceitam|pegam)\s+com\s+(registro|carteira assinada|clt)(\s+(ai|na loja|na pizzaria))?$/, motivo: "carteira-assinada" },
  // Mesmo slot com objeto gente/cargo (reauditoria 10 item 3):
  // "vocês registram o funcionário?", "registram funcionário em
  // carteira?", "registram o entregador?" — registrar gente é vínculo.
  { re: new RegExp(`\\b(registram|registra|registrando|ficham|ficha|fichando)\\b[^.]{0,24}\\b(${CARGOS_VAGA})\\b`), motivo: "carteira-assinada" },
  // "tem registro (aí) pra entregador/garçom?" (reauditoria 14 item 1),
  // mesmo slot carteira: registro pra cargo é pergunta de vínculo;
  // negação derruba ("não tem registro pra entregador").
    // "Tem registro aí na loja?" (reauditoria 17 item 1) no mesmo
  // slot: destino aí/loja/pizzaria fechando a pergunta.
  { re: new RegExp(`\\b(tem|teria|ha|existe)\\s+registro\\b[^.]{0,24}\\b(pra|para|pro)\\s+(${CARGOS_VAGA})\\b|\\bregistro\\s+(pra|para|pro)\\s+(${CARGOS_VAGA})\\b|\\b(tem|teria|ha)\\s+registro(\\s+ai)?(\\s+(na loja|na pizzaria|com voces|com vcs))?$`), motivo: "carteira-assinada" },
  // "É com registro aí/pra entregador?", "o trabalho é com registro
  // aí?", "com registro aí pra garçom?" (reauditoria 15 item 1),
  // mesmo slot carteira: com registro + aí/loja/pra cargo fechando a
  // pergunta de vínculo ("com registro do pedido" não casa); negação
  // derruba pelo motivo negável.
    // Mesmo slot (reauditoria 17 item 1): "é com registro aí na
  // loja?" (destino aí + loja em sequência) e "trabalha(m) com
  // registro aí na loja?" — sujeito trabalha/trabalham igual "é".
  { re: new RegExp(`\\b(e|trabalho|emprego|servico|vaga|trabalha|trabalham)\\s+(e\\s+)?com\\s+registro\\b(\\s+ai)?(\\s+(na loja|na pizzaria|com voces|com vcs))?(\\s+(pra|para|pro)\\s+(${CARGOS_VAGA}))?$|\\bcom\\s+registro(\\s+ai)?(\\s+(na loja|na pizzaria))?\\s+(pra|para|pro)\\s+(${CARGOS_VAGA})$|^com\\s+registro\\s+ai(\\s+(na loja|na pizzaria))?$`), motivo: "carteira-assinada" },
  // Registrado com trabalha(m)/contrata(m) (reauditoria 18 item 1),
  // mesmo slot carteira: "trabalha/trabalham/contrata registrado
  // aí?". Negação derruba pelo motivo negável.
  { re: new RegExp(`\\b(trabalha|trabalham|contrata|contratam)\\s+registrad[oa]s?\\b(\\s+(ai|na loja|na pizzaria|com voces|com vcs))?(\\s+(pra|para|pro)\\s+(${CARGOS_VAGA}))?|\\bregistrad[oa]\\s+(ai|na loja|na pizzaria)\\b`), motivo: "carteira-assinada" },
  // Registro pra quem trabalha/entra/for contratado (reauditoria
  // 22 item 1), mesmo slot carteira: tem registro pra quem
  // trabalha/entra/começa/for contratado aí, vocês registram quem
  // trabalha/entra, é com registro pra quem trabalha, assinam
  // carteira de quem trabalha, quem trabalha é registrado/tem
  // registro. Registro do pedido não casa (quem + verbo de vínculo
  // obrigatório); negação derruba pelo motivo negável e curso/
  // festa barram pelo motivo central.
  { re: new RegExp(`\\b(?:tem|teria|ha|existe)\\s+registro\\b(?:(?!\\b(?:curso|treinamento|aula|festa)\\b)[^.]){0,24}\\b(?:pra|para|pro)\\s+${QUEM_TRABALHA}\\b|\\bregistro\\s+(?:pra|para|pro)\\s+${QUEM_TRABALHA}\\b|\\b(?:registram|registra|registrando|ficham|ficha|fichando)\\s+${QUEM_TRABALHA}\\b|\\bcom\\s+registro\\s+(?:pra|para|pro)\\s+${QUEM_TRABALHA}\\b|\\b(?:assinam|assina|assinando)\\s+(?:a\\s+)?carteira\\s+(?:de|pra|para|pro)\\s+${QUEM_TRABALHA}\\b|\\bcarteira\\s+(?:assinada|registrada)\\s+(?:pra|para|pro)\\s+${QUEM_TRABALHA}\\b|\\b${QUEM_TRABALHA}\\b[^.]{0,24}\\b(?:e\\s+registrad[oa]|tem\\s+registro|e\\s+fichad[oa]|tem\\s+carteira\\s+assinada)\\b`), motivo: "carteira-assinada" },
  // Precisa ter moto própria pra entregar (reauditoria 18 item 1),
  // mesmo slot condição de veículo: precisa/tem que/exigem veículo
  // próprio + destino de entrega/trabalho, ou veículo própria
  // obrigatória. Motivo central: estacionar/curso/festa barram e
  // negação derruba.
  // Mesmo slot (reauditoria 19 menor): precisa(m) que (eu) tenha e
  // é preciso ter veículo (próprio) pra entrega/entregar — "precisa
  // de moto pra entregar aí?", "precisam que eu tenha moto própria
  // pra entrega?", "é preciso ter moto própria pra entregar aí?".
  // Estacionar continua fora (destino é entrega/trabalho, não aí
  // pelado sem veículo próprio) e negação derruba.
  { re: /\b(precisa|precisam|e preciso|preciso|necessario|obrigatorio|exigem|exige|tem que)\s+(que\s+(eu\s+)?tenha\s+|ter\s+|de\s+)?(moto|bicicleta|bike|carro|veiculo)\s+(propria|proprio)\b(?:[^.]{0,32}\b(pra entregar|para entregar|pra entrega|para entrega|pra trabalhar|para trabalhar|pra ser entregador|para ser entregador|pra vaga|para vaga|de entregador|ai|na loja|na pizzaria)\b|$)|\b(precisa|precisam|e preciso|preciso|tem que|exigem|exige)\s+(que\s+(eu\s+)?tenha\s+|ter\s+|de\s+)?(moto|bicicleta|bike|carro|veiculo)\b[^.]{0,32}\b(pra entregar|para entregar|pra entrega|para entrega|pra trabalhar|para trabalhar|pra ser entregador|para ser entregador)\b|\b(moto|bicicleta|bike|carro|veiculo)\s+(propria|proprio)\s+(e\s+)?(obrigatoria|obrigatorio|necessaria|necessario|precisa)\b[^.]{0,32}\b(pra entregar|para entregar|pra entrega|para entrega|pra trabalhar|para trabalhar|ai|na loja|na pizzaria)\b/, motivo: "sem-experiencia-aprendiz" },
  // Veículo alternativo/requisito (reauditoria 20 item 1), mesmo
  // slot condição de veículo: pode/posso/dá pra/serve entregar ou
  // fazer (a/as) entrega(s) de bicicleta/bike/a pé (artigo no
  // mesmo slot, reauditoria 21 item 2), pode ser/serve bicicleta/
  // bike/moto emprestada pra entregar/entrega (ou só moto), tenho
  // só bike/bicicleta velha ou minha bicicleta é velhinha + serve/
  // dá pra entregar, precisa/exigem/tem que ter/é preciso ter CNH/
  // habilitação/carteira de habilitação/de moto/de motorista pra
  // entregar/entrega/ser entregador, e moto que uso não é minha/
  // minha moto não é minha + pegam/aceitam/serve pra entregar.
  // Motivo central: estacionar/curso/festa barram e negação derruba
  // ("não precisa ter CNH pra entregar" não dispara).
  { re: /\b(pode|posso|da pra|serve|consigo|consegue)\b[^.]{0,24}\b(entregar|fazer\s+(?:a\s+|as\s+|uma\s+|umas\s+)?entregas?|trabalhar)\b[^.]{0,24}\b(de bicicleta|de bike|a pe|de moto emprestada|com moto emprestada|com bicicleta|com bike|de moto|de carro|com moto|com carro|de biz|de pop|de scooter|com biz|com pop|com scooter)\b|\b(pode ser|serve|da pra ser|posso usar|pode usar)\b[^.]{0,20}\b(bicicleta|bike|moto emprestada|bicicleta emprestada|bike emprestada|emprestada|emprestado)\b[^.]{0,32}\b(pra entregar|para entregar|pra entrega|para entrega|pra trabalhar|para trabalhar|ou tem que ser moto|ou so de moto|ou so moto)\b|\b(tenho\s+so|so\s+tenho|tenho|minha|meu)?\s*(uma\s+|um\s+)?(bicicleta|bike|moto)\s+(e\s+|ta\s+|esta\s+)?(velha|velhinha|velho|usada|usado|antiga|antigo)\b(?:(?!\bnao\b)[^.]){0,40}\b(serve|da pra|pode|aceitam|pegam)\b[^.]{0,24}\b(entregar|entrega|trabalhar)\b|\b(precisa|precisam|e preciso|preciso|necessario|obrigatorio|exigem|exige|tem que|deve)\s+(ter\s+|de\s+)?(cnh|habilitacao|carteira de habilitacao|carteira de moto|carteira de motorista)\b[^.]{0,32}\b(pra entregar|para entregar|pra entrega|para entrega|pra ser entregador|para ser entregador|pra trabalhar|para trabalhar|de entregador|ai|na loja|na pizzaria)\b|\b(moto|bicicleta|bike|carro|veiculo)\b[^.]{0,32}\bnao e (minha|meu)\b[^.]{0,48}\b(aceitam|aceita|pegam|pega|serve|da pra|pode)\b[^.]{0,24}\b(entregar|entrega|trabalhar|ai)\b/, motivo: "sem-experiencia-aprendiz" },
  // Veículo posse/emprestado + posso/consigo entregar
  // (reauditoria 22 item 1), mesmo slot condição de veículo:
  // tenho bike/bicicleta/moto, minha bike tá boa, uso a moto do
  // meu irmão/pai, moto/bicicleta emprestada, tenho bicicleta
  // própria + posso/consigo/dá pra/serve entregar ou fazer (a/as)
  // entregas (nas duas ordens) ou aceitam/pegam. Segmento
  // temperado não atravessa "não posso/consigo/quero" e "não tenho
  // bike" é derrubado pela negação; sem veículo, estacionar,
  // curso/festa e teste sem cargo continuam fora.
  // Mesmo slot (reauditoria 24 item 1 + menor scooter): biz/pop/
  // scooter no veículo declarado e na experiência de entrega, e
  // veículo/experiência + âncora precisam/precisa/precisando aí
  // ("entrego de moto/bike, precisam aí?", "faço entrega de moto,
  // precisam aí?", "tenho moto/biz, precisam aí?").
  { re: new RegExp(`\\b(?:${VEICULO_DECLARADO}|${EXPERIENCIA_ENTREGA_VEICULO})\\b(?:(?!\\bnao\\s+(?:posso|consigo|da|serve|quero|vou)\\b)[^.]){0,40}\\b(?:${ACAO_ENTREGA_VEICULO}|(?:voces\\s+|vcs\\s+)?(?:aceitam|aceita|pegam|pega|contratam|contrata)\\b(?!\\s+(?:cartao|pix|vale|credito|debito)\\b)|(?:${ANCORA_PRECISAM_AI})\\b(?:\\s+(?:ai|aqui))?\\s*$)|\\b${ACAO_ENTREGA_VEICULO}\\b(?:(?!\\bnao\\s+(?:posso|consigo|da|serve|quero|vou)\\b)[^.]){0,40}\\b(?:${VEICULO_DECLARADO}|${EXPERIENCIA_ENTREGA_VEICULO})\\b|\\b(?:${ANCORA_PRECISAM_AI})\\b(?:(?!\\bnao\\s+(?:posso|consigo|da|serve|quero|vou|tenho)\\b)[^.]){0,32}\\b(?:${VEICULO_DECLARADO}|${EXPERIENCIA_ENTREGA_VEICULO})\\b`), motivo: "sem-experiencia-aprendiz" },
  // CLT no slot carteira/registro (reauditoria 16 item 1): "tem CLT
  // pra atendente aí?", "é CLT aí na loja/pra garçom?", "vocês
  // contratam (em) CLT aí?", "a vaga/o emprego é CLT?" — pergunta de
  // vínculo igual carteira assinada/fichado. Negação derruba pelo
  // motivo negável ("não é CLT aí", "não tem CLT pra atendente").
  { re: new RegExp(`\\b(tem|teria|ha|existe)\\s+(registro\\s+)?clt\\b|\\b(e|vaga|emprego|trabalho|servico)\\s+(e\\s+)?clt\\b|\\bclt\\s+(ai|na loja|na pizzaria|com voces|com vcs)\\b|\\bclt\\s+(pra|para|pro)\\s+(${CARGOS_VAGA})\\b|\\b(contratam|contrata|contratando|registram|registra|ficham|ficha)\\s+(em\\s+|na\\s+|pela\\s+|pelo\\s+)?clt\\b|\\bregime\\s+clt\\b`), motivo: "carteira-assinada" },
  // "precisa ter/de experiência pra vaga?", "precisa experiência pra
  // ser entregador aí?" (reauditoria 10 item 3): experiência exigida
  // pra vaga/cargo é pergunta de candidato. Motivo central: curso/
  // festa ao lado barram ("experiência pra vaga do curso" não é vaga).
  { re: new RegExp(`\\b(precisa|precisam|preciso|necessario|obrigatorio)\\s+(ter\\s+|de\\s+)?experiencia\\b[^.]{0,40}\\b(vaga|vagas|emprego|trabalhar|equipe|ai|na loja|na pizzaria|ser\\s+(${CARGOS_VAGA}))\\b|\\bexperiencia\\b[^.]{0,32}\\b(necessaria|precisa|exigida|obrigatoria)\\b[^.]{0,32}\\b(vaga|vagas|emprego)\\b`), motivo: "experiencia-vaga" },
  // "como faço entrevista pra vaga?" / "posso fazer uma entrevista pra
  // vaga?" / "tem entrevista pra vaga de entregador?" (entrevista pra
  // vaga de <cargo> já disparava pelo vaga-de; sem cargo também é
  // candidato). Motivo central: curso/festa ao lado barram.
  { re: /\b(como|posso|quero|queria|vou|tem|ha|quando|onde)?\s*(faco|fazer|marcar|agendar|marcando|agendando)?\s*(uma\s+|a\s+)?entrevista\b[^.]{0,24}\b(vaga|vagas|emprego|cargo|trabalhar)\b|\bentrevista\s+(pra|para|da|de|do)\s+(vaga|emprego|cargo)\b/, motivo: "entrevista-vaga" },
  // Marcar/agendar/remarcar entrevista em 1ª pessoa sem "pra vaga"
  // (reauditoria 30 item 2), mesmo slot entrevista: "posso/quero/
  // dá pra/tem como/como faço pra marcar (uma) entrevista aí/
  // amanhã aí/com vocês/com o gerente", "como/onde marco/agendo/
  // remarco minha entrevista aí?", "marcar entrevista aí pode?" —
  // igual agendam entrevista aí / como funciona a entrevista aí.
  // Pedido direto sem verbo colado (reauditoria 31 item 1), mesmo
  // slot: pronome entre o modal e o verbo ("dá pra eu/gente/mim/
  // a gente marcar uma entrevista aí?", "tem como eu agendar…"),
  // quero/queria/gostaria de/preciso de (uma) entrevista aí/com
  // vocês/com o gerente sem verbo, e horário/dia/data de
  // entrevista ("tem horário pra/de entrevista aí?", "quais os
  // horários de entrevista aí?", "vocês têm horário pra
  // entrevista essa semana?"). Motivo central/negável: curso/
  // festa ao lado, finalidade de fornecedor/pagamento (barreira
  // própria) e negação ("não quero uma entrevista aí", "não tem
  // horário pra entrevista aí") continuam barrando.
  // Mesmo slot (reauditoria 32 item 1): arranja/consegue/arruma
  // (também consegue arranjar/arrumar) entrevista com o pronome
  // inteiro — pra mim/gente/a gente/nós/eu (ir) aí — e agenda de
  // entrevista em qualquer pergunta (qual a agenda de entrevista
  // aí?, agenda de entrevistas aí essa semana?, agenda de
  // entrevista aí tá aberta?), igual tem agenda/horário.
  { re: /\b(?:posso|podemos|quero|queremos|queria|vou|consigo|pretendo|preciso|gostaria de|da pra|tem como|como faco pra|como faco para)\s+(?:marcar|agendar|remarcar|reagendar)\s+(?:uma\s+|a\s+|minha\s+)?entrevistas?\b(?:\s+(?:ai|aqui|amanha|hoje|essa semana|com voces|com vcs|na loja|na pizzaria|pra amanha|para amanha|pra hoje|pra essa semana|com (?:o|a)\s+(?:gerente|responsavel|dono|dona|encarregado|encarregada)))?|\b(?:como|onde|quando)\s+(?:marco|agendo|remarco|reagendo)\s+(?:uma\s+|a\s+|minha\s+)?entrevistas?\b(?:\s+(?:ai|aqui|amanha|hoje|com voces|com vcs|na loja|na pizzaria))?|\b(?:marcar|agendar|remarcar|reagendar)\s+(?:uma\s+|a\s+|minha\s+)?entrevistas?\s+(?:ai|aqui|amanha|hoje|com voces|com vcs|na loja|na pizzaria)\s+(?:pode|da)\b|\b(?:da pra|da para|tem como|tem jeito de|tem jeito|posso|podemos)\s+(?:eu|mim|a gente|gente|nos)\s+(?:marcar|agendar|remarcar|reagendar|marcarmos|agendarmos|remarcarmos|reagendarmos|fazer)\s+(?:uma\s+|a\s+|minha\s+)?entrevistas?\b(?:\s+(?:ai|aqui|amanha|hoje|essa semana|com voces|com vcs|na loja|na pizzaria|pra amanha|para amanha|pra hoje|pra essa semana|com (?:o|a)\s+(?:gerente|responsavel|dono|dona|encarregado|encarregada)))?|(?<!da\s)\b(?:pra|para)\s+(?:eu|mim|a gente|gente|nos)\s+(?:marcar|agendar|remarcar|reagendar|marcarmos|agendarmos|remarcarmos|reagendarmos)\s+(?:uma\s+|a\s+|minha\s+)?entrevistas?\s+(?:ai|aqui|amanha|hoje|essa semana|com voces|com vcs|na loja|na pizzaria)\b|\b(?:quero|queria|queremos|queriamos|preciso|precisamos|gostaria|gostariamos|procuro|busco|procurando|buscando)(?:\s+muito)?(?:\s+de)?(?:\s+muito)?\s+(?:uma\s+|a\s+|minha\s+)?entrevistas?\b(?:\s+(?:ai|aqui|amanha|hoje|essa semana|com voces|com vcs|na loja|na pizzaria|pra amanha|para amanha|pra hoje|pra essa semana|pra trabalhar|para trabalhar|pra vaga|para vaga|com (?:o|a)\s+(?:gerente|responsavel|dono|dona|encarregado|encarregada)))?|\btenho\s+interesse\s+(?:em|numa|na|de)\s+(?:uma\s+|a\s+)?entrevistas?\b(?:\s+(?:ai|aqui|amanha|hoje|essa semana|com voces|com vcs|na loja|na pizzaria))?|\b(?:consegue|conseguem|arranja|arranjam|arruma|arrumam|arrumar|arranjar|conseguir)(?:\s+(?:arranjar|arrumar|conseguir))?\s+(?:uma\s+|a\s+)?entrevistas?\b(?:\s+(?:(?:pra|para)\s+(?:mim|gente|a gente|nos|eu(?:\s+ir)?)|ai|aqui|amanha|hoje|essa semana|com voces|com vcs|na loja|na pizzaria|com (?:o|a)\s+(?:gerente|responsavel|dono|dona|encarregado|encarregada)))+\b|\b(?:tem|teria|ha|existe|sobrou|sobra)\s+(?:algum\s+|alguma\s+|um\s+|uma\s+)?(?:horarios?|dias?|datas?|agenda)(?:\s+(?:disponivel|livre|vago|vaga))?\s+(?:pra|para|pro|de|da|do)\s+(?:uma\s+|a\s+)?entrevistas?\b(?:\s+(?:ai|aqui|amanha|hoje|essa semana|com voces|com vcs|na loja|na pizzaria|pra amanha|pra essa semana))?|\b(?:quais|qual|que)\s+(?:os\s+|o\s+|a\s+|as\s+)?(?:horarios?|dias?|datas?|agendas?)\s+(?:pra|para|pro|de|da|do)\s+(?:uma\s+|a\s+)?entrevistas?\b|\bagendas?\s+(?:pra|para|pro|de|da|do)\s+(?:uma\s+|a\s+)?entrevistas?\b(?:\s+(?:ai|aqui|amanha|hoje|essa semana|com voces|com vcs|na loja|na pizzaria))+(?!\s+nao\s+(?:ta|esta|tem|e)\b)(?:\s+(?:ta\s+|esta\s+|e\s+|eh\s+)?(?:aberta|aberto|disponivel|livre))?\b|\bagendas?\s+(?:pra|para|pro|de|da|do)\s+(?:uma\s+|a\s+)?entrevistas?\s+(?:ta|esta|e|eh)\s+(?:aberta|aberto|disponivel|livre)\b|\bque\s+(?:horarios?|dias?)\s+(?:tem|ha|e|eh)\s+(?:(?:pra|para|pro|de|da)\s+)?(?:uma\s+|a\s+)?entrevistas?\b|\b(?:horarios?|dias?|datas?)\s+(?:pra|para|pro|de|da|do)\s+(?:uma\s+|a\s+)?entrevistas?\s+(?:ai|aqui|amanha|hoje|essa semana|com voces|com vcs|na loja|na pizzaria)\b|\bquando\s+(?:e|eh|sao|serao|tem|ha)\s+(?:a\s+|as\s+|uma\s+)?entrevistas?\s+(?:ai|aqui|essa semana|na loja|na pizzaria|com voces|com vcs)\b/, motivo: "entrevista-vaga" },
  // Chegar pra entrevista/currículo é candidato (reauditoria 12
  // item 2): "posso aparecer/comparecer pra entrevista amanhã?",
  // "aparecer aí pra entrevista pode?", "posso dar um pulo aí pra
  // deixar currículo?" — mesmo verbo de chegada da reserva, mas com
  // destino entrevista/currículo/emprego. Motivo central: curso/
  // festa ao lado e negação continuam barrando.
  { re: /\b(posso|quero|queria|vou|da pra|consigo|pretendo)?\s*(aparecer|comparecer|passar|encostar|chegar|ir|dar um pulo|dar uma passada|dar uma chegada|dar uma passadinha)\b[^.]{0,36}\b(pra|para|pro)\s+(deixar\s+|entregar\s+)?(entrevista|curriculo)\b|\b(aparecer|comparecer|passar|encostar|dar um pulo|dar uma passada|dar uma chegada)\b[^.]{0,36}\b(pra|para)\s+procurar\s+(emprego|trabalho|vaga)\b|\b(vou|apareco|compareco|passo|encosto|chego|venho)\b[^.]{0,36}\b(pra|para|pro)\s+entrevista\b|\b(que horas|onde|quando|qual horario|qual o horario|que dia|qual endereco|qual o endereco|endereco)\b[^.]{0,20}\bentrevista\b|\bentrevista\b[^.]{0,24}\b(e|eh)?\s*(a\s+)?(que horas|onde|quando|que dia|qual horario|qual endereco)\b|\b(posso|vou|quero|queria|consigo|da pra|pretendo)\b[^.]{0,20}\bfazer\s+(a\s+|uma\s+)?entrevista\b|\bfazer\s+(a\s+|uma\s+)?entrevista\s+(ai|amanha|na loja|na pizzaria)\b/, motivo: "entrevista-vaga" },
  // Teste pra cargo e chamam pra entrevista (reauditoria 16 item 1),
  // mesmo slot entrevista: "tem teste (prático) pra pizzaiolo/
  // atendente aí?", "posso fazer teste pra atendente/vaga", "chamam/
  // ligam/convocam (os candidatos) pra entrevista essa semana?" —
  // igual marcam entrevista. Teste sem cargo/vaga ("teste aí na
  // cozinha") continua fora; curso/festa ao lado e negação barram
  // pelo motivo central/negável.
    // Mesmo slot (reauditoria 17 item 1 + menor prova prática):
  // teste/prova DE cargo igual pra cargo — "posso fazer um teste
  // de pizzaiolo aí?", "fazem teste de atendente aí?", "tem prova
  // (prática) pra/de entregador aí?". Teste/prova sem cargo/vaga
  // ("teste aí na cozinha") continua fora.
  { re: new RegExp(`\\b(tem|teria|ha|existe|fazem|faz|realizam)\\s+(um\\s+|uma\\s+)?(teste|prova)(\\s+(pratico|pratica))?\\b[^.]{0,32}\\b(pra|para|pro|de)\\s+(vaga|emprego|trabalhar|(${CARGOS_VAGA}))\\b|\\b(tem|teria|ha)\\s+(teste|prova)(\\s+(pratico|pratica))?\\s+ai\\s+(pra|para|pro|de)\\s+(${CARGOS_VAGA})\\b|\\b(posso|quero|queria|vou|da pra|consigo)?\\s*fazer\\s+(um\\s+|uma\\s+)?(teste|prova)(\\s+(pratico|pratica))?\\b[^.]{0,32}\\b(pra|para|pro|de)\\s+(vaga|emprego|trabalhar|(${CARGOS_VAGA}))\\b|\\b(teste|prova)(\\s+(pratico|pratica))?\\s+(pra|para|pro|de)\\s+(${CARGOS_VAGA}|vaga|emprego|cargo)\\b[^.]{0,40}\\b(tem|fazem|faz|ai|essa semana|na loja|na pizzaria)\\b`), motivo: "entrevista-vaga" },
  // Tem/fazem entrevista pra/de cargo (reauditoria 17 item 1),
  // mesmo slot entrevista: "tem entrevista pra atendente essa
  // semana aí?", "fazem entrevista pra atendente aí?", "entrevista
  // pra atendente tem essa semana aí?" e tem/fazem entrevista
  // aí/essa semana sem cargo. Curso/festa ao lado e negação
  // barram pelo motivo central/negável.
  { re: new RegExp(`\\b(tem|teria|ha|existe|fazem|faz|realizam|marcam|marca)\\s+(uma\\s+|a\\s+)?entrevista\\b[^.]{0,32}\\b(pra|para|pro|de)\\s+(vaga|emprego|cargo|trabalhar|(${CARGOS_VAGA}))\\b|\\bentrevista\\s+(pra|para|pro|de)\\s+(${CARGOS_VAGA}|vaga|emprego|cargo)\\b[^.]{0,40}\\b(tem|fazem|ai|essa semana|na loja|na pizzaria)\\b|\\b(tem|teria|ha|fazem|faz|marcam|marca|agendam|agenda)\\s+(uma\\s+)?entrevista\\s+(ai|essa semana|na loja|na pizzaria)\\b|\\bcomo\\s+(?:funciona|e|eh)\\s+(?:a\\s+|uma\\s+)?entrevista(?:\\s+(?:ai|aqui|na loja|na pizzaria|com voces|com vcs))?\\b`), motivo: "entrevista-vaga" },
  { re: /\b(chamam|chama|ligam|liga|convocam|convoca|marcam|marca|agendam|agenda)\b[^.]{0,36}\b(pra|para|pro)\s+entrevista\b|\bentrevista\b[^.]{0,32}\b(chamam|ligam|convocam|marcam)\b/, motivo: "entrevista-vaga" },
  // Estágio/estagiar/aprendiz: "procuro estágio aí", "tem estágio aí pra
  // mim?", "quero estagiar aí/como atendente", "quero ser aprendiz aí".
  // Curso barra via MOTIVOS_CENTRAIS ("estágio no curso", "inscrever no
  // curso de estágio" não são vaga).
  { re: /\b(procuro|procurando|busco|buscando|tem|ha|quero|queria|fazer)\s+(um\s+|uma\s+)?estagio\b|\b(quero|queria|posso|vou)\s+estagiar\b|\b(quero|queria|posso|vou)\s+ser\s+(jovem\s+|menor\s+)?aprendiz\b/, motivo: "estagio" },
  // "a vaga já foi preenchida?" / "já preencheram a vaga?"
  { re: /\bvagas?\b[^.]{0,36}\b(preenchida|preenchido|ocupada|fechada|encerrada)\b|\b(preencheram|preencheu)\b[^.]{0,16}\bvagas?\b/, motivo: "vaga-preenchida" },
  // "quero deixar meu contato pra vaga" / "posso deixar meu contato pra
  // quando abrir vaga?" (contato pra entrega/pedido não casa). Mesmo
  // slot com nome/telefone (reauditoria 9): "posso/tem como deixar meu
  // nome pra vaga?", "deixa meu nome aí pra vaga?", "onde deixo meu
  // nome/telefone pra vaga?" (nome pra reserva/mesa não casa: exige
  // vaga/emprego/trabalhar).
  { re: /\b(quero|queria|posso|vou|tem como|da pra|consigo)\b[^.]{0,24}\b(deixar|deixa|mandar|mando|enviar|envio|passar|passo)\b[^.]{0,32}\b(contato|nome|telefone|numero|whatsapp)\b[^.]{0,40}\b(vaga|vagas|emprego|trabalhar)\b|\b(deixo|deixar|deixa|mando|mandar|envio|enviar|passo|passar|onde deixo|como deixo|onde mando|como mando)\b[^.]{0,24}\b(contato|nome|telefone|numero|whatsapp)\b[^.]{0,40}\b(vaga|vagas|emprego|trabalhar)\b/, motivo: "deixar-contato" },
  // Regional: "procuro um serviço aí" / "tô precisando de um serviço" /
  // "tem algum serviço pra mim?" / "procuro um bico" = candidato.
  // Cliente contratando serviço ("serviço de eletricista/pintura", "na
  // minha casa") é barrado na guarda do loop, igual "trabalho de X".
  { re: /\b(procuro|procurando|busco|buscando|preciso|precisando|quero|queria|arruma|arrumar|atras de)\b[^.]{0,20}\b(servico|bico|trabalhinho)\b/, motivo: "procuro-servico" },
  { re: /\b(tem|teria|ha|algum|sobrou)\b[^.]{0,20}\b(servico|bico)\b[^.]{0,24}\b(pra mim|ai|com voces|com vcs|na loja|na pizzaria)\b|\b(servico|bico)\s+pra mim\b/, motivo: "procuro-servico" },
  // "quero uma oportunidade aí/com vocês/pra mim" (destino de emprego
  // obrigatório: "oportunidade de comprar pizza" não casa).
  { re: /\b(quero|queria|procuro|procurando|busco|buscando|tem|teria|alguma|uma)\b[^.]{0,20}\boportunidade\b[^.]{0,24}\b(ai|com voces|com vcs|pra mim|na pizzaria|na loja|no quadro|na equipe|no time|de trabalhar|de emprego)\b|^oportunidade\b[^.]{0,20}\b(ai|pra mim|com voces)\b/, motivo: "oportunidade" },
  // "contratam/aceitam/pegam sem experiência?" / "aceitam menor aprendiz?"
  // Mesmo slot com a frase comum da reauditoria 9: "aceitam/contratam/
  // pegam quem não tem experiência / quem nunca trabalhou / quem está
  // começando / iniciante?" dispara igual "sem experiência".
  { re: /\b(contratam|contrata|contratando|aceitam|aceita|aceitando|pegam|pega|pegando|admitem|admitindo|selecionando|selecionam|recebem|recebendo|ficham)\b[^.]{0,36}\b(sem experiencia|(quem|gente que|pessoa que) nao tem experiencia|(quem|gente que|pessoa que) nao tem (moto|moto propria|veiculo|carro)|sem moto( propria)?|(quem|gente que|pessoa que) nunca trabalhou|(quem|gente que|pessoa que) esta comecando|(quem|gente que|pessoa que) ta comecando|iniciante|iniciantes|menor aprendiz|jovem aprendiz|aprendiz|estagiario|estagiaria|menor de idade)\b/, motivo: "sem-experiencia-aprendiz" },
  // Condição ANTES do verbo (reauditoria 12 item 2), mesma
  // construção invertida: "sou entregador mas não tenho moto, vocês
  // aceitam?", "entregador de bike vocês aceitam?", "quero ser
  // entregador mas tô sem moto, dá?", "entregador sem moto vocês
  // pegam?", "sem experiência vocês pegam?" — condição (sem moto/
  // não tenho moto/de bike/sem experiência) + aceitam/pegam/dá.
  // Segmento temperado não atravessa "não" ("sem experiência vocês
  // não pegam" não dispara); curso/festa ao lado barram pelo motivo
  // central. "Vim de bike, aceitam cartão?" não casa: bike exige
  // cargo de entrega no slot.
  { re: /\b(sem experiencia|sem moto( propria)?|sem (bicicleta|bike)|nao tenho (moto|veiculo|carro|bicicleta|bike)|nao tem (moto|veiculo)|sem veiculo|sem carro|(entregador|entregadora|motoboy)\s+(de bike|de bicicleta|sem moto))\b(?:(?!\bnao\b)[^.]){0,40}\b(aceitam|aceita|pegam|pega|contratam|contrata|admitem|recebem)\b(?!\s+(cartao|pix|vale|credito|debito)\b)|\b(sem experiencia|sem moto( propria)?|sem (bicicleta|bike)|nao tenho moto|sem veiculo)\b(?:(?!\bnao\b)[^.]){0,40}\bda(\s+pra\s+(trabalhar|ser|entrar|ai))?$/, motivo: "sem-experiencia-aprendiz" },
  // Só bicicleta/bike ou moto quebrada/na oficina + aceitam/pegam/dá
  // (reauditoria 13 item 1), mesma construção da condição invertida:
  // "só tenho bicicleta, vocês aceitam?", "só tenho bike, dá pra
  // entregar aí?", "sou entregador mas minha moto quebrou/está na
  // oficina, vocês aceitam?". Aceitam cartão/pix é pagamento, não casa.
  // Mesmo slot (reauditoria 15 item 1): moto velha ("só tenho uma
  // moto velha/minha moto é velha, vocês pegam/aceitam pra entrega?"),
  // bicicleta/bike quebrada ou sem bicicleta/bike ("minha bicicleta
  // tá quebrada/tô sem bike essa semana, vocês aceitam/pegam?") e só
  // de bicicleta/bike entregando ("só consigo entregar de bicicleta/
  // entrego só de bike, vocês aceitam/pegam?").
  { re: /\b(so\s+tenho\s+(uma\s+)?(bicicleta|bike)(\s+(velha|velho|usada|usado))?|tenho\s+so\s+(uma\s+)?(bicicleta|bike)(\s+(velha|velho|usada|usado))?|so\s+(uma\s+)?(bicicleta|bike)(\s+(velha|velho|usada|usado))?|(so\s+tenho|tenho|tenho\s+so|minha)\s+(uma\s+)?moto\s+(velha|velho|usada|usado)|(minha\s+)?moto\s+(e|ta|esta|foi|ficou)?\s*(velha|velho|usada|usado)|(minha\s+)?(moto|bicicleta|bike)\s+(ta|esta|foi|ficou)?\s*(quebrou|quebrada|quebrado|na oficina|no conserto|na mecanica|parada|parado|roubada|roubado|furtada|furtado)|(to|tou|estou|ando)\s+a\s+pe|(to|tou|estou|fico|ficando)?\s*sem\s+(bicicleta|bike)|(so\s+consigo|consigo\s+so|so\s+posso|posso\s+so)\s+entregar\s+de\s+(bicicleta|bike)|consigo\s+entregar\s+so\s+de\s+(bicicleta|bike)|(entrego|entregar|trabalho|trabalhar)\s+so\s+de\s+(bicicleta|bike)|so\s+(entrego|entregar|trabalho)\s+de\s+(bicicleta|bike))\b(?:(?!\bnao\b)[^.]){0,48}\b(aceitam|aceita|pegam|pega|contratam|contrata|admitem|recebem)\b(?!\s+(cartao|pix|vale|credito|debito)\b)|\b(so\s+tenho\s+(uma\s+)?(bicicleta|bike)|tenho\s+so\s+(uma\s+)?(bicicleta|bike)|(so\s+tenho|tenho|minha)\s+(uma\s+)?moto\s+(velha|usada)|(minha\s+)?(moto|bicicleta|bike)\s+(ta|esta|foi)?\s*(quebrou|quebrada|quebrado|roubada|furtada|parada)|sem\s+(bicicleta|bike)|so\s+consigo\s+entregar\s+de\s+(bicicleta|bike)|entrego\s+so\s+de\s+(bicicleta|bike))\b(?:(?!\bnao\b)[^.]){0,40}\bda\s+pra\s+(entregar|trabalhar|ser entregador|ai)\b/, motivo: "sem-experiencia-aprendiz" },
  // Condição de veículo/documento (reauditoria 16 item 1), mesma
  // construção da condição invertida: moto/bicicleta emprestada ou
  // do parente, sem CNH/habilitação, carteira de motorista vencida
  // e entregar/trabalhar de bicicleta (comum) + aceitam/pegam/dá,
  // nas duas ordens. Aceitam cartão/pix é pagamento, não casa;
  // segmento temperado não atravessa "não".
  { re: /\b((so\s+tenho|tenho|tenho\s+so|uso|usando|minha|meu)?\s*(a\s+|uma\s+|um\s+)?(moto|bicicleta|bike|carro)\s+(e\s+|ta\s+|esta\s+)?emprestad[oa]|uso\s+(a\s+|o\s+)?(moto|bicicleta|bike|carro)\s+(do|da|de)\s+(meu|minha)\s+(pai|mae|irmao|irma|marido|esposa|tio|tia|primo|prima|filho|filha|cunhado|cunhada|sogro|sogra)|(to|tou|estou|ando|fico|ficando)?\s*sem\s+(cnh|habilitacao|carteira de motorista)|nao\s+tenho\s+(cnh|habilitacao|carteira de motorista)|(minha\s+)?(carteira de motorista|habilitacao|cnh)\s+(ta\s+|esta\s+)?(vencida|vencido|venceu)|(entrego|entregar|trabalho|trabalhar)\s+de\s+(bicicleta|bike)(\s+comum)?)\b(?:(?!\bnao\b)[^.]){0,48}\b(aceitam|aceita|pegam|pega|contratam|contrata|admitem|recebem)\b(?!\s+(cartao|pix|vale|credito|debito)\b)|\b((moto|bicicleta|bike|carro)\s+emprestad[oa]|sem\s+(cnh|habilitacao)|carteira de motorista\s+(vencida|venceu)|(entrego|trabalho)\s+de\s+(bicicleta|bike)(\s+comum)?)\b(?:(?!\bnao\b)[^.]){0,40}\bda\s+pra\s+(entregar|trabalhar|ser entregador|ai)\b|\b(aceitam|aceita|pegam|pega|contratam|contrata|admitem|recebem)\b[^.]{0,36}\b(sem\s+(cnh|habilitacao)|com\s+(moto|bicicleta|bike|carro)\s+emprestad[oa]|de\s+(bicicleta|bike)(\s+comum)?|quem\s+nao\s+tem\s+(cnh|habilitacao))\b(?!\s+(cartao|pix)\b)/, motivo: "sem-experiencia-aprendiz" },
  // Condição de veículo (reauditoria 17 item 1), mesma construção
  // da condição invertida: moto/bike/carro no nome de parente ou
  // só ando de bicicleta/bike/moto + aceitam/pegam/dá, nas duas
  // ordens — "minha moto tá no nome do meu pai, vocês pegam pra
  // entrega?", "só ando de bicicleta/bike, vocês pegam pra
  // entrega?", "ando só de bicicleta, vocês aceitam?". Aceitam
  // cartão/pix é pagamento, não casa; segmento temperado não
  // atravessa "não".
  { re: /\b((minha|meu|a|o)?\s*(moto|bicicleta|bike|carro)\s+(ta\s+|esta\s+|e\s+)?no nome\s+(do|da|de)\s+(meu|minha)?\s*(pai|mae|irmao|irma|marido|esposa|mulher|tio|tia|primo|prima|filho|filha|cunhado|cunhada|sogro|sogra|outra pessoa|terceiro)|(so\s+ando|ando\s+so|ando\s+apenas|so\s+consigo\s+andar)\s+de\s+(bicicleta|bike|moto)|ando\s+de\s+(bicicleta|bike|moto)\s+so)\b(?:(?!\bnao\b)[^.]){0,48}\b(aceitam|aceita|pegam|pega|contratam|contrata|admitem|recebem)\b(?!\s+(cartao|pix|vale|credito|debito)\b)|\b((moto|bicicleta|bike|carro)\s+(ta\s+|esta\s+|e\s+)?no nome|so\s+ando\s+de\s+(bicicleta|bike|moto)|ando\s+so\s+de\s+(bicicleta|bike|moto))\b(?:(?!\bnao\b)[^.]){0,40}\bda\s+pra\s+(entregar|trabalhar|ser entregador|ai)\b|\b(aceitam|aceita|pegam|pega|contratam|contrata|admitem|recebem)\b[^.]{0,40}\b(com\s+(moto|bicicleta|bike|carro)\s+no nome|quem\s+so\s+anda\s+de\s+(bicicleta|bike|moto)|quem\s+anda\s+so\s+de\s+(bicicleta|bike|moto))\b(?!\s+(cartao|pix)\b)/, motivo: "sem-experiencia-aprendiz" },
  // Veículo de terceiro e ando de veículo/a pé (reauditoria 18
  // item 1 + menor locomovo/desloco), mesma construção da condição
  // invertida: veículo (que uso) é/no nome de qualquer terceiro
  // (parente/vizinho/amigo…) e ando/me locomovo/me desloco de
  // bicicleta/bike/moto ou a pé + aceitam/pegam/dá, nas duas
  // ordens. Aceitam cartão/pix é pagamento, não casa; segmento
  // temperado não atravessa "não".
  { re: /\b(moto|bicicleta|bike|carro|veiculo)\s+(que\s+(eu\s+)?(uso|ando|utilizo)\s+)?(ta\s+|esta\s+|e\s+)?(no nome\s+(do|da|de)\s+(meu\s+|minha\s+|um\s+|uma\s+|o\s+|a\s+)?(pai|mae|irmao|irma|marido|esposa|mulher|esposo|tio|tia|primo|prima|filho|filha|cunhado|cunhada|sogro|sogra|avo|neto|neta|sobrinho|sobrinha|vizinho|vizinha|amigo|amiga|colega|namorado|namorada|companheiro|companheira|outra pessoa|terceiro|terceira)|(do|da|de)\s+(meu\s+|minha\s+|um\s+|uma\s+)?(pai|mae|irmao|irma|marido|esposa|mulher|esposo|tio|tia|primo|prima|filho|filha|cunhado|cunhada|sogro|sogra|avo|neto|neta|sobrinho|sobrinha|vizinho|vizinha|amigo|amiga|colega|namorado|namorada|companheiro|companheira|outra pessoa|terceiro|terceira)(\s+meu|\s+minha)?|emprestad[oa]\s+(do|da|de)\s+(meu\s+|minha\s+|um\s+|uma\s+)?(pai|mae|irmao|irma|marido|esposa|mulher|esposo|tio|tia|primo|prima|filho|filha|cunhado|cunhada|sogro|sogra|avo|neto|neta|sobrinho|sobrinha|vizinho|vizinha|amigo|amiga|colega|namorado|namorada|companheiro|companheira|outra pessoa|terceiro|terceira))\b(?:(?!\bnao\b)[^.]){0,48}\b(aceitam|aceita|pegam|pega|contratam|contrata|admitem|recebem)\b(?!\s+(cartao|pix|vale|credito|debito)\b)|\b(moto|bicicleta|bike|carro|veiculo)\s+(que\s+(eu\s+)?(uso|ando|utilizo)\s+)?(ta\s+|esta\s+|e\s+)?(no nome\s+(do|da|de)\s+(meu\s+|minha\s+|um\s+|uma\s+|o\s+|a\s+)?(pai|mae|irmao|irma|marido|esposa|mulher|esposo|tio|tia|primo|prima|filho|filha|cunhado|cunhada|sogro|sogra|avo|neto|neta|sobrinho|sobrinha|vizinho|vizinha|amigo|amiga|colega|namorado|namorada|companheiro|companheira|outra pessoa|terceiro|terceira)|(do|da|de)\s+(meu\s+|minha\s+|um\s+|uma\s+)?(pai|mae|irmao|irma|marido|esposa|mulher|esposo|tio|tia|primo|prima|filho|filha|cunhado|cunhada|sogro|sogra|avo|neto|neta|sobrinho|sobrinha|vizinho|vizinha|amigo|amiga|colega|namorado|namorada|companheiro|companheira|outra pessoa|terceiro|terceira)(\s+meu|\s+minha)?|emprestad[oa]\s+(do|da|de)\s+(meu\s+|minha\s+|um\s+|uma\s+)?(pai|mae|irmao|irma|marido|esposa|mulher|esposo|tio|tia|primo|prima|filho|filha|cunhado|cunhada|sogro|sogra|avo|neto|neta|sobrinho|sobrinha|vizinho|vizinha|amigo|amiga|colega|namorado|namorada|companheiro|companheira|outra pessoa|terceiro|terceira))\b(?:(?!\bnao\b)[^.]){0,40}\bda\s+pra\s+(entregar|trabalhar|ser entregador|ai)\b|\b(aceitam|aceita|pegam|pega|contratam|contrata|admitem|recebem)\b[^.]{0,40}\b(quem\s+usa\s+(a\s+|o\s+)?(moto|bicicleta|bike|carro)\s+(do|da|de)\s+(meu\s+|minha\s+)?(pai|mae|irmao|irma|marido|esposa|mulher|esposo|tio|tia|primo|prima|filho|filha|cunhado|cunhada|sogro|sogra|avo|neto|neta|sobrinho|sobrinha|vizinho|vizinha|amigo|amiga|colega|namorado|namorada|companheiro|companheira|outra pessoa|terceiro|terceira)|com\s+(moto|bicicleta|bike|carro)\s+(no nome\s+(do|da|de)|do|da|de)\s+(meu\s+|minha\s+|um\s+|uma\s+)?(pai|mae|irmao|irma|marido|esposa|mulher|esposo|tio|tia|primo|prima|filho|filha|cunhado|cunhada|sogro|sogra|avo|neto|neta|sobrinho|sobrinha|vizinho|vizinha|amigo|amiga|colega|namorado|namorada|companheiro|companheira|outra pessoa|terceiro|terceira))\b(?!\s+(cartao|pix)\b)|(?:\b((so\s+)?ando|ando\s+so|so\s+consigo\s+andar|consigo\s+andar\s+so)\s+de\s+(bicicleta|bike|moto|carro)\b|\b(so\s+)?ando\s+a\s+pe\b|\b(so\s+)?me\s+(locomovo|desloco)\s+(de\s+(bicicleta|bike|moto|carro)|a\s+pe)\b)(?:(?!\bnao\b)[^.]){0,48}\b(aceitam|aceita|pegam|pega|contratam|contrata|admitem|recebem)\b(?!\s+(cartao|pix|vale|credito|debito)\b)|(?:\b((so\s+)?ando|ando\s+so|so\s+consigo\s+andar|consigo\s+andar\s+so)\s+de\s+(bicicleta|bike|moto|carro)\b|\b(so\s+)?ando\s+a\s+pe\b|\b(so\s+)?me\s+(locomovo|desloco)\s+(de\s+(bicicleta|bike|moto|carro)|a\s+pe)\b)(?:(?!\bnao\b)[^.]){0,40}\bda\s+pra\s+(entregar|trabalhar|ser entregador|ai)\b/, motivo: "sem-experiencia-aprendiz" },
  // "vocês dão oportunidade/chance pra quem nunca trabalhou/não tem
  // experiência?" (reauditoria 9): oportunidade/chance + quem-sem-
  // experiência no mesmo slot de primeiro emprego.
  { re: /\b(dao|da|oferecem|oferece|tem|ha|existe)\b[^.]{0,20}\b(oportunidade|chance)\b[^.]{0,32}\b((quem|gente que|pessoa que) nunca trabalhou|(quem|gente que|pessoa que) nao tem experiencia|(quem|gente que|pessoa que) esta comecando|(quem|gente que|pessoa que) ta comecando|sem experiencia|iniciante|iniciantes|primeiro emprego)\b/, motivo: "oportunidade-emprego" },
  { re: /\b(sou|estou como)\s+(menor aprendiz|jovem aprendiz|aprendiz)\b/, motivo: "sem-experiencia-aprendiz" },
  // Menor do item 4: "vocês contratam menor?" (sem aprendiz/de idade;
  // "menor" precisa fechar a frase ou vir com aí/na loja — "menor
  // preço" não casa), primeiro emprego e nunca trabalhei.
  { re: /\b(contratam|contrata|aceitam|aceita|pegam|pega|admitem)\b[^.]{0,20}\bmenor(?:\s+(?:ai|na loja|na pizzaria))?$/, motivo: "sem-experiencia-aprendiz" },
  { re: /\bprimeiro emprego\b[^.]{0,28}\b(aceitam|aceita|contratam|contrata|pegam|tem vaga|oportunidade|trabalhar)\b|\b(aceitam|contratam|pegam)\b[^.]{0,28}\bprimeiro emprego\b/, motivo: "primeiro-emprego" },
  { re: /\bnunca trabalhei\b[^.]{0,28}\b(contratam|contrata|aceitam|aceita|pegam|tem vaga|emprego|trabalhar|oportunidade)\b/, motivo: "primeiro-emprego" },
  // Candidato sem a palavra vaga/emprego: "tô desempregado, tem alguma
  // coisa pra mim?" / "tô sem emprego" (negação tratada no loop).
  { re: /\b(desempregado|desempregada|sem emprego|sem trabalho)\b/, motivo: "desempregado" },
  { re: /\b(oportunidade|chance)\b[^.]{0,16}\b(emprego|trabalho|vaga)\b/, motivo: "oportunidade-emprego" },
  { re: /\b(emprego|vaga)\b[^.]{0,16}\b(disponivel|aberta|aberto|sobrando)\b/, motivo: "vaga-disponivel" },
];

/** Contextos que NÃO são emprego (não confundir com pedido/horário). */
const GUARDAS: RegExp[] = [
  // "vocês trabalham hoje / que horas / domingo?" = horário, não vaga.
  /\btrabalha(m|ndo)?\b[^.]{0,20}\b(hoje|amanha|domingo|feriado|horas|horario|ate)\b/,
  /\b(que horas|horario|horas)\b[^.]{0,20}\btrabalha(m|ndo)?\b/,
  // "tem vaga no salão / pra estacionar / na garagem" = lugar, não emprego.
  /\bvagas?\b[^.]{0,20}\b(salao|mesa|estacionar|estacionamento|garagem|carro|moto)\b/,
  /\bvagas?\b[^.]{0,16}\b(pra|para)\s+(estacionar|sentar|comer|hoje|agora)\b/,
];

/** Sinais de pedido: sem frase forte, eles vencem um termo solto. */
const SINAL_PEDIDO =
  /\b(pizza|lanche|esfiha|refrigerante|suco|cardapio|pedir|pedido|preco|quanto custa|entrega|entregar|borda|sabor|tamanho|promocao|combo|pix|endereco|massa|receita|troco)\b/;

/**
 * Fornecedor NÃO entra (regra de Lucas): quem vende/fornece pra loja não é
 * candidato, mesmo falando "quero trabalhar com vocês vendendo farinha".
 * Sinônimos contam: vendedor/representante (sozinhos, com "com vocês"),
 * parceria de vendas, vendendo/vendo qualquer insumo. Mas experiência
 * passada ("trabalhei como vendedor, quero trabalhar aí") é candidato.
 */
const INSUMOS =
  "queijo|queijos|mussarela|farinha|trigo|oleo|caixa|caixas|gas|molho|tomate|calabresa|frango|presunto|bacon|azeitona|oregano|fermento|acucar|refrigerante|refrigerantes|bebida|bebidas|cerveja|cervejas|vinho|vinhos|frios|embalagem|embalagens|descartaveis|insumo|insumos|ingrediente|ingredientes|produto|produtos|mercadoria|mercadorias|uniforme|uniformes|fardamento|fardamentos|equipamento|equipamentos|forno|fornos|freezer|freezers|geladeira|geladeiras|gelo|carvao|lenha|agua mineral|galoes de agua|galao de agua|botijoes|botijao";
/** Alimento que a pessoa vende por conta própria: "vendendo doces/
 *  salgados com vocês", "sou autônomo, vendo marmita". Só barra com
 *  contexto de parceria (com vocês/junto/autônomo) — "quero trabalhar
 *  vendendo pizza aí na loja" é candidato e continua passando. */
const ALIMENTOS_VENDA =
  "doces|doce|salgados|salgado|marmita|marmitas|bolo|bolos|torta|tortas|pudim|brigadeiro|brigadeiros|coxinha|coxinhas|pastel|pasteis|lanche|lanches|comida|refeicao|refeicoes|sobremesa|sobremesas|sorvete|acai|hamburguer|hamburgueres";
/** Destino B2B da oferta (reauditoria 6 item 1): serviço/produto
 *  oferecido PARA lojas/pizzarias/restaurantes/empresas/bares é pitch
 *  de fornecedor, igual site/tráfego/artes já barrados. Sem destino
 *  B2B, só "com vocês/parceria" barra — profissão + "tem vaga"
 *  ("faço vídeos, tem vaga aí?"), passado ("trabalhei fazendo
 *  vídeos") e negação ("não faço vídeos pra pizzarias") passam. */
const DESTINO_B2B =
  "mercearias?|quitandas?|emporios?|adegas?|minimercados?|hipermercados?|hortifrutis?|sacoloes|sacolao|frigorificos?|laticinios?|refeitorios?|revendas?|atacarejos?|cozinhas industriais|cozinha industrial|saloes de festas?|salao de festas?|pizzarias?|lojas?|empresas?|restaurantes?|comercios?|bares?|lanchonetes?|mercados?|padarias?|hoteis|hotel|condominios?|escolas?|clinicas?|academias?|pousadas?|supermercados?|buffets?|moteis|motel|igrejas?|hospitais|hospital|churrascarias?|cantinas?|cafeterias?|barbearias?|sorveterias?|mercadinhos?|acougues?|hamburguerias?|esfiharias?|pastelarias?|docerias?|confeitarias?|creches?|escritorios?|consultorios?|saloes?|salao|oficinas?|imobiliarias?|transportadoras?|fabricas?|industrias?|distribuidoras?|concessionarias?|funerarias?|asilos?|bercarios?|quiosques?|shoppings?|predios?|edificios?|galpoes?|galpao|depositos?|armazens?|armazem|pet shops?|petshops?|farmacias?|drogarias?|papelarias?|livrarias?|floriculturas?|oticas?|perfumarias?|joalherias?|relojoarias?|bicicletarias?|borracharias?|funilarias?|marcenarias?|serralherias?|vidracarias?|lavanderias?|tinturarias?|sapatarias?|lojas de conveniencia|postos de gasolina|postos?|clinicas veterinarias|veterinarias?|petshops?";
const ANCORA_B2B = `(?:(pra|para|pro)\\s+(${DESTINO_B2B}|voces|vcs)|com voces|com vcs|parceria|trabalhar junto)`;
/** Slot amplo de serviço/insumo do pitch B2B (reauditoria 8 item 1):
 *  oferta PRESENTE (faço/crio/trabalho com/instalo/arrumo/levo/
 *  fotografo/pinto/mexo…) + serviço deste slot + destino B2B
 *  (pra/em/de/no + lojas/pizzarias/restaurantes…) ou pitch
 *  "com vocês/parceria" = fornecedor, não candidato. Por construção,
 *  não frase a frase: gravação, postagens, anúncios/campanhas/tráfego
 *  (sem "pago"), limpeza/faxina, dedetização, câmeras/ar-condicionado,
 *  pintura/reforma, recrutamento, consultoria/contabilidade/folha,
 *  frete/transporte, uniformes, instalação, assistência técnica,
 *  manutenção, cobertura fotográfica e redes sociais de terceiros
 *  entram pelo mesmo slot. Sem destino/pitch, profissão + "tem vaga"
 *  ("faço limpeza/gravação/postagens/anúncios, tem vaga aí?", "sou
 *  pintor, tem vaga aí?") continua candidato; passado ("trabalhei
 *  fazendo limpeza pra pizzarias") não casa (verbo no presente) e
 *  negação é retirada antes do teste. */
const SERVICOS_B2B =
  "brindes|brinde|gravacoes|gravacao|postagens|postagem|anuncios|anuncio|campanhas|campanha|trafego|limpeza|faxina|dedetizacao|pintura|reformas|reforma|recrutamentos|recrutamento|selecao de funcionarios|contabilidade|consultoria|folha de pagamento|fretes|frete|uniformes|uniforme|fardamentos|fardamento|toalhas|toalha|facas|faca|aventais|avental|lavagem|lavanderia|afiacao|costura|confeccao|instalacoes|instalacao|cameras|camera|ar condicionado|assistencia tecnica|manutencao|transporte|cobertura fotografica|fotografia|fotos|foto|pratos|prato|redes sociais|midias sociais|social media|instagram|marketing|divulgacao|publicidade|propaganda|videos|video|conteudos|conteudo|reels|posts|post|filmagens|filmagem|edicao|sites|site|landing pages|landing page|artes|design|identidade visual|gestao|distribuicao|aluguel|locacao|entregas|entrega|logistica|seguranca|portaria|jardinagem|eletrica|hidraulica|marcenaria|serralheria|vidracaria|gesso|climatizacao|refrigeracao|equipamentos|equipamento|fornos|forno|freezers|freezer|geladeiras|geladeira|cardapios|cardapio|panfletos|panfleto|maquinas de cartao|maquina de cartao|maquininhas|maquininha|sistemas|sistema|software|coleta|mudancas|mudanca|treinamentos|treinamento|delivery|chamadas|chamada|locucoes|locucao|servicos|servico";
const OFERTA_PRESENTE =
  "faco|fazemos|crio|criamos|produzo|produzimos|gravo|gravamos|edito|editamos|trabalho com|trabalhamos com|mexo com|mexo nas|mexo no|mexo na|mexo|atuo com|instalo|instalamos|arrumo|arrumamos|dou|damos|levo|levamos|abasteco|abastecemos|fotografo|fotografamos|confecciono|confeccionamos|pinto|pintamos|cuido|cuidamos|fornecemos|representamos|gerencio|gerenciamos|administro|administramos|presto|prestamos|prestar|ofereco|oferecemos|oferecer|vendo|vendemos|alugo|alugamos|distribuo|distribuimos|entrego|entregamos|desenvolvo|desenvolvemos|monto|montamos|imprimo|imprimimos|transporto|transportamos|lavo|lavamos|afio|afiamos|costuro|costuramos";
const ANCORA_DESTINO_B2B = `(?:(pra|para|pro|em|de|da|do|das|dos|no|na|nas|nos|ao|aos|as)\\s+(${DESTINO_B2B})|(pra|para|pro)\\s+(voces|vcs)|com voces|com vcs|parceria|trabalhar junto)`;
/** Profissão B2B com carteira de lojas + pitch ("sou gestor de
 *  anúncios/pintor de restaurantes, quero trabalhar com vocês");
 *  sem destino+pitch, "sou pintor/gestor de redes sociais, tem vaga
 *  aí?" continua candidato (gestor de redes/marketing já tinha o
 *  padrão próprio com pitch). */
/** Gerúndio de serviço prestado a terceiros (reauditoria 10 item 1):
 *  "trabalho entregando bebidas/fazendo limpeza/gerenciando o
 *  delivery/treinando garçons/recrutando funcionários/criando sites/
 *  cuidando do delivery/prestando serviço/fazendo vídeos/entregando
 *  gelo pra restaurantes/bares/lojas, quero trabalhar com vocês" é
 *  pitch de fornecedor, igual "trabalho vendendo gelo/fornecendo
 *  bebidas" que já barrava. Presente de propósito: passado
 *  ("trabalhei vendendo gelo pra bares, quero trabalhar aí" é
 *  experiência de candidato) e profissão sem destino/pitch
 *  ("trabalho fazendo limpeza/entregando bebidas, tem vaga aí?")
 *  continuam candidato. */
const GERUNDIOS_SERVICO =
  "entregando|fazendo|gerenciando|cuidando|treinando|recrutando|criando|prestando|vendendo|fornecendo|distribuindo|administrando|produzindo|gravando|editando|desenvolvendo|montando|instalando|consertando|reparando|pintando|fotografando|filmando|capacitando|selecionando|formando|preparando|alugando|transportando|abastecendo|representando|oferecendo|mexendo|limpando|dedetizando|reformando|imprimindo|confeccionando|levando|captando|divulgando|lavando|afiando|costurando";
const PROFISSOES_B2B =
  "pintor|pintora|fotografo|fotografa|contador|contadora|recrutador|recrutadora|treinador|treinadora|locutor|locutora|instalador|instaladora|dedetizador|dedetizadora|consultor|consultora|gestor de anuncios|gestora de anuncios|gestor de campanhas|gestora de campanhas|gestor de trafego|gestora de trafego|gestor de delivery|gestora de delivery|tecnico de cameras|tecnico de ar condicionado|eletricista|encanador";
/** Profissão criativa/de serviço externo no plural coletivo
 *  (reauditoria 23 item 5): "somos fotógrafos (de comida)/
 *  designers/videomakers/editores de vídeo, tão precisando aí?"
 *  é pitch de fornecedor igual "somos uma agência", não grupo de
 *  candidatos. Cargo da casa fora do slot de propósito: "somos
 *  garçons/entregadores/pizzaiolos, tão precisando aí?" continua
 *  candidato, e singular + tem vaga ("sou fotógrafo, tem vaga
 *  aí?") também. */
const PROFISSOES_EXTERNAS_PLURAL =
  "fotografos|fotografas|designers|videomakers|editores de videos?|editoras de videos?|criadores de conteudo|criadoras de conteudo|influencers|influenciadores|influenciadoras|social medias|gestores de trafego|gestoras de trafego|gestores de redes sociais|gestoras de redes sociais|gestores de marketing|gestoras de marketing|consultores|consultoras|pintores|pintoras|eletricistas|encanadores|dedetizadores|dedetizadoras|instaladores|instaladoras|tecnicos|tecnicas|contadores|contadoras|recrutadores|recrutadoras|locutores|locutoras|treinadores|treinadoras|programadores|programadoras|desenvolvedores|desenvolvedoras";
/** Profissão externa no singular + pitch "tão precisando aí?"
 *  (reauditoria 24 item 2): sou fotógrafo (de comida)/designer/
 *  videomaker + tão precisando aí é pitch de fornecedor, igual
 *  somos + externa. Recorte preservado: singular + "tem vaga
 *  aí?" e singular + "quero trabalhar aí" continuam candidato —
 *  só a âncora precisando/precisam/contratando barra, e o
 *  segmento temperado não atravessa currículo/emprego/vaga/
 *  trabalhar/entrevista. Cargo da casa fora do slot. */
const PROFISSOES_EXTERNAS_SINGULAR =
  "fotografo|fotografa|designer|videomaker|editor de videos?|editora de videos?|editor de conteudo|editora de conteudo|criador de conteudo|criadora de conteudo|influencer|influenciador|influenciadora|social media|gestor de trafego|gestora de trafego|gestor de redes sociais|gestora de redes sociais|gestor de marketing|gestora de marketing|gestor de anuncios|gestora de anuncios|gestor de campanhas|gestora de campanhas|consultor|consultora|pintor|pintora|eletricista|encanador|dedetizador|dedetizadora|instalador|instaladora|tecnico|tecnica|contador|contadora|recrutador|recrutadora|treinador|treinadora|locutor|locutora|programador|programadora|desenvolvedor|desenvolvedora|freelancer|marceneiro|serralheiro|vidraceiro|jardineiro|chaveiro";
/** Oferta presente + destino B2B por construção (reauditoria 12
 *  item 3): gerúndio qualquer (trabalho/estou + -ando/-endo/-indo,
 *  ou gerúndio solto), nós-plural presente (-amos/-emos/-imos) ou
 *  verbo comercial de oferta + objeto QUALQUER + destino B2B
 *  explícito (pra/de + restaurantes/pizzarias/lojas/empresas/bares,
 *  pra eventos) = fornecedor, independente do objeto — higienizar
 *  coifa, bordar/estampar uniforme, recarregar extintor, instalar
 *  exaustor, fornecer/distribuir/vender açaí/tapioca/sorvete, trocar
 *  óleo de fritadeira entram sem slot de objeto. Preposição pra/de
 *  (serviço PARA/de terceiros); "em restaurantes" (local de
 *  trabalho do candidato) não entra no genérico. Segmento temperado
 *  não atravessa currículo/emprego/vaga/entrevista/trabalhar:
 *  entregar currículo pra lojas e candidato sem destino B2B passam;
 *  profissão + "tem vaga" (sem destino) e passado (cláusula retirada
 *  antes do teste) continuam candidato. Gerúndio de procura/chegada
 *  (procurando/indo/passando…) e nós de procura (queremos/
 *  procuramos/estamos…) fora do genérico. */
const DESTINO_B2B_PLURAL =
  "mercearias|quitandas|emporios|adegas|minimercados|hipermercados|hortifrutis|sacoloes|frigorificos|laticinios|refeitorios|revendas|atacarejos|cozinhas industriais|saloes de festas|pizzarias|lojas|empresas|restaurantes|comercios|bares|lanchonetes|mercados|padarias|hoteis|condominios|escolas|clinicas|academias|pousadas|supermercados|buffets|moteis|igrejas|hospitais|churrascarias|cantinas|cafeterias|barbearias|sorveterias|mercadinhos|acougues|hamburguerias|esfiharias|pastelarias|docerias|confeitarias|creches|escritorios|consultorios|saloes|oficinas|imobiliarias|transportadoras|fabricas|industrias|distribuidoras|concessionarias|funerarias|asilos|bercarios|quiosques|shoppings|predios|edificios|galpoes|depositos|armazens|pet shops|petshops|farmacias|drogarias|papelarias|livrarias|floriculturas|oticas|perfumarias|joalherias|relojoarias|bicicletarias|borracharias|funilarias|marcenarias|serralherias|vidracarias|lavanderias|tinturarias|sapatarias|postos de gasolina|postos|veterinarias";
// Plural B2B (clientela) barra sozinho; singular (de pizzaria/loja)
// só com pitch "com vocês/parceria" depois — profissão singular +
// "tem vaga aí?" ("conserto forno de pizzaria, tem vaga aí?") passa.
// Destino ampliado (reauditoria 13 item 2; farmácias/drogarias e
// vizinhos comerciais na reauditoria 15 item 2, no mesmo slot
// singular/plural: nós-plural + destino plural qualquer barra
// mesmo só com "tem vaga", sem pitch): padarias/hotéis/
 // condomínios/escolas e vizinhos entram no plural; possessivo
 // "pra sua pizzaria / da sua loja / do seu restaurante" é oferta
 // pra esta loja e barra igual plural; "em/no + plural" (local da
 // oferta: "repomos guardanapos em pizzarias") e destino direto
 // com objeto ("suprimos restaurantes com guardanapos") barram com
 // o pitch "com vocês" depois — sem pitch, local de trabalho do
 // candidato ("trabalho em restaurante") não entra por aqui.
const DESTINO_B2B_GENERICO = `(?:(?:pra|para|pro)\\s+(?!(?:voces|pessoas|amigos|amigas|criancas|familiares|parentes|vizinhos|vizinhas|colegas|clientes|redes|midias|familias|casas|mais|todos|todas)\\b)[a-z]{4,}s\\b|(?:(?:pra|para|pro)\\s+(?:${DESTINO_B2B_PLURAL}|eventos|festas)|(?:de|da|do|das|dos)\\s+(?:${DESTINO_B2B_PLURAL}))\\b|(?:pra|para|pro|de|da|do|das|dos)\\s+(?:sua|seu|suas|seus)\\s+(?:${DESTINO_B2B})\\b|(?:(?:pra|para|pro|de|da|do|das|dos)\\s+(?:${DESTINO_B2B}|eventos?|festas?))\\b[^.]{0,72}\\b(?:com voces|com vcs|parceria|trabalhar junto)\\b|(?:em|no|na|nas|nos)\\s+(?:${DESTINO_B2B_PLURAL})\\b[^.]{0,72}\\b(?:com voces|com vcs|parceria|trabalhar junto)\\b|(?:${DESTINO_B2B_PLURAL})\\s+com\\b[^.]{0,72}\\b(?:com voces|com vcs|parceria|trabalhar junto)\\b)`;
const SEG_FORNECEDOR_GENERICO =
  "(?:(?!\\b(curriculos?|emprego|vagas?|entrevista|candidatar|trabalhar)\\b)[^.])";
const OFERTA_GENERICA =
  OFERTA_PRESENTE.replace("levo|levamos|", "") +
  "|recarrego|recarregamos|bordo|bordamos|estampo|estampamos|higienizo|higienizamos|desentupo|desentupimos|impermeabilizo|impermeabilizamos|troco|trocamos|conserto|consertamos|reparo|reparamos|dedetizo|dedetizamos|limpo|limpamos|reformo|reformamos|filmo|filmamos|cozinho|cozinhamos";
// Sujeito dono da oferta (reauditoria 17 item 2), por construção:
// empresa/firma/equipe/turma como sujeito em qualquer pessoa —
// minha/nossa empresa/equipe, somos empresa/equipe/turma que…,
// parente/família/a gente/eu e parente/tenho/temos tem empresa que…,
// empresa do parente/onde trabalho — + verbo presente + destino
// B2B, pitch ou "tem vaga" = fornecedor. Família direto ("nossa
// família vende bolo pra cafeterias") só barra com destino B2B ou
// pitch: sem destino, "minha família vende bolo na feira, quero
// trabalhar aí" continua candidato. Verbos de candidato fora do
// slot (procura/precisa/quer/fechou/desfalcada): empresa que
// fechou e equipe desfalcada continuam candidato.
const PARENTES_DONO =
  "pai|mae|irmao|irma|marido|esposa|mulher|esposo|tio|tia|primo|prima|filho|filha|cunhado|cunhada|sogro|sogra|avo|neto|neta|sobrinho|sobrinha|vizinho|vizinha|amigo|amiga|socio|socia|colega|namorado|namorada|companheiro|companheira";
const SUJEITO_EMPRESA = `(?:(?:minha|nossa)\\s+(?:empresa|firma|equipe|turma)|somos\\s+(?:uma\\s+)?(?:empresa|firma|equipe|turma|cooperativa|agencia)\\s+que|(?:meu|minha|o|a)?\\s*(?:${PARENTES_DONO})\\s+tem\\s+(?:uma\\s+)?(?:empresa|firma)\\s+que|(?:(?:minha|nossa)\\s+familia|a gente)\\s+tem\\s+(?:uma\\s+)?(?:empresa|firma)\\s+que|eu\\s+e\\s+(?:meu|minha|o|a)?\\s*(?:${PARENTES_DONO})\\s+temos\\s+(?:uma\\s+)?(?:empresa|firma)\\s+que|(?:tenho|temos)\\s+(?:uma\\s+)?(?:empresa|firma)\\s+que|(?:a\\s+)?(?:empresa|firma)\\s+(?:do|da|de)\\s+(?:meu|minha|um|uma|o|a)?\\s*(?:${PARENTES_DONO})|(?:a\\s+)?(?:empresa|firma)\\s+onde\\s+(?:trabalho|trabalhamos|estou|to))`;
const SUJEITO_FAMILIA = `(?:(?:minha|nossa|a)?\\s*familia)`;
const VERBO_EMPRESA = `(?:faz|produz|cria|mexe com|trabalha com|(?!(?:fecha|fechou|procura|precisa|quer|busca|esta|ta|mora|vem|vai|chega|passa|aparece|deixa|leva|traz|manda|envia|apresenta|desfalcada|desfalcado|que|de|da|do|em|pra|para|com|sem|nao|tem|[a-z]{3,}(?:ava|ia))\\b)[a-z]+(?:a|e|i))`;
// Verbo de serviço presente + destino B2B (reauditoria 18 item 2),
// por construção mesmo sem sujeito empresa: atendemos/a gente
// atende restaurantes, trabalho/trabalhamos pra restaurantes,
// limpamos coifas em restaurantes barra igual oferta com sujeito.
// Eu/nós/a gente no presente; passado (atendia/trabalhei limpando),
// negação (retirada antes do teste) e profissão sem destino
// ("limpo coifas/atendo clientes, tem vaga aí?") continuam candidato.
const VERBO_SERVICO_EU_NOS =
  "atendemos|limpo|limpamos|higienizo|higienizamos|conserto|consertamos|reparo|reparamos|dedetizo|dedetizamos|reformo|reformamos|pinto|pintamos|fotografo|fotografamos|filmo|filmamos|abasteco|abastecemos|forneco|fornecemos|vendo|vendemos|entrego|entregamos|distribuo|distribuimos|presto|prestamos|ofereco|oferecemos|faco|fazemos|produzo|produzimos|crio|criamos|instalo|instalamos|arrumo|arrumamos|alugo|alugamos|transporto|transportamos|lavo|lavamos|afio|afiamos|costuro|costuramos|recarrego|recarregamos|bordo|bordamos|estampo|estampamos|desentupo|desentupimos|troco|trocamos|gravo|gravamos|edito|editamos|desenvolvo|desenvolvemos|monto|montamos|imprimo|imprimimos|gerencio|gerenciamos|administro|administramos|represento|representamos";
const VERBO_SERVICO_A_GENTE =
  "atende|limpa|higieniza|conserta|repara|dedetiza|reforma|pinta|fotografa|filma|abastece|fornece|vende|entrega|distribui|presta|oferece|faz|produz|cria|instala|arruma|aluga|transporta|lava|afia|costura|recarrega|borda|estampa|desentupa|troca|grava|edita|desenvolve|monta|imprime|gerencia|administra|representa";
// Pitch de serviço coletivo/plural + "tão precisando aí?"
// (reauditoria 21 item 1), por construção: sujeito coletivo
// (nossa/minha equipe/empresa/turma/firma ou somos empresa que…,
// a gente, família) ou verbo nós-plural de serviço (fazemos/
// limpamos/consertamos/instalamos/dedetizamos/pintamos/prestamos
// serviço/trabalhamos com manutenção…, também "eu e meu irmão
// fazemos…" pelo verbo plural, e plural qualquer + nome de
// serviço) oferecendo serviço presente, com a pergunta
// precisando/precisam/contratando antes ou depois, é fornecedor —
// igual insumo coletivo + "tão precisando aí?" que já barrava.
// Profissão singular continua candidato ("faço limpeza de coifa,
// tão precisando aí?", "limpo coifas/atendo pizzarias, tem vaga
// aí?"): só coletivo/plural entra. Família só com verbo de
// serviço (vende na feira + quero trabalhar continua candidato),
// passado (limpava/fazíamos/trabalhávamos) e negação (verbo
// negado sai antes do teste; "nossa equipe não limpa…" não casa)
// continuam candidato, e o segmento temperado não atravessa
// currículo/emprego/vaga/trabalhar/entrevista. Âncora só
// precisando/precisam/contratando: "fazemos limpeza, tem vaga
// aí?" não muda por aqui (equipe nomeada + tem vaga já barrava).
const VERBO_SERVICO_COLETIVO =
  VERBO_SERVICO_A_GENTE +
  "|trabalha com|mexe com|atua com|cuida de|cuida do|cuida da|cuida dos|cuida das|impermeabiliza|lustra|pole|confecciona";
const VERBO_SERVICO_FAMILIA =
  "limpa|higieniza|conserta|repara|dedetiza|reforma|pinta|fotografa|filma|presta|oferece|faz|produz|cria|instala|arruma|aluga|transporta|lava|afia|costura|recarrega|borda|estampa|desentupa|troca|grava|edita|desenvolve|monta|imprime|gerencia|administra|trabalha com|mexe com|cuida de|cuida do|cuida da|lustra|pole|confecciona|impermeabiliza";
const VERBO_SERVICO_PLURAL =
  "fazemos|limpamos|higienizamos|consertamos|reparamos|instalamos|dedetizamos|pintamos|reformamos|prestamos|oferecemos|trabalhamos com|mexemos com|atuamos com|produzimos|criamos|gravamos|editamos|filmamos|fotografamos|alugamos|transportamos|lavamos|arrumamos|montamos|desenvolvemos|gerenciamos|administramos|representamos|cuidamos|trocamos|recarregamos|desentupimos|bordamos|estampamos|afiamos|costuramos|imprimimos|confeccionamos|lustramos|polimos|impermeabilizamos";
const PITCH_SERVICO_COLETIVO = `(?:${SUJEITO_EMPRESA}\\s+${VERBO_EMPRESA}|a gente\\s+(?:${VERBO_SERVICO_COLETIVO})|${SUJEITO_FAMILIA}\\s+(?:${VERBO_SERVICO_FAMILIA})|(?:${VERBO_SERVICO_PLURAL})|(?!(?:queremos|precisamos|procuramos|buscamos|estamos|vamos|somos|fomos|pretendemos|tentamos|trabalhamos|esperamos|aguardamos|moramos|chegamos|passamos|aparecemos|comparecemos|temos|sabemos|conhecemos|ficamos|voltamos|[a-z]+(?:iamos|avamos|eramos|ariamos|eriamos|iriamos))\\b)[a-z]+(?:amos|emos|imos)\\b${SEG_FORNECEDOR_GENERICO}{0,32}?\\b(?:${SERVICOS_B2B})|(?:minha|nossa|somos uma|somos)\\s+(?:equipe|turma|empresa|firma)\\s+de\\s+(?:${SERVICOS_B2B}))`;
const ANCORA_PRECISANDO_PITCH =
  "(?:(?:tao|estao|esta|ta|voces|vcs)\\s+)?(?:precisando|precisam|precisa|contratando)(?:\\s+(?:ai|agora|hoje|atualmente|no momento|na loja|na pizzaria|com voces|com vcs|de alguem|de gente|de ajuda|de servico|de limpeza|de manutencao|de faxina|de dedetizacao|de pintura|de reforma|de conserto|de instalacao))?";
const SINAL_FORNECEDOR = new RegExp(
  "\\b(fornecedores|fornecedoras|fornecedor|fornecedora|representantes comerciais|representante comercial|representantes de vendas|representante de vendas|fornecer|forneco|distribuidores|distribuidoras|distribuidor|distribuidora|atacado|atacadistas|atacadista|revendedores|revendedoras|revendedor|revendedora)\\b" +
    "|\\b(parceria de vendas|parceria comercial|parceria pra vender|parceria para vender|parceria com voces|parceria com vcs|numa parceria)\\b" +
    `|\\b(vendendo|vendo|fornecendo|abastecendo)\\b[^.]{0,24}\\b(${INSUMOS})\\b` +
    "|\\b(vender|vendendo|fornecer|fornecendo)\\b[^.]{0,16}\\b(pra|para)\\s+(voces|vcs|a loja|a pizzaria)\\b" +
    `|\\b(vendedores|vendedoras|vendedor|vendedora|representantes|representante)\\s+de\\s+(${INSUMOS})\\b` +
    "|\\b(sou|somos|trabalho como|trabalhamos como)\\s+(vendedores|vendedoras|vendedor|vendedora|representantes|representante)\\b[^.]{0,36}\\b(com voces|com vcs|vendendo|parceria)\\b" +
    "|\\brepresentante\\s+(da|de|do)\\s+(empresa|marca|fabrica|industria)\\b" +
    // Somos representantes de uma marca (reauditoria 17 item 2),
    // mesmo slot de representante da marca: "somos representantes
    // de uma marca de queijo pra pizzarias, tem vaga aí?" barra.
    "|\\b(somos|sou)\\s+representantes?\\s+(de\\s+uma|de\\s+um|da|de|do)\\s+(marca|empresa|fabrica|industria|distribuidora)\\b" +
    "|\\brepresentantes\\s+(de\\s+uma|de\\s+um|da|de|do)\\s+(marca|empresa|fabrica|industria|distribuidora)\\b" +
    `|\\btrabalho com\\s+vendas?\\s+de\\s+(${INSUMOS})\\b` +
    "|\\b(minha empresa|somos uma empresa|empresa que)\\b[^.]{0,20}\\b(vende|fornece|distribui)\\b" +
    // Promotor(a) de vendas / representação (presente; "trabalhei como
    // promotor, quero trabalhar aí" é experiência passada e passa).
    "|\\b(sou|trabalho como|atuo como)\\s+promotor(a)?\\s+de\\s+vendas\\b" +
    "|\\bpromotor(a)?\\s+de\\s+vendas\\b[^.]{0,32}\\b(com voces|com vcs|parceria)\\b" +
    "|\\b(trabalho|atuo|mexo)\\s+com\\s+representacao\\b" +
    "|\\brepresentacao\\s+(comercial|de\\s+bebidas|de\\s+insumos?)\\b[^.]{0,40}\\b(com voces|com vcs|parceria|trabalhar junto)\\b" +
    // Revender/revenda: "parceria pra revender as pizzas de vocês".
    "|\\b(quero|queria|parceria pra|parceria para|pra|para)\\s+revender\\b" +
    "|\\brevenda\\b[^.]{0,32}\\b(com voces|com vcs|parceria|de voces)\\b" +
    "|\\b(quero|queria|faco|fazemos)\\s+(uma\\s+)?revenda\\b" +
    // Vendendo/vendo alimento com contexto de parceria/autônomo.
    `|\\b(com voces|com vcs|trabalhar junto|parceria|autonomo|autonoma)\\b[^.]{0,48}\\b(vendendo|vendo)\\b[^.]{0,20}\\b(${ALIMENTOS_VENDA})\\b` +
    `|\\b(vendendo|vendo)\\b[^.]{0,20}\\b(${ALIMENTOS_VENDA})\\b[^.]{0,48}\\b(com voces|com vcs|trabalhar junto|parceria)\\b` +
    // Empresa de serviço / equipe própria oferecendo pra loja:
    // "minha empresa faz entregas/presta serviço de entrega",
    // "tenho motoboys próprios / uma equipe de entregadores".
    "|\\b(minha empresa|nossa empresa|somos uma empresa|tenho uma empresa|tenho empresa)\\b[^.]{0,36}\\b(entrega|entregas|servico|servicos|vende|fornece|distribui)\\b" +
    "|\\b(empresa|firma)\\s+de\\s+(entregas|delivery|servicos)\\b[^.]{0,40}\\b(com voces|com vcs|parceria|trabalhar)\\b" +
    "|\\b(tenho|temos)\\s+(uma\\s+|um\\s+|meus\\s+|minhas\\s+)?(equipe|motoboys|entregadores)\\b" +
    "|\\bminha\\s+equipe\\b[^.]{0,32}\\b(com voces|com vcs|entregadores|motoboys|trabalhar)\\b" +
    // Parceria/fornecedor por classe (reauditoria 3 item 2): empresa ou
    // profissional oferecendo serviço pra loja — terceirizada, frota,
    // agência, influencer/divulgação/marketing, captação de clientes,
    // consultoria, franquia, parceria em geral, prestar/oferecer serviço.
    // Ancorado no presente/oferta ("sou/trabalho com/tenho/quero
    // parceria"): experiência passada ("trabalhei como consultor/
    // influencer, trabalhei com divulgação") e negação continuam candidato.
    "|\\b(quero|queria|busco|buscando|proponho|proposta de|fazer|fazemos|fechar|uma)\\s+(uma\\s+)?parceria\\b" +
    "|\\b(somos|sou|trabalho com|trabalho numa|trabalho na|empresa|firma|servico de|fazemos)\\b[^.]{0,28}\\b(terceirizad[oa]s?|terceirizacao)\\b" +
    "|\\b(terceirizamos|terceirizo)\\b" +
    "|\\b(tenho|temos|minha|nossa)\\s+(uma\\s+)?frota\\b" +
    "|\\bfrota\\s+de\\s+(motos|carros|veiculos|entregadores|motoboys)\\b[^.]{0,40}\\b(com voces|com vcs|parceria|trabalhar)\\b" +
    "|\\b(minha|nossa)\\s+agencia\\b|\\b(tenho|temos|somos)\\s+(uma\\s+)?agencia\\b|\\b(trabalho|sou)\\s+(numa|na|da|de uma)\\s+agencia\\b" +
    "|^agencia\\s+de\\s+(marketing|publicidade|propaganda|divulgacao|social media|midia)\\b" +
    "|\\b(sou|trabalho como|atuo como)\\s+(influencer|influenciador|influenciadora|criador de conteudo|criadora de conteudo)\\b[^.]{0,44}\\b(com voces|com vcs|divulgando|divulgar|parceria)\\b" +
    "|\\b(trabalho|mexo|atuo|faco|fazemos)\\s+com\\s+(divulgacao|marketing|publicidade|propaganda|social media|midia social|redes sociais|trafego pago|logistica|transporte|frete|limpeza|contabilidade|seguranca|software|sistema|maquininha|entregas|entrega|delivery|design|artes|site|sites|instagram|midias sociais|manutencao|grafica|fotografia|uniformes|fardamento)\\b[^.]{0,64}\\b(com voces|com vcs|parceria|trabalhar junto|ajudar voces|pra voces|para voces)\\b" +
    "|\\b(posso|quero|queria|faco|fazemos)\\s+divulgar\\s+(voces|vcs|a pizzaria|a loja|sua loja|seu negocio)\\b" +
    "|\\bdivulgando\\s+(voces|vcs|a pizzaria|a loja)\\b" +
    "|\\b(capto|captando|captacao de)\\s+clientes?\\b|\\btrago\\s+clientes\\s+(pra|para)\\s+(voces|vcs|a loja|a pizzaria)\\b" +
    "|\\b(sou|trabalho como|atuo como)\\s+consultor(a)?\\s+(de\\s+)?(vendas|marketing|comercial|negocios)\\b" +
    "|\\b(faco|fazemos)\\s+(divulgacao|marketing|publicidade|propaganda)\\b[^.]{0,44}\\b(com voces|com vcs|parceria|pra voces|para voces)\\b" +
    "|\\b(trabalho|faco|fazemos|presto)\\b[^.]{0,20}\\bconsultoria\\s+de\\s+(vendas|marketing|comercial|negocios)\\b" +
    "|\\b(quero|queria|busco|vou)\\s+(ser\\s+)?(franqueado|franqueada)\\b|\\b(quero|queria|abrir|busco)\\s+(uma\\s+)?franquia\\b|\\bsou\\s+(franqueado|franqueada)\\b" +
    "|\\b(presto|prestamos|ofereco|oferecemos|prestador de|prestadora de)\\s+servicos?\\b" +
    // Fornecedor B2B comum (reauditoria 4 item 2): cooperativa de
    // motoboys, app de delivery, entregas pra empresas, redes sociais,
    // sistema/cardápio digital, maquininha. Ancorado na oferta presente
    // (somos/tenho/faço/vendo/trabalho com + "com vocês"): profissão +
    // "tem vaga" ("sou entregador/social media, tem vaga aí?"),
    // experiência passada ("trabalhei com entregas/redes sociais") e
    // negação ("não trabalho com entregas") continuam candidato.
    "|\\b(somos|tenho|temos|minha|nossa|trabalhamos|trabalho)\\b[^.]{0,24}\\bcooperativa\\s+de\\s+(motoboys|entregadores|entregas|delivery)\\b" +
    "|\\bcooperativa\\s+de\\s+(motoboys|entregadores|entregas|delivery)\\b[^.]{0,44}\\b(com voces|com vcs|parceria|trabalhar junto)\\b" +
    "|\\b(tenho|temos|meu|minha|somos|desenvolvo|desenvolvemos|criei|criamos|trabalho com)\\b[^.]{0,24}\\b(aplicativo|app|plataforma)\\s+de\\s+(delivery|entregas|entrega|pedidos)\\b" +
    "|\\b(aplicativo|app|plataforma)\\s+de\\s+(delivery|entregas|entrega|pedidos)\\b[^.]{0,44}\\b(com voces|com vcs|parceria|pra voces|para voces)\\b" +
    "|\\b(faco|fazemos|trabalho com|trabalhamos com)\\s+entregas?\\s+(pra|para)\\s+(empresas|pizzarias|lojas|restaurantes|comercio|comercios)\\b" +
    "|\\b(faco|fazemos)\\s+(gestao|gerenciamento|administracao)\\s+de\\s+redes sociais\\b[^.]{0,44}\\b(com voces|com vcs|parceria|pra voces|para voces)\\b" +
    "|\\b(vendo|vendendo|desenvolvo|desenvolvendo|faco|fazemos|crio|criamos|tenho|temos)\\b[^.]{0,24}\\b(sistema|sistemas|cardapio digital|cardapios digitais|software)\\b[^.]{0,44}\\b(pra|para)\\s+(pizzaria|pizzarias|loja|lojas|restaurante|restaurantes|delivery|voces|vcs)\\b" +
    "|\\b(vendo|desenvolvo|faco|crio)\\b[^.]{0,24}\\b(sistema|sistemas|cardapio digital|cardapios digitais|software)\\b[^.]{0,44}\\b(com voces|com vcs|parceria)\\b" +
    "|\\b(trabalho|trabalhamos|estou|to|ando|sou|vivo)\\s+vendendo\\s+(maquininha|maquininhas|maquina de cartao|maquinas de cartao|sistema|sistemas|cardapio digital)\\b[^.]{0,56}\\b(com voces|com vcs|parceria|trabalhar junto)\\b" +
    "|\\bvendo\\s+maquininhas?\\b[^.]{0,44}\\b(com voces|com vcs|parceria|de cartao)\\b" +
    // Máquina(s) de cartão no mesmo slot da maquininha (reauditoria 9):
    // pitch/destino B2B barra ("trabalho com/vendo máquinas de cartão
    // pra lojas, quero trabalhar com vocês"); profissão + "tem vaga"
    // ("vendo máquina de cartão, tem vaga aí?") continua candidato —
    // por isso "de cartão" sozinho NÃO é âncora aqui.
    `|\\b(vendo|vendemos|trabalho com|trabalhamos com|mexo com|alugo|alugamos|ofereco|oferecemos)\\b[^.]{0,28}\\b(maquinas? de cartao|maquininhas?)\\b[^.]{0,64}\\b${ANCORA_B2B}\\b` +
    // Fornecedor B2B comum (reauditoria 5 item 2), por construção:
    // oferta presente de serviço/produto PARA a loja (ancorada em
    // "com vocês/parceria/pra pizzaria(s)/lojas/empresas") ≠ candidato.
    // Profissão + "tem vaga" ("sou fotógrafo/entregador de bebidas, tem
    // vaga aí?"), passado ("trabalhei com embalagens/fazendo sites") e
    // negação ("não trabalho com bebidas/faço tráfego pago") passam.
    // Trabalho com insumo: paralelo de "trabalho com vendas de <insumo>".
    `|\\b(trabalho|trabalhamos|mexo|atuo)\\s+com\\s+(${INSUMOS})\\b[^.]{0,64}\\b(com voces|com vcs|parceria|trabalhar junto|pra voces|para voces)\\b` +
    // Site/landing page, tráfego pago, artes/design, identidade visual.
    "|\\b(faco|fazemos|crio|criamos|desenvolvo|desenvolvemos|monto|montamos)\\b[^.]{0,28}\\b(sites?|landing pages?|paginas? de vendas|lojas? virtuais|ecommerce|e commerce)\\b[^.]{0,56}\\b(pra|para)\\s+(pizzarias?|lojas?|empresas?|restaurantes?|comercios?|voces|vcs)\\b" +
    "|\\b(faco|fazemos|crio|criamos|desenvolvo|desenvolvemos|monto|montamos)\\b[^.]{0,28}\\b(sites?|landing pages?)\\b[^.]{0,56}\\b(com voces|com vcs|parceria|trabalhar junto)\\b" +
    "|\\b(faco|fazemos|gerencio|gerenciamos|cuido|cuidamos|trabalho com|mexo com)\\b[^.]{0,20}\\btrafego pago\\b[^.]{0,56}\\b(pra|para)\\s+(pizzarias?|lojas?|empresas?|restaurantes?|comercios?|voces|vcs)\\b" +
    "|\\b(faco|fazemos)\\b[^.]{0,20}\\btrafego pago\\b[^.]{0,56}\\b(com voces|com vcs|parceria|trabalhar junto)\\b" +
    "|\\b(sou|trabalho como|atuo como)\\s+(gestor|gestora)\\s+de\\s+trafego\\b[^.]{0,56}\\b(com voces|com vcs|parceria|trabalhar junto)\\b" +
    "|\\b(sou|trabalho como|atuo como)\\s+freelancer\\s+de\\s+(marketing|design|social media|trafego|publicidade)\\b[^.]{0,56}\\b(com voces|com vcs|parceria|trabalhar junto)\\b" +
    "|\\b(faco|fazemos|crio|criamos)\\b[^.]{0,24}\\b(artes|design|identidade visual|logotipos?|logos?)\\b[^.]{0,56}\\b((pra|para)\\s+(pizzarias?|lojas?|empresas?|restaurantes?|redes sociais|instagram|voces|vcs)|com voces|com vcs|parceria|trabalhar junto)\\b" +
    // Gerenciar/cuidar de redes sociais/instagram/marketing de terceiros.
    "|\\b(gerencio|gerenciamos|cuido|cuidamos|administro|administramos)\\b[^.]{0,24}\\b(redes sociais|midias sociais|instagram|marketing)\\b[^.]{0,56}\\b((de|pra|para)\\s+(pizzarias?|lojas?|empresas?|restaurantes?|comercios?)|com voces|com vcs|parceria|trabalhar junto)\\b" +
    // Fotografia de comida, gráfica/cardápio impresso, manutenção de
    // equipamento da cozinha, contabilidade, uniforme (vendo+insumo já
    // cobre uniforme/fardamento/forno/freezer).
    "|\\b(sou|trabalho como|atuo como)\\s+(fotografo|fotografa)\\s+de\\s+(comida|alimentos|gastronomia|produtos|cardapio)\\b[^.]{0,56}\\b(com voces|com vcs|parceria|trabalhar junto)\\b" +
    "|\\b(faco|fazemos|tiro|trabalho com)\\b[^.]{0,20}\\b(fotografia|fotos)\\s+de\\s+(comida|alimentos|gastronomia|produtos|cardapio)\\b[^.]{0,56}\\b(com voces|com vcs|parceria|trabalhar junto|(pra|para)\\s+(pizzarias?|lojas?|restaurantes?))\\b" +
    "|\\b(tenho|temos|minha|nossa)\\s+(uma\\s+)?grafica\\b" +
    "|\\b(faco|fazemos|imprimo|imprimimos)\\b[^.]{0,28}\\b(cardapios? impressos?|flyers?|panfletos?|folders?|banners?|adesivos?)\\b[^.]{0,56}\\b(com voces|com vcs|parceria|trabalhar junto|(pra|para)\\s+(pizzarias?|lojas?|restaurantes?|empresas?))\\b" +
    "|\\b(faco|fazemos|trabalho com|mexo com|presto)\\b[^.]{0,24}\\bmanutencao\\b[^.]{0,32}\\b(fornos?|freezers?|geladeiras?|equipamentos?|fogao|fogoes|cozinha industrial|pizzaria)\\b[^.]{0,56}\\b(com voces|com vcs|parceria|trabalhar junto|(pra|para)\\s+(pizzarias?|lojas?|restaurantes?|empresas?))\\b" +
    "|\\b(tenho|temos|minha|nosso|nossa)\\s+(uma\\s+|um\\s+)?(contabilidade|escritorio de contabilidade)\\b" +
    "|\\b(sou|trabalho como|atuo como)\\s+(contador|contadora)\\b[^.]{0,56}\\b(com voces|com vcs|parceria|trabalhar junto)\\b" +
    // Represento marca/empresa, proposta comercial, entregas
    // terceirizadas oferecidas, aluguel de equipamento pra loja.
    "|\\b(represento|representamos|representando)\\s+(uma\\s+|a\\s+|um\\s+|umas\\s+|uns\\s+)?(marcas?|empresas?|fabricas?|industrias?|distribuidoras?|fornecedores?|fornecedor)\\b" +
    "|\\brepresentante\\s+(de\\s+uma|de\\s+um|da|de|do)\\s+(marca|empresa|fabrica|industria|distribuidora)\\b" +
    "|\\b(tenho|temos|somos|minha|nossa)\\s+(uma\\s+)?empresa\\s+de\\s+(limpeza|contabilidade|grafica|marketing|publicidade|uniformes|entregas|delivery|manutencao|seguranca|software|sistemas|bebidas|alimentos|embalagens)\\b" +
    "|\\b(tenho|trago|trouxe|uma|fazer|apresentar)\\b[^.]{0,20}\\bproposta\\s+(comercial|de parceria|de vendas|de fornecimento)\\b|\\bproposta comercial\\b[^.]{0,40}\\b(pra|para)\\s+(pizzaria|loja|voces|vcs)\\b" +
    "|\\b(ofereco|oferecemos|faco|fazemos|presto|prestamos)\\b[^.]{0,28}\\b(entregas? terceirizadas?|motoboys? terceirizados?|entregadores terceirizados)\\b" +
    "|\\bentregas terceirizadas\\b[^.]{0,48}\\b(com voces|com vcs|parceria|trabalhar junto)\\b" +
    "|\\b(ofereco|oferecemos)\\s+(motoboys|entregadores|equipe de entregas)\\b" +
    "|\\b(alugo|alugamos|locacao de)\\b[^.]{0,24}\\b(freezers?|geladeiras?|fornos?|equipamentos?)\\b[^.]{0,48}\\b(com voces|com vcs|parceria|(pra|para)\\s+(pizzarias?|lojas?|restaurantes?))\\b" +
    // Fornecedor B2B (reauditoria 6 item 1), por construção: oferta
    // PRESENTE (faço/crio/produzo/gravo/edito/trabalho com/alugo/
    // distribuo) + serviço/insumo + destino B2B (pra lojas/pizzarias/
    // restaurantes/empresas/bares, ou "com vocês/parceria"). Verbos no
    // presente de propósito: passado ("trabalhei fazendo vídeos/com
    // distribuição") e negação (retirada antes do teste) passam, e
    // profissão sem destino ("faço vídeos/crio conteúdo, tem vaga
    // aí?", "sou videomaker, tem vaga aí?") continua candidato.
    // Vídeo/conteúdo/posts/reels/fotos para terceiros (também "pra
    // redes sociais/instagram de pizzarias").
    `|\\b(faco|fazemos|crio|criamos|produzo|produzimos|gravo|gravamos|edito|editamos)\\b[^.]{0,28}\\b(videos?|conteudos?|posts?|reels?|fotos?|fotografia)\\b[^.]{0,64}\\b${ANCORA_B2B}\\b` +
    `|\\b(faco|fazemos|crio|criamos|produzo|produzimos|gravo|gravamos|edito|editamos)\\b[^.]{0,28}\\b(videos?|conteudos?|posts?|reels?|fotos?)\\b[^.]{0,32}\\b(pra|para|pro)\\s+(redes sociais|midias sociais|instagram)\\s+(de|da|do|das|dos)\\s+(${DESTINO_B2B})\\b` +
    `|\\b(trabalho|trabalhamos|mexo|atuo)\\s+com\\s+(videos?|conteudos?|posts?|reels?|fotografia|distribuicao|aluguel|locacao|gestao de redes sociais|gestao do instagram|gestao de instagram)\\b[^.]{0,64}\\b${ANCORA_B2B}\\b` +
    // Profissão de conteúdo com carteira B2B + pitch ("sou videomaker
    // de restaurantes, quero trabalhar com vocês"); sem o pitch,
    // "sou videomaker, tem vaga aí?" passa.
    `|\\b(sou|trabalho como|atuo como)\\s+(videomaker|editora? de videos?|editora? de conteudo|criadora? de conteudo|social media)\\b[^.]{0,40}\\b(de|da|do|das|dos|pra|para)\\s+(${DESTINO_B2B})\\b[^.]{0,56}\\b(com voces|com vcs|parceria|trabalhar junto)\\b` +
    // Gestão do Instagram/redes/marketing de terceiros ("faço gestão
    // do instagram de restaurantes"); gerencio/cuido já barravam.
    `|\\b(faco|fazemos|trabalho com|mexo com)\\b[^.]{0,20}\\b(gestao|gerenciamento|administracao)\\s+(de|do|da|das|dos)\\s+(instagram|redes sociais|midias sociais|marketing|trafego)\\b[^.]{0,64}\\b((de|da|do|das|dos|pra|para)\\s+(${DESTINO_B2B})|com voces|com vcs|parceria|trabalhar junto)\\b` +
    // Distribuição de insumo ("trabalho com distribuição de bebidas/
    // queijos", "faço distribuição de bebidas pra bares",
    // "distribuo bebidas pra pizzarias").
    `|\\b(trabalho|trabalhamos|mexo|atuo)\\s+com\\s+distribuicao\\s+de\\s+(${INSUMOS})\\b[^.]{0,64}\\b${ANCORA_B2B}\\b` +
    `|\\b(faco|fazemos)\\s+distribuicao\\s+de\\s+(${INSUMOS})\\b[^.]{0,64}\\b${ANCORA_B2B}\\b` +
    `|\\b(distribuo|distribuimos)\\b[^.]{0,24}\\b(${INSUMOS})\\b[^.]{0,56}\\b${ANCORA_B2B}\\b` +
    // Aluguel de equipamento/móvel ("alugo mesas e cadeiras pra
    // eventos", "trabalho com aluguel de mesas e cadeiras/freezer").
    `|\\b(alugo|alugamos|locacao de)\\b[^.]{0,32}\\b(mesas?|cadeiras?|freezers?|geladeiras?|fornos?|equipamentos?|som|iluminacao|tendas?|gerador(es)?)\\b[^.]{0,56}\\b((pra|para|pro)\\s+(${DESTINO_B2B}|eventos?|festas?|voces|vcs)|com voces|com vcs|parceria|trabalhar junto)\\b` +
    `|\\b(trabalho|trabalhamos|mexo|atuo|faco|fazemos)\\s+(com\\s+)?(aluguel|locacao)\\s+de\\b[^.]{0,40}\\b(mesas?|cadeiras?|freezers?|geladeiras?|fornos?|equipamentos?|som|iluminacao|tendas?)\\b[^.]{0,64}\\b((pra|para|pro)\\s+(${DESTINO_B2B}|eventos?|festas?|voces|vcs)|com voces|com vcs|parceria|trabalhar junto)\\b` +
    // Manutenção de ar-condicionado/climatização ("faço manutenção
    // de ar-condicionado pra lojas / em ar-condicionado, quero
    // trabalhar com vocês"); forno/freezer/geladeira já barravam.
    `|\\b(faco|fazemos|trabalho com|mexo com|presto)\\b[^.]{0,24}\\bmanutencao\\b[^.]{0,32}\\b(ar condicionado|climatizacao|refrigeracao)\\b[^.]{0,64}\\b${ANCORA_B2B}\\b` +
    `|\\b(sou|trabalho como|atuo como)\\s+tecnico\\s+(de|em)\\s+(ar condicionado|climatizacao|refrigeracao)\\b[^.]{0,56}\\b${ANCORA_B2B}\\b` +
    // Fornecedor B2B (reauditoria 7 item 1), mesma construção: oferta
    // PRESENTE + serviço/insumo + destino B2B ou "com vocês/parceria".
    // Verbos no presente de propósito: profissão + "tem vaga" ("faço
    // filmagem/conserto forno/gestor de redes sociais, tem vaga aí?"),
    // passado ("trabalhei com edição de vídeo/atendia pizzarias") e
    // negação (retirada antes do teste) continuam candidato.
    // Filmagem/filmar/edição de vídeo para terceiros ("faço filmagem
    // pra restaurantes", "trabalho com filmagens pra lojas", "filmo
    // restaurantes", "trabalho com edição de vídeo pra restaurantes").
    `|\\b(faco|fazemos|produzo|produzimos|gravo|gravamos)\\b[^.]{0,28}\\b(filmage(m|ns)|edicao de videos?|edicao de conteudos?)\\b[^.]{0,64}\\b${ANCORA_B2B}\\b` +
    `|\\b(trabalho|trabalhamos|mexo|atuo)\\s+com\\s+(filmage(m|ns)|edicao de videos?|edicao de conteudos?)\\b[^.]{0,64}\\b${ANCORA_B2B}\\b` +
    `|\\b(filmo|filmamos)\\s+(pra\\s+|para\\s+|pro\\s+)?(${DESTINO_B2B})\\b` +
    // Carteira B2B declarada + pitch ("sou videomaker/editor de vídeos
    // e atendo restaurantes/pizzarias, quero trabalhar com vocês",
    // "atendo pizzarias com vídeos, quero trabalhar com vocês"); sem o
    // pitch, "atendo pizzarias, tem vaga aí?" continua candidato, igual
    // "sou videomaker de restaurantes, tem vaga aí?".
    `|\\b(atendo|atendemos)\\s+(${DESTINO_B2B})\\b[^.]{0,64}\\b(com voces|com vcs|parceria|trabalhar junto)\\b` +
    // Gestor(a) de redes sociais/marketing de terceiros + pitch ("sou
    // gestor/gestora de redes sociais/marketing de restaurantes/
    // lojas, quero trabalhar com vocês"); profissão + "tem vaga"
    // continua candidato.
    `|\\b(sou|trabalho como|atuo como)\\s+(gestor|gestora)\\s+de\\s+(redes sociais|midias sociais|marketing|instagram)\\b[^.]{0,64}\\b((de|da|do|das|dos|pra|para)\\s+(${DESTINO_B2B})|com voces|com vcs|parceria|trabalhar junto)\\b[^.]{0,64}\\b(com voces|com vcs|parceria|trabalhar junto)\\b` +
    // Conserto/reparo de equipamento da loja ("conserto forno de
    // pizzarias", "faço conserto de freezer pra lojas", "trabalho com
    // conserto de fornos pra pizzarias", "faço reparo(s) em geladeira/
    // ar-condicionado pra lojas"); manutenção já barrava.
    `|\\b(conserto|consertamos|reparo|reparamos)\\b[^.]{0,32}\\b(fornos?|freezers?|geladeiras?|ar condicionado|fogoes?|equipamentos?)\\b[^.]{0,64}\\b${ANCORA_B2B}\\b` +
    `|\\b(faco|fazemos|trabalho com|trabalhamos com|mexo com|presto)\\b[^.]{0,20}\\b(consertos?|reparos?)\\b[^.]{0,40}\\b(fornos?|freezers?|geladeiras?|ar condicionado|fogoes?|equipamentos?)\\b[^.]{0,64}\\b${ANCORA_B2B}\\b` +
    // "Tenho <móvel/equipamento> pra alugar pra eventos/lojas" (alugo/
    // trabalho com aluguel já barravam).
    `|\\b(tenho|temos)\\b[^.]{0,40}\\b(mesas?|cadeiras?|freezers?|geladeiras?|fornos?|equipamentos?|som|iluminacao|tendas?|gerador(es)?)\\b[^.]{0,40}\\b(pra|para)\\s+(alugar|locacao|aluguel)\\b[^.]{0,56}\\b((pra|para|pro)\\s+(${DESTINO_B2B}|eventos?|festas?|voces|vcs)|com voces|com vcs|parceria|trabalhar junto)\\b` +
    // Entrega de insumo pra loja ("entrego bebidas pra pizzarias");
    // distribuição/distribuo já barravam. "Entrego pizza, tem vaga
    // aí?" não casa: objeto precisa ser insumo com destino B2B/pitch.
    `|\\b(entrego|entregamos)\\b[^.]{0,28}\\b(${INSUMOS})\\b[^.]{0,56}\\b${ANCORA_B2B}\\b` +
    // Fornecedor B2B (reauditoria 8 item 1), por construção pelo slot
    // amplo acima: oferta presente + serviço/insumo + destino B2B
    // (pra/em/de/no + lojas/pizzarias/restaurantes) ou pitch
    // "com vocês/parceria". Cobre gravação/postagens/anúncios/
    // campanhas/tráfego/limpeza/faxina/dedetização/pintura/reforma/
    // recrutamento/consultoria/contabilidade/folha/frete/uniformes/
    // instalação/câmeras/ar-condicionado/assistência técnica/
    // manutenção/transporte/cobertura fotográfica/redes sociais de
    // terceiros e insumo levado/abastecido, sem lista frase a frase.
    `|\\b(${OFERTA_PRESENTE})\\b[^.]{0,32}\\b(${SERVICOS_B2B}|${INSUMOS})\\b[^.]{0,72}\\b${ANCORA_DESTINO_B2B}\\b` +
    // Verbo direto no destino + pitch ("pinto restaurantes, quero
    // trabalhar com vocês", "fotografo pizzarias, quero trabalhar com
    // vocês") e abastecimento de insumo ("abasteço pizzarias com
    // bebidas/queijo, quero trabalhar com vocês" — destino + insumo
    // já é a construção, com ou sem pitch).
    `|\\b(pinto|pintamos|fotografo|fotografamos|abasteco|abastecemos|dedetizo|dedetizamos|limpo|limpamos|reformo|reformamos)\\b[^.]{0,24}\\b(${DESTINO_B2B})\\b[^.]{0,72}\\b(com voces|com vcs|parceria|trabalhar junto)\\b` +
    `|\\b(abasteco|abastecemos)\\s+(${DESTINO_B2B})\\s+com\\s+(${INSUMOS})\\b` +
    // Profissão com carteira B2B + pitch ("sou gestor de anúncios de
    // restaurantes / pintor de lojas, quero trabalhar com vocês").
    `|\\b(sou|trabalho como|atuo como)\\s+(${PROFISSOES_B2B})\\b[^.]{0,48}\\b(de|da|do|das|dos|pra|para|em|no|na)\\s+(${DESTINO_B2B})\\b[^.]{0,72}\\b(com voces|com vcs|parceria|trabalhar junto)\\b` +
    // Fornecedor B2B (reauditoria 9 item 1), mesma construção:
    // oferta PRESENTE + serviço/gente/insumo + destino B2B ou pitch.
    // Verbos no presente de propósito: profissão + "tem vaga"
    // ("treino equipe/recruto entregadores/gerencio delivery, tem
    // vaga aí?"), passado ("treinava equipe de restaurantes,
    // trabalhava com entregas terceirizadas") e negação (retirada
    // antes do teste) continuam candidato.
    // Recrutar/treinar/capacitar/selecionar/contratar gente PARA
    // terceiros ("recruto entregadores/funcionários/gente pra
    // pizzarias", "treino equipe/funcionários/garçons de/pra
    // restaurantes", "contrato motoboys pra pizzarias, quero
    // trabalhar com vocês"); recrutamento/treinamento substantivo
    // já entra pelo slot amplo acima.
    `|\\b(recruto|recrutamos|treino|treinamos|capacito|capacitamos|seleciono|selecionamos|contratamos|formo|formamos|preparo|preparamos|cedo|cedemos)\\b[^.]{0,36}\\b(equipe|equipes|pessoal|gente|${CARGOS})\\b[^.]{0,72}\\b${ANCORA_DESTINO_B2B}\\b` +
    // Entregas terceirizadas com o pitch ANTES ("posso/quero
    // trabalhar com vocês fazendo/com entregas terceirizadas",
    // "posso fazer entregas terceirizadas pra vocês?"); ofereço/
    // faço/presto + terceirizadas e terceirizadas + com vocês já
    // barravam. Âncora em verbo de oferta presente/futuro: passado
    // ("trabalhei fazendo entregas terceirizadas, quero trabalhar
    // aí") não casa.
    "|\\b(trabalhar|trabalho|trabalhamos)\\s+com\\s+(voces|vcs)\\b[^.]{0,40}\\b(entregas?|motoboys?|entregadores)\\s+terceirizad[oa]s?\\b" +
    "|\\b(posso|quero|queria|vou|trabalho|trabalhamos)\\b[^.]{0,40}\\b(entregas?|motoboys?|entregadores)\\s+terceirizad[oa]s?\\b[^.]{0,56}\\b(com voces|com vcs|parceria|trabalhar junto|(pra|para|pro)\\s+(voces|vcs|lojas?|pizzarias?|restaurantes?|empresas?))\\b" +
    "|\\b(trabalho|trabalhamos|mexo|atuo)\\s+com\\s+(entregas?|motoboys?|entregadores)\\s+terceirizad[oa]s?\\b" +
    // Oferecer/prestar MEU serviço pra vocês/loja ("quero oferecer
    // meu serviço de limpeza/pintura pra vocês/pra loja de vocês",
    // "posso oferecer meus serviços pra vocês?"); ofereço/presto
    // serviço(s) sem "meu" já barravam, e o slot amplo cobre
    // oferecer + serviço/limpeza + pra vocês/lojas.
    "|\\b(quero|queria|posso|vou|gostaria de|venho)?\\s*(oferecer|ofereco|oferecemos|prestar|presto|prestamos)\\s+(meu|meus|nosso|nossos|minha|nossa)\\s+servicos?\\b[^.]{0,64}\\b((pra|para|pro)\\s+(voces|vcs|lojas?|pizzarias?|restaurantes?|empresas?)|com voces|com vcs|parceria|trabalhar junto)\\b" +
    // Som/iluminação pra eventos ("tenho som e iluminação pra
    // eventos, quero trabalhar com vocês"); alugo som pra eventos
    // já barrava. Profissão sem destino ("tenho som, tem vaga
    // aí?") continua candidato.
    `|\\b(tenho|temos)\\b[^.]{0,36}\\b(som|iluminacao)\\b[^.]{0,48}\\b((pra|para|pro)\\s+(${DESTINO_B2B}|eventos?|festas?|voces|vcs)|com voces|com vcs|parceria|trabalhar junto)\\b` +
    // Gerúndio de serviço a terceiros (reauditoria 10 item 1), por
    // construção: trabalho/estou/ando + gerúndio de serviço + objeto
    // (serviço/insumo/gente) + destino B2B ou pitch "com vocês"; ou
    // gerúndio + destino B2B explícito (pra/em/de + restaurantes/
    // bares/lojas…), mesmo com objeto fora do slot ("entregando
    // pizza pra restaurantes"). Currículo entregue pra lojas é
    // candidato e não casa (lookahead). Nós-plural dos verbos
    // centrais entra pelo slot amplo: fornecemos/representamos/
    // cuidamos + insumo/serviço + destino/pitch ("fornecemos
    // queijo/bebidas/embalagens…", "cuidamos do delivery de
    // restaurantes…"); negação é retirada antes do teste.
    `|\\b(trabalho|trabalhamos|estou|to|ando|vivo|atuo)(\\s+trabalhando)?\\s+(${GERUNDIOS_SERVICO})\\b(?!\\s+(meu\\s+|o\\s+|um\\s+)?curriculos?\\b)[^.]{0,48}\\b(${SERVICOS_B2B}|${INSUMOS}|equipe|equipes|pessoal|gente|${CARGOS})\\b[^.]{0,72}\\b${ANCORA_DESTINO_B2B}\\b` +
    `|\\b(trabalho|trabalhamos|estou|to|ando|vivo|atuo)(\\s+trabalhando)?\\s+(${GERUNDIOS_SERVICO})\\b(?!\\s+(meu\\s+|o\\s+|um\\s+)?curriculos?\\b)[^.]{0,64}\\b(pra|para|pro|em|de|da|do|das|dos|no|na|nas|nos)\\s+(${DESTINO_B2B})\\b` +
    // Genérico da reauditoria 12 (constantes acima): gerúndio
    // qualquer / nós-plural / oferta comercial + destino B2B
    // explícito, objeto qualquer.
    `|\\b(?:(?:trabalho|trabalhamos|estou|to|ando|vivo|atuo)(?:\\s+trabalhando)?\\s+)?(?!procurando\\b|buscando\\b|querendo\\b|precisando\\b|tentando\\b|esperando\\b|aguardando\\b|trabalhando\\b|morando\\b|estudando\\b|indo\\b|vindo\\b|chegando\\b|passando\\b|aparecendo\\b|comparecendo\\b|encostando\\b|sendo\\b|tendo\\b|ficando\\b|voltando\\b)[a-z]+(?:ando|endo|indo)\\b${SEG_FORNECEDOR_GENERICO}{0,64}\\b${DESTINO_B2B_GENERICO}\\b` +
    `|\\b(?!(?:queremos|precisamos|procuramos|buscamos|estamos|vamos|somos|fomos|pretendemos|tentamos|trabalhamos|esperamos|aguardamos|moramos|chegamos|passamos|aparecemos|comparecemos|temos|sabemos|conhecemos|ficamos|voltamos)\\b)[a-z]+(?:amos|emos|imos|omos)\\b${SEG_FORNECEDOR_GENERICO}{0,64}\\b${DESTINO_B2B_GENERICO}\\b` +
    `|\\b(?:${OFERTA_GENERICA})\\b(?!\\s+parte\\b)${SEG_FORNECEDOR_GENERICO}{0,64}\\b${DESTINO_B2B_GENERICO}\\b` +
    // Oferta presente + pitch "quero trabalhar com vocês" barra
    // independente do destino nomeado e do verbo (reauditoria 13
    // item 2): gerúndio qualquer, nós-plural qualquer terminação
    // (-amos/-emos/-imos/-omos) ou verbo comercial de oferta, com
    // objeto no meio. Sem pitch, profissão + "tem vaga" sem destino
    // continua candidato; passado e negação saem antes do teste;
    // segmento temperado não atravessa currículo/emprego/vaga/
    // entrevista (entregar currículo pra lojas passa).
    `|\\b(?:(?:trabalho|trabalhamos|estou|to|ando|vivo|atuo|estamos)(?:\\s+trabalhando)?\\s+)?(?!procurando\\b|buscando\\b|querendo\\b|precisando\\b|tentando\\b|esperando\\b|aguardando\\b|trabalhando\\b|morando\\b|estudando\\b|indo\\b|vindo\\b|chegando\\b|passando\\b|aparecendo\\b|comparecendo\\b|encostando\\b|sendo\\b|tendo\\b|ficando\\b|voltando\\b)[a-z]+(?:ando|endo|indo)\\b${SEG_FORNECEDOR_GENERICO}{1,64}?\\b(?:quero|queria)?\\s*trabalhar (?:junto )?com (?:voces|vcs)\\b` +
    `|\\b(?!(?:queremos|precisamos|procuramos|buscamos|estamos|vamos|somos|fomos|pretendemos|tentamos|trabalhamos|esperamos|aguardamos|moramos|chegamos|passamos|aparecemos|comparecemos|temos|sabemos|conhecemos|ficamos|voltamos)\\b)[a-z]+(?:amos|emos|imos|omos)\\b${SEG_FORNECEDOR_GENERICO}{1,64}?\\b(?:quero|queria)?\\s*trabalhar (?:junto )?com (?:voces|vcs)\\b` +
    `|\\b(?:vendo|vendemos|forneco|fornecemos|distribuo|distribuimos|represento|representamos|ofereco|oferecemos|presto|prestamos|alugo|alugamos|entrego|entregamos|abasteco|abastecemos|trabalho com|trabalhamos com|mexo com|atuo com)\\b${SEG_FORNECEDOR_GENERICO}{1,64}?\\b(?:quero|queria)?\\s*trabalhar (?:junto )?com (?:voces|vcs)\\b` +
    // Oferta presente em qualquer pessoa (reauditoria 14 item 2), por
    // construção: singular 1ª pessoa qualquer (limpo/higienizo/pinto/
    // lustro…) ou "a gente" + 3ª pessoa (limpa/pole/higieniza/
    // conserta/faz…) + objeto + destino B2B genérico (plural de
    // clientela qualquer do slot, possessivo sua loja, singular +
    // pitch) ou pitch "quero trabalhar (junto) com vocês" barra,
    // independente do verbo/destino nomeado. Segmento temperado não
    // atravessa currículo/emprego/vaga/entrevista/trabalhar:
    // profissão + "tem vaga" sem destino ("limpo coifas, tem vaga
    // aí?", "a gente limpa a cozinha, tem vaga aí?"), passado e
    // negação (retirados antes do teste) continuam candidato.
    `|\\b(?!(?:quero|procuro|preciso|busco|tenho|venho|chego|passo|apareco|trabalho|moro|estudo|vou|posso|consigo|deixo|levo|trago|mando|envio|apresento|emprego|curriculo|servico|bico|mesmo|muito|pouco|tudo|isso|aquilo|comigo|contigo|como|quando|onde|outro|nosso|vosso|logo|cedo|perto|dentro|baixo|alto|novo|velho|usado|pronto|aberto|fechado|ocupado|preenchido|forneiro|padeiro|chapeiro|pizzaiolo|entregador|motoboy|garcom|atendente|cozinheiro|auxiliar|ajudante|caixa|balconista|funcionario|aprendiz|estagiario|conteudo|anuncio|video|forno|gelo|queijo|oleo|molho|frango|presunto|trigo|fermento|produto|equipamento|fardamento|cardapio|panfleto|trafego|prato|bolo|salgado|pedido|endereco|preco|troco|tamanho|combo|gesso|treinamento|recrutamento|logotipo|logo|avental|conserto|reparo|aluguel|transporte|moto|carro|salao|mercado|acougue|telefone)\\b)[a-z]{3,}o\\b${SEG_FORNECEDOR_GENERICO}{1,64}?\\b${DESTINO_B2B_GENERICO}\\b` +
    `|\\b(?!(?:quero|procuro|preciso|busco|tenho|venho|chego|passo|apareco|trabalho|moro|estudo|vou|posso|consigo|deixo|levo|trago|mando|envio|apresento|emprego|curriculo|servico|bico|mesmo|muito|pouco|tudo|isso|aquilo|comigo|contigo|como|quando|onde|outro|nosso|vosso|logo|cedo|perto|dentro|baixo|alto|novo|velho|usado|pronto|aberto|fechado|ocupado|preenchido|forneiro|padeiro|chapeiro|pizzaiolo|entregador|motoboy|garcom|atendente|cozinheiro|auxiliar|ajudante|caixa|balconista|funcionario|aprendiz|estagiario|conteudo|anuncio|video|forno|gelo|queijo|oleo|molho|frango|presunto|trigo|fermento|produto|equipamento|fardamento|cardapio|panfleto|trafego|prato|bolo|salgado|pedido|endereco|preco|troco|tamanho|combo|gesso|treinamento|recrutamento|logotipo|logo|avental|conserto|reparo|aluguel|transporte|moto|carro|salao|mercado|acougue|telefone)\\b)[a-z]{3,}o\\b\\s+(?!(?:pra|para|pro|trabalhar|com|de|em|ai)\\b)[a-z]+${SEG_FORNECEDOR_GENERICO}{0,64}?\\b(?:quero|queria)?\\s*trabalhar (?:junto )?com (?:voces|vcs)\\b` +
    `|\\ba gente\\s+(?:faz|pole|vende|entrega|fornece|distribui|presta|oferece|atende|produz|cria|mexe|trabalha com|(?!(?:quer|vai|procura|precisa|busca|esta|ta|trabalha|mora|estuda|vem|chega|passa|aparece|deixa|leva|traz|manda|envia|apresenta)\\b)[a-z]+(?:a|e))\\b${SEG_FORNECEDOR_GENERICO}{1,64}?\\b${DESTINO_B2B_GENERICO}\\b` +
    `|\\ba gente\\s+(?:faz|pole|vende|entrega|fornece|distribui|presta|oferece|atende|produz|cria|mexe|trabalha com|(?!(?:quer|vai|procura|precisa|busca|esta|ta|trabalha|mora|estuda|vem|chega|passa|aparece|deixa|leva|traz|manda|envia|apresenta)\\b)[a-z]+(?:a|e))\\b\\s+(?!(?:pra|para|pro|trabalhar|com|de|em|ai)\\b)[a-z]+${SEG_FORNECEDOR_GENERICO}{0,64}?\\b(?:quero|queria)?\\s*trabalhar (?:junto )?com (?:voces|vcs)\\b` +
    // Posso/consigo/quero entregar/vender/fornecer pra sua loja/
    // pizzaria ou pra destino plural ("consigo entregar guardanapos
    // pra sua loja", "quero vender açaí pra sua loja, tem vaga aí?"):
    // oferta pra esta loja barra igual plural; entregar currículo
    // pra sua loja passa (segmento temperado) e vender na loja sem
    // "sua"/destino ("quero vender pizza aí na loja") é candidato.
    `|\\b(posso|consigo|quero|queria|vou)\\s+(entregar|vender|fornecer|distribuir|levar|abastecer|revender)\\b${SEG_FORNECEDOR_GENERICO}{1,64}?\\b(?:pra|para|pro)\\s+(?:sua|seu|suas|seus)\\s+(?:${DESTINO_B2B})\\b` +
    `|\\b(posso|consigo|quero|queria|vou)\\s+(entregar|vender|fornecer|distribuir|abastecer|revender)\\b${SEG_FORNECEDOR_GENERICO}{1,64}?\\b(?:pra|para|pro)\\s+(?:${DESTINO_B2B_PLURAL})\\b` +
    // Especialista em serviço de destino B2B + pitch/tem vaga
    // ("sou especialista em limpeza de coifas de restaurantes, quero
    // trabalhar com vocês"); sem destino/pitch, "sou especialista em
    // limpeza de coifas, tem vaga aí?" continua candidato.
    `|\\bespecialista\\s+em\\b${SEG_FORNECEDOR_GENERICO}{1,64}?\\b${DESTINO_B2B_GENERICO}\\b` +
    `|\\bespecialista\\s+em\\b${SEG_FORNECEDOR_GENERICO}{1,64}?\\b(?:quero|queria)?\\s*trabalhar (?:junto )?com (?:voces|vcs)\\b` +
    // Empresa/firma/equipe/turma como sujeito da oferta
    // (reauditoria 15 item 2 + 16 item 2: "somos uma empresa/firma
    // que limpa/fornece…", "nossa equipe/turma limpa…", "meu pai/
    // minha mãe tem uma empresa/firma que…", "a empresa do meu pai
    // limpa…"),
    // por construção: "nossa/minha empresa/firma limpa/conserta/
    // fornece/distribui <objeto> de/pra <destino B2B>, quero
    // trabalhar com vocês / tem vaga aí?" e "a empresa onde trabalho
    // limpa coifas de restaurantes, quero trabalhar com vocês" é
    // pitch de fornecedor em 3ª pessoa, igual "a gente limpa".
    // Verbo presente direto depois de empresa/firma (passado
    // limpava/fornecia e negação "minha empresa não limpa…" não
    // casam; "minha empresa fechou/faliu, quero trabalhar aí" é
    // candidato e o verbo fechou/faliu fica fora do slot).
    `|\\b${SUJEITO_EMPRESA}\\s+${VERBO_EMPRESA}\\b${SEG_FORNECEDOR_GENERICO}{1,64}?\\b${DESTINO_B2B_GENERICO}\\b` +
    `|\\b${SUJEITO_EMPRESA}\\s+${VERBO_EMPRESA}\\b\\s+(?!(?:pra|para|pro|trabalhar|com|de|em|ai|tem)\\b)[a-z]+${SEG_FORNECEDOR_GENERICO}{0,64}?\\b(?:quero|queria)?\\s*trabalhar (?:junto )?com (?:voces|vcs)\\b` +
    `|\\b${SUJEITO_EMPRESA}\\s+${VERBO_EMPRESA}\\b${SEG_FORNECEDOR_GENERICO}{1,64}?\\btem\\s+vagas?\\b` +
    `|\\b${SUJEITO_FAMILIA}\\s+${VERBO_EMPRESA}\\b${SEG_FORNECEDOR_GENERICO}{1,64}?\\b${DESTINO_B2B_GENERICO}\\b` +
    `|\\b${SUJEITO_FAMILIA}\\s+${VERBO_EMPRESA}\\b\\s+(?!(?:pra|para|pro|trabalhar|com|de|em|ai|tem)\\b)[a-z]+${SEG_FORNECEDOR_GENERICO}{0,64}?\\b(?:quero|queria)?\\s*trabalhar (?:junto )?com (?:voces|vcs)\\b` +
    // Verbo de serviço presente + destino B2B (reauditoria 18
    // item 2): em/no + destino plural, destino plural direto
    // (atendemos/limpamos restaurantes) e trabalhar pra destino
    // plural barram mesmo sem sujeito empresa e só com "tem vaga".
    `|\\b(?:${VERBO_SERVICO_EU_NOS})\\b${SEG_FORNECEDOR_GENERICO}{0,40}?\\b(?:em|no|na|nas|nos)\\s+(?:${DESTINO_B2B_PLURAL})\\b` +
    `|\\ba gente\\s+(?:${VERBO_SERVICO_A_GENTE})\\b${SEG_FORNECEDOR_GENERICO}{0,40}?\\b(?:em|no|na|nas|nos)\\s+(?:${DESTINO_B2B_PLURAL})\\b` +
    `|\\b(atendemos|abasteco|abastecemos|forneco|fornecemos|limpo|limpamos|higienizo|higienizamos|dedetizo|dedetizamos|reformo|reformamos|pinto|pintamos|fotografo|fotografamos|filmo|filmamos)\\s+(?:${DESTINO_B2B_PLURAL})\\b` +
    `|\\ba gente\\s+(atende|abastece|fornece|limpa|higieniza|dedetiza|reforma|pinta|fotografa|filma)\\s+(?:${DESTINO_B2B_PLURAL})\\b` +
    `|\\b(atendendo|limpando|higienizando|consertando|reparando|dedetizando|reformando|pintando|fotografando|filmando|abastecendo|fornecendo|vendendo|entregando|distribuindo|lavando)\\b${SEG_FORNECEDOR_GENERICO}{0,40}?\\b(?:em|no|na|nas|nos)\\s+(?:${DESTINO_B2B_PLURAL})\\b` +
    `|\\b(trabalho|trabalhamos)\\s+(pra|para|pro)\\s+(?:${DESTINO_B2B_PLURAL})\\b` +
    `|\\ba gente\\s+trabalha\\s+(pra|para|pro)\\s+(?:${DESTINO_B2B_PLURAL})\\b` +
    `|\\b(trabalho|trabalhamos)\\s+em\\s+(?:${DESTINO_B2B_PLURAL})\\b${SEG_FORNECEDOR_GENERICO}{0,40}?\\b(${GERUNDIOS_SERVICO})\\b` +
    `|\\b(atendo|atendendo)\\s+(em\\s+)?(?:${DESTINO_B2B_PLURAL})\\s+(da regiao|da cidade|do bairro|da zona|de toda a regiao)\\b` +
    // Precisando de insumo + oferta (reauditoria 20 menor): "precisando
    // de embalagens/queijo aí? a gente fornece" é fornecedor, igual
    // fornecemos pra pizzarias; segmento temperado não atravessa
    // currículo/emprego/vaga/trabalhar/entrevista (candidato passa).
    `|\\b(precisando|precisa|precisam)\\s+de\\s+(${INSUMOS})\\b(?:(?!\\b(curriculo|emprego|vaga|trabalhar|entrevista)\\b)[^.]){0,48}\\b(fornece|fornecemos|forneco|vende|vendemos|vendo|distribui|distribuimos|distribuo|entrega|entregamos|entrego|abastece|abastecemos|abasteco)\\b` +
    `|\\b(fornece|fornecemos|forneco|vende|vendemos|vendo|distribui|distribuimos|abastece|abastecemos)\\b[^.]{0,32}\\b(${INSUMOS})\\b(?:(?!\\b(curriculo|emprego|vaga|trabalhar|entrevista)\\b)[^.]){0,48}\\bprecisando\\s+(ai|de\\s+(${INSUMOS}))\\b` +
    // Pitch de serviço coletivo/plural + precisando, nas duas
    // ordens (constantes acima): "nossa equipe conserta forno de
    // pizzaria / a gente faz limpeza de coifa / fazemos limpeza de
    // coifa / trabalhamos com manutenção de forno, tão precisando
    // aí?" e "tão precisando aí? a gente faz limpeza de coifa".
    `|\\b${PITCH_SERVICO_COLETIVO}\\b${SEG_FORNECEDOR_GENERICO}{0,64}?\\b${ANCORA_PRECISANDO_PITCH}\\b` +
    `|\\b${ANCORA_PRECISANDO_PITCH}\\b${SEG_FORNECEDOR_GENERICO}{0,48}?\\b${PITCH_SERVICO_COLETIVO}\\b` +
    // Somos + profissão externa + precisando/tem vaga, nas duas
    // ordens (reauditoria 23 item 5): segmento temperado não
    // atravessa currículo/emprego/vaga/trabalhar/entrevista, então
    // grupo procurando emprego continua candidato; somos + cargo
    // da casa não entra (slot externo acima).
    `|\\bsomos\\s+(?:(?:dois|duas|tres|quatro)\\s+|(?:uma\\s+)?(?:equipe|time|grupo)\\s+de\\s+)?(?:${PROFISSOES_EXTERNAS_PLURAL})\\b${SEG_FORNECEDOR_GENERICO}{0,48}?\\b(?:${ANCORA_PRECISANDO_PITCH}|tem vaga|com voces|com vcs|parceria)\\b` +
    `|\\b(?:${ANCORA_PRECISANDO_PITCH})\\b${SEG_FORNECEDOR_GENERICO}{0,48}?\\bsomos\\s+(?:(?:dois|duas|tres|quatro)\\s+|(?:uma\\s+)?(?:equipe|time|grupo)\\s+de\\s+)?(?:${PROFISSOES_EXTERNAS_PLURAL})\\b` +
    // Sou + profissão externa / serviço pra restaurante + pitch
    // precisando, nas duas ordens (reauditoria 24 item 2): sou
    // fotógrafo (de comida)/designer/videomaker (trabalho com
    // restaurantes), atendo restaurantes com dedetização, conserto
    // geladeira de restaurante/forno de pizzaria, trabalho com
    // restaurantes + tão precisando/precisam aí barra. Âncora só
    // precisando: singular + tem vaga/quero trabalhar e atendo
    // pizzarias singular + tem vaga continuam candidato; segmento
    // temperado não atravessa currículo/emprego/vaga/trabalhar/
    // entrevista e passado/negação saem antes do teste.
    `|\\b(?:sou|trabalho como|atuo como)\\s+(?:um\\s+|uma\\s+)?(?:${PROFISSOES_EXTERNAS_SINGULAR})\\b${SEG_FORNECEDOR_GENERICO}{0,64}?\\b(?:${ANCORA_PRECISANDO_PITCH})\\b` +
    `|\\b(?:${ANCORA_PRECISANDO_PITCH})\\b${SEG_FORNECEDOR_GENERICO}{0,48}?\\b(?:sou|trabalho como|atuo como)\\s+(?:um\\s+|uma\\s+)?(?:${PROFISSOES_EXTERNAS_SINGULAR})\\b` +
    `|\\b(?:atendo|abasteco|forneco|dedetizo|higienizo|pinto|fotografo|filmo|reformo|distribuo)\\s+(?:${DESTINO_B2B_PLURAL})\\b${SEG_FORNECEDOR_GENERICO}{0,64}?\\b(?:${ANCORA_PRECISANDO_PITCH})\\b` +
    `|\\b(?:${ANCORA_PRECISANDO_PITCH})\\b${SEG_FORNECEDOR_GENERICO}{0,48}?\\b(?:atendo|abasteco|forneco|dedetizo|higienizo|pinto|fotografo|filmo|reformo|distribuo)\\s+(?:${DESTINO_B2B_PLURAL})\\b` +
    `|\\b(?:conserto|reparo|instalo|arrumo|dedetizo|higienizo)\\b${SEG_FORNECEDOR_GENERICO}{0,40}?\\b(?:de|da|do|das|dos|em|no|na|nas|nos|pra|para|pro)\\s+(?:${DESTINO_B2B})\\b${SEG_FORNECEDOR_GENERICO}{0,48}?\\b(?:${ANCORA_PRECISANDO_PITCH})\\b` +
    `|\\b(?:trabalho|mexo|atuo)\\s+com\\s+(?:${DESTINO_B2B})\\b${SEG_FORNECEDOR_GENERICO}{0,64}?\\b(?:${ANCORA_PRECISANDO_PITCH})\\b` +
    // Trabalho em local da casa + serviço externo + pitch
    // (reauditoria 25 item 1): "trabalho em restaurante com
    // dedetização/manutenção, precisam aí?", "trabalho em pizzaria
    // vendendo bebidas, tão precisando aí?" é fornecedor, não o
    // candidato "trabalho em pizzaria faz 3 anos, precisam aí?".
    // Limpeza/faxina/forno/delivery internos fora da lista.
    `|\\b(?:trabalho|trabalhamos)(?:\\s+(?:em|na|no|numa|num)\\s+(?:uma\\s+|um\\s+)?(?:[a-z]+(?:\\s+(?:de|da|do)\\s+[a-z]+)?))?\\b${SEG_FORNECEDOR_GENERICO}{0,40}?\\b(?:com\\s+(?:dedetizacao|manutencao|consertos?|reparos?|instalacao|pintura|reformas?|fotografia|marketing|divulgacao|publicidade|propaganda|contabilidade|consultoria|seguranca|transporte|fretes?|aluguel|locacao|distribuicao|logistica|eletrica|hidraulica|climatizacao|refrigeracao|jardinagem|portaria|lavanderia|afiacao|costura|confeccao|recrutamento|treinamento|gestao|redes sociais|social media|trafego|anuncios|campanhas|videos|filmagens|edicao|sites|design|artes|uniformes|fardamento|equipamentos|maquinas de cartao|sistemas|software|cardapios|panfletos|assistencia tecnica|ar condicionado|cameras)|distribuindo|abastecendo|dedetizando|consertando|reparando|instalando|pintando|reformando|fotografando|filmando|higienizando)\\b${SEG_FORNECEDOR_GENERICO}{0,48}?\\b(?:${ANCORA_PRECISANDO_PITCH})\\b` +
    `|\\b(?:${ANCORA_PRECISANDO_PITCH})\\b${SEG_FORNECEDOR_GENERICO}{0,48}?\\b(?:trabalho|trabalhamos)(?:\\s+(?:em|na|no|numa|num)\\s+(?:uma\\s+|um\\s+)?(?:[a-z]+(?:\\s+(?:de|da|do)\\s+[a-z]+)?))?\\b${SEG_FORNECEDOR_GENERICO}{0,40}?\\b(?:com\\s+(?:dedetizacao|manutencao|consertos?|reparos?|instalacao|pintura|reformas?|fotografia|marketing|divulgacao|publicidade|propaganda|contabilidade|consultoria|seguranca|transporte|fretes?|aluguel|locacao|distribuicao|logistica|eletrica|hidraulica|climatizacao|refrigeracao|jardinagem|portaria|lavanderia|afiacao|costura|confeccao|recrutamento|treinamento|gestao|redes sociais|social media|trafego|anuncios|campanhas|videos|filmagens|edicao|sites|design|artes|uniformes|fardamento|equipamentos|maquinas de cartao|sistemas|software|cardapios|panfletos|assistencia tecnica|ar condicionado|cameras)|distribuindo|abastecendo|dedetizando|consertando|reparando|instalando|pintando|reformando|fotografando|filmando|higienizando)\\b` +
    // Entregas pra clientela plural + pitch ("tenho moto pra
    // entregas pra pizzarias, precisam aí?") é oferta de entregas
    // terceirizadas; singular ("tenho moto pra entregas, precisam
    // aí?") é candidato entregador.
    `|\\bentregas?\\s+(?:pra|para|pro)\\s+(?:${DESTINO_B2B_PLURAL})\\b${SEG_FORNECEDOR_GENERICO}{0,48}?\\b(?:${ANCORA_PRECISANDO_PITCH})\\b` +
    `|\\b(?:${ANCORA_PRECISANDO_PITCH})\\b${SEG_FORNECEDOR_GENERICO}{0,48}?\\bentregas?\\s+(?:pra|para|pro)\\s+(?:${DESTINO_B2B_PLURAL})\\b` +
    // Gerúndio de oferta pra clientela (reauditoria 28 item 2):
    // trabalho vendendo/fornecendo/entregando pra clientela (de
    // vocês) ou pra pizzarias/lojas + precisam aí é pitch
    // terceirizado; entregando/vendendo pizza (objeto da casa,
    // sem destino de clientela) é função interna do candidato.
    // Passado (já trabalhei vendendo pra pizzarias) sai antes do
    // teste de fornecedor.
    `|\\b(?:trabalho|trabalhamos|estou|to|ando)\\s+(?:trabalhando\\s+)?(?:vendendo|fornecendo|entregando|distribuindo|abastecendo)\\b${SEG_FORNECEDOR_GENERICO}{0,48}?\\b(?:pra|para|pro)\\s+(?:clientela|clientes\\s+de\\s+voces|clientela\\s+de\\s+voces)\\b` +
    `|\\b(?:vendendo|fornecendo|entregando|distribuindo|abastecendo)\\b${SEG_FORNECEDOR_GENERICO}{0,48}?\\b(?:pra|para|pro)\\s+(?:clientela|clientes\\s+de\\s+voces|${DESTINO_B2B_PLURAL})\\b${SEG_FORNECEDOR_GENERICO}{0,48}?\\b(?:${ANCORA_PRECISANDO_PITCH})\\b` +
    `|\\b(?:${ANCORA_PRECISANDO_PITCH})\\b${SEG_FORNECEDOR_GENERICO}{0,48}?\\b(?:vendendo|fornecendo|entregando|distribuindo|abastecendo)\\b${SEG_FORNECEDOR_GENERICO}{0,48}?\\b(?:pra|para|pro)\\s+(?:clientela|clientes\\s+de\\s+voces|${DESTINO_B2B_PLURAL})\\b` +
    `|\\b(?:faco|presto|ofereco)\\s+(?:${SERVICOS_B2B})\\b${SEG_FORNECEDOR_GENERICO}{0,40}?\\b(?:em|no|na|nas|nos|pra|para|pro|de|da|do|das|dos)\\s+(?:${DESTINO_B2B_PLURAL})\\b${SEG_FORNECEDOR_GENERICO}{0,48}?\\b(?:${ANCORA_PRECISANDO_PITCH})\\b` +
    // Fornecedor usando o slot de entrevista (reauditoria 31
    // item 2), por construção: entrevista com finalidade de
    // vender/apresentar/mostrar/oferecer/fornecer/divulgar/falar
    // de produto/serviço/empresa/insumo é pitch, não candidato —
    // "quero/posso marcar entrevista pra vender queijo/
    // embalagem/refrigerante aí", "pra apresentar meus produtos/
    // meu produto/a empresa", "pra mostrar meus produtos",
    // "pra oferecer meus serviços", também com aí/com o gerente
    // no meio e pronome depois do pra ("pra eu apresentar…").
    // Objeto obrigatório fora do candidato: entrevista pra
    // vaga/trabalhar, pra mostrar/apresentar meu currículo/minha
    // experiência continua candidato (segmento temperado entre
    // entrevista e a finalidade não atravessa vaga/trabalhar/
    // currículo/cargo), e a finalidade negada sai antes do teste
    // ("não quero marcar entrevista pra vender queijo, quero
    // entrevista pra vaga aí" passa).
    `|\\bentrevistas?\\b(?:(?!\\b(?:vagas?|emprego|trabalhar|trabalharmos|curriculos?|cargo|candidatar)\\b)[^.]){0,40}?\\b(?:pra|para|pro)\\s+(?:eu\\s+|mim\\s+|a gente\\s+|gente\\s+|nos\\s+)?(?:vender|apresentar|mostrar|oferecer|fornecer|distribuir|divulgar|falar\\s+(?:de|do|da|dos|das|sobre)|conversar\\s+sobre)\\b[^.]{0,32}?\\b(?:${INSUMOS}|servicos?|empresas?|marcas?|negocios?|catalogos?|propostas?|solucoes|solucao)\\b` +
    `|\\bentrevistas?\\b(?:(?!\\b(?:vagas?|emprego|trabalhar|trabalharmos|curriculos?|cargo|candidatar)\\b)[^.]){0,40}?\\b(?:pra|para|pro)\\s+(?:uma\\s+|a\\s+)?(?:proposta\\s+(?:comercial|de parceria|de vendas|de fornecimento)|parceria\\s+(?:comercial|de vendas))\\b` +
    `|\\b(?:apresentar|mostrar|oferecer)\\b[^.]{0,32}?\\b(?:${INSUMOS}|servicos?|empresas?|marcas?|negocios?|catalogos?|propostas?)\\b[^.]{0,32}?\\b(?:numa|na|em uma|em|pra|para)\\s+(?:uma\\s+|a\\s+)?entrevistas?\\b` +
    // Entrevista com finalidade pagamento/cobrança/conta
    // (reauditoria 32 item 2), mesma construção da finalidade de
    // fornecedor acima: entrevista (segmento temperado que não
    // atravessa vaga/emprego/trabalhar/currículo/cargo/candidatar
    // nem negação) + pra + (eu/gente/mim/nós) pagar, ou
    // acertar/quitar/resolver/negociar/parcelar/regularizar +
    // conta/pagamento/cobrança/boleto/dívida/débito/fatura/
    // pendência, pra pagamento/cobrança/acerto e entrevista de
    // pagamento/cobrança é cliente pagando, não candidato —
    // "quero entrevista pra pagar a conta aí", "tem horário
    // pra/de entrevista de pagamento aí?", "quero entrevista pra
    // acertar o pagamento aí", "dá pra eu marcar entrevista pra
    // pagar aí?", "quero uma entrevista aí pra resolver a
    // cobrança" ficam fora. Candidato com vaga/trabalhar/
    // currículo no meio, pagamento de salário perguntado (pra
    // saber/falar do pagamento do salário, o pagamento do
    // salário é semanal) e finalidade negada (não quero pagar
    // nada / não pra pagar conta, quero entrevista pra vaga;
    // cláusula negada sai antes do teste) continuam candidato.
    `|\\bentrevistas?\\b(?:(?!\\b(?:vagas?|emprego|trabalhar|trabalharmos|curriculos?|cargo|candidatar|nao)\\b)[^.]){0,40}?\\b(?:pra|para|pro)\\s+(?:eu\\s+|mim\\s+|a gente\\s+|gente\\s+|nos\\s+)?(?:pagar\\b|(?:acertar|quitar|resolver|negociar|parcelar|regularizar)\\b[^.]{0,24}?\\b(?:contas?|pagamentos?|cobrancas?|boletos?|dividas?|debitos?|faturas?|pendencias?|mensalidades?|valores?)\\b)` +
    `|\\bentrevistas?\\b(?:(?!\\b(?:vagas?|emprego|trabalhar|trabalharmos|curriculos?|cargo|candidatar|nao)\\b)[^.]){0,40}?\\b(?:pra|para|pro)\\s+(?:o\\s+|a\\s+|um\\s+|uma\\s+)?(?:pagamentos?(?!\\s+(?:do|da|de)\\s+salario\\b)|cobrancas?|acertos?|quitacoes|quitacao)\\b` +
    `|\\bentrevistas?\\s+(?:de|da|do)\\s+(?:pagamentos?(?!\\s+(?:do|da|de)\\s+salario\\b)|cobrancas?|acertos?)\\b`,
);

/** Curso/treinamento: "vaga no treinamento de pizzaiolo" não é emprego,
 *  mesmo com cargo depois do curso (cargo ANTES, "vaga de pizzaiolo com
 *  treinamento", continua vaga — ver vagaDeCargoAntesDoCurso). */
const SINAL_CURSO =
  /\b(?:escola|colegio|faculdade|universidade)\s+(?:de|da|do)\s+(?:culinaria|gastronomia|pizzaria|hamburgueria|cozinha|confeitaria|panificacao|ingles|musica|danca|artes|informatica|idiomas?)\b|\b(curso|treinamento|oficina|workshop|aula|aulas|turma|palestra|seminario|capacitacao|mentoria)\b/;
/** Reserva/refeição/festa/lugar: "vaga pra jantar/almoçar/rodízio/festa/
 *  aniversário/evento, reservar, sentar, comer" — não emprego
 *  (vaga-de-cargo pra servir isso, "vaga de garçom pra festa", é vaga). */
const SINAL_RESERVA_FORTE =
  /\b(reservar|reserva|reservado|sentar|comer|jantar|janta|almocar|almoco|rodizio|estacionar|estacionamento|garagem|festa|aniversario|confraternizacao|evento|comemorar|comemoracao|degustacao|casamento|formatura|batizado|batismo|reuniao|happy hour|jogo|partida|futebol|noivado|bodas|despedida|cha revelacao|cha de bebe|cha de fralda|cha de panela|primeira comunhao|crisma|debutante|musica ao vivo|visita guiada|assistir a final|assistir o jogo|ver a final|ver o jogo|ceia)\b|\b(assistir|ver)\s+(o\s+|a\s+)?(classico|jogo|final|futebol|partida)\b|\b(pra|pro|para|no|na)\s+(o\s+|a\s+)?(show|natal|ano novo|pascoa|carnaval|sao joao|dia dos namorados|dia das maes|dia dos pais|dia das criancas|reveillon|classico|virada do ano|virada de ano|virada)\b|\b(pra|pro|para|no|na)\s+(a\s+)?(noite|vespera)\s+(de|do|da)\s+(reveillon|natal|ano novo|virada)\b|\bshow\s+(ao vivo|hoje|amanha|sabado|sexta|domingo|(de|do|da)\s+(sabado|sexta|domingo|hoje|amanha))\b/;
const DIAS_RESERVA =
  "vespera do feriado|vespera de feriado|hoje|amanha|a noite|noite|segunda|terca|quarta|quinta|sexta|sabado|domingo|fim de semana|feriado";
/** Reserva sem refeição explícita: "vaga pra 10 pessoas", "vaga livre
 *  no sábado", "vaga pra casal sábado / família domingo" — sem cargo,
 *  é mesa (dia da semana qualquer conta). */
const NUMEROS_PESSOAS =
  "meia duzia|uma duzia|duzia|um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|onze|doze|treze|quatorze|catorze|quinze|dezesseis|dezessete|dezoito|dezenove|vinte|trinta|\\d+";
/** Verbos de ida/estar/chegar/passar/pretender em grupo (reserva).
 *  Chegada em grupo por construção (reauditoria 12 item 1): dar um
 *  pulo/uma passada/uma chegada, passar/passamos/a gente passa e as
 *  gírias simples colar/brotar/desembarcar/descer/aportar entram no
 *  MESMO slot de ida — grupo + dia ou contagem = mesa, vaga antes ou
 *  depois, independente do verbo exato. Aparecer/dar um pulo pra
 *  entrevista/currículo/emprego continua vaga (segmento temperado
 *  não atravessa entrevista/currículo/emprego/trabalhar).
 *  Aparecer/comparecer/encostar no mesmo slot (reauditoria 11 item 1
 *  + menor): "vamos aparecer aí sábado, tem vaga?", "aparecemos/
 *  apareceremos aí sábado em 6", "a gente comparece sábado em 5",
 *  "pretendemos comparecer sábado em 6", "vamos encostar aí sábado
 *  em 4" é mesa. Aparecer/comparecer pra entrevista/procurar
 *  emprego continua vaga: o segmento temperado abaixo não atravessa
 *  entrevista/emprego/trabalhar/currículo.
 *  Mesmo slot (reauditoria 15 item 3): todo mundo em qualquer pessoa
 *  (vamos/vai/a gente vai/iremos todo mundo), vou/irei com família/
 *  amigos/galera, levaremos/levarei família/amigos e combinamos/
 *  ficamos + infinitivo sem "de" (combinamos ir/aparecer/passar,
 *  ficamos ir) + dia ou contagem = mesa; grupo procurando emprego/
 *  entrevista/currículo continua vaga pelo segmento temperado. */
const IDA_GRUPO_RESERVA =
  "a gente vai estar|a gente vai chegar|a gente vai passar|a gente vai ir|a gente vai aparecer|a gente vai comparecer|a gente vai encostar|a gente estara|a gente chegara|a gente passara|a gente aparecera|a gente comparecera|a gente encostara|a gente aparece|a gente comparece|a gente encosta|a gente quer ir|a gente quer aparecer|a gente quer comparecer|nos vamos chegar|nos vamos estar|nos vamos passar|nos vamos aparecer|nos vamos comparecer|nos vamos encostar|vamos chegar|vamos estar|vamos passar|vamos ir|vamos aparecer|vamos comparecer|vamos encostar|iremos estar|iremos chegar|iremos passar|iremos aparecer|iremos comparecer|iremos encostar|pretendemos ir|pretendemos chegar|pretendemos passar|pretendemos estar|pretendemos aparecer|pretendemos comparecer|pretendemos encostar|queremos ir|queremos chegar|queremos passar|queremos aparecer|queremos comparecer|queremos encostar|estaremos|chegaremos|chegamos|passaremos|aparecemos|apareceremos|comparecemos|compareceremos|encostamos|encostaremos|estarao|chegarao|passarao|aparecerao|comparecerao|encostarao|a gente vai dar um pulo|a gente vai dar uma passada|a gente vai dar uma chegada|a gente quer dar um pulo|a gente quer dar uma passada|vamos dar um pulo|vamos dar uma passada|vamos dar uma chegada|queremos dar um pulo|queremos dar uma passada|queremos dar uma chegada|pretendemos dar um pulo|pretendemos dar uma passada|pretendemos dar uma chegada|iremos dar um pulo|iremos dar uma passada|iremos dar uma chegada|nos vamos dar um pulo|nos vamos dar uma passada|damos um pulo|damos uma passada|damos uma chegada|daremos um pulo|daremos uma passada|daremos uma chegada|a gente da um pulo|a gente da uma passada|a gente da uma chegada|passamos|a gente passa|nos passamos|a gente chega|a gente esta|estamos|a gente vai colar|vamos colar|queremos colar|colamos|colaremos|a gente cola|vamos brotar|brotamos|a gente brota|vamos desembarcar|desembarcamos|a gente desembarca|vamos descer|descemos|a gente desce|vamos aportar|aportamos|a gente aporta|vamos fazer uma visita|a gente vai fazer uma visita|queremos fazer uma visita|pretendemos fazer uma visita|iremos fazer uma visita|faremos uma visita|fazemos uma visita|a gente faz uma visita|vamos visitar|a gente vai visitar|queremos visitar|pretendemos visitar|iremos visitar|visitamos|visitaremos|a gente visita|nos visitamos|vamos dar uma encostada|vamos dar uma aparecida|damos uma encostada|damos uma aparecida|daremos uma encostada|daremos uma aparecida|a gente da uma encostada|a gente da uma aparecida|a gente vai dar uma encostada|a gente vai dar uma aparecida|queremos dar uma encostada|queremos dar uma aparecida|pretendemos dar uma encostada|pretendemos dar uma aparecida|vamos em familia|a gente vai em familia|iremos em familia|queremos ir em familia|pretendemos ir em familia|vamos pintar|pintamos|a gente pinta|vamos bater|batemos|a gente bate|vamos dar as caras|damos as caras|a gente da as caras|vamos dar um role|damos um role|a gente da um role|vamos todos|vamos todas|iremos todos|iremos todas|a gente vai todos|a gente vai todas|queremos ir todos|pretendemos ir todos|vamos em grupo|iremos em grupo|a gente vai em grupo|queremos ir em grupo|vamos de galera|vamos de turma|a gente vai de galera|iremos de galera|vamos com a familia|vamos com os amigos|vamos com as amigas|vamos com minha familia|vamos com a galera|vamos com a turma|a gente vai com a familia|a gente vai com os amigos|a gente vai com as amigas|a gente vai com minha familia|a gente vai com a galera|iremos com a familia|iremos com os amigos|queremos ir com a familia|queremos ir com os amigos|vamos levar a familia|vamos levar os amigos|vamos levar as amigas|vamos levar minha familia|levo minha familia|levo a familia|levo os amigos|levo as amigas|levamos a familia|levamos os amigos|a gente leva a familia|a gente leva os amigos|a gente leva minha familia|ficamos de ir|combinamos de ir|a gente combinou de ir|combinamos de aparecer|ficamos de aparecer|combinamos de passar|ficamos de passar|combinamos de chegar|ficamos de chegar|a gente quer dar uma encostada|a gente quer dar uma aparecida|a gente quer dar um pulo|a gente quer dar uma passada|a gente quer fazer uma visitinha|a gente quer fazer uma visita|a gente quer dar uma voltinha|a gente quer dar um giro|a gente quer dar uma visitada|a gente quer dar uma passadinha|a gente quer dar um role|vamos fazer uma visitinha|queremos fazer uma visitinha|iremos fazer uma visitinha|a gente vai fazer uma visitinha|fazemos uma visitinha|a gente faz uma visitinha|vamos dar uma visitada|damos uma visitada|daremos uma visitada|a gente da uma visitada|a gente vai dar uma visitada|queremos dar uma visitada|vamos dar uma voltinha|damos uma voltinha|a gente da uma voltinha|a gente vai dar uma voltinha|queremos dar uma voltinha|vamos dar um giro|damos um giro|a gente da um giro|a gente vai dar um giro|queremos dar um giro|vamos dar uma passadinha|damos uma passadinha|a gente da uma passadinha|a gente vai dar uma passadinha|queremos dar uma passadinha|vamos todo mundo|vai todo mundo|a gente vai todo mundo|iremos todo mundo|vamos ir todo mundo|queremos ir todo mundo|pretendemos ir todo mundo|a gente quer ir todo mundo|nos vamos todo mundo|vou com minha familia|vou com a familia|vou com os amigos|vou com as amigas|vou com a galera|vou com a turma|vou com meus amigos|vou com minhas amigas|vou com minha esposa|vou com meu marido|vou com meus pais|vou com meus filhos|irei com minha familia|irei com a familia|irei com os amigos|irei com as amigas|irei com a galera|irei com a turma|irei com meus amigos|irei com minhas amigas|irei com minha esposa|irei com meu marido|vai com minha familia|vai com a familia|vai com os amigos|vai com as amigas|vai com a galera|levaremos a familia|levaremos os amigos|levaremos as amigas|levaremos minha familia|levaremos a galera|levaremos a turma|levarei minha familia|levarei a familia|levarei os amigos|levarei as amigas|levarei a galera|combinamos ir|combinamos aparecer|combinamos passar|combinamos chegar|combinamos encostar|combinamos comparecer|ficamos ir|ficamos aparecer|ficamos passar|ficamos chegar|ficamos encostar|ficamos comparecer|a gente combinou ir|a gente combinou aparecer|a gente combinou passar";
/** Trecho que não atravessa sinal de emprego: "chegaremos sábado pra
 *  entrevista / estaremos contratando sábado, tem vaga?" não é mesa. */
const SEG_RESERVA =
  "(?:(?!\\b(contratando|precisando|selecionando|admitindo|entrevista|candidatar|curriculo|emprego|trabalhar)\\b)[^.])";
/** Grupo de pessoas nomeado qualquer (reauditoria 16 item 3):
 *  primos/sobrinhos/cunhados/vizinhos/tios/sogra/colegas/pessoal do
 *  trabalho no mesmo slot de família/amigos/galera — ir/levar/
 *  chegar com grupo + dia ou contagem = mesa, vaga antes ou
 *  depois, independente do substantivo exato. Segmento temperado
 *  não atravessa entrevista/currículo/emprego/trabalhar: grupo
 *  procurando emprego/deixando currículo continua vaga. */
// Mesmo slot (reauditoria 17 item 3 + 18 item 3): parentesco plural
// qualquer e diminutivo plural/singular de qualquer grupo
// (netinhos/filhinhos/priminhos/amiguinhos/vizinhos…) —
// (compadres/comadres/padrinhos/madrinhas/afilhados/sogros/genros/
// noras/avós…) e parente singular levado junto (mãe/pai/irmão…) —
// ir/levar/chegar com grupo + dia ou contagem = mesa. Segmento
// temperado protege entrevista/currículo/emprego.
const GRUPO_RESERVA =
  "(?:(?:meus|minhas|meu|minha|os|as|o|a|uns|umas)\\s+)?(?:compadres|comadres|padrinhos|madrinhas|afilhados|afilhadas|sogros|sogras|genros|noras|avos|bisavos|bisnetos|bisnetas|enteados|enteadas|concunhados|concunhadas|primos|primas|sobrinhos|sobrinhas|cunhados|cunhadas|vizinhos|vizinhas|tios|tias|colegas|familia|amigos|amigas|galera|turma|pais|filhos|filhas|irmaos|irmas|netos|netas|parentes|familiares|criancas|meninos|meninas|netinhos|netinhas|filhinhos|filhinhas|priminhos|priminhas|amiguinhos|amiguinhas|sobrinhinhos|sobrinhinhas|coleguinhas|criancinhas|menininhos|menininhas|irmaozinhos|irmazinhas|tiozinhos|tiazinhas|compadrinhos|comadrinhas|afilhadinhos|afilhadinhas|cunhadinhos|cunhadinhas|genrinhos|norinhas|bisnetinhos|bisnetinhas|enteadinhos|enteadinhas|parentinhos|vizinhinhos|vizinhinhas|[a-z]{3,}(?:inhos|inhas)|netinho|netinha|filhinho|filhinha|priminho|priminha|amiguinho|amiguinha|sobrinhinho|sobrinhinha|coleguinha|criancinha|menininho|menininha|irmaozinho|irmazinha|tiozinho|tiazinha|vizinho|vizinha|amigo|amiga|[a-z]{3,}(?:inho|inha)|mae|pai|irmao|irma|filho|filha|sobrinho|sobrinha|primo|prima|tio|tia|neto|neta|avo|compadre|comadre|padrinho|madrinha|afilhado|afilhada|genro|nora|cunhado|cunhada|sogra|sogro|esposa|marido|mulher|namorada|namorado|todo mundo|pessoal(?:\\s+(?:do|da|de)\\s+[a-z]+)?|povo(?:\\s+(?:do|da|de)\\s+[a-z]+)?)";
const IDA_COM_GRUPO_RESERVA = `(?:(?:vou|irei|vai|vamos|iremos|a gente vai|nos vamos|pretendo ir|quero ir|queremos ir|chego|chegarei|chegamos|chegaremos|chegarao|a gente chega|a gente chegara|passo|passarei|passamos|a gente passa|apareco|aparecemos|a gente aparece|encosto|encostamos|a gente encosta)\\s+com\\s+${GRUPO_RESERVA}|(?:levaremos|levarei|levamos|levo|a gente leva|vamos levar|iremos levar|vou levar|vai levar|pretendo levar|queremos levar|a gente vai levar|to levando|estou levando|tou levando|levando)\\s+${GRUPO_RESERVA})`;
// Ida com dia/contagem ANTES do grupo (reauditoria 17 item 3):
// "chego aí sábado em 6 com os amigos, tem vaga?", "passo aí
// sábado em 6 com a galera", "apareço domingo em 4 com minha
// família" — mesma chegada em grupo, qualquer ordem de
// dia/contagem/grupo. Segmento temperado protege entrevista/
// currículo/emprego ("chego sábado em 6 com meu irmão pra
// entrevista" continua vaga).
const IDA_ORDEM_RESERVA =
  "chego|chegarei|passo|passarei|apareco|aparecerei|encosto|encostarei|vou|irei|chegamos|chegaremos|passamos|passaremos|aparecemos|apareceremos|encostamos|encostaremos|vamos|iremos|a gente chega|a gente passa|a gente aparece|a gente encosta|a gente vai";
/** Grupo direto depois de pra/pros (reauditoria 24 item 3): vaga
 *  pra nossa/minha família, pros colegas/amigos/turma/galera com
 *  dia é mesa mesmo sem ir/levar. Slot estreito de propósito (sem
 *  diminutivo genérico): "vaga pra cozinha domingo" e vaga-de-
 *  cargo continuam vaga; emprego/trabalhar explícito salva. */
const GRUPO_RESERVA_DIRETO =
  "(?:nos\\s+(?:todos|todas)|(?:todos|todas)\\s+nos|gente\\s+toda|todo\\s+mundo|(?:familia|turma|galera)\\s+(?:toda|inteira)|(?:(?:minha|nossa|a|o|meu|nosso)\\s+)?(?:familia|turma|galera|pessoal(?:\\s+(?:do|da|de)\\s+[a-z]+)?|povo(?:\\s+(?:do|da|de)\\s+[a-z]+)?)|(?:(?:meus|minhas|os|as|nossos|nossas)\\s+)?(?:colegas|amigos|amigas|primos|primas|sobrinhos|sobrinhas|cunhados|cunhadas|vizinhos|vizinhas|tios|tias|pais|filhos|filhas|irmaos|irmas|netos|netas|parentes|familiares|criancas|meninos|meninas|compadres|comadres|padrinhos|madrinhas|afilhados|afilhadas|sogros|sogras|genros|noras|avos)|(?:minha|meu|nossa|nosso)\\s+(?:mae|pai|irmao|irma|filho|filha|esposa|marido|mulher|namorada|namorado|sogra|sogro|avo))";
const SINAL_RESERVA_PESSOAS = new RegExp(
  // "vaga pra duas/10 pessoas/convidados/amigos" e, por construção
  // (reauditoria 5 item 1), número + substantivo de reserva:
  // lugares/mesas/cadeiras/adultos/crianças = mesa, não emprego
  // ("vaga de garçom pra 30 lugares" continua vaga: vaga-de-cargo vence).
  `\\bvagas?\\b[^.]{0,32}\\b(pra|para)\\s+(${NUMEROS_PESSOAS})\\s+(pessoas?|convidados?|amigos?|lugares?|mesas?|cadeiras?|adultos?|criancas?|familiares|parentes|casais)\\b` +
    // Sem "pra" ou com a contagem depois: "vaga 30 lugares sábado?",
    // "tem vaga pra 8 adultos e 4 crianças" (a 1ª contagem já casa).
    `|\\bvagas?\\b[^.]{0,24}\\b(${NUMEROS_PESSOAS})\\s+(lugares|mesas|cadeiras|adultos|criancas)\\b` +
    // "pra mim/eu/nós e mais 5 amigos/pessoas" (qualquer ordem da vaga).
    `|\\b(pra|para)\\s+(mim|eu|nos)\\s+e\\s+mais\\s+(${NUMEROS_PESSOAS})\\s+(amigos?|pessoas?|convidados?|gente|familiares)\\b` +
    `|\\b(mim|eu|nos)\\s+e\\s+mais\\s+(${NUMEROS_PESSOAS})\\s+(amigos?|pessoas?|convidados?)\\b[^.]{0,32}\\bvagas?\\b` +
    `|\\bvagas?\\b[^.]{0,32}\\b(pra|para)\\s+(mim|eu|nos)\\s+e\\s+mais\\s+(${NUMEROS_PESSOAS})\\b` +
    // Menor da reauditoria 6 junto: cônjuge/"nós dois" no meio da
    // contagem — "tem vaga pra mim, minha esposa e mais 3 amigos?",
    // "pra mim, meu marido e mais duas pessoas?", "pra nós dois e
    // mais 4 amigos sábado?" é mesa, não vaga (mesma família do
    // "pra mim e mais N" acima, com o casal entre mim/nós e o mais N).
    `|\\b(pra|para)\\s+(mim|eu)\\s+(e\\s+)?(pra\\s+|para\\s+)?(minha|meu)\\s+(esposa|marido|mulher|esposo|companheira|companheiro|namorada|namorado|noiva|noivo|parceira|parceiro)\\s+e\\s+mais\\s+(${NUMEROS_PESSOAS})(\\s+(amigos?|amigas?|pessoas?|convidados?|convidadas?|gente|familiares))?\\b` +
    `|\\b(pra|para)\\s+(minha|meu)\\s+(esposa|marido|mulher|esposo|companheira|companheiro|namorada|namorado|noiva|noivo|parceira|parceiro)\\s+e\\s+(pra\\s+|para\\s+)?(mim|eu)\\s+e\\s+mais\\s+(${NUMEROS_PESSOAS})(\\s+(amigos?|amigas?|pessoas?|convidados?|gente|familiares))?\\b` +
    `|\\b(pra|para)\\s+nos\\s+(dois|duas)\\s+e\\s+mais\\s+(${NUMEROS_PESSOAS})(\\s+(amigos?|amigas?|pessoas?|convidados?|convidadas?|gente|familiares))?\\b` +
    // Grupo sem número: "vaga pra um grupo de amigos / pra galera /
    // pra turma / pros convidados sábado" = mesa, não emprego.
    "|\\bvagas?\\b[^.]{0,24}\\b(pra|para|pros|pras)\\s+(um\\s+|uma\\s+|o\\s+|a\\s+|os\\s+|as\\s+)?(grupo|galera|turma|convidados)\\b" +
    // Casal com nome: "vaga hoje à noite pra mim e minha esposa / pra
    // mim e meu marido sábado / pra mim e minha namorada sexta".
    "|\\bvagas?\\b[^.]{0,36}\\b(pra|para)\\s+(mim|eu)\\s+e\\s+((pra|para|pro)\\s+)?(minha|meu)\\s+(esposa|marido|mulher|esposo|companheira|companheiro|namorada|namorado|noiva|noivo|parceira|parceiro|familia|filha|filho|mae|pai|irma|irmao)\\b" +
    "|\\bvagas?\\b[^.]{0,36}\\b(pra|para)\\s+(minha|meu)\\s+(esposa|marido|mulher|esposo|companheira|companheiro|namorada|namorado|noiva|noivo|parceira|parceiro)\\s+e\\s+(pra\\s+|para\\s+)?(mim|eu)\\b" +
    // "vaga pra 2 hoje / pra duas à noite" e curto "vaga pra 2?" —
    // sem cargo depois ("vaga pra 2 entregadores" continua vaga).
    `|\\bvagas?\\b[^.]{0,20}\\b(pra|para)\\s+(${NUMEROS_PESSOAS})\\s+(no\\s+|na\\s+|em\\s+)?(${DIAS_RESERVA})\\b` +
    `|\\bvagas?\\b[^.]{0,20}\\b(pra|para)\\s+(${NUMEROS_PESSOAS})$` +
    `|\\bvaga livre\\b[^.]{0,24}\\b(${DIAS_RESERVA})\\b` +
    `|\\bvagas?\\b[^.]{0,20}\\b(pra|para)\\s+(gente|nos)\\b[^.]{0,20}\\b(${DIAS_RESERVA})\\b` +
    "|\\bvagas?\\b[^.]{0,20}\\b(pra|para)\\s+(um\\s+|uma\\s+|dois\\s+|duas\\s+)?(familia|casal|casais)\\b" +
    "|\\bvagas?\\b[^.]{0,24}\\b(pra|para)\\s+encontro\\s+(de|da|do|dos|das)\\s+(familia|turma|amigos|empresa)\\b" +
    // Curto sem preposição: "vaga dia das mães?" (saudação "feliz dia
    // das mães, tem vaga aí?" não casa: a vaga vem depois da data).
    "|\\bvagas?\\b[^.]{0,20}\\bdia\\s+(dos|das)\\s+(namorados|maes|pais|criancas)\\b" +
    // Reserva casal+amigos (reauditoria 7 item 2), por construção:
    // slot de acompanhante/casal/grupo COM DIA = mesa. "Somos um
    // casal, tem vaga sábado à noite?", "somos um casal e mais 3
    // amigos, tem vaga sábado?" (mais N também ancora), "tem vaga
    // pra mim e meus amigos/minhas amigas sábado?" (grupo sem
    // número). "Tem vaga pra mim aí?" sozinho e vaga-de-cargo
    // continuam vaga (vaga-de-cargo vence esta guarda no loop, e
    // "trabalhar/emprego" explícito salva: casal/amigos procurando
    // emprego juntos não são reserva).
    `|\\bsomos\\s+(um\\s+|dois\\s+|2\\s+)?casa(l|is)\\b[^.]{0,64}\\bvagas?\\b[^.]{0,32}\\b(${DIAS_RESERVA})\\b` +
    `|\\bsomos\\s+(um\\s+|dois\\s+|2\\s+)?casa(l|is)\\b[^.]{0,64}\\b(${DIAS_RESERVA})\\b[^.]{0,32}\\bvagas?\\b` +
    `|\\bsomos\\s+(um\\s+|dois\\s+|2\\s+)?casa(l|is)\\s+e\\s+mais\\s+(${NUMEROS_PESSOAS})(\\s+(amigos?|amigas?|pessoas?|convidados?|gente|familiares))?\\b[^.]{0,48}\\bvagas?\\b` +
    `|\\bvagas?\\b[^.]{0,48}\\bsomos\\s+(um\\s+|dois\\s+|2\\s+)?casa(l|is)\\b[^.]{0,32}\\b(${DIAS_RESERVA})\\b` +
    `|\\bvagas?\\b[^.]{0,32}\\b(${DIAS_RESERVA})\\b[^.]{0,48}\\bsomos\\s+(um\\s+|dois\\s+|2\\s+)?casa(l|is)\\b` +
    `|\\bvagas?\\b[^.]{0,36}\\b(pra|para)\\s+(mim|eu)\\s+e\\s+(pra\\s+|para\\s+)?(meus|minhas|os|as|meu|minha|o|a)?\\s*(${NUMEROS_PESSOAS}\\s+)?(amigos|amigas|amigo|amiga|galera|turma)\\b[^.]{0,32}\\b(${DIAS_RESERVA})\\b` +
    `|\\bvagas?\\b[^.]{0,24}\\b(${DIAS_RESERVA})\\b[^.]{0,36}\\b(pra|para)\\s+(mim|eu)\\s+e\\s+(pra\\s+|para\\s+)?(meus|minhas|os|as|meu|minha|o|a)?\\s*(${NUMEROS_PESSOAS}\\s+)?(amigos|amigas|amigo|amiga|galera|turma)\\b` +
    `|\\b(pra|para)\\s+(mim|eu)\\s+e\\s+(meus|minhas|os|as|meu|minha|o|a)?\\s*(${NUMEROS_PESSOAS}\\s+)?(amigos|amigas|amigo|amiga|galera|turma)\\b[^.]{0,48}\\bvagas?\\b[^.]{0,24}\\b(${DIAS_RESERVA})\\b` +
    `|\\b(eu|mim)\\s+e\\s+(meus|minhas|os|as)\\s+(${NUMEROS_PESSOAS}\\s+)?(amigos|amigas)\\b[^.]{0,48}\\bvagas?\\b[^.]{0,24}\\b(${DIAS_RESERVA})\\b` +
    // Mesmo slot de cônjuge com a vaga depois: "pra mim e minha
    // mulher/companheira, tem vaga sexta?" / "pra minha mulher e
    // mim, tem vaga sábado?".
    "|\\b(pra|para)\\s+(mim|eu)\\s+e\\s+(pra\\s+|para\\s+)?(minha|meu)\\s+(esposa|marido|mulher|esposo|companheira|companheiro|namorada|namorado|noiva|noivo|parceira|parceiro)\\b[^.]{0,40}\\bvagas?\\b" +
    "|\\b(pra|para)\\s+(minha|meu)\\s+(esposa|marido|mulher|esposo|companheira|companheiro|namorada|namorado|noiva|noivo|parceira|parceiro)\\s+e\\s+(pra\\s+|para\\s+)?(mim|eu)\\b[^.]{0,40}\\bvagas?\\b" +
    // Reserva (reauditoria 8 item 2), por construção: acompanhante/
    // grupo/família/contagem + DIA = mesa, com a vaga antes ou depois.
    // Casal/família procurando emprego ("eu e minha mulher estamos
    // procurando emprego", "vaga pra mim e meus filhos trabalharmos
    // aí") continua vaga: emprego/trabalhar explícito salva no loop,
    // igual "tem vaga pra mim aí?" sozinho e vaga-de-cargo.
    // Casal sem "pra mim": "eu e minha mulher queremos ir sábado, tem
    // vaga?", "minha mulher e eu, tem vaga sábado?", "eu, minha esposa
    // e meus filhos, tem vaga domingo?".
    `|\\b(eu\\s+e\\s+(minha|meu)\\s+(esposa|marido|mulher|esposo|companheira|companheiro|namorada|namorado|noiva|noivo|parceira|parceiro)|(minha|meu)\\s+(esposa|marido|mulher|esposo|companheira|companheiro|namorada|namorado|noiva|noivo|parceira|parceiro)\\s+e\\s+eu|eu\\s+(minha|meu)\\s+(esposa|marido|mulher|esposo|companheira|companheiro|namorada|namorado)\\s+e\\s+(meus|minhas)\\s+(pais|filhos|filhas|irmaos|irmas|sobrinhos|sobrinhas|amigos|amigas))\\b[^.]{0,72}\\b(vagas?\\b[^.]{0,32}\\b(${DIAS_RESERVA})|(${DIAS_RESERVA})\\b[^.]{0,40}\\bvagas?)\\b` +
    // "Queremos ir sábado, tem vaga?" — grupo querendo ir no dia.
    `|\\b(queremos|queriamos)\\s+ir\\b[^.]{0,48}\\b(${DIAS_RESERVA})\\b[^.]{0,48}\\bvagas?\\b` +
    `|\\bvagas?\\b[^.]{0,48}\\b(queremos|queriamos)\\s+ir\\b[^.]{0,32}\\b(${DIAS_RESERVA})\\b` +
    // Família no plural / ela / ele com dia: "pra mim e meus pais/
    // filhos/irmãos/sobrinhos/minhas filhas sábado, tem vaga?", "tem
    // vaga pra mim, minha mulher e as crianças sábado?", "tem vaga
    // pros meus pais sábado?", "tem vaga pra mim e pra ela sábado?".
    `|\\bvagas?\\b[^.]{0,56}\\b(pra|para)\\s+mim\\s*,?\\s*(e\\s+)?(pra\\s+|para\\s+)?((meus|minhas)\\s+(pais|filhos|filhas|irmaos|irmas|sobrinhos|sobrinhas|amigos|amigas|primos|primas|tios|tias|netos|netas|compadres|comadres|padrinhos|madrinhas|afilhados|afilhadas|sogros|sogras|genros|noras|avos)|minha familia|as criancas|os meninos|as meninas|ela|ele|(minha|meu)\\s+(esposa|marido|mulher|esposo|companheira|companheiro)\\s+e\\s+(as criancas|os meninos|as meninas|(meus|minhas)\\s+(filhos|filhas|pais)))\\b[^.]{0,32}\\b(${DIAS_RESERVA})\\b` +
    `|\\bvagas?\\b[^.]{0,32}\\b(${DIAS_RESERVA})\\b[^.]{0,56}\\b(pra|para)\\s+mim\\s+e\\s+(pra\\s+|para\\s+)?((meus|minhas)\\s+(pais|filhos|filhas|irmaos|irmas|sobrinhos|sobrinhas|amigos|amigas|primos|primas|tios|tias|netos|netas|compadres|comadres|padrinhos|madrinhas|afilhados|afilhadas|sogros|sogras|genros|noras|avos)|minha familia|as criancas|ela|ele)\\b` +
    `|\\b(pra|para)\\s+mim\\s+e\\s+(pra\\s+|para\\s+)?((meus|minhas)\\s+(pais|filhos|filhas|irmaos|irmas|sobrinhos|sobrinhas|amigos|amigas|primos|primas|tios|tias|netos|netas|compadres|comadres|padrinhos|madrinhas|afilhados|afilhadas|sogros|sogras|genros|noras|avos)|minha familia|as criancas|ela|ele)\\b[^.]{0,56}\\b((${DIAS_RESERVA})\\b[^.]{0,40}\\bvagas?|vagas?\\b[^.]{0,32}\\b(${DIAS_RESERVA}))\\b` +
    `|\\bvagas?\\b[^.]{0,48}\\b(pra|para|pros|pras)\\s+((meus|minhas)\\s+(pais|filhos|filhas|irmaos|irmas|sobrinhos|sobrinhas|amigos|amigas|primos|primas|tios|tias|netos|netas|compadres|comadres|padrinhos|madrinhas|afilhados|afilhadas|sogros|sogras|genros|noras|avos)|minha familia|as criancas)\\b[^.]{0,32}\\b(${DIAS_RESERVA})\\b` +
    `|\\bvagas?\\b[^.]{0,32}\\b(${DIAS_RESERVA})\\b[^.]{0,48}\\b(pra|para|pros|pras)\\s+((meus|minhas)\\s+(pais|filhos|filhas|irmaos|irmas|sobrinhos|sobrinhas|amigos|amigas|primos|primas|tios|tias|netos|netas|compadres|comadres|padrinhos|madrinhas|afilhados|afilhadas|sogros|sogras|genros|noras|avos)|minha familia|as criancas)\\b` +
    `|\\b(pra|para|pros|pras)\\s+((meus|minhas)\\s+(pais|filhos|filhas|irmaos|irmas|sobrinhos|sobrinhas|amigos|amigas|primos|primas|tios|tias|netos|netas|compadres|comadres|padrinhos|madrinhas|afilhados|afilhadas|sogros|sogras|genros|noras|avos)|minha familia|as criancas)\\b[^.]{0,56}\\b((${DIAS_RESERVA})\\b[^.]{0,40}\\bvagas?|vagas?\\b[^.]{0,32}\\b(${DIAS_RESERVA}))\\b` +
    // Grupo/família/contagem declarada + dia: "somos uma família de
    // 5/quatro, tem vaga sábado?", "somos 3 casais/5 pessoas/quatro/
    // seis, tem vaga sábado/hoje?", "somos em 5, tem vaga hoje à
    // noite?", "estamos em 6/quatro, tem vaga pra hoje/sexta?",
    // "somos um grupo (de amigos), tem vaga sábado?".
    `|\\b(somos\\s+(uma\\s+familia(\\s+de\\s+(${NUMEROS_PESSOAS}))?|um\\s+grupo(\\s+de\\s+((${NUMEROS_PESSOAS})\\s+)?(amigos|amigas|pessoas|familia|convidados))?|uma\\s+(turma|galera)|em\\s+(${NUMEROS_PESSOAS})|(${NUMEROS_PESSOAS})\\s+(pessoas|casais|amigos|amigas|adultos|criancas|convidados)|(${NUMEROS_PESSOAS}))|estamos\\s+em\\s+(${NUMEROS_PESSOAS}))\\b[^.]{0,72}\\b(vagas?\\b[^.]{0,32}\\b(${DIAS_RESERVA})|(${DIAS_RESERVA})\\b[^.]{0,48}\\bvagas?)\\b` +
    `|\\bvagas?\\b[^.]{0,56}\\b(somos\\s+(uma\\s+familia(\\s+de\\s+(${NUMEROS_PESSOAS}))?|um\\s+grupo(\\s+de\\s+((${NUMEROS_PESSOAS})\\s+)?(amigos|amigas|pessoas|familia|convidados))?|uma\\s+(turma|galera)|em\\s+(${NUMEROS_PESSOAS})|(${NUMEROS_PESSOAS})\\s+(pessoas|casais|amigos|amigas|adultos|criancas|convidados)|(${NUMEROS_PESSOAS}))|estamos\\s+em\\s+(${NUMEROS_PESSOAS}))\\b[^.]{0,32}\\b(${DIAS_RESERVA})\\b` +
    `|\\bvagas?\\b[^.]{0,32}\\b(${DIAS_RESERVA})\\b[^.]{0,56}\\b(somos\\s+(uma\\s+familia(\\s+de\\s+(${NUMEROS_PESSOAS}))?|um\\s+grupo(\\s+de\\s+((${NUMEROS_PESSOAS})\\s+)?(amigos|amigas|pessoas|familia|convidados))?|uma\\s+(turma|galera)|em\\s+(${NUMEROS_PESSOAS})|(${NUMEROS_PESSOAS})\\s+(pessoas|casais|amigos|amigas|adultos|criancas|convidados)|(${NUMEROS_PESSOAS}))|estamos\\s+em\\s+(${NUMEROS_PESSOAS}))\\b` +
    // Contagem antes da vaga + dia: "grupo de 10 pessoas/8 amigos
    // sábado, tem vaga?", "pra 8/6 pessoas sábado, tem vaga?".
    `|\\b(grupo\\s+de\\s+((${NUMEROS_PESSOAS})\\s+)?(pessoas|amigos|amigas|convidados|adultos|criancas|familia)|(pra|para)\\s+(${NUMEROS_PESSOAS})\\s+(pessoas|amigos|amigas|convidados|adultos|criancas|lugares|mesas|cadeiras))\\b[^.]{0,56}\\b((${DIAS_RESERVA})\\b[^.]{0,48}\\bvagas?|vagas?\\b[^.]{0,32}\\b(${DIAS_RESERVA}))\\b` +
    // "Pra todo mundo sábado / pra ela sábado" e final do campeonato:
    // "tem vaga pra todo mundo sábado?", "tem vaga pra final do
    // campeonato/de sábado?" (vaga-de-cargo pra final continua vaga:
    // vaga-de-cargo vence esta guarda no loop).
    `|\\bvagas?\\b[^.]{0,48}\\b(pra|para)\\s+(todo mundo|ela|ele)\\b[^.]{0,32}\\b(${DIAS_RESERVA})\\b` +
    `|\\bvagas?\\b[^.]{0,32}\\b(${DIAS_RESERVA})\\b[^.]{0,48}\\b(pra|para)\\s+(todo mundo|ela|ele)\\b` +
    `|\\b(pra|para)\\s+(todo mundo|ela|ele)\\b[^.]{0,48}\\b((${DIAS_RESERVA})\\b[^.]{0,40}\\bvagas?|vagas?\\b[^.]{0,32}\\b(${DIAS_RESERVA}))\\b` +
    "|\\b(pra|pro|para)\\s+(a\\s+)?final\\s+(do campeonato|de sabado|do jogo|da copa|do brasileirao|do torneio)\\b" +
    `|\\b(pra|pro|para)\\s+(a\\s+)?final\\s+(${DIAS_RESERVA})\\b` +
    // Reserva (reauditoria 9 item 2), por construção: grupo contado
    // ou ida em grupo + DIA = mesa, vaga antes ou depois. A nona
    // correção fechou "somos/estamos em N"; agora o mesmo slot com
    // verbo de ida/futuro: "vamos em 4/quatro/6/seis sábado, tem
    // vaga?", "seremos 8/6 pessoas/seis sábado, tem vaga?",
    // "iremos 6 pessoas/em 5 sábado, tem vaga?", "vamos ser
    // 8/oito pessoas sábado, tem vaga?", "estaremos em 6 sábado".
    // Grupo procurando emprego ("vamos em 4 procurar emprego
    // sábado, tem vaga?") e vaga-de-cargo continuam vaga:
    // emprego/trabalhar explícito e vaga-de-cargo vencem no loop.
    `|\\b(a gente vai|a gente quer ir|nos vamos|nos iremos|vamos ser|vamos estar|iremos ser|vamos|iremos|seremos|estaremos|serao|estarao)\\s+(em\\s+)?(${NUMEROS_PESSOAS})(\\s+(pessoas|amigos|amigas|adultos|criancas|convidados|convidadas|familiares|casais))?\\b[^.]{0,72}\\b((${DIAS_RESERVA})\\b[^.]{0,48}\\bvagas?|vagas?\\b[^.]{0,32}\\b(${DIAS_RESERVA}))\\b` +
    `|\\bvagas?\\b[^.]{0,56}\\b(a gente vai|a gente quer ir|nos vamos|nos iremos|vamos ser|vamos estar|iremos ser|vamos|iremos|seremos|estaremos|serao|estarao)\\s+(em\\s+)?(${NUMEROS_PESSOAS})(\\s+(pessoas|amigos|amigas|adultos|criancas|convidados|convidadas|familiares|casais))?\\b[^.]{0,32}\\b(${DIAS_RESERVA})\\b` +
    `|\\bvagas?\\b[^.]{0,32}\\b(${DIAS_RESERVA})\\b[^.]{0,56}\\b(a gente vai|a gente quer ir|nos vamos|nos iremos|vamos ser|vamos estar|iremos ser|vamos|iremos|seremos|estaremos|serao|estarao)\\s+(em\\s+)?(${NUMEROS_PESSOAS})(\\s+(pessoas|amigos|amigas|adultos|criancas|convidados|convidadas|familiares|casais))?\\b` +
    `|\\b(${DIAS_RESERVA})\\b[^.]{0,48}\\b(a gente vai|a gente quer ir|nos vamos|nos iremos|vamos ser|vamos estar|iremos ser|vamos|iremos|seremos|estaremos|serao|estarao)\\s+(em\\s+)?(${NUMEROS_PESSOAS})(\\s+(pessoas|amigos|amigas|adultos|criancas|convidados|convidadas|familiares|casais))?\\b[^.]{0,48}\\bvagas?\\b` +
    // Ida em grupo + dia, sem número: "a gente quer ir/vai
    // sábado/sexta, tem vaga?", "nós vamos sábado, tem vaga?",
    // "vamos ir sábado, tem vaga?", "iremos sábado, tem vaga?".
    // "A gente vai trabalhar sábado, tem vaga?" não casa (trabalhar
    // quebra a ida) e emprego explícito salvaria de qualquer jeito.
    `|\\b(a gente|nos)\\s+(quer|queremos|queria|queriamos|vai|vamos|iremos)\\s+(ir\\s+|ai\\s+)?(no\\s+|na\\s+|em\\s+)?(${DIAS_RESERVA})\\b[^.]{0,56}\\bvagas?\\b` +
    `|\\bvagas?\\b[^.]{0,48}\\b(a gente|nos)\\s+(quer|queremos|queria|queriamos|vai|vamos|iremos)\\s+(ir\\s+|ai\\s+)?(no\\s+|na\\s+|em\\s+)?(${DIAS_RESERVA})\\b` +
    `|\\b(vamos|iremos)\\s+(ir\\s+|ai\\s+)?(no\\s+|na\\s+|em\\s+)?(${DIAS_RESERVA})\\b[^.]{0,56}\\bvagas?\\b` +
    `|\\bvagas?\\b[^.]{0,48}\\b(vamos|iremos)\\s+(ir\\s+|ai\\s+)?(no\\s+|na\\s+|em\\s+)?(${DIAS_RESERVA})\\b` +
    // "Tem vaga pro pessoal do trabalho/da empresa/de casa
    // sábado/domingo?" — pessoal de um grupo + dia (ou qualificador
    // de grupo mesmo sem dia, igual "vaga pra galera/turma").
    // "Vaga pro pessoal trabalhar aí?" continua vaga: trabalhar
    // explícito vence no loop.
    `|\\bvagas?\\b[^.]{0,48}\\b(pra|para|pro)\\s+(o\\s+|a\\s+)?(pessoal|povo)\\s+(do trabalho|da empresa|de casa|da familia|da escola|da faculdade|da igreja|do bairro|do condominio|da rua|do escritorio)\\b(\\s+(${DIAS_RESERVA}))?` +
    `|\\bvagas?\\b[^.]{0,48}\\b(pra|para|pro)\\s+(o\\s+|a\\s+)?(pessoal|povo)\\b[^.]{0,32}\\b(${DIAS_RESERVA})\\b` +
    `|\\b(pra|para|pro)\\s+(o\\s+|a\\s+)?(pessoal|povo)\\s+(do trabalho|da empresa|de casa|da familia|da escola|da faculdade|da igreja|do bairro|do condominio|da rua|do escritorio)\\b[^.]{0,56}\\b((${DIAS_RESERVA})\\b[^.]{0,40}\\bvagas?|vagas?\\b[^.]{0,32}\\b(${DIAS_RESERVA}))\\b` +
    `|\\bvagas?\\b[^.]{0,32}\\b(${DIAS_RESERVA})\\b[^.]{0,48}\\b(pra|para|pro)\\s+(o\\s+|a\\s+)?(pessoal|povo)\\b` +
    // "Tem vaga pra mim e pro meu irmão/pai/filho sexta/sábado?"
    // (com "pro"; sem "pro" já barrava no slot de casal com nome).
    // Parente expandido com dia e vaga antes ou depois; grupo
    // procurando emprego ("pra mim e pro meu irmão trabalharmos
    // aí") continua vaga pelo emprego explícito no loop.
    `|\\bvagas?\\b[^.]{0,48}\\b(pra|para)\\s+(mim|eu)\\s+e\\s+((pra|para|pro)\\s+)?(meu|minha)\\s+(irmao|irma|pai|mae|filho|filha|primo|prima|tio|tia|avo|sobrinho|sobrinha|cunhado|cunhada|sogro|sogra|neto|neta|amigo|amiga|compadre|comadre|padrinho|madrinha|afilhado|afilhada|genro|nora)\\b[^.]{0,32}\\b(${DIAS_RESERVA})\\b` +
    `|\\b(pra|para)\\s+(mim|eu)\\s+e\\s+((pra|para|pro)\\s+)?(meu|minha)\\s+(irmao|irma|pai|mae|filho|filha|primo|prima|tio|tia|avo|sobrinho|sobrinha|cunhado|cunhada|sogro|sogra|neto|neta|amigo|amiga|compadre|comadre|padrinho|madrinha|afilhado|afilhada|genro|nora)\\b[^.]{0,56}\\b((${DIAS_RESERVA})\\b[^.]{0,40}\\bvagas?|vagas?\\b[^.]{0,32}\\b(${DIAS_RESERVA}))\\b` +
    `|\\bvagas?\\b[^.]{0,32}\\b(${DIAS_RESERVA})\\b[^.]{0,48}\\b(pra|para)\\s+(mim|eu)\\s+e\\s+((pra|para|pro)\\s+)?(meu|minha)\\s+(irmao|irma|pai|mae|filho|filha|primo|prima|tio|tia|avo|sobrinho|sobrinha|cunhado|cunhada|sogro|sogra|neto|neta|amigo|amiga|compadre|comadre|padrinho|madrinha|afilhado|afilhada|genro|nora)\\b` +
    `|\\b(pra|para|pro)\\s+(meu|minha)\\s+(irmao|irma|pai|mae|filho|filha|primo|prima|tio|tia|avo|sobrinho|sobrinha|cunhado|cunhada|sogro|sogra|neto|neta|amigo|amiga|compadre|comadre|padrinho|madrinha|afilhado|afilhada|genro|nora)\\s+e\\s+(pra\\s+|para\\s+)?(mim|eu)\\b[^.]{0,56}\\b((${DIAS_RESERVA})\\b[^.]{0,40}\\bvagas?|vagas?\\b[^.]{0,32}\\b(${DIAS_RESERVA}))\\b` +
    // Eu + parente/amigo indo no dia: "eu e meu irmão vamos
    // sábado, tem vaga?" (casal já cobria esposa/marido).
    `|\\beu\\s+e\\s+(meu|minha)\\s+(irmao|irma|pai|mae|filho|filha|primo|prima|tio|tia|amigo|amiga)\\b[^.]{0,72}\\b((${DIAS_RESERVA})\\b[^.]{0,48}\\bvagas?|vagas?\\b[^.]{0,32}\\b(${DIAS_RESERVA}))\\b` +
    // Reserva (reauditoria 10 item 2), por construção: verbo de
    // ida/estar/chegar/passar/pretender em grupo + DIA ou contagem
    // = mesa, vaga antes ou depois, dia/contagem em qualquer ordem
    // ("estaremos lá em 6 sábado", "chegaremos sábado em 6",
    // "vamos chegar em 5 sexta", "a gente vai estar/chegar aí
    // sábado", "a gente estará aí sábado", "pretendemos ir sábado
    // em 4", "vamos passar/passaremos aí sábado em 4", "iremos
    // estar em 5 sábado"). Segmento temperado: contratando/
    // entrevista/currículo/emprego/trabalhar no meio quebram a
    // reserva, e emprego/trabalhar explícito e vaga-de-cargo
    // vencem esta guarda no loop (grupo procurando emprego e
    // "tem vaga pra mim aí?" sozinho continuam vaga).
    `|\\b(${IDA_GRUPO_RESERVA})\\b${SEG_RESERVA}{0,56}\\b(${DIAS_RESERVA})\\b${SEG_RESERVA}{0,56}\\bvagas?\\b` +
    `|\\bvagas?\\b${SEG_RESERVA}{0,48}\\b(${IDA_GRUPO_RESERVA})\\b${SEG_RESERVA}{0,56}\\b(${DIAS_RESERVA})\\b` +
    `|\\b(${DIAS_RESERVA})\\b${SEG_RESERVA}{0,48}\\b(${IDA_GRUPO_RESERVA})\\b${SEG_RESERVA}{0,56}\\bvagas?\\b` +
    `|\\b(${IDA_GRUPO_RESERVA})\\b${SEG_RESERVA}{0,40}\\bem\\s+(${NUMEROS_PESSOAS})(\\s+(pessoas|amigos|amigas|adultos|criancas|convidados|familiares|casais))?\\b${SEG_RESERVA}{0,56}\\bvagas?\\b` +
    `|\\bvagas?\\b${SEG_RESERVA}{0,48}\\b(${IDA_GRUPO_RESERVA})\\b${SEG_RESERVA}{0,40}\\bem\\s+(${NUMEROS_PESSOAS})(\\s+(pessoas|amigos|amigas|adultos|criancas|convidados|familiares|casais))?\\b` +
    // Dia antes da vaga e da ida: "tem vaga sábado? vamos aparecer
    // aí" / "sábado, tem vaga? vamos comparecer em 6" (entrevista/
    // emprego depois da ida salva, pelo lookahead).
    `|\\bvagas?\\b${SEG_RESERVA}{0,32}\\b(${DIAS_RESERVA})\\b${SEG_RESERVA}{0,48}\\b(${IDA_GRUPO_RESERVA})\\b(?![^.]{0,40}\\b(entrevista|candidatar|curriculo|emprego|trabalhar)\\b)` +
    `|\\b(${DIAS_RESERVA})\\b${SEG_RESERVA}{0,32}\\bvagas?\\b${SEG_RESERVA}{0,48}\\b(${IDA_GRUPO_RESERVA})\\b(?![^.]{0,40}\\b(entrevista|candidatar|curriculo|emprego|trabalhar)\\b)` +
    // Singular com família/grupo: "pretendo ir sábado com minha
    // família, tem vaga?" (pretendo sozinho no dia não barra:
    // pode ser candidato indo deixar currículo).
    `|\\bpretendo\\s+(ir|chegar|passar|estar|aparecer|comparecer|encostar|dar um pulo|dar uma passada|dar uma chegada|colar|brotar|descer)\\b${SEG_RESERVA}{0,72}\\b(minha familia|a familia|com minha|com meu|em\\s+(${NUMEROS_PESSOAS}))\\b${SEG_RESERVA}{0,72}\\bvagas?\\b` +
    `|\\bvagas?\\b${SEG_RESERVA}{0,48}\\bpretendo\\s+(ir|chegar|passar|estar|aparecer|comparecer|encostar|dar um pulo|dar uma passada|dar uma chegada|colar|brotar|descer)\\b${SEG_RESERVA}{0,72}\\b(minha familia|a familia|com minha|com meu|em\\s+(${NUMEROS_PESSOAS}))\\b` +
    // "Pra nós/gente + contagem por extenso" (reauditoria 11 item 1):
    // "tem vaga sábado pra nós seis/quatro?", "tem vaga domingo pra
    // nós cinco?", "pra nós quatro sexta, tem vaga?" — contagem de
    // grupo com dia em qualquer ordem é mesa ("pra nós 6 sábado" já
    // barrava). Sem dia, só contagem de 3+ fecha ("tem vaga pra nós
    // seis?"); "tem vaga pra nós dois trabalharmos aí?" continua
    // vaga pelo emprego explícito no loop.
    `|\\bvagas?\\b[^.]{0,32}\\b(${DIAS_RESERVA})\\b[^.]{0,32}\\b(pra|para)\\s+(nos|gente)\\s+(${NUMEROS_PESSOAS})(\\s+(pessoas|amigos|amigas|adultos|criancas|convidados|familiares))?\\b` +
    `|\\bvagas?\\b[^.]{0,32}\\b(pra|para)\\s+(nos|gente)\\s+(${NUMEROS_PESSOAS})(\\s+(pessoas|amigos|amigas|adultos|criancas|convidados|familiares))?\\b[^.]{0,32}\\b(${DIAS_RESERVA})\\b` +
    `|\\b(pra|para)\\s+(nos|gente)\\s+(${NUMEROS_PESSOAS})(\\s+(pessoas|amigos|amigas|adultos|criancas|convidados|familiares))?\\b[^.]{0,48}\\b((${DIAS_RESERVA})\\b[^.]{0,40}\\bvagas?|vagas?\\b[^.]{0,32}\\b(${DIAS_RESERVA}))\\b` +
    `|\\b(${DIAS_RESERVA})\\b[^.]{0,32}\\b(pra|para)\\s+(nos|gente)\\s+(${NUMEROS_PESSOAS})(\\s+(pessoas|amigos|amigas|adultos|criancas|convidados|familiares))?\\b[^.]{0,48}\\bvagas?\\b` +
    `|\\bvagas?\\b[^.]{0,32}\\b(pra|para)\\s+(nos|gente)\\s+(tres|quatro|cinco|seis|sete|oito|nove|dez|onze|doze|treze|quatorze|catorze|quinze|dezesseis|dezessete|dezoito|dezenove|vinte|trinta|[3-9]|\\d{2,})(\\s+(pessoas|amigos|amigas|adultos|criancas|convidados|familiares))?$` +
    // Dúzia/meia dúzia de gente + dia (reauditoria 13 item 3):
    // "tem vaga pra meia dúzia de pessoas sábado?" — a contagem por
    // dúzia sem "de" já entra pelos slots de número acima.
    `|\\bvagas?\\b[^.]{0,40}\\b(pra|para)\\s+(meia duzia|uma duzia|duzia)\\s+de\\s+(pessoas|amigos|amigas|convidados|convidadas|adultos|criancas|familiares|gente)\\b[^.]{0,24}\\b(${DIAS_RESERVA})\\b` +
    `|\\bvagas?\\b[^.]{0,32}\\b(${DIAS_RESERVA})\\b[^.]{0,40}\\b(pra|para)\\s+(meia duzia|uma duzia|duzia)\\b` +
    // Contagem com uns/umas (reauditoria 14 item 3), mesmo slot de
    // contagem de grupo: "tem vaga pra umas dez/oito pessoas sábado?",
    // "somos/vamos uns oito/seis sábado, tem vaga?", "a gente vai uns
    // cinco sábado" — grupo contado + dia = mesa, vaga antes/depois.
    `|\\bvagas?\\b[^.]{0,32}\\b(pra|para)\\s+(uns|umas)\\s+(${NUMEROS_PESSOAS})(\\s+(pessoas|amigos|amigas|adultos|criancas|convidados|familiares))?\\b[^.]{0,24}\\b(${DIAS_RESERVA})\\b` +
    `|\\bvagas?\\b[^.]{0,32}\\b(${DIAS_RESERVA})\\b[^.]{0,32}\\b(pra|para)\\s+(uns|umas)\\s+(${NUMEROS_PESSOAS})(\\s+(pessoas|amigos|amigas|adultos|criancas|convidados|familiares))?\\b` +
    `|\\b(somos|vamos|iremos|estamos|seremos|a gente vai|a gente e)\\s+(uns|umas)\\s+(${NUMEROS_PESSOAS})(\\s+(pessoas|amigos|amigas|adultos|criancas|convidados|familiares))?\\b[^.]{0,56}\\b((${DIAS_RESERVA})\\b[^.]{0,48}\\bvagas?|vagas?\\b[^.]{0,32}\\b(${DIAS_RESERVA}))\\b` +
    `|\\bvagas?\\b[^.]{0,48}\\b(somos|vamos|iremos|estamos|seremos|a gente vai)\\s+(uns|umas)\\s+(${NUMEROS_PESSOAS})(\\s+(pessoas|amigos|amigas|adultos|criancas|convidados|familiares))?\\b[^.]{0,32}\\b(${DIAS_RESERVA})\\b` +
    // Ida/levar/chegar com grupo qualquer + dia ou contagem
    // (reauditoria 16 item 3), por construção pelo slot acima:
    // "vou com meus primos sábado em 6", "a gente vai com os
    // vizinhos/colegas sexta", "vou com o pessoal do trabalho
    // sexta em 9", "levaremos os primos/tios domingo em 6",
    // "chego/chegarei com minha família/os amigos/a galera domingo
    // em 4", vaga antes ou depois.
    `|\\b(${IDA_COM_GRUPO_RESERVA})\\b${SEG_RESERVA}{0,56}\\b((${DIAS_RESERVA})|em\\s+(${NUMEROS_PESSOAS}))\\b${SEG_RESERVA}{0,56}\\bvagas?\\b` +
    `|\\b(${IDA_COM_GRUPO_RESERVA})\\b${SEG_RESERVA}{0,56}\\bvagas?\\b${SEG_RESERVA}{0,32}\\b(${DIAS_RESERVA})\\b` +
    `|\\bvagas?\\b${SEG_RESERVA}{0,48}\\b(${IDA_COM_GRUPO_RESERVA})\\b${SEG_RESERVA}{0,56}\\b((${DIAS_RESERVA})|em\\s+(${NUMEROS_PESSOAS}))\\b` +
    `|\\bvagas?\\b${SEG_RESERVA}{0,32}\\b(${DIAS_RESERVA})\\b${SEG_RESERVA}{0,48}\\b(${IDA_COM_GRUPO_RESERVA})\\b(?![^.]{0,40}\\b(entrevista|candidatar|curriculo|emprego|trabalhar)\\b)` +
    `|\\b(${DIAS_RESERVA})\\b${SEG_RESERVA}{0,48}\\b(${IDA_COM_GRUPO_RESERVA})\\b${SEG_RESERVA}{0,56}\\bvagas?\\b` +
    `|\\b(${IDA_ORDEM_RESERVA})\\b${SEG_RESERVA}{0,40}\\b((${DIAS_RESERVA})|em\\s+(${NUMEROS_PESSOAS}))\\b${SEG_RESERVA}{0,40}\\bcom\\s+${GRUPO_RESERVA}\\b${SEG_RESERVA}{0,56}\\bvagas?\\b` +
    `|\\bvagas?\\b${SEG_RESERVA}{0,48}\\b(${IDA_ORDEM_RESERVA})\\b${SEG_RESERVA}{0,40}\\b((${DIAS_RESERVA})|em\\s+(${NUMEROS_PESSOAS}))\\b${SEG_RESERVA}{0,40}\\bcom\\s+${GRUPO_RESERVA}\\b` +
    // Diminutivo plural com pra mim/meus + dia (reauditoria 18
    // item 3), mesmo slot de pra mim e meus pais/filhos + dia:
    // "tem vaga pra mim e meus netinhos sábado?", "pra meus
    // amiguinhos sábado, tem vaga?" é mesa; grupo procurando
    // emprego continua vaga pelo emprego explícito no loop.
    `|\\bvagas?\\b[^.]{0,48}\\b(pra|para)\\s+mim\\s+e\\s+(pra\\s+|para\\s+)?(meus|minhas|os|as)\\s+[a-z]+(inhos|inhas)\\b[^.]{0,32}\\b(${DIAS_RESERVA})\\b` +
    `|\\b(pra|para)\\s+mim\\s+e\\s+(pra\\s+|para\\s+)?(meus|minhas|os|as)\\s+[a-z]+(inhos|inhas)\\b[^.]{0,56}\\b((${DIAS_RESERVA})\\b[^.]{0,40}\\bvagas?|vagas?\\b[^.]{0,32}\\b(${DIAS_RESERVA}))\\b` +
    `|\\bvagas?\\b[^.]{0,48}\\b(pra|para|pros|pras)\\s+(meus|minhas|os|as)\\s+[a-z]+(inhos|inhas)\\b[^.]{0,32}\\b(${DIAS_RESERVA})\\b` +
    `|\\b(pra|para|pros|pras)\\s+(meus|minhas|os|as)\\s+[a-z]+(inhos|inhas)\\b[^.]{0,56}\\b((${DIAS_RESERVA})\\b[^.]{0,40}\\bvagas?|vagas?\\b[^.]{0,32}\\b(${DIAS_RESERVA}))\\b` +
    // Dia ANTES de pra mim e meus + grupo qualquer/diminutivo
    // (reauditoria 19 item 3), mesmo slot: "tem vaga domingo pra
    // mim e meus sobrinhinhos/netinhos/filhinhos/colegas?", "sábado
    // tem vaga pra mim e meus amiguinhos/primos?" — dia em qualquer
    // posição (antes da vaga, entre vaga e grupo, depois do grupo)
    // e grupo plural/diminutivo qualquer ou parente singular.
    // Grupo procurando emprego/currículo continua vaga pelo
    // emprego explícito no loop; vaga-de-cargo vence.
    `|\\bvagas?\\b[^.]{0,32}\\b(${DIAS_RESERVA})\\b[^.]{0,48}\\b(pra|para)\\s+mim\\s+e\\s+(pra\\s+|para\\s+|pros\\s+|pras\\s+)?((meus|minhas|os|as)\\s+([a-z]+(inhos|inhas)|pais|filhos|filhas|irmaos|irmas|sobrinhos|sobrinhas|amigos|amigas|primos|primas|tios|tias|netos|netas|compadres|comadres|padrinhos|madrinhas|afilhados|afilhadas|sogros|sogras|genros|noras|avos|colegas|vizinhos|vizinhas|cunhados|cunhadas|parentes|familiares|criancas|meninos|meninas|galera|turma)|(meu|minha)\\s+([a-z]+(inho|inha)|irmao|irma|pai|mae|filho|filha|primo|prima|tio|tia|avo|sobrinho|sobrinha|cunhado|cunhada|sogro|sogra|neto|neta|amigo|amiga|compadre|comadre|padrinho|madrinha|afilhado|afilhada|genro|nora|esposa|marido|mulher|familia)|minha familia|as criancas|os meninos|as meninas|ela|ele)\\b` +
    `|\\b(${DIAS_RESERVA})\\b[^.]{0,32}\\bvagas?\\b[^.]{0,48}\\b(pra|para)\\s+mim\\s+e\\s+(pra\\s+|para\\s+|pros\\s+|pras\\s+)?((meus|minhas|os|as)\\s+([a-z]+(inhos|inhas)|pais|filhos|filhas|irmaos|irmas|sobrinhos|sobrinhas|amigos|amigas|primos|primas|tios|tias|netos|netas|compadres|comadres|padrinhos|madrinhas|afilhados|afilhadas|sogros|sogras|genros|noras|avos|colegas|vizinhos|vizinhas|cunhados|cunhadas|parentes|familiares|criancas|meninos|meninas|galera|turma)|(meu|minha)\\s+([a-z]+(inho|inha)|irmao|irma|pai|mae|filho|filha|primo|prima|tio|tia|avo|sobrinho|sobrinha|cunhado|cunhada|sogro|sogra|neto|neta|amigo|amiga|compadre|comadre|padrinho|madrinha|afilhado|afilhada|genro|nora|esposa|marido|mulher|familia)|minha familia|as criancas|os meninos|as meninas|ela|ele)\\b` +
    `|\\bvagas?\\b[^.]{0,48}\\b(pra|para)\\s+mim\\s+e\\s+(pra\\s+|para\\s+|pros\\s+|pras\\s+)?((meus|minhas|os|as)\\s+(colegas|vizinhos|vizinhas|cunhados|cunhadas|parentes|familiares|galera|turma)|(meu|minha)\\s+[a-z]+(inho|inha))\\b[^.]{0,32}\\b(${DIAS_RESERVA})\\b` +
    `|\\bvagas?\\b[^.]{0,32}\\b(${DIAS_RESERVA})\\b[^.]{0,48}\\b(pra|para|pros|pras)\\s+(meus|minhas|os|as)\\s+([a-z]+(inhos|inhas)|colegas|vizinhos|vizinhas|cunhados|cunhadas|parentes|familiares)\\b` +
    `|\\b(${DIAS_RESERVA})\\b[^.]{0,32}\\bvagas?\\b[^.]{0,48}\\b(pra|para|pros|pras)\\s+(meus|minhas|os|as)\\s+([a-z]+(inhos|inhas)|colegas|vizinhos|vizinhas|cunhados|cunhadas|parentes|familiares)\\b` +
    // Reserva (reauditoria 20 item 2), mesmo slot pra mim e grupo +
    // dia: pra mim/eu MAIS grupo qualquer e pra eu e grupo qualquer
    // (as meninas/os meninos/meu pessoal/minha família) com dia em
    // qualquer posição, e pra gente + vai/somos eu e grupo (ou grupo
    // e eu) com dia em qualquer posição. Emprego/trabalhar explícito
    // e vaga-de-cargo vencem no loop; entrevista/currículo depois do
    // grupo protege (lookahead).
    `|\\bvagas?\\b${SEG_RESERVA}{0,32}\\b(${DIAS_RESERVA})\\b${SEG_RESERVA}{0,48}\\b(pra|para)\\s+(mim|eu)\\s+(e|mais)\\s+${GRUPO_RESERVA}\\b(?![^.]{0,40}\\b(entrevista|curriculo)\\b)` +
    `|\\b(${DIAS_RESERVA})\\b${SEG_RESERVA}{0,32}\\bvagas?\\b${SEG_RESERVA}{0,48}\\b(pra|para)\\s+(mim|eu)\\s+(e|mais)\\s+${GRUPO_RESERVA}\\b(?![^.]{0,40}\\b(entrevista|curriculo)\\b)` +
    `|\\bvagas?\\b${SEG_RESERVA}{0,48}\\b(pra|para)\\s+(mim|eu)\\s+(e|mais)\\s+${GRUPO_RESERVA}\\b${SEG_RESERVA}{0,32}\\b(${DIAS_RESERVA})\\b(?![^.]{0,40}\\b(entrevista|curriculo)\\b)` +
    `|\\b(pra|para)\\s+(mim|eu)\\s+(e|mais)\\s+${GRUPO_RESERVA}\\b${SEG_RESERVA}{0,56}\\b((${DIAS_RESERVA})\\b${SEG_RESERVA}{0,40}\\bvagas?|vagas?\\b${SEG_RESERVA}{0,32}\\b(${DIAS_RESERVA}))\\b(?![^.]{0,40}\\b(entrevista|curriculo)\\b)` +
    `|\\bvagas?\\b${SEG_RESERVA}{0,32}\\b(${DIAS_RESERVA})\\b${SEG_RESERVA}{0,48}\\b(pra|para)\\s+gente\\b[^.]{0,32}\\b(vai|vamos|somos|seremos|iremos)\\s+(eu\\s+e\\s+${GRUPO_RESERVA}|${GRUPO_RESERVA}\\s+e\\s+eu)\\b(?![^.]{0,40}\\b(entrevista|curriculo)\\b)` +
    `|\\b(${DIAS_RESERVA})\\b${SEG_RESERVA}{0,32}\\bvagas?\\b${SEG_RESERVA}{0,48}\\b(pra|para)\\s+gente\\b[^.]{0,32}\\b(vai|vamos|somos|seremos|iremos)\\s+(eu\\s+e\\s+${GRUPO_RESERVA}|${GRUPO_RESERVA}\\s+e\\s+eu)\\b(?![^.]{0,40}\\b(entrevista|curriculo)\\b)` +
    `|\\bvagas?\\b${SEG_RESERVA}{0,48}\\b(pra|para)\\s+gente\\b[^.]{0,48}\\b(vai|vamos|somos|seremos|iremos)\\s+(eu\\s+e\\s+${GRUPO_RESERVA}|${GRUPO_RESERVA}\\s+e\\s+eu)\\b${SEG_RESERVA}{0,32}\\b(${DIAS_RESERVA})\\b(?![^.]{0,40}\\b(entrevista|curriculo)\\b)` +
    `|\\b(pra|para)\\s+gente\\b[^.]{0,48}\\b(vai|vamos|somos|seremos|iremos)\\s+(eu\\s+e\\s+${GRUPO_RESERVA}|${GRUPO_RESERVA}\\s+e\\s+eu)\\b${SEG_RESERVA}{0,56}\\b((${DIAS_RESERVA})\\b${SEG_RESERVA}{0,40}\\bvagas?|vagas?\\b${SEG_RESERVA}{0,32}\\b(${DIAS_RESERVA}))\\b(?![^.]{0,40}\\b(entrevista|curriculo)\\b)` +
    `|\\b(pra|para)\\s+gente\\b${SEG_RESERVA}{0,32}\\b(${DIAS_RESERVA})\\b[^.]{0,32}\\b(vai|vamos|somos|seremos|iremos)\\s+(eu\\s+e\\s+${GRUPO_RESERVA}|${GRUPO_RESERVA}\\s+e\\s+eu)\\b${SEG_RESERVA}{0,56}\\bvagas?\\b(?![^.]{0,40}\\b(entrevista|curriculo)\\b)` +
    `|\\bvagas?\\b${SEG_RESERVA}{0,48}\\b(pra|para)\\s+gente\\b[^.]{0,32}\\b(vai|vamos|somos|seremos|iremos)\\s+(eu\\s+e\\s+${GRUPO_RESERVA}|${GRUPO_RESERVA}\\s+e\\s+eu)\\b(?![^.]{0,40}\\b(entrevista|curriculo)\\b)` +
    `|\\b(pra|para)\\s+gente\\b[^.]{0,32}\\b(vai|vamos|somos|seremos|iremos)\\s+(eu\\s+e\\s+${GRUPO_RESERVA}|${GRUPO_RESERVA}\\s+e\\s+eu)\\b${SEG_RESERVA}{0,56}\\bvagas?\\b(?![^.]{0,40}\\b(entrevista|curriculo)\\b)` +
    // Reserva (reauditoria 22 item 2), mesmo slot grupo + dia:
    // tem vaga pra eu/mim levar/trazer grupo (minha mãe/esposa/
    // família, os meninos) ou pra eu ir com grupo, dia em qualquer
    // posição (antes da vaga, entre vaga e levar, depois do
    // grupo). Segmento temperado e lookahead protegem entrevista/
    // currículo; emprego/trabalhar explícito e vaga-de-cargo
    // vencem no loop; "tem vaga pra mim" sozinho continua vaga.
    `|\\bvagas?\\b${SEG_RESERVA}{0,48}\\b(pra|para)\\s+(eu\\s+|mim\\s+|gente\\s+|nos\\s+)?(levar|trazer)\\s+${GRUPO_RESERVA}\\b${SEG_RESERVA}{0,40}\\b(${DIAS_RESERVA})\\b(?![^.]{0,40}\\b(entrevista|curriculo)\\b)` +
    `|\\bvagas?\\b${SEG_RESERVA}{0,32}\\b(${DIAS_RESERVA})\\b${SEG_RESERVA}{0,48}\\b(pra|para)\\s+(eu\\s+|mim\\s+|gente\\s+|nos\\s+)?(levar|trazer)\\s+${GRUPO_RESERVA}\\b(?![^.]{0,40}\\b(entrevista|curriculo)\\b)` +
    `|\\b(${DIAS_RESERVA})\\b${SEG_RESERVA}{0,32}\\bvagas?\\b${SEG_RESERVA}{0,48}\\b(pra|para)\\s+(eu\\s+|mim\\s+|gente\\s+|nos\\s+)?(levar|trazer)\\s+${GRUPO_RESERVA}\\b(?![^.]{0,40}\\b(entrevista|curriculo)\\b)` +
    `|\\b(pra|para)\\s+(eu\\s+|mim\\s+|gente\\s+|nos\\s+)?(levar|trazer)\\s+${GRUPO_RESERVA}\\b${SEG_RESERVA}{0,40}\\b(${DIAS_RESERVA})\\b${SEG_RESERVA}{0,48}\\bvagas?\\b(?![^.]{0,40}\\b(entrevista|curriculo)\\b)` +
    `|\\b(pra|para)\\s+(eu\\s+|mim\\s+|gente\\s+|nos\\s+)?(levar|trazer)\\s+${GRUPO_RESERVA}\\b${SEG_RESERVA}{0,48}\\bvagas?\\b${SEG_RESERVA}{0,32}\\b(${DIAS_RESERVA})\\b(?![^.]{0,40}\\b(entrevista|curriculo)\\b)` +
    `|\\bvagas?\\b${SEG_RESERVA}{0,48}\\b(pra|para)\\s+(eu\\s+|mim\\s+|gente\\s+|nos\\s+)?(ir|chegar|passar|aparecer)\\s+com\\s+${GRUPO_RESERVA}\\b${SEG_RESERVA}{0,40}\\b(${DIAS_RESERVA})\\b(?![^.]{0,40}\\b(entrevista|curriculo)\\b)` +
    `|\\bvagas?\\b${SEG_RESERVA}{0,32}\\b(${DIAS_RESERVA})\\b${SEG_RESERVA}{0,48}\\b(pra|para)\\s+(eu\\s+|mim\\s+|gente\\s+|nos\\s+)?(ir|chegar|passar|aparecer)\\s+com\\s+${GRUPO_RESERVA}\\b(?![^.]{0,40}\\b(entrevista|curriculo)\\b)` +
    // Ir com grupo + dia ANTES da vaga (reauditoria 23 item 4),
    // mesmo slot grupo+dia do levar: "sexta tem vaga pra eu ir
    // com meus colegas?", "domingo/sábado tem vaga pra ir com a
    // família?" é mesa igual ir com esposa/meninos/pais/amigos/
    // mãe + dia. Segmento temperado e lookahead protegem
    // entrevista/currículo; emprego/trabalhar explícito e
    // vaga-de-cargo vencem no loop.
    `|\\b(${DIAS_RESERVA})\\b${SEG_RESERVA}{0,32}\\bvagas?\\b${SEG_RESERVA}{0,48}\\b(pra|para)\\s+(eu\\s+|mim\\s+|gente\\s+|nos\\s+)?(ir|chegar|passar|aparecer)\\s+com\\s+${GRUPO_RESERVA}\\b(?![^.]{0,40}\\b(entrevista|curriculo)\\b)` +
    `|\\b(pra|para)\\s+(eu\\s+|mim\\s+|gente\\s+|nos\\s+)?(ir|chegar|passar|aparecer)\\s+com\\s+${GRUPO_RESERVA}\\b${SEG_RESERVA}{0,40}\\b(${DIAS_RESERVA})\\b${SEG_RESERVA}{0,48}\\bvagas?\\b(?![^.]{0,40}\\b(entrevista|curriculo)\\b)` +
    `|\\b(pra|para)\\s+(eu\\s+|mim\\s+|gente\\s+|nos\\s+)?(ir|chegar|passar|aparecer)\\s+com\\s+${GRUPO_RESERVA}\\b${SEG_RESERVA}{0,48}\\bvagas?\\b${SEG_RESERVA}{0,32}\\b(${DIAS_RESERVA})\\b(?![^.]{0,40}\\b(entrevista|curriculo)\\b)` +
    // Dia + vaga pra família/colegas sem ir/levar (reauditoria 24
    // item 3), mesmo slot grupo+dia: domingo/sábado tem vaga pra
    // nossa/minha família, tem vaga pra nossa família domingo,
    // domingo tem vaga pros colegas — dia em qualquer posição.
    // Segmento temperado protege entrevista/currículo/emprego/
    // trabalhar; vaga-de-cargo e tem vaga pra mim vencem no loop.
    `|\\b(${DIAS_RESERVA})\\b${SEG_RESERVA}{0,32}\\bvagas?\\b${SEG_RESERVA}{0,40}\\b(pra|para|pros|pras|pro)\\s+(?:${GRUPO_RESERVA_DIRETO})\\b(?![^.]{0,40}\\b(entrevista|curriculo)\\b)` +
    `|\\bvagas?\\b${SEG_RESERVA}{0,32}\\b(${DIAS_RESERVA})\\b${SEG_RESERVA}{0,40}\\b(pra|para|pros|pras|pro)\\s+(?:${GRUPO_RESERVA_DIRETO})\\b(?![^.]{0,40}\\b(entrevista|curriculo)\\b)` +
    `|\\bvagas?\\b${SEG_RESERVA}{0,40}\\b(pra|para|pros|pras|pro)\\s+(?:${GRUPO_RESERVA_DIRETO})\\b${SEG_RESERVA}{0,32}\\b(${DIAS_RESERVA})\\b(?![^.]{0,40}\\b(entrevista|curriculo)\\b)` +
    `|\\b(pra|para|pros|pras|pro)\\s+(?:${GRUPO_RESERVA_DIRETO})\\b${SEG_RESERVA}{0,40}\\b((${DIAS_RESERVA})\\b${SEG_RESERVA}{0,32}\\bvagas?|vagas?\\b${SEG_RESERVA}{0,32}\\b(${DIAS_RESERVA}))\\b(?![^.]{0,40}\\b(entrevista|curriculo)\\b)` +
    // Reserva grupo "vaga pra todos" pelado (reauditoria 29 item 2):
    // tem vaga pra todos/todas (nós) hoje/aí/sem dia e pra todo
    // mundo/turma toda sem dia é mesa, igual todos nós+dia já
    // barrado; compartilhar/dividir/repartir pizza/cardápio ao
    // lado também é reserva em grupo. Grupo emprego continua
    // candidato: trabalhar/trabalharmos/trabalharem/currículo
    // explícito e vaga-de-cargo vencem esta guarda no loop
    // ("tem vaga pra todos trabalharem aí?" dispara), e
    // compartilhar currículo não casa (objeto é pizza/cardápio).
    `|\\bvagas?\\b[^.]{0,32}\\b(pra|para|pros|pras)\\s+(todos|todas)(\\s+(nos|a gente))?(?!\\s+(os|as)\\b)\\b` +
    `|\\bvagas?\\b[^.]{0,32}\\b(pra|para|pros|pras)\\s+(todos|todas)\\s+(os|as)\\s+(amigos|amigas|convidados|convidadas|familiares|parentes|colegas)\\b` +
    `|\\bvagas?\\b[^.]{0,32}\\b(pra|para|pros|pras|pro)\\s+(todo mundo|(?:turma|galera|familia|gente)\\s+(?:toda|inteira)|nos\\s+(?:todos|todas)|(?:todos|todas)\\s+nos)\\b` +
    `|\\b(compartilhar|compartilhando|compartilho|compartilha|compartilhamos|dividir|dividindo|divido|divide|dividimos|repartir|repartindo|reparto|reparte)\\b[^.]{0,24}\\b(pizzas?|cardapio|conta|rodizio|lanche|comida|jantar|almoco|pedido)\\b[^.]{0,64}\\bvagas?\\b` +
    `|\\bvagas?\\b[^.]{0,64}\\b(compartilhar|compartilhando|compartilho|compartilha|compartilhamos|dividir|dividindo|divido|divide|dividimos|repartir|repartindo|reparto|reparte)\\b[^.]{0,24}\\b(pizzas?|cardapio|conta|rodizio|lanche|comida|jantar|almoco|pedido)\\b`,
);
/** Cliente contratando gente pra festa dele / serviço de entrega:
 *  "precisam de garçom pra festa da minha filha / pra trabalhar na
 *  festa?", "quero contratar um pizzaiolo pra minha festa, tem vaga?",
 *  "precisam de motoboy pra buscar uma encomenda?" — não é candidato
 *  (vaga-de-cargo explícita e candidatar/currículo vencem esta guarda;
 *  "precisando de garçom pro jantar" continua vaga). */
const SINAL_CLIENTE_EVENTO = new RegExp(
  "\\b(pra|para|pro)\\s+(a\\s+|o\\s+|minha\\s+|meu\\s+|sua\\s+)?(festa|aniversario|evento|confraternizacao|casamento|batizado|batismo|noivado|despedida|formatura|cha revelacao|cha de bebe)\\b" +
    "|\\b(pra|para|pro)\\s+(a\\s+)?reuniao\\s+(de|da)\\s+(familia|turma|amigos)\\b" +
    "|\\b(minha|meu)\\s+(festa|aniversario|evento|batizado|casamento)\\b" +
    "|\\b(festa|aniversario|evento|batizado)\\s+da\\s+minha\\b" +
    "|\\b(na|no)\\s+(festa|batizado|aniversario|casamento|evento)\\b",
);
const SINAL_ENCOMENDA =
  /\b(buscar|levar|entregar|trazer|retirar)\b[^.]{0,28}\b(encomenda|encomendas|documento|documentos|pacote|pacotes|malote)\b|\b(pra|para)\s+(uma\s+|um\s+)?(encomenda|documento|pacote)\b/;
const SINAL_CONTRATAR_CARGO_CLIENTE = new RegExp(
  `\\b(quero|queria|preciso|precisando|gostaria de|vou)\\s+contratar\\s+(um\\s+|uma\\s+|o\\s+|a\\s+)?(${CARGOS_VAGA})\\b`,
);
/** Mesa/salão sozinhos: só bloqueiam sem vaga-de-cargo/emprego explícito
 *  ("vaga de garçom pra servir mesa" continua vaga). */
const SINAL_RESERVA_FRACA = /\b(mesa|mesas|lugares|cadeiras|salao|carro|moto)\b/;

/** Pedido do próprio cliente: "precisam de motoboy pra entregar MINHA
 *  pizza agora / aqui em casa?" — cliente querendo entrega, não vaga. */
const SINAL_PEDIDO_MEU =
  /\b(meu|minha|meus|minhas)\s+(pedido|pizza|lanche|entrega|endereco|comida)\b|\b(entregar|entrega)\b[^.]{0,20}\bagora\b|\bagora\b[^.]{0,20}\b(entregar|entrega)\b|\b(entregar|entrega|trazer|traz)\b[^.]{0,24}\b(aqui|em casa|na minha casa|no meu endereco|na minha rua)\b|\b(aqui|em casa)\b[^.]{0,16}\b(entregar|entrega)\b/;

/** Ofícios fora da pizzaria: "procuro trabalho de eletricista/pintura"
 *  é cliente contratando serviço, não candidato. */
const OFICIOS_FORA_DA_PIZZARIA =
  "eletricista|encanador|pintor|pintura|pedreiro|marceneiro|chaveiro|jardineiro|mecanico|diarista|faxina|reforma|conserto|instalacao|tecnico";

/** Motivos que a negação simples derruba: "não quero trabalhar aí",
 *  "não procuro emprego", "não estou desempregado" — sem derrubar
 *  "não sou fornecedor / não tenho experiência, quero trabalhar aí". */
const MOTIVOS_NEGAVEIS = new Set([
  "quero-trabalhar",
  "procuro-emprego",
  "procuro-servico",
  "oportunidade",
  "desempregado",
  "preciso-trabalhar",
  "tem-trabalho",
  "interesse-vaga",
  "em-busca",
  "anuncio-vaga",
  "inscrever-vaga",
  "aceitando-curriculo",
  "selecao",
  "estagio",
  "deixar-contato",
  "cargo-aberto",
  "carteira-assinada",
  "entrevista-vaga",
  "aceitando-gente",
  "sem-experiencia-aprendiz",
  "oportunidade-emprego",
  "reforco-equipe",
  "lugar-equipe",
  "falta-gente",
  "mandar-curriculo",
  "profissao-precisam",
  "vaga-de",
]);

/** Candidato central sem cargo (item 3): as guardas de reserva/curso/
 *  pedido vencem estes motivos também — a palavra emprego/trabalho da
 *  própria frase não salva ("tem emprego no curso/pra festa" não é
 *  vaga); só trabalhar/currículo explícito salva. */
const MOTIVOS_CENTRAIS = new Set([
  "tem-trabalho",
  "interesse-vaga",
  "anuncio-vaga",
  "em-busca",
  "inscrever-vaga",
  "primeiro-emprego",
  "aceitando-curriculo",
  "selecao",
  "contratam",
  "contratacao-aberta",
  "estagio",
  "vaga-preenchida",
  "deixar-contato",
  "cargo-aberto",
  "carteira-assinada",
  "entrevista-vaga",
  "aceitando-gente",
  "sem-experiencia-aprendiz",
  "oportunidade-emprego",
  "reforco-equipe",
  "lugar-equipe",
  "falta-gente",
  "experiencia-vaga",
  "mandar-curriculo",
  "profissao-precisam",
]);

function ocorrenciaNegada(t: string, indice: number): boolean {
  // Inclui o verbo antes da frase ("não quero me inscrever", "não vi o
  // anúncio"): a 2ª ocorrência sem o verbo continua negada.
  const antes = `${t.slice(0, indice).trimEnd()} `;
  return /\bnao\s+(?:(?:estou|to|tou|ta|esta|estao|tao|quero|queria|vou|posso|tem|teria|e|fazem|faz|ha|realizam|marcam|marca|chamam|ligam|convocam|aceitam|pegam|contratam|tenho|temos|sou|somos|trabalho|trabalhamos|trabalhei|trabalhava|fui|era|sao)\s+)?(?:me\s+)?$|\bnao\s+(?:posso|quero|queria|vou|consigo)\s+(?:fazer\s+)?$|\bnao\s+vi\s+(?:o\s+)?$|\bnao\s+(?:to|tou|estou|ando)\s+com\s+(?:meu\s+|o\s+|um\s+)?$|\bnao\s+(?:precisa|precisam|trabalha|trabalham|contrata|contratam)\s+$|\bnunca\s+(?:ja\s+)?$|\bnao\s+(?:queremos|queria|quero)\s+(?:uma\s+|um\s+)?$/.test(
    antes,
  );
}

/** Existe ocorrência da frase que NÃO está negada? ("não quero trabalhar
 *  de entregador, quero trabalhar de pizzaiolo" continua candidato.) */
function temOcorrenciaNaoNegada(re: RegExp, t: string): boolean {
  const global = new RegExp(re.source, "g");
  let m: RegExpExecArray | null;
  while ((m = global.exec(t)) !== null) {
    if (!ocorrenciaNegada(t, m.index)) return true;
    // Avança 1, não o casamento inteiro: "não quero franquia, quero
    // emprego" — o 1º "quero" alcança "emprego" por cima do 2º.
    global.lastIndex = m.index + 1;
  }
  return false;
}

/** Objeto de pedido/fornecedor depois de precisando/contratando. */
const OBJETO_NAO_EMPREGO = /\b(troco|endereco|queijo|mussarela|tempo|entrega|pedido)\b/;

export function detectarIntencaoVaga(texto: string): ResultadoIntencaoVaga {
  const t = normalizarTextoVaga(texto);
  if (!t) return NAO;

  const temGuarda = GUARDAS.some((re) => re.test(t));
  // "Oficina" de moto/carro é mecânica, não curso/oficina de
  // treinamento: "minha moto está na oficina, vocês aceitam?" é
  // candidato (reauditoria 13 item 1).
  const textoSemOficinaMecanica = t.replace(
    /\b(moto|carro|veiculo|bicicleta|bike)\b[^.]{0,24}\boficina\b|\boficina\s+(de|da|do)\s+(moto|carro|mecanica|bicicleta|bike)\b|\boficina\s+mecanica\b/g,
    " ",
  );
  const temCurso = SINAL_CURSO.test(textoSemOficinaMecanica);

  // Fornecedor fora, sempre ("não sou fornecedor/vendedor/representante,
  // quero trabalhar aí" passa: a negação é retirada antes do teste).
  const semNegacaoFornecedor = t
    .replace(
      /\bnao (sou|e|trabalho como|atuo como) (fornecedor|fornecedora|vendedor|vendedora|representante|distribuidor|distribuidora|revendedor|revendedora|promotor de vendas|promotora de vendas|influencer|influenciador|influenciadora|consultor de vendas|consultora de vendas|consultor de marketing|consultora de marketing|consultor|consultora|franqueado|franqueada|terceirizada|terceirizado|fotografo|fotografa|gestor de trafego|gestora de trafego|gestor de anuncios|gestora de anuncios|contador|contadora|designer|freelancer|videomaker|tecnico|social media|criador de conteudo|criadora de conteudo|editor de videos|editora de videos|gestor|gestora|pintor|pintora|recrutador|recrutadora|treinador|treinadora|locutor|locutora|instalador|instaladora|dedetizador|dedetizadora|eletricista|encanador|programador|programadora|desenvolvedor|desenvolvedora|freelancer|marceneiro|serralheiro|vidraceiro|jardineiro|chaveiro|editor de conteudo|editora de conteudo|criador de conteudo|criadora de conteudo|gestor de redes sociais|gestora de redes sociais|gestor de marketing|gestora de marketing)\b/g,
      " ",
    )
    .replace(/\bnao (faco|fazemos|trabalho com|mexo com) (consertos?|reparos?|filmage(m|ns)|edicao de videos?)\b/g, " ")
    .replace(/\bnao (quero|queria|posso|vou|gostaria de) (oferecer|prestar)\b[^.]{0,48}\bservicos?\b/g, " ")
    // Finalidade de fornecedor/pagamento negada (reauditoria 31
    // item 2 + 32 item 2): "não quero marcar entrevista pra
    // vender queijo, quero entrevista pra vaga aí" / "não quero
    // vender/apresentar meus produtos, quero marcar entrevista
    // pra trabalhar aí" / "não quero entrevista pra pagar nada,
    // quero entrevista pra vaga aí" é candidato — a cláusula
    // negada (com ou sem verbo de marcar) sai antes do teste,
    // parando antes do pedido de candidato que vem depois.
    .replace(
      /\bnao (quero|queria|posso|vou|pretendo|gostaria de) (?:(marcar|agendar|remarcar|reagendar|fazer) )?(uma |a |minha )?entrevistas?\b(?:\s+(?!(quero|queria|procuro|preciso|tem|trabalhar|vaga|emprego|curriculo|mas|posso|vou)\b)[a-z0-9]+){0,8}/g,
      " ",
    )
    .replace(
      /\bnao (quero|queria|posso|vou|pretendo|gostaria de) (vender|apresentar|mostrar|oferecer|fornecer|distribuir|divulgar)\b(?:\s+(?!(quero|queria|procuro|preciso|tem|trabalhar|entrevista|vaga|emprego|curriculo|mas|posso|vou)\b)[a-z0-9]+){0,6}/g,
      " ",
    )
    .replace(/\bnao (faco|fazemos|ofereco|oferecemos|presto|prestamos|trabalho|trabalhamos|quero|queria|posso|vou)\b[^.]{0,40}\b(entregas?|motoboys?|entregadores) terceirizad[oa]s?\b/g, " ")
    .replace(
      /\bnao (vendo|vendemos|forneco|fornecemos|represento|representamos|cuido|cuidamos|gerencio|gerenciamos|desenvolvo|crio|faco|fazemos|ofereco|alugo|imprimo|produzo|gravo|edito|distribuo|filmo|atendo|entrego|conserto|reparo|instalo|arrumo|levo|abasteco|fotografo|confecciono|pinto|dou|mexo|transporto|presto|administro|monto|dedetizo|limpo|reformo|recruto|recrutamos|treino|treinamos|capacito|capacitamos|seleciono|selecionamos|contratamos|formo|formamos|preparo|preparamos|cedo|cedemos|lavo|lavamos|afio|afiamos|costuro|costuramos|recarrego|bordo|estampo|higienizo|desentupo|impermeabilizo|troco|cozinho|lustro|polo)\b(?:\s+(?!(quero|queria|procuro|preciso|tem|aceitam|pegam|trabalhar)\b)[a-z0-9]+){0,10}/g,
      " ",
    )
    .replace(/\bnao (?!somos\b|fomos\b|estamos\b|vamos\b|queremos\b|procuramos\b|precisamos\b|temos\b)[a-z]+(amos|emos|imos|omos)\b/g, " ")
    .replace(/\bnao (trabalho|trabalhamos|estou|estamos|estao|to|ando|vivo|atuo) [a-z]+(ando|endo|indo)\b/g, " ")
    .replace(/\bnao (trabalho|mexo|atuo) (com|nas|no|na)\b/g, " ")
    .replace(/\bnao (trabalho|trabalhamos) (pra|para|pro)\b/g, " ")
    .replace(/\bnao (posso|consigo|quero|queria|vou) (entregar|vender|fornecer|distribuir|levar|abastecer|revender)\b/g, " ")
    .replace(/\bnao (sou|e) especialista\b/g, " ")
    .replace(/\ba gente nao [a-z]+(a|e)?\b/g, " ")
    .replace(/\bnao (quero|busco) parceria( de vendas| comercial)?\b/g, " ")
    .replace(/\bnao (quero|queria|vou|busco) revender\b/g, " ")
    .replace(/\bnao trabalho com representacao( comercial)?\b/g, " ")
    .replace(/\bnao (tenho|temos) (uma |um )?(empresa|equipe|motoboys|entregadores|frota|agencia|aplicativo|app|plataforma|cooperativa|sistema|cardapio|grafica|contabilidade|escritorio de contabilidade|proposta comercial|mesas|cadeiras|som|iluminacao|freezer|geladeira|forno|equipamentos|tendas)\b/g, " ")
    .replace(/\bnao (trabalho|mexo|atuo|faco) com (divulgacao|marketing|publicidade|propaganda|terceirizacao|representacao( comercial)?|logistica|limpeza|contabilidade|entregas|entrega|delivery|redes sociais|sistema|maquininha)\b/g, " ")
    .replace(/\bnao (faco|fazemos) (entregas|gestao de redes sociais)\b/g, " ")
    .replace(/\bnao (trabalho|trabalhamos|estou|to|ando) (vendendo|lavando|afiando|costurando)\b/g, " ")
    .replace(/\bnao (somos|sou) (uma |um )?(cooperativa|agencia|empresa|firma|equipe|turma|empresa terceirizada|terceirizada|terceirizado|fornecedores|fornecedoras|vendedores|vendedoras|representantes|distribuidores|distribuidoras|revendedores|revendedoras|promotores de vendas|promotoras de vendas|consultores|consultoras|terceirizadas|terceirizados)\b/g, " ")
    .replace(/\bnao somos (dois |duas |tres |quatro |uma equipe de |equipe de |um time de |time de )?(fotografos|fotografas|designers|videomakers|editores de videos?|editoras de videos?|criadores de conteudo|criadoras de conteudo|influencers|influenciadores|influenciadoras|social medias|gestores de trafego|gestoras de trafego|gestores de redes sociais|gestoras de redes sociais|gestores de marketing|gestoras de marketing|consultores|consultoras|pintores|pintoras|eletricistas|encanadores|dedetizadores|dedetizadoras|instaladores|instaladoras|tecnicos|tecnicas|contadores|contadoras|recrutadores|recrutadoras|locutores|locutoras|treinadores|treinadoras|programadores|programadoras|desenvolvedores|desenvolvedoras)\b/g, " ")
    .replace(/\bnao (quero|queria|busco|vou) (ser franqueado|ser franqueada|uma franquia|franquia|parceria|fazer parceria)\b/g, " ")
    .replace(/\bnao (faco|capto|presto|ofereco) (parceria|clientes|servico|servicos|divulgacao|marketing)\b/g, " ")
    // Experiência passada não é pitch (reauditoria 10 item 1):
    // "trabalhei vendendo gelo/queijo pra bares/pizzarias, quero
    // trabalhar aí" é candidato — a cláusula do passado sai antes
    // do teste de fornecedor, parando antes de quero/procuro/tem
    // vaga e de verbo de oferta presente ("trabalhei vendendo
    // gelo e agora forneço bebidas…, quero trabalhar com vocês"
    // continua fornecedor pelo presente que sobra).
    .replace(
      /\b(trabalhei|trabalhava|atuava|era|fui)\b(?:\s+(?!(quero|queria|procuro|preciso|tem|forneco|fornecemos|vendo|vendemos|represento|representamos|presto|prestamos|ofereco|oferecemos|trabalho|trabalhamos|faco|fazemos)\b)[a-z0-9]+){0,10}/g,
      " ",
    );
  if (SINAL_FORNECEDOR.test(semNegacaoFornecedor)) return NAO;

  // Guarda currículo pra lojas (reauditoria 24 item 4): quero/
  // queria/vou mandar/enviar (meu) currículo pra (outras/várias)
  // lojas/pizzarias/restaurantes/empresas, sem âncora nesta loja
  // (tem vaga/tão precisando/trabalhar/entrevista/pra vocês), é
  // distribuição pra terceiros — não dispara aqui. Com âncora
  // aqui ("currículo pra lojas, tem vaga aí?", "estou entregando
  // meu currículo pra lojas, tem vaga aí?", "posso entregar meu
  // currículo pra lojas?") continua candidato, como estabelecido.
  if (
    /\b(quero|queria|vou|pretendo|preciso|gostaria de)\s+(mandar|enviar|entregar|deixar|levar|encaminhar|passar|despachar|compartilhar|repassar)\b[^.]{0,20}\bcurriculos?\s+(pra|para|pro|em|com)\s+(outras|outra|varias|diversas|umas|algumas)?\s*(lojas|pizzarias|restaurantes|empresas|comercios|bares|lanchonetes|mercados|padarias|hamburguerias|esfiharias)\b/.test(
      t,
    ) &&
    !/\b(tem vaga|tao precisando|precisam ai|precisa ai|trabalhar|entrevista|emprego|pra voces|para voces|com voces|com vcs|aqui)\b/.test(
      t,
    )
  ) {
    return NAO;
  }

  const empregoSemCandidatar = /\b(emprego|trabalhar|trabalharmos|trabalharem|curriculo)\b/.test(t);
  const candidatoExplicito = /\b(candidatar|candidato|candidata|curriculo|processo seletivo)\b/.test(t);
  const empregoExplicito = empregoSemCandidatar || candidatoExplicito;
  const vagaDeCargo =
    new RegExp(
      `\\bvagas?\\b[^.]{0,20}\\b(de|pra|para|pro)\\b[^.]{0,12}\\b(${CARGOS_VAGA})\\b`,
    ).test(t) ||
    // "vaga pra trabalhar como entregador pra final do campeonato" é
    // vaga-de-cargo igual "vaga de entregador pra final".
    new RegExp(
      `\\bvagas?\\b[^.]{0,24}\\b(pra|para|pro)\\s+trabalhar\\s+(como|de)\\s+(${CARGOS_VAGA})\\b`,
    ).test(t);
  // "vaga de pizzaiolo com treinamento" (cargo antes do curso) é vaga;
  // "vaga no treinamento de pizzaiolo" (cargo só depois) é curso.
  const indiceCurso = textoSemOficinaMecanica.search(SINAL_CURSO);
  const vagaDeCargoAntesDoCurso =
    indiceCurso > 0 &&
    new RegExp(`\\bvagas?\\b[^.]{0,20}\\b(de|pra|para|pro)\\b[^.]{0,12}\\b(${CARGOS_VAGA})\\b`).test(
      t.slice(0, indiceCurso),
    );

  // Posse/experiência de veículo + "tem vaga aí?" explícito
  // (reauditoria 23 item 2): tenho moto/carro, minha moto tá boa,
  // tenho moto e experiência com entregas, já fiz entregas de
  // moto — dispara igual tenho bike/bicicleta. Moto/carro na
  // reserva fraca não suprime mais o tem-vaga; estacionar/salão/
  // garagem/mesa e vaga pra estacionar/sentar/comer/hoje
  // continuam barrados pelas guardas abaixo.
  const veiculoCandidato = new RegExp(
    `\\b(?:${VEICULO_DECLARADO}|${EXPERIENCIA_ENTREGA_VEICULO})\\b|\\b(?:posso|consigo|da pra|serve|pode)\\b[^.]{0,32}\\b(?:entregar|fazer\\s+(?:a\\s+|as\\s+|uma\\s+|umas\\s+)?entregas?|trabalhar)\\b[^.]{0,24}\\b(?:de|com)\\s+(?:moto|carro)\\b|\\bentregando\\b[^.]{0,24}\\bde\\s+(?:moto|carro|bike|bicicleta)\\b`,
  ).test(t);
  // Cargo + de mesa/de salão (reauditoria 30 item 1): sou/trabalho
  // como/tenho experiência como/somos atendente/garçom/ajudante de
  // mesa, atendente/copeiro/auxiliar de salão + precisam aí/tem
  // vaga é candidato — mesa/salão aqui é complemento do cargo, não
  // reserva. Externa + precisam aí continua fora (sem frase forte
  // no slot genérico) e reserva mesa/salão sem cargo continua
  // barrada pela guarda fraca abaixo.
  const cargoMesaSalao =
    /\b(?:sou|somos|trabalho (?:de|como)|trabalhamos (?:de|como)|atuo como|ja fui|era|fui|(?:ja )?trabalhei (?:de|como)|experiencia (?:de|como)|experientes? (?:de|como))\s+(?:um\s+|uma\s+)?[a-z]{3,}(?:\s+[a-z]{3,})?\s+(?:de|do)\s+(?:mesas?|salao)\b/.test(
      t,
    );
  const guardaLugarExplicita =
    /\bvagas?\b[^.]{0,20}\b(salao|mesa|estacionar|estacionamento|garagem)\b/.test(t) ||
    /\bvagas?\b[^.]{0,16}\b(pra|para)\s+(estacionar|sentar|comer|hoje|agora)\b/.test(t);

  for (const { re, motivo } of FRASES_FORTES) {
    const m = t.match(re);
    if (m) {
      // Negação simples derruba só a frase negada (outra frase de vaga na
      // mesma mensagem ainda vale): "não quero trabalhar aí, quero pedir
      // uma pizza" / "não procuro emprego, procuro uma pizza" não é vaga.
      if (
        MOTIVOS_NEGAVEIS.has(motivo) &&
        ocorrenciaNegada(t, m.index ?? 0) &&
        !temOcorrenciaNaoNegada(re, t)
      ) {
        continue;
      }
      // Trabalhando/currículo explícito salva o motivo central das
      // guardas — exceto quando a própria frase é aceitando-currículo/
      // deixar-contato (a palavra não salva reserva/curso: "aceitando
      // currículo pro curso/pra festa" não é vaga).
      const centralSalvo =
        /\btrabalhar\b/.test(t) ||
        (/\bcurriculo\b/.test(t) &&
          motivo !== "aceitando-curriculo" &&
          motivo !== "aceitando-gente" &&
          motivo !== "sem-experiencia-aprendiz" &&
          motivo !== "oportunidade-emprego" &&
          motivo !== "deixar-contato" &&
          motivo !== "entrevista-vaga" &&
          motivo !== "mandar-curriculo");
      // Cliente contratando gente pra festa dele / encomenda vence
      // precisando/tem-vaga, mesmo com "trabalhar" ("precisam de garçom
      // pra trabalhar na festa?"): só vaga-de-cargo explícita ou
      // candidatar/currículo salvam ("vaga de garçom pra festa" é vaga).
      if (
        (["precisando-de-alguem", "precisando-pra-trabalhar", "precisando-contratando", "pegando-funcionario", "selecionando", "tem-vaga", "vaga-de", "procuro-emprego", "diminutivo"].includes(motivo) || MOTIVOS_CENTRAIS.has(motivo)) &&
        (SINAL_CLIENTE_EVENTO.test(t) || SINAL_ENCOMENDA.test(t) || SINAL_CONTRATAR_CARGO_CLIENTE.test(t)) &&
        !vagaDeCargo &&
        !candidatoExplicito
      ) {
        return NAO;
      }
      // Curso/treinamento vence "tem vaga/vaga de/procuro vaga", mesmo com
      // cargo depois do curso: "vaga no treinamento/capacitação de
      // pizzaiolo". "Quero me candidatar ao curso" também não é emprego
      // (candidatar sozinho não salva do curso; vaga/emprego salvam).
      if (
        (["tem-vaga", "vaga-de", "procuro-emprego", "candidatar", "diminutivo"].includes(motivo) || MOTIVOS_CENTRAIS.has(motivo)) &&
        temCurso &&
        !vagaDeCargoAntesDoCurso &&
        !(empregoSemCandidatar && motivo !== "candidatar" && !MOTIVOS_CENTRAIS.has(motivo)) &&
        !(MOTIVOS_CENTRAIS.has(motivo) && centralSalvo) &&
        !(motivo === "candidatar" && /\b(vaga|vagas|emprego|trabalhar)\b/.test(t))
      ) {
        return NAO;
      }
      // Reserva/refeição/festa em qualquer posição vence "tem vaga/vaga
      // de": "tem vaga pra festa/aniversário/evento sábado?", "sobrou
      // vaga pra almoçar?", "tem vaga pra casal sábado?" — mas "vaga de
      // garçom pra festa/pro rodízio" (vaga-de-cargo) continua vaga.
      if (
        (["tem-vaga", "vaga-de", "procuro-emprego", "diminutivo"].includes(motivo) || MOTIVOS_CENTRAIS.has(motivo)) &&
        (SINAL_RESERVA_FORTE.test(t) || SINAL_RESERVA_PESSOAS.test(t)) &&
        (MOTIVOS_CENTRAIS.has(motivo) ? !centralSalvo : !empregoExplicito) &&
        !vagaDeCargo
      ) {
        return NAO;
      }
      if (
        (motivo === "tem-vaga" || motivo === "vaga-de" || MOTIVOS_CENTRAIS.has(motivo)) &&
        SINAL_RESERVA_FRACA.test(t) &&
        // Mesa como função interna (reauditoria 26 item 1):
        // "tenho experiência atendendo mesa, precisam aí?" é
        // candidato, não reserva de mesa.
        !cargoMesaSalao &&
        !/\b(atendendo|servindo|servir)\s+mesas?\b/.test(t) && !/\b(?:experiencia|experiente|trabalhei|trabalhava|trabalho|trabalhamos|anos)\b[^.]{0,24}\b(?:no|na|em|de)\s+salao\b/.test(t) && !/\b(?:experiencia|experiente|trabalhei|trabalhava|trabalho|trabalhamos|anos)\b[^.]{0,32}\b[a-z]+ndo\s+(?:o\s+|a\s+|os\s+|as\s+)?(?:salao|mesas?|carro|moto)\b/.test(t) &&
        !veiculoCandidato &&
        !/\b(sem moto|nao tem moto|nao tenho moto|moto propria|carro proprio|veiculo proprio|bicicleta propria|bike propria|com moto|sem carro|nao tem carro|nao tenho carro|sem veiculo|de bike|de bicicleta|minha moto quebrou|moto (quebrou|quebrada|na oficina|no conserto|esta na oficina|ta na oficina)|so tenho (uma )?(bicicleta|bike)|tenho so (uma )?(bicicleta|bike)|moto (ta|esta|foi) (quebrada|na mecanica|no conserto|na oficina|parada|roubada|furtada)|moto (roubada|furtada|parada|na mecanica)|(to|tou|estou) a pe|moto (velha|velhinha|usada)|moto (e|ta|esta) (velha|velhinha|usada)|sem (bicicleta|bike)|(bicicleta|bike) (ta |esta )?(quebrada|quebrou|na oficina|parada)|so (consigo entregar|entrego) de (bicicleta|bike)|entrego so de (bicicleta|bike)|(moto|bicicleta|bike|carro) (e |ta |esta )?emprestad[oa]|uso (a |o )?(moto|bicicleta|bike|carro)|sem (cnh|habilitacao)|nao tenho (cnh|habilitacao)|carteira de motorista (vencida|venceu)|(bicicleta|bike) comum|de (bicicleta|bike) comum|(moto|carro|bicicleta|bike) (ta |esta |e )?no nome|so ando de (bicicleta|bike|moto)|ando so de (bicicleta|bike|moto)|ando de (bicicleta|bike|moto) so|ando de (bicicleta|bike|moto|carro)|ando a pe|me (locomovo|desloco)|(moto|carro|bicicleta|bike) que (eu )?(uso|ando|utilizo)|(precisa|precisam|preciso) (que (eu )?tenha |ter |de )?(moto|carro|bicicleta|bike|veiculo)|tenha (moto|carro|bicicleta|bike|veiculo)|(moto|carro) (e |ta |esta )?(do|da|de) (meu |minha |um |uma )?(pai|mae|irmao|irma|vizinho|vizinha|amigo|amiga|tio|tia|esposa|marido|mulher|primo|prima|filho|filha|cunhado|cunhada|sogro|sogra|avo|colega|namorado|namorada)|(tenho|minha|meu|uso|ando de) (uma |um |a |o )?(moto|carro|bicicleta|bike)[^.]{0,48}(posso|consigo|da pra|serve)[^.]{0,24}(entregar|fazer (a |as )?entregas?|ser (entregador|entregadora|motoboy))|(posso|consigo|da pra|serve)[^.]{0,32}(entregar|fazer (a |as )?entregas?|ser (entregador|entregadora|motoboy))[^.]{0,40}(tenho|minha|meu) (uma |um )?(moto|carro)|bicicleta|bike|cnh|habilitacao|carteira de (moto|habilitacao|motorista)|(moto|bicicleta|bike|carro|veiculo)[^.]{0,32}nao e (minha|meu)|entregar a pe|fazer (a |as )?entregas? a pe)\b/.test(t) &&
        (MOTIVOS_CENTRAIS.has(motivo) ? !centralSalvo : !empregoExplicito) &&
        !vagaDeCargo
      ) {
        return NAO;
      }
      // Grupo "queremos uma vaga" + dia, sem trabalhar, é mesa
      // (reauditoria 27 item 3): eu e meu pai queremos uma vaga
      // sábado não abre reserva grupo+dia; sem dia ou com aí/
      // trabalhar continua candidato grupo.
      if (
        motivo === "procuro-emprego" &&
        /\b(queremos|queriamos)\b[^.]{0,24}\bvagas?\b[^.]{0,24}\b(hoje|amanha|sabado|domingo|sexta|quinta|quarta|terca|segunda|feriado|a noite)\b/.test(t) &&
        !/\b(trabalhar|trabalharmos|emprego|curriculo|entrevista)\b/.test(t)
      ) {
        return NAO;
      }
      // Pedido do próprio cliente vence precisando/tem-vaga/quero-trabalhar:
      // "precisam de motoboy pra entregar minha pizza agora?" é entrega, não vaga.
      if (
        (["precisando-de-alguem", "precisando-contratando", "pegando-funcionario", "tem-vaga", "vaga-de", "quero-trabalhar", "procuro-emprego"].includes(motivo) || MOTIVOS_CENTRAIS.has(motivo)) &&
        SINAL_PEDIDO_MEU.test(t) &&
        (MOTIVOS_CENTRAIS.has(motivo) ? !centralSalvo : !empregoExplicito) &&
        !vagaDeCargo
      ) {
        return NAO;
      }
      // "contratando/precisando de queijo/troco/tempo" sem cargo = não é vaga.
      if (
        ["precisando-de-alguem", "precisando-contratando", "pegando-funcionario", "selecionando"].includes(motivo) &&
        OBJETO_NAO_EMPREGO.test(t) &&
        !new RegExp(`\\b(${CARGOS})\\b`).test(t)
      ) {
        return NAO;
      }
      // "preciso de um trabalho bem feito na minha pizza" = pedido caprichado.
      // ("preciso de um trabalho" / "trabalho de pizzaiolo" continuam vaga.)
      if (
        motivo === "procuro-emprego" &&
        /\btrabalho\b/.test(t) &&
        SINAL_PEDIDO.test(t) &&
        !new RegExp(`\\b(emprego|vaga|${CARGOS})\\b`).test(t)
      ) {
        return NAO;
      }
      // Cliente contratando serviço: "preciso de um trabalho de
      // eletricista na minha casa" / "procuro trabalho de pintura aqui em
      // casa" não é candidato ("preciso de um trabalho" sozinho é vaga;
      // "trabalho de pizzaiolo/entregador" também).
      if (
        (motivo === "procuro-emprego" || motivo === "tem-trabalho" || motivo === "em-busca") &&
        /\btrabalho\b/.test(t) &&
        (new RegExp(`\\btrabalho\\s+de\\s+(${OFICIOS_FORA_DA_PIZZARIA})\\b`).test(t) ||
          (/\b(na minha casa|aqui em casa|em casa|no meu apartamento|na minha loja|no meu comercio)\b/.test(t) &&
            !new RegExp(`\\b(${CARGOS_VAGA})\\b`).test(t)))
      ) {
        continue;
      }
      // Cliente contratando serviço: "preciso de um serviço de
      // eletricista/pintura/limpeza" ou "serviço na minha casa" não é
      // candidato ("procuro serviço de pizzaiolo/entregador" é: cargo
      // da pizzaria não está na lista de ofícios de fora).
      if (
        motivo === "procuro-servico" &&
        (new RegExp(
          `\\b(servico|bico)\\s+de\\s+(${OFICIOS_FORA_DA_PIZZARIA}|entrega|delivery|limpeza|eletrica|hidraulica|manutencao|consertos?|reparos?|instalacao|dedetizacao|pintura|reformas?|faxina|ar condicionado)\\b`,
        ).test(t) ||
          (/\b(na minha casa|aqui em casa|em casa|no meu apartamento|na minha loja|no meu comercio)\b/.test(t) &&
            !new RegExp(`\\b(${CARGOS_VAGA})\\b`).test(t)))
      ) {
        continue;
      }
      // "quero oportunidade aí pra comprar pizza" = promoção, não emprego.
      if (
        motivo === "oportunidade" &&
        /\b(pizza|promocao|comprar|pedido|desconto)\b/.test(t) &&
        !/\b(emprego|trabalhar|vaga|curriculo)\b/.test(t)
      ) {
        continue;
      }
      // Guarda só bloqueia se o casamento é o próprio contexto guardado
      // (ex.: "tem vaga no salão/pra hoje?"); vaga-de-cargo vence
      // ("tem vaga de entregador pra hoje?" / "de garçom no salão?").
      if (
        temGuarda &&
        motivo === "tem-vaga" &&
        !empregoExplicito &&
        !vagaDeCargo &&
        !(veiculoCandidato && !guardaLugarExplicita)
      ) {
        return NAO;
      }
      // "quero/preciso trabalhar meu pedido / uma pizza / essa massa" =
      // pedido, não emprego: só vence com destino de emprego (aí, com
      // vocês, vaga, emprego). "Preciso trabalhar urgente" passa.
      if (
        (motivo === "quero-trabalhar" || motivo === "preciso-trabalhar") &&
        SINAL_PEDIDO.test(t) &&
        !/\b(ai|com voces|com vcs|vaga|emprego|curriculo|na pizzaria|na loja)\b/.test(t)
      ) {
        return NAO;
      }
      // termo = só o motivo: trecho da mensagem pode ter dado pessoal, não logar.
      return { ehVaga: true, motivo, termo: motivo };
    }
  }
  if (temGuarda) return NAO;

  const tokens = t.split(" ");
  const curto = tokens.length <= 4;

  // Mensagem curta só com a palavra: "vaga?", "vagas", "emprego?",
  // "currículo" — intenção clara sem contexto de pedido. Este caminho
  // respeita as MESMAS guardas das frases fortes: "vaga pra jantar/
  // festa?", "vaga no curso?", "curso de pizzaiolo, vaga?" e "vaga
  // livre no sábado?" são reserva/curso, não emprego.
  const curtaGuardada =
    /\bnao\s+(quero|queria|procuro|busco|preciso|deixei|mandei|enviei|entreguei|levei)\b/.test(t) ||
    /\bnao\s+(estou|to|tou|ando)\s+(procurando|buscando)\b/.test(t) ||
    temCurso ||
    SINAL_RESERVA_FORTE.test(t) ||
    SINAL_RESERVA_PESSOAS.test(t) ||
    SINAL_CLIENTE_EVENTO.test(t) ||
    SINAL_ENCOMENDA.test(t);
  if (curto && !SINAL_PEDIDO.test(t) && !curtaGuardada) {
    for (const token of tokens) {
      if (token === "vaga" || token === "vagas" || token === "emprego" || token === "curriculo") {
        return { ehVaga: true, motivo: "palavra-curta", termo: token };
      }
      // Erro de escrita em palavra-chave: "enprego", "curricolo",
      // "contratano" — só em mensagem curta e sem sinal de pedido.
      for (const alvo of ["emprego", "curriculo", "contratando", "trabalhar"]) {
        // "trabalha/trabalham/trabalhando" é conjugação (horário), não
        // erro de escrita de "trabalhar".
        if (alvo === "trabalhar" && /^trabalha/.test(token)) continue;
        if (tokenParece(token, alvo)) {
          return { ehVaga: true, motivo: "erro-escrita", termo: token };
        }
      }
    }
  }

  // "quero trabalhar aí / com vocês / na pizzaria" já caiu na frase forte;
  // aqui: "trabalhar" + lugar/destino, sem sinal de pedido e sem negação
  // ("não quero trabalhar aí" não volta por este caminho).
  if (
    /\btrabalhar\b/.test(t) &&
    /\b(ai|com voces|na pizzaria|na loja|com vcs)\b/.test(t) &&
    !SINAL_PEDIDO.test(t) &&
    // Menor da reauditoria 32: "não quero entrevista pra
    // trabalhar, quero vender queijo aí" não volta por este
    // caminho — o trabalhar negado dentro da entrevista não é
    // pedido; pedido de verdade depois (quero trabalhar com
    // vocês / entrevista pra vaga) já caiu na frase forte.
    !/\bnao\s+(quero|queria|posso|vou|pretendo|gostaria de)\s+(uma\s+|a\s+|minha\s+)?entrevistas?\s+(pra|para|pro)\s+trabalhar\b/.test(t) &&
    temOcorrenciaNaoNegada(/\b(quero|queria|vou|posso|gostaria de)?\s*trabalhar\b/, t)
  ) {
    return { ehVaga: true, motivo: "trabalhar-ai", termo: "trabalhar" };
  }

  return NAO;
}

/**
 * Resposta do WhatsApp: link direto do formulário, SEM link de pedido.
 * `vagasAbertas` só muda a frase (com vaga aberta x deixar contato);
 * nunca promete contratação nem urgência.
 */
export function respostaWhatsappVaga(opcoes?: { vagasAbertas?: number }): string {
  const abertas = opcoes?.vagasAbertas;
  if (typeof abertas === "number" && abertas > 0) {
    return (
      `Oi! 😊 Que bom seu interesse em trabalhar com a gente.\n` +
      `É só preencher aqui, rapidinho, e escolher a vaga: ${LINK_TRABALHE_CONOSCO}\n` +
      `A loja olha com calma e entra em contato se der certo, tá?`
    );
  }
  if (abertas === 0) {
    return (
      `Oi! 😊 No momento não temos vaga aberta, mas você pode deixar seu contato e sua experiência aqui: ${LINK_TRABALHE_CONOSCO}\n` +
      `Quando abrir uma vaga, a loja olha a lista e entra em contato.`
    );
  }
  return (
    `Oi! 😊 Que bom seu interesse em trabalhar com a gente.\n` +
    `É só preencher aqui, rapidinho: ${LINK_TRABALHE_CONOSCO}\n` +
    `A loja olha com calma e entra em contato se der certo, tá?`
  );
}
