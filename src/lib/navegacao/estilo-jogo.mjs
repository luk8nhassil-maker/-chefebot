/* Paleta aprovada no piloto Chefe Rota Privada (aa81a8f). */
const geo=features=>({type:'FeatureCollection',features});
const destacado = ["in", ["get", "classe"], ["literal", ["motorway", "trunk", "primary", "secondary", "tertiary"]]];
export function estilo(d) {
    const tipo = (t) => ["==", ["get", "tipo"], t], classeMaior = ["all", tipo("via"), destacado];
    return { version: 8, light: { anchor: "viewport", position: [1.2, 215, 37], color: "#cfedff", intensity: .54 },
        sources: { base: { type: "geojson", data: d }, sobre: { type: "geojson", data: geo([]) }, destinos: { type: "geojson", data: geo([]) } },
        layers: [
            { id: "fundo", type: "background", paint: { "background-color": "#08151e" } },
            { id: "cidade", type: "fill", source: "base", filter: tipo("limite"), paint: { "fill-color": "#102630", "fill-opacity": .58 } },
            { id: "agua", type: "fill", source: "base", filter: tipo("agua"), paint: { "fill-color": "#092335", "fill-opacity": .9, "fill-outline-color": "#174a60" } },
            { id: "bosques", type: "fill", source: "base", filter: tipo("bosque"), paint: { "fill-color": "#133b33", "fill-opacity": .72 } },
            { id: "bairro-fundo", type: "fill", source: "base", filter: tipo("bairro"), paint: { "fill-color": "#37b4a7", "fill-opacity": .075 } },
            { id: "bairro-borda", type: "line", source: "base", filter: tipo("bairro"), paint: { "line-color": "#71d0c0", "line-opacity": .65, "line-width": ["interpolate", ["linear"], ["zoom"], 11, 1, 17, 1.7], "line-dasharray": [2, 2] } },
            { id: "limite", type: "line", source: "base", filter: tipo("limite"), paint: { "line-color": "#adb9c9", "line-width": 1.4, "line-dasharray": [3, 3], "line-opacity": .72 } },
            { id: "vias-bg", type: "line", source: "base", filter: tipo("via"), layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#081820", "line-width": ["interpolate", ["linear"], ["zoom"], 10, .9, 16, 5, 19, 13] } },
            { id: "vias", type: "line", source: "base", filter: tipo("via"), layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#3d5969", "line-width": ["interpolate", ["linear"], ["zoom"], 10, .45, 16, 2.5, 19, 9], "line-opacity": .87 } },
            { id: "vias-maiores", type: "line", source: "base", filter: classeMaior, layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#7e9dad", "line-width": ["interpolate", ["linear"], ["zoom"], 10, .8, 16, 3.1, 19, 10] } },
            { id: "edificios", type: "fill", source: "base", filter: tipo("edificio"), minzoom: 13, paint: { "fill-color": "#b58b63", "fill-opacity": .72, "fill-outline-color": "#ffda9a" } },
            { id: "altura-confirmada", type: "fill-extrusion", source: "base", filter: ["all", tipo("edificio"), [">", ["coalesce", ["get", "altura"], 0], 0]], minzoom: 14, paint: { "fill-extrusion-color": "#d6af7d", "fill-extrusion-height": ["coalesce", ["get", "altura"], 0], "fill-extrusion-base": 0, "fill-extrusion-opacity": .83 } },
            { id: "arvore", type: "circle", source: "base", filter: tipo("arvore"), minzoom: 15, paint: { "circle-color": "#69b493", "circle-stroke-color": "#12352e", "circle-stroke-width": 1, "circle-radius": 4 } },
            { id: "rota-glow", type: "line", source: "sobre", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#55ddff", "line-width": 12, "line-blur": 5, "line-opacity": .34 } },
            { id: "rota", type: "line", source: "sobre", layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": "#8ce9ff", "line-width": 4.5 } },
        ] };
}


