// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PublicCardapio, type MenuType } from "./page";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/pedido",
  useSearchParams: () => new URLSearchParams(),
}));

const menu: MenuType = {
  sizes: [], saltyFlavors: [], sweetFlavors: [], lanches: [], bebidas: [], sucos: [],
  borders: [], neighborhoods: [{ name: "Centro", fee: 3 }], payments: ["Dinheiro"],
  horario: { horaAbertura: 18, horaFechamento: 23, aberto: true },
};

function abrirEntrega() {
  return render(<PublicCardapio menu={menu} />);
}

const scrollIntoViewOriginal=Object.getOwnPropertyDescriptor(HTMLElement.prototype,"scrollIntoView");
beforeEach(() => {
  Object.defineProperty(HTMLElement.prototype,"scrollIntoView",{configurable:true,value:vi.fn()});
  vi.stubEnv("NEXT_PUBLIC_CHEFE_CHECKOUT_GPS_OBRIGATORIO", "1");
  vi.stubGlobal("scrollTo", vi.fn());
  vi.stubGlobal("fetch", vi.fn(async (_url: string, op?: RequestInit) =>
    op?.method === "POST" && String(_url) === "/api/localizacao-endereco"
      ? Response.json({ status: "endereco", bairro: "Centro", rua: "Rua de teste" })
      : new Response("{}", { status: 503 })));
  sessionStorage.setItem("cf_draft", JSON.stringify({
    cart: [{ kind: "simple", name: "Pepsi Lata", price: 5, qty: 1 }],
    screen: "sc-delivery", delType: "delivery", numero: "25",
  }));
});

afterEach(() => {
  cleanup();
  if(scrollIntoViewOriginal)Object.defineProperty(HTMLElement.prototype,"scrollIntoView",scrollIntoViewOriginal);else Reflect.deleteProperty(HTMLElement.prototype,"scrollIntoView");
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, "geolocation");
  sessionStorage.clear();
  localStorage.clear();
});

