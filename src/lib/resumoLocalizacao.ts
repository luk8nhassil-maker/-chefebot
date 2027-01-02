import type { lerLocalizacaoCheckout } from "./localizacaoCheckoutStore";
import type { consultarTentativas } from "./localizacaoTentativasStore.server";

// Traduz as contagens de localização do pedido em palavras comuns. Função
// pura, sem I/O. É histórico: não diz se o GPS está bom ou ruim, só informa.

export type Medicao = Awaited<ReturnType<typeof consultarTentativas>>;
export type ContagemAntiga = Awaited<ReturnType<typeof lerLocalizacaoCheckout>>;
type Numero = { nome: string; valor: number; texto: string };

const br = (n: number) => n.toLocaleString("pt-BR");
const plural = (n: number, um: string, varios: string) => `${br(n)} ${n === 1 ? um : varios}`;

const MOTIVO: Record<string, { nome: string; texto: string }> = {
  gps_negado: { nome: "Não deixou usar a localização", texto: "O cliente tocou em não permitir, ou o celular já bloqueia" },
  gps_impreciso: { nome: "O GPS não teve certeza do lugar", texto: "Achou só uma região grande demais" },
  gps_tempo: { nome: "O GPS demorou demais", texto: "O celular não respondeu a tempo" },
  gps_indisponivel: { nome: "O GPS não funcionou", texto: "Localização desligada ou sem sinal" },
  gps_erro: { nome: "Outro problema no GPS", texto: "O sistema não soube dizer qual" },
  gps_sem_area: { nome: "Fora dos bairros atendidos", texto: "O ponto não caiu em nenhum bairro do mapa da loja" },
  gps_divisa: { nome: "Na divisa entre bairros", texto: "O sistema não teve certeza de qual é o bairro" },
  mapa_rejeitado: { nome: "Ponto do mapa não aceito", texto: "O cliente marcou no mapa, mas o sistema não aceitou o lugar" },
};
const CELULAR: Record<string, string> = {
  chrome_android: "Android, no Chrome",
  outro_android: "Android, em outro navegador",
  safari_ios: "iPhone ou iPad, no Safari",
  chrome_ios: "iPhone ou iPad, no Chrome",
  outro_ios: "iPhone ou iPad, em outro navegador",
  outro: "Computador ou outro aparelho",
};

/** { 1: 30, 2: 4 } → "30 no 1º toque, 4 no 2º" */
function porToque(toques: Map<number, number>): string {
  return [...toques].sort((a, b) => a[0] - b[0]).map(([t, n], i) => `${br(n)} no ${t}º${i ? "" : " toque"}`).join(", ");
}

