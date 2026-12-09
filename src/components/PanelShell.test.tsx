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
  test.each(["/pedidos", "/conversas", "/cardapio"])("mantém quatro atalhos na barra de %s", pathname => {
    pathnameRef.current = pathname;
    const html = renderToStaticMarkup(<PanelShell>{null}</PanelShell>);
    const barra = html.split('aria-label="Navegação do atendimento"')[1]?.split("</nav>")[0] ?? "";
    for (const label of ["Pedidos", "Conversas", "Novo pedido", "Cardápio"]) {
      expect(barra).toContain(`aria-label="${label}"`);
    }
    for (const href of ["/pedidos", "/conversas", "/pedidos?abrir=novo", "/cardapio"]) {
      expect(barra).toContain(`href="${href}"`);
    }
    expect(barra).not.toContain("Salão");
    expect(barra.match(/aria-current="page"/g)).toHaveLength(1);
    expect(barra.match(/class="ops-mobile-nav__label"/g)).toHaveLength(1);
  });

  test("modal de novo pedido mantém quatro atalhos e destaca seu botão", () => {
    const html = renderToStaticMarkup(<PanelShell acaoAberta="novo" onNovoPedido={vi.fn()}>{null}</PanelShell>);
    const barra = html.split('aria-label="Navegação do atendimento"')[1]?.split("</nav>")[0] ?? "";
    expect(barra).toMatch(/aria-label="Novo pedido" aria-haspopup="dialog" aria-expanded="true"/);
    expect(barra.match(/class="ops-mobile-nav__tab"/g)).toHaveLength(4);
    expect(barra.match(/class="ops-mobile-nav__label"/g)).toHaveLength(1);
  });
});

describe("PanelShell — atalho do Salão no Atendimento desktop", () => {
  test("abre o Salão em nova aba sem iniciar o cadastro de equipe", () => {
    const html = renderToStaticMarkup(<PanelShell showSalaoNav>{null}</PanelShell>);
    const sidebar = html.split('class="ps-sidebar"')[1]?.split("</nav>")[0] ?? "";
    const barra = html.split('aria-label="Navegação do atendimento"')[1]?.split("</nav>")[0] ?? "";
    expect(sidebar).toMatch(/<a href="\/salao" target="_blank" rel="noopener"/);
    expect(sidebar).not.toContain("Acesso do salão");
    expect(barra).not.toContain("Salão");
    expect(html).toMatch(/\.ps-sidebar \{ display: none; \}/);
    expect(html).toMatch(/@media \(min-width: 768px\)[\s\S]*?\.ps-sidebar \{\s*display: flex/);
  });

  test("não acrescenta o atalho a uma página que não o solicita", () => {
    expect(renderToStaticMarkup(<PanelShell>{null}</PanelShell>)).not.toContain('href="/salao"');
  });
});
