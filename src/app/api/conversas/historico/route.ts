import { NextRequest, NextResponse } from 'next/server'
import { verifyToken } from '@/lib/auth'
import { redis } from '@/lib/redis'
import type { MensagemRelevante } from '@/lib/bot'
import { LER_HISTORICO_LUA } from './leitura'

const LIMITE_HISTORICO = 30
const tokenVersao = /^[a-f0-9]{40}$/
const tokenCursor = /^([1-9]\d{0,3})\.([a-f0-9]{40})$/
const headers = { 'Cache-Control': 'private, no-store' }

function responder(resultado: unknown, status = 200) {
  return NextResponse.json(resultado, { status, headers })
}

type Leitura = {
  versao?: string
  mensagens?: MensagemRelevante[]
  proximo?: string
  expirado?: boolean
  inalterado?: boolean
}

export async function POST(req: NextRequest) {
  // Mesmas permissões da rota que antes entregava os textos.
  const token = req.cookies.get('auth-token')?.value
  const auth = token ? await verifyToken(token) : null
  if (!auth || (auth.role !== 'atendente' && auth.role !== 'admin')) {
    return responder({ erro: 'Não autorizado.' }, 401)
  }
  if (!req.headers.get('content-type')?.startsWith('application/json') ||
      req.headers.get('sec-fetch-site') === 'cross-site') {
    return responder({ erro: 'Consulta inválida.' }, 400)
  }

  // Telefone em JSON, para não entrar na URL nem no histórico do navegador.
  const corpo: unknown = await req.json().catch(() => null)
  if (!corpo || typeof corpo !== 'object' || Array.isArray(corpo)) {
    return responder({ erro: 'Consulta inválida.' }, 400)
  }
  const { phone, antes, versao } = corpo as Record<string, unknown>
  const cursor = typeof antes === 'string' ? antes.match(tokenCursor) : null
  if (typeof phone !== 'string' || !/^\d{8,15}$/.test(phone) ||
      (antes !== undefined && !cursor) ||
      (versao !== undefined && (typeof versao !== 'string' || !tokenVersao.test(versao) || !!cursor))) {
    return responder({ erro: 'Consulta inválida.' }, 400)
  }

  try {
    const raw = await redis.eval<string[], Leitura | string>(
      LER_HISTORICO_LUA,
      [`conversa_full:${phone}`, `conversa:${phone}`],
      [cursor?.[1] ?? '', cursor?.[2] ?? '', typeof versao === 'string' ? versao : '', String(LIMITE_HISTORICO)],
    )
    const resultado: Leitura = typeof raw === 'string' ? JSON.parse(raw) : raw
    if (resultado.expirado === true) {
      return responder({ code: 'CURSOR_EXPIRADO', erro: 'O histórico mudou. Atualize a conversa.' }, 409)
    }
    if (!resultado.versao || !tokenVersao.test(resultado.versao)) throw new Error('Resposta de histórico inválida')
    return responder({
      mensagens: Array.isArray(resultado.mensagens) ? resultado.mensagens : [],
      proximo: resultado.proximo ?? null,
      versao: resultado.versao,
      inalterado: resultado.inalterado === true,
    })
  } catch {
    return responder({ erro: 'Não consegui carregar o histórico agora.' }, 503)
  }
}
