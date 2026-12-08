import type { ReactNode } from "react";
import PedidosSalaoNav from "@/components/PedidosSalaoNav";
import SalaoCozinhaAutomatica from "@/components/SalaoCozinhaAutomatica";
import { cozinhaAutomaticaSalaoAtiva } from "@/lib/salaoCozinhaAutomatica";
import { edicaoOficialSalaoHabilitada } from "@/lib/salaoAmbiente";
import PixManualReloadGuard from "./PixManualReloadGuard";
import { MapaEntregasProvider } from "./MapaEntregasAtendimento";

export default function PedidosLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <PixManualReloadGuard />
      <MapaEntregasProvider enabled={process.env.CHEFE_MAPA_ATENDIMENTO === "1"}>{children}</MapaEntregasProvider>
      <PedidosSalaoNav />
      <SalaoCozinhaAutomatica enabled={cozinhaAutomaticaSalaoAtiva(process.env.VERCEL_ENV, edicaoOficialSalaoHabilitada())} />
    </>
  );
}
