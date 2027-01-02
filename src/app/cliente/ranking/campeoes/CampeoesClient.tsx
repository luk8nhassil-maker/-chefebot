"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronLeft, Crown } from "lucide-react";
import { fetchCliente } from "@/lib/clienteSessaoFront";
import type { CampeaoPublico } from "@/lib/ranking3/campeoes";

type Estado = { tipo: "carregando" | "login" | "erro" } | { tipo: "pronto"; campeoes: CampeaoPublico[] };
const datas = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeZone: "America/Fortaleza" });

export function HistoricoCampeoes({ estado, tentar }: { estado: Estado; tentar: () => void }) {
  return <main className="cf-champs">
    <nav aria-label="Caminho"><Link className="cf-champs-back" href="/cliente" prefetch={false} aria-label="Voltar ao perfil"><ChevronLeft size={20} strokeWidth={1.8} aria-hidden="true" /></Link></nav>
    <header><p>Ranking do Chefe</p><h1>Campeões</h1><span>Primeiros lugares das últimas 12 temporadas encerradas.</span></header>
    {estado.tipo === "carregando" && <p role="status">Carregando campeões…</p>}
    {estado.tipo === "login" && <section className="cf-champ-card"><h2>Entre para ver os campeões</h2><Link href="/cliente?next=%2Fcliente%2Franking%2Fcampeoes" prefetch={false}>Entrar na minha conta</Link></section>}
    {estado.tipo === "erro" && <section className="cf-champ-card"><h2>Não foi possível carregar</h2><button type="button" onClick={tentar}>Tentar de novo</button></section>}
    {estado.tipo === "pronto" && (estado.campeoes.length === 0
      ? <section className="cf-champ-card"><h2>Ainda não há campeões</h2><p>O primeiro aparece quando uma temporada terminar e o resultado for confirmado.</p></section>
      : <ol aria-label="Histórico de campeões">{estado.campeoes.map((c, i) => <li key={c.temporada} className="cf-champ-card" data-recent={i === 0}>
         <p>Temporada {c.temporada}</p><div className="cf-champ-person"><Crown size={23} aria-hidden="true"/><div><h2>Campeão anônimo</h2><p>1º lugar · {c.pontos} {c.pontos === 1 ? "estrela" : "estrelas"}</p></div></div>
         <time dateTime={c.fim}>Encerrada em {datas.format(new Date(c.fim))}</time>
       </li>)}</ol>)}
  </main>;
}

export default function CampeoesClient() {
  const [estado, setEstado] = useState<Estado>({ tipo: "carregando" });
  const [tentativa, setTentativa] = useState(0);
  useEffect(() => {
    const consulta = new AbortController();
    void fetchCliente("/api/cliente/ranking3/campeoes", { signal: consulta.signal, cache: "no-store" })
      .then(async (r) => {
        if (consulta.signal.aborted) return;
        if (r.status === 401) { setEstado({ tipo: "login" }); return; }
        if (!r.ok) throw new Error("campeoes_indisponiveis");
        const payload = await r.json();
        if (!Array.isArray(payload?.campeoes)) throw new Error("campeoes_invalidos");
        if (!consulta.signal.aborted) setEstado({ tipo: "pronto", campeoes: payload.campeoes });
      }).catch(() => { if (!consulta.signal.aborted) setEstado({ tipo: "erro" }); });
    return () => consulta.abort();
  }, [tentativa]);
  return <HistoricoCampeoes estado={estado} tentar={() => { setEstado({ tipo: "carregando" }); setTentativa(v => v + 1); }} />;
}
