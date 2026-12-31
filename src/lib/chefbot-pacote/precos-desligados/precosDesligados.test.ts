import { describe, expect, it } from "vitest";
import {
  FONTE_PRECOS_OFICIAL,
  PRECOS_WHATSAPP_HABILITADO,
  linkOficialComCodigo,
  montarFontePrecosOficial,
  precoFinalPromocaoCents,
  precoMetadeCents,
  precoOficialPorId,
  promocoesPublicasOficiais,
  responderPrecoWhatsApp,
  validarPromocaoOficial,
  type PromocaoOficial,
} from "./precosDesligados";

const fonte = FONTE_PRECOS_OFICIAL;
const ligado = { habilitado: true };
const pergunta = (texto: string, ctx = {}) => responderPrecoWhatsApp(texto, { ...ligado, ...ctx });

describe("flag nasce desligada", () => {
  it("padrão é false", () => {
    expect(PRECOS_WHATSAPP_HABILITADO).toBe(false);
  });
  it("desligada: não responde preço novo (comportamento atual)", () => {
    expect(responderPrecoWhatsApp("quanto custa a pizza grande de calabresa?")).toBeNull();
    expect(responderPrecoWhatsApp("tem promoção hoje?")).toBeNull();
    expect(responderPrecoWhatsApp("tem cupom?", { habilitado: false })).toBeNull();
  });
  it("ligada mas sem intenção de preço: não interfere no fluxo", () => {
    expect(pergunta("quero pedir uma pizza grande de calabresa")).toBeNull();
    expect(pergunta("boa noite")).toBeNull();
  });
});

describe("fonte oficial única por ID", () => {
  it("preço por ID confere com o catálogo oficial 2026", () => {
    expect(precoOficialPorId(fonte, "flavor-calabresa", { tamanho: "G" })).toBe(4500);
    expect(precoOficialPorId(fonte, "flavor-calabresa", { tamanho: "MINI" })).toBe(1500);
    expect(precoOficialPorId(fonte, "macarronada-de-frango", { tamanho: "PP" })).toBe(1700);
    expect(precoOficialPorId(fonte, "border-cheddar", { tamanho: "F" })).toBe(1000);
    expect(precoOficialPorId(fonte, "suco-caja")).toBe(800);
    expect(precoOficialPorId(fonte, "suco-caja", { comLeite: true })).toBe(900);
  });
  it("combinação inexistente é null, nunca zero nem outro tamanho", () => {
    expect(precoOficialPorId(fonte, "flavor-portuguesa", { tamanho: "MINI" })).toBeNull(); // especial sem mini
    expect(precoOficialPorId(fonte, "border-cheddar", { tamanho: "MINI" })).toBeNull();
    expect(precoOficialPorId(fonte, "flavor-calabresa")).toBeNull(); // por tamanho sem tamanho
    expect(precoOficialPorId(fonte, "pizza:G")).toBeNull(); // ID legado não existe na fonte
    expect(precoOficialPorId(fonte, "nao-existe")).toBeNull();
  });
  it("atualizar o preço numa fonte vale p/ WhatsApp e p/ precoOficialPorId (checkout/cardápio)", () => {
    const fonteNova = montarFontePrecosOficial();
    const item = fonteNova.itens.find((i) => i.id === "flavor-calabresa")!;
    item.precosPorTamanhoCents = { ...item.precosPorTamanhoCents, G: 9999 };
    expect(precoOficialPorId(fonteNova, "flavor-calabresa", { tamanho: "G" })).toBe(9999);
    const r = pergunta("quanto custa a pizza grande de calabresa?", { fonte: fonteNova });
    expect(r?.precoCents).toBe(9999);
    expect(r?.mensagem).toContain("R$ 99,99");
  });
  it("link oficial carrega o código do item", () => {
    expect(linkOficialComCodigo("flavor-calabresa")).toBe(
      "https://chefedapizza.com.br/cardapio?item=flavor-calabresa",
    );
    expect(pergunta("quanto custa a pizza grande de calabresa?")?.link).toContain("?item=flavor-calabresa");
  });
});

describe("pizza: só o item perguntado", () => {
  it("sabor + tamanho: preço exato dele", () => {
    const r = pergunta("quanto custa a pizza grande de calabresa?");
    expect(r?.tipo).toBe("preco");
    expect(r?.precoCents).toBe(4500);
    expect(r?.mensagem).toContain("R$ 45,00");
    expect(r?.mensagem).not.toContain("Mussarela");
  });
  it("só sabor: tamanhos dele com preço de cada um", () => {
    const r = pergunta("quanto custa a pizza de mussarela?");
    expect(r?.tipo).toBe("preco");
    expect(r?.mensagem).toContain("Mini");
    expect(r?.mensagem).toContain("R$ 15,00");
    expect(r?.mensagem).toContain("Família (F)");
    expect(r?.mensagem).toContain("R$ 50,00");
  });
  it("só tamanho: a partir de + pedir o sabor", () => {
    const r = pergunta("quanto custa a pizza grande?");
    expect(r?.mensagem).toContain("a partir de");
    expect(r?.mensagem).toContain("qual sabor");
    // menor G entre os sabores oficiais (Milho G = R$ 40)
    expect(r?.precoCents).toBe(4000);
  });
  it("mini tem preço por sabor, não preço fixo", () => {
    expect(pergunta("quanto custa a pizza mini de milho?")?.precoCents).toBe(1200);
    expect(pergunta("quanto custa a mini de choconinho?")?.precoCents).toBe(2000);
  });
  it("especial não tem mini: avisa e mostra o menor tamanho dela", () => {
    const r = pergunta("quanto custa a pizza mini de portuguesa?");
    expect(r?.tipo).toBe("confirmacao");
    expect(r?.mensagem).toContain("não tem no tamanho Mini");
    expect(r?.mensagem).toContain("R$ 38,00"); // P da Portuguesa
  });
  it("metade mesma categoria: maior preço", () => {
    // Calabresa G 45 e Frango G 45 (tradicionais) -> 45; Milho G 40 + Calabresa G 45 -> 45
    expect(precoMetadeCents(fonte, "flavor-milho", "flavor-calabresa", "G")).toBe(4500);
    const r = pergunta("quanto custa a pizza grande meio a meio milho e calabresa?");
    expect(r?.precoCents).toBe(4500);
  });
  it("metade categorias diferentes: média dos dois", () => {
    // Calabresa (tradicional) G 45 + Portuguesa (especial) G 53 -> média 49
    expect(precoMetadeCents(fonte, "flavor-calabresa", "flavor-portuguesa", "G")).toBe(4900);
    const r = pergunta("quanto é a pizza grande metade calabresa metade portuguesa?");
    expect(r?.precoCents).toBe(4900);
  });
  it("mini não é meio a meio", () => {
    const r = pergunta("quanto custa a pizza mini meio a meio calabresa e frango?");
    expect(r?.tipo).toBe("confirmacao");
    expect(r?.mensagem).toContain("um sabor só");
    expect(precoMetadeCents(fonte, "flavor-calabresa", "flavor-frango", "MINI")).toBeNull();
  });
  it("dois sabores sem sinal de metade: confirma antes do preço", () => {
    const r = pergunta("quanto custa a pizza grande de calabresa e frango?");
    expect(r?.tipo).toBe("confirmacao");
    expect(r?.precoCents).toBeUndefined();
  });
});

describe("borda e adicional de pizza", () => {
  it("borda por tamanho, nunca zero", () => {
    const r = pergunta("quanto custa a borda de catupiry original na pizza grande?");
    expect(r?.precoCents).toBe(1500);
  });
  it("borda sozinha: preço em cada tamanho e aviso da mini", () => {
    const r = pergunta("quanto custa a borda de cheddar?");
    expect(r?.mensagem).toContain("Pizza Pequena (P)");
    expect(r?.mensagem).toContain("R$ 10,00");
    expect(r?.mensagem).toContain("Na Mini não tem");
  });
  it("pizza com borda: total discriminado", () => {
    const r = pergunta("quanto custa a pizza grande de calabresa com borda de cheddar?");
    expect(r?.precoCents).toBe(4500 + 1000);
    expect(r?.mensagem).toContain("R$ 55,00");
  });
  it("pizza com adicional: preço do adicional pelo tamanho", () => {
    const r = pergunta("quanto custa a pizza família de mussarela com adicional de bacon?");
    expect(r?.precoCents).toBe(5000 + 1200);
  });
  it("mini com borda: avisa que não tem, não cobra zero escondido", () => {
    const r = pergunta("quanto custa a pizza mini de calabresa com borda de cheddar?");
    expect(r?.tipo).toBe("confirmacao");
    expect(r?.mensagem).toContain("Mini não tem borda");
    expect(r?.precoCents).toBe(1500);
  });
});

describe("macarronada", () => {
  it("tipo + tamanho G/M/P/PP", () => {
    expect(pergunta("quanto custa a macarronada de carne G?")?.precoCents).toBe(5000);
    expect(pergunta("quanto custa a macarronada de frango PP?")?.precoCents).toBe(1700);
    expect(pergunta("quanto é a macarronada de carne tamanho M?")?.precoCents).toBe(4000);
  });
  it("só o tipo: tamanhos dele", () => {
    const r = pergunta("quanto custa a macarronada de frango?");
    expect(r?.mensagem).toContain("PP");
    expect(r?.mensagem).toContain("R$ 55,00");
  });
  it("sem tipo: confirma, não vira carne em silêncio", () => {
    const r = pergunta("quanto custa a macarronada?");
    expect(r?.tipo).toBe("confirmacao");
    expect(r?.precoCents).toBeUndefined();
  });
  it("pequena ambígua entre P e PP: confirma", () => {
    const r = pergunta("quanto custa a macarronada de carne pequena?");
    expect(r?.tipo).toBe("confirmacao");
    expect(r?.mensagem).toContain("P ou PP");
  });
  it("adicional bacon soma; bacon+ovo juntos não soma os dois (máx 1)", () => {
    expect(pergunta("quanto custa a macarronada de carne G com adicional de bacon?")?.precoCents).toBe(6000);
    const r = pergunta("quanto custa a macarronada de carne G com bacon e ovo?");
    expect(r?.tipo).toBe("confirmacao");
    expect(r?.mensagem).toContain("um só");
    expect(r?.precoCents).toBe(5000); // sem adicional, nunca 7000
  });
});

describe("produto simples, calzone, pastel, hambúrguer, suco, vitamina, bebida", () => {
  it("calzone preço por sabor; sem sabor pede o sabor", () => {
    expect(pergunta("quanto custa o calzone de frango?")?.precoCents).toBe(3000);
    expect(pergunta("quanto custa o calzone de carne seca?")?.precoCents).toBe(4000);
    const r = pergunta("quanto custa o calzone?");
    expect(r?.tipo).toBe("confirmacao");
    expect(r?.precoCents).toBeUndefined();
  });
  it("pastel de forno e de feira; pastel sozinho confirma qual", () => {
    expect(pergunta("quanto custa o pastel de forno de frango?")?.precoCents).toBe(2500);
    expect(pergunta("quanto custa o pastel de feira de queijo?")?.precoCents).toBe(800);
    expect(pergunta("quanto custa o pastel?")?.tipo).toBe("confirmacao");
  });
  it("hambúrguer nomeado tem preço; genérico confirma", () => {
    expect(pergunta("quanto custa o x-tudo?")?.precoCents).toBe(2500);
    expect(pergunta("quanto custa o xtudo?")?.precoCents).toBe(2500);
    const r = pergunta("quanto custa o hambúrguer?");
    expect(r?.tipo).toBe("confirmacao");
    expect(r?.precoCents).toBeUndefined();
  });
  it("suco por sabor, com leite soma o acréscimo da fonte", () => {
    expect(pergunta("quanto custa o suco de cajá?")?.precoCents).toBe(800);
    expect(pergunta("quanto custa o suco de cajá com leite?")?.precoCents).toBe(900);
    const r = pergunta("quanto custa o suco?");
    expect(r?.tipo).toBe("confirmacao");
    expect(r?.mensagem).toContain("a partir de");
  });
  it("vitamina preço próprio, sem regra do leite", () => {
    expect(pergunta("quanto custa a vitamina de banana?")?.precoCents).toBe(1000);
    expect(pergunta("quanto custa a vitamina de banana com leite?")?.precoCents).toBe(1000);
  });
  it("bebida com tamanho tem preço; marca sem tamanho confirma", () => {
    expect(pergunta("quanto custa o guaraná 2l?")?.precoCents).toBe(1300);
    expect(pergunta("quanto custa a coca-cola 1l?")?.precoCents).toBe(1100);
    for (const texto of ["quanto custa o guaraná?", "quanto custa a coca?", "quanto custa o refrigerante?"]) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("confirmacao");
      expect(r?.precoCents, texto).toBeUndefined();
    }
  });
  it("quantidade multiplica só o item perguntado", () => {
    expect(pergunta("2 x-tudo quanto custa?")?.precoCents).toBe(5000);
  });
});

describe("erro de escrita, aliases e ambiguidade", () => {
  it("alias atual / erro comum resolve o mesmo item", () => {
    expect(pergunta("quanto custa a pizza grande de calabreza?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza média de mucarela?")?.precoCents).toBe(3800);
    expect(pergunta("quanto custa a pizza grande 4 queijos?")?.precoCents).toBe(5000);
  });
  it("nome mais específico nunca cai para o genérico", () => {
    // Calabresa Suprema (especial) G = 62, não Calabresa G = 45
    expect(pergunta("quanto custa a pizza grande de calabresa suprema?")?.precoCents).toBe(6200);
    // Frango com Requeijão G = 50, não Frango G = 45
    expect(pergunta("quanto custa a pizza grande de frango com requeijão?")?.precoCents).toBe(5000);
  });
  it("nome em mais de um produto sem contexto: confirma antes do preço", () => {
    const r = pergunta("quanto custa a calabresa?");
    expect(r?.tipo).toBe("confirmacao");
    expect(r?.precoCents).toBeUndefined();
  });
  it("erro de escrita sem alias: confirma o item antes do preço", () => {
    const r = pergunta("quanto custa a pizza grande de portugeza?");
    expect(r?.tipo).toBe("confirmacao");
    expect(r?.mensagem).toContain("Portuguesa");
    expect(r?.precoCents).toBeUndefined();
  });
  it("item que não existe: não inventa preço", () => {
    const r = pergunta("quanto custa o sushi?");
    expect(r?.tipo).toBe("nao_reconhecido");
    expect(r?.precoCents).toBeUndefined();
    expect(r?.mensagem).not.toContain("R$");
  });
});

describe("esgotado por ID", () => {
  it("sabor esgotado avisa indisponível + alternativa + link", () => {
    const r = pergunta("quanto custa a pizza grande de calabresa?", { esgotadosIds: ["flavor-calabresa"] });
    expect(r?.tipo).toBe("indisponivel");
    expect(r?.mensagem).toContain("indisponível");
    expect(r?.mensagem).toContain("Que tal");
    expect(r?.precoCents).toBeUndefined();
    expect(r?.link).toContain("?item=flavor-calabresa");
  });
  it("bebida esgotada não fura", () => {
    const r = pergunta("quanto custa o guaraná 2l?", { esgotadosIds: new Set(["bebida-guarana-2l"]) });
    expect(r?.tipo).toBe("indisponivel");
  });
  it("só tamanho com todos esgotados nesse tamanho: indisponível", () => {
    const todos = fonte.itens.filter((i) => i.tipo === "pizza_sabor").map((i) => i.id);
    const r = pergunta("quanto custa a pizza grande?", { esgotadosIds: todos });
    expect(r?.tipo).toBe("indisponivel");
  });
});

const promoValida: PromocaoOficial = {
  id: "promo-teste",
  ativa: true,
  titulo: "Pizza G de Calabresa + Guaraná 2L",
  tipo: "combo_fixed_price",
  itens: [
    { itemId: "flavor-calabresa", quantidade: 1, tamanho: "G" },
    { itemId: "bebida-guarana-2l", quantidade: 1 },
  ],
  precoPromocionalCents: 4990,
};
const agora = new Date("2026-12-31T12:00:00-03:00");

describe("promoção só vigente, por ID e preço oficial", () => {
  it("válida: original recalculado da fonte (45 + 13)", () => {
    expect(validarPromocaoOficial(fonte, promoValida)).toEqual([]);
    expect(precoFinalPromocaoCents(fonte, promoValida)).toBe(4990);
    const publicas = promocoesPublicasOficiais(fonte, [promoValida], [], agora);
    expect(publicas).toHaveLength(1);
    expect(publicas[0].precoOriginalCents).toBe(5800);
  });
  it("ID legado de promoção é inválido", () => {
    const legada = { ...promoValida, itens: [{ itemId: "pizza:G", quantidade: 1 }] };
    expect(validarPromocaoOficial(fonte, legada).length).toBeGreaterThan(0);
    expect(promocoesPublicasOficiais(fonte, [legada], [], agora)).toHaveLength(0);
  });
  it("pizza sem sabor/tamanho, preço >= oficial e janela invertida são inválidos", () => {
    expect(validarPromocaoOficial(fonte, { ...promoValida, itens: [{ itemId: "flavor-calabresa", quantidade: 1 }] }).length).toBeGreaterThan(0);
    expect(validarPromocaoOficial(fonte, { ...promoValida, precoPromocionalCents: 5800 }).length).toBeGreaterThan(0);
    expect(validarPromocaoOficial(fonte, { ...promoValida, comecaEm: "2027-01-02", terminaEm: "2027-01-01" }).length).toBeGreaterThan(0);
  });
  it("inativa, fora da janela ou com item esgotado não aparece", () => {
    expect(promocoesPublicasOficiais(fonte, [{ ...promoValida, ativa: false }], [], agora)).toHaveLength(0);
    expect(promocoesPublicasOficiais(fonte, [{ ...promoValida, terminaEm: "2026-12-30T00:00:00-03:00" }], [], agora)).toHaveLength(0);
    expect(promocoesPublicasOficiais(fonte, [promoValida], ["bebida-guarana-2l"], agora)).toHaveLength(0);
  });
  it("buy_get_free: final é o oficial dos principais, brinde por ID", () => {
    const promo: PromocaoOficial = {
      id: "promo-brinde",
      ativa: true,
      titulo: "Pizza G Mussarela com Guaraná Lata grátis",
      tipo: "buy_get_free",
      itens: [{ itemId: "flavor-mussarela", quantidade: 1, tamanho: "G" }],
      gratis: [{ itemId: "bebida-guarana-lata", quantidade: 1 }],
    };
    expect(validarPromocaoOficial(fonte, promo)).toEqual([]);
    expect(precoFinalPromocaoCents(fonte, promo)).toBe(4500);
    const r = pergunta("tem promoção hoje?", { promocoes: [promo], agora });
    expect(r?.tipo).toBe("promocao");
    expect(r?.mensagem).toContain("grátis: Guaraná Lata");
  });
  it("sem promoção vigente diz que não tem, nunca inventa", () => {
    const r = pergunta("tem promoção hoje?", { promocoes: [], agora });
    expect(r?.tipo).toBe("sem_promocao");
    expect(r?.mensagem).toContain("não temos promoção ativa");
    expect(r?.mensagem).not.toContain("R$");
  });
  it("promoção de outro item não é oferecida como se fosse do perguntado", () => {
    const r = pergunta("a pizza de portuguesa tá em promoção?", { promocoes: [promoValida], agora });
    expect(r?.tipo).toBe("sem_promocao");
  });
  it("promoção vigente aparece com preço oficial e promocional", () => {
    const r = pergunta("tem alguma promoção?", { promocoes: [promoValida], agora });
    expect(r?.tipo).toBe("promocao");
    expect(r?.mensagem).toContain("R$ 49,90");
    expect(r?.mensagem).toContain("de R$ 58,00");
  });
});

describe("cupom não existe", () => {
  it("responde sem cupom ativo, sem inventar código", () => {
    const r = pergunta("tem cupom de desconto?", { promocoes: [promoValida], agora });
    expect(r?.tipo).toBe("cupom");
    expect(r?.mensagem).toContain("não temos cupom ativo");
  });
});

// Frases exatas da sonda da auditoria independente (2026-12-31): cada furo
// achado fora da suíte vira teste aqui.
describe("auditoria: borda + adicional somam, sem nome confirma", () => {
  it("borda + adicional juntos: soma os dois, discriminado", () => {
    const r = pergunta("quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon?");
    expect(r?.tipo).toBe("preco");
    expect(r?.precoCents).toBe(4500 + 1000 + 1000);
    expect(r?.mensagem).toContain("R$ 65,00");
    expect(r?.mensagem).toContain("borda de Cheddar");
    expect(r?.mensagem).toContain("adicional de Bacon");
  });
  it("dois adicionais somam os dois", () => {
    const r = pergunta("quanto custa a pizza grande de calabresa com adicional de bacon e calabresa?");
    expect(r?.precoCents).toBe(4500 + 1000 + 900);
    expect(r?.mensagem).toContain("R$ 64,00");
  });
  it("duas bordas: confirma qual, nunca só a primeira", () => {
    const r = pergunta("quanto custa a pizza grande de calabresa com borda de cheddar e borda de catupiry original?");
    expect(r?.tipo).toBe("confirmacao");
    expect(r?.precoCents).toBeUndefined();
    expect(r?.mensagem).toContain("duas bordas");
  });
  it("'com borda' sem nome junto da pizza: confirma antes do preço", () => {
    const r = pergunta("quanto custa a pizza grande de calabresa com borda?");
    expect(r?.tipo).toBe("confirmacao");
    expect(r?.precoCents).toBeUndefined();
    expect(r?.mensagem).toContain("borda de qual?");
    expect(r?.mensagem).not.toContain("R$ 45,00");
  });
  it("'com adicional' sem nome: confirma, nunca herda o sabor da pizza", () => {
    const r = pergunta("quanto custa a pizza grande de calabresa com adicional?");
    expect(r?.tipo).toBe("confirmacao");
    expect(r?.precoCents).toBeUndefined();
    expect(r?.mensagem).toContain("adicional de qual?");
    expect(r?.mensagem).not.toContain("R$ 54,00");
  });
  it("borda nomeada + adicional sem nome: confirma o adicional", () => {
    const r = pergunta("quanto custa a pizza grande de calabresa com borda de cheddar e adicional?");
    expect(r?.tipo).toBe("confirmacao");
    expect(r?.precoCents).toBeUndefined();
    expect(r?.mensagem).toContain("adicional de qual?");
  });
  it("adicional nomeado com o mesmo nome do sabor soma certo", () => {
    const r = pergunta("quanto custa a pizza grande de calabresa com adicional de calabresa?");
    expect(r?.precoCents).toBe(4500 + 900);
  });
  it("extras sozinhos somam todos no tamanho citado", () => {
    const r = pergunta("quanto custa o adicional de bacon e calabresa na pizza grande?");
    expect(r?.precoCents).toBe(1000 + 900);
  });
  it("pizza sem sabor com borda nomeada: 'a partir de' já com a borda", () => {
    const r = pergunta("quanto custa a pizza grande com borda de cheddar?");
    expect(r?.precoCents).toBe(4000 + 1000);
    expect(r?.mensagem).toContain("qual sabor");
  });
  it("borda citada antes do sabor não apaga a pizza", () => {
    const r = pergunta("quanto custa a borda de cheddar na pizza grande de calabresa?");
    expect(r?.tipo).toBe("preco");
    expect(r?.precoCents).toBe(4500 + 1000);
    expect(r?.mensagem).toContain("Calabresa");
  });
});

describe("auditoria: plural e quantidade fora do início", () => {
  it("'quanto custa 2 pizzas grandes...' multiplica certo", () => {
    const r = pergunta("quanto custa 2 pizzas grandes de calabresa?");
    expect(r?.tipo).toBe("preco");
    expect(r?.precoCents).toBe(2 * 4500);
    expect(r?.mensagem).toContain("2x");
  });
  it("'duas pizzas grandes...' multiplica certo", () => {
    expect(pergunta("quanto custa duas pizzas grandes de calabresa?")?.precoCents).toBe(2 * 4500);
  });
  it("quantidade no início com plural também", () => {
    expect(pergunta("2 pizzas grandes de calabresa quanto custa?")?.precoCents).toBe(2 * 4500);
  });
  it("plural de tamanho sem quantidade lê o tamanho", () => {
    expect(pergunta("quanto custa pizzas médias de mussarela?")?.precoCents).toBe(3800);
    expect(pergunta("quanto custa 2 macarronadas de carne G?")?.precoCents).toBe(2 * 5000);
  });
});

describe("auditoria: metade com 3 sabores e segundo item", () => {
  it("metade com 3 sabores confirma, o terceiro não some", () => {
    const r = pergunta("quanto custa a pizza grande metade calabresa metade mussarela metade portuguesa?");
    expect(r?.tipo).toBe("confirmacao");
    expect(r?.precoCents).toBeUndefined();
    expect(r?.mensagem).toContain("2 sabores");
    expect(r?.mensagem).toContain("Portuguesa");
  });
  it("pizza + macarronada juntos: confirma, não responde um só", () => {
    const r = pergunta("pizza grande de calabresa e a macarronada de carne G, quanto custa?");
    expect(r?.tipo).toBe("confirmacao");
    expect(r?.precoCents).toBeUndefined();
    expect(r?.mensagem).toContain("macarronada");
  });
  it("macarronada de carne e a de frango: confirma, a segunda não some", () => {
    const r = pergunta("quanto custa a macarronada de carne e a de frango tamanho G?");
    expect(r?.tipo).toBe("confirmacao");
    expect(r?.precoCents).toBeUndefined();
    expect(r?.mensagem).toContain("Frango");
  });
  it("metade com borda + adicional soma tudo", () => {
    const r = pergunta("quanto custa a pizza grande metade calabresa metade portuguesa com borda de cheddar e adicional de bacon?");
    expect(r?.precoCents).toBe(4900 + 1000 + 1000);
  });
  it("pizza + bebida nomeada juntos: confirma, a bebida não some", () => {
    const r = pergunta("quanto custa a pizza grande de calabresa e um guaraná 2l?");
    expect(r?.tipo).toBe("confirmacao");
    expect(r?.precoCents).toBeUndefined();
  });
  it("macarronada sem tamanho com bacon: lista já com o adicional", () => {
    const r = pergunta("quanto custa a macarronada de carne com bacon?");
    expect(r?.tipo).toBe("preco");
    expect(r?.mensagem).toContain("adicional de bacon");
    expect(r?.mensagem).toContain("R$ 60,00"); // G 50 + bacon 10
  });
});

describe("auditoria: tudo esgotado não inventa preço", () => {
  it("suco genérico com todos esgotados: indisponível, sem Infinity", () => {
    const todosSucos = fonte.itens.filter((i) => i.tipo === "suco").map((i) => i.id);
    const r = pergunta("quanto custa o suco?", { esgotadosIds: todosSucos });
    expect(r?.tipo).toBe("indisponivel");
    expect(r?.precoCents).toBeUndefined();
    expect(r?.mensagem).not.toContain("Infinity");
    expect(r?.mensagem).not.toContain("R$");
  });
  it("calzone e pastel com tudo esgotado: indisponível", () => {
    const calzones = fonte.itens.filter((i) => i.tipo === "calzone").map((i) => i.id);
    expect(pergunta("quanto custa o calzone?", { esgotadosIds: calzones })?.tipo).toBe("indisponivel");
    const pasteis = fonte.itens.filter((i) => i.tipo === "pastel_feira").map((i) => i.id);
    const r = pergunta("quanto custa o pastel de feira?", { esgotadosIds: pasteis });
    expect(r?.tipo).toBe("indisponivel");
    expect(r?.precoCents).toBeUndefined();
  });
});

describe("auditoria: promoção malformada nunca vira R$ NaN", () => {
  it("preço promocional NaN é inválido e não aparece", () => {
    const promo = { ...promoValida, precoPromocionalCents: NaN };
    expect(validarPromocaoOficial(fonte, promo).length).toBeGreaterThan(0);
    expect(promocoesPublicasOficiais(fonte, [promo], [], agora)).toHaveLength(0);
    const r = pergunta("tem promoção hoje?", { promocoes: [promo], agora });
    expect(r?.tipo).toBe("sem_promocao");
    expect(r?.mensagem).not.toContain("NaN");
  });
  it("centavo quebrado e desconto quebrado são inválidos", () => {
    expect(validarPromocaoOficial(fonte, { ...promoValida, precoPromocionalCents: 1000.5 }).length).toBeGreaterThan(0);
    const descontoQuebrado: PromocaoOficial = {
      ...promoValida,
      tipo: "product_discount",
      precoPromocionalCents: undefined,
      descontoCents: 10.5,
    };
    expect(validarPromocaoOficial(fonte, descontoQuebrado).length).toBeGreaterThan(0);
    expect(promocoesPublicasOficiais(fonte, [descontoQuebrado], [], agora)).toHaveLength(0);
  });
  it("null na lista de promoções não derruba a resposta", () => {
    const lista = [null, promoValida] as unknown as PromocaoOficial[];
    expect(promocoesPublicasOficiais(fonte, lista, [], agora)).toHaveLength(1);
    const r = pergunta("tem promoção hoje?", { promocoes: lista, agora });
    expect(r?.tipo).toBe("promocao");
    expect(r?.mensagem).toContain("R$ 49,90");
    expect(validarPromocaoOficial(fonte, null as unknown as PromocaoOficial).length).toBeGreaterThan(0);
  });
});

// Frases exatas da sonda da reauditoria (2026-12-31): negação era lida
// como pedido e cobrava em silêncio. Cada frase vira teste aqui.
describe("reauditoria: negação nunca vira pedido", () => {
  it("'sem borda de cheddar' é a pizza pura, sem cobrar a borda recusada", () => {
    const r = pergunta("quanto custa a pizza grande de calabresa sem borda de cheddar?");
    expect(r?.tipo).toBe("preco");
    expect(r?.precoCents).toBe(4500);
    expect(r?.mensagem).toContain("R$ 45,00");
    expect(r?.mensagem).not.toContain("borda");
  });
  it("'sem adicional de bacon' é a pizza pura", () => {
    const r = pergunta("quanto custa a pizza grande de calabresa sem adicional de bacon?");
    expect(r?.precoCents).toBe(4500);
    expect(r?.mensagem).not.toContain("adicional");
  });
  it("extra positivo + outro negado soma só o positivo", () => {
    const r = pergunta("quanto custa a pizza grande de calabresa com borda de cheddar, sem adicional de bacon?");
    expect(r?.precoCents).toBe(4500 + 1000);
    expect(r?.mensagem).toContain("R$ 55,00");
    expect(r?.mensagem).not.toContain("Bacon");
    const invertido = pergunta("quanto custa a pizza grande de calabresa sem borda de cheddar e com adicional de bacon?");
    expect(invertido?.precoCents).toBe(4500 + 1000);
    expect(invertido?.mensagem).toContain("adicional de Bacon");
    expect(invertido?.mensagem).not.toContain("Cheddar");
  });
  it("'não quero borda de cheddar' antes da pergunta não cobra a borda", () => {
    const r = pergunta("não quero borda de cheddar, quanto custa a pizza grande de calabresa?");
    expect(r?.tipo).toBe("preco");
    expect(r?.precoCents).toBe(4500);
  });
  it("macarronada 'sem bacon' / 'sem adicional de bacon' não soma o adicional", () => {
    expect(pergunta("quanto custa a macarronada de carne G sem bacon?")?.precoCents).toBe(5000);
    expect(pergunta("quanto custa a macarronada de carne G sem adicional de bacon?")?.precoCents).toBe(5000);
    // Bacon positivo + ovo negado: soma só o bacon, sem confirmar os dois.
    expect(pergunta("quanto custa a macarronada de carne G com bacon e sem ovo?")?.precoCents).toBe(6000);
    expect(pergunta("quanto custa a macarronada de carne G sem ovo, com bacon?")?.precoCents).toBe(6000);
  });
  it("'pizza grande sem calabresa' nunca escolhe o sabor negado", () => {
    const r = pergunta("quanto custa a pizza grande sem calabresa?");
    expect(r?.precoCents).toBe(4000); // "a partir de" da Grande, não os 45 da calabresa
    expect(r?.mensagem).toContain("a partir de");
    expect(r?.mensagem).toContain("qual sabor");
    expect(r?.mensagem).not.toContain("Calabresa");
  });
  it("sabor positivo com outro negado precifica o positivo", () => {
    expect(pergunta("quanto custa a pizza grande de mussarela sem calabresa?")?.precoCents).toBe(4500);
    const r = pergunta("quanto custa a pizza grande sem calabresa, de mussarela?");
    expect(r?.precoCents).toBe(4500);
    expect(r?.mensagem).toContain("Mussarela");
  });
  it("'sem borda'/'sem adicional' sem nome é pizza pura, preço direto", () => {
    for (const texto of [
      "quanto custa a pizza grande de calabresa sem borda?",
      "quanto custa a pizza grande de calabresa sem adicional?",
      "quanto custa a pizza grande de calabresa sem borda e sem adicional?",
      "não quero borda, quanto custa só a pizza grande de calabresa?",
    ]) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(4500);
      expect(r?.mensagem, texto).not.toContain("de qual?");
    }
  });
  it("metade com extra negado precifica a metade pura", () => {
    const r = pergunta("quanto custa a pizza grande metade calabresa metade portuguesa sem borda de cheddar?");
    expect(r?.precoCents).toBe(4900);
  });
  it("adicional negado com o mesmo nome do sabor não apaga o sabor", () => {
    const r = pergunta("quanto custa a pizza grande de calabresa sem adicional de calabresa?");
    expect(r?.precoCents).toBe(4500);
    expect(r?.mensagem).toContain("Calabresa");
  });
  it("negação depois do extra também não cobra", () => {
    expect(pergunta("quanto custa a pizza grande de calabresa com borda de cheddar não quero?")?.precoCents).toBe(4500);
    expect(pergunta("borda de cheddar não, quanto custa a pizza grande de calabresa?")?.precoCents).toBe(4500);
  });
  it("'sem leite' do suco continua certo e 'com leite' continua somando", () => {
    const sem = pergunta("quanto custa o suco de cajá sem leite?");
    expect(sem?.precoCents).toBe(800);
    expect(sem?.mensagem).toContain("sem leite");
    expect(pergunta("quanto custa o suco de cajá com leite?")?.precoCents).toBe(900);
  });
  it("negação sem alvo de preço não apaga a pergunta", () => {
    expect(pergunta("sem dúvida, quanto custa a pizza grande de calabresa?")?.precoCents).toBe(4500);
    expect(pergunta("tira uma dúvida: quanto custa a pizza grande de calabresa?")?.precoCents).toBe(4500);
  });
  it("flag desligada continua devolvendo null mesmo com negação", () => {
    expect(responderPrecoWhatsApp("quanto custa a pizza grande de calabresa sem borda de cheddar?")).toBeNull();
  });
});

