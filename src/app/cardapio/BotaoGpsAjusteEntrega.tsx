"use client";

import { useEffect, useRef, useState } from "react";
import { GPS_PRAZO_MS, pedirAltaPrecisao, pontoDoDispositivo, type PontoDispositivo } from "./localizacaoDispositivo";

type Props = {
  ocupado: boolean;
  onPonto: (p: PontoDispositivo) => void;
  onAviso: (msg: string) => void;
  onBuscando?: (ativo: boolean) => void;
};

export default function BotaoGpsAjusteEntrega({ ocupado, onPonto, onAviso, onBuscando }: Props) {
  const [buscando, setBuscando] = useState(false);
  const ativo = useRef(false);
  const tentativa = useRef(0);
  const prazo = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    tentativa.current += 1;
    ativo.current = false;
    if (prazo.current !== null) clearTimeout(prazo.current);
  }, []);

  function localizar() {
    if (ocupado || ativo.current) return;
    const gps = navigator.geolocation;
    if (!gps) {
      onAviso("GPS indisponível. Ajuste o ponto no mapa.");
      return;
    }

    const id = ++tentativa.current;
    ativo.current = true;
    setBuscando(true);
    onBuscando?.(true);
    onAviso("");

    function finalizar(ponto?: PontoDispositivo, aviso?: string) {
      if (tentativa.current !== id || !ativo.current) return;
      ativo.current = false;
      if (prazo.current !== null) clearTimeout(prazo.current);
      prazo.current = null;
      setBuscando(false);
      onBuscando?.(false);
      if (ponto) onPonto(ponto);
      if (aviso) onAviso(aviso);
    }

    // O tempo do navegador pode não incluir a espera pela permissão do usuário.
    prazo.current = setTimeout(
      () => finalizar(undefined, "O GPS demorou. Tente de novo ou ajuste o ponto no mapa."),
      GPS_PRAZO_MS,
    );

    try {
      gps.getCurrentPosition(({ coords }) => {
        const ponto = pontoDoDispositivo(coords);
        if (ponto) finalizar(ponto);
        else finalizar(undefined, "A localização não foi precisa. Ajuste o ponto no mapa.");
      }, (erro) => {
        finalizar(undefined, erro.code === 1
          ? "Você não permitiu o acesso à localização. Ajuste o ponto no mapa."
          : "Não foi possível usar o GPS. Tente de novo ou ajuste o ponto no mapa.");
      }, { enableHighAccuracy: pedirAltaPrecisao(), timeout: GPS_PRAZO_MS, maximumAge: 0 });
    } catch {
      finalizar(undefined, "Não foi possível usar o GPS. Ajuste o ponto no mapa.");
    }
  }

  return (
    <button
      type="button"
      className="checkout-pino-tela__gps"
      aria-label={buscando ? "Buscando localização…" : "Usar minha localização"}
      aria-busy={buscando}
      disabled={ocupado || buscando}
      onClick={localizar}
    >
      <svg aria-hidden="true" focusable="false" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
        <circle cx="12" cy="12" r="7" />
        <circle cx="12" cy="12" r="2" />
        <path d="M12 2v3m0 14v3M2 12h3m14 0h3" />
      </svg>
    </button>
  );
}
