import { describe, expect, test, vi } from "vitest";
import { criarRitmoPainel, lojaParada } from "./ritmoPainel";

const config = { horaAbertura: 18, horaFechamento: 22 };
const as = (hora: string) => Date.parse(`2027-01-02T${hora}:00-03:00`);

async function montar(hora: string, lerConfig = vi.fn(async () => config as typeof config | null)) {
  let agora = as(hora);
  const ritmo = criarRitmoPainel(lerConfig, () => agora);
  expect(ritmo.emRitmoLento()).toBe(false); // horário ainda desconhecido
  await Promise.resolve(); await Promise.resolve();
  return { ritmo, lerConfig, avancar: (ms: number) => { agora += ms; } };
}

describe("modo econômico do painel", () => {
  test("só considera parada bem fora do horário", () => {
    for (const aberta of ["17:31", "18:00", "20:00", "21:59", "22:59"]) expect(lojaParada(config, as(aberta))).toBe(false);
    for (const fechada of ["03:00", "12:00", "17:29", "23:01"]) expect(lojaParada(config, as(fechada))).toBe(true);
    expect(lojaParada(null, as("12:00"))).toBe(false);
  });

  test("loja aberta mantém o ritmo normal em todos os disparos", async () => {
    const { ritmo, avancar } = await montar("20:00");
    const consultar = ritmo.criarFiltro();
    for (let i = 0; i < 20; i++) { avancar(2_000); expect(consultar()).toBe(true); }
  });

  test("loja fechada consulta a cada 30 segundos", async () => {
    const { ritmo, avancar } = await montar("03:00");
    const consultar = ritmo.criarFiltro();
    let consultas = 0;
    for (let i = 0; i < 60; i++) { avancar(2_000); if (consultar()) consultas++; }
    expect(consultas).toBe(4);
  });

  test("pedido mexido com a loja fechada devolve o ritmo normal por 10 minutos", async () => {
    const { ritmo, avancar } = await montar("12:00");
    expect(ritmo.emRitmoLento()).toBe(true);
    ritmo.registrarAtividade();
    expect(ritmo.emRitmoLento()).toBe(false);
    avancar(10 * 60_000);
    expect(ritmo.emRitmoLento()).toBe(true);
  });

  test("abrir fora de hora volta ao normal em até um minuto", async () => {
    let atual = config;
    const { ritmo, avancar } = await montar("13:00", vi.fn(async () => atual));
    expect(ritmo.emRitmoLento()).toBe(true);
    atual = { horaAbertura: 13, horaFechamento: 22 };
    avancar(60_000);
    ritmo.emRitmoLento();
    await Promise.resolve(); await Promise.resolve();
    expect(ritmo.emRitmoLento()).toBe(false);
  });

  test("erro ao ler o horário mantém o ritmo normal", async () => {
    const { ritmo } = await montar("03:00", vi.fn(async () => { throw new Error("fora"); }));
    expect(ritmo.emRitmoLento()).toBe(false);
  });
});