describe("reauditoria: menores junto da correção", () => {
  it("'meia/meia' é metade e precifica a metade", () => {
    expect(pergunta("quanto custa a pizza grande meia calabresa meia portuguesa?")?.precoCents).toBe(4900);
    expect(pergunta("quanto custa a pizza grande meia calabresa e meia portuguesa?")?.precoCents).toBe(4900);
  });
  it("quantidade zero confirma, nunca vira 1", () => {
    const r = pergunta("quanto custa 0 pizzas grandes de calabresa?");
    expect(r?.tipo).toBe("confirmacao");
    expect(r?.precoCents).toBeUndefined();
    expect(r?.mensagem).toContain("Quantidade zero");
    expect(pergunta("quanto custa zero pizzas grandes de calabresa?")?.tipo).toBe("confirmacao");
  });
});

describe("reauditoria: variantes da sonda própria", () => {
  it("'não precisa de borda de cheddar' não cobra a borda", () => {
    expect(pergunta("não precisa de borda de cheddar, quanto custa a pizza grande de calabresa?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa nem borda nem adicional?")?.precoCents).toBe(4500);
  });
  it("dois tamanhos citados confirma, nunca escolhe um em silêncio", () => {
    const r = pergunta("quanto custa a pizza grande ou média de calabresa?");
    expect(r?.tipo).toBe("confirmacao");
    expect(r?.precoCents).toBeUndefined();
    expect(r?.mensagem).toContain("dois tamanhos");
  });
});

// Frases exatas da sonda da reauditoria 2 (2026-12-31): quantidade e
// extra precificados errados em silêncio. Cada frase vira teste aqui.
describe("reauditoria 2: quantidade acima de dez, dúzia, decimal, negativa", () => {
  it("por extenso acima de dez multiplica certo, nunca vira 1", () => {
    expect(pergunta("quanto custa onze pizzas grandes de calabresa?")?.precoCents).toBe(11 * 4500);
    expect(pergunta("quanto custa doze pizzas grandes de calabresa?")?.precoCents).toBe(12 * 4500);
    expect(pergunta("quanto custa quinze pizzas grandes de calabresa?")?.precoCents).toBe(15 * 4500);
    expect(pergunta("quanto custa vinte pizzas grandes de calabresa?")?.precoCents).toBe(20 * 4500);
    expect(pergunta("quanto custa vinte e duas pizzas grandes de calabresa?")?.precoCents).toBe(22 * 4500);
    // Regressões: dez por extenso e 12 em algarismo já estavam certos.
    expect(pergunta("quanto custa dez pizzas grandes de calabresa?")?.precoCents).toBe(10 * 4500);
    expect(pergunta("quanto custa 12 pizzas grandes de calabresa?")?.precoCents).toBe(12 * 4500);
  });
  it("dúzia multiplica certo", () => {
    expect(pergunta("quanto custa uma dúzia de pizzas grandes de calabresa?")?.precoCents).toBe(12 * 4500);
    expect(pergunta("quanto custa duas dúzias de pizzas grandes de calabresa?")?.precoCents).toBe(24 * 4500);
    expect(pergunta("quanto custa meia dúzia de pizzas grandes de calabresa?")?.precoCents).toBe(6 * 4500);
  });
  it("quantidade decimal confirma, nunca vira 5", () => {
    for (const texto of [
      "quanto custa 1,5 pizza grande de calabresa?",
      "quanto custa 2,5 pizzas grandes de calabresa?",
      "quanto custa 2.5 pizzas grandes de calabresa?",
    ]) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("confirmacao");
      expect(r?.precoCents, texto).toBeUndefined();
    }
    // Decimal de tamanho não é quantidade: guaraná 1,5L tem preço próprio.
    expect(pergunta("quanto custa o guaraná 1,5l?")?.precoCents).toBe(1100);
  });
  it("quantidade negativa confirma, nunca vira positiva", () => {
    const r = pergunta("quanto custa -2 pizzas grandes de calabresa?");
    expect(r?.tipo).toBe("confirmacao");
    expect(r?.precoCents).toBeUndefined();
  });
});

describe("reauditoria 2: quantidade de extra nunca é cobrada como um só", () => {
  it("'2 adicionais' / 'adicional 2x' / 'adicional duplo' / 'duas bordas' confirmam", () => {
    for (const texto of [
      "quanto custa a pizza grande de calabresa com 2 adicionais de bacon?",
      "quanto custa a pizza grande de calabresa com adicional de bacon 2x?",
      "quanto custa a pizza grande de calabresa com adicional duplo de bacon?",
      "quanto custa a pizza grande de calabresa com duas bordas de cheddar?",
    ]) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("confirmacao");
      expect(r?.precoCents, texto).toBeUndefined();
      expect(r?.mensagem, texto).toContain("extra dobrado");
    }
  });
  it("quantidade da pizza com extra continua multiplicando a pizza inteira", () => {
    expect(pergunta("quanto custa 2 pizzas grandes de calabresa com borda de cheddar?")?.precoCents).toBe(2 * 5500);
    expect(pergunta("quanto custa 2x pizza grande de calabresa com borda de cheddar?")?.precoCents).toBe(2 * 5500);
  });
});

describe("reauditoria 2: segundo extra desconhecido não some atrás do válido", () => {
  it("'adicional de bacon e adicional de sushi' confirma listando os adicionais", () => {
    const r = pergunta("quanto custa a pizza grande de calabresa com adicional de bacon e adicional de sushi?");
    expect(r?.tipo).toBe("confirmacao");
    expect(r?.precoCents).toBeUndefined();
    expect(r?.mensagem).toContain("adicional de qual?");
  });
  it("'borda de cheddar e borda de catupiry' (nome parcial) confirma listando as bordas", () => {
    const r = pergunta("quanto custa a pizza grande de calabresa com borda de cheddar e borda de catupiry?");
    expect(r?.tipo).toBe("confirmacao");
    expect(r?.precoCents).toBeUndefined();
    expect(r?.mensagem).toContain("borda de qual?");
    expect(r?.mensagem).toContain("Catupiry Original");
  });
  it("continuação desconhecida sem repetir o comando também confirma", () => {
    expect(pergunta("quanto custa a pizza grande de calabresa com adicional de bacon e sushi?")?.tipo).toBe("confirmacao");
    expect(pergunta("quanto custa a macarronada de carne G com adicional de bacon e adicional de sushi?")?.tipo).toBe("confirmacao");
  });
  it("extras válidos juntos continuam somando", () => {
    expect(
      pergunta("quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon?")?.precoCents,
    ).toBe(6500);
    expect(pergunta("quanto custa a pizza grande de calabresa com adicional de bacon e calabresa?")?.precoCents).toBe(6400);
  });
});

describe("reauditoria 2: contradição positivo + negado confirma qual vale", () => {
  it("extra pedido e recusado na mesma frase, nas duas ordens", () => {
    for (const texto of [
      "quanto custa a pizza grande de calabresa com borda de cheddar, sem cheddar?",
      "quanto custa a pizza grande de calabresa sem cheddar, com borda de cheddar?",
      "quanto custa a pizza grande de calabresa com adicional de bacon sem bacon?",
      "quanto custa a pizza grande de calabresa sem bacon, com adicional de bacon?",
      "quanto custa a macarronada de carne G com bacon, sem bacon?",
      "quanto custa a macarronada de carne G sem bacon, com bacon?",
      "quanto custa o suco de cajá com leite sem leite?",
      "quanto custa o suco de cajá sem leite com leite?",
    ]) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("confirmacao");
      expect(r?.precoCents, texto).toBeUndefined();
      expect(r?.mensagem, texto).toContain("Qual vale");
    }
  });
  it("papel diferente não é contradição: adicional negado não apaga o sabor", () => {
    expect(pergunta("quanto custa a pizza grande de calabresa sem adicional de calabresa?")?.precoCents).toBe(4500);
    expect(
      pergunta("quanto custa a pizza grande de calabresa com adicional de requeijão cremoso, sem borda de requeijão cremoso?")
        ?.precoCents,
    ).toBe(5000);
  });
  it("flag desligada continua devolvendo null mesmo com quantidade/extra/contradição", () => {
    expect(responderPrecoWhatsApp("quanto custa vinte pizzas grandes de calabresa?")).toBeNull();
    expect(responderPrecoWhatsApp("quanto custa a pizza grande de calabresa com adicional duplo de bacon?")).toBeNull();
    expect(responderPrecoWhatsApp("quanto custa o suco de cajá com leite sem leite?")).toBeNull();
  });
});

// Frases exatas da sonda da reauditoria 3 (2026-12-31): quantidade
// composta de centena parcial/virando 1, extra desconhecido citado
// antes do válido sumindo, autocorreção de tamanho cobrando o
// recusado e segundo item genérico sumindo. Cada frase vira teste aqui.
describe("reauditoria 3: quantidade composta de centena, mil, cento e par", () => {
  it("composta de centena multiplica inteira, nunca só o pedaço final", () => {
    expect(pergunta("quanto custa cento e vinte pizzas grandes de calabresa?")?.precoCents).toBe(120 * 4500);
    expect(pergunta("quanto custa cento e uma pizzas grandes de calabresa?")?.precoCents).toBe(101 * 4500);
    expect(pergunta("quanto custa duzentos e cinquenta pizzas grandes de calabresa?")?.precoCents).toBe(250 * 4500);
    expect(pergunta("quanto custa trezentas e vinte e cinco pizzas grandes de calabresa?")?.precoCents).toBe(325 * 4500);
    expect(pergunta("quanto custa novecentas e noventa e nove pizzas grandes de calabresa?")?.precoCents).toBe(999 * 4500);
  });
  it("centena/mil/cento/par nunca viram 1 em silêncio", () => {
    expect(pergunta("quanto custa duzentas pizzas grandes de calabresa?")?.precoCents).toBe(200 * 4500);
    expect(pergunta("quanto custa um cento de pizzas grandes de calabresa?")?.precoCents).toBe(100 * 4500);
    expect(pergunta("quanto custa uma centena de pizzas grandes de calabresa?")?.precoCents).toBe(100 * 4500);
    expect(pergunta("quanto custa meio cento de pizzas grandes de calabresa?")?.precoCents).toBe(50 * 4500);
    expect(pergunta("quanto custa uma dezena de pizzas grandes de calabresa?")?.precoCents).toBe(10 * 4500);
    expect(pergunta("quanto custa um par de pizzas grandes de calabresa?")?.precoCents).toBe(2 * 4500);
    expect(pergunta("quanto custa dois pares de pizzas grandes de calabresa?")?.precoCents).toBe(4 * 4500);
    expect(pergunta("quanto custa três pares de calzones de frango?")?.precoCents).toBe(6 * 3000);
    expect(pergunta("quanto custa três centenas de pizzas grandes de calabresa?")?.precoCents).toBe(300 * 4500);
  });
  it("mil e acima confirma a quantidade, nunca vira 1 nem pedaço", () => {
    for (const texto of [
      "quanto custa mil pizzas grandes de calabresa?",
      "quanto custa mil e duzentas pizzas grandes de calabresa?",
      "quanto custa dois mil pizzas grandes de calabresa?",
    ]) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("confirmacao");
      expect(r?.precoCents, texto).toBeUndefined();
      expect(r?.mensagem, texto).toContain("Me confirma a quantidade");
    }
    expect(pergunta("quanto custa mil pizzas grandes de calabresa?")?.mensagem).toContain("1000");
    expect(pergunta("quanto custa mil e duzentas pizzas grandes de calabresa?")?.mensagem).toContain("1200");
  });
  it("palavra de quantidade sem número fechado confirma, nunca vira 1", () => {
    for (const texto of [
      "quanto custa algumas pizzas grandes de calabresa?",
      "quanto custa várias pizzas grandes de calabresa?",
      "quanto custa muitas pizzas grandes de calabresa?",
      "quanto custa dezenas de pizzas grandes de calabresa?",
      "quanto custa centenas de pizzas grandes de calabresa?",
      "quanto custa pares de pizzas grandes de calabresa?",
      "quanto custa um monte de pizzas grandes de calabresa?",
      "quanto custa um milhão de pizzas grandes de calabresa?",
    ]) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("confirmacao");
      expect(r?.precoCents, texto).toBeUndefined();
    }
  });
});

describe("reauditoria 3: extra desconhecido/parcial antes do válido não some", () => {
  it("desconhecido citado primeiro confirma igual ao citado depois", () => {
    for (const texto of [
      "quanto custa a pizza grande de calabresa com adicional de sushi e bacon?",
      "quanto custa a pizza grande de calabresa com adicional de sushi e calabresa?",
      "quanto custa a pizza grande de calabresa com adicional de bacon e sushi e calabresa?",
      "quanto custa a macarronada de carne G com sushi e bacon?",
      "quanto custa a macarronada de carne G com bacon e sushi?",
    ]) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("confirmacao");
      expect(r?.precoCents, texto).toBeUndefined();
      expect(r?.mensagem, texto).toContain("adicional de qual?");
    }
  });
  it("parcial/desconhecido na borda citado primeiro confirma listando as bordas", () => {
    for (const texto of [
      "quanto custa a pizza grande de calabresa com borda de catupiry e cheddar?",
      "quanto custa a pizza grande de calabresa com borda de sushi e cheddar?",
      "quanto custa a pizza grande de calabresa com sushi e cheddar na borda?",
      "quanto custa a pizza grande de calabresa com catupiry e cheddar na borda?",
    ]) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("confirmacao");
      expect(r?.precoCents, texto).toBeUndefined();
      expect(r?.mensagem, texto).toContain("borda de qual?");
      expect(r?.mensagem, texto).toContain("Catupiry Original");
    }
  });
  it("extras válidos juntos continuam somando (regressão)", () => {
    expect(
      pergunta("quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon?")?.precoCents,
    ).toBe(6500);
    expect(pergunta("quanto custa a pizza grande de calabresa com adicional de bacon e calabresa?")?.precoCents).toBe(6400);
    expect(pergunta("quanto custa a macarronada de carne G com bacon?")?.precoCents).toBe(6000);
  });
});

describe("reauditoria 3: autocorreção confirma qual vale, sem cobrar o recusado", () => {
  it("'grande, não, média/pequena/família' confirma o tamanho", () => {
    for (const texto of [
      "quanto custa a pizza grande de calabresa, não, média?",
      "quanto custa a pizza grande de calabresa, não, pequena?",
      "quanto custa a pizza grande de calabresa, não, família?",
      "quanto custa a pizza grande de calabresa, não, M?",
      "quanto custa a macarronada de carne G, não, M?",
      "quanto custa a macarronada de carne M, não, G?",
    ]) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("confirmacao");
      expect(r?.precoCents, texto).toBeUndefined();
      expect(r?.mensagem, texto).toContain("Qual vale");
    }
    // "quer dizer" já confirmava os dois tamanhos e continua confirmando.
    expect(pergunta("quanto custa a pizza média de calabresa, quer dizer, grande?")?.tipo).toBe("confirmacao");
  });
  it("autocorreção de sabor/extra também confirma", () => {
    expect(pergunta("quanto custa a pizza grande de calabresa, não, mussarela?")?.tipo).toBe("confirmacao");
    expect(
      pergunta("quanto custa a pizza grande de calabresa com borda de cheddar, não, borda de catupiry original?")?.tipo,
    ).toBe("confirmacao");
  });
  it("recusa de verdade continua precificando o positivo (regressão)", () => {
    expect(pergunta("quanto custa a pizza grande de calabresa sem média?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa, não quero média?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa sem borda de cheddar?")?.precoCents).toBe(4500);
    expect(pergunta("não quero borda de cheddar, quanto custa a pizza grande de calabresa?")?.precoCents).toBe(4500);
  });
});

describe("reauditoria 3: segundo item genérico não some da conta", () => {
  it("pizza/calzone + refrigerante/bebida confirma um de cada vez", () => {
    for (const texto of [
      "quanto custa a pizza grande de calabresa e um refrigerante?",
      "quanto custa a pizza grande de calabresa e uma bebida?",
      "quanto custa o calzone de frango e um refrigerante?",
      "quanto custa a pizza grande de calabresa e uma coca?",
      "quanto custa a pizza grande de calabresa e um guaraná?",
      "quanto custa a pizza grande de calabresa e um lanche?",
      "quanto custa um refrigerante e uma pizza grande de calabresa?",
      "quanto custa a coxinha de frango e um refrigerante?",
      "quanto custa o x-tudo e um refrigerante?",
    ]) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("confirmacao");
      expect(r?.precoCents, texto).toBeUndefined();
      expect(r?.mensagem, texto).toContain("qual primeiro");
    }
  });
  it("genérico colado no nomeado é o mesmo item; genérico sozinho confirma opções", () => {
    expect(pergunta("quanto custa a bebida guaraná 2l?")?.precoCents).toBe(1300);
    expect(pergunta("quanto custa o refrigerante coca-cola 2l?")?.precoCents).toBe(1500);
    expect(pergunta("quanto custa a coxinha de frango?")?.precoCents).toBe(800);
    expect(pergunta("quanto custa a pizza grande de calabresa sem refrigerante?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa uma bebida?")?.tipo).toBe("confirmacao");
    expect(pergunta("quanto custa um lanche?")?.tipo).toBe("confirmacao");
  });
});

describe("reauditoria 3: menores de mensagem e flag", () => {
  it("lista por tamanho com quantidade diz que é preço de cada uma", () => {
    const r = pergunta("quanto custa 3 pizzas de calabresa?");
    expect(r?.tipo).toBe("preco");
    expect(r?.mensagem).toContain("3x, preço de cada uma");
  });
  it("suco sem dizer leite rotula sem leite no total", () => {
    const r = pergunta("quanto custa 6 sucos de cajá?");
    expect(r?.precoCents).toBe(4800);
    expect(r?.mensagem).toContain("sem leite (com leite +R$ 1,00 cada)");
    expect(pergunta("quanto custa o suco de cajá com leite?")?.precoCents).toBe(900);
  });
  it("flag desligada continua devolvendo null mesmo nas frases da reauditoria 3", () => {
    expect(responderPrecoWhatsApp("quanto custa cento e vinte pizzas grandes de calabresa?")).toBeNull();
    expect(
      responderPrecoWhatsApp("quanto custa a pizza grande de calabresa com adicional de sushi e bacon?"),
    ).toBeNull();
    expect(responderPrecoWhatsApp("quanto custa a pizza grande de calabresa, não, média?")).toBeNull();
    expect(responderPrecoWhatsApp("quanto custa a pizza grande de calabresa e um refrigerante?")).toBeNull();
    expect(PRECOS_WHATSAPP_HABILITADO).toBe(false);
  });
});

// Frases exatas da sonda da reauditoria 4 (2026-12-31): autocorreção de
// quantidade em algarismo cobrando a recusada e perdendo o sabor,
// quantidade comum virando 1, cancelamento do extra cobrando o extra
// e segundo item não reconhecido sumindo. Cada frase vira teste aqui,
// mais variantes vizinhas fora da lista da auditoria.
describe("reauditoria 4: autocorreção de quantidade confirma qual vale", () => {
  it("'2 pizzas..., não, 3?' confirma em algarismo igual por extenso, sem perder o sabor", () => {
    for (const texto of [
      "quanto custa 2 pizzas grandes de calabresa, não, 3?",
      "quanto custa 3 pizzas grandes de calabresa, não, 2?",
      "quanto custa 2 pizzas grandes de calabresa, não, 3 pizzas?",
      "quanto custa duas pizzas grandes de calabresa, não, três?",
      "quanto custa duas pizzas grandes de calabresa, não, 3?",
      "quanto custa 2 pizzas grandes de calabresa, não, três pizzas?",
      "quanto custa 2 pizzas grandes de calabresa, ops, 3?",
      "quanto custa 2 pizzas grandes de calabresa, na verdade 3?",
      "quanto custa 2 pizzas grandes de calabresa, troca pra 3?",
      "em vez de 2, quanto custa 3 pizzas grandes de calabresa?",
    ]) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("confirmacao");
      expect(r?.precoCents, texto).toBeUndefined();
      expect(r?.mensagem, texto).toContain("Qual vale");
      expect(r?.itemIds, texto).toContain("flavor-calabresa");
    }
    expect(pergunta("quanto custa 2 pizzas grandes de calabresa, não, 3?")?.mensagem).toContain("*2* ou *3*");
    // Dois sinais diferentes sem marcador também confirmam.
    expect(pergunta("quanto custa 2 pizzas grandes de calabresa, quantidade: 3?")?.tipo).toBe("confirmacao");
    // Quantidade negada não conta nem conflita.
    expect(pergunta("não quero 3 pizzas, quanto custa 2 pizzas grandes de calabresa?")?.precoCents).toBe(9000);
  });
});

describe("reauditoria 4: quantidade comum multiplica certo, nunca vira 1", () => {
  it("'quantidade: 3' / 'quantidade 3' / '3 vezes' / 'vezes 3' multiplicam", () => {
    for (const texto of [
      "quanto custa a pizza grande de calabresa, quantidade: 3?",
      "quantidade 3, quanto custa a pizza grande de calabresa?",
      "quanto custa a pizza grande de calabresa, quantidade: três?",
      "quanto custa a pizza grande de calabresa, qtd 3?",
      "quanto custa 3 vezes a pizza grande de calabresa?",
      "quanto custa a pizza grande de calabresa vezes 3?",
      "quanto custa a pizza grande de calabresa vezes três?",
      "quanto custa três vezes pizza grande de calabresa?",
    ]) {
      expect(pergunta(texto)?.precoCents, texto).toBe(3 * 4500);
    }
    expect(
      pergunta("quanto custa três vezes a pizza grande de calabresa com borda de cheddar?")?.precoCents,
    ).toBe(3 * 5500);
    expect(pergunta("quanto custa a pizza grande de calabresa, quantidade: 0?")?.tipo).toBe("confirmacao");
    expect(pergunta("quanto custa a pizza grande de calabresa, quantidade 1000?")?.tipo).toBe("confirmacao");
  });
  it("'e mais N iguais' / 'e outra igual' somam; 'e outra' sozinha confirma", () => {
    expect(pergunta("quanto custa uma pizza grande de calabresa e mais duas iguais?")?.precoCents).toBe(3 * 4500);
    expect(pergunta("quanto custa uma pizza grande de calabresa e mais uma igual?")?.precoCents).toBe(2 * 4500);
    expect(pergunta("quanto custa uma pizza grande de calabresa e outra igual?")?.precoCents).toBe(2 * 4500);
    expect(pergunta("quanto custa duas pizzas grandes de calabresa e mais uma igual?")?.precoCents).toBe(3 * 4500);
    expect(pergunta("quanto custa uma pizza grande de calabresa, acrescenta mais duas iguais?")?.precoCents).toBe(3 * 4500);
    expect(pergunta("quanto custa um suco de cajá e mais um igual?")?.precoCents).toBe(2 * 800);
    for (const texto of [
      "quanto custa uma pizza grande de calabresa e outra?",
      "quanto custa uma pizza grande de calabresa e mais uma?",
      "quanto custa a pizza grande de calabresa mais duas?",
      "quanto custa a pizza grande de calabresa, 3?",
    ]) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("confirmacao");
      expect(r?.precoCents, texto).toBeUndefined();
    }
  });
  it("grupo fechado multiplica ('um trio'); grupo sem tamanho confirma", () => {
    expect(pergunta("quanto custa um trio de pizzas grandes de calabresa?")?.precoCents).toBe(3 * 4500);
    expect(pergunta("quanto custa uma dupla de pizzas grandes de calabresa?")?.precoCents).toBe(2 * 4500);
    expect(pergunta("quanto custa dois trios de pizzas grandes de calabresa?")?.precoCents).toBe(6 * 4500);
    expect(pergunta("quanto custa um trio de calzones de frango?")?.precoCents).toBe(3 * 3000);
    for (const texto of [
      "quanto custa um conjunto de pizzas grandes de calabresa?",
      "quanto custa um kit de pizzas grandes de calabresa?",
      "quanto custa trios de pizzas grandes de calabresa?",
    ]) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("confirmacao");
      expect(r?.precoCents, texto).toBeUndefined();
    }
  });
});

describe("reauditoria 4: cancelamento do extra não cobra o extra", () => {
  it("'esquece/desconsidera/ignora/exceto/menos/fora/sem contar a borda' é pizza pura", () => {
    for (const texto of [
      "quanto custa a pizza grande de calabresa, esquece a borda de cheddar?",
      "quanto custa a pizza grande de calabresa, desconsidera a borda de cheddar?",
      "quanto custa a pizza grande de calabresa, ignora a borda de cheddar?",
      "quanto custa a pizza grande de calabresa, exceto a borda de cheddar?",
      "quanto custa a pizza grande de calabresa, menos a borda de cheddar?",
      "quanto custa a pizza grande de calabresa, fora a borda de cheddar?",
      "quanto custa a pizza grande de calabresa, sem contar a borda de cheddar?",
      "quanto custa a pizza grande de calabresa, cancela a borda de cheddar?",
      "quanto custa a pizza grande de calabresa, sem incluir a borda de cheddar?",
      "quanto custa a pizza grande de calabresa, não conta a borda de cheddar?",
      "quanto custa a pizza grande de calabresa, deixa pra lá a borda de cheddar?",
      "quanto custa a pizza grande de calabresa, esquece o cheddar?",
      "quanto custa a pizza grande de calabresa, ignora o adicional de bacon?",
    ]) {
      expect(pergunta(texto)?.precoCents, texto).toBe(4500);
    }
    expect(pergunta("quanto custa a macarronada de carne G, esquece o bacon?")?.precoCents).toBe(5000);
    expect(pergunta("quanto custa a macarronada de carne G, menos o bacon?")?.precoCents).toBe(5000);
    // Positivo contraditório do mesmo extra confirma qual vale.
    const contradicao = pergunta(
      "quanto custa a pizza grande de calabresa com borda de cheddar, esquece a borda de cheddar?",
    );
    expect(contradicao?.tipo).toBe("confirmacao");
    expect(contradicao?.precoCents).toBeUndefined();
    expect(contradicao?.mensagem).toContain("Qual vale");
  });
});

describe("reauditoria 4: segundo item não reconhecido não some (resíduo estrutural)", () => {
  it("'e uma sobremesa/doce/latinha/sorvete/acompanhamento' e 'algo pra beber' confirmam", () => {
    for (const texto of [
      "quanto custa a pizza grande de calabresa e uma sobremesa?",
      "quanto custa a pizza grande de calabresa e um doce?",
      "quanto custa a pizza grande de calabresa e uma latinha?",
      "quanto custa a pizza grande de calabresa e um sorvete?",
      "quanto custa a pizza grande de calabresa e algo pra beber?",
      "quanto custa a pizza grande de calabresa e um acompanhamento?",
      // Variantes vizinhas fora da lista: qualquer posição/construção.
      "quanto custa a pizza grande de calabresa e um pudim?",
      "quanto custa uma sobremesa e uma pizza grande de calabresa?",
      "pudim e pizza grande de calabresa, quanto custa?",
      "quanto custa a pizza grande de calabresa com sobremesa?",
      "quanto custa a pizza grande de calabresa acompanhada de sobremesa?",
      "quanto custa a pizza grande de calabresa junto com um pudim?",
      "quanto custa o calzone de frango e um sorvete?",
      "quanto custa a coxinha de frango e um doce?",
      "quanto custa a pizza grande de calabresa e algo pra comer?",
      "quanto custa a pizza grande de calabresa e um blorfo?",
      "quanto custa a pizza grande de calabresa e uma lata?",
      "quanto custa a pizza grande de calabresa e um queijo?",
    ]) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("confirmacao");
      expect(r?.precoCents, texto).toBeUndefined();
      expect(r?.mensagem, texto).toContain("qual primeiro");
    }
  });
  it("positivos vizinhos continuam precificando (resíduo não apaga contexto)", () => {
    expect(pergunta("quanto custa a pizza grande de calabresa?")?.precoCents).toBe(4500);
    expect(pergunta("boa noite, quanto custa a pizza grande de calabresa por favor?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa pra entregar?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa com entrega?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa sem cebola?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa sem sobremesa?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa, não quero sobremesa?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa caprichada?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande doce de chocolate?")?.precoCents).toBe(5000);
    expect(pergunta("quanto custa o suco de cajá com leite?")?.precoCents).toBe(900);
    expect(pergunta("quanto custa a macarronada de carne G com bacon?")?.precoCents).toBe(6000);
    expect(pergunta("quanto custa a coxinha de frango?")?.precoCents).toBe(800);
    expect(pergunta("quanto custa a bebida guaraná 2l?")?.precoCents).toBe(1300);
    expect(pergunta("quanto custa cento e vinte pizzas grandes de calabresa?")?.precoCents).toBe(120 * 4500);
    // Item desconhecido sozinho continua "não achei", sem preço inventado.
    expect(pergunta("quanto custa o sushi?")?.tipo).toBe("nao_reconhecido");
    expect(pergunta("quanto custa uma sobremesa?")?.tipo).toBe("nao_reconhecido");
  });
  it("flag desligada continua devolvendo null mesmo nas frases da reauditoria 4", () => {
    expect(responderPrecoWhatsApp("quanto custa 2 pizzas grandes de calabresa, não, 3?")).toBeNull();
    expect(responderPrecoWhatsApp("quanto custa a pizza grande de calabresa, quantidade: 3?")).toBeNull();
    expect(
      responderPrecoWhatsApp("quanto custa a pizza grande de calabresa, esquece a borda de cheddar?"),
    ).toBeNull();
    expect(responderPrecoWhatsApp("quanto custa a pizza grande de calabresa e uma sobremesa?")).toBeNull();
    expect(PRECOS_WHATSAPP_HABILITADO).toBe(false);
  });
});

describe("reauditoria 5: quantidade somada com '+' soma, nunca só a base", () => {
  it("'+ N iguais' (algarismo/extenso, qualquer base) soma igual a 'mais N iguais'", () => {
    expect(pergunta("quanto custa a pizza grande de calabresa + 2 iguais?")?.precoCents).toBe(3 * 4500);
    expect(pergunta("quanto custa a pizza grande de calabresa + duas iguais?")?.precoCents).toBe(3 * 4500);
    expect(pergunta("quanto custa a pizza grande de calabresa e + 2 iguais?")?.precoCents).toBe(3 * 4500);
    expect(pergunta("quanto custa a pizza grande de calabresa + 1 igual?")?.precoCents).toBe(2 * 4500);
    expect(pergunta("quanto custa 2 pizzas grandes de calabresa + 1 igual?")?.precoCents).toBe(3 * 4500);
    // Vizinhos que já funcionavam e variantes da mesma construção.
    expect(pergunta("quanto custa a pizza grande de calabresa mais 2 iguais?")?.precoCents).toBe(3 * 4500);
    expect(pergunta("quanto custa a pizza grande de calabresa + outra igual?")?.precoCents).toBe(2 * 4500);
    expect(pergunta("quanto custa a pizza grande de calabresa+2 iguais?")?.precoCents).toBe(3 * 4500);
    expect(pergunta("quanto custa a pizza grande de calabresa + outras duas iguais?")?.precoCents).toBe(3 * 4500);
    expect(pergunta("quanto custa a pizza grande de calabresa + vinte e duas iguais?")?.precoCents).toBe(23 * 4500);
    expect(pergunta("quanto custa o suco de cajá + 2 iguais?")?.precoCents).toBe(3 * 800);
    expect(pergunta("quanto custa a macarronada de carne G + 1 igual?")?.precoCents).toBe(2 * 5000);
    // Com extra, cada igual leva o extra (antes e depois do sinal).
    expect(pergunta("quanto custa a pizza grande de calabresa + 2 iguais com borda de cheddar?")?.precoCents).toBe(3 * 5500);
    expect(pergunta("quanto custa a pizza grande de calabresa com borda de cheddar + 1 igual?")?.precoCents).toBe(2 * 5500);
    expect(pergunta("quanto custa a macarronada de carne G com bacon + duas iguais?")?.precoCents).toBe(3 * 6000);
    // '+' antes do extra nomeado também soma o extra, não some.
    expect(pergunta("quanto custa a pizza grande de calabresa + borda de cheddar?")?.precoCents).toBe(5500);
    expect(pergunta("quanto custa a pizza grande de calabresa + adicional de bacon?")?.precoCents).toBe(5500);
    expect(pergunta("quanto custa a macarronada de carne G + bacon?")?.precoCents).toBe(6000);
  });
  it("sinal de soma sem dono confirma a quantidade, nunca cobra a base calado", () => {
    for (const texto of [
      "quanto custa a pizza grande de calabresa +2?",
      "quanto custa a pizza grande de calabresa + 2?",
      "quanto custa a pizza grande de calabresa + igual?",
      "quanto custa a pizza grande de calabresa + 2 pizzas?",
      // "N iguais" sem sinal de soma também não vira só a base.
      "quanto custa a pizza grande de calabresa 2 iguais?",
      "quanto custa a pizza grande de calabresa duas iguais?",
    ]) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("confirmacao");
      expect(r?.precoCents, texto).toBeUndefined();
    }
  });
});

