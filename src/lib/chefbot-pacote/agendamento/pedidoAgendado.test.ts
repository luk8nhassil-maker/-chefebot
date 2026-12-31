import { describe, expect, it, vi } from "vitest";
import {
  cancelarAgendamento,
  criarAgendamento,
  dispararVencidos,
  normalizarISO,
  remarcarAgendamento,
  RepositorioAgendadosMemoria,
  rotuloEstadoAgendado,
  type PedidoAgendado,
} from "./pedidoAgendado";

const AGORA = "2026-12-31T18:00:00.000Z"; // 15:00 local
const HORA = "2027-01-02T22:30:00.000Z"; // 02/01 19:30 local

function agendado(id: string, para = HORA): PedidoAgendado<{ itens: string[] }> {
  return {
    id,
    agendadoParaISO: para,
    tipoEntrega: "delivery",
    payload: { itens: ["Pizza"] },
    estado: "agendado",
    criadoEmISO: AGORA,
  };
}

describe("disparo na hora certa, sem duplicar", () => {
  it("não dispara antes da hora; dispara na hora e marca disparado", async () => {
    const repo = new RepositorioAgendadosMemoria();
    await repo.salvar(agendado("a1"));
    const enviar = vi.fn(async () => ({ pedidoCozinhaId: "p1" }));

    const cedo = await dispararVencidos({
      repositorio: repo, despachante: { enviarParaCozinha: enviar }, agoraISO: AGORA,
    });
    expect(cedo).toEqual([]);
    expect(enviar).not.toHaveBeenCalled();

    const naHora = await dispararVencidos({
      repositorio: repo, despachante: { enviarParaCozinha: enviar }, agoraISO: HORA,
    });
    expect(naHora).toEqual([{ id: "a1", resultado: "disparado", pedidoCozinhaId: "p1" }]);
    expect(enviar).toHaveBeenCalledWith(
      expect.objectContaining({ id: "a1" }),
      "agendamento:a1",
    );
    expect(await repo.buscar("a1")).toMatchObject({
      estado: "disparado", pedidoCozinhaId: "p1", disparadoEmISO: HORA,
    });
  });

  it("rodar de novo não duplica (idempotente)", async () => {
    const repo = new RepositorioAgendadosMemoria();
    await repo.salvar(agendado("a1"));
    const enviar = vi.fn(async () => ({ pedidoCozinhaId: "p1" }));
    const opcoes = {
      repositorio: repo, despachante: { enviarParaCozinha: enviar }, agoraISO: HORA,
    };
    await dispararVencidos(opcoes);
    const segunda = await dispararVencidos(opcoes);
    expect(segunda).toEqual([]);
    expect(enviar).toHaveBeenCalledTimes(1);
  });

  it("dois agendadores ao mesmo tempo: só um envia pra cozinha", async () => {
    const repo = new RepositorioAgendadosMemoria();
    await repo.salvar(agendado("a1"));
    const enviar = vi.fn(async () => ({ pedidoCozinhaId: "p1" }));
    const opcoes = {
      repositorio: repo, despachante: { enviarParaCozinha: enviar }, agoraISO: HORA,
    };
    const [r1, r2] = await Promise.all([dispararVencidos(opcoes), dispararVencidos(opcoes)]);
    expect(enviar).toHaveBeenCalledTimes(1);
    const resultados = [...r1, ...r2].map((r) => r.resultado).sort();
    expect(resultados).toContain("disparado");
  });

  it("falha no envio volta pra fila e a próxima rodada tenta com a mesma chave", async () => {
    const repo = new RepositorioAgendadosMemoria();
    await repo.salvar(agendado("a1"));
    const enviar = vi
      .fn()
      .mockRejectedValueOnce(new Error("cozinha fora do ar"))
      .mockResolvedValueOnce({ pedidoCozinhaId: "p1" });
    const opcoes = {
      repositorio: repo, despachante: { enviarParaCozinha: enviar }, agoraISO: HORA,
    };
    const primeira = await dispararVencidos(opcoes);
    expect(primeira).toMatchObject([{ id: "a1", resultado: "falhou" }]);
    expect((await repo.buscar("a1"))?.estado).toBe("agendado");

    const segunda = await dispararVencidos(opcoes);
    expect(segunda).toMatchObject([{ id: "a1", resultado: "disparado" }]);
    expect(enviar.mock.calls[0][1]).toBe("agendamento:a1");
    expect(enviar.mock.calls[1][1]).toBe("agendamento:a1");
  });

  it("antecedência de cozinha configurável e gancho podeDisparar segura sem cancelar", async () => {
    const repo = new RepositorioAgendadosMemoria();
    await repo.salvar(agendado("a1"));
    const enviar = vi.fn(async () => ({ pedidoCozinhaId: "p1" }));
    const meiaHoraAntes = "2027-01-02T22:00:00.000Z";

    const segurado = await dispararVencidos({
      repositorio: repo,
      despachante: { enviarParaCozinha: enviar },
      agoraISO: meiaHoraAntes,
      antecedenciaCozinhaMin: 30,
      podeDisparar: () => "Pix pendente",
    });
    expect(segurado).toEqual([{ id: "a1", resultado: "segurado", motivo: "Pix pendente" }]);
    expect(enviar).not.toHaveBeenCalled();
    expect((await repo.buscar("a1"))?.estado).toBe("agendado");

    const liberado = await dispararVencidos({
      repositorio: repo,
      despachante: { enviarParaCozinha: enviar },
      agoraISO: meiaHoraAntes,
      antecedenciaCozinhaMin: 30,
    });
    expect(liberado).toMatchObject([{ id: "a1", resultado: "disparado" }]);
  });

  it("cancelado não dispara", async () => {
    const repo = new RepositorioAgendadosMemoria();
    await repo.salvar(agendado("a1"));
    await cancelarAgendamento(repo, "a1", AGORA);
    const enviar = vi.fn(async () => ({ pedidoCozinhaId: "p1" }));
    const r = await dispararVencidos({
      repositorio: repo, despachante: { enviarParaCozinha: enviar }, agoraISO: HORA,
    });
    expect(r).toEqual([]);
    expect(enviar).not.toHaveBeenCalled();
  });
});