it.each([1, 2, 3, null])("após falha do GPS (%s), permite escolher um ponto sem nova permissão", async (codigo) => {
  const buscar = vi.fn((_ok: PositionCallback, falha: PositionErrorCallback) => falha({ code: codigo } as GeolocationPositionError));
  Object.defineProperty(navigator, "geolocation", { configurable: true, value: codigo === null ? undefined : { getCurrentPosition: buscar } });
  abrirEntrega();
  const gps = await screen.findByRole("button", { name: "Usar minha localização" }, { timeout: 10000 });
  expect(screen.queryByRole("button", { name: "Marcar no mapa" })).not.toBeInTheDocument();
  fireEvent.click(gps);
  fireEvent.click(screen.getByRole("button", { name: "Marcar no mapa" }));
  const usar = screen.getByRole("button", { name: "Usar este ponto" });
  expect(usar).toBeDisabled();
  fireEvent.keyDown(screen.getByLabelText("Mapa ajustável"), { key: "ArrowRight" });
  fireEvent.click(usar);

  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(screen.getByRole("group", { name: "Ponto selecionado para a entrega" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Confirmar endereço" }));
  expect(screen.queryByRole("button", { name: "Confirmar endereço" })).not.toBeInTheDocument();
  expect(buscar).toHaveBeenCalledTimes(codigo === null ? 0 : codigo === 3 ? 2 : 1); // 3 = lento: tenta a rede
  expect(fetch).not.toHaveBeenCalledWith("/api/pedido-app", expect.anything());
});

it("mantém o caminho direto de GPS já autorizado, sem abrir o seletor", async () => {
  const buscar = vi.fn((ok: PositionCallback) => ok({ coords: { latitude: -4.2109, longitude: -44.451, accuracy: 12 } } as GeolocationPosition));
  Object.defineProperty(navigator, "geolocation", { configurable: true, value: { getCurrentPosition: buscar } });
  abrirEntrega();
  const gps = await screen.findByRole("button", { name: "Usar minha localização" }, { timeout: 10000 });
  await act(async () => { fireEvent.click(gps); });
  expect(await screen.findByRole("group", { name: "Ponto selecionado para a entrega" })).toBeVisible();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Confirmar endereço" })).toBeVisible();
});


it("não deixa ir para o pagamento sem um ponto confirmado", async () => {
  const rascunho = JSON.parse(sessionStorage.getItem("cf_draft")!);
  sessionStorage.setItem("cf_draft", JSON.stringify({ ...rascunho, enderecoAberto: true, bairroIdx: "0", rua: "Rua de teste" }));
  abrirEntrega();
  const confirmar = await screen.findByRole("button", { name: "Confirmar endereço" });
  fireEvent.click(confirmar);
  expect(confirmar).toBeVisible();
  expect(screen.getByText(/para conferir e confirmar o ponto antes de continuar/)).toBeVisible();
  expect(fetch).not.toHaveBeenCalledWith("/api/pedido-app", expect.anything());
});

it("oferece o mapa se o navegador não responder e ignora uma leitura atrasada", async () => {
  let responder!: PositionCallback;
  Object.defineProperty(navigator, "geolocation", { configurable: true, value: {
    getCurrentPosition: vi.fn((ok: PositionCallback) => { responder = ok; }),
  } });
  abrirEntrega();
  const gps = await screen.findByRole("button", { name: "Usar minha localização" }, { timeout: 10000 });
  vi.useFakeTimers();
  try {
    fireEvent.click(gps);
    expect(screen.getByRole("button", { name: /Buscando localização/ })).toBeDisabled();
    await act(async () => { await vi.advanceTimersByTimeAsync(9000); });
    expect(screen.getByRole("button", { name: "Marcar no mapa" })).toBeVisible();
    await act(async () => { responder({ coords: { latitude: -4.21, longitude: -44.451, accuracy: 12 } } as GeolocationPosition); });
    expect(screen.getByRole("button", { name: "Marcar no mapa" })).toBeVisible();
    expect(screen.queryByRole("group", { name: "Ponto selecionado para a entrega" })).not.toBeInTheDocument();
  } finally {
    vi.useRealTimers();
  }
});

it("registra visita, tentativa e confirmação por GPS mesmo sem rua sugerida", async () => {
  const rascunho = JSON.parse(sessionStorage.getItem("cf_draft")!);
  sessionStorage.setItem("cf_draft", JSON.stringify({ ...rascunho, bairroIdx: "0", rua: "Rua de teste" }));
  const eventos: string[] = [];
  let visitas = 0;
  vi.stubGlobal("fetch", vi.fn(async (url: string, op?: RequestInit) => {
    if (url === "/api/localizacao-checkout") {
      if (op?.method === "POST") {
        expect(JSON.parse(String(op.body)).visita).toBe("visita-ficticia");
        eventos.push(JSON.parse(String(op.body)).evento);
        return new Response(null, { status: 204 });
      }
      visitas++;
      return Response.json({visita:"visita-ficticia"});
    }
    if(url === "/api/localizacao-endereco")return Response.json({status:"manual"});
    return new Response(null, { status: 404 });
  }));
  Object.defineProperty(navigator, "geolocation", { configurable: true, value: {
    getCurrentPosition: vi.fn((ok: PositionCallback) =>
      ok({coords:{latitude:-4.2109,longitude:-44.451,accuracy:12}} as GeolocationPosition)),
  }});
  abrirEntrega();
  const usarGps = await screen.findByRole("button", { name:"Usar minha localização" });
  await act(async () => { fireEvent.click(usarGps); });
  const confirmar = await screen.findByRole("button", { name:"Confirmar endereço" });
  await act(async () => { fireEvent.click(confirmar); });
  expect(eventos).toEqual(expect.arrayContaining(["abriu","tentou","local_confirmado","avancou_pagamento"]));
  expect(eventos).not.toContain("manual_confirmado");
  expect(visitas).toBe(1);
  expect(fetch).not.toHaveBeenCalledWith("/api/pedido-app", expect.anything());
});

it("fluxo aprovado: oferece o mapa na primeira negativa, confirma no mesmo card e só depois abre o endereço", async () => {
  vi.stubEnv("NEXT_PUBLIC_CHEFE_GPS_CONFIRMACAO_V2","1");
  let aceitou=false;
  const pino={latitude:-4.2109,longitude:-44.451,accuracy:12};
  const buscar=vi.fn((ok:PositionCallback,erro:PositionErrorCallback)=>{
    if(aceitou)ok({coords:pino} as GeolocationPosition);
    else erro({code:1} as GeolocationPositionError);
  });
  Object.defineProperty(navigator,"geolocation",{configurable:true,value:{getCurrentPosition:buscar}});
  vi.stubGlobal("fetch",vi.fn(async (url:string,init?:RequestInit)=>
    url==="/api/localizacao-endereco"&&init?.method==="POST"?
      Response.json({status:"endereco",bairro:"Centro",rua:"Rua de teste",gpsConfirmacao:Date.now()+"."+"a".repeat(64),gpsValidoAte:Date.now()+900_000}):
      new Response(null,{status:503})));
  abrirEntrega();
  const gps=await screen.findByRole("button",{name:"Usar minha localização"});
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.click(gps);
  const modal=screen.getByRole("dialog");
  expect(screen.getByRole("button",{name:"Marcar no mapa"})).toHaveClass("gps-story__acao");
  fireEvent.click(screen.getByRole("button",{name:"Já liberei"}));
  expect(screen.getByRole("alert")).toHaveTextContent("Ainda bloqueada");
  expect(screen.queryByText("Localização confirmada")).toBeNull();
  aceitou=true;
  vi.useFakeTimers();
  try {
    await act(async()=>{fireEvent.click(screen.getByRole("button",{name:"Tentar de novo"}))});
    expect(screen.getByRole("dialog")).toBe(modal);
    expect(screen.getByText("Localização confirmada")).toBeVisible();
    expect(screen.queryByRole("button",{name:"Confirmar endereço"})).toBeNull();
    await act(async()=>{await vi.advanceTimersByTimeAsync(1300)});
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("button",{name:"Confirmar endereço"})).toBeVisible();
    expect(buscar).toHaveBeenCalledTimes(3);
    expect(fetch).not.toHaveBeenCalledWith("/api/pedido-app",expect.anything());
  }finally{vi.useRealTimers()}
});

it("preserva sacola e duas falhas ao atualizar pelo Chrome, sem botão de recarga", async () => {
  vi.stubEnv("NEXT_PUBLIC_CHEFE_GPS_CONFIRMACAO_V2","1");
  vi.spyOn(navigator,"userAgent","get").mockReturnValue("Mozilla/5.0 (iPhone) CriOS/130.0");
  const buscar=vi.fn((_ok:PositionCallback,erro:PositionErrorCallback)=>erro({code:1} as GeolocationPositionError));
  Object.defineProperty(navigator,"geolocation",{configurable:true,value:{getCurrentPosition:buscar}});
  const primeira=abrirEntrega();
  const inicial=await screen.findByRole("button",{name:"Usar minha localização"});
  fireEvent.click(inicial);
  expect(screen.getByText("1/3")).toBeVisible();
  fireEvent.click(screen.getByRole("button",{name:"Já liberei"}));
  expect(screen.getByText("2/3")).toBeVisible();
  expect(screen.getByRole("button",{name:"Marcar no mapa"})).toBeVisible();
  expect(screen.queryByRole("button",{name:/Recarregar/})).toBeNull();
  const rascunho=JSON.parse(sessionStorage.getItem("cf_draft")!);
  expect(rascunho.cart).toMatchObject([{name:"Pepsi Lata",qty:1}]);
  expect(rascunho.gpsRecuperacao).toMatchObject({repeticoes:2,aviso:"repetir"});
  primeira.unmount();
  abrirEntrega();
  expect(await screen.findByRole("dialog")).toBeVisible();
  expect(buscar).toHaveBeenCalledTimes(2);
  expect(screen.getByText("2/3")).toBeVisible();
  fireEvent.click(screen.getByRole("button",{name:"Tentar de novo"}));
  const card=screen.getByRole("dialog",{name:"Escolher endereço no mapa"});
  const mapa=screen.getByRole("button",{name:"Marcar no mapa"});
  expect(mapa).toHaveClass("gps-story__acao");
  expect(card.querySelectorAll("button")).toHaveLength(1);
  expect(card.textContent?.trim()).toBe("Marcar no mapa");
  expect(card.querySelector(".gps-story__cena img")).toBeInTheDocument();
  expect(card.querySelector(".gps-story__pergunta")).toBeInTheDocument();
  expect(card.querySelector(".gps-story__cadeado")).toBeInTheDocument();
  expect(card.querySelector(".gps-story__pino")).toBeInTheDocument();
  expect(screen.queryByRole("button",{name:"Tentar de novo"})).toBeNull();
  expect(screen.queryByRole("button",{name:"Voltar ao mapa"})).toBeNull();
  expect(mapa).toHaveFocus();
  expect(screen.queryByRole("button",{name:/Recarregar/})).toBeNull();
  expect(screen.queryByRole("button",{name:"Confirmar endereço"})).toBeNull();
  expect(fetch).not.toHaveBeenCalledWith("/api/pedido-app",expect.anything());
});

it("depois da negativa permite marcar, mas só abre o endereço com bairro confirmado e taxa oficial", async () => {
  vi.stubEnv("NEXT_PUBLIC_CHEFE_GPS_CONFIRMACAO_V2","1");
  Object.defineProperty(navigator,"geolocation",{configurable:true,value:{
    getCurrentPosition:vi.fn((_ok:PositionCallback,erro:PositionErrorCallback)=>erro({code:1} as GeolocationPositionError)),
  }});
  let aceita=false;
  vi.stubGlobal("fetch",vi.fn(async (url:string,init?:RequestInit)=>{
    if(url!=="/api/localizacao-endereco"||init?.method!=="POST")return new Response(null,{status:503});
    expect(JSON.parse(String(init.body)).origem).toBe("mapa");
    return aceita?Response.json({status:"endereco",bairro:"Centro",rua:"Rua de teste",gpsConfirmacao:Date.now()+"."+"a".repeat(64),gpsValidoAte:Date.now()+900_000}):Response.json({status:"manual"});
  }));
  abrirEntrega();
  const usar=await screen.findByRole("button",{name:"Usar minha localização"});
  expect(screen.queryByRole("button",{name:"Marcar no mapa"})).toBeNull();
  fireEvent.click(usar);
  fireEvent.click(screen.getByRole("button",{name:"Marcar no mapa"}));
  fireEvent.keyDown(screen.getByLabelText("Mapa ajustável"),{key:"ArrowRight"});
  await act(async()=>{fireEvent.click(screen.getByRole("button",{name:"Usar este ponto"}))});
  expect(screen.getByRole("dialog")).toBeVisible();
  expect(screen.queryByRole("group",{name:"Ponto selecionado para a entrega"})).toBeNull();
  aceita=true;
  await act(async()=>{fireEvent.click(screen.getByRole("button",{name:"Usar este ponto"}))});
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByRole("group",{name:"Ponto selecionado para a entrega"})).toBeVisible();
  expect(screen.getByText(/^Entrega: R\$\s*3,00 · Total:/)).toBeVisible();
  expect(screen.getByRole("button",{name:"Chamar de Minha casa"})).toBeVisible();
  expect(fetch).not.toHaveBeenCalledWith("/api/pedido-app",expect.anything());
});

it.each([
  {caso:"na divisa",accuracy:12,resposta:{status:"manual",motivo:"divisa"},aviso:/perto da divisa de dois bairros/,liberado:true},
  {caso:"aproximado",accuracy:400,resposta:null,aviso:/achou só a região/,liberado:false},
])("GPS $caso abre o mapa já no lugar, com explicação",async({accuracy,resposta,aviso,liberado})=>{
  vi.stubEnv("NEXT_PUBLIC_CHEFE_GPS_CONFIRMACAO_V2","1");
  Object.defineProperty(navigator,"geolocation",{configurable:true,value:{getCurrentPosition:(ok:PositionCallback)=>ok({coords:{latitude:-4.2109,longitude:-44.451,accuracy}} as GeolocationPosition)}});
  vi.stubGlobal("fetch",vi.fn(async (url:string,init?:RequestInit)=>{
    if(url!=="/api/localizacao-endereco"||init?.method!=="POST")return new Response(null,{status:503});
    return JSON.parse(String(init.body)).origem==="mapa"
      ?Response.json({status:"bairro",bairro:"Centro",gpsConfirmacao:Date.now()+"."+"a".repeat(64),gpsValidoAte:Date.now()+900_000})
      :Response.json(resposta);
  }));
  abrirEntrega();
  const gps=await screen.findByRole("button",{name:"Usar minha localização"});
  await act(async()=>{fireEvent.click(gps)});
  expect((await screen.findAllByText(aviso))[0]).toBeVisible();
  const usar=screen.getByRole("button",{name:"Usar este ponto"});
  if(!liberado){expect(usar).toBeDisabled();fireEvent.keyDown(screen.getByLabelText("Mapa ajustável"),{key:"ArrowRight"})}
  await act(async()=>{fireEvent.click(usar)});
  expect(screen.getByRole("group",{name:"Ponto selecionado para a entrega"})).toBeVisible();
  expect(screen.getByText(/^Entrega: R\$\s*3,00 · Total:/)).toBeVisible();
});

it("GPS sem resposta mostra o mapa e a nova tentativa juntos, já na primeira vez",async()=>{
  vi.stubEnv("NEXT_PUBLIC_CHEFE_GPS_CONFIRMACAO_V2","1");
  Object.defineProperty(navigator,"geolocation",{configurable:true,value:{getCurrentPosition:(_ok:PositionCallback,erro:PositionErrorCallback)=>erro({code:2} as GeolocationPositionError)}});
  abrirEntrega();
  fireEvent.click(await screen.findByRole("button",{name:"Usar minha localização"}));
  expect(screen.getByText(/O GPS do celular não respondeu/)).toBeVisible();
  expect(screen.getByRole("button",{name:"Marcar no mapa"})).toBeVisible();
  expect(screen.getByRole("button",{name:"Tentar de novo"})).toBeVisible();
});

it.each([true,false])("a entrega aceita sozinha lembra o endereço de visitante (título %s)",async nomear=>{
 vi.stubEnv("NEXT_PUBLIC_CHEFE_GPS_CONFIRMACAO_V2","1");
 Object.defineProperty(navigator,"geolocation",{configurable:true,value:{getCurrentPosition:(ok:PositionCallback)=>ok({coords:{latitude:-4.2109,longitude:-44.451,accuracy:10}} as GeolocationPosition)}});
 const ordem=Date.now();
 localStorage.setItem("cf_nome","Cliente teste");
 localStorage.setItem("cf_tel","99999999999");
 const chamadas=vi.fn(async (url:string,op?:RequestInit)=>{
  if(url==="/api/cliente/ultimo-endereco")return new Response(null,{status:401});
  if(url==="/api/localizacao-endereco"&&op?.method==="POST")return Response.json({status:"endereco",bairro:"Centro",rua:"Rua de teste",gpsConfirmacao:Date.now()+"."+"a".repeat(64),gpsValidoAte:Date.now()+60000});
  if(url==="/api/pedido-app"&&op?.method==="POST"){
   expect(JSON.parse(String(op.body)).nomearMinhaCasa).toBe(nomear);
   expect(localStorage.getItem("cf_ultimo_endereco_entrega_v1")).toBeNull();
   return Response.json({ok:true,pedidoId:"pedido-teste",numero:101,total:8,memoriaEndereco:{tipo:"dispositivo",ordem}});
  }
  return new Response(null,{status:404});
 });
 vi.stubGlobal("fetch",chamadas);
 abrirEntrega();
 fireEvent.click(await screen.findByRole("button",{name:"Usar minha localização"}));
 const titulo=await screen.findByRole("button",{name:"Chamar de Minha casa"});
 expect(titulo).toHaveClass("casa-form-acao__botao");
 if(nomear)fireEvent.click(titulo);
 expect(localStorage.getItem("cf_ultimo_endereco_entrega_v1")).toBeNull();
 expect(chamadas.mock.calls.some(([u,o])=>u.startsWith("/api/cliente/")&&o?.method==="PUT")).toBe(false);
 fireEvent.click(screen.getByRole("button",{name:"Confirmar endereço"}));
 fireEvent.click(await screen.findByRole("button",{name:/^Dinheiro/}));
 fireEvent.click(await screen.findByRole("button",{name:"Não preciso"}));
 await act(async()=>fireEvent.click(await screen.findByRole("button",{name:"Finalizar pedido"})));
 await waitFor(()=>expect(JSON.parse(localStorage.getItem("cf_ultimo_endereco_entrega_v1")??"null")).toMatchObject({endereco:{bairro:"Centro",rua:"Rua de teste",numero:"25"},minhaCasa:nomear,ordem}));
 fireEvent.click(await screen.findByRole("button",{name:/Fazer novo pedido/}));
 const convite=await screen.findByRole("dialog",{name:"Usar este endereço?"});
 expect(convite).toHaveTextContent("Rua de teste");
 if(nomear){
  expect(convite).toHaveTextContent("Minha casa");
  expect(convite.querySelector(".casa-convite-nome + dl")).toHaveTextContent("Rua de teste");
 }
});

it.each([true,false])("casa salva: escolha %s muda o botão da sacola e preserva a troca",async aceita=>{
 vi.stubEnv("NEXT_PUBLIC_CHEFE_GPS_CONFIRMACAO_V2","1");
 const casa={bairro:"Centro",rua:"Rua de teste",numero:"sem número",referencia:"Portão azul",lat:-4.2109,lng:-44.451};
 sessionStorage.setItem("cf_draft",JSON.stringify({cart:[{kind:"simple",name:"Pepsi Lata",detail:"",price:5,qty:1}],screen:"sc-cart"}));
 const fetchMock=vi.fn(async (url:string,op?:RequestInit)=>{
  if(url==="/api/cliente/ultimo-endereco")return Response.json({ultimo:{endereco:casa,minhaCasa:true,ordem:42}});
  if(url==="/api/localizacao-endereco"&&op?.method==="POST")return Response.json({status:"bairro",bairro:casa.bairro,gpsConfirmacao:Date.now()+"."+"b".repeat(64),gpsValidoAte:Date.now()+60000});
  return new Response(null,{status:404});
 });
 vi.stubGlobal("fetch",fetchMock);
 abrirEntrega();
 // Volta da sacola para as categorias; só daí o endereço pode ser oferecido.
 fireEvent.click(await screen.findByRole("button",{name:/adicionar mais/i}));
 const convite=await screen.findByRole("dialog",{name:"Usar este endereço?"});
 expect(convite).toHaveTextContent("S/N");
 expect(convite).toHaveTextContent("Portão azul");
 fireEvent.click(screen.getByRole("button",{name:aceita?"Usar este endereço":"Trocar"}));
 fireEvent.click(await screen.findByRole("button",{name:/sacola/i}));
 fireEvent.click(await screen.findByRole("button",{name:aceita?"Ir para o pagamento":"Ir para entrega"}));
 if(aceita){
  const trocar=await screen.findByRole("button",{name:"Trocar endereço"});
  expect(screen.getByText("Rua de teste, S/N")).toBeVisible();
  fireEvent.click(trocar);
  expect(await screen.findByRole("button",{name:"Usar minha localização"})).toBeVisible();
 }else{
  expect(await screen.findByText("Como prefere receber?")).toBeVisible();
  expect(fetchMock).not.toHaveBeenCalledWith("/api/localizacao-endereco",expect.objectContaining({method:"POST"}));
 }
 expect(fetchMock).not.toHaveBeenCalledWith("/api/pedido-app",expect.anything());
});

it.each([false, true])("resgate abre a etapa certa sem finalizar o pedido (com itens cobrados: %s)", async (itensPagos) => {
  const path = window.location.pathname;
  const initial = path + window.location.search;
  const premio = {
    kind: "pizza", name: "Pizza Família do Ranking", price: 0, qty: 1, detail: "Presunto", emoji: "🎁",
    premioRanking: { id: "premio-teste", clientRequestId: "tentativa-sintetica-premio", selecao: { sizeId: "size-f", flavorIds: ["flavor-presunto"] } },
  };
  sessionStorage.setItem("cf_draft", JSON.stringify({
    cart: itensPagos ? [premio, { kind: "simple", name: "Pepsi Lata", price: 5, qty: 1, detail: "", emoji: "🥤" }] : [premio],
    screen: "sc-start",
  }));
  window.history.replaceState({}, "", path + "?resgatar-premio=1");
  try {
    abrirEntrega();
    if (itensPagos) {
      expect(await screen.findByText("Pepsi Lata")).toBeVisible();
      expect(screen.queryByRole("button", { name: "Usar minha localização" })).not.toBeInTheDocument();
    } else expect(await screen.findByText(/Como prefere receber/i)).toBeVisible();
    expect(window.location.search).not.toContain("resgatar-premio");
    expect(fetch).not.toHaveBeenCalledWith("/api/pedido-app", expect.anything());
  } finally { window.history.replaceState({}, "", initial); }
});

it.each([
  { tipo: "pickup", taxa: 0 },
  { tipo: "delivery", taxa: 3 },
])("prêmio em $tipo com taxa $taxa registra Pix pendente só se houver cobrança", async ({ tipo, taxa }) => {
  vi.stubEnv("NEXT_PUBLIC_CHEFE_CHECKOUT_GPS_OBRIGATORIO", "0");
  vi.stubEnv("NEXT_PUBLIC_CHEFE_GPS_CONFIRMACAO_V2", "0");
  localStorage.setItem("cf_nome", "Cliente Fictício");
  localStorage.setItem("cf_tel", "99912345678");
  const premio = {
    kind: "pizza", name: "Pizza Família do Ranking", price: 0, qty: 1, detail: "Presunto", emoji: "🎁",
    premioRanking: { id: "premio-teste", clientRequestId: "tentativa-sintetica-premio", selecao: { sizeId: "size-f", flavorIds: ["flavor-presunto"] } },
  };
  sessionStorage.setItem("cf_draft", JSON.stringify({
    cart: [premio], screen: "sc-pay", delType: tipo, payment: "Pix",
    bairroIdx: "0", rua: "Rua de teste", numero: "25",
  }));
  const token = "token-sintetico-sem-dados-pessoais";
  const postagem = vi.fn();
  vi.stubGlobal("fetch", vi.fn(async (url: string, op?: RequestInit) => {
    if (url === "/api/pedido-app" && op?.method === "POST") {
      postagem(JSON.parse(String(op.body)));
      return Response.json({
        ok: true, pedidoId: "pedido-sintetico-premio", numero: 321, total: taxa, statusToken: token,
        ...(taxa > 0 ? {pix: {copiaECola:"pix-ficticio",qrCode:"qr-ficticio"}} : {}),
      });
    }
    return new Response(null, { status: 404 });
  }));
  render(<PublicCardapio menu={{...menu, payments: ["Pix"]}} />);
  if (taxa === 0) expect(await screen.findByText("Confirme seu prêmio")).toBeVisible();
  else expect(await screen.findByText("Escolha o pagamento")).toBeVisible();
  fireEvent.click(await screen.findByRole("button", {name: /Finalizar pedido|Confirmar pedido/i}));
  await waitFor(() => expect(postagem).toHaveBeenCalledOnce());
  if (taxa === 0) await screen.findByRole("button", {name:/Fazer novo pedido/});
  else {
    // Pix pendente: foco no pagamento, sem "Fazer novo pedido" competindo.
    expect(await screen.findByText("Só falta pagar")).toBeVisible();
    expect(screen.queryByRole("button", {name:/Fazer novo pedido/})).toBeNull();
  }
  expect(postagem).toHaveBeenCalledWith(expect.objectContaining({
    pagamento: taxa === 0 ? "Prêmio (sem cobrança)" : "Pix",
  }));
  const persistido=localStorage.getItem("cf_pix_pendente");
  if (taxa === 0) {
    expect(persistido).toBeNull();
    expect(screen.queryByText("pix-ficticio")).not.toBeInTheDocument();
  } else {
    expect(JSON.parse(persistido ?? "null")).toMatchObject({pedidoId:"pedido-sintetico-premio",statusToken:token,numero:321});
    expect(persistido).not.toContain("pix-ficticio");
    expect(persistido).not.toContain("qr-ficticio");
  }
});
