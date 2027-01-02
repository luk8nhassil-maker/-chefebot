// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { buildSimpleCatalog } from "@/lib/catalog/simpleProducts";
import { MENU } from "@/lib/menu";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));

const CARDAPIO_TESTE = {
  sizes: [], saltyFlavors: [], sweetFlavors: [], borders: [],
  bebidas: [{ name: "Refrigerante 2L", price: 12 }, { name: "Água com gás", price: 6 }],
  sucos: [], neighborhoods: [],
};

const CARDAPIO_PIZZA_OPCIONAIS = {
  ...CARDAPIO_TESTE,
  pizzaCatalog: {
    sizes: [{ id: "pizza-p", code: "P", label: "Pequena", fatias: 4 }],
    flavors: [{ id: "mussarela", name: "Mussarela", category: "tradicional", ingredients: "", available: true, pricesBySizeCode: { P: 3300 } }],
    borders: [
      { id: "borda-catupiry", label: "Catupiry", available: true, pricesBySizeCode: { P: 500, M: 500, G: 500, F: 500 } },
      { id: "borda-cheddar", label: "Cheddar", available: true, pricesBySizeCode: { P: 700, M: 700, G: 700, F: 700 } },
      { id: "borda-chocolate", label: "Chocolate", available: true, pricesBySizeCode: { P: 800, M: 800, G: 800, F: 800 } },
    ],
    addOns: [{ id: "add-bacon", label: "Bacon", available: true, pricesBySizeCode: { P: 700, M: 700, G: 700, F: 700 } }],
  },
};

const CARDAPIO_PRODUTO_ADICIONAL = {
  ...CARDAPIO_TESTE,
  catalog: {
    lanches: [], hamburgueres: [], calzone: [], pastelForno: [],
    macarronadas: [{
      id: "mac-teste", name: "Macarronada Teste", priceCents: 3000, available: true, strategy: "size",
      sizes: [{ id: "mac-p", code: "P", priceCents: 3000 }],
      addOnGroup: { max: 1, options: [{ id: "add-ovo", label: "Ovo", priceCents: 500, available: true }] },
    }],
    sucos: [], vitaminas: [], bebidas: [],
  },
};

type ItemMock = { kind: "simple" | "pizza"; name: string; detail?: string; price: number; qty: number };
type RodadaMock = {
  id: string; numero: number; status: "rascunho" | "enviando" | "enviada" | "falha_envio";
  itens: ItemMock[]; subtotal: number; criadaEm: string; atualizadaEm: string;
  enviadaEm?: string; pedidoId?: string; pedidoNumero?: number;
  pedidoStatus?: "novo" | "em_preparo" | "saiu_entrega" | "entregue" | "cancelado";
  pedidoStatusAtualizadoEm?: string; erroUltimaTentativa?: string; edicaoOficialDisponivel?: boolean;
};
type ComandaMock = {
  id: string; numero: number; cliente?: string; mesa?: string; complemento?: string;
  itens: ItemMock[]; status: "aberta" | "enviada" | "fechada"; abertaEm: string;
  pedidoId?: string; pedidoNumero?: number; rodadas: RodadaMock[];
};

function subtotalDe(itens: ItemMock[]) { return itens.reduce((s, i) => s + i.price * i.qty, 0); }
function totalParcialDe(c: ComandaMock) { return c.rodadas.reduce((s, r) => s + r.subtotal, 0); }
function precoOficial(name: string): number | null {
  const b = CARDAPIO_TESTE.bebidas.find((x) => x.name === name);
  return b ? b.price : null;
}

let seq = 0;
let comandas: ComandaMock[] = [];
let falharProximoEnvio = false;
let falharProximaListagem = false;
let falharProximoSalvamentoItens = false;
let segurarProximoSalvamentoItens: Promise<void> | null = null;
let enviosCriados = 0;
let perderRespostaEdicao = false;
let confirmarEdicoes: Array<{ tokenEdicao: string; rodadaId: string; itens: ItemMock[] }> = [];
let edicoesAplicadas = 0;
let cardapioAtual: unknown = CARDAPIO_TESTE;

function resetMock() {
  seq = 0;
  comandas = [];
  falharProximoEnvio = false;
  falharProximaListagem = false;
  falharProximoSalvamentoItens = false;
  segurarProximoSalvamentoItens = null;
  enviosCriados = 0;
  perderRespostaEdicao = false;
  confirmarEdicoes = [];
  edicoesAplicadas = 0;
  cardapioAtual = CARDAPIO_TESTE;
}

function jsonRes(status: number, body: unknown) {
  return Promise.resolve({ ok: status >= 200 && status < 300, status, json: async () => body } as Response);
}

