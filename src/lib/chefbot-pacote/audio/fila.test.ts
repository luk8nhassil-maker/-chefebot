import { describe, expect, it } from "vitest";
import { FilaTranscricao, type JobTranscricao } from "./fila";
import { CacheTranscricao, chaveAudio, hashConteudoAudio } from "./dedupe";

function esperar(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

describe("FilaTranscricao — um áudio por vez", () => {
  it("processa em ordem, nunca dois ao mesmo tempo", async () => {
    let rodando = 0;
    let maxRodando = 0;
    const ordem: string[] = [];
    const fila = new FilaTranscricao<string, string>(
      async (job: JobTranscricao<string>) => {
        rodando++;
        maxRodando = Math.max(maxRodando, rodando);
        await esperar(10);
        ordem.push(job.carga);
        rodando--;
        return job.carga.toUpperCase();
      },
      { maxFila: 20, prazoPorJobMs: 1000 },
    );
    const a = fila.enfileirar({ chave: "a", conversaId: "1", carga: "a" }, 0);
    const b = fila.enfileirar({ chave: "b", conversaId: "2", carga: "b" }, 0);
    const c = fila.enfileirar({ chave: "c", conversaId: "3", carga: "c" }, 0);
    expect(a.entrada).toEqual({ aceito: true, posicao: 1 });
    expect(b.entrada).toEqual({ aceito: true, posicao: 2 });
    const desfechos = await Promise.all([a.desfecho, b.desfecho, c.desfecho]);
    expect(ordem).toEqual(["a", "b", "c"]);
    expect(maxRodando).toBe(1);
    expect(desfechos[0]).toEqual({ tipo: "concluido", resultado: "A" });
  });

  it("mesmo áudio não entra duas vezes; fila cheia rejeita", async () => {
    const fila = new FilaTranscricao<string, string>(
      async () => {
        await esperar(20);
        return "ok";
      },
      { maxFila: 2, prazoPorJobMs: 1000 },
    );
    fila.enfileirar({ chave: "x", conversaId: "1", carga: "x" }, 0);
    expect(fila.enfileirar({ chave: "x", conversaId: "1", carga: "x" }, 0).entrada).toEqual({
      aceito: false,
      motivo: "duplicado",
      acaoReserva: "ignorar_reentrega",
    });
    fila.enfileirar({ chave: "y", conversaId: "2", carga: "y" }, 0);
    expect(fila.enfileirar({ chave: "z", conversaId: "3", carga: "z" }, 0).entrada).toEqual({
      aceito: false,
      motivo: "fila_cheia",
      acaoReserva: "pedir_texto_e_avisar_painel",
    });
    await esperar(60);
  });

  it("atendente respondeu cancela pendente e descarta o que está rodando", async () => {
    const fila = new FilaTranscricao<string, string>(
      async (job) => {
        await esperar(15);
        return job.carga;
      },
      { maxFila: 20, prazoPorJobMs: 1000 },
    );
    const rodando = fila.enfileirar({ chave: "a", conversaId: "cliente1", carga: "a" }, 0);
    const pendente = fila.enfileirar({ chave: "b", conversaId: "cliente1", carga: "b" }, 0);
    const outro = fila.enfileirar({ chave: "c", conversaId: "cliente2", carga: "c" }, 0);
    const cancelados = fila.cancelarPorConversa("cliente1");
    expect(cancelados).toBe(2);
    expect(await pendente.desfecho).toEqual({ tipo: "cancelado" });
    expect(await rodando.desfecho).toEqual({ tipo: "cancelado" });
    expect(await outro.desfecho).toEqual({ tipo: "concluido", resultado: "c" });
  });

  it("prazo estourado não trava a fila", async () => {
    const fila = new FilaTranscricao<string, string>(
      async (job) => {
        await esperar(job.carga === "lento" ? 50 : 1);
        return job.carga;
      },
      { maxFila: 20, prazoPorJobMs: 10 },
    );
    const lento = fila.enfileirar({ chave: "l", conversaId: "1", carga: "lento" }, 0);
    const rapido = fila.enfileirar({ chave: "r", conversaId: "2", carga: "rapido" }, 0);
    expect(await lento.desfecho).toEqual({ tipo: "prazo_estourado" });
    expect(await rapido.desfecho).toEqual({ tipo: "concluido", resultado: "rapido" });
  });
});

describe("dedupe — hash/id e cache 24h", () => {
  it("hash é estável e muda com o conteúdo", () => {
    expect(hashConteudoAudio("audio-abc")).toBe(hashConteudoAudio("audio-abc"));
    expect(hashConteudoAudio("audio-abc")).not.toBe(hashConteudoAudio("audio-xyz"));
  });

  it("chave prefere hash, cai para id, null sem identificação", () => {
    expect(chaveAudio("m1", "h1")).toBe("audio:hash:h1");
    expect(chaveAudio("m1", null)).toBe("audio:id:m1");
    expect(chaveAudio(null, null)).toBeNull();
  });

  it("cache expira depois do TTL", () => {
    const cache = new CacheTranscricao(1000);
    cache.guardar("k", { texto: "oi", confianca: 0.9, modelo: "base" }, 0);
    expect(cache.buscar("k", 500)?.texto).toBe("oi");
    expect(cache.buscar("k", 1500)).toBeNull();
    expect(cache.tamanho).toBe(0);
  });
});
