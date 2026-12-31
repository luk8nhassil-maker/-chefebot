// Classificação de Pix em TEXTO (correção integração final, 2026-12-31).
//
// Fonte única p/ servidor do pacote, orquestrador e rota do WhatsApp:
// comprovante em texto e pedido de chave Pix NUNCA caem no legado que
// aprovava sozinho (`pixConfirmado: true`). Quem decide pagamento é
// Mercado Pago ou a atendente confirmando no banco — o pacote só deixa
// `pronto_para_atendente` (aviso agrupado) e, p/ chave, só responde a
// chave quando há contexto de pagamento permitido (pedido Pix pendente
// ou sessão `aguardando_pix`), decidido em `servidor.ts`.

function semAcentos(texto: string): string {
  return texto
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

/**
 * Texto que é (ou diz ser) comprovante Pix colado na conversa.
 * Alinhado ao detector legado da rota (`isPixReceipt`), sem o piso de
 * tamanho: "segue o comprovante" com Pix pendente também é comprovante.
 * Sem contexto de pagamento o servidor NÃO sequestra a conversa — este
 * classificador sozinho não trata nada.
 */
export function ehComprovantePixTexto(texto: string): boolean {
  const t = semAcentos(texto);
  if (!t.trim()) return false;
  if (t.includes("comprovante")) return true;
  if (t.includes("transferencia") && t.includes("pix")) return true;
  if (t.includes("pagamento confirmado")) return true;
  if (t.includes("destino") && t.includes("origem") && t.includes("pix")) return true;
  return (
    t.length > 20 &&
    t.includes("pix") &&
    (texto.includes("R$") || t.includes("valor")) &&
    t.includes("nome")
  );
}

/**
 * Pedido explícito da chave Pix manual. Alinhado a
 * `clientePediuChavePixManual` (src/lib/pix.ts, fluxo legado em
 * `aguardando_pix`) + a forma curta que o pacote já reconhecia
 * ("manda a chave pix"). Só vira resposta com a chave quando o
 * servidor confirma contexto permitido e nenhum gate
 * (bloqueado/atendente/bot pausado) está ativo.
 */
export function ehPedidoChavePixTexto(texto: string): boolean {
  const t = semAcentos(texto).trim();
  if (!t || t.length >= 120) return false;
  const frases = [
    "chave pix", "chave do pix", "quero a chave", "prefiro a chave",
    "manda a chave", "me manda a chave", "pode mandar a chave",
    "envia a chave", "so a chave", "prefiro pix manual", "pix manual",
    "prefiro pagar pela chave", "nao consigo pagar o qr",
    "nao ta funcionando o pix", "da erro no pix", "pix nao funciona",
    "nao consigo copiar", "nao esta copiando",
  ];
  if (frases.some((f) => t.includes(f))) return true;
  // Só "chave ... pix" (nunca "manda uma pizza pix", que é pedido).
  return /\bchave\b[^.?!]*\bpix\b/.test(t) || /\bpix\b[^.?!]*\bchave\b/.test(t);
}
