// Casos dos furos da REAUDITORIA (2026-12-31), itens 1-5: protegido sem
// pedido preso no agrupado, mapa .com.br sumindo, negação/chamado seco,
// props opcionais/contrato da decisão, telefone sem 9/@lid, resolverAviso
// apagando estorno e idsResolvidos sem poda.
import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { AvisosAtendente } from "./AvisosAtendente";
import {
  ESTADO_VAZIO,
  MAX_IDS_RESOLVIDOS,
  adicionarAviso,
  agruparAvisos,
  ehLid,
  limparAvisosDoCliente,
  normalizarTelefone,
  resolverAviso,
  temUrgente,
  totalBotaoAvisos,
  type Aviso,
  type EstadoAvisos,
} from "./avisos";
import { classificarEntrada, type ContextoEntrada } from "./entradas";
import {
  aplicarDecisao,
  confirmarEstornoDevolvido,
  detectarIntencaoUrgente,
  detectarIntencoesUrgentes,
} from "./intencaoUrgente";

const TEL = "5586999990000";
const CTX: ContextoEntrada = { telefone: TEL, nome: "Ana", agora: 1_700_000_000_000, id: "msg-1" };
const SAIDAS = { onDecisao: () => {}, onEstornoDevolvido: () => {} };

function estadoCom(...avisos: Aviso[]): EstadoAvisos {
  return avisos.reduce(adicionarAviso, ESTADO_VAZIO);
}

describe("1. protegido sem pedido tem saída no agrupado", () => {
  it("linha agrupada carrega os protegidos e o componente mostra os botões", () => {
    const estado = estadoCom(
      { id: "c1", telefone: TEL, nome: "Ana", tipo: "cancelar-pedido", criadoEm: 1, motivo: "Quer cancelar" },
      { id: "m1", telefone: TEL, tipo: "mudar-pedido", criadoEm: 2, motivo: "Quer mudar" },
    );
    const linha = agruparAvisos(estado)[0];
    expect(linha.protegidos.map((a) => a.id)).toEqual(["c1", "m1"]);
    const html = renderToString(
      <AvisosAtendente
        linhas={agruparAvisos(estado)}
        totalBotao={totalBotaoAvisos(estado)}
        temUrgenteBotao={temUrgente(estado)}
        {...SAIDAS}
        abertoInicial
      />,
    );
    expect(html).toContain("Cancelar pedido");
    expect(html).toContain("Aceitar mudança");
    expect(html).toContain("Não dá mais");
  });

  it("estorno sem pedido no agrupado: só 'Já devolvi o Pix', sem Resolvido", () => {
    const estado = estadoCom({
      id: "e1", telefone: TEL, tipo: "estorno-pendente", criadoEm: 1, motivo: "Estorno pendente",
    });
    const html = renderToString(
      <AvisosAtendente
        linhas={agruparAvisos(estado)}
        totalBotao={1}
        temUrgenteBotao
        {...SAIDAS}
        abertoInicial
      />,
    );
    expect(html).toContain("Já devolvi o Pix");
    expect(html).not.toContain("Resolvido");
  });

  it("aplicarDecisao sem pedido resolve o protegido (não fica preso)", () => {
    const aviso: Aviso = { id: "c1", telefone: TEL, tipo: "cancelar-pedido", criadoEm: 1 };
    const estado = estadoCom(aviso, { id: "f1", telefone: TEL, tipo: "foto", criadoEm: 2 });
    // responder no WhatsApp mantém o protegido...
    const aposResponder = limparAvisosDoCliente(estado, TEL).estado;
    expect(aposResponder.avisos.map((a) => a.id)).toEqual(["c1"]);
    // ...mas a decisão no agrupado tira ele de vez
    const r = aplicarDecisao(aposResponder, aviso, "nao-da-mais");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.resultado).toBe("cancelamento-recusado");
    expect(r.estado.avisos).toEqual([]);
    expect(totalBotaoAvisos(r.estado)).toBe(0); // botão zera
    // reentrega não ressuscita
    expect(adicionarAviso(r.estado, aviso).avisos).toEqual([]);
  });

  it("aplicarDecisao sem pedido: aceitar mudança e cancelar também saem", () => {
    const mudar: Aviso = { id: "m1", telefone: TEL, tipo: "mudar-pedido", criadoEm: 1 };
    const r1 = aplicarDecisao(estadoCom(mudar), mudar, "aceitar-mudanca");
    expect(r1).toMatchObject({ ok: true, resultado: "mudanca-aceita" });
    if (r1.ok) expect(r1.estado.avisos).toEqual([]);
    const cancelar: Aviso = { id: "c1", telefone: TEL, tipo: "cancelar-pedido", criadoEm: 1 };
    const r2 = aplicarDecisao(estadoCom(cancelar), cancelar, "cancelar");
    expect(r2).toMatchObject({ ok: true, resultado: "cancelado", estornoPendente: false });
    if (r2.ok) expect(r2.estado.avisos).toEqual([]);
  });
});

