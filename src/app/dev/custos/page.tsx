import Link from 'next/link'
import { cookies } from 'next/headers'
import { notFound, redirect } from 'next/navigation'
import { verifyToken } from '@/lib/auth'
import { lerResumoCustos } from '@/lib/devResumoCustos'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Custos de infraestrutura | ChefeBot Dev', robots: { index: false, follow: false } }

const data = (iso: string) => new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Fortaleza', day: '2-digit', month: '2-digit', year: 'numeric'
}).format(new Date(iso))
const unidade = (centavos: number, currency: string) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency }).format(centavos / 100)
const caixa = { border: '1px solid var(--border)', background: 'var(--card)', borderRadius: 18, padding: 24 }

export default async function CustosDev() {
  const segredo = process.env.AUTH_SECRET?.trim()
  if (!segredo || segredo === 'chefebot-dev-secret-troque-em-producao') notFound()
  const token = (await cookies()).get('auth-token')?.value
  const sessao = token ? await verifyToken(token) : null
  if (sessao?.role !== 'dev') redirect('/login')
  const resumo = await lerResumoCustos()
  return <main style={{ margin: 'auto', maxWidth: 1040, padding: '32px 20px' }}>
    <Link href="/dev">← Voltar para Dev</Link>
    <h1>Custos de infraestrutura</h1>
    <p>Atualização diária às 6h, horário do Maranhão.</p>
    {resumo && <p>Consulta: <time dateTime={resumo.consultadoEm}>{data(resumo.consultadoEm)}</time></p>}
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,280px),1fr))', gap: 16 }}>
      <section style={caixa}><h2>Vercel</h2>
        {resumo?.vercel ? <>
          <p>Cobranças registradas</p>
          {resumo.vercel.totais.map(v => <p key={v.moeda}><strong>{unidade(v.centavos,v.moeda)}</strong></p>)}
          <small>De {data(resumo.vercel.inicio)} a {data(resumo.vercel.fim)}. Não é confirmação de pagamento.</small>
        </> : <p>Sem valor recente confirmado.</p>}
      </section>
      <section style={caixa}><h2>Upstash</h2>
        {resumo?.upstash ? <>
          <p>Gasto acumulado no Marketplace</p>
          <p><strong>{unidade(resumo.upstash.centavosUsd,'USD')}</strong></p>
          <small>Atualizado na fonte em {data(resumo.upstash.atualizadoEm)}. Não é fatura final.</small>
        </> : <p>Sem valor recente confirmado.</p>}
      </section>
    </div>
    <p>Os valores não são somados: parte do Upstash já pode aparecer na Vercel.</p>
  </main>
}
