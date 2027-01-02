import { describe, test, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// Mesma abordagem de guarda estrutural usada em src/app/cliente/page.test.ts
// (sem jsdom/testing-library neste repo): confirma que /rastrear/[pedidoId]
// ganhou o menu inferior compartilhado com "Pedido" ativo, sem quebrar
// token/polling/status/Pix/mapa já existentes.
const fonte = readFileSync(fileURLToPath(new URL("./page.tsx", import.meta.url)), "utf-8");
const css = readFileSync(fileURLToPath(new URL("./acompanharAprovado.css", import.meta.url)), "utf-8");

describe("/rastrear/[pedidoId] — menu inferior fixo com Pedido ativo", () => {
  test("renderiza o menu inferior compartilhado, fora de qualquer condicional de carregamento", () => {
    expect(fonte).toContain("import ClientBottomNav from '@/components/ClientBottomNav'");
    expect(fonte).toMatch(/<ClientBottomNav active="pedido"/);
  });

  test("Início do menu abre /pedido (via href padrão do componente, sem override)", () => {
    // Não passamos inicioHref customizado: o padrão do componente compartilhado
    // já é "/pedido", conferido em ClientBottomNav.test.tsx.
    expect(fonte).not.toMatch(/<ClientBottomNav[^>]*inicioHref=/);
  });

  test("Sacola volta para /pedido restaurando o rascunho e sinalizando abrir a sacola", () => {
    expect(fonte).toContain("CF_OPEN_CART_KEY");
    expect(fonte).toMatch(/onSacolaClick=\{abrirSacola\}/);
    expect(fonte).toContain("window.location.href = '/pedido'");
  });

  test("não passa mais pedidoHref — aba Pedido é o link estático /cliente/pedidos do componente", () => {
    expect(fonte).not.toContain("pedidoHref");
  });

  test("clicar em 'Pedido' no menu abre a listagem /cliente/pedidos, nunca recarrega o próprio rastreamento", () => {
    // Sem pedidoHref/override: o link vem do padrão do componente compartilhado
    // (sempre /cliente/pedidos), conferido em ClientBottomNav.test.tsx.
    expect(fonte).not.toMatch(/href=\{`\/rastrear\/\$\{pedidoId\}`\}/);
  });

  test("navegação de 'continuar comprando' usa /pedido, nunca /cardapio", () => {
    expect(fonte).not.toMatch(/href="\/cardapio(?:[/?"])/);
  });

  test("retorno do cabeçalho é um chevron rotulado, apontando para /cliente/pedidos", () => {
    expect(fonte).toMatch(/href="\/cliente\/pedidos"[^>]*aria-label="Voltar aos bilhetes"/);
    expect(fonte).not.toContain("← Cardápio");
  });

  test("preserva token/polling/status/Pix/mapa: params, fetchStatus, fetchLocalizacao e intervalo continuam intactos", () => {
    expect(fonte).toContain("params.then(p => setPedidoId(p.pedidoId))");
    expect(fonte).toContain("fetchCliente(`/api/pedido-status?pedidoId=${id}`");
    expect(fonte).toContain("fetchCliente(`/api/localizacao?pedidoId=${id}`");
    expect(fonte).toContain("setInterval(talvezAtualizar, 10000)");
    expect(fonte).toContain("MapaEntregador");
  });

  test("usa o hook central usePixPendente e repassa para a barra + indicador do menu", () => {
    expect(fonte).toContain("import PixPendenteBar, { usePixPendente } from '@/components/PixPendenteBar'");
    expect(fonte).toContain("usePixPendente()");
    expect(fonte).toContain("<PixPendenteBar pendente={pixPendente} />");
    expect(fonte).toMatch(/<ClientBottomNav[\s\S]{0,220}pixPendente=\{!!pixPendente\}/);
  });

  test("preserva a edição de pedido trazida da main: token/edição por query string continuam intactos", () => {
    expect(fonte).toContain("setStatusToken(sp.get('token'))");
    expect(fonte).toContain("EdicaoStatus");
    expect(fonte).toContain("/editar/status?token=");
  });
});

