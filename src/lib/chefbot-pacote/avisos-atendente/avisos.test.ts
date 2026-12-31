import { describe, expect, it } from "vitest";
import {
  ESTADO_VAZIO,
  adicionarAviso,
  agruparAvisos,
  avisoExpirado,
  avisosDoCard,
  limparAvisosDoCliente,
  pedidoNasceu,
  removerExpirados,
  temUrgenteAgrupado,
  totalBotaoAvisos,
  type Aviso,
  type EstadoAvisos,
} from "./avisos";

const T0 = new Date("2026-12-30T19:00:00-03:00").getTime();
const MIN = 60_000;

function aviso(parcial: Partial<Aviso> & Pick<Aviso, "id" | "telefone" | "tipo">): Aviso {
  return { criadoEm: T0, ...parcial };
}

function estadoCom(...avisos: Aviso[]): EstadoAvisos {
  return avisos.reduce(adicionarAviso, ESTADO_VAZIO);
}

describe("avisos agrupados", () => {
  it("uma linha por cliente, ícones do que chegou e hora do último", () => {
    const estado = estadoCom(
      aviso({ id: "1", telefone: "5511", nome: "Ana", tipo: "video", criadoEm: T0 }),
      aviso({ id: "2", telefone: "5511", tipo: "foto", criadoEm: T0 + 2 * MIN }),
      aviso({ id: "3", telefone: "5511", tipo: "video", criadoEm: T0 + 5 * MIN }),
      aviso({ id: "4", telefone: "5522", nome: "Beto", tipo: "audio", criadoEm: T0 + MIN }),
    );
    const linhas = agruparAvisos(estado);
    expect(linhas).toHaveLength(2);
    expect(totalBotaoAvisos(estado)).toBe(2); // Avisos 2 = 2 clientes esperando
    const ana = linhas.find((l) => l.telefone === "5511")!;
    expect(ana.nome).toBe("Ana");
    expect(ana.icones).toEqual(["video", "foto"]); // sem repetir, recente primeiro
    expect(ana.contagens.video).toBe(2);
    expect(ana.total).toBe(3);
    expect(ana.ultimoEm).toBe(T0 + 5 * MIN);
    expect(ana.urgente).toBe(false); // vídeo/foto comum = quieto
  });

  it("urgente destaca e vai pra frente; resto quieto", () => {
    const estado = estadoCom(
      aviso({ id: "1", telefone: "5511", tipo: "foto", criadoEm: T0 + 10 * MIN }),
      aviso({
        id: "2",
        telefone: "5522",
        tipo: "cancelar-pedido",
        criadoEm: T0,
        motivo: "Cliente quer cancelar o pedido",
      }),
      aviso({ id: "3", telefone: "5533", tipo: "comprovante-conferencia", criadoEm: T0 + MIN }),
      aviso({ id: "4", telefone: "5544", tipo: "localizacao-entrega", criadoEm: T0 + 2 * MIN }),
      aviso({ id: "5", telefone: "5555", tipo: "localizacao", criadoEm: T0 + 3 * MIN }),
    );
    const linhas = agruparAvisos(estado);
    // urgentes primeiro, espera mais antiga primeiro (auditoria); quietos recentes primeiro
    expect(linhas.map((l) => l.telefone)).toEqual(["5522", "5533", "5544", "5511", "5555"]);
    expect(linhas[0].urgente).toBe(true);
    expect(linhas[0].motivosUrgentes).toEqual(["Cliente quer cancelar o pedido"]);
    expect(linhas[4].urgente).toBe(false); // localização comum não é urgente
    expect(temUrgenteAgrupado(estado)).toBe(true);
  });

  it("não duplica aviso com o mesmo id (reentrega de webhook)", () => {
    const a = aviso({ id: "msg-1", telefone: "5511", tipo: "video" });
    const estado = estadoCom(a, a);
    expect(estado.avisos).toHaveLength(1);
  });

  it("pedido nasceu: aviso vai pro card e sai do agrupado; sem pedido fica", () => {
    let estado = estadoCom(
      aviso({ id: "1", telefone: "5511", tipo: "localizacao-entrega", motivo: "Localização da entrega" }),
      aviso({ id: "2", telefone: "5522", tipo: "foto" }),
    );
    estado = pedidoNasceu(estado, "5511", "pedido-9");
    expect(agruparAvisos(estado).map((l) => l.telefone)).toEqual(["5522"]);
    expect(avisosDoCard(estado, "pedido-9").map((a) => a.id)).toEqual(["1"]);
    // urgente no card continua contando no botão (auditoria): 2 clientes esperando
    expect(totalBotaoAvisos(estado)).toBe(2);
  });

  it("atendente respondeu: some botão e painel daquele cliente", () => {
    const estado = estadoCom(
      aviso({ id: "1", telefone: "5511", tipo: "reclamacao" }),
      aviso({ id: "2", telefone: "5511", tipo: "foto", pedidoId: "pedido-9" }),
      aviso({ id: "3", telefone: "5522", tipo: "audio" }),
    );
    const { estado: novo, removidos } = limparAvisosDoCliente(estado, "5511");
    expect(removidos).toBe(2);
    expect(agruparAvisos(novo).map((l) => l.telefone)).toEqual(["5522"]);
    expect(avisosDoCard(novo, "pedido-9")).toEqual([]);
    const vazio = limparAvisosDoCliente(novo, "5522").estado;
    expect(totalBotaoAvisos(vazio)).toBe(0); // botão some
  });

  it("não expira sozinho: nem em 11 minutos, nem em 24 horas (corrige TTL de 10min)", () => {
    const a = aviso({ id: "1", telefone: "5511", tipo: "pedir-atendente" });
    expect(avisoExpirado(a, T0 + 11 * MIN)).toBe(false);
    expect(avisoExpirado(a, T0 + 24 * 60 * MIN)).toBe(false);
    const estado = estadoCom(a);
    expect(removerExpirados(estado, T0 + 24 * 60 * MIN).avisos).toHaveLength(1);
  });
});
