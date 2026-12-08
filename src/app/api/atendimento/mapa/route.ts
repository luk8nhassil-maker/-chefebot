import { NextRequest, NextResponse } from 'next/server'
import { lerSessaoAdministrativa } from '@/lib/sessaoAdministrativa'
import { areaMapaEditor, lerRascunhoArea, REVISAO_MAPA_BASE, salvarRascunhoArea, validarContornoArea } from '@/lib/editorAreasMapa.server'

const resposta = (body: object, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } })
const erro = (mensagem: string, status: number) => resposta({ erro: mensagem }, status)
const LIMITE_BYTES = 8192

function origemLocal(req: NextRequest) {
  if (req.headers.get('sec-fetch-site') === 'cross-site') return false
  try {
    const origem = new URL(req.headers.get('origin') || '')
    return origem.host === req.headers.get('host') && (
      origem.protocol === 'https:' ||
      (process.env.NODE_ENV !== 'production' && origem.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(origem.hostname))
    )
  } catch { return false }
}

export async function GET(req: NextRequest) {
  if (!await lerSessaoAdministrativa(req)) return erro('Entre no Atendimento para editar o mapa.', 401)
  const area = areaMapaEditor(req.nextUrl.searchParams.get('bairro'))
  if (!area) return erro('Bairro não encontrado.', 404)
  try {
    return resposta({ rascunho: await lerRascunhoArea(area.bairro) })
  } catch {
    return erro('Não foi possível carregar o rascunho. Tente de novo.', 503)
  }
}

export async function POST(req: NextRequest) {
  if (!await lerSessaoAdministrativa(req)) return erro('Entre no Atendimento para editar o mapa.', 401)
  if (!origemLocal(req)) return erro('Abra o mapa no painel do Atendimento.', 403)
  if (req.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') return erro('Formato inválido.', 415)
  if (Number(req.headers.get('content-length')) > LIMITE_BYTES) return erro('Contorno grande demais.', 413)
  const reader = req.body?.getReader()
  if (!reader) return erro('Envie o contorno.', 400)
  const decoder = new TextDecoder()
  let bytes = 0, texto = ''
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > LIMITE_BYTES) {
        void reader.cancel().catch(() => {})
        return erro('Contorno grande demais.', 413)
      }
      texto += decoder.decode(value, { stream: true })
    }
  } catch { return erro('Não foi possível ler o contorno.', 400) }

  let raw: { bairro?: unknown; points?: unknown; revisao?: unknown; base?: unknown } | null
  try { raw = JSON.parse(texto + decoder.decode()) } catch { return erro('Formato inválido.', 400) }
  const area = areaMapaEditor(raw?.bairro)
  if (!area) return erro('Bairro não encontrado.', 404)
  if (raw?.base !== REVISAO_MAPA_BASE) return erro('A base do mapa mudou. Reabra a tela antes de salvar.', 409)
  const revisao = raw?.revisao
  if (typeof revisao !== 'number' || !Number.isSafeInteger(revisao) || revisao < 0 || revisao === Number.MAX_SAFE_INTEGER) {
    return erro('Versão do rascunho inválida.', 400)
  }
  const pontos = validarContornoArea(raw?.points)
  if (!pontos) return erro('Revise o contorno: use pelo menos três pontos, sem cruzar as linhas, dentro da região.', 422)
  try {
    const rascunho = await salvarRascunhoArea(area.bairro, pontos, revisao)
    return rascunho ? resposta({ rascunho }) : erro('Alguém salvou este bairro antes. Abra a versão mais recente.', 409)
  } catch {
    return erro('Não consegui salvar. Suas alterações continuam nesta tela.', 503)
  }
}
