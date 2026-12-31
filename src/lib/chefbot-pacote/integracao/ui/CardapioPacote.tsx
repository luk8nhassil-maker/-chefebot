"use client";

// Cardápio (pacote ChefBot, áreas 9/10): Trabalhe conosco (botão +
// formulário) e escolha de agendamento no checkout. O servidor
// revalida tudo (vaga, candidatura, horário) — aqui é só a tela.

import { useEffect, useState } from "react";
import { FormularioTrabalheConosco } from "../../emprego/componentes";
import type { Vaga } from "../../emprego/modelo";
import { FluxoReceber } from "../../agendamento/AgendamentoPicker";
import type { ConfigAgendamento } from "../../agendamento";

export function TrabalheConoscoCardapio() {
  const [vagas, setVagas] = useState<Vaga[]>([]);
  const [aberto, setAberto] = useState(false);
  useEffect(() => {
    fetch("/api/emprego", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((dados) => setVagas(dados?.vagas ?? []))
      .catch(() => {});
    // Link do WhatsApp (cardapio#trabalhe-conosco) abre o formulário direto.
    if (window.location.hash === "#trabalhe-conosco") setAberto(true);
  }, []);
  return (
    <>
      {/* Só o botão, entre o nome da loja e o botão escuro/claro
          (decisão de Lucas, 2026-12-31). Compacto e responsivo. */}
      <button
        type="button"
        onClick={() => setAberto(true)}
        style={{
          flexShrink: 1,
          minWidth: 0,
          whiteSpace: "nowrap",
          minHeight: 40,
          padding: "8px clamp(8px, 2.5vw, 14px)",
          borderRadius: 12,
          border: "2px solid #ffb020",
          background: "transparent",
          color: "#ffb020",
          fontSize: "clamp(11px, 3.2vw, 14px)",
          fontWeight: 800,
          cursor: "pointer",
          fontFamily: "system-ui, -apple-system, sans-serif",
        }}
      >
        Trabalhe conosco
      </button>
      {aberto && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Trabalhe conosco"
          onClick={() => setAberto(false)}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 300,
            background: "rgba(0,0,0,0.65)",
            overflowY: "auto",
            padding: "16px 12px",
            boxSizing: "border-box",
          }}
        >
          <div
            id="trabalhe-conosco"
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: 560, margin: "0 auto" }}
          >
            <button
              type="button"
              onClick={() => setAberto(false)}
              aria-label="Fechar"
              style={{
                display: "block",
                marginLeft: "auto",
                marginBottom: 8,
                width: 40,
                height: 40,
                borderRadius: 12,
                border: "1px solid #4a3823",
                background: "#241a10",
                color: "#fff7ea",
                fontSize: 18,
                cursor: "pointer",
              }}
            >
              ✕
            </button>
            <FormularioTrabalheConosco
              vagas={vagas}
              onEnviar={async (entrada) => {
                const r = await fetch("/api/emprego", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify(entrada),
                });
                if (!r.ok) throw new Error("candidatura");
              }}
            />
          </div>
        </div>
      )}
    </>
  );
}

/**
 * Agendamento no checkout: "pra agora" (padrão, não muda nada) ou
 * agendar dia/hora dentro do horário da loja. Horário exibido é o
 * padrão 18h–23h; o servidor valida com a config real + feriados e
 * recusa fora do expediente com mensagem simples.
 */
export function AgendamentoCheckout({
  onEscolher,
}: {
  onEscolher: (agendadoParaISO: string | null) => void;
}) {
  const [aberto, setAberto] = useState(false);
  const config: ConfigAgendamento = {
    horarioDaLoja: () => ({ inicioMin: 18 * 60, fimMin: 23 * 60 }),
  };
  if (!aberto) {
    return (
      <button
        type="button"
        onClick={() => setAberto(true)}
        style={{
          width: "100%",
          minHeight: 52,
          borderRadius: 14,
          border: "2px solid #3b4a5f",
          background: "#111c30",
          color: "#f8fafc",
          fontSize: 16,
          fontWeight: 800,
          cursor: "pointer",
          margin: "12px 0",
        }}
      >
        Agendar pra outro horário
      </button>
    );
  }
  return (
    <div style={{ margin: "12px 0" }}>
      <FluxoReceber
        config={config}
        onPronto={(resumo) => onEscolher(resumo.agendadoParaISO)}
      />
    </div>
  );
}