describe("cancelar/mudar antes (gancho área 5)", () => {
  it("cancela antes de disparar", async () => {
    const repo = new RepositorioAgendadosMemoria();
    await repo.salvar(agendado("a1"));
    expect(await cancelarAgendamento(repo, "a1", AGORA)).toEqual({ ok: true });
    expect(await repo.buscar("a1")).toMatchObject({
      estado: "cancelado", canceladoEmISO: AGORA,
    });
    expect(await cancelarAgendamento(repo, "a1", AGORA)).toMatchObject({
      ok: false, erro: "ja_cancelado",
    });
  });

  it("já na cozinha: não cancela aqui, avisa a área 5", async () => {
    const repo = new RepositorioAgendadosMemoria();
    await repo.salvar({ ...agendado("a1"), estado: "disparado" });
    const avisar = vi.fn();
    const r = await cancelarAgendamento(repo, "a1", AGORA, avisar);
    expect(r).toMatchObject({ ok: false, erro: "ja_na_cozinha" });
    expect(avisar).toHaveBeenCalledWith({
      id: "a1", acao: "cancelar", motivo: "ja_na_cozinha",
    });
  });

  it("remarca antes de disparar, passando pela validação; horário recusado não muda", async () => {
    const repo = new RepositorioAgendadosMemoria();
    await repo.salvar(agendado("a1"));
    const validar = (iso: string) =>
      iso > AGORA ? { ok: true as const } : { ok: false as const, mensagem: "já passou" };

    const recusado = await remarcarAgendamento(repo, "a1", AGORA, validar);
    expect(recusado).toMatchObject({ ok: false, erro: "horario_recusado" });
    expect((await repo.buscar("a1"))?.agendadoParaISO).toBe(HORA);

    const novo = "2027-01-03T22:30:00.000Z";
    expect(await remarcarAgendamento(repo, "a1", novo, validar)).toEqual({
      ok: true, agendadoParaISO: novo,
    });
    expect((await repo.buscar("a1"))?.agendadoParaISO).toBe(novo);
  });

  it("remarcar já disparado avisa a área 5", async () => {
    const repo = new RepositorioAgendadosMemoria();
    await repo.salvar({ ...agendado("a1"), estado: "disparado" });
    const avisar = vi.fn();
    const r = await remarcarAgendamento(
      repo, "a1", "2027-01-03T22:30:00.000Z", () => ({ ok: true }), avisar,
    );
    expect(r).toMatchObject({ ok: false, erro: "ja_na_cozinha" });
    expect(avisar).toHaveBeenCalledWith({
      id: "a1", acao: "remarcar", motivo: "ja_na_cozinha",
    });
  });
});

