"use client";

// Cardápio (pacote ChefBot, áreas 9/10): Trabalhe conosco (botão +
// formulário) e escolha de agendamento no checkout. O servidor
// revalida tudo (vaga, candidatura, horário) — aqui é só a tela.

import { useEffect, useState } from "react";
import {
  BotaoTrabalheConosco,
  FormularioTrabalheConosco,
} from "../../emprego/componentes";
import type { Vaga } from "../../emprego/modelo";
import { FluxoReceber } from "../../agendamento/AgendamentoPicker";
import type { ConfigAgendamento } from "../../agendamento";

export function TrabalheConoscoCardapio() {
  const [vagas, setVagas] = useState<Vaga[]>([]);
  useEffect(() => {
    fetch("/api/emprego", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((dados) => setVagas(dados?.vagas ?? []))
      .catch(() => {});
  }, []);
  return (
    <div style={{ display: "grid", gap: 16, margin: "24px 0" }}>
      <BotaoTrabalheConosco />
      <div id="trabalhe-conosco" style={{ scrollMarginTop: 90 }}>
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
