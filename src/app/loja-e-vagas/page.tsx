"use client";

// Tela "Loja e vagas" (menu lateral): fechar agora, feriado, bloquear
// número e vagas/candidatos. Fora da tela de Pedidos, que fica só
// atendimento (decisão de Lucas, 2026-12-31).

import PanelShell from "@/components/PanelShell";
import AtualizacaoAutomatica from "@/components/AtualizacaoAutomatica";
import { PainelLoja } from "@/lib/chefbot-pacote/integracao/ui/PainelLoja";

export default function LojaEVagasPage() {
  return (
    <PanelShell showSalaoNav>
      <AtualizacaoAutomatica />
      <main style={{ padding: "20px 16px", maxWidth: 980, margin: "0 auto" }}>
        <h1 style={{ fontSize: 20, fontWeight: 900, letterSpacing: "-0.4px", margin: "0 0 4px" }}>
          Loja e vagas
        </h1>
        <PainelLoja />
      </main>
    </PanelShell>
  );
}