describe("estado visível", () => {
  it("rótulo em palavras simples, hora local da loja", () => {
    expect(rotuloEstadoAgendado(agendado("a1"))).toContain("Agendado para");
    expect(rotuloEstadoAgendado(agendado("a1"))).toContain("02/01");
    expect(rotuloEstadoAgendado(agendado("a1"))).toContain("19:30");
    expect(rotuloEstadoAgendado({ ...agendado("a1"), estado: "disparado" })).toContain(
      "Entrou na cozinha",
    );
    expect(rotuloEstadoAgendado({ ...agendado("a1"), estado: "cancelado" })).toContain(
      "cancelado",
    );
  });
});

describe("auditoria: lease/recuperação do disparando travado (item 1)", () => {
  it("crash após reivindicar: lease vencido recupera e dispara 1 vez só", async () => {
    const repo = new RepositorioAgendadosMemoria();
    // Processo reivindicou 10 min antes da hora e caiu (nunca concluiu).
    await repo.salvar({
      ...agendado("a1"),
      estado: "disparando",
      reivindicacao: "token-morto",
      reivindicadoEmISO: "2027-01-02T22:20:00.000Z",
    });
    const enviar = vi.fn(async () => ({ pedidoCozinhaId: "p1" }));
    const opcoes = {
      repositorio: repo, despachante: { enviarParaCozinha: enviar }, agoraISO: HORA,
    };
    const r = await dispararVencidos(opcoes);
    expect(r).toEqual([{ id: "a1", resultado: "disparado", pedidoCozinhaId: "p1" }]);
    expect(enviar).toHaveBeenCalledTimes(1);
    expect(enviar).toHaveBeenCalledWith(expect.anything(), "agendamento:a1");
    expect((await repo.buscar("a1"))?.estado).toBe("disparado");

    const segunda = await dispararVencidos(opcoes);
    expect(segunda).toEqual([]);
    expect(enviar).toHaveBeenCalledTimes(1);
  });

  it("lease ainda válido não recupera nem duplica; vencido, dispara", async () => {
    const repo = new RepositorioAgendadosMemoria();
    await repo.salvar({
      ...agendado("a1"),
      estado: "disparando",
      reivindicacao: "token-vivo",
      reivindicadoEmISO: "2027-01-02T22:29:00.000Z", // 1 min atrás
    });
    const enviar = vi.fn(async () => ({ pedidoCozinhaId: "p1" }));
    const cedo = await dispararVencidos({
      repositorio: repo, despachante: { enviarParaCozinha: enviar }, agoraISO: HORA,
    });
    expect(cedo).toEqual([]);
    expect(enviar).not.toHaveBeenCalled();
    expect((await repo.buscar("a1"))?.estado).toBe("disparando");

    const depois = await dispararVencidos({
      repositorio: repo,
      despachante: { enviarParaCozinha: enviar },
      agoraISO: "2027-01-02T22:40:00.000Z", // lease de 5 min vencido
    });
    expect(depois).toMatchObject([{ id: "a1", resultado: "disparado" }]);
    expect(enviar).toHaveBeenCalledTimes(1);
  });

  it("disparando antigo sem hora de reivindicação também recupera", async () => {
    const repo = new RepositorioAgendadosMemoria();
    await repo.salvar({ ...agendado("a1"), estado: "disparando", reivindicacao: "x" });
    const enviar = vi.fn(async () => ({ pedidoCozinhaId: "p1" }));
    const r = await dispararVencidos({
      repositorio: repo, despachante: { enviarParaCozinha: enviar }, agoraISO: HORA,
    });
    expect(r).toMatchObject([{ id: "a1", resultado: "disparado" }]);
  });

  it("cancelar disparando com lease vencido cancela de verdade; lease válido vai pra área 5", async () => {
    const repo = new RepositorioAgendadosMemoria();
    await repo.salvar({
      ...agendado("travado"),
      estado: "disparando",
      reivindicacao: "morto",
      reivindicadoEmISO: "2027-01-02T22:00:00.000Z",
    });
    await repo.salvar({
      ...agendado("vivo"),
      estado: "disparando",
      reivindicacao: "vivo",
      reivindicadoEmISO: "2027-01-02T22:29:00.000Z",
    });
    expect(await cancelarAgendamento(repo, "travado", HORA)).toEqual({ ok: true });
    expect((await repo.buscar("travado"))?.estado).toBe("cancelado");
    expect(await cancelarAgendamento(repo, "vivo", HORA)).toMatchObject({
      ok: false, erro: "ja_na_cozinha",
    });
  });

  it("gravar 'disparado' falhando não finge sucesso; lease redispara com a mesma chave", async () => {
    class RepoFalhaUmaVez extends RepositorioAgendadosMemoria {
      private falhou = false;
      async trocarEstado(
        id: string,
        esperado: Parameters<RepositorioAgendadosMemoria["trocarEstado"]>[1],
        mudanca: Parameters<RepositorioAgendadosMemoria["trocarEstado"]>[2],
        token?: string,
      ) {
        if (!this.falhou && mudanca.estado === "disparado") {
          this.falhou = true;
          return null;
        }
        return super.trocarEstado(id, esperado, mudanca, token);
      }
    }
    const repo = new RepoFalhaUmaVez();
    await repo.salvar(agendado("a1"));
    const enviar = vi.fn(async (_pedido: unknown, _chave: string) => ({ pedidoCozinhaId: "p1" }));

    const primeira = await dispararVencidos({
      repositorio: repo, despachante: { enviarParaCozinha: enviar }, agoraISO: HORA,
    });
    expect(primeira).toMatchObject([
      { id: "a1", resultado: "disparado_mas_nao_confirmado", pedidoCozinhaId: "p1" },
    ]);
    expect((await repo.buscar("a1"))?.estado).toBe("disparando");

    // Lease vence: redispara com a MESMA chave (cozinha deduplica) e confirma.
    const segunda = await dispararVencidos({
      repositorio: repo,
      despachante: { enviarParaCozinha: enviar },
      agoraISO: "2027-01-02T22:40:00.000Z",
    });
    expect(segunda).toMatchObject([{ id: "a1", resultado: "disparado" }]);
    expect(enviar.mock.calls.map((c) => c[1])).toEqual([
      "agendamento:a1",
      "agendamento:a1",
    ]);
    expect((await repo.buscar("a1"))?.estado).toBe("disparado");
  });

  it("rollback falhando não derruba a fila e o lease recupera depois", async () => {
    class RepoSemRollback extends RepositorioAgendadosMemoria {
      private falhou = false;
      async trocarEstado(
        id: string,
        esperado: Parameters<RepositorioAgendadosMemoria["trocarEstado"]>[1],
        mudanca: Parameters<RepositorioAgendadosMemoria["trocarEstado"]>[2],
        token?: string,
      ) {
        if (!this.falhou && esperado === "disparando" && mudanca.estado === "agendado") {
          this.falhou = true;
          return null;
        }
        return super.trocarEstado(id, esperado, mudanca, token);
      }
    }
    const repo = new RepoSemRollback();
    await repo.salvar(agendado("a1"));
    const enviar = vi
      .fn()
      .mockRejectedValueOnce(new Error("cozinha fora do ar"))
      .mockResolvedValueOnce({ pedidoCozinhaId: "p1" });

    const primeira = await dispararVencidos({
      repositorio: repo, despachante: { enviarParaCozinha: enviar }, agoraISO: HORA,
    });
    expect(primeira).toMatchObject([{ id: "a1", resultado: "falhou" }]);
    if (primeira[0].resultado === "falhou") {
      expect(primeira[0].erro).toContain("lease recupera");
    }
    const segunda = await dispararVencidos({
      repositorio: repo,
      despachante: { enviarParaCozinha: enviar },
      agoraISO: "2027-01-02T22:40:00.000Z",
    });
    expect(segunda).toMatchObject([{ id: "a1", resultado: "disparado" }]);
  });
});

