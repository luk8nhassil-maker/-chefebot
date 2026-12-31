// Casos dos furos da auditoria independente (2026-12-31): estorno que
// sumia, negação global, ressurreição/telefone, urgente invisível no
// botão, card sem saída e intenção em editada/citada/legenda.
import { describe, expect, it } from "vitest";
import { aplicarAtendenteRespondeu } from "./atendenteRespondeu";
import {
  ESTADO_VAZIO,
  adicionarAviso,
  adicionarAvisos,
  agruparAvisos,
  limparAvisosDoCliente,
  normalizarTelefone,
  pedidoNasceu,
  removerExpirados,
  resolverAviso,
  temUrgente,
  totalBotaoAvisos,
  type Aviso,
  type EstadoAvisos,
} from "./avisos";
import { classificarEntrada, type ContextoEntrada } from "./entradas";
import {
  confirmarEstornoDevolvido,
  decidirFluxo,
  decidirPedidoCliente,
  detectarIntencaoUrgente,
  detectarIntencoesUrgentes,
} from "./intencaoUrgente";
import { detectarReclamacao } from "./reclamacao";

const TEL = "5586999990000";
const CTX: ContextoEntrada = { telefone: TEL, nome: "Ana", agora: 1_700_000_000_000, id: "msg-1" };

function estadoCom(...avisos: Aviso[]): EstadoAvisos {
  return avisos.reduce(adicionarAviso, ESTADO_VAZIO);
}

describe("1. estorno/decisão não somem sem devolver/decidir", () => {
  it("atendente responde 'já vou devolver': estorno e cancelar ficam, resto some", () => {
    const estado = estadoCom(
      { id: "e1", telefone: TEL, tipo: "estorno-pendente", criadoEm: 1, pedidoId: "p1", motivo: "Estorno pendente: devolver R$ 59,90 do Pix" },
      { id: "c1", telefone: TEL, tipo: "cancelar-pedido", criadoEm: 2, pedidoId: "p2" },
      { id: "m1", telefone: TEL, tipo: "mudar-pedido", criadoEm: 3, pedidoId: "p3" },
      { id: "f1", telefone: TEL, tipo: "foto", criadoEm: 4 },
      { id: "r1", telefone: TEL, tipo: "reclamacao", criadoEm: 5 },
    );
    const { estado: novo, efeitos } = aplicarAtendenteRespondeu(estado, {
      tipo: "atendente-respondeu",
      telefone: "+55 86 99999-0000",
      canal: "celular",
      formato: "texto",
      em: 10,
    });
    expect(novo.avisos.map((a) => a.id).sort()).toEqual(["c1", "e1", "m1"]);
    expect(efeitos.avisosRemovidos).toBe(2);
    expect(efeitos.avisosMantidos).toBe(3);
  });

  it("ciclo completo: cancelar gera aviso inteiro, confirmar remove, reentrega não ressuscita", () => {
    const r = decidirPedidoCliente(
      { pedidoId: "p1", telefone: "86999990000", pixPago: true, valorPix: 59.9, agora: 100 },
      "cancelar-pedido",
      "cancelar",
    );
    expect(r.ok).toBe(true);
    if (!r.ok || !r.avisoEstorno) return;
    let estado = adicionarAviso(ESTADO_VAZIO, r.avisoEstorno);
    // decidir cancelar de novo: mesmo id determinístico, não dobra estorno
    const r2 = decidirPedidoCliente(
      { pedidoId: "p1", telefone: TEL, pixPago: true, valorPix: 59.9, agora: 200 },
      "cancelar-pedido",
      "cancelar",
    );
    if (r2.ok && r2.avisoEstorno) estado = adicionarAviso(estado, r2.avisoEstorno);
    expect(estado.avisos).toHaveLength(1);

    const confirmado = confirmarEstornoDevolvido(estado, "estorno:p1");
    expect(confirmado).toMatchObject({ resolvido: true, estornoPendente: false });
    expect(confirmado.estado.avisos).toEqual([]);
    // reentrega do mesmo estorno depois de devolvido: não volta
    expect(adicionarAviso(confirmado.estado, r.avisoEstorno).avisos).toEqual([]);
  });

  it("confirmar estorno que não está pendente não resolve nada", () => {
    expect(confirmarEstornoDevolvido(ESTADO_VAZIO, "estorno:p1")).toMatchObject({
      resolvido: false,
      estornoPendente: false,
    });
    const estado = estadoCom({ id: "f1", telefone: TEL, tipo: "foto", criadoEm: 1 });
    const r = confirmarEstornoDevolvido(estado, "f1"); // foto não é estorno
    expect(r.resolvido).toBe(false);
    expect(r.estado.avisos).toHaveLength(1);
  });

  it("valorPix 0/negativo/NaN é recusado, sem motivo 'R$ NaN'", () => {
    for (const valorPix of [0, -10, Number.NaN]) {
      const r = decidirPedidoCliente(
        { pedidoId: "p1", telefone: TEL, pixPago: true, valorPix },
        "cancelar-pedido",
        "cancelar",
      );
      expect(r.ok).toBe(false);
    }
  });

  it("'não dá mais' vale pra cancelar (já saiu pra entrega)", () => {
    expect(
      decidirPedidoCliente({ pedidoId: "p1", telefone: TEL, pixPago: true, valorPix: 10 }, "cancelar-pedido", "nao-da-mais"),
    ).toMatchObject({ ok: true, resultado: "cancelamento-recusado", estornoPendente: false });
  });
});

