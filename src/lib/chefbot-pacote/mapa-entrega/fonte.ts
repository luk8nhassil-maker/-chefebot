import { normalizarBairroDoPino } from "../../bairroPinoDeclarado";
import {
  aplicarMapaEntregaAoCatalogo,
  type MapaEntregaPublicado,
} from "../../mapaEntregaCatalogo";

export type { MapaEntregaPublicado };

/** Bairro + taxa como o catálogo vigente guarda (menu.neighborhoods). */
export type BairroTaxa = { name: string; fee: number };

export type PontoPoligono = { lat: number; lon: number };

export type BairroCobertura = {
  /** Nome oficial vigente (o mesmo que o checkout mostra). */
  nome: string;
  /** Taxa vigente — exatamente a que o checkout cobra. */
  taxa: number;
  /** Chave normalizada (sem acento/caixa, alias resolvido). */
  chave: string;
  /**
   * true só quando existe polígono publicado para este bairro.
   * Santo Antônio e Posto Recreio são atendidos pela lista, sem contorno:
   * nunca fingir divisa para eles.
   */
  temContorno: boolean;
  pontos: PontoPoligono[] | null;
};

export type CoberturaVigente = {
  versaoMapa: number;
  bairros: BairroCobertura[];
};

/**
 * ÚNICA fonte de verdade do mapa de entrega para o WhatsApp.
 *
 * A integração (área 12) injeta as MESMAS leituras que o checkout usa:
 *   lerMapaPublicado:   lerMapaEntregaPublicado()
 *                       (src/lib/editorAreasMapaPublicacao.server.ts — Redis publicado)
 *   lerCatalogoVigente: (await getMENUDinamico({ semMapaEntrega: true })).neighborhoods
 *                       (src/lib/menu.server.ts — catálogo persistido, ainda sem o mapa,
 *                        para aplicar o mapa uma vez só, igual ao checkout)
 *
 * Sem cache neste módulo: cada pergunta lê de novo, então publicar no editor
 * vale na mensagem seguinte (atualização imediata), igual ao checkout.
 */
export interface FonteMapaEntrega {
  lerMapaPublicado(): Promise<MapaEntregaPublicado>;
  lerCatalogoVigente(): Promise<readonly BairroTaxa[]>;
}

export class FonteMapaIndisponivelError extends Error {
  constructor(motivo: string) {
    super(motivo);
    this.name = "FonteMapaIndisponivelError";
  }
}

/**
 * Chave canônica de bairro: sem acento, sem caixa, espaços únicos e alias
 * conhecidos resolvidos (os mesmos de mapaEntregaCatalogo/geo.mjs, mais as
 * formas faladas do Posto Recreio).
 */
export function chaveBairro(nome: string): string {
  const n = normalizarBairroDoPino(nome).replace(/^bairro\s+/, "");
  switch (n) {
    case "ville":
      return "residencial ville";
    case "jerumenha":
      return "gerumenha";
    case "santos antonio":
      return "santo antonio";
    case "posto recreio":
    case "perto do posto recreio":
    case "perto posto recreio":
    case "proximo posto recreio":
      return "proximo ao posto recreio";
    default:
      return n;
  }
}

/** Formas alternativas aceitas para um bairro (chaves normalizadas). */
export function aliasesDoBairro(chave: string): string[] {
  switch (chave) {
    case "residencial ville":
      return ["ville"];
    case "gerumenha":
      return ["jerumenha"];
    case "santo antonio":
      return ["santos antonio"];
    case "proximo ao posto recreio":
      return ["posto recreio", "perto do posto recreio"];
    default:
      return [];
  }
}

/** Janela da cidade — a mesma do checkout (validarMapaPublicado/pontoNaJanelaEndereco). */
const LAT_MIN = -4.3, LAT_MAX = -4.15, LON_MIN = -44.55, LON_MAX = -44.36;
/** Teto de taxa do checkout (validarSnapshot: fee > 1000 é inválido). */
const TAXA_MAXIMA = 1000;

function taxaValida(fee: unknown): fee is number {
  // Mais de 2 casas (ex.: 3.999) faria a taxa falada divergir da cobrada.
  return (
    typeof fee === "number" && Number.isFinite(fee) && fee >= 0 && fee <= TAXA_MAXIMA &&
    Math.abs(fee * 100 - Math.round(fee * 100)) < 1e-6
  );
}

function poligonoValido(points: unknown): points is PontoPoligono[] {
  if (!Array.isArray(points) || points.length < 3 || points.length > 80) return false;
  for (const p of points) {
    if (
      !p || typeof p !== "object" ||
      typeof p.lat !== "number" || typeof p.lon !== "number" ||
      !Number.isFinite(p.lat) || !Number.isFinite(p.lon) ||
      p.lat < LAT_MIN || p.lat > LAT_MAX || p.lon < LON_MIN || p.lon > LON_MAX
    ) {
      return false;
    }
  }
  // Degenerado (pontos iguais/colineares) não é contorno: exige 3+ pontos
  // distintos e área não nula.
  const distintos = new Set(points.map((p) => `${p.lat},${p.lon}`));
  if (distintos.size < 3) return false;
  let area2 = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    area2 += a.lon * b.lat - b.lon * a.lat;
  }
  return Math.abs(area2) > 1e-12;
}