describe("auditoria: salvar mesmo id e ISO com offset (item 2)", () => {
  it("retry do checkout com o mesmo id depois de disparado NÃO redispara", async () => {
    const repo = new RepositorioAgendadosMemoria();
    const entrada = {
      id: "a1",
      agendadoParaISO: HORA,
      tipoEntrega: "delivery" as const,
      payload: { itens: ["Pizza"] },
      criadoEmISO: AGORA,
    };
    expect((await criarAgendamento(repo, entrada)).ok).toBe(true);
    const enviar = vi.fn(async () => ({ pedidoCozinhaId: "p1" }));
    const opcoes = {
      repositorio: repo, despachante: { enviarParaCozinha: enviar }, agoraISO: HORA,
    };
    await dispararVencidos(opcoes);
    expect(enviar).toHaveBeenCalledTimes(1);

    // Retry idêntico e salvar direto: nenhum dos dois sobrescreve.
    const retry = await criarAgendamento(repo, entrada);
    expect(retry).toMatchObject({ ok: false, erro: "id_ja_existe" });
    if (!retry.ok) expect(retry.existente?.estado).toBe("disparado");
    expect(await repo.salvar(agendado("a1"))).toBe(false);
    expect((await repo.buscar("a1"))?.estado).toBe("disparado");

    const segunda = await dispararVencidos(opcoes);
    expect(segunda).toEqual([]);
    expect(enviar).toHaveBeenCalledTimes(1);
  });

  it("ISO com offset é normalizado e não dispara antes da hora", async () => {
    const repo = new RepositorioAgendadosMemoria();
    // 19:30 em -03:00 = 22:30Z. Comparar como string dispararia cedo.
    const criado = await criarAgendamento(repo, {
      id: "a1",
      agendadoParaISO: "2027-01-02T19:30:00-03:00",
      tipoEntrega: "delivery",
      payload: { itens: ["Pizza"] },
      criadoEmISO: AGORA,
    });
    expect(criado.ok).toBe(true);
    if (criado.ok) expect(criado.pedido.agendadoParaISO).toBe(HORA);
    expect((await repo.buscar("a1"))?.agendadoParaISO).toBe(HORA);

    const enviar = vi.fn(async () => ({ pedidoCozinhaId: "p1" }));
    const cedo = await dispararVencidos({
      repositorio: repo,
      despachante: { enviarParaCozinha: enviar },
      agoraISO: "2027-01-02T22:00:00.000Z", // 19:00 local, meia hora antes
    });
    expect(cedo).toEqual([]);
    expect(enviar).not.toHaveBeenCalled();

    const naHora = await dispararVencidos({
      repositorio: repo, despachante: { enviarParaCozinha: enviar }, agoraISO: HORA,
    });
    expect(naHora).toMatchObject([{ id: "a1", resultado: "disparado" }]);
  });

  it("ISO inválido é recusado na criação e lança no salvar", async () => {
    const repo = new RepositorioAgendadosMemoria();
    const r = await criarAgendamento(repo, {
      id: "a1",
      agendadoParaISO: "não é data",
      tipoEntrega: "delivery",
      payload: {},
      criadoEmISO: AGORA,
    });
    expect(r).toEqual({ ok: false, erro: "horario_invalido" });
    await expect(
      repo.salvar({ ...agendado("a2"), agendadoParaISO: "não é data" }),
    ).rejects.toThrow(/inválido/);
    expect(await repo.buscar("a1")).toBeNull();
    expect(await repo.buscar("a2")).toBeNull();
    expect(
      await criarAgendamento(repo, {
        id: "  ",
        agendadoParaISO: HORA,
        tipoEntrega: "delivery",
        payload: {},
        criadoEmISO: AGORA,
      }),
    ).toEqual({ ok: false, erro: "id_invalido" });
  });
});

