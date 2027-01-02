import { describe, test, expect, vi, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";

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
    pathnameRef.current = "/admin";
    expect(renderToStaticMarkup(<PanelShell showGestaoNav>{null}</PanelShell>)).toContain("Radar de Vendas");
  });

  test("atendente fora do Admin não vê atalho de Gestão nem de Equipe", () => {
    pathnameRef.current = "/configuracoes";
    const html = renderToStaticMarkup(<PanelShell showGestaoNav showEquipeNav>{null}</PanelShell>);
    expect(html).not.toContain("Radar de Vendas");
    expect(html).not.toContain("Acesso do salão");
    expect(html).not.toContain("Funcionários");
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
    pathnameRef.current = "/admin";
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

  test("showEquipeNav sozinho não mostra Acesso do salão para a atendente em /pedidos", () => {
    const html = renderToStaticMarkup(<PanelShell showEquipeNav>{null}</PanelShell>);
    expect(html).not.toContain("Acesso do salão");
    expect(html).not.toContain("Equipe");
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
    pathnameRef.current = "/admin";
    const html = renderToStaticMarkup(<PanelShell showGestaoNav showEquipeNav>{null}</PanelShell>);
    const ocorrencias = html.split("Acesso do salão").length - 1;
    expect(ocorrencias).toBe(1);
  });
});

describe("PanelShell — menu principal mobile (Pedidos · Conversas · Cardápio · Mais)", () => {
  test.each(["/pedidos", "/conversas", "/cardapio", "/configuracoes"])("quatro itens no menu de %s, sem vidro", pathname => {
    pathnameRef.current = pathname;
    const html = renderToStaticMarkup(<PanelShell>{null}</PanelShell>);
    const barra = html.split('aria-label="Navegação do atendimento"')[1]?.split("</nav>")[0] ?? "";
    for (const label of ["Pedidos", "Conversas", "Cardápio", "Mais"]) {
      expect(barra).toContain(`aria-label="${label}"`);
      expect(barra).toContain(`>${label}</span>`);
    }
    for (const href of ["/pedidos", "/conversas", "/cardapio"]) {
      expect(barra).toContain(`href="${href}"`);
    }
    expect(barra).toMatch(/aria-label="Mais" aria-haspopup="dialog" aria-expanded="false"/);
    expect(barra).not.toContain("Novo pedido");
    expect(barra).not.toContain("Salão");
    expect(barra.match(/class="ops-mobile-nav__tab"/g)).toHaveLength(4);
    expect(barra.match(/aria-current="page"/g)).toHaveLength(1);
    expect(html).not.toContain("backdrop-filter");
    expect(html).not.toContain("ps-bottom-nav");
  });

  test("Configurações fica dentro do Mais (folha), Novo pedido também, sem sumir função", async () => {
    const { readFileSync } = await import("node:fs");
    const fonte = readFileSync(new URL("./PanelShell.tsx", import.meta.url), "utf8");
    const folha = fonte.split('aria-label="Menu Mais"')[1] ?? "";
    expect(folha).toContain("Configurações");
    expect(folha).toContain('router.push(rotaConfiguracoes())');
    expect(folha).toContain("Novo pedido");
    expect(folha).toContain("onNovoPedido()");
    expect(folha).toContain("Loja e vagas");
    // Prévia fictícia: só Configurações entra; o resto não cai no login real.
    expect(fonte).toContain("!previaFicticia && onNovoPedido");
    expect(fonte).not.toContain("onPreviaBloqueada");
  });

  test("modal de novo pedido destaca o Mais e mantém quatro itens", () => {
    const html = renderToStaticMarkup(<PanelShell acaoAberta="novo" onNovoPedido={vi.fn()}>{null}</PanelShell>);
    const barra = html.split('aria-label="Navegação do atendimento"')[1]?.split("</nav>")[0] ?? "";
    expect(barra).toMatch(/aria-label="Mais" aria-haspopup="dialog" aria-expanded="true"/);
    expect(barra.match(/class="ops-mobile-nav__tab"/g)).toHaveLength(4);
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

describe("PanelShell — menu do Admin (Painel · Funcionários · Financeiro · Mais)", () => {
  test("em /admin mostra o menu do dono apontando para telas reais, sem menu da atendente", () => {
    pathnameRef.current = "/admin";
    const html = renderToStaticMarkup(<PanelShell showGestaoNav menuAdmin adminAba="painel">{null}</PanelShell>);
    const barra = html.split('aria-label="Navegação do admin"')[1]?.split("</nav>")[0] ?? "";
    for (const label of ["Painel", "Funcionários", "Financeiro", "Mais"]) {
      expect(barra).toContain(`aria-label="${label}"`);
    }
    for (const href of ["/admin", "/admin?aba=funcionarios", "/admin?aba=financeiro"]) {
      expect(barra).toContain(`href="${href}"`);
    }
    expect(barra.match(/class="ops-mobile-nav__tab"/g)).toHaveLength(4);
    expect(html).not.toContain('aria-label="Navegação do atendimento"');
    expect(html).not.toContain("Fidelidade");
  });

  test("menuAdmin fora de /admin também mostra o menu do dono", () => {
    pathnameRef.current = "/configuracoes";
    const html = renderToStaticMarkup(<PanelShell showGestaoNav menuAdmin adminAba="mais">{null}</PanelShell>);
    expect(html).toContain('aria-label="Navegação do admin"');
    expect(html).not.toContain('aria-label="Navegação do atendimento"');
  });

  test("sem dado fictício ao dono e SinalWhatsapp da main preservado", () => {
    const fonte = readFileSync(new URL("./PanelShell.tsx", import.meta.url), "utf8");
    expect(fonte).not.toContain("AdminPreviaFicticia");
    // Prévia fictícia é só development (previaFicticiaLocal) e só propaga no
    // mundo da atendente/configurações; o menu do dono não a recebe.
    expect(fonte).not.toContain("onSelecionar={onAdminAba}\n          previaFicticia");
    const navAdmin = readFileSync(new URL("./AdminMobileNav.tsx", import.meta.url), "utf8");
    expect(navAdmin).not.toContain("previaFicticia");
    expect(navAdmin).not.toContain("previa=ficticia");
    expect(fonte).toContain('import SinalWhatsapp from "./SinalWhatsapp"');
    expect(fonte).toContain("<SinalWhatsapp />");
    expect(fonte).not.toContain("backdrop-filter");
  });
});

describe("PanelShell — prévia fictícia local mantém o parâmetro", () => {
  test("pedidos/conversas/cardápio/configurações preservam ?previa=ficticia", async () => {
    const { readFileSync } = await import("node:fs");
    const fonte = readFileSync(new URL("./PanelShell.tsx", import.meta.url), "utf8");
    expect(fonte).toContain("previaFicticiaLocalNaUrlAtual()");
    expect(fonte).toContain('router.push(rotaPrevia("/pedidos"))');
    expect(fonte).toContain('router.push(rotaConfiguracoes())');
    expect(fonte).toContain('&de=${encodeURIComponent(pathname)}');
    expect(fonte).toContain('router.push(rotaPrevia("/conversas"))');
    expect(fonte).toContain('router.push(rotaPrevia("/cardapio"))');
    expect(fonte).not.toContain('router.push("/pedidos")');
    expect(fonte).not.toContain('router.push("/configuracoes")');
  });
});
