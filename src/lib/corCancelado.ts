/**
 * Regra visual da loja: "cancelado" como INFORMAÇÃO (contagem, selo, aba, situação)
 * usa sempre este vermelho suave. Contagem zero fica na cor normal.
 * Botão que cancela e mensagem de erro não entram aqui: seguem com `--danger`.
 */
export const COR_CANCELADO = {
  texto: 'var(--danger-text)',
  fundo: 'var(--danger-surface)',
  borda: 'var(--danger-border)',
} as const
