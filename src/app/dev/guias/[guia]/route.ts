import { cookies } from 'next/headers'
import { verifyToken } from '@/lib/auth'
import { guias } from '../../_guias/conteudo'

export async function GET(_: Request, {params}: {params: Promise<{guia: string}>}) {
  const token = (await cookies()).get('auth-token')?.value
  if (!token || (await verifyToken(token))?.role !== 'dev') return new Response(null, {status: 403})
  const {guia} = await params
  if (!Object.hasOwn(guias, guia)) return new Response(null, {status: 404})
  const texto = guias[guia as keyof typeof guias]
  const contexto = guia==='canto-da-apple'?'':'Arquivo histórico do piloto. Não confirma serviços, custos, testes ou versões da loja.\n\n'
  return new Response(contexto+texto, {headers:{
    'Content-Type':'text/plain; charset=utf-8','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff',
  }})
}
