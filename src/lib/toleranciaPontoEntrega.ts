// O ponto escolhido no mapa usa uma margem geométrica fixa, não precisão de GPS.
export function toleranciaPontoEntrega(body: object, limiteGps: number): number | null {
  const { origem, precisao } = body as Record<string, unknown>;
  if (origem === "mapa") return precisao === undefined ? 10 : null;
  if (origem !== undefined && origem !== "gps") return null;
  return typeof precisao === "number" && Number.isFinite(precisao) && precisao > 0 && precisao <= limiteGps ? precisao : null;
}
