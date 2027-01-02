import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// SEM VIDRO (Lucas, 2027-01-01): ele mandou retirar o vidro de TODOS
// os lugares e voltar ao jeito antigo, minimalista e clean. Esta
// trava impede o vidro de voltar numa próxima passada: nada de
// desfoque de fundo, superfície transparente ou brilho por cima.
const ler = (caminho: string) => readFileSync(join(process.cwd(), caminho), "utf8");
const arquivos = {
  universal: ler("src/app/vidroUniversal.css"),
  layout: ler("src/app/layout.tsx"),
  cardapio: ler("src/app/cardapio/page.tsx"),
  inicio: ler("src/app/cardapio/inicioAprovado.css"),
  saiu: ler("src/app/rastrear/[pedidoId]/acompanharAprovado.css"),
  rastrear: ler("src/app/rastrear/[pedidoId]/page.tsx"),
  mapaEntregador: ler("src/components/MapaNavegacaoEntregador.module.css"),
  rotaEntregador: ler("src/components/RotaPedidoEntregador.module.css"),
  navOperacao: ler("src/components/operacaoMobileNav.css"),
  robo: ler("src/components/RoboNovoModal.tsx"),
  montagem: ler("src/app/cardapio/montagemAprovada.css"),
  navegacao: ler("src/app/cardapio/navegacaoAprovada.css"),
  bilhetes: ler("src/app/cliente/pedidos/bilhetesAprovados.css"),
  casaEntrega: ler("src/app/cardapio/casaEntregaAprovada.css"),
  cozinhaEntregas: ler("src/app/entregador/CozinhaEntregas.module.css"),
  limpezaPainel: ler("src/components/limpezaOperacionalPainel.css"),
  salaoEstilo: ler("src/app/salao/estilo-piloto.css"),
  salaoCatalogo: ler("src/app/salao/catalogo-piloto.css"),
  devFrame: ler("src/app/dev/_painel/dev-frame.css"),
  pixPendente: ler("src/components/PixPendenteBar.tsx"),
};

describe("sem vidro, jeito antigo clean", () => {
  it("nenhum lugar usa desfoque de fundo", () => {
    for (const [nome, conteudo] of Object.entries(arquivos)) {
      expect(conteudo, nome).not.toContain("backdrop-filter");
      expect(conteudo, nome).not.toContain("backdropFilter");
    }
  });
  it("o vidro universal não entra mais no layout", () => {
    expect(arquivos.layout).not.toContain("vidroUniversal.css");
    expect(arquivos.universal).not.toContain("--vidro-opacidade");
  });
  it("topo do cardápio sólido, status colado dentro dele sem espaço", () => {
    expect(arquivos.cardapio).toContain(".header-min{padding:12px 20px;position:sticky;top:0;z-index:41;background:var(--surface)}");
    const inicioTopo = arquivos.cardapio.indexOf('className="header-min"');
    const statusNoTopo = arquivos.cardapio.indexOf('className="pilot-shop-status-row"', inicioTopo);
    expect(inicioTopo).toBeGreaterThan(-1);
    expect(statusNoTopo).toBeGreaterThan(inicioTopo);
    expect(statusNoTopo).toBeLessThan(
      arquivos.cardapio.indexOf("</header>", inicioTopo),
    );
    expect(arquivos.inicio).toContain(".header-min > .pilot-shop-status-row");
    expect(arquivos.inicio).not.toContain("top:59px");
  });
  it("card do Saiu sólido, fundo sempre cheio", () => {
    expect(arquivos.rastrear).toContain("background: 'var(--surface)'");
    expect(arquivos.saiu).not.toContain("color-mix(in srgb,var(--surface) 10%,transparent)");
    expect(arquivos.saiu).not.toContain("color-mix(in srgb,var(--surface) 95%,transparent)");
  });
});
