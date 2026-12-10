import { BarrasNeon, PizzaNeon, neon } from '../../_painel/CardsNeon'
import { Database, Server, Cloud } from 'lucide-react'

export default function OpenCostDev() {
  return <main className="detail" data-theme="dark">
    <header><div><h1>OpenCost</h1><p>Estimativas de uso</p></div></header>
    <div className="neon-overview">
      <p className="estado-integracao"><strong>Não conectado</strong> · Esta tela não envia dados nem chama o serviço externo.</p>
      <div className="neon-grid custo-origens">
        <section className={neon.painel}><h2>Faturas conferidas</h2><p>Não consultadas neste painel.</p></section>
        <section className={neon.painel}><h2>Vercel · cobranças registradas</h2><a href="/dev/custos">Ver custos de infraestrutura</a></section>
      </div>
      <div className="neon-grid">
        <section className={neon.painel}><h2>Estimativa do OpenCost</h2><PizzaNeon centro="—" legenda="Estimativa" fatias={[]} ocultarLegenda/></section>
        <section className={neon.painel}><h2>Participação por serviço</h2><BarrasNeon base={null} itens={[{ nome:'Aplicação',numero:null,icone:<Server/> },{ nome:'Banco de dados',numero:null,icone:<Database/> },{ nome:'Serviços de apoio',numero:null,icone:<Cloud/> }]}/></section>
      </div>
    </div>
  </main>
}
