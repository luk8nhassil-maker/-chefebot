import { vi, describe, test, expect, beforeEach } from "vitest";

const store = new Map<string, unknown>();

function realGet(key: string) {
  return store.has(key) ? store.get(key) : null;
}
function realSet(key: string, value: unknown, opts?: { nx?: boolean; ex?: number }) {
  if (opts?.nx && store.has(key)) return null;
  store.set(key, value);
  return "OK";
}
function realDel(key: string) {
  store.delete(key);
  return 1;
}
function realEval(_script: string, keys: string[], args: string[]) {
  if (keys.length === 1) {
    const [key] = keys;
    const [token] = args;
    if (store.get(key) === token) {
      store.delete(key);
      return 1;
    }
    return 0;
  }
  const [lockKey, estadoKey] = keys;
  const [token, estadoJson] = args;
  if (store.get(lockKey) === token) {
    store.set(estadoKey, JSON.parse(estadoJson as unknown as string));
    return 1;
  }
  return 0;
}

vi.mock("@/lib/redis", () => ({
  redis: {
    get: vi.fn(async (key: string) => realGet(key)),
    set: vi.fn(async (key: string, value: unknown, opts?: { nx?: boolean; ex?: number }) => realSet(key, value, opts)),
    del: vi.fn(async (key: string) => realDel(key)),
    eval: vi.fn(async (script: string, keys: string[], args: string[]) => realEval(script, keys, args)),
  },
}));

import {
  creditarPontosPedidoEntregue,
  salvarConfigFidelidadePontos,
  obterSaldoPontos,
  obterRecompensasPontos,
  obterReservasResgatePontos,
  reservarResgatePontos,
  confirmarResgatePontos,
  cancelarReservaResgatePontos,
  comNovaMetaEstrelas,
  metaEstrelasDoCliente,
  type ConfigFidelidadePontos,
  type MovimentoPontos,
  reverterResgateConfirmado,
  garantirPresenteEstrelas,
  registrarMovimentoPontosIdempotente,
} from "./fidelidade";

beforeEach(async () => {
  store.clear();
  await salvarConfigFidelidadePontos({
    ativo: true,
    metaPontos: 100,
    valorPizzaFamiliaReferencia: 60,
    descricaoRecompensa: "1 Pizza Família",
  });
});

async function clienteComRecompensaDisponivel(telefone: string, total = 100) {
  await creditarPontosPedidoEntregue({ id: `ped_setup_${telefone}`, status: "entregue", telefone, total });
  const clienteId = `cli_${telefone}`;
  const [recompensa] = await obterRecompensasPontos(clienteId);
  return { clienteId, recompensaId: recompensa.recompensaId };
}

