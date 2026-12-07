import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

// Deliberately opt-in; suite verifies localhost and a dedicated throwaway token.
export default defineConfig({
  test: {
    include: ["src/lib/pedidosConcorrencia.redis.integration.test.ts", "src/lib/salaoEdicaoOficial.redis.integration.test.ts"],
    environment: "node",
    maxWorkers: 1,
  },
  resolve: { alias: {
    "@": fileURLToPath(new URL("./src", import.meta.url)),
    "server-only": fileURLToPath(new URL("./node_modules/server-only/empty.js", import.meta.url)),
  } },
});
