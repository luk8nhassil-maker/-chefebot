"use client";

// Painel do pacote ChefBot (área 12): avisos agrupados da atendente,
// controles da loja (fechar agora/feriado/bloqueio) e vagas/candidatos.
// Busca/grava nas APIs /api/pacote/* e /api/emprego (autenticadas).

import { useCallback, useEffect, useState } from "react";
import {
  AvisosAtendente,
  type Aviso,
  type DecisaoAtendente,
  type LinhaCliente,
} from "../../avisos-atendente";
import { ControlesLojaFechada } from "../../loja-fechada";
import type { ControlesLoja } from "../../loja-fechada";
import { PainelVagasCandidatos } from "../../emprego/componentes";
import type { Candidatura, Vaga } from "../../emprego/modelo";

interface EstadoAvisosApi {
  linhas: LinhaCliente[];
  totalBotao: number;
  temUrgente: boolean;
}

export function PainelPacote() {
  const [avisos, setAvisos] = useState<EstadoAvisosApi | null>(null);
  const [controles, setControles] = useState<ControlesLoja | null>(null);
  const [vagas, setVagas] = useState<Vaga[]>([]);
  const [candidaturas, setCandidaturas] = useState<Candidatura[]>([]);

  const carregar = useCallback(async () => {
    try {
      const [rAvisos, rControles, rEmprego] = await Promise.all([
        fetch("/api/pacote/avisos", { cache: "no-store" }),
        fetch("/api/pacote/controles-loja", { cache: "no-store" }),
        fetch("/api/emprego", { cache: "no-store" }),
      ]);
      if (rAvisos.ok) {
        const dados = await rAvisos.json();
        if (Array.isArray(dados?.linhas)) setAvisos(dados);
      }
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
    const timer = setInterval(() => void carregar(), 30_000);
    return () => clearInterval(timer);
  }, [carregar]);

  const postAvisos = async (body: unknown) => {
    const r = await fetch("/api/pacote/avisos", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);
    if (r?.ok) setAvisos(await r.json());
    else void carregar();
  };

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
      {avisos && (
        <AvisosAtendente
          linhas={avisos.linhas}
          totalBotao={avisos.totalBotao}
          temUrgenteBotao={avisos.temUrgente}
          onDecisao={(aviso: Aviso, decisao: DecisaoAtendente) =>
            void postAvisos({ acao: "decisao", aviso, decisao })
          }
          onEstornoDevolvido={(aviso: Aviso) =>
            void postAvisos({ acao: "estorno-devolvido", avisoId: aviso.id })
          }
        />
      )}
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
