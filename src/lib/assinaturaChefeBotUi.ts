export const ROTAS_OPERACIONAIS_ASSINATURA = [
  "/pedidos",
  "/conversas",
  "/cardapio",
  "/admin",
  "/financeiro",
  "/contador",
  "/configuracoes",
  "/relatorios",
  "/integracoes",
  "/setup",
  "/dev",
] as const;

const ROLES_OPERACIONAIS_ASSINATURA = [
  "admin",
  "atendente",
  "dev",
  "contador",
  "financeiro",
] as const;

export function ehRotaOperacionalAssinatura(pathname: string) {
  if (pathname === "/dev/pesquisa-preferencia" || pathname.startsWith("/dev/pesquisa-preferencia/")) return false;
  // A página da chave mestre nunca pode ser coberta pelo próprio bloqueio:
  // é lá que o Dev desbloqueia depois que o pagamento cai.
  if (pathname === "/dev/assinatura-bloqueio" || pathname.startsWith("/dev/assinatura-bloqueio/")) return false;
  if (pathname === "/login" || pathname.startsWith("/entregador")) return false;
  return ROTAS_OPERACIONAIS_ASSINATURA.some(
    (rota) => pathname === rota || pathname.startsWith(`${rota}/`),
  );
}

export function temSessaoOperacionalAssinatura(cookieString: string) {
  const cookie = cookieString
    .split(";")
    .map((item) => item.trim())
    .find((item) => item.startsWith("auth-user="));
  if (!cookie) return false;

  try {
    const valor = decodeURIComponent(cookie.slice("auth-user=".length));
    const user = JSON.parse(valor) as { role?: string };
    return ROLES_OPERACIONAIS_ASSINATURA.includes(
      user.role as (typeof ROLES_OPERACIONAIS_ASSINATURA)[number],
    );
  } catch {
    return false;
  }
}

export function estadoCtaAssinatura(params: {
  planoSelecionado: boolean;
  regular: boolean;
  canManage: boolean;
  loading: boolean;
}) {
  const disabled = !params.canManage || params.loading || !params.planoSelecionado;
  const label = !params.planoSelecionado
    ? "Escolha um plano"
    : params.regular
      ? "Continuar"
      : "Continuar para o pagamento";
  return { disabled, label };
}

export function planoIndisponivelPorPendencia(params: {
  blocked: boolean;
  daysLate: number;
  isCurrent: boolean;
}) {
  return (params.blocked || params.daysLate > 0) && !params.isCurrent;
}

export type TipoPixBloqueioManual = "link" | "codigo" | null;

/** Decide como a tela de bloqueio manual apresenta o Pix guardado. */
export function tipoPixBloqueioManual(pixLinkOuCodigo: string | null | undefined): TipoPixBloqueioManual {
  const valor = typeof pixLinkOuCodigo === "string" ? pixLinkOuCodigo.trim() : "";
  if (!valor) return null;
  if (valor.startsWith("https://")) return "link";
  return "codigo";
}
