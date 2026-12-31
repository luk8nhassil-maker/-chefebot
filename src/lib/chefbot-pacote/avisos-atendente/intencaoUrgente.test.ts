import { describe, expect, it } from "vitest";
import {
  RESPOSTA_ROBO_INTENCAO,
  confirmarEstornoDevolvido,
  decidirFluxo,
  decidirPedidoCliente,
  detectarIntencaoUrgente,
  detectarIntencoesUrgentes,
} from "./intencaoUrgente";

describe("detectar intenção urgente", () => {
  it("pedir atendente / humano / pessoa", () => {
    expect(detectarIntencaoUrgente("quero falar com a atendente")?.tipo).toBe("pedir-atendente");
    expect(detectarIntencaoUrgente("chama um humano aí")?.tipo).toBe("pedir-atendente");
    expect(detectarIntencaoUrgente("quero falar com uma pessoa de verdade")?.tipo).toBe("pedir-atendente");
  });

  it("pedir dono / gerente / responsável", () => {
    expect(detectarIntencaoUrgente("quero falar com o dono")?.tipo).toBe("pedir-dono");
    expect(detectarIntencaoUrgente("chama o gerente")?.tipo).toBe("pedir-dono");
    expect(detectarIntencaoUrgente("cadê o responsável?")?.tipo).toBe("pedir-dono");
  });

  it("mudar e cancelar, com motivo escrito e trecho do cliente", () => {
    const mudar = detectarIntencaoUrgente("quero mudar o sabor da pizza");
    expect(mudar?.tipo).toBe("mudar-pedido");
    expect(mudar?.motivo).toContain("quero mudar o sabor da pizza");
    expect(detectarIntencaoUrgente("cancela meu pedido por favor")?.tipo).toBe("cancelar-pedido");
    expect(detectarIntencaoUrgente("cancelaaa")?.tipo).toBe("cancelar-pedido");
  });

  it("cancelar ganha de dono quando vem os dois", () => {
    const todas = detectarIntencoesUrgentes("quero cancelar, chama o dono");
    expect(todas.map((t) => t.tipo)).toEqual(["cancelar-pedido", "pedir-dono"]);
  });

  it("negação não é intenção; conversa comum também não", () => {
    expect(detectarIntencaoUrgente("não quero cancelar, tá tudo certo")).toBeNull();
    expect(detectarIntencaoUrgente("não cancela não")).toBeNull();
    expect(detectarIntencaoUrgente("oi, quero uma pizza de calabresa")).toBeNull();
    expect(detectarIntencaoUrgente("obrigado!")).toBeNull();
  });
});

describe("intenção passa na frente de status/link/fechado", () => {
  it("loja fechada + pedido na cozinha: mesmo assim para o robô e avisa no card", () => {
    const d = decidirFluxo("quero cancelar meu pedido", {
      lojaFechada: true,
      statusPedido: "em_preparo",
      pedidoId: "pedido-9",
    });
    expect(d.acao).toBe("parar-robo-avisar");
    if (d.acao !== "parar-robo-avisar") return;
    expect(d.enviarLink).toBe(false);
    expect(d.responderStatus).toBe(false);
    expect(d.responderFechado).toBe(false);
    expect(d.urgente).toBe(true);
    expect(d.destinoAviso).toBe("card");
    expect(d.expiraEm).toBeNull(); // não some em 10min
    expect(d.motivoAviso).toContain("cancelar");
  });

  it("sem pedido ainda: aviso vai pro agrupado", () => {
    const d = decidirFluxo("chama a atendente", { statusPedido: "saiu_entrega" });
    expect(d.acao).toBe("parar-robo-avisar");
    if (d.acao === "parar-robo-avisar") expect(d.destinoAviso).toBe("agrupado");
  });

  it("sem intenção: fluxo normal segue (status/link/fechado são de outra área)", () => {
    expect(decidirFluxo("oi", { lojaFechada: true }).acao).toBe("seguir-fluxo-normal");
  });

  it("robô não promete: resposta não diz que cancelou/mudou/garantiu", () => {
    const r = RESPOSTA_ROBO_INTENCAO.toLowerCase();
    for (const promessa of ["cancelei", "já mudei", "mudado", "cancelado", "garanto", "desconto"]) {
      expect(r).not.toContain(promessa);
    }
    expect(r).toContain("atendente");
  });
});

describe("decisão da atendente e estorno", () => {
  it("aceitar mudança / não dá mais", () => {
    const pedido = { pedidoId: "p1", telefone: "5586999990000", pixPago: true, valorPix: 59.9 };
    expect(decidirPedidoCliente(pedido, "mudar-pedido", "aceitar-mudanca")).toMatchObject({
      ok: true,
      resultado: "mudanca-aceita",
      estornoPendente: false,
    });
    expect(decidirPedidoCliente(pedido, "mudar-pedido", "nao-da-mais")).toMatchObject({
      ok: true,
      resultado: "mudanca-recusada",
    });
  });

  it("cancelar com Pix pago: estorno pendente até devolver, sem expirar", async () => {
    const r = decidirPedidoCliente(
      { pedidoId: "p1", telefone: "+55 86 99999-0000", pixPago: true, valorPix: 59.9, agora: 123 },
      "cancelar-pedido",
      "cancelar",
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.resultado).toBe("cancelado");
    expect(r.estornoPendente).toBe(true);
    expect(r.avisoEstorno?.tipo).toBe("estorno-pendente");
    expect(r.avisoEstorno?.motivo).toContain("59,90");
    expect(r.avisoEstorno?.expiraEm).toBeNull();
    // aviso de estorno inteiro e adicionável (id/telefone/criadoEm)
    expect(r.avisoEstorno).toMatchObject({
      id: "estorno:p1",
      telefone: "5586999990000",
      criadoEm: 123,
      pedidoId: "p1",
    });
    // só resolve quando ela confirma que devolveu (remove do estado)
    const { adicionarAviso, ESTADO_VAZIO } = await import("./avisos");
    const estado = adicionarAviso(ESTADO_VAZIO, r.avisoEstorno!);
    const confirmado = confirmarEstornoDevolvido(estado, "estorno:p1");
    expect(confirmado.resolvido).toBe(true);
    expect(confirmado.estornoPendente).toBe(false);
    expect(confirmado.estado.avisos).toEqual([]);
  });

  it("cancelar sem Pix pago: sem estorno", () => {
    const r = decidirPedidoCliente({ pedidoId: "p1", telefone: "5586", pixPago: false }, "cancelar-pedido", "cancelar");
    expect(r.ok && r.estornoPendente).toBe(false);
    expect(r.ok && r.avisoEstorno).toBeUndefined();
  });

  it("combinação errada é recusada (cliente pediu cancelar, não 'aceitar mudança')", () => {
    const r = decidirPedidoCliente({ pedidoId: "p1", telefone: "5586", pixPago: false }, "cancelar-pedido", "aceitar-mudanca");
    expect(r.ok).toBe(false);
  });
});