async function mockFetch(url: string, opts?: RequestInit): Promise<Response> {
  const method = (opts?.method || "GET").toUpperCase();
  const body = opts?.body ? JSON.parse(String(opts.body)) : {};

  if ((url === "/api/cardapio" || url === "/api/cardapio?scope=salao") && method === "GET") return jsonRes(200, cardapioAtual);
  if (url === "/api/salao/logout") return jsonRes(200, { ok: true });

  if (url === "/api/salao/comandas" && method === "GET") {
    if (falharProximaListagem) {
      falharProximaListagem = false;
      return jsonRes(503, { ok: false, error: "Falha simulada de sincronização" });
    }
    return jsonRes(200, { ok: true, comandas: comandas.map((c) => ({ ...c, totalParcial: totalParcialDe(c) })) });
  }

  if (url === "/api/salao/comandas" && method === "POST") {
    const cliente = String(body.cliente || "").trim() || undefined;
    const mesa = body.mesa ? String(body.mesa).trim() || undefined : undefined;
    if (mesa && comandas.some((c) => c.mesa === mesa && c.status !== "fechada")) {
      return jsonRes(409, { ok: false, error: "Esta mesa já tem uma comanda aberta" });
    }
    seq += 1;
    const agora = new Date().toISOString();
    const nova: ComandaMock = {
      id: `comanda_${seq}`, numero: seq, ...(cliente ? { cliente } : {}), mesa, itens: [], status: "aberta", abertaEm: agora,
      rodadas: [{ id: `rodada_${seq}_1`, numero: 1, status: "rascunho", itens: [], subtotal: 0, criadaEm: agora, atualizadaEm: agora }],
    };
    comandas.push(nova);
    return jsonRes(200, { ok: true, comanda: nova });
  }

  const edicao = url.match(/^\/api\/salao\/comandas\/([^/]+)\/edicao$/);
  if (edicao && method === "POST") {
    const c = comandas.find((x) => x.id === edicao[1]);
    if (!c) return jsonRes(404, { ok: false, error: "Comanda não encontrada" });
    if (body.modo === "oficial") {
      const rodada = c.rodadas.find((r) => r.id === body.rodadaId);
      if (body.acao !== "liberar" && rodada?.pedidoStatus !== "novo") {
        return jsonRes(409, { ok: false, error: "Esse pedido já está na cozinha." });
      }
      if (body.acao === "confirmar" && rodada) {
        const repeticao = confirmarEdicoes.some((anterior) => anterior.tokenEdicao === body.tokenEdicao);
        confirmarEdicoes.push(body);
        if (!repeticao) {
          rodada.itens = body.itens;
          rodada.subtotal = subtotalDe(body.itens);
          c.itens = body.itens;
          edicoesAplicadas++;
        }
        if (perderRespostaEdicao) { perderRespostaEdicao = false; throw new Error("Resposta perdeu-se"); }
      }
    }
    return jsonRes(200, { ok: true, comanda: structuredClone(c) });
  }

  const patchCliente = url.match(/^\/api\/salao\/comandas\/([^/]+)\/cliente$/);
  if (patchCliente && method === "PATCH") {
    const c = comandas.find((x) => x.id === patchCliente[1]);
    if (!c) return jsonRes(404, { ok: false, error: "Comanda não encontrada" });
    const cliente = String(body.cliente || "").trim();
    if (!cliente) return jsonRes(400, { ok: false, error: "Informe o nome do cliente" });
    if (typeof body.mesa === "string") {
      const mesa = body.mesa.trim() || undefined;
      if (mesa && comandas.some((outra) => outra.id !== c.id && outra.mesa === mesa && outra.status !== "fechada")) {
        return jsonRes(409, { ok: false, code: "mesa_ocupada", error: "Esta mesa já possui uma comanda aberta." });
      }
      c.mesa = mesa;
    }
    c.cliente = cliente;
    return jsonRes(200, { ok: true, comanda: c });
  }

  const patchComanda = url.match(/^\/api\/salao\/comandas\/([^/]+)$/);
  if (patchComanda && method === "PATCH") {
    const c = comandas.find((x) => x.id === patchComanda[1]);
    if (!c) return jsonRes(404, { ok: false, error: "Comanda não encontrada" });
    if (segurarProximoSalvamentoItens) {
      const pendente = segurarProximoSalvamentoItens;
      segurarProximoSalvamentoItens = null;
      await pendente;
    }
    if (falharProximoSalvamentoItens) {
      falharProximoSalvamentoItens = false;
      return jsonRes(503, { ok: false, error: "Falha simulada ao salvar itens" });
    }
    const itens: ItemMock[] = (body.itens || []).map((i: ItemMock) => ({ ...i, price: precoOficial(i.name) ?? i.price }));
    c.itens = itens;
    c.rodadas[0].itens = itens;
    c.rodadas[0].subtotal = subtotalDe(itens);
    return jsonRes(200, { ok: true, comanda: c });
  }

  const enviarComanda = url.match(/^\/api\/salao\/comandas\/([^/]+)\/enviar$/);
  if (enviarComanda && method === "POST") {
    const c = comandas.find((x) => x.id === enviarComanda[1]);
    if (!c) return jsonRes(404, { ok: false, error: "Comanda não encontrada" });
    if (c.itens.length === 0) return jsonRes(422, { ok: false, error: "Adicione pelo menos um item antes de enviar" });
    if (!c.cliente?.trim()) return jsonRes(422, { ok: false, error: "Informe o nome do cliente antes de enviar" });
    if (falharProximoEnvio) { falharProximoEnvio = false; return jsonRes(500, { ok: false, error: "Falha simulada ao criar o pedido" }); }
    enviosCriados += 1;
    c.status = "enviada";
    c.pedidoId = `ped_${seq}`;
    c.pedidoNumero = enviosCriados;
    c.rodadas[0].status = "enviada";
    c.rodadas[0].enviadaEm = new Date().toISOString();
    c.rodadas[0].pedidoId = c.pedidoId;
    c.rodadas[0].pedidoNumero = c.pedidoNumero;
    c.rodadas[0].pedidoStatus = "novo";
    return jsonRes(200, { ok: true, pedidoId: c.pedidoId, pedidoNumero: c.pedidoNumero, total: subtotalDe(c.itens), comanda: c });
  }

  const criarRodada = url.match(/^\/api\/salao\/comandas\/([^/]+)\/rodadas$/);
  if (criarRodada && method === "POST") {
    const c = comandas.find((x) => x.id === criarRodada[1]);
    if (!c) return jsonRes(404, { ok: false, error: "Comanda não encontrada" });
    const existente = c.rodadas.find((r) => r.status !== "enviada");
    if (existente) return jsonRes(200, { ok: true, rodada: existente, criada: false, comanda: c });
    const agora = new Date().toISOString();
    const numero = Math.max(...c.rodadas.map((r) => r.numero)) + 1;
    const nova: RodadaMock = { id: `rodada_${c.id}_${numero}`, numero, status: "rascunho", itens: [], subtotal: 0, criadaEm: agora, atualizadaEm: agora };
    c.rodadas.push(nova);
    return jsonRes(200, { ok: true, rodada: nova, criada: true, comanda: c });
  }

  const patchRodada = url.match(/^\/api\/salao\/comandas\/([^/]+)\/rodadas\/([^/]+)$/);
  if (patchRodada && method === "PATCH") {
    const c = comandas.find((x) => x.id === patchRodada[1]);
    const r = c?.rodadas.find((x) => x.id === patchRodada[2]);
    if (!c || !r) return jsonRes(404, { ok: false, error: "Rodada não encontrada" });
    if (falharProximoSalvamentoItens) {
      falharProximoSalvamentoItens = false;
      return jsonRes(503, { ok: false, error: "Falha simulada ao salvar itens" });
    }
    const itens: ItemMock[] = (body.itens || []).map((i: ItemMock) => ({ ...i, price: precoOficial(i.name) ?? i.price }));
    r.itens = itens;
    r.subtotal = subtotalDe(itens);
    return jsonRes(200, { ok: true, rodada: r, comanda: c, totalParcial: totalParcialDe(c) });
  }

  const enviarRodada = url.match(/^\/api\/salao\/comandas\/([^/]+)\/rodadas\/([^/]+)\/enviar$/);
  if (enviarRodada && method === "POST") {
    const c = comandas.find((x) => x.id === enviarRodada[1]);
    const r = c?.rodadas.find((x) => x.id === enviarRodada[2]);
    if (!c || !r) return jsonRes(404, { ok: false, error: "Rodada não encontrada" });
    if (r.itens.length === 0) return jsonRes(422, { ok: false, error: "Adicione pelo menos um item antes de enviar" });
    if (!c.cliente?.trim()) return jsonRes(422, { ok: false, error: "Informe o nome do cliente antes de enviar" });
    if (falharProximoEnvio) {
      falharProximoEnvio = false;
      r.status = "falha_envio";
      r.erroUltimaTentativa = "Falha simulada ao criar o pedido";
      return jsonRes(500, { ok: false, error: "Falha simulada ao criar o pedido" });
    }
    enviosCriados += 1;
    r.status = "enviada";
    r.enviadaEm = new Date().toISOString();
    r.pedidoId = `ped_${enviosCriados}`;
    r.pedidoNumero = enviosCriados;
    r.pedidoStatus = "novo";
    return jsonRes(200, { ok: true, rodada: r, pedidoId: r.pedidoId, pedidoNumero: r.pedidoNumero, comanda: c, totalParcial: totalParcialDe(c) });
  }

  const fechar = url.match(/^\/api\/salao\/comandas\/([^/]+)\/fechar$/);
  if (fechar && method === "POST") {
    const c = comandas.find((x) => x.id === fechar[1]);
    if (!c) return jsonRes(404, { ok: false, error: "Comanda não encontrada" });
    const ativoPendente = c.rodadas.some((r) => r.status === "enviada" && (!r.pedidoStatus || r.pedidoStatus === "novo"));
    if (ativoPendente) return jsonRes(409, { ok: false, error: "Confirme todos os pedidos na cozinha antes de receber." });
    c.status = "fechada";
    return jsonRes(200, { ok: true, comanda: c });
  }

  return jsonRes(404, { ok: false, error: `rota não simulada: ${method} ${url}` });
}

beforeEach(() => {
  resetMock();
  vi.stubGlobal("fetch", vi.fn((input: RequestInfo | URL, init?: RequestInit) => mockFetch(String(input), init)));
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false, media: query, onchange: null,
      addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(),
    })),
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sessionStorage.clear();
  localStorage.clear();
});

import SalaoPage from "./page";

// Estes testes clicam por telas inteiras: levam até 3 s sozinhos e passam dos
// 5 s padrão no GitHub, onde a suíte toda roda junto.
vi.setConfig({ testTimeout: 15_000 });

async function iniciarAtendimento(user: ReturnType<typeof userEvent.setup>) {
  render(<SalaoPage />);
  await user.click(await screen.findByRole("button", { name: "Buscar no cardápio" }));
  expect(screen.queryByLabelText("Nome do cliente")).not.toBeInTheDocument();
  await screen.findByPlaceholderText("Buscar produto…");
}

async function adicionarRefrigerante(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByPlaceholderText("Buscar produto…"), "Refrigerante");
  await user.click(await screen.findByRole("button", { name: /Refrigerante 2L/ }));
  expect(await screen.findByText("Refrigerante 2L adicionado")).toBeInTheDocument();
}

