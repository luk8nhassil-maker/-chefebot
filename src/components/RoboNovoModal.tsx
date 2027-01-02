"use client";
import { useEffect, useRef, useState } from "react";
import { ritmoPainel } from "@/lib/ritmoPainel";

export const ROBO_NOVO_SEGUNDOS = 15;
const CHAVE_VISTO = "robo-novo-modal-visto";

type Fase = "carregando" | "modal" | "check" | "ativo" | "oculto";

async function lerRoboNovo(): Promise<boolean | null> {
  try {
    const r = await fetch("/api/bot-status", { cache: "no-store", credentials: "same-origin" });
    if (!r.ok) return null;
    const d: unknown = await r.json();
    return d && typeof d === "object" && "roboNovo" in d && typeof d.roboNovo === "boolean"
      ? d.roboNovo : null;
  } catch { return null; }
}

async function salvarRoboNovo(ativo: boolean): Promise<boolean> {
  try {
    const r = await fetch("/api/bot-status", {
      method: "POST", credentials: "same-origin", cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ roboNovo: ativo, source: "modal_robo_novo" }),
    });
    if (!r.ok) return false;
    const d: unknown = await r.json();
    return Boolean(d && typeof d === "object" && "ok" in d && d.ok === true);
  } catch { return false; }
}

/** Modal premium do robô novo na tela Lite da atendente (visual aprovado
 * por Lucas em 2026-12-31): sem botão no início, cronômetro de 15s reais,
 * modal vira check verde minimalista sem contorno + confete de baixo pra
 * cima caindo até o fim da tela, depois brilho dourado suave circulando
 * toda a tela. Sem selo e sem botões novos: pausar é no botão Ativar/
 * Pausar do card WhatsApp (desliga só o robô novo, volta o antigo). */
