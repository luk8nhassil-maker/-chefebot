import {
  Classificacao,
  ContextoConversa,
  EntradaMidia,
  higienizarNomeArquivo,
  semAcentosMinusculo,
} from "./tipos";

// Classificação da entrada ANTES de baixar/abrir qualquer coisa.
// Foto comum, arquivo qualquer e visualização única nunca gastam IA paga.
// Atendente assumiu = robô quieto (sem resposta), mas o aviso agrupado fica.

// Sinal FORTE na legenda: diz que JÁ pagou / que aquilo é o comprovante.
// "pix"/"pagamento" soltos NÃO bastam ("vou pagar no pix depois" é foto
// comum, não pode pagar IA — auditoria 2026-12-31, sonda C).
const SINAL_FORTE_LEGENDA =
  /\b(comprovante|paguei|transferi|recibo|e2e|ta pago|esta pago|ja paguei)\b|\b(pix|pagamento|transferencia)\s+(feito|pago|enviado|realizad[oa]|concluid[oa]|confirmad[oa]|efetivad[oa])\b|\bsegue\s+(o\s+|a\s+)?(pix|comprovante|pagamento|recibo)\b/;

// Nome de arquivo pode ser mais frouxo ("pix.pdf", "pagamento.pdf").
const PALAVRAS_NOME = [
  "comprovante", "pix", "paguei", "pagamento", "transferencia",
  "transferi", "recibo", "e2e",
];

const MIMETYPES_FOTO = new Set(["image/jpeg", "image/png", "image/webp"]);

function temSinalLegenda(texto: string | null | undefined): boolean {
  if (!texto) return false;
  return SINAL_FORTE_LEGENDA.test(semAcentosMinusculo(texto));
}

function temSinalNome(texto: string | null | undefined): boolean {
  if (!texto) return false;
  const t = semAcentosMinusculo(texto);
  return PALAVRAS_NOME.some((p) => new RegExp(`\\b${p}\\b`).test(t));
}

// tipoMidia MANDA (auditoria sonda B): figurinha do WhatsApp é webp e
// vídeo/documento podem vir com mimetype de foto — nenhum deles é foto.
// Mimetype só decide quando o tipo vem vazio/desconhecido.
const TIPOS_FOTO = new Set(["image", "imagemessage"]);
const TIPOS_DOCUMENTO = new Set(["document", "documentmessage"]);

function tipoNormalizado(entrada: EntradaMidia): string {
  return (entrada.tipoMidia ?? "").trim().toLowerCase();
}

function ehPdf(entrada: EntradaMidia): boolean {
  const tipo = tipoNormalizado(entrada);
  const parecePdf =
    entrada.mimetype === "application/pdf" ||
    (entrada.nomeArquivo ?? "").toLowerCase().endsWith(".pdf");
  if (!parecePdf) return false;
  return tipo === "" || TIPOS_DOCUMENTO.has(tipo);
}

function ehFoto(entrada: EntradaMidia): boolean {
  const tipo = tipoNormalizado(entrada);
  if (TIPOS_FOTO.has(tipo)) return true;
  if (tipo !== "") return false; // sticker/vídeo/áudio/documento: nunca foto
  return entrada.mimetype ? MIMETYPES_FOTO.has(entrada.mimetype) : false;
}

