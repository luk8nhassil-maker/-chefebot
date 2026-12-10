import { AlertCircle, ChevronDown, Clock3, Database, Triangle } from 'lucide-react'

type Total = { moeda: string; centavos: number }
export type ResumoCustos = {
  consulta: string
  vercel?: { inicio: string; ate: string; totais: Total[] }
  upstash?: { competencia: string; atualizado: string; centavos: number }
}
const horario=(iso: string)=>new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Fortaleza',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'}).format(new Date(iso))
const moeda=(n:number,m:string)=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:m,currencyDisplay:'code'}).format(n/100)

export function CustosInfra({resumo}: {resumo: ResumoCustos|null}) {
  const {vercel,upstash}=resumo??{}
  return <div className="custos-infra">
    <div className="custos-ref"><Clock3 size={16} aria-hidden="true"/>{resumo
      ? <span>Última consulta: <time dateTime={resumo.consulta}>{horario(resumo.consulta)}</time></span>
      : <span>Nenhuma consulta recente disponível</span>}
    </div>
    <div className="custos-grid">
      <section className="custos-fonte" aria-labelledby="custos-vercel">
        <div className="custos-nome"><span className="custos-marca custos-marca-vercel"><Triangle size={20} fill="currentColor" aria-hidden="true"/></span><h2 id="custos-vercel">Vercel</h2></div>
        <p className="custos-tipo">Cobranças registradas</p>
        {vercel?.totais.length?<><ul className="custos-valores">{vercel.totais.map(v=><li key={v.moeda}>{moeda(v.centavos,v.moeda)}</li>)}</ul><p className="custos-data">{vercel.inicio} a {vercel.ate}</p></>:<p className="custos-ausente">Sem dados recentes</p>}
      </section>
      <section className="custos-fonte" aria-labelledby="custos-upstash">
        <div className="custos-nome"><span className="custos-marca custos-marca-upstash"><Database size={20} aria-hidden="true"/></span><h2 id="custos-upstash">Upstash</h2></div>
        <p className="custos-tipo">Gasto acumulado no Marketplace</p>
        {upstash?<><p className="custos-valores">{moeda(upstash.centavos,'USD')}</p><p className="custos-data">{upstash.competencia} <span aria-hidden="true">·</span> <span>Fonte: <time dateTime={upstash.atualizado}>{horario(upstash.atualizado)}</time></span></p></>:<p className="custos-ausente">Sem dados recentes</p>}
      </section>
    </div>
    <details className="custos-nota">
      <summary><AlertCircle size={17} aria-hidden="true"/><span>Por que não há um total?</span><ChevronDown size={16} className="custos-chevron" aria-hidden="true"/></summary>
      <p>O Upstash pode já estar incluído nas cobranças da Vercel. Somar os dois pode contar o mesmo gasto duas vezes. Os valores não confirmam pagamento nem representam faturas fechadas.</p>
    </details>
    <p className="custos-agenda">A consulta é diária às 6h (horário do Maranhão).</p>
  </div>
}
