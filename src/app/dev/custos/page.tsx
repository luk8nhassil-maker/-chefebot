import Link from 'next/link'
import { cookies } from 'next/headers'
import { notFound, redirect } from 'next/navigation'
import { verifyToken } from '@/lib/auth'
import { lerResumoCustos } from '@/lib/devResumoCustos'
import styles from './page.module.css'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Custos de infraestrutura | ChefeBot Dev', robots: { index: false, follow: false } }

const data = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Fortaleza', day: '2-digit', month: '2-digit', year: 'numeric',
})
const dataHora = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Fortaleza', dateStyle: 'short', timeStyle: 'short',
})
const periodo = (inicio: string, fim: string) => data.formatRange(new Date(inicio), new Date(fim))
const unidade = (centavos: number, currency: string) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency }).format(centavos / 100)

export default async function CustosDev() {
  const segredo = process.env.AUTH_SECRET?.trim()
  if (!segredo || segredo === 'chefebot-dev-secret-troque-em-producao') notFound()
  const token = (await cookies()).get('auth-token')?.value
  const sessao = token ? await verifyToken(token) : null
  if (sessao?.role !== 'dev') redirect('/login')

  const resumo = await lerResumoCustos()
  const vercel = resumo?.vercel
  const upstash = resumo?.upstash

  return <main className={styles.page}>
    <header>
      <Link className={styles.back} href="/dev">← Voltar para Dev</Link>
      <h1>Custos de infraestrutura</h1>
      <p className={styles.muted}>Atualização diária às 6h, no horário do Maranhão.</p>
      <p className={styles.consulta}>
        {resumo ? <>Última consulta: <time dateTime={resumo.consultadoEm}>{dataHora.format(new Date(resumo.consultadoEm))}</time></>
          : 'Nenhuma consulta recente disponível'}
      </p>
    </header>
    <section aria-labelledby="gastos-informados">
      <h2 id="gastos-informados">Gasto informado</h2>
      <div className={styles.grid}>
        <article className={styles.card}>
          <h3>Vercel</h3>
          <p className={styles.muted}>Cobranças registradas no período</p>
          {vercel ? <>
            {vercel.totais.map(v => <p className={styles.valor} key={v.moeda}>{unidade(v.centavos, v.moeda)}</p>)}
            <p className={styles.muted}>{periodo(vercel.inicio, vercel.fim)}</p>
          </> : <p className={styles.semDados}>Sem dados recentes</p>}
        </article>
        <article className={styles.card}>
          <h3>Upstash</h3>
          <p className={styles.muted}>Gasto acumulado no Marketplace</p>
          {upstash ? <>
            <p className={styles.valor}>{unidade(upstash.centavosUsd, 'USD')}</p>
            <p className={styles.muted}>Dados até <time dateTime={upstash.atualizadoEm}>{dataHora.format(new Date(upstash.atualizadoEm))}</time></p>
          </> : <p className={styles.semDados}>Sem dados recentes</p>}
        </article>
      </div>
      <p className={styles.nota}>Os valores não são somados: o Upstash pode já aparecer na cobrança da Vercel.</p>
    </section>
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