describe("/salao — estrutura principal", () => {
  it("mantém cabeçalho, marca, navegação e CTA de novo atendimento", async () => {
    render(<SalaoPage />);
    expect(await screen.findByRole("heading", { name: "Novo pedido" })).toBeInTheDocument();
    expect(screen.getByText("Terminal do salão")).toBeInTheDocument();
    expect(screen.getByText("Salão · ChefeBot")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sair" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Buscar no cardápio" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Novo pedido" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Comandas/ })).toBeInTheDocument();
  });

  it.each([[true, true], [true, false], [false, true]])("voltar usa o Atendimento apenas no desktop da equipe (desktop=%s, equipe=%s)", async (desktop, equipe) => {
    vi.mocked(window.matchMedia).mockImplementation((query: string) => ({
      matches: desktop, media: query, onchange: null,
      addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(),
    }));
    vi.stubGlobal("fetch", vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).endsWith("?capacidade=1")) return jsonRes(equipe ? 200 : 401, { ok: equipe });
      return mockFetch(String(input), init);
    }));
    render(<SalaoPage />);
    await screen.findByRole("heading", { name: "Novo pedido" });
    if (equipe) await screen.findByRole("button", { name: "Equipe do Salão" });
    if (desktop && equipe) expect(await screen.findByRole("link", { name: /Voltar ao Atendimento/ })).toHaveAttribute("href", "/pedidos");
    else expect(screen.queryByRole("link", { name: /Voltar ao Atendimento/ })).not.toBeInTheDocument();
  });

  it("entra na categoria real do cardápio sem criar comanda até o primeiro toque", async () => {
    const user = userEvent.setup();
    render(<SalaoPage />);
    const bebidas = await screen.findByRole("button", { name: "Bebidas" });
    expect(comandas).toHaveLength(0);
    expect(bebidas.querySelector("img")?.getAttribute("src")).toContain("/ilustracoes/home/coca-cola.webp");
    await user.click(bebidas);
    expect(await screen.findByRole("button", { name: /Refrigerante 2L/ })).toBeInTheDocument();
    expect(screen.queryByLabelText("Nome do cliente")).not.toBeInTheDocument();
    expect(comandas).toHaveLength(1);
    expect(enviosCriados).toBe(0);
  });

  it("abre os produtos mesmo se uma lista anterior à abertura chegar atrasada", async () => {
    let segurarLista = false;
    let concluirLista!: () => void;
    vi.stubGlobal("fetch", vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (segurarLista && url === "/api/salao/comandas" && !init?.method) {
        segurarLista = false;
        return new Promise<Response>((resolve) => {
          concluirLista = () => { void jsonRes(200, { ok: true, comandas: [] }).then(resolve); };
        });
      }
      return mockFetch(url, init);
    }));
    const user = userEvent.setup();
    render(<SalaoPage />);
    const bebidas = await screen.findByRole("button", { name: "Bebidas" });
    segurarLista = true;
    fireEvent(window, new Event("focus"));
    await user.click(bebidas);
    expect(await screen.findByRole("button", { name: /Refrigerante 2L/ })).toBeInTheDocument();
    await act(async () => { concluirLista(); });
    expect(screen.getByRole("button", { name: /Refrigerante 2L/ })).toBeInTheDocument();
    expect(enviosCriados).toBe(0);
  });

  it("permite tentar a mesma abertura se a resposta vier sem rodada", async () => {
    const tentativas: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/salao/comandas" && init?.method === "POST") {
        tentativas.push(JSON.parse(String(init.body)).aberturaRequestId);
        if (tentativas.length === 1) {
          return jsonRes(200, { ok: true, comanda: { id: "incompleta", status: "aberta" } });
        }
      }
      return mockFetch(url, init);
    }));
    const user = userEvent.setup();
    render(<SalaoPage />);
    const bebidas = await screen.findByRole("button", { name: "Bebidas" });
    await user.click(bebidas);
    expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível abrir os produtos");
    await user.click(bebidas);
    expect(await screen.findByRole("button", { name: /Refrigerante 2L/ })).toBeInTheDocument();
    expect(tentativas).toHaveLength(2);
    expect(tentativas[0]).toBe(tentativas[1]);
    expect(enviosCriados).toBe(0);
  });

  it("vai da categoria ao recebimento no bilhete, sem abrir pedido ou cobrar ao navegar", async () => {
    cardapioAtual = { ...CARDAPIO_TESTE, payments: ["Pix"] };
    const receberConta = vi.fn();
    vi.stubGlobal("fetch", vi.fn((input: RequestInfo | URL, opts?: RequestInit) => {
      const url = String(input);
      const c = comandas[0];
      const prefixo = c && `/api/salao/comandas/${c.id}`;
      if (prefixo && url === `${prefixo}/fechar` && opts?.method === "POST") {
        expect(c.rodadas[0].pedidoStatus).toBe("entregue");
        return jsonRes(200, { ok: true });
      }
      if (prefixo && url === `${prefixo}/pagamento`) {
        if (opts?.method === "POST") {
          receberConta(JSON.parse(String(opts.body)));
          c.status = "fechada";
          return jsonRes(200, { ok: true, estado: { status: "fechada" } });
        }
        return jsonRes(200, { ok: true, comanda: {
          id: c.id, numero: c.numero, cliente: c.cliente,
          conta: { status: "conta_solicitada" }, totalAtivoCentavos: 1200,
        } });
      }
      return mockFetch(url, opts);
    }));
    const user = userEvent.setup();
    render(<SalaoPage />);
    await user.click(await screen.findByRole("button", { name: "Bebidas" }));
    await user.click(await screen.findByRole("button", { name: /Refrigerante 2L/ }));
    await user.click(await screen.findByRole("button", { name: "Ver sacola" }));
    expect(enviosCriados).toBe(0);
    expect(receberConta).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Continuar" }));
    await user.type(await screen.findByLabelText("Nome do cliente"), "Cliente teste fim a fim");
    expect(screen.getByLabelText("Mesa (opcional)")).not.toBeRequired();
    await user.click(screen.getByRole("button", { name: /Concluir pedido|Enviar para cozinha/ }));
    await screen.findByText(/^Pedido registrado na comanda/);
    expect(enviosCriados).toBe(1);
    await user.click(await screen.findByText("Cliente teste fim a fim"));
    expect(screen.queryByRole("button", { name: "Receber pagamento" })).not.toBeInTheDocument();
    comandas[0].rodadas[0].pedidoStatus = "entregue";
    fireEvent(window, new Event("focus"));
    await user.click(await screen.findByRole("button", { name: "Receber pagamento" }));
    const painel = await screen.findByRole("region", { name: "Receber pagamento da comanda" });
    await user.click(await within(painel).findByRole("radio", { name: "Pix" }));
    await user.click(within(painel).getByRole("button", { name: /Receber.*12,00/ }));
    expect(await within(painel).findByText("Pagamento confirmado")).toBeInTheDocument();
    expect(receberConta).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ requestId: expect.any(String), totalEsperadoCentavos: 1200, pagamento: "Pix" }));
  });

  it("permite começar a testar só com comandas novas e restaurar a lista sem excluir nada", async () => {
    const user = userEvent.setup();
    comandas.push({ id: "teste-historico", numero: 9, cliente: "Bilhete anterior",
      itens: [], status: "enviada", abertaEm: "2026-01-01T10:00:00.000Z", rodadas: [] });
    render(<SalaoPage />);
    await user.click(await screen.findByRole("button", { name: /^Comandas/ }));
    expect(await screen.findByText("Bilhete anterior")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Ver só as novas" }));
    expect(screen.queryByText("Bilhete anterior")).not.toBeInTheDocument();
    expect(screen.getByText(/A cozinha e o caixa não mudaram/)).toBeInTheDocument();
    expect(comandas).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Mostrar todas" }));
    expect(await screen.findByText("Bilhete anterior")).toBeInTheDocument();
    expect(vi.mocked(fetch).mock.calls.every(([, opts]) => !opts?.method || opts.method === "GET")).toBe(true);
  });

  it("em Bebidas usa marca e SKU oficiais, e o menos remove a última unidade da sacola", async () => {
    cardapioAtual = { ...CARDAPIO_TESTE, catalog: buildSimpleCatalog(MENU) };
    const user = userEvent.setup();
    render(<SalaoPage />);
    await user.click(await screen.findByRole("button", { name: "Bebidas" }));
    await user.click(await screen.findByRole("button", { name: "Pepsi" }));
    const lata = await screen.findByRole("button", { name: /Adicionar Pepsi Lata à sacola/ });
    expect(lata.querySelector("img")?.getAttribute("src")).toContain("bebida-pepsi-lata");
    expect(screen.queryByRole("group", { name: "Quantidade de Pepsi Lata" })).not.toBeInTheDocument();
    await user.click(within(lata).getByText(/R\$/));
    const grupo = await screen.findByRole("group", { name: "Quantidade de Pepsi Lata" });
    await user.click(within(grupo).getByRole("button", { name: /Aumentar quantidade/ }));
    await waitFor(() => expect(grupo).toHaveTextContent("2"));
    expect(comandas[0].rodadas[0].itens).toHaveLength(1);
    await user.click(within(grupo).getByRole("button", { name: /Diminuir quantidade/ }));
    await waitFor(() => expect(grupo).toHaveTextContent("1"));
    await user.click(within(grupo).getByRole("button", { name: /Diminuir quantidade/ }));
    await waitFor(() => expect(grupo).not.toBeInTheDocument());
    expect(comandas[0].rodadas[0].itens).toHaveLength(0);
    expect(enviosCriados).toBe(0);
  });

  it("abre o cardápio sem esperar a lista de comandas", async () => {
    let terminarLista: (() => void) | undefined;
    vi.stubGlobal("fetch", vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === "/api/salao/comandas" && !init?.method) {
        return new Promise<Response>(resolve => { terminarLista = () => resolve(new Response(null, { status: 503 })); });
      }
      return mockFetch(String(input), init);
    }));
    render(<SalaoPage />);
    expect(await screen.findByRole("button", { name: "Bebidas" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Comandas/ }));
    expect(screen.getByText("Carregando comandas…")).toBeInTheDocument();
    expect(vi.mocked(fetch).mock.calls.filter(([url, init]) => url === "/api/salao/comandas" && !init?.method)).toHaveLength(1);
    terminarLista?.();
    expect(await screen.findByText("Não consegui atualizar as comandas.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Tentar novamente" })).toBeInTheDocument();
  });

});

