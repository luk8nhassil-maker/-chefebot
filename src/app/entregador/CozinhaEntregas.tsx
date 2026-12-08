'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import Image from 'next/image'
import { menuIllustration } from '@/app/cardapio/menuIllustrations'
import css from './CozinhaEntregas.module.css'

export type LinhaCozinha = { pedidoId: string; numeroPedido: number; pinoConfirmado?: false }
export type BilheteCozinha = LinhaCozinha & {
  clienteNome: string
  endereco: string
  referenciaEntrega?: string
  horarioPedido?: string
  itens: string[]
}
type FaseBilhete = 'carregando' | 'pronto' | 'indisponivel'
const imagemVazio='/cardapio/ilustracoes/bilhetes/bilhetes-vazio-3d.webp'

function Tira({children, fechar}: {children: ReactNode; fechar: () => void}) {
  const quadro = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const anterior=document.activeElement, el=quadro.current
    if (typeof el?.showModal === 'function') el.showModal()
    else el?.setAttribute('open','')
    return () => {
      if(el?.open&&typeof el.close==='function')el.close()
      if (anterior instanceof HTMLElement && anterior.isConnected) anterior.focus({preventScroll:true})
    }
  },[])
  return <dialog ref={quadro} className={css.dialog} aria-label="Bilhete de entrega" onCancel={e=>{e.preventDefault();fechar()}}>{children}</dialog>
}

function itemSeparado(item:string) {
  const m=item.match(/^(\d+)\s*[×x]?\s+(.+)$/i)
  return {qtd:m?.[1],nome:m?.[2]??item}
}

function arte(item:string) {
  // Só usa uma ilustração de sabor quando o nome inteiro do sabor é reconhecido.
  const nome=item.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim()
  const pizza=nome.match(/^pizza\s+(.+?)(?:\s+(?:pp|p|m|g|familia))?$/)
  if(pizza)return menuIllustration('flavor-'+pizza[1].replace(/[^a-z0-9]+/g,'-').replace(/-$/,''))
  return undefined
}