describe("reauditoria 5: cancelamento com demonstrativo não cobra o extra", () => {
  it("'esquece isso da/do <extra>' e 'esquece essa/esse <extra>' são pizza pura", () => {
    for (const texto of [
      "quanto custa a pizza grande de calabresa, esquece isso da borda de cheddar?",
      "quanto custa a pizza grande de calabresa, desconsidera isso da borda de cheddar?",
      "quanto custa a pizza grande de calabresa, ignora isso da borda de cheddar?",
      "quanto custa a pizza grande de calabresa, cancela isso da borda de cheddar?",
      "quanto custa a pizza grande de calabresa, esquece essa borda de cheddar?",
      "quanto custa a pizza grande de calabresa, esquece isso do adicional de bacon?",
      "quanto custa a pizza grande de calabresa, esquece esse adicional de bacon?",
      "quanto custa a pizza grande de calabresa, esquece essa borda?",
      "quanto custa a pizza grande de calabresa, esquece isso da borda?",
      // Variantes do mesmo verbo/alvo: demonstrativo não desliga nenhum.
      "quanto custa a pizza grande de calabresa, remove isso da borda de cheddar?",
      "quanto custa a pizza grande de calabresa, exclui essa borda de cheddar?",
      "quanto custa a pizza grande de calabresa, tira isso da borda de cheddar?",
      "quanto custa a pizza grande de calabresa, dispensa isso da borda de cheddar?",
      "quanto custa a pizza grande de calabresa, deixa pra lá isso da borda de cheddar?",
      "quanto custa a pizza grande de calabresa, exceto isso da borda de cheddar?",
      "quanto custa a pizza grande de calabresa, menos isso da borda de cheddar?",
      "quanto custa a pizza grande de calabresa, não quero isso da borda de cheddar?",
      "quanto custa a pizza grande de calabresa, sem isso da borda de cheddar?",
      "quanto custa a pizza grande de calabresa, não precisa dessa borda de cheddar?",
      "quanto custa a pizza grande de calabresa, esquece isso aí da borda de cheddar?",
      "quanto custa a pizza grande de calabresa, esquece da borda de cheddar?",
      "quanto custa a pizza grande de calabresa, esquece isso do cheddar?",
      "quanto custa a pizza grande de calabresa, esquece esse cheddar?",
    ]) {
      expect(pergunta(texto)?.precoCents, texto).toBe(4500);
    }
    expect(pergunta("quanto custa a macarronada de carne G, esquece isso do bacon?")?.precoCents).toBe(5000);
    expect(pergunta("quanto custa a macarronada de carne G, esquece esse bacon?")?.precoCents).toBe(5000);
    expect(pergunta("quanto custa a macarronada de carne G, cancela isso do adicional de bacon?")?.precoCents).toBe(5000);
    expect(pergunta("quanto custa o suco de cajá, esquece isso do leite?")?.precoCents).toBe(800);
    // Cancelar um extra não apaga o outro positivo.
    expect(
      pergunta("quanto custa a pizza grande de calabresa, esquece isso da borda de cheddar e com adicional de bacon?")?.precoCents,
    ).toBe(5500);
    // Alvo negado desconhecido com demonstrativo também não vira 2º item.
    expect(pergunta("quanto custa a pizza grande de calabresa, esquece isso do pudim?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa, não quero essa sobremesa?")?.precoCents).toBe(4500);
  });
  it("positivo contraditório confirma qual vale; positivo vizinho precifica", () => {
    const contradicao = pergunta(
      "quanto custa a pizza grande de calabresa com borda de cheddar, esquece isso da borda de cheddar?",
    );
    expect(contradicao?.tipo).toBe("confirmacao");
    expect(contradicao?.precoCents).toBeUndefined();
    expect(contradicao?.mensagem).toContain("Qual vale");
    const leite = pergunta("quanto custa o suco de cajá com leite, esquece isso do leite?");
    expect(leite?.tipo).toBe("confirmacao");
    expect(leite?.precoCents).toBeUndefined();
    expect(pergunta("quanto custa a pizza grande de calabresa com borda de cheddar?")?.precoCents).toBe(5500);
    expect(pergunta("quanto custa a macarronada de carne G com bacon?")?.precoCents).toBe(6000);
    expect(pergunta("quanto custa o suco de cajá sem leite?")?.precoCents).toBe(800);
    // Sem alvo direto continua fail-closed, sem cobrar o extra.
    const semAlvo = pergunta("quanto custa a pizza grande de calabresa, esquece esse negócio da borda?");
    expect(semAlvo?.tipo).toBe("confirmacao");
    expect(semAlvo?.precoCents).toBeUndefined();
  });
  it("flag desligada continua devolvendo null mesmo nas frases da reauditoria 5", () => {
    expect(responderPrecoWhatsApp("quanto custa a pizza grande de calabresa + 2 iguais?")).toBeNull();
    expect(
      responderPrecoWhatsApp("quanto custa a pizza grande de calabresa, esquece isso da borda de cheddar?"),
    ).toBeNull();
    expect(PRECOS_WHATSAPP_HABILITADO).toBe(false);
  });
});

describe("reauditoria 6: repetir o mesmo item nunca cobra 1 só", () => {
  it("segunda menção completa do mesmo item confirma a quantidade, sem preço de um só", () => {
    for (const texto of [
      "quanto custa uma pizza grande de calabresa e outra pizza grande de calabresa?",
      "quanto custa a pizza grande de calabresa e a pizza grande de calabresa?",
      "quanto custa a pizza grande de calabresa e uma pizza grande de calabresa?",
      "quanto custa a pizza grande de calabresa e a mesma pizza?",
      "quanto custa a pizza grande de calabresa e a mesma?",
      "quanto custa a pizza grande de calabresa e uma calabresa grande?",
      "quanto custa a pizza grande de calabresa e outra calabresa grande?",
      "quanto custa um suco de cajá e outro suco de cajá?",
      "quanto custa a macarronada de carne G e a macarronada de carne G?",
      // Variantes da mesma construção: outro produto, sem "e", base maior.
      "quanto custa a pizza grande de calabresa, outra pizza grande de calabresa?",
      "quanto custa duas pizzas grandes de calabresa e outra pizza grande de calabresa?",
      "quanto custa a pizza grande de calabresa e duas pizzas grandes de calabresa?",
      "quanto custa o suco de cajá e o mesmo suco?",
      "quanto custa o suco de cajá e outro cajá?",
      "quanto custa o suco de cajá com leite e outro suco de cajá com leite?",
      "quanto custa a macarronada de carne G e outra macarronada de carne G?",
      "quanto custa a macarronada de carne G e a mesma macarronada?",
      "quanto custa um calzone de frango e outro calzone de frango?",
      "quanto custa uma coxinha de frango e outra coxinha de frango?",
      "quanto custa a pizza grande de calabresa e outra de calabresa?",
      "quanto custa calabresa grande e outra calabresa grande?",
      "quanto custa a pizza grande de calabresa e essa?",
      "quanto custa a pizza grande e outra pizza grande?",
    ]) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("confirmacao");
      expect(r?.precoCents, texto).toBeUndefined();
    }
  });
  it("'N vezes' depois do produto multiplica certo, igual a 'N vezes o produto'", () => {
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes?")?.precoCents).toBe(2 * 4500);
    expect(pergunta("quanto custa a pizza grande de calabresa três vezes?")?.precoCents).toBe(3 * 4500);
    expect(pergunta("quanto custa a pizza grande de calabresa 2 vezes?")?.precoCents).toBe(2 * 4500);
    expect(pergunta("quanto custa o suco de cajá duas vezes?")?.precoCents).toBe(2 * 800);
    expect(pergunta("quanto custa a macarronada de carne G duas vezes?")?.precoCents).toBe(2 * 5000);
    expect(pergunta("quanto custa o suco de cajá com leite duas vezes?")?.precoCents).toBe(2 * 900);
    // Extra dobrado continua confirmando, nunca vira quantidade do produto.
    const extra = pergunta("quanto custa a pizza grande de calabresa com borda de cheddar duas vezes?");
    expect(extra?.tipo).toBe("confirmacao");
    expect(extra?.precoCents).toBeUndefined();
  });
  it("positivos vizinhos precificam igual: extra com mesmo nome, metade, quantidade resolvida", () => {
    expect(pergunta("quanto custa a pizza grande de calabresa?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa com adicional de calabresa?")?.precoCents).toBe(5400);
    expect(
      pergunta("quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon?")?.precoCents,
    ).toBe(6500);
    expect(pergunta("quanto custa a pizza grande meio calabresa e meio mussarela?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa 2 pizzas grandes de calabresa?")?.precoCents).toBe(9000);
    expect(pergunta("quanto custa a pizza grande de calabresa e outra igual a essa?")?.precoCents).toBe(9000);
    expect(pergunta("quanto custa a pizza grande de calabresa e mais duas iguais?")?.precoCents).toBe(13500);
    expect(pergunta("quanto custa a borda de cheddar e uma pizza grande de calabresa?")?.precoCents).toBe(5500);
  });
});

describe("reauditoria 6: cancelar o leite por pronome não cobra o leite", () => {
  it("'com leite, tira/esquece/sem/cancela/dispensa ele' confirma qual vale, sem cobrar o leite", () => {
    for (const texto of [
      "quanto custa o suco de cajá com leite, tira ele?",
      "quanto custa o suco de cajá com leite, esquece ele?",
      "quanto custa o suco de cajá com leite, sem ele?",
      "quanto custa o suco de cajá com leite, cancela ele?",
      "quanto custa o suco de cajá com leite, dispensa ele?",
      // Variantes do mesmo verbo/pronome: nenhum cobra o leite calado.
      "quanto custa o suco de cajá com leite, remove ele?",
      "quanto custa o suco de cajá com leite, exclui ele?",
      "quanto custa o suco de cajá com leite, ignora ele?",
      "quanto custa o suco de cajá com leite, desconsidera ele?",
      "quanto custa o suco de cajá com leite, não quero ele?",
      "quanto custa o suco de cajá com leite, tira isso?",
      "quanto custa o suco de cajá com leite, esquece isso?",
      "quanto custa o suco de cajá com leite, sem isso?",
      "quanto custa o suco de cajá com leite, cancela isso?",
      "quanto custa o suco de cajá com leite, tira ele da conta?",
      "quanto custa o suco de cajá com leite e tira ele?",
    ]) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("confirmacao");
      expect(r?.precoCents, texto).toBeUndefined();
      expect(r?.mensagem, texto).toContain("leite");
    }
  });
  it("pronome cancelando borda/adicional/bacon confirma igual; sem extra, confirma o item", () => {
    for (const texto of [
      "quanto custa a pizza grande de calabresa com borda de cheddar, tira ela?",
      "quanto custa a pizza grande de calabresa com adicional de bacon, tira ele?",
      "quanto custa a macarronada de carne G com bacon, tira ele?",
      "quanto custa o suco de cajá, tira ele?",
    ]) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("confirmacao");
      expect(r?.precoCents, texto).toBeUndefined();
    }
    // Leite já recusado + pronome = suco sem leite, preço direto.
    expect(pergunta("quanto custa o suco de cajá sem leite, tira ele?")?.precoCents).toBe(800);
    expect(pergunta("quanto custa a pizza grande de calabresa sem borda de cheddar, tira ela?")?.precoCents).toBe(4500);
  });
  it("positivos vizinhos precificam igual e a flag continua desligada", () => {
    expect(pergunta("quanto custa o suco de cajá com leite?")?.precoCents).toBe(900);
    expect(pergunta("quanto custa o suco de cajá sem leite?")?.precoCents).toBe(800);
    expect(pergunta("quanto custa a pizza grande de calabresa, esquece isso do pudim?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa, não quero essa sobremesa?")?.precoCents).toBe(4500);
    expect(
      responderPrecoWhatsApp("quanto custa uma pizza grande de calabresa e outra pizza grande de calabresa?"),
    ).toBeNull();
    expect(responderPrecoWhatsApp("quanto custa o suco de cajá com leite, tira ele?")).toBeNull();
    expect(PRECOS_WHATSAPP_HABILITADO).toBe(false);
  });
});

describe("reauditoria 7: repetição abreviada nunca cobra 1 só", () => {
  it("'macarronada de carne G e outra/uma de carne G' confirma a quantidade, sem preço de um só", () => {
    for (const texto of [
      "quanto custa a macarronada de carne G e outra de carne G?",
      "quanto custa a macarronada de carne G e outra de carne?",
      "quanto custa a macarronada de carne G e uma de carne G?",
      "quanto custa a macarronada de carne G, outra de carne G?",
      "quanto custa a macarronada de frango M e outra de frango M?",
      "quanto custa a vitamina de banana e outra de banana?",
      // Variantes da mesma construção: sem "de", sem "e", outro
      // gênero/tamanho, com extra, base maior, só o produto antes.
      "quanto custa a macarronada de carne G e outra carne G?",
      "quanto custa a vitamina de banana e outra banana?",
      "quanto custa a vitamina de banana e uma de banana?",
      "quanto custa a vitamina de banana, outra de banana?",
      "quanto custa a macarronada de frango PP e uma de frango PP?",
      "quanto custa a macarronada de carne G outra de carne G?",
      "quanto custa a macarronada de carne G e outra de carne G com bacon?",
      "quanto custa a macarronada de carne G com bacon e outra de carne G?",
      "quanto custa a macarronada G e outra de carne G?",
      "quanto custa a vitamina e outra de banana?",
      "quanto custa a macarronada de carne G e mais uma de carne G?",
    ]) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("confirmacao");
      expect(r?.precoCents, texto).toBeUndefined();
    }
  });
  it("positivos vizinhos precificam igual: 1x, outra igual 2x, especificação e extra abreviado", () => {
    expect(pergunta("quanto custa a macarronada de carne G?")?.precoCents).toBe(5000);
    expect(pergunta("quanto custa uma macarronada de carne G?")?.precoCents).toBe(5000);
    expect(pergunta("quanto custa a vitamina de banana?")?.precoCents).toBe(1000);
    expect(pergunta("quanto custa a macarronada de carne G e outra igual?")?.precoCents).toBe(2 * 5000);
    expect(pergunta("quanto custa a vitamina de banana e mais uma igual?")?.precoCents).toBe(2 * 1000);
    expect(pergunta("quanto custa duas macarronadas de carne G?")?.precoCents).toBe(2 * 5000);
    // "Uma de <tipo>" especificando o primeiro item (sem item completo
    // antes) continua sendo 1 certo, não segunda menção.
    expect(pergunta("quanto custa a macarronada G, uma de carne?")?.precoCents).toBe(5000);
    expect(pergunta("quanto custa a pizza grande, uma de calabresa?")?.precoCents).toBe(4500);
    // Extra abreviado governado pelo comando soma igual ao nomeado.
    expect(
      pergunta("quanto custa a pizza grande de calabresa com adicional de bacon e um de calabresa?")?.precoCents,
    ).toBe(6400);
  });
});

describe("reauditoria 7: cancelar o leite por clítico não cobra o leite", () => {
  it("'com leite, tira-lo/remove-lo/cancela-lo/esquece-lo/tira lo' confirma qual vale, sem cobrar o leite", () => {
    for (const texto of [
      "quanto custa o suco de cajá com leite, tira-lo?",
      "quanto custa o suco de cajá com leite, remove-lo?",
      "quanto custa o suco de cajá com leite, cancela-lo?",
      "quanto custa o suco de cajá com leite, esquece-lo?",
      "quanto custa o suco de cajá com leite, tira lo?",
      // Variantes do mesmo clítico/verbo: nenhum cobra o leite calado.
      "quanto custa o suco de cajá com leite, retira-lo?",
      "quanto custa o suco de cajá com leite, dispensa-lo?",
      "quanto custa o suco de cajá com leite, exclui-lo?",
      "quanto custa o suco de cajá com leite, ignora-lo?",
      "quanto custa o suco de cajá com leite, desconsidera-lo?",
      "quanto custa o suco de cajá com leite, tirar-lo?",
      "quanto custa o suco de cajá com leite, tira-la?",
      "quanto custa o suco de cajá com leite, tira-los?",
      "quanto custa o suco de cajá com leite, tira-o?",
      "quanto custa o suco de cajá com leite, remove-a?",
      "quanto custa o suco de cajá com leite, tiralo?",
      "quanto custa o suco de cajá com leite, cancelalo?",
      "quanto custa o suco de cajá com leite, tira-lo por favor?",
      "quanto custa o suco de cajá com leite, tira-lo da conta?",
      "quanto custa o suco de cajá com leite e tira-lo?",
      "quanto custa o suco de cajá com leite, não quero lo?",
    ]) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("confirmacao");
      expect(r?.precoCents, texto).toBeUndefined();
      expect(r?.mensagem, texto).toContain("leite");
    }
  });
  it("clítico cancelando borda/adicional/bacon confirma igual; já recusado precifica fora", () => {
    for (const texto of [
      "quanto custa a pizza grande de calabresa com borda de cheddar, tira-la?",
      "quanto custa a pizza grande de calabresa com borda de cheddar, remove-a?",
      "quanto custa a pizza grande de calabresa com adicional de bacon, tira-lo?",
      "quanto custa a macarronada de carne G com bacon, tira-lo?",
    ]) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("confirmacao");
      expect(r?.precoCents, texto).toBeUndefined();
    }
    expect(pergunta("quanto custa o suco de cajá sem leite, tira-lo?")?.precoCents).toBe(800);
    expect(pergunta("quanto custa o suco de cajá sem leite, tira-o da conta?")?.precoCents).toBe(800);
    expect(pergunta("quanto custa a pizza grande de calabresa sem borda de cheddar, tira-la?")?.precoCents).toBe(4500);
  });
  it("positivos vizinhos precificam igual e a flag continua desligada", () => {
    expect(pergunta("quanto custa o suco de cajá com leite?")?.precoCents).toBe(900);
    expect(pergunta("quanto custa o suco de cajá sem leite?")?.precoCents).toBe(800);
    expect(pergunta("quanto custa o suco de cajá com leite, tira a dúvida?")?.precoCents).toBe(900);
    expect(pergunta("quanto custa a pizza grande de calabresa, esquece isso do pudim?")?.precoCents).toBe(4500);
    expect(
      responderPrecoWhatsApp("quanto custa a macarronada de carne G e outra de carne G?"),
    ).toBeNull();
    expect(responderPrecoWhatsApp("quanto custa a vitamina de banana e outra de banana?")).toBeNull();
    expect(responderPrecoWhatsApp("quanto custa o suco de cajá com leite, tira-lo?")).toBeNull();
    expect(PRECOS_WHATSAPP_HABILITADO).toBe(false);
  });
});

describe("reauditoria 8: cancelar os dois extras por pronome plural não cobra os dois", () => {
  it("'borda + adicional, tira/esquece/remove/não quero/dispensa/sem os dois' confirma qual vale", () => {
    for (const texto of [
      "quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon, tira os dois?",
      "quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon, esquece os dois?",
      "quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon, remove os dois?",
      "quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon, não quero os dois?",
      "quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon, dispensa os dois?",
      "quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon, sem os dois?",
      // Variantes do pronome plural/verbo: ambos, os 2, as duas,
      // eles, clítico plural, contração "dos dois", gerúndio.
      "quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon, tira ambos?",
      "quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon, tira os 2?",
      "quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon, tira as duas?",
      "quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon, tira eles?",
      "quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon, tira-los?",
      "quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon, sem ambos?",
      "quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon, cancela os dois extras?",
      "quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon, não precisa dos dois?",
      "quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon, tirando os dois?",
      "quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon, pode tirar os dois?",
      "quanto custa a pizza grande de calabresa com borda e adicional, tira os dois?",
      "quanto custa a pizza grande de calabresa com adicional de bacon e adicional de calabresa, tira os dois?",
      "quanto custa a pizza grande de calabresa com borda de cheddar, sem adicional de bacon, tira os dois?",
    ]) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("confirmacao");
      expect(r?.precoCents, texto).toBeUndefined();
    }
  });
  it("positivos vizinhos precificam igual: os dois extras, um extra cancelado, os dois já recusados", () => {
    expect(
      pergunta("quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon?")?.precoCents,
    ).toBe(6500);
    expect(
      pergunta("quanto custa a pizza grande de calabresa sem borda de cheddar e sem adicional de bacon, tira os dois?")
        ?.precoCents,
    ).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa?")?.precoCents).toBe(4500);
  });
});

describe("reauditoria 8: repetição com 'segunda' na vitamina nunca cobra 1 só", () => {
  it("'vitamina de banana e uma segunda (de banana)' confirma a quantidade, sem preço de um só", () => {
    for (const texto of [
      "quanto custa a vitamina de banana e uma segunda de banana?",
      "quanto custa a vitamina de banana e uma segunda?",
      "quanto custa a vitamina de banana e a segunda de banana?",
      // Variantes do ordinal: sem "e", sem artigo, mais uma,
      // terceira, outro produto com o mesmo ordinal.
      "quanto custa a vitamina de banana, uma segunda de banana?",
      "quanto custa a vitamina de banana e segunda de banana?",
      "quanto custa a vitamina de banana, segunda de banana?",
      "quanto custa a vitamina de banana e mais uma segunda de banana?",
      "quanto custa a vitamina de banana e uma terceira de banana?",
      "quanto custa a vitamina de banana e uma segunda vitamina de banana?",
      "quanto custa o suco de cajá e um segundo de cajá?",
      "quanto custa a pizza grande de calabresa e uma segunda de calabresa?",
      "quanto custa a macarronada de carne G e uma segunda de carne G?",
    ]) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("confirmacao");
      expect(r?.precoCents, texto).toBeUndefined();
    }
  });
  it("positivos vizinhos precificam igual: 1x, outra igual 2x, dia da semana", () => {
    expect(pergunta("quanto custa a vitamina de banana?")?.precoCents).toBe(1000);
    expect(pergunta("quanto custa a vitamina de banana e outra igual?")?.precoCents).toBe(2 * 1000);
    expect(pergunta("quanto custa a vitamina de banana e mais uma igual?")?.precoCents).toBe(2 * 1000);
    expect(pergunta("quanto custa a vitamina de banana pra segunda?")?.precoCents).toBe(1000);
    expect(pergunta("quanto custa a vitamina de banana na segunda-feira?")?.precoCents).toBe(1000);
  });
});

describe("reauditoria 8: 'tira tudo' no suco não cobra o leite", () => {
  it("'suco com leite, tira/cancela/esquece/remove tudo' confirma qual vale citando o leite", () => {
    for (const texto of [
      "quanto custa o suco de cajá com leite, tira tudo?",
      "quanto custa o suco de cajá com leite, cancela tudo?",
      "quanto custa o suco de cajá com leite, esquece tudo?",
      "quanto custa o suco de cajá com leite, remove tudo?",
      "quanto custa o suco de maracujá com leite, tira tudo?",
      // Variantes do verbo/"tudo": dispensa, ignora, sem, isso tudo,
      // de tudo, da conta, gerúndio; e o mesmo nos outros ramos.
      "quanto custa o suco de cajá com leite, dispensa tudo?",
      "quanto custa o suco de cajá com leite, ignora tudo?",
      "quanto custa o suco de cajá com leite, sem tudo?",
      "quanto custa o suco de cajá com leite, tira tudo isso?",
      "quanto custa o suco de cajá com leite, tira isso tudo?",
      "quanto custa o suco de cajá com leite, esquece de tudo?",
      "quanto custa o suco de cajá com leite, tira tudo da conta?",
      "quanto custa o suco de cajá com leite, tirando tudo?",
      "quanto custa a macarronada de carne G com bacon, tira tudo?",
      "quanto custa a pizza grande de calabresa com borda de cheddar, tira tudo?",
      "quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon, tira tudo?",
    ]) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("confirmacao");
      expect(r?.precoCents, texto).toBeUndefined();
    }
    expect(pergunta("quanto custa o suco de cajá com leite, tira tudo?")?.mensagem).toContain("leite");
  });
  it("positivos vizinhos precificam igual e a flag continua desligada", () => {
    expect(pergunta("quanto custa o suco de cajá com leite?")?.precoCents).toBe(900);
    expect(pergunta("quanto custa o suco de cajá sem leite?")?.precoCents).toBe(800);
    expect(pergunta("quanto custa o suco de cajá sem leite, tira tudo?")?.precoCents).toBe(800);
    expect(pergunta("quanto custa a pizza grande de calabresa sem cebola?")?.precoCents).toBe(4500);
    expect(
      responderPrecoWhatsApp(
        "quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon, tira os dois?",
      ),
    ).toBeNull();
    expect(responderPrecoWhatsApp("quanto custa a vitamina de banana e uma segunda de banana?")).toBeNull();
    expect(responderPrecoWhatsApp("quanto custa o suco de cajá com leite, tira tudo?")).toBeNull();
    expect(PRECOS_WHATSAPP_HABILITADO).toBe(false);
  });
});

describe("reauditoria 9: pronome + quantificador não cobra os dois calado", () => {
  it("'borda + adicional, tira/remove eles dois' confirma qual vale citando o extra", () => {
    for (const texto of [
      "quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon, tira eles dois?",
      "quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon, remove eles dois?",
      // Vizinhos da mesma forma: verbo, gênero, demonstrativo,
      // quantificador solto, "esse par", "todos os dois".
      "quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon, esquece eles dois?",
      "quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon, não quero eles dois?",
      "quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon, sem eles dois?",
      "quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon, cancela eles dois?",
      "quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon, dispensa eles dois?",
      "quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon, tira elas duas?",
      "quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon, tira elas dois?",
      "quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon, tira eles 2?",
      "quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon, tira esses dois?",
      "quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon, tira essas duas?",
      "quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon, tira esse par?",
      "quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon, tira o par?",
      "quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon, tira todos os dois?",
      "quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon, tira todas as duas?",
      "quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon, tira todos eles?",
      "quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon, tira dois?",
      "quanto custa a pizza grande de calabresa com borda de cheddar, tira eles dois?",
      "quanto custa a macarronada de carne G com bacon, tira eles dois?",
      "quanto custa o suco de cajá com leite, tira eles dois?",
    ]) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("confirmacao");
      expect(r?.precoCents, texto).toBeUndefined();
      // Pergunta certa (qual vale), não lista de adicionais.
      expect(r?.mensagem, texto).toContain("Qual vale");
    }
  });
  it("positivos vizinhos precificam igual: os dois extras, já recusados + 'tira eles dois'", () => {
    expect(
      pergunta("quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon?")?.precoCents,
    ).toBe(6500);
    expect(
      pergunta(
        "quanto custa a pizza grande de calabresa sem borda de cheddar e sem adicional de bacon, tira eles dois?",
      )?.precoCents,
    ).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa sem nada?")?.precoCents).toBe(4500);
    // Autocorreção de quantidade não vira coletivo.
    const correcao = pergunta("quanto custa 3 pizzas grandes de calabresa, não, duas?");
    expect(correcao?.tipo).toBe("confirmacao");
    expect(correcao?.mensagem).toContain("Qual vale: *3* ou *2*");
  });
});

describe("reauditoria 9: dia da semana é contexto em qualquer produto", () => {
  it("'pra segunda-feira/na segunda/pra entregar' precifica normal, não confirma à toa", () => {
    const casos: [string, number][] = [
      ["quanto custa a pizza grande de calabresa pra segunda-feira?", 4500],
      ["quanto custa a pizza grande de calabresa na segunda?", 4500],
      ["quanto custa a pizza grande de calabresa pra segunda?", 4500],
      ["quanto custa a pizza grande de calabresa pra entregar segunda-feira?", 4500],
      ["quanto custa a pizza grande de calabresa pra terça-feira?", 4500],
      ["quanto custa a pizza grande de calabresa na quarta?", 4500],
      ["quanto custa a pizza grande de calabresa pra quinta-feira?", 4500],
      ["quanto custa a pizza grande de calabresa pra sexta-feira?", 4500],
      ["pra segunda-feira, quanto custa a pizza grande de calabresa?", 4500],
      ["segunda-feira quanto custa a pizza grande de calabresa?", 4500],
      ["quanto custa a pizza grande de calabresa de segunda a sexta?", 4500],
      ["quanto custa a pizza grande de calabresa na próxima segunda?", 4500],
      ["quanto custa o suco de cajá pra segunda-feira?", 800],
      ["quanto custa a macarronada de carne G pra segunda-feira?", 5000],
      ["quanto custa a vitamina de banana pra segunda-feira?", 1000],
      ["quanto custa o calzone de frango pra sexta-feira?", 3000],
      ["quanto custa o pastel de forno de frango na quinta?", 2500],
      ["quanto custa a coxinha de frango pra quarta-feira?", 800],
      ["quanto custa o x-tudo pra segunda?", 2500],
      ["quanto custa o guaraná 2l pra terça-feira?", 1300],
      ["quanto custa 2 pizzas grandes de calabresa pra segunda-feira?", 9000],
      ["quanto custa a pizza grande de calabresa com borda de cheddar pra segunda-feira?", 5500],
      ["quanto custa a pizza grande de calabresa pra sábado?", 4500],
      ["quanto custa a pizza grande de calabresa no domingo?", 4500],
    ];
    for (const [texto, preco] of casos) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(preco);
    }
  });
  it("'segunda metade' precifica a metade, sem confirmar à toa", () => {
    expect(
      pergunta("quanto custa a pizza grande metade calabresa e a segunda metade mussarela?")?.precoCents,
    ).toBe(4500);
    expect(
      pergunta("quanto custa a pizza grande primeira metade calabresa e a segunda metade mussarela?")?.precoCents,
    ).toBe(4500);
  });
  it("repetição com ordinal continua confirmando a quantidade em qualquer produto", () => {
    for (const texto of [
      "quanto custa a vitamina de banana e uma segunda de banana?",
      "quanto custa o calzone de frango e um segundo de frango?",
      "quanto custa o suco de cajá e um segundo de cajá?",
      "quanto custa a pizza grande de calabresa e uma segunda de calabresa?",
      "quanto custa a macarronada de carne G e uma segunda de carne G?",
      "quanto custa o pastel de frango e um segundo de frango?",
      "quanto custa a coxinha de frango e uma segunda de frango?",
      "quanto custa a vitamina de banana e uma quarta de banana?",
      "quanto custa a pizza grande de calabresa e uma sexta de calabresa?",
    ]) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("confirmacao");
      expect(r?.precoCents, texto).toBeUndefined();
    }
  });
});

describe("reauditoria 9: menores — 'nada disso' confirma citando o extra", () => {
  it("'suco com leite, sem/não quero nada disso' confirma citando o leite, flag desligada", () => {
    for (const texto of [
      "quanto custa o suco de cajá com leite, sem nada disso?",
      "quanto custa o suco de cajá com leite, não quero nada disso?",
      "quanto custa o suco de cajá com leite, sem nada?",
      "quanto custa o suco de cajá com leite, não quero nada?",
    ]) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("confirmacao");
      expect(r?.precoCents, texto).toBeUndefined();
      expect(r?.mensagem, texto).toContain("leite");
      expect(r?.mensagem, texto).not.toContain("disso");
    }
    expect(
      responderPrecoWhatsApp(
        "quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon, tira eles dois?",
      ),
    ).toBeNull();
    expect(responderPrecoWhatsApp("quanto custa a pizza grande de calabresa pra segunda-feira?")).toBeNull();
    expect(PRECOS_WHATSAPP_HABILITADO).toBe(false);
  });
});

describe("reauditoria 10: expressão de tempo sem preposição é contexto", () => {
  it("frases da sonda precificam normal, sem citar a palavra de tempo como item", () => {
    const casos: [string, number][] = [
      ["sábado que vem quanto custa a pizza grande de calabresa?", 4500],
      ["segunda que vem quanto custa a pizza grande de calabresa?", 4500],
      ["domingo que vem quanto custa o calzone de frango?", 3000],
      ["quanto custa a pizza grande de calabresa sábado à noite?", 4500],
      ["sexta à noite quanto custa a pizza grande de calabresa?", 4500],
      ["quanto custa a pizza grande de calabresa depois de amanhã?", 4500],
      ["quanto custa o suco de cajá no fim de semana?", 800],
      ["fim de semana quanto custa o calzone de frango?", 3000],
      ["quanto custa a pizza grande de calabresa semana que vem?", 4500],
      ["quanto custa a vitamina de banana semana que vem?", 1000],
    ];
    for (const [texto, preco] of casos) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(preco);
    }
  });
  it("vizinhos claros de tempo precificam em qualquer posição/produto", () => {
    const casos: [string, number][] = [
      ["terça de manhã quanto custa o suco de cajá?", 800],
      ["quarta a tarde quanto custa a macarronada de carne G?", 5000],
      ["quinta à tarde quanto custa a pizza grande de calabresa?", 4500],
      ["domingo de manhã quanto custa a vitamina de banana?", 1000],
      ["quanto custa a coxinha de frango domingo à tarde?", 800],
      ["quanto custa a pizza grande de calabresa sexta a noite?", 4500],
      ["quanto custa a pizza grande de calabresa segunda?", 4500],
      ["quanto custa a pizza grande de calabresa sábado?", 4500],
      ["segunda e terça quanto custa a pizza grande de calabresa?", 4500],
      ["quanto custa a pizza grande de calabresa mês que vem?", 4500],
      ["quanto custa a pizza grande de calabresa no feriado?", 4500],
      ["feriado quanto custa a pizza grande de calabresa?", 4500],
      ["quanto custa a pizza grande de calabresa ontem?", 4500],
      ["quanto custa a pizza grande de calabresa hoje à noite?", 4500],
      ["quanto custa a pizza grande de calabresa amanhã de manhã?", 4500],
      ["quanto custa a pizza grande de calabresa essa semana?", 4500],
      ["quanto custa a pizza grande de calabresa semana passada?", 4500],
      ["próximo sábado quanto custa a pizza grande de calabresa?", 4500],
      ["quanto custa a pizza grande de calabresa próximo fim de semana?", 4500],
      ["quanto custa a pizza grande de calabresa no final de semana?", 4500],
      ["quanto custa a pizza grande de calabresa todo sábado?", 4500],
      ["quanto custa a pizza grande de calabresa toda sexta?", 4500],
      ["quanto custa a pizza grande de calabresa mais tarde?", 4500],
      ["quanto custa a pizza grande de calabresa de madrugada?", 4500],
      ["quanto custa a pizza grande de calabresa depois?", 4500],
      ["quanto custa a pizza grande de calabresa em dezembro?", 4500],
      ["quanto custa a pizza grande de calabresa dia 25 de dezembro?", 4500],
      ["quanto custa a pizza grande de calabresa dia 25/12?", 4500],
      ["quanto custa a pizza grande de calabresa às 19h?", 4500],
      ["quanto custa a pizza grande de calabresa com borda de cheddar sábado que vem?", 5500],
      ["quanto custa 2 pizzas grandes de calabresa semana que vem?", 9000],
      ["quanto custa a macarronada de carne G com bacon depois de amanhã?", 6000],
      ["quanto custa o suco de cajá com leite fim de semana?", 900],
    ];
    for (const [texto, preco] of casos) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(preco);
    }
    expect(pergunta("tem promoção sábado que vem?")?.tipo).toBe("sem_promocao");
    expect(pergunta("tem cupom fim de semana?")?.tipo).toBe("cupom");
  });
  it("não reabre repetição com ordinal nem esconde segundo item", () => {
    for (const texto of [
      "quanto custa a vitamina de banana e uma segunda?",
      "quanto custa a vitamina de banana e uma segunda de banana?",
      "quanto custa a vitamina de banana e uma segunda sábado que vem?",
      "quanto custa a vitamina de banana segunda que vem e uma segunda?",
      "quanto custa a pizza grande de calabresa e uma segunda?",
    ]) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("confirmacao");
      expect(r?.precoCents, texto).toBeUndefined();
    }
    expect(
      pergunta("quanto custa a pizza grande metade calabresa e a segunda metade mussarela sexta à noite?")
        ?.precoCents,
    ).toBe(4500);
    const sobremesa = pergunta("quanto custa a pizza grande de calabresa e uma sobremesa sábado que vem?");
    expect(sobremesa?.tipo).toBe("confirmacao");
    expect(sobremesa?.mensagem).toContain("sobremesa");
    expect(sobremesa?.mensagem).not.toContain("sabado");
  });
});

