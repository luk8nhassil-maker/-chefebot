// Baixa áudio, foto ou PDF que o cliente mandou, pela Evolution.
// A Evolution precisa da mensagem INTEIRA ({ key, message }). Mandar só o
// miolo (`data.message`) faz ela recusar, e era assim que o áudio e o
// comprovante chegavam ao robô sem conteúdo.

export type ConfigEvolution = { baseUrl: string; apiKey: string; instanceName: string };
export type MidiaBaixada = { base64: string; mimetype: string };

const PRAZO_MS = 12_000;
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

/** Aceita o evento inteiro ou o `data` dele; `null` quando falta a identificação. */
export function mensagemParaBaixar(dados: unknown): { key: Record<string, unknown>; message?: unknown } | null {
  const externo = obj(dados);
  const data = externo.key ? externo : obj(externo.data);
  const key = obj(data.key);
  if (typeof key.id !== "string" || !key.id) return null;
  return data.message ? { key, message: data.message } : { key };
}

/** `aoFalhar` recebe só o tipo da falha: nada do cliente nem da chave. */
export async function baixarMidiaWhatsapp(
  config: ConfigEvolution | null,
  dados: unknown,
  aoFalhar: (motivo: string) => Promise<void> | void = () => {},
): Promise<MidiaBaixada | null> {
  const message = mensagemParaBaixar(dados);
  let motivo = !config ? "sem_configuracao" : "sem_identificacao";
  if (config && message) {
    try {
      const resposta = await fetch(`${config.baseUrl}/chat/getBase64FromMediaMessage/${config.instanceName}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: config.apiKey },
        body: JSON.stringify({ message }),
        signal: AbortSignal.timeout(PRAZO_MS),
      });
      if (resposta.ok) {
        const corpo = obj(await resposta.json());
        if (typeof corpo.base64 === "string" && corpo.base64) {
          return {
            base64: corpo.base64,
            mimetype: typeof corpo.mimetype === "string" && corpo.mimetype ? corpo.mimetype : "application/octet-stream",
          };
        }
        motivo = "arquivo_vazio";
      } else motivo = `http_${resposta.status}`;
    } catch (err) {
      motivo = err instanceof Error ? err.name : "erro_desconhecido";
    }
  }
  await aoFalhar(motivo);
  return null;
}
