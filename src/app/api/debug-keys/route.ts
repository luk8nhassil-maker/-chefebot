import { NextRequest, NextResponse } from "next/server";
import { redis } from "@/lib/redis";
import { autenticarRequisicao, exigirRole } from "@/lib/apiAuth";

// Lista as chaves do Redis (que incluem telefones de clientes). Antes era
// pública; agora só a equipe dev logada pode consultar.
export async function GET(req: NextRequest) {
  const negado = exigirRole(await autenticarRequisicao(req), ["dev"]);
  if (negado) return negado;
  const keys = await redis.keys("*");
  return NextResponse.json({ keys }, { headers: { "Cache-Control": "no-store" } });
}
