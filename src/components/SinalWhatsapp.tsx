"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronDown, Clock } from "lucide-react";
import type { Nivel, SinalWhatsapp as Sinal } from "@/lib/sinalWhatsapp";

const INTERVALO_MS = 120_000;
// O navegador também não pode mostrar verde com resposta velha.
const RESPOSTA_VELHA_MS = 6 * 60_000;
// Pendente/atenção é roxo no sistema de cores: amarelo é só marca.
const COR: Record<Nivel, string> = { ok: "success", atencao: "attention", problema: "danger" };
const ICONE = { ok: CheckCircle2, atencao: Clock, problema: AlertTriangle };
const NOME: Record<Nivel, string> = { ok: "Ok", atencao: "Atenção", problema: "Problema" };

const SEM_RESPOSTA: Sinal = {
  nivel: "atencao",
  titulo: "Não consegui conferir o WhatsApp",
  acao: "Confira a internet deste aparelho. Se continuar assim, avise o suporte.",
  itens: [],
  conferidoEm: null,
  versaoParaAprovar: null,
  precisaConectar: false,
};

const hora = (ms: number) =>
  new Date(ms).toLocaleTimeString("pt-BR", { timeZone: "America/Fortaleza", hour: "2-digit", minute: "2-digit" }).replace(":", "h");

