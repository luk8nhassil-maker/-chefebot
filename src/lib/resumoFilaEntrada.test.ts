import { describe, expect, it } from "vitest";
import { resumirFilaEntrada, resumirMovimento, type DadosFilaEntrada } from "./resumoFilaEntrada";

const agora = Date.UTC(2027, 0, 1, 23, 30);
const min = 60_000;
type Muda = Partial<Omit<DadosFilaEntrada, "queue">> & { queue?: Partial<DadosFilaEntrada["queue"]> };
const dados = ({ queue, ...resto }: Muda = {}): DadosFilaEntrada => ({
  checkedAt: agora, rollout: "allowlist", allowedPhoneCount: 1, active: true, agendaRecuperacao: "ok",
  trafego: { desde: Date.UTC(2026, 11, 30, 15), fuso: "America/Sao_Paulo", dias: [], total7d: 0, picoHora: null, picoMinuto: null, coberturaDias: 2, suficienteParaRepresentatividade: false, observacao: "" },
  ...resto,
  queue: { pending: 0, inFlight: 0, queuedTotal: 7, doneTotal: 7, ambiguousTotal: 0, unresolved: 0, lastWorkerAt: agora - 2 * min, ...queue },
});

describe("resumirFilaEntrada", () => {
  it("fica verde só com tudo conferido e diz que a fila vale para poucos", () => {
    const r = resumirFilaEntrada(dados());
    expect(r).toMatchObject({ nivel: "ok", titulo: "Tudo certo: nenhuma mensagem parada", acao: null });
    expect(r.itens.at(-1)?.texto).toContain("Só 1 número escolhido");
  });
  it.each<[string, Muda, string, string]>([
    ["esperando com conferência recente", { queue: { pending: 1, queuedTotal: 8 } }, "atencao", "Tem 1 mensagem esperando"],
    ["parada sem conferência", { queue: { pending: 2, queuedTotal: 9, lastWorkerAt: agora - 40 * min } }, "problema", "Tem 2 mensagens paradas sem o robô ler"],
    ["resultado incerto", { queue: { ambiguousTotal: 1 } }, "problema", "O sistema ficou em dúvida sobre 1 mensagem"],
    ["conta que não fecha", { queue: { doneTotal: 5 } }, "problema", "A conta das mensagens não fecha"],
    ["agenda ausente", { agendaRecuperacao: "ausente" }, "problema", "A conferência automática não está certa"],
    ["agenda sem leitura", { agendaRecuperacao: "indisponivel" }, "atencao", "Não consegui conferir tudo"],
    ["conferência nunca vista", { queue: { lastWorkerAt: 0 } }, "atencao", "A conferência automática está atrasada"],
    ["horário no futuro não vale", { queue: { lastWorkerAt: agora + min } }, "atencao", "A conferência automática está atrasada"],
    ["desligada", { active: false }, "problema", "A fila está desligada"],
    ["sem nenhuma mensagem", { queue: { queuedTotal: 0, doneTotal: 0 } }, "atencao", "Nenhuma mensagem passou pela fila ainda"],
  ])("%s não fica verde", (_, muda, nivel, titulo) => {
    expect(resumirFilaEntrada(dados(muda))).toMatchObject({ nivel, titulo });
  });
});

describe("resumirMovimento", () => {
  const horas = (h: number, n: number) => Array.from({ length: 24 }, (_, i) => (i === h ? n : 0));
  const dia = (data: string, h = 0, n = 0) => ({ data, total: n, picoMinuto: 0, picoMinutoEm: null, horas: horas(h, n) });
  it("mostra o mais novo primeiro e não chama de zero o dia em que ainda não contava", () => {
    const m = resumirMovimento({
      ...dados().trafego, total7d: 522,
      dias: [dia("2026-12-29"), dia("2026-12-30", 19, 502), dia("2026-12-31"), dia("2027-01-01", 18, 20)],
      picoHora: { data: "2026-12-30", hora: 19, mensagens: 502 }, picoMinuto: { quando: "2026-12-30 19:07", mensagens: 31 },
    });
    expect(m.dias.map((d) => [d.nome, d.valor])).toEqual([["Hoje", 20], ["Ontem", 0], ["qua, 30/12", 502], ["ter, 29/12", null]]);
    expect(m.horaCheia).toBe("30/12, das 19h às 20h: 502 mensagens");
    expect(m.minutoCheio).toBe("30/12, às 19h07: 31 mensagens");
    expect(m.horasHoje).toEqual([{ nome: "18h às 19h", valor: 20 }]);
  });
});