describe("reservarResgatePontos", () => {
  test("reserva uma recompensa disponível, revalidando saldo/meta/config no momento", async () => {
    const { clienteId, recompensaId } = await clienteComRecompensaDisponivel("86999991001");

    const reserva = await reservarResgatePontos(clienteId, recompensaId);
    expect(reserva.status).toBe("reservado");
    expect(reserva.pontosReservados).toBe(100);
    expect(reserva.valorDescontoMaximo).toBe(60);
    expect(reserva.resgateId).toBeTruthy();

    // reserva nao debita pontos por si so
    expect((await obterSaldoPontos(clienteId)).disponivel).toBe(100);
  });

  test("chamar de novo enquanto a reserva ainda está ativa devolve a MESMA reserva (nunca duplica)", async () => {
    const { clienteId, recompensaId } = await clienteComRecompensaDisponivel("86999991002");
    const primeira = await reservarResgatePontos(clienteId, recompensaId);
    const segunda = await reservarResgatePontos(clienteId, recompensaId);
    expect(segunda.resgateId).toBe(primeira.resgateId);

    const reservas = await obterReservasResgatePontos(clienteId);
    expect(reservas).toHaveLength(1);
  });

  test("recompensa inexistente lança erro", async () => {
    const { clienteId } = await clienteComRecompensaDisponivel("86999991003");
    await expect(reservarResgatePontos(clienteId, "rcp_inexistente")).rejects.toThrow(/nao encontrada/i);
  });

  test("recompensa já resgatada não pode ser reservada de novo", async () => {
    const { clienteId, recompensaId } = await clienteComRecompensaDisponivel("86999991004");
    const reserva = await reservarResgatePontos(clienteId, recompensaId);
    await confirmarResgatePontos(clienteId, reserva.resgateId, "ped_confirmado_1");

    await expect(reservarResgatePontos(clienteId, recompensaId)).rejects.toThrow(/nao esta mais disponivel/i);
  });

  test("saldo caiu abaixo da meta entre o desbloqueio e a tentativa de reserva: revalidação bloqueia", async () => {
    const { clienteId, recompensaId } = await clienteComRecompensaDisponivel("86999991005");
    // um estorno derruba o saldo abaixo da meta ANTES do cliente tentar resgatar —
    // aplicarQuedaAbaixoDaMeta (Fase A) já marca a recompensa como "expirada"
    // automaticamente nesse momento, então a reserva é bloqueada logo na
    // checagem de status (defesa em profundidade: mesmo que isso não
    // acontecesse, a checagem de saldo/meta abaixo bloquearia igual).
    const { registrarMovimentoPontosIdempotente } = await import("./fidelidade");
    await registrarMovimentoPontosIdempotente(clienteId, {
      eventoId: "estornado:revalidacao",
      pedidoId: "ped_setup_86999991005",
      tipo: "estornado",
      pontos: 50,
      motivo: "correção",
    });

    await expect(reservarResgatePontos(clienteId, recompensaId)).rejects.toThrow(/nao esta mais disponivel/i);
  });

  test("defesa em profundidade: mesmo com status 'disponivel' salvo, saldo real abaixo da meta bloqueia a reserva", async () => {
    const { clienteId, recompensaId } = await clienteComRecompensaDisponivel("86999991015");
    // Simula diretamente no store um estado inconsistente (status "disponivel"
    // preservado, mas saldo real abaixo da meta) — cenário que não deveria
    // acontecer via fluxo normal, mas a revalidação de saldo/meta na reserva
    // protege mesmo assim, nunca confiando só no status salvo.
    const chaveEstado = `fidelidade:pontos:estado:${clienteId}`;
    const estado = store.get(chaveEstado) as { extrato: Array<Record<string, unknown>> };
    estado.extrato.push({
      movimentoId: "m-forcado",
      clienteId,
      pedidoId: "ped_forcado",
      tipo: "estornado",
      pontos: 50,
      motivo: "simulacao de inconsistencia",
      createdAt: new Date().toISOString(),
      eventoId: "estornado:forcado",
    });
    store.set(chaveEstado, estado);

    await expect(reservarResgatePontos(clienteId, recompensaId)).rejects.toThrow(/saldo atual nao atende/i);
  });

  test("fidelidade desativada bloqueia a reserva mesmo com recompensa aberta", async () => {
    const { clienteId, recompensaId } = await clienteComRecompensaDisponivel("86999991006");
    await salvarConfigFidelidadePontos({ ativo: false, metaPontos: 100, valorPizzaFamiliaReferencia: 60, descricaoRecompensa: "1 Pizza Família" });
    await expect(reservarResgatePontos(clienteId, recompensaId)).rejects.toThrow(/nao esta ativa/i);
  });
});

