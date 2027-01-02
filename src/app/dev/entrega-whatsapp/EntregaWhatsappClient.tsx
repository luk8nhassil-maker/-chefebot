"use client";

import { useEffect, useRef, useState } from "react";
import SinalWhatsapp from "@/components/SinalWhatsapp";
import { TelaSimples, useDentro } from "@/components/TelaAqui";
import { FiltroPeriodo } from "@/components/TelaSimples";
import { avisoDesde, diaCurto, mesCurto, PERIODOS, type Periodo } from "@/lib/periodo";
import { useLeitura } from "../_painel/useLeitura";
import type { Aparelho, LinhaEntrega, ResumoEntrega } from "@/lib/entregaWhatsapp";

const card = { background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 16, padding: 18 };
const NOMES: Record<Aparelho, string> = {
  android: "Android",
  iphone: "iPhone",
  outro: "computador",
  desconhecido: "aparelho não identificado",
};
const APARELHOS = Object.keys(NOMES) as Aparelho[];

type PorAparelho = ResumoEntrega["porAparelho"];
const CAMPOS = ["enviadas", "entregues", "aguardando", "naoChegaram"] as const;

const juntar = (linhas: LinhaEntrega[]) =>
  Object.fromEntries(CAMPOS.map((c) => [c, linhas.reduce((s, l) => s + l[c], 0)])) as LinhaEntrega;
const somar = (p: PorAparelho) => juntar(APARELHOS.map((a) => p[a]));

export default function EntregaWhatsappClient() {
  const dentro = useDentro();
  const [periodo, setPeriodo] = useState<Periodo>("hoje");
  const { dados, erro, trocando, atualizar } = useLeitura<{ dias: ResumoEntrega[] }>(`/api/dev/entrega-whatsapp?periodo=${periodo}`);
  const dias = dados?.dias ?? null;

  const reler = useRef(atualizar);
  useEffect(() => { reler.current = atualizar; });
  useEffect(() => {
    // Só o dia de hoje muda a cada minuto; os outros períodos leem ao tocar.
    if (periodo !== "hoje") return;
    const t = window.setInterval(() => {
      if (document.visibilityState === "visible") reler.current();
    }, 60_000);
    return () => window.clearInterval(t);
  }, [periodo]);

  const contados = periodo === "hoje" ? dias?.slice(0, 1) : dias;
  const soma = contados?.length
    ? (Object.fromEntries(APARELHOS.map((a) => [a, juntar(contados.map((d) => d.porAparelho[a]))])) as PorAparelho)
    : null;
  const total = soma ? somar(soma) : null;
  const quando = periodo === "hoje" ? "Hoje" : PERIODOS[periodo].texto.replace(/^nos ú/, "Ú");
  const outros = soma ? (["outro", "desconhecido"] as const).filter((a) => soma[a].enviadas > 0) : [];
  const comEnvio = (dias ?? []).filter((d) => somar(d.porAparelho).enviadas > 0);
  const desde = periodo === "hoje" ? null : avisoDesde(periodo, comEnvio.at(-1)?.dia ?? null);
  const linhas = periodo === "ano"
    ? [...new Set(comEnvio.map((d) => d.dia.slice(0, 7)))].map((m) => ({ nome: mesCurto(m), t: juntar(comEnvio.filter((d) => d.dia.startsWith(m)).map((d) => somar(d.porAparelho))) }))
    : comEnvio.filter((d) => periodo !== "hoje" || d !== dias?.[0]).map((d) => ({ nome: diaCurto(d.dia), t: somar(d.porAparelho) }));

  return (
    <TelaSimples nome="Entrega do WhatsApp" pergunta="As mensagens do robô estão chegando no celular do cliente?">
        {/* Dentro de outra tela, a situação do WhatsApp já aparece logo acima. */}
        {!dentro && <div style={{ margin: "0 -12px" }}><SinalWhatsapp sempreAberto /></div>}
        <FiltroPeriodo atual={periodo} aoEscolher={setPeriodo} />
        {erro && <p role="alert" style={{ ...card, color: "var(--danger)", marginBottom: 14 }}>{erro}</p>}
        {!dias && !erro && <p style={card}>Carregando…</p>}

        {soma && total && (
          <div aria-busy={trocando} style={{ opacity: trocando ? 0.5 : 1 }}>
            <h2 style={{ fontSize: 16, fontWeight: 700, margin: "18px 0 10px" }}>
              {total.enviadas
                ? `${quando}: ${total.entregues} de ${total.enviadas} chegaram${total.aguardando ? `, ${total.aguardando} a caminho` : ""}`
                : `${quando}: nenhuma mensagem enviada${periodo === "hoje" ? " ainda" : ""}`}
            </h2>
            <section aria-label="Por celular" style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 12, marginBottom: 14 }}>
              {(["android", "iphone"] as const).map((a) => {
                const l = soma[a];
                return (
                  <div key={a} style={card}>
                    <div style={{ fontSize: 14, fontWeight: 700 }}>{NOMES[a]}</div>
                    <div style={{ fontSize: 26, fontWeight: 800, margin: "6px 0 2px" }}>{l.enviadas ? `${l.entregues} de ${l.enviadas}` : "Nenhuma"}</div>
                    <div style={{ fontSize: 13, color: "var(--foreground-secondary)" }}>{l.enviadas ? "chegaram" : periodo === "hoje" ? "mensagem hoje" : "mensagem no período"}</div>
                  </div>
                );
              })}
            </section>
            <section style={{ ...card, marginBottom: 14, fontSize: 15, lineHeight: 1.5 }}>
              <strong>{periodo === "hoje" ? "Falhas hoje" : "Falhas no período"}: {total.naoChegaram || "nenhuma"}</strong>
              {total.naoChegaram > 0 && (
                <p style={{ margin: "4px 0 0", fontSize: 13, color: "var(--foreground-secondary)" }}>
                  Pode ser cliente com o celular desligado ou sem internet. Se a mensagem chegar depois, ela sai desta conta.
                </p>
              )}
            </section>
            {desde && <p style={{ color: "var(--foreground-secondary)", fontSize: 14, lineHeight: 1.5, margin: "0 0 14px" }}>{desde}</p>}
            {linhas.length > 0 && (
              <section style={{ ...card, marginBottom: 14 }}>
                <h2 style={{ fontSize: 15, fontWeight: 700, margin: "0 0 6px" }}>{periodo === "hoje" ? "Dias anteriores" : periodo === "ano" ? "Por mês" : "Por dia"}</h2>
                {linhas.map(({ nome, t }) => (
                  <div key={nome} style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "10px 0", borderTop: "1px solid var(--border)", fontSize: 14 }}>
                    <span>{nome}</span>
                    <span>{t.entregues} de {t.enviadas} chegaram</span>
                  </div>
                ))}
              </section>
            )}
            {outros.length > 0 && (
              <p style={{ color: "var(--foreground-secondary)", fontSize: 13, lineHeight: 1.6, margin: 0 }}>
                Nesta conta também entram: {outros.map((a) => `${soma[a].entregues} de ${soma[a].enviadas} em ${NOMES[a]}`).join("; ")}.
              </p>
            )}
          </div>
        )}
    </TelaSimples>
  );
}