describe("auditoria: exceção num pedido não derruba a fila (item 3)", () => {
  it("podeDisparar lançando (consulta do Pix) falha só aquele pedido", async () => {
    const repo = new RepositorioAgendadosMemoria();
    await repo.salvar(agendado("a1"));
    await repo.salvar(agendado("a2"));
    const enviar = vi.fn(async () => ({ pedidoCozinhaId: "p" }));
    const r = await dispararVencidos({
      repositorio: repo,
      despachante: { enviarParaCozinha: enviar },
      agoraISO: HORA,
      podeDisparar: async (pedido) => {
        if (pedido.id === "a1") throw new Error("consulta do Pix falhou");
        return null;
      },
    });
    expect(r).toMatchObject([
      { id: "a1", resultado: "falhou" },
      { id: "a2", resultado: "disparado" },
    ]);
    expect(enviar).toHaveBeenCalledTimes(1);
    // a1 continua na fila pra próxima rodada.
    expect((await repo.buscar("a1"))?.estado).toBe("agendado");
  });

  it("despachante lançando num pedido não bloqueia os outros", async () => {
    const repo = new RepositorioAgendadosMemoria();
    await repo.salvar(agendado("a1"));
    await repo.salvar(agendado("a2"));
    const enviar = vi.fn(async (pedido: PedidoAgendado) => {
      if (pedido.id === "a1") throw new Error("cozinha fora do ar");
      return { pedidoCozinhaId: "p2" };
    });
    const r = await dispararVencidos({
      repositorio: repo, despachante: { enviarParaCozinha: enviar }, agoraISO: HORA,
    });
    expect(r).toMatchObject([
      { id: "a1", resultado: "falhou" },
      { id: "a2", resultado: "disparado" },
    ]);
  });
});