describe("/salao — pedido primeiro, nome no final", () => {
  it("não pede nome na abertura e permite ir aos produtos", async () => {
    const user = userEvent.setup();
    render(<SalaoPage />);
    await user.click(await screen.findByRole("button", { name: "Buscar no cardápio" }));
    await screen.findByPlaceholderText("Buscar produto…");
    expect(screen.queryByLabelText("Nome do cliente")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Mesa (opcional)")).not.toBeInTheDocument();
    expect(comandas[0].mesa).toBeUndefined();
    expect(enviosCriados).toBe(0);
  });

  it("mesa fica no final e é opcional", async () => {
    const user = userEvent.setup();
    await iniciarAtendimento(user);
    await adicionarRefrigerante(user);
    await user.click(screen.getByRole("button", { name: "Ver sacola" }));
    await user.click(screen.getByRole("button", { name: /Voltar ao cardápio/ }));
    await user.click(await screen.findByRole("button", { name: "Ver sacola" }));
    await user.click(screen.getByRole("button", { name: "Continuar" }));
    expect(await screen.findByLabelText("Mesa (opcional)")).not.toBeRequired();
    await user.type(screen.getByLabelText("Nome do cliente"), "Ana");
    await user.click(screen.getByRole("button", { name: /Concluir pedido|Enviar para cozinha/ }));
    expect(await screen.findByText(/^Pedido registrado na comanda/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Comandas/, current: "page" })).toBeInTheDocument();
    expect(comandas[0].mesa).toBeUndefined();
    expect(enviosCriados).toBe(1);
  });

  it("nome aparece somente na revisão e bloqueia o envio até ser informado", async () => {
    const user = userEvent.setup();
    await iniciarAtendimento(user);
    await adicionarRefrigerante(user);
    expect(screen.queryByLabelText("Nome do cliente")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Ver sacola" }));
    expect(screen.queryByLabelText("Nome do cliente")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Continuar" }));
    const nome = await screen.findByLabelText("Nome do cliente");
    const enviar = screen.getByRole("button", { name: /Concluir pedido|Enviar para cozinha/ });
    expect(enviar).toBeDisabled();
    await user.type(nome, "Ana");
    expect(enviar).toBeEnabled();
  });

  it("salva o nome e envia o pedido normalmente", async () => {
    const user = userEvent.setup();
    await iniciarAtendimento(user);
    await adicionarRefrigerante(user);
    await user.click(screen.getByRole("button", { name: "Ver sacola" }));
    await user.click(screen.getByRole("button", { name: "Continuar" }));
    await user.type(await screen.findByLabelText("Nome do cliente"), "Ana");
    await user.click(screen.getByRole("button", { name: /Concluir pedido|Enviar para cozinha/ }));
    expect(await screen.findByText(/^Pedido registrado na comanda/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Comandas/, current: "page" })).toBeInTheDocument();
    expect(screen.getByText(/Ana/)).toBeInTheDocument();
    expect(comandas[0].cliente).toBe("Ana");
    expect(enviosCriados).toBe(1);
  });

  it("mesa ocupada preserva o pedido e permite continuar sem mesa", async () => {
    comandas.push({
      id: "c1", numero: 1, cliente: "Bia", mesa: "5", itens: [], status: "aberta", abertaEm: new Date().toISOString(),
      rodadas: [{ id: "r1", numero: 1, status: "rascunho", itens: [], subtotal: 0, criadaEm: "", atualizadaEm: "" }],
    });
    const user = userEvent.setup();
    await iniciarAtendimento(user);
    await adicionarRefrigerante(user);
    await user.click(screen.getByRole("button", { name: "Ver sacola" }));
    await user.click(screen.getByRole("button", { name: "Continuar" }));
    await user.type(await screen.findByLabelText("Nome do cliente"), "Ana");
    await user.type(screen.getByLabelText("Mesa (opcional)"), "5");
    await user.click(screen.getByRole("button", { name: /Concluir pedido|Enviar para cozinha/ }));
    expect(await screen.findByText(/Esta mesa já possui uma comanda aberta/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Escolher outra mesa" })).toBeInTheDocument();
    expect(comandas[1].itens).toHaveLength(1);
    expect(enviosCriados).toBe(0);
    await user.click(screen.getByRole("button", { name: "Continuar sem mesa" }));
    await user.click(screen.getByRole("button", { name: /Concluir pedido|Enviar para cozinha/ }));
    expect(await screen.findByText(/^Pedido registrado na comanda/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Comandas/, current: "page" })).toBeInTheDocument();
    expect(enviosCriados).toBe(1);
    expect(comandas[0].mesa).toBe("5");
    expect(comandas[1].mesa).toBeUndefined();
  });

});

describe("/salao — catálogo e sacola do piloto no fluxo oficial", () => {
  it("usa a mesma arte oficial na lista e na sacola, e opção esgotada não grava", async () => {
    const rascunhoPublico = JSON.stringify({ cart: [{ name: "Pedido do link do cliente", qty: 2 }] });
    sessionStorage.setItem("cf_draft", rascunhoPublico);
    cardapioAtual = {
      ...CARDAPIO_TESTE,
      catalog: {
        ...CARDAPIO_PRODUTO_ADICIONAL.catalog,
        bebidas: [
          { id: "bebida-pepsi-lata", name: "Pepsi Lata", priceCents: 600, available: true, strategy: "fixed" },
          { id: "bebida-jesus-1l", name: "Jesus 1L", priceCents: 800, available: false, strategy: "fixed" },
        ],
      },
    };
    const user = userEvent.setup();
    render(<SalaoPage />);
    await user.click(await screen.findByRole("button", { name: "Bebidas" }));
    expect(await screen.findByRole("heading", { name: "Escolha sua bebida" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /^Jesus/ }));
    expect(screen.getByText("Esgotado")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Adicionar Jesus 1L/ })).not.toBeInTheDocument();
    expect(comandas[0].itens).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: "Voltar" }));
    await user.click(screen.getByRole("button", { name: "Pepsi" }));
    const produto = screen.getByRole("button", { name: /Adicionar Pepsi Lata/ });
    const imagem = produto.querySelector("img")?.getAttribute("src");
    expect(imagem).toContain("/ilustracoes/bebidas/bebida-pepsi-lata.svg");
    await user.click(produto);
    await screen.findByText("Pepsi Lata adicionado");
    await user.click(screen.getByRole("button", { name: "Ver sacola" }));
    expect(await screen.findByRole("heading", { name: "Revisar pedido" })).toBeInTheDocument();
    expect(screen.getByText("Pepsi Lata").closest(".sal-revisao-item")?.querySelector("img")?.getAttribute("src")).toBe(imagem);
    expect(screen.queryByLabelText("Nome do cliente")).not.toBeInTheDocument();
    expect(enviosCriados).toBe(0);
    expect(sessionStorage.getItem("cf_draft")).toBe(rascunhoPublico);
  });

  it("não conta rascunho sem nome em Comandas e permite retomá-lo com os itens", async () => {
    const user = userEvent.setup();
    await iniciarAtendimento(user);
    await adicionarRefrigerante(user);
    await user.click(screen.getByRole("button", { name: "‹ Voltar" }));
    await user.click(await screen.findByRole("button", { name: "Comandas" }));
    expect(await screen.findByText("Nenhum pedido aberto no momento.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Novo pedido" }));
    const rascunhos = await screen.findByText("Rascunhos");
    const detalhes = rascunhos.closest("details");
    expect(detalhes).not.toHaveAttribute("open");
    const continuar = screen.getByText("Continuar pedido").closest("button")!;
    expect(detalhes).toContainElement(continuar);
    expect(screen.queryByText("Pedidos em andamento")).not.toBeInTheDocument();
    await user.click(rascunhos);
    expect(detalhes).toHaveAttribute("open");
    await user.click(continuar);
    expect(await screen.findByRole("heading", { name: "Revisar pedido" })).toBeInTheDocument();
    expect(screen.getByText("Refrigerante 2L")).toBeInTheDocument();
    expect(enviosCriados).toBe(0);
    expect(comandas).toHaveLength(1);
  });
});

