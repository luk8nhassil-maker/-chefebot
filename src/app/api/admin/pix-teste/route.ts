import { NextRequest, NextResponse } from "next/server";
import { processarPedidoApp } from "@/app/api/pedido-app/route";
import { lerSessaoAdministrativa } from "@/lib/sessaoAdministrativa";
import { autorizarPixTeste, NOME_PIX_TESTE, NOTA_PIX_TESTE, ORIGEM_PIX_TESTE, VALOR_PIX_TESTE } from "@/lib/pixTestePrivado";

export const maxDuration = 20;
const headers = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow" };

export async function POST(req: NextRequest): Promise<NextResponse> {
  const naoDisponivel = () => NextResponse.json({ ok: false, error: "Teste privado indisponível." }, { status: 404, headers });
  if (req.nextUrl.origin !== ORIGEM_PIX_TESTE || req.headers.get("origin") !== ORIGEM_PIX_TESTE) return naoDisponivel();
  if (!req.headers.get("content-type")?.toLowerCase().startsWith("application/json")) return naoDisponivel();
  const sessao = await lerSessaoAdministrativa(req);
  const acesso = autorizarPixTeste(sessao);
  const auth = req.cookies.get("auth-token")?.value;
  if (!acesso || !auth) return naoDisponivel();
  // O navegador só confirma a intenção. Nunca fornece preço, quantidade, contatos ou pagamento.
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).length !== 1 || body.confirmar !== true) {
    return NextResponse.json({ ok: false, error: "Confirme a criação do pedido de teste." }, { status: 400, headers });
  }
  const privateReq = new NextRequest(req.url, { method: "POST", headers: { cookie: "auth-token=" + encodeURIComponent(auth), "content-type": "application/json" },
    body: JSON.stringify({
      cliente: "TESTE PIX — equipe",
      semTelefonePainel: true,
      itens: [{ kind: "simple", name: NOME_PIX_TESTE, price: VALOR_PIX_TESTE, qty: 1 }],
      tipoEntrega: "retirada",
      pagamento: "Pix",
      observacao: NOTA_PIX_TESTE,
      clientRequestId: acesso.requestId,
    }),
  });
  const res = await processarPedidoApp(privateReq, { sessaoAdministrativaPermitida: true, pixTestePrivado: true });
  res.headers.set("Cache-Control", headers["Cache-Control"]);
  res.headers.set("X-Robots-Tag", headers["X-Robots-Tag"]);
  return res;
}
