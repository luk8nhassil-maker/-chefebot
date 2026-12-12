const chave = "cf_gps_retomar_chrome_ios";
const validadeMs = 5 * 60_000;

export function chromeNoIOS(ua: string, maxTouchPoints = 0) {
  return /\bCriOS\//i.test(ua) && (/\b(iPhone|iPad|iPod)\b/i.test(ua) ||
    /\bMacintosh\b/i.test(ua) && maxTouchPoints > 1);
}

// Reabre o passo apenas quando a sacola atual já está salva na mesma aba.
// Não guarda localização, permissões, nem modifica o rascunho.
export function prepararRecargaGps(storage: Storage, cart: unknown[], agora = Date.now(), repeticoes = 0) {
  try {
    const rascunho = JSON.parse(storage.getItem("cf_draft") ?? "{}");
    if (cart.length === 0 || rascunho.delType !== "delivery" || rascunho.screen !== "sc-delivery" ||
        JSON.stringify(rascunho.cart) !== JSON.stringify(cart)) return false;
    const marcador=JSON.stringify({agora,repeticoes:Math.min(3,Math.max(0,repeticoes))});
    storage.setItem(chave,marcador);
    return storage.getItem(chave)===marcador;
  } catch { return false; }
}

export function consumirRecargaGps(storage: Storage, agora = Date.now()) {
  try {
    const valor = storage.getItem(chave);
    if (valor === null) return null;
    storage.removeItem(chave);
    const {agora:inicio,repeticoes}=JSON.parse(valor);
    if(!Number.isSafeInteger(inicio)||inicio<=0||inicio>agora||agora-inicio>=validadeMs||!Number.isInteger(repeticoes)||repeticoes<0||repeticoes>3)return null;
    return repeticoes;
  } catch { return null; }
}
