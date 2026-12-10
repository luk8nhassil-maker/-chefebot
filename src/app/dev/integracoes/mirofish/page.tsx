import { neon } from '../../_painel/CardsNeon'

export default function MiroFishDev() {
  return <main className="detail" data-theme="dark">
    <header><div><h1>MiroFish</h1><p>Simulação de cenários</p></div></header>
    <div className="neon-overview">
      <p className="estado-integracao"><strong>Não conectado</strong> · Esta tela não envia dados nem chama o serviço externo.</p>
      <div className="neon-grid">
        <section className={neon.painel}><h2>Escolher cenário</h2><p>Simulação indisponível na loja.</p></section>
        <section className={neon.painel}><h2>Relatório</h2><p>Nenhum relatório disponível.</p></section>
      </div>
    </div>
  </main>
}
