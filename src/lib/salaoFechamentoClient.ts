import { gerarClientRequestId, sanitizeClientRequestId } from "@/survival/clientRequestId";

const PREFIXO = "chefebot:salao:fechamento:v1:";

export function lerIdentificadorFechamentoSalao(comandaId: string): string | null {
  try {
    return sanitizeClientRequestId(sessionStorage.getItem(PREFIXO + comandaId));
  } catch {
    // Armazenamento desativado: a retomada autenticada pelo servidor ainda funciona.
    return null;
  }
}

/** Guarda somente um identificador opaco por comanda; nunca a forma/valor ou nome. */
export function identificarFechamentoSalao(comandaId: string, contingencia?: string): string {
  const chave = PREFIXO + comandaId;
  const anterior = lerIdentificadorFechamentoSalao(comandaId);
  const id = anterior ?? contingencia ?? gerarClientRequestId();
  try {
    sessionStorage.setItem(chave, id);
  } catch {
    // O navegador pode bloquear armazenamento, sem impedir o envio autorizado.
  }
  return id;
}

export function limparIdentificadorFechamentoSalao(comandaId: string): void {
  try {
    sessionStorage.removeItem(PREFIXO + comandaId);
  } catch {
    // O recibo do servidor continua sendo a única fonte de verdade.
  }
}

export function listarFechamentosSalaoDaSessao(): string[] {
  try {
    return Array.from({ length: sessionStorage.length }, (_, i) => sessionStorage.key(i))
      .filter((chave): chave is string => Boolean(chave?.startsWith(PREFIXO)))
      .filter((chave) => Boolean(sanitizeClientRequestId(sessionStorage.getItem(chave))))
      .map((chave) => chave.slice(PREFIXO.length));
  } catch {
    return [];
  }
}
