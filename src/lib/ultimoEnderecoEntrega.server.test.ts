import {beforeEach,expect,it,vi} from "vitest";
const memory=vi.hoisted(()=>new Map<string,unknown>());
const fake=vi.hoisted(()=>({
 get:vi.fn(async (key:string)=>memory.get(key)??null),
 set:vi.fn(),
 del:vi.fn(async(key:string)=>Number(memory.delete(key))),
 eval:vi.fn(async (_script:string,[key]:string[],[ordem,json]:[number,string])=>{
   const anterior=memory.get(key) as {ordem?:number}|undefined;
   if((anterior?.ordem??-1)>=ordem)return 0;
   memory.set(key,JSON.parse(json));return 1;
 }),
}));
vi.mock("@/lib/redis",()=>({redis:fake}));
import {esquecerUltimoEnderecoEntrega,gravarUltimoEnderecoEntrega,lerUltimoEnderecoEntrega} from "./ultimoEnderecoEntrega.server";
const registro={endereco:{bairro:"Centro",rua:"Rua teste",numero:"12",referencia:"",lat:-4.21,lng:-44.45},minhaCasa:false,ordem:10};
beforeEach(()=>{vi.clearAllMocks();memory.clear()});
it("guarda um endereço por conta, sem título, sem vazamento nem atualização atrasada",async()=>{
 expect(await gravarUltimoEnderecoEntrega("clienteA",registro)).toBe(true);
 expect(await lerUltimoEnderecoEntrega("clienteA")).toEqual(registro);
 expect(await lerUltimoEnderecoEntrega("clienteB")).toBeNull();
 expect(await gravarUltimoEnderecoEntrega("clienteA",{...registro,ordem:9,minhaCasa:true})).toBe(false);
 expect(await esquecerUltimoEnderecoEntrega("clienteA",11)).toBe(true);
 expect(await lerUltimoEnderecoEntrega("clienteA")).toBeNull();
 expect(await gravarUltimoEnderecoEntrega("clienteA",registro)).toBe(false);
 expect(JSON.stringify([...memory.values()])).not.toContain(registro.endereco.rua);
});
