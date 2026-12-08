import { describe, expect, it } from "vitest";
import { lerCasaEntrega, removerCasaEntrega, salvarCasaEntrega } from "./casaEntrega";
const casa = {bairro:"Tucum",rua:"Rua de teste",numero:"12",referencia:"Casa fictícia",lat:-4.212,lng:-44.451};
function memoria() {
  const dados = new Map<string,string>();
  return {
    getItem: (k: string) => dados.get(k) ?? null,
    setItem: (k: string, v: string) => { dados.set(k,v); },
    removeItem: (k: string) => { dados.delete(k); },
  };
}
describe("Casa salva neste navegador", () => {
  it("salva, recupera, atualiza e esquece a Casa sem expor outros dados", () => {
    const storage = memoria();
    expect(lerCasaEntrega(storage)).toBeNull();
    expect(salvarCasaEntrega(storage,casa)).toEqual(casa);
    expect(lerCasaEntrega(storage)).toEqual(casa);
    expect(salvarCasaEntrega(storage,{...casa,numero:"25"})).toMatchObject({numero:"25"});
    expect(removerCasaEntrega(storage)).toBe(true);
    expect(lerCasaEntrega(storage)).toBeNull();
  });
  it("nega ponto fora da cidade ou dados incompletos sem apagar o anterior", () => {
    const storage = memoria();
    salvarCasaEntrega(storage,casa);
    expect(salvarCasaEntrega(storage,{...casa,lat:-2.52})).toBeNull();
    expect(salvarCasaEntrega(storage,{...casa,numero:" "})).toBeNull();
    expect(lerCasaEntrega(storage)).toEqual(casa);
  });
  it("falha sem quebrar o checkout se o navegador bloquear o armazenamento", () => {
    function bloqueado(): never { throw new Error("storage indisponível"); }
    const storage={getItem:bloqueado,setItem:bloqueado,removeItem:bloqueado};
    expect(lerCasaEntrega(storage)).toBeNull();
    expect(salvarCasaEntrega(storage,casa)).toBeNull();
    expect(removerCasaEntrega(storage)).toBe(false);
  });
});
