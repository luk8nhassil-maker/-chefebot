import { CAMPOS_VAZIOS, CamposComprovante, semAcentosMinusculo } from "./tipos";

// Leitura local/grátis: extrai campos do TEXTO do próprio arquivo
// (texto do PDF / OCR local). NUNCA da legenda: legenda é texto livre do
// cliente e não pode virar "campo lido do comprovante" (auditoria
// 2026-12-31, sonda A/A2/K) — legenda só classifica e vai no aviso.
// A extração do texto do PDF em si é uma interface injetada na integração
// (biblioteca local, sem custo por uso) — aqui só o parse puro do texto.

export interface ExtratorTextoPdf {
  /** Devolve texto + nº de páginas, ou null se não deu para extrair. */
  extrair(bytes: Uint8Array): Promise<{ texto: string; paginas: number } | null>;
}

/** OCR local/grátis opcional para foto/print (interface; pode não existir). */
export interface LeitorLocalFoto {
  ler(bytes: Uint8Array): Promise<string | null>;
}

function parseValor(texto: string): number | null {
  // Prioriza "R$ 52,00" / "valor: 52.00"; senão primeiro valor em reais.
  const rotulado =
    texto.match(/(?:valor|total|quantia)[^\d]{0,20}R?\$?\s*([\d.]+,\d{2}|\d+\.\d{2})/i) ??
    texto.match(/R\$\s*([\d.]+,\d{2}|\d+\.\d{2})/);
  if (!rotulado) return null;
  const bruto = rotulado[1];
  const numero = bruto.includes(",")
    ? Number(bruto.replace(/\./g, "").replace(",", "."))
    : Number(bruto);
  return Number.isFinite(numero) && numero > 0 ? numero : null;
}

/** Data real de calendário? (31/02 não existe — auditoria sonda G.) */
export function dataValida(ano: number, mes: number, dia: number): boolean {
  if (mes < 1 || mes > 12 || dia < 1 || dia > 31) return false;
  const d = new Date(Date.UTC(ano, mes - 1, dia));
  return (
    d.getUTCFullYear() === ano && d.getUTCMonth() === mes - 1 && d.getUTCDate() === dia
  );
}

export function horaValida(hora: string): boolean {
  const m = hora.match(/^(\d{2}):(\d{2})$/);
  return !!m && Number(m[1]) <= 23 && Number(m[2]) <= 59;
}

function parseDataHora(texto: string): { data: string | null; hora: string | null } {
  const m = texto.match(/(\d{2})\/(\d{2})\/(\d{4})(?:[^\d]{0,12}(\d{2}):(\d{2}))?/);
  if (!m) return { data: null, hora: null };
  // Data/hora inválida = não lida (nunca "bate"): força IA/atendente.
  if (!dataValida(Number(m[3]), Number(m[2]), Number(m[1])))
    return { data: null, hora: null };
  const hora = m[4] ? `${m[4]}:${m[5]}` : null;
  return {
    data: `${m[3]}-${m[2]}-${m[1]}`,
    hora: hora && horaValida(hora) ? hora : null,
  };
}

function parseE2E(texto: string): string | null {
  const m = texto.toUpperCase().match(/\bE[A-Z0-9]{19,79}\b/);
  if (!m) return null;
  const digitos = (m[0].match(/\d/g) ?? []).length;
  return digitos >= 8 ? m[0] : null;
}

function parseCodigo(texto: string): string | null {
  const m = texto.match(
    /(?:c[oó]digo(?:\s+de)?\s+(?:autentica[cç][aã]o|transa[cç][aã]o)|autentica[cç][aã]o|id\s+da\s+transa[cç][aã]o|identificador)\s*[:\-]?\s*([A-Za-z0-9][A-Za-z0-9.\-]{9,79})/i,
  );
  if (!m) return null;
  const limpo = m[1].replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  return limpo.length >= 10 && (limpo.match(/\d/g) ?? []).length >= 4 ? limpo : null;
}

function parseChave(texto: string): string | null {
  const rotulada = texto.match(
    /chave(?:\s+pix)?\s*[:\-]?\s*(\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}|\d{3}\.\d{3}\.\d{3}-\d{2}|[^\s,;]+@[^\s,;]+|[0-9a-f]{8}-[0-9a-f-]{27,}|\+?[\d()\-]{10,20})/i,
  );
  if (rotulada) return rotulada[1].trim();
  const email = texto.match(/[\w.+-]+@[\w-]+\.[\w.]+/);
  if (email) return email[0];
  const cnpj = texto.match(/\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}/);
  if (cnpj) return cnpj[0];
  const cpf = texto.match(/\d{3}\.\d{3}\.\d{3}-\d{2}/);
  return cpf ? cpf[0] : null;
}