describe("confirmarResgatePontos", () => {
  test("confirma a reserva: debita os pontos, marca recompensa 'resgatada', saldo residual preservado", async () => {
    const { clienteId, recompensaId } = await clienteComRecompensaDisponivel("86999992001", 150); // saldo 150, meta 100
    const reserva = await reservarResgatePontos(clienteId, recompensaId);

    const movimento = await confirmarResgatePontos(clienteId, reserva.resgateId, "ped_confirma_1");
    expect(movimento?.tipo).toBe("resgatado");
    expect(movimento?.pontos).toBe(100);

    // saldo residual: 150 - 100 = 50, continua guardado (nao zera)
    expect((await obterSaldoPontos(clienteId)).disponivel).toBe(50);

    const [recompensa] = await obterRecompensasPontos(clienteId);
    expect(recompensa.status).toBe("resgatada");

    const [reservaFinal] = await obterReservasResgatePontos(clienteId);
    expect(reservaFinal.status).toBe("confirmado");
    expect(reservaFinal.pedidoId).toBe("ped_confirma_1");
  });

  test("reprocessar a confirmação do mesmo pedido/reserva é idempotente — não duplica o débito", async () => {
    const { clienteId, recompensaId } = await clienteComRecompensaDisponivel("86999992002", 150);
    const reserva = await reservarResgatePontos(clienteId, recompensaId);

    await confirmarResgatePontos(clienteId, reserva.resgateId, "ped_confirma_2");
    await confirmarResgatePontos(clienteId, reserva.resgateId, "ped_confirma_2");
    await confirmarResgatePontos(clienteId, reserva.resgateId, "ped_confirma_2");

    expect((await obterSaldoPontos(clienteId)).disponivel).toBe(50);
  });

  test("reserva expirada não pode ser confirmada", async () => {
    const { clienteId, recompensaId } = await clienteComRecompensaDisponivel("86999992003");
    const reserva = await reservarResgatePontos(clienteId, recompensaId);

    // simula expiração manipulando o estado diretamente no store (mesma chave que a lib usa)
    const chaveEstado = `fidelidade:pontos:estado:${clienteId}`;
    const estado = store.get(chaveEstado) as { reservas: Array<Record<string, unknown>> };
    estado.reservas = estado.reservas.map((r) => (r.resgateId === reserva.resgateId ? { ...r, expiraEm: new Date(Date.now() - 1000).toISOString() } : r));
    store.set(chaveEstado, estado);

    await expect(confirmarResgatePontos(clienteId, reserva.resgateId, "ped_confirma_3")).rejects.toThrow(/expirada/i);
  });

  test("reserva inexistente lança erro", async () => {
    const { clienteId } = await clienteComRecompensaDisponivel("86999992004");
    await expect(confirmarResgatePontos(clienteId, "rsg_inexistente", "ped_x")).rejects.toThrow(/nao encontrada/i);
  });

  test("dois resgates simultâneos da mesma reserva nunca consomem o saldo duas vezes (concorrência)", async () => {
    const { clienteId, recompensaId } = await clienteComRecompensaDisponivel("86999992005", 150);
    const reserva = await reservarResgatePontos(clienteId, recompensaId);

    const resultados = await Promise.all([
      confirmarResgatePontos(clienteId, reserva.resgateId, "ped_conc_1"),
      confirmarResgatePontos(clienteId, reserva.resgateId, "ped_conc_1"),
    ]);
    // ambos usam o MESMO pedidoId (mesma tentativa de checkout, ex.: duplo clique) — idempotente por eventoId
    const comMovimento = resultados.filter((r) => r !== null);
    expect(comMovimento.length).toBeGreaterThanOrEqual(1);
    expect((await obterSaldoPontos(clienteId)).disponivel).toBe(50); // debitado uma unica vez
  });
});

describe("cancelarReservaResgatePontos", () => {
  test("cancela uma reserva ainda não confirmada — recompensa continua disponível", async () => {
    const { clienteId, recompensaId } = await clienteComRecompensaDisponivel("86999993001");
    const reserva = await reservarResgatePontos(clienteId, recompensaId);

    expect(await cancelarReservaResgatePontos(clienteId, reserva.resgateId)).toBe(true);

    const [reservaFinal] = await obterReservasResgatePontos(clienteId);
    expect(reservaFinal.status).toBe("cancelado");

    const [recompensa] = await obterRecompensasPontos(clienteId);
    expect(recompensa.status).toBe("disponivel"); // nunca foi debitada, continua aberta

    // uma nova reserva pode ser criada normalmente depois
    const novaReserva = await reservarResgatePontos(clienteId, recompensaId);
    expect(novaReserva.resgateId).not.toBe(reserva.resgateId);
  });

  test("cancelar reserva já confirmada não tem efeito (idempotente, retorna false)", async () => {
    const { clienteId, recompensaId } = await clienteComRecompensaDisponivel("86999993002", 150);
    const reserva = await reservarResgatePontos(clienteId, recompensaId);
    await confirmarResgatePontos(clienteId, reserva.resgateId, "ped_x2");

    expect(await cancelarReservaResgatePontos(clienteId, reserva.resgateId)).toBe(false);
    expect((await obterSaldoPontos(clienteId)).disponivel).toBe(50); // saldo intacto
  });

  test("cancelar reserva inexistente nunca lança erro, só retorna false", async () => {
    expect(await cancelarReservaResgatePontos("cli_qualquer", "rsg_nao_existe")).toBe(false);
  });
});

