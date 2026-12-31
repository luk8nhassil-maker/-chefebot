// Não repetir o mesmo áudio: chave por id da mensagem E hash do conteúdo,
// escopadas por conversa, com cache do resultado por 24h (mesmo prazo do
// dedupe atual).
//
// Contrato (auditoria 2026-12-31, item 4) — ordem obrigatória na integração:
// 1. Antes de baixar: buscar no cache pela chave de ID (pega reentrega do
//    webhook; reentrega NÃO conta insistência — ver decisao.ts).
// 2. Baixar, calcular o hash dos BYTES decodificados (representação única:
//    hashAudioBase64(base64) === hashConteudoAudio(bytes), com ou sem
//    quebra de linha no base64) e buscar pela chave de HASH (pega reenvio
//    do mesmo arquivo com id novo; reenvio conta insistência).
// 3. Ao transcrever, guardar o resultado nas DUAS chaves
//    (guardarNasChaves com chavesCacheAudio).
// Chaves são por conversa: o mesmo arquivo de outro cliente não reusa o
// texto nem fica sem resposta.

/** Teto de bytes para hashear (áudio de 120s cabe folgado; acima é abuso). */
export const MAX_BYTES_HASH_AUDIO = 8 * 1024 * 1024;

/**
 * Hash rápido do conteúdo (FNV-1a 32-bit duplo com sementes distintas,
 * 16 hex). Substitui o FNV-64 com BigInt byte a byte, que bloqueava o
 * processo (~246ms em 2MB). Valores mudaram em relação à versão anterior —
 * sem impacto: nada foi integrado/persistido ainda.
 * String é hasheada como texto puro — para áudio em base64 use
 * hashAudioBase64, senão o mesmo áudio gera hashes diferentes.
 */
export function hashConteudoAudio(dados: string | Uint8Array): string {
  const bytes = typeof dados === "string" ? new TextEncoder().encode(dados) : dados;
  if (bytes.length > MAX_BYTES_HASH_AUDIO) {
    throw new RangeError(`audio_grande_demais_para_hash:${bytes.length}`);
  }
  let h1 = 0x811c9dc5;
  let h2 = 0x1000193 ^ 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) {
    const byte = bytes[i];
    h1 = Math.imul(h1 ^ byte, 0x01000193);
    h2 = Math.imul(h2 ^ (byte + i), 0x01000193);
  }
  const hex = (h: number) => (h >>> 0).toString(16).padStart(8, "0");
  return hex(h1) + hex(h2);
}

/** Decodifica base64 (aceita quebra de linha/espaço e prefixo data:) p/ bytes. */
export function bytesDeBase64(base64: string): Uint8Array {
  // Prefixo data: com parâmetros (data:audio/ogg;codecs=opus;base64,...)
  // também é aceito — o regex antigo exigia ;base64 logo após o mime.
  const limpo = base64
    .replace(/^data:[^,]*;base64,/i, "")
    .replace(/\s+/g, "");
  // Teto ANTES de decodificar: string gigante não vira bytes gigantes
  // na memória só para o hash recusar depois (menor da reauditoria 2).
  if (limpo.length > Math.ceil(MAX_BYTES_HASH_AUDIO / 3) * 4 + 4) {
    throw new RangeError(`audio_grande_demais_para_hash:${limpo.length}`);
  }
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(limpo) || limpo.length % 4 === 1) {
    throw new Error("base64_invalido");
  }
  const binario = atob(limpo);
  const bytes = new Uint8Array(binario.length);
  for (let i = 0; i < binario.length; i++) bytes[i] = binario.charCodeAt(i);
  return bytes;
}

/**
 * Hash do áudio a partir do base64 — MESMO valor que hashConteudoAudio dos
 * bytes decodificados, independente de quebra de linha no base64.
 * É a representação única do contrato.
 */
export function hashAudioBase64(base64: string): string {
  return hashConteudoAudio(bytesDeBase64(base64));
}

/**
 * Chave única de dedupe (compatibilidade): prefere hash, cai para id.
 * Para o fluxo completo use chavesCacheAudio (busca dupla id + hash).
 */
export function chaveAudio(
  messageId?: string | null,
  hashConteudo?: string | null,
): string | null {
  if (hashConteudo) return `audio:hash:${hashConteudo}`;
  if (messageId) return `audio:id:${messageId}`;
  return null;
}

