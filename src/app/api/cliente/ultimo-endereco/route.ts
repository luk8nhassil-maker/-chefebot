import {NextRequest,NextResponse} from "next/server";
import {lerSessaoCliente} from "@/lib/clienteAuth";
import {origemDiagnosticoDev} from "@/lib/origemDiagnosticoDev";
import {esquecerUltimoEnderecoEntrega,lerUltimoEnderecoEntrega} from "@/lib/ultimoEnderecoEntrega.server";

export const dynamic="force-dynamic";
const resposta=(dados:unknown,status=200)=>NextResponse.json(dados,{status,headers:{"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});
export async function GET(req:NextRequest){
 try{
  const sessao=await lerSessaoCliente(req);
  if(!sessao)return resposta({error:"sessao_necessaria"},401);
  return resposta({ultimo:await lerUltimoEnderecoEntrega(sessao.clienteId)});
 }catch{return resposta({error:"indisponivel"},503)}
}
export async function DELETE(req:NextRequest){
 if(!origemDiagnosticoDev(req))return resposta({error:"origem_invalida"},403);
 try{
  const sessao=await lerSessaoCliente(req);
  if(!sessao)return resposta({error:"sessao_necessaria"},401);
  if(!await esquecerUltimoEnderecoEntrega(sessao.clienteId))return resposta({error:"alteracao_concorrente"},409);
  return resposta({ultimo:null});
 }catch{return resposta({error:"indisponivel"},503)}
}
