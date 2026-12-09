/** Limita apenas leituras. Nunca repete escritas nem descarta pedidos já visíveis. */
export async function leituraComPrazo<T>(
  ler: (sinal: AbortSignal) => Promise<T>,
  prazoMs = 8000,
): Promise<T> {
  const controle = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      new Promise<never>((_, rejeitar) => {
        timer = setTimeout(() => {
          controle.abort();
          rejeitar(new Error("Consulta demorou demais"));
        }, prazoMs);
      }),
      ler(controle.signal),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
