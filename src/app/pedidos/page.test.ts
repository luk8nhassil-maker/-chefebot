import { describe, test, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// Sem jsdom/testing-library neste repo para telas grandes com efeitos de
// browser (cookies, Notification, wake lock, push) — ver admin/page.test.ts
// e cliente/page.test.ts para o mesmo padrão. Os requisitos da
// auto-verificação de Pix Mercado Pago (Nível 6.3B/6.4) ficam garantidos
// estruturalmente na fonte, sem precisar montar a árvore inteira.
const fonte = readFileSync(fileURLToPath(new URL("./page.tsx", import.meta.url)), "utf-8").replace(/\r\n/g, "\n");

// Corpo do useEffect de auto-verificação, isolado para os testes de cadência.
const inicioEfeitoMarcador = "useEffect(() => {\n    if (previaFicticia || !isAdmin || loading) return";
const corpoEfeito = fonte.slice(
  fonte.indexOf(inicioEfeitoMarcador),
  fonte.indexOf("}, [isAdmin, loading])") + "}, [isAdmin, loading])".length
);

describe("/pedidos — 'Novo pedido' tem um único fluxo seguro (sem modal legado)", () => {
  test("não existe mais o modal de criação livre que confiava no total digitado pelo atendente", () => {
    // Esse modal antigo postava direto em POST /api/orders com `total` vindo
    // do campo de texto do atendente (preço como autoridade no frontend) e
    // sem clientRequestId — exatamente a fragilidade que o pedido manual em
    // 5 etapas (NovoPedidoManual.tsx) veio substituir. Ele não pode voltar a
    // existir como um segundo caminho paralelo para "Novo pedido".
    expect(fonte).not.toContain("modalNovoPedido");
    expect(fonte).not.toContain("salvarNovoPedido");
    expect(fonte).not.toContain("novoPedidoForm");
  });

  test("o botão desktop e o atalho mobile abrem o mesmo fluxo em etapas, sem duplicar o botão do cabeçalho", () => {
    expect(fonte).toContain("onClick={abrirNovoPedido}");
    const ocorrencias = [...fonte.matchAll(/onClick=\{abrirNovoPedido\}/g)];
    expect(ocorrencias.length).toBe(1);
    expect(fonte).toContain("onNovoPedido={abrirNovoPedido}");
    expect(fonte).toContain("<NovoPedidoManual");
  });
});

describe("/pedidos — botão manual de verificação Pix Mercado Pago (preservado)", () => {
  test("botão manual continua renderizado, visível só para admin/dev, chamando reconciliarPixMercadoPago", () => {
    expect(fonte).toMatch(/\{isAdmin && <button onClick=\{reconciliarPixMercadoPago\}/);
    expect(fonte).toContain("Verificar pagamentos Pix Mercado Pago");
  });

  test("clique manual delega para executarReconciliacaoPix(true) — mesma função interna da auto-verificação", () => {
    expect(fonte).toContain("const reconciliarPixMercadoPago = () => executarReconciliacaoPix(true)");
  });

  test("clique manual continua mostrando o resumo em alert", () => {
    const corpo = fonte.slice(
      fonte.indexOf("const executarReconciliacaoPix = async"),
      fonte.indexOf("const reconciliarPixMercadoPago =")
    );
    expect(corpo).toMatch(/if \(manual\) alert\(`Pix Mercado Pago verificado:\\n\$\{resumo\}`\)/);
  });
});

describe("/pedidos — auto-verificação de Pix Mercado Pago (Nível 6.3B/6.4)", () => {
  test("dispara a mesma rota já validada (POST /api/admin/mercadopago/reconciliar-pix)", () => {
    const ocorrencias = fonte.match(/fetch\("\/api\/admin\/mercadopago\/reconciliar-pix", \{ method: "POST" \}\)/g) ?? [];
    // uma única chamada de fetch compartilhada entre manual e automática
    expect(ocorrencias.length).toBe(1);
  });

  test("useEffect de auto-verificação só roda para admin/dev e depois do painel carregar", () => {
    expect(fonte.indexOf(inicioEfeitoMarcador)).toBeGreaterThan(-1);
  });

  test("dispara a verificação automaticamente ao montar (uma vez), via rodar()", () => {
    expect(corpoEfeito).toContain("rodar()");
  });

  test("pausa quando a aba está oculta (document.hidden), mas continua reagendando o próximo ciclo", () => {
    expect(corpoEfeito).toContain("if (!document.hidden) {");
    expect(corpoEfeito).toContain("await executarReconciliacaoPix(false)");
    expect(corpoEfeito).toContain("agendarProxima()");
  });

  test("auto-verificação chama executarReconciliacaoPix(false) — nunca (true), nunca dispara alert direto", () => {
    expect(corpoEfeito).toContain("executarReconciliacaoPix(false)");
    expect(corpoEfeito).not.toContain("executarReconciliacaoPix(true)");
    expect(corpoEfeito).not.toContain("alert(");
  });

  test("alert só é chamado dentro de blocos condicionados a `manual`, nunca incondicionalmente", () => {
    const corpo = fonte.slice(
      fonte.indexOf("const executarReconciliacaoPix = async"),
      fonte.indexOf("const reconciliarPixMercadoPago =")
    );
    const linhas = corpo.split("\n");
    const indicesComAlert = linhas.reduce<number[]>((acc, l, i) => (l.includes("alert(") ? [...acc, i] : acc), []);
    expect(indicesComAlert.length).toBeGreaterThan(0);
    for (const i of indicesComAlert) {
      // "manual" aparece na própria linha (alert de uma linha) ou na guarda
      // imediatamente acima (if (manual) {\n  alert(...) — várias linhas).
      const janela = linhas.slice(Math.max(0, i - 1), i + 1).join("\n");
      expect(janela).toMatch(/manual/);
    }
  });
});

describe("/pedidos — cadência adaptativa da auto-verificação (Guardião Pix)", () => {
  test("importa a cadência de pixAutoCheckConfig.ts — nenhuma constante mágica local de intervalo", () => {
    expect(fonte).toMatch(/from ["']@\/lib\/pixAutoCheckConfig["']/);
    expect(fonte).toContain("calcularIntervaloPorIdade");
    expect(fonte).toContain("aplicarJitter");
    expect(fonte).not.toContain("const INTERVALO_PIX_RAPIDO");
    expect(fonte).not.toContain("const INTERVALO_PIX_LENTO");
  });

  test("agenda o próximo ciclo usando calcularProximoIntervaloAutoVerificacaoPix (não um valor fixo)", () => {
    const chamadasSetTimeout = fonte.match(/setTimeout\(rodar,\s*([^)]+)\)/g) ?? [];
    expect(chamadasSetTimeout.length).toBeGreaterThan(0);
    for (const chamada of chamadasSetTimeout) {
      expect(chamada).toContain("intervalo");
    }
    expect(corpoEfeito).toContain("const intervalo = calcularProximoIntervaloAutoVerificacaoPix(pedidosRef.current, Date.now())");
  });

  test("sem nenhum Pix Mercado Pago pendente, usa PIX_AUTO_CHECK_INTERVAL_SEM_PENDENTE_MS", () => {
    const corpoFuncao = fonte.slice(
      fonte.indexOf("function calcularProximoIntervaloAutoVerificacaoPix"),
      fonte.indexOf("function calcularProximoIntervaloAutoVerificacaoPix") + 700
    );
    expect(corpoFuncao).toContain("if (pendentes.length === 0) return PIX_AUTO_CHECK_INTERVAL_SEM_PENDENTE_MS");
  });

  test("com Pix Mercado Pago pendente, usa o intervalo do mais urgente (calcularIntervaloPorIdade) com jitter", () => {
    const corpoFuncao = fonte.slice(
      fonte.indexOf("function calcularProximoIntervaloAutoVerificacaoPix"),
      fonte.indexOf("function calcularProximoIntervaloAutoVerificacaoPix") + 700
    );
    expect(corpoFuncao).toContain("calcularIntervaloPorIdade(");
    expect(corpoFuncao).toContain("aplicarJitter(Math.min(...intervalos))");
  });

  test("temPixMercadoPagoPendente usa o mesmo critério de elegibilidade do backend (provider mercadopago + providerPaymentId + não confirmado)", () => {
    const corpoFuncao = fonte.slice(
      fonte.indexOf("function temPixMercadoPagoPendente"),
      fonte.indexOf("function getActionLabel")
    );
    expect(corpoFuncao).toContain('p.pix?.provider === "mercadopago"');
    expect(corpoFuncao).toContain("!!p.pix?.providerPaymentId");
    expect(corpoFuncao).toContain('p.pix?.status !== "confirmado"');
    expect(corpoFuncao).toContain("p.pixConfirmado !== true");
  });

  test("temPixMercadoPagoPendente é uma leitura pura — nunca escreve pix.status/pixConfirmado nem chama fetch", () => {
    const corpoFuncao = fonte.slice(
      fonte.indexOf("function temPixMercadoPagoPendente"),
      fonte.indexOf("function getActionLabel")
    );
    expect(corpoFuncao).not.toContain("fetch(");
    expect(corpoFuncao).not.toMatch(/pixConfirmado\s*=/);
  });

  test("pedidosRef é mantido sincronizado com o state `pedidos` (lista sempre atual, sem recriar o loop a cada mudança)", () => {
    expect(fonte).toContain("const pedidosRef = useRef<Pedido[]>([])");
    expect(fonte).toContain("useEffect(() => { pedidosRef.current = pedidos }, [pedidos])");
  });

  test("o loop se reagenda sozinho (setTimeout recursivo via agendarProxima), não usa setInterval fixo", () => {
    expect(corpoEfeito).not.toContain("setInterval(");
    expect(corpoEfeito).toContain("setTimeout(rodar, intervalo)");
  });

  test("cancela o agendamento pendente ao desmontar/reavaliar (sem vazar timers)", () => {
    expect(corpoEfeito).toContain("cancelado = true");
    expect(corpoEfeito).toContain("if (timeoutId) clearTimeout(timeoutId)");
  });
});

describe("/pedidos — reentrância e resiliência da verificação de Pix Mercado Pago", () => {
  test("não roda uma verificação se outra já está em andamento (guard por ref, compartilhado manual/automático)", () => {
    const corpo = fonte.slice(
      fonte.indexOf("const executarReconciliacaoPix = async"),
      fonte.indexOf("const reconciliarPixMercadoPago =")
    );
    expect(corpo).toMatch(/if \(reconciliandoPixRef\.current\) return/);
    expect(corpo).toContain("reconciliandoPixRef.current = true");
    expect(corpo).toContain("reconciliandoPixRef.current = false");
  });

  test("guard usa useRef (não só state), para não ter condição de corrida entre closures do interval", () => {
    expect(fonte).toContain("const reconciliandoPixRef = useRef(false)");
  });

  test("quando confirmados > 0, recarrega a lista de pedidos (carregarPedidos)", () => {
    const corpo = fonte.slice(
      fonte.indexOf("const executarReconciliacaoPix = async"),
      fonte.indexOf("const reconciliarPixMercadoPago =")
    );
    expect(corpo).toContain('if (typeof data.confirmados === "number" && data.confirmados > 0) carregarPedidos()');
  });

  test("falha de rede ou resposta não-ok nunca lança exceção não tratada (try/catch envolve o fetch)", () => {
    const corpo = fonte.slice(
      fonte.indexOf("const executarReconciliacaoPix = async"),
      fonte.indexOf("const reconciliarPixMercadoPago =")
    );
    expect(corpo).toMatch(/try \{[\s\S]*fetch\("\/api\/admin\/mercadopago\/reconciliar-pix"[\s\S]*\} catch \{/);
  });

  test("erro de rede na auto-verificação não propaga alert (só quando manual)", () => {
    const corpo = fonte.slice(
      fonte.indexOf("const executarReconciliacaoPix = async"),
      fonte.indexOf("const reconciliarPixMercadoPago =")
    );
    const blocoCatch = corpo.slice(corpo.lastIndexOf("} catch {"));
    expect(blocoCatch).toContain("if (manual) alert(");
  });
});

describe("/pedidos — segurança: nenhuma confirmação acontece no frontend", () => {
  test("frontend só chama a rota protegida; não escreve pix.status/pixConfirmado diretamente a partir da verificação", () => {
    const corpo = fonte.slice(
      fonte.indexOf("const executarReconciliacaoPix = async"),
      fonte.indexOf("const reconciliarPixMercadoPago =")
    );
    expect(corpo).not.toMatch(/pixConfirmado:\s*true/);
    expect(corpo).not.toMatch(/status:\s*["']confirmado["']/);
  });

  test("não importa/altera src/lib/mercadoPagoReconciliacao.ts nem o serializador/gerador de Pix (patch fica só na tela)", () => {
    expect(fonte).not.toMatch(/from ["']@\/lib\/mercadoPagoReconciliacao["']/);
    expect(fonte).not.toContain("pixCopiaECola");
    expect(fonte).not.toContain("serializarPixCliente");
  });
});


describe("/pedidos — cronômetro individual da etapa NA RUA", () => {
  test("o timer da rua usa a hora oficial da etapa e o limite de 20 minutos", () => {
    expect(fonte).toContain('pedido.status === "saiu_entrega" ? idadeDaEtapaMinutos(pedido, now) : 0');
    expect(fonte).toContain('p.status === "saiu_entrega" ? LIMIAR_ENTREGA_MIN : 40');
    expect(fonte).toContain('p.status === "saiu_entrega" ? `Na rua há ${mins} min`');
  });

  test("a etapa e o relógio só mudam após confirmação do servidor; erro força nova leitura", () => {
    const corpo = fonte.slice(
      fonte.indexOf("const avancarStatus = async"),
      fonte.indexOf("// Resolução de uma pendência do gate")
    );
    expect(corpo).toContain("const estadoVisto = opcoes?.estadoVisto ?? estadoVistoDoPedido(pedido)");
    expect(corpo).toContain("statusAtualizadoEm: data.statusAtualizadoEm");
    expect(corpo.indexOf("setPedidos(prev")).toBeGreaterThan(corpo.indexOf("if (!r.ok)"));
    expect(corpo).toContain("void carregarPedidosCompleto(null)");
    expect(corpo).not.toContain("statusAtualizadoEmOtimista");
  });
});

describe("/pedidos — retorno de atualização", () => {
  test("Atualizar do aviso só relê pedidos, sem compensar entrega ou notificação", () => {
    const bloco = fonte.slice(fonte.indexOf("const consultarPedidoConfirmado = () =>"), fonte.indexOf("const escalonados ="));
    expect(bloco).toContain("void carregarPedidosCompleto(null)");
    expect(bloco).not.toContain("PATCH");
    expect(fonte).not.toContain("desfazerToast");
  });
});

describe("/pedidos — atalho de Acesso do Salão", () => {
  test("habilita o atalho do Salão na lateral sem abrir cadastro nem menu de gestão", () => {
    const blocoPanelShell = fonte.slice(fonte.indexOf("<PanelShell"), fonte.indexOf("<PanelShell") + 400);
    expect(blocoPanelShell).toContain("showSalaoNav");
    expect(fonte).not.toContain("AcessoSalaoDialog");
    expect(blocoPanelShell).not.toContain("showGestaoNav");
  });
});

describe("/pedidos — comanda do Salão como uma unidade operacional visual", () => {
  test("pagamento da comanda não é alterado no bilhete genérico da rodada", () => {
    const bloco = fonte.slice(fonte.indexOf("{/* Editar forma de pagamento"), fonte.indexOf("{/* Alterar status dropdown"));
    expect(bloco).toContain("!p.comandaId");
    expect(bloco).toContain("pagamento !== PAGAMENTO_SALAO_EM_ABERTO");
  });

  test("renderiza um único CTA operacional no rodapé da comanda", () => {
    expect(fonte).toContain("selecionarProximaAcaoFamilia")
    const avulso = fonte.indexOf("{!familiaSalao ? (")
    const fimResumo = fonte.indexOf("                  />", avulso)
    const fimArtigo = fonte.indexOf("</article>", fimResumo)
    expect(fonte.slice(avulso, fimResumo)).toContain("acionarEtapaPrincipal(pedido)")
    expect(fonte.slice(fimResumo, fimArtigo)).not.toContain("acionarEtapaPrincipal")
    expect(fonte).toContain("ultimaDaFamilia && familiaSalao && alvoAcaoFamilia && alvoScFamilia")
  })

  test("o CTA unificado avança somente a rodada-alvo, nunca a família em lote", () => {
    expect(fonte).toContain("acionarEtapaPrincipal(alvoAcaoFamilia)")
    expect(fonte).not.toContain("familiaSalao.forEach(avancarStatus")
    expect(fonte).not.toContain("Promise.all(familiaSalao")
  })

  test("mantém status, valor, itens e tempo próprios em cada rodada", () => {
    expect(fonte).toContain("pedido.rodadaNumero === 1 ? \"Pedido inicial\"")
    expect(fonte).toContain("R${pedido.total.toFixed(2).replace(\".\", \",\")}")
    expect(fonte).toContain("{timerMins}m")
  })
})


describe("/pedidos — controle do WhatsApp exige interação explícita", () => {
  test("parâmetro de URL não causa pausa automática", () => {
    expect(fonte).not.toContain('params.get("acao")');
    expect(fonte).not.toContain('acaoParam === "pausar"');
  });

  test("toggle envia a origem identificada sem perder o botão operacional", () => {
    expect(fonte).toContain("<ControleWhatsAppPedidos onRoboNovo={aoSaberRoboNovo} />");
    expect(fonte).not.toContain('fetch("/api/bot-status"');
  });
});

describe("/pedidos — prévia fictícia local sem login", () => {
  test("prévia semeia pedidos fictícios e nunca carrega da API", () => {
    expect(fonte).toContain("previaFicticiaLocalNaUrlAtual()");
    expect(fonte).toContain("pedidosPainelPreviaFicticia() as Pedido[]");
    const completa = fonte.slice(fonte.indexOf("const carregarPedidosCompleto"), fonte.indexOf("const carregarPedidos ="));
    expect(completa).toContain("if (previaFicticia) return");
    expect(completa.indexOf("if (previaFicticia) return")).toBeLessThan(completa.indexOf('fetch("/api/orders?operacional=true"'));
    // Sem prévia, não autenticado continua indo para o login real.
    expect(fonte).toContain('router.push("/login?callbackUrl=/pedidos")');
  });

  test("ações e robô/WhatsApp ficam bloqueados na prévia", () => {
    expect(fonte).toContain("{!previaFicticia && <ControleWhatsAppPedidos");
    expect(fonte).toContain("{!previaFicticia && <RoboNovoModal />}");
    expect(fonte).toContain("{!previaFicticia && <AtualizacaoAutomatica />}");
    expect(fonte).toContain("{!previaFicticia && limpezaOperacionalAtiva()");
    const avancar = fonte.slice(fonte.indexOf("const avancarStatus"), fonte.indexOf("async function carregarEntregadores"));
    expect(avancar).toContain("if (previaFicticia)");
    expect(avancar.indexOf("if (previaFicticia)")).toBeLessThan(avancar.indexOf('fetch("/api/orders"'));
  });

  test("sem banner/nome de prévia fictícia na tela do painel", () => {
    expect(fonte).not.toContain("AVISO_PREVIA_FICTICIA");
  });
});

describe("/pedidos — cancelado em vermelho suave (main PR #680, layout local preservado)", () => {
  test("cancelado é informação: cor suave comum, zero na cor normal, botão de cancelar segue danger", () => {
    expect(fonte).toContain('import { COR_CANCELADO } from "@/lib/corCancelado"');
    expect(fonte).toContain("cancelado:    { accent: COR_CANCELADO.texto");
    expect(fonte).toContain("cardBg: COR_CANCELADO.fundo");
    expect(fonte).toContain('btnBg: "var(--danger)"');
    expect(fonte).toContain('const semCancelados = cancelados && s.count === 0');
    expect(fonte).toContain('color: semCancelados ? "var(--foreground-secondary)" : sc.accent');
    expect(fonte).toContain("if (isCanceled) rowBorder = COR_CANCELADO.borda");
  });
});
