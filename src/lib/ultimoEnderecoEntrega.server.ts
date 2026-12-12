import {createHash} from "node:crypto";
import {redis} from "@/lib/redis";
import {validarCasaEntrega} from "@/app/cardapio/casaEntrega";
import {validarUltimoEndereco,type UltimoEnderecoEntrega} from "@/lib/ultimoEnderecoEntrega";
const id=(clienteId:string)=>createHash("sha256").update(clienteId).digest("hex");
const chave=(clienteId:string)=>"cliente:ultimo-endereco-entrega:v1:"+id(clienteId);
const chaveCasa=(clienteId:string)=>"cliente:casa-entrega:v1:"+id(clienteId);

// Ordem monotônica por cliente. Respostas atrasadas não podem substituir uma
// entrega mais recente nem recuperar um endereço que o cliente esqueceu.
const guardarLancamento=`
local anterior=redis.call("GET",KEYS[1])
if anterior then
  local ok,v=pcall(cjson.decode,anterior)
  if ok and type(v)=="table" and tonumber(v.ordem) and tonumber(v.ordem)>=tonumber(ARGV[1]) then return 0 end
end
redis.call("SET",KEYS[1],ARGV[2])
return 1
`;
export async function lerUltimoEnderecoEntrega(clienteId:string):Promise<UltimoEnderecoEntrega|null>{
 const atual=await redis.get(chave(clienteId));
 if(atual!==null&&atual!==undefined)return validarUltimoEndereco(atual);
 const casa=validarCasaEntrega(await redis.get(chaveCasa(clienteId)));
 return casa?{endereco:casa,minhaCasa:true,ordem:0}:null;
}
export async function gravarUltimoEnderecoEntrega(clienteId:string,valor:UltimoEnderecoEntrega){
 const v=validarUltimoEndereco(valor);
 if(!v||!v.ordem||!clienteId)return false;
 return Number(await redis.eval(guardarLancamento,[chave(clienteId)],[v.ordem,JSON.stringify(v)]))===1;
}

export async function esquecerUltimoEnderecoEntrega(clienteId:string,agora=Date.now()){
 // Campos do endereço anterior são removidos. O marcador temporal bloqueia
 // fallback legado e atualização mais antiga concluída fora de ordem.
 const removeu=Number(await redis.eval(guardarLancamento,[chave(clienteId)],[agora,JSON.stringify({ordem:agora})]))===1;
 if(removeu)await redis.del(chaveCasa(clienteId));
 return removeu;
}
