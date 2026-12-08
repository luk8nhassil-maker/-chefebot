"use client";

import { useState, type PointerEvent } from "react";
import { MapPin } from "lucide-react";

const ESCALA = 25700;
type Ponto = { lat: number; lng: number };

export default function SeletorPinoEntrega({ inicial, ocupado, onUsar, onVoltar }: {
  inicial?: Ponto | null;
  ocupado: boolean;
  onUsar: (ponto: Ponto) => void;
  onVoltar: () => void;
}) {
  const [centro, setCentro] = useState(() => ({
    x: 197 + ((inicial?.lng ?? -44.451) + 44.451) * ESCALA,
    y: 385 - ((inicial?.lat ?? -4.211) + 4.211) * ESCALA,
  }));
  const [escolheu, setEscolheu] = useState(false);
  const [zoom, setZoom] = useState(1);
  const w = 420 / zoom;
  const h = 240 / zoom;

  function mover(x: number, y: number) {
    setEscolheu(true);
    setCentro(c => ({
      x: Math.min(1450, Math.max(-1800, c.x + x * w / 4)),
      y: Math.min(2450, Math.max(-1180, c.y + y * h / 4)),
    }));
  }
  function centralizar(e: PointerEvent<SVGSVGElement>) {
    if (ocupado || e.button !== 0) return;
    const m = e.currentTarget.getScreenCTM();
    if (!m) return;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    if (Math.abs(p.x - centro.x) <= w / 2 && Math.abs(p.y - centro.y) <= h / 2) {
      setCentro({ x: p.x, y: p.y });
      setEscolheu(true);
    }
  }

  return <section className="checkout-pino-manual" aria-label="Marcar local da entrega">
    <p>Toque no local da entrega ou use as setas para mover o mapa.</p>
    <div className="checkout-mapa-confirmado">
      <svg viewBox={`${centro.x - w / 2} ${centro.y - h / 2} ${w} ${h}`} onPointerUp={centralizar} aria-hidden="true">
        <image href="/mapa-alto-alegre-localizacao.svg" x={-6000} y={-6200} width={12000} height={12600} />
      </svg>
      <MapPin className="checkout-mapa-confirmado__ponto" aria-hidden="true" size={30} style={{ pointerEvents: "none" }} />
      <small className="checkout-localizacao__creditos"><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap</a></small>
    </div>
    <div className="checkout-pino-manual__controles" aria-label="Controles do mapa">
      <button type="button" disabled={ocupado} onClick={() => mover(-1, 0)} aria-label="Mover para a esquerda">←</button>
      <button type="button" disabled={ocupado} onClick={() => mover(0, -1)} aria-label="Mover para cima">↑</button>
      <button type="button" disabled={ocupado} onClick={() => mover(0, 1)} aria-label="Mover para baixo">↓</button>
      <button type="button" disabled={ocupado} onClick={() => mover(1, 0)} aria-label="Mover para a direita">→</button>
      <button type="button" disabled={ocupado || zoom <= 0.5} onClick={() => setZoom(z => z / 2)} aria-label="Afastar mapa">−</button>
      <button type="button" disabled={ocupado || zoom >= 4} onClick={() => setZoom(z => z * 2)} aria-label="Aproximar mapa">+</button>
    </div>
    <p>O ponto marcado será enviado ao entregador.</p>
    <button className="btn checkout-localizacao__acao" type="button" disabled={ocupado || !escolheu} onClick={() => onUsar({
      lng: (centro.x - 197) / ESCALA - 44.451,
      lat: (385 - centro.y) / ESCALA - 4.211,
    })}>{ocupado ? "Conferindo ponto…" : "Usar este ponto"}</button>
    <button className="checkout-localizacao__manual" type="button" disabled={ocupado} onClick={onVoltar}>Voltar ao endereço</button>
  </section>;
}
