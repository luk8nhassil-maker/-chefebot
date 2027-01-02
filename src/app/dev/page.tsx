import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { verifyToken } from '@/lib/auth'
import DevHome from './_painel/DevHome'
import { abrirLocalizacao } from './analytics/localizacao/abrirAqui'
import { abrirMapa } from './analytics/mapa-colaborativo/abrirAqui'
import { carregarPanorama } from './_painel/carregarPanorama'

export default async function DevPage() {
  const token = (await cookies()).get('auth-token')?.value
  if (!token || (await verifyToken(token))?.role !== 'dev') redirect('/login')
  return <DevHome dados={await carregarPanorama()} montar={{ localizacao: abrirLocalizacao, mapa: abrirMapa }} preview={process.env.VERCEL_ENV==='preview'} />
}