describe("/salao — montagem e revisão", () => {
  it("adiciona produto simples, mostra confirmação e total", async () => {
    const user = userEvent.setup();
    await iniciarAtendimento(user);
    await adicionarRefrigerante(user);
    expect(screen.getByText("1 item(ns)")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ver sacola" })).toBeEnabled();
  });

  it("falha ao salvar não confirma nem mantém item fantasma", async () => {
    const user = userEvent.setup();
    await iniciarAtendimento(user);
    falharProximoSalvamentoItens = true;
    await user.type(screen.getByPlaceholderText("Buscar produto…"), "Refrigerante");
    await user.click(await screen.findByRole("button", { name: /Refrigerante 2L/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Falha simulada ao salvar itens");
    expect(screen.queryByText("Refrigerante 2L adicionado")).not.toBeInTheDocument();
    expect(screen.getByText("0 item(ns)")).toBeInTheDocument();
  });

  it("pizza mantém sabor obrigatório e opções diretas de borda e adicionais", async () => {
    const user = userEvent.setup();
    cardapioAtual = CARDAPIO_PIZZA_OPCIONAIS;
    await iniciarAtendimento(user);
    await user.click(await screen.findByRole("button", { name: /Pizza Pequena/ }));
    const continuar = screen.getByRole("button", { name: "Confirmar pizza" });
    expect(continuar).toBeDisabled();
    await user.click(await screen.findByRole("button", { name: /Mussarela/ }));
    expect(continuar).toBeEnabled();
    await user.click(continuar);
    expect(await screen.findByRole("button", { name: /Catupiry/ })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Sem borda" }));
    expect(await screen.findByRole("button", { name: /Bacon/ })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Sem adicionais" }));
    expect(await screen.findByRole("heading", { name: "Revisar pedido" })).toBeInTheDocument();
  });

  it("pizza separa Tradicionais, Especiais e Doces sem perder sabores ao trocar de aba", async () => {
    const user = userEvent.setup();
    const p = CARDAPIO_PIZZA_OPCIONAIS.pizzaCatalog;
    cardapioAtual = { ...CARDAPIO_PIZZA_OPCIONAIS, pizzaCatalog: { ...p, flavors: [
      ...p.flavors,
      { id: "portuguesa", name: "Portuguesa", category: "especial", ingredients: "Ovo", available: true, pricesBySizeCode: { P: 3900 } },
      { id: "chocolate", name: "Chocolate doce", category: "doce", ingredients: "", available: true, pricesBySizeCode: { P: 3700 } },
      { id: "banana", name: "Banana esgotada", category: "doce", ingredients: "", available: false, pricesBySizeCode: { P: 3500 } },
    ] } };
    await iniciarAtendimento(user);
    await user.click(await screen.findByRole("button", { name: /Pizza Pequena/ }));
    await user.click(screen.getByRole("button", { name: /Mussarela.*33,00/ }));
    await user.click(screen.getByRole("button", { name: "Especiais" }));
    expect(screen.queryByRole("button", { name: /Mussarela.*33,00/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Portuguesa.*39,00/ }));
    await user.click(screen.getByRole("button", { name: "Doces" }));
    expect(screen.queryByRole("button", { name: /Banana esgotada/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Chocolate doce/ }));
    expect(screen.getByText(/Máximo de 2 sabores/)).toBeInTheDocument();
    expect(screen.getByLabelText("Valor do produto")).toHaveTextContent("R$ 36,00");
    await user.click(screen.getByRole("button", { name: "Remover sabor Mussarela" }));
    await user.click(screen.getByRole("button", { name: /Chocolate doce/ }));
    expect(screen.getByRole("button", { name: "Remover sabor Portuguesa" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remover sabor Chocolate doce" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Confirmar pizza" }));
    await user.click(screen.getByRole("button", { name: "Sem borda" }));
    await user.click(screen.getByRole("button", { name: "Sem adicionais" }));
    expect(await screen.findByRole("heading", { name: "Revisar pedido" })).toBeInTheDocument();
    expect(screen.getByText(/Portuguesa.*Chocolate doce/)).toBeInTheDocument();
  }, 15000);

  it("atalho de Especiais abre no grupo correto e Mini aceita um sabor sem borda nem adicional", async () => {
    const user = userEvent.setup();
    const p = CARDAPIO_PIZZA_OPCIONAIS.pizzaCatalog;
    cardapioAtual = { ...CARDAPIO_PIZZA_OPCIONAIS, pizzaCatalog: {
      ...p, sizes: [...p.sizes, { id: "pizza-mini", code: "MINI", label: "Mini", fatias: 4 }],
      flavors: [...p.flavors,
        { id: "portuguesa", name: "Portuguesa", category: "especial", ingredients: "", available: true, pricesBySizeCode: { P: 3900, MINI: 2000 } },
        { id: "carne-seca", name: "Carne seca", category: "especial", ingredients: "", available: true, pricesBySizeCode: { P: 3900, MINI: 2000 } },
        { id: "nao-mini", name: "Sem tamanho Mini", category: "especial", ingredients: "", available: true, pricesBySizeCode: { P: 3990 } },
      ],
    } };
    render(<SalaoPage />);
    await user.click(await screen.findByRole("button", { name: "Pizzas Especiais" }));
    await user.click(await screen.findByRole("button", { name: /Pizza Mini/ }));
    expect(screen.getByRole("button", { name: "Especiais" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("button", { name: /Sem tamanho Mini/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Portuguesa/ }));
    await user.click(screen.getByRole("button", { name: /Carne seca/ }));
    expect(screen.queryByRole("button", { name: "Remover sabor Portuguesa" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Adicionar mini" }));
    await screen.findByRole("heading", { name: "Revisar pedido" });
    expect(screen.getByText(/Carne seca/)).toBeInTheDocument();
    expect(screen.queryByText(/Catupiry|Bacon/)).not.toBeInTheDocument();
  });

  it("buscar um sabor encontra o tamanho e abre o filtro na categoria certa", async () => {
    const user = userEvent.setup();
    const p = CARDAPIO_PIZZA_OPCIONAIS.pizzaCatalog;
    cardapioAtual = { ...CARDAPIO_PIZZA_OPCIONAIS, pizzaCatalog: { ...p, flavors: [
      ...p.flavors,
      { id: "banana", name: "Banana com canela", category: "doce", ingredients: "Canela", available: true, pricesBySizeCode: { P: 3600 } },
    ] } };
    await iniciarAtendimento(user);
    await user.type(screen.getByPlaceholderText("Buscar produto…"), "canela");
    await user.click(await screen.findByRole("button", { name: /Pizza Pequena/ }));
    expect(screen.getByRole("button", { name: "Doces" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("searchbox", { name: "Buscar sabor" })).toHaveValue("canela");
    expect(screen.getByRole("button", { name: /Banana com canela.*36,00/ })).toBeInTheDocument();
  });

  it("duas bordas e adicional somam na montagem e sobrevivem à revisão", async () => {
    const user = userEvent.setup();
    cardapioAtual = CARDAPIO_PIZZA_OPCIONAIS;
    await iniciarAtendimento(user);
    fireEvent.click(await screen.findByRole("button", { name: /Pizza Pequena/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Mussarela/ }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar pizza" }));
    fireEvent.click(screen.getByRole("button", { name: /Catupiry/ }));
    fireEvent.click(screen.getByRole("button", { name: /Cheddar/ }));
    expect(screen.getByRole("button", { name: /Chocolate/ })).toBeDisabled();
    expect(screen.getByLabelText("Valor do produto")).toHaveTextContent("R$ 45,00");
    fireEvent.click(screen.getByRole("button", { name: "Continuar 2" }));
    fireEvent.click(screen.getByRole("button", { name: /Bacon/ }));
    expect(screen.getByLabelText("Valor do produto")).toHaveTextContent("R$ 52,00");
    fireEvent.click(screen.getByRole("button", { name: "Continuar 1" }));
    expect(await screen.findByRole("heading", { name: "Revisar pedido" })).toBeInTheDocument();
    expect(await screen.findByText("Catupiry + Cheddar")).toBeInTheDocument();
    expect(screen.getByText("Bacon")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Aumentar Pizza P" }));
    await waitFor(() => expect(screen.getAllByText("R$ 104,00").length).toBeGreaterThan(0));
  }, 15000);

  it("macarronada mostra preço no tamanho e salva o adicional no toque", async () => {
    const user = userEvent.setup();
    cardapioAtual = CARDAPIO_PRODUTO_ADICIONAL;
    await iniciarAtendimento(user);
    await user.type(screen.getByPlaceholderText("Buscar produto…"), "Macarronada Teste");
    await user.click(await screen.findByRole("button", { name: /Macarronada Teste/ }));
    await user.click(await screen.findByRole("button", { name: /Tamanho P.*30,00/ }));
    expect(screen.getByRole("button", { name: "Sem adicional" })).toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: /Ovo/ }));
    expect(await screen.findByRole("heading", { name: "Revisar pedido" })).toBeInTheDocument();
    expect(screen.getAllByText("R$ 35,00").length).toBeGreaterThan(0);
  });

  it("confirma a troca no catálogo preservando cliente, mesa e quantidade", async () => {
    const user = userEvent.setup();
    await iniciarAtendimento(user);
    await adicionarRefrigerante(user);
    fireEvent.click(screen.getByRole("button", { name: "Ver sacola" }));
    expect(screen.queryByLabelText("Nome do cliente")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Continuar" }));
    const nome = await screen.findByLabelText("Nome do cliente");
    fireEvent.change(nome, { target: { value: "Ana Souza" } });
    fireEvent.change(screen.getByLabelText("Mesa (opcional)"), { target: { value: "9" } });
    await user.click(screen.getByRole("button", { name: /Voltar à revisão/ }));
    fireEvent.click(screen.getByRole("button", { name: "Aumentar Refrigerante 2L" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Substituir Refrigerante 2L" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Substituir Refrigerante 2L" }));
    expect(await screen.findByText("Substituir Refrigerante 2L")).toBeInTheDocument();
    fireEvent.change(screen.getByRole("searchbox", { name: "Buscar produto" }), { target: { value: "Água" } });
    fireEvent.click(screen.getByRole("button", { name: /Água com gás/ }));
    expect(await screen.findByRole("button", { name: "Substituir Água com gás" })).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "Continuar" }));
    expect(await screen.findByLabelText("Nome do cliente")).toHaveValue("Ana Souza");
    expect(screen.getByLabelText("Mesa (opcional)")).toHaveValue("9");
    await user.click(screen.getByRole("button", { name: /Voltar à revisão/ }));
    expect(screen.queryByRole("button", { name: "Substituir Refrigerante 2L" })).not.toBeInTheDocument();
    expect(comandas[0].itens).toMatchObject([{ name: "Água com gás", qty: 2 }]);
  }, 10000);

  it("revisão altera quantidade e remove item", async () => {
    const user = userEvent.setup();
    await iniciarAtendimento(user);
    await adicionarRefrigerante(user);
    await user.click(screen.getByRole("button", { name: "Ver sacola" }));
    await user.click(screen.getByRole("button", { name: "Aumentar Refrigerante 2L" }));
    await waitFor(() => expect(screen.getAllByText("R$ 24,00").length).toBeGreaterThan(0));
    await user.click(screen.getByRole("button", { name: "Remover Refrigerante 2L" }));
    expect(screen.getByRole("button", { name: "Continuar" })).toBeDisabled();
  });

  it("aguarda a confirmação da última quantidade antes de enviar para a cozinha", async () => {
    const user = userEvent.setup();
    await iniciarAtendimento(user);
    await adicionarRefrigerante(user);
    await user.click(screen.getByRole("button", { name: "Ver sacola" }));
    let liberar!: () => void;
    segurarProximoSalvamentoItens = new Promise((resolve) => { liberar = resolve; });
    await user.click(screen.getByRole("button", { name: "Aumentar Refrigerante 2L" }));
    const enviar = screen.getByRole("button", { name: "Continuar" });
    expect(enviar).toBeDisabled();
    expect(screen.getByRole("button", { name: "Aumentar Refrigerante 2L" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Adicionar mais itens" })).toBeDisabled();
    await user.click(enviar);
    expect(enviosCriados).toBe(0);
    expect(comandas[0].itens[0].qty).toBe(1);
    liberar();
    await waitFor(() => expect(enviar).toBeEnabled());
    expect(comandas[0].itens[0].qty).toBe(2);
    await user.click(enviar);
    await user.type(await screen.findByLabelText("Nome do cliente"), "Ana Teste");
    await user.click(screen.getByRole("button", { name: "Concluir pedido" }));
    expect(await screen.findByText(/^Pedido registrado na comanda/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Comandas/, current: "page" })).toBeInTheDocument();
    expect(enviosCriados).toBe(1);
  });

  it("bloqueia o envio após erro de gravação até salvar os itens de novo", async () => {
    const user = userEvent.setup();
    await iniciarAtendimento(user);
    await adicionarRefrigerante(user);
    await user.click(screen.getByRole("button", { name: "Ver sacola" }));
    falharProximoSalvamentoItens = true;
    await user.click(screen.getByRole("button", { name: "Aumentar Refrigerante 2L" }));
    expect(await screen.findByText("Falha simulada ao salvar itens")).toBeInTheDocument();
    const enviar = screen.getByRole("button", { name: "Continuar" });
    expect(enviar).toBeDisabled();
    expect(comandas[0].itens[0].qty).toBe(1);
    await user.click(screen.getByRole("button", { name: "Tentar salvar alterações" }));
    await waitFor(() => expect(enviar).toBeEnabled());
    expect(comandas[0].itens[0].qty).toBe(2);
  });

  it("erro ao enviar preserva pedido e permite tentar novamente", async () => {
    const user = userEvent.setup();
    await iniciarAtendimento(user);
    await adicionarRefrigerante(user);
    await user.click(screen.getByRole("button", { name: "Ver sacola" }));
    await user.click(screen.getByRole("button", { name: "Continuar" }));
    await user.type(await screen.findByLabelText("Nome do cliente"), "Ana");
    falharProximoEnvio = true;
    await user.click(screen.getByRole("button", { name: /Concluir pedido|Enviar para cozinha/ }));
    expect(await screen.findByText("Falha simulada ao criar o pedido")).toBeInTheDocument();
    expect(screen.getByText("Refrigerante 2L")).toBeInTheDocument();
    expect(enviosCriados).toBe(0);
    await user.click(screen.getByRole("button", { name: "Tentar novamente" }));
    expect(await screen.findByText(/^Pedido registrado na comanda/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Comandas/, current: "page" })).toBeInTheDocument();
    expect(enviosCriados).toBe(1);
  });
});

describe("/salao — pedidos abertos e continuidade", () => {
  it("filtra comandas reais, sem contar rodadas como comandas nem presumir serviço", async () => {
    const agora = new Date().toISOString();
    const enviada = (id: string, pedidoStatus?: RodadaMock["pedidoStatus"], numero = 1): RodadaMock => ({
      id, numero, status: "enviada", itens: [{ kind: "simple", name: "Refri", price: 12, qty: 1 }],
      subtotal: 12, criadaEm: agora, atualizadaEm: agora, pedidoStatus,
    });
    const comanda = (numero: number, rodadas: RodadaMock[], status: ComandaMock["status"] = "enviada"): ComandaMock => ({
      id: String(numero), numero, cliente: `Cliente ${numero}`, abertaEm: agora, itens: [], rodadas, status,
    });
    comandas.push(
      comanda(1, [enviada("a", "em_preparo"), enviada("b", "novo", 2)]),
      comanda(2, [enviada("c", "saiu_entrega"), enviada("d", "entregue", 2)]),
      comanda(3, [enviada("e", "entregue")]),
      comanda(4, [enviada("f")]),
      comanda(5, [enviada("g", "cancelado")]),
      comanda(6, [], "aberta"),
      comanda(7, [enviada("h", "entregue")], "fechada"),
    );
    render(<SalaoPage />);
    fireEvent.click(await screen.findByRole("button", { name: /^Comandas/ }, { timeout: 4000 }));
    const filtros = within(screen.getByRole("navigation", { name: "Filtrar comandas" }));
    expect(filtros.getByRole("button", { name: "Todas, 6 comandas", pressed: true })).toBeInTheDocument();
    for (const [nome, numero, estado, selo] of [
      ["Aguardando", 1, "waiting", "Aguardando"], ["Na cozinha", 2, "kitchen", "Na cozinha"], ["Servidas", 3, "served", "Servida"],
    ] as const) {
      const botao = filtros.getByRole("button", { name: `${nome}, 1 comanda` });
      fireEvent.click(botao);
      expect(botao).toHaveAttribute("aria-pressed", "true");
      expect(botao).toHaveAttribute("data-stage", estado);
      const card = screen.getByText(`Comanda #${numero}`).closest("button")!;
      expect(within(card).getByText(selo)).toHaveAttribute("data-stage", estado);
      expect(screen.queryAllByText(/^Comanda #/)).toHaveLength(1);
    }
    fireEvent.click(filtros.getByRole("button", { name: "Todas, 6 comandas" }));
    expect(screen.getByText("Rascunho")).toBeInTheDocument();
    expect(screen.queryByText("Comanda #7")).not.toBeInTheDocument();
  }, 12000);

  it("oculta rascunho vazio no cardápio, na fila e no contador de Comandas", async () => {
    const agora = new Date().toISOString();
    comandas.push({ id: "provisorio", numero: 17, cliente: "  ", itens: [], status: "aberta", abertaEm: agora,
      rodadas: [{ id: "r", numero: 1, status: "rascunho", itens: [], subtotal: 0, criadaEm: agora, atualizadaEm: agora }] });
    render(<SalaoPage />);
    expect(await screen.findByRole("button", { name: "Buscar no cardápio" })).toBeInTheDocument();
    expect(screen.queryByText("Rascunhos")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Continuar pedido/ })).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: /^Comandas$/ }));
    expect(screen.getByRole("button", { name: "Todas, 0 comandas" })).toBeInTheDocument();
    expect(screen.queryByText("Comanda #17")).not.toBeInTheDocument();
  });

  it("busca nome sem acento, mesa com zero, e número exato de comanda", async () => {
    const agora = new Date().toISOString();
    comandas.push(...[
      { id: "ana", numero: 12, cliente: "Ângela Silva", mesa: "004" },
      { id: "bob", numero: 4, cliente: "Bruno", mesa: "40" },
    ].map((c): ComandaMock => ({ ...c, itens: [], status: "enviada", rodadas: [], abertaEm: agora })));
    render(<SalaoPage />);
    fireEvent.click(await screen.findByRole("button", { name: /^Comandas/ }));
    const busca = screen.getByRole("searchbox", { name: "Buscar comanda" });
    for (const [termo, nome, outro] of [
      ["angela", "Ângela Silva", "Bruno"], ["mesa 4", "Ângela Silva", "Bruno"],
      ["#04", "Bruno", "Ângela Silva"], ["comanda 12", "Ângela Silva", "Bruno"],
    ]) {
      fireEvent.change(busca, { target: { value: termo } });
      expect(screen.getByText(nome)).toBeInTheDocument();
      expect(screen.queryByText(outro)).not.toBeInTheDocument();
    }
    fireEvent.change(busca, { target: { value: "#99" } });
    expect(screen.getByText("Nenhuma comanda encontrada.")).toBeInTheDocument();
  });

  it("mostra comanda, cliente e estado humano da cozinha", async () => {
    const agora = new Date().toISOString();
    comandas.push({
      id: "c1", numero: 31, cliente: "Carlos", mesa: "9", itens: [], status: "enviada", abertaEm: agora,
      rodadas: [{ id: "r1", numero: 1, status: "enviada", itens: [{ kind: "simple", name: "Refrigerante 2L", price: 12, qty: 1 }], subtotal: 12, criadaEm: agora, atualizadaEm: agora, enviadaEm: agora, pedidoStatus: "em_preparo" }],
    });
    const user = userEvent.setup();
    render(<SalaoPage />);
    await user.click(await screen.findByRole("button", { name: /^Comandas/ }));
    expect(await screen.findByText("Comanda #31")).toBeInTheDocument();
    expect(screen.getByText("Carlos")).toBeInTheDocument();
    expect(screen.getByText("Em preparo")).toBeInTheDocument();
    expect(screen.queryByText(/^enviada$/)).not.toBeInTheDocument();
  });

  it("não junta comandas de clientes iguais", async () => {
    const agora = new Date().toISOString();
    comandas.push(
      { id: "a", numero: 41, cliente: "Teste B", itens: [], status: "enviada", abertaEm: agora, rodadas: [{ id: "ra", numero: 1, status: "enviada", itens: [{ kind: "simple", name: "A", price: 10, qty: 1 }], subtotal: 10, criadaEm: agora, atualizadaEm: agora, pedidoStatus: "novo" }] },
      { id: "b", numero: 42, cliente: "Teste B", itens: [], status: "enviada", abertaEm: agora, rodadas: [{ id: "rb", numero: 1, status: "enviada", itens: [{ kind: "simple", name: "B", price: 12, qty: 1 }], subtotal: 12, criadaEm: agora, atualizadaEm: agora, pedidoStatus: "novo" }] },
    );
    const user = userEvent.setup();
    render(<SalaoPage />);
    await user.click(await screen.findByRole("button", { name: /^Comandas/ }));
    expect(await screen.findByText("Comanda #41")).toBeInTheDocument();
    expect(screen.getByText("Comanda #42")).toBeInTheDocument();
    expect(screen.getAllByText("Teste B")).toHaveLength(2);
  });

  it("complemento preserva nome já existente e volta à cozinha", async () => {
    const agora = new Date().toISOString();
    comandas.push({
      id: "c1", numero: 1, cliente: "Carlos", mesa: "9", itens: [{ kind: "simple", name: "Refrigerante 2L", price: 12, qty: 1 }], status: "enviada", abertaEm: agora,
      rodadas: [{ id: "r1", numero: 1, status: "enviada", itens: [{ kind: "simple", name: "Refrigerante 2L", price: 12, qty: 1 }], subtotal: 12, criadaEm: agora, atualizadaEm: agora, enviadaEm: agora, pedidoStatus: "entregue" }],
    });
    const user = userEvent.setup();
    render(<SalaoPage />);
    await user.click(await screen.findByRole("button", { name: /^Comandas/ }));
    await user.click(await screen.findByText("Carlos"));
    await user.click(screen.getByRole("button", { name: "Adicionar itens" }));
    await user.type(await screen.findByPlaceholderText("Buscar produto…"), "Água");
    await user.click(await screen.findByRole("button", { name: /Água com gás/ }));
    await user.click(screen.getByRole("button", { name: "Ver sacola" }));
    expect(screen.getByLabelText("Nome do cliente")).toHaveValue("Carlos");
    await user.click(screen.getByRole("button", { name: /Concluir pedido|Enviar para cozinha/ }));
    expect(await screen.findByText(/^Pedido registrado na comanda/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Comandas/, current: "page" })).toBeInTheDocument();
  });

  it("oferece pagamento em preparo e protege se outra tela voltou a aguardar a cozinha", async () => {
    const agora = new Date().toISOString();
    comandas.push({
      id: "conta", numero: 32, cliente: "Teste Conta", itens: [], status: "enviada", abertaEm: agora,
      rodadas: [{ id: "r", numero: 1, status: "enviada", itens: [{ kind: "simple", name: "Refrigerante 2L", price: 12, qty: 1 }], subtotal: 12, criadaEm: agora, atualizadaEm: agora, pedidoId: "p1", pedidoStatus: "em_preparo" }],
    });
    const user = userEvent.setup();
    render(<SalaoPage />);
    await user.click(await screen.findByRole("button", { name: /^Comandas/ }));
    await user.click(await screen.findByText("Teste Conta"));
    const receber = screen.getByRole("button", { name: "Receber pagamento" });
    comandas[0].rodadas[0].pedidoStatus = "novo";
    await user.click(receber);
    expect(await screen.findByRole("alert")).toHaveTextContent("Confirme todos os pedidos na cozinha antes de receber.");
  });

  it.each(["primeiro fechamento", "retomada após conflito"])("recebe pelo mesmo bilhete: %s, com o total e os métodos oficiais", async (cenario) => {
    const retomar = cenario === "retomada após conflito";
    const agora = new Date().toISOString();
    comandas.push({
      id: "mesa-inline", numero: 82, cliente: "Cliente Teste", itens: [], status: "enviada", abertaEm: agora,
      rodadas: [{ id: "r", numero: 1, status: "enviada", itens: [{ kind: "simple", name: "Refrigerante 2L", price: 12, qty: 1 }], subtotal: 12, criadaEm: agora, atualizadaEm: agora, pedidoId: "p1", pedidoStatus: "em_preparo" }],
    });
    cardapioAtual = { ...CARDAPIO_TESTE, payments: ["Pix", "Cartão"] };
    let contaSolicitada = false;
    let fechamento: unknown;
    vi.stubGlobal("fetch", vi.fn(async (url: string, opts?: RequestInit) => {
      if (url === "/api/salao/comandas/mesa-inline/fechar" && opts?.method === "POST") {
        contaSolicitada = true;
        return retomar ? jsonRes(409, { ok: false, error: "Pagamento em processamento" }) : jsonRes(200, { ok: true });
      }
      if (url === "/api/salao/comandas/mesa-inline/pagamento" && opts?.method === "POST") {
        fechamento = JSON.parse(String(opts.body));
        comandas[0].status = "fechada";
        return jsonRes(200, { ok: true, estado: { status: "fechada" } });
      }
      if (url === "/api/salao/comandas/mesa-inline/pagamento") {
        expect(contaSolicitada).toBe(true);
        return jsonRes(200, { ok: true, comanda: {
          id: "mesa-inline", numero: 82, cliente: "Cliente Teste", conta: { status: retomar ? "fechando" : "conta_solicitada" }, totalAtivoCentavos: 1200,
        } });
      }
      return mockFetch(url, opts);
    }));
    const user = userEvent.setup();
    render(<SalaoPage />);
    await user.click(await screen.findByRole("button", { name: /^Comandas/ }));
    await user.click(await screen.findByText("Cliente Teste"));
    await user.click(screen.getByRole("button", { name: "Receber pagamento" }));
    const painel = await screen.findByRole("region", { name: "Receber pagamento da comanda" });
    expect(screen.getByRole("heading", { name: "Bilhete da comanda" })).toBeInTheDocument();
    expect(screen.getByText("Cliente Teste")).toBeInTheDocument();
    expect(within(painel).queryByRole("radio", { name: "Dinheiro" })).not.toBeInTheDocument();
    if (retomar) {
      const botao = await within(painel).findByRole("button", { name: "Retomar fechamento" });
      expect(within(painel).queryByRole("radio")).toBeNull();
      await user.click(botao);
    } else {
      await user.click(await within(painel).findByRole("radio", { name: "Pix" }));
      await user.click(within(painel).getByRole("button", { name: /Receber.*12,00/ }));
    }
    expect(await within(painel).findByText("Pagamento confirmado")).toBeInTheDocument();
    if (retomar) expect(fechamento).toEqual({ retomar: true });
    else expect(fechamento).toMatchObject({ totalEsperadoCentavos: 1200, pagamento: "Pix" });
    await user.click(within(painel).getByRole("button", { name: "Voltar às comandas" }));
    expect(await screen.findByRole("heading", { name: "Comandas" })).toBeInTheDocument();
    expect(screen.queryByText("Cliente Teste")).not.toBeInTheDocument();
  });

  it("atualiza estado quando a janela volta ao foco", async () => {
    const agora = new Date().toISOString();
    comandas.push({
      id: "foco", numero: 22, cliente: "Rita", mesa: "4", itens: [], status: "enviada", abertaEm: agora,
      rodadas: [{ id: "r", numero: 1, status: "enviada", itens: [{ kind: "simple", name: "Refrigerante 2L", price: 12, qty: 1 }], subtotal: 12, criadaEm: agora, atualizadaEm: agora, pedidoStatus: "em_preparo" }],
    });
    const user = userEvent.setup();
    render(<SalaoPage />);
    await user.click(await screen.findByRole("button", { name: /^Comandas/ }));
    expect(await screen.findByText("Em preparo")).toBeInTheDocument();
    comandas[0].rodadas[0].pedidoStatus = "saiu_entrega";
    window.dispatchEvent(new Event("focus"));
    await waitFor(() => expect(screen.getByText("Pronto para servir")).toBeInTheDocument());
  });

  it("falha de sincronização invalida status antigo em vez de mostrá-lo como atual", async () => {
    const agora = new Date().toISOString();
    comandas.push({
      id: "stale", numero: 24, cliente: "Marta", itens: [], status: "enviada", abertaEm: agora,
      rodadas: [{ id: "r", numero: 1, status: "enviada", itens: [{ kind: "simple", name: "Água com gás", price: 6, qty: 1 }], subtotal: 6, criadaEm: agora, atualizadaEm: agora, pedidoStatus: "em_preparo" }],
    });
    const user = userEvent.setup();
    render(<SalaoPage />);
    await user.click(await screen.findByRole("button", { name: /^Comandas/ }));
    expect(await screen.findByText("Em preparo")).toBeInTheDocument();
    falharProximaListagem = true;
    window.dispatchEvent(new Event("focus"));
    await waitFor(() => expect(screen.queryByText("Em preparo")).not.toBeInTheDocument());
  });
});

describe("edição oficial de um pedido aguardando", () => {
  function incluirPedido(pedidoStatus: RodadaMock["pedidoStatus"] = "novo", disponivel = true) {
    const agora = new Date().toISOString();
    const itens: ItemMock[] = [{ kind: "simple", name: "Refrigerante 2L", price: 12, qty: 2 }];
    comandas.push({
      id: "comanda-oficial", numero: 42, cliente: "Joana", mesa: "9", itens, status: "enviada", abertaEm: agora,
      pedidoId: "pid-9", pedidoNumero: 123,
      rodadas: [{
        id: "rodada-oficial", numero: 1, status: "enviada", itens, subtotal: 24, criadaEm: agora, atualizadaEm: agora,
        enviadaEm: agora, pedidoId: "pid-9", pedidoNumero: 123, pedidoStatus, edicaoOficialDisponivel: disponivel,
      }],
    });
  }

  async function abrirDetalhes(user: ReturnType<typeof userEvent.setup>) {
    render(<SalaoPage />);
    await user.click(await screen.findByRole("button", { name: /^Comandas/ }));
    await user.click(await screen.findByRole("button", { name: /Ver bilhete/ }));
  }

  it("substitui pelo catálogo oficial e só salva quando confirmado, sem novo pedido nem dados do cliente", async () => {
    incluirPedido();
    const user = userEvent.setup();
    await abrirDetalhes(user);
    await user.click(await screen.findByRole("button", { name: "Editar pedido" }));
    expect(await screen.findByRole("heading", { name: "Editar pedido #123" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Nome do cliente")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Salvar alterações" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Substituir Refrigerante 2L" }));
    await user.type(await screen.findByPlaceholderText("Buscar produto…"), "Água");
    await user.click(await screen.findByRole("button", { name: /Água com gás/ }));
    expect(await screen.findByText("2× Água com gás")).toBeInTheDocument();
    expect(confirmarEdicoes).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: "Salvar alterações" }));
    expect(await screen.findByText("Alterações salvas")).toBeInTheDocument();
    expect(confirmarEdicoes).toHaveLength(1);
    expect(confirmarEdicoes[0]).toMatchObject({ modo: "oficial", acao: "confirmar", rodadaId: "rodada-oficial", itens: [{ name: "Água com gás", qty: 2 }] });
    expect(confirmarEdicoes[0]).not.toHaveProperty("cliente");
    expect(confirmarEdicoes[0]).not.toHaveProperty("mesa");
    expect(comandas[0]).toMatchObject({ cliente: "Joana", mesa: "9", pedidoId: "pid-9" });
    expect(enviosCriados).toBe(0);
  });

  it("trava alterações depois de resposta perdida e repete a mesma sessão e o mesmo conteúdo", async () => {
    incluirPedido();
    perderRespostaEdicao = true;
    const user = userEvent.setup();
    await abrirDetalhes(user);
    await user.click(await screen.findByRole("button", { name: "Editar pedido" }));
    await user.click(await screen.findByRole("button", { name: "Adicionar itens" }));
    await user.type(await screen.findByPlaceholderText("Buscar produto…"), "Água");
    await user.click(await screen.findByRole("button", { name: /Água com gás/ }));
    await user.click(await screen.findByRole("button", { name: "Ver sacola" }));
    await user.click(screen.getByRole("button", { name: "Salvar alterações" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Não consegui confirmar se o pedido foi salvo");
    expect(screen.getByRole("button", { name: "Remover Água com gás" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Adicionar itens" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Conferir resultado" }));
    expect(await screen.findByText("Alterações salvas")).toBeInTheDocument();
    expect(confirmarEdicoes).toHaveLength(2);
    expect(confirmarEdicoes[0]).toEqual(confirmarEdicoes[1]);
    expect(edicoesAplicadas).toBe(1);
  }, 15000);

  it("retirar o último produto não apaga o pedido e cancelar devolve o bilhete intacto", async () => {
    incluirPedido();
    const user = userEvent.setup();
    await abrirDetalhes(user);
    await user.click(await screen.findByRole("button", { name: "Editar pedido" }));
    await user.click(await screen.findByRole("button", { name: "Remover Refrigerante 2L" }));
    expect(screen.getByRole("button", { name: "Salvar alterações" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: /Cancelar edição/ }));
    expect(await screen.findByText("2× Refrigerante 2L")).toBeInTheDocument();
    expect(confirmarEdicoes).toHaveLength(0);
    await waitFor(() => expect(vi.mocked(fetch).mock.calls).toEqual(expect.arrayContaining([
      ["/api/salao/comandas/comanda-oficial/edicao", expect.objectContaining({
        body: expect.stringContaining('"acao":"liberar"'),
      })],
    ])));
  }, 15000);

  it("não oferece edição com a flag desligada", async () => {
    incluirPedido("novo", false);
    await abrirDetalhes(userEvent.setup());
    expect(screen.queryByRole("button", { name: "Editar pedido" })).not.toBeInTheDocument();
  });

  it("quando já está na cozinha, oferece apenas adicionar itens, mesmo com flag antiga", async () => {
    incluirPedido("em_preparo");
    await abrirDetalhes(userEvent.setup());
    expect(screen.queryByRole("button", { name: "Editar pedido" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Adicionar itens" })).toBeInTheDocument();
  });

  it("mostra retorno claro quando a cozinha venceu a corrida", async () => {
    incluirPedido();
    const user = userEvent.setup();
    await abrirDetalhes(user);
    comandas[0].rodadas[0].pedidoStatus = "em_preparo";
    await user.click(await screen.findByRole("button", { name: "Editar pedido" }));
    expect(await screen.findByRole("alert", {}, { timeout: 10000 })).toHaveTextContent("Esse pedido já está na cozinha.");
    expect(screen.getByRole("button", { name: "Voltar ao bilhete" })).toBeInTheDocument();
    expect(confirmarEdicoes).toHaveLength(0);
  });
});

it("tira um bilhete pago e zera a lista visível sem chamar o caixa", async () => {
  const hora = new Date().toISOString();
  comandas.push({ id: "comanda-paga", numero: 41, cliente: "Cliente histórico", itens: [], status: "fechada", abertaEm: hora,
    rodadas: [{ id: "r1", numero: 1, status: "enviada", itens: [], subtotal: 12, criadaEm: hora, atualizadaEm: hora,
      pedidoId: "p1", pedidoStatus: "em_preparo" }] });
  const user = userEvent.setup();
  render(<SalaoPage />);
  await user.click(await screen.findByRole("button", { name: /^Comandas/ }));
  await user.click(await screen.findByRole("button", { name: /^Concluídas/ }));
  await user.click(await screen.findByRole("button", { name: /Ver bilhete/ }));
  expect(screen.queryByRole("button", { name: "Receber pagamento" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Adicionar itens" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Imprimir pedido" })).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Excluir da tela" }));
  await user.click(screen.getByRole("button", { name: "Confirmar exclusão da tela" }));
  expect(await screen.findByText("Nenhuma comanda concluída.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Concluídas, 0 comandas" })).toBeInTheDocument();
  expect(comandas[0].status).toBe("fechada");
  expect(comandas[0].rodadas[0].pedidoStatus).toBe("em_preparo");
  expect(vi.mocked(fetch).mock.calls.every(([, opts]) => !opts?.method || opts.method === "GET")).toBe(true);
});

it("confirma o bilhete na cozinha e libera pagamento e adicionais no mesmo bilhete", async () => {
  const hora = new Date().toISOString();
  comandas.push({ id: "comanda-cozinha", numero: 58, cliente: "Balcão teste", itens: [], status: "enviada", abertaEm: hora,
    rodadas: [{ id: "r1", numero: 1, status: "enviada", itens: [], subtotal: 18, criadaEm: hora, atualizadaEm: hora,
      pedidoId: "p1", pedidoStatus: "novo" }] });
  const confirmar = vi.fn();
  vi.stubGlobal("fetch", vi.fn((input: string, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith("/rodadas/r1/cozinha") && init?.method === "POST") {
      confirmar();
      comandas[0].rodadas[0].pedidoStatus = "em_preparo";
      return jsonRes(200, { ok: true, status: "em_preparo" });
    }
    return mockFetch(url, init);
  }));
  const user = userEvent.setup();
  render(<SalaoPage />);
  await user.click(await screen.findByRole("button", { name: /^Comandas/ }));
  await user.click(await screen.findByRole("button", { name: /Ver bilhete/ }));
  expect(screen.queryByRole("button", { name: "Receber pagamento" })).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Confirmar envio à cozinha" }));
  expect(await screen.findByRole("button", { name: "Receber pagamento" })).toBeEnabled();
  expect(screen.getByRole("button", { name: "Adicionar itens" })).toBeEnabled();
  expect(screen.queryByRole("button", { name: "Confirmar envio à cozinha" })).not.toBeInTheDocument();
  expect(confirmar).toHaveBeenCalledOnce();
});