export function resumirTentativas(m: Medicao) {
  const n = (k: string) => m.total[k] ?? 0;
  const visitas = n("sessoes");
  const pagamento = n("evento:avancou:0");

  const falhas = new Map<string, Map<number, number>>();
  for (const [chave, total] of Object.entries(m.total)) {
    const [grupo, motivo, toque] = chave.split(":");
    if (grupo !== "evento" || !MOTIVO[motivo] || total <= 0) continue;
    const t = falhas.get(motivo) ?? new Map<number, number>();
    t.set(Number(toque), total);
    falhas.set(motivo, t);
  }

  return {
    visitas,
    titulo: visitas === 0 ? "Nenhuma visita neste período" : `${br(n("validaram"))} de ${plural(visitas, "visita marcou", "visitas marcaram")} o lugar da entrega`,
    frase: visitas === 0 ? null : `${plural(pagamento, "visita seguiu", "visitas seguiram")} para o pagamento.`,
    // Cada visita entra em uma linha só: a soma dá o total.
    situacao: [
      { nome: "Pelo GPS", valor: n("gps1") + n("gps2") + n("gps3"), texto: "O celular achou o lugar sozinho" },
      { nome: "Pelo mapa", valor: n("mapa_com_arrasto") + n("mapa_sem_arrasto"), texto: "O cliente marcou o lugar com o dedo" },
      { nome: "Não marcaram", valor: m.semConfirmacao, texto: "Passaram mais de 30 minutos sem marcar o lugar" },
      { nome: "Ainda marcando", valor: m.andamento, texto: "Mexeram na tela há menos de 30 minutos" },
    ] as Numero[],
    gps: n("gps_usaram") > 0
      ? {
          linhas: [
            { nome: "No 1º toque", valor: n("gps1"), texto: `De ${plural(n("cliques:1"), "visita que tentou", "visitas que tentaram")}` },
            { nome: "No 2º toque", valor: n("gps2"), texto: `De ${plural(n("cliques:2"), "visita que tentou", "visitas que tentaram")} de novo` },
            { nome: "No 3º toque ou depois", valor: n("gps3"), texto: "Precisou insistir" },
          ] as Numero[],
          segundos: n("gps_tempos") ? (n("gps_ms") / n("gps_tempos") / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) : null,
        }
      : null,
    falhas: [...falhas]
      .map(([motivo, toques]) => ({ nome: MOTIVO[motivo].nome, valor: [...toques.values()].reduce((a, b) => a + b, 0), texto: `${MOTIVO[motivo].texto}. ${porToque(toques)}` }))
      .sort((a, b) => b.valor - a.valor) as Numero[],
    mapa: [
      { nome: "Abriram o mapa", valor: n("mapa_aberto"), texto: "Para marcar o lugar com o dedo" },
      { nome: "Arrastaram o mapa", valor: n("mapa_arrastado"), texto: `${br(n("mapa_com_arrasto"))} marcaram o lugar assim` },
      { nome: "Tocaram em confirmar", valor: n("mapa_enviado"), texto: `${br(n("mapa_sem_arrasto"))} marcaram sem arrastar` },
    ] as Numero[],
    celulares: Object.entries(CELULAR)
      .map(([k, nome]) => ({ nome, visitas: n(`aparelho:${k}`), marcaram: n(`validaram:${k}`) }))
      .filter((c) => c.visitas > 0)
      .sort((a, b) => b.visitas - a.visitas),
  };
}

/** A contagem de antes, que também vale para quem digita o endereço. */
export function resumirContagemAntiga(c: ContagemAntiga) {
  const d = c.totals;
  return {
    visitas: d.abriram,
    caminho: [
      { nome: "Chegaram na parte do endereço", valor: d.abriram, texto: "Visitas" },
      { nome: "Tentaram usar o GPS", valor: d.tentaram, texto: "Tocaram para usar a localização" },
      { nome: "Viram um endereço sugerido", valor: d.sugestaoExibida, texto: "O sistema achou a rua pelo GPS" },
      { nome: "Chegaram ao pagamento", valor: d.pagamento, texto: "Passaram da parte do endereço" },
    ] as Numero[],
    resultado: [
      { nome: "Confirmaram pelo GPS", valor: d.gpsConfirmadoExclusivo, texto: "Aceitaram o lugar que o celular achou" },
      { nome: "Digitaram o endereço", valor: d.manualExclusivo, texto: "Escreveram a rua" },
      { nome: "Não confirmaram", valor: d.semConfirmar, texto: "Nenhuma confirmação guardada" },
    ] as Numero[],
    travou: [
      { nome: "Não deixou usar a localização", valor: d.negaramPermissao, texto: "Tocou em não permitir, ou o celular já bloqueia" },
      { nome: "Erro ou demora no GPS", valor: d.falhaGps, texto: "O celular não respondeu" },
      { nome: "O GPS não teve certeza do lugar", valor: d.impreciso, texto: "Achou só uma região grande demais" },
      { nome: "Sem endereço para sugerir", valor: d.semSugestao, texto: "Achou o lugar, mas não a rua" },
      { nome: "Sem resposta guardada", valor: d.aguardandoGps, texto: "Não dá para saber o que houve" },
    ] as Numero[],
    depois: [
      { nome: "Digitaram depois do problema", valor: d.recuperaramNoManual, texto: "O GPS não ajudou, mas o cliente continuou" },
      { nome: "Trocaram a sugestão", valor: d.alterouSugestao, texto: "Confirmaram um endereço diferente do sugerido" },
      { nome: "GPS em até 3 segundos", valor: d.gpsAte3s, texto: "Foi rápido" },
      { nome: "GPS em mais de 3 segundos", valor: d.gpsAcima3s, texto: "Demorou um pouco" },
    ] as Numero[],
    dias: c.series.map((s) => ({ nome: `${s.dia.slice(8)}/${s.dia.slice(5, 7)}`, tentaram: s.tentaram, acharam: s.gpsEncontrado })),
  };
}
