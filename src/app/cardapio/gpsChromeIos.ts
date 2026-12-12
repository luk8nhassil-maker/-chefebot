export function chromeNoIOS(ua: string, maxTouchPoints = 0) {
  return /\bCriOS\//i.test(ua) && (/\b(iPhone|iPad|iPod)\b/i.test(ua) ||
    /\bMacintosh\b/i.test(ua) && maxTouchPoints > 1);
}

export type RetomadaGps = {
  em: number;
  repeticoes: number;
  aviso: "fechado" | "bloqueado" | "repetir";
};

export function lerRetomadaGps(valor: unknown, agora = Date.now()): RetomadaGps | null {
  if (!valor || typeof valor !== "object") return null;
  const v = valor as Partial<RetomadaGps>;
  const { em, repeticoes, aviso } = v;
  if (typeof em !== "number" || !Number.isSafeInteger(em) || em <= 0 || em > agora || agora - em >= 30 * 60_000 ||
      typeof repeticoes !== "number" || !Number.isInteger(repeticoes) || repeticoes < 0 || repeticoes > 3 ||
      (aviso !== "fechado" && aviso !== "bloqueado" && aviso !== "repetir")) return null;
  return { em, repeticoes, aviso };
}
