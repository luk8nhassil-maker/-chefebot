import Link from 'next/link'
import { cookies } from 'next/headers'
import { notFound, redirect } from 'next/navigation'
import { verifyToken } from '@/lib/auth'
import { lerResumoCustos } from '@/lib/devResumoCustos'
import styles from '../custos/page.module.css'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Integrações | ChefeBot Dev', robots: { index: false, follow: false } }

const horario = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Fortaleza', dateStyle: 'short', timeStyle: 'short',
})

export default async function IntegracoesDev() {
  const segredo = process.env.AUTH_SECRET?.trim()
  if (!segredo || segredo === 'chefebot-dev-secret-troque-em-producao') notFound()
  const token = (await cookies()).get('auth-token')?.value
  const sessao = token ? await verifyToken(token) : null
  if (sessao?.role !== 'dev') redirect('/login')

  const resumo = await lerResumoCustos()
  const fontes = [
    { nome: 'Vercel', tipo: 'Hospedagem e cobranças', recebeu: Boolean(resumo?.vercel) },
    { nome: 'Upstash', tipo: 'Banco de dados e gasto no Marketplace', recebeu: Boolean(resumo?.upstash) },
  ]
  return <main className={styles.page}>
    <header>
      <Link href="/dev" className={styles.back}>← Voltar para Dev</Link>
      <h1>Integrações</h1>
      <p className={styles.muted}>Dados recebidos e atalhos para verificar cada serviço.</p>
    </header>
    <section aria-labelledby="fontes-dev">
      <h2 id="fontes-dev">Fontes de custos</h2>
      <div className={styles.grid}>
        {fontes.map(fonte => <article key={fonte.nome} className={styles.card}>
          <h3>{fonte.nome}</h3>
          <p className={styles.muted}>{fonte.tipo}</p>
          <p className={styles.semDados}>{fonte.recebeu ? 'Dados recentes recebidos' : 'Aguardando dados recentes'}</p>
        </article>)}
      </div>
      <p className={styles.consulta}>{resumo ? <>Última consulta do resumo: <time dateTime={resumo.consultadoEm}>{horario.format(new Date(resumo.consultadoEm))}</time></> : 'Nenhuma consulta recente disponível.'}</p>
      <p className={styles.muted}>Receber dados de custos não confirma que o serviço está funcionando agora.</p>
      <Link href="/dev/custos" prefetch={false} className={styles.back}>Ver custos</Link>
    </section>
    <section aria-labelledby="operacao-dev">
      <h2 id="operacao-dev">Verificar operação</h2>
      <div className={styles.grid}>
        <article className={styles.card}>
          <h3>WhatsApp</h3>
          <p className={styles.muted}>Conexão, fila e falhas de envio.</p>
          <Link href="/dev/whatsapp/monitoramento" prefetch={false} className={styles.back}>Abrir monitor</Link>
        </article>
        <article className={styles.card}>
          <h3>Redis</h3>
          <p className={styles.muted}>Saúde e uso do banco do ChefeBot.</p>
          <Link href="/dev/redis-status" prefetch={false} className={styles.back}>Ver status</Link>
        </article>
      </div>
    </section>
  </main>
}