describe("reverterResgateConfirmado — restauração idempotente no cancelamento do pedido", () => {
  test("devolve os pontos gastos e reabre a recompensa quando o pedido é cancelado depois de confirmado", async () => {
    const { clienteId, recompensaId } = await clienteComRecompensaDisponivel("86999994001", 150);
    const reserva = await reservarResgatePontos(clienteId, recompensaId);
    await confirmarResgatePontos(clienteId, reserva.resgateId, "ped_cancelado_1");
    expect((await obterSaldoPontos(clienteId)).disponivel).toBe(50);

    const reversao = await reverterResgateConfirmado(clienteId, reserva.resgateId, "Pedido cancelado apos resgate");
    expect(reversao?.tipo).toBe("ajuste");
    expect(reversao?.pontos).toBe(100);

    expect((await obterSaldoPontos(clienteId)).disponivel).toBe(150); // pontos devolvidos

    const [recompensa] = await obterRecompensasPontos(clienteId);
    expect(recompensa.status).toBe("disponivel"); // reaberta para novo resgate

    const [reservaFinal] = await obterReservasResgatePontos(clienteId);
    expect(reservaFinal.status).toBe("cancelado");
  });

  test("reverter duas vezes não devolve pontos duas vezes (idempotente)", async () => {
    const { clienteId, recompensaId } = await clienteComRecompensaDisponivel("86999994002", 150);
    const reserva = await reservarResgatePontos(clienteId, recompensaId);
    await confirmarResgatePontos(clienteId, reserva.resgateId, "ped_cancelado_2");

    await reverterResgateConfirmado(clienteId, reserva.resgateId, "cancelado");
    await reverterResgateConfirmado(clienteId, reserva.resgateId, "tentativa duplicada");

    expect((await obterSaldoPontos(clienteId)).disponivel).toBe(150);
  });

  test("reverter uma reserva que nunca foi confirmada não tem efeito", async () => {
    const { clienteId, recompensaId } = await clienteComRecompensaDisponivel("86999994003");
    const reserva = await reservarResgatePontos(clienteId, recompensaId);

    const resultado = await reverterResgateConfirmado(clienteId, reserva.resgateId, "nao deveria fazer nada");
    expect(resultado).toBeNull();
    expect((await obterSaldoPontos(clienteId)).disponivel).toBe(100);
  });

  test("compatibilidade com pedidos antigos: reverter resgate nao mexe no modelo antigo de pizzas", async () => {
    const { contarPizzas, creditarFidelidadePedido, obterProgressoFidelidade, salvarConfigFidelidade } = await import("./fidelidade");
    await salvarConfigFidelidade({ ativo: true, pizzasParaPremio: 10, tipoRecompensa: "pizza_gratis", descricaoRecompensa: "Pizza gratis" });
    await creditarFidelidadePedido({ pedidoId: "ped_legado_x", clienteId: "cli_legado_x", pizzas: 5 });

    const { clienteId, recompensaId } = await clienteComRecompensaDisponivel("86999994004", 150);
    const reserva = await reservarResgatePontos(clienteId, recompensaId);
    await confirmarResgatePontos(clienteId, reserva.resgateId, "ped_cancelado_4");
    await reverterResgateConfirmado(clienteId, reserva.resgateId, "cancelado");

    const progressoAntigo = await obterProgressoFidelidade("cli_legado_x");
    expect(progressoAntigo.progresso).toBe(5); // intacto, nao afetado pelo resgate do modelo novo
    expect(contarPizzas([{ kind: "pizza", qty: 1 }])).toBe(1);
  });
});

