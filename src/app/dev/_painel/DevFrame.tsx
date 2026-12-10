'use client'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { Activity, ArrowLeft, ChartNoAxesColumnIncreasing, ChevronDown, Compass, FileText, Grid2X2, Layers, Menu, Settings2, Workflow, X } from 'lucide-react'
import { navegacaoDev } from './devModulos'

const HOME='/dev'
const icones=[Compass,Layers,ChartNoAxesColumnIncreasing,Settings2,Workflow]
const url=(path:string)=>path.startsWith('#')?HOME+path:path

export default function DevFrame({children,preview=false}:{children: ReactNode;preview?:boolean}) {
  const view=usePathname()
  const router=useRouter()
  const [menu,setMenu]=useState(false)
  const menuBotao=useRef<HTMLButtonElement>(null)
  const rail=useRef<HTMLElement>(null)
  const gruposNavegacao=navegacaoDev(preview)
  const grupoAtivo=gruposNavegacao.find(g=>g.itens.some(i=>i.href===view))
  const grupo=grupoAtivo?.nome
  const titulo=view===HOME?'Visão geral':grupoAtivo?.itens.find(i=>i.href===view)?.nome??'Dev'
  useEffect(()=>{if(menu)rail.current?.querySelector<HTMLAnchorElement>('a')?.focus()},[menu])
  function fecharMenu(){setMenu(false);menuBotao.current?.focus()}
  function voltar(){router.push(HOME)}
  return <div className="dev-pilot-frame">
    {menu&&<button tabIndex={-1} className="menu-cover" aria-label="Fechar menu" onClick={fecharMenu}/>}
    <aside ref={rail} className="dev-pilot-rail" data-open={menu} id="menu-fixo-dev" aria-label="Menu lateral do Dev" onKeyDown={e=>{if(e.key==='Escape'&&menu)fecharMenu()}}>
      <div className="rail-brand"><span className="rail-symbol"><Grid2X2 size={18} aria-hidden="true"/></span><strong className="rail-label">Ominix Dev</strong><button type="button" aria-label="Fechar menu lateral" onClick={fecharMenu}><X size={17}/></button></div>
      <nav aria-label="Páginas do Dev">
        <a className="rail-overview" href={HOME} aria-current={view===HOME?'page':undefined} aria-label="Visão geral" title="Visão geral"><Activity size={17} aria-hidden="true"/><span className="rail-label">Visão geral</span></a>
        {gruposNavegacao.map((g,i)=>{const Icon=icones[i], grupoAtual=grupo===g.nome;return <details key={g.nome} open={grupoAtual||undefined} data-grupo-atual={grupoAtual}
          onPointerEnter={e=>{if(e.pointerType==='mouse'&&matchMedia('(min-width:781px) and (hover:hover) and (pointer:fine)').matches)e.currentTarget.open=true}}
          onPointerLeave={e=>{if(!grupoAtual&&e.pointerType==='mouse'&&matchMedia('(min-width:781px) and (hover:hover) and (pointer:fine)').matches&&!e.currentTarget.contains(document.activeElement))e.currentTarget.open=false}}>
          <summary aria-label={g.nome} title={g.nome}><Icon size={17} aria-hidden="true"/><span className="rail-label">{g.nome}</span><ChevronDown size={14} className="rail-chevron" aria-hidden="true"/></summary>
          <div className="rail-submenu">{g.itens.map(item=><a key={item.href} href={url(item.href)} aria-current={view===item.href?'page':undefined} onClick={()=>setMenu(false)}>{item.nome}</a>)}</div>
        </details>})}
      </nav>
      <details className="rail-guides">
        <summary aria-label="Guias" title="Guias"><FileText size={17} aria-hidden="true"/><span className="rail-label">Guias</span><ChevronDown size={14} className="rail-chevron" aria-hidden="true"/></summary>
        <div className="rail-submenu"><a href="/dev/guias/auditoria" target="_blank" rel="noreferrer">Auditoria de produção</a><a href="/dev/guias/canto-da-apple" target="_blank" rel="noreferrer">Canto da Apple</a><a href="/dev/guias/integracoes" target="_blank" rel="noreferrer">Guia das integrações</a></div>
      </details>
    </aside>
    <div className="dev-pilot-content">
    <header className="review vidro-flutuante"><div className="review-local">
      <button ref={menuBotao} type="button" className="nav-mobile-trigger" aria-expanded={menu} aria-controls="menu-fixo-dev" onClick={()=>menu?fecharMenu():setMenu(true)}><Menu size={17} aria-hidden="true"/><span>Menu Dev</span></button>
      <button type="button" disabled={view===HOME} className="nav-voltar" onClick={voltar}><ArrowLeft size={16} aria-hidden="true"/>Voltar</button>
      <nav className="dev-breadcrumb" aria-label="Você está em"><ol><li><a href={HOME}>Dev</a></li>{grupo&&<li>{grupo}</li>}<li aria-current="page">{titulo}</li></ol></nav>
    </div><span className="demo-badge"><b>Loja real</b></span></header>

    <div className={view===HOME?'preview-home':undefined}>{children}</div>
    </div>
  </div>
}
