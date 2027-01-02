"use client";

// Painel do pacote ChefBot na tela de Pedidos/Lite da atendente.
// ATENDIMENTO PRIMEIRO (decisão de Lucas, 2026-12-31): os cards de
// controles da loja (Fechar agora / Feriado / Bloquear número) e de
// Vagas e candidatos NÃO aparecem mais aqui — atrapalhavam o atendimento.
// A lógica e as APIs (/api/pacote/controles-loja, /api/emprego) continuam
// existindo por trás; só a exibição desses cards saiu desta tela.
// Aqui fica só o botão de avisos agrupados da atendente.

import { useCallback, useEffect, useState } from "react";
import { ritmoPainel } from "@/lib/ritmoPainel";
import {
  AvisosAtendente,
  type Aviso,
  type DecisaoAtendente,
  type LinhaCliente,
} from "../../avisos-atendente";

interface EstadoAvisosApi {
  linhas: LinhaCliente[];
  totalBotao: number;
  temUrgente: boolean;
}

export function PainelPacote() {
  const [avisos, setAvisos] = useState<EstadoAvisosApi | null>(null);

  const carregar = useCallback(async () => {
    try {
      const rAvisos = await fetch("/api/pacote/avisos", { cache: "no-store" });
      if (rAvisos.ok) {
        const dados = await rAvisos.json();
        if (Array.isArray(dados?.linhas)) setAvisos(dados);
      }
    } catch {}
  }, []);

  useEffect(() => {
    void carregar();
    const deveConsultar = ritmoPainel.criarFiltro();
    const timer = setInterval(() => { if (deveConsultar()) void carregar(); }, 5_000);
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

  if (!avisos) return null;

  return (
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
  );
}
