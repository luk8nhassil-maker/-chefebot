import { describe, test, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// Guarda estrutural do patch de unificação de navegação: sem
// testing-library/jsdom neste repo (ver pedidoAtivoCliente.test.ts e
// ClientBottomNav.test.tsx para a lógica/UI testáveis por render), então os
// requisitos puramente textuais/estruturais da tela ficam garantidos aqui
// direto na fonte — evita que um texto ou link volte por engano.
const fonte = readFileSync(fileURLToPath(new URL("./page.tsx", import.meta.url)), "utf-8");

describe("/cliente — Área do Cliente renomeada para Pontos", () => {
  test("usa o menu inferior compartilhado, marcando Pontos como ativo", () => {
    expect(fonte).toContain("import ClientBottomNav from '@/components/ClientBottomNav'");
    expect(fonte).toContain("active={veioDosBilhetes ? 'pedido' : 'pontos'}");
    expect(fonte).toContain('Meus bilhetes');
    expect(fonte).toContain('Confirme seu WhatsApp. Só os seus bilhetes aparecem aqui.');
    expect(fonte).toContain('Neste celular, você confirma uma vez só.');
    expect(fonte).toContain('Digite o código de 6 dígitos do seu WhatsApp.');
    expect(fonte).not.toContain('Enviamos um código de 6 dígitos');
    expect(fonte).toContain('<Receipt size={30} color={cores.amarelo} />'); 
  });

  test("título é 'Minha fidelidade', nunca 'Sua fidelidade'", () => {
    expect(fonte).toContain("Minha fidelidade");
    expect(fonte).not.toContain("Sua fidelidade");
  });

  test("não existe mais link público de retorno para /cardapio", () => {
    // A tela pode chamar /api/cardapio-whatsapp-session (vínculo do link do
    // WhatsApp), mas nunca renderizar um link de navegação para /cardapio.
    expect(fonte).not.toContain('href="/cardapio"');
    expect(fonte).not.toContain("← Cardápio");
  });

  test("'Continuar comprando' e 'Prefiro pedir sem entrar agora' levam para /pedido", () => {
    expect(fonte).toMatch(/href="\/pedido"[^>]*>\s*Continuar comprando/);
    expect(fonte).toMatch(/href="\/pedido"[^>]*>\s*Prefiro pedir sem entrar agora/);
  });

  test("resgate de pontos redireciona para /pedido, nunca /cardapio", () => {
    expect(fonte).toContain("window.location.href = '/pedido'");
  });

  test("texto público de fidelidade inativa usa linguagem de 'programa de pontos'", () => {
    expect(fonte).toContain("O programa de pontos ainda não está ativo");
    expect(fonte).not.toContain("A fidelidade ainda não está ativa");
  });

  test("botão Sair é preservado", () => {
    expect(fonte).toContain("Sair da conta");
    expect(fonte).toMatch(/onClick=\{sair\}/);
  });

  test("nunca remove o rascunho cf_draft ao abrir Pontos", () => {
    expect(fonte).not.toContain("cf_draft");
  });

  test("aba Sacola sinaliza abrir a sacola em /pedido (não navega direto para sc-cart aqui)", () => {
    expect(fonte).toContain("CF_OPEN_CART_KEY");
    expect(fonte).toMatch(/onSacolaClick=\{abrirSacola\}/);
  });

  test("não renomeia tipos/chaves internas de fidelidade (backend intocado)", () => {
    // A tela troca só a copy pública; as chamadas de API e o shape de dados
    // continuam com o nome "fidelidade" internamente.
    expect(fonte).toContain("/api/cliente/fidelidade");
    expect(fonte).toContain("type Fidelidade");
  });

  test("não passa mais pedidoHref para o menu inferior (aba Pedido é sempre estática)", () => {
    expect(fonte).not.toContain("pedidoHref");
    expect(fonte).not.toContain("cf_ultimo_pedido");
  });

  test("aceita retorno seguro (?next=) após login/verificação, via allowlist", () => {
    expect(fonte).toContain("import { destinoNextPermitido } from '@/lib/clientePedidos'");
    expect(fonte).toContain("nextPermitidoAtual");
    // usado tanto no carregamento inicial (já logado) quanto após confirmar OTP
    const usos = fonte.match(/nextPermitidoAtual\(\)/g) ?? [];
    expect(usos.length).toBeGreaterThanOrEqual(2);
  });

  test("confirmou o codigo vindo dos Bilhetes: abre os bilhetes direto, sem etapa de nome", () => {
    const bloco = fonte.slice(fonte.indexOf('async function confirmarCodigo'), fonte.indexOf('async function salvarNome'));
    const destino = bloco.indexOf('const destino = nextPermitidoAtual()');
    const nome = bloco.indexOf("setStep('nome')");
    expect(destino).toBeGreaterThan(-1);
    expect(bloco).toContain('if (destino) { window.location.href = destino; return }');
    expect(destino).toBeLessThan(nome);
  });
});

describe("/cliente — Perfil 3.0: número reconhecido pelo link do WhatsApp", () => {
  test("etapa de confirmação existe com a copy oficial", () => {
    expect(fonte).toContain("Encontramos seu WhatsApp");
    expect(fonte).toContain("Este é o número usado para abrir seu cardápio:");
    expect(fonte).toContain("Confirme seu WhatsApp para ativar sua fidelidade, acompanhar suas recompensas e não perder nenhuma vantagem.");
    expect(fonte).toContain("Confirmar e receber código");
    expect(fonte).toContain("Vamos enviar um código de segurança para este WhatsApp.");
    expect(fonte).toContain("Este número não é meu");
  });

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

  test("tela de código: copy, reenvio com contador e troca de número", () => {
    expect(fonte).toContain("Confira seu WhatsApp");
    expect(fonte).toContain("Enviamos um código para o número final ${waFinal}.");
    expect(fonte).toContain("Confirmar código");
    expect(fonte).toContain("Reenviar código em ${reenvioEm}s");
    expect(fonte).toContain("'Reenviar código'");
    expect(fonte).toContain("Usar outro número");
  });

  test("cliente novo informa somente o nome (copy oficial), salvo via PATCH do perfil", () => {
    expect(fonte).toContain("Como podemos chamar você?");
    expect(fonte).toContain("Seu WhatsApp já está confirmado. Falta só seu nome para ativar suas vantagens.");
    expect(fonte).toContain('placeholder="Seu nome"');
    expect(fonte).toContain("Ativar meus pontos");
    expect(fonte).toMatch(/method: 'PATCH'/);
    const blocoNome = fonte.slice(fonte.indexOf("async function salvarNome"), fonte.indexOf("async function sair"));
    expect(blocoNome).not.toContain("telefone");
  });

  test("vínculo inválido/expirado volta ao fluxo manual (vinculoInvalido)", () => {
    expect(fonte).toContain("vinculoInvalido");
    expect(fonte).toContain("limparVinculo");
  });

  test("fluxo manual continua existindo (acesso direto sem token)", () => {
    expect(fonte).toContain("Entre com seu WhatsApp");
    expect(fonte).toContain("Receber código no WhatsApp");
    expect(fonte).toContain('type="tel"');
  });
});

describe("/cliente — fluxo determinístico pós-OTP (máquina de estados)", () => {
  test("a próxima tela vem do servidor (next), nunca de sondagem de perfil/fidelidade", () => {
    expect(fonte).toContain("const next = data.next === 'points' ? 'points' : 'name'");
    // nenhum retry/sondagem decide etapa: helpers antigos não existem mais
    expect(fonte).not.toContain("carregarPerfilComRetry");
    expect(fonte).not.toContain("abrirAposVerificacao");
    // ticket de navegação não participa do fluxo do front
    expect(fonte).not.toContain("/api/cliente/sessao?tk=");
  });

  test("sessão vive primeiro em memória; storage é best-effort e nunca bloqueia", () => {
    expect(fonte).toContain("sessaoMemRef.current = sessao");
    expect(fonte).toMatch(/telemetria\('session_in_memory'/);
    expect(fonte).toMatch(/guardou \? 'session_storage_ok' : 'session_storage_failed'/);
    // fetchCliente recebe o token em memória explicitamente
    expect(fonte).toContain("sessaoMemRef.current)");
  });

  test("iniciarSemSessao é proibido depois de OTP válido (nunca volta ao início)", () => {
    const bloco = fonte.slice(fonte.indexOf("async function iniciarSemSessao"), fonte.indexOf("let token = ''"));
    expect(bloco).toContain("otpValidadoRef.current");
    expect(bloco).toContain("unexpected_return_to_confirm");
  });

  test("mount decide autenticação SÓ pelo estado-sessao (único 401 que volta a confirmar)", () => {
    expect(fonte).toContain("/api/cliente/estado-sessao");
    // nenhuma outra rota decide autenticação no mount
    const mount = fonte.slice(fonte.indexOf("ÚNICA fonte de"), fonte.indexOf("Contador de reenvio"));
    expect(mount).not.toContain("/api/cliente/perfil");
    expect(mount).not.toContain("/api/cliente/fidelidade");
  });

  test("identidade e fidelidade carregam separadas; falha vira retry local, nunca logout", () => {
    expect(fonte).toContain("async function carregarIdentidade");
    expect(fonte).toContain("async function carregarFidelidade");
    expect(fonte).not.toMatch(/Promise\.all\(\[\s*fetchCliente\('\/api\/cliente\/perfil/);
    expect(fonte).toContain("Não conseguimos carregar seus pontos agora.");
    expect(fonte).toContain("Não conseguimos carregar seu perfil agora.");
    expect(fonte).toContain("Tentar novamente");
  });

  test("salvar nome nunca pede novo código: falha mantém a tela com retry", () => {
    const bloco = fonte.slice(fonte.indexOf("async function salvarNome"), fonte.indexOf("async function sair"));
    expect(bloco).toContain("Não conseguimos salvar agora. Tente de novo.");
    expect(bloco).not.toContain("setStep('telefone')");
    expect(bloco).not.toContain("setStep('confirmar')");
    expect(bloco).not.toContain("setStep('otp')");
  });

  test("código de suporte (traceId) aparece discreto e acompanha a telemetria", () => {
    expect(fonte).toContain("Código de suporte: {traceId}");
    expect(fonte).toMatch(/trace: traceId/);
  });
});

describe("/cliente — sessão portátil: PATCH do nome sem depender de sondagem por clienteId", () => {
  test("salvarNome registra o status da própria requisição de gravação do nome (telemetria)", () => {
    const bloco = fonte.slice(fonte.indexOf("async function salvarNome"), fonte.indexOf("async function sair"));
    expect(bloco).toMatch(/telemetria\('name_save_request_status', \{ status: res\.status, trace: traceId \}\)/);
  });

  test("tela do nome também mostra o Código de suporte quando há erro (não só na tela do código)", () => {
    const inicioNome = fonte.indexOf("step === 'nome'");
    const blocoNome = fonte.slice(inicioNome, fonte.indexOf("step === 'perfil'", inicioNome));
    expect(blocoNome).toContain("Código de suporte: {traceId}");
    expect(blocoNome).toMatch(/erro && traceId/);
  });

  test("salvarNome envia o traceId também no header X-ChefeBot-Trace, só quando no formato seguro", () => {
    const bloco = fonte.slice(fonte.indexOf("async function salvarNome"), fonte.indexOf("async function sair"));
    expect(bloco).toContain("X-ChefeBot-Trace");
    expect(bloco).toMatch(/\/\^P3-\[A-Z0-9\]\{6\}\$\/\.test\(traceId\)/);
  });

  test("401 isolado NUNCA reenvia a mesma sessão rejeitada — só retenta com o ticket de ativação, uma única vez", () => {
    const bloco = fonte.slice(fonte.indexOf("async function salvarNome"), fonte.indexOf("async function sair"));
    expect(bloco).toContain("res.status === 401 && ticket");
    // uso único do lado do cliente: o ticket é zerado antes de ser reenviado
    expect(bloco).toMatch(/ativacaoTicketRef\.current = null/);
    expect(bloco).toMatch(/telemetria\('name_save_retry_ticket'/);
    // a segunda tentativa manda um corpo DIFERENTE (com ativacaoToken) — não é
    // um reenvio cego do mesmo PATCH
    expect(bloco).toMatch(/JSON\.stringify\(\{ nome, ativacaoToken: ticket \}\)/);
    // sem ticket disponível, não há closure/função reutilizável para retentar
    // às cegas (o antigo helper enviarPatch() foi removido de propósito)
    expect(bloco).not.toContain("enviarPatch");
  });

  test("o ticket de ativação vem do OTP, vive só em memória (nunca em sessionStorage) e nunca é reenviado na primeira tentativa", () => {
    const blocoConfirmar = fonte.slice(fonte.indexOf("async function confirmarCodigo"), fonte.indexOf("async function salvarNome"));
    expect(blocoConfirmar).toMatch(/ativacaoTicketRef\.current = typeof data\.ativacaoToken === 'string' \? data\.ativacaoToken : null/);
    expect(blocoConfirmar).not.toContain("guardarSessaoFallback(data.ativacaoToken");

    const blocoNome = fonte.slice(fonte.indexOf("async function salvarNome"), fonte.indexOf("async function sair"));
    // primeira tentativa: só { nome }, sem ativacaoToken
    expect(blocoNome).toMatch(/body: JSON\.stringify\(\{ nome \}\)/);
  });
});

describe("/cliente — Fidelidade: painel, missões, ranking, indicação, carteira", () => {
  test("Preview local reutiliza a tela real, usa apenas dados fictícios e bloqueia ações externas", () => {
    expect(fonte).toContain("const PREVIEW_LOCAL_DISPONIVEL = process.env.NODE_ENV !== 'production'");
    expect(fonte).toContain("Abrir Preview local seguro");
    expect(fonte).toContain("dados fictícios; nenhum pedido, Pix, WhatsApp, estoque, Redis ou fidelidade real será alterado");
    expect(fonte).toContain("if (modoPreview)");
    expect(fonte).toContain("Nenhum link real foi criado ou enviado");
    expect(fonte).toContain("Nenhuma recompensa real foi reservada");
  });

  test("Preview permanece mobile e preserva a hierarquia visual aprovada", () => {
    expect(fonte).toContain('max-width:390px');
    expect(fonte).toContain('SUAS ESTRELAS');
    expect(fonte).toContain('Próximo presente');
    expect(fonte).toContain('Sua posição');
    expect(fonte).toContain('Fortaleça sua posição');
    expect(fonte).toContain("loyaltyLabel={modoPreview ? 'Fidelidade' : 'Pontos'}");
  });

  test("modal do Preview oferece somente os cinco canais aprovados", () => {
    expect(fonte).toContain("['WhatsApp', 'Instagram', 'Telegram', 'Facebook', 'Copiar link']");
    expect(fonte).not.toContain("'Twitter'");
    expect(fonte).not.toContain("'LinkedIn'");
  });

  test("ranking do Preview permite voltar para a fidelidade depois da participação simulada", () => {
    expect(fonte).toMatch(/onClose=\{\(\) => \{\s*setMostrarRanking\(false\)\s*onAviso\(''\)\s*\}\}/);
  });

  test("carrega dados de painel (temporada + ranking) via endpoint dedicado", () => {
    expect(fonte).toContain("async function carregarPainel");
    expect(fonte).toContain("/api/cliente/fidelidade/painel");
    expect(fonte).toContain("setPainel");
  });

  test("compartilharIndicacao usa obterOuCriarTokenIndicacao via GET /api/cliente/indicacao", () => {
    expect(fonte).toContain("async function compartilharIndicacao");
    expect(fonte).toContain("/api/cliente/indicacao");
    expect(fonte).toContain("Fortalecer minha posição");
  });

  test("captura ?ref= da URL antes do login e armazena como cf_ref", () => {
    expect(fonte).toContain("cf_ref");
    expect(fonte).toContain("params.get('ref')");
    expect(fonte).toContain("sessionStorage.setItem('cf_ref'");
  });

  test("processa cf_ref ao abrir pontos após login (envia POST indicacao)", () => {
    const blocoAbrirPontos = fonte.slice(fonte.indexOf("function abrirPontos"), fonte.indexOf("function limparVinculo"));
    expect(blocoAbrirPontos).toContain("cf_ref");
    expect(blocoAbrirPontos).toContain("carregarPainel");
  });

  test("card Meus presentes exibido quando há recompensas na carteira", () => {
    expect(fonte).toContain("Meus presentes");
    expect(fonte).toContain("fidelidade.recompensas.length > 0");
  });

  test("ranking mostra posicao e eVoce, sem expor clienteId de outros", () => {
    expect(fonte).toContain("eVoce");
    // seção de ranking fica visível quando há temporada (estado vazio incluso)
    expect(fonte).toContain("painel?.temporada");
    expect(fonte).toContain("Ranking da temporada");
  });

  test("preferencias do ranking usam texto vindo do servidor e permitem revogacao total", () => {
    expect(fonte).toContain("/api/cliente/privacidade/ranking");
    expect(fonte).toContain("<span>{opcao.texto}</span>");
    expect(fonte).toContain("method: 'DELETE'");
    expect(fonte).toContain("Revogar todas as autorizações do ranking");
  });

  test("card do Ranking mostra 3 perfis premium e quarto círculo +N sem cápsula externa", () => {
    const bloco = fonte.slice(
      fonte.indexOf("function FidelidadeMobileScreen"),
      fonte.indexOf("type PrivacidadeRankingControlsProps"),
    );
    expect(bloco).toContain('<span className="cf-preview-trophy"><Trophy size={24} /></span>');
    expect(bloco).toContain('className="cf-preview-ranking-chevron"');
    expect(bloco).toContain("<small>RANKING DO CHEFE</small>");
    expect(bloco).toContain("'Sua posição'");
    expect(bloco).toContain("ranking.participantes.posicao ?? ranking.posicao");
    expect(bloco).toContain("ranking?.participantes.lista.slice(0, 3) ?? []");
    expect(bloco).toContain("participantesRestantes");
    expect(bloco).toContain('className="cf-preview-ranking-faces"');
    expect(bloco).toContain("cf-preview-ranking-face-more");
    expect(bloco).toContain("+{participantesRestantes}");
    expect(bloco).not.toContain("pontos no Ranking");
    expect(bloco).toContain("!ranking?.participaCampanha ? (");
    expect(fonte).toContain("--cf-ranking-face-size:clamp(35px,9.7vw,44px)");
    expect(fonte).toContain(".cf-preview-ranking-faces{display:flex");
    expect(fonte).toContain("background:transparent;border:0;box-shadow:none");
  });

  test("foto do perfil usa rota autenticada e não vira exposição pública implícita no ranking", () => {
    expect(fonte).toContain("/api/cliente/perfil/foto");
    expect(fonte).toContain("fotoPerfilDisponivel");
    expect(fonte).not.toContain("profilePictureUrl");
    expect(fonte).not.toContain("ranking_foto_perfil', estado: 'concedido'");
  });

  test("Preview não revela posição, rivais ou distância antes do cliente participar", () => {
    expect(fonte).toContain("Participe para ver sua posição, rivais e próximo passo.");
    expect(fonte).toContain('"Participar do Ranking do Chefe"');
    expect(fonte).not.toContain('<strong>Sua posição</strong></span>\n          <span className="cf-preview-faces"');
  });

  test("primeiro presente pode ficar garantido e bloqueado por uma missão única de foto", () => {
    expect(fonte).toContain("presenteBloqueadoPorFoto");
    expect(fonte).toContain("Seu presente está garantido");
    expect(fonte).toContain("Você faz esta missão só uma vez.");
    expect(fonte).toContain("Adicionar foto e desbloquear");
  });

  test("envia somente a foto reduzida; Preview não manda arquivo real", () => {
    const conversao = readFileSync(fileURLToPath(new URL("../../lib/perfilFotoClient.ts", import.meta.url)), "utf-8");
    expect(conversao).toContain("const LADO_AVATAR = 512");
    expect(conversao).toContain("const LIMITE_AVATAR = 160 * 1024");
    const envio = fonte.slice(fonte.indexOf("const preparada = await prepararFotoPerfil(file)"));
    expect(envio).toContain("form.set('foto', preparada)");
    expect(fonte).toContain("Foto simulada no Preview. Nenhum arquivo foi enviado e nenhum presente real foi liberado.");
  });

  test("indicação nunca expõe telefone no link compartilhado", () => {
    const blocoCompartilhar = fonte.slice(
      fonte.indexOf("async function compartilharIndicacao"),
      fonte.indexOf("async function compartilharConquistaRanking"),
    );
    // o link usa apenas o token opaco
    expect(blocoCompartilhar).toContain("?ref=");
    expect(blocoCompartilhar).not.toMatch(/telefone/);
  });

  test("calcularMissaoAtual importado de lib/missoes", () => {
    expect(fonte).toContain("import { calcularMissaoAtual } from '@/lib/missoes'");
    expect(fonte).toContain("calcularMissaoAtual(");
  });
});

describe("/cliente — Etapa 2: sem lembrete operacional de pedido + barra global de Pix pendente", () => {
  test("[caso 10] não mostra mais o card de 'pedido em andamento' (pontos previstos)", () => {
    expect(fonte).not.toContain("Seu pedido em andamento vai render");
    expect(fonte).not.toContain("pontosPrevistos > 0");
  });

  test("mantém saldo, progresso e extrato de pontos (não são notificação de pedido)", () => {
    expect(fonte).toContain("Seu saldo de ");
    expect(fonte).toContain("Extrato de ");
  });

  test("usa o hook central usePixPendente e repassa para a barra + indicador do menu", () => {
    expect(fonte).toContain("import PixPendenteBar, { usePixPendente } from '@/components/PixPendenteBar'");
    expect(fonte).toContain("usePixPendente()");
    expect(fonte).toContain("<PixPendenteBar pendente={pixPendente} />");
    expect(fonte).toMatch(/<ClientBottomNav[\s\S]{0,120}pixPendente=\{!!pixPendente\}/);
  });
});

describe("/cliente — Correções PR #427: textos comerciais, estados vazios, PII", () => {
  test("texto de indicação não promete desconto nem benefício ao indicado", () => {
    expect(fonte).not.toContain("Ganhe desconto");
    expect(fonte).not.toContain("ganhe desconto");
    expect(fonte).not.toContain("ganhe vantagens no primeiro pedido");
    expect(fonte).not.toContain("Ganhe vantagens no primeiro pedido");
  });

  test("texto de indicação menciona Estrelas e primeiro pedido válido (não benefício ao indicado)", () => {
    expect(fonte).toContain("No primeiro pedido válido do convidado, você recebe +6 Estrelas.");
    expect(fonte).toContain("Convide alguém conhecido para conhecer o ChefeBot");
  });

  test("ranking seção sempre visível quando há temporada — estado vazio exibe mensagem de espera", () => {
    expect(fonte).toContain("painel?.temporada");
    expect(fonte).toContain("O ranking começa a aparecer conforme a temporada avança.");
  });

  test("Meus presentes sempre visível quando fidelidade ativo — estado vazio exibe mensagem de espera", () => {
    expect(fonte).toContain("Meus presentes");
    expect(fonte).toContain("Seu próximo presente vai aparecer aqui.");
    // seção aparece mesmo sem recompensas (guarda por coberturaEconomicaAprovada no servidor)
    expect(fonte).toContain("fidelidade && fidelidade.ativo");
  });

  test("texto compartilhado via share API não promete benefícios", () => {
    expect(fonte).toContain("textoConviteAmigoRanking()");
    expect(fonte).not.toContain("ganhe desconto");
  });

  test("link de indicação usa apenas token opaco, sem telefone ou PII", () => {
    const blocoCompartilhar = fonte.slice(
      fonte.indexOf("async function compartilharIndicacao"),
      fonte.indexOf("async function compartilharConquistaRanking"),
    );
    expect(blocoCompartilhar).toContain("?ref=");
    expect(blocoCompartilhar).not.toMatch(/telefone/);
    expect(blocoCompartilhar).not.toMatch(/\d{10,}/);
  });

  test("self-referral bloqueado: relação registrada no servidor, front nunca compara clienteId localmente", () => {
    // client não conhece o indicadorId; a rejeição acontece na API
    expect(fonte).toContain("cf_ref");
    // nunca compara clienteId localmente (regra cabe ao servidor)
    expect(fonte).not.toContain("clienteId === ref");
    expect(fonte).not.toContain("indicadorId === clienteId");
  });

  test("relação de indicação criada após login, não na abertura do link (candidacy after auth)", () => {
    // POST de indicação fica dentro de abrirPontos (pós-autenticação), não no useEffect inicial
    const blocoAbrirPontos = fonte.slice(fonte.indexOf("function abrirPontos"), fonte.indexOf("function limparVinculo"));
    expect(blocoAbrirPontos).toContain("cf_ref");
    expect(blocoAbrirPontos).toContain("POST");
    // o useEffect inicial só armazena o ref, não processa
    const blocoUseEffect = fonte.slice(fonte.indexOf("useEffect(() => {"), fonte.indexOf("function abrirSacola"));
    expect(blocoUseEffect).not.toContain("POST");
  });
});


describe("/cliente — prospeccao segura do Ranking no pos-pedido", () => {
  test("participacao efetiva vem do servidor, nao do estado bruto de uma finalidade", () => {
    expect(fonte).toContain("preferencias?.participaCampanha === true");
    expect(fonte).not.toContain("preferencias?.finalidades.some((item) => item.estado === 'concedido')");
  });

  test("cliente que ja participa vai direto ao ranking quando chega do pedido", () => {
    const bloco = fonte.slice(fonte.indexOf("function abrirPontos"), fonte.indexOf("function limparVinculo"));
    expect(bloco).toContain("if (preferencias?.participaCampanha === true)");
    expect(bloco).toContain("setMobilePanel('ranking')");
    expect(bloco).toContain("setRankingConsentModal(true)");
  });
});

describe("/cliente — status social herdado do Top 10 (Campeão/Prata/Bronze/Elite)", () => {
  const blocoBadge = fonte.slice(
    fonte.indexOf("function StatusSocialFidelidadeBadge"),
    fonte.indexOf("type FidelidadeMobileScreenProps"),
  );

  test("sem status (quinto estado — Caçada ao Pódio), o selo não renderiza nada", () => {
    expect(blocoBadge).toContain("if (!status) return null");
  });

  test("Campeão recebe acabamento premium (fundo navy + coroa + texto oficial)", () => {
    expect(blocoBadge).toContain("if (status === 'campeao')");
    expect(blocoBadge).toContain("👑");
    expect(blocoBadge).toContain("Campeão da temporada anterior");
    expect(blocoBadge).toContain("cores.navyCard");
  });

  test("Prata, Bronze e Elite têm selo compacto próprio (não reaproveita o card do Campeão)", () => {
    expect(fonte).toContain("const CORES_SELO_STATUS_SOCIAL");
    expect(fonte).toMatch(/prata:\s*\{\s*bg:/);
    expect(fonte).toMatch(/bronze:\s*\{\s*bg:/);
    expect(fonte).toMatch(/elite:\s*\{\s*bg:/);
    expect(fonte).toContain("const ICONE_STATUS_SOCIAL");
    expect(blocoBadge).toContain("NOME_STATUS_TEMPORADA[status]");
  });

  test("quem não é Top 10 mantém a interface normal focada em 'Caçada ao Pódio' (selo não substitui o restante da tela)", () => {
    // O selo é condicional e isolado; o resto do card de fidelidade (saldo,
    // progresso, ranking) continua a renderizar independente do statusSocial.
    expect(fonte).toContain("{statusSocial && (");
    expect(fonte).toContain("<StatusSocialFidelidadeBadge status={statusSocial}");
  });

  test("FidelidadeMobileScreen recebe o statusSocial vindo do servidor (painel.gamificacao), nunca calculado no cliente", () => {
    expect(fonte).toContain("statusSocial={painel?.ranking?.participaCampanha ? (painel?.gamificacao?.statusSocial ?? null) : null}");
  });
});

describe("/cliente — compartilhar status conquistado (voluntário, sem PII)", () => {
  const blocoCompartilhar = fonte.slice(
    fonte.indexOf("async function compartilharStatusSocial"),
    fonte.indexOf("function abrirPontos"),
  );

  test("nunca expõe telefone, clienteId ou nome de terceiros no compartilhamento", () => {
    expect(blocoCompartilhar).not.toContain("telefone");
    expect(blocoCompartilhar).not.toContain("clienteId");
    expect(blocoCompartilhar).not.toContain("perfil.cliente.nome");
    expect(blocoCompartilhar).not.toContain("indicadorId");
  });

  test("usa a copy oficial gerada no domínio (textoStatusSocialCompartilhavel), não texto solto na tela", () => {
    expect(blocoCompartilhar).toContain("textoStatusSocialCompartilhavel(status)");
    expect(fonte).toContain("import { NOME_STATUS_TEMPORADA, textoStatusSocialCompartilhavel } from '@/lib/rankingGamificacao'");
  });

  test("Web Share API com fallback de cópia (nunca envia automaticamente)", () => {
    expect(blocoCompartilhar).toContain("navigator.share");
    expect(blocoCompartilhar).toContain("navigator.clipboard.writeText");
  });

  test("modo preview simula o compartilhamento e nunca gera link real", () => {
    expect(blocoCompartilhar).toContain("if (modoPreview)");
    expect(blocoCompartilhar).toContain("O compartilhamento foi simulado. Nenhum link real foi criado ou enviado.");
  });

  test("anexa o token de indicação oficial já existente quando disponível, sem criar uma rede social interna", () => {
    expect(blocoCompartilhar).toContain("/api/cliente/indicacao");
    expect(blocoCompartilhar).toContain("indicacaoToken");
  });
});

describe("/cliente — Preview local cobre os 5 estados do selo social", () => {
  test("cenários fixture cobrem Caçada ao Pódio + Campeão + Prata + Bronze + Elite", () => {
    const blocoCenarios = fonte.slice(
      fonte.indexOf("const CENARIOS_STATUS_SOCIAL_PREVIEW"),
      fonte.indexOf("type PreviewFidelidadeMobileProps"),
    );
    expect(blocoCenarios).toContain("valor: null");
    expect(blocoCenarios).toContain("valor: 'campeao'");
    expect(blocoCenarios).toContain("valor: 'prata'");
    expect(blocoCenarios).toContain("valor: 'bronze'");
    expect(blocoCenarios).toContain("valor: 'elite'");
  });

  test("PreviewFidelidadeMobile renderiza o selo simulado sem chamar API real ao compartilhar", () => {
    const blocoPreview = fonte.slice(
      fonte.indexOf("function PreviewFidelidadeMobile"),
      fonte.indexOf("// Selo do status social"),
    );
    expect(blocoPreview).toContain("CENARIOS_STATUS_SOCIAL_PREVIEW.map");
    expect(blocoPreview).toContain("<StatusSocialFidelidadeBadge");
    expect(blocoPreview).toContain("Compartilhamento do status simulado no Preview. Nenhum link real foi criado ou enviado.");
    expect(blocoPreview).not.toContain("navigator.share");
    expect(blocoPreview).not.toContain("fetchCliente");
  });

  test("modal do Ranking se adapta à tela, tem foco e depende do consentimento", () => {
    const css = readFileSync(fileURLToPath(new URL("./rankingConviteAprovado.css", import.meta.url)), "utf-8");
    expect(css).toContain("width:min(calc(100vw - 24px),410px)");
    expect(css).toContain("max-height:calc(100dvh - 28px)");
    expect(css).toContain("overflow:auto");
    expect(css).toContain("overflow-wrap:anywhere");
    const consentimento = fonte.slice(fonte.indexOf("function RankingConsentModal"), fonte.indexOf("export default function ClientePage"));
    expect(consentimento).toContain("30 dias");
    expect(consentimento).toContain("onClick={onAceitar}");
    expect(consentimento).toContain("disabled={!podeAceitar}");
    expect(consentimento).toContain('role="alert"');
  });

  test("Story do Dia só declara bônus após abertura de outra pessoa", () => {
    expect(fonte).toContain("/api/cliente/marketing-organico");
    expect(fonte).toContain("Seu bônus entra quando outra pessoa abrir esse link hoje.");
    expect(fonte).not.toContain("Você ganhou pontos por compartilhar");
  });


});