/**
 * Espelha a validação do mapa publicado do checkout
 * (validarMapaPublicado/validarSnapshot em editorAreasMapaPublicacao.server.ts):
 * janela dos pontos, teto de taxa, chave/removidos como string, sem duplicar.
 * Mapa vazio/sem área também é falha — nunca inventar cobertura só do catálogo.
 */
function validarMapa(mapa: unknown): MapaEntregaPublicado {
  const m = mapa as MapaEntregaPublicado | null;
  if (
    !m || typeof m !== "object" || Array.isArray(m) ||
    !Number.isSafeInteger(m.versao) || m.versao < 0 ||
    !Array.isArray(m.areas) || m.areas.length === 0 ||
    !Array.isArray(m.removidos) ||
    m.removidos.some((n) => typeof n !== "string" || !n.trim())
  ) {
    throw new FonteMapaIndisponivelError("mapa publicado inválido");
  }
  const chavesVistas = new Set<string>();
  for (const area of m.areas) {
    if (
      !area || typeof area !== "object" ||
      typeof area.chave !== "string" || !area.chave.trim() ||
      typeof area.bairro !== "string" || !area.bairro.trim() || area.bairro.length > 60 ||
      (area.taxaDoCatalogo !== undefined && typeof area.taxaDoCatalogo !== "boolean") ||
      !taxaValida(area.fee) ||
      !poligonoValido(area.points)
    ) {
      throw new FonteMapaIndisponivelError("área do mapa publicado inválida");
    }
    // Chave canônica duplicada (ex.: "Santos Antônio" × "Santo Antonio") gera
    // duas taxas para o mesmo bairro: falha do mapa, não promessa.
    const canonica = chaveBairro(area.chave);
    if (chavesVistas.has(canonica)) {
      throw new FonteMapaIndisponivelError(`área duplicada no mapa publicado: ${area.chave}`);
    }
    chavesVistas.add(canonica);
  }
  return m;
}

function validarCatalogo(catalogo: unknown): BairroTaxa[] {
  if (!Array.isArray(catalogo) || catalogo.length === 0) {
    throw new FonteMapaIndisponivelError("catálogo de bairros vazio ou inválido");
  }
  for (const b of catalogo) {
    if (
      !b || typeof b !== "object" ||
      typeof b.name !== "string" || !b.name.trim() ||
      !taxaValida(b.fee)
    ) {
      throw new FonteMapaIndisponivelError("bairro do catálogo inválido");
    }
  }
  return catalogo as BairroTaxa[];
}

/**
 * Monta a cobertura vigente aplicando o mapa publicado ao catálogo com a
 * MESMA função do checkout (aplicarMapaEntregaAoCatalogo): mesma lista,
 * mesma taxa, removidos fora, bairro sem desenho mantém a taxa do catálogo.
 */
/**
 * Rótulo do editor não pode colidir com outro bairro: área "Centro" com
 * label "Tucum" apagava o Tucum de verdade no dedupe por nome (texto
 * prometia a taxa do rótulo, ponto no Tucum caía fora). Label igual em duas
 * áreas ("Bairro Novo" ×2) também apaga um bairro. Colisão = falha do mapa
 * → atendente, nunca bairro sumido em silêncio. Renomear para nome livre
 * ("Centro Novo") continua válido.
 */
function validarRotulos(mapa: MapaEntregaPublicado, catalogo: BairroTaxa[]): void {
  const catalogoCanonico = new Set<string>();
  for (const b of catalogo) {
    const canonica = chaveBairro(b.name);
    if (catalogoCanonico.has(canonica)) {
      throw new FonteMapaIndisponivelError(`bairro duplicado no catálogo: ${b.name}`);
    }
    catalogoCanonico.add(canonica);
  }
  const chavesAreas = new Set(mapa.areas.map((a) => chaveBairro(a.chave)));
  const rotulos = new Set<string>();
  for (const area of mapa.areas) {
    const rotulo = chaveBairro(area.bairro);
    if (rotulos.has(rotulo)) {
      throw new FonteMapaIndisponivelError(`rótulo duplicado no mapa publicado: ${area.bairro}`);
    }
    rotulos.add(rotulo);
    if (
      rotulo !== chaveBairro(area.chave) &&
      (catalogoCanonico.has(rotulo) || chavesAreas.has(rotulo))
    ) {
      throw new FonteMapaIndisponivelError(
        `rótulo do mapa colide com outro bairro: ${area.bairro}`,
      );
    }
  }
}

