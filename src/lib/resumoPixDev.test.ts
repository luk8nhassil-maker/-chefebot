import { expect, it } from "vitest";
import { duracao, resumirPix } from "./resumoPixDev";
import type { PainelPixDashboard } from "./pixDashboardMetricas";

const painel = (muda: Partial<PainelPixDashboard> = {}): PainelPixDashboard => ({
  geradoEm: "2027-01-02T00:00:00Z", metricasTemporaisDesde: "",
  resumo: { encontrados: 170, confirmados: 162, pendentes: 1, expirados: 4, taxaConfirmacao: 0.953 },
  origem: { webhook: 110, manual: 52, identificadasPeloSentinelaUltimos30Dias: 9 },
  latencia: { amostras: 162, mediaMs: 1, p50Ms: 41_000, p95Ms: 600_000, p99Ms: 1, faixas: { ate5s: 0, de5a10s: 1, de10a30s: 40, de30sa2min: 90, acimaDe2min: 31 } },
  eficiencia: { mensagensQstashPublicadas: 1, consultasRealizadas: 5, consultasEvitadas: 2, mensagensAntigasIgnoradas: 1, mensagensDuplicadasIgnoradas: 1, consultasCoalescidas: 3, bloqueiosCooldownUltimos30Dias: 0, bloqueiosRateLimitUltimos30Dias: 0, bloqueiosProximaConsultaUltimos30Dias: 0, bloqueiosLockUltimos30Dias: 0, proporcaoConsultaPorMensagem: null },
  saude: { timeout: 0, rateLimited: 0, locksRecuperados: 0, ultimoEvento: null, ultimaConfirmacaoAutomatica: null },
  series: [], ...muda,
});

it("resume pagamentos e conta o que sobrou como cancelado", () => {
  const r = resumirPix(painel());
  expect(r.titulo).toBe("162 de 170 Pix foram pagos");
  expect(r.frase).toBe("1 cliente ainda está no prazo para pagar.");
  expect(r.situacao.map((s) => s.valor)).toEqual([162, 1, 4, 3]);
  expect(r.situacao.filter((s) => s.perda).map((s) => s.nome)).toEqual(["Cancelados"]);
});
it("quem confirmou vem do maior para o menor, sem contar duas vezes a conferência", () => {
  expect(resumirPix(painel()).origem.map((o) => [o.nome, o.valor])).toEqual([["Na hora, sozinho", 110], ["Na mão, pela equipe", 52]]);
});
it("sem Pix e sem tempos não inventa número", () => {
  const r = resumirPix(painel({ resumo: { encontrados: 0, confirmados: 0, pendentes: 0, expirados: 0, taxaConfirmacao: null }, latencia: { amostras: 0, mediaMs: null, p50Ms: null, p95Ms: null, p99Ms: null, faixas: { ate5s: 0, de5a10s: 0, de10a30s: 0, de30sa2min: 0, acimaDe2min: 0 } } }));
  expect(r.titulo).toBe("Nenhum Pix na lista de pedidos");
  expect(r.tempo).toBeNull();
  expect(r.situacao.some((s) => s.perda)).toBe(false);
});
it("duração em palavras", () => {
  expect([300, 1000, 41_000, 95_000, 600_000, 3_660_000].map(duracao)).toEqual(["menos de 1 segundo", "1 segundo", "41 segundos", "1 minuto e 35 segundos", "10 minutos", "1 hora e 1 minuto"]);
});
