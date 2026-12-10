import { cookies } from 'next/headers'
import { notFound, redirect } from 'next/navigation'
import { verifyToken } from '@/lib/auth'
import { lerResumoCustos } from '@/lib/devResumoCustos'
import styles from './page.module.css'
import { CustosInfra } from '../_painel/CustosInfra'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Custos de infraestrutura | ChefeBot Dev', robots: { index: false, follow: false } }

const data = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Fortaleza', day: '2-digit', month: '2-digit', year: 'numeric',
})
export default async function CustosDev() {
  const segredo = process.env.AUTH_SECRET?.trim()
  if (!segredo || segredo === 'chefebot-dev-secret-troque-em-producao') notFound()
  const token = (await cookies()).get('auth-token')?.value
  const sessao = token ? await verifyToken(token) : null
  if (sessao?.role !== 'dev') redirect('/login')

  const resumo = await lerResumoCustos()
  const visual = resumo && {
    consulta: resumo.consultadoEm,
    vercel: resumo.vercel ? {...resumo.vercel, inicio:data.format(new Date(resumo.vercel.inicio)), ate:data.format(new Date(resumo.vercel.fim))} : undefined,
    upstash: resumo.upstash ? {
      competencia: data.formatRange(new Date(resumo.upstash.inicio),new Date(resumo.upstash.fim)),
      atualizado: resumo.upstash.atualizadoEm, centavos: resumo.upstash.centavosUsd,
    } : undefined,
  }
  return <main className="detail" data-theme="dark">
    <header><div><h1>Custos de infraestrutura</h1><p>Vercel e Upstash, cada um no seu período.</p></div></header>
    <section aria-label="Gasto informado" className="custos-secao"><CustosInfra resumo={visual}/></section>
    <section className={styles.grid} aria-label="Estimativa e faturamento">
      <article className={styles.card}>
        <h2>Estimativa do mês</h2>
        <p className={styles.semDados}>Não calculada</p>
        <p className={styles.muted}>O painel mostra o que as fontes informaram, sem projetar o fechamento.</p>
      </article>
      <article className={styles.card}>
        <h2>Fatura fechada</h2>
        <p className={styles.semDados}>Não consultada neste painel</p>
        <p className={styles.muted}>Gasto informado não confirma o valor final nem o pagamento.</p>
      </article>
    </section>
  </main>
}
