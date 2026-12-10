import { normalizarBairroDoPino } from "./bairroPinoDeclarado";
import type { AreaEntregaAtiva } from "./editorAreasMapaSeed";

export type MapaEntregaPublicado = {
  versao: number;
  areas: Array<AreaEntregaAtiva & { chave: string; taxaDoCatalogo?: boolean }>;
  removidos: string[];
};

type BairroComTaxa = { name: string; fee: number };

export function aplicarMapaEntregaAoCatalogo(
  bairros: readonly BairroComTaxa[],
  mapa: MapaEntregaPublicado,
): BairroComTaxa[] {
  const chave = (nome: string) => normalizarBairroDoPino(nome)
    .replace(/^ville$/, "residencial ville").replace(/^jerumenha$/, "gerumenha");
  const removidos = new Set(mapa.removidos.map(chave));
  const ativas = new Map(mapa.areas.map(a => [chave(a.chave), a]));
  const vistos = new Set<string>();
  const resultado: BairroComTaxa[] = [];
  const incluir = (row: BairroComTaxa) => {
    if (vistos.has(chave(row.name))) return;
    vistos.add(chave(row.name));
    resultado.push(row);
  };
  for (const bairro of bairros) {
    const id = chave(bairro.name);
    if (removidos.has(id)) continue;
    const area = ativas.get(id);
    if (area) {
      incluir({ name: area.bairro, fee: area.taxaDoCatalogo ? bairro.fee : area.fee });
      ativas.delete(id);
    } else incluir(bairro);
  }
  for (const [id, area] of ativas) {
    if (!removidos.has(id)) incluir({ name: area.bairro, fee: area.fee });
  }
  return resultado;
}
