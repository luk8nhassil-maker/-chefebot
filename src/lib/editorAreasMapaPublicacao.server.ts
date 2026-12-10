import "server-only";
import { redis } from "@/lib/redis";
import { areasMapaSeed } from "@/lib/editorAreasMapaSeed";
import type { PontoArea, RascunhoArea } from "@/lib/editorAreasMapa";
import { areasMapaEditor } from "@/lib/editorAreasMapa.server";

type ContornoPublicado = { points: PontoArea[]; fee: number; label?: string };
type RegistroArea = {
  active?: ContornoPublicado;
  draft?: ContornoPublicado;
  previousActive?: ContornoPublicado;
  autoFitDone?: boolean;
  custom?: { label: string; fee: number };
  removed?: boolean;
  suspended?: boolean;
};
export type EstadoEditorMapa = {
  revision: number;
  versaoPublicada: number;
  areas: Record<string, RegistroArea>;
  protection?: { salt: string; hash: string };
  trash: Record<string, unknown>;
  boundaryPlans: Record<string, unknown>;
  backups: unknown[];
};

export type MapaEntregaPublicado = {
  versao: number;
  areas: Array<ContornoPublicado & { bairro: string; chave: string; taxaDoCatalogo?: boolean }>;
  removidos: string[];
};
export type TaxaBairro = { name: string; fee: number };

// Duas chaves do mesmo escopo. O checkout lê somente a versão compacta.
const CHAVE_MAPA = "chefe:mapa:areas:v1:{editor-mapa}";
const CHAVE_PUBLICADA = "chefe:mapa:areas-publicadas:v1:{editor-mapa}";
const REVISAO_INICIAL = 955;
const EDITOR_MAX_BYTES = 1_000_000;
const alterarComRevisao = `
local raw = redis.call('GET', KEYS[1])
local versao = tonumber(ARGV[2])
if raw then
  local estado = cjson.decode(raw)
  if estado.revision ~= tonumber(ARGV[1]) then return 0 end
  versao = estado.versaoPublicada
elseif tonumber(ARGV[1]) ~= versao then return 0 end
local proxima = tonumber(ARGV[4])
if proxima ~= versao and proxima ~= versao + 1 then return 0 end
redis.call('SET', KEYS[1], ARGV[3])
if proxima ~= versao then redis.call('SET', KEYS[2], ARGV[5]) end
return 1
`;
const objeto = (p: unknown): p is Record<string, unknown> =>
  typeof p === "object" && p !== null && !Array.isArray(p);
const nomeChave = (nome: string) => nome.trim().normalize("NFD").replace(/\p{M}/gu, "")
  .toLocaleLowerCase("pt-BR").replace(/^ville$/, "residencial ville").replace(/^jerumenha$/, "gerumenha");

function estadoInicial(): EstadoEditorMapa {
  return {
    revision: REVISAO_INICIAL,
    versaoPublicada: REVISAO_INICIAL,
    areas: Object.fromEntries(areasMapaSeed.map(({ bairro, points, fee }) => [
      bairro, { active: { points, fee }, draft: { points, fee }, autoFitDone: true },
    ])),
    trash: {},
    boundaryPlans: {},
    backups: [],
  };
}

function validarSnapshot(candidato: unknown): EstadoEditorMapa {
  if (!objeto(candidato) || !Number.isSafeInteger(candidato.revision)
    || !Number.isSafeInteger(candidato.versaoPublicada) || !objeto(candidato.areas)
    || !objeto(candidato.trash) || !objeto(candidato.boundaryPlans) || !Array.isArray(candidato.backups)) {
    throw new Error("Versão do mapa armazenada inválida");
  }
  for (const [nome, registro] of Object.entries(candidato.areas)) {
    if (!nome || ["__proto__", "constructor", "prototype"].includes(nome) || !objeto(registro)) {
      throw new Error("Registro do mapa inválido");
    }
    const v = registro.active;
    if (v !== undefined && (!objeto(v) || typeof v.fee !== "number" || !Number.isFinite(v.fee) || v.fee < 0 || v.fee > 1000
      || (v.label !== undefined && (typeof v.label !== "string" || !v.label.trim() || v.label.length > 60))
      || !Array.isArray(v.points) || v.points.length < 3 || v.points.length > 80
      || v.points.some(p => !objeto(p) || typeof p.lat !== "number" || typeof p.lon !== "number"
        || p.lat < -4.30 || p.lat > -4.15 || p.lon < -44.55 || p.lon > -44.36
        || !Number.isFinite(p.lat) || !Number.isFinite(p.lon)))) {
      throw new Error("Contorno publicado inválido");
    }
  }
  return candidato as EstadoEditorMapa;
}

async function lerEstadoSalvo(): Promise<EstadoEditorMapa | null> {
  const salvo = await redis.get<unknown>(CHAVE_MAPA);
  return salvo === null ? null : validarSnapshot(salvo);
}