describe("reauditoria 10: menores — 'larga mão'/'deixa pra lá' confirmam citando o extra", () => {
  it("cancelar os dois assim confirma qual vale, sem lista de adicionais; flag desligada", () => {
    for (const texto of [
      "quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon, larga mão dos dois?",
      "quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon, deixa os dois pra lá?",
      "quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon, deixa pra lá os dois?",
      "quanto custa a pizza grande de calabresa com borda de cheddar, larga mão da borda de cheddar?",
      "quanto custa o suco de cajá com leite, larga mão disso?",
      "quanto custa o suco de cajá com leite, deixa o leite pra lá?",
    ]) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("confirmacao");
      expect(r?.precoCents, texto).toBeUndefined();
      expect(r?.mensagem, texto).toContain("Qual vale");
      expect(r?.mensagem, texto).not.toContain("adicional de qual");
    }
    expect(
      pergunta("quanto custa a pizza grande de calabresa sem borda e sem adicional, larga mão dos dois?")
        ?.precoCents,
    ).toBe(4500);
    expect(responderPrecoWhatsApp("sábado que vem quanto custa a pizza grande de calabresa?")).toBeNull();
    expect(responderPrecoWhatsApp("quanto custa a pizza grande de calabresa semana que vem?")).toBeNull();
    expect(PRECOS_WHATSAPP_HABILITADO).toBe(false);
  });
});

describe("reauditoria 11: tempo comum por construção é contexto", () => {
  it("'daqui a <quantidade> <unidade>' e 'todo/toda <unidade>' precificam em qualquer posição/produto", () => {
    const casos: [string, number][] = [
      ["daqui a uma semana quanto custa a pizza grande de calabresa?", 4500],
      ["quanto custa a pizza grande de calabresa daqui a uma semana?", 4500],
      ["daqui a um mês quanto custa a pizza grande de calabresa?", 4500],
      ["quanto custa a pizza grande de calabresa daqui a dois dias?", 4500],
      ["daqui a uma semana quanto custa a macarronada de carne G?", 5000],
      ["quanto custa a macarronada de carne G daqui a um mês?", 5000],
      ["daqui uma hora quanto custa a pizza grande de calabresa?", 4500],
      ["quanto custa a pizza grande de calabresa daqui a pouquinho?", 4500],
      ["daqui a pouco quanto custa a pizza grande de calabresa?", 4500],
      ["daqui a 2 horas quanto custa a pizza grande de calabresa?", 4500],
      ["daqui uns dias quanto custa a pizza grande de calabresa?", 4500],
      ["daqui a meia hora quanto custa a pizza grande de calabresa?", 4500],
      ["em uma semana quanto custa a pizza grande de calabresa?", 4500],
      ["quanto custa a pizza grande de calabresa toda semana?", 4500],
      ["quanto custa a pizza grande de calabresa todo mês?", 4500],
      ["toda semana quanto custa o suco de cajá?", 800],
      ["quanto custa a vitamina de banana todo mês?", 1000],
      ["quanto custa a pizza grande de calabresa todo ano?", 4500],
      ["quanto custa a pizza grande de calabresa todo fim de semana?", 4500],
      ["quanto custa a pizza grande de calabresa todas as semanas?", 4500],
      ["quanto custa a pizza grande de calabresa todo sábado?", 4500],
    ];
    for (const [texto, preco] of casos) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(preco);
    }
  });
  it("começo/meio/fim/durante, 'semana do' e 'mês de' precificam normal", () => {
    const casos: [string, number][] = [
      ["no fim do mês quanto custa a pizza grande de calabresa?", 4500],
      ["quanto custa a pizza grande de calabresa no fim do mês?", 4500],
      ["no começo do mês quanto custa a pizza grande de calabresa?", 4500],
      ["começo da semana quanto custa a pizza grande de calabresa?", 4500],
      ["meio da semana quanto custa a pizza grande de calabresa?", 4500],
      ["durante a semana quanto custa a pizza grande de calabresa?", 4500],
      ["semana do natal quanto custa a pizza grande de calabresa?", 4500],
      ["mês de dezembro quanto custa a pizza grande de calabresa?", 4500],
      ["quanto custa o guaraná 2l no fim do mês?", 1300],
      ["final do mês quanto custa a pizza grande de calabresa?", 4500],
      ["no meio do mês quanto custa a pizza grande de calabresa?", 4500],
      ["durante o mês quanto custa a pizza grande de calabresa?", 4500],
      ["semana da páscoa quanto custa a pizza grande de calabresa?", 4500],
      ["mês de janeiro quanto custa a pizza grande de calabresa?", 4500],
      ["no começo do ano quanto custa a pizza grande de calabresa?", 4500],
      ["fim do ano quanto custa a pizza grande de calabresa?", 4500],
      ["quanto custa a pizza grande de calabresa com borda de cheddar no fim do mês?", 5500],
      ["quanto custa a pizza grande de calabresa próximo fim de semana?", 4500],
    ];
    for (const [texto, preco] of casos) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(preco);
    }
  });
  it("meio-dia/meia-noite nunca viram meio a meio; hora falada e data precificam", () => {
    const casos: [string, number][] = [
      ["meio-dia quanto custa a pizza grande de calabresa?", 4500],
      ["meia-noite quanto custa a pizza grande de calabresa?", 4500],
      ["meio dia quanto custa a pizza grande de calabresa?", 4500],
      ["meia noite quanto custa a pizza grande de calabresa?", 4500],
      ["quanto custa o calzone de frango meio-dia?", 3000],
      ["quanto custa a pizza grande de calabresa 8 da noite?", 4500],
      ["às oito da noite quanto custa a pizza grande de calabresa?", 4500],
      ["oito horas quanto custa a pizza grande de calabresa?", 4500],
      ["7 da manhã quanto custa a pizza grande de calabresa?", 4500],
      ["às 7 e meia quanto custa a pizza grande de calabresa?", 4500],
      ["sete e meia da noite quanto custa a pizza grande de calabresa?", 4500],
      ["dia cinco quanto custa a pizza grande de calabresa?", 4500],
      ["dia vinte e cinco quanto custa a pizza grande de calabresa?", 4500],
      ["em 2027 quanto custa a pizza grande de calabresa?", 4500],
      ["25/12/2026 quanto custa a pizza grande de calabresa?", 4500],
      ["01/01 quanto custa a pizza grande de calabresa?", 4500],
      ["12/10 quanto custa a pizza grande de calabresa?", 4500],
      ["quanto custa o suco de cajá 05/01/2027?", 800],
    ];
    for (const [texto, preco] of casos) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(preco);
    }
  });
  it("feriado nomeado, advérbio, refeição, retrasada e buscar+tempo precificam", () => {
    const casos: [string, number][] = [
      ["no carnaval quanto custa a pizza grande de calabresa?", 4500],
      ["na páscoa quanto custa a pizza grande de calabresa?", 4500],
      ["no natal quanto custa a pizza grande de calabresa?", 4500],
      ["no são joão quanto custa a pizza grande de calabresa?", 4500],
      ["na semana santa quanto custa a pizza grande de calabresa?", 4500],
      ["logo logo quanto custa a pizza grande de calabresa?", 4500],
      ["agorinha quanto custa a pizza grande de calabresa?", 4500],
      ["cedinho quanto custa a pizza grande de calabresa?", 4500],
      ["amanhã cedinho quanto custa a pizza grande de calabresa?", 4500],
      ["no almoço quanto custa a pizza grande de calabresa?", 4500],
      ["na janta quanto custa a pizza grande de calabresa?", 4500],
      ["tardezinha quanto custa a pizza grande de calabresa?", 4500],
      ["noitinha quanto custa a pizza grande de calabresa?", 4500],
      ["logo depois quanto custa a pizza grande de calabresa?", 4500],
      ["em breve quanto custa a pizza grande de calabresa?", 4500],
      ["buscar sábado que vem quanto custa a pizza grande de calabresa?", 4500],
      ["semana retrasada quanto custa a pizza grande de calabresa?", 4500],
      ["mês retrasado quanto custa a pizza grande de calabresa?", 4500],
    ];
    for (const [texto, preco] of casos) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(preco);
    }
    expect(pergunta("tem promoção no carnaval?")?.tipo).toBe("sem_promocao");
    expect(pergunta("tem cupom no carnaval?")?.tipo).toBe("cupom");
  });
  it("não apaga item/sabor/quantidade reais nem esconde segundo item; menor e flag", () => {
    expect(pergunta("quanto custa 2 pizzas grandes de calabresa no fim do mês?")?.precoCents).toBe(9000);
    expect(pergunta("quanto custa a pizza grande metade calabresa metade mussarela no carnaval?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande calabresa/mussarela daqui a uma semana?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa meia calabresa meia portuguesa grande?")?.precoCents).toBe(4900);
    for (const texto of [
      "quanto custa 1/2 pizza grande de calabresa?",
      "quanto custa duas e meia pizzas grandes de calabresa?",
      "quanto custa 2027 pizzas grandes de calabresa?",
      "quanto custa a vitamina de banana e uma segunda de banana?",
      "quanto custa a vitamina de banana e uma segunda no carnaval?",
      "quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon, tira eles dois?",
    ]) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("confirmacao");
      expect(r?.precoCents, texto).toBeUndefined();
    }
    const sobremesa = pergunta("quanto custa a pizza grande de calabresa e uma sobremesa no carnaval?");
    expect(sobremesa?.tipo).toBe("confirmacao");
    expect(sobremesa?.mensagem).toContain("sobremesa");
    expect(sobremesa?.mensagem).not.toContain("carnaval");
    // Menor da reauditoria 11: cancelar os dois assim cita o extra.
    for (const texto of [
      "quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon, deixa os dois de lado?",
      "quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon, larga os dois?",
      "quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon, deixa de lado os dois?",
    ]) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("confirmacao");
      expect(r?.precoCents, texto).toBeUndefined();
      expect(r?.mensagem, texto).toContain("Qual vale");
      expect(r?.mensagem, texto).not.toContain("adicional de qual");
    }
    expect(
      pergunta("quanto custa a pizza grande de calabresa sem borda e sem adicional, larga os dois?")?.precoCents,
    ).toBe(4500);
    expect(responderPrecoWhatsApp("daqui a uma semana quanto custa a pizza grande de calabresa?")).toBeNull();
    expect(responderPrecoWhatsApp("quanto custa a pizza grande de calabresa no carnaval?")).toBeNull();
    expect(PRECOS_WHATSAPP_HABILITADO).toBe(false);
  });
});

describe("reauditoria 12: tempo por construção de verdade é contexto", () => {
  it("dentro de/daqui a + quantidade + unidade (vários/quinzena/Nh) precifica", () => {
    const casos: [string, number][] = [
      ["dentro de uma semana quanto custa a pizza grande de calabresa?", 4500],
      ["dentro de 2 dias quanto custa a pizza grande de calabresa?", 4500],
      ["dentro de uma hora quanto custa a pizza grande de calabresa?", 4500],
      ["quanto custa o calzone de frango dentro de uma semana?", 3000],
      ["quanto custa o suco de cajá dentro de 2 dias?", 800],
      ["daqui a vários dias quanto custa a pizza grande de calabresa?", 4500],
      ["daqui a uma quinzena quanto custa a pizza grande de calabresa?", 4500],
      ["daqui a 1h quanto custa a pizza grande de calabresa?", 4500],
      ["daqui a 2h quanto custa a pizza grande de calabresa?", 4500],
      ["daqui a 1h30 quanto custa a pizza grande de calabresa?", 4500],
      ["dentro de duas semanas quanto custa a pizza grande de calabresa?", 4500],
      ["dentro de meia hora quanto custa a pizza grande de calabresa?", 4500],
      ["dentro da semana quanto custa a pizza grande de calabresa?", 4500],
      ["daqui a vinte e cinco dias quanto custa a pizza grande de calabresa?", 4500],
      ["em 1h30 quanto custa a pizza grande de calabresa?", 4500],
    ];
    for (const [texto, preco] of casos) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(preco);
    }
  });
  it("cada/a cada + unidade, advérbio de frequência e todo/toda + quinzena/trimestre precificam", () => {
    const casos: [string, number][] = [
      ["cada semana quanto custa a pizza grande de calabresa?", 4500],
      ["a cada mês quanto custa a pizza grande de calabresa?", 4500],
      ["cada dia quanto custa a pizza grande de calabresa?", 4500],
      ["semanalmente quanto custa a pizza grande de calabresa?", 4500],
      ["mensalmente quanto custa a pizza grande de calabresa?", 4500],
      ["diariamente quanto custa a pizza grande de calabresa?", 4500],
      ["toda quinzena quanto custa a pizza grande de calabresa?", 4500],
      ["todo trimestre quanto custa a pizza grande de calabresa?", 4500],
      ["a cada 2 dias quanto custa a pizza grande de calabresa?", 4500],
      ["anualmente quanto custa a pizza grande de calabresa?", 4500],
      ["de mês em mês quanto custa a pizza grande de calabresa?", 4500],
      ["todo semestre quanto custa a pizza grande de calabresa?", 4500],
      ["quanto custa a vitamina de banana semanalmente?", 1000],
    ];
    for (const [texto, preco] of casos) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(preco);
    }
  });
  it("durante + feriado, unidade que entra, virada/metade do mês precificam", () => {
    const casos: [string, number][] = [
      ["durante o carnaval quanto custa a pizza grande de calabresa?", 4500],
      ["durante a páscoa quanto custa a pizza grande de calabresa?", 4500],
      ["durante o natal quanto custa a pizza grande de calabresa?", 4500],
      ["semana que entra quanto custa a pizza grande de calabresa?", 4500],
      ["mês que entra quanto custa a pizza grande de calabresa?", 4500],
      ["ano que entra quanto custa a pizza grande de calabresa?", 4500],
      ["na virada do mês quanto custa a pizza grande de calabresa?", 4500],
      ["na virada do ano quanto custa a pizza grande de calabresa?", 4500],
      ["na metade do mês quanto custa a pizza grande de calabresa?", 4500],
      ["durante a semana santa quanto custa a pizza grande de calabresa?", 4500],
      ["durante a virada do ano quanto custa a pizza grande de calabresa?", 4500],
      ["antes do fim do mês quanto custa a pizza grande de calabresa?", 4500],
      ["mês seguinte quanto custa a pizza grande de calabresa?", 4500],
      ["quanto custa a pizza grande metade calabresa metade mussarela na metade do mês?", 4500],
    ];
    for (const [texto, preco] of casos) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(preco);
    }
  });
  it("hora HH:MM, N e minutos por extenso e em ponto precificam; produto depois decide", () => {
    const casos: [string, number][] = [
      ["18:30 quanto custa a pizza grande de calabresa?", 4500],
      ["às 18:30 quanto custa a pizza grande de calabresa?", 4500],
      ["quanto custa a pizza grande de calabresa 19:30?", 4500],
      ["quanto custa o calzone de frango às 19:30?", 3000],
      ["sete e quinze quanto custa a pizza grande de calabresa?", 4500],
      ["sete e quarenta quanto custa a pizza grande de calabresa?", 4500],
      ["sete e quarenta e cinco quanto custa a pizza grande de calabresa?", 4500],
      ["meio-dia em ponto quanto custa a pizza grande de calabresa?", 4500],
      ["meia-noite em ponto quanto custa a pizza grande de calabresa?", 4500],
      ["7:45 quanto custa a pizza grande de calabresa?", 4500],
      ["18.30 quanto custa a pizza grande de calabresa?", 4500],
      ["oito em ponto quanto custa a pizza grande de calabresa?", 4500],
      ["nove e cinquenta e cinco quanto custa a pizza grande de calabresa?", 4500],
      ["quanto custa 3 pizzas grandes de calabresa às 18:30?", 13500],
    ];
    for (const [texto, preco] of casos) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(preco);
    }
    // Quantidade real com produto depois continua confirmando.
    for (const texto of [
      "quanto custa duas e meia pizzas grandes de calabresa?",
      "quanto custa sete e quinze pizzas grandes de calabresa?",
      "quanto custa 18 30 pizzas grandes de calabresa?",
      "quanto custa 2027 pizzas grandes de calabresa?",
      "quanto custa 1/2 pizza grande de calabresa?",
    ]) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("confirmacao");
      expect(r?.precoCents, texto).toBeUndefined();
    }
  });
  it("data por extenso, mês de ano, feriado nomeado, refeição e advérbio precificam", () => {
    const casos: [string, number][] = [
      ["quinze de agosto quanto custa a pizza grande de calabresa?", 4500],
      ["primeiro de maio quanto custa a pizza grande de calabresa?", 4500],
      ["quanto custa o suco de cajá quinze de agosto?", 800],
      ["quanto custa o calzone de frango primeiro de maio?", 3000],
      ["dezembro de 2027 quanto custa a pizza grande de calabresa?", 4500],
      ["vinte e cinco de dezembro quanto custa a pizza grande de calabresa?", 4500],
      ["em dezembro de 2027 quanto custa a pizza grande de calabresa?", 4500],
      ["no réveillon quanto custa a pizza grande de calabresa?", 4500],
      ["na sexta-feira santa quanto custa a pizza grande de calabresa?", 4500],
      ["na quarta-feira de cinzas quanto custa a pizza grande de calabresa?", 4500],
      ["no dia do trabalho quanto custa a pizza grande de calabresa?", 4500],
      ["depois do almoço quanto custa a pizza grande de calabresa?", 4500],
      ["antes da janta quanto custa a pizza grande de calabresa?", 4500],
      ["depois do jantar quanto custa a pizza grande de calabresa?", 4500],
      ["quanto custa a macarronada de carne G depois do almoço?", 5000],
      ["quanto custa o suco de cajá antes da janta?", 800],
      ["neste momento quanto custa a pizza grande de calabresa?", 4500],
      ["de imediato quanto custa a pizza grande de calabresa?", 4500],
      ["o quanto antes quanto custa a pizza grande de calabresa?", 4500],
      ["assim que possível quanto custa a pizza grande de calabresa?", 4500],
      ["mais à noite quanto custa a pizza grande de calabresa?", 4500],
      ["rapidinho quanto custa a pizza grande de calabresa?", 4500],
      ["quanto custa quinze pizzas grandes de calabresa quinze de agosto?", 67500],
    ];
    for (const [texto, preco] of casos) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(preco);
    }
    expect(pergunta("tem promoção dentro de uma semana?")?.tipo).toBe("sem_promocao");
    expect(pergunta("tem cupom cada semana?")?.tipo).toBe("cupom");
    expect(
      pergunta("quanto custa a pizza grande de calabresa no réveillon?", {
        esgotadosIds: ["flavor-calabresa"],
      })?.tipo,
    ).toBe("indisponivel");
  });
  it("não apaga item/sabor/quantidade reais nem esconde segundo item; menores e flag", () => {
    expect(pergunta("quanto custa 2 pizzas grandes de calabresa dentro de uma semana?")?.precoCents).toBe(9000);
    expect(pergunta("quanto custa a pizza grande calabresa/mussarela durante o carnaval?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa meia calabresa meia portuguesa grande dentro de uma semana?")?.precoCents).toBe(4900);
    expect(
      pergunta("quanto custa a pizza grande de calabresa com borda de cheddar dentro de uma semana?")?.precoCents,
    ).toBe(5500);
    for (const texto of [
      "quanto custa a vitamina de banana e uma segunda de banana?",
      "quanto custa a vitamina de banana e uma segunda dentro de uma semana?",
      "quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon, tira eles dois?",
      "quanto custa 2 pizzas grandes de calabresa, não, 3 dentro de uma semana?",
    ]) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("confirmacao");
      expect(r?.precoCents, texto).toBeUndefined();
    }
    const sobremesa = pergunta("quanto custa a pizza grande de calabresa e uma sobremesa dentro de uma semana?");
    expect(sobremesa?.tipo).toBe("confirmacao");
    expect(sobremesa?.mensagem).toContain("sobremesa");
    expect(sobremesa?.mensagem).not.toContain("semana");
    // Menores da reauditoria 12: pergunta citando o extra, sem lista.
    for (const texto of [
      "quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon, abandona os dois?",
      "quanto custa a pizza grande de calabresa com borda de cheddar, deixa a borda de lado?",
    ]) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("confirmacao");
      expect(r?.precoCents, texto).toBeUndefined();
      expect(r?.mensagem, texto).toContain("Qual vale");
      expect(r?.mensagem, texto).not.toContain("adicional de qual");
      expect(r?.mensagem, texto).not.toContain("borda de qual");
    }
    expect(
      pergunta("quanto custa a pizza grande de calabresa sem borda e sem adicional, abandona os dois?")?.precoCents,
    ).toBe(4500);
    expect(pergunta("05.01.2027 quanto custa a pizza grande de calabresa?")?.precoCents).toBe(4500);
    expect(responderPrecoWhatsApp("dentro de uma semana quanto custa a pizza grande de calabresa?")).toBeNull();
    expect(responderPrecoWhatsApp("quanto custa a pizza grande de calabresa às 18:30?")).toBeNull();
    expect(PRECOS_WHATSAPP_HABILITADO).toBe(false);
  });
});

describe("reauditoria 13: tempo por construção de verdade é contexto", () => {
  it("hora Nh/horas em ponto, meio-dia e minutos, N para as N e HH:MMh precificam", () => {
    const casos: [string, number][] = [
      ["quanto custa a pizza grande de calabresa às 8h em ponto?", 4500],
      ["8h em ponto quanto custa a pizza grande de calabresa?", 4500],
      ["quanto custa a pizza grande de calabresa 18h em ponto?", 4500],
      ["quanto custa a pizza grande de calabresa 21h em ponto?", 4500],
      ["quanto custa a pizza grande de calabresa às nove horas em ponto?", 4500],
      ["quanto custa o suco de cajá oito horas em ponto?", 800],
      ["quanto custa a vitamina de banana oito horas em ponto?", 1000],
      ["quanto custa a coxinha de frango 21h em ponto?", 800],
      ["quanto custa a pizza grande de calabresa meio-dia e quinze?", 4500],
      ["quanto custa a pizza grande de calabresa meia-noite e quinze?", 4500],
      ["meio-dia e quinze quanto custa a pizza grande de calabresa?", 4500],
      ["quanto custa a pizza grande de calabresa dez para as sete?", 4500],
      ["quanto custa a pizza grande de calabresa quinze para as oito?", 4500],
      ["quinze para as oito quanto custa a pizza grande de calabresa?", 4500],
      ["quanto custa a pizza grande de calabresa faltam dez para as sete?", 4500],
      ["quanto custa a pizza grande de calabresa dez pras sete?", 4500],
      ["quanto custa a pizza grande de calabresa às 18:30h?", 4500],
      ["18:30h quanto custa a pizza grande de calabresa?", 4500],
      ["quanto custa o calzone de frango às 18:30h?", 3000],
      ["quanto custa 2 pizzas grandes de calabresa às 8h em ponto?", 9000],
    ];
    for (const [texto, preco] of casos) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(preco);
    }
  });
  it("data dia algarismo de mês de ano e dd/mm/aa precificam", () => {
    const casos: [string, number][] = [
      ["quanto custa a pizza grande de calabresa 15 de agosto de 2027?", 4500],
      ["15 de agosto de 2027 quanto custa a pizza grande de calabresa?", 4500],
      ["quanto custa a pizza grande de calabresa 3 de março de 2027?", 4500],
      ["quanto custa o suco de cajá 15 de agosto de 2027?", 800],
      ["quanto custa a pizza grande de calabresa 03/03/27?", 4500],
      ["03/03/27 quanto custa a pizza grande de calabresa?", 4500],
      ["quanto custa a pizza grande de calabresa 15/08/27?", 4500],
      ["quanto custa a vitamina de banana 03/03/27?", 1000],
      ["quanto custa quinze pizzas grandes de calabresa 15 de agosto de 2027?", 67500],
      ["quanto custa 2 pizzas grandes de calabresa 03/03/27?", 9000],
    ];
    for (const [texto, preco] of casos) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(preco);
    }
  });
  it("prazo daqui/em/dentro de/até/prazo de + min/minutinhos/instante/dias úteis precifica", () => {
    const casos: [string, number][] = [
      ["quanto custa a pizza grande de calabresa daqui a 45min?", 4500],
      ["daqui a 45min quanto custa a pizza grande de calabresa?", 4500],
      ["quanto custa a pizza grande de calabresa daqui a 45 min?", 4500],
      ["quanto custa a pizza grande de calabresa daqui a 10 minutinhos?", 4500],
      ["quanto custa a pizza grande de calabresa daqui a 2 minutinhos?", 4500],
      ["quanto custa a pizza grande de calabresa daqui a um instante?", 4500],
      ["quanto custa a pizza grande de calabresa em 45 min?", 4500],
      ["quanto custa a pizza grande de calabresa dentro de 45 min?", 4500],
      ["quanto custa a pizza grande de calabresa em até 2 dias?", 4500],
      ["quanto custa a pizza grande de calabresa no prazo de 2 dias?", 4500],
      ["quanto custa a pizza grande de calabresa no prazo de uma semana?", 4500],
      ["quanto custa a pizza grande de calabresa dentro do prazo de uma semana?", 4500],
      ["quanto custa a pizza grande de calabresa dentro de 3 dias úteis?", 4500],
      ["quanto custa a pizza grande de calabresa dentro de 5 dias úteis?", 4500],
      ["quanto custa a pizza grande de calabresa de amanhã a uma semana?", 4500],
      ["quanto custa a pizza grande de calabresa faltam 3 dias?", 4500],
      ["faltam 3 dias, quanto custa a pizza grande de calabresa?", 4500],
      ["quanto custa o calzone de frango daqui a 45min?", 3000],
      ["quanto custa o suco de cajá daqui a um instante?", 800],
    ];
    for (const [texto, preco] of casos) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(preco);
    }
  });
  it("frequência vezes/x por unidade, de N em N, às + dia plural precifica", () => {
    const casos: [string, number][] = [
      ["quanto custa a pizza grande de calabresa duas vezes por semana?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes por mês?", 4500],
      ["quanto custa a pizza grande de calabresa uma vez por mês?", 4500],
      ["quanto custa a pizza grande de calabresa uma vez por semana?", 4500],
      ["quanto custa a pizza grande de calabresa 3x por semana?", 4500],
      ["quanto custa a pizza grande de calabresa de 15 em 15 dias?", 4500],
      ["quanto custa a pizza grande de calabresa de 8 em 8 dias?", 4500],
      ["quanto custa a pizza grande de calabresa às sextas?", 4500],
      ["quanto custa a pizza grande de calabresa aos sábados?", 4500],
      ["quanto custa a pizza grande de calabresa todo santo dia?", 4500],
      ["quanto custa a pizza grande de calabresa em dias alternados?", 4500],
      ["quanto custa o suco de cajá duas vezes por semana?", 800],
      ["quanto custa a macarronada de carne G duas vezes por semana?", 5000],
      ["quanto custa 2 pizzas grandes de calabresa duas vezes por semana?", 9000],
    ];
    for (const [texto, preco] of casos) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(preco);
    }
  });
  it("período ordinal semana/meados/último dia/durante estação e férias precifica em qualquer produto", () => {
    const casos: [string, number][] = [
      ["quanto custa a pizza grande de calabresa na primeira semana do mês?", 4500],
      ["quanto custa a pizza grande de calabresa na última semana do mês?", 4500],
      ["quanto custa a pizza grande de calabresa em meados do mês?", 4500],
      ["quanto custa a pizza grande de calabresa em meados de julho?", 4500],
      ["quanto custa a pizza grande de calabresa no último dia do mês?", 4500],
      ["quanto custa a macarronada de carne G durante o verão?", 5000],
      ["quanto custa a pizza grande de calabresa durante o verão?", 4500],
      ["quanto custa a coxinha de frango durante as férias?", 800],
      ["quanto custa a vitamina de banana durante as férias?", 1000],
      ["quanto custa o suco de cajá durante as férias?", 800],
      ["quanto custa a pizza grande de calabresa na passagem de ano?", 4500],
      ["quanto custa a pizza grande de calabresa ao entardecer?", 4500],
      ["quanto custa a pizza grande de calabresa ao anoitecer?", 4500],
    ];
    for (const [texto, preco] of casos) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(preco);
    }
  });
  it("refeição/advérbio/feriado e menores precificam; guardas e flag intactas", () => {
    const casos: [string, number][] = [
      ["quanto custa a pizza grande de calabresa antes do lanche?", 4500],
      ["quanto custa a pizza grande de calabresa depois do lanche?", 4500],
      ["quanto custa a pizza grande de calabresa na hora do café?", 4500],
      ["quanto custa a pizza grande de calabresa depois de almoçar?", 4500],
      ["quanto custa a pizza grande de calabresa antes de jantar?", 4500],
      ["quanto custa a pizza grande de calabresa neste instante?", 4500],
      ["quanto custa a pizza grande de calabresa nesse instante?", 4500],
      ["quanto custa a pizza grande de calabresa mais cedo?", 4500],
      ["quanto custa a pizza grande de calabresa mais tarde?", 4500],
      ["quanto custa a pizza grande de calabresa de tardinha?", 4500],
      ["quanto custa a pizza grande de calabresa de manhãzinha?", 4500],
      ["quanto custa a pizza grande de calabresa quando der?", 4500],
      ["quanto custa a pizza grande de calabresa quando puder?", 4500],
      ["quanto custa a pizza grande de calabresa no feriado prolongado?", 4500],
      ["quanto custa a pizza grande de calabresa em dia útil?", 4500],
      ["quanto custa a pizza grande de calabresa no sábado de aleluia?", 4500],
      ["quanto custa a pizza grande de calabresa no dia da consciência negra?", 4500],
      ["quanto custa o guaraná 2l na independência?", 1300],
      ["quanto custa a vitamina de banana na independência?", 1000],
      // Menores da reauditoria 13, corrigidos junto.
      ["semana passada quanto custava a pizza grande de calabresa?", 4500],
      ["quanto custa a pizza grande de calabresa no horário comercial?", 4500],
      ["quanto custa a pizza grande de calabresa na hora do rush?", 4500],
      ["quanto custa a pizza grande de calabresa antes do jogo?", 4500],
      ["quanto custa a pizza grande de calabresa depois da missa?", 4500],
      ["quanto custa a pizza grande de calabresa antes de dormir?", 4500],
      ["quanto custa a pizza grande de calabresa ao acordar?", 4500],
      ["quanto custa a pizza grande de calabresa dia sim dia não?", 4500],
      // Extra mantido com tempo novo soma; só o item perguntado.
      ["quanto custa a pizza grande de calabresa com borda de cheddar daqui a 45min?", 5500],
      ["quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon às 8h em ponto?", 6500],
      ["quanto custa só a pizza grande de calabresa em dias alternados?", 4500],
      ["quanto custa a pizza grande metade calabresa metade mussarela na última semana do mês?", 4500],
      ["quanto custa a pizza grande calabresa/mussarela 03/03/27?", 4500],
    ];
    for (const [texto, preco] of casos) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(preco);
    }
    // Guardas: cancelar coletivo, ordinal, metade/fração, quantidade
    // real com produto depois, autocorreção e segundo item confirmam.
    for (const texto of [
      "quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon, tira eles dois daqui a 45min?",
      "quanto custa a vitamina de banana e uma segunda de banana às sextas?",
      "quanto custa 1/2 pizza grande de calabresa daqui a 45min?",
      "quanto custa a pizza grande de calabresa e mussarela?",
      "quanto custa duas e meia pizzas grandes de calabresa?",
      "quanto custa sete e quinze pizzas grandes de calabresa?",
      "quanto custa 18 30 pizzas grandes de calabresa?",
      "quanto custa 2027 pizzas grandes de calabresa?",
      "quanto custa quinze para as oito pizzas grandes de calabresa?",
      "quanto custa meio-dia e quinze pizzas grandes de calabresa?",
      "quanto custa 03/03/27 pizzas grandes de calabresa?",
      "quanto custa 18:30h pizzas grandes de calabresa?",
      "quanto custa 45min pizzas grandes de calabresa?",
      "quanto custa 2 pizzas grandes de calabresa, não, 3 daqui a 45min?",
    ]) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("confirmacao");
      expect(r?.precoCents, texto).toBeUndefined();
    }
    const sobremesa = pergunta("quanto custa a pizza grande de calabresa e uma sobremesa daqui a 45min?");
    expect(sobremesa?.tipo).toBe("confirmacao");
    expect(sobremesa?.mensagem).toContain("sobremesa");
    expect(sobremesa?.mensagem).not.toContain("45min");
    expect(pergunta("tem promoção daqui a 45min?")?.tipo).toBe("sem_promocao");
    expect(pergunta("tem cupom às sextas?")?.tipo).toBe("cupom");
    expect(
      pergunta("quanto custa a pizza grande de calabresa daqui a 45min?", {
        esgotadosIds: ["flavor-calabresa"],
      })?.tipo,
    ).toBe("indisponivel");
    expect(responderPrecoWhatsApp("quanto custa a pizza grande de calabresa daqui a 45min?")).toBeNull();
    expect(responderPrecoWhatsApp("quanto custa a pizza grande de calabresa às 8h em ponto?")).toBeNull();
    expect(PRECOS_WHATSAPP_HABILITADO).toBe(false);
  });
});