export default function CozinhaEntregas({
  bilhetes, reservados, indisponivel=false, carregar, reservar, concluir, sairSemPino,
}: {
  bilhetes:LinhaCozinha[]; reservados:number; indisponivel?:boolean
  carregar:(id:string,signal:AbortSignal)=>Promise<BilheteCozinha>
  reservar:(id:string)=>Promise<void>; concluir:()=>void; sairSemPino?:(id:string)=>Promise<void>
}) {
  const [escolhido,abrir]=useState<LinhaCozinha|null>(null)
  const [detalhe,detalhar]=useState<BilheteCozinha|null>(null)
  const [fase,setFase]=useState<FaseBilhete>('carregando')
  const [ocupado,ocupar]=useState(false)
  const [erro,alertar]=useState('')
  const trava=useRef(false)
  const fechar=()=>{if(!trava.current){abrir(null);detalhar(null);alertar('')}}
  useEffect(()=>{
    if(!escolhido||escolhido.pinoConfirmado===false)return
    const pedido=escolhido, controller=new AbortController()
    carregar(pedido.pedidoId, controller.signal).then(d=>{
      if(controller.signal.aborted)return
      if(d.pedidoId!==pedido.pedidoId)throw Error('Bilhete indisponível.')
      detalhar(d);setFase('pronto')
    }).catch(()=>{
      if(!controller.signal.aborted){setFase('indisponivel');detalhar(null)}
    })
    return ()=>controller.abort()
  },[escolhido,carregar])
  async function pegar() {
    if(trava.current||!escolhido)return
    const confirmar=escolhido.pinoConfirmado===false ? sairSemPino : detalhe&&fase==='pronto' ? reservar : undefined
    if(!confirmar)return
    trava.current=true;ocupar(true);alertar('')
    try{await confirmar(escolhido.pedidoId);abrir(null);detalhar(null)}
    catch(e){alertar(e instanceof Error?e.message:'Não consegui pegar esse pedido.')}
    finally{trava.current=false;ocupar(false)}
  }

  const temBilhetes=bilhetes.length>0
  const temBilheteLiberado=bilhetes.some(p=>p.pinoConfirmado!==false)
  return <section className={css.painel} aria-labelledby="cozinha-entregas-titulo">
    {temBilhetes?<header className={css.cabecalho}><h2 id="cozinha-entregas-titulo">Na cozinha</h2><p>{temBilheteLiberado?"Toque no número para conferir.":"Aguardando a confirmação no mapa."}</p></header>:
      <header className={css.vazio}>
        <Image src={imagemVazio} width={188} height={154} alt="" unoptimized />
        <h2 id="cozinha-entregas-titulo">{indisponivel?'Não consegui carregar os bilhetes':'Nenhum bilhete na cozinha'}</h2>
        {!indisponivel&&!reservados&&<p>Os pedidos de entrega aparecem aqui quando vão pra cozinha.</p>}
      </header>}
    {temBilhetes&&<ul className={css.numeros}>{bilhetes.map(p=><li key={p.pedidoId}>
      {p.pinoConfirmado === false
        ? <button type="button" disabled={!sairSemPino} aria-haspopup={sairSemPino?"dialog":undefined}
            aria-label={'#'+p.numeroPedido+' Pino não confirmado'} className={css.pinoPendente}
            onClick={()=>{detalhar(null);alertar('');setFase('pronto');abrir(p)}}>
            <strong>#{p.numeroPedido}</strong><span>Pino não confirmado</span>
          </button>
        : <button type="button" aria-haspopup="dialog" aria-label={'Conferir pedido '+p.numeroPedido} onClick={()=>{detalhar(null);alertar('');setFase('carregando');abrir(p)}}>#{p.numeroPedido}</button>}

    </li>)}</ul>}
    {(temBilhetes||reservados>0)&&<button type="button" className={css.primario} disabled={!reservados} onClick={concluir}>Concluir seleção{reservados?' ('+reservados+')':''}</button>}
    {escolhido?.pinoConfirmado===false ? <Tira fechar={fechar}>
      <div className={css.papel}>
        <div className={css.topoSemPino}><p className={css.numero}>#{escolhido.numeroPedido}</p><button type="button" aria-label="Fechar bilhete" disabled={ocupado} onClick={fechar}>×</button></div>
        <h2>Pino não confirmado</h2>
        <p>Ao confirmar, o cliente é avisado de que o pedido saiu. A entrega segue pelo endereço, sem mapa.</p>
      </div>
      <footer className={css.acoes}>
        {erro&&<p role="alert">{erro}</p>}
        <button type="button" className={css.primario} disabled={ocupado||!sairSemPino} onClick={()=>void pegar()}>{ocupado?'Confirmando…':'Vai comigo'}</button>
      </footer>
    </Tira> : escolhido&&<Tira fechar={fechar}>
       <div className={css.papel}>
        <p className={css.numero}>#{escolhido.numeroPedido}{detalhe?.horarioPedido?' · '+detalhe.horarioPedido:''}</p>
        {fase==='carregando'&&<p role="status">Carregando bilhete…</p>}
        {fase==='indisponivel'&&<p role="status">Este bilhete não está mais disponível.</p>}
        {fase==='pronto'&&detalhe&&<>
          <h2>{detalhe.clienteNome}</h2>
          <div className={css.local}><strong>{detalhe.endereco}</strong>{detalhe.referenciaEntrega&&<p>{detalhe.referenciaEntrega}</p>}</div>
          <h3>Confira o que vai levar</h3>
          <ul className={css.itens}>{detalhe.itens.map((i,idx)=>{
            const {qtd,nome}=itemSeparado(i),src=arte(nome)
            return <li key={idx}><span aria-hidden="true">{src&&<Image src={src} width={40} height={40} alt="" unoptimized />}</span><span>{nome}</span>{qtd&&<strong aria-label={qtd+' unidade(s)'}>{qtd}×</strong>}</li>
          })}</ul>
        </>}
      </div>
      <footer className={css.acoes}>
        {erro&&<p role="alert">{erro}</p>}
        {fase==='pronto'&&<button type="button" className={css.primario} disabled={ocupado} onClick={()=>void pegar()}>{ocupado?'Reservando…':'Pegar pedido'}</button>}
        <button type="button" className={css.secundario} disabled={ocupado} onClick={fechar}>Fechar</button>
      </footer>
    </Tira>}
  </section>
}
