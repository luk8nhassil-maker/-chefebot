export const normalizarBairroDoPino = (bairro: string) =>
  bairro.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().replace(/\s+/g, " ").toLowerCase();

const bairrosDeclarados = new Set(["santo antonio", "proximo ao posto recreio"]);

// São as duas áreas atendidas já cadastradas que ainda não têm desenho.
// O ponto vem do cliente; isso não cadastra área, muda taxa ou inventa contorno.
export function aceitaBairroDeclaradoSemContorno(bairro: string): boolean {
  return bairrosDeclarados.has(normalizarBairroDoPino(bairro));
}
