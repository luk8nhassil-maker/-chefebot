"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react";
import SinalWhatsapp from "@/components/SinalWhatsapp";
import type { Aparelho, LinhaEntrega, ResumoEntrega } from "@/lib/entregaWhatsapp";

const card = { background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 16, padding: 18 };
const NOMES: Record<Aparelho, string> = {
  android: "Android",
  iphone: "iPhone",
  outro: "computador",
  desconhecido: "aparelho não identificado",
};
const APARELHOS = Object.keys(NOMES) as Aparelho[];

function somar(dia: ResumoEntrega): LinhaEntrega {
  const soma = (campo: keyof LinhaEntrega) => APARELHOS.reduce((s, a) => s + dia.porAparelho[a][campo], 0);
  return { enviadas: soma("enviadas"), entregues: soma("entregues"), aguardando: soma("aguardando"), naoChegaram: soma("naoChegaram") };
}

export default function EntregaWhatsappClient() {
  const [dias, setDias] = useState<ResumoEntrega[] | null>(null);
  const [erro, setErro] = useState("");

  const carregar = useCallback(async () => {
    try {
      const res = await fetch("/api/dev/entrega-whatsapp", { cache: "no-store" });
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
  const total = hoje ? somar(hoje) : null;
  const outros = hoje ? (["outro", "desconhecido"] as const).filter((a) => hoje.porAparelho[a].enviadas > 0) : [];
  const anteriores = (dias ?? []).slice(1).filter((d) => somar(d).enviadas > 0);

  return (
    <div style={{ minHeight: "100vh", background: "var(--background)", color: "var(--foreground)", fontFamily: "'Archivo', sans-serif" }}>
      <main style={{ maxWidth: 760, margin: "0 auto", padding: "28px 18px 64px" }}>
        <a href="/dev" style={{ display: "inline-flex", alignItems: "center", gap: 6, color: "var(--foreground-secondary)", textDecoration: "none", fontSize: 13 }}>
          <ArrowLeft size={15} /> Área Dev
        </a>
        <h1 style={{ fontSize: 20, fontWeight: 700, margin: "18px 0 4px" }}>Entrega do WhatsApp</h1>
        <p style={{ color: "var(--foreground-secondary)", fontSize: 13, margin: "0 0 18px", lineHeight: 1.5 }}>
          As mensagens do robô estão chegando no celular do cliente?
        </p>

        <div style={{ margin: "0 -12px" }}><SinalWhatsapp sempreAberto /></div>
        {erro && <p role="alert" style={{ ...card, color: "var(--danger)", marginBottom: 14 }}>{erro}</p>}
        {!dias && !erro && <p style={card}>Carregando…</p>}

        {hoje && total && (
          <>
            <h2 style={{ fontSize: 16, fontWeight: 700, margin: "18px 0 10px" }}>
              {total.enviadas
                ? `Hoje: ${total.entregues} de ${total.enviadas} chegaram${total.aguardando ? `, ${total.aguardando} a caminho` : ""}`
                : "Hoje: nenhuma mensagem enviada ainda"}
            </h2>
            <section aria-label="Hoje por celular" style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 12, marginBottom: 14 }}>
              {(["android", "iphone"] as const).map((a) => {
                const l = hoje.porAparelho[a];
                return (
                  <div key={a} style={card}>
                    <div style={{ fontSize: 14, fontWeight: 700 }}>{NOMES[a]}</div>
                    <div style={{ fontSize: 26, fontWeight: 800, margin: "6px 0 2px" }}>{l.enviadas ? `${l.entregues} de ${l.enviadas}` : "Nenhuma"}</div>
                    <div style={{ fontSize: 13, color: "var(--foreground-secondary)" }}>{l.enviadas ? "chegaram" : "mensagem hoje"}</div>
                  </div>
                );
              })}
            </section>
            <section style={{ ...card, marginBottom: 14, fontSize: 15, lineHeight: 1.5 }}>
              <strong>Falhas hoje: {total.naoChegaram || "nenhuma"}</strong>
              {total.naoChegaram > 0 && (
                <p style={{ margin: "4px 0 0", fontSize: 13, color: "var(--foreground-secondary)" }}>
                  Pode ser cliente com o celular desligado ou sem internet. Se a mensagem chegar depois, ela sai desta conta.
                </p>
              )}
            </section>
            {anteriores.length > 0 && (
              <section style={{ ...card, marginBottom: 14 }}>
                <h2 style={{ fontSize: 15, fontWeight: 700, margin: "0 0 6px" }}>Dias anteriores</h2>
                {anteriores.map((d) => {
                  const t = somar(d);
                  return (
                    <div key={d.dia} style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "10px 0", borderTop: "1px solid var(--border)", fontSize: 14 }}>
                      <span>{d.dia.slice(8)}/{d.dia.slice(5, 7)}</span>
                      <span>{t.entregues} de {t.enviadas} chegaram</span>
                    </div>
                  );
                })}
              </section>
            )}
            {outros.length > 0 && (
              <p style={{ color: "var(--foreground-secondary)", fontSize: 13, lineHeight: 1.6, margin: 0 }}>
                Na conta de hoje também entram: {outros.map((a) => `${hoje.porAparelho[a].entregues} de ${hoje.porAparelho[a].enviadas} em ${NOMES[a]}`).join("; ")}.
              </p>
            )}
          </>
        )}
      </main>
    </div>
  );
}
