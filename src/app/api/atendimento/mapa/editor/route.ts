import { NextRequest, NextResponse } from "next/server";
import { lerSessaoAdministrativa } from "@/lib/sessaoAdministrativa";
import { documentoEditor } from "./documento";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  if (!await lerSessaoAdministrativa(req)) {
    return NextResponse.redirect(new URL("/login?callbackUrl=%2Fpedidos%2Fmapa", req.url));
  }
  return new Response(documentoEditor, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "private, no-store",
      "content-security-policy": "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' https://tile.openstreetmap.org data:; connect-src 'self'; frame-ancestors 'self'; base-uri 'none'; object-src 'none'; form-action 'none'",
      "x-content-type-options": "nosniff",
      "x-frame-options": "SAMEORIGIN",
      "x-robots-tag": "noindex, nofollow",
      "referrer-policy": "strict-origin",
    },
  });
}
