import { redis } from "./redis";
import { emPreviewVercel } from "./previewSafety";
import { extrairValorPixCopiaEColaCentavos, validarCrcPixPayload } from "./pixCopiaECola";

// Bloqueio manual do plano (chave mestre do Dev).
//
// Estado SEPARADO da assinatura InfinitePay: chave própria no Redis, sem
// tocar no estado/faturas existentes. O Lucas gera a cobrança Pix no
// Nubank (CPF), cola o link/código no painel Dev, bloqueia; quando o
// dinheiro cair, desbloqueia no mesmo painel.
//
// Em Preview o Redis real é bloqueado por segurança (previewSafety), então
// usamos memória do processo só para o Lucas testar o fluxo sem tocar em
// nenhum dado real. Em produção é sempre Redis.

export const BLOQUEIO_MANUAL_KEY = "assinatura:chefebot:v1:bloqueio-manual";

export type BloqueioManualAssinatura = {
  blocked: boolean;
  valorCentavos: number | null;
  pixLinkOuCodigo: string | null;
  updatedAt: string | null;
  updatedBy: string | null;
};

const ESTADO_LIVRE: BloqueioManualAssinatura = {
  blocked: false,
  valorCentavos: null,
  pixLinkOuCodigo: null,
  updatedAt: null,
  updatedBy: null,
};

const VALOR_MAXIMO_CENTAVOS = 10_000_000; // R$ 100.000,00 — teto de sanidade

type GlobalComBloqueioPreview = typeof globalThis & {
  __chefebotBloqueioManualPreview?: BloqueioManualAssinatura;
};

function lerPreview(): BloqueioManualAssinatura {
  const g = globalThis as GlobalComBloqueioPreview;
  return g.__chefebotBloqueioManualPreview ?? ESTADO_LIVRE;
}

function salvarPreview(estado: BloqueioManualAssinatura): void {
  const g = globalThis as GlobalComBloqueioPreview;
  g.__chefebotBloqueioManualPreview = estado;
}

function normalizarEstado(bruto: unknown): BloqueioManualAssinatura {
  if (!bruto || typeof bruto !== "object") return ESTADO_LIVRE;
  const e = bruto as Partial<BloqueioManualAssinatura>;
  const valor =
    typeof e.valorCentavos === "number" && Number.isInteger(e.valorCentavos) && e.valorCentavos > 0
      ? e.valorCentavos
      : null;
  const pix =
    typeof e.pixLinkOuCodigo === "string" && e.pixLinkOuCodigo.trim()
      ? e.pixLinkOuCodigo.trim()
      : null;
  return {
    // Só bloqueia com valor e Pix válidos guardados; estado incompleto
    // nunca trava a operação.
    blocked: e.blocked === true && valor !== null && pix !== null,
    valorCentavos: valor,
    pixLinkOuCodigo: pix,
    updatedAt: typeof e.updatedAt === "string" ? e.updatedAt : null,
    updatedBy: typeof e.updatedBy === "string" ? e.updatedBy : null,
  };
}

/** Leitura fail-open: erro de Redis retorna "livre", nunca derruba a operação. */
export async function lerBloqueioManualAssinatura(): Promise<BloqueioManualAssinatura> {
  if (emPreviewVercel()) return lerPreview();
  try {
    const bruto = await redis.get<BloqueioManualAssinatura>(BLOQUEIO_MANUAL_KEY);
    return normalizarEstado(bruto);
  } catch {
    return ESTADO_LIVRE;
  }
}

export function ehLinkHttps(valor: string): boolean {
  try {
    const url = new URL(valor);
    return url.protocol === "https:";
  } catch {
    return false;
  }
}

/** Pix copia-e-cola plausível (BR Code): começa com 000201 e cita o Pix do BCB. */
export function ehCodigoPixCopiaECola(valor: string): boolean {
  // O nome do recebedor dentro do BR Code pode conter espaços; quebras de
  // linha de copiar/colar, não.
  const v = valor.trim();
  return (
    v.length >= 50 &&
    v.length <= 1024 &&
    !/[\r\n]/.test(v) &&
    v.startsWith("000201") &&
    v.toLowerCase().includes("br.gov.bcb.pix")
  );
}

export type ValidacaoBloqueioManual =
  | { ok: true; valorCentavos: number; pixLinkOuCodigo: string }
  | { ok: false; error: string; valorCodigoCentavos?: number };

export function validarBloqueioManual(input: {
  valorCentavos?: unknown;
  pixLinkOuCodigo?: unknown;
}): ValidacaoBloqueioManual {
  const pix = typeof input.pixLinkOuCodigo === "string" ? input.pixLinkOuCodigo.trim() : "";
  if (!pix || (!ehLinkHttps(pix) && !ehCodigoPixCopiaECola(pix))) {
    return { ok: false, error: "pix_invalido" };
  }

  // Código copia-e-cola: o valor já vem dentro do código (tag EMV 54).
  // CRC inválido = código incompleto/adulterado, não aceita. Se o código
  // tiver valor, ele manda: divergência com o valor enviado é rejeitada,
  // e valor não enviado é preenchido pelo do código. Link https não tem
  // como ler valor, então o valor digitado continua obrigatório.
  let valorCodigo: number | null = null;
  if (ehCodigoPixCopiaECola(pix)) {
    if (!validarCrcPixPayload(pix)) {
      return { ok: false, error: "pix_crc_invalido" };
    }
    valorCodigo = extrairValorPixCopiaEColaCentavos(pix);
  }

  const valor = input.valorCentavos;
  const valorValido =
    typeof valor === "number" &&
    Number.isInteger(valor) &&
    valor > 0 &&
    valor <= VALOR_MAXIMO_CENTAVOS;
  if (!valorValido) {
    if (valorCodigo !== null && valorCodigo <= VALOR_MAXIMO_CENTAVOS) {
      return { ok: true, valorCentavos: valorCodigo, pixLinkOuCodigo: pix };
    }
    return { ok: false, error: "valor_invalido" };
  }
  if (valorCodigo !== null && valorCodigo !== valor) {
    return { ok: false, error: "valor_divergente_codigo_pix", valorCodigoCentavos: valorCodigo };
  }
  return { ok: true, valorCentavos: valor, pixLinkOuCodigo: pix };
}

async function salvarEstado(estado: BloqueioManualAssinatura): Promise<BloqueioManualAssinatura> {
  if (emPreviewVercel()) {
    salvarPreview(estado);
    return estado;
  }
  await redis.set(BLOQUEIO_MANUAL_KEY, estado);
  return estado;
}

export async function bloquearManualmenteAssinatura(params: {
  valorCentavos: number;
  pixLinkOuCodigo: string;
  updatedBy: string;
}): Promise<BloqueioManualAssinatura> {
  return salvarEstado({
    blocked: true,
    valorCentavos: params.valorCentavos,
    pixLinkOuCodigo: params.pixLinkOuCodigo,
    updatedAt: new Date().toISOString(),
    updatedBy: params.updatedBy,
  });
}

export async function desbloquearManualmenteAssinatura(params: {
  updatedBy: string;
}): Promise<BloqueioManualAssinatura> {
  const anterior = await lerBloqueioManualAssinatura();
  return salvarEstado({
    blocked: false,
    // Mantém valor/Pix anteriores para facilitar bloquear de novo no mês
    // seguinte; a tela de pagamento só aparece com blocked=true.
    valorCentavos: anterior.valorCentavos,
    pixLinkOuCodigo: anterior.pixLinkOuCodigo,
    updatedAt: new Date().toISOString(),
    updatedBy: params.updatedBy,
  });
}