describe("auditoria: rótulo exato (item 6)", () => {
  it("rótulo completo, igualdade — não toContain", () => {
    expect(rotuloEstadoAgendado(agendado("a1"))).toBe(
      "Agendado para sáb., 02/01 às 19:30 · Entrega (delivery)",
    );
  });
});

describe("reauditoria: remarcar sem agoraISO recupera lease vencido (item A)", () => {
  it("disparando vencido há 1h, remarcar pela assinatura antiga vale de verdade", async () => {
    const repo = new RepositorioAgendadosMemoria();
    await repo.salvar({
      ...agendado("a1"),
      estado: "disparando",
      reivindicacao: "token-morto",
      reivindicadoEmISO: new Date(Date.now() - 60 * 60000).toISOString(),
    });
    const avisar = vi.fn();
    const novo = "2027-01-03T22:30:00.000Z";
    // Sem agoraISO: o caminho padrão usa o relógio real, não mente
    // "já na cozinha" pra quem nunca entrou.
    const r = await remarcarAgendamento(
      repo, "a1", novo, () => ({ ok: true }), avisar,
    );
    expect(r).toEqual({ ok: true, agendadoParaISO: novo });
    expect(avisar).not.toHaveBeenCalled();
    expect(await repo.buscar("a1")).toMatchObject({
      estado: "agendado", agendadoParaISO: novo,
    });
  });

  it("lease ainda válido sem agoraISO segue pra área 5 (não rouba disparo vivo)", async () => {
    const repo = new RepositorioAgendadosMemoria();
    await repo.salvar({
      ...agendado("a1"),
      estado: "disparando",
      reivindicacao: "token-vivo",
      reivindicadoEmISO: new Date().toISOString(),
    });
    const avisar = vi.fn();
    const r = await remarcarAgendamento(
      repo, "a1", "2027-01-03T22:30:00.000Z", () => ({ ok: true }), avisar,
    );
    expect(r).toMatchObject({ ok: false, erro: "ja_na_cozinha" });
    expect(avisar).toHaveBeenCalledWith({
      id: "a1", acao: "remarcar", motivo: "ja_na_cozinha",
    });
    expect((await repo.buscar("a1"))?.estado).toBe("disparando");
  });
});

