"use client";

// Atualização automática da tela de Pedidos (decisão de Lucas, 2026-12-31):
// quando sai versão nova em produção, a tela aberta se atualiza sozinha,
// sem a atendente precisar recarregar (F5).
//
// Como funciona: ao abrir, guarda a versão atual do deploy. De tempos em
// tempos (e ao voltar para a aba) confere de novo. Se mudou, recarrega —
// mas NUNCA no meio do atendimento: se ela estiver digitando num campo ou
// com um modal aberto, espera a próxima conferência.

import { useEffect } from "react";

const INTERVALO_MS = 60_000;

function atendenteOcupada(): boolean {
  const ativo = document.activeElement as HTMLElement | null;
  if (ativo) {
    const tag = ativo.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
    if (ativo.isContentEditable) return true;
  }
  if (document.querySelector('[role="dialog"], dialog[open]')) return true;
  return false;
}

export default function AtualizacaoAutomatica() {
  useEffect(() => {
    let versaoAtual: string | null = null;
    let parado = false;

    const conferir = async () => {
      try {
        const r = await fetch("/api/versao", { cache: "no-store" });
        if (!r.ok || parado) return;
        const dados = await r.json().catch(() => null);
        const versao = typeof dados?.versao === "string" ? dados.versao : "";
        if (!versao) return;
        if (versaoAtual === null) {
          versaoAtual = versao;
          return;
        }
        if (versao !== versaoAtual && !atendenteOcupada()) {
          window.location.reload();
        }
      } catch {}
    };

    void conferir();
    const timer = setInterval(() => void conferir(), INTERVALO_MS);
    const aoVoltar = () => {
      if (document.visibilityState === "visible") void conferir();
    };
    document.addEventListener("visibilitychange", aoVoltar);
    window.addEventListener("focus", aoVoltar);
    return () => {
      parado = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", aoVoltar);
      window.removeEventListener("focus", aoVoltar);
    };
  }, []);

  return null;
}