describe("/rastrear/[pedidoId] — [bloqueio] WhatsApp dinâmico, sem número fictício", () => {
  test("[caso 14] número de telefone fixo não existe mais neste arquivo", () => {
    expect(fonte).not.toContain("PIZZARIA_NUMERO");
    expect(fonte).not.toContain("5586999999999");
  });

  test("[caso 12] reaproveita a mesma solução de /pedido/pagamento/[token] — mesmo endpoint, nenhuma segunda lógica de contato", () => {
    expect(fonte).toContain("/api/pedido-app/pagamento-pix?token=");
    expect(fonte).toMatch(/href=\{`https:\/\/wa\.me\/\$\{whatsappPizzaria\}`\}/);
  });

  test("[caso 13] botão de WhatsApp só renderiza quando há número configurado", () => {
    expect(fonte).toMatch(/\{whatsappPizzaria && \(/);
  });

  test("busca o contato só quando há statusToken — sem token (rastreio do motoboy), nunca tenta buscar", () => {
    expect(fonte).toMatch(/if \(!statusToken \|\| previaFicticia\) return/); // prévia fictícia também não busca
  });

  test("nenhuma cor hexadecimal nova (ex.: #fff) — só tokens do design system", () => {
    expect(fonte).not.toMatch(/#[0-9a-fA-F]{3,6}/);
    expect(fonte).not.toMatch(/#[0-9a-fA-F]{3,6}/);
  });
});

describe("/rastrear/[pedidoId] — polling pausado com aba oculta", () => {
  test("polling de status/localização só consulta com document.visibilityState visible", () => {
    expect(fonte).toContain("document.visibilityState !== 'visible' || consulta");
    expect(fonte).toContain("if (document.visibilityState === 'visible') void consultar()");
    expect(fonte).toContain("headers.set('X-Chefe-Rota', rota)");
  });

  test("polling de status/localização escuta visibilitychange e limpa o listener ao desmontar", () => {
    expect(fonte).toContain("intervalRef.current = setInterval(talvezAtualizar, 10000)");
    expect(fonte).toMatch(/document\.addEventListener\('visibilitychange', talvezAtualizar\)[\s\S]{0,230}if \(intervalRef\.current\) clearInterval/);
  });

  test("polling de edição (token) só consulta com aba visível e limpa o listener ao desmontar", () => {
    expect(fonte).toContain("if (document.visibilityState === 'visible') fetchEdicao()");
    expect(fonte).toContain("const iv = setInterval(talvezAtualizar, 10000)");
    expect(fonte).toMatch(/ativo = false; clearInterval\(iv\); document\.removeEventListener\('visibilitychange', talvezAtualizar\)/);
  });
});

describe("/rastrear/[pedidoId] — tela Ver pedido entregue", () => {
  test("entregue vira Ver pedido, com número, itens e total; a caminho segue Acompanhar", () => {
    expect(fonte).toContain("pedidoStatus?.pagamento?.ver_pedido || pedidoStatus?.status === 'entregue' ? 'Ver pedido'");
    expect(fonte).toContain("'Acompanhar pedido'");
    expect(fonte).toContain("`Pedido #${pedidoStatus.numero}`");
    expect(fonte).toContain("itensDoCard(pedidoStatus).map");
    expect(fonte).toContain("chefe-track-card-total");
    expect(fonte).toContain("R$ {pedidoStatus.total.toFixed(2)");
  });

  test("pagamento real: selo verde com peso só no pago; ao receber âmbar sem bold", () => {
    // Título vem da verdade do servidor (ver_pedido), não de chute da tela.
    expect(fonte).toContain('pagamento?: {');
    expect(fonte).toContain('pago_total: boolean');
    expect(fonte).toContain('ver_pedido: boolean');
    expect(fonte).toContain("{ texto: 'Pix pago', pago: true }");
    expect(fonte).toContain("{ texto: 'Dinheiro recebido', pago: true }");
    expect(fonte).toContain("{ texto: 'Cartão recebido', pago: true }");
    expect(fonte).toContain("{ texto: 'Dinheiro ao receber', pago: false }");
    expect(fonte).toContain("{ texto: 'Cartão ao receber', pago: false }");
    // Misto faltando o Pix: âmbar, sem confirmar.
    expect(fonte).toContain("'Só falta pagar a parte do Pix'");
    expect(fonte).toContain("{ color: 'var(--success)', fontWeight: 800 }");
    expect(fonte).toContain("fontWeight: 400");
    // Sem vidro no selo novo.
    expect(fonte).not.toContain('backdropFilter');
  });

  test("prévias fictícias dos 4 status só em desenvolvimento local, sem buscar pedido real", () => {
    expect(fonte).toContain("process.env.NODE_ENV !== 'development'");
    expect(fonte).toContain("'exemplo-ficticio-recebido': 'novo'");
    expect(fonte).toContain("'exemplo-ficticio-preparando': 'em_preparo'");
    expect(fonte).toContain("'exemplo-ficticio-saiu': 'saiu_entrega'");
    // Link antigo da prévia sem mapa abre o mapa: Saiu é saiu_entrega
    expect(fonte).toContain("'exemplo-ficticio-saiu-sem-motoboy': 'saiu_entrega'");
    expect(fonte).toContain("'exemplo-ficticio-saiu-sem-mapa': 'saiu_entrega'");
    expect(fonte).not.toContain('saiu_sem_mapa');
    expect(fonte).not.toContain('sem acompanhamento ao vivo');
    expect(fonte).toContain('Aguardando a localização da entrega.');
    expect(fonte).toContain('const telaMotoboy = isDelivery && emRota && !modoMapa.resumo'); 
    expect(fonte).toContain("'exemplo-ficticio': 'entregue'");
    expect(fonte).toContain("numero: 9999");
    // sem efeitos de pedido real na prévia: edição, WhatsApp e confirmar destino fora
    expect(fonte).toContain("!statusToken || previaFicticia");
    expect(fonte).toContain("!previaFicticia && pedidoId && isDelivery");
    // Repetir só no entregue também na prévia
    expect(fonte).toContain("statusPrevia === 'entregue'");
  });
});

describe("/rastrear/[pedidoId] — status grande, linha do tempo e repetir (Lucas, 2027-01-01)", () => {
  test("status grande no topo, com a mesma informação de sempre", () => {
    expect(fonte).toContain("chefe-track-status-label");
    expect(fonte).toContain("{info.label}");
    expect(fonte).toContain("{info.desc}");
  });

  test("linha do tempo só com estados reais, sem etapa aceito inventada", () => {
    expect(fonte).toContain("['Recebido', 'Preparando', 'Saiu', 'Entregue']");
    expect(fonte).toContain("['Recebido', 'Preparando', 'Pronto', 'Retirado']");
    expect(fonte).not.toContain("'Aceito'");
    // aguardando_entregador continua na etapa Preparando; cancelado sem linha do tempo
    expect(fonte).toContain("pedidoStatus.status === 'aguardando_entregador' ? 'em_preparo'");
    // Saiu abre o mapa: emRota é saiu_entrega, sem estado sem mapa
    expect(fonte).not.toContain('saiu_sem_mapa'); 
    expect(fonte).toContain("const emRota = pedidoStatus?.status === 'saiu_entrega'");
    expect(fonte).toContain("if (modoMapa.telaCheia && (!pedidoStatus || emRota))")
    expect(fonte).toContain("pedidoStatus.status !== 'cancelado'");
    expect(fonte).toContain('aria-label="Etapas do pedido"');
  });

  test("Repetir pedido só no entregue com itens estruturados, montando a sacola existente", () => {
    expect(fonte).toContain("pedidoStatus?.status === 'entregue' ? pedidoStatus.itensRepetir : undefined");
    expect(fonte).toContain("sessionStorage.setItem('cf_draft'");
    expect(fonte).toContain("screen: 'sc-cart'");
    expect(fonte).toContain("Repetir pedido");
    // sem gravar pedido: repetir só navega para /pedido, como abrirSacola
    expect(fonte).not.toMatch(/repetirPedido[\s\S]{0,600}fetch\(/);
  });

  test("Fazer novo pedido continua, leve nos 4 fluxos e forte só no cancelado", () => {
    expect(fonte).toContain("Fazer novo pedido");
    expect(fonte).toContain("const novoSecundario = !!pedidoStatus && pedidoStatus.status !== 'cancelado'");
    expect(fonte).toContain("data-secundario={novoSecundario || undefined}");
    expect(fonte).toMatch(/href="\/pedido" className="chefe-track-novo"/);
  });

  test("prévia fictícia tem pedido realista para provar o repetir sem gravar nada", () => {
    expect(fonte).toContain("name: 'Pizza grande'");
    expect(fonte).toContain("name: 'Coca-Cola 2 litros'");
  });
});

describe("/rastrear/[pedidoId] — card do pedido: quantidade, nome, detalhe escondido (Lucas, 2027-01-01)", () => {
  test("número do pedido no topo do card, quantidade primeiro e nome depois, total embaixo", () => {
    expect(fonte).toContain('className="chefe-track-card"');
    expect(fonte).toContain('className="chefe-track-card-topo"');
    // quantidade renderiza antes do nome na mesma linha do item
    expect(fonte).toMatch(/chefe-track-item-qtd[\s\S]{0,160}chefe-track-item-nome/);
    expect(fonte).toContain("{item.qty}×");
    expect(fonte).toContain("{item.name}");
    // total depois da lista de itens, com peso no CSS
    expect(fonte.indexOf("chefe-track-card-total")).toBeGreaterThan(fonte.indexOf("chefe-track-card-itens"));
    expect(css).toMatch(/chefe-track-card-total strong\{[^}]*font-weight:800/);
  });

  test("detalhe escondido abre/fecha ao tocar, com setinha visível que gira e aria-expanded", () => {
    expect(fonte).toContain("ChevronDown");
    expect(fonte).toContain("aria-expanded={aberto}");
    expect(fonte).toContain("aria-controls={`chefe-track-item-detalhe-${i}`}");
    expect(fonte).toContain("chefe-track-item-detalhe");
    // começa fechado e alterna ao tocar
    expect(fonte).toContain("useState<ReadonlySet<number>>(new Set())");
    expect(fonte).toContain("if (proximos.has(i)) proximos.delete(i)");
    // setinha gira ao abrir; detalhe cresce para baixo; movimento reduzido respeitado
    expect(css).toMatch(/chefe-track-item-seta\[data-aberto=true\]\{transform:rotate\(180deg\)\}/);
    expect(css).toMatch(/chefe-track-item-detalhe\{[^}]*grid-template-rows:0fr/);
    expect(css).toMatch(/chefe-track-item-detalhe\[data-aberto=true\]\{grid-template-rows:1fr/);
    expect(css).toContain("prefers-reduced-motion:reduce");
    // alvo de toque confortável
    expect(css).toMatch(/chefe-track-item-botao[^}]*min-height:48px/);
    // setinha sempre no canto direito da linha, mesmo padrão do Editar
    // (lá depois do valor; aqui fecha a linha no mesmo canto)
    expect(css).toMatch(/chefe-track-item-seta\{[^}]*margin-left:auto/);
    expect(fonte).toMatch(/chefe-track-item-nome[\s\S]{0,320}chefe-track-item-seta/);
  });

  test("setinha só com sabores/adicionais/opções: nome único sem detalhe não tem setinha morta nem botão", () => {
    expect(fonte).toContain("linhasDetalhe.length > 0");
    expect(fonte).toContain('className="chefe-track-item-linha"');
  });

  test("linha fina dividindo um produto do outro", () => {
    expect(css).toMatch(/chefe-track-card-item \+ \.chefe-track-card-item\{border-top:1px solid var\(--border\)\}/);
  });

  test("mesmo card em todos os status, inclusive cancelado; Repetir continua só no entregue", () => {
    // card depende só de ter pedido carregado, nunca do status
    expect(fonte).toMatch(/\{!carregando && pedidoStatus && \(!telaMotoboy \|\| resumoAberto\) && \(\s*<section id=\{telaMotoboy \? 'chefe-track-resumo-pedido' : undefined\} className="chefe-track-card"/);
    expect(fonte).toContain("pedidoStatus?.status === 'entregue' ? pedidoStatus.itensRepetir : undefined");
    // status grande e linha do tempo intocados
    expect(fonte).toContain("chefe-track-status-label");
    expect(fonte).toContain("['Recebido', 'Preparando', 'Saiu', 'Entregue']");
  });

  test("prévias dos 4 status mostram pedido fictício realista: sabores/ingredientes/borda/adicional escondidos e nome único sem setinha", () => {
    expect(fonte).toContain("Metade Calabresa: calabresa, mussarela, cebola e orégano");
    expect(fonte).toContain("Metade Frango com catupiry: frango desfiado, catupiry, mussarela e orégano");
    expect(fonte).toContain("Borda recheada de catupiry");
    expect(fonte).toContain("Adicional: bacon crocante");
    // itensCard da prévia fica fora do condicional do entregue: vale nos 4;
    // Coca-Cola é nome único, sem detail — logo sem setinha
    expect(fonte).toMatch(/itensCard: \[\{ qty: 1, name: 'Pizza grande', detail: detalheExemplo \}, \{ qty: 1, name: 'Coca-Cola 2 litros' \}\]/);
    expect(fonte).not.toContain("Pizza exemplo");
    expect(fonte).not.toContain("Refrigerante exemplo");
    expect(fonte).toContain("numero: 9999");
    expect(fonte).toContain("total: 105");
  });

  test("pedido antigo sem itensCard cai no texto, sem esconder nome por chute", () => {
    expect(fonte).toContain("if (pedido.itensCard?.length) return pedido.itensCard");
    expect(fonte).toContain("pedido.itens.map");
  });

  test("detalhe aberto: sabor/borda/adicional com peso sem competir com o nome, ingredientes leves embaixo", () => {
    // "Sabor: ingrediente, ingrediente" separa título de ingredientes;
    // "Adicional: bacon" (sem lista) fica inteiro, com peso
    expect(fonte).toContain("function linhasDoDetalhe");
    expect(fonte).toContain("resto.includes(',')");
    expect(fonte).toContain('className="chefe-track-item-detalhe-titulo"');
    expect(fonte).toContain('className="chefe-track-item-detalhe-ingredientes"');
    // título do detalhe menor que o nome do produto (15.5px): não compete
    expect(css).toMatch(/chefe-track-item-nome\{[^}]*font-size:15\.5px/);
    expect(css).toMatch(/chefe-track-item-detalhe-titulo\{[^}]*font-size:14px;[^}]*font-weight:700/);
    // ingredientes leves: menores, sem peso, apagados e recuados
    expect(css).toMatch(/chefe-track-item-detalhe-ingredientes\{[^}]*font-size:12\.5px;[^}]*font-weight:400;/);
    expect(css).toMatch(/chefe-track-item-detalhe-ingredientes\{[^}]*padding-inline-start:12px/);
  });

  test("cor dos ingredientes diferente da cor do nome do produto, sem vazar para outros textos (Lucas, 2027-01-01)", () => {
    // nome do produto (ex.: Pizza grande) e título do sabor usam a cor
    // principal; ingredientes usam tom quente de areia, apagado com um
    // pouco da cor de marca — nunca a mesma cor do nome
    expect(css).toMatch(/chefe-track-item-nome\{[^}]*color:var\(--foreground\)/);
    expect(css).toMatch(/chefe-track-item-detalhe-titulo\{[^}]*color:var\(--foreground\)/);
    expect(css).toMatch(/chefe-track-item-detalhe-ingredientes\{[^}]*color:color-mix\(in srgb,var\(--foreground-muted\) 75%,var\(--brand-text\)\)/);
    // --foreground-muted só é redeclarado no escopo dark fixo da tela
    // do motoboy/mapa cheio, nunca global (:root) — linha do tempo e
    // demais textos fora desse escopo ficam intocados
    expect(css).not.toMatch(/:root\{[^}]*--foreground-muted\s*:/);
    expect(css).toMatch(/\.chefe-track-motoboy,\.chefe-track-mapa-cheio\{[^}]*--foreground-muted:/);
    expect(css.match(/chefe-track-item-detalhe-ingredientes/g)).toHaveLength(1);
    // hierarquia de tamanho/peso continua a aprovada
    expect(css).toMatch(/chefe-track-item-nome\{[^}]*font-size:15\.5px/);
    expect(css).toMatch(/chefe-track-item-detalhe-titulo\{[^}]*font-size:14px;[^}]*font-weight:700/);
    expect(css).toMatch(/chefe-track-item-detalhe-ingredientes\{[^}]*font-size:12\.5px;[^}]*font-weight:400/);
  });

  test("sem preto absoluto no card", () => {
    expect(css).not.toMatch(/#000(?:000)?\b/);
    expect(css).not.toContain("black");
  });
});

describe("/rastrear/[pedidoId] — botões abaixo: um forte por tela (Lucas, 2027-01-01)", () => {
  test("recebido: Editar forte e Fazer novo leve, sem o mesmo peso", () => {
    expect(fonte).toContain("const podeEditar = !!statusToken && pedidoStatus?.status === 'novo'");
    expect(fonte).toContain('className="chefe-track-editar"');
    expect(css).toMatch(/chefe-track-editar\{[^}]*background:var\(--primary\);[^}]*font-weight:800/);
    // leve de verdade: fundo suave, texto apagado, menos peso
    expect(css).toMatch(/chefe-track-novo\[data-secundario=true\]\{[^}]*background:var\(--surface-secondary\);[^}]*color:var\(--foreground-secondary\);[^}]*font-weight:650/);
  });

  test("dinâmica dos 4 fluxos + cancelado, sem dois fortes brigando", () => {
    // Fazer novo leve em recebido/preparando/saiu/entregue; forte só no cancelado
    expect(fonte).toContain("pedidoStatus.status !== 'cancelado'");
    // WhatsApp leve quando já há outro forte (Editar, Repetir, mapa, cancelado)
    expect(fonte).toContain("const whatsappSecundario = podeEditar || podeEditarPagamento || mostrarRepetir || reabrirMapa || pedidoStatus?.status === 'cancelado'");
    expect(fonte).toContain('className="chefe-track-whatsapp"');
    expect(css).toMatch(/chefe-track-whatsapp\{[^}]*background:var\(--success\);[^}]*font-weight:800/);
    expect(css).toMatch(/chefe-track-whatsapp\[data-secundario=true\]\{[^}]*background:var\(--surface-secondary\)/);
    // Repetir e mapa continuam fortes; edição travada fica apagada
    expect(css).toMatch(/chefe-track-repetir\{[^}]*background:var\(--primary\)/);
    expect(css).toMatch(/chefe-track-reabrir\{[^}]*background:var\(--primary\)/);
    expect(fonte).toContain("data-bloqueado={edicao?.lockAtivo || undefined}");
    expect(css).toMatch(/chefe-track-editar\[data-bloqueado=true\]\{[^}]*background:var\(--surface-elevated\)/);
  });

  test("botões alinhados com status/card, alvo confortável e foco visível", () => {
    for (const classe of ["chefe-track-editar", "chefe-track-repetir", "chefe-track-novo", "chefe-track-whatsapp"]) {
      expect(css).toMatch(new RegExp(`${classe}\\{[^}]*width:min\\(100%,440px\\);[^}]*min-height:52px`));
      expect(css).toContain(`.${classe}:focus-visible`);
    }
    expect(css).toContain("prefers-reduced-motion:reduce");
  });
});

