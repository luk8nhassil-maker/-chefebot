import { NextRequest, NextResponse } from "next/server";
import { lerSessaoAdministrativa } from "@/lib/sessaoAdministrativa";
import base from "@/lib/delivery-local-fixtures/mapa-teste.json";

export async function GET(req: NextRequest) {
  const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
  if (!await lerSessaoAdministrativa(req)) {
    return NextResponse.json({ error: "Entre no Atendimento para abrir o mapa." }, { status: 401, headers });
  }
  return NextResponse.json({ ways: base.ways, sources: base.sources }, { headers });
}
