"use client";

// Cards da loja (Fechar agora / Feriado / Bloquear número) e Vagas e
// candidatos. Decisão de Lucas (2026-12-31): ficam na tela "Loja e vagas"
// do menu lateral, NÃO na tela de Pedidos da atendente.

import { useCallback, useEffect, useState } from "react";
import { ControlesLojaFechada } from "../../loja-fechada";
import type { ControlesLoja } from "../../loja-fechada";
import { PainelVagasCandidatos } from "../../emprego/componentes";
import type { Candidatura, Vaga } from "../../emprego/modelo";

export function PainelLoja() {
  const [controles, setControles] = useState<ControlesLoja | null>(null);
  const [vagas, setVagas] = useState<Vaga[]>([]);
  const [candidaturas, setCandidaturas] = useState<Candidatura[]>([]);

  const carregar = useCallback(async () => {
    try {
      const [rControles, rEmprego] = await Promise.all([
        fetch("/api/pacote/controles-loja", { cache: "no-store" }),
        fetch("/api/emprego", { cache: "no-store" }),
      ]);
      if (rControles.ok) {
        const dados = await rControles.json();
        if (dados?.controles && typeof dados.controles === "object") setControles(dados.controles);
      }
      if (rEmprego.ok) {
        const dados = await rEmprego.json();
        setVagas(Array.isArray(dados.vagas) ? dados.vagas : []);
        setCandidaturas(Array.isArray(dados.candidaturas) ? dados.candidaturas : []);
      }
    } catch {}
  }, []);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  const putEmprego = async (body: unknown) => {
    const r = await fetch("/api/emprego", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!r.ok) throw new Error("emprego");
    const dados = await r.json();
    if (dados.vagas) setVagas(dados.vagas);
    if (dados.candidaturas) setCandidaturas(dados.candidaturas);
  };

  return (
    <div style={{ display: "grid", gap: 16, margin: "16px 0" }}>
      {controles && (
        <ControlesLojaFechada
          valor={controles}
          onChange={(novo) => {
            setControles(novo);
            void fetch("/api/pacote/controles-loja", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ controles: novo }),
            }).catch(() => {});
          }}
        />
      )}
      <PainelVagasCandidatos
        vagas={vagas}
        candidaturas={candidaturas}
        onCriarVaga={(entrada) => putEmprego({ acao: "criar-vaga", entrada })}
        onFecharVaga={(vaga) => putEmprego({ acao: "fechar-vaga", vagaId: vaga.id })}
        onReabrirVaga={(vaga) => putEmprego({ acao: "reabrir-vaga", vagaId: vaga.id })}
        onMarcarContatado={(candidatura) =>
          putEmprego({ acao: "marcar-contatado", candidaturaId: candidatura.id })
        }
      />
    </div>
  );
}
