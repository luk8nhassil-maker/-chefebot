import { NextRequest, NextResponse } from 'next/server'
import { redis } from '@/lib/redis'
import { verifyToken } from '@/lib/auth'
import { origemDiagnosticoDev } from '@/lib/origemDiagnosticoDev'

type LogEntry = {
  nivel: 'erro' | 'aviso' | 'info'
  mensagem: string
  detalhe?: string
  data: string
}

async function checkDev(req: NextRequest) {
  const token = req.cookies.get('auth-token')?.value
  if (!token) return false
  const user = await verifyToken(token)
  return user?.role === 'dev'
}
const semCache={ 'Cache-Control':'private, no-store' }
const erro=(mensagem:string,status:number)=>NextResponse.json({error:mensagem},{status,headers:semCache})

export async function GET(req: NextRequest) {
  if (!await checkDev(req)) return erro('Não autorizado',401)
  try{
    const logs = await redis.get<LogEntry[]>('system:logs')
    if(logs!==null&&!Array.isArray(logs))return erro('Logs indisponíveis',503)
    const recentes=(logs??[]).slice(-50).reverse()
    if(recentes.some(l=>!l||!['erro','aviso','info'].includes(l.nivel)||typeof l.mensagem!=='string'||
      typeof l.data!=='string'||!Number.isFinite(Date.parse(l.data))||(l.detalhe!==undefined&&typeof l.detalhe!=='string')))
      return erro('Logs indisponíveis',503)
    return NextResponse.json(recentes,{headers:semCache})
  }catch{return erro('Logs indisponíveis',503)}
}

export async function DELETE(req: NextRequest) {
  if (!await checkDev(req)) return erro('Não autorizado',401)
  if(!origemDiagnosticoDev(req))return erro('Origem não autorizada',403)
  try{
    await redis.del('system:logs')
    return NextResponse.json({ok:true},{headers:semCache})
  }catch{return erro('Não foi possível limpar os logs',503)}
}
