// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import Page from "./page";

const r=vi.hoisted(()=>({push:vi.fn(),replace:vi.fn()}));
vi.mock("next/navigation",()=>({useRouter:()=>r,usePathname:()=>"/pedidos",useSearchParams:()=>new URLSearchParams()}));
vi.mock("@/components/PanelShell",()=>({default:({children}:{children:ReactNode})=><>{children}</>}));
vi.mock("./ControleWhatsAppPedidos",()=>({default:()=>null}));
vi.mock("@/components/LimpezaOperacionalPainel",()=>({default:()=>null,limpezaOperacionalAtiva:()=>false}));
afterEach(()=>{cleanup();vi.useRealTimers();localStorage.clear();vi.unstubAllGlobals()});

it.each(["HTTP", "timeout"] as const)("não avança ao falhar (%s); tenta novamente e envia apenas o ID ativo",async(caso)=>{
  localStorage.setItem("chefebot-mute","true");
  vi.stubGlobal("matchMedia",vi.fn(()=>({matches:false,addEventListener:vi.fn(),removeEventListener:vi.fn()})));
  vi.stubGlobal("Notification",{permission:"denied"});
  const pedido={id:"ped-101",numero:101,cliente:"Ana Teste",telefone:"",itens:["1× Pizza"],total:42,status:"em_preparo",horario:"21:00",endereco:"Rua de teste",tipoEntrega:"delivery",pagamento:"Dinheiro",statusAtualizadoEm:new Date().toISOString()};
  let lookup=0;
  let liberar: (res: Response) => void=()=>{};
  const consulta = new Promise<Response>(resolve=>{ liberar=resolve; });
  const ativo={id:"r1",nome:"Lia Teste",telefone:"99900000000",ativo:true};
  const inativo={id:"r2",nome:"Outra Inativa",telefone:"99900000001",ativo:false};
  const fetchMock=vi.fn(async (p:string,opt?:RequestInit)=>{
    if(p.startsWith("/api/orders?revisao=true"))return Response.json({revisao:1});
    if(p==="/api/orders"&&opt?.method==="PATCH")return Response.json({status:"saiu_entrega",statusAtualizadoEm:pedido.statusAtualizadoEm});
    if(p==="/api/orders?operacional=true")return Response.json([pedido]);
    if(p.startsWith("/api/entregadores?pedidoId="))return ++lookup===1?consulta:Response.json([ativo,inativo]);
    return Response.json({});
  });
  vi.stubGlobal("fetch",fetchMock);
  render(<Page/>);
  fireEvent.click(await screen.findByRole("button", { name: "Todos" }));
  const avancar=await screen.findAllByRole("button",{name:"Saiu para entrega"});
  if (caso === "timeout") vi.useFakeTimers();
  fireEvent.click(avancar[0]);
  const modal=screen.getByRole("dialog",{name:"Selecionar entregador"});
  expect(within(modal).getByRole("status")).toHaveTextContent("Buscando entregadores ativos");
  const patches=()=>fetchMock.mock.calls.filter(([p,opts])=>p==="/api/orders"&&opts?.method==="PATCH");
  expect(patches()).toHaveLength(0);
  if (caso === "timeout") {
    await act(async()=>vi.advanceTimersByTimeAsync(8_000));
    vi.useRealTimers();
    const chamada=fetchMock.mock.calls.find(([p])=>p.startsWith("/api/entregadores?"));
    expect(chamada?.[1]?.signal?.aborted).toBe(true);
    expect(within(modal).getByRole("alert")).toHaveTextContent("A lista demorou");
  } else {
    await act(async()=>liberar(Response.json({erro:"isolado"},{status:503})));
  }
  expect(within(modal).getByRole("alert")).toHaveTextContent("O pedido não mudou");
  expect(within(modal).queryByRole("button",{name:/Sair sem enviar link/})).not.toBeInTheDocument();
  expect(patches()).toHaveLength(0);
  fireEvent.click(within(modal).getByRole("button",{name:"Tentar novamente"}));
  const nome=await within(modal).findByRole("button",{name:"Lia Teste"});
  if (caso === "timeout") await act(async()=>liberar(Response.json([{...ativo,nome:"Resposta antiga"}])));
  expect(within(modal).queryByRole("button",{name:"Resposta antiga"})).not.toBeInTheDocument();
  expect(within(modal).queryByRole("button",{name:"Outra Inativa"})).not.toBeInTheDocument();
  expect(patches()).toHaveLength(0);
  fireEvent.click(nome);
  await waitFor(()=>expect(patches()).toHaveLength(1));
  expect(JSON.parse(patches()[0][1]?.body as string)).toMatchObject({id:"ped-101",status:"saiu_entrega",entregador:{id:"r1"},modo:"avancar"});
  expect(JSON.parse(patches()[0][1]?.body as string).entregador).toEqual({id:"r1"});
});

it("não confunde falha nos arquivados com histórico vazio e deixa atualizar", async ()=>{
  vi.stubGlobal("matchMedia",vi.fn(()=>({matches:false,addEventListener:vi.fn(),removeEventListener:vi.fn()})));
  vi.stubGlobal("Notification",{permission:"denied"});
  let consultas=0;
  const fetchMock=vi.fn(async (p:string)=>{
    if(p==="/api/orders?revisao=true")return Response.json({revisao:1});
    if(p==="/api/orders?operacional=true")return Response.json([]);
    if(p==="/api/orders?arquivados=true")return ++consultas===1 ? Response.json({error:"indisponível"},{status:503}) : Response.json([]);
    return Response.json({});
  });
  vi.stubGlobal("fetch",fetchMock);
  render(<Page/>);
  const filtro=await screen.findByRole("button",{name:"Arquivados"});
  const barra=filtro.closest(".po-controles");
  expect(barra).toContainElement(screen.getByRole("searchbox",{name:"Buscar pedidos"}));
  expect(barra?.closest(".po-fila")?.querySelector(".cb-workspace")).not.toBeNull();
  fireEvent.click(filtro);
  expect(await screen.findByRole("alert")).toHaveTextContent("Não consegui carregar os pedidos arquivados.");
  expect(screen.queryByText("Nenhum pedido arquivado.")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:"Tentar de novo"}));
  expect(await screen.findByText("Nenhum pedido arquivado.")).toBeInTheDocument();
  expect(consultas).toBe(2);
});
