type Ponto = { lat: number; lon: number };
export function makeRouter(graph: {
  bbox: number[];
  nodes: number[][];
  edges: number[][];
  rules: number[][];
}): (origem: Ponto, destino: Ponto, options?: { suggestion?: boolean }) =>
  { kind: "local"; km: number; shape: Array<[number, number]>; junctions: number[] } | null;
