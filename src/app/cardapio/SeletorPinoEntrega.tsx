"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { ChevronLeft, MapPin } from "lucide-react";
import BotaoGpsAjusteEntrega from "./BotaoGpsAjusteEntrega";
import type { PontoDispositivo } from "./localizacaoDispositivo";
import rotulos from "./rotulos-alto-alegre.json";
import { blocosMapaRegional, limitarCentroMapa } from "./mapaRegionalEntrega";
import { blocosSateliteVisiveis, ZOOM_DETALHE, type BlocoSatelite } from "./sateliteDetalhes";
import noite from "@/components/mapaNoturno.module.css";
import { caminhoEdificios } from "@/lib/mapaEdificiosAltoAlegre";
import "./seletorPinoEntrega.css";

const ESCALA = 25700;
const LARGURA = 420;
const ALTURA = 580;
const ZOOM_MAX = 12;
function limitarZoom(valor: number) { return Math.min(ZOOM_MAX, Math.max(0.025, valor)); }
const ORIGEM_SATELITE = "/mapa-alto-alegre-satelite-cbers4a-20260829.webp";
const CREDITO_SATELITE = "https://data.inpe.br/bdc/stac/v1/collections/CB4A-WPM-PCA-FUSED-1/items/CBERS4A_WPM_PCA_RGB321_20260829_205_118";
// O raster recortado está em EPSG:4326, no mesmo plano lat/lon do mapa atual.
const LIMITES_SATELITE = { oeste: -44.480, sul: -4.237, leste: -44.424, norte: -4.185 };
const SAT_X = 197 + (LIMITES_SATELITE.oeste + 44.451) * ESCALA;
const SAT_Y = 385 - (LIMITES_SATELITE.norte + 4.211) * ESCALA;
const SAT_LARGURA = (LIMITES_SATELITE.leste - LIMITES_SATELITE.oeste) * ESCALA;
const SAT_ALTURA = (LIMITES_SATELITE.norte - LIMITES_SATELITE.sul) * ESCALA;
const CONTORNOS = caminhoEdificios((lat, lng) => ({ x: 197 + (lng + 44.451) * ESCALA, y: 385 - (lat + 4.211) * ESCALA }));
type Ponto = { lat: number; lng: number };
type Centro = { x: number; y: number };
type Pinca = { distancia: number; zoom: number };
type Arrasto = { id: number; x: number; y: number; escala: number; centro: Centro; moveu: boolean };

const limitar = limitarCentroMapa;

function paraCentro(ponto?: Ponto | null): Centro {
  return limitar(197 + ((ponto?.lng ?? -44.451) + 44.451) * ESCALA, 385 - ((ponto?.lat ?? -4.211) + 4.211) * ESCALA);
}

