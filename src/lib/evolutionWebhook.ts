import type { EvolutionConfig } from "./evolutionApi";

// Configuração idempotente do webhook da instância — nunca destrutiva
// (não afeta sessão/credenciais, só a config de callback). Reaproveitado
// tanto pelo reset explícito quanto pela geração rotineira de QR, para que
// uma instância cujo webhook ficou divergente (URL antiga, eventos
// faltando) se autocorrija sem precisar de reset manual.
// Só os eventos que o sistema realmente usa: mensagem recebida (boas-vindas
// e atendimento), aviso de entrega (MESSAGES_UPDATE, usado pelo monitor de
// entrega em entregaWhatsapp.ts), mudança de conexão e QR Code. SEND_MESSAGE
// e CALL chegavam e eram ignorados — fora da lista para economizar
// processamento e tráfego na Evolution (Railway).
const EVENTOS_WEBHOOK = ["MESSAGES_UPSERT", "MESSAGES_UPDATE", "CONNECTION_UPDATE", "QRCODE_UPDATED"];

export type ResultadoGarantirWebhook = { ok: boolean; status?: number };

export async function garantirWebhookEvolution(config: EvolutionConfig): Promise<ResultadoGarantirWebhook> {
  const res = await fetch(`${config.baseUrl}/webhook/set/${config.instanceName}`, {
    method: "POST",
    headers: { apikey: config.apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({
      webhook: {
        enabled: true,
        url: config.webhookUrl,
        webhookByEvents: false,
        webhookBase64: false,
        events: EVENTOS_WEBHOOK,
      },
    }),
    cache: "no-store",
  });
  return { ok: res.ok, status: res.status };
}
