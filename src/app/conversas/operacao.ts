function digitos(value: unknown) { return String(value ?? "").replace(/\D/g, "") }

export function telefoneBrasil(value: unknown) {
  if (typeof value !== "string" && typeof value !== "number") return "";
  const n = digitos(value);
  if (/^55[1-9]\d{9,10}$/.test(n)) return n;
  if (/^[1-9]\d{9,10}$/.test(n)) return "55" + n;
  return "";
}

export function combinaContato(a: unknown, b: unknown) {
  const normalizado = telefoneBrasil(a);
  return !!normalizado && normalizado === telefoneBrasil(b);
}

export function buscaConversa(nome: string, telefone: string, termo: string) {
  const texto = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("pt-BR").trim();
  const query = texto(termo);
  return !query || texto(nome).includes(query) ||
    (/^[\d +().-]+$/.test(query) && !!digitos(query) && digitos(telefone).includes(digitos(query)));
}

export function idPedidoExato(value: string | null) {
  return value && /^[a-zA-Z0-9_-]{1,100}$/.test(value) ? value : null;
}

export function dadosRascunho(value: unknown, phone: string) {
  if (!value || typeof value !== "object") return null;
  const data = value as Record<string, unknown>;
  if (!data.rascunho || typeof data.rascunho !== "object") return null;
  const rascunho = data.rascunho as Record<string, unknown>;
  if (!combinaContato(rascunho.telefone, phone)) return null;
  const textos = (v: unknown) => Array.isArray(v)
    ? v.filter((s): s is string => typeof s === "string" && !!s.trim()).slice(0, 40)
    : [];
  return { itens: textos(rascunho.itens), pendencias: textos(data.pendencias) };
}

export function textoAudio(autor: string, texto: string) {
  if (autor !== "cliente") return null;
  const transcricao = texto.match(/^\[Áudio transcrito\]\s+([\s\S]+)$/u)?.[1]?.trim();
  if (transcricao) return { transcricao };
  if (texto === "[Áudio recebido — transcrição indisponível]" || texto === "[Áudio recebido — ouvir no WhatsApp]") {
    return { transcricao: null };
  }
  return null;
}
