'use client'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import type { DadosPanorama } from './carregarPanorama'
import DevPanorama from './DevPanorama'
import { buscarFerramentasDev, gruposDisponiveisDev } from './devModulos'
import styles from './dev-home.module.css'
import { Activity, ArrowUpRight, ChevronDown, Database, Grid2X2, LockKeyhole, LogOut, MapPin, Menu, Search, Settings, Signal, Store, X } from 'lucide-react'

type FuncionarioAcesso = { name: string; username: string; role: string; ativo: boolean }

type Padrao = {
  original: string
  interpretado: string
  vezes: number
  criadoEm: string
}
type LogEntry = {
  nivel: 'erro' | 'aviso' | 'info'
  mensagem: string
  detalhe?: string
  data: string
}
type EstadoLeitura='carregando'|'ok'|'erro';

export default function DevHome({dados,preview=false}: {dados: DadosPanorama;preview?:boolean}) {
  const router = useRouter()
  const [padroes, setPadroes] = useState<Padrao[]>([])
  const [logs, setLogs] = useState<LogEntry[]>([])
  const [estadoPadroes,setEstadoPadroes]=useState<EstadoLeitura>('carregando')
  const [estadoLogs,setEstadoLogs]=useState<EstadoLeitura>('carregando')
  const [cicloPadroes,setCicloPadroes]=useState(0)
  const [cicloLogs,setCicloLogs]=useState(0)
  const [editando, setEditando] = useState<string | null>(null)
  const [novoValor, setNovoValor] = useState('')
  const [mensagem, setMensagem] = useState('')
  const [busca, setBusca] = useState('')
  const [aba, setAba] = useState<'padroes' | 'logs'>('padroes')
  const [limpandoLogs, setLimpandoLogs] = useState(false)
  const [pedirLimpeza,setPedirLimpeza]=useState(false)
  const [salvandoPadrao,setSalvandoPadrao]=useState(false)
  const [senhasCriadas, setSenhasCriadas] = useState<Record<string,string>>({})
  const [buscaModulo, setBuscaModulo] = useState('')
  const [menuMovelAberto, setMenuMovelAberto] = useState(false)

  useEffect(() => lerDiagnostico<Padrao>('/api/padroes',setPadroes,setEstadoPadroes),[cicloPadroes])
  useEffect(() => lerDiagnostico<LogEntry>('/api/logs',setLogs,setEstadoLogs),[cicloLogs])

  const salvarPadrao = async (original: string) => {
    if(salvandoPadrao||!novoValor.trim())return
    setSalvandoPadrao(true);setMensagem('')
    try {
      const resposta = await fetch('/api/padroes', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ original, interpretado: novoValor.trim() }),signal:AbortSignal.timeout?.(7000) })
      const resultado=await resposta.json().catch(()=>null)
      if (!resposta.ok||resultado?.ok!==true||resultado?.padrao?.original!==original||typeof resultado.padrao.interpretado!=='string') throw Error('Falha ao salvar')
      setPadroes(prev => prev.map(p => p.original === original ? { ...p, interpretado: resultado.padrao.interpretado } : p))
      setEditando(null); setMensagem('Padrão salvo!')
      setTimeout(() => setMensagem(''), 3000)
    } catch { setMensagem('Não foi possível confirmar que salvou. Confira e tente de novo.') }
    finally{setSalvandoPadrao(false)}
  }

  const limparLogs = async () => {
    if(!pedirLimpeza||limpandoLogs)return
    setLimpandoLogs(true)
    try {
      const resposta = await fetch('/api/logs', { method: 'DELETE',signal:AbortSignal.timeout?.(7000) })
      if (!resposta.ok||(await resposta.json().catch(()=>null))?.ok!==true) throw Error('Falha ao limpar')
      setLogs([])
      setPedirLimpeza(false)
      setMensagem('Logs limpos!')
      setTimeout(() => setMensagem(''), 3000)
    } catch {
      setMensagem('Não foi possível confirmar a limpeza. Confira a lista atualizada antes de tentar de novo.')
      setPedirLimpeza(false);setEstadoLogs('carregando');setCicloLogs(v=>v+1)
    }
    setLimpandoLogs(false)
  }

  const corNivel = (nivel: string) => {
    if (nivel === 'erro') return { bg: 'color-mix(in srgb, var(--danger) 8%, transparent)', border: 'color-mix(in srgb, var(--danger) 25%, transparent)', text: 'var(--danger)', icon: '[ERRO]' }
    if (nivel === 'aviso') return { bg: 'color-mix(in srgb, var(--primary) 8%, transparent)', border: 'color-mix(in srgb, var(--primary) 25%, transparent)', text: 'var(--primary)', icon: '[AVISO]' }
    return { bg: 'color-mix(in srgb, var(--info) 8%, transparent)', border: 'color-mix(in srgb, var(--info) 25%, transparent)', text: 'var(--info)', icon: '[INFO]' }
  }

  const padroesFiltrados = padroes.filter(p => !busca || p.original.toLowerCase().includes(busca.toLowerCase()) || p.interpretado.toLowerCase().includes(busca.toLowerCase()))


  const gruposDev=gruposDisponiveisDev(preview)
  const termo=buscaModulo.trim()
  const resultados=buscarFerramentasDev(termo,preview)
  const estadoAtual=aba==='padroes'?estadoPadroes:estadoLogs
  return (
    <div className={`${styles.shell} preview-home-shell`}>
      <aside className={`${styles.sidebar} old-pilot-nav`} aria-label="Menu do painel Dev" data-menu-aberto={menuMovelAberto} onKeyDown={e=>{if(e.key==='Escape')setMenuMovelAberto(false)}}>
        <a href="/dev" className={styles.brand} aria-label="Ominix Dev, visão geral"><span><Grid2X2 size={19} aria-hidden="true"/></span><div className={styles.sidebarLabel}><strong>Ominix<span> Dev</span></strong></div></a>
        <button type="button" className={styles.mobileMenu} aria-expanded={menuMovelAberto} aria-controls="menu-omnix-dev" onClick={()=>setMenuMovelAberto(v=>!v)}>{menuMovelAberto?<X size={16} aria-hidden="true"/>:<Menu size={16} aria-hidden="true"/>}{menuMovelAberto?'Fechar':'Menu'}</button>
        <a className={styles.selected} href="/dev" aria-current="page" aria-label="Visão geral" title="Visão geral"><Activity size={17} aria-hidden="true"/><span className={styles.sidebarLabel}>Visão geral</span></a>
        <nav id="menu-omnix-dev" aria-label="Ferramentas do Dev" className={styles.nav}>
          {gruposDev.map(({nome,itens},i)=>{
            const Icon=[MapPin,Store,Signal,Settings][i]
            return <details key={nome}
              onPointerEnter={e=>{if(e.pointerType==='mouse'&&window.matchMedia('(min-width:821px) and (hover:hover) and (pointer:fine)').matches)e.currentTarget.open=true}}
              onPointerLeave={e=>{if(e.pointerType==='mouse'&&window.matchMedia('(min-width:821px) and (hover:hover) and (pointer:fine)').matches&&!e.currentTarget.contains(document.activeElement))e.currentTarget.open=false}}>
              <summary aria-label={nome} title={nome}><Icon size={17} aria-hidden="true"/><span className={styles.sidebarLabel}>{nome}</span><ChevronDown size={14} className={styles.chevron} aria-hidden="true"/></summary>
              <ul>{itens.map(m=><li key={m.href}><a href={m.href} onClick={()=>setMenuMovelAberto(false)}>{m.nome}</a></li>)}</ul>
            </details>
          })}
        </nav>
        <footer className={styles.navFooter}><div className={styles.sidebarLabel}><span><LockKeyhole size={14} aria-hidden="true"/> Acesso restrito ao Dev</span></div><button type="button" aria-label="Sair do painel" title="Sair" onClick={() => fetch('/api/auth/logout',{method:'POST'}).then(()=>router.push('/login'))}><LogOut size={16} aria-hidden="true"/><span className={styles.sidebarLabel}>Sair</span></button></footer>
      </aside>
      <div className={styles.body}>
        <header className={styles.topline}>
          <h1>Painel Dev</h1>
          <div className={styles.finder}>
            <label className={styles.search}><Search size={17} aria-hidden="true"/><input type="search" placeholder="Buscar ferramenta" aria-label="Buscar ferramenta do painel" value={buscaModulo} onChange={e=>setBuscaModulo(e.target.value)}/></label>
            {termo&&<div className={styles.searchResults} role="region" aria-label="Resultados da busca de ferramentas">{resultados.length?resultados.map(m=><a key={m.href} href={m.href} onClick={()=>setBuscaModulo('')}><strong>{m.nome}</strong><span>{m.descricao}</span></a>):<p>Nenhuma ferramenta encontrada.</p>}</div>}
          </div>
          <a className={styles.adminLink} href="/admin">Admin <ArrowUpRight size={15} aria-hidden="true"/></a>
          <button className={styles.mobileLogout} type="button" aria-label="Sair do painel" onClick={() => fetch('/api/auth/logout',{method:'POST'}).then(()=>router.push('/login'))}><LogOut size={17} aria-hidden="true"/></button>
        </header>
        <main className={styles.main}>
          <DevPanorama dados={dados}/>
          <section className={styles.modules} aria-labelledby="modulos-dev">
            <header><div><h2 id="modulos-dev">Ferramentas</h2></div><Database size={20} aria-hidden="true"/></header>
            <div className={styles.moduleGrid}>{gruposDev.map(g=><details className={styles.moduleGroup} key={g.nome}><summary>{g.nome}<ChevronDown size={15} aria-hidden="true"/></summary>{g.itens.map(i=><a key={i.href} href={i.href}><strong>{i.nome}</strong><small>{i.descricao}</small></a>)}</details>)}</div>
          </section>
          <section id="diagnostico-dev" className={styles.operacional} aria-labelledby="titulo-diagnostico-dev">
            <header><h2 id="titulo-diagnostico-dev">Padrões e logs</h2><p>Histórico do sistema e regras aprendidas.</p></header>
            <dl className={styles.opsStats}><div><dt>Padrões</dt><dd>{estadoPadroes==='ok'?padroes.length:'—'}</dd></div><div><dt>Usos registrados</dt><dd>{estadoPadroes==='ok'?padroes.reduce((s,p)=>s+p.vezes,0):'—'}</dd></div><div><dt>Erros nos logs recentes</dt><dd>{estadoLogs==='ok'?logs.filter(l=>l.nivel==='erro').length:'—'}</dd></div></dl>
            {mensagem&&<p role="status" className={styles.notice}>{mensagem}</p>}
        <div style={{ display: 'flex', gap: 8, marginBottom: 20 }}>
          <button aria-pressed={aba==='padroes'} onClick={() => {setAba('padroes');setPedirLimpeza(false)}} style={{ flex: 1, padding: '10px', borderRadius: 10, border: 'none', cursor: 'pointer', fontWeight: 700, fontSize: 13, background: aba === 'padroes' ? 'var(--attention)' : 'rgba(var(--overlay-rgb), 0.05)', color: 'var(--foreground)' }}>
            Padrões aprendidos
          </button>
          <button aria-pressed={aba==='logs'} onClick={() => setAba('logs')} style={{ flex: 1, padding: '10px', borderRadius: 10, border: 'none', cursor: 'pointer', fontWeight: 700, fontSize: 13, background: aba === 'logs' ? 'var(--attention)' : 'rgba(var(--overlay-rgb), 0.05)', color: 'var(--foreground)' }}>
            Logs do Sistema
          </button>
        </div>
        {estadoAtual==='carregando'?<p role="status">{aba==='padroes'?'Carregando padrões…':'Carregando logs…'}</p>:estadoAtual==='erro'?<p role="status">{aba==='padroes'?'Padrões indisponíveis.':'Logs indisponíveis.'} <button onClick={()=>{
          if(aba==='padroes'){setEstadoPadroes('carregando');setCicloPadroes(v=>v+1)}else{setEstadoLogs('carregando');setCicloLogs(v=>v+1)}
        }}>Tentar de novo</button></p>:<>

        {aba === 'padroes' && (
          <div>
            <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Buscar padrão…" style={{ width: '100%', background: 'rgba(var(--overlay-rgb), 0.05)', border: '1px solid rgba(var(--overlay-rgb), 0.1)', borderRadius: 10, padding: '10px 14px', color: 'var(--foreground)', fontSize: 14, outline: 'none', marginBottom: 12, boxSizing: 'border-box' }} />
            <p style={{ color: 'var(--dev-muted)', fontSize: 11, fontWeight: 700, marginBottom: 12, textTransform: 'uppercase', letterSpacing: 1 }}>
              Biblioteca — {padroesFiltrados.length} resultados
            </p>
            {padroesFiltrados.length === 0 ? (
              <div style={{ background: 'rgba(var(--overlay-rgb), 0.03)', borderRadius: 12, padding: 32, textAlign: 'center' }}>
                <p style={{ color: 'var(--dev-muted)', margin: 0, fontSize: 15 }}>Nenhum padrão aprendido ainda.</p>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {padroesFiltrados.map((p, i) => (
                  <div key={i} style={{ background: 'rgba(var(--overlay-rgb), 0.03)', border: '1px solid rgba(var(--overlay-rgb), 0.07)', borderRadius: 10, padding: '12px 14px' }}>
                    {editando === p.original ? (
                      <div style={{ display: 'flex', gap: 8 }}>
                        <input aria-label="Nova interpretação" maxLength={1000} disabled={salvandoPadrao} value={novoValor} onChange={e => setNovoValor(e.target.value)} style={{ flex: 1, background: 'rgba(var(--overlay-rgb), 0.08)', border: '1px solid rgba(var(--overlay-rgb), 0.15)', borderRadius: 8, padding: '8px 12px', color: 'var(--foreground)', fontSize: 13, outline: 'none' }} />
                        <button disabled={salvandoPadrao||!novoValor.trim()} onClick={() => salvarPadrao(p.original)} style={{ background: 'var(--attention)', border: 'none', color: 'var(--foreground)', borderRadius: 8, padding: '8px 14px', cursor: 'pointer', fontSize: 13, fontWeight: 700 }}>{salvandoPadrao?'Salvando…':'Salvar'}</button>
                        <button aria-label="Cancelar edição" disabled={salvandoPadrao} onClick={() => setEditando(null)} style={{ background: 'rgba(var(--overlay-rgb), 0.05)', border: '1px solid rgba(var(--overlay-rgb), 0.1)', color: 'var(--dev-muted)', borderRadius: 8, padding: '8px 12px', cursor: 'pointer', fontSize: 13 }}>x</button>
                      </div>
                    ) : (
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
                        <div style={{ flex: 1 }}>
                          <p style={{ color: 'var(--dev-muted)', fontSize: 11, margin: '0 0 4px' }}>Original</p>
                          <p style={{ color: 'var(--foreground)', fontSize: 13, margin: '0 0 6px', fontWeight: 500 }}>{p.original}</p>
                          <p style={{ color: 'var(--dev-muted)', fontSize: 11, margin: '0 0 4px' }}>Interpretado como</p>
                          <p style={{ color: 'var(--attention)', fontSize: 13, margin: 0 }}>{p.interpretado}</p>
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6 }}>
                          <span style={{ background: 'color-mix(in srgb, var(--attention) 20%, transparent)', color: 'var(--attention)', fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 20 }}>{p.vezes}x</span>
                          <button onClick={() => {setEditando(p.original);setNovoValor(p.interpretado)}} style={{ background: 'rgba(var(--overlay-rgb), 0.05)', border: '1px solid rgba(var(--overlay-rgb), 0.1)', color: 'var(--dev-muted)', borderRadius: 6, padding: '4px 10px', cursor: 'pointer', fontSize: 11 }}>Editar</button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {aba === 'logs' && (
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h2 style={{ color: 'var(--dev-muted)', fontSize: 12, fontWeight: 700, margin: 0, textTransform: 'uppercase', letterSpacing: 1 }}>
                Últimos 50 eventos
              </h2>
              <button onClick={()=>setPedirLimpeza(true)} disabled={limpandoLogs||pedirLimpeza||logs.length===0} style={{ background: 'color-mix(in srgb, var(--danger) 10%, transparent)', border: '1px solid color-mix(in srgb, var(--danger) 30%, transparent)', color: 'var(--danger)', borderRadius: 8, padding: '6px 12px', cursor: 'pointer', fontSize: 12, fontWeight: 700 }}>
                Limpar logs
              </button>
            </div>
            {pedirLimpeza&&<div className={styles.notice} role="group" aria-label="Confirmar limpeza dos logs">
              <p>Apagar todo o histórico de eventos? Não dá pra desfazer.</p>
              <button type="button" disabled={limpandoLogs} onClick={()=>setPedirLimpeza(false)}>Voltar</button>{' '}
              <button type="button" disabled={limpandoLogs} onClick={limparLogs}>{limpandoLogs?'Limpando…':'Confirmar limpeza'}</button>
            </div>}
            {logs.length === 0 ? (
              <div style={{ background: 'rgba(var(--overlay-rgb), 0.03)', borderRadius: 12, padding: 32, textAlign: 'center' }}>
                <p style={{ color: 'var(--dev-muted)', margin: 0, fontSize: 15 }}>Nenhum log registrado.</p>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {logs.map((log, i) => {
                  const cor = corNivel(log.nivel)
                  return (
                    <div key={i} style={{ background: cor.bg, border: `1px solid ${cor.border}`, borderRadius: 10, padding: '12px 14px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                        <div style={{ flex: 1 }}>
                          <p style={{ color: cor.text, fontSize: 13, fontWeight: 700, margin: '0 0 4px' }}>
                            {cor.icon} {log.mensagem}
                          </p>
                          {log.detalhe && (
                            <p style={{ color: 'var(--dev-muted)', fontSize: 11, margin: 0, fontFamily: 'monospace', wordBreak: 'break-all' }}>
                              {log.detalhe}
                            </p>
                          )}
                        </div>
                        <p style={{ color: 'rgba(var(--overlay-rgb), 0.25)', fontSize: 11, margin: 0, whiteSpace: 'nowrap' }}>
                          {new Date(log.data).toLocaleString('pt-BR', { timeZone:'America/Fortaleza',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit' })}
                        </p>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}

            </>}
          </section>
          <details id="acessos-dev" className={styles.operacional}><summary>Acessos de teste</summary>
            <ClientesAcesso senhasCriadas={senhasCriadas} />
            <NovoClienteDevForm onCriado={(username, senha) => setSenhasCriadas(prev => ({ ...prev, [username]: senha }))} />
          </details>
          <details id="reset-dev" className={`${styles.operacional} ${styles.dangerZone}`}><summary>Manutenção · reset operacional</summary>
            <ResetOperacional />
          </details>

        </main>
      </div>
    </div>
  )
}

function lerDiagnostico<T>(rota:string,guardar:(dados:T[])=>void,estado:(valor:EstadoLeitura)=>void){
  const controller=new AbortController();
  let ativo=true;
  const tempo=setTimeout(()=>{controller.abort();if(ativo)estado('erro')},5000);
  void fetch(rota,{signal:controller.signal,cache:'no-store'}).then(async r=>{
    if(!r.ok)throw Error('Indisponível');
    const dados:unknown=await r.json();
    if(!Array.isArray(dados))throw Error('Resposta inválida');
    if(ativo&&!controller.signal.aborted){guardar(dados);estado('ok')}
  }).catch(()=>{if(ativo)estado('erro')}).finally(()=>clearTimeout(tempo));
  return ()=>{ativo=false;clearTimeout(tempo);controller.abort()};
}


function ClientesAcesso({ senhasCriadas }: { senhasCriadas: Record<string, string> }) {
  const [clientes, setClientes] = useState<FuncionarioAcesso[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    fetch('/api/funcionarios')
      .then(r => r.json())
      .then(data => {
        if (Array.isArray(data)) {
          setClientes((data as FuncionarioAcesso[]).filter((f) => f.role === 'admin'))
        }
        setLoading(false)
      }).catch(() => setLoading(false))
  }, [])

  if (loading) return null
  if (clientes.length === 0) return null

  return (
    <div style={{ background: 'color-mix(in srgb, var(--info) 8%, transparent)', border: '1px solid color-mix(in srgb, var(--info) 20%, transparent)', borderRadius: 14, padding: 20, marginTop: 24 }}>
      <p style={{ color: 'var(--info)', fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.5, margin: '0 0 4px' }}>Acessos criados</p>
      <p style={{ color: 'rgba(var(--overlay-rgb), 0.3)', fontSize: 12, margin: '0 0 14px' }}>{clientes.length} pizzaria{clientes.length > 1 ? 's' : ''} com acesso ao sistema</p>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {clientes.map((c, i) => (
          <div key={i} style={{ background: 'rgba(var(--overlay-rgb), 0.04)', border: '1px solid rgba(var(--overlay-rgb), 0.08)', borderRadius: 10, padding: '10px 14px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div>
              <p style={{ color: 'var(--foreground)', fontSize: 13, fontWeight: 700, margin: 0 }}>{c.name}</p>
              <p style={{ color: 'var(--border-strong)', fontSize: 11, margin: '2px 0 0' }}>@{c.username} · Admin</p>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ background: c.ativo ? 'color-mix(in srgb, var(--success) 10%, transparent)' : 'color-mix(in srgb, var(--danger) 10%, transparent)', color: c.ativo ? 'var(--success)' : 'var(--danger)', fontSize: 11, fontWeight: 700, padding: '3px 10px', borderRadius: 20, border: `1px solid ${c.ativo ? 'color-mix(in srgb, var(--success) 25%, transparent)' : 'color-mix(in srgb, var(--danger) 25%, transparent)'}` }}>
                {c.ativo ? 'Ativo' : 'Inativo'}
              </span>
              <button onClick={() => {
                const senha = senhasCriadas[c.username] || '(senha definida no cadastro)'
                const msg = `*ChefeBot — Acesso de Teste* 🍕\n\n*Pizzaria:* ${c.name}\n*Link:* https://chefebot-pjif.vercel.app/login\n*Usuario:* ${c.username}\n*Senha:* ${senha}\n\nExplore o painel, teste o cardapio e veja como funciona. Qualquer duvida e so chamar! 😊`
                window.open('https://wa.me/?text=' + encodeURIComponent(msg), '_blank')
              }} style={{ background: 'color-mix(in srgb, var(--whatsapp) 10%, transparent)', border: '1px solid color-mix(in srgb, var(--whatsapp) 30%, transparent)', color: 'var(--whatsapp)', borderRadius: 8, padding: '4px 10px', cursor: 'pointer', fontSize: 11, fontWeight: 700, whiteSpace: 'nowrap' }}>
                Enviar
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function NovoClienteDevForm({ onCriado }: { onCriado: (username: string, senha: string) => void }) {
  const [nome, setNome] = useState('')
  const [usuario, setUsuario] = useState('')
  const [senha, setSenha] = useState('')
  const [criando, setCriando] = useState(false)
  const [resultado, setResultado] = useState('')
  const inp2 = { width: '100%', background: 'rgba(var(--overlay-rgb), 0.05)', border: '1px solid rgba(var(--overlay-rgb), 0.1)', borderRadius: 10, padding: '10px 14px', color: 'var(--foreground)', fontSize: 13, outline: 'none', boxSizing: 'border-box' as const, marginBottom: 8 }
  const criar = async () => {
    if (!nome || !usuario || !senha) return
    setCriando(true)
    try {
      const res = await fetch('/api/funcionarios', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: nome, username: usuario, password: senha, role: 'admin' }) })
      if (res.ok) { onCriado(usuario, senha); setResultado('Acesso criado! Login: ' + usuario + ' / Senha: ' + senha); setNome(''); setUsuario(''); setSenha('') }
      else setResultado('Erro ao criar.')
    } catch { setResultado('Erro.') }
    setCriando(false)
  }
  return (
    <div>
      <input placeholder="Nome da pizzaria (ex: Magda Pizza)" value={nome} onChange={e => setNome(e.target.value)} style={inp2} />
      <input placeholder="@usuario (ex: magda)" value={usuario} onChange={e => setUsuario(e.target.value)} style={inp2} />
      <input placeholder="Senha" type="password" value={senha} onChange={e => setSenha(e.target.value)} style={inp2} />
      <button onClick={criar} disabled={criando} style={{ width: '100%', background: criando ? 'rgba(var(--overlay-rgb), 0.05)' : 'var(--primary)', border: 'none', borderRadius: 10, padding: '12px', color: 'var(--foreground)', fontSize: 14, fontWeight: 700, cursor: criando ? 'not-allowed' : 'pointer' }}>
        {criando ? 'Criando...' : '+ Criar acesso admin'}
      </button>
      {resultado && (
        <div style={{ marginTop: 12 }}>
          <p style={{ color: 'var(--success)', fontSize: 12, margin: '0 0 10px', background: 'color-mix(in srgb, var(--success) 10%, transparent)', borderRadius: 8, padding: '8px 12px' }}>{resultado}</p>
          <button onClick={() => {
            const mensagem = `Ola! Aqui e a Ominix IA. 👋\n\nSeu acesso ao *ChefeBot* esta pronto para teste!\n\n🍕 *O que e o ChefeBot?*\nUm sistema completo de pedidos via WhatsApp para sua pizzaria. Seu cliente faz o pedido direto pelo WhatsApp — sem app, sem complicacao.\n\n🔗 *Link de acesso:*\nhttps://chefebot-pjif.vercel.app/login\n\n👤 *Usuario:* ${usuario || 'seu-usuario'}\n🔑 *Senha:* (a que voce definiu)\n\n📱 *O que explorar:*\n• Painel de pedidos em tempo real\n• Dashboard com faturamento\n• Cardapio dinamico\n• Configuracoes da pizzaria\n\nQualquer duvida e so chamar! 😊`
            window.open('https://wa.me/?text=' + encodeURIComponent(mensagem), '_blank')
          }} style={{ width: '100%', background: 'var(--success-soft)', border: '1px solid color-mix(in srgb, var(--success) 25%, transparent)', borderRadius: 10, padding: '12px', color: 'var(--success)', fontSize: 14, fontWeight: 700, cursor: 'pointer' }}>
            Compartilhar acesso no WhatsApp
          </button>
        </div>
      )}
    </div>
  )
}

function ResetOperacional() {
  const [senha, setSenha] = useState('')
  const [frase, setFrase] = useState('')
  const [resetando, setResetando] = useState(false)
  const [resultado, setResultado] = useState<{ ok: boolean; msg: string } | null>(null)
  const FRASE = 'RESETAR CHEFEBOT'

  const executarReset = async () => {
    if (frase !== FRASE) { setResultado({ ok: false, msg: 'Frase incorreta. Digite exatamente: RESETAR CHEFEBOT' }); return }
    setResetando(true)
    try {
      const r = await fetch('/api/dev/reset', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ senha, frase }) })
      const d = await r.json()
      if (d.ok) {
        setResultado({ ok: true, msg: `Sistema resetado com sucesso. Pedidos e conversas foram limpos. (Sessões: ${d.detalhes?.sessoes ?? 0})` })
        setSenha(''); setFrase('')
      } else {
        setResultado({ ok: false, msg: d.error || 'Não foi possível resetar o sistema. Verifique a senha.' })
      }
    } catch { setResultado({ ok: false, msg: 'Erro de conexão.' }) }
    setResetando(false)
  }

  const inp = { width: '100%', background: 'rgba(var(--overlay-rgb), 0.05)', border: '1px solid rgba(var(--overlay-rgb), 0.1)', borderRadius: 10, padding: '10px 14px', color: 'var(--foreground)', fontSize: 13, outline: 'none', boxSizing: 'border-box' as const, marginBottom: 10, fontFamily: 'inherit' }

  return (
    <div style={{ background: 'color-mix(in srgb, var(--danger) 7%, transparent)', border: '1px solid color-mix(in srgb, var(--danger) 25%, transparent)', borderRadius: 14, padding: 20, marginBottom: 24 }}>
      <p style={{ color: 'var(--danger)', fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.5, margin: '0 0 4px' }}>Reset Operacional</p>
      <p style={{ color: 'rgba(var(--overlay-rgb), 0.3)', fontSize: 12, margin: '0 0 16px', lineHeight: 1.5 }}>
        Limpa pedidos, conversas e sessões do bot. Não afeta cardápio, configurações nem credenciais.
      </p>
      <input type="password" placeholder="Senha de reset" value={senha} onChange={e => setSenha(e.target.value)} style={inp} />
      <input type="text" placeholder={`Digite: ${FRASE}`} value={frase} onChange={e => setFrase(e.target.value)} style={{ ...inp, fontWeight: frase === FRASE ? 700 : 400, color: frase === FRASE ? 'var(--danger)' : 'var(--foreground)' }} />
      <button
        onClick={executarReset}
        disabled={resetando || !senha || frase !== FRASE}
        style={{ width: '100%', background: frase === FRASE && senha ? 'color-mix(in srgb, var(--danger) 90%, transparent)' : 'rgba(var(--overlay-rgb), 0.05)', border: 'none', borderRadius: 10, padding: '12px', color: frase === FRASE && senha ? 'var(--foreground)' : 'rgba(var(--overlay-rgb), 0.2)', fontSize: 14, fontWeight: 700, cursor: frase === FRASE && senha ? 'pointer' : 'not-allowed' }}
      >
        {resetando ? 'Resetando...' : 'Resetar sistema'}
      </button>
      {resultado && (
        <p style={{ marginTop: 12, padding: '10px 14px', borderRadius: 8, background: resultado.ok ? 'color-mix(in srgb, var(--success) 10%, transparent)' : 'color-mix(in srgb, var(--danger) 10%, transparent)', color: resultado.ok ? 'var(--success)' : 'var(--danger)', fontSize: 12, fontWeight: 600, margin: '12px 0 0' }}>{resultado.msg}</p>
      )}
    </div>
  )
}