export default function SeletorPinoEntrega({ inicial, inicialAproximado = false, ocupado, endereco, aviso, onUsar, onVoltar, onDigitar }: {
  inicial?: Ponto | null;
  inicialAproximado?: boolean;
  ocupado: boolean;
  endereco?: string;
  aviso?: string;
  onUsar: (ponto: Ponto) => void;
  onVoltar: () => void;
  onDigitar?: () => void;
}) {
  const [zoom, setZoom] = useState(1);
  const [proporcao, setProporcao] = useState(LARGURA / ALTURA);
  const [centro, setCentro] = useState(() => paraCentro(inicial));
  const [escolheu, setEscolheu] = useState(Boolean(inicial) && !inicialAproximado);
  const [arrastando, setArrastando] = useState(false);
  const [satelite, setSatelite] = useState(false);
  const [falhaSatelite, setFalhaSatelite] = useState(false);
  const [gpsBuscando, setGpsBuscando] = useState(false);
  const [gpsAviso, setGpsAviso] = useState("");
  const [blocos, setBlocos] = useState<BlocoSatelite[]>([]);
  const dentroDoRecorte = centro.x >= SAT_X && centro.x <= SAT_X + SAT_LARGURA &&
    centro.y >= SAT_Y && centro.y <= SAT_Y + SAT_ALTURA;
  const mostrarSatelite = satelite && dentroDoRecorte && !falhaSatelite && zoom >= 0.65;
  const [blocosRegionais, setBlocosRegionais] = useState<ReturnType<typeof blocosMapaRegional>>([]);
  const recorteLocalId = useId();
  const dialogo = useRef<HTMLDialogElement>(null);
  const arrasto = useRef<Arrasto | null>(null);
  const mapa = useRef<SVGSVGElement>(null);
  const ponteiros = useRef(new Map<number, Centro>());
  const pinca = useRef<Pinca | null>(null);

  useEffect(() => {
    const el = mapa.current;
    if (!el) return;
    function rodinha(e: WheelEvent) {
      if (ocupado || gpsBuscando || ponteiros.current.size || !Number.isFinite(e.deltaY)) return;
      e.preventDefault();
      const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 240 : 1);
      setZoom(z => limitarZoom(z * Math.exp(-Math.max(-240, Math.min(240, delta)) / 350)));
    }
    el.addEventListener("wheel", rodinha, { passive: false });
    return () => el.removeEventListener("wheel", rodinha);
  }, [ocupado, gpsBuscando]);

  useEffect(() => {
    const el = mapa.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width > 0 && height > 0) setProporcao(width / height);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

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

  function distanciaPinca() {
    const [a, b] = ponteiros.current.values();
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }

  function comecar(e: PointerEvent<SVGSVGElement>) {
    if (ocupado || gpsBuscando || e.button !== 0 || ponteiros.current.size >= 2) return;
    if (ponteiros.current.size && e.pointerType !== "touch") return;
    const caixa = e.currentTarget.getBoundingClientRect();
    const escala = Math.max(caixa.width / LARGURA, caixa.height / ALTURA) * zoom;
    if (!Number.isFinite(escala) || escala <= 0) return;
    ponteiros.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    e.currentTarget.setPointerCapture?.(e.pointerId);
    if (ponteiros.current.size === 2) {
      arrasto.current = null;
      pinca.current = { distancia: Math.max(1, distanciaPinca()), zoom };
    } else {
      arrasto.current = { id: e.pointerId, x: e.clientX, y: e.clientY, escala, centro, moveu: false };
    }
    setArrastando(true);
    setGpsAviso("");
  }

  function arrastar(e: PointerEvent<SVGSVGElement>) {
    if (ocupado || gpsBuscando || !ponteiros.current.has(e.pointerId)) return;
    ponteiros.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinca.current && ponteiros.current.size === 2) {
      setZoom(limitarZoom(pinca.current.zoom * distanciaPinca() / pinca.current.distancia));
      return;
    }
    const inicio = arrasto.current;
    if (!inicio || inicio.id !== e.pointerId) return;
    const dx = e.clientX - inicio.x;
    const dy = e.clientY - inicio.y;
    if (!inicio.moveu && Math.hypot(dx, dy) < 3) return;
    inicio.moveu = true;
    // O mapa segue o dedo; o centro sob o pino é o ponto escolhido.
    setCentro(limitar(inicio.centro.x - dx / inicio.escala, inicio.centro.y - dy / inicio.escala));
    setEscolheu(true);
  }

  function soltar(e: PointerEvent<SVGSVGElement>) {
    if (!ponteiros.current.has(e.pointerId)) return;
    if (e.type === "pointerup" && !pinca.current) arrastar(e);
    ponteiros.current.delete(e.pointerId);
    // A pinça não vira arrasto ao levantar um só dedo. Isso evita um salto do pino.
    arrasto.current = null;
    if (!ponteiros.current.size) {
      pinca.current = null;
      setArrastando(false);
    }
  }

  function moverComTeclado(e: KeyboardEvent<SVGSVGElement>) {
    if (ocupado || gpsBuscando || ponteiros.current.size) return;
    if (e.key === "+" || e.key === "=" || e.key === "-") {
      e.preventDefault();
      setZoom(z => limitarZoom(z * (e.key === "-" ? 1 / 1.3 : 1.3)));
      return;
    }
    const deslocamento: Record<string, [number, number]> = { ArrowLeft: [-14, 0], ArrowRight: [14, 0], ArrowUp: [0, -14], ArrowDown: [0, 14] };
    const dir = deslocamento[e.key];
    if (!dir) return;
    e.preventDefault();
    setCentro(c => limitar(c.x + dir[0] / zoom, c.y + dir[1] / zoom));
    setEscolheu(true);
  }

  function recentralizarGps(ponto: PontoDispositivo) {
    const x = 197 + (ponto.lng + 44.451) * ESCALA;
    const y = 385 - (ponto.lat + 4.211) * ESCALA;
    const alvo = limitar(x, y);
    if (!Number.isFinite(x) || !Number.isFinite(y) || alvo.x !== x || alvo.y !== y) {
      setGpsAviso("Sua localização está fora da área do mapa. Ajuste o pino no endereço da entrega.");
      return;
    }
    arrasto.current = null;
    pinca.current = null;
    ponteiros.current.clear();
    setArrastando(false);
    setCentro(alvo);
    setEscolheu(!ponto.aproximado);
    setGpsAviso(ponto.aproximado ? "Localização aproximada. Mova o mapa até o endereço da entrega." : "Mapa centralizado. Confira o ponto antes de confirmar.");
  }

  const largura = LARGURA / zoom, altura = ALTURA / zoom;
  const meiaLargura = Math.min(largura, altura * proporcao) / 2;
  const meiaAltura = Math.min(altura, largura / proporcao) / 2;
  const mostrarRegional = zoom < 0.65 ||
    centro.x - meiaLargura < SAT_X || centro.x + meiaLargura > SAT_X + SAT_LARGURA ||
    centro.y - meiaAltura < SAT_Y || centro.y + meiaAltura > SAT_Y + SAT_ALTURA;
  useEffect(() => {
    if (!mostrarRegional || arrastando) return;
    const tarefa = window.setTimeout(
      () => setBlocosRegionais(blocosMapaRegional(centro, meiaLargura, meiaAltura, zoom)), 180,
    );
    return () => window.clearTimeout(tarefa);
  }, [mostrarRegional, arrastando, zoom, centro, meiaLargura, meiaAltura]);
  useEffect(() => {
    if (!mostrarSatelite || arrastando) return;
    // Evita baixar blocos de pontos transitórios durante a roda ou pinça.
    const tarefa = window.setTimeout(
      () => setBlocos(blocosSateliteVisiveis(zoom, centro, meiaLargura, meiaAltura)), 180,
    );
    return () => window.clearTimeout(tarefa);
  }, [mostrarSatelite, arrastando, zoom, centro, meiaLargura, meiaAltura]);
  // Labels have a constant visual size, with local street details at closer zoom.
  const visiveis: { nome: string; x: number; y: number; nivel: number; raio: number }[] = [];
  if (mostrarSatelite) {
    const relevantes = (rotulos as [string, number, number, number][]).filter(([nome, x, y, nivel]) => {
      if ((nivel === 2 && zoom < 1.6) || (nivel === 3 && zoom < 5)) return false;
      const dx = Math.abs(x - centro.x);
      const dy = Math.abs(y - centro.y);
      const raio = (nome.length * 3.8 + 7) / zoom;
      return dx + raio <= meiaLargura && dy + 10 / zoom <= meiaAltura &&
        !(dx < raio + 14 / zoom && dy < 25 / zoom);
    }).sort((a,b) => a[3]-b[3] ||
      Math.hypot(a[1]-centro.x,a[2]-centro.y)-Math.hypot(b[1]-centro.x,b[2]-centro.y));
    for (const [nome, x, y, nivel] of relevantes) {
      const raio = (nome.length * 3.8 + 7) / zoom;
      if (visiveis.some(v =>
        (nivel !== 3 && nome === v.nome) ||
        (Math.abs(v.y - y) < 17 / zoom && Math.abs(v.x - x) < v.raio + raio))) continue;
      visiveis.push({ nome, x, y, nivel, raio });
    }
  }
  return <dialog ref={dialogo} className={`checkout-pino-tela ${noite.superficie} ${noite.fundo}`} data-camada={mostrarSatelite ? "satelite" : "mapa"} aria-labelledby="pino-titulo"
    onCancel={e => { e.preventDefault(); if (!ocupado) onVoltar(); }}>
    <svg ref={mapa} className="checkout-pino-tela__mapa" data-arrastando={arrastando} tabIndex={0}
      aria-label="Mapa ajustável" aria-describedby="pino-instrucao" aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight Plus Minus"
      viewBox={`${centro.x - largura / 2} ${centro.y - altura / 2} ${largura} ${altura}`} preserveAspectRatio="xMidYMid slice"
      onPointerDown={comecar} onPointerMove={arrastar} onPointerUp={soltar} onPointerCancel={soltar} onLostPointerCapture={soltar} onKeyDown={moverComTeclado}>
      <image className={noite.local} href="/mapa-alto-alegre-localizacao.svg" x={-6000} y={-6200} width={12000} height={12600} pointerEvents="none" />
      {mostrarRegional && blocosRegionais.map(({ url, x, y, largura, altura }) => <image
        key={url} className={noite.bloco} href={url} x={x} y={y} width={largura} height={altura}
        preserveAspectRatio="none" pointerEvents="none" aria-hidden="true" />)}
      {mostrarRegional && !mostrarSatelite && zoom >= 0.65 && <>
        <defs><clipPath id={recorteLocalId}>
          <rect x={SAT_X} y={SAT_Y} width={SAT_LARGURA} height={SAT_ALTURA} />
        </clipPath></defs>
        <image className={noite.local} href="/mapa-alto-alegre-localizacao.svg" x={-6000} y={-6200} width={12000} height={12600}
          clipPath={`url(#${recorteLocalId})`} pointerEvents="none" aria-hidden="true" />
      </>}
      {!mostrarSatelite && zoom >= 1 && <path d={CONTORNOS} className={noite.edificios}
        fillRule="evenodd" vectorEffect="non-scaling-stroke" pointerEvents="none" aria-hidden="true" />}
      {mostrarSatelite && <image aria-label="Imagem de satélite de Alto Alegre do Maranhão"
        href={ORIGEM_SATELITE} x={SAT_X} y={SAT_Y} width={SAT_LARGURA} height={SAT_ALTURA}
        preserveAspectRatio="none" pointerEvents="none" onError={() => setFalhaSatelite(true)} />}
      {mostrarSatelite && zoom >= ZOOM_DETALHE && blocos.map(({ arquivo, x, y, largura, altura }) => <image
        key={arquivo} href={arquivo} x={x} y={y} width={largura} height={altura}
        preserveAspectRatio="none" pointerEvents="none" aria-hidden="true" />)}
      {mostrarSatelite && <image href="/mapa-alto-alegre-ruas-satelite.v1.svg"
        x={SAT_X} y={SAT_Y} width={SAT_LARGURA} height={SAT_ALTURA}
        preserveAspectRatio="none" pointerEvents="none" aria-hidden="true" />}
      {mostrarSatelite && <g className="checkout-pino-tela__rotulos" aria-hidden="true" pointerEvents="none">
        {visiveis.map(({nome,x,y,nivel}) => <text key={`${nome}/${x}/${y}/${nivel}`}
          x={x} y={y} fontSize={(nivel === 0 ? 14 : nivel === 3 ? 10 : 12) / zoom}
          strokeWidth={3 / zoom} textAnchor="middle" data-nivel={nivel}>{nome}</text>)}
      </g>}
    </svg>
    <MapPin className="checkout-pino-tela__pin" aria-hidden="true" size={38} />
    <header className="checkout-pino-tela__topo">
      <a href="#endereco-entrega" aria-label="Voltar ao endereço" aria-disabled={ocupado}
        onClick={e => { e.preventDefault(); if (!ocupado) onVoltar(); }}><ChevronLeft size={24} aria-hidden="true" /></a>
      <div className="checkout-pino-tela__titulo">
        <h2 id="pino-titulo">Ajuste o ponto de entrega</h2>
        {endereco && <p>{endereco}</p>}
        <p id="pino-instrucao">Arraste para ajustar. Faça pinça ou use a rodinha para mudar o zoom.</p>
      </div>
      <div role="group" aria-label="Tipo de mapa" className="checkout-pino-tela__camadas">
        <button type="button" aria-label="Mapa" title="Mapa" aria-pressed={!satelite} onClick={() => setSatelite(false)}>
          <svg viewBox="83 252 228 228" aria-hidden="true" focusable="false">
            <image className={noite.local} href="/mapa-alto-alegre-localizacao.svg" x={-6000} y={-6200} width={12000} height={12600} />
          </svg>
        </button>
        <button type="button" aria-label="Satélite" title="Satélite" aria-pressed={satelite} onClick={() => { setFalhaSatelite(false); setSatelite(true); }}>
          <svg viewBox="0 0 96 96" aria-hidden="true" focusable="false">
            <image href="/mapa-alto-alegre-miniatura-aerea.webp" width={96} height={96} />
          </svg>
        </button>
      </div>
    </header>
    <footer className="checkout-pino-tela__rodape">
      {(gpsAviso || aviso || (satelite && !mostrarSatelite)) && <p role="status" className="checkout-pino-tela__aviso">
        {gpsAviso || aviso || (falhaSatelite
          ? "Imagem indisponível. O mapa normal continua funcionando."
          : zoom < 0.65 && dentroDoRecorte
            ? "Aproxime para ver a imagem de satélite de Alto Alegre."
            : "Sem imagem de satélite neste ponto. Mostrando o mapa normal.")}
      </p>}
      <div className="checkout-pino-tela__acoes-mapa">
        <BotaoGpsAjusteEntrega ocupado={ocupado || arrastando} onPonto={recentralizarGps} onAviso={setGpsAviso} onBuscando={setGpsBuscando} />
      </div>
      {onDigitar && !ocupado && <button type="button" className="checkout-pino-tela__digitar" onClick={onDigitar}>Digitar endereço</button>}
      <button type="button" className="checkout-pino-tela__acao" disabled={ocupado || !escolheu || arrastando || gpsBuscando} onClick={() => {
        setGpsAviso("");
        onUsar({ lng: (centro.x - 197) / ESCALA - 44.451, lat: (385 - centro.y) / ESCALA - 4.211 });
      }}>{ocupado ? "Conferindo ponto…" : "Usar este ponto"}</button>
      <small>
        <a href={CREDITO_SATELITE} target="_blank" rel="noopener noreferrer" title="CBERS-4A · 29/08/2026">© INPE</a>{" · "}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© Colaboradores do OpenStreetMap</a>
      </small>
    </footer>
  </dialog>;
}