describe("2. mapa brasileiro não some", () => {
  it("google.com.br/maps e goo.gl/maps viram botão Mapa no componente", () => {
    for (const url of [
      "https://www.google.com.br/maps/place/Rua+X",
      "https://maps.google.com.br/?q=rua+x",
      "https://goo.gl/maps/abc123",
    ]) {
      const r = classificarEntrada({ kind: "link", url }, CTX);
      expect(r.aviso?.tipo, url).toBe("link-mapa");
      expect(r.aviso?.detalhe, url).toBe(url); // URL escrita também
      const estado = estadoCom(r.aviso as Aviso);
      const html = renderToString(
        <AvisosAtendente
          linhas={agruparAvisos(estado)}
          totalBotao={1}
          temUrgenteBotao={false}
          {...SAIDAS}
          abertoInicial
        />,
      );
      expect(html, url).toContain("Mapa");
      expect(html, url).toContain(url); // href e/ou detalhe visível
    }
  });

  it("mapa falso continua sem botão (google.com.br.evil.com)", () => {
    const estado = estadoCom({
      id: "x1", telefone: TEL, tipo: "link-mapa", criadoEm: 1,
      mapaUrl: "https://www.google.com.br.evil.com/maps/x",
    });
    const html = renderToString(
      <AvisosAtendente
        linhas={agruparAvisos(estado)}
        totalBotao={1}
        temUrgenteBotao={false}
        {...SAIDAS}
        abertoInicial
      />,
    );
    expect(html).not.toContain("evil.com");
  });
});

describe("3. negação por padrão + chamado seco", () => {
  it("variantes novas de negação não viram cancelar/mudar", () => {
    expect(detectarIntencoesUrgentes("não vou cancelar, só mudar o sabor").map((i) => i.tipo)).toEqual(["mudar-pedido"]);
    expect(detectarIntencaoUrgente("não precisa mais cancelar")).toBeNull();
    expect(detectarIntencaoUrgente("não pretendo cancelar")).toBeNull();
    expect(detectarIntencaoUrgente("não vou mudar o pedido")).toBeNull();
    expect(detectarIntencaoUrgente("não precisa mais trocar o sabor")).toBeNull();
    expect(detectarIntencaoUrgente("não pretendo alterar o pedido")).toBeNull();
    // positivo continua disparando
    expect(detectarIntencaoUrgente("vou cancelar o pedido")?.tipo).toBe("cancelar-pedido");
    expect(detectarIntencaoUrgente("preciso cancelar")?.tipo).toBe("cancelar-pedido");
  });

  it("chamado seco dispara; menção em frase continua fora", () => {
    expect(detectarIntencaoUrgente("atendente")?.tipo).toBe("pedir-atendente");
    expect(detectarIntencaoUrgente("humano")?.tipo).toBe("pedir-atendente");
    expect(detectarIntencaoUrgente("quero atendimento")?.tipo).toBe("pedir-atendente");
    expect(detectarIntencaoUrgente("dono")?.tipo).toBe("pedir-dono");
    expect(detectarIntencaoUrgente("gerente!")?.tipo).toBe("pedir-dono");
    expect(detectarIntencaoUrgente("a atendente foi ótima")).toBeNull();
    expect(detectarIntencaoUrgente("o dono da casa pediu uma pizza")).toBeNull();
  });
});

