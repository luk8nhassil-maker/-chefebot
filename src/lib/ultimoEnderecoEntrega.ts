import {validarCasaEntrega,type CasaEntrega} from "@/app/cardapio/casaEntrega";
export type UltimoEnderecoEntrega = {endereco:CasaEntrega;minhaCasa:boolean;ordem:number};
export type TipoMemoriaEndereco = "conta"|"dispositivo";
const chave="cf_ultimo_endereco_entrega_v1";

export function validarUltimoEndereco(raw:unknown):UltimoEnderecoEntrega|null{
 if(!raw||typeof raw!=="object"||Array.isArray(raw))return null;
 const v=raw as Record<string,unknown>;
 const endereco=validarCasaEntrega(v.endereco);
 if(!endereco||typeof v.minhaCasa!=="boolean"||typeof v.ordem!=="number"||!Number.isSafeInteger(v.ordem)||v.ordem<0)return null;
 return {endereco,minhaCasa:v.minhaCasa,ordem:v.ordem};
}
export function ultimoEnderecoDispositivo(storage:Pick<Storage,"getItem">):UltimoEnderecoEntrega|null{
 try{return validarUltimoEndereco(JSON.parse(storage.getItem(chave)??"null"))}catch{return null}
}
function ordemDispositivo(storage:Pick<Storage,"getItem">){
 try{const v=JSON.parse(storage.getItem(chave)??"null");return Number.isSafeInteger(v?.ordem)&&v.ordem>=0?v.ordem:0}catch{return 0}
}
export function guardarUltimoEnderecoDispositivo(storage:Pick<Storage,"getItem"|"setItem">,valor:UltimoEnderecoEntrega){
 const v=validarUltimoEndereco(valor);
 if(!v||v.ordem<=ordemDispositivo(storage))return false;
 try{storage.setItem(chave,JSON.stringify(v));return true}catch{return false}
}
export function esquecerUltimoEnderecoDispositivo(storage:Pick<Storage,"getItem"|"setItem">,agora=Date.now()){
 try{storage.setItem(chave,JSON.stringify({ordem:Math.max(agora,ordemDispositivo(storage))}));return true}catch{return false}
}