describe("2. negação por intenção + variantes + menção não dispara", () => {
  it("negar cancelar não desliga mudar, e vice-versa", () => {
    expect(detectarIntencoesUrgentes("não quero cancelar, quero mudar o sabor").map((i) => i.tipo)).toEqual(["mudar-pedido"]);
    expect(detectarIntencoesUrgentes("não cancela, só muda o endereço").map((i) => i.tipo)).toEqual(["mudar-pedido"]);
    expect(detectarIntencoesUrgentes("não quero mudar, quero cancelar").map((i) => i.tipo)).toEqual(["cancelar-pedido"]);
    expect(detectarIntencoesUrgentes("sem cancelar, só mudar").map((i) => i.tipo)).toEqual(["mudar-pedido"]);
  });

  it("variantes de negação não viram cancelar", () => {
    for (const frase of ["não é pra cancelar", "não quero mais cancelar", "não quero cancelar", "sem cancelar"]) {
      expect(detectarIntencaoUrgente(frase), frase).toBeNull();
    }
  });

  it("'quero o cancelamento', 'altera aí' e 'troca aí' são detectados", () => {
    expect(detectarIntencaoUrgente("quero o cancelamento")?.tipo).toBe("cancelar-pedido");
    expect(detectarIntencaoUrgente("altera aí")?.tipo).toBe("mudar-pedido");
    expect(detectarIntencaoUrgente("troca aí")?.tipo).toBe("mudar-pedido");
  });

  it("menção a dono/atendente sem pedido não para o robô", () => {
    expect(detectarIntencaoUrgente("a atendente foi ótima")).toBeNull();
    expect(detectarIntencaoUrgente("o dono da casa pediu uma pizza")).toBeNull();
    expect(detectarIntencaoUrgente("o responsável pela entrega chegou?")).toBeNull();
    // pedido de verdade continua disparando
    expect(detectarIntencaoUrgente("chama o dono")?.tipo).toBe("pedir-dono");
    expect(detectarIntencaoUrgente("quero falar com a atendente")?.tipo).toBe("pedir-atendente");
    expect(detectarIntencaoUrgente("cadê o responsável?")?.tipo).toBe("pedir-dono");
  });

  it("decidirFluxo devolve TODAS as intenções pra gravar", () => {
    const d = decidirFluxo("quero cancelar, chama o dono", { pedidoId: "p1" });
    expect(d.acao).toBe("parar-robo-avisar");
    if (d.acao !== "parar-robo-avisar") return;
    expect(d.avisos.map((a) => a.tipoAviso)).toEqual(["cancelar-pedido", "pedir-dono"]);
  });
});