function parseRecebedor(texto: string): string | null {
  const m = texto.match(
    /(?:recebedor|destinat[aá]rio|benefici[aá]rio|favorecido|para)\s*[:\-]\s*([^\n\r]{2,80})/i,
  );
  return m ? m[1].trim() : null;
}

function parseStatus(texto: string): CamposComprovante["status"] {
  const t = semAcentosMinusculo(texto);
  if (/\bagendad[oa]\b|agendamento/.test(t)) return "agendado";
  if (/cancelad[oa]|estornad[oa]|devolvid[oa]|recusad[oa]|negad[oa]|falhou|sem sucesso/.test(t))
    return "cancelado";
  // Negação vence a palavra positiva (sonda H): "pagamento nao concluido"
  // e "transferencia nao realizada" NÃO são concluído.
  if (
    /\bnao\b[^.\n]{0,40}\b(concluid[oa]|realizad[oa]|efetivad[oa]|confirmad[oa]|enviad[oa])\b/.test(t) ||
    /\b(concluid[oa]|realizad[oa])\b[^.\n]{0,20}\bnao\b/.test(t)
  )
    return "pendente";
  if (/pendente|em analise|processando|aguardando/.test(t)) return "pendente";
  if (/concluid[oa]|realizad[oa]|efetivad[oa]|enviado com sucesso|pagamento confirmado|transferencia realizada/.test(t))
    return "concluido";
  return "desconhecido";
}

export function extrairCamposDoTexto(texto: string | null | undefined): CamposComprovante {
  if (!texto || !texto.trim()) return { ...CAMPOS_VAZIOS };
  const { data, hora } = parseDataHora(texto);
  return {
    valor: parseValor(texto),
    chavePix: parseChave(texto),
    recebedor: parseRecebedor(texto),
    dataPagamento: data,
    horaPagamento: hora,
    e2eId: parseE2E(texto),
    codigoAutenticacao: parseCodigo(texto),
    status: parseStatus(texto),
  };
}

/** Mescla leituras: campo já achado na grátis não é sobrescrito pela paga. */
export function mesclarCampos(
  base: CamposComprovante,
  extra: Partial<CamposComprovante>,
): CamposComprovante {
  return {
    valor: base.valor ?? extra.valor ?? null,
    chavePix: base.chavePix ?? extra.chavePix ?? null,
    recebedor: base.recebedor ?? extra.recebedor ?? null,
    dataPagamento: base.dataPagamento ?? extra.dataPagamento ?? null,
    horaPagamento: base.horaPagamento ?? extra.horaPagamento ?? null,
    e2eId: base.e2eId ?? extra.e2eId ?? null,
    codigoAutenticacao: base.codigoAutenticacao ?? extra.codigoAutenticacao ?? null,
    status: base.status !== "desconhecido" ? base.status : extra.status ?? "desconhecido",
  };
}

/**
 * Campos suficientes para NÃO precisar de IA paga: valor + (chave ou
 * recebedor) + status conhecido + data E hora válidas + identificador
 * (E2E ou código). Sem identificador a leitura está incompleta: tenta a
 * IA uma vez (depois o cache segura) — "bate" sem código não existe
 * (sonda I). Sem hora idem (reauditoria A): hora ausente não é meio-dia;
 * tenta completar na IA uma vez e, se continuar sem hora, atendente.
 */
export function camposSuficientes(campos: CamposComprovante): boolean {
  return (
    campos.valor !== null &&
    (campos.chavePix !== null || campos.recebedor !== null) &&
    campos.status !== "desconhecido" &&
    campos.dataPagamento !== null &&
    campos.horaPagamento !== null &&
    horaValida(campos.horaPagamento) &&
    (campos.e2eId !== null || campos.codigoAutenticacao !== null)
  );
}

/** Normaliza E2E/código p/ conferir e gravar: só letras/números, maiúsculas. */
export function normalizarCodigo(codigo: string): string {
  return codigo.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
}

export function camposFaltantes(campos: CamposComprovante): string[] {
  const faltam: string[] = [];
  if (campos.valor === null) faltam.push("valor");
  if (campos.chavePix === null && campos.recebedor === null) faltam.push("chave_ou_recebedor");
  if (campos.status === "desconhecido") faltam.push("status");
  if (campos.dataPagamento === null) faltam.push("data");
  if (campos.horaPagamento === null || !horaValida(campos.horaPagamento))
    faltam.push("hora");
  if (campos.e2eId === null && campos.codigoAutenticacao === null)
    faltam.push("identificador");
  return faltam;
}