describe("reauditoria: falha na recuperação não bloqueia pendentes (item B)", () => {
  it("listarDisparandoAte lançando: pendente saudável dispara e a falha é registrada", async () => {
    class RepoRecuperacaoQuebrada extends RepositorioAgendadosMemoria {
      async listarDisparandoAte(): Promise<never> {
        throw new Error("índice de recuperação quebrado");
      }
    }
    const repo = new RepoRecuperacaoQuebrada();
    await repo.salvar(agendado("a1"));
    const enviar = vi.fn(async () => ({ pedidoCozinhaId: "p1" }));
    const aoFalhar = vi.fn();
    const r = await dispararVencidos({
      repositorio: repo,
      despachante: { enviarParaCozinha: enviar },
      agoraISO: HORA,
      aoFalharRecuperacao: aoFalhar,
    });
    expect(r).toEqual([{ id: "a1", resultado: "disparado", pedidoCozinhaId: "p1" }]);
    expect(enviar).toHaveBeenCalledTimes(1);
    expect(aoFalhar).toHaveBeenCalledTimes(1);
    expect(aoFalhar.mock.calls[0][0]).toBeInstanceOf(Error);
    expect((await repo.buscar("a1"))?.estado).toBe("disparado");

    // Rodada seguinte, recuperação ainda quebrada: não lança, não duplica.
    const segunda = await dispararVencidos({
      repositorio: repo,
      despachante: { enviarParaCozinha: enviar },
      agoraISO: HORA,
      aoFalharRecuperacao: aoFalhar,
    });
    expect(segunda).toEqual([]);
    expect(enviar).toHaveBeenCalledTimes(1);
  });
});

describe("reauditoria: ISO exige fuso explícito e data real (item C)", () => {
  it("normalizarISO: sem fuso e dia inexistente são null; offset válido normaliza", () => {
    expect(normalizarISO("2027-01-02T19:30:00")).toBeNull();
    expect(normalizarISO("2027-02-30T22:30:00Z")).toBeNull();
    expect(normalizarISO("2027-02-29T22:30:00Z")).toBeNull(); // 2027 não é bissexto
    expect(normalizarISO("2028-02-29T22:30:00Z")).toBe("2028-02-29T22:30:00.000Z");
    expect(normalizarISO("2027-01-02T19:30:00-03:00")).toBe(HORA);
    expect(normalizarISO("2027-01-02T25:30:00Z")).toBeNull();
    expect(normalizarISO("2027-01-02")).toBeNull();
  });

  it("criarAgendamento sem fuso ou com 30/02 recusa e não grava nada", async () => {
    const repo = new RepositorioAgendadosMemoria();
    const base = {
      tipoEntrega: "delivery" as const,
      payload: { itens: ["Pizza"] },
      criadoEmISO: AGORA,
    };
    expect(
      await criarAgendamento(repo, { ...base, id: "sem-fuso", agendadoParaISO: "2027-01-02T19:30:00" }),
    ).toEqual({ ok: false, erro: "horario_invalido" });
    expect(
      await criarAgendamento(repo, { ...base, id: "dia-30-02", agendadoParaISO: "2027-02-30T22:30:00Z" }),
    ).toEqual({ ok: false, erro: "horario_invalido" });
    expect(
      await criarAgendamento(repo, {
        ...base, id: "criado-sem-fuso", agendadoParaISO: HORA, criadoEmISO: "2026-12-31T15:00:00",
      }),
    ).toEqual({ ok: false, erro: "horario_invalido" });
    expect(await repo.buscar("sem-fuso")).toBeNull();
    expect(await repo.buscar("dia-30-02")).toBeNull();
    expect(await repo.buscar("criado-sem-fuso")).toBeNull();
    await expect(
      repo.salvar({ ...agendado("salvar-sem-fuso"), agendadoParaISO: "2027-01-02T19:30:00" }),
    ).rejects.toThrow(/inválido/);
  });
});
