"use client";
import { useEffect, useLayoutEffect, useRef } from "react";
import "./gpsConfirmacao.css";

export type EstadoGps = "fechado" | "bloqueado" | "repetir" | "confirmado";
export function GpsConfirmacao({estado, buscando, tentativa, repeticoes, avisoRepetido, chromeIos, tentar, marcarMapa, voltar}:{
  estado: Exclude<EstadoGps,"fechado">; buscando:boolean; tentativa:number; repeticoes:number; avisoRepetido:boolean; chromeIos:boolean; tentar:()=>void; marcarMapa?:()=>void; voltar:()=>void;
}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const titulo=useRef<HTMLHeadingElement>(null);
  const sucesso=useRef<HTMLDivElement>(null);
  const aviso=useRef<HTMLParagraphElement>(null);
  const acaoMapa=useRef<HTMLButtonElement>(null);
  const confirmado=estado==="confirmado";
  const soMapa=Boolean(marcarMapa)&&repeticoes>=3&&!confirmado;
  const mapaDisponivel=soMapa&&!buscando;
  useLayoutEffect(()=>{
    if(mapaDisponivel&&!confirmado)acaoMapa.current?.focus({preventScroll:true});
  },[mapaDisponivel,confirmado]);
  useLayoutEffect(()=>{
    const el=dialog.current;
    if(el&&!el.open){
      if(typeof el.showModal==="function")el.showModal();
      else el.setAttribute("open","");
    }
  },[]);
  useLayoutEffect(()=>{
    const el=titulo.current;
    if(!el)return;
    const [primeira,segunda]=Array.from(el.children) as HTMLElement[];
    const alinhar=()=>{const w=primeira.getBoundingClientRect().width;const alvo=segunda.getBoundingClientRect().width;
      if(w&&alvo&&Math.abs(w-alvo)>.25)primeira.style.fontSize=(Number.parseFloat(getComputedStyle(primeira).fontSize)*alvo/w).toFixed(3)+"px";
    };
    alinhar();
    if(typeof ResizeObserver!=="function")return;
    const ro=new ResizeObserver(alinhar);ro.observe(segunda);return ()=>ro.disconnect();
  },[soMapa]);
  useLayoutEffect(()=>{
    if(!confirmado||!sucesso.current||!dialog.current)return;
    const el=sucesso.current;
    el.style.top=dialog.current.scrollTop+"px";
    el.style.height=dialog.current.clientHeight+"px";
    el.focus({preventScroll:true});
  },[confirmado]);
  useEffect(()=>{
    const card=dialog.current;
    if(!tentativa||!card?.open)return;
    const reduzido=window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    const shake=reduzido?undefined:card.animate?.([0,-11,10,-7,5,-2,0].map((x,i)=>({transform:`translateX(${x}px)`,offset:[0,.14,.30,.46,.62,.78,1][i]})),{duration:410,iterations:1,fill:"none",easing:"ease-out"});
    const destaque=aviso.current?.animate?.([
      {backgroundColor:"#fff0d2",boxShadow:"inset 0 0 0 1px #d5940030"},
      {backgroundColor:"#ffdf8a",boxShadow:"inset 0 0 0 1px #d59400a0",offset:.3},
      {backgroundColor:"#fff0d2",boxShadow:"inset 0 0 0 1px #d5940000"},
    ],{duration:400,delay:reduzido?0:145,iterations:1,fill:"none",easing:"ease-out"});
    return ()=>{shake?.cancel();destaque?.cancel()};
  },[tentativa]);
  return <dialog ref={dialog} className={confirmado?"gps-story gps-story--confirmada":soMapa?"gps-story gps-story--so-mapa":"gps-story"}
    aria-label={soMapa?"Escolher endereço no mapa":undefined} aria-labelledby={soMapa?undefined:confirmado?"gps-story-confirmada":"gps-story-titulo"}
    onCancel={e=>{e.preventDefault();if(!confirmado)voltar()}}>
    <section className="gps-story__corpo">
      {!confirmado&&!soMapa&&<div className="gps-story__contador" aria-live="polite" aria-atomic="true">{repeticoes>0&&<span aria-label={`Tentativas sem localização: ${repeticoes} de 3`}>{repeticoes}/3</span>}</div>}
      <div className="gps-story__cena" aria-hidden="true"><div className="gps-story__arte">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/localizacao-v2/localizacao.webp" alt="" width={720} height={480} decoding="async" draggable={false}/>
        <svg className="gps-story__mochila" viewBox="0 0 480 320" focusable="false"><defs><clipPath id="gps-mochila-area"><path d="M57 149Q69 142 86 142L94 123 111 124 131 133 146 152 148 187 132 199 56 199Z"/></clipPath></defs><image href="/localizacao-v2/localizacao-mochila.webp" width={480} height={320} clipPath="url(#gps-mochila-area)"/></svg>
        <svg className="gps-story__pergunta" viewBox="185 65 100 102" focusable="false"><defs><clipPath id="gps-pergunta-arte"><path d="M196 105C197 81 214 66 237 67C259 66 280 85 279 110C280 134 256 151 228 148L216 156Q209 159 210 151L210 137C202 131 195 119 196 105Z"/></clipPath></defs><image href="/localizacao-v2/localizacao-interrogacao-ref.webp" width={720} height={480} clipPath="url(#gps-pergunta-arte)"/></svg>
        <svg className="gps-story__pino" viewBox="0 0 144 144" focusable="false"><image href="/localizacao-v2/localizacao-pino.webp" width={144} height={144}/></svg>
        <svg className="gps-story__cadeado" viewBox="0 0 72 72" focusable="false">
          <defs><linearGradient id="gps-cadeado-preto" x1={0} y1={0} x2={.35} y2={1}><stop offset={0} stopColor="#575044"/><stop offset={1} stopColor="#221f1a"/></linearGradient></defs>
          <path d="M21 35V24a15 15 0 0 1 30 0v11" fill="none" stroke="#383128" strokeWidth={8} strokeLinecap="round"/>
          <rect x={11} y={30} width={50} height={36} rx={10} fill="url(#gps-cadeado-preto)" stroke="#28231a"/>
          <path d="M36 39a6 6 0 0 1 3 11l2 7H31l2-7a6 6 0 0 1 3-11" fill="#f7e6ba"/>
        </svg>
      </div></div>
      <div className="gps-story__decisao" inert={confirmado} aria-hidden={confirmado||undefined}>
        {soMapa ? <button ref={acaoMapa} type="button" className="gps-story__acao" onClick={marcarMapa} disabled={buscando}>Marcar no mapa</button> : <>
        <h2 id="gps-story-titulo" ref={titulo} tabIndex={-1} aria-label="Onde vamos entregar? Marque no mapa ou permita a localização"><span className="gps-story__titulo-principal">Onde entregar?</span><span className="gps-story__titulo-acao">marque no mapa</span></h2>
        {marcarMapa&&<button type="button" className="gps-story__acao" onClick={marcarMapa} disabled={buscando||confirmado}>Marcar no mapa</button>}
        <p className="gps-story__ou">Ou permita a localização:</p>
        {(estado==="repetir"||confirmado&&avisoRepetido)&&<p ref={aviso} className="gps-story__reaviso" role={buscando||confirmado?undefined:"alert"}>{chromeIos ? "O Chrome ainda não enviou sua localização. Confira a permissão e tente de novo." : "Ainda bloqueada. Nos ajustes do site, escolha Permitir."}</p>}
        <ol className="gps-story__passos">
          {chromeIos ? <>
            <li>No iPhone, abra <strong>Ajustes → Privacidade e Segurança → Serviços de Localização</strong>.</li>
            <li>Em <strong>Chrome</strong>, marque <strong>Durante o Uso do App</strong> e ative <strong>Localização Precisa</strong>.</li>
            <li>Volte aqui e tente de novo. Se o Chrome perguntar, toque em <strong>Permitir</strong>.</li>
          </> : <>
            <li>Abra os ajustes do site no navegador.</li>
            <li>Em Localização, toque em <strong>Permitir</strong>.</li>
            <li>Volte e toque em <strong>Já liberei</strong>.</li>
          </>}
        </ol>
          <button type="button" className={marcarMapa?"gps-story__voltar":"gps-story__acao"} onClick={tentar} disabled={buscando||confirmado}>
            {confirmado ? (avisoRepetido?"Tentar de novo":"Já liberei") : buscando?"Buscando localização…":estado==="repetir"?"Tentar de novo":"Já liberei"}
          </button>
          {!marcarMapa&&<button type="button" className="gps-story__voltar" onClick={voltar} disabled={confirmado}>Voltar ao mapa</button>}
        </>}
      </div>
      {confirmado&&<div className="gps-story__sucesso" ref={sucesso} tabIndex={-1} role="status">
        <span className="gps-story__sucesso-marca" aria-hidden="true"><svg viewBox="0 0 48 48" focusable="false"><path d="M11 24l9 9 17-18" pathLength={1}/></svg></span>
        <h2 id="gps-story-confirmada">Localização confirmada</h2><p>Abrindo seu endereço…</p>
      </div>}
    </section>
  </dialog>;
}