describe("4. contrato da decisão num passo só (aplicarDecisao)", () => {
  it("com pedido e Pix: original sai E estorno entra, sem passo esquecido", () => {
    const aviso: Aviso = {
      id: "c1", telefone: TEL, tipo: "cancelar-pedido", criadoEm: 1, pedidoId: "p1",
    };
    const r = aplicarDecisao(estadoCom(aviso), aviso, "cancelar", {
      pedidoId: "p1", telefone: TEL, pixPago: true, valorPix: 59.9, agora: 100,
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.estado.avisos.map((a) => a.id)).toEqual(["estorno:p1"]);
    expect(r.estornoPendente).toBe(true);
  });

  it("decisão inválida não remove o aviso; aviso fora do estado também não", () => {
    const aviso: Aviso = { id: "c1", telefone: TEL, tipo: "cancelar-pedido", criadoEm: 1, pedidoId: "p1" };
    const estado = estadoCom(aviso);
    const r = aplicarDecisao(estado, aviso, "aceitar-mudanca", {
      pedidoId: "p1", telefone: TEL, pixPago: false,
    });
    expect(r.ok).toBe(false);
    expect(r.estado.avisos).toHaveLength(1);
    expect(aplicarDecisao(ESTADO_VAZIO, aviso, "cancelar").ok).toBe(false);
  });
});

describe("5. telefone sem 9, @lid, resolverAviso x estorno, poda", () => {
  it("sem o nono dígito é o mesmo cliente que com 9", () => {
    expect(normalizarTelefone("558699990000")).toBe(TEL); // JID antigo
    expect(normalizarTelefone("8699990000")).toBe(TEL); // sem DDI e sem 9
    expect(normalizarTelefone("5586999990000")).toBe(TEL); // com 9 fica
    // fixo (assinante 2-5) NÃO ganha 9
    expect(normalizarTelefone("558632220000")).toBe("558632220000");
    const estado = estadoCom(
      { id: "1", telefone: "5586999990000", tipo: "foto", criadoEm: 1 },
      { id: "2", telefone: "558699990000@s.whatsapp.net", tipo: "audio", criadoEm: 2 },
    );
    expect(agruparAvisos(estado)).toHaveLength(1);
    expect(limparAvisosDoCliente(estado, "558699990000").removidos).toBe(2);
  });

  it("@lid não vira telefone nem casa com telefone (integração resolve)", () => {
    expect(ehLid("123456789@lid")).toBe(true);
    expect(normalizarTelefone("123456789@lid")).toBe("lid:123456789");
    expect(normalizarTelefone("lid:123456789")).toBe("lid:123456789");
    const estado = estadoCom(
      { id: "1", telefone: "123456789@lid", tipo: "foto", criadoEm: 1 },
      { id: "2", telefone: TEL, tipo: "foto", criadoEm: 2 },
    );
    expect(agruparAvisos(estado)).toHaveLength(2); // linhas separadas, sem inventar número
    // mesmo lid limpa com mesmo lid
    expect(limparAvisosDoCliente(estado, "123456789@lid").removidos).toBe(1);
  });

  it("resolverAviso recusa estorno; confirmar devolução remove", () => {
    const estado = estadoCom({
      id: "e1", telefone: TEL, tipo: "estorno-pendente", criadoEm: 1, pedidoId: "p1",
    });
    expect(resolverAviso(estado, "e1").avisos).toHaveLength(1); // genérico não apaga
    const confirmado = confirmarEstornoDevolvido(estado, "e1");
    expect(confirmado.resolvido).toBe(true);
    expect(confirmado.estado.avisos).toEqual([]);
  });

  it("idsResolvidos tem poda: ficam só os últimos MAX", () => {
    const antigos = Array.from({ length: MAX_IDS_RESOLVIDOS + 10 }, (_, i) => `velho-${i}`);
    const estado: EstadoAvisos = {
      avisos: [{ id: "f1", telefone: TEL, tipo: "foto", criadoEm: 1 }],
      idsResolvidos: antigos,
    };
    const novo = resolverAviso(estado, "f1");
    expect(novo.idsResolvidos).toHaveLength(MAX_IDS_RESOLVIDOS);
    expect(novo.idsResolvidos?.at(-1)).toBe("f1"); // o mais novo fica
    expect(novo.idsResolvidos).not.toContain("velho-0"); // o mais velho sai
  });
});