describe("reauditoria 14: frequência N vezes/x + preposição + unidade nunca é quantidade", () => {
  it("vezes ao/na/no/por dia/semana/mês/ano/noite precifica 1x em qualquer produto/posição", () => {
    const casos: [string, number][] = [
      // Frases exatas da sonda da reauditoria 14 (cobravam 2x/3x calado).
      ["quanto custa a pizza grande de calabresa duas vezes ao dia?", 4500],
      ["quanto custa o suco de cajá duas vezes ao dia?", 800],
      ["quanto custa a vitamina de banana três vezes ao dia?", 1000],
      ["quanto custa a pizza grande de calabresa uma vez ao dia?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes na semana?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes no mês?", 4500],
      ["quanto custa a pizza grande de calabresa 2x ao dia?", 4500],
      ["quanto custa a pizza grande de calabresa 3x ao dia?", 4500],
      // Vizinhos da mesma construção.
      ["quanto custa a pizza grande de calabresa duas vezes por dia?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes por noite?", 4500],
      ["quanto custa a pizza grande de calabresa uma vez à tarde?", 4500],
      ["quanto custa a pizza grande de calabresa três vezes na semana?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes no ano?", 4500],
      ["quanto custa a pizza grande de calabresa 2x na semana?", 4500],
      ["quanto custa a pizza grande de calabresa 3x no mês?", 4500],
      ["duas vezes ao dia quanto custa a pizza grande de calabresa?", 4500],
      ["quanto custa a coxinha de frango duas vezes ao dia?", 800],
      ["quanto custa a macarronada de carne G três vezes ao dia?", 5000],
      // Quantidade real continua multiplicando; frequência não soma.
      ["quanto custa 2 pizzas grandes de calabresa duas vezes ao dia?", 9000],
      ["quanto custa 3 sucos de cajá duas vezes ao dia?", 2400],
      ["quanto custa 15 pizzas grandes de calabresa duas vezes ao dia?", 67500],
      ["quanto custa a pizza grande de calabresa duas vezes?", 9000],
      ["quanto custa quinze pizzas grandes de calabresa 15 de agosto?", 67500],
      ["quanto custa a pizza grande de calabresa com borda de cheddar duas vezes ao dia?", 5500],
      ["quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon 2x ao dia?", 6500],
    ];
    for (const [texto, preco] of casos) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(preco);
    }
  });
  it("até + tempo, antes/depois das + hora, hora falada 13-24 e HHhMMmin precificam", () => {
    const casos: [string, number][] = [
      ["quanto custa a pizza grande de calabresa até amanhã?", 4500],
      ["quanto custa o suco de cajá até amanhã?", 800],
      ["quanto custa a pizza grande de calabresa até o fim do mês?", 4500],
      ["quanto custa a pizza grande de calabresa até hoje?", 4500],
      ["quanto custa a pizza grande de calabresa até o fim da semana?", 4500],
      ["quanto custa a pizza grande de calabresa até dezembro?", 4500],
      ["quanto custa a pizza grande de calabresa até às oito?", 4500],
      ["quanto custa a pizza grande de calabresa até às 18:30?", 4500],
      ["quanto custa a pizza grande de calabresa depois das seis?", 4500],
      ["quanto custa a pizza grande de calabresa depois das sete?", 4500],
      ["quanto custa a pizza grande de calabresa antes das oito?", 4500],
      ["quanto custa a pizza grande de calabresa antes das 8h?", 4500],
      ["quanto custa a pizza grande de calabresa depois das dezenove horas?", 4500],
      ["quanto custa a pizza grande de calabresa antes do meio-dia?", 4500],
      ["quanto custa a pizza grande de calabresa às dezenove horas?", 4500],
      ["quanto custa a pizza grande de calabresa às vinte horas?", 4500],
      ["quanto custa a pizza grande de calabresa às vinte e uma horas?", 4500],
      ["quanto custa a pizza grande de calabresa às treze horas?", 4500],
      ["quanto custa a pizza grande de calabresa 18h30min?", 4500],
      ["quanto custa a pizza grande de calabresa às 18h30min?", 4500],
      ["quanto custa a pizza grande de calabresa 8h05min?", 4500],
      ["quanto custa duas pizzas grandes de calabresa depois das seis?", 9000],
    ];
    for (const [texto, preco] of casos) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(preco);
    }
  });
  it("todo santo/toda santa + dia, dias úteis, férias de mês, prazo de min, faltando/restam precificam", () => {
    const casos: [string, number][] = [
      ["quanto custa a pizza grande de calabresa todo santo domingo?", 4500],
      ["quanto custa a pizza grande de calabresa toda santa sexta?", 4500],
      ["quanto custa a pizza grande de calabresa todo santo sábado?", 4500],
      ["quanto custa a pizza grande de calabresa toda santa segunda-feira?", 4500],
      ["quanto custa a pizza grande de calabresa nos dias úteis?", 4500],
      ["quanto custa a pizza grande de calabresa em dias úteis?", 4500],
      ["quanto custa o suco de cajá nos dias úteis?", 800],
      ["quanto custa a pizza grande de calabresa durante as férias de julho?", 4500],
      ["quanto custa a pizza grande de calabresa nas férias de dezembro?", 4500],
      ["quanto custa a coxinha de frango durante as férias de julho?", 800],
      ["quanto custa a pizza grande de calabresa no prazo de 45min?", 4500],
      ["quanto custa a pizza grande de calabresa prazo de 30min?", 4500],
      ["quanto custa a pizza grande de calabresa faltando 3 dias?", 4500],
      ["quanto custa a pizza grande de calabresa restam 3 dias?", 4500],
      ["quanto custa a pizza grande de calabresa falta 1 dia?", 4500],
      ["quanto custa a pizza grande de calabresa restando uma semana?", 4500],
      ["quanto custa a pizza grande de calabresa faltam 45min?", 4500],
    ];
    for (const [texto, preco] of casos) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(preco);
    }
  });
  it("por enquanto, um pouco mais cedo/tarde, mais cedo possível e alta madrugada precificam", () => {
    const casos: [string, number][] = [
      ["quanto custa a pizza grande de calabresa por enquanto?", 4500],
      ["por enquanto quanto custa a pizza grande de calabresa?", 4500],
      ["quanto custa a pizza grande de calabresa um pouco mais cedo?", 4500],
      ["quanto custa a pizza grande de calabresa um pouco mais tarde?", 4500],
      ["quanto custa a pizza grande de calabresa o mais cedo possível?", 4500],
      ["quanto custa a pizza grande de calabresa o mais tarde possível?", 4500],
      ["quanto custa a pizza grande de calabresa na alta madrugada?", 4500],
      ["quanto custa a pizza grande de calabresa de alta madrugada?", 4500],
    ];
    for (const [texto, preco] of casos) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(preco);
    }
  });
  it("guardas: hora/data colada no produto, ordinal, cancelar coletivo, autocorreção e segundo item confirmam", () => {
    for (const texto of [
      "quanto custa depois das oito pizzas grandes de calabresa?",
      "quanto custa depois das oito e quinze pizzas grandes de calabresa?",
      "quanto custa às dezenove pizzas grandes de calabresa?",
      "quanto custa até às oito pizzas grandes de calabresa?",
      "quanto custa 18h30min pizzas grandes de calabresa?",
      "quanto custa quinze para as oito pizzas grandes de calabresa?",
      "quanto custa meio-dia e quinze pizzas grandes de calabresa?",
      "quanto custa 03/03/27 pizzas grandes de calabresa?",
      "quanto custa 18:30h pizzas grandes de calabresa?",
      "quanto custa 45min pizzas grandes de calabresa?",
      "quanto custa duas e meia pizzas grandes de calabresa duas vezes ao dia?",
      "quanto custa sete e quinze pizzas grandes de calabresa até amanhã?",
      "quanto custa 18 30 pizzas grandes de calabresa?",
      "quanto custa 2027 pizzas grandes de calabresa?",
      "quanto custa 1/2 pizza grande de calabresa duas vezes ao dia?",
      "quanto custa a pizza grande de calabresa e mussarela duas vezes ao dia?",
      "quanto custa a vitamina de banana e uma segunda de banana duas vezes ao dia?",
      "quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon, tira eles dois duas vezes ao dia?",
      "quanto custa 2 pizzas grandes de calabresa, não, 3 duas vezes ao dia?",
      "quanto custa restam 3 pizzas grandes de calabresa?",
    ]) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("confirmacao");
      expect(r?.precoCents, texto).toBeUndefined();
    }
    const sobremesa = pergunta("quanto custa a pizza grande de calabresa e uma sobremesa duas vezes ao dia?");
    expect(sobremesa?.tipo).toBe("confirmacao");
    expect(sobremesa?.mensagem).toContain("sobremesa");
    // Metade, só o item, promoção/cupom/esgotado e flag intactas.
    expect(pergunta("quanto custa a pizza grande metade calabresa metade mussarela duas vezes ao dia?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa só a pizza grande de calabresa duas vezes ao dia?")?.precoCents).toBe(4500);
    expect(pergunta("tem promoção duas vezes ao dia?")?.tipo).toBe("sem_promocao");
    expect(pergunta("tem cupom até amanhã?")?.tipo).toBe("cupom");
    expect(
      pergunta("quanto custa a pizza grande de calabresa duas vezes ao dia?", {
        esgotadosIds: ["flavor-calabresa"],
      })?.tipo,
    ).toBe("indisponivel");
    expect(responderPrecoWhatsApp("quanto custa a pizza grande de calabresa duas vezes ao dia?")).toBeNull();
    expect(responderPrecoWhatsApp("quanto custa a pizza grande de calabresa até amanhã?")).toBeNull();
    expect(PRECOS_WHATSAPP_HABILITADO).toBe(false);
  });
});

describe("reauditoria 15: frequência aos/às + plural, todo + dia e a cada + unidade nunca é quantidade", () => {
  it("vezes/vez/x + aos/às plural, todo/toda + dia e a cada + unidade precifica 1x em qualquer produto/posição", () => {
    const casos: [string, number][] = [
      // Frases exatas da sonda da reauditoria 15 (cobravam 2x/3x calado).
      ["quanto custa a pizza grande de calabresa duas vezes aos sábados?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes aos domingos?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes às segundas?", 4500],
      ["quanto custa o suco de cajá duas vezes aos sábados?", 800],
      ["quanto custa a vitamina de banana três vezes às sextas?", 1000],
      ["quanto custa a pizza grande de calabresa duas vezes todo sábado?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes a cada semana?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes a cada dia?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes a cada mês?", 4500],
      // Confirmavam à toa; posição não muda o resultado.
      ["quanto custa a pizza grande de calabresa uma vez aos sábados?", 4500],
      ["quanto custa a pizza grande de calabresa 2x aos sábados?", 4500],
      ["quanto custa a pizza grande de calabresa uma vez a cada semana?", 4500],
      ["duas vezes aos sábados, quanto custa a pizza grande de calabresa?", 4500],
      ["duas vezes a cada semana, quanto custa a pizza grande de calabresa?", 4500],
      // Vizinhos da mesma construção.
      ["quanto custa a pizza grande de calabresa duas vezes nos sábados?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes nas sextas-feiras?", 4500],
      ["quanto custa a pizza grande de calabresa três vezes a cada 15 dias?", 4500],
      ["quanto custa a pizza grande de calabresa 3x a cada mês?", 4500],
      ["quanto custa a pizza grande de calabresa uma vez todo sábado?", 4500],
      ["quanto custa a pizza grande de calabresa 2x todo sábado?", 4500],
      ["quanto custa duas vezes toda sexta a pizza grande de calabresa?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes toda semana?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes cada semana?", 4500],
      ["quanto custa a coxinha de frango duas vezes aos sábados?", 800],
      ["quanto custa a macarronada de carne G duas vezes a cada semana?", 5000],
      // Quantidade real continua multiplicando; frequência não soma.
      ["quanto custa 2 pizzas grandes de calabresa duas vezes aos sábados?", 9000],
      ["quanto custa 2 pizzas grandes de calabresa duas vezes a cada semana?", 9000],
      ["quanto custa 3 pizzas grandes de calabresa, peço duas vezes ao dia?", 13500],
      ["quanto custa a pizza grande de calabresa duas vezes?", 9000],
      ["quanto custa duas vezes a pizza grande de calabresa?", 9000],
      ["quanto custa a pizza grande metade calabresa metade mussarela duas vezes aos sábados?", 4500],
      ["quanto custa o suco de cajá com leite duas vezes aos sábados?", 900],
      ["quanto custa a pizza grande de calabresa com borda de cheddar duas vezes todo sábado?", 5500],
      ["quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon duas vezes a cada semana?", 6500],
    ];
    for (const [texto, preco] of casos) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(preco);
    }
  });
  it("hora falada composta colada no produto confirma; sem marcador multiplica e com horas precifica", () => {
    for (const texto of [
      // Frases exatas da sonda da reauditoria 15 (cobravam calado).
      "quanto custa às vinte e duas pizzas grandes de calabresa?",
      "quanto custa às vinte e três pizzas grandes de calabresa?",
      "quanto custa às vinte e uma pizzas grandes de calabresa?",
      "quanto custa depois das vinte e duas pizzas grandes de calabresa?",
      "quanto custa até às vinte e duas pizzas grandes de calabresa?",
      "quanto custa antes das vinte e três pizzas grandes de calabresa?",
      // Vizinhas com e quinze/meia e outros marcadores/produtos.
      "quanto custa às vinte e quatro pizzas grandes de calabresa?",
      "quanto custa depois das vinte e uma pizzas grandes de calabresa?",
      "quanto custa até às vinte e três pizzas grandes de calabresa?",
      "quanto custa antes das vinte e duas e meia pizzas grandes de calabresa?",
      "quanto custa às vinte e duas e quinze pizzas grandes de calabresa?",
      "quanto custa às vinte e uma e meia pizzas grandes de calabresa?",
      "quanto custa depois das oito pizzas grandes de calabresa?",
      "quanto custa às dezenove pizzas grandes de calabresa?",
    ]) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("confirmacao");
      expect(r?.precoCents, texto).toBeUndefined();
    }
    // Sem marcador é quantidade real; com "horas" é hora e precifica 1x.
    expect(pergunta("quanto custa vinte e duas pizzas grandes de calabresa?")?.precoCents).toBe(99000);
    expect(pergunta("quanto custa vinte e três pizzas grandes de calabresa?")?.precoCents).toBe(103500);
    expect(pergunta("quanto custa oito pizzas grandes de calabresa?")?.precoCents).toBe(36000);
    expect(pergunta("quanto custa a pizza grande de calabresa às vinte e duas horas?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa depois das vinte e duas horas?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa depois das vinte e duas e quinze?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa às vinte e três e meia?")?.precoCents).toBe(4500);
  });
  it("até refeição/próximo mês, N dias depois, férias escolares, prazo máximo, falta pouco, mais tarde um pouco e N pessoas precificam", () => {
    const casos: [string, number][] = [
      // Frases exatas da classe da reauditoria 15 (confirmavam à toa).
      ["quanto custa a pizza grande de calabresa até o almoço?", 4500],
      ["quanto custa a pizza grande de calabresa até o jantar?", 4500],
      ["quanto custa a pizza grande de calabresa até o próximo mês?", 4500],
      ["quanto custa a pizza grande de calabresa três dias depois?", 4500],
      ["quanto custa a pizza grande de calabresa nas férias escolares?", 4500],
      ["quanto custa a pizza grande de calabresa no prazo máximo de 1h?", 4500],
      ["quanto custa a pizza grande de calabresa faltando pouco?", 4500],
      ["quanto custa a pizza grande de calabresa falta pouco?", 4500],
      ["quanto custa a pizza grande de calabresa mais tarde um pouco?", 4500],
      ["quanto custa a pizza grande de calabresa para 10 pessoas?", 4500],
      ["somos 20 pessoas, quanto custa a pizza grande de calabresa?", 4500],
      // Vizinhos da mesma construção, outros produtos/posições.
      ["quanto custa a pizza grande de calabresa até a janta?", 4500],
      ["quanto custa a pizza grande de calabresa até o café da manhã?", 4500],
      ["quanto custa a pizza grande de calabresa até o próximo ano?", 4500],
      ["quanto custa a pizza grande de calabresa até a próxima semana?", 4500],
      ["quanto custa a pizza grande de calabresa até o mês que vem?", 4500],
      ["quanto custa a pizza grande de calabresa uma semana depois?", 4500],
      ["quanto custa a pizza grande de calabresa 2 dias depois?", 4500],
      ["quanto custa o suco de cajá três dias depois?", 800],
      ["quanto custa a pizza grande de calabresa durante as férias escolares?", 4500],
      ["quanto custa a pizza grande de calabresa no prazo máximo de 2 dias?", 4500],
      ["quanto custa a pizza grande de calabresa prazo máximo de uma semana?", 4500],
      ["quanto custa a pizza grande de calabresa prazo de no máximo 2 dias?", 4500],
      ["quanto custa a pizza grande de calabresa faltando pouquinho?", 4500],
      ["quanto custa a pizza grande de calabresa mais cedo um pouco?", 4500],
      ["quanto custa a pizza grande de calabresa pra 10 pessoas?", 4500],
      ["quanto custa a pizza grande de calabresa para dez pessoas?", 4500],
      ["são 20 pessoas quanto custa a pizza grande de calabresa?", 4500],
      ["quanto custa 2 pizzas grandes de calabresa para 10 pessoas?", 9000],
    ];
    for (const [texto, preco] of casos) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(preco);
    }
  });
  it("menores da reauditoria 15 precificam sem risco", () => {
    const casos: [string, number][] = [
      ["quanto custa a pizza grande de calabresa duas vezes/dia?", 4500],
      ["quanto custa a pizza grande de calabresa 2x/dia?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes/semana?", 4500],
      ["quanto custa a pizza grande de calabresa todo santo feriado?", 4500],
      ["quanto custa a pizza grande de calabresa no recesso de dezembro?", 4500],
      ["quanto custa a pizza grande de calabresa no recesso escolar?", 4500],
      ["quanto custa a pizza grande de calabresa de momento?", 4500],
      ["quanto custa a pizza grande de calabresa pra festa de 15 anos?", 4500],
      ["quanto custa a pizza grande de calabresa tenho 30 anos?", 4500],
    ];
    for (const [texto, preco] of casos) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(preco);
    }
  });
  it("guardas: cancelar coletivo, ordinal, metade/fração, quantidade quebrada, autocorreção e segundo item confirmam", () => {
    for (const texto of [
      "quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon, tira eles dois duas vezes aos sábados?",
      "quanto custa a vitamina de banana e uma segunda de banana duas vezes aos sábados?",
      "quanto custa 1/2 pizza grande de calabresa duas vezes aos sábados?",
      "quanto custa a pizza grande de calabresa e mussarela duas vezes aos sábados?",
      "quanto custa duas e meia pizzas grandes de calabresa duas vezes aos sábados?",
      "quanto custa sete e quinze pizzas grandes de calabresa até o almoço?",
      "quanto custa 18 30 pizzas grandes de calabresa?",
      "quanto custa 2027 pizzas grandes de calabresa?",
      "quanto custa 03/03/27 pizzas grandes de calabresa?",
      "quanto custa 2 pizzas grandes de calabresa, não, 3 duas vezes aos sábados?",
    ]) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("confirmacao");
      expect(r?.precoCents, texto).toBeUndefined();
    }
    const sobremesa = pergunta("quanto custa a pizza grande de calabresa e uma sobremesa duas vezes aos sábados?");
    expect(sobremesa?.tipo).toBe("confirmacao");
    expect(sobremesa?.mensagem).toContain("sobremesa");
    // Metade com barra, só o item, promoção/cupom/esgotado e flag intactas.
    expect(pergunta("quanto custa a pizza grande calabresa/mussarela duas vezes aos sábados?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa só a pizza grande de calabresa duas vezes aos sábados?")?.precoCents).toBe(4500);
    expect(pergunta("tem promoção duas vezes aos sábados?")?.tipo).toBe("sem_promocao");
    expect(pergunta("tem cupom até o almoço?")?.tipo).toBe("cupom");
    expect(
      pergunta("quanto custa a pizza grande de calabresa duas vezes aos sábados?", {
        esgotadosIds: ["flavor-calabresa"],
      })?.tipo,
    ).toBe("indisponivel");
    expect(responderPrecoWhatsApp("quanto custa a pizza grande de calabresa duas vezes aos sábados?")).toBeNull();
    expect(responderPrecoWhatsApp("quanto custa às vinte e duas pizzas grandes de calabresa?")).toBeNull();
    expect(PRECOS_WHATSAPP_HABILITADO).toBe(false);
  });
});

describe("reauditoria 16: frequência durante/dentro de/ao longo de/no decorrer de/em cada nunca é quantidade", () => {
  it("vezes/vez/x + preposição composta + unidade/dia precifica 1x em qualquer produto/posição", () => {
    const casos: [string, number][] = [
      // Frases exatas da sonda da reauditoria 16 (cobravam 2x/3x calado).
      ["quanto custa a pizza grande de calabresa duas vezes durante a semana?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes durante o mês?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes durante o dia?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes durante a quinzena?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes dentro da semana?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes dentro do mês?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes ao longo da semana?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes ao longo do mês?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes no decorrer da semana?", 4500],
      ["quanto custa o suco de cajá duas vezes durante a semana?", 800],
      ["quanto custa a vitamina de banana três vezes durante o mês?", 1000],
      ["quanto custa a pizza grande de calabresa duas vezes em cada semana?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes em cada mês?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes em cada sábado?", 4500],
      // Confirmavam à toa; posição não muda o resultado.
      ["quanto custa a pizza grande de calabresa 2x durante a semana?", 4500],
      ["quanto custa a pizza grande de calabresa 2x em cada semana?", 4500],
      ["quanto custa a pizza grande de calabresa 2x em cada mês?", 4500],
      ["quanto custa a pizza grande de calabresa uma vez durante a semana?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes durante os fins de semana?", 4500],
      ["quanto custa 3 pizzas grandes de calabresa, duas vezes durante a semana?", 13500],
      ["duas vezes durante a semana, quanto custa a pizza grande de calabresa?", 4500],
      ["duas vezes em cada semana, quanto custa a pizza grande de calabresa?", 4500],
      // Vizinhos da mesma construção, outros produtos/posições.
      ["quanto custa a pizza grande de calabresa duas vezes durante a noite?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes durante os dias úteis?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes dentro do dia?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes dentro da quinzena?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes ao longo do dia?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes ao longo da quinzena?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes no decorrer do mês?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes no decorrer do dia?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes em cada dia?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes em cada quinzena?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes em cada sexta-feira?", 4500],
      ["quanto custa a pizza grande de calabresa 3x ao longo da semana?", 4500],
      ["quanto custa a pizza grande de calabresa uma vez em cada semana?", 4500],
      ["quanto custa o suco de cajá duas vezes dentro da semana?", 800],
      ["quanto custa a vitamina de banana duas vezes em cada sábado?", 1000],
      ["quanto custa a coxinha de frango duas vezes ao longo da semana?", 800],
      ["quanto custa a pizza grande de calabresa duas vezes durante esta semana?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes durante a próxima semana?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes ao longo de toda a semana?", 4500],
      ["em cada semana, quanto custa a pizza grande de calabresa?", 4500],
      // Quantidade real continua multiplicando; frequência não soma.
      ["quanto custa 2 pizzas grandes de calabresa duas vezes em cada semana?", 9000],
      ["quanto custa vinte e duas pizzas grandes de calabresa duas vezes durante a semana?", 99000],
      ["quanto custa a pizza grande de calabresa duas vezes?", 9000],
      ["quanto custa a pizza grande metade calabresa metade mussarela duas vezes durante a semana?", 4500],
      ["quanto custa o suco de cajá com leite duas vezes em cada semana?", 900],
      ["quanto custa a pizza grande de calabresa com borda de cheddar duas vezes durante a semana?", 5500],
      ["quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon duas vezes em cada semana?", 6500],
      // Menor da reauditoria 16: adjetivo de frequência precifica.
      ["quanto custa a pizza grande de calabresa duas vezes semanal?", 4500],
      ["quanto custa a pizza grande de calabresa 2x semanal?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes mensal?", 4500],
    ];
    for (const [texto, preco] of casos) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(preco);
    }
  });
  it("até depois/antes de refeição, período de férias (escolares) e falta bem pouco precificam", () => {
    const casos: [string, number][] = [
      // Frases exatas da classe da reauditoria 16 (confirmavam à toa).
      ["quanto custa a pizza grande de calabresa até depois do almoço?", 4500],
      ["quanto custa a pizza grande de calabresa até antes do jantar?", 4500],
      ["quanto custa a pizza grande de calabresa até depois do jantar?", 4500],
      ["quanto custa a pizza grande de calabresa até antes do almoço?", 4500],
      ["quanto custa a pizza grande de calabresa no período de férias escolares?", 4500],
      ["quanto custa a pizza grande de calabresa no período de férias?", 4500],
      ["quanto custa a pizza grande de calabresa falta bem pouco?", 4500],
      ["quanto custa a pizza grande de calabresa faltando bem pouquinho?", 4500],
      ["quanto custa a pizza grande de calabresa falta bem pouquinho?", 4500],
      // Vizinhos da mesma construção, outros produtos.
      ["quanto custa a pizza grande de calabresa até depois da janta?", 4500],
      ["quanto custa a pizza grande de calabresa até antes da ceia?", 4500],
      ["quanto custa a pizza grande de calabresa até depois do lanche?", 4500],
      ["quanto custa a pizza grande de calabresa até depois de almoçar?", 4500],
      ["quanto custa a pizza grande de calabresa até antes de jantar?", 4500],
      ["quanto custa a pizza grande de calabresa até depois das oito?", 4500],
      ["quanto custa a pizza grande de calabresa até antes das oito?", 4500],
      ["quanto custa a pizza grande de calabresa até depois do natal?", 4500],
      ["quanto custa a pizza grande de calabresa até depois das férias?", 4500],
      ["quanto custa a pizza grande de calabresa durante o período de férias?", 4500],
      ["quanto custa a pizza grande de calabresa no período das férias escolares?", 4500],
      ["quanto custa a pizza grande de calabresa no período de férias de julho?", 4500],
      ["quanto custa a pizza grande de calabresa na época de férias?", 4500],
      ["quanto custa o suco de cajá até depois do almoço?", 800],
      ["quanto custa o suco de cajá no período de férias?", 800],
      ["quanto custa a pizza grande de calabresa faltando bem pouco?", 4500],
      ["quanto custa a pizza grande de calabresa restando bem pouco?", 4500],
      ["quanto custa a pizza grande de calabresa falta bem pouco tempo?", 4500],
    ];
    for (const [texto, preco] of casos) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(preco);
    }
  });
  it("guardas: cancelar coletivo, ordinal, metade/fração, quantidade quebrada, autocorreção e segundo item confirmam", () => {
    for (const texto of [
      "quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon, tira eles dois duas vezes durante a semana?",
      "quanto custa a vitamina de banana e uma segunda de banana duas vezes em cada semana?",
      "quanto custa 1/2 pizza grande de calabresa duas vezes durante a semana?",
      "quanto custa a pizza grande de calabresa e mussarela duas vezes durante a semana?",
      "quanto custa duas e meia pizzas grandes de calabresa duas vezes durante a semana?",
      "quanto custa sete e quinze pizzas grandes de calabresa até depois do almoço?",
      "quanto custa 18 30 pizzas grandes de calabresa duas vezes durante a semana?",
      "quanto custa 2027 pizzas grandes de calabresa no período de férias?",
      "quanto custa às vinte e duas pizzas grandes de calabresa duas vezes durante a semana?",
      "quanto custa até depois das oito pizzas grandes de calabresa?",
      "quanto custa 2 pizzas grandes de calabresa, não, 3 duas vezes durante a semana?",
      // Menor seguro da reauditoria 16: sem acento continua confirmando.
      "quanto custa as vinte e duas pizzas grandes de calabresa?",
    ]) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("confirmacao");
      expect(r?.precoCents, texto).toBeUndefined();
    }
    const sobremesa = pergunta("quanto custa a pizza grande de calabresa e uma sobremesa duas vezes durante a semana?");
    expect(sobremesa?.tipo).toBe("confirmacao");
    expect(sobremesa?.mensagem).toContain("sobremesa");
    // Hora não colada, metade com barra, só o item, promoção/cupom/
    // esgotado e flag intactas.
    expect(pergunta("quanto custa a pizza grande de calabresa às vinte e duas horas?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande calabresa/mussarela duas vezes durante a semana?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa só a pizza grande de calabresa duas vezes durante a semana?")?.precoCents).toBe(4500);
    expect(pergunta("tem promoção duas vezes durante a semana?")?.tipo).toBe("sem_promocao");
    expect(pergunta("tem cupom até depois do almoço?")?.tipo).toBe("cupom");
    expect(
      pergunta("quanto custa a pizza grande de calabresa duas vezes durante a semana?", {
        esgotadosIds: ["flavor-calabresa"],
      })?.tipo,
    ).toBe("indisponivel");
    expect(responderPrecoWhatsApp("quanto custa a pizza grande de calabresa duas vezes durante a semana?")).toBeNull();
    expect(responderPrecoWhatsApp("quanto custa a pizza grande de calabresa até depois do almoço?")).toBeNull();
    expect(PRECOS_WHATSAPP_HABILITADO).toBe(false);
  });
});

describe("reauditoria 17: frequência -mente, por cada e durante + estação nunca é quantidade", () => {
  it("vezes/vez/x + advérbio -mente (antes ou depois) precifica 1x em qualquer produto/posição", () => {
    const casos: [string, number][] = [
      // Frases exatas da sonda da reauditoria 17 (cobravam N vezes calado).
      ["quanto custa a pizza grande de calabresa duas vezes semanalmente?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes mensalmente?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes diariamente?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes anualmente?", 4500],
      ["quanto custa a pizza grande de calabresa três vezes quinzenalmente?", 4500],
      ["quanto custa o suco de cajá três vezes mensalmente?", 800],
      ["quanto custa a vitamina de banana duas vezes diariamente?", 1000],
      ["quanto custa a pizza grande de calabresa semanalmente duas vezes?", 4500],
      // Confirmavam à toa.
      ["quanto custa a pizza grande de calabresa 2x semanalmente?", 4500],
      ["quanto custa a pizza grande de calabresa uma vez semanalmente?", 4500],
      // Vizinhos da mesma construção, outros produtos/posições.
      ["duas vezes semanalmente, quanto custa a pizza grande de calabresa?", 4500],
      ["quanto custa a pizza grande de calabresa 3x mensalmente?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes bimestralmente?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes trimestralmente?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes semestralmente?", 4500],
      ["quanto custa a pizza grande de calabresa mensalmente três vezes?", 4500],
      ["quanto custa a pizza grande de calabresa semanalmente 2x?", 4500],
      ["quanto custa a macarronada de frango G duas vezes semanalmente?", 5500],
      ["quanto custa a coxinha de frango duas vezes mensalmente?", 800],
      // Quantidade real multiplica só ela; extra soma, não dobra.
      ["quanto custam 3 pizzas grandes de calabresa duas vezes semanalmente?", 13500],
      ["quanto custa a pizza grande de calabresa com borda de cheddar duas vezes semanalmente?", 5500],
      ["quanto custa a pizza grande metade calabresa metade mussarela duas vezes semanalmente?", 4500],
      ["quanto custa o suco de cajá com leite duas vezes mensalmente?", 900],
      // Sem cauda de tempo continua quantidade.
      ["quanto custa a pizza grande de calabresa duas vezes?", 9000],
    ];
    for (const [texto, preco] of casos) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(preco);
    }
  });
  it("vezes/vez/x + por cada + unidade/dia e durante/preposição + estação precificam 1x", () => {
    const casos: [string, number][] = [
      // Frases exatas da sonda da reauditoria 17 (cobravam 2x calado).
      ["quanto custa a pizza grande de calabresa duas vezes por cada semana?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes por cada mês?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes por cada dia?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes por cada sábado?", 4500],
      ["quanto custa o suco de cajá duas vezes por cada semana?", 800],
      ["quanto custa a pizza grande de calabresa duas vezes durante o verão?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes durante o inverno?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes durante o outono?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes durante a primavera?", 4500],
      // Vizinhos: vez/x, outras preposições com estação, quantidade real.
      ["quanto custa a pizza grande de calabresa 2x por cada semana?", 4500],
      ["quanto custa a pizza grande de calabresa uma vez por cada mês?", 4500],
      ["quanto custa a pizza grande de calabresa três vezes por cada quinzena?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes por cada fim de semana?", 4500],
      ["quanto custam 4 pizzas grandes de calabresa duas vezes por cada semana?", 18000],
      ["quanto custa a pizza grande de calabresa 2x durante o verão?", 4500],
      ["quanto custa a pizza grande de calabresa uma vez durante o verão?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes no verão?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes dentro do verão?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes ao longo do verão?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes durante as férias?", 4500],
      ["quanto custa o suco de cajá duas vezes durante o verão?", 800],
      ["quanto custa a vitamina de banana duas vezes por cada dia?", 1000],
    ];
    for (const [texto, preco] of casos) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(preco);
    }
  });
  it("preposição composta + cada, mesmo mês, pouco depois/antes, horário, tempo de férias, daqui a bem pouco e plural da vitamina precificam", () => {
    const casos: [string, number][] = [
      // Frases exatas da classe da reauditoria 17 (confirmavam à toa).
      ["quanto custa a pizza grande de calabresa duas vezes durante cada semana?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes dentro de cada mês?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes ao longo de cada mês?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes no decorrer de cada semana?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes no mesmo mês?", 4500],
      ["quanto custa a pizza grande de calabresa pouco depois do almoço?", 4500],
      ["quanto custa a pizza grande de calabresa pouco antes do jantar?", 4500],
      ["quanto custa a pizza grande de calabresa no horário do almoço?", 4500],
      ["quanto custa a pizza grande de calabresa em tempo de férias?", 4500],
      ["quanto custa a pizza grande de calabresa daqui a bem pouco?", 4500],
      ["quanto custam cinco vitaminas de banana?", 5000],
      ["quanto custam 5 vitaminas de banana?", 5000],
      ["quanto custam duas vitaminas de banana?", 2000],
      ["quanto custam cinco vitaminas de banana duas vezes por semana?", 5000],
      // Vizinhos da mesma construção.
      ["quanto custa a pizza grande de calabresa 2x durante cada semana?", 4500],
      ["quanto custa a pizza grande de calabresa uma vez dentro de cada mês?", 4500],
      ["quanto custa a pizza grande de calabresa durante cada semana?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes na mesma semana?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes no mesmo ano?", 4500],
      ["quanto custa a pizza grande de calabresa no mesmo mês?", 4500],
      ["quanto custa a pizza grande de calabresa pouco depois do jantar?", 4500],
      ["quanto custa a pizza grande de calabresa pouquinho antes do almoço?", 4500],
      ["quanto custa a pizza grande de calabresa bem pouco depois do almoço?", 4500],
      ["quanto custa a pizza grande de calabresa um pouco depois do almoço?", 4500],
      ["quanto custa a pizza grande de calabresa no horário do jantar?", 4500],
      ["quanto custa a pizza grande de calabresa em horário de almoço?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes no horário do almoço?", 4500],
      ["quanto custa a pizza grande de calabresa no tempo de férias?", 4500],
      ["quanto custa a pizza grande de calabresa em tempo de verão?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes em tempo de férias?", 4500],
      ["quanto custa a pizza grande de calabresa daqui a bem pouquinho?", 4500],
      ["quanto custa a pizza grande de calabresa daqui a um pouquinho?", 4500],
      ["quanto custam três vitaminas de banana?", 3000],
      ["quanto custam duas vitaminas banana?", 2000],
      ["quanto custa uma vitamina de banana?", 1000],
      // Menor da reauditoria 17.
      ["quanto custa a pizza grande de calabresa? falta bem pouquinho pra fechar", 4500],
    ];
    for (const [texto, preco] of casos) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(preco);
    }
    // Plural sem sabor continua confirmando qual.
    expect(pergunta("quanto custam cinco vitaminas?")?.tipo).toBe("confirmacao");
  });
  it("guardas: hora colada, cancelar coletivo, ordinal, metade/fração, quantidade quebrada, autocorreção e segundo item confirmam", () => {
    for (const texto of [
      "quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon, tira eles dois duas vezes semanalmente?",
      "quanto custa a vitamina de banana e uma segunda de banana duas vezes por cada semana?",
      "quanto custa 1/2 pizza grande de calabresa duas vezes durante o verão?",
      "quanto custa a pizza grande de calabresa e mussarela duas vezes semanalmente?",
      "quanto custa duas e meia pizzas grandes de calabresa duas vezes por cada semana?",
      "quanto custa sete e quinze pizzas grandes de calabresa pouco depois do almoço?",
      "quanto custa 18 30 pizzas grandes de calabresa duas vezes durante o verão?",
      "quanto custa 2027 pizzas grandes de calabresa em tempo de férias?",
      "quanto custa às vinte e duas pizzas grandes de calabresa duas vezes semanalmente?",
      "quanto custa 2 pizzas grandes de calabresa, não, 3 duas vezes semanalmente?",
    ]) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("confirmacao");
      expect(r?.precoCents, texto).toBeUndefined();
    }
    const sobremesa = pergunta("quanto custa a pizza grande de calabresa e uma sobremesa duas vezes semanalmente?");
    expect(sobremesa?.tipo).toBe("confirmacao");
    expect(sobremesa?.mensagem).toContain("sobremesa");
    // Hora não colada, metade com barra, só o item, promoção/cupom/
    // esgotado e flag intactas.
    expect(pergunta("quanto custa a pizza grande de calabresa depois das vinte e duas e meia?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande calabresa/mussarela duas vezes semanalmente?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa só a pizza grande de calabresa duas vezes por cada semana?")?.precoCents).toBe(4500);
    expect(pergunta("tem promoção duas vezes semanalmente?")?.tipo).toBe("sem_promocao");
    expect(pergunta("tem cupom pouco depois do almoço?")?.tipo).toBe("cupom");
    expect(
      pergunta("quanto custa a pizza grande de calabresa duas vezes semanalmente?", {
        esgotadosIds: ["flavor-calabresa"],
      })?.tipo,
    ).toBe("indisponivel");
    expect(responderPrecoWhatsApp("quanto custa a pizza grande de calabresa duas vezes semanalmente?")).toBeNull();
    expect(responderPrecoWhatsApp("quanto custam cinco vitaminas de banana?")).toBeNull();
    expect(PRECOS_WHATSAPP_HABILITADO).toBe(false);
  });
});

