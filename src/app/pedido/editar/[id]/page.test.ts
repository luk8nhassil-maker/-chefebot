import { describe, test, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// Mesma convenção de src/app/cardapio/page.test.ts: componente client-only
// com hooks/fetch, sem jsdom neste repo — valida a fonte em vez de montar a
// árvore. Cobre a integração entre a edição de pedido (main) e a
// persistência de Pix pendente (PR #205), sem alterar nenhuma regra
// financeira/de edição já validada.
const fonte = readFileSync(fileURLToPath(new URL("./page.tsx", import.meta.url)), "utf-8").replace(/\r\n/g, "\n");
const fonteSalvar = readFileSync(
  fileURLToPath(new URL("../../../api/pedido-app/[id]/editar/salvar/route.ts", import.meta.url)),
  "utf-8"
);
const fonteDescartar = readFileSync(
  fileURLToPath(new URL("../../../api/pedido-app/[id]/editar/descartar/route.ts", import.meta.url)),
  "utf-8"
);

describe("/pedido/editar/[id] — integração com Pix pendente (não deve interferir)", () => {
  test("[caso 2] nunca lê/escreve a referência local de Pix pendente (cf_pix_pendente) — não perde nem duplica nada", () => {
    expect(fonte).not.toContain("cf_pix_pendente");
    expect(fonte).not.toContain("pixPendenteLocal");
    expect(fonte).not.toContain("salvarReferenciaPixPendente");
    expect(fonte).not.toContain("limparReferenciaPixPendente");
  });

  test("[caso 3] não renderiza PixPendenteBar — a barra nunca aparece (nem duplicada) na tela de edição", () => {
    expect(fonte).not.toContain("PixPendenteBar");
    expect(fonte).not.toContain("usePixPendente");
  });

  test("[caso 4] não renderiza ClientBottomNav — nada fixo na base pode cobrir os CTAs de Salvar/Descartar", () => {
    expect(fonte).not.toContain("ClientBottomNav");
  });

  test("CTAs de salvar e descartar existem nesta tela (para o caso 4 fazer sentido)", () => {
    expect(fonte).toContain("Salvar alterações");
    expect(fonte).toContain("Descartar alterações");
  });
});

describe("POST /api/pedido-app/[id]/editar/salvar — [caso 5] nunca cria uma segunda referência Pix", () => {
  test("statusToken do pedido nunca é regenerado ao salvar (mesmo token antes/depois)", () => {
    // A resposta devolve sempre atualizado.statusToken (o mesmo já validado
    // no início da rota), nunca um token novo — a referência local
    // (pedidoId+statusToken) salva na criação do pedido continua válida.
    expect(fonteSalvar).toContain("statusToken: atualizado.statusToken");
    expect(fonteSalvar).not.toMatch(/statusToken:\s*criarTokenPublico/i);
    expect(fonteSalvar).not.toContain("randomUUID()");
  });

  test("quando o pagamento muda para/continua Pix, reaproveita criarPixMetadata/prepararPixProviderMercadoPago já validados — nunca uma segunda lógica de cobrança", () => {
    // `pagamento` é a forma canônica de body.pagamento, normalizada no início
    // da rota (ver src/lib/pagamentoComposto.ts) — a cobrança é montada a
    // partir dela, nunca da string crua enviada pelo cliente.
    expect(fonteSalvar).toContain("criarPixMetadata(id, pagamento, total)");
    expect(fonteSalvar).toContain("prepararPixProviderMercadoPago(");
  });

  test("a forma de pagamento usada na cobrança é a canônica, nunca a string crua do cliente", () => {
    expect(fonteSalvar).toContain("normalizarPagamentoComposto(body.pagamento.trim())");
    expect(fonteSalvar).not.toContain("criarPixMetadata(id, body.pagamento");
  });

  test("a soma de um pagamento composto é revalidada contra o total recalculado", () => {
    expect(fonteSalvar).toContain("pagamentoAindaValido(pagamento, total)");
  });
});

describe("POST /api/pedido-app/[id]/editar/descartar — [caso 6] mantém o pagamento original recuperável", () => {
  test("nunca toca no campo pix nem gera uma nova cobrança ao descartar", () => {
    expect(fonteDescartar).not.toContain(".pix");
    expect(fonteDescartar).not.toContain("criarPixMetadata");
    expect(fonteDescartar).not.toContain("prepararPixProviderMercadoPago");
  });

  test("statusToken do pedido é só validado (nunca regenerado) ao descartar", () => {
    expect(fonteDescartar).not.toMatch(/statusToken:\s*criarTokenPublico/i);
    expect(fonteDescartar).not.toContain("randomUUID()");
  });
});

describe("/pedido/editar/[id] — REGRESSÃO (auditoria independente, ciclo de autoauditoria pós-9ª rodada): aba Calzone do modal 'Adicionar item' usa a lista EFETIVA de sabores do catálogo oficial, nunca a lista cheia da pizza incondicionalmente", () => {
  // Mesma classe de bug já corrigida no Cardápio Público e no Pedido
  // Manual/Salão: esta tela (admin, edição de um pedido já feito) monta o
  // item do Calzone 100% pelo caminho legado (name/detail, sem
  // simpleSelection) — o servidor (officialUnitPrice, em
  // .../editar/salvar) já recusa um sabor fora da lista efetiva mesmo sem
  // esta correção, mas o modal mostrava TODOS os sabores da pizza
  // incondicionalmente, deixando o admin escolher uma opção que o servidor
  // sempre rejeitaria ao salvar.
  test("calzoneFlavorNames vem de menu.catalog (produto.flavors), só cai para a lista cheia da pizza quando o catálogo está genuinamente ausente", () => {
    expect(fonte).toContain(
      "const calzoneFlavorNames = menu.catalog\n" +
      "    ? menu.catalog.lanches.find((l) => l.name === calzoneItem?.name)?.flavors?.map((f) => f.name) ?? []\n" +
      "    : flavors;"
    );
  });

  test("a aba calzone do modal renderiza a partir de calzoneFlavorNames, não da lista cheia `flavors` (que continua servindo só a aba pizza)", () => {
    const abaCalzone = fonte.slice(fonte.indexOf('{aba === "calzone"'), fonte.indexOf('{aba === "calzone"') + 600);
    expect(abaCalzone).toContain("calzoneFlavorNames.map((f) =>");
    expect(abaCalzone).not.toContain("flavors.map((f) =>");
  });

  test("REGRESSÃO (auditoria independente, 2º ciclo de autoauditoria) — a decisão é pela presença GENUÍNA de `menu.catalog`, nunca pelo resultado do `.find` (catálogo presente + Calzone ausente nunca cai para a lista legada)", () => {
    // Antes desta correção, a condição era `calzoneCatalogProduto ? ... :
    // flavors` — o RESULTADO do `.find`, que também dá undefined quando o
    // catálogo está presente mas não contém o Calzone (catálogo
    // dessincronizado/malformado). Agora a condição é `menu.catalog ? ... :
    // flavors` — só a ausência genuína do campo autoriza a lista legada.
    expect(fonte).not.toContain("calzoneCatalogProduto");
  });
});

describe("/pedido/editar/[id] — REGRESSÃO (missão 2 sabores): a aba pizza usa a MESMA regra central de sabor do Cardápio Público", () => {
  test("pickFlavor delega para nextFlavorSelection (@/lib/pizzaSabores), sem cópia local da regra", () => {
    expect(fonte).toContain('import { nextFlavorSelection } from "@/lib/pizzaSabores";');
    expect(fonte).toContain("const next = nextFlavorSelection({ f1, f2 }, f, false);");
  });

  test("a cópia divergente antiga sumiu — no 3º toque ela apagava OS DOIS sabores e ficava só com o novo", () => {
    const bloco = fonte.slice(fonte.indexOf("function pickFlavor"), fonte.indexOf("function confirmarPizza"));
    expect(bloco).not.toContain("if (!f2) { setF2(f); return; }");
    expect(bloco).not.toContain("setF1(f);\n    setF2(null);");
  });

  test("a tela continua montando meio a meio a partir de f1/f2 (nome e detalhe com os dois sabores)", () => {
    expect(fonte).toContain("const mam = !!f2;");
    expect(fonte).toContain("const flavorText = mam ? `${f1} / ${f2}` : f1;");
  });
});

describe("/pedido/editar/[id] — prévia fictícia local (Lucas, 2027-01-01)", () => {
  test("só em desenvolvimento, com id e token fictícios (inclusive vindo do recebido)", () => {
    expect(fonte).toContain('process.env.NODE_ENV === "development"');
    expect(fonte).toContain('id === "exemplo-ficticio"');
    expect(fonte).toContain('id === "exemplo-ficticio-recebido"');
    expect(fonte).toContain('token === "exemplo-ficticio"');
  });

  test("mesmo pedido exemplo das telas de status, sem iniciar edição real", () => {
    const previa = fonte.slice(fonte.indexOf("if (ehPreviaFicticia(id, token))"), fonte.indexOf("let ativo = true;"));
    expect(previa).toContain("setNumero(9999)");
    expect(previa).toContain('name: "Pizza grande"');
    expect(previa).toContain('name: "Coca-Cola 2 litros"');
    expect(previa).not.toContain("fetch(");
  });

  test("salvar e descartar da prévia não chamam a API; voltar cai no recebido fictício", () => {
    expect(fonte).toContain("if (previaFicticia) {\n      setSalvo({ total: totalEstimado });");
    expect(fonte).toContain("if (previaFicticia) {\n      voltarParaAcompanhamento();");
    expect(fonte).toContain('router.push(`/rastrear/exemplo-ficticio-recebido?token=exemplo-ficticio${aposSalvar ? "&editado=1" : ""}`)');
  });
});


describe("/pedido/editar/[id] — remodelagem intuitiva em grupos (Lucas, 2027-01-01)", () => {
  test("grupos claros, um assunto por vez, na ordem do pedido", () => {
    for (const g of ["O que você pediu", "Como prefere receber?", "Pagamento", "Recado pra cozinha"]) expect(fonte).toContain(g);
    expect(fonte.indexOf("O que você pediu")).toBeLessThan(fonte.indexOf("Como prefere receber?"));
    expect(fonte.indexOf("Como prefere receber?")).toBeLessThan(fonte.indexOf('"Pagamento"'));
  });
  test("selecionado fino universal e um forte só: Salvar", () => {
    expect(fonte).toContain('border: `1px solid ${sel ? "var(--primary)"');
    expect(fonte).toContain("height: 56");
    expect(fonte).toContain('aria-pressed={tipoEntrega === t}');
  });
  test("quantidade primeiro e voltar circular 40px", () => {
    expect(fonte).toContain("{it.qty}× {it.name}");
    expect(fonte).toContain("width: 40, height: 40");
  });
});

describe("/pedido/editar/[id] — detalhe atrás da setinha, mesmo padrão do status (Lucas, 2027-01-01)", () => {
  test("informações adicionais escondidas por padrão, sem o detalhe aberto antigo", () => {
    expect(fonte).not.toContain("{it.detail &&");
    expect(fonte).toContain("const [detalhesAbertos, setDetalhesAbertos] = useState<ReadonlySet<number>>(new Set());");
    expect(fonte).toContain('className="editar-item-detalhe"');
    expect(fonte).toContain("grid-template-rows:0fr");
    expect(fonte).toContain('.editar-item-detalhe[data-aberto="true"]{grid-template-rows:1fr;opacity:1}');
  });
  test("setinha só com detalhe: nome único sem detalhe não ganha botão nem setinha", () => {
    expect(fonte).toContain("const linhasDetalhe = linhasDoDetalhe(it.detail);");
    expect(fonte).toContain("{linhasDetalhe.length > 0 ? (");
    expect(fonte).toContain('name: "Coca-Cola 2 litros", detail: ""');
    expect(fonte).toContain("aria-expanded={aberto}");
    expect(fonte).toContain("<ChevronDown size={18} strokeWidth={2.4} />");
  });
  test("abre para baixo, fecha encolhendo, setinha gira para cima, movimento reduzido respeitado", () => {
    expect(fonte).toContain('.editar-item-seta[data-aberto="true"]{transform:rotate(180deg)}');
    expect(fonte).toContain("transition:grid-template-rows .28s ease,opacity .22s ease");
    expect(fonte).toContain("@media (prefers-reduced-motion:reduce)");
    expect(fonte).toContain("minHeight: 48");
  });
  test("hierarquia e cores iguais às do status, sem preto absoluto", () => {
    expect(fonte).toContain("fontSize: 14, fontWeight: 700");
    expect(fonte).toContain("paddingInlineStart: 12, fontSize: 12.5, fontWeight: 400");
    expect(fonte).toContain("color-mix(in srgb, var(--foreground-muted) 75%, var(--brand-text))");
    expect(fonte).toContain("color-mix(in srgb, var(--foreground) 8%, transparent)");
  });
  test("setinha depois do valor, no canto direito; sem detalhe reserva o espaço para alinhar os valores (Lucas, 2027-01-01)", () => {
    const linha = fonte.slice(fonte.indexOf("Setinha depois do valor"), fonte.indexOf('id={`editar-item-detalhe-${i}`}'));
    // ordem na linha: nome, valor, setinha — nunca setinha antes do valor
    expect(linha.indexOf("{it.qty}× {it.name}")).toBeLessThan(linha.indexOf("{money(it.price * it.qty)}"));
    expect(linha.indexOf("{money(it.price * it.qty)}")).toBeLessThan(linha.indexOf('className="editar-item-seta"'));
    // item de nome único: mesmo valor na mesma coluna, espaço reservado
    // no lugar da setinha, sem setinha morta
    expect(linha).toContain('<span aria-hidden style={{ width: 30, height: 30, flexShrink: 0 }} />');
    expect(linha.match(/\{money\(it\.price \* it\.qty\)\}/g)).toHaveLength(2);
  });
  test("Remover e contador mantidos em cada produto, preço e Adicionar item intocados", () => {
    expect(fonte).toContain("onClick={() => removerItem(i)}");
    expect(fonte).toContain(">Remover</button>");
    expect(fonte).toContain("onClick={() => atualizarQty(i, -1)}");
    expect(fonte).toContain("onClick={() => atualizarQty(i, 1)}");
    expect(fonte).toContain("{money(it.price * it.qty)}");
    expect(fonte).toContain("+ Adicionar item");
  });
});

describe("/pedido/editar/[id] — cronômetro rolando e topo fixo (Lucas, 2027-01-01)", () => {
  test("tempo restante em m:ss descendo segundo a segundo, sem o texto estático de minutos", () => {
    expect(fonte).toContain('const cronometro = `${Math.floor(segundosRestantes / 60)}:${String(segundosRestantes % 60).padStart(2, "0")}`;');
    expect(fonte).toContain("Você tem <span");
    expect(fonte).toContain("{cronometro}</span> para editar");
    expect(fonte).not.toContain("minsRestantes");
    expect(fonte).not.toContain("min para editar");
  });
  test("contagem por timestamp (aba em segundo plano não atrasa) e intervalo limpo ao sair", () => {
    expect(fonte).toContain("const rest = new Date(editExpiresAt).getTime() - Date.now();");
    expect(fonte).toContain("const iv = setInterval(tick, 1000);");
    expect(fonte).toContain("return () => clearInterval(iv);");
    expect(fonte).not.toContain("segundosRestantes - 1");
  });
  test("número tabular com peso, sem pular largura nem competir com o título", () => {
    expect(fonte).toContain('fontVariantNumeric: "tabular-nums"');
    expect(fonte).toContain("fontSize: 13.5, fontWeight: 850");
    expect(fonte).toContain("fontSize: 22, fontWeight: 650");
  });
  test("cor conta o tempo: verde calmo, âmbar na metade, vermelho no último minuto com pulso suave, movimento reduzido respeitado", () => {
    expect(fonte).toContain("const ultimoMinuto = !expirado && tempoRestanteMs !== null && segundosRestantes <= 60;");
    expect(fonte).toContain('className={ultimoMinuto ? "editar-cronometro editar-cronometro-urgente" : "editar-cronometro"}');
    expect(fonte).toContain('data-fase={faseCronometro}');
    expect(fonte).toContain('<Clock aria-hidden size={14} strokeWidth={2.2}');
    expect(fonte).toContain('const faseCronometro = expirado || segundosRestantes <= 60 ? "vermelho" : segundosRestantes <= 150 ? "ambar" : "verde";');
    expect(fonte).toContain('"var(--success-text)"');
    expect(fonte).toContain('.editar-cronometro{--crono-ambar:#945600;');
    expect(fonte).toContain('transition:background-color .6s ease,color .6s ease,border-color .6s ease');
    expect(fonte).toContain('border: `1px solid ${bordaCronometro}`');
    expect(fonte).toContain('color: corCronometro, background: fundoCronometro');
    // o selo saiu do roxo de atenção antigo (os avisos de erro, fora
    // do selo, continuam roxos de propósito)
    const seloCronometro = fonte.slice(fonte.indexOf('data-fase={faseCronometro}'), fonte.indexOf('</header>'));
    expect(seloCronometro).not.toContain('var(--attention-');
    expect(seloCronometro).toContain('color: corCronometro');
    expect(seloCronometro).toContain('<Clock aria-hidden');
    expect(seloCronometro).toContain('{cronometro}');
    expect(fonte).toContain(':root[data-theme="dark"] .editar-cronometro{--crono-ambar:#f0a832}');
    expect(fonte).toContain('"var(--danger-text)"');
    expect(fonte).toContain("@keyframes editar-cronometro-pulso");
    expect(fonte).toContain(".editar-cronometro-urgente{animation:none}");
  });
  test("leitor de tela não ouve cada segundo; só marcos anunciados uma vez", () => {
    const selo = fonte.slice(fonte.indexOf('aria-live="off"'), fonte.indexOf("</header>"));
    expect(selo).toContain("<span aria-hidden>");
    expect(selo).toContain("Falta menos de um minuto para editar.");
    expect(selo).not.toContain('aria-live="polite"');
  });
  test("ao zerar, comportamento de sempre: selo avisa e Salvar trava (expirado), sem regra nova", () => {
    expect(fonte).toContain("const expirado = tempoRestanteMs !== null && tempoRestanteMs <= 0;");
    expect(fonte).toContain("!carregando && !expirado && !salvando");
    expect(fonte).toContain('expirado ? "O tempo para editar terminou."');
  });
  test("topo fixo sticky, mesmo padrão do cardápio: voltar, título e cronômetro sempre à vista", () => {
    const topo = fonte.slice(fonte.indexOf("<header"), fonte.indexOf("</header>"));
    expect(topo).toContain('position: "sticky", top: 0');
    expect(topo).toContain('background: "var(--background)"');
    expect(topo).toContain('aria-label="Voltar"');
    expect(topo).toContain("Editar pedido");
    expect(topo).toContain("{cronometro}");
    expect(topo).toContain("width: 40, height: 40");
  });
  test("conteúdo rola sem ficar escondido: respiro embaixo para a barra Salvar/Descartar", () => {
    expect(fonte).toContain('padding: "0 16px 132px"');
    expect(fonte).toContain('position: "fixed", bottom: 0');
    expect(fonte).toContain("height: 56");
  });
});

describe("/pedido/editar/[id] — pagamento no padrão aprovado, ícones e cores (Lucas, 2027-01-01)", () => {
  test("mesmo ícone desenhado do cardápio/bilhete, nunca ícone novo nem bolinha", () => {
    expect(fonte).toContain('import { IconeCartao, IconeDinheiro, IconePix } from "@/app/cardapio/PagamentoIcones";');
    expect(fonte).toContain("<IconePix size={22} />");
    expect(fonte).toContain("<IconeDinheiro size={22} />");
    expect(fonte).toContain("<IconeCartao size={22} />");
    // misto: os dois ícones desenhados, tamanhos do cardápio
    expect(fonte).toContain("<IconePix size={16} />");
    expect(fonte).toContain("<IconeDinheiro size={17} />");
  });
  test("cores padrão claro/escuro: Pix verde-água, dinheiro verde escuro, cartão âmbar", () => {
    expect(fonte).toContain(".editar-pagamento{--pag-pix:#079b8d;--pag-dinheiro:#1e7a3c;--pag-cartao:#cf7d00}");
    expect(fonte).toContain(':root[data-theme="dark"] .editar-pagamento{--pag-pix:#25c2b2;--pag-dinheiro:#4cc96f;--pag-cartao:#f0a832}');
    expect(fonte).toContain('cor: "var(--pag-pix)"');
    expect(fonte).toContain('cor: "var(--pag-dinheiro)"');
    expect(fonte).toContain('cor: "var(--pag-cartao)"');
    // misto metade/metade no fundo da caixinha
    expect(fonte).toContain("linear-gradient(90deg, color-mix(in srgb, var(--pag-pix)");
    expect(fonte).toContain("color-mix(in srgb, var(--pag-dinheiro)");
  });
  test("caixinha 38px, altura 64px igual nas quatro, nome 15px e linha curta do cardápio", () => {
    expect(fonte).toContain("width: 38, height: 38");
    expect(fonte).toContain("height: 64");
    expect(fonte).toContain("fontSize: 15, fontWeight: sel ? 750 : 600");
    expect(fonte).toContain('ajuda: "A loja confirma o Pix."');
    expect(fonte).toContain('ajuda: "Escolha se precisa de troco."');
    expect(fonte).toContain('ajuda: "Pague na maquininha."');
    expect(fonte).toContain('ajuda: "Parte no Pix, parte em dinheiro."');
    expect(fonte).toContain('data-pagamento={p.toLowerCase()}');
  });
  test("selecionado continua no contorno fino universal; cor só no ícone/fundo suave", () => {
    expect(fonte).toContain('border: `1px solid ${sel ? "var(--primary)" : "color-mix(in srgb, var(--foreground) 9%, transparent)"}`');
    expect(fonte).toContain("{selo(sel)}");
    expect(fonte).toContain("aria-pressed={sel}");
  });
  test("divisão do misto com ícone desenhado na cor padrão em cada campo", () => {
    expect(fonte).toContain("<IconePix size={18} />");
    expect(fonte).toContain("<IconeDinheiro size={18} />");
    expect(fonte).toContain("Valor no Pix");
    expect(fonte).toContain("Valor em dinheiro");
  });
  test("lógica intocada: escolher, misto, troco e salvar são os mesmos", () => {
    expect(fonte).toContain("onClick={() => setPagamento(p)}");
    expect(fonte).toContain('pagamento === "Misto"');
    expect(fonte).toContain("Precisa de troco?");
    expect(fonte).toContain("montarPagamentoComposto(mistoPix, mistoDinheiro, totalEstimado)");
  });
});

describe("/pedido/editar/[id] — Remover em pílula selo opaco (Lucas, 2027-01-01)", () => {
  test("pílula maior ocupando todo o espaço até o contador, mesma cor opaca em toda ela", () => {
    expect(fonte).toContain("flex: 1, minWidth: 0, height: 48, marginRight: 12");
    expect(fonte).toContain("borderRadius: 999");
    expect(fonte).toContain('background: "color-mix(in srgb, var(--danger) 14%, var(--surface))"');
    expect(fonte).not.toContain('background: "transparent", color: "var(--danger)", fontSize: 13');
  });
  test("contador ao lado intocado, mesma altura da pílula", () => {
    expect(fonte).toContain("onClick={() => atualizarQty(i, -1)}");
    expect(fonte).toContain("onClick={() => atualizarQty(i, 1)}");
    expect(fonte).toContain("const qtyBtn: React.CSSProperties = { width: 40, height: 40");
  });
});

describe("/pedido/editar/[id] — ícones de receber, mesmos do cardápio (Lucas, 2027-01-01)", () => {
  test("moto na entrega, loja no buscar, talheres no consumo no local", () => {
    expect(fonte).toContain('import { Bike, Check, ChevronDown, Clock, Store, TriangleAlert, UtensilsCrossed } from "lucide-react";');
    expect(fonte).toContain('<Bike size={22} aria-hidden="true" />');
    expect(fonte).toContain('<Store size={22} aria-hidden="true" />');
    expect(fonte).toContain('<UtensilsCrossed size={22} aria-hidden="true" />');
    expect(fonte).toContain('rotulo: "Entrega", ajuda: "Levamos até você"');
    expect(fonte).toContain('rotulo: "Buscar na loja", ajuda: "Sem taxa de entrega"');
    expect(fonte).toContain('rotulo: "Consumo no local", ajuda: "Comer aqui na pizzaria"');
  });
  test("mesma caixinha 38px e altura 64px do pagamento, selecionado fino universal", () => {
    const receber = fonte.slice(fonte.indexOf('"Como prefere receber?"'), fonte.indexOf('"Pagamento"'));
    expect(receber).toContain("width: 38, height: 38");
    expect(receber).toContain("height: 64");
    expect(receber).toContain('border: `1px solid ${sel ? "var(--primary)"');
    expect(receber).toContain("{selo(sel)}");
    expect(receber).toContain("data-receber={t}");
  });
  test("lógica intocada: escolher receber e endereço só na entrega são os mesmos", () => {
    expect(fonte).toContain("onClick={() => setTipoEntrega(t)}");
    expect(fonte).toContain("aria-pressed={tipoEntrega === t}");
    expect(fonte).toContain('{tipoEntrega === "delivery" && (');
    expect(fonte).toContain("Selecione o bairro");
  });
});

describe("/pedido/editar/[id] — Salvar vira check e abre Recebido (Lucas, 2027-01-01)", () => {
  test("sem card de salvo: a tela compacta e o botão vira só um check verde", () => {
    expect(fonte).not.toContain("editar-salvo-card");
    expect(fonte).not.toContain(">Ver meu pedido</button>");
    expect(fonte).not.toContain(">Novo total</span>");
    expect(fonte).toContain('data-salvo={salvo ? "true" : undefined}');
    expect(fonte).toContain('[data-salvo="true"] .editar-conteudo{transform:translateY(30px) scale(.86);opacity:0');
    expect(fonte).toContain('className="editar-salvar-btn"');
    expect(fonte).toContain('width: salvo ? 56 : "100%"');
    expect(fonte).toContain('borderRadius: salvo ? 999 : 16');
    expect(fonte).toContain('background: salvo ? "var(--success)" : "var(--primary)"');
    expect(fonte).toContain("<Check size={28} strokeWidth={3} />");
    expect(fonte).toContain('[data-salvo="true"] .editar-salvar-texto{opacity:0');
    expect(fonte).toContain('[data-salvo="true"] .editar-descartar{opacity:0');
    expect(fonte).toContain("@keyframes editar-check-pop");
    expect(fonte).toContain("prefers-reduced-motion:reduce");
  });
  test("check nasce no botão, desliza suave e elegante até o meio, lá cresce e some, e depois abre o bilhete Recebido sozinho, ainda editável lá", () => {
    expect(fonte).toContain("animation:editar-check-desliza 2.35s both");
    expect(fonte).toContain("@keyframes editar-check-desliza");
    // Deslize com desaceleração longa (elegante), sem pulo.
    expect(fonte).toContain("animation-timing-function:cubic-bezier(.22,1,.36,1)");
    expect(fonte).toContain('68%{transform:translate(max(-212px,calc(44px - 50vw)),calc(-50vh + 40px + env(safe-area-inset-bottom))) scale(1);opacity:1');
    // Chegou no meio: cresce e some.
    expect(fonte).toContain('scale(1.12);opacity:1');
    expect(fonte).toContain('scale(1.9);opacity:0');
    // Navegação entra no fim do sumiço, sem tela vazia.
    expect(fonte).toContain("setTimeout(() => voltarParaAcompanhamento(true), 2150)");
    // Movimento reduzido: check parado no meio, sem deslize nem sumiço.
    expect(fonte).toContain('[data-salvo="true"] .editar-salvar-btn{animation:none;transform:translate(max(-212px,calc(44px - 50vw))'); 
    expect(fonte).toContain('router.push(`/rastrear/exemplo-ficticio-recebido?token=exemplo-ficticio${aposSalvar ? "&editado=1" : ""}`)');
    expect(fonte).toContain("Alterações salvas. Abrindo seu pedido.");
  });
  test("cards irmãos no mesmo padrão: erro âmbar, tempo esgotado vermelho", () => {
    expect(fonte).toContain('fimCard("#b96a00")');
    expect(fonte).toContain("<TriangleAlert size={22} strokeWidth={2} />");
    expect(fonte).toContain('fimCard("var(--danger)")');
    expect(fonte).toContain('width: "min(440px, 100%)"');
  });
  test("lógica intocada: salvar real/prévia e voltar são os mesmos", () => {
    expect(fonte).toContain("setSalvo({ total: totalEstimado })");
    expect(fonte).toContain("setSalvo({ total: data.total })");
    expect(fonte).toContain("disabled={!podeSalvar || !!salvo}");
  });
  test("selo Editado: só o salvar marca; descartar/voltar/erro não marcam", () => {
    // marcador só nasce do check de salvo
    expect(fonte).toContain("voltarParaAcompanhamento(true)");
    expect(fonte).toContain('aposSalvar ? "&editado=1" : ""');
    // descartar da prévia volta sem marcador
    expect(fonte).toContain("if (previaFicticia) {\n      voltarParaAcompanhamento();");
    // botões de voltar/erro não passam o evento do clique como marcador
    expect(fonte).not.toContain("onClick={voltarParaAcompanhamento}");
    expect(fonte).toContain("onClick={() => voltarParaAcompanhamento()}");
    // pedido real: selo vem do servidor, nunca da URL
    expect(fonte).not.toContain("editado=1\`);\n    router.push(`/rastrear/${id}");
  });
});

describe("/pedido/editar/[id] — Preparando: só a opção de pagamento (Lucas, 2027-01-01)", () => {
  test("pagamento=1 esconde itens, receber, recado e resumo; só Pagamento aparece", () => {
    expect(fonte).toContain('setSoPagamento(sp.get("pagamento") === "1")');
    expect(fonte).toContain('{!soPagamento && grupo("O que você pediu"');
    expect(fonte).toContain('{!soPagamento && grupo("Como prefere receber?"');
    expect(fonte).toContain('{!soPagamento && grupo("Recado pra cozinha"');
    expect(fonte).toContain('{!soPagamento && (');
    // o grupo Pagamento continua sempre, sem condição
    expect(fonte).toContain('{grupo("Pagamento", "Escolha como vai pagar."');
    expect(fonte).not.toContain('{!soPagamento && grupo("Pagamento"');
    expect(fonte).toContain('soPagamento ? "Editar pagamento" : "Editar pedido"');
  });

  test("salvar do só-pagamento volta ao Preparando marcado; descartar/voltar sem marcador", () => {
    expect(fonte).toContain("if (soPagamento) {");
    // só o salvar marca: é o marcador dos 2s no Preparando e da
    // passagem sozinha ao Saiu; descartar/voltar não avançam
    expect(fonte).toContain('router.push(`/rastrear/exemplo-ficticio-preparando?token=exemplo-ficticio${aposSalvar ? "&pagamentoEditado=1" : ""}`)');
    // fluxo normal do Recebido continua igual, com marcador só do salvar
    expect(fonte).toContain('router.push(`/rastrear/exemplo-ficticio-recebido?token=exemplo-ficticio${aposSalvar ? "&editado=1" : ""}`)');
    // prévia do Preparando entra sem buscar/gravar pedido real
    expect(fonte).toContain('id === "exemplo-ficticio-preparando"');
  });
});
