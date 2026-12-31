// Área 4/12 — Foto/PDF/comprovante. Módulo puro e isolado (sem rota, sem
// serviço pago, sem dependência nova). Integração é da área 12/coordenador.
//
// Regra central (Lucas, 2026-12-30): comprovante NUNCA aprova sozinho.
// Quem confirma pagamento é o Mercado Pago (manda) ou o atendente
// conferindo no banco (Pix manual). A leitura do comprovante só ajuda.

export type TipoEntrada =
  | "comprovante_provavel" // foto/print que parece comprovante Pix
  | "pdf_pix" // PDF que parece comprovante Pix
  | "foto_comum" // foto qualquer: legenda lida, aviso, sem IA paga
  | "arquivo_qualquer" // não abrir/baixar; só o nome vai no aviso
  | "visualizacao_unica"; // não abrir/guardar; só avisar

export interface EntradaMidia {
  /** "image" | "document" | outro tipo do webhook (áudio/vídeo não são daqui) */
  tipoMidia: string;
  mimetype?: string | null;
  nomeArquivo?: string | null;
  legenda?: string | null;
  visualizacaoUnica?: boolean;
  tamanhoBytes?: number | null;
  larguraPx?: number | null;
  alturaPx?: number | null;
  paginasPdf?: number | null;
}

export interface ContextoConversa {
  /** Existe pedido deste cliente com Pix ainda pendente? */
  pixPendente: boolean;
  /** Atendente humano assumiu a conversa: robô fica quieto. */
  atendenteAssumiu: boolean;
  /** Loja fechada agora. */
  lojaFechada: boolean;
  /** Pedido já passou do pagamento (cozinha/entrega): sem link, sem IA. */
  pedidoJaConfirmado?: boolean;
}

export interface Classificacao {
  tipo: TipoEntrada;
  motivos: string[];
  /** Legenda lida e devolvida para o aviso/histórico (nunca ignorada). */
  legendaLida: string | null;
  /** Nome seguro p/ aviso (arquivo qualquer / PDF). */
  nomeNoAviso: string | null;
  /** Pode baixar/abrir o arquivo? Arquivo qualquer e visualização única: não. */
  podeAbrir: boolean;
  /** Pode gastar IA paga nesta entrada? (ainda depende do fluxo seguro) */
  candidataIaPaga: boolean;
  /** Resposta curta "recebido", sem link. Null = ficar quieto. */
  mensagemRecebido: string | null;
  /** Aviso agrupado para o atendente/painel. */
  avisoAtendente: string | null;
}

/** Campos lidos de um comprovante (leitura grátis ou IA paga). */
export interface CamposComprovante {
  valor: number | null;
  chavePix: string | null;
  recebedor: string | null;
  dataPagamento: string | null; // AAAA-MM-DD
  horaPagamento: string | null; // HH:mm
  e2eId: string | null;
  codigoAutenticacao: string | null;
  status: "concluido" | "agendado" | "pendente" | "cancelado" | "desconhecido";
}

export const CAMPOS_VAZIOS: CamposComprovante = {
  valor: null,
  chavePix: null,
  recebedor: null,
  dataPagamento: null,
  horaPagamento: null,
  e2eId: null,
  codigoAutenticacao: null,
  status: "desconhecido",
};

/** O que o pedido espera receber. */
export interface PedidoPixEsperado {
  pedidoId: string;
  clienteId: string;
  valorEsperado: number;
  chavePixEsperada: string;
  recebedorEsperado: string;
  /** ISO do momento em que o pedido/Pix foi gerado. */
  criadoEmIso: string;
}

export interface LimitesComprovante {
  maxBytesFoto: number;
  maxBytesPdf: number;
  maxPaginasPdf: number;
  maxLadoPx: number;
  /** Tentativas de comprovante por pedido antes de cair no atendente. */
  maxTentativas: number;
  /** Alerta se uma leitura paga passar deste custo (USD). */
  alertaCustoUsdPorLeitura: number;
  /** Alerta se o dia passar deste custo (USD). */
  alertaCustoUsdDia: number;
  /** Preço p/ medir custo — configurar com a tabela real do provedor. */
  precoUsdPorMilTokensEntrada: number;
  precoUsdPorMilTokensSaida: number;
}

export const LIMITES_PADRAO: LimitesComprovante = {
  maxBytesFoto: 5 * 1024 * 1024,
  maxBytesPdf: 10 * 1024 * 1024,
  maxPaginasPdf: 3,
  maxLadoPx: 4096,
  maxTentativas: 3,
  alertaCustoUsdPorLeitura: 0.02,
  alertaCustoUsdDia: 1,
  // Placeholders de medição: a integração injeta os preços reais vigentes.
  precoUsdPorMilTokensEntrada: 0.001,
  precoUsdPorMilTokensSaida: 0.005,
};

export function higienizarNomeArquivo(nome: string | null | undefined): string | null {
  if (!nome) return null;
  const limpo = nome.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 80);
  return limpo.length > 0 ? limpo : null;
}

export function semAcentosMinusculo(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}