describe("/rastrear/[pedidoId] — selo Editado no Recebido (Lucas, 2027-01-01)", () => {
  test("selo só no Recebido e só com edição salva de verdade", () => {
    expect(fonte).toContain("const mostrarSeloEditado = pedidoStatus?.status === 'novo' && pedidoStatus.editado === true");
    expect(fonte).toContain('className="chefe-track-selo-editado"');
    expect(fonte).toContain("<Pencil size={13}");
    expect(fonte).toContain("Editado");
    // verdade do servidor no pedido real; na prévia, só o salvar marca
    expect(fonte).toContain("editado?: boolean");
    expect(fonte).toContain("get('editado') === '1'");
  });

  test("pílula pequena verde suave embaixo do status, sem competir com o label", () => {
    expect(css).toMatch(/chefe-track-selo-editado\{[^}]*display:inline-flex;[^}]*border-radius:999px;/);
    expect(css).toMatch(/chefe-track-selo-editado\{[^}]*background:var\(--success-surface\);color:var\(--success-text\);font-size:12\.5px;font-weight:750/);
    expect(css).toMatch(/chefe-track-selo-editado\{[^}]*margin-top:10px/);
    // label grande continua mandando; entrada macia e movimento reduzido
    expect(css).toMatch(/chefe-track-status-label\{font-size:clamp\(28px,8vw,34px\)/);
    expect(css).toContain("@keyframes chefe-track-selo-editado-entra");
    expect(css).toContain("@media (prefers-reduced-motion:reduce){.chefe-track .chefe-track-selo-editado{animation:none}}");
    expect(css).not.toMatch(/#000(?:000)?\b/);
  });
});

describe("/rastrear/[pedidoId] — Recebido fechado: 2s e Preparando, Editar só pagamento (Lucas, 2027-01-01)", () => {
  test("salvou a edição: Recebido editado fica 2 segundos e passa sozinho ao Preparando", () => {
    expect(fonte).toContain("const recebidoEditadoPrevia = previaFicticia === 'novo' && pedidoStatus?.editado === true");
    expect(fonte).toContain("router.push('/rastrear/exemplo-ficticio-preparando?token=exemplo-ficticio')");
    expect(fonte).toContain("}, 2000)");
    // pedido real nunca finge preparo: o avanço é só da prévia fictícia
    expect(fonte).toContain("previaFicticia === 'novo'");
  });

  test("Preparando: botão Editar pedido permanece forte, mas edita só o pagamento", () => {
    expect(fonte).toContain("const podeEditarPagamento = !!statusToken && (previaFicticia === 'em_preparo' || pedidoStatus?.status === 'em_preparo')");
    expect(fonte).toContain("{(podeEditar || podeEditarPagamento) && statusToken && (");
    expect(fonte).toContain("podeEditarPagamento ? '&pagamento=1' : ''");
    expect(fonte).toContain("Você ainda pode trocar a forma de pagamento.");
    // aviso antigo de já aceito não aparece junto do botão de pagamento
    expect(fonte).toContain("!podeEditarPagamento && pedidoStatus.status !== 'novo'");
    // um forte por tela continua: WhatsApp leve com Editar na tela
    expect(fonte).toContain("const whatsappSecundario = podeEditar || podeEditarPagamento || mostrarRepetir");
  });
});

describe("/rastrear/[pedidoId] — Preparando: editou o pagamento, 2s e Saiu, sem Editar (Lucas, 2027-01-01)", () => {
  test("salvou só o pagamento: Preparando fica 2 segundos e passa sozinho ao Saiu", () => {
    expect(fonte).toContain("const preparandoPagamentoEditadoPrevia = previaFicticia === 'em_preparo' && pedidoStatus?.pagamentoEditado === true");
    expect(fonte).toContain("router.push('/rastrear/exemplo-ficticio-saiu?token=exemplo-ficticio')");
    // marcador só da prévia, lido do salvar do só-pagamento
    expect(fonte).toContain("pagamentoEditado: new URLSearchParams(window.location.search).get('pagamentoEditado') === '1'");
    // pedido real nunca finge saída: o avanço é só da prévia fictícia
    expect(fonte).toContain("previaFicticia === 'em_preparo'");
  });

  test("Saiu para entrega não tem botão Editar", () => {
    // Editar inteiro só no Recebido; Editar só pagamento só no Preparando
    expect(fonte).toContain("const podeEditar = !!statusToken && pedidoStatus?.status === 'novo'");
    expect(fonte).toContain("const podeEditarPagamento = !!statusToken && (previaFicticia === 'em_preparo' || pedidoStatus?.status === 'em_preparo')");
    expect(fonte).not.toContain("previaFicticia === 'saiu_entrega' &&");
    expect(fonte).not.toContain("status === 'saiu_entrega' && statusToken");
  });
});

describe("/rastrear/[pedidoId] — Saiu vira a tela do motoboy, mapa principal (Lucas, 2027-01-01)", () => {
  test("só delivery em rota vira tela do motoboy; resumo e tela cheia ficam como estavam", () => {
    expect(fonte).toContain("const telaMotoboy = isDelivery && emRota && !modoMapa.resumo");
    expect(fonte).toContain("chefe-track-motoboy");
    expect(fonte).toContain('aria-label="Mapa do motoboy"');
    // retirada/consumo no local não é motoboy: isDelivery barra
    expect(fonte).toContain("const isDelivery = pedidoStatus?.tipoEntrega === 'delivery'");
    // resumo (mapa=0) continua com o botão para voltar ao mapa
    expect(fonte).toContain("const reabrirMapa = modoMapa.resumo && mostrarMapa");
    expect(fonte).toContain("Acompanhar em tempo real");
    // mapa=1 continua a tela cheia limpa de antes
    expect(fonte).toContain('className="chefe-track-mapa-cheio"');
  });

  test("mapa atrás de tudo, topo flutua e embaixo é só um card flutuante", () => {
    expect(css).toContain(".chefe-track .chefe-track-motoboy-mapa{position:absolute;inset:0;z-index:0;overflow:hidden");
    expect(css).toContain(".chefe-track .chefe-track-motoboy-mapa .leaflet-container{height:100%!important}");
    expect(css).toContain(".chefe-track-motoboy .chefe-track-head{position:absolute;z-index:900");
    // card flutuante só: respiro das bordas, teto de altura e rolagem
    // por dentro — nunca a folha colada estourando a tela
    expect(css).toContain(".chefe-track .chefe-track-motoboy-folha{width:min(calc(100% - 24px),472px);margin-inline:auto");
    expect(css).toContain("max-height:min(58dvh,calc(100dvh - env(safe-area-inset-top) - 196px));overflow-y:auto");
    expect(fonte).toContain("borderRadius: telaMotoboy ? 22 : 0");
    expect(fonte).not.toContain("marginTop: telaMotoboy ? '-24px'");
    // acima do menu flutuante de três opções; com Pix pendente, acima
    // da barra dele também
    expect(fonte).toContain("pixPendente ? 174 : 104");
    expect(css).toContain(".chefe-track .chefe-track-motoboy-folha[data-pix-pendente=true]");
    // status um passo menor: quem manda nesta tela é o mapa
    expect(css).toContain(".chefe-track-motoboy .chefe-track-status-label{font-size:24px}");
    // distância vira pílula sobre o mapa e a atribuição fica visível,
    // nada escondido atrás do card/menu
    expect(css).toContain(".chefe-track .chefe-track-motoboy-mapa>p[role=status]{position:absolute;z-index:800");
    expect(css).toContain(".chefe-track .chefe-track-motoboy-mapa .leaflet-bottom{bottom:auto;top:calc(env(safe-area-inset-top) + 132px)}");
    // SEM VIDRO (Lucas, 2027-01-01): ele mandou retirar o vidro de
    // todos os lugares e voltar ao jeito antigo, minimalista clean.
    // Card do Saiu, topo, distância e mapa cheio sólidos, sem
    // desfoque, sem transparência e sem brilho por cima.
    expect(css).not.toContain("backdrop-filter");
    expect(css).not.toContain("color-mix(in srgb,var(--surface) 10%,transparent)");
    expect(css).not.toContain("radial-gradient(120% 90% at 18% -10%");
    expect(css).not.toContain("linear-gradient(115deg,rgba(255,255,255,.10)");
    expect(fonte).toContain("background: 'var(--surface)'");
    expect(fonte).not.toContain("telaMotoboy ? undefined : 'var(--surface)'");
    expect(css).not.toMatch(/#000(?:000)?\b/);
  });

  test("card pequeno: fechado só o essencial numa faixa; tocar abre os detalhes", () => {
    // a faixa essencial é o botão que abre/fecha, com setinha e total
    expect(fonte).toContain('className="chefe-track-motoboy-cabecalho"');
    expect(fonte).toContain("aria-expanded={resumoAberto}");
    expect(fonte).toContain('aria-controls="chefe-track-resumo-pedido"');
    expect(fonte).toContain("const [resumoAberto, setResumoAberto] = useState(false)");
    expect(fonte).toContain('data-aberto={telaMotoboy ? resumoAberto : undefined}');
    // essencial fechado: itens numa linha (o que está vindo) + total
    expect(fonte).toContain("itensDoCard(pedidoStatus).map(item => `${item.qty}× ${item.name}`).join(' · ')");
    expect(fonte).toContain('className="chefe-track-motoboy-total"');
    expect(css).toContain("white-space:nowrap;overflow:hidden;text-overflow:ellipsis");
    // linha do tempo, card do pedido e ações só abertos no Saiu;
    // nos outros status continuam abertos como sempre
    expect(fonte).toContain("{mostrarTimeline && (!telaMotoboy || resumoAberto) && (");
    expect(fonte).toContain("(!telaMotoboy || resumoAberto) && (");
    expect(fonte).toContain("{(!telaMotoboy || resumoAberto) && (<>");
    // sem caixa dentro de caixa: saiu o botão "Pedido resumido"
    expect(fonte).not.toContain("Pedido resumido");
    expect(fonte).not.toContain("chefe-track-resumo-botao");
    expect(css).not.toContain("chefe-track-resumo-botao");
    // fechado é faixa baixa: sem respiro sobrando, status menor
    expect(css).toContain(".chefe-track .chefe-track-motoboy-folha[data-aberto=false] .chefe-track-status{margin-bottom:0}");
    expect(css).toContain(".chefe-track .chefe-track-motoboy-folha[data-aberto=false] .chefe-track-status-label{font-size:20px}");
    expect(fonte).toContain("resumoAberto ? '16px 16px 14px' : '12px 14px'");
  });

  test("sem motoboy a mesma tela mostra a rota até a casa, sem inventar GPS", () => {
    expect(fonte).toContain("rotaSemMotoboy");
    expect(fonte).toContain("animarRastreio={!localizacao.rotaSemMotoboy}");
    expect(fonte).toContain("Aguardando a localização da entrega.");
    expect(fonte).toContain("Assim que o sinal chegar, a rota até sua casa aparece aqui no mapa.");
    expect(fonte).toContain("{mostrarMapa && localizacao ? (");
    // GPS real continua vindo da API, com polling e descarte do ponto velho
    expect(fonte).toContain("fetchCliente(`/api/localizacao?pedidoId=${id}`");
    expect(fonte).toContain("descartarGps = setTimeout(limparGps, 120_000 - idade)");
  });

  test("sem motoboy selecionado: aviso intuitivo, culpa da atendente, sem prometer sinal", () => {
    // Começa pela atendente: o cliente entende num olhar que foi ela
    // que não selecionou — não é falha do sistema. Depois a
    // consequência em palavra de rua. Embaixo do "A caminho": faixa
    // fechada (tomando o lugar dos itens), aberta, resumo e tela cheia
    expect(fonte).toContain("'A atendente não selecionou um motoboy. Por isso, não dá para acompanhar ele andando no mapa.'");
    expect(fonte).toContain("{!avisoGps && !avisoSemMotoboy && telaMotoboy && !resumoAberto");
    expect(fonte).not.toContain("Sem rastreamento ao vivo");
    expect(fonte).toContain("const avisoSemMotoboy = isDelivery && emRota && pedidoStatus?.semMotoboyEscolhido === true");
    expect(fonte).toContain('className="chefe-track-status-desc chefe-track-sem-rastreamento"');
    expect(fonte).toContain("{avisoGps ?? avisoSemMotoboy ?? info.label}");
    // resumo não promete tempo real sem motoboy: mesmo nome do bilhete
    expect(fonte).toContain("{avisoSemMotoboy ? 'Acompanhar no mapa' : 'Acompanhar em tempo real'}");
    // motivo vem do status, não do mapa: rota sem ponto também avisa,
    // e a espera não promete sinal de GPS que nunca vem
    expect(fonte).toContain("'Aguardando a rota até sua casa.'");
    expect(fonte).toContain("'Assim que ela estiver pronta, aparece aqui no mapa.'");
    // com motoboy escolhido o campo não vem do servidor: sem aviso,
    // e a descrição comum volta ("Seu pedido está na rua!")
    expect(fonte).toContain("!avisoSemMotoboy && info.desc");
    expect(fonte).not.toContain("sem acompanhamento ao vivo");
    // prévia sem motoboy traz o campo; a com motinha, não
    expect(fonte).toContain("{ semMotoboyEscolhido: true }");
    // aviso em linha inteira, sem roxo: amarelo com peso de
    // informativo negativo (barra lateral, fundo e borda amarelos,
    // culpa em amarelo legível) e consequência leve (apertado entre
    // a motinha e o total ficou estranho)
    expect(fonte).toContain("<strong>A atendente não selecionou um motoboy.</strong>");
    expect(css).toContain("background:color-mix(in srgb,var(--primary) 16%,transparent)");
    expect(css).toContain("box-shadow:inset 4px 0 0 var(--primary)");
    expect(css).toContain(".chefe-track .chefe-track-sem-rastreamento strong{color:var(--brand-text);font-weight:800}");
    // mapa cheio com o mesmo amarelo negativo, nunca azul de tudo certo
    expect(fonte).toContain("data-sem-motoboy={!avisoGps && avisoSemMotoboy ? true : undefined}");
    expect(css).toContain(".chefe-track-mapa-info p[data-sem-motoboy=true]{display:flex;align-items:center;gap:6px;color:var(--brand-text);font-weight:750}");
    // ícone informativo ⓘ no card (Lucas, 2027-01-01): círculo
    // amarelo cheio, sem triângulo de alarme; mapa cheio com o
    // mesmo ícone, só sem motoboy (aviso de GPS não ganha)
    expect(fonte).toContain("ChevronDown, ChevronLeft, Info, Pencil, RotateCcw");
    expect(fonte).toContain('className="chefe-track-sem-rastreamento-icone"');
    expect(fonte).toContain("<Info size={20} strokeWidth={2.6} />");
    expect(fonte).toContain("{!avisoGps && avisoSemMotoboy && <Info size={15} strokeWidth={2.6}");
    expect(fonte).not.toContain("TriangleAlert");
    expect(css).toContain(".chefe-track .chefe-track-sem-rastreamento-icone{flex:none;display:grid;place-items:center;");
    expect(css).toContain("background:var(--primary);color:var(--primary-foreground)}");
    // centralizado no padrão Pix/cartão/dinheiro e regra universal
    // dos ícones nos cards: caixinha 40px raio 12, ícone no centro,
    // caixinha centralizada na altura do texto
    expect(css).toContain("display:flex;align-items:center;gap:12px;");
    expect(css).toContain("width:40px;height:40px;border-radius:12px;");
    expect(css).toContain("REGRA UNIVERSAL — ícone dentro de card");
    expect(css).toContain(".chefe-track .chefe-track-motoboy-cabecalho .chefe-track-sem-rastreamento{grid-row:2;grid-column:1/-1");
    expect(css).not.toContain("var(--attention-surface)");
    // ruas do mapa noite de verdade, só a camada das ruas com filtro
    expect(css).toContain(".chefe-track-motoboy .leaflet-tile-pane,.chefe-track-mapa-cheio .leaflet-tile-pane{");
    expect(css).toContain("filter:invert(.92) hue-rotate(185deg)");
    // dark noite fixo na tela do motoboy e no mapa cheio, sem light:
    // tokens escuros redeclarados só aqui, outros status intocados
    expect(css).toContain(".chefe-track-motoboy,.chefe-track-mapa-cheio{color-scheme:dark;");
    expect(css).toContain("--surface:#2e2925");
    expect(css).toContain(".chefe-track-motoboy .leaflet-bar a");
    expect(css).toContain(".chefe-track-motoboy .leaflet-control-attribution");
    // setinha e abertura suaves: giro macio, card respirando junto e
    // conteúdo entrando deslizando; movimento reduzido desliga
    expect(css).toContain("transition:transform .38s cubic-bezier(.22,1,.36,1)");
    expect(css).toContain("@keyframes chefe-track-abre-suave");
    expect(css).toContain(".chefe-track .chefe-track-motoboy-folha[data-aberto=true] .chefe-track-card");
    expect(css).toContain("animation:chefe-track-abre-suave .38s cubic-bezier(.22,1,.36,1) both");
  });

  test("prévia fictícia do Saiu tem motinha e destino de exemplo, só em desenvolvimento", () => {
    expect(fonte).toContain("setLocalizacao(statusPrevia === 'saiu_entrega'");
    expect(fonte).toContain("destino: { lat: -4.2025, lng: -44.4435 }");
    expect(fonte).toContain("semMotoboyPrevia ? { rotaSemMotoboy: true as const } : {}");
    // a prévia inteira continua atrás do guarda de desenvolvimento
    expect(fonte).toContain("if (process.env.NODE_ENV !== 'development' || !pedidoId) return undefined");
    // outros status da prévia limpam a localização: nada de mapa vazando
    expect(fonte).toContain(": null)");
  });

  test("Saiu sem Editar e sem aviso redundante de já aceito; card e linha do tempo iguais", () => {
    expect(fonte).toContain("pedidoStatus.status !== 'saiu_entrega' && (");
    expect(fonte).toContain("const podeEditar = !!statusToken && pedidoStatus?.status === 'novo'");
    expect(fonte).toContain("const podeEditarPagamento = !!statusToken && (previaFicticia === 'em_preparo' || pedidoStatus?.status === 'em_preparo')");
    // padrão dos 4 fluxos intocado: status, linha do tempo e card com setinha
    expect(fonte).toContain('className="chefe-track-status"');
    expect(fonte).toContain('className="chefe-track-timeline"');
    expect(fonte).toContain('className="chefe-track-card"');
    expect(fonte).toContain("Fazer novo pedido");
  });
});