export default function RoboNovoModal({ segundos = ROBO_NOVO_SEGUNDOS }: { segundos?: number }) {
  const [fase, setFase] = useState<Fase>("carregando");
  const [restam, setRestam] = useState(segundos);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const ativou = useRef(false);

  useEffect(() => {
    let vivo = true;
    void lerRoboNovo().then((ativo) => {
      if (!vivo) return;
      if (ativo === true) setFase("ativo");
      else if (ativo === false && window.localStorage.getItem(CHAVE_VISTO) !== "1") setFase("modal");
      else setFase("oculto");
    });
    return () => { vivo = false; };
  }, []);

  // Sincroniza com o botão Ativar/Pausar do card WhatsApp.
  useEffect(() => {
    if (fase !== "ativo" && fase !== "oculto") return;
    const deveConsultar = ritmoPainel.criarFiltro();
    const t = setInterval(() => {
      if (!deveConsultar()) return;
      void lerRoboNovo().then((ativo) => {
        if (ativo === true) setFase("ativo");
        else if (ativo === false) setFase("oculto");
      });
    }, 5000);
    return () => clearInterval(t);
  }, [fase]);

  useEffect(() => {
    if (fase !== "modal") return;
    const t = setInterval(() => setRestam((r) => Math.max(0, r - 1)), 1000);
    return () => clearInterval(t);
  }, [fase]);

  useEffect(() => {
    if (fase !== "modal" || restam !== 0 || ativou.current) return;
    ativou.current = true;
    window.localStorage.setItem(CHAVE_VISTO, "1");
    void salvarRoboNovo(true);
    setFase("check");
  }, [fase, restam]);

  useEffect(() => {
    if (fase !== "check") return;
    const sair = setTimeout(() => setFase("ativo"), 2200);
    const cv = canvasRef.current;
    if (!cv) return () => clearTimeout(sair);
    cv.width = window.innerWidth;
    cv.height = window.innerHeight;
    const ctx = cv.getContext("2d");
    if (!ctx) return () => clearTimeout(sair);
    const cores = ["#ef4444", "#3b82f6", "#22c55e", "#f59e0b", "#a855f7", "#ffffff"];
    const partes = Array.from({ length: 170 }, (_, i) => {
      const esquerda = i % 2 === 0;
      return {
        x: esquerda ? 0 : cv.width, y: cv.height,
        vx: (esquerda ? 1 : -1) * (cv.width * 0.002 + Math.random() * cv.width * 0.005),
        vy: -(cv.height * 0.018 + Math.random() * cv.height * 0.014),
        s: 4 + Math.random() * 6, c: cores[i % cores.length],
        r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.2,
      };
    });
    let raf = 0;
    const tick = () => {
      ctx.clearRect(0, 0, cv.width, cv.height);
      let vivas = 0;
      for (const p of partes) {
        if (p.y > cv.height + 20) continue;
        vivas++;
        p.x += p.vx; p.y += p.vy; p.vy += cv.height * 0.00045; p.vx *= 0.99; p.r += p.vr;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r);
        ctx.fillStyle = p.c; ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2);
        ctx.restore();
      }
      if (vivas > 0) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); clearTimeout(sair); };
  }, [fase]);

  if (fase === "carregando" || fase === "oculto") return null;

  const pct = Math.max(0, Math.min(100, (restam / segundos) * 100));

  return (
    <>
      <style>{`
        @keyframes roboFundo{0%,100%{background-position:0% 50%}50%{background-position:100% 50%}}
        @keyframes roboFlutua{0%,100%{transform:translateY(0)}50%{transform:translateY(-9px)}}
        @keyframes roboBrilho{0%,100%{box-shadow:inset 0 0 0 2px rgba(245,158,11,.38),inset 0 0 34px rgba(245,158,11,.42),inset 0 0 110px rgba(245,158,11,.30)}50%{box-shadow:inset 0 0 0 2px rgba(245,158,11,.20),inset 0 0 22px rgba(245,158,11,.26),inset 0 0 76px rgba(245,158,11,.18)}}
        @keyframes roboCheck{from{opacity:0;transform:translate(-50%,-50%) scale(.6)}to{opacity:1;transform:translate(-50%,-50%) scale(1)}}
        .robo-icone{animation:roboFlutua 3s ease-in-out infinite}
      `}</style>

      {fase === "ativo" && (
        <div role="status" aria-label="Robô novo em teste" style={{ position: "fixed", inset: 0, zIndex: 55,
          pointerEvents: "none", animation: "roboBrilho 4s ease-in-out infinite" }} />
      )}

      {fase === "check" && (
        <>
          <canvas ref={canvasRef} style={{ position: "fixed", inset: 0, width: "100%", height: "100%",
            zIndex: 72, pointerEvents: "none" }} />
          <div role="status" aria-label="Confirmado" style={{ position: "fixed", left: "50%", top: "50%", zIndex: 71,
            width: 112, height: 112, borderRadius: "50%", background: "#22c55e", border: "none",
            display: "grid", placeItems: "center", color: "#fff", fontSize: 60, fontWeight: 800,
            boxShadow: "0 16px 40px rgba(22,163,74,.35)", animation: "roboCheck .55s ease both" }}>✓</div>
        </>
      )}

      {fase === "modal" && (
        <div role="dialog" aria-modal="true" aria-label="Novidade pra você"
          style={{ position: "fixed", inset: 0, zIndex: 70, display: "grid", placeItems: "center",
            padding: 16, background: "rgba(17,24,39,.28)" }}>
          <div className="robo-modal-caixa" style={{ width: "min(560px,94vw)", maxHeight: "94vh", overflowY: "auto", borderRadius: 28,
            background: "#ffffff", color: "#374151", textAlign: "center",
            fontFamily: "Inter,system-ui,sans-serif",
            boxShadow: "0 30px 80px rgba(0,0,0,.28)" }}>
            <div aria-hidden style={{ height: "min(240px,34vh)", display: "flex", alignItems: "center",
              justifyContent: "center", gap: 26,
              background: "linear-gradient(120deg,#dcfce7,#bbf7d0,#f0fdf4,#86efac)",
              backgroundSize: "300% 300%", animation: "roboFundo 8s ease infinite" }}>
              {[
                <svg key="w" width="48" height="48" viewBox="0 0 24 24" fill="#22c55e"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5.1-1.3A10 10 0 1 0 12 2Zm5.2 14.2c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .2-3.4-.7-2.9-1.2-4.7-4.1-4.9-4.3-.1-.2-1.1-1.5-1.1-2.9s.7-2 1-2.3c.2-.3.5-.3.7-.3h.5c.2 0 .4 0 .6.5l.9 2.1c.1.2.1.4 0 .6l-.4.6-.4.5c-.1.1-.3.3-.1.6.2.3.8 1.4 1.8 2.2 1.2 1.1 2.3 1.5 2.6 1.6.3.1.5.1.7-.1l1-1.2c.2-.3.4-.2.7-.1l2.1 1c.3.2.5.3.6.4 0 .1 0 .7-.2 1.3Z"/></svg>,
                <svg key="s" width="48" height="48" viewBox="0 0 24 24" fill="none"><path d="M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5l-8-3Z" fill="#22c55e"/><path d="m8.5 12 2.4 2.4L15.7 9.6" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/></svg>,
                <svg key="b" width="48" height="48" viewBox="0 0 24 24" fill="#f59e0b"><path d="M13 2 4.5 13.5H11L9.5 22 19 10h-6.5L13 2Z"/></svg>,
              ].map((icone, i) => (
                <div key={i} className="robo-icone" style={{ animationDelay: `${i * 0.4}s`,
                  width: 88, height: 88, borderRadius: 26, display: "grid", placeItems: "center",
                  background: "#ffffff",
                  border: "1px solid rgba(255,255,255,.85)",
                  boxShadow: "0 18px 40px rgba(22,163,74,.22)" }}>{icone}</div>
              ))}
            </div>
            <div style={{ padding: "26px 34px 30px" }}>
              <h2 style={{ margin: 0, fontSize: "clamp(26px,4.5vw,38px)", lineHeight: 1.1,
                letterSpacing: -1.2, fontWeight: 900, color: "#374151" }}>
                Novidade pra você 🚀<br />
                Seu <span style={{ color: "#16a34a" }}>novo robô</span> no <span style={{ color: "#16a34a" }}>WhatsApp</span>
              </h2>
              <p style={{ margin: "16px auto 0", maxWidth: 460, fontSize: 16, lineHeight: 1.6, color: "#6b7280" }}>
                Muito mais inteligente e <b style={{ color: "#374151", fontWeight: 600 }}>você continua no comando</b>.{" "}
                <b style={{ color: "#374151", fontWeight: 600 }}>Você responde o cliente</b> e{" "}
                <b style={{ color: "#374151", fontWeight: 600 }}>ele para</b> de mandar mensagem.
              </p>
              <p style={{ margin: "12px auto 0", fontSize: 13.5, color: "#9ca3af" }}>
                Não gostou? É só pausar. É um teste pra atender mais rápido e leve.
              </p>
              <div aria-label={`O robô começa em ${restam} segundos`} style={{ marginTop: 20 }}>
                <div style={{ fontSize: 13, color: "#9ca3af" }}>O robô começa em</div>
                <div style={{ fontSize: 52, fontWeight: 900, color: "#16a34a", lineHeight: 1.05 }}>{restam}</div>
                <div style={{ height: 6, maxWidth: 400, margin: "12px auto 0", borderRadius: 999,
                  overflow: "hidden", background: "#e5e7eb" }}>
                  <div style={{ height: "100%", width: `${pct}%`, borderRadius: 999,
                    transition: "width 1s linear",
                    background: "linear-gradient(90deg,#16a34a,#86efac,#16a34a)" }} />
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
