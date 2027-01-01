"use client";

import { useEffect, useState } from "react";
import { fetchCliente } from "@/lib/clienteSessaoFront";
import IdentificacaoPremio from "./IdentificacaoPremio";

/** Área do cliente: quem já recebeu prêmio preenche os dados para continuar.
 * Se a consulta falhar, a tela abre normalmente; o checkout confere de novo. */
export default function ExigirIdentificacao({ sessaoRef }: { sessaoRef?: React.RefObject<string | null> }) {
  const [exigida, setExigida] = useState(false);
  useEffect(() => {
    let ativo = true;
    void fetchCliente("/api/cliente/premio-identificacao", { cache: "no-store" }, sessaoRef?.current)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (ativo) setExigida(d?.exigida === true); })
      .catch(() => {});
    return () => { ativo = false; };
  }, [sessaoRef]);
  if (!exigida) return null;
  return <IdentificacaoPremio motivo="ja_recebeu" sessaoRef={sessaoRef} onLiberado={() => setExigida(false)} onFechar={() => window.location.assign("/pedido")} />;
}