describe("3. ressurreição e telefone normalizado", () => {
  it("resolvido não ressuscita em reentrega do mesmo webhook", () => {
    const aviso: Aviso = { id: "msg-9", telefone: TEL, tipo: "foto", criadoEm: 1 };
    let estado = adicionarAviso(ESTADO_VAZIO, aviso);
    estado = limparAvisosDoCliente(estado, TEL).estado; // atendente respondeu
    expect(estado.avisos).toEqual([]);
    estado = adicionarAviso(estado, aviso); // reentrega
    expect(estado.avisos).toEqual([]);

    let estado2 = adicionarAviso(ESTADO_VAZIO, aviso);
    estado2 = resolverAviso(estado2, "msg-9"); // decidiu/resolveu no card
    expect(adicionarAviso(estado2, aviso).avisos).toEqual([]);
  });

  it("telefone em qualquer formato é o mesmo cliente", () => {
    expect(normalizarTelefone("+55 86 99999-0000")).toBe(TEL);
    expect(normalizarTelefone("5586999990000@s.whatsapp.net")).toBe(TEL);
    expect(normalizarTelefone("86999990000")).toBe(TEL);
    const estado = estadoCom(
      { id: "1", telefone: "5586999990000", tipo: "foto", criadoEm: 1 },
      { id: "2", telefone: "+5586999990000", tipo: "audio", criadoEm: 2 },
      { id: "3", telefone: "5586999990000@s.whatsapp.net", tipo: "video", criadoEm: 3 },
    );
    expect(agruparAvisos(estado)).toHaveLength(1);
    expect(agruparAvisos(estado)[0].telefone).toBe(TEL);
    // limpar com outro formato limpa; pedidoNasceu idem
    expect(limparAvisosDoCliente(estado, "86999990000").removidos).toBe(3);
    const noCard = pedidoNasceu(estado, "+55 (86) 99999-0000", "p1");
    expect(noCard.avisos.every((a) => a.pedidoId === "p1")).toBe(true);
  });
});

describe("4. urgente no card conta no botão; motivos todos; espera antiga primeiro", () => {
  it("só urgente no card: botão conta e acende", () => {
    const estado = estadoCom({
      id: "e1", telefone: TEL, tipo: "estorno-pendente", criadoEm: 1, pedidoId: "p1",
    });
    expect(agruparAvisos(estado)).toEqual([]); // nada no agrupado
    expect(totalBotaoAvisos(estado)).toBe(1); // mas o botão não some
    expect(temUrgente(estado)).toBe(true);
  });

  it("linha traz todos os motivos urgentes e detalhes", () => {
    const estado = estadoCom(
      { id: "1", telefone: TEL, tipo: "cancelar-pedido", criadoEm: 1, motivo: "Quer cancelar" },
      { id: "2", telefone: TEL, tipo: "pedir-dono", criadoEm: 2, motivo: "Quer o dono" },
      { id: "3", telefone: TEL, tipo: "arquivo", criadoEm: 3, detalhe: "curriculo.pdf" },
    );
    const linha = agruparAvisos(estado)[0];
    expect(linha.motivosUrgentes).toEqual(["Quer cancelar", "Quer o dono"]);
    expect(linha.detalhes).toEqual(["curriculo.pdf"]);
    expect(linha.primeiroUrgenteEm).toBe(1);
  });
});

