"use client";
import { useEffect,useRef } from "react";
import type { CasaEntrega } from "./casaEntrega";
import { numeroCasaPadrao } from "./casaEntrega";
import "./casaEntregaAprovada.css";

export function CasaEntregaConvite({casa,minhaCasa,onEscolher}:{casa:CasaEntrega;minhaCasa:boolean;onEscolher:(usar:boolean)=>void}){
 const dialog=useRef<HTMLDialogElement>(null);
 useEffect(()=>{const el=dialog.current;if(el&&!el.open){if(typeof el.showModal==="function")el.showModal();else el.setAttribute("open","")}},[]);
 function decidir(sim:boolean){dialog.current?.close?.();onEscolher(sim)}
 return <dialog ref={dialog} className="casa-entrega-convite" aria-labelledby="casa-convite-titulo" aria-describedby="casa-convite-destino" onCancel={e=>{e.preventDefault();decidir(false)}}>
   <div className="casa-entrega-cena" aria-hidden="true">
     {/* Assets partilhados com os alertas, sem links nem carregamento externo. */}
     {/* eslint-disable @next/next/no-img-element */}
     <img className="casa-entrega-cena__rota" src="/atendimento-alertas-arte/rota.webp" alt="" width={720} height={480} />
     <svg className="casa-entrega-cena__traco" viewBox="0 0 720 480"><path d="M92 434C166 462 249 458 302 449S379 410 448 424" pathLength="1" stroke="#faad13" strokeWidth="8" strokeLinecap="round" fill="none"/></svg>
     <img className="casa-entrega-cena__pino" src="/localizacao-v2/localizacao-pino.webp" alt="" width={144} height={144} />
   </div>
   <h2 id="casa-convite-titulo">Usar este endereço?</h2>
   {minhaCasa&&<p className="casa-convite-nome">Minha casa</p>}
   <dl id="casa-convite-destino"><div className="casa-convite-rua"><dt>Rua</dt><dd>{casa.rua}</dd></div>
     <div><dt>Número</dt><dd>{numeroCasaPadrao(casa.numero)}</dd></div>
     <div><dt>Bairro</dt><dd>{casa.bairro}</dd></div>
     {casa.referencia.trim()&&<div className="casa-convite-obs"><dt>Observação</dt><dd>{casa.referencia}</dd></div>}
   </dl>
   <div className="casa-convite-acoes"><button type="button" onClick={()=>decidir(true)}>Sim</button><button type="button" autoFocus onClick={()=>decidir(false)}>Não</button></div>
 </dialog>
}

export function ResumoEnderecoEntrega({rua,numero,bairro,referencia,ocupado,onTrocar}:{rua:string;numero:string;bairro?:string;referencia:string;ocupado:boolean;onTrocar:()=>void}){
 return <section className="casa-entrega-resumo" aria-label="Endereço de entrega"><div><strong>Endereço de entrega</strong><p>{[rua,numeroCasaPadrao(numero)].filter(Boolean).join(", ")||"Confirme o endereço"}</p>
 {bairro&&<p>{bairro}</p>}{referencia.trim()&&<p>{referencia.trim()}</p>}</div><button type="button" disabled={ocupado} onClick={onTrocar}>Trocar endereço</button></section>
}
