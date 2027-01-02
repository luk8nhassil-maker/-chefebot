// GET /api/dev/robo: o que o robô fez com as mensagens no período (`?periodo=`, padrão semana).
// Só leitura, só dev. Os dados são contagens por dia, sem nada do cliente.
import { NextRequest, NextResponse } from 'next/server'
import { autenticarRequisicao, exigirRole } from '@/lib/apiAuth'
import { lerDecisoes } from '@/lib/decisoesRobo'
import { lerPeriodo, PERIODOS } from '@/lib/periodo'
import { redis } from '@/lib/redis'
import { CHAVE_ROBO_NOVO } from '@/lib/roboNovo'

export async function GET(req: NextRequest): Promise<NextResponse> {
  const negado = exigirRole(await autenticarRequisicao(req), ['dev'])
  if (negado) return negado
  const headers = { 'Cache-Control': 'private, no-store' }
  const periodo = lerPeriodo(new URL(req.url ?? '', 'http://x').searchParams.get('periodo'), 'semana')
  try {
    const [dias, ligado] = await Promise.all([
      lerDecisoes(redis, PERIODOS[periodo].dias),
      redis.get<boolean>(CHAVE_ROBO_NOVO).then(v => v === true, () => null),
    ])
    return NextResponse.json({ dias, ligado, geradoEm: Date.now() }, { headers })
  } catch {
    return NextResponse.json({ error: 'Contagem indisponível' }, { status: 503, headers })
  }
}