/** Está ok ou não está? Uma linha quando está tudo certo, faixa grande quando não. */
export default function SinalWhatsapp({ sempreAberto = false }: { sempreAberto?: boolean }) {
  const [sinal, setSinal] = useState<Sinal | null>(null);
  const [podeResolver, setPodeResolver] = useState(false);
  const [aberto, setAberto] = useState(sempreAberto);
  const [confirmando, setConfirmando] = useState(false);
  const [erro, setErro] = useState("");
  const ultimaResposta = useRef<number | null>(null);
  const caixa = useRef<HTMLElement | null>(null);

  const carregar = useCallback(async () => {
    try {
      const res = await fetch("/api/whatsapp/sinal", { cache: "no-store" });
      // Quem não é da operação (ou saiu da conta) não vê o sinal.
      if (res.status === 401 || res.status === 403) { setSinal(null); return; }
      const json = await res.json();
      if (!res.ok || !json?.sinal) throw new Error("sinal");
      ultimaResposta.current = Date.now();
      setSinal(json.sinal);
      setPodeResolver(json.podeResolver === true);
    } catch {
      if (!ultimaResposta.current || Date.now() - ultimaResposta.current > RESPOSTA_VELHA_MS) setSinal(SEM_RESPOSTA);
    }
  }, []);

  useEffect(() => {
    queueMicrotask(() => { void carregar(); });
    const seVisivel = () => { if (document.visibilityState === "visible") void carregar(); };
    const t = window.setInterval(seVisivel, INTERVALO_MS);
    document.addEventListener("visibilitychange", seVisivel);
    return () => { window.clearInterval(t); document.removeEventListener("visibilitychange", seVisivel); };
  }, [carregar]);

  // Telas de altura fixa (/conversas) descontam a faixa para nada sair da tela.
  useEffect(() => {
    const raiz = document.documentElement;
    const el = caixa.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const medir = new ResizeObserver(() => raiz.style.setProperty("--sinal-altura", `${el.offsetHeight}px`));
    medir.observe(el);
    return () => { medir.disconnect(); raiz.style.removeProperty("--sinal-altura"); };
  }, [sinal]);

  if (!sinal) return null;

  async function aprovar(versao: string) {
    setErro("");
    const res = await fetch("/api/whatsapp/sinal", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ versao }),
    }).catch(() => null);
    setConfirmando(false);
    if (!res?.ok) setErro("Não deu para salvar. Tente de novo.");
    void carregar();
  }

  const cor = COR[sinal.nivel];
  const Icone = ICONE[sinal.nivel];
  const grande = sinal.nivel !== "ok";
  const botao = {
    display: "inline-flex", alignItems: "center", minHeight: 44, padding: "0 16px", borderRadius: 12, cursor: "pointer",
    border: `1px solid var(--${cor}-border)`, background: "var(--surface)", color: "var(--foreground)",
    fontFamily: "inherit", fontSize: 14, fontWeight: 700, textDecoration: "none",
  };

  return (
    <section ref={caixa} aria-label="Situação do WhatsApp" style={{ padding: "8px 12px", fontFamily: "'Archivo', sans-serif", color: "var(--foreground)" }}>
      <div style={{ background: `var(--${cor}-surface)`, border: `${grande ? 2 : 1}px solid var(--${cor}${grande ? "" : "-border"})`, borderRadius: grande ? 16 : 12, overflow: "hidden" }}>
        <div style={{ display: "flex", gap: grande ? 14 : 8, alignItems: grande ? "flex-start" : "center", minHeight: 44, padding: grande ? 16 : "0 4px 0 12px" }}>
          <Icone size={grande ? 28 : 18} aria-hidden="true" style={{ flexShrink: 0, color: `var(--${cor}-text)` }} />
          <div role={sinal.nivel === "problema" ? "alert" : "status"} style={{ flex: 1, minWidth: 0 }}>
            <strong style={{ display: "block", fontSize: grande ? 20 : 14, lineHeight: 1.25, color: `var(--${cor}-text)` }}>{sinal.titulo}</strong>
            {sinal.acao && <p style={{ margin: "8px 0 0", fontSize: 16, fontWeight: 700, lineHeight: 1.4 }}>{sinal.acao}</p>}
          </div>
          {sinal.itens.length > 0 && !sempreAberto && (
            <button
              type="button"
              aria-expanded={aberto}
              aria-label={aberto ? "Esconder detalhes do WhatsApp" : "Ver detalhes do WhatsApp"}
              onClick={() => setAberto((a) => !a)}
              style={{ display: "flex", alignItems: "center", justifyContent: "center", width: 44, height: 44, margin: grande ? "-8px -8px 0 0" : 0, flexShrink: 0, border: "none", background: "transparent", color: "var(--foreground)", cursor: "pointer" }}
            >
              <ChevronDown size={20} aria-hidden="true" style={{ transform: aberto ? "rotate(180deg)" : undefined }} />
            </button>
          )}
        </div>

        {podeResolver && (sinal.precisaConectar || sinal.versaoParaAprovar) && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, padding: "0 16px 16px" }}>
            {sinal.precisaConectar && <a href="/admin" style={botao}>Abrir o QR Code</a>}
            {sinal.versaoParaAprovar && (confirmando ? (
              <>
                <button type="button" style={botao} onClick={() => void aprovar(sinal.versaoParaAprovar!)}>Sim, {sinal.versaoParaAprovar} é a versão certa</button>
                <button type="button" style={{ ...botao, background: "transparent" }} onClick={() => setConfirmando(false)}>Cancelar</button>
              </>
            ) : (
              <button type="button" style={botao} onClick={() => setConfirmando(true)}>Já conferi, tirar o aviso</button>
            ))}
            {erro && <p role="alert" style={{ margin: 0, alignSelf: "center", fontSize: 13, color: "var(--danger-text)" }}>{erro}</p>}
          </div>
        )}

        {aberto && sinal.itens.length > 0 && (
          <div style={{ background: "var(--surface)", borderTop: `1px solid var(--${cor}-border)`, padding: "4px 16px 12px" }}>
            <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
              {sinal.itens.map((i) => {
                const IconeItem = ICONE[i.nivel];
                return (
                  <li key={i.nome} style={{ display: "flex", gap: 10, padding: "10px 0", borderBottom: "1px solid var(--border)", fontSize: 14, lineHeight: 1.4 }}>
                    <IconeItem size={18} role="img" aria-label={NOME[i.nivel]} style={{ flexShrink: 0, marginTop: 1, color: `var(--${COR[i.nivel]}-text)` }} />
                    <span style={{ minWidth: 0 }}>
                      <strong style={{ display: "block" }}>{i.nome}</strong>
                      <span style={{ color: "var(--foreground-secondary)" }}>{i.texto}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
            <p style={{ margin: "10px 0 0", fontSize: 12, color: "var(--foreground-secondary)" }}>
              {sinal.conferidoEm ? `Conferido às ${hora(sinal.conferidoEm)}. O sistema confere a cada 5 minutos.` : "Ainda não houve conferência."}
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