describe("aumento da meta de Estrelas (50 para 100)", () => {
  const CLIENTE = "cli_86999992009", V1 = { regraVersao: "estrelas-faixas-v1" as const, unidade: "estrelas" as const };
  const ANTES = { ativo: true, metaPontos: 720, descricaoRecompensa: "1 Pizza Família", regraVersao: V1.regraVersao, metaEstrelas: 50, coberturaEconomicaAprovada: true };
  const creditar = (pontos: number, pedidoId: string) => registrarMovimentoPontosIdempotente(CLIENTE, { pedidoId, tipo: "confirmado", pontos, motivo: "teste", ...V1 });
  const abertas = async () => (await obterRecompensasPontos(CLIENTE)).filter((r) => r.status === "disponivel");
  const extrato = () => (store.get(`fidelidade:pontos:estado:${CLIENTE}`) as { extrato: MovimentoPontos[] }).extrato;
  const aumentar = async () => {
    await new Promise((r) => setTimeout(r, 5));
    const nova = comNovaMetaEstrelas(ANTES, 100);
    await salvarConfigFidelidadePontos(nova);
    await new Promise((r) => setTimeout(r, 5));
    return nova;
  };
  const usar = async (pedidoId: string) => {
    const reserva = await reservarResgatePontos(CLIENTE, (await abertas())[0].recompensaId);
    await confirmarResgatePontos(CLIENTE, reserva.resgateId, pedidoId);
    return reserva;
  };
  beforeEach(() => salvarConfigFidelidadePontos(ANTES));

  test("cliente novo só ganha com 100", async () => {
    const config = await aumentar();
    await creditar(99, "p1");
    expect(metaEstrelasDoCliente(config, extrato())).toBe(100);
    expect(await abertas()).toHaveLength(0);
    await creditar(1, "p2");
    expect((await usar("r1")).pontosReservados).toBe(100);
    expect(extrato().at(-1)?.saldoApos).toBe(0);
  });
  test("quem já juntava ganha a primeira com 50; a segunda, só com 100", async () => {
    await creditar(45, "p1");
    const config = await aumentar();
    expect(metaEstrelasDoCliente(config, extrato())).toBe(50);
    await creditar(5, "p2");
    expect((await usar("r1")).pontosReservados).toBe(50);
    expect(metaEstrelasDoCliente(config, extrato())).toBe(100);
    await creditar(99, "p3");
    expect(await abertas()).toHaveLength(0);
    await creditar(1, "p4");
    expect((await usar("r2")).pontosReservados).toBe(100);
  });
  test("quem já tinha 50 ainda ganha com 50, uma vez; depois passa a valer 100", async () => {
    await creditar(60, "p1");
    const config = await aumentar();
    await creditar(5, "p2");
    expect(await abertas()).toHaveLength(1);
    const reserva = await usar("r1");
    expect(reserva.pontosReservados).toBe(50);
    expect(metaEstrelasDoCliente(config, extrato())).toBe(100);
    await creditar(50, "p3");
    expect(await abertas()).toHaveLength(0);
    await reverterResgateConfirmado(CLIENTE, reserva.resgateId, "cancelado");
    expect(metaEstrelasDoCliente(config, extrato())).toBe(50);
  });
  test("só perde a regra antiga se todas as compras antigas forem canceladas", async () => {
    await creditar(5, "p2");
    const config = await aumentar();
    await creditar(9, "p3");
    const estornar = (pedidoId: string, pontos: number) => registrarMovimentoPontosIdempotente(CLIENTE, { pedidoId, tipo: "estornado", pontos, motivo: "cancelado", ...V1 });
    await estornar("p3", 9);
    expect(metaEstrelasDoCliente(config, extrato())).toBe(50);
    await estornar("p2", 5);
    expect(metaEstrelasDoCliente(config, extrato())).toBe(100);
    expect(await abertas()).toHaveLength(0);
  });
  test("diminuir a meta não guarda nada, e salvar a mesma meta não muda nada", () => {
    expect(comNovaMetaEstrelas<Pick<ConfigFidelidadePontos, "metaEstrelas" | "metasEstrelasAnteriores">>({ metaEstrelas: 100 }, 60).metasEstrelasAnteriores).toEqual([]);
    expect(comNovaMetaEstrelas({}, 50)).toEqual({ metaEstrelas: 50 });
  });
});

