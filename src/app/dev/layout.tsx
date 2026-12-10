import type { ReactNode } from 'react'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { verifyToken } from '@/lib/auth'
import DevFrame from './_painel/DevFrame'
import './_painel/dev-frame.css'

export const metadata = { robots: { index: false, follow: false } }

export default async function DevLayout({ children }: { children: ReactNode }) {
  const token = (await cookies()).get('auth-token')?.value
  const sessao = token ? await verifyToken(token) : null
  // O proxy e as páginas autorizam admins nas duas ferramentas legadas.
  if (sessao?.role === 'admin') return children
  if (sessao?.role !== 'dev') redirect('/login')
  return <DevFrame preview={process.env.VERCEL_ENV==='preview'}>{children}</DevFrame>
}