export function montarCobertura(
  mapaBruto: MapaEntregaPublicado,
  catalogoBruto: readonly BairroTaxa[],
): CoberturaVigente {
  const mapa = validarMapa(mapaBruto);
  const catalogo = validarCatalogo(catalogoBruto);
  validarRotulos(mapa, catalogo);
  const taxas = aplicarMapaEntregaAoCatalogo(catalogo, mapa);

  // A ligação área↔bairro é pela CHAVE da área, nunca pelo rótulo exibido:
  // se o editor renomear o label ("Centro" → "Centro Novo"), o contorno e a
  // chave continuam os da chave, igual ao checkout. Para não perder a chave
  // no resultado de aplicarMapaEntregaAoCatalogo (que só devolve nome+taxa),
  // reproduzimos aqui a mesma ordem/dedupe dela guardando a área de origem e
  // conferimos que nome+taxa batem exatamente com a função do checkout.
  const chaveAplicar = (nome: string) =>
    normalizarBairroDoPino(nome)
      .replace(/^ville$/, "residencial ville")
      .replace(/^jerumenha$/, "gerumenha");
  type Area = MapaEntregaPublicado["areas"][number];
  const removidos = new Set(mapa.removidos.map(chaveAplicar));
  const ativas = new Map<string, Area>(mapa.areas.map((a) => [chaveAplicar(a.chave), a]));
  const vistos = new Set<string>();
  const linhas: Array<{ nome: string; taxa: number; chave: string; area: Area | null }> = [];
  const incluir = (linha: (typeof linhas)[number]) => {
    if (vistos.has(chaveAplicar(linha.nome))) return;
    vistos.add(chaveAplicar(linha.nome));
    linhas.push(linha);
  };
  for (const bairro of catalogo) {
    const id = chaveAplicar(bairro.name);
    if (removidos.has(id)) continue;
    const area = ativas.get(id);
    if (area) {
      incluir({
        nome: area.bairro,
        taxa: area.taxaDoCatalogo ? bairro.fee : area.fee,
        chave: chaveBairro(area.chave),
        area,
      });
      ativas.delete(id);
    } else {
      incluir({ nome: bairro.name, taxa: bairro.fee, chave: chaveBairro(bairro.name), area: null });
    }
  }
  for (const [id, area] of ativas) {
    if (!removidos.has(id)) {
      incluir({ nome: area.bairro, taxa: area.fee, chave: chaveBairro(area.chave), area });
    }
  }
  // Removido pela grafia falada/alias também remove: "Santos Antônio",
  // "Posto Recreio", "Perto do posto recreio" e o rótulo renomeado
  // ("Centro Novo") casam pela chave canônica ou pelo nome vigente. O
  // checkout só resolve Ville/Jerumenha; aqui a intenção de remover manda
  // e o WhatsApp nunca promete bairro removido (mais restrito, nunca mais
  // permissivo que o checkout).
  const removidosCanonicos = new Set(mapa.removidos.map(chaveBairro));
  const removida = (l: (typeof linhas)[number]) =>
    removidosCanonicos.has(l.chave) || removidosCanonicos.has(chaveBairro(l.nome));
  const linhasVigentes = linhas.filter((l) => !removida(l));
  const taxasVigentes = taxas.filter((_, i) => !linhas[i] || !removida(linhas[i]));
  const diverge =
    linhasVigentes.length !== taxasVigentes.length ||
    linhasVigentes.some((l, i) => l.nome !== taxasVigentes[i].name || l.taxa !== taxasVigentes[i].fee);
  if (diverge) {
    throw new FonteMapaIndisponivelError("cobertura diverge da taxa do checkout");
  }

  // Chave canônica duplicada na cobertura (ex.: área "Santos Antônio" com
  // polígono + catálogo "Santo Antonio" sem contorno, taxas diferentes):
  // falha do mapa → atendente, nunca duas taxas para o mesmo bairro.
  const chaves = new Set<string>();
  for (const l of linhasVigentes) {
    if (chaves.has(l.chave)) {
      throw new FonteMapaIndisponivelError(`bairro duplicado na cobertura vigente: ${l.nome}`);
    }
    chaves.add(l.chave);
  }

  const bairros: BairroCobertura[] = linhasVigentes.map((l) => ({
    nome: l.nome,
    taxa: l.taxa,
    chave: l.chave,
    temContorno: !!l.area,
    pontos: l.area ? l.area.points.map((p) => ({ lat: p.lat, lon: p.lon })) : null,
  }));
  if (bairros.length === 0) {
    throw new FonteMapaIndisponivelError("cobertura vigente vazia");
  }
  return { versaoMapa: mapa.versao, bairros };
}

export type LeituraCobertura =
  | { ok: true; cobertura: CoberturaVigente }
  | { ok: false; motivo: "falha_mapa"; detalhe: string };

/**
 * Lê a cobertura agora (sem cache). Falha de leitura/validação NÃO inventa
 * cobertura: devolve ok:false para o chamador chamar o atendente.
 */
export async function carregarCobertura(
  fonte: FonteMapaEntrega,
): Promise<LeituraCobertura> {
  try {
    const [mapa, catalogo] = await Promise.all([
      fonte.lerMapaPublicado(),
      fonte.lerCatalogoVigente(),
    ]);
    return { ok: true, cobertura: montarCobertura(mapa, catalogo) };
  } catch (erro) {
    return {
      ok: false,
      motivo: "falha_mapa",
      detalhe: erro instanceof Error ? erro.message : "falha desconhecida",
    };
  }
}

export function formatarTaxa(taxa: number): string {
  return `R$ ${taxa.toFixed(2).replace(".", ",")}`;
}
