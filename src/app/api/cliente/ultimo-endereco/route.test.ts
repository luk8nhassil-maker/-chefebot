import {NextRequest} from "next/server";
import {beforeEach,expect,it,vi} from "vitest";
const mock=vi.hoisted(()=>({
 sessao:vi.fn(),
 ler:vi.fn(async(id:string)=>({endereco:{rua:"Rua de "+id},minhaCasa:false,ordem:123})),
 esquecer:vi.fn(async()=>true),
 origem:vi.fn(()=>true),
}));
vi.mock("@/lib/clienteAuth",()=>({lerSessaoCliente:mock.sessao}));
vi.mock("@/lib/ultimoEnderecoEntrega.server",()=>({lerUltimoEnderecoEntrega:mock.ler,esquecerUltimoEnderecoEntrega:mock.esquecer}));
vi.mock("@/lib/origemDiagnosticoDev",()=>({origemDiagnosticoDev:mock.origem}));
import {GET,DELETE} from "./route";
const req=(method="GET")=>new NextRequest("https://chefedapizza.com.br/api/cliente/ultimo-endereco?clienteId=outra-pessoa",{method});
beforeEach(()=>{vi.clearAllMocks();mock.sessao.mockResolvedValue({clienteId:"titular"});mock.origem.mockReturnValue(true)});
it("retorna apenas o endereço da sessão verificada e sem cache",async()=>{
 const r=await GET(req());
 expect(r.status).toBe(200);expect(r.headers.get("cache-control")).toBe("private, no-store");
 expect(await r.json()).toMatchObject({ultimo:{endereco:{rua:"Rua de titular"}}});
 expect(mock.ler).toHaveBeenCalledExactlyOnceWith("titular");
});
it("nega consulta anônima sem acessar a memória",async()=>{
 mock.sessao.mockResolvedValue(null);
 expect((await GET(req())).status).toBe(401);
 expect(mock.ler).not.toHaveBeenCalled();
});
it("remove somente o endereço da conta autenticada e na mesma origem",async()=>{
 mock.origem.mockReturnValue(false);
 expect((await DELETE(req("DELETE"))).status).toBe(403);
 expect(mock.esquecer).not.toHaveBeenCalled();
 mock.origem.mockReturnValue(true);
 expect((await DELETE(req("DELETE"))).status).toBe(200);
 expect(mock.esquecer).toHaveBeenCalledExactlyOnceWith("titular");
});
