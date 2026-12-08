import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { request } from "node:http";
import { randomUUID } from "node:crypto";

const ativo = process.env.CHEFEBOT_AVISO_ROTA_REDIS === "1";
describe.skipIf(!ativo)("aviso de rota com Redis descartável e transporte simulado", () => {
  beforeEach(() => {
    if (process.env.KV_REST_API_URL !== "http://127.0.0.1:18829" || process.env.KV_REST_API_TOKEN !== "qa-rota-outbox-only") {
      throw new Error("Banco de teste isolado obrigatório.");
    }
    vi.stubGlobal("fetch", async (input: string | URL, init?: RequestInit) => {
      const url = new URL(input);
      if (url.origin !== "http://127.0.0.1:18829") throw new Error("Rede externa bloqueada.");
      return new Promise<Response>((resolve, reject) => {
        const req = request(url, { method: init?.method, headers: Object.fromEntries(new Headers(init?.headers)) }, res => {
          const chunks: Buffer[] = [];
          res.on("data", b => chunks.push(Buffer.from(b)));
          res.on("end", () => resolve(new Response(Buffer.concat(chunks), { status: res.statusCode, headers: res.headers as HeadersInit })));
        });
        req.on("error", reject);
        req.end(typeof init?.body === "string" ? init.body : undefined);
      });
    });
  });
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  async function cenario(sufixo: string) {
    const { redis } = await import("./redis");
    const outbox = await import("./whatsappOutbox");
    const entregadorId = `teste-ent-${sufixo}`, pedidoId = `teste-ped-${sufixo}`, phone = `559890000000${sufixo === "retry" ? "1" : sufixo === "troca" ? "2" : "3"}`;
    await redis.set("pedidos", [{ id: pedidoId, entregador: { id: entregadorId }, status: "saiu_entrega", tipoEntrega: "delivery", telefone: phone }]);
    await redis.set(`entregador:pedidos:${entregadorId}`, [{ pedidoId, status: "em_rota", avisarAoIniciarRota: true, avisoInicioRotaOutbox: true }]);
    const chaveAtiva = `entregador:rota-gps-ativa:${entregadorId}`;
    const sessaoId = randomUUID();
    await redis.set(chaveAtiva, { pedidoId, iniciouEm: Date.now(), sessaoId });
    const enfileirar = (telefone = phone) => outbox.enfileirarMensagemWhatsapp({
      phone: telefone, text: "teste isolado", idempotencyKey: `fixture-rota:${pedidoId}`, inicioRota: { pedidoId, entregadorId },
    });
    return { ...outbox, redis, enfileirar, chaveAtiva, phone };
  }

  it("429 explicitamente recusado é reagendado; timeout incerto não é reenviado", async () => {
    const { enfileirar, processarFilaWhatsapp, obterJobWhatsapp, enfileirarMensagemWhatsapp, phone } = await cenario("retry");
    const { jobId } = await enfileirar();
    expect((await enfileirar()).jobId).toBe(jobId);
    const executor = vi.fn()
      .mockResolvedValueOnce({ ok: false, statusHttp: 429, motivo: "http_429", latenciaMs: 0, tentativas: 1 })
      .mockResolvedValueOnce({ ok: false, motivo: "timeout", latenciaMs: 0, tentativas: 1 });
    await processarFilaWhatsapp(executor, 1, 1, jobId);
    expect((await obterJobWhatsapp(jobId))?.state).toBe("pending");
    await processarFilaWhatsapp(executor, 1, 1, jobId);
    expect(executor).toHaveBeenCalledTimes(1);
    const agora = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(agora + 31_000);
    await processarFilaWhatsapp(executor, 1, 1, jobId);
    expect((await obterJobWhatsapp(jobId))?.state).toBe("ambiguous");
    expect((await enfileirar()).jobId).toBe(jobId);
    await processarFilaWhatsapp(executor, 1, 1, jobId);
    expect(executor).toHaveBeenCalledTimes(2);
    const seguinte = await enfileirarMensagemWhatsapp({ phone, text: "mensagem posterior legítima" });
    const sucesso = vi.fn(async () => ({ ok: true, statusHttp: 200, latenciaMs: 0, tentativas: 1 }));
    await processarFilaWhatsapp(sucesso, 1, 1, seguinte.jobId);
    expect((await obterJobWhatsapp(seguinte.jobId))?.state).toBe("delivered");
  });

  it("não entrega a número diferente nem após rota encerrada", async () => {
    const { enfileirar, processarFilaWhatsapp, obterJobWhatsapp, redis, chaveAtiva, phone } = await cenario("troca");
    const { jobId } = await enfileirar("5598911111111");
    const executor = vi.fn();
    await processarFilaWhatsapp(executor, 1, 1, jobId);
    expect((await obterJobWhatsapp(jobId))?.state).toBe("suppressed");
    const valido = await enfileirar(phone);
    await redis.del(chaveAtiva);
    await processarFilaWhatsapp(executor, 1, 1, valido.jobId);
    expect((await obterJobWhatsapp(valido.jobId))?.state).toBe("suppressed");
    expect(executor).not.toHaveBeenCalled();
  });

  it("reserva exatamente o job solicitado e não reenvia em chamadas concorrentes", async () => {
    const { enfileirar, enfileirarMensagemWhatsapp, processarFilaWhatsapp, obterJobWhatsapp } = await cenario("concorrencia");
    const outra = await enfileirarMensagemWhatsapp({ phone: "5598990000000", text: "outra conversa" });
    const { jobId } = await enfileirar();
    const executor = vi.fn(async () => ({ ok: true, statusHttp: 200, latenciaMs: 0, tentativas: 1 }));
    await Promise.all([processarFilaWhatsapp(executor, 1, 1, jobId), processarFilaWhatsapp(executor, 1, 1, jobId)]);
    expect(executor).toHaveBeenCalledTimes(1);
    expect((await obterJobWhatsapp(jobId))?.state).toBe("delivered");
    expect((await obterJobWhatsapp(outra.jobId))?.state).toBe("pending");
  });
});
