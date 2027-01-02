import { describe, test, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// Mesma abordagem de guarda estrutural usada nas outras telas do cliente
// (sem jsdom/testing-library neste repo): a lógica pura (busca, status,
// ordenação, sanitização) já é coberta por render real/testes unitários em
// clientePedidos.test.ts e ClientBottomNav.test.tsx; aqui só garantimos que a
// tela usa essas peças corretamente e não reintroduz regressões proibidas.
const fonte = readFileSync(fileURLToPath(new URL("./page.tsx", import.meta.url)), "utf-8");

describe("/cliente/pedidos — Meus pedidos", () => {
  test("cabeçalho usa o título Bilhetes e uma volta acessível", () => {
    expect(fonte).toContain("<h1>Bilhetes</h1>");
    expect(fonte).toContain('className="bilhetes-back" aria-label="Voltar"');
  });

  test("exibe o buscador com o placeholder aprovado", () => {
    expect(fonte).toContain("Buscar por número, nome ou informação do pedido...");
  });

  test("rótulo de seção 'Seus pedidos'", () => {
    expect(fonte).toContain("Seus pedidos");
  });

  test("usa o menu inferior compartilhado com Pedido ativo e Sacola preservando o rascunho", () => {
    expect(fonte).toContain("import ClientBottomNav from '@/components/ClientBottomNav'");
    expect(fonte).toMatch(/<ClientBottomNav active="pedido"/);
    expect(fonte).toContain("CF_OPEN_CART_KEY");
    expect(fonte).toMatch(/onSacolaClick=\{abrirSacola\}/);
  });

  test("cada card abre o próprio bilhete, sem abrir o mapa antes da ação", () => {
    expect(fonte).toContain("import Link from 'next/link'");
    expect(fonte).toContain("selecionarBilhete(p.id)");
    expect(fonte).toContain("Ver bilhete");
    expect(fonte).toContain("BilheteAcompanhamentoCliente");
  });

  test("estado sem pedidos tem CTA para /pedido", () => {
    expect(fonte).toContain("Nenhum bilhete ainda");
    expect(fonte).toContain("Ver cardápio");
    expect(fonte).toMatch(/href="\/pedido"/);
  });

  test("estado sem resultado de busca oferece 'Limpar busca', nunca reaproveita a copy de 'sem pedidos'", () => {
    expect(fonte).toContain("Nenhum pedido encontrado para essa busca.");
    expect(fonte).toContain("Limpar busca");
  });

  test("estado de erro nunca expõe mensagem técnica, só 'Tentar novamente'", () => {
    expect(fonte).toContain("Tentar novamente");
    expect(fonte).not.toMatch(/error\.message/);
  });

  test("sessão expirada redireciona para /cliente com next=/cliente/pedidos", () => {
    expect(fonte).toContain("window.location.href = '/cliente?next=/cliente/pedidos'");
  });

  test("rodapé de contagem nunca diz 'últimos N' — é o histórico completo", () => {
    expect(fonte).toContain("pedido encontrado");
    expect(fonte).toContain("pedidos encontrados");
    expect(fonte).not.toMatch(/últimos? \d/i);
  });

  test("busca com cache: no-store e atualização periódica só com a página visível", () => {
    expect(fonte).toContain("cache: 'no-store'");
    expect(fonte).toContain("setInterval(talvezAtualizar, 15000)");
    expect(fonte).toContain("document.visibilityState === 'visible'");
    expect(fonte).toContain("visibilitychange");
  });

  test("preserva o texto da busca durante a atualização (busca não é resetada no fetch)", () => {
    // "carregar" nunca mexe em setBusca — só setPedidos/setTela.
    const carregarFn = fonte.match(/const carregar = useCallback\(async \(\) => \{[\s\S]*?\}, \[\]\)/)?.[0] ?? "";
    expect(carregarFn).not.toContain("setBusca");
  });

  test("não usa amarelo (--primary) como cor de status", () => {
    expect(fonte).not.toMatch(/cor:\s*['"]info['"][^}]*var\(--primary\)/);
    const css = readFileSync(fileURLToPath(new URL("./bilhetesAprovados.css", import.meta.url)), "utf-8");
    expect(css).toContain("var(--info-soft)");
    expect(css).toContain("var(--attention-soft)");
    expect(css).toContain("var(--danger-soft)");
  });

  test("não reintroduz corte arbitrário (.slice(-5)/.slice(-10)) na listagem", () => {
    expect(fonte).not.toContain(".slice(-5)");
    expect(fonte).not.toContain(".slice(-10)");
  });
});

describe("/cliente/pedidos — prévia fictícia local sem acesso", () => {
  test("prévia só troca a leitura por bilhetes fictícios, sem fetch nem sessão", () => {
    expect(fonte).toContain("previaFicticiaLocalNaUrlAtual()");
    const carregarFn = fonte.match(/const carregar = useCallback\(async \(\) => \{[\s\S]*?\}, \[previaFicticia\]\)/)?.[0] ?? "";
    expect(carregarFn).toContain("if (previaFicticia)");
    expect(carregarFn).toContain("setPedidos(bilhetesPreviaFicticia())");
    expect(carregarFn.indexOf("bilhetesPreviaFicticia()")).toBeLessThan(carregarFn.indexOf("fetchCliente"));
    expect(fonte).toContain("{!previaFicticia && <PixPendenteBar");
    // Lucas (2027-01-01): sem nome/aviso de prévia fictícia na tela Bilhetes.
    expect(fonte).not.toContain("AVISO_PREVIA_FICTICIA");
    expect(fonte).not.toContain("Prévia fictícia local — só para olhar");
    // Sem prévia, sessão expirada continua indo para o acesso real.
    expect(fonte).toContain("window.location.href = '/cliente?next=/cliente/pedidos'");
  });
});

describe("/cliente/pedidos — pesos dos filtros por importância", () => {
  test("Em andamento forte, Todos médio, Entregues leve; selecionado claro", () => {
    const css = readFileSync(fileURLToPath(new URL("./bilhetesAprovados.css", import.meta.url)), "utf-8");
    expect(fonte).toContain("data-filtro={id}");
    expect(css).toContain("button[data-filtro=andamento]{color:var(--foreground);font-weight:850}");
    expect(css).toContain("button[data-filtro=todos]{font-weight:650}");
    expect(css).toContain("button[data-filtro=entregues]{color:var(--foreground-muted);font-weight:550}");
    expect(css).toContain("button[aria-pressed=true]{color:var(--primary-foreground);background:var(--primary);box-shadow:0 1px 3px #261a0015;font-weight:850}");
    expect(css).not.toContain("backdrop-filter");
  });
});