describe("reauditoria 18: pra cada e durante/no/na + período nomeado nunca é quantidade", () => {
  it("vezes/vez/x + pra cada + unidade precifica 1x em qualquer produto/posição", () => {
    const casos: [string, number][] = [
      // Frases exatas da sonda da reauditoria 18 (cobravam N vezes calado).
      ["quanto custa a pizza grande de calabresa duas vezes pra cada semana?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes pra cada mês?", 4500],
      ["quanto custa o suco de cajá duas vezes pra cada semana?", 800],
      ["quanto custa a vitamina de banana três vezes pra cada mês?", 1000],
      // Confirmavam à toa.
      ["quanto custa a pizza grande de calabresa 2x pra cada semana?", 4500],
      ["quanto custa a pizza grande de calabresa uma vez pra cada mês?", 4500],
      ["pra cada semana duas vezes, quanto custa a pizza grande de calabresa?", 4500],
      // Vizinhos: qualquer unidade/produto/posição, quantidade real e extra.
      ["quanto custa a pizza grande de calabresa duas vezes pra cada dia?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes pra cada sábado?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes pra cada quinzena?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes pra cada fim de semana?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes pra cada duas semanas?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes pra cada 15 dias?", 4500],
      ["quanto custa a pizza grande de calabresa três vezes pra cada ano?", 4500],
      ["quanto custa o suco de cajá 2x pra cada mês?", 800],
      ["quanto custa a vitamina de banana uma vez pra cada semana?", 1000],
      ["duas vezes pra cada semana, quanto custa a pizza grande de calabresa?", 4500],
      ["quanto custa a pizza grande de calabresa pra cada semana?", 4500],
      ["quanto custa a pizza grande de calabresa pra cada semana duas vezes?", 4500],
      ["quanto custa a pizza grande de calabresa pra cada semana 2x?", 4500],
      ["quanto custam 3 pizzas grandes de calabresa duas vezes pra cada semana?", 13500],
      ["quanto custa a pizza grande de calabresa com borda de cheddar duas vezes pra cada semana?", 5500],
      ["quanto custam cinco vitaminas de banana duas vezes pra cada semana?", 5000],
    ];
    for (const [texto, preco] of casos) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(preco);
    }
  });
  it("vezes/vez/x + durante/no/na/em/dentro/ao longo + período nomeado precifica 1x", () => {
    const casos: [string, number][] = [
      // Frases exatas da sonda da reauditoria 18 (cobravam 2x calado).
      ["quanto custa a pizza grande de calabresa duas vezes durante o carnaval?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes durante o natal?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes durante o recesso?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes durante a páscoa?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes durante o feriadão?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes durante a festa junina?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes no carnaval?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes no natal?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes na páscoa?", 4500],
      ["quanto custa o suco de cajá duas vezes durante o carnaval?", 800],
      // Confirmavam à toa citando a palavra do período.
      ["quanto custa a pizza grande de calabresa duas vezes durante o ano novo?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes durante a semana santa?", 4500],
      // Vizinhos por construção: período nomeado, preposição, posição.
      ["quanto custa a pizza grande de calabresa duas vezes durante o são joão?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes durante o dia das mães?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes durante o dia dos pais?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes no réveillon?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes durante a quaresma?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes na festa julina?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes durante as festas juninas?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes nos feriadões?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes em carnaval?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes dentro do carnaval?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes ao longo do natal?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes no decorrer da páscoa?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes durante todo o carnaval?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes durante cada carnaval?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes no mesmo carnaval?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes no próximo carnaval?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes na próxima páscoa?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes nesse natal?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes todo carnaval?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes toda festa junina?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes a cada carnaval?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes pra cada natal?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes pelo natal?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes pela páscoa?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes em pleno carnaval?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes na semana do natal?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes na véspera do natal?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes no dia de natal?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes no fim do ano?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes durante o recesso escolar?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes no recesso de fim de ano?", 4500],
      ["quanto custa a pizza grande de calabresa 2x durante o carnaval?", 4500],
      ["quanto custa a pizza grande de calabresa uma vez durante o natal?", 4500],
      ["quanto custa o suco de cajá duas vezes no natal?", 800],
      ["quanto custa a vitamina de banana três vezes durante a páscoa?", 1000],
      ["durante o carnaval duas vezes, quanto custa a pizza grande de calabresa?", 4500],
      ["quanto custa a pizza grande de calabresa durante o carnaval duas vezes?", 4500],
      ["quanto custa a pizza grande de calabresa no natal duas vezes?", 4500],
      // Quantidade real multiplica só ela; extra soma, não dobra.
      ["quanto custam 3 pizzas grandes de calabresa duas vezes durante o carnaval?", 13500],
      ["quanto custa a pizza grande de calabresa com borda de cheddar duas vezes durante o natal?", 5500],
      ["quanto custam cinco vitaminas de banana duas vezes durante o natal?", 5000],
      // Ponto no tempo continua quantidade: depois/antes do período.
      ["quanto custa a pizza grande de calabresa duas vezes depois do almoço?", 9000],
      ["quanto custa a pizza grande de calabresa duas vezes depois do natal?", 9000],
      ["quanto custa a pizza grande de calabresa duas vezes antes do carnaval?", 9000],
      ["quanto custa a pizza grande de calabresa duas vezes?", 9000],
    ];
    for (const [texto, preco] of casos) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(preco);
    }
  });
  it("guardas: hora colada, cancelar coletivo, ordinal, metade/fração, quantidade quebrada, autocorreção e segundo item confirmam", () => {
    for (const texto of [
      "quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon, tira eles dois duas vezes pra cada semana?",
      "quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon, tira eles dois duas vezes durante o carnaval?",
      "quanto custa a vitamina de banana e uma segunda de banana duas vezes pra cada semana?",
      "quanto custa a vitamina de banana e uma segunda de banana duas vezes durante o natal?",
      "quanto custa 1/2 pizza grande de calabresa duas vezes pra cada semana?",
      "quanto custa 1/2 pizza grande de calabresa duas vezes durante o carnaval?",
      "quanto custa a pizza grande de calabresa e mussarela duas vezes pra cada semana?",
      "quanto custa duas e meia pizzas grandes de calabresa duas vezes durante o natal?",
      "quanto custa sete e quinze pizzas grandes de calabresa duas vezes pra cada semana?",
      "quanto custa 18 30 pizzas grandes de calabresa duas vezes durante o carnaval?",
      "quanto custa 2027 pizzas grandes de calabresa duas vezes pra cada semana?",
      "quanto custa às vinte e duas pizzas grandes de calabresa duas vezes durante o natal?",
      "quanto custa 2 pizzas grandes de calabresa, não, 3 duas vezes pra cada semana?",
    ]) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("confirmacao");
      expect(r?.precoCents, texto).toBeUndefined();
    }
    const sobremesa = pergunta("quanto custa a pizza grande de calabresa e uma sobremesa duas vezes durante o carnaval?");
    expect(sobremesa?.tipo).toBe("confirmacao");
    expect(sobremesa?.mensagem).toContain("sobremesa");
    // Hora não colada, metade com frequência, só o item, promoção/cupom/
    // esgotado e flag intactas.
    expect(pergunta("quanto custa a pizza grande de calabresa depois das vinte e duas e meia?")?.precoCents).toBe(4500);
    expect(
      pergunta("quanto custa a pizza grande metade calabresa metade mussarela duas vezes durante o carnaval?")
        ?.precoCents,
    ).toBe(4500);
    expect(pergunta("quanto custa a pizza grande calabresa/mussarela duas vezes durante o natal?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa só a pizza grande de calabresa duas vezes pra cada semana?")?.precoCents).toBe(4500);
    expect(pergunta("tem promoção duas vezes durante o carnaval?")?.tipo).toBe("sem_promocao");
    expect(pergunta("tem cupom duas vezes pra cada semana?")?.tipo).toBe("cupom");
    expect(
      pergunta("quanto custa a pizza grande de calabresa duas vezes pra cada semana?", {
        esgotadosIds: ["flavor-calabresa"],
      })?.tipo,
    ).toBe("indisponivel");
    expect(responderPrecoWhatsApp("quanto custa a pizza grande de calabresa duas vezes pra cada semana?")).toBeNull();
    expect(responderPrecoWhatsApp("quanto custa a pizza grande de calabresa duas vezes durante o carnaval?")).toBeNull();
    expect(PRECOS_WHATSAPP_HABILITADO).toBe(false);
  });
});

describe("reauditoria 19: por todo/toda o/a, feriado por data e coloquial/período novo nunca é quantidade", () => {
  it("vezes/vez/x + por todo/toda o/a + período/unidade precifica 1x em qualquer produto/posição", () => {
    const casos: [string, number][] = [
      // Frases exatas da sonda da reauditoria 19 (cobravam 2x calado).
      ["quanto custa a pizza grande de calabresa duas vezes por todo o carnaval?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes por todo o natal?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes por toda a páscoa?", 4500],
      ["quanto custa o suco de cajá duas vezes por todo o carnaval?", 800],
      ["quanto custa a pizza grande de calabresa por todo o carnaval duas vezes?", 4500],
      // Confirmavam à toa.
      ["quanto custa a pizza grande de calabresa 2x por todo o carnaval?", 4500],
      ["quanto custa a pizza grande de calabresa uma vez por todo o carnaval?", 4500],
      ["quanto custam 3 pizzas grandes de calabresa duas vezes por todo o carnaval?", 13500],
      ["quanto custa a pizza grande de calabresa com borda de cheddar duas vezes por todo o carnaval?", 5500],
      ["quanto custa a pizza grande de calabresa duas vezes por todo o mês?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes por toda a semana?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes por todo o ano?", 4500],
      // Vizinhos por construção: preposição, plural, sem vezes, início.
      ["quanto custa a pizza grande de calabresa duas vezes por todas as semanas?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes em todo o carnaval?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes pra todo o natal?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes por toda a copa?", 4500],
      ["quanto custa a pizza grande de calabresa por todo o carnaval?", 4500],
      ["quanto custa a pizza grande de calabresa por toda a semana?", 4500],
      ["por todo o carnaval duas vezes, quanto custa a pizza grande de calabresa?", 4500],
      ["quanto custa a vitamina de banana três vezes por todo o mês?", 1000],
    ];
    for (const [texto, preco] of casos) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(preco);
    }
  });
  it("vezes/vez/x + feriado nomeado por data (falado e algarismo) precifica 1x; quantidade real só ela", () => {
    const casos: [string, number][] = [
      // Frases exatas da sonda da reauditoria 19 (cobravam 2x calado).
      ["quanto custa a pizza grande de calabresa duas vezes no sete de setembro?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes no quinze de novembro?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes no primeiro de maio?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes no dois de novembro?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes no doze de outubro?", 4500],
      ["quanto custa o suco de cajá duas vezes no sete de setembro?", 800],
      ["quanto custa a pizza grande de calabresa duas vezes em 7 de setembro?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes no 15 de novembro?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes no 25 de dezembro?", 4500],
      ["quanto custam 3 pizzas grandes de calabresa duas vezes no sete de setembro?", 13500],
      // Vizinhos: moldura antes, cada/todo/véspera/feriado de, 2x/uma vez.
      ["quanto custa a pizza grande de calabresa no sete de setembro duas vezes?", 4500],
      ["no sete de setembro duas vezes, quanto custa a pizza grande de calabresa?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes a cada sete de setembro?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes todo sete de setembro?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes na véspera do sete de setembro?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes no feriado de sete de setembro?", 4500],
      ["quanto custa a pizza grande de calabresa 2x no sete de setembro?", 4500],
      ["quanto custa a pizza grande de calabresa uma vez em 7 de setembro?", 4500],
      ["quanto custa a pizza grande de calabresa até sete de setembro?", 4500],
      // Quantidade real com data não some; ponto no tempo continua 2x.
      ["quanto custam duas pizzas grandes de calabresa no sete de setembro?", 9000],
      ["quanto custam 7 pizzas grandes de calabresa em setembro?", 31500],
      ["quanto custa a pizza grande de calabresa duas vezes depois do sete de setembro?", 9000],
      ["quanto custa a pizza grande de calabresa duas vezes antes do sete de setembro?", 9000],
    ];
    for (const [texto, preco] of casos) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(preco);
    }
  });
  it("coloquial p//pros/pras/num/numa, período novo, quinzena ordinal e daqui a umas precificam 1x", () => {
    const casos: [string, number][] = [
      // Frases exatas da sonda da reauditoria 19 (confirmavam à toa).
      ["quanto custa a pizza grande de calabresa duas vezes p/ semana?", 4500],
      ["quanto custa o suco de cajá duas vezes p/ semana?", 800],
      ["quanto custa a pizza grande de calabresa 2x p/ mês?", 4500],
      ["quanto custa a pizza grande de calabresa 2x p/ semana?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes p/ cada semana?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes pros fins de semana?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes pros sábados?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes pras férias?", 4500],
      ["quanto custa a pizza grande de calabresa pras férias?", 4500],
      ["quanto custa a pizza grande de calabresa pras festas juninas?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes numa semana?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes num mês?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes num sábado?", 4500],
      ["quanto custa a pizza grande de calabresa numa sexta?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes durante a copa?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes durante a copa do mundo?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes na copa?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes a cada copa?", 4500],
      ["quanto custa o suco de cajá duas vezes na copa?", 800],
      ["quanto custa o guaraná 2l duas vezes na copa?", 1300],
      ["quanto custa a macarronada de carne G com bacon duas vezes durante a copa?", 6000],
      ["quanto custa a pizza grande de calabresa duas vezes durante a black friday?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes na black friday?", 4500],
      ["quanto custa a pizza grande de calabresa na black friday?", 4500],
      ["quanto custa a pizza grande de calabresa durante a black friday?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes durante as olimpíadas?", 4500],
      ["quanto custa a pizza grande de calabresa durante as olimpíadas?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes no arraial?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes em cada arraial?", 4500],
      ["quanto custa a pizza grande de calabresa no arraial?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes na micareta?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes durante a festa de são joão?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes na semana do consumidor?", 4500],
      ["quanto custa a pizza grande de calabresa na semana do consumidor?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes na temporada de natal?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes na temporada de férias?", 4500],
      ["quanto custa a pizza grande de calabresa na temporada de natal?", 4500],
      ["quanto custa a pizza grande de calabresa na temporada de férias?", 4500],
      ["quanto custa a pizza grande de calabresa na primeira quinzena?", 4500],
      ["quanto custa a pizza grande de calabresa na segunda quinzena?", 4500],
      ["quanto custa a pizza grande de calabresa daqui a umas duas horas?", 4500],
      ["quanto custa a pizza grande de calabresa daqui a umas três horas?", 4500],
      ["quanto custa a pizza grande de calabresa daqui umas 2 horas?", 4500],
      // Menor da reauditoria 19 e vizinhos por construção.
      ["quanto custa a pizza grande de calabresa duas vezes p semana?", 4500],
      ["quanto custa a pizza grande de calabresa p/ semana?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes pra semana?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes pro mês?", 4500],
      ["p/ semana duas vezes, quanto custa a pizza grande de calabresa?", 4500],
      ["quanto custa a pizza grande de calabresa pros fins de semana duas vezes?", 4500],
      ["quanto custa a pizza grande de calabresa numa semana duas vezes?", 4500],
      ["quanto custam 3 pizzas grandes de calabresa duas vezes p/ semana?", 13500],
      ["quanto custa a pizza grande de calabresa com borda de cheddar 2x p/ mês?", 5500],
      ["quanto custa a pizza grande de calabresa duas vezes na temporada de verão?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes na semana do cliente?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes na segunda quinzena?", 4500],
      ["quanto custa a pizza grande de calabresa na primeira quinzena do mês?", 4500],
      ["quanto custa a pizza grande de calabresa daqui a uns dois dias?", 4500],
      ["quanto custa a pizza grande de calabresa em umas duas horas?", 4500],
      ["quanto custa a pizza grande de calabresa faltam umas duas horas?", 4500],
      ["quanto custa a pizza grande calabresa/mussarela duas vezes p/ semana?", 4500],
    ];
    for (const [texto, preco] of casos) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(preco);
    }
  });
  it("guardas: cancelar, ordinal, metade/fração, hora colada, quantidade quebrada, autocorreção e segundo item confirmam", () => {
    for (const texto of [
      "quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon, tira eles dois duas vezes por todo o carnaval?",
      "quanto custa a vitamina de banana e uma segunda de banana duas vezes na copa?",
      "quanto custa 1/2 pizza grande de calabresa duas vezes p/ semana?",
      "quanto custa a pizza grande de calabresa e mussarela duas vezes por todo o carnaval?",
      "quanto custa duas e meia pizzas grandes de calabresa duas vezes na copa?",
      "quanto custa sete e quinze pizzas grandes de calabresa duas vezes p/ semana?",
      "quanto custa 18 30 pizzas grandes de calabresa duas vezes no sete de setembro?",
      "quanto custa 2027 pizzas grandes de calabresa duas vezes por todo o carnaval?",
      "quanto custa às vinte e duas pizzas grandes de calabresa duas vezes na copa?",
      "quanto custa 2 pizzas grandes de calabresa, não, 3 duas vezes p/ semana?",
      "quanto custa a pizza grande de calabresa duas vezes no dia 15?",
    ]) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("confirmacao");
      expect(r?.precoCents, texto).toBeUndefined();
    }
    const sobremesa = pergunta("quanto custa a pizza grande de calabresa e uma sobremesa duas vezes por todo o carnaval?");
    expect(sobremesa?.tipo).toBe("confirmacao");
    expect(sobremesa?.mensagem).toContain("sobremesa");
    // Guardas anteriores e só o item/promoção/cupom/esgotado/flag intactos.
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes depois do jantar?")?.precoCents).toBe(9000);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes depois da páscoa?")?.precoCents).toBe(9000);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes semanalmente?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes pra cada semana?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa depois das vinte e duas e meia?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa só a pizza grande de calabresa duas vezes p/ semana?")?.precoCents).toBe(4500);
    expect(pergunta("tem promoção duas vezes por todo o carnaval?")?.tipo).toBe("sem_promocao");
    expect(pergunta("tem cupom na copa?")?.tipo).toBe("cupom");
    expect(
      pergunta("quanto custa a pizza grande de calabresa duas vezes por todo o carnaval?", {
        esgotadosIds: ["flavor-calabresa"],
      })?.tipo,
    ).toBe("indisponivel");
    expect(responderPrecoWhatsApp("quanto custa a pizza grande de calabresa duas vezes por todo o carnaval?")).toBeNull();
    expect(responderPrecoWhatsApp("quanto custa a pizza grande de calabresa duas vezes p/ semana?")).toBeNull();
    expect(PRECOS_WHATSAPP_HABILITADO).toBe(false);
  });
});

describe("reauditoria 20: data barra/hífen/ponto e todo posposto nunca é quantidade", () => {
  it("vezes/vez/x + data DD/MM, DD-MM e DD.MM precifica 1x em qualquer produto/posição", () => {
    const casos: [string, number][] = [
      // Frases exatas da sonda da reauditoria 20 (cobravam 2x calado).
      ["quanto custa a pizza grande de calabresa duas vezes em 25/12?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes no 25/12?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes em 07/09?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes em 7/9?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes em 25-12?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes em 25.12?", 4500],
      ["quanto custa o suco de cajá duas vezes em 25/12?", 800],
      ["quanto custa o calzone de frango duas vezes em 25/12?", 3000],
      ["quanto custa a pizza grande de calabresa em 25/12 duas vezes?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes todo 25/12?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes na véspera de 25/12?", 4500],
      // Confirmavam à toa.
      ["quanto custa a pizza grande de calabresa duas vezes a cada 25/12?", 4500],
      ["quanto custa a pizza grande de calabresa 2x em 25/12?", 4500],
      ["quanto custa a pizza grande de calabresa uma vez em 25/12?", 4500],
      ["quanto custam 3 pizzas grandes de calabresa duas vezes em 25/12?", 13500],
      ["quanto custa a pizza grande de calabresa com borda de cheddar 2x em 25/12?", 5500],
      ["quanto custa a macarronada de carne G com bacon duas vezes em 07/09?", 6000],
      // Vizinhos por construção: separador, ano, moldura, sem vezes.
      ["quanto custa a pizza grande de calabresa duas vezes em 7-9?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes em 07.09?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes em 7.9?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes em 25/12/2026?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes em 25-12-2026?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes em 25.12.2026?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes todo 7/9?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes na véspera de 7/9?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes a cada 7/9?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes pra 25/12?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes durante 25/12?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes no feriado de 25/12?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes na semana de 25/12?", 4500],
      ["quanto custa a pizza grande de calabresa 25/12 duas vezes?", 4500],
      ["quanto custa a pizza grande de calabresa 7/9 duas vezes?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes 7/9?", 4500],
      ["em 7/9 duas vezes, quanto custa a pizza grande de calabresa?", 4500],
      ["quanto custa a pizza grande de calabresa em 25/12?", 4500],
      ["quanto custa a pizza grande de calabresa até 25/12?", 4500],
      ["quanto custa a vitamina de banana três vezes em 25/12?", 1000],
      // Quantidade real só ela; ponto no tempo continua quantidade.
      ["quanto custam 25 pizzas grandes de calabresa em 25/12?", 112500],
      ["quanto custam 7 pizzas grandes de calabresa em 25/12?", 31500],
      ["quanto custam duas pizzas grandes de calabresa no 25/12?", 9000],
      ["quanto custa a pizza grande de calabresa duas vezes depois de 25/12?", 9000],
      ["quanto custa a pizza grande de calabresa duas vezes depois de 7/9?", 9000],
      ["quanto custa a pizza grande de calabresa depois de 25/12 duas vezes?", 9000],
    ];
    for (const [texto, preco] of casos) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(preco);
    }
  });
  it("vezes/vez/x + o/a + período/unidade + todo/toda/inteiro/inteira posposto precifica 1x", () => {
    const casos: [string, number][] = [
      // Frases exatas da sonda da reauditoria 20 (cobravam 2x calado).
      ["quanto custa a pizza grande de calabresa duas vezes o carnaval todo?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes o natal todo?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes o feriado todo?", 4500],
      ["quanto custa o suco de cajá duas vezes o carnaval todo?", 800],
      // Confirmavam à toa.
      ["quanto custa a pizza grande de calabresa duas vezes o mês todo?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes o ano todo?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes o natal inteiro?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes a semana inteira?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes o mês inteiro?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes o ano inteiro?", 4500],
      ["quanto custa a pizza grande de calabresa o natal inteiro?", 4500],
      ["quanto custa a pizza grande de calabresa a semana inteira?", 4500],
      ["quanto custam 3 pizzas grandes de calabresa duas vezes o carnaval todo?", 13500],
      ["quanto custa a pizza grande de calabresa com borda de cheddar duas vezes o carnaval todo?", 5500],
      // Vizinhos por construção: período/unidade, artigo, posição, prep.
      ["quanto custa a pizza grande de calabresa duas vezes a páscoa toda?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes a páscoa inteira?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes a copa inteira?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes o fim de semana todo?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes o verão todo?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes as férias todas?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes as férias inteiras?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes os feriados todos?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes o dia todo?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes o dia inteiro?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes a noite toda?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes o tempo todo?", 4500],
      ["quanto custa a pizza grande de calabresa o carnaval todo duas vezes?", 4500],
      ["o carnaval todo duas vezes, quanto custa a pizza grande de calabresa?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes carnaval todo?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes natal inteiro?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes semana inteira?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes na semana inteira?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes pelo mês inteiro?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes durante o mês inteiro?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes no ano inteiro?", 4500],
      ["quanto custa a pizza grande de calabresa 2x o carnaval todo?", 4500],
      ["quanto custa a pizza grande de calabresa uma vez o carnaval todo?", 4500],
      ["quanto custa a vitamina de banana três vezes a semana inteira?", 1000],
      ["quanto custa a pizza grande de calabresa duas vezes a quinzena toda?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes a semana santa toda?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes o ano novo todo?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes dezembro inteiro?", 4500],
      // Artigo o/os + período sem todo é a mesma moldura.
      ["quanto custa a pizza grande de calabresa duas vezes o carnaval?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes o mês?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes o ano?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes o feriado?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes o sábado?", 4500],
      // Ponto no tempo com todo/inteiro continua quantidade.
      ["quanto custa a pizza grande de calabresa duas vezes depois do carnaval todo?", 9000],
      ["quanto custa a pizza grande de calabresa depois do carnaval todo duas vezes?", 9000],
      ["quanto custa a pizza grande de calabresa duas vezes depois do natal inteiro?", 9000],
    ];
    for (const [texto, preco] of casos) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(preco);
    }
  });
  it("menores: pras festas e festa de santo antônio precificam 1x", () => {
    for (const texto of [
      "quanto custa a pizza grande de calabresa duas vezes pras festas?",
      "quanto custa a pizza grande de calabresa pras festas?",
      "quanto custa a pizza grande de calabresa duas vezes na festa de santo antônio?",
      "quanto custa a pizza grande de calabresa na festa de santo antônio?",
      "quanto custa a pizza grande de calabresa duas vezes durante as festas?",
    ]) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(4500);
    }
  });
  it("guardas: fração/metade, hora, quantidade quebrada, cancelar, ordinal, autocorreção e segundo item confirmam", () => {
    for (const texto of [
      "quanto custa 1/2 pizza grande de calabresa?",
      "quanto custa 1/2 pizza grande de calabresa duas vezes em 25/12?",
      "quanto custa 3/4 pizza grande de calabresa?",
      "quanto custa a pizza grande de calabresa duas vezes 1/2 pizza?",
      "quanto custa a pizza grande de calabresa e mussarela duas vezes em 25/12?",
      "quanto custa duas e meia pizzas grandes de calabresa duas vezes em 25/12?",
      "quanto custa sete e quinze pizzas grandes de calabresa duas vezes o carnaval todo?",
      "quanto custa 18 30 pizzas grandes de calabresa duas vezes em 25/12?",
      "quanto custa 2027 pizzas grandes de calabresa duas vezes o carnaval todo?",
      "quanto custa 2.5 pizzas grandes de calabresa?",
      "quanto custa 7.9 pizzas grandes de calabresa?",
      "quanto custa às vinte e duas pizzas grandes de calabresa duas vezes em 25/12?",
      "quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon, tira eles dois duas vezes em 25/12?",
      "quanto custa a vitamina de banana e uma segunda de banana duas vezes o carnaval todo?",
      "quanto custa 2 pizzas grandes de calabresa, não, 3 duas vezes em 25/12?",
      "quanto custa a pizza grande de calabresa e uma festa?",
      "quanto custa o lanche?",
    ]) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("confirmacao");
      expect(r?.precoCents, texto).toBeUndefined();
    }
    const sobremesa = pergunta("quanto custa a pizza grande de calabresa e uma sobremesa duas vezes em 25/12?");
    expect(sobremesa?.tipo).toBe("confirmacao");
    expect(sobremesa?.mensagem).toContain("sobremesa");
    // Guardas anteriores e só o item/promoção/cupom/esgotado/flag intactos.
    expect(pergunta("quanto custa a pizza grande calabresa/mussarela duas vezes o carnaval todo?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes depois do jantar?")?.precoCents).toBe(9000);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes depois da páscoa?")?.precoCents).toBe(9000);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes por todo o carnaval?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes no sete de setembro?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes p/ semana?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes semanalmente?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa depois das vinte e duas e meia?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custam 25 pizzas grandes de calabresa no 25 de dezembro?")?.precoCents).toBe(112500);
    expect(pergunta("quanto custa só a pizza grande de calabresa duas vezes o carnaval todo?")?.precoCents).toBe(4500);
    expect(pergunta("tem promoção duas vezes em 25/12?")?.tipo).toBe("sem_promocao");
    expect(pergunta("tem cupom o carnaval todo?")?.tipo).toBe("cupom");
    expect(
      pergunta("quanto custa a pizza grande de calabresa duas vezes em 25/12?", {
        esgotadosIds: ["flavor-calabresa"],
      })?.tipo,
    ).toBe("indisponivel");
    expect(responderPrecoWhatsApp("quanto custa a pizza grande de calabresa duas vezes em 25/12?")).toBeNull();
    expect(responderPrecoWhatsApp("quanto custa a pizza grande de calabresa duas vezes o carnaval todo?")).toBeNull();
    expect(PRECOS_WHATSAPP_HABILITADO).toBe(false);
  });
});

