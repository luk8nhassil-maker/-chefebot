import type { EventoLocalizacaoCheckout } from "@/lib/localizacaoCheckoutMetricas";
import type { PinoConfirmadoCheckout } from "./pinoCheckout";

type EnderecoDaMedicao = { bairro: string; rua: string };

export function medirConfirmacaoEndereco(
  pino: PinoConfirmadoCheckout | null,
  sugestao: EnderecoDaMedicao | null,
  endereco: EnderecoDaMedicao,
): { alterouSugestao: boolean; evento: EventoLocalizacaoCheckout } {
  const alterouSugestao = !!sugestao && (sugestao.bairro !== endereco.bairro ||
    (sugestao.rua !== "" && sugestao.rua !== endereco.rua.trim()));
  if (!pino || pino.origem === "mapa") return { alterouSugestao, evento: "manual_confirmado" };
  return {
    alterouSugestao,
    evento: sugestao && !alterouSugestao ? "sugestao_confirmada" : "local_confirmado",
  };
}
