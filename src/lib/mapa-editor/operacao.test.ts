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

describe("Verificação e resolução de limites do editor", () => {
  const contorno = (x0: number, x1: number, y0=-4.21, y1=-4.20) => [
    {lon:x0,lat:y0},{lon:x1,lat:y0},{lon:x1,lat:y1},{lon:x0,lat:y1},
  ];

  it("separa revisão do rascunho e versão publicada ao resolver a sobreposição", async () => {
    const a = { points:contorno(-44.47,-44.46),fee:3 };
    const b = { points:contorno(-44.4601,-44.45),fee:4.5 };
    // Model a real store map with valid active contours, but an overlapping draft.
    const originalArea = {points:contorno(-44.46,-44.45),fee:4.5};
    const initial = {
      revision:17,versaoPublicada:9,trash:{},boundaryPlans:{},backups:[],
      areas:{Centro:{active:a,draft:a},Tucum:{active:originalArea,draft:b}},
    };
    let state = structuredClone(initial);
    const call = criarEditorBairros({readZones:async()=>structuredClone(state),saveState:async(revision: number,next: typeof initial)=>{
      if(state.revision!==revision)return false;
      state=structuredClone(next);
      return true;
    },baseFees:[{name:"Centro",fee:3},{name:"Tucum",fee:4.5}],
    mappedRoads:{ways:[["Rua de teste","Centro",[]]]},references:{sharedBoundaries:{}}});

    const verify = await call({action:"verify-map-limits",revision:17});
    expect(verify.status).toBe(200);
    const v = await verify.json();
    expect(v).toMatchObject({clear:false,issues:[{kind:"overlap",overlap:true}]});
    expect(state).toEqual(initial);
    expect((await call({action:"preview-publish-drafts",revision:17,verifiedLimits:true})).status).toBe(409);
    expect((await call({action:"resolve-map-limit",revision:16,issue:v.issues[0].id})).status).toBe(409);
    const resolved = await call({action:"resolve-map-limit",revision:17,issue:v.issues[0].id});
    expect(resolved.status).toBe(200);
    expect(await resolved.json()).toMatchObject({clear:true,issues:[],revision:18});
    expect(state.versaoPublicada).toBe(9);
    expect(state.areas.Centro.active).toEqual(initial.areas.Centro.active);
    expect(state.areas.Tucum.active).toEqual(initial.areas.Tucum.active);
    expect(state.areas.Tucum.draft.fee).toBe(4.5);
    const backup = await call({action:"get-map-backup",version:17});
    expect((await backup.json()).snapshot.map.areas.Tucum.draft.points).toEqual(b.points);
  });
});
