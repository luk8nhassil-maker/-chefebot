"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react";
import PanelShell from "@/components/PanelShell";
import type { Aparelho, LinhaEntrega, ResumoEntrega } from "@/lib/entregaWhatsapp";

const card = { background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 16, padding: 18 };
const NOMES: [Aparelho, string][] = [
  ["android", "Android"],
  ["iphone", "iPhone"],
  ["outro", "Computador"],
  ["desconhecido", "Não identificado"],
];
const SITUACAO = {
  ok: { texto: "As mensagens estão chegando", cor: "var(--success)" },
  atencao: { texto: "Atenção: muitas mensagens não chegaram", cor: "var(--danger)" },
  sem_dados: { texto: "Ainda não há mensagens suficientes hoje", cor: "var(--foreground-muted)" },
};

function porcentagem(l: LinhaEntrega) {
  const base = l.enviadas - l.aguardando;
  return base > 0 ? `${Math.round((l.entregues / base) * 100)}%` : "—";
}

export default function EntregaWhatsappPage() {
  const [dias, setDias] = useState<ResumoEntrega[] | null>(null);
  const [erro, setErro] = useState("");

  const carregar = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/entrega-whatsapp", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error || "Monitor indisponível");
      setDias(json.dias);
      setErro("");
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Monitor indisponível");
    }
  }, []);

  useEffect(() => {
    queueMicrotask(() => { void carregar(); });
    const t = window.setInterval(() => {
      if (document.visibilityState === "visible") void carregar();
    }, 60_000);
    return () => window.clearInterval(t);
  }, [carregar]);

  const hoje = dias?.[0];
  const situacao = hoje ? SITUACAO[hoje.situacao] : null;

  return (
    <PanelShell pedidosCount={0} conversasCount={0} conversasUrgent={false} showGestaoNav>
      <main style={{ maxWidth: 1180, margin: "0 auto", padding: "28px 18px 64px", color: "var(--foreground)" }}>
        <a href="/admin" style={{ display: "inline-flex", alignItems: "center", gap: 6, color: "var(--foreground-secondary)", textDecoration: "none", fontSize: 13 }}>
          <ArrowLeft size={15} /> Voltar ao painel
        </a>
        <h1 style={{ fontSize: 20, fontWeight: 700, margin: "18px 0 4px" }}>Entrega do WhatsApp</h1>
        <p style={{ color: "var(--foreground-secondary)", fontSize: 13, margin: "0 0 18px", lineHeight: 1.5 }}>
          Mensagens do robô que chegaram no celular do cliente, por tipo de aparelho. Só totais, sem número de cliente.
        </p>

        {erro && <p role="alert" style={{ ...card, color: "var(--danger)", marginBottom: 14 }}>{erro}</p>}
        {!dias && !erro && <p style={card}>Carregando…</p>}

        {hoje && situacao && (
          <>
            <section style={{ ...card, marginBottom: 14, borderLeft: `4px solid ${situacao.cor}` }}>
              <strong style={{ color: situacao.cor }}>{situacao.texto}</strong>
            </section>
            <section aria-label="Hoje por aparelho" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 12, marginBottom: 20 }}>
              {NOMES.filter(([a]) => a === "android" || a === "iphone" || hoje.porAparelho[a].enviadas > 0).map(([a, nome]) => {
                const l = hoje.porAparelho[a];
                return (
                  <div key={a} style={card}>
                    <div style={{ fontSize: 13, color: "var(--foreground-secondary)", fontWeight: 700 }}>{nome} · hoje</div>
                    <div style={{ fontSize: 30, fontWeight: 800, margin: "6px 0" }}>{porcentagem(l)}</div>
                    <div style={{ fontSize: 13, color: "var(--foreground-secondary)", lineHeight: 1.7 }}>
                      {l.enviadas} enviadas<br />{l.entregues} chegaram<br />{l.aguardando} aguardando (menos de 10 min)<br />
                      <span style={{ color: l.naoChegaram ? "var(--danger)" : undefined }}>{l.naoChegaram} não chegaram ainda</span>
                    </div>
                  </div>
                );
              })}
            </section>
            <section style={{ ...card, overflowX: "auto" }}>
              <h2 style={{ fontSize: 15, margin: "0 0 10px" }}>Últimos 7 dias</h2>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                <thead><tr style={{ textAlign: "left", color: "var(--foreground-muted)" }}><th>Dia</th><th>Android</th><th>iPhone</th></tr></thead>
                <tbody>
                  {dias.map((d) => (
                    <tr key={d.dia} style={{ borderTop: "1px solid var(--border)" }}>
                      <td style={{ padding: "8px 0" }}>{d.dia.slice(8)}/{d.dia.slice(5, 7)}</td>
                      {(["android", "iphone"] as const).map((a) => (
                        <td key={a}>{d.porAparelho[a].entregues} de {d.porAparelho[a].enviadas} ({porcentagem(d.porAparelho[a])})</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
            <p style={{ color: "var(--foreground-muted)", fontSize: 12, lineHeight: 1.6 }}>
              Cliente com o celular desligado ou sem internet também aparece como &quot;não chegou ainda&quot; e sai da conta quando a mensagem chegar.
            </p>
          </>
        )}
      </main>
    </PanelShell>
  );
}
