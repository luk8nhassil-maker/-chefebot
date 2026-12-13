import type { NextRequest } from "next/server";
import { lerSessaoCliente } from "@/lib/clienteAuth";
import { buscarClientePorId } from "@/lib/clientes";
import { lerHistoricoCampeoes } from "@/lib/ranking3/campeoes.server";

export async function GET(req: NextRequest) {
  const headers = { "Cache-Control": "private, no-store" };
  try {
    const sessao = await lerSessaoCliente(req);
    if (!sessao || !await buscarClientePorId(sessao.clienteId)) {
      return Response.json({ error: "Unauthorized" }, { status: 401, headers });
    }
    return Response.json({ campeoes: await lerHistoricoCampeoes() }, { headers });
  } catch {
    return Response.json({ error: "Histórico indisponível" }, { status: 503, headers });
  }
}
