// Vocabulário da pizzaria como prompt inicial do Whisper: ajuda o modelo
// leve a acertar justamente as palavras que decidem o fluxo (desistência,
// cancelar, atendente) e os produtos. Sem preço aqui — preço é função
// desligada e não entra no pacote.
//
// Na integração, `produtosExtras` deve vir do catálogo oficial (uma fonte
// só), nunca de lista copiada à mão.

export const PALAVRAS_DECISAO = [
  "desisti",
  "desistir",
  "cancela",
  "cancelar",
  "não quero mais",
  "não precisa mais",
  "atendente",
  "quero falar com a atendente",
  "cadê meu pedido",
  "tá demorando",
  "saiu para entrega",
] as const;

export const PALAVRAS_PIZZARIA = [
  "pizza",
  "calabresa",
  "mussarela",
  "portuguesa",
  "frango com catupiry",
  "quatro queijos",
  "borda recheada",
  "metade",
  "tamanho família",
  "refrigerante",
  "suco",
  "entrega",
  "retirada",
  "endereço",
  "bairro",
  "cardápio",
  "promoção",
] as const;

/**
 * Monta o initial_prompt do faster-whisper. Frase natural funciona melhor
 * que lista solta: o modelo imita o estilo do prompt.
 */
export function montarPromptVocabulario(produtosExtras: string[] = []): string {
  const extras = (Array.isArray(produtosExtras) ? produtosExtras : [])
    .filter((p): p is string => typeof p === "string")
    .map((p) => p.trim())
    .filter(Boolean);
  const produtos = [...PALAVRAS_PIZZARIA, ...extras].join(", ");
  const decisoes = PALAVRAS_DECISAO.join(", ");
  return (
    "Conversa de WhatsApp com uma pizzaria, em português do Brasil. " +
    `O cliente pode falar: ${decisoes}. ` +
    `Produtos e palavras comuns: ${produtos}.`
  );
}