describe("6. intenção em editada/citada/legenda", () => {
  it("editada para 'cancela meu pedido' vira urgente de cancelar", () => {
    const r = classificarEntrada({ kind: "editada", textoNovo: "cancela meu pedido" }, CTX);
    expect(r.aviso?.tipo).toBe("cancelar-pedido");
    expect(r.urgente).toBe(true);
    expect(r.responder).toContain("atendente");
    expect(r.enviarLink).toBe(false);
  });

  it("citada 'quero cancelar' sem '?' gera aviso urgente", () => {
    const r = classificarEntrada(
      { kind: "citada", texto: "quero cancelar", textoCitado: "Seu pedido saiu" },
      CTX,
    );
    expect(r.aviso?.tipo).toBe("cancelar-pedido");
    expect(r.urgente).toBe(true);
  });

  it("legenda de foto 'cancela meu pedido' vira urgente (foto continua registrada)", () => {
    const r = classificarEntrada({ kind: "foto", legenda: "cancela meu pedido" }, CTX);
    expect(r.aviso?.tipo).toBe("cancelar-pedido");
    expect(r.avisos.map((a) => a.tipo)).toEqual(["foto", "cancelar-pedido"]);
    expect(new Set(r.avisos.map((a) => a.id)).size).toBe(2); // ids distintos
    // gravar todos não dobra nem perde
    expect(adicionarAvisos(ESTADO_VAZIO, r.avisos).avisos).toHaveLength(2);
  });

  it("legenda de comprovante com intenção: os dois urgentes ficam", () => {
    const r = classificarEntrada(
      { kind: "foto", legenda: "chama o dono", comprovanteConferencia: true },
      CTX,
    );
    expect(r.avisos.map((a) => a.tipo).sort()).toEqual(["comprovante-conferencia", "pedir-dono"]);
    expect(r.urgente).toBe(true);
  });
});

describe("7. menores da auditoria", () => {
  it("link: domínio parecido não é oficial/pagamento/mapa", () => {
    expect(classificarEntrada({ kind: "link", url: "https://evilchefedapizza.com.br/x" }, CTX).aviso?.tipo).toBe("link-desconhecido");
    expect(classificarEntrada({ kind: "link", url: "https://www.chefedapizza.com.br/cardapio" }, CTX).aviso).toBeNull();
    expect(classificarEntrada({ kind: "link", url: "https://mercadopago.evil.com/pagar" }, CTX).aviso?.tipo).toBe("link-desconhecido");
    expect(classificarEntrada({ kind: "link", url: "https://google.com.evil.com/maps" }, CTX).aviso?.tipo).toBe("link-desconhecido");
    expect(classificarEntrada({ kind: "link", url: "https://www.mercadopago.com.br/pagar/1" }, CTX).aviso?.tipo).toBe("link-pagamento");
  });

  it("localização inválida não gera botão de mapa lixo", () => {
    const r = classificarEntrada({ kind: "localizacao", latitude: Number.NaN, longitude: 999 }, CTX);
    expect(r.aviso?.mapaUrl).toBeUndefined();
    expect(r.aviso?.motivo).toContain("sem coordenada válida");
  });

  it("reação 🙄/😒/🤮 avisa; reclamação negada não dispara", () => {
    for (const emoji of ["🙄", "😒", "🤮"]) {
      expect(classificarEntrada({ kind: "reacao", emoji }, CTX).aviso?.tipo).toBe("reacao-negativa");
    }
    expect(detectarReclamacao("não chegou frio, chegou ótimo")).toBeNull();
    expect(detectarReclamacao("chegou frio")).not.toBeNull();
  });

  it("ESTADO_VAZIO congelado e removerExpirados devolve cópia", () => {
    expect(Object.isFrozen(ESTADO_VAZIO)).toBe(true);
    const estado = estadoCom({ id: "1", telefone: TEL, tipo: "foto", criadoEm: 1 });
    const copia = removerExpirados(estado, Date.now());
    expect(copia).not.toBe(estado);
    expect(copia.avisos).toHaveLength(1);
    expect(ESTADO_VAZIO.avisos).toEqual([]);
  });
});
