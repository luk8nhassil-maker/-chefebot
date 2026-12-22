// Segredo de assinatura de sessões (equipe e cliente) e da cifra do token do
// Mercado Pago. Antes, cada módulo caía silenciosamente num segredo FIXO
// escrito no código quando AUTH_SECRET faltava — em produção isso permitiria
// a qualquer pessoa forjar um login de admin. Agora:
// - AUTH_SECRET configurado: usado (comportamento idêntico ao anterior);
// - produção sem AUTH_SECRET: falha fechada (erro), nunca o segredo fixo;
// - dev/teste sem AUTH_SECRET: mantém o segredo de desenvolvimento.
const SEGREDO_DESENVOLVIMENTO = "chefebot-dev-secret-troque-em-producao";

export function obterAuthSecret(env: NodeJS.ProcessEnv = process.env): string {
  const configurado = env.AUTH_SECRET?.trim();
  if (configurado) return env.AUTH_SECRET as string;
  if (env.NODE_ENV === "production" || env.VERCEL_ENV === "production") {
    throw new Error("AUTH_SECRET obrigatório em produção (sessões não podem usar segredo padrão)");
  }
  return SEGREDO_DESENVOLVIMENTO;
}
