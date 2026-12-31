// Config mínima p/ rodar só esta área sem node_modules na base
// (o vitest.config.mts da raiz importa "vitest/config", ausente na base).
// Uso: cd base && <bin>/vitest run --config src/lib/chefbot-pacote/mensagens-link/vitest.config.mjs
export default {
  test: { include: ["src/lib/chefbot-pacote/mensagens-link/**/*.test.ts"] },
};
