import { describe, expect, it } from "vitest";
import { explicarDuvida, explicarRecusaTeste, motivoFalha, proximaConsulta, testeEmAberto, testeMaisNovo, resumirTecnico, resumirTeste, type DadosTecnico, type Teste } from "./resumoWhatsappTecnico";

const agora = 1_800_000_000_000;
const dados = (muda: Partial<DadosTecnico> = {}): DadosTecnico => ({
  providerConfigured: true, providerConnectionState: { estado: "open" },
  webhookConfigured: { urlConfigurada: "x", apontaParaProducao: true, eventosOk: true },
  inboundLastSeenAt: agora, outboundLastSuccessAt: agora, botGlobalEnabled: true,
  canaryPhoneConfigured: true, canaryPhoneMascarado: "55*******00", manualConversation: false, canary: null,
  quarantine: { total: 0, lastCanaryHasJobId: false, items: [] }, ...muda,
});
const teste = (muda: Partial<Teste> = {}): Teste => ({ token: "AB12", phoneMascarado: "x", state: "outbound_sent", createdAt: agora, expiresAt: agora + 600_000, ...muda });

describe("resumirTecnico", () => {
  it("pronto só com conexão, entrada e robô conferidos", () => {
    expect(resumirTecnico(dados())).toMatchObject({ nivel: "ok", titulo: "O WhatsApp está pronto", acao: null });
  });
  it.each<[string, Partial<DadosTecnico>, string]>([
    ["sem configuração", { providerConfigured: false, providerConnectionState: { erro: "provider_not_configured" } }, "problema"],
    ["sem leitura da conexão", { providerConnectionState: { erro: "falha_ao_consultar" } }, "atencao"],
    ["estado vazio", { providerConnectionState: {} }, "atencao"],
    ["desconectado", { providerConnectionState: { estado: "close" } }, "problema"],
    ["outro endereço", { webhookConfigured: { apontaParaProducao: false, eventosOk: true } }, "problema"],
    ["sem leitura da entrada", { webhookConfigured: { erro: "falha_ao_consultar" } }, "atencao"],
    ["robô sem leitura", { botGlobalEnabled: null }, "atencao"],
    ["robô pausado", { botGlobalEnabled: false }, "atencao"],
    ["dúvida sem leitura", { quarantine: { total: -1, lastCanaryHasJobId: false, items: [] } }, "atencao"],
    ["mensagem com dúvida", { quarantine: { total: 2, lastCanaryHasJobId: false, items: [] } }, "atencao"],
  ])("%s não fica verde", (_, muda, nivel) => {
    const r = resumirTecnico(dados(muda));
    expect(r.nivel).toBe(nivel);
    expect(r.acao).toBeTruthy();
  });
});

describe("resumirTeste", () => {
  it.each<[string, Partial<Teste>, string, string[]]>([
    ["enviado", { outboundAt: agora }, "Falta responder no celular", ["ok", "atencao", "atencao"]],
    ["enviando", { state: "created" }, "O teste está sendo enviado", ["atencao", "atencao", "atencao"]],
    ["falhou", { state: "outbound_failed", outboundError: "http_400_numero_nao_registrado" }, "A mensagem de teste não saiu", ["problema", "atencao", "atencao"]],
    ["venceu", { state: "expired", outboundAt: agora }, "O teste venceu sem resposta", ["ok", "atencao", "atencao"]],
    ["venceu depois de responder", { state: "expired", outboundAt: agora, inboundAt: agora }, "O teste não terminou a tempo", ["ok", "ok", "atencao"]],
    ["confirmação falhou", { state: "acknowledgement_failed" }, "O robô recebeu, mas não conseguiu confirmar", ["ok", "ok", "problema"]],
    ["completo", { state: "roundtrip_ok" }, "Deu certo: o robô enviou e recebeu", ["ok", "ok", "ok"]],
  ])("%s", (_, muda, titulo, passos) => {
    const r = resumirTeste(teste(muda), agora);
    expect(r.titulo).toBe(titulo);
    expect(r.passos.map((p) => p.nivel)).toEqual(passos);
    expect(r.nivel === "ok").toBe(muda.state === "roundtrip_ok");
  });
  it("prazo vencido com a tela aberta não pede mais resposta", () => {
    expect(resumirTeste(teste({ outboundAt: agora }), agora + 700_000).titulo).toBe("O teste venceu sem resposta");
  });
});

it("frases do botão dizem se algo foi enviado, sem termo técnico", () => {
  expect(explicarRecusaTeste(429, 130)).toBe("Espere 3 minutos para fazer outro teste. Nada foi enviado.");
  for (const s of [401, 403, 409, 429, 503]) expect(explicarRecusaTeste(s)).toContain("Nada foi enviado");
  expect(explicarRecusaTeste(500)).toContain("Não sei");
  expect(motivoFalha("codigo_novo")).toBe("O WhatsApp não confirmou o envio.");
});

it("dúvida guarda todas as marcações no código do suporte", () => {
  const i = { hasJob: true, state: "ambiguous", leaseRecovery: true, linkedToLastCanary: false, sameAuthorizedPhone: false, exactCanaryText: false, canaryDedupe: false, withinLastTestWindow: false, olderThan20Min: true };
  expect(explicarDuvida(i)).toEqual({ texto: "Foi para outro número, pode ser de cliente, há mais de 20 minutos", codigo: "ambiguous SSNNNNNS" });
});

it("acompanha só enquanto o teste pode mudar, e nunca volta um passo", () => {
  const t = (state: Teste["state"], revision: number, token = "CBTEST-AAAA", createdAt = 1): Teste => ({ token, phoneMascarado: "", state, createdAt, expiresAt: 2, revision });
  expect((["created", "outbound_sent", "inbound_received", "acknowledgement_sent", "outbound_failed", "acknowledgement_failed", "roundtrip_ok", "expired"] as const).filter((s) => testeEmAberto(t(s, 1)))).toHaveLength(4);
  expect(testeEmAberto(null)).toBe(false);
  expect(testeMaisNovo(t("roundtrip_ok", 4), t("outbound_sent", 1))?.state).toBe("roundtrip_ok");
  expect(testeMaisNovo(t("roundtrip_ok", 4), t("created", 0, "CBTEST-BBBB", 9))?.token).toBe("CBTEST-BBBB");
  expect([0, 119_000, 120_000, 15 * 60_000].map(proximaConsulta)).toEqual([3000, 3000, 10_000, null]);
});