function projetarMapaPublicado(estado: EstadoEditorMapa): MapaEntregaPublicado {
  const areas: MapaEntregaPublicado["areas"] = [], removidos: string[] = [];
  const taxasIniciais = new Map(areasMapaSeed.map(a => [a.bairro, a.fee]));
  for (const [chave, reg] of Object.entries(estado.areas)) {
    if (reg.removed || reg.suspended) removidos.push(chave);
    else if (reg.active) areas.push({
      chave, bairro: reg.active.label ?? chave, points: reg.active.points, fee: reg.active.fee,
      taxaDoCatalogo: (!reg.active.label || reg.active.label === chave) && reg.active.fee === taxasIniciais.get(chave),
    });
  }
  return { versao: estado.versaoPublicada, areas, removidos };
}

function validarMapaPublicado(p: unknown): MapaEntregaPublicado {
  if (!objeto(p) || !Number.isSafeInteger(p.versao) || !Array.isArray(p.areas) || !Array.isArray(p.removidos)
    || p.removidos.some(n => typeof n !== "string" || !n.trim())) {
    throw new Error("Mapa publicado armazenado inválido");
  }
  const areas: EstadoEditorMapa["areas"] = Object.create(null);
  for (const a of p.areas) {
    if (!objeto(a) || typeof a.chave !== "string" || typeof a.bairro !== "string" || !a.bairro.trim()
      || typeof a.taxaDoCatalogo !== "boolean" || Object.hasOwn(areas, a.chave)) {
      throw new Error("Área publicada armazenada inválida");
    }
    areas[a.chave] = { active: { points: a.points as PontoArea[], fee: a.fee as number, label: a.bairro } };
  }
  validarSnapshot({ revision: p.versao, versaoPublicada: p.versao, areas, backups: [], boundaryPlans: {}, trash: {} });
  return p as MapaEntregaPublicado;
}

// O cliente só lê desenhos publicados. Falha do Redis não equivale à primeira instalação.
export async function lerMapaEntregaPublicado(): Promise<MapaEntregaPublicado> {
  const publicado = await redis.get<unknown>(CHAVE_PUBLICADA);
  return publicado === null ? projetarMapaPublicado(estadoInicial()) : validarMapaPublicado(publicado);
}

export async function lerAreasPublicadasMapa() {
  return (await lerMapaEntregaPublicado()).areas;
}

export function taxasEditorMapa(taxasOficiais: ReadonlyArray<TaxaBairro>): TaxaBairro[] {
  const taxas = new Map<string, TaxaBairro>();
  for (const { name, fee } of taxasOficiais) {
    if (typeof name !== "string" || !name.trim() || ["__proto__", "constructor", "prototype"].includes(name)
      || typeof fee !== "number" || !Number.isFinite(fee) || fee < 0) throw new Error("Cadastro de bairro inválido");
    taxas.set(nomeChave(name), { name, fee });
  }
  for (const { bairro, fee } of areasMapaSeed) {
    const k = nomeChave(bairro);
    // Use a mesma chave dos contornos ao abrir o editor, sem duplicar um alias do catálogo.
    taxas.set(k, { name: bairro, fee: taxas.get(k)?.fee ?? fee });
  }
  return [...taxas.values()];
}

const chaveLegada = (bairro: string) => "chefe:mapa:rascunho:v1:" + encodeURIComponent(bairro);

// Os rascunhos antigos são trazidos apenas no editor, e nunca entram no preço sem publicar.
export function armazenamentoEditorMapa(taxas: ReadonlyArray<TaxaBairro>) {
  let baseInicial: Promise<EstadoEditorMapa> | undefined;
  const inicial = async () => {
    const estado = estadoInicial();
    const antigos = await redis.mget<Array<RascunhoArea | null>>(...areasMapaEditor.map(a => chaveLegada(a.bairro)));
    for (const [index, antigo] of antigos.entries()) {
      if (!antigo || !Array.isArray(antigo.points) || antigo.points.length < 3 || antigo.points.length > 80) continue;
      const b = areasMapaEditor[index].bairro;
      const taxa = taxas.find(t => nomeChave(t.name) === nomeChave(b));
      if (!taxa) continue;
      const registro = estado.areas[taxa.name] ??= {};
      registro.draft = { points: antigo.points, fee: registro.active?.fee ?? taxa.fee };
      registro.autoFitDone = true;
    }
    return estado;
  };
  return {
    async readZones(): Promise<EstadoEditorMapa> {
      return await lerEstadoSalvo() ?? structuredClone(await (baseInicial ??= inicial()));
    },
    async saveState(revision: number, estado: EstadoEditorMapa): Promise<boolean> {
      validarSnapshot(estado);
      const payload = JSON.stringify(estado);
      if (new TextEncoder().encode(payload).length > EDITOR_MAX_BYTES) {
        throw new Error("Armazenamento do mapa atingiu o limite");
      }
      return await redis.eval(alterarComRevisao, [CHAVE_MAPA, CHAVE_PUBLICADA], [
        revision, REVISAO_INICIAL, payload, estado.versaoPublicada, JSON.stringify(projetarMapaPublicado(estado)),
      ]) === 1;
    },
  };
}
