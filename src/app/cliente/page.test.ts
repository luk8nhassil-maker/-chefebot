import { describe, test, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// Guarda estrutural do patch de unificação de navegação: sem
// testing-library/jsdom neste repo (ver pedidoAtivoCliente.test.ts e
// ClientBottomNav.test.tsx para a lógica/UI testáveis por render), então os
// requisitos puramente textuais/estruturais da tela ficam garantidos aqui
// direto na fonte — evita que um texto ou link volte por engano.
const fonte = readFileSync(fileURLToPath(new URL("./page.tsx", import.meta.url)), "utf-8");

describe("/cliente — entrada só para os bilhetes", () => {
  test("pontos, presentes e ranking não aparecem mais (Brito, 2027-01-02)", () => {
    const semComentarios = fonte.replace(/^\s*\/\/.*$/gm, "");
    expect(semComentarios).not.toMatch(/fidelidade|pontos|estrelas|presente|ranking|recompensa|indica[cç]/i);
  });

  test("endereços antigos levam aos bilhetes, sem tela quebrada", () => {
    for (const rota of ["./jornada/page.tsx", "./ranking/campeoes/page.tsx"]) {
      expect(readFileSync(fileURLToPath(new URL(rota, import.meta.url)), "utf-8")).toContain('redirect("/cliente/pedidos")');
    }
  });

  test("textos de entrada falam de bilhetes; link do prêmio já ganho continua funcionando", () => {
    for (const texto of ["Meus bilhetes", "Confirme seu WhatsApp. Só os seus bilhetes aparecem aqui.", "Neste celular, você confirma uma vez só.", "Digite o código de 6 dígitos do seu WhatsApp.", "Ver meus bilhetes", "Minha pizza grátis", "Encontramos seu WhatsApp", "Confirmar e receber código", "Este número não é meu", "Receber código no WhatsApp", "Reenviar código em ${reenvioEm}s", "Usar outro número"]) {
      expect(fonte).toContain(texto);
    }
    expect(fonte).toMatch(/href="\/pedido"[^>]*>\s*Prefiro pedir sem entrar agora/);
  });

  test("com código certo ou sessão válida vai direto ao destino permitido, sem pedir nome", () => {
    expect(fonte).toContain("destinoNextPermitido(new URLSearchParams(window.location.search).get('next')) ?? DESTINO_PADRAO");
    expect(fonte).toContain("const DESTINO_PADRAO = '/cliente/pedidos'");
    expect(fonte.match(/destinoDepoisDoLogin\(\)/g)?.length).toBeGreaterThanOrEqual(3);
    expect(fonte).not.toContain("setStep('nome')");
    expect(fonte.indexOf("guardarSessaoFallback(data.sessao)")).toBeLessThan(fonte.indexOf("window.location.href = destinoDepoisDoLogin()"));
  });

  test("sair da conta mora nos bilhetes, depois que o perfil saiu", () => {
    const bilhetes = readFileSync(fileURLToPath(new URL("./pedidos/page.tsx", import.meta.url)), "utf-8");
    expect(bilhetes).toContain("Sair da conta");
    expect(bilhetes).toContain("/api/cliente/logout");
    expect(bilhetes).toContain("limparSessaoFallback()");
  });

  test("não existe mais link público de retorno para /cardapio", () => {
    // A tela pode chamar /api/cardapio-whatsapp-session (vínculo do link do
    // WhatsApp), mas nunca renderizar um link de navegação para /cardapio.
    expect(fonte).not.toContain('href="/cardapio"');
    expect(fonte).not.toContain("← Cardápio");
  });

  test("nunca remove o rascunho cf_draft ao abrir Pontos", () => {
    expect(fonte).not.toContain("cf_draft");
  });

  test("aba Sacola sinaliza abrir a sacola em /pedido (não navega direto para sc-cart aqui)", () => {
    expect(fonte).toContain("CF_OPEN_CART_KEY");
    expect(fonte).toMatch(/onSacolaClick=\{abrirSacola\}/);
  });

  test("não passa mais pedidoHref para o menu inferior (aba Pedido é sempre estática)", () => {
    expect(fonte).not.toContain("pedidoHref");
    expect(fonte).not.toContain("cf_ultimo_pedido");
  });
});

describe("/cliente — confirmação do WhatsApp", () => {
  test("a etapa de confirmação exibe só o número mascarado vindo do servidor (nunca campo de telefone)", () => {
    // O número renderizado é o estado waMascarado (produzido no servidor);
    // não existe input de telefone dentro do bloco 'confirmar'.
    const blocoConfirmar = fonte.slice(fonte.indexOf("step === 'confirmar'"), fonte.indexOf("step === 'telefone'"));
    expect(blocoConfirmar).toContain("{waMascarado}");
    expect(blocoConfirmar).not.toContain('type="tel"');
    expect(blocoConfirmar).not.toContain("setTelefone");
  });

  test("o envio do código no fluxo reconhecido manda só o token opaco, nunca telefone", () => {
    const blocoPedirVinculo = fonte.slice(fonte.indexOf("async function pedirCodigoVinculo"), fonte.indexOf("async function pedirCodigo("));
    expect(blocoPedirVinculo).toContain("JSON.stringify({ waToken })");
    // nenhum telefone entra no body desse request (o servidor resolve o destino)
    expect(blocoPedirVinculo).not.toContain("JSON.stringify({ telefone");
  });

  test("a verificação do código no fluxo reconhecido usa o token, e no manual o telefone digitado", () => {
    expect(fonte).toContain("otpViaVinculo ? { waToken, codigo, traceId } : { telefone, codigo, traceId }");
  });

  test("token da URL é removido do endereço após leitura (nunca fica na barra)", () => {
    expect(fonte).toContain("params.delete('t')");
    expect(fonte).toContain("window.history.replaceState");
  });

  test("reutiliza as mesmas chaves de sessão do cardápio (token opaco + 4 finais), nunca o número completo", () => {
    expect(fonte).toContain("cf_wa_token");
    expect(fonte).toContain("cf_wa_final");
    // nenhum telefone completo hardcoded na fonte
    expect(fonte).not.toMatch(/\d{10,}/);
  });

  test("vínculo inválido/expirado volta ao fluxo manual (vinculoInvalido)", () => {
    expect(fonte).toContain("vinculoInvalido");
    expect(fonte).toContain("limparVinculo");
  });

  test("mount decide autenticação SÓ pelo estado-sessao (único 401 que volta a confirmar)", () => {
    expect(fonte).toContain("/api/cliente/estado-sessao");
    // nenhuma outra rota decide autenticação no mount
    const mount = fonte.slice(fonte.indexOf("ÚNICA fonte de"), fonte.indexOf("Contador de reenvio"));
    expect(mount).not.toContain("/api/cliente/perfil");
    expect(mount).not.toContain("/api/cliente/fidelidade");
  });

  test("código de suporte (traceId) aparece discreto e acompanha a telemetria", () => {
    expect(fonte).toContain("Código de suporte: {traceId}");
    expect(fonte).toMatch(/trace: traceId/);
  });

  test("usa o hook central usePixPendente e repassa para a barra + indicador do menu", () => {
    expect(fonte).toContain("import PixPendenteBar, { usePixPendente } from '@/components/PixPendenteBar'");
    expect(fonte).toContain("usePixPendente()");
    expect(fonte).toContain("<PixPendenteBar pendente={pixPendente} />");
    expect(fonte).toMatch(/<ClientBottomNav[\s\S]{0,120}pixPendente=\{!!pixPendente\}/);
  });
});
