import { NextRequest, NextResponse } from "next/server";
import { redis } from "@/lib/redis";
import { verifyToken } from "@/lib/auth";
import { origemDiagnosticoDev } from "@/lib/origemDiagnosticoDev";

type PadraoAprendido = {
  original: string;
  interpretado: string;
  vezes: number;
  criadoEm: string;
};

async function papel(req: NextRequest) {
  const token = req.cookies.get("auth-token")?.value;
  return token ? (await verifyToken(token))?.role : undefined;
}
const podeRevisar = (r:Awaited<ReturnType<typeof papel>>) => r === "admin" || r === "dev";
const semCache = { "Cache-Control": "private, no-store" };
const erro = (mensagem:string,status:number) => NextResponse.json({error:mensagem},{status,headers:semCache});

export async function GET(req: NextRequest) {
  if (!podeRevisar(await papel(req))) return erro("Não autorizado",401);
  try{
    const padroes = await redis.get<Record<string, PadraoAprendido>>("padroes_aprendidos");
    if(padroes!==null&&(typeof padroes!=="object"||Array.isArray(padroes)))return erro("Padrões indisponíveis",503);
    const lista=Object.values(padroes??{});
    if(lista.some(p=>!p||typeof p.original!=="string"||typeof p.interpretado!=="string"||!Number.isSafeInteger(p.vezes)||p.vezes<0))
      return erro("Padrões indisponíveis",503);
    return NextResponse.json(lista.sort((a,b)=>b.vezes-a.vezes),{headers:semCache});
  }catch{return erro("Padrões indisponíveis",503);}
}

export async function DELETE(req: NextRequest) {
  if (await papel(req)!=="admin") return erro("Não autorizado",401);
  if(!origemDiagnosticoDev(req))return erro("Origem não autorizada",403);
  const { original } = await req.json();
  const padroes = await redis.get<Record<string, PadraoAprendido>>("padroes_aprendidos") || {};
  delete padroes[original];
  await redis.set("padroes_aprendidos", padroes);
  return NextResponse.json({ ok: true });
}

export async function PATCH(req: NextRequest) {
  if (!podeRevisar(await papel(req))) return erro("Não autorizado",401);
  if(!origemDiagnosticoDev(req))return erro("Origem não autorizada",403);
  const corpo=await req.json().catch(()=>null);
  const original=corpo?.original, interpretado=typeof corpo?.interpretado==="string"?corpo.interpretado.trim():"";
  if(typeof original!=="string"||!original.trim()||original.length>1000||!interpretado||interpretado.length>1000)
    return erro("Informe uma interpretação válida",400);
  try{
    const padroes = await redis.get<Record<string, PadraoAprendido>>("padroes_aprendidos");
    if(padroes!==null&&(typeof padroes!=="object"||Array.isArray(padroes)))return erro("Padrões indisponíveis",503);
    if(!padroes||!Object.hasOwn(padroes,original))return erro("Padrão não encontrado",404);
    const padrao={...padroes[original],interpretado};
    padroes[original]=padrao;
    await redis.set("padroes_aprendidos", padroes);
    return NextResponse.json({ok:true,padrao},{headers:semCache});
  }catch{return erro("Não foi possível salvar",503);}
}
