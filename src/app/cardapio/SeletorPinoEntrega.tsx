"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { ChevronLeft, MapPin } from "lucide-react";
import "./seletorPinoEntrega.css";

const ESCALA = 25700;
const LARGURA = 420;
const ALTURA = 580;
type Ponto = { lat: number; lng: number };
type Centro = { x: number; y: number };
type Arrasto = { id: number; x: number; y: number; escala: number; centro: Centro; moveu: boolean };

function limitar(x: number, y: number): Centro {
  return { x: Math.min(1450, Math.max(-1800, x)), y: Math.min(2450, Math.max(-1180, y)) };
}

function paraCentro(ponto?: Ponto | null): Centro {
  return limitar(197 + ((ponto?.lng ?? -44.451) + 44.451) * ESCALA, 385 - ((ponto?.lat ?? -4.211) + 4.211) * ESCALA);
}

export default function SeletorPinoEntrega({ inicial, ocupado, endereco, aviso, onUsar, onVoltar }: {
  inicial?: Ponto | null;
  ocupado: boolean;
  endereco?: string;
  aviso?: string;
  onUsar: (ponto: Ponto) => void;
  onVoltar: () => void;
}) {
  const [centro, setCentro] = useState(() => paraCentro(inicial));
  const [escolheu, setEscolheu] = useState(Boolean(inicial));
  const [arrastando, setArrastando] = useState(false);
  const dialogo = useRef<HTMLDialogElement>(null);
  const arrasto = useRef<Arrasto | null>(null);

  useEffect(() => {
    const modal = dialogo.current;
    if (!modal) return;
    const anterior = document.activeElement;
    const body = document.body;
    const overflow = body.style.overflow;
    body.style.overflow = "hidden";
    if (typeof modal.showModal === "function") modal.showModal();
    else modal.setAttribute("open", "");
    return () => {
      if (modal.open && typeof modal.close === "function") modal.close();
      body.style.overflow = overflow;
      if (anterior instanceof HTMLElement && anterior.isConnected) anterior.focus({ preventScroll: true });
    };
  }, []);

  function comecar(e: PointerEvent<SVGSVGElement>) {
    if (ocupado || e.button !== 0 || !e.isPrimary || arrasto.current) return;
    const caixa = e.currentTarget.getBoundingClientRect();
    const escala = Math.max(caixa.width / LARGURA, caixa.height / ALTURA);
    if (!Number.isFinite(escala) || escala <= 0) return;
    arrasto.current = { id: e.pointerId, x: e.clientX, y: e.clientY, escala, centro, moveu: false };
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setArrastando(true);
  }

  function arrastar(e: PointerEvent<SVGSVGElement>) {
    const inicio = arrasto.current;
    if (ocupado || !inicio || inicio.id !== e.pointerId) return;
    const dx = e.clientX - inicio.x;
    const dy = e.clientY - inicio.y;
    if (!inicio.moveu && Math.hypot(dx, dy) < 3) return;
    inicio.moveu = true;
    // A imagem segue o dedo; o ponto escolhido é o novo centro do mapa.
    setCentro(limitar(inicio.centro.x - dx / inicio.escala, inicio.centro.y - dy / inicio.escala));
    setEscolheu(true);
  }

  function soltar(e: PointerEvent<SVGSVGElement>) {
    if (arrasto.current?.id !== e.pointerId) return;
    if (e.type === "pointerup") arrastar(e);
    arrasto.current = null;
    setArrastando(false);
  }

  function moverComTeclado(e: KeyboardEvent<SVGSVGElement>) {
    if (ocupado || arrasto.current) return;
    const deslocamento: Record<string, [number, number]> = { ArrowLeft: [-14, 0], ArrowRight: [14, 0], ArrowUp: [0, -14], ArrowDown: [0, 14] };
    const dir = deslocamento[e.key];
    if (!dir) return;
    e.preventDefault();
    setCentro(c => limitar(c.x + dir[0], c.y + dir[1]));
    setEscolheu(true);
  }

  return <dialog ref={dialogo} className="checkout-pino-tela" aria-labelledby="pino-titulo"
    onCancel={e => { e.preventDefault(); if (!ocupado) onVoltar(); }}>
    <svg className="checkout-pino-tela__mapa" data-arrastando={arrastando} tabIndex={0}
      aria-label="Mapa ajustável" aria-describedby="pino-instrucao" aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight"
      viewBox={`${centro.x - LARGURA / 2} ${centro.y - ALTURA / 2} ${LARGURA} ${ALTURA}`} preserveAspectRatio="xMidYMid slice"
      onPointerDown={comecar} onPointerMove={arrastar} onPointerUp={soltar} onPointerCancel={soltar} onLostPointerCapture={soltar} onKeyDown={moverComTeclado}>
      <image href="/mapa-alto-alegre-localizacao.svg" x={-6000} y={-6200} width={12000} height={12600} pointerEvents="none" />
    </svg>
    <MapPin className="checkout-pino-tela__pin" aria-hidden="true" size={38} />
    <header className="checkout-pino-tela__topo">
      <a href="#endereco-entrega" aria-label="Voltar ao endereço" aria-disabled={ocupado}
        onClick={e => { e.preventDefault(); if (!ocupado) onVoltar(); }}><ChevronLeft size={27} aria-hidden="true" /></a>
      <div>
        <h2 id="pino-titulo">Ajuste o ponto de entrega</h2>
        {endereco && <p>{endereco}</p>}
        <p id="pino-instrucao">Arraste o mapa até o pino ficar no local da entrega.</p>
      </div>
    </header>
    <footer className="checkout-pino-tela__rodape">
      {aviso && <p role="status" className="checkout-pino-tela__aviso">{aviso}</p>}
      <button type="button" className="checkout-pino-tela__acao" disabled={ocupado || !escolheu || arrastando} onClick={() => onUsar({
        lng: (centro.x - 197) / ESCALA - 44.451,
        lat: (385 - centro.y) / ESCALA - 4.211,
      })}>{ocupado ? "Conferindo ponto…" : "Usar este ponto"}</button>
      <small><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap</a></small>
    </footer>
  </dialog>;
}
