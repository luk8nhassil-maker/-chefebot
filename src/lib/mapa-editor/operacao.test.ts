import { describe, expect, it } from "vitest";
import { criarEditorBairros } from "./operacao.mjs";

const points = [
  {lat:-4.20,lon:-44.46}, {lat:-4.21,lon:-44.46}, {lat:-4.21,lon:-44.47}, {lat:-4.20,lon:-44.47},
];
const vizinho = points.map(p => ({...p, lon:p.lon+0.023}));
function fixture() {
  let storage = {
    revision: 955, versaoPublicada: 955, trash: {}, boundaryPlans: {}, backups: [],
    areas: { Centro: { active: {points, fee: 3}, draft: {points, fee: 3} }, Tucum: {draft: {points: vizinho, fee: 4}} },
  };
  const readZones = async () => structuredClone(storage);
  const saveState = async (rev: number, next: typeof storage) => {
    if (storage.revision!==rev) return false;
    storage=structuredClone(next); return true;
  };
  const call = criarEditorBairros({ readZones, saveState, baseFees: [{ name:"Centro", fee:3 }, { name:"Tucum", fee:4 }],
    mappedRoads:{ways:[]}, references:{sharedBoundaries:{}} });
  return { call, readZones };
}

describe("Publicação do mapa do editor", () => {
  it("salva rascunho, mantém versão publicada, então publica com confirmação", async () => {
    const { call, readZones } = fixture();
    expect((await call({ action:"draft", revision:955, bairro:"Tucum", points:vizinho, fee:4.5 })).status).toBe(200);
    expect(await readZones()).toMatchObject({ revision:956, versaoPublicada:955 });
    const preview = await call({ action:"preview-publish-drafts", revision:956 });
    expect(await preview.json()).toMatchObject({ rows:[{name:"Tucum",fee:4.5}] });
    expect((await call({ action:"publish-drafts", revision:956, names:["Tucum"] })).status).toBe(409);
    expect((await call({ action:"publish-drafts", revision:956, names:["Tucum"], confirm:true })).status).toBe(200);
    expect(await readZones()).toMatchObject({ revision:957, versaoPublicada:956, areas:{Tucum:{active:{fee:4.5}}} });
    const restore = await call({ action:"restore-map-drafts", revision:957, version:955, confirm:true });
    expect(restore.status).toBe(200);
    expect(await readZones()).toMatchObject({ revision:958, versaoPublicada:956, areas:{Tucum:{active:{fee:4.5}, draft:{fee:4}}} });
  });

  it("se houver área sobreposta, não publica nenhuma do lote", async () => {
    const { call, readZones } = fixture();
    const invasao = points.map(p => ({...p,lon:p.lon+0.005}));
    await call({ action:"draft", revision:955, bairro:"Tucum", points:invasao, fee:4 });
    expect((await call({ action:"publish-drafts", revision:956, names:["Tucum"], confirm:true })).status).toBe(409);
    expect(await readZones()).toMatchObject({ revision:956, versaoPublicada:955 });
  });

  it("nega publicação avulsa e desativação sem confirmação explícita", async () => {
    const { call } = fixture();
    expect((await call({action:"activate", revision:955, bairro:"Tucum"})).status).toBe(409);
    expect((await call({action:"deactivate", revision:955, bairro:"Centro"})).status).toBe(409);
    expect((await call({action:"activate", revision:955, bairro:"Tucum", confirm:true})).status).toBe(200);
  });

  it("rejeita chave reservada introduzida como nome de bairro", async () => {
    const { call } = fixture();
    expect((await call({action:"draft", revision:955, bairro:"__proto__", points, fee:1 })).status).toBe(422);
  });
});
