import { describe, test, expect, vi, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

const { pushMock, pathnameRef } = vi.hoisted(() => ({
  pushMock: vi.fn(),
  pathnameRef: { current: "/pedidos" },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock }),
  usePathname: () => pathnameRef.current,
}));

import PanelShell from "./PanelShell";

// Sem jsdom neste repo: renderToStaticMarkup + checagem do HTML gerado (ver
// ClientBottomNav.test.tsx). Cobre o requisito da Etapa "Acesso do salão":
// o item só existe na árvore quando a página o habilita via showGestaoNav
// (mesmo portão já usado por Dashboard/Configurações/Financeiro/Relatórios),
// nunca para páginas operacionais comuns (/pedidos, /cardapio, /conversas).

beforeEach(() => {
  pushMock.mockClear();
  pathnameRef.current = "/pedidos";
});

describe("PanelShell — navegação de gestão", () => {
  test("Radar de Vendas aparece para o dono e não nas páginas operacionais", () => {
    expect(renderToStaticMarkup(<PanelShell>{null}</PanelShell>)).not.toContain("Radar de Vendas");
    expect(renderToStaticMarkup(<PanelShell showGestaoNav>{null}</PanelShell>)).toContain("Radar de Vendas");
  });

  test("Radar fica ativo sem marcar Dashboard ao mesmo tempo", () => {
    pathnameRef.current = "/admin/radar-vendas";
    const html = renderToStaticMarkup(<PanelShell showGestaoNav>{null}</PanelShell>);
    const radar = html.slice(html.indexOf("Radar de Vendas") - 500, html.indexOf("Radar de Vendas"));
    const dashboard = html.slice(html.indexOf("Dashboard") - 500, html.indexOf("Dashboard"));
    expect(radar).toContain("ps-active");
    expect(dashboard).not.toContain("ps-active");
  });
});

describe("PanelShell — item 'Acesso do salão' na sidebar", () => {
  test("não aparece quando showGestaoNav está desligado (páginas operacionais)", () => {
    const html = renderToStaticMarkup(<PanelShell>{null}</PanelShell>);
    expect(html).not.toContain("Acesso do salão");
    expect(html).not.toContain("Equipe");
  });

  test("aparece junto do grupo Gestão quando showGestaoNav está ligado", () => {
    const html = renderToStaticMarkup(<PanelShell showGestaoNav>{null}</PanelShell>);
    expect(html).toContain("Acesso do salão");
    expect(html).toContain("Equipe");
  });

  test("fica marcado como ativo quando a rota atual é /admin/salao", () => {
    pathnameRef.current = "/admin/salao";
    const html = renderToStaticMarkup(<PanelShell showGestaoNav>{null}</PanelShell>);
    const trecho = html.slice(html.indexOf("Acesso do salão") - 400, html.indexOf("Acesso do salão"));
    expect(trecho).toContain("ps-active");
  });

  test("aparece com showEquipeNav mesmo sem showGestaoNav (uso em /pedidos)", () => {
    const html = renderToStaticMarkup(<PanelShell showEquipeNav>{null}</PanelShell>);
    expect(html).toContain("Acesso do salão");
    expect(html).toContain("Equipe");
  });

  test("showEquipeNav não traz Dashboard/Configurações/Financeiro/Relatórios/Jornada do Chef — sem duplicar o painel administrativo em /pedidos", () => {
    const html = renderToStaticMarkup(<PanelShell showEquipeNav>{null}</PanelShell>);
    expect(html).not.toContain("Dashboard");
    expect(html).not.toContain("Configurações");
    expect(html).not.toContain("Financeiro");
    expect(html).not.toContain("Relatórios");
    expect(html).not.toContain("Jornada do Chef");
  });

  test("o item continua existindo uma única vez mesmo com showGestaoNav e showEquipeNav juntos", () => {
    const html = renderToStaticMarkup(<PanelShell showGestaoNav showEquipeNav>{null}</PanelShell>);
    const ocorrencias = html.split("Acesso do salão").length - 1;
    expect(ocorrencias).toBe(1);
  });
});

describe("PanelShell — barra operacional aprovada", () => {
  test.each(["/pedidos", "/conversas", "/cardapio"])("mantém cinco atalhos na barra de %s", pathname => {
    pathnameRef.current = pathname;
    const html = renderToStaticMarkup(<PanelShell>{null}</PanelShell>);
    const barra = html.split('aria-label="Navegação do atendimento"')[1]?.split("</nav>")[0] ?? "";
    for (const label of ["Pedidos", "Conversas", "Novo pedido", "Cardápio", "Salão"]) {
      expect(barra).toContain(`aria-label="${label}"`);
    }
    for (const href of ["/pedidos", "/conversas", "/pedidos?abrir=novo", "/cardapio", "/pedidos?abrir=salao"]) {
      expect(barra).toContain(`href="${href}"`);
    }
    expect(barra.match(/aria-current="page"/g)).toHaveLength(1);
    expect(barra.match(/class="ops-mobile-nav__label"/g)).toHaveLength(1);
  });

  test("modal do Salão deixa os cinco atalhos renderizados e destaca só seu botão", () => {
    const html = renderToStaticMarkup(<PanelShell acaoAberta="salao" onNovoPedido={vi.fn()} onAcessoSalao={vi.fn()}>{null}</PanelShell>);
    const barra = html.split('aria-label="Navegação do atendimento"')[1]?.split("</nav>")[0] ?? "";
    expect(barra).toMatch(/aria-label="Salão" aria-haspopup="dialog" aria-expanded="true"/);
    expect(barra.match(/class="ops-mobile-nav__tab"/g)).toHaveLength(5);
    expect(barra.match(/class="ops-mobile-nav__label"/g)).toHaveLength(1);
  });
});
