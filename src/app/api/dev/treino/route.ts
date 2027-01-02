// Ensinar o robô: GET lista as frases que ele não reconheceu (14 dias),
// POST guarda o que a pessoa queria (`ensino: null` desfaz). Só dev.
import { NextRequest, NextResponse } from 'next/server'
import { autenticarRequisicao, exigirRole } from '@/lib/apiAuth'
import { origemDiagnosticoDev } from '@/lib/origemDiagnosticoDev'
import { redis } from '@/lib/redis'
import { ehEnsino, ensinar, lerFrases } from '@/lib/treinoRobo'

const headers = { 'Cache-Control': 'private, no-store' }
const erro = (error: string, status: number) => NextResponse.json({ error }, { status, headers })

export async function GET(req: NextRequest): Promise<NextResponse> {
  const negado = exigirRole(await autenticarRequisicao(req), ['dev'])
  if (negado) return negado
  try {
    return NextResponse.json({ frases: await lerFrases(redis) }, { headers })
  } catch { return erro('Frases indisponíveis', 503) }
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  const negado = exigirRole(await autenticarRequisicao(req), ['dev'])
  if (negado) return negado
  if (!origemDiagnosticoDev(req)) return erro('Origem não autorizada', 403)
  const corpo = await req.json().catch(() => null)
  const frase = corpo?.frase, ensino = corpo?.ensino
  if (typeof frase !== 'string' || !frase || frase.length > 60 || (ensino !== null && !ehEnsino(ensino))) return erro('Escolha uma das opções', 400)
  try {
    const r = await ensinar(redis, frase, ensino)
    if (r === 'desconhecida') return erro('Essa frase não está mais na lista', 404)
    if (r === 'cheio') return erro('A lista de frases ensinadas está cheia. Apague uma para ensinar outra.', 409)
    return NextResponse.json({ ok: true, frase, ensino }, { headers })
  } catch { return erro('Não foi possível salvar', 503) }
}
