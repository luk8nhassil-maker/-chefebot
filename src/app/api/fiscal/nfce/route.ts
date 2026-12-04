import { NextRequest, NextResponse } from "next/server";
import { autenticarRequisicao, exigirRole } from "@/lib/apiAuth";
import { emPreviewVercel } from "@/lib/previewSafety";
import { ErroNfce, objeto } from "@/lib/fiscal/nfce/config.server";
import { ativarProducao, configurarNfce, consultarNfce, emitirNfce, lerDocumento, painelNfce, pedidoFicticio } from "@/lib/fiscal/nfce/emissao.server";
import { hostPainelLocalNfce, modoHomologacaoLocal, validarInstalacaoLocal } from "@/lib/fiscal/nfce/ambiente.server";
import { gerarDanfe } from "@/lib/fiscal/nfce/danfe.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const headers = { "Cache-Control": "private, no-store, max-age=0", "X-Content-Type-Options": "nosniff" };

function erro(err: unknown) {
  const known = err instanceof ErroNfce;
  return NextResponse.json({ ok: false, error: known ? err.message : "Área fiscal temporariamente indisponível. Confira a situação antes de repetir a operação." },
    { status: known ? err.status : 503, headers });
}

async function autorizar(req: NextRequest) {
  validarInstalacaoLocal();
  if (modoHomologacaoLocal() && req.headers.get("host") !== hostPainelLocalNfce)
    throw new ErroNfce("Use o endereço local da homologação.", 403);
  if (emPreviewVercel()) throw new ErroNfce("Área fiscal bloqueada em Preview.", 403);
  if (process.env.NODE_ENV === "production" && (process.env.AUTH_SECRET?.length ?? 0) < 32)
    throw new ErroNfce("Sessão fiscal indisponível. Verifique a proteção da instalação.", 503);
  const usuario = await autenticarRequisicao(req);
  const resposta = exigirRole(usuario, ["admin"]);
  return { usuario, resposta };
}

function mesmaOrigem(req: NextRequest): boolean {
  try {
    const origin = new URL(req.headers.get("origin") ?? "");
    return origin.host === req.headers.get("host") &&
      (origin.protocol === "https:" || (origin.protocol === "http:" && process.env.NODE_ENV !== "production"));
  } catch { return false; }
}

async function lerJson(req: NextRequest): Promise<unknown> {
  const limite = 280_000;
  if (!req.body || Number(req.headers.get("content-length")) > limite)
    throw new ErroNfce("Formulário fiscal acima do limite.", 413);
  if (req.headers.get("content-type")?.split(";")[0] !== "application/json")
    throw new ErroNfce("Formato de formulário inválido.", 415);
  const reader = req.body.getReader();
  let tamanho = 0;
  const chunks: Uint8Array[] = [];
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      tamanho += value.byteLength;
      if (tamanho > limite) { await reader.cancel(); throw new ErroNfce("Formulário fiscal acima do limite.", 413); }
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch (e) {
    throw e instanceof ErroNfce ? e : new ErroNfce("Formulário fiscal inválido.");
  } finally { reader.releaseLock(); }
}

export async function GET(req: NextRequest) {
  try {
    const { usuario, resposta } = await autorizar(req);
    if (resposta) return resposta;
    const dono = usuario!.username;
    const params = req.nextUrl.searchParams;
    const pedido = params.get("pedido");
    if (!pedido) return NextResponse.json({ ok: true, ...await painelNfce(dono), pedidoFicticio: pedidoFicticio.id }, { headers });
    const nota = await lerDocumento(dono, params.get("ambiente") ?? "", pedido, params.get("cenario") ?? "autorizar");
    const arquivo = params.get("arquivo");
    if (!arquivo) {
      const { estado, ambiente, numero, chave, mensagem, protocolo } = nota;
      return NextResponse.json({ ok: true, nota: { estado, ambiente, numero, chave, mensagem, protocolo } }, { headers });
    }
    if (!["autorizada", "simulada"].includes(nota.estado)) throw new ErroNfce("Documento ainda indisponível.", 409);
    if (arquivo === "xml") return new NextResponse(nota.xmlProcessado ?? nota.documento.xml, { headers: {
      ...headers, "Content-Type": "application/xml; charset=utf-8",
      "Content-Disposition": 'attachment; filename="' + (nota.ambiente === "simulacao" ? "simulacao-" : "") + nota.chave + '.xml"',
    } });
    if (arquivo === "danfe") return new NextResponse(await gerarDanfe(nota), { headers: {
      ...headers, "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": "default-src 'none'; img-src data:; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
    } });
    throw new ErroNfce("Formato fiscal inválido.");
  } catch (e) { return erro(e); }
}

export async function POST(req: NextRequest) {
  try {
    const { usuario, resposta } = await autorizar(req);
    if (resposta) return resposta;
    if (!mesmaOrigem(req)) throw new ErroNfce("Origem não autorizada.", 403);
    const v = objeto(await lerJson(req));
    const dono = usuario!.username;
    switch (v.acao) {
      case "configurar": return NextResponse.json(await configurarNfce(dono, v), { headers });
      case "ativar":
      case "desativar": return NextResponse.json(await ativarProducao(dono, v.confirmacao, v.acao === "desativar"), { headers });
      case "emitir": return NextResponse.json({ ok: true, nota: await emitirNfce(dono, v) }, { headers });
      case "consultar":
      case "reenviar": return NextResponse.json({ ok: true, nota: await consultarNfce(dono, v, v.acao === "reenviar") }, { headers });
      default: throw new ErroNfce("Ação fiscal inválida.");
    }
  } catch (e) { return erro(e); }
}