/**
 * As duas chaves do áudio NESTA conversa (id e/ou hash, as que existirem).
 * Buscar por qualquer uma; guardar em todas.
 */
export function chavesCacheAudio(
  conversaId: string,
  messageId?: string | null,
  hashConteudo?: string | null,
): string[] {
  const chaves: string[] = [];
  if (messageId) chaves.push(`audio:${conversaId}:id:${messageId}`);
  if (hashConteudo) chaves.push(`audio:${conversaId}:hash:${hashConteudo}`);
  return chaves;
}

export interface ResultadoCacheado {
  texto: string;
  confianca: number;
  modelo: string;
  guardadoEmMs: number;
}

const TTL_PADRAO_MS = 24 * 60 * 60 * 1000;
export const MAX_ENTRADAS_CACHE_PADRAO = 1000;

/**
 * Cache em memória do resultado (integração pode trocar por Redis).
 * Com teto de entradas e limpeza de vencidos ao guardar — não cresce
 * sem limite nem segura milhares de entradas expiradas.
 */
export class CacheTranscricao {
  private mapa = new Map<string, ResultadoCacheado>();

  private readonly ttlMs: number;
  private readonly maxEntradas: number;

  constructor(
    ttlMs: number = TTL_PADRAO_MS,
    maxEntradas: number = MAX_ENTRADAS_CACHE_PADRAO,
  ) {
    // Config inválida (NaN/Infinity/<=0) volta ao padrão: ttl NaN nunca
    // expirava e maxEntradas NaN era cache sem teto.
    this.ttlMs =
      typeof ttlMs === "number" && Number.isFinite(ttlMs) && ttlMs > 0
        ? ttlMs
        : TTL_PADRAO_MS;
    this.maxEntradas =
      typeof maxEntradas === "number" &&
      Number.isFinite(maxEntradas) &&
      maxEntradas >= 1
        ? Math.floor(maxEntradas)
        : MAX_ENTRADAS_CACHE_PADRAO;
  }

  guardar(chave: string, resultado: Omit<ResultadoCacheado, "guardadoEmMs">, agoraMs: number): void {
    this.limparExpirados(agoraMs);
    this.mapa.delete(chave); // re-guardar renova a posição (mais recente)
    this.mapa.set(chave, { ...resultado, guardadoEmMs: agoraMs });
    // Teto: despeja as mais antigas até caber.
    while (this.mapa.size > this.maxEntradas) {
      const maisAntiga = this.mapa.keys().next().value;
      if (maisAntiga === undefined) break;
      this.mapa.delete(maisAntiga);
    }
  }

  /** Guarda o mesmo resultado em todas as chaves (id + hash). */
  guardarNasChaves(
    chaves: string[],
    resultado: Omit<ResultadoCacheado, "guardadoEmMs">,
    agoraMs: number,
  ): void {
    for (const chave of chaves) this.guardar(chave, resultado, agoraMs);
  }

  buscar(chave: string, agoraMs: number): ResultadoCacheado | null {
    // Relógio inválido não devolve cache eternamente "fresco".
    if (!Number.isFinite(agoraMs)) return null;
    const item = this.mapa.get(chave);
    if (!item) return null;
    if (agoraMs - item.guardadoEmMs > this.ttlMs) {
      this.mapa.delete(chave);
      return null;
    }
    return item;
  }

  /**
   * Busca dupla: devolve o primeiro acerto e QUAL chave bateu — é assim
   * que a integração sabe se foi reentrega (bateu id) ou reenvio (hash).
   */
  buscarNasChaves(
    chaves: string[],
    agoraMs: number,
  ): { resultado: ResultadoCacheado; chaveQueBateu: string } | null {
    for (const chave of chaves) {
      const resultado = this.buscar(chave, agoraMs);
      if (resultado) return { resultado, chaveQueBateu: chave };
    }
    return null;
  }

  limparExpirados(agoraMs: number): number {
    let removidos = 0;
    for (const [chave, item] of this.mapa) {
      if (agoraMs - item.guardadoEmMs > this.ttlMs) {
        this.mapa.delete(chave);
        removidos++;
      }
    }
    return removidos;
  }

  get tamanho(): number {
    return this.mapa.size;
  }
}