describe("reauditoria 21: até + tempo, hora posposta e intervalo nunca é quantidade", () => {
  it("vezes/vez/x + até + alvo de tempo precifica 1x em qualquer produto/posição", () => {
    const casos: [string, number][] = [
      // Frases exatas da sonda da reauditoria 21 (cobravam 2x calado).
      ["quanto custa a pizza grande de calabresa duas vezes até 25/12?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes até o natal?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes até o carnaval?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes até 25 de dezembro?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes até o fim do mês?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes até sexta?", 4500],
      ["quanto custa o suco de cajá duas vezes até 01/01?", 800],
      ["quanto custa o calzone de frango duas vezes até 25/12?", 3000],
      ["quanto custa a pizza grande de calabresa até 25/12 duas vezes?", 4500],
      // Confirmavam à toa.
      ["quanto custa a pizza grande de calabresa 2x até 25/12?", 4500],
      ["quanto custa a pizza grande de calabresa com borda de cheddar 2x até 25/12?", 5500],
      ["quanto custa a pizza grande de calabresa uma vez até 25/12?", 4500],
      ["quanto custam 3 pizzas grandes de calabresa duas vezes até 25/12?", 13500],
      ["quanto custa a pizza grande de calabresa até 25/12?", 4500],
      // Vizinhos por construção: alvo, posição, produto, extra, quantidade real.
      ["quanto custa a pizza grande de calabresa duas vezes até às 21h?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes até o jantar?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes até a páscoa?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes até dezembro?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes até dia 25?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes até o dia 25/12?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes até amanhã?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes até a semana que vem?", 4500],
      ["quanto custa a pizza grande de calabresa até o natal duas vezes?", 4500],
      ["quanto custa a pizza grande de calabresa três vezes até 25/12?", 4500],
      ["quanto custa a vitamina de banana duas vezes até sexta?", 1000],
      ["quanto custa a pizza grande de calabresa com adicional de bacon duas vezes até 25/12?", 5500],
      ["quanto custa a pizza grande de calabresa duas vezes até 25/12 às 21h?", 4500],
      ["quanto custa a pizza grande de calabresa até 25/12 às 21h duas vezes?", 4500],
      ["quanto custam 25 pizzas grandes de calabresa duas vezes até 25/12?", 112500],
    ];
    for (const [texto, preco] of casos) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(preco);
    }
  });
  it("hora posposta após a frequência é o mesmo alvo de hora, em qualquer ordem", () => {
    const casos: [string, number][] = [
      // Frases exatas da sonda da reauditoria 21 (cobravam 2x calado).
      ["quanto custa a pizza grande de calabresa duas vezes às 21h?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes às nove?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes 21h?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes às 21h em 25/12?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes 21h do dia 25/12?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes às 21h no natal?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes às 21h o carnaval todo?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes às 21h na sexta?", 4500],
      ["quanto custa o suco de cajá duas vezes às 21h em 01/01?", 800],
      ["quanto custa o calzone de frango duas vezes às 20h em 12/10?", 3000],
      ["quanto custa a pizza grande de calabresa em 25/12 às 21h duas vezes?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes em 25/12 às 21h?", 4500],
      ["quanto custa a pizza grande de calabresa às 21h duas vezes em 25/12?", 4500],
      // Confirmavam à toa.
      ["quanto custa a pizza grande de calabresa 2x às 21h em 25/12?", 4500],
      ["quanto custa a pizza grande de calabresa com borda de cheddar 2x às 21h em 25/12?", 5500],
      ["quanto custa a pizza grande de calabresa uma vez às 21h em 25/12?", 4500],
      ["quanto custam 3 pizzas grandes de calabresa duas vezes às 21h em 25/12?", 13500],
      // Vizinhos por construção: forma da hora, ordem, produto, extra.
      ["quanto custa a pizza grande de calabresa duas vezes às vinte e uma?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes às 21h30?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes 21h30?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes às 18 30?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes 18 30?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes nove horas?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes vinte e uma horas?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes às nove da noite?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes meio-dia?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes às 21h do natal?", 4500],
      ["quanto custa a pizza grande de calabresa 21h duas vezes?", 4500],
      ["quanto custa a pizza grande de calabresa às 21h duas vezes?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes para as 21h?", 4500],
      ["quanto custa a macarronada de carne G com bacon duas vezes às 21h?", 6000],
      ["quanto custa o suco de cajá com leite duas vezes às 21h?", 900],
    ];
    for (const [texto, preco] of casos) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(preco);
    }
  });
  it("intervalo de datas é contexto inteiro; ano solto com frequência confirma", () => {
    const casos: [string, number][] = [
      // Frases exatas da sonda da reauditoria 21 (cobravam 2x/confirmavam).
      ["quanto custa a pizza grande de calabresa duas vezes de 25/12 a 01/01?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes de 25/12 até 01/01?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes do dia 25/12 ao dia 01/01?", 4500],
      ["quanto custa a pizza grande de calabresa de 25/12 a 01/01 duas vezes?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes entre 25/12 e 01/01?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes entre o natal e o ano novo?", 4500],
      ["quanto custa o suco de cajá duas vezes de 24/06 a 29/06?", 800],
      ["quanto custa o suco de cajá de 24/06 a 29/06?", 800],
      ["quanto custa a pizza grande de calabresa em 2027?", 4500],
      // Vizinhos por construção: ponta do intervalo, posição, extra, quantidade real.
      ["quanto custa a pizza grande de calabresa duas vezes de 25 de dezembro a 1 de janeiro?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes do natal ao ano novo?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes de sexta a domingo?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes entre sexta e domingo?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes de dezembro a janeiro?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes do dia 25 ao dia 1?", 4500],
      ["quanto custa a pizza grande de calabresa 2x de 25/12 a 01/01?", 4500],
      ["quanto custa a pizza grande de calabresa uma vez entre o natal e o ano novo?", 4500],
      ["quanto custam 3 pizzas grandes de calabresa duas vezes de 25/12 a 01/01?", 13500],
      ["quanto custa a pizza grande de calabresa com borda de cheddar duas vezes de 25/12 a 01/01?", 5500],
      ["quanto custa a pizza grande de calabresa duas vezes de 18h às 21h?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes entre 18h e 21h?", 4500],
      // Ano com mês/data/intervalo/até é alvo de tempo, precifica 1x.
      ["quanto custa a pizza grande de calabresa duas vezes em dezembro de 2027?", 4500],
      ["quanto custa a pizza grande de calabresa dezembro de 2027 duas vezes?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes no ano de 2027?", 4500],
      ["quanto custa a pizza grande de calabresa ano de 2027 duas vezes?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes até 2027?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes de 2026 a 2027?", 4500],
    ];
    for (const [texto, preco] of casos) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(preco);
    }
    // Ano solto com frequência confirma (nunca 2x nem 1x calado).
    for (const texto of [
      "quanto custa a pizza grande de calabresa duas vezes em 2027?",
      "quanto custa a pizza grande de calabresa em 2027 duas vezes?",
      "quanto custa a pizza grande de calabresa 2x em 2027?",
      "quanto custa a pizza grande de calabresa uma vez em 2027?",
      "quanto custa o suco de cajá duas vezes em 2027?",
      "quanto custa a pizza grande de calabresa duas vezes às 21h em 2027?",
      "quanto custa 2027 pizzas grandes de calabresa?",
    ]) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("confirmacao");
      expect(r?.precoCents, texto).toBeUndefined();
    }
  });
  it("menores: festa de aniversário/padroeira e cada vez precificam 1x", () => {
    for (const texto of [
      "quanto custa a pizza grande de calabresa duas vezes na festa de aniversário?",
      "quanto custa a pizza grande de calabresa duas vezes na festa da padroeira?",
      "quanto custa a pizza grande de calabresa na festa da padroeira?",
      "quanto custa a pizza grande de calabresa cada vez em 25/12?",
      "quanto custa a pizza grande de calabresa cada vez às 21h?",
      "quanto custa a pizza grande de calabresa cada vez até 25/12?",
      "quanto custa a pizza grande de calabresa toda vez em 25/12?",
    ]) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(4500);
    }
    expect(pergunta("quanto custam 3 pizzas grandes de calabresa cada vez em 25/12?")?.precoCents).toBe(13500);
  });
  it("guardas: ponto no tempo, hora colada, fração, cancelar, ordinal e segundo item intactos", () => {
    for (const texto of [
      "quanto custa às vinte e uma pizzas grandes de calabresa por todo o natal?",
      "quanto custa às vinte e uma pizzas grandes de calabresa duas vezes até 25/12?",
      "quanto custa duas e meia pizzas grandes de calabresa duas vezes até 25/12?",
      "quanto custa sete e quinze pizzas grandes de calabresa duas vezes às 21h?",
      "quanto custa 18 30 pizzas grandes de calabresa duas vezes de 25/12 a 01/01?",
      "quanto custa 1/2 pizza grande de calabresa duas vezes até 25/12?",
      "quanto custa 3/4 pizza grande de calabresa?",
      "quanto custa a pizza grande de calabresa e mussarela duas vezes até 25/12?",
      "quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon, tira eles dois duas vezes até 25/12?",
      "quanto custa a vitamina de banana e uma segunda de banana duas vezes às 21h?",
      "quanto custa 2 pizzas grandes de calabresa, não, 3 duas vezes até 25/12?",
      "quanto custa a pizza grande de calabresa e uma festa?",
      "quanto custa a pizza grande de calabresa e uma festa duas vezes até 25/12?",
    ]) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("confirmacao");
      expect(r?.precoCents, texto).toBeUndefined();
    }
    const sobremesa = pergunta("quanto custa a pizza grande de calabresa e uma sobremesa duas vezes até 25/12?");
    expect(sobremesa?.tipo).toBe("confirmacao");
    expect(sobremesa?.mensagem).toContain("sobremesa");
    // Ponto no tempo continua quantidade; guardas anteriores intactas.
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes depois do jantar?")?.precoCents).toBe(9000);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes depois da páscoa?")?.precoCents).toBe(9000);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes depois de 25/12?")?.precoCents).toBe(9000);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes antes de 25/12?")?.precoCents).toBe(9000);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes depois das nove?")?.precoCents).toBe(9000);
    expect(pergunta("quanto custa a pizza grande metade calabresa e metade portuguesa duas vezes até 25/12?")?.precoCents).toBe(4900);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes por todo o carnaval?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes p/ dia?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes semanalmente?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes no sete de setembro?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa só a pizza grande de calabresa duas vezes até 25/12?")?.precoCents).toBe(4500);
    // Regex de tempo em cache: a mesma frase duas vezes precifica igual.
    expect(pergunta("dezembro quanto custa a pizza grande de calabresa?")?.precoCents).toBe(4500);
    expect(pergunta("dezembro quanto custa a pizza grande de calabresa?")?.precoCents).toBe(4500);
    expect(pergunta("tem promoção duas vezes até 25/12?")?.tipo).toBe("sem_promocao");
    expect(pergunta("tem cupom duas vezes às 21h?")?.tipo).toBe("cupom");
    expect(
      pergunta("quanto custa a pizza grande de calabresa duas vezes até 25/12?", {
        esgotadosIds: ["flavor-calabresa"],
      })?.tipo,
    ).toBe("indisponivel");
    expect(responderPrecoWhatsApp("quanto custa a pizza grande de calabresa duas vezes até 25/12?")).toBeNull();
    expect(responderPrecoWhatsApp("quanto custa a pizza grande de calabresa duas vezes às 21h?")).toBeNull();
    expect(responderPrecoWhatsApp("quanto custa a pizza grande de calabresa duas vezes de 25/12 a 01/01?")).toBeNull();
    expect(PRECOS_WHATSAPP_HABILITADO).toBe(false);
  });
});

describe("reauditoria 22: frequência + hoje/amanhã soltos nunca é quantidade", () => {
  it("vezes + hoje/amanhã/ontem/agora/mais tarde precifica 1x em qualquer produto/posição", () => {
    const casos: [string, number][] = [
      // Frases exatas da sonda da reauditoria 22 (cobravam 2x/3x calado).
      ["quanto custa a pizza grande de calabresa duas vezes hoje?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes amanhã?", 4500],
      ["quanto custa a pizza grande de calabresa três vezes hoje?", 4500],
      ["quanto custa a pizza grande de calabresa três vezes amanhã?", 4500],
      ["quanto custa o suco de cajá duas vezes hoje?", 800],
      ["quanto custa o suco de cajá duas vezes amanhã?", 800],
      ["quanto custa o calzone de frango duas vezes hoje?", 3000],
      ["quanto custa a pizza grande de calabresa duas vezes hoje à noite?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes hoje de manhã?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes amanhã cedo?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes amanhã à noite?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes pra hoje?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes para amanhã?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes pra amanhã cedo?", 4500],
      ["quanto custa a pizza grande de calabresa hoje duas vezes?", 4500],
      ["quanto custa a pizza grande de calabresa amanhã duas vezes?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes ontem?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes agora?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes mais tarde?", 4500],
      // Confirmavam à toa.
      ["quanto custa a pizza grande de calabresa 2x hoje?", 4500],
      ["quanto custa a pizza grande de calabresa uma vez hoje?", 4500],
      ["quanto custam 3 pizzas grandes de calabresa duas vezes hoje?", 13500],
      ["quanto custa a pizza grande de calabresa com borda de cheddar duas vezes hoje?", 5500],
      ["quanto custa a pizza grande de calabresa duas vezes hoje com borda de cheddar?", 5500],
      // Vizinhos por construção: posição, produto, extra, quantidade real.
      ["quanto custa a pizza grande de calabresa hoje à noite duas vezes?", 4500],
      ["quanto custa a pizza grande de calabresa pra hoje duas vezes?", 4500],
      ["quanto custa a pizza grande de calabresa para amanhã duas vezes?", 4500],
      ["quanto custa a pizza grande de calabresa amanhã cedo duas vezes?", 4500],
      ["quanto custa a pizza grande de calabresa ontem duas vezes?", 4500],
      ["quanto custa a pizza grande de calabresa agora duas vezes?", 4500],
      ["quanto custa a pizza grande de calabresa mais tarde duas vezes?", 4500],
      ["quanto custa a pizza grande de calabresa hoje 2x?", 4500],
      ["quanto custa a pizza grande de calabresa 2x amanhã?", 4500],
      ["quanto custa a pizza grande de calabresa uma vez amanhã?", 4500],
      ["quanto custa a pizza grande de calabresa cada vez hoje?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes anteontem?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes mais cedo?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes hoje mesmo?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes amanhã de manhã?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes hoje pela manhã?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes pra hoje à noite?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes para amanhã à noite?", 4500],
      ["quanto custam 3 pizzas grandes de calabresa hoje duas vezes?", 13500],
      ["quanto custam 4 sucos de cajá duas vezes amanhã?", 3200],
      ["quanto custa a pizza grande de calabresa com borda de cheddar hoje duas vezes?", 5500],
      ["quanto custa a pizza grande de calabresa hoje duas vezes com borda de cheddar?", 5500],
      ["quanto custa o suco de cajá três vezes amanhã cedo?", 800],
      ["quanto custa o calzone de frango duas vezes amanhã à noite?", 3000],
      ["quanto custa a pizza grande de calabresa duas vezes hoje às 21h?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes às 21h hoje?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes hoje em 25/12?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes até hoje?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes até amanhã?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes no dia de hoje?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes mais tarde um pouco?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes um pouco mais tarde?", 4500],
      ["quanto custa a pizza grande de calabresa mais tarde um pouco?", 4500],
      ["quanto custa a pizza grande de calabresa um pouco mais cedo?", 4500],
      ["quanto custa a pizza grande de calabresa o mais tarde possível?", 4500],
    ];
    for (const [texto, preco] of casos) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(preco);
    }
  });
  it("menor: aniversário da minha filha precifica 1x, sem citar filha", () => {
    for (const texto of [
      "quanto custa a pizza grande de calabresa duas vezes no aniversário da minha filha?",
      "quanto custa a pizza grande de calabresa no aniversário da minha filha?",
      "quanto custa a pizza grande de calabresa duas vezes na festa de aniversário da minha filha?",
      "quanto custa a pizza grande de calabresa duas vezes no aniversário do meu filho?",
      "quanto custa a pizza grande de calabresa duas vezes no aniversário da filha?",
      "quanto custa a pizza grande de calabresa no aniversário da minha filha duas vezes?",
    ]) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(4500);
      expect(r?.mensagem, texto).not.toContain("filha");
    }
  });
  it("guardas: ponto no tempo, ano solto, fração, hora colada, cancelar, ordinal e segundo item intactos", () => {
    for (const texto of [
      "quanto custa a pizza grande de calabresa duas vezes em 2027?",
      "quanto custa 1/2 pizza grande de calabresa hoje?",
      "quanto custa 3/4 pizza grande de calabresa hoje?",
      "quanto custa a pizza grande de calabresa e mussarela hoje?",
      "quanto custa duas e meia pizzas grandes de calabresa hoje?",
      "quanto custa sete e quinze pizzas grandes de calabresa hoje?",
      "quanto custa 18 30 pizzas grandes de calabresa hoje?",
      "quanto custa às vinte e uma pizzas grandes de calabresa hoje?",
      "quanto custa a pizza grande de calabresa duas vezes seguidas?",
      "quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon, tira eles dois hoje?",
      "quanto custa a vitamina de banana e uma segunda de banana hoje?",
      "quanto custa 2 pizzas grandes de calabresa, não, 3 hoje?",
      "quanto custa a pizza grande de calabresa e uma festa hoje?",
      "quanto custa a pizza grande de calabresa e uma sobremesa hoje?",
    ]) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("confirmacao");
      expect(r?.precoCents, texto).toBeUndefined();
    }
    // Ponto no tempo e quantidade real continuam multiplicando.
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes depois do jantar?")?.precoCents).toBe(9000);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes depois da páscoa?")?.precoCents).toBe(9000);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes depois de 25/12?")?.precoCents).toBe(9000);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes depois de amanhã?")?.precoCents).toBe(9000);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes antes de hoje?")?.precoCents).toBe(9000);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes?")?.precoCents).toBe(9000);
    expect(pergunta("quanto custam 2 pizzas grandes de calabresa hoje?")?.precoCents).toBe(9000);
    // Guardas anteriores intactas.
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes sexta?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes até 25/12?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes às 21h?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes de 25/12 a 01/01?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes em 25-12?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes em 25.12?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes o carnaval todo?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes por todo o carnaval?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes p/ dia?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes pras férias?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes semanalmente?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande metade calabresa e metade portuguesa duas vezes hoje?")?.precoCents).toBe(4900);
    expect(pergunta("quanto custa só a pizza grande de calabresa hoje?")?.precoCents).toBe(4500);
    expect(pergunta("tem promoção duas vezes hoje?")?.tipo).toBe("sem_promocao");
    expect(pergunta("tem cupom duas vezes amanhã?")?.tipo).toBe("cupom");
    expect(
      pergunta("quanto custa a pizza grande de calabresa duas vezes hoje?", {
        esgotadosIds: ["flavor-calabresa"],
      })?.tipo,
    ).toBe("indisponivel");
    expect(responderPrecoWhatsApp("quanto custa a pizza grande de calabresa duas vezes hoje?")).toBeNull();
    expect(responderPrecoWhatsApp("quanto custa a pizza grande de calabresa hoje duas vezes?")).toBeNull();
    expect(PRECOS_WHATSAPP_HABILITADO).toBe(false);
  });
});

