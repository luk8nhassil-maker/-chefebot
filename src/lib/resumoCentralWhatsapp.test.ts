import { describe, expect, test } from "vitest";
import { detalharCentral, resumirCentral, type SinalGeral, type SnapshotMonitor } from "./resumoCentralWhatsapp";

const AGORA = Date.parse("2027-01-01T23:26:00Z");
const MIN = 60_000;
const DIA = 24 * 60 * MIN;
const SINAL_OK: SinalGeral = { nivel: "ok", titulo: "WhatsApp funcionando", acao: null, itens: [] };

type Mudancas = {
  metrics?: Partial<NonNullable<SnapshotMonitor["metrics"]>> | null;
  health?: Partial<SnapshotMonitor["health"]>;
  incidents?: SnapshotMonitor["incidents"];
  historyRead?: boolean; mode?: SnapshotMonitor["mode"];
};
// Mesmos números lidos na loja em 01/01/2027.
function foto(m: Mudancas = {}): SnapshotMonitor {
  return {
    checkedAt: AGORA, stage: 1, mode: m.mode ?? "canary", since: Date.parse("2026-10-17T21:55:37Z"),
    metrics: m.metrics === null ? null : { pending: 0, inFlight: 0, ambiguous: 0, unresolved: 0, queued: 45, accepted: 43, failed: 1, recovered: 1, closedCanaryNoRetry: 1, oldestWaitingMs: null, ...m.metrics },
    incidents: m.incidents ?? [],
    diagnostics: { acceptedCounter: "available", canaryOutbox: "not_linked", historyRead: m.historyRead ?? true },
    health: { redis: "ok", evolution: "connected", qstash: "configured_not_verified", qstashMissing: [], qstashScheduleVerified: false, lastSignedWorkerSuccessAt: AGORA - 2 * MIN, ...m.health },
  } as unknown as SnapshotMonitor;
}
const linha = (r: ReturnType<typeof resumirCentral>, nome: string) => r.itens.find((i) => i.nome === nome)!;
const falha = (at: number) => ({ state: "failed", at, reason: "http_error", statusHttp: 400 });

describe("resumo da Central WhatsApp", () => {
  test("loja normal fica verde e ainda mostra a falha antiga", () => {
    const r = resumirCentral(foto(), SINAL_OK, AGORA);
    expect(r).toMatchObject({ nivel: "ok", titulo: "Está tudo bem com o WhatsApp", acao: null });
    expect(linha(r, "Na fila").texto).toBe("Nenhuma mensagem parada");
    expect(linha(r, "Falhas").texto).toBe("Nenhuma nos últimos 7 dias. Desde 17/10: 1 no total.");
    expect(linha(r, "Conferência automática").texto).toContain("Rodou há 2 minutos");
  });

  test("mensagem parada é problema; mensagem saindo agora não é", () => {
    const parada = resumirCentral(foto({ metrics: { pending: 2, oldestWaitingMs: 8 * MIN } }), SINAL_OK, AGORA);
    expect(parada).toMatchObject({ nivel: "problema", titulo: "Tem 2 mensagens paradas na fila" });
    const saindo = resumirCentral(foto({ metrics: { pending: 1, oldestWaitingMs: 5_000 } }), SINAL_OK, AGORA);
    expect(saindo.nivel).toBe("ok");
    expect(linha(saindo, "Na fila").texto).toBe("1 mensagem saindo agora");
  });

  test("pendente com a conferência parada é problema mesmo sem idade medida", () => {
    const r = resumirCentral(foto({ metrics: { pending: 1 }, health: { lastSignedWorkerSuccessAt: AGORA - 20 * MIN } }), SINAL_OK, AGORA);
    expect(r.nivel).toBe("problema");
  });

  test("falha recente avisa; falha de 3 dias aparece sem alarmar", () => {
    const hoje = resumirCentral(foto({ incidents: [falha(AGORA - 60 * MIN)] }), SINAL_OK, AGORA);
    expect(hoje).toMatchObject({ nivel: "atencao", titulo: "1 mensagem não saiu nas últimas 24 horas" });
    const antes = resumirCentral(foto({ incidents: [falha(AGORA - 3 * DIA)] }), SINAL_OK, AGORA);
    expect(antes.nivel).toBe("ok");
    expect(linha(antes, "Falhas").texto).toContain("Nos últimos 7 dias: 1");
  });

  test.each<[string, Mudancas, SinalGeral | null]>([
    ["fila ilegível", { metrics: null }, SINAL_OK],
    ["histórico ilegível", { historyRead: false }, SINAL_OK],
    ["Evolution não conferida", { health: { evolution: "unverified" } }, SINAL_OK],
    ["Evolution desconectada", { health: { evolution: "disconnected" } }, SINAL_OK],
    ["sinal geral indisponível", {}, null],
    ["conferência parada", { health: { lastSignedWorkerSuccessAt: AGORA - 20 * MIN } }, SINAL_OK],
    ["conferência sem registro", { health: { lastSignedWorkerSuccessAt: null } }, SINAL_OK],
    ["QStash sem configuração", { health: { qstash: "missing_configuration" } }, SINAL_OK],
    ["resultado incerto", { metrics: { ambiguous: 1 } }, SINAL_OK],
    ["fila ligada para todos cedo demais", { mode: "all" }, SINAL_OK],
  ])("nunca fica verde: %s", (_nome, mudancas, sinal) => {
    const r = resumirCentral(foto(mudancas), sinal, AGORA);
    expect(r.nivel).not.toBe("ok");
    expect(r.acao).toBeTruthy();
  });

  test("problema de entrega visto pelo sinal geral aparece aqui também", () => {
    const sinal: SinalGeral = { nivel: "problema", titulo: "As mensagens não estão chegando nos clientes", acao: "Responda pelo celular.", itens: [{ nome: "Mensagens chegando no cliente", nivel: "problema", texto: "Android 0 de 5" }] };
    expect(resumirCentral(foto(), sinal, AGORA)).toMatchObject({ nivel: "problema", titulo: sinal.titulo, acao: sinal.acao });
  });

  test("leitura velha não continua verde", () => {
    expect(resumirCentral(foto(), SINAL_OK, AGORA + 10 * MIN)).toMatchObject({ nivel: "atencao", titulo: "Estes dados estão velhos" });
  });
});

describe("detalhes da Central WhatsApp", () => {
  test("a soma fecha com o total que entrou na fila", () => {
    const d = detalharCentral(foto());
    expect(d.contagem.map((c) => [c.nome, c.valor])).toEqual([["Enviadas", 43], ["Não saíram", 1], ["Canceladas", 1]]);
    expect(d.desde).toBe("17/10");
  });
  test("serviços seguem o estado real", () => {
    expect(detalharCentral(foto()).servicos.every((s) => s.nivel === "ok" && s.estado === "Funcionando")).toBe(true);
    const ruim = detalharCentral(foto({ health: { evolution: "disconnected", redis: "down", lastSignedWorkerSuccessAt: null } }));
    expect(ruim.servicos.map((s) => s.nivel)).toEqual(["problema", "problema", "atencao"]);
  });
  test("sem leitura não inventa números; falha leva o código do suporte", () => {
    expect(detalharCentral(foto({ metrics: null })).contagem).toEqual([]);
    expect(detalharCentral(foto({ incidents: [falha(AGORA)] })).falhas[0]).toMatchObject({ texto: "A mensagem não saiu", codigo: "http_error 400" });
  });
});