describe("resgate com Estrelas (50 estrelas)", () => {
  const CONFIG = {
    ativo: true, metaPontos: 720, valorPizzaFamiliaReferencia: 60, descricaoRecompensa: "1 Pizza Família",
    regraVersao: "estrelas-faixas-v1" as const, metaEstrelas: 50, coberturaEconomicaAprovada: true,
  };
  const CLIENTE = "cli_86999992001";
  const creditar = (pontos: number, pedidoId: string) => registrarMovimentoPontosIdempotente(CLIENTE, {
    pedidoId, tipo: "confirmado", pontos, motivo: "teste", regraVersao: "estrelas-faixas-v1", unidade: "estrelas",
  });
  const abertas = async () => (await obterRecompensasPontos(CLIENTE)).filter((r) => r.status === "disponivel");
  const saldo = async () => (await obterEstrelas()).at(-1)?.saldoApos;
  const obterEstrelas = async () => (store.get(`fidelidade:pontos:estado:${CLIENTE}`) as { extrato: Array<{ saldoApos?: number; regraVersao?: string }> }).extrato;

  beforeEach(() => salvarConfigFidelidadePontos(CONFIG));

  test("reserva 50 estrelas cobrindo R$ 50, sem usar a meta nem o valor do modelo legado", async () => {
    await creditar(60, "p1");
    const reserva = await reservarResgatePontos(CLIENTE, (await abertas())[0].recompensaId);
    expect(reserva).toMatchObject({ pontosReservados: 50, valorDescontoMaximo: 50, regraVersao: "estrelas-faixas-v1" });
  });

  test("o valor coberto acompanha a configuração", async () => {
    await salvarConfigFidelidadePontos({ ...CONFIG, tetoPizzaEstrelas: 55 });
    await creditar(50, "p1");
    expect((await reservarResgatePontos(CLIENTE, (await abertas())[0].recompensaId)).valorDescontoMaximo).toBe(55);
  });

  test("confirmar desconta 50 uma única vez e cancelar devolve o mesmo presente", async () => {
    await creditar(60, "p1");
    const reserva = await reservarResgatePontos(CLIENTE, (await abertas())[0].recompensaId);
    await confirmarResgatePontos(CLIENTE, reserva.resgateId, "p2");
    await confirmarResgatePontos(CLIENTE, reserva.resgateId, "p2").catch(() => null);
    expect(await saldo()).toBe(10);
    expect(await abertas()).toHaveLength(0);

    await reverterResgateConfirmado(CLIENTE, reserva.resgateId, "cancelado");
    expect(await reverterResgateConfirmado(CLIENTE, reserva.resgateId, "cancelado")).toBeNull();
    expect(await saldo()).toBe(60);
    expect((await abertas()).map((r) => r.recompensaId)).toEqual([reserva.recompensaId]);
  });

  test("com 100 ou mais, o próximo presente abre após o resgate, e nunca há dois abertos", async () => {
    await creditar(110, "p1");
    const reserva = await reservarResgatePontos(CLIENTE, (await abertas())[0].recompensaId);
    await confirmarResgatePontos(CLIENTE, reserva.resgateId, "p2");
    expect(await saldo()).toBe(60);
    expect(await abertas()).toHaveLength(1);
    await reverterResgateConfirmado(CLIENTE, reserva.resgateId, "cancelado");
    expect(await saldo()).toBe(110);
    expect(await abertas()).toHaveLength(1);
  });

  test("quem passou de 50 antes da liberação recebe um presente, uma vez só", async () => {
    await salvarConfigFidelidadePontos({ ...CONFIG, coberturaEconomicaAprovada: false });
    await creditar(72, "p1");
    expect(await garantirPresenteEstrelas(CLIENTE)).toHaveLength(0);
    await salvarConfigFidelidadePontos(CONFIG);
    await Promise.all([garantirPresenteEstrelas(CLIENTE), garantirPresenteEstrelas(CLIENTE)]);
    expect(await abertas()).toHaveLength(1);
  });

  test("sem cobertura aprovada, nem reserva nem confirmação passam", async () => {
    await creditar(60, "p1");
    const { recompensaId } = (await abertas())[0];
    const reserva = await reservarResgatePontos(CLIENTE, recompensaId);
    await salvarConfigFidelidadePontos({ ...CONFIG, coberturaEconomicaAprovada: false });
    await expect(confirmarResgatePontos(CLIENTE, reserva.resgateId, "p2")).rejects.toThrow(/bloqueado/i);
    await expect(reservarResgatePontos(CLIENTE, recompensaId)).rejects.toThrow(/bloqueado/i);
    expect(await saldo()).toBe(60);
  });

  test("reserva em pontos legados não é confirmada depois da troca para Estrelas", async () => {
    await salvarConfigFidelidadePontos({ ativo: true, metaPontos: 100, valorPizzaFamiliaReferencia: 60, descricaoRecompensa: "1 Pizza Família" });
    const { clienteId, recompensaId } = await clienteComRecompensaDisponivel("86999992002");
    const reserva = await reservarResgatePontos(clienteId, recompensaId);
    await salvarConfigFidelidadePontos(CONFIG);
    await expect(confirmarResgatePontos(clienteId, reserva.resgateId, "p2")).rejects.toThrow(/outra regra/i);
  });
});
