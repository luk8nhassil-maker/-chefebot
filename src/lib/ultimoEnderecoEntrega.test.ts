import {expect,it,vi} from "vitest";
import {esquecerUltimoEnderecoDispositivo,guardarUltimoEnderecoDispositivo,ultimoEnderecoDispositivo} from "./ultimoEnderecoEntrega";
const endereco={bairro:"Centro",rua:"Rua teste",numero:"sem número",referencia:"",lat:-4.21,lng:-44.45};
function storage(){
 const m=new Map<string,string>();
 return {getItem:(k:string)=>m.get(k)??null,setItem:(k:string,v:string)=>{m.set(k,v)}};
}
it('lembra a última entrega sem precisar nomear e não recupera endereço depois da remoção',()=>{
 const s=storage();
 expect(guardarUltimoEnderecoDispositivo(s,{endereco,minhaCasa:false,ordem:10})).toBe(true);
 expect(ultimoEnderecoDispositivo(s)).toMatchObject({endereco:{numero:"S/N"},minhaCasa:false});
 expect(guardarUltimoEnderecoDispositivo(s,{endereco,minhaCasa:true,ordem:8})).toBe(false);
 expect(guardarUltimoEnderecoDispositivo(s,{endereco:{...endereco,rua:"Rua nova"},minhaCasa:true,ordem:11})).toBe(true);
 expect(ultimoEnderecoDispositivo(s)?.endereco.rua).toBe("Rua nova");
 expect(esquecerUltimoEnderecoDispositivo(s,12)).toBe(true);
 expect(ultimoEnderecoDispositivo(s)).toBeNull();
 expect(guardarUltimoEnderecoDispositivo(s,{endereco,minhaCasa:true,ordem:11})).toBe(false);
 expect(guardarUltimoEnderecoDispositivo(s,{endereco,minhaCasa:false,ordem:13})).toBe(true);
});
it('falha de armazenamento não grava nada nem lança erro',()=>{
 const s=storage();vi.spyOn(s,'setItem').mockImplementation(()=>{throw Error()});
 expect(guardarUltimoEnderecoDispositivo(s,{endereco,minhaCasa:false,ordem:15})).toBe(false);
 expect(ultimoEnderecoDispositivo(s)).toBeNull();
});