describe("reauditoria 23: sinônimo de agora/mais tarde e tempo na moldura nunca é quantidade", () => {
  it("vezes/vez/x + logo mais/daqui a pouco/já já/agorinha e vizinhos precifica 1x em qualquer produto/posição", () => {
    const casos: [string, number][] = [
      // Frases exatas da sonda da reauditoria 23 (cobravam 2x calado).
      ["quanto custa a pizza grande de calabresa duas vezes logo mais?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes daqui a pouco?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes já já?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes agorinha?", 4500],
      ["quanto custa o suco de cajá duas vezes logo mais?", 800],
      ["quanto custa o calzone de frango duas vezes daqui a pouco?", 3000],
      ["quanto custa a pizza grande de calabresa logo mais duas vezes?", 4500],
      ["quanto custa a pizza grande de calabresa daqui a pouco duas vezes?", 4500],
      ["quanto custa a pizza grande de calabresa já já duas vezes?", 4500],
      ["quanto custa a pizza grande de calabresa agorinha duas vezes?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes daqui a pouquinho?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes bem mais cedo?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes nesse momento?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes neste momento?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes por agora?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes por hoje?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes ainda hoje?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes muito mais tarde?", 4500],
      // Confirmavam à toa.
      ["quanto custa a pizza grande de calabresa 2x logo mais?", 4500],
      ["quanto custa a pizza grande de calabresa uma vez daqui a pouco?", 4500],
      ["quanto custam 3 pizzas grandes de calabresa duas vezes logo mais?", 13500],
      ["quanto custa a pizza grande de calabresa com borda de cheddar duas vezes já já?", 5500],
      // Vizinhos da mesma classe, qualquer ordem/produto.
      ["quanto custa a pizza grande de calabresa duas vezes daqui a um pouco?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes logo logo?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes agora mesmo?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes neste instante?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes por enquanto?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes bem mais tarde?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes muito mais cedo?", 4500],
      ["quanto custa a pizza grande de calabresa três vezes agorinha?", 4500],
      ["quanto custa a pizza grande de calabresa cada vez logo mais?", 4500],
      ["quanto custa o suco de cajá com leite duas vezes logo mais?", 900],
      ["logo mais quanto custa a pizza grande de calabresa?", 4500],
      ["por hoje quanto custa a pizza grande de calabresa?", 4500],
      ["ainda hoje quanto custa a pizza grande de calabresa?", 4500],
    ];
    for (const [texto, preco] of casos) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(preco);
    }
  });
  it("tempo na moldura/intercalado + frequência no fim precifica só a quantidade real", () => {
    const casos: [string, number][] = [
      // Frases exatas da sonda da reauditoria 23 (cobravam 2x calado).
      ["hoje quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["amanhã quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["ontem quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["amanhã de tarde quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["hoje de tarde, quanto custa o suco de cajá duas vezes?", 800],
      ["quanto custa hoje a pizza grande de calabresa duas vezes?", 4500],
      ["quanto custa a pizza grande hoje de calabresa duas vezes?", 4500],
      ["até amanhã quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["de hoje até amanhã quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["25/12 quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["sexta quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["no natal quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["às 21h quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["em dezembro quanto custa a pizza grande de calabresa duas vezes?", 4500],
      // Confirmavam à toa.
      ["hoje quanto custa a pizza grande de calabresa 2x?", 4500],
      ["hoje quanto custa a pizza grande de calabresa uma vez?", 4500],
      ["hoje quanto custam 3 pizzas grandes de calabresa duas vezes?", 13500],
      ["amanhã quanto custam 3 pizzas grandes de calabresa duas vezes?", 13500],
      ["quanto custa hoje 3 pizzas grandes de calabresa duas vezes?", 13500],
      ["hoje quanto custa a pizza grande de calabresa com borda de cheddar duas vezes?", 5500],
      // Vizinhos por construção: outro alvo, produto, extra, intercalado.
      ["logo mais quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["daqui a pouco quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["de 25/12 a 01/01 quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["no carnaval quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["semanalmente quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["pras férias quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["o carnaval todo quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["p/ dia quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["na festa de aniversário quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["no aniversário da minha filha quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["em 25 de dezembro quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["sete de setembro quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["21h quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["durante a semana quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["toda sexta quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["a cada semana quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["hoje quanto custa o suco de cajá com leite duas vezes?", 900],
      ["hoje quanto custa a macarronada de carne G com bacon duas vezes?", 6000],
      ["quanto custa a pizza grande sexta de calabresa duas vezes?", 4500],
      ["quanto custa a pizza grande dezembro de calabresa duas vezes?", 4500],
      ["quanto custa a pizza grande logo mais de calabresa duas vezes?", 4500],
      ["hoje quanto custa a pizza grande metade calabresa e metade portuguesa duas vezes?", 4900],
    ];
    for (const [texto, preco] of casos) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(preco);
    }
  });
  it("guardas: ponto no tempo, ano solto, seguidas, fração, hora colada, cancelar, ordinal e segundo item intactos", () => {
    for (const texto of [
      "quanto custa a pizza grande de calabresa duas vezes em 2027?",
      "em 2027 quanto custa a pizza grande de calabresa duas vezes?",
      "quanto custa a pizza grande de calabresa duas vezes seguidas?",
      "hoje quanto custa a pizza grande de calabresa duas vezes seguidas?",
      "quanto custa 1/2 pizza grande de calabresa duas vezes hoje?",
      "hoje quanto custa 3/4 pizza grande de calabresa duas vezes?",
      "hoje quanto custa a pizza grande de calabresa e mussarela duas vezes?",
      "hoje quanto custa duas e meia pizzas grandes de calabresa duas vezes?",
      "quanto custa sete e quinze pizzas grandes de calabresa hoje?",
      "quanto custa 18 30 pizzas grandes de calabresa hoje?",
      "quanto custa às vinte e uma pizzas grandes de calabresa duas vezes hoje?",
      "quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon, tira eles dois hoje?",
      "hoje quanto custa a vitamina de banana e uma segunda de banana duas vezes?",
      "hoje quanto custa 2 pizzas grandes de calabresa, não, 3 duas vezes?",
      "quanto custa a pizza grande de calabresa e uma festa duas vezes hoje?",
      "hoje quanto custa a pizza grande de calabresa e uma sobremesa duas vezes?",
      "quanto custa a pizza grande de calabresa duas vezes no dia 15?",
      "no dia 15 quanto custa a pizza grande de calabresa duas vezes?",
    ]) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("confirmacao");
      expect(r?.precoCents, texto).toBeUndefined();
    }
    // Ponto no tempo continua quantidade, na cauda e na moldura.
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes?")?.precoCents).toBe(9000);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes depois do jantar?")?.precoCents).toBe(9000);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes depois da páscoa?")?.precoCents).toBe(9000);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes depois de 25/12?")?.precoCents).toBe(9000);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes depois de amanhã?")?.precoCents).toBe(9000);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes antes de hoje?")?.precoCents).toBe(9000);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes depois de logo mais?")?.precoCents).toBe(9000);
    expect(pergunta("depois do jantar quanto custa a pizza grande de calabresa duas vezes?")?.precoCents).toBe(9000);
    expect(pergunta("antes de hoje quanto custa a pizza grande de calabresa duas vezes?")?.precoCents).toBe(9000);
    expect(pergunta("depois de amanhã de tarde quanto custa a pizza grande de calabresa duas vezes?")?.precoCents).toBe(9000);
    expect(pergunta("depois do aniversário da minha filha quanto custa a pizza grande de calabresa duas vezes?")?.precoCents).toBe(9000);
    // Guardas anteriores intactas.
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes até 25/12?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes às 21h?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes de 25/12 a 01/01?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes em 25-12?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes em 25.12?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes o carnaval todo?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes p/ dia?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes pras férias?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes semanalmente?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes na festa da padroeira?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa cada vez em 25/12?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa cada vez hoje?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes sexta?")?.precoCents).toBe(4500);
    expect(pergunta("em dezembro de 2027 quanto custa a pizza grande de calabresa duas vezes?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa só a pizza grande de calabresa hoje?")?.precoCents).toBe(4500);
    expect(pergunta("tem promoção duas vezes hoje?")?.tipo).toBe("sem_promocao");
    expect(pergunta("tem cupom duas vezes amanhã?")?.tipo).toBe("cupom");
    expect(
      pergunta("hoje quanto custa a pizza grande de calabresa duas vezes?", {
        esgotadosIds: ["flavor-calabresa"],
      })?.tipo,
    ).toBe("indisponivel");
    expect(responderPrecoWhatsApp("quanto custa a pizza grande de calabresa duas vezes logo mais?")).toBeNull();
    expect(responderPrecoWhatsApp("hoje quanto custa a pizza grande de calabresa duas vezes?")).toBeNull();
    expect(PRECOS_WHATSAPP_HABILITADO).toBe(false);
  });
});

describe("reauditoria 24: daqui a + duração e intervalo falado nunca é quantidade", () => {
  it("daqui a/em/dentro de + duração + frequência precifica só a quantidade real", () => {
    const casos: [string, number][] = [
      // Frases exatas da sonda da reauditoria 24 (confirmavam à toa).
      ["quanto custa a pizza grande de calabresa duas vezes daqui a 5 minutos?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes daqui a uma hora?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes daqui a meia hora?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes daqui a um minutinho?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes daqui a 2 dias?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes daqui a uma semana?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes daqui a um mês?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes daqui a 30 minutos?", 4500],
      ["daqui a 5 minutos quanto custa o suco de cajá duas vezes?", 800],
      ["daqui a 2 dias quanto custa o calzone de frango duas vezes?", 3000],
      ["quanto custa a pizza grande de calabresa 2x daqui a 10 minutos?", 4500],
      ["quanto custa a pizza grande de calabresa uma vez daqui a 1 hora?", 4500],
      ["quanto custam 3 pizzas grandes de calabresa duas vezes daqui a 5 minutos?", 13500],
      ["quanto custa a pizza grande de calabresa com borda de cheddar duas vezes daqui a meia hora?", 5500],
      // Sem frequência já precificava e continua.
      ["quanto custa a pizza grande de calabresa daqui a 5 minutos?", 4500],
      // Vizinhos por construção: falado/algarismo, unidade, posição, produto, extra.
      ["quanto custa a pizza grande de calabresa duas vezes daqui a cinco minutos?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes daqui a duas horas?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes daqui a trinta minutos?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes daqui a uma hora e meia?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes em 5 minutos?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes em uma hora?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes dentro de 5 minutos?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes daqui 5 minutos?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes daqui a 1h?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes daqui a 45min?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes daqui a umas duas horas?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes daqui a poucos minutos?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes daqui a 3 semanas?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes daqui a dois meses?", 4500],
      ["daqui a uma hora quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["em 5 minutos quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["quanto custa daqui a 5 minutos a pizza grande de calabresa duas vezes?", 4500],
      ["quanto custa a pizza grande daqui a 5 minutos de calabresa duas vezes?", 4500],
      ["quanto custa o suco de cajá com leite duas vezes daqui a 5 minutos?", 900],
      ["quanto custa a macarronada de carne G com bacon duas vezes daqui a meia hora?", 6000],
      ["quanto custam 3 pizzas grandes de calabresa com borda de cheddar duas vezes daqui a 2 dias?", 16500],
      ["quanto custa a pizza grande metade calabresa e metade portuguesa duas vezes daqui a uma semana?", 4900],
      ["quanto custa a pizza grande de calabresa cada vez daqui a 5 minutos?", 4500],
      ["quanto custa a pizza grande de calabresa três vezes daqui a 5 minutos?", 4500],
      ["quanto custam 2 pizzas grandes de calabresa daqui a 5 minutos duas vezes?", 9000],
    ];
    for (const [texto, preco] of casos) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(preco);
    }
  });
  it("intervalo falado com mês compartilhado precifica certo com e sem frequência", () => {
    const casos: [string, number][] = [
      // Frases exatas da sonda da reauditoria 24 (confirmavam à toa).
      ["de 25 a 27 de dezembro quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes de 25 a 27 de dezembro?", 4500],
      ["de 1 a 5 de janeiro quanto custa o suco de cajá duas vezes?", 800],
      ["de 25 a 27 de dezembro quanto custa a pizza grande de calabresa?", 4500],
      ["de 1 a 5 de janeiro quanto custa o suco de cajá?", 800],
      // Formas irmãs que já precificavam continuam.
      ["quanto custa a pizza grande de calabresa de 25/12 a 27/12 duas vezes?", 4500],
      ["do dia 25 ao dia 27 de dezembro quanto custa a pizza grande de calabresa duas vezes?", 4500],
      // Vizinhos por construção: dia/mês falados, ordem, produto, extra, quantidade real.
      ["de vinte e cinco a vinte e sete de dezembro quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["de primeiro a cinco de janeiro quanto custa o suco de cajá duas vezes?", 800],
      ["de um a cinco de janeiro quanto custa o suco de cajá duas vezes?", 800],
      ["entre 25 e 27 de dezembro quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["de 25 até 27 de dezembro quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["de 25 de dezembro a 27 quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["de 25 a 27/12 quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["de 25/12 a 27 quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["25 a 27 de dezembro quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["quanto custa a pizza grande de calabresa de 1 a 5 de janeiro?", 4500],
      ["quanto custam 3 pizzas grandes de calabresa de 25 a 27 de dezembro duas vezes?", 13500],
      ["quanto custa a pizza grande de calabresa com borda de cheddar de 25 a 27 de dezembro duas vezes?", 5500],
      ["de 10 a 15 de fevereiro quanto custa o calzone de frango?", 3000],
      ["de 25 a 27 de dezembro de 2026 quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["de quinze a vinte de abril quanto custa o suco de cajá?", 800],
      ["quanto custa a pizza grande de calabresa 2x de 25 a 27 de dezembro?", 4500],
      ["quanto custa a pizza grande de calabresa uma vez de 1 a 5 de janeiro?", 4500],
    ];
    for (const [texto, preco] of casos) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(preco);
    }
  });
  it("guardas: duas vezes sozinho/ponto 2x, seguidas, ano, dia 15, fração, hora colada e faixa de quantidade intactos", () => {
    for (const texto of [
      "quanto custa a pizza grande de calabresa duas vezes seguidas daqui a 5 minutos?",
      "quanto custa a pizza grande de calabresa duas vezes em 2027?",
      "em 2027 quanto custa a pizza grande de calabresa duas vezes daqui a 5 minutos?",
      "quanto custa a pizza grande de calabresa duas vezes no dia 15?",
      "no dia 15 quanto custa a pizza grande de calabresa duas vezes?",
      "quanto custa 1/2 pizza grande de calabresa duas vezes daqui a 5 minutos?",
      "quanto custa 3/4 pizza grande de calabresa duas vezes de 25 a 27 de dezembro?",
      "quanto custa a pizza grande de calabresa e mussarela duas vezes daqui a 5 minutos?",
      "quanto custa duas e meia pizzas grandes de calabresa daqui a 5 minutos?",
      "quanto custa sete e quinze pizzas grandes de calabresa daqui a 5 minutos?",
      "quanto custa 18 30 pizzas grandes de calabresa daqui a 5 minutos?",
      "quanto custa de 2 a 3 pizzas grandes de calabresa?",
      "quanto custa a pizza grande de calabresa de 45 a 50 de dezembro?",
      "quanto custa a pizza grande de calabresa duas vezes daqui a 5?",
      "quanto custa a pizza grande de calabresa e outra pizza grande de calabresa daqui a 5 minutos?",
      "quanto custa a vitamina de banana e uma segunda de banana daqui a 5 minutos?",
      "quanto custam 2 pizzas grandes de calabresa, não, 3 daqui a 5 minutos?",
    ]) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("confirmacao");
      expect(r?.precoCents, texto).toBeUndefined();
    }
    // "Duas vezes" sozinho e ponto no tempo continuam quantidade.
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes?")?.precoCents).toBe(9000);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes depois do jantar?")?.precoCents).toBe(9000);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes antes de hoje?")?.precoCents).toBe(9000);
    expect(pergunta("depois do jantar quanto custa a pizza grande de calabresa duas vezes?")?.precoCents).toBe(9000);
    // Ambíguo registrado na reauditoria 24, sem mexer: precifica 1x.
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes depois de 5 minutos?")?.precoCents).toBe(4500);
    // Menor da reauditoria 24: outro dia precifica 1x, com e sem frequência.
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes outro dia?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa outro dia?")?.precoCents).toBe(4500);
    expect(pergunta("outro dia quanto custa a pizza grande de calabresa duas vezes?")?.precoCents).toBe(4500);
    // Guardas anteriores intactas.
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes sexta?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes todo sábado?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes p/ dia?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes pras férias?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes durante o carnaval?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes semanalmente?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes até amanhã?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes em 25-12?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes em vinte e cinco de dezembro?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes logo mais?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa na festa de aniversário duas vezes daqui a 5 minutos?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa na festa da padroeira de 25 a 27 de dezembro duas vezes?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa cada vez hoje?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa só a pizza grande de calabresa daqui a 5 minutos?")?.precoCents).toBe(4500);
    expect(pergunta("tem promoção daqui a 5 minutos duas vezes?")?.tipo).toBe("sem_promocao");
    expect(pergunta("tem cupom de 25 a 27 de dezembro?")?.tipo).toBe("cupom");
    expect(
      pergunta("quanto custa a pizza grande de calabresa duas vezes daqui a 5 minutos?", {
        esgotadosIds: ["flavor-calabresa"],
      })?.tipo,
    ).toBe("indisponivel");
    expect(responderPrecoWhatsApp("quanto custa a pizza grande de calabresa duas vezes daqui a 5 minutos?")).toBeNull();
    expect(responderPrecoWhatsApp("de 25 a 27 de dezembro quanto custa a pizza grande de calabresa duas vezes?")).toBeNull();
    expect(PRECOS_WHATSAPP_HABILITADO).toBe(false);
  });
});

describe("reauditoria 25: limite/aproximado, intervalo sem mês e outro + tempo nunca é quantidade", () => {
  it("duração com limite antes e aproximado depois precifica só a quantidade real", () => {
    const casos: [string, number][] = [
      // Frases exatas da sonda da reauditoria 25 (confirmavam à toa).
      ["quanto custa a pizza grande de calabresa duas vezes daqui a no máximo 20 minutos?", 4500],
      ["quanto custa a pizza grande de calabresa daqui a no máximo 20 minutos?", 4500],
      ["daqui a no máximo 20 minutos quanto custa o suco de cajá duas vezes?", 800],
      ["quanto custam 3 pizzas grandes de calabresa duas vezes daqui a no máximo 20 minutos?", 13500],
      ["quanto custa a pizza grande de calabresa duas vezes em no máximo 20 minutos?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes dentro de no máximo uma hora?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes daqui a no mínimo 20 minutos?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes daqui a pelo menos meia hora?", 4500],
      ["quanto custa a pizza grande de calabresa com borda de cheddar duas vezes daqui a pelo menos meia hora?", 5500],
      ["quanto custa a pizza grande de calabresa duas vezes daqui a no maximo 20 min?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes daqui a 20 minutos mais ou menos?", 4500],
      ["quanto custa o suco de cajá duas vezes daqui a 20 minutos mais ou menos?", 800],
      ["quanto custa a pizza grande de calabresa duas vezes daqui a meia hora mais ou menos?", 4500],
      ["quanto custa a pizza grande de calabresa daqui a 20 minutos mais ou menos?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes daqui a uns 20 minutos mais ou menos?", 4500],
      // Vizinhos por construção: cerca/em torno, extra, posição, frequência.
      ["quanto custa a pizza grande de calabresa duas vezes daqui a cerca de 20 minutos?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes daqui a em torno de 20 minutos?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes em torno de 20 minutos?", 4500],
      ["quanto custa a macarronada de carne G com bacon duas vezes daqui a no máximo meia hora mais ou menos?", 6000],
      ["quanto custam 2 pizzas grandes de calabresa daqui a pelo menos 20 minutos duas vezes?", 9000],
      ["quanto custa a pizza grande de calabresa 2x daqui a no mínimo uma semana?", 4500],
      ["quanto custa a pizza grande de calabresa uma vez daqui a 20 minutos mais ou menos?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes daqui a 20 minutos aproximadamente?", 4500],
      // Menores da reauditoria 25 incluídos.
      ["quanto custa a pizza grande de calabresa duas vezes daqui a um mês e meio?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes daqui a dois meses e meio?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes daqui a 15 dias corridos?", 4500],
    ];
    for (const [texto, preco] of casos) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(preco);
    }
  });
  it("intervalo sem nome do mês, entre os dias e data curta precificam certo com e sem frequência", () => {
    const casos: [string, number][] = [
      // Frases exatas da sonda da reauditoria 25 (confirmavam à toa).
      ["de 3 a 7 do mês que vem quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["de 3 a 7 do mês que vem quanto custa a pizza grande de calabresa?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes de 3 a 7 do mês que vem?", 4500],
      ["quanto custa o suco de cajá duas vezes de 10 a 15 do mês que vem?", 800],
      ["de três a sete do mês que vem quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["de 3 a 7 desse mês quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["de 3 a 7 deste mês quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["de 3 a 7 do próximo mês quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["entre 3 e 7 desse mês quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["quanto custam 3 pizzas grandes de calabresa de 3 a 7 do mês que vem duas vezes?", 13500],
      ["entre os dias 3 e 7 de março quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["entre os dias 3 e 7 de março quanto custa a pizza grande de calabresa?", 4500],
      ["entre os dias três e sete de março quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes entre os dias 3 e 7 de março?", 4500],
      ["quanto custa o suco de cajá duas vezes entre os dias 10 e 15 de abril?", 800],
      ["de 3/3 a 7/3 quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["de 3/3 a 7/3 quanto custa a pizza grande de calabresa?", 4500],
      ["quanto custa o suco de cajá duas vezes de 10/4 a 15/4?", 800],
      ["quanto custa a pizza grande de calabresa duas vezes de 25/12 a 27/12?", 4500],
      // Menor da reauditoria 25 + vizinhos por construção.
      ["durante 3 a 7 de março quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["quanto custa a pizza grande de calabresa com borda de cheddar duas vezes de 3 a 7 do mês que vem?", 5500],
      ["de 3/3 até 7/3 quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["entre 3/3 e 7/3 quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["quanto custa a pizza grande metade calabresa e metade portuguesa duas vezes de 3 a 7 do mês que vem?", 4900],
    ];
    for (const [texto, preco] of casos) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(preco);
    }
  });
  it("outro + palavra de tempo precifica 1x/quantidade real, outra pizza continua repetição", () => {
    const casos: [string, number][] = [
      // Frases exatas da sonda da reauditoria 25 (confirmavam à toa).
      ...["outra semana", "outro mês", "outra noite", "outra tarde", "outro ano", "outro fim de semana", "outro sábado", "outra sexta", "outro domingo", "outro feriado"].map(
        (t): [string, number] => [`quanto custa a pizza grande de calabresa duas vezes ${t}?`, 4500],
      ),
      ["outra semana quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["quanto custa o suco de cajá duas vezes outro mês?", 800],
      ["quanto custam 2 pizzas grandes de calabresa duas vezes outra semana?", 9000],
      ["quanto custa a pizza grande de calabresa outra semana?", 4500],
      ["quanto custa a pizza grande de calabresa com borda de cheddar duas vezes outro sábado?", 5500],
      // Formas que já precificavam e vizinhos por construção.
      ["quanto custa a pizza grande de calabresa duas vezes outro dia?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes outra hora?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes outro momento?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes na outra semana?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes pra outra sexta?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes outra sexta-feira?", 4500],
      // Ponto no tempo continua quantidade.
      ["quanto custa a pizza grande de calabresa duas vezes depois de outra semana?", 9000],
    ];
    for (const [texto, preco] of casos) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(preco);
    }
  });
  it("guardas: duas vezes sozinho/ponto 2x, seguidas, ano, dia 15, fração, hora colada e faixa intactos", () => {
    for (const texto of [
      "quanto custa a pizza grande de calabresa duas vezes seguidas daqui a no máximo 20 minutos?",
      "quanto custa a pizza grande de calabresa duas vezes seguidas outro sábado?",
      "quanto custa a pizza grande de calabresa duas vezes em 2027?",
      "em 2027 quanto custa a pizza grande de calabresa duas vezes outra semana?",
      "quanto custa a pizza grande de calabresa duas vezes no dia 15?",
      "no dia 15 quanto custa a pizza grande de calabresa duas vezes de 3 a 7 do mês que vem?",
      "quanto custa 1/2 pizza grande de calabresa duas vezes outra semana?",
      "quanto custa 3/4 pizza grande de calabresa?",
      "quanto custa 2/3 pizza grande de calabresa?",
      "quanto custa 1/4 pizza grande de calabresa?",
      "quanto custa a pizza grande de calabresa e mussarela duas vezes outra semana?",
      "quanto custa duas e meia pizzas grandes de calabresa outra semana?",
      "quanto custa sete e quinze pizzas grandes de calabresa de 3 a 7 do mês que vem?",
      "quanto custa 18 30 pizzas grandes de calabresa daqui a no máximo 20 minutos?",
      "quanto custa a pizza grande de calabresa duas vezes daqui a 5?",
      "quanto custa a pizza grande de calabresa duas vezes daqui a no máximo 5?",
      "quanto custa de 2 a 3 pizzas grandes de calabresa?",
      "quanto custa a pizza grande de calabresa e outra pizza grande de calabresa outra semana?",
      "quanto custa a vitamina de banana e uma segunda de banana outra semana?",
      "quanto custam 2 pizzas grandes de calabresa, não, 3 outra semana?",
    ]) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("confirmacao");
      expect(r?.precoCents, texto).toBeUndefined();
    }
    // "Duas vezes" sozinho e ponto no tempo continuam quantidade;
    // ambíguo da moldura registrado na reauditoria 25, sem mexer.
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes?")?.precoCents).toBe(9000);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes depois do jantar?")?.precoCents).toBe(9000);
    expect(pergunta("duas vezes quanto custa a pizza grande de calabresa?")?.precoCents).toBe(4500);
    // Guardas anteriores intactas.
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes sexta?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes todo sábado?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes p/ dia?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes pras férias?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes durante o carnaval?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes semanalmente?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes até amanhã?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes em 25-12?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes logo mais?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa na festa de aniversário duas vezes outra semana?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa cada vez hoje?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa só a pizza grande de calabresa outra semana?")?.precoCents).toBe(4500);
    expect(pergunta("tem promoção outra semana duas vezes?")?.tipo).toBe("sem_promocao");
    expect(pergunta("tem cupom de 3 a 7 do mês que vem?")?.tipo).toBe("cupom");
    expect(
      pergunta("quanto custa a pizza grande de calabresa duas vezes daqui a no máximo 20 minutos?", {
        esgotadosIds: ["flavor-calabresa"],
      })?.tipo,
    ).toBe("indisponivel");
    expect(responderPrecoWhatsApp("quanto custa a pizza grande de calabresa duas vezes outra semana?")).toBeNull();
    expect(responderPrecoWhatsApp("de 3 a 7 do mês que vem quanto custa a pizza grande de calabresa duas vezes?")).toBeNull();
    expect(PRECOS_WHATSAPP_HABILITADO).toBe(false);
  });
});

describe("reauditoria 26: limite posposto/combinado e outro horário/data nunca é quantidade", () => {
  it("duração com limite posposto precifica só a quantidade real, sem perder o extra", () => {
    const casos: [string, number][] = [
      // Frases exatas da sonda da reauditoria 26 (confirmavam à toa).
      ["quanto custa a pizza grande de calabresa duas vezes daqui a 20 minutos no máximo?", 4500],
      ["quanto custa a pizza grande de calabresa daqui a 20 minutos no máximo?", 4500],
      ["daqui a 20 minutos no máximo quanto custa o suco de cajá duas vezes?", 800],
      ["quanto custam 3 pizzas grandes de calabresa duas vezes daqui a meia hora no máximo?", 13500],
      ["quanto custa a pizza grande de calabresa duas vezes em 20 minutos no máximo?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes daqui a 15 dias corridos no máximo?", 4500],
      ["quanto custa a pizza grande de calabresa com borda de cheddar duas vezes daqui a 20 minutos no máximo?", 5500],
      // Vizinhos por construção: outro limite, dentro de, colado, posição, frequência.
      ["quanto custa a pizza grande de calabresa duas vezes daqui a 20 minutos no mínimo?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes daqui a meia hora pelo menos?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes dentro de 20 minutos no máximo?", 4500],
      ["quanto custa o suco de cajá duas vezes daqui a 20 min no maximo?", 800],
      ["quanto custa a macarronada de carne G com bacon duas vezes daqui a meia hora no máximo?", 6000],
      ["quanto custa a pizza grande de calabresa 2x daqui a uma semana no máximo?", 4500],
      ["quanto custa a pizza grande de calabresa uma vez daqui a 20 minutos no máximo?", 4500],
      ["quanto custa a pizza grande de calabresa daqui a 20 minutos no máximo duas vezes?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes 20 minutos no máximo?", 4500],
      ["20 minutos no máximo quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["quanto custa a pizza grande daqui a 20 minutos no máximo de calabresa duas vezes?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes daqui a vinte minutos no máximo?", 4500],
      ["quanto custam 2 pizzas grandes de calabresa daqui a 20 minutos no máximo?", 9000],
    ];
    for (const [texto, preco] of casos) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(preco);
    }
  });
  it("limite + aproximado juntos precificam só a quantidade real", () => {
    const casos: [string, number][] = [
      // Frases exatas da sonda da reauditoria 26 (confirmavam à toa).
      ["quanto custa a pizza grande de calabresa duas vezes daqui a no máximo uns 20 minutos?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes daqui a no máximo uns vinte minutos?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes daqui a pelo menos uns 20 minutos?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes daqui a no máximo cerca de 20 minutos?", 4500],
      // Vizinhos por construção: posição, quantidade, extra, ordem dos marcadores.
      ["quanto custa a pizza grande de calabresa daqui a no máximo uns 20 minutos?", 4500],
      ["daqui a pelo menos uns 20 minutos quanto custa o suco de cajá duas vezes?", 800],
      ["quanto custam 3 pizzas grandes de calabresa duas vezes daqui a no máximo cerca de meia hora?", 13500],
      ["quanto custa a pizza grande de calabresa com borda de cheddar duas vezes daqui a no máximo uns 20 minutos?", 5500],
      ["quanto custa a pizza grande de calabresa duas vezes em no máximo uns 20 minutos?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes daqui a no máximo em torno de 20 minutos?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes daqui a cerca de no máximo 20 minutos?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes daqui a no máximo quase 20 minutos?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes daqui a no mínimo umas duas horas?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes no máximo uns 20 minutos?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes daqui a no máximo 20 minutos mais ou menos?", 4500],
      ["quanto custa a pizza grande metade calabresa e metade portuguesa duas vezes daqui a no máximo uns 20 minutos?", 4900],
    ];
    for (const [texto, preco] of casos) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(preco);
    }
  });
  it("outro horário/outra data precificam 1x/quantidade real, ponto continua 2x", () => {
    const casos: [string, number][] = [
      // Frases exatas da sonda da reauditoria 26 (confirmavam à toa).
      ["quanto custa a pizza grande de calabresa duas vezes outro horário?", 4500],
      ["quanto custa a pizza grande de calabresa outro horário?", 4500],
      ["outro horário quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["quanto custa o suco de cajá duas vezes outra data?", 800],
      ["quanto custam 2 pizzas grandes de calabresa duas vezes outra data?", 9000],
      ["quanto custa a pizza grande de calabresa com borda de cheddar duas vezes outra data?", 5500],
      // Ponto no tempo continua quantidade.
      ["quanto custa a pizza grande de calabresa duas vezes depois de outro horário?", 9000],
      ["quanto custa a pizza grande de calabresa duas vezes depois de outra data?", 9000],
      // Vizinhos por construção: preposição, posição, produto, extra, até+tempo.
      ["quanto custa a pizza grande de calabresa duas vezes em outro horário?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes pra outra data?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes num outro horário?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes na outra data?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes no outro horário?", 4500],
      ["outra data quanto custa o suco de cajá duas vezes?", 800],
      ["quanto custa a macarronada de carne G com bacon duas vezes outro horário?", 6000],
      ["quanto custa a pizza grande de calabresa outra data?", 4500],
      ["quanto custam 3 pizzas grandes de calabresa outro horário?", 13500],
      ["quanto custa a pizza grande de calabresa 2x outra data?", 4500],
      ["quanto custa a pizza grande de calabresa uma vez outro horário?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes até outro horário?", 4500],
      ["quanto custa a pizza grande outro horário de calabresa duas vezes?", 4500],
    ];
    for (const [texto, preco] of casos) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(preco);
    }
  });
  it("guardas: sem unidade, seguidas, ano, dia 15, fração, hora colada, faixa e repetição intactos", () => {
    for (const texto of [
      "quanto custa a pizza grande de calabresa duas vezes daqui a 5?",
      "quanto custa a pizza grande de calabresa duas vezes daqui a 20 no máximo?",
      "quanto custa a pizza grande de calabresa duas vezes daqui a no máximo 20?",
      "quanto custa a pizza grande de calabresa duas vezes daqui a uns 20 no máximo?",
      "quanto custa de 2 a 3 pizzas grandes de calabresa?",
      "quanto custa a pizza grande de calabresa e outra pizza grande de calabresa?",
      "quanto custa a vitamina de banana e outra de banana outro horário?",
      "quanto custa a pizza grande de calabresa duas vezes seguidas daqui a 20 minutos no máximo?",
      "quanto custa a pizza grande de calabresa duas vezes em 2027?",
      "em 2027 quanto custa a pizza grande de calabresa duas vezes outro horário?",
      "quanto custa a pizza grande de calabresa duas vezes no dia 15?",
      "quanto custa a pizza grande de calabresa duas vezes dia 15?",
      "quanto custa duas e meia pizzas grandes de calabresa outro horário?",
      "quanto custa sete e quinze pizzas grandes de calabresa daqui a 20 minutos no máximo?",
      "quanto custa 18 30 pizzas grandes de calabresa outra data?",
      "quanto custa 1/2 pizza grande de calabresa duas vezes outro horário?",
      "quanto custa 3/4 pizza grande de calabresa?",
      "quanto custa a pizza grande de calabresa e mussarela duas vezes outra data?",
      "quanto custam 2 pizzas grandes de calabresa, não, 3 outro horário?",
    ]) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("confirmacao");
      expect(r?.precoCents, texto).toBeUndefined();
    }
    // "Duas vezes" sozinho e ponto continuam quantidade; guardas anteriores intactas.
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes?")?.precoCents).toBe(9000);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes depois de outra semana?")?.precoCents).toBe(9000);
    expect(pergunta("quanto custa a pizza grande metade calabresa e metade portuguesa duas vezes outro horário?")?.precoCents).toBe(4900);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes sexta?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes todo sábado?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes p/ dia?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes pras férias?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes durante o carnaval?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes semanalmente?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes até amanhã?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes em 25/12?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes logo mais?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa na festa de aniversário duas vezes outro horário?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa cada vez hoje?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa só a pizza grande de calabresa daqui a 20 minutos no máximo?")?.precoCents).toBe(4500);
    expect(pergunta("tem promoção outro horário duas vezes?")?.tipo).toBe("sem_promocao");
    expect(pergunta("tem cupom outra data?")?.tipo).toBe("cupom");
    expect(
      pergunta("quanto custa a pizza grande de calabresa duas vezes outro horário?", {
        esgotadosIds: ["flavor-calabresa"],
      })?.tipo,
    ).toBe("indisponivel");
    expect(responderPrecoWhatsApp("quanto custa a pizza grande de calabresa duas vezes outro horário?")).toBeNull();
    expect(responderPrecoWhatsApp("quanto custa a pizza grande de calabresa duas vezes daqui a 20 minutos no máximo?")).toBeNull();
    expect(PRECOS_WHATSAPP_HABILITADO).toBe(false);
  });
});

describe("reauditoria 27: qualquer/noutro/diferente + tempo nunca é quantidade", () => {
  it("qualquer horário/data precifica só a quantidade real, sem dobrar nem confirmar", () => {
    const casos: [string, number][] = [
      // Frases exatas da sonda da reauditoria 27 (dobravam/confirmavam).
      ["quanto custa a pizza grande de calabresa duas vezes em qualquer horário?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes qualquer horário?", 4500],
      ["em qualquer horário quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["quanto custa o suco de cajá duas vezes em qualquer horário?", 800],
      ["quanto custa a pizza grande de calabresa com borda de cheddar duas vezes em qualquer horário?", 5500],
      ["quanto custa a pizza grande de calabresa em qualquer horário?", 4500],
      ["quanto custam 2 pizzas grandes de calabresa duas vezes em qualquer horário?", 9000],
      ["quanto custa a pizza grande de calabresa duas vezes qualquer data?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes em qualquer data?", 4500],
      // Vizinhos por construção: outra palavra de tempo, preposição, posição, frequência.
      ["quanto custa a pizza grande de calabresa duas vezes qualquer dia?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes qualquer hora?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes qualquer semana?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes qualquer mês?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes qualquer noite?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes a qualquer horário?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes pra qualquer data?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes em quaisquer horários?", 4500],
      ["qualquer data quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["quanto custa a pizza grande de calabresa qualquer data?", 4500],
      ["quanto custa a pizza grande de calabresa 2x em qualquer horário?", 4500],
      ["quanto custa a pizza grande de calabresa uma vez qualquer data?", 4500],
      ["quanto custa a macarronada de carne G com bacon duas vezes qualquer horário?", 6000],
      ["quanto custa a pizza grande qualquer horário de calabresa duas vezes?", 4500],
    ];
    for (const [texto, preco] of casos) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(preco);
    }
  });
  it("noutro/noutra + tempo precifica igual a em outro/outra, sem perder o extra", () => {
    const casos: [string, number][] = [
      // Frases exatas da sonda da reauditoria 27 (confirmavam à toa).
      ["quanto custa a pizza grande de calabresa duas vezes noutro horário?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes noutra data?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes noutra hora?", 4500],
      ["quanto custa a pizza grande de calabresa noutro horário?", 4500],
      ["noutro horário quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["quanto custa o suco de cajá duas vezes noutra data?", 800],
      ["quanto custa a pizza grande de calabresa com borda de cheddar duas vezes noutro horário?", 5500],
      ["quanto custa a pizza grande de calabresa duas vezes noutra semana?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes noutro mês?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes noutro dia?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes noutra noite?", 4500],
      // Vizinhos por construção: outra palavra de tempo, plural, posição, quantidade.
      ["quanto custa a pizza grande de calabresa duas vezes noutra tarde?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes noutro ano?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes noutro fim de semana?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes noutro sábado?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes noutros horários?", 4500],
      ["quanto custa a pizza grande de calabresa noutra data?", 4500],
      ["noutra semana quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["quanto custam 3 pizzas grandes de calabresa duas vezes noutro horário?", 13500],
      ["quanto custa a pizza grande de calabresa 2x noutra data?", 4500],
      ["quanto custa a pizza grande noutro horário de calabresa duas vezes?", 4500],
    ];
    for (const [texto, preco] of casos) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(preco);
    }
  });
  it("horário/data diferente precifica igual a outro horário/outra data", () => {
    const casos: [string, number][] = [
      // Frases exatas da sonda da reauditoria 27 (confirmavam à toa).
      ["quanto custa a pizza grande de calabresa duas vezes horário diferente?", 4500],
      ["quanto custa a pizza grande de calabresa em horário diferente?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes num horário diferente?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes data diferente?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes em data diferente?", 4500],
      ["quanto custa o suco de cajá duas vezes data diferente?", 800],
      ["horário diferente quanto custa a pizza grande de calabresa duas vezes?", 4500],
      // Vizinhos por construção: outra palavra de tempo, plural, posição, extra, até.
      ["quanto custa a pizza grande de calabresa duas vezes dia diferente?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes hora diferente?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes semana diferente?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes em dias diferentes?", 4500],
      ["quanto custa a pizza grande de calabresa data diferente?", 4500],
      ["data diferente quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["quanto custa a pizza grande de calabresa com borda de cheddar duas vezes horário diferente?", 5500],
      ["quanto custam 2 pizzas grandes de calabresa duas vezes data diferente?", 9000],
      ["quanto custa a pizza grande de calabresa duas vezes em outro horário diferente?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes noutro horário diferente?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes até qualquer horário?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes até horário diferente?", 4500],
      ["quanto custa a pizza grande horário diferente de calabresa duas vezes?", 4500],
    ];
    for (const [texto, preco] of casos) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(preco);
    }
  });
  it("guardas: ponto continua 2x, seguidas/ano/dia 15/hora colada/fração/faixa/repetição intactos", () => {
    for (const texto of [
      "quanto custa a pizza grande de calabresa duas vezes seguidas em qualquer horário?",
      "quanto custa a pizza grande de calabresa duas vezes seguidas noutro horário?",
      "quanto custa a pizza grande de calabresa duas vezes em 2027 qualquer horário?",
      "quanto custa a pizza grande de calabresa duas vezes no dia 15?",
      "quanto custa a pizza grande de calabresa duas vezes dia 15 noutro horário?",
      "quanto custa duas e meia pizzas grandes de calabresa qualquer horário?",
      "quanto custa sete e quinze pizzas grandes de calabresa noutra data?",
      "quanto custa 18 30 pizzas grandes de calabresa horário diferente?",
      "quanto custa 1/2 pizza grande de calabresa duas vezes qualquer horário?",
      "quanto custa 3/4 pizza grande de calabresa noutro horário?",
      "quanto custa a pizza grande de calabresa e mussarela duas vezes qualquer data?",
      "quanto custa a pizza grande de calabresa duas vezes daqui a 5?",
      "quanto custa a pizza grande de calabresa duas vezes daqui a 20 no máximo?",
      "quanto custa de 2 a 3 pizzas grandes de calabresa qualquer horário?",
      "quanto custa a pizza grande de calabresa e outra pizza grande de calabresa qualquer horário?",
      "quanto custa a pizza grande de calabresa e noutra pizza grande de calabresa?",
      "quanto custa a vitamina de banana e outra de banana noutro horário?",
      "quanto custa a vitamina de banana e uma segunda de banana qualquer horário?",
    ]) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("confirmacao");
      expect(r?.precoCents, texto).toBeUndefined();
    }
    // "Duas vezes" sozinho e ponto no tempo continuam quantidade.
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes?")?.precoCents).toBe(9000);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes depois de outra semana?")?.precoCents).toBe(9000);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes depois de outro horário?")?.precoCents).toBe(9000);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes depois de qualquer horário?")?.precoCents).toBe(9000);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes depois de qualquer data?")?.precoCents).toBe(9000);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes depois de horário diferente?")?.precoCents).toBe(9000);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes depois noutro horário?")?.precoCents).toBe(9000);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes depois noutra data?")?.precoCents).toBe(9000);
    // Guardas anteriores intactas.
    expect(pergunta("quanto custa a pizza grande metade calabresa e metade portuguesa duas vezes qualquer data?")?.precoCents).toBe(4900);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes sexta?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes todo sábado?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes p/ dia?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes pras férias?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes durante o carnaval?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes semanalmente?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes até amanhã?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes em 25/12?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes logo mais?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa na festa de aniversário duas vezes qualquer horário?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa cada vez hoje?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa só a pizza grande de calabresa qualquer horário?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabreza qualquer horário?")?.precoCents).toBe(4500);
    expect(pergunta("tem promoção qualquer horário duas vezes?")?.tipo).toBe("sem_promocao");
    expect(pergunta("tem cupom noutra data?")?.tipo).toBe("cupom");
    expect(
      pergunta("quanto custa a pizza grande de calabresa duas vezes qualquer horário?", {
        esgotadosIds: ["flavor-calabresa"],
      })?.tipo,
    ).toBe("indisponivel");
    expect(responderPrecoWhatsApp("quanto custa a pizza grande de calabresa duas vezes em qualquer horário?")).toBeNull();
    expect(responderPrecoWhatsApp("quanto custa a pizza grande de calabresa duas vezes noutro horário?")).toBeNull();
    expect(responderPrecoWhatsApp("quanto custa a pizza grande de calabresa duas vezes horário diferente?")).toBeNull();
    expect(PRECOS_WHATSAPP_HABILITADO).toBe(false);
  });
});

describe("reauditoria 28: ocasião, intensificador e menores nunca é quantidade", () => {
  it("ocasião é palavra de tempo igual a momento/horário/data", () => {
    const casos: [string, number][] = [
      // Frases exatas da sonda da reauditoria 28 (confirmavam à toa).
      ["quanto custa a pizza grande de calabresa duas vezes qualquer ocasião?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes em qualquer ocasião?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes qualquer outra ocasião?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes em outra ocasião?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes outra ocasião?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes pra outra ocasião?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes noutra ocasião?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes ocasião diferente?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes ocasião distinta?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes ocasiões diferentes?", 4500],
      ["quanto custa a pizza grande de calabresa noutra ocasião?", 4500],
      ["noutra ocasião quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["qualquer ocasião quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["ocasião diferente quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["quanto custa o suco de cajá duas vezes qualquer ocasião?", 800],
      ["quanto custa o suco de cajá duas vezes noutra ocasião?", 800],
      ["quanto custam 2 pizzas grandes de calabresa duas vezes qualquer ocasião?", 9000],
      ["quanto custa a pizza grande de calabresa com borda de cheddar duas vezes qualquer ocasião?", 5500],
      // Vizinhos por construção: preposição, plural, intercalado, outro produto.
      ["quanto custa a pizza grande de calabresa duas vezes em uma outra ocasião?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes numa ocasião diferente?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes em ocasiões diferentes?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes quaisquer ocasiões?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes noutras ocasiões?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes até qualquer ocasião?", 4500],
      ["quanto custa a pizza grande qualquer ocasião de calabresa duas vezes?", 4500],
      ["quanto custa a macarronada de carne G duas vezes noutra ocasião?", 5000],
      ["quanto custa a vitamina de banana duas vezes ocasião diferente?", 1000],
      ["quanto custam 3 pizzas grandes de calabresa com borda de cheddar duas vezes qualquer ocasião?", 16500],
    ];
    for (const [texto, preco] of casos) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(preco);
    }
  });
  it("intensificador entre tempo e diferente/distinto precifica igual à forma seca", () => {
    const casos: [string, number][] = [
      // Frases exatas da sonda da reauditoria 28 (confirmavam à toa).
      ["quanto custa a pizza grande de calabresa duas vezes em horário bem diferente?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes horário muito diferente?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes data bem diferente?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes horário bastante diferente?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes horário totalmente diferente?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes horário completamente diferente?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes horário bem distinto?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes horário um pouco diferente?", 4500],
      ["quanto custa a pizza grande de calabresa horário bem diferente?", 4500],
      ["horário bem diferente quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["quanto custa o suco de cajá duas vezes horário bem diferente?", 800],
      ["quanto custa a pizza grande de calabresa com borda de cheddar duas vezes horário bem diferente?", 5500],
      // Vizinhos por construção: afins, plural, determinante, intercalado, até.
      ["quanto custa a pizza grande de calabresa duas vezes horário super diferente?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes horário meio diferente?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes horário um pouquinho diferente?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes horário extremamente diferente?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes horário bem mais diferente?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes horário um pouco mais diferente?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes horários bem diferentes?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes outro horário bem diferente?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes qualquer horário bem diferente?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes noutro horário bem diferente?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes ocasião bem diferente?", 4500],
      ["quanto custa a pizza grande horário bem diferente de calabresa duas vezes?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes até horário bem diferente?", 4500],
      ["quanto custam 2 pizzas grandes de calabresa com borda de cheddar duas vezes horário muito diferente?", 11000],
    ];
    for (const [texto, preco] of casos) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(preco);
    }
  });
  it("menores: horário alternativo/data alternativa, horário diverso, noutra/qualquer vez", () => {
    const casos: [string, number][] = [
      ["quanto custa a pizza grande de calabresa duas vezes horário alternativo?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes data alternativa?", 4500],
      ["quanto custa a pizza grande de calabresa horário alternativo?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes horário diverso?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes noutra vez?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes qualquer vez?", 4500],
      ["quanto custa a pizza grande de calabresa noutra vez?", 4500],
      ["quanto custa a pizza grande de calabresa qualquer vez?", 4500],
      // Vizinhos por construção: plural, determinante, moldura, suco, extra.
      ["quanto custa a pizza grande de calabresa duas vezes horários alternativos?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes datas alternativas?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes horários diversos?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes outro horário alternativo?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes outra vez?", 4500],
      ["quanto custa a pizza grande de calabresa duas vezes vez diferente?", 4500],
      ["horário alternativo quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["noutra vez quanto custa a pizza grande de calabresa duas vezes?", 4500],
      ["quanto custa o suco de cajá duas vezes data alternativa?", 800],
      ["quanto custa o suco de cajá duas vezes noutra vez?", 800],
      ["quanto custa a pizza grande de calabresa com borda de cheddar duas vezes horário alternativo?", 5500],
      ["quanto custa a pizza grande de calabresa com borda de cheddar duas vezes qualquer vez?", 5500],
    ];
    for (const [texto, preco] of casos) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("preco");
      expect(r?.precoCents, texto).toBe(preco);
    }
  });
  it("guardas: ponto continua 2x, seguidas/ano/dia 15/hora colada/fração/faixa/repetição intactos", () => {
    for (const texto of [
      "quanto custa a pizza grande de calabresa duas vezes seguidas qualquer ocasião?",
      "quanto custa a pizza grande de calabresa duas vezes seguidas noutra ocasião?",
      "quanto custa a pizza grande de calabresa duas vezes seguidas horário bem diferente?",
      "quanto custa a pizza grande de calabresa duas vezes seguidas noutra vez?",
      "quanto custa a pizza grande de calabresa duas vezes seguidas horário alternativo?",
      "quanto custa a pizza grande de calabresa duas vezes em 2027 qualquer ocasião?",
      "quanto custa a pizza grande de calabresa duas vezes no dia 15 qualquer ocasião?",
      "quanto custa duas e meia pizzas grandes de calabresa qualquer ocasião?",
      "quanto custa sete e quinze pizzas grandes de calabresa horário bem diferente?",
      "quanto custa 18 30 pizzas grandes de calabresa noutra ocasião?",
      "quanto custa 1/2 pizza grande de calabresa duas vezes qualquer ocasião?",
      "quanto custa 3/4 pizza grande de calabresa horário bem diferente?",
      "quanto custa a pizza grande de calabresa e mussarela duas vezes qualquer ocasião?",
      "quanto custa a pizza grande de calabresa duas vezes daqui a 5 qualquer ocasião?",
      "quanto custa a pizza grande de calabresa duas vezes daqui a 20 no máximo horário bem diferente?",
      "quanto custa de 2 a 3 pizzas grandes de calabresa qualquer ocasião?",
      "quanto custa a pizza grande de calabresa e outra pizza grande de calabresa qualquer ocasião?",
      "quanto custa a pizza grande de calabresa e noutra pizza grande de calabresa horário bem diferente?",
      "quanto custa a vitamina de banana e outra de banana qualquer ocasião?",
      "quanto custa a vitamina de banana e uma segunda de banana horário bem diferente?",
      "quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon, tira os dois qualquer ocasião?",
      "quanto custa a pizza grande de calabresa pizza bem diferente?",
      "quanto custam diversas pizzas grandes de calabresa qualquer ocasião?",
      "quanto custa a pizza grande de calabresa e mais uma vez qualquer ocasião?",
    ]) {
      const r = pergunta(texto);
      expect(r?.tipo, texto).toBe("confirmacao");
      expect(r?.precoCents, texto).toBeUndefined();
    }
    // "Duas vezes" sozinho e ponto no tempo continuam quantidade.
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes?")?.precoCents).toBe(9000);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes depois de outra semana?")?.precoCents).toBe(9000);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes depois de outro horário?")?.precoCents).toBe(9000);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes depois de qualquer horário?")?.precoCents).toBe(9000);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes depois de data diferente?")?.precoCents).toBe(9000);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes depois noutro horário?")?.precoCents).toBe(9000);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes depois de ocasião diferente?")?.precoCents).toBe(9000);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes depois de horário bem diferente?")?.precoCents).toBe(9000);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes depois de horário alternativo?")?.precoCents).toBe(9000);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes depois de outra vez?")?.precoCents).toBe(9000);
    // Guardas anteriores intactas.
    expect(pergunta("quanto custa a pizza grande metade calabresa e metade portuguesa duas vezes qualquer ocasião?")?.precoCents).toBe(4900);
    expect(pergunta("quanto custa a pizza grande de calabresa com borda de cheddar e adicional de bacon duas vezes qualquer ocasião?")?.precoCents).toBe(6500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes sexta?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes p/ dia?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes pras férias?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes durante o carnaval?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes semanalmente?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes até amanhã?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes em 25/12?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa duas vezes logo mais?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa na festa de aniversário duas vezes qualquer ocasião?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabresa cada vez hoje?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa só a pizza grande de calabresa qualquer ocasião?")?.precoCents).toBe(4500);
    expect(pergunta("quanto custa a pizza grande de calabreza qualquer ocasião?")?.precoCents).toBe(4500);
    expect(pergunta("tem promoção qualquer ocasião duas vezes?")?.tipo).toBe("sem_promocao");
    expect(pergunta("tem cupom noutra ocasião?")?.tipo).toBe("cupom");
    expect(
      pergunta("quanto custa a pizza grande de calabresa duas vezes qualquer ocasião?", {
        esgotadosIds: ["flavor-calabresa"],
      })?.tipo,
    ).toBe("indisponivel");
    expect(responderPrecoWhatsApp("quanto custa a pizza grande de calabresa duas vezes qualquer ocasião?")).toBeNull();
    expect(responderPrecoWhatsApp("quanto custa a pizza grande de calabresa duas vezes horário bem diferente?")).toBeNull();
    expect(responderPrecoWhatsApp("quanto custa a pizza grande de calabresa duas vezes noutra vez?")).toBeNull();
    expect(PRECOS_WHATSAPP_HABILITADO).toBe(false);
  });
});