export function classificarEntrada(
  entrada: EntradaMidia,
  contexto: ContextoConversa,
): Classificacao {
  const legendaLida = entrada.legenda?.trim() ? entrada.legenda.trim() : null;
  const nomeNoAviso = higienizarNomeArquivo(entrada.nomeArquivo);
  const quieto = contexto.atendenteAssumiu;
  const base = { legendaLida, nomeNoAviso };

  // 1) Visualização única vence tudo: não abre, não guarda, só avisa.
  if (entrada.visualizacaoUnica) {
    return {
      ...base,
      tipo: "visualizacao_unica",
      motivos: ["visualizacao_unica"],
      podeAbrir: false,
      candidataIaPaga: false,
      mensagemRecebido: quieto ? null : "Recebido! 👀",
      avisoAtendente: "Foto de visualização única recebida — robô não abriu nem guardou.",
    };
  }

  const sinalLegenda = temSinalLegenda(legendaLida);
  const sinalNome = temSinalNome(nomeNoAviso);
  const sinal = sinalLegenda || sinalNome;

  // 2) PDF: só é PDF Pix com sinal (legenda/nome) ou Pix pendente esperando.
  //    PDF sem sinal e sem Pix pendente = arquivo qualquer (não abrir).
  if (ehPdf(entrada)) {
    if (sinal || contexto.pixPendente) {
      return {
        ...base,
        tipo: "pdf_pix",
        motivos: [
          ...(sinalLegenda ? ["legenda_comprovante"] : []),
          ...(sinalNome ? ["nome_comprovante"] : []),
          ...(contexto.pixPendente ? ["pix_pendente"] : []),
        ],
        podeAbrir: true,
        candidataIaPaga: contexto.pixPendente && !quieto && !contexto.pedidoJaConfirmado,
        mensagemRecebido: quieto
          ? null
          : contexto.pixPendente
            ? "Comprovante recebido! 🔍 Verificando o pagamento..."
            : "Recebido! Nossa equipe vai conferir. ✅",
        avisoAtendente: contexto.pixPendente
          ? null
          : "PDF de comprovante sem Pix pendente — conferir manualmente.",
      };
    }
    return arquivoQualquer(base, quieto, "pdf_sem_sinal_pix");
  }

  // 3) Foto/print.
  if (ehFoto(entrada)) {
    // Comprovante provável: legenda diz que é, ou há Pix pendente esperando
    // e a legenda não indica outra coisa. Legenda comum sem Pix pendente
    // (ou pedido já confirmado) = foto comum, sem IA paga.
    const provavel =
      sinalLegenda ||
      (contexto.pixPendente && !contexto.pedidoJaConfirmado && !legendaLida);
    if (provavel && !contexto.pedidoJaConfirmado) {
      return {
        ...base,
        tipo: "comprovante_provavel",
        motivos: [
          ...(sinalLegenda ? ["legenda_comprovante"] : []),
          ...(contexto.pixPendente ? ["pix_pendente"] : []),
        ],
        podeAbrir: true,
        candidataIaPaga: contexto.pixPendente && !quieto,
        mensagemRecebido: quieto
          ? null
          : contexto.pixPendente
            ? "Comprovante recebido! 🔍 Verificando o pagamento..."
            : "Recebido! Nossa equipe vai conferir. ✅",
        avisoAtendente: contexto.pixPendente
          ? null
          : "Foto de comprovante sem Pix pendente — conferir manualmente.",
      };
    }
    return {
      ...base,
      tipo: "foto_comum",
      motivos: [
        ...(legendaLida ? ["legenda_lida"] : ["sem_sinal_comprovante"]),
        ...(contexto.pedidoJaConfirmado ? ["pedido_ja_confirmado"] : []),
        ...(contexto.lojaFechada ? ["loja_fechada"] : []),
      ],
      podeAbrir: false,
      candidataIaPaga: false,
      mensagemRecebido: quieto ? null : "Recebido! 📷",
      avisoAtendente: legendaLida
        ? `Foto recebida: "${legendaLida.slice(0, 120)}"`
        : "Foto recebida.",
    };
  }

  // 4) Qualquer outro arquivo: não abrir/baixar, nome no aviso, sem gasto.
  return arquivoQualquer(base, quieto, "arquivo_nao_foto_nao_pdf");
}

function arquivoQualquer(
  base: { legendaLida: string | null; nomeNoAviso: string | null },
  quieto: boolean,
  motivo: string,
): Classificacao {
  return {
    ...base,
    tipo: "arquivo_qualquer",
    motivos: [motivo],
    podeAbrir: false,
    candidataIaPaga: false,
    mensagemRecebido: quieto ? null : "Recebido! 📎",
    avisoAtendente: base.nomeNoAviso
      ? `Arquivo recebido (não aberto): ${base.nomeNoAviso}`
      : "Arquivo recebido (não aberto).",
  };
}
