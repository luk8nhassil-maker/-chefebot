import { describe, expect, it, vi } from "vitest";
import { areasMapaSeed } from "../../editorAreasMapaSeed";
import { inside } from "../../delivery-local-fixtures/geo.mjs";
import {
  avaliarBairroTexto,
  avaliarConfirmacaoCandidato,
  avaliarPonto,
  decidirAtualizacaoAoVivo,
  montarCobertura,
  posicaoAoVivoExpirada,
  responderMapaEntrega,
  TTL_AO_VIVO_MS,
  type BairroTaxa,
  type FonteMapaEntrega,
  type MapaEntregaPublicado,
} from "./index";

// Catálogo vigente de mentira (mesmos valores do menu base + sem contorno).
const catalogo: BairroTaxa[] = [
  { name: "Centro", fee: 3 },
  { name: "Tucum", fee: 3 },
  { name: "Santo Antonio", fee: 5 },
  { name: "Proximo ao posto Recreio", fee: 20 },
  { name: "Santa Luzia", fee: 4 },
  { name: "Ville", fee: 5 },
];

// Mapa publicado inicial: taxaDoCatalogo=true (igual projetarMapaPublicado).
const mapaInicial: MapaEntregaPublicado = {
  versao: 955,
  removidos: [],
  areas: areasMapaSeed.map((a) => ({ ...a, chave: a.bairro, taxaDoCatalogo: true })),
};

const cobertura = montarCobertura(mapaInicial, catalogo);
const fonteOk = (mapa: MapaEntregaPublicado = mapaInicial): FonteMapaEntrega => ({
  lerMapaPublicado: async () => mapa,
  lerCatalogoVigente: async () => catalogo,
});
const LINK = "https://chefedapizza.com.br/cardapio?c=a7k2";
const ctx = { linkCardapioComCodigo: LINK, tempoEntregaGeral: "40-60 minutos" };

function pontoDentro(bairro: string): { lat: number; lon: number } {
  const area = areasMapaSeed.find((a) => a.bairro === bairro)!;
  const lats = area.points.map((p) => p.lat);
  const lons = area.points.map((p) => p.lon);
  for (let i = 1; i < 64; i++) {
    for (let j = 1; j < 64; j++) {
      const lat = Math.min(...lats) + ((Math.max(...lats) - Math.min(...lats)) * i) / 64;
      const lon = Math.min(...lons) + ((Math.max(...lons) - Math.min(...lons)) * j) / 64;
      // longe da divisa: vizinhos a ~55 m também dentro
      const d = 0.0005;
      if (
        inside({ lat, lon }, area.points) &&
        inside({ lat: lat + d, lon }, area.points) &&
        inside({ lat: lat - d, lon }, area.points) &&
        inside({ lat, lon: lon + d }, area.points) &&
        inside({ lat, lon: lon - d }, area.points)
      ) {
        return { lat, lon };
      }
    }
  }
  throw new Error(`sem ponto interno para ${bairro}`);
}

describe("fonte única (mapa publicado + catálogo vigente)", () => {
  it("taxa é a do checkout: catálogo manda quando taxaDoCatalogo, mapa manda quando republicou", () => {
    expect(cobertura.bairros.find((b) => b.nome === "Santa Luzia")?.taxa).toBe(4);
    const republicado: MapaEntregaPublicado = {
      versao: 956,
      removidos: [],
      areas: mapaInicial.areas.map((a) =>
        a.bairro === "Centro" ? { ...a, fee: 9, taxaDoCatalogo: false } : a,
      ),
    };
    const nova = montarCobertura(republicado, catalogo);
    expect(nova.versaoMapa).toBe(956);
    expect(nova.bairros.find((b) => b.nome === "Centro")?.taxa).toBe(9);
  });

  it("Santo Antônio e Posto Recreio entram pela lista, sem contorno", () => {
    for (const nome of ["Santo Antonio", "Proximo ao posto Recreio"]) {
      const b = cobertura.bairros.find((x) => x.nome === nome)!;
      expect(b.temContorno).toBe(false);
      expect(b.pontos).toBeNull();
    }
    expect(cobertura.bairros.find((b) => b.nome === "Centro")?.temContorno).toBe(true);
  });

  it("bairro removido no mapa sai da cobertura", () => {
    const semCentro = montarCobertura({ ...mapaInicial, removidos: ["Centro"] }, catalogo);
    expect(semCentro.bairros.some((b) => b.nome === "Centro")).toBe(false);
    expect(avaliarBairroTexto("Centro", semCentro).tipo).toBe("fora");
  });

  it("atualização imediata: segunda pergunta já lê a taxa nova (sem cache)", async () => {
    let mapa = mapaInicial;
    const fonte: FonteMapaEntrega = {
      lerMapaPublicado: async () => mapa,
      lerCatalogoVigente: async () => catalogo,
    };
    const antes = await responderMapaEntrega({ tipo: "bairro_texto", texto: "Centro" }, fonte, ctx);
    expect(antes.mensagem).toContain("R$ 3,00");
    mapa = {
      versao: 957,
      removidos: [],
      areas: mapaInicial.areas.map((a) =>
        a.bairro === "Centro" ? { ...a, fee: 9, taxaDoCatalogo: false } : a,
      ),
    };
    const depois = await responderMapaEntrega({ tipo: "bairro_texto", texto: "Centro" }, fonte, ctx);
    expect(depois.mensagem).toContain("R$ 9,00");
    expect(depois.versaoMapa).toBe(957);
  });

  it("falha do mapa não inventa cobertura: chama atendente, sem taxa e sem link", async () => {
    const fonteQuebrada: FonteMapaEntrega = {
      lerMapaPublicado: async () => { throw new Error("redis fora"); },
      lerCatalogoVigente: async () => catalogo,
    };
    const d = await responderMapaEntrega({ tipo: "bairro_texto", texto: "Centro" }, fonteQuebrada, ctx);
    expect(d.acao).toBe("chamar_atendente");
    expect(d.avisarAtendente).toBeTruthy();
    expect(d.mensagem).not.toContain("R$");
    expect(d.mensagem).not.toContain(LINK);
    expect(d.linkIncluido).toBe(false);
  });

  it("mapa malformado também é falha, não cobertura inventada", async () => {
    const fonte = fonteOk({ versao: 1, removidos: [], areas: [{ bairro: "X", chave: "X", fee: -1, points: [] }] } as MapaEntregaPublicado);
    const d = await responderMapaEntrega({ tipo: "bairro_texto", texto: "Centro" }, fonte, ctx);
    expect(d.acao).toBe("chamar_atendente");
  });
});

describe("bairro em texto", () => {
  it("exato com caixa/acento/pergunta: entrega + taxa + link com código + tempo geral", async () => {
    const d = await responderMapaEntrega(
      { tipo: "bairro_texto", texto: "Vocês entregam no CENTRO?" }, fonteOk(), ctx,
    );
    expect(d.acao).toBe("responder");
    expect(d.mensagem).toContain("entregamos no bairro *Centro*");
    expect(d.mensagem).toContain("R$ 3,00");
    expect(d.mensagem).toContain("40-60 minutos");
    expect(d.mensagem).toContain(LINK);
    expect(d.linkIncluido).toBe(true);
  });

  it("sem acento: 'santa luzia' acha Santa Luzia com a taxa do catálogo", () => {
    const r = avaliarBairroTexto("entrega em santa luzia?", cobertura);
    expect(r).toMatchObject({ tipo: "atendido", via: "nome" });
    if (r.tipo === "atendido") expect(r.bairro.taxa).toBe(4);
  });

  it("aliases: Ville, Jerumenha e Posto Recreio", () => {
    const ville = avaliarBairroTexto("moro no Ville", cobertura);
    expect(ville).toMatchObject({ tipo: "atendido", via: "alias" });
    if (ville.tipo === "atendido") {
      expect(ville.bairro.nome).toBe("Residencial Ville");
      expect(ville.bairro.taxa).toBe(5);
    }
    const jeru = avaliarBairroTexto("Jerumenha", cobertura);
    if (jeru.tipo === "atendido") expect(jeru.bairro.nome).toBe("Gerumenha");
    else throw new Error("Jerumenha deveria ser atendido");
    const posto = avaliarBairroTexto("perto do posto recreio", cobertura);
    if (posto.tipo === "atendido") {
      expect(posto.bairro.nome).toBe("Proximo ao posto Recreio");
      expect(posto.bairro.taxa).toBe(20);
      expect(posto.bairro.temContorno).toBe(false);
    } else throw new Error("Posto Recreio deveria ser atendido pela lista");
  });

  it("Santo Antônio com acento responde pela lista, sem fingir contorno", async () => {
    const d = await responderMapaEntrega(
      { tipo: "bairro_texto", texto: "entregam no Santo Antônio?" }, fonteOk(), ctx,
    );
    expect(d.mensagem).toContain("R$ 5,00");
    expect(d.resultadoBairro).toMatchObject({ tipo: "atendido" });
    if (d.resultadoBairro?.tipo === "atendido") {
      expect(d.resultadoBairro.bairro.temContorno).toBe(false);
    }
  });

  it("erro de digitação confirma candidato ANTES da taxa", async () => {
    const d = await responderMapaEntrega(
      { tipo: "bairro_texto", texto: "centroo" }, fonteOk(), ctx,
    );
    expect(d.acao).toBe("perguntar");
    expect(d.candidatoPendente).toBe("Centro");
    expect(d.mensagem).toContain("Centro");
    expect(d.mensagem).not.toContain("R$");
    expect(d.linkIncluido).toBe(false);
  });

  it("confirmação 'sim' libera bairro+taxa; 'não' volta a perguntar sem taxa", async () => {
    const sim = await responderMapaEntrega(
      { tipo: "confirmacao_candidato", texto: "sim", candidato: "Centro" }, fonteOk(), ctx,
    );
    expect(sim.mensagem).toContain("R$ 3,00");
    const nao = await responderMapaEntrega(
      { tipo: "confirmacao_candidato", texto: "não", candidato: "Centro" }, fonteOk(), ctx,
    );
    expect(nao.acao).toBe("perguntar");
    expect(nao.mensagem).not.toContain("R$");
    expect(avaliarConfirmacaoCandidato("Tucum", "Centro", cobertura))
      .toMatchObject({ tipo: "atendido" });
  });

  it("nome parcial ('santa') confirma, não aplica direto", () => {
    expect(avaliarBairroTexto("santa", cobertura))
      .toMatchObject({ tipo: "confirmar_candidato" });
  });

  it("ambíguo pergunta qual, sem chutar nem taxa", async () => {
    const dois = montarCobertura(
      {
        versao: 1, removidos: [],
        areas: mapaInicial.areas.filter((a) => a.bairro === "Centro"),
      },
      [{ name: "Vila Nova", fee: 5 }, { name: "Vila Novo", fee: 6 }],
    );
    const r = avaliarBairroTexto("vila novi", dois);
    expect(r.tipo).toBe("ambiguo");
  });

  it("bairro fora da lista: não entrega + retirada/atendente, sem link", async () => {
    const d = await responderMapaEntrega(
      { tipo: "bairro_texto", texto: "entregam no Jardim Azul?" }, fonteOk(), ctx,
    );
    expect(d.resultadoBairro?.tipo).toBe("fora");
    expect(d.mensagem).toContain("não entrega");
    expect(d.opcoes).toEqual(["retirada", "atendente"]);
    expect(d.linkIncluido).toBe(false);
  });

  it("sem bairro identificável pergunta bairro/localização", async () => {
    const d = await responderMapaEntrega(
      { tipo: "bairro_texto", texto: "vocês entregam?" }, fonteOk(), ctx,
    );
    expect(d.acao).toBe("perguntar");
    expect(d.mensagem).toContain("bairro");
  });
});

describe("localização compartilhada (ponto no polígono)", () => {
  it("dentro: bairro + taxa vigente + link", async () => {
    const p = pontoDentro("Centro");
    const d = await responderMapaEntrega(
      { tipo: "localizacao", ponto: { ...p, precisao: 10, origem: "gps" } }, fonteOk(), ctx,
    );
    expect(d.resultadoPonto?.tipo).toBe("dentro");
    expect(d.mensagem).toContain("Centro");
    expect(d.mensagem).toContain("R$ 3,00");
    expect(d.linkIncluido).toBe(true);
  });

  it("pino de mapa sem precisão usa margem fixa (igual checkout) e confirma", () => {
    const p = pontoDentro("Tucum");
    const r = avaliarPonto({ ...p, origem: "mapa" }, cobertura);
    expect(r.tipo).toBe("dentro");
    if (r.tipo === "dentro") expect(r.bairro.nome).toBe("Tucum");
  });

  it("divisa: ponto no vértice não promete entrega nem taxa, chama atendente", async () => {
    const vertice = areasMapaSeed.find((a) => a.bairro === "Centro")!.points[0];
    const d = await responderMapaEntrega(
      { tipo: "localizacao", ponto: { ...vertice, precisao: 10, origem: "gps" } }, fonteOk(), ctx,
    );
    expect(d.resultadoPonto).toMatchObject({ tipo: "divisa_ou_incerto", motivo: "divisa" });
    expect(d.acao).toBe("chamar_atendente");
    expect(d.mensagem).not.toContain("R$");
    expect(d.linkIncluido).toBe(false);
  });

  it("precisão GPS fraca (>35 m) ou ausente: incerto, não promete", () => {
    const p = pontoDentro("Centro");
    expect(avaliarPonto({ ...p, precisao: 80, origem: "gps" }, cobertura))
      .toMatchObject({ tipo: "divisa_ou_incerto", motivo: "precisao_baixa" });
    expect(avaliarPonto({ ...p, origem: "gps" }, cobertura))
      .toMatchObject({ tipo: "divisa_ou_incerto", motivo: "sem_precisao" });
  });

  it("fora dos polígonos mas na cidade: pergunta o bairro (pode ser sem contorno)", async () => {
    const d = await responderMapaEntrega(
      { tipo: "localizacao", ponto: { lat: -4.16, lon: -44.37, precisao: 10, origem: "gps" } },
      fonteOk(), ctx,
    );
    expect(d.resultadoPonto?.tipo).toBe("fora_dos_poligonos");
    expect(d.acao).toBe("perguntar");
    expect(d.mensagem).toContain("bairro");
    expect(d.mensagem).not.toContain("R$");
  });

  it("longe da cidade: não entrega + retirada/atendente", async () => {
    const d = await responderMapaEntrega(
      { tipo: "localizacao", ponto: { lat: -23.55, lon: -46.63, precisao: 10, origem: "gps" } },
      fonteOk(), ctx,
    );
    expect(d.resultadoPonto?.tipo).toBe("fora_definitivo");
    expect(d.opcoes).toEqual(["retirada", "atendente"]);
  });

  it("coordenada inválida pede bairro/localização de novo", () => {
    expect(avaliarPonto({ lat: Number.NaN, lon: 0 }, cobertura).tipo).toBe("invalido");
  });
});

describe("localização ao vivo econômica", () => {
  const base = { lat: -4.21, lon: -44.45 };
  it("primeira guarda e responde uma vez; seguintes não respondem", () => {
    const d1 = decidirAtualizacaoAoVivo(null, base, 1_000);
    expect(d1).toMatchObject({ acao: "guardar", responderCliente: true, motivo: "primeira" });
    const d2 = decidirAtualizacaoAoVivo(d1.posicao, base, 1_000 + 61_000);
    expect(d2).toMatchObject({ acao: "guardar", responderCliente: false, motivo: "intervalo" });
  });

  it("antes de 1 min e sem andar 100 m: ignora e mantém a última", () => {
    const atual = { ...base, atualizadoEm: 0 };
    const d = decidirAtualizacaoAoVivo(atual, { lat: -4.2101, lon: -44.4501 }, 30_000);
    expect(d).toMatchObject({ acao: "ignorar", motivo: "cedo_demais" });
    expect(d.posicao).toBe(atual);
  });

  it("andou mais de 100 m depois do piso de 30 s: atualiza antes de 1 min, sobrescrevendo", () => {
    const atual = { ...base, atualizadoEm: 0 };
    const d = decidirAtualizacaoAoVivo(atual, { lat: -4.212, lon: -44.45 }, 31_000);
    expect(d).toMatchObject({ acao: "guardar", motivo: "deslocamento", responderCliente: false });
    expect(d.posicao?.lat).toBe(-4.212);
  });

  it("parar de compartilhar ou entregar apaga a posição", () => {
    const atual = { ...base, atualizadoEm: 0 };
    expect(decidirAtualizacaoAoVivo(atual, null, 5_000, "parou"))
      .toMatchObject({ acao: "apagar", posicao: null });
    expect(decidirAtualizacaoAoVivo(atual, null, 5_000, "entregue"))
      .toMatchObject({ acao: "apagar", posicao: null });
  });
});

describe("endereço/CEP e tempo", () => {
  it("rua sozinha não prova cobertura: pede bairro ou localização", async () => {
    const d = await responderMapaEntrega(
      { tipo: "endereco_ou_cep", texto: "Rua das Flores, 123" }, fonteOk(), ctx,
    );
    expect(d.acao).toBe("perguntar");
    expect(d.mensagem).toContain("bairro");
    expect(d.mensagem).not.toContain("R$");
  });

  it("CEP sozinho também pede bairro ou localização", async () => {
    const d = await responderMapaEntrega(
      { tipo: "endereco_ou_cep", texto: "meu cep é 65400-000" }, fonteOk(), ctx,
    );
    expect(d.acao).toBe("perguntar");
    expect(d.linkIncluido).toBe(false);
  });

  it("endereço com bairro junto vale pelo bairro", async () => {
    const d = await responderMapaEntrega(
      { tipo: "endereco_ou_cep", texto: "Rua das Flores, 123, Centro" }, fonteOk(), ctx,
    );
    expect(d.mensagem).toContain("R$ 3,00");
  });

  it("tempo só o geral configurado, nunca por bairro", async () => {
    const d = await responderMapaEntrega(
      { tipo: "pergunta_tempo", texto: "quanto tempo pro Tucum?" }, fonteOk(), ctx,
    );
    expect(d.mensagem).toContain("40-60 minutos");
    expect(d.mensagem).toContain("geral");
  });

  it("sem tempo geral configurado não inventa: chama atendente", async () => {
    const d = await responderMapaEntrega(
      { tipo: "pergunta_tempo" }, fonteOk(), { linkCardapioComCodigo: LINK },
    );
    expect(d.acao).toBe("chamar_atendente");
    expect(d.mensagem).not.toMatch(/\d+\s*min/);
  });
});

describe("ganchos de prioridade (mandam antes do mapa)", () => {
  it("bloqueado, atendente e cozinha/entrega: silêncio, sem ler o mapa", async () => {
    const ler = vi.fn(async () => mapaInicial);
    const fonte: FonteMapaEntrega = { lerMapaPublicado: ler, lerCatalogoVigente: async () => catalogo };
    for (const gate of [
      { numeroBloqueado: true },
      { atendenteAssumiu: true },
      { pedidoEmCozinhaOuEntrega: true },
    ]) {
      const d = await responderMapaEntrega(
        { tipo: "bairro_texto", texto: "Centro" }, fonte, { ...ctx, ...gate },
      );
      expect(d.acao).toBe("silencio");
      expect(d.mensagem).toBeNull();
      expect(d.linkIncluido).toBe(false);
    }
    expect(ler).not.toHaveBeenCalled();
  });

  it("fechado avisa uma vez (chaveDedupe), sem link e sem taxa", async () => {
    const d = await responderMapaEntrega(
      { tipo: "bairro_texto", texto: "Centro" }, fonteOk(), { ...ctx, lojaFechada: true },
    );
    expect(d.mensagem).toContain("fechado");
    expect(d.chaveDedupe).toBe("loja_fechada");
    expect(d.mensagem).not.toContain(LINK);
    expect(d.mensagem).not.toContain("R$");
  });

  it("atendente manda antes de fechado e de falha do mapa", async () => {
    const fonteQuebrada: FonteMapaEntrega = {
      lerMapaPublicado: async () => { throw new Error("redis fora"); },
      lerCatalogoVigente: async () => catalogo,
    };
    const d = await responderMapaEntrega(
      { tipo: "localizacao", ponto: { lat: -4.21, lon: -44.45, precisao: 10 } },
      fonteQuebrada,
      { ...ctx, atendenteAssumiu: true, lojaFechada: true },
    );
    expect(d.acao).toBe("silencio");
  });
});

describe("correções da auditoria (negação/contexto, confirmação, rótulo, duplicada, nome curto, fonte, ao vivo)", () => {
  const semPromessa = (mensagem: string | null) => {
    expect(mensagem).not.toContain("R$");
    expect(mensagem).not.toContain(LINK);
  };

  it("negação/perto/rua não prometem bairro citado de passagem", async () => {
    for (const texto of [
      "não moro no Centro, moro no Jardim Azul",
      "moro perto do Centro, mas meu bairro é Jardim Azul",
      "Rua Centro, 123, bairro Jardim Azul",
    ]) {
      const d = await responderMapaEntrega({ tipo: "bairro_texto", texto }, fonteOk(), ctx);
      expect(d.resultadoBairro?.tipo).toBe("fora");
      expect(d.opcoes).toEqual(["retirada", "atendente"]);
      semPromessa(d.mensagem);
      expect(d.linkIncluido).toBe(false);
    }
    const negado = await responderMapaEntrega(
      { tipo: "bairro_texto", texto: "não é Centro não" }, fonteOk(), ctx,
    );
    expect(negado.acao).toBe("perguntar");
    semPromessa(negado.mensagem);

    const enderecoPerto = await responderMapaEntrega(
      { tipo: "endereco_ou_cep", texto: "Rua das Flores, 123, Jardim Azul, perto do Centro" },
      fonteOk(), ctx,
    );
    expect(enderecoPerto.acao).toBe("perguntar");
    semPromessa(enderecoPerto.mensagem);
    expect(enderecoPerto.linkIncluido).toBe(false);
  });

  it("dois bairros atendidos citados perguntam qual, sem taxa nem link", async () => {
    for (const texto of ["moro no Tucum, perto do Centro", "entregam no Tucum ou no Centro?"]) {
      const d = await responderMapaEntrega({ tipo: "bairro_texto", texto }, fonteOk(), ctx);
      expect(d.resultadoBairro?.tipo).toBe("ambiguo");
      expect(d.acao).toBe("perguntar");
      semPromessa(d.mensagem);
      expect(d.linkIncluido).toBe(false);
    }
    // Negar um e afirmar outro vale o afirmado.
    const afirmado = await responderMapaEntrega(
      { tipo: "bairro_texto", texto: "não moro no Centro, moro no Tucum" }, fonteOk(), ctx,
    );
    expect(afirmado.resultadoBairro).toMatchObject({ tipo: "atendido" });
    expect(afirmado.mensagem).toContain("Tucum");
  });

  it("'dr' de rua/título não é bairro; DR sozinho confirma sem taxa", async () => {
    const rua = await responderMapaEntrega(
      { tipo: "bairro_texto", texto: "moro na rua dr joao" }, fonteOk(), ctx,
    );
    expect(rua.acao).toBe("perguntar");
    semPromessa(rua.mensagem);
    const dr = await responderMapaEntrega(
      { tipo: "bairro_texto", texto: "moro no DR" }, fonteOk(), ctx,
    );
    expect(dr.resultadoBairro).toMatchObject({ tipo: "confirmar_candidato" });
    expect(dr.candidatoPendente).toBe("DR");
    semPromessa(dr.mensagem);
  });

  it("confirmação falada comum libera; 'não sei'/desconhecida pergunta de novo, nunca nega", async () => {
    for (const texto of [
      "é sim", "sim sim", "pode sim", "sim, é esse", "é esse aí", "isso aí",
      "ok", "beleza", "confirmado",
    ]) {
      const d = await responderMapaEntrega(
        { tipo: "confirmacao_candidato", texto, candidato: "Centro" }, fonteOk(), ctx,
      );
      expect(d.mensagem, texto).toContain("R$ 3,00");
    }
    for (const texto of ["não sei", "banana"]) {
      const d = await responderMapaEntrega(
        { tipo: "confirmacao_candidato", texto, candidato: "Centro" }, fonteOk(), ctx,
      );
      expect(d.acao, texto).toBe("perguntar");
      expect(d.candidatoPendente).toBe("Centro");
      expect(d.mensagem).not.toContain("não entrega");
      semPromessa(d.mensagem);
    }
    const correcaoFora = await responderMapaEntrega(
      { tipo: "confirmacao_candidato", texto: "moro no Jardim Azul", candidato: "Centro" },
      fonteOk(), ctx,
    );
    expect(correcaoFora.resultadoBairro?.tipo).toBe("fora");
  });

  it("rótulo renomeado no mapa mantém contorno e chave (igual ao checkout)", async () => {
    const renomeado: MapaEntregaPublicado = {
      versao: 958,
      removidos: [],
      areas: mapaInicial.areas.map((a) =>
        a.bairro === "Centro" ? { ...a, bairro: "Centro Novo", fee: 4, taxaDoCatalogo: false } : a,
      ),
    };
    const coberturaRenomeada = montarCobertura(renomeado, catalogo);
    const centroNovo = coberturaRenomeada.bairros.find((b) => b.nome === "Centro Novo")!;
    expect(centroNovo).toMatchObject({ taxa: 4, chave: "centro", temContorno: true });
    expect(centroNovo.pontos).not.toBeNull();

    const p = pontoDentro("Centro");
    const d = await responderMapaEntrega(
      { tipo: "localizacao", ponto: { ...p, precisao: 10, origem: "gps" } },
      fonteOk(renomeado), ctx,
    );
    expect(d.resultadoPonto?.tipo).toBe("dentro");
    expect(d.mensagem).toContain("Centro Novo");
    expect(d.mensagem).toContain("R$ 4,00");

    expect(avaliarBairroTexto("Centro", coberturaRenomeada)).toMatchObject({ tipo: "atendido" });
    expect(avaliarBairroTexto("Centro Novo", coberturaRenomeada)).toMatchObject({ tipo: "atendido" });
  });

  it("área duplicada por alias (Santos Antônio/Posto Recreio) é falha do mapa, não duas taxas", async () => {
    const poligonoCentro = mapaInicial.areas.find((a) => a.bairro === "Centro")!.points;
    for (const duplicada of [
      { bairro: "Santos Antônio", chave: "Santos Antônio", fee: 9, points: poligonoCentro },
      { bairro: "Posto Recreio", chave: "Posto Recreio", fee: 9, points: poligonoCentro },
    ]) {
      const mapa: MapaEntregaPublicado = {
        versao: 959, removidos: [], areas: [...mapaInicial.areas, duplicada],
      };
      expect(() => montarCobertura(mapa, catalogo)).toThrow();
      const d = await responderMapaEntrega(
        { tipo: "bairro_texto", texto: "Santo Antônio" }, fonteOk(mapa), ctx,
      );
      expect(d.acao).toBe("chamar_atendente");
      semPromessa(d.mensagem);
    }
  });

  it("nome curto falado confirma candidato sem taxa (são josé, bom tempo, recreio)", async () => {
    const casos: Array<[string, string, string]> = [
      ["são josé", "Povoado São José", "R$ 30,00"],
      ["bom tempo", "Entrada do bom tempo", "R$ 15,00"],
      ["recreio", "Proximo ao posto Recreio", "R$ 20,00"],
    ];
    for (const [texto, nome, taxa] of casos) {
      const d = await responderMapaEntrega({ tipo: "bairro_texto", texto }, fonteOk(), ctx);
      expect(d.resultadoBairro?.tipo, texto).toBe("confirmar_candidato");
      expect(d.candidatoPendente).toBe(nome);
      semPromessa(d.mensagem);
      const confirmado = await responderMapaEntrega(
        { tipo: "confirmacao_candidato", texto: "é sim", candidato: nome }, fonteOk(), ctx,
      );
      expect(confirmado.mensagem).toContain(taxa);
    }
  });

  it("validação da fonte espelha o checkout: vazio/janela/degenerado/3 casas/tipos/teto chamam atendente", async () => {
    const centro = mapaInicial.areas.find((a) => a.bairro === "Centro")!;
    const mapasRuins: unknown[] = [
      { versao: 1, removidos: [], areas: [] },
      { versao: 1, removidos: [], areas: [{ ...centro, points: [{ lat: 0, lon: 0 }, { lat: 0, lon: 1 }, { lat: 1, lon: 0 }] }] },
      { versao: 1, removidos: [], areas: [{ ...centro, points: [centro.points[0], centro.points[0], centro.points[0]] }] },
      { versao: 1, removidos: [], areas: mapaInicial.areas.map((a) => a.bairro === "Centro" ? { ...a, fee: 3.999, taxaDoCatalogo: false } : a) },
      { versao: 1, removidos: [], areas: mapaInicial.areas.map((a) => a.bairro === "Centro" ? { ...a, fee: 1001, taxaDoCatalogo: false } : a) },
      { versao: 1, removidos: [123], areas: mapaInicial.areas },
      { versao: 1, removidos: [], areas: [{ ...centro, chave: 123 }] },
    ];
    for (const mapa of mapasRuins) {
      const fonte: FonteMapaEntrega = {
        lerMapaPublicado: async () => mapa as MapaEntregaPublicado,
        lerCatalogoVigente: async () => catalogo,
      };
      const d = await responderMapaEntrega({ tipo: "bairro_texto", texto: "Centro" }, fonte, ctx);
      expect(d.acao).toBe("chamar_atendente");
      semPromessa(d.mensagem);
      expect(d.linkIncluido).toBe(false);
    }
    const catalogoRuim: FonteMapaEntrega = {
      lerMapaPublicado: async () => mapaInicial,
      lerCatalogoVigente: async () => [{ name: "Centro", fee: 3.999 }],
    };
    const d = await responderMapaEntrega({ tipo: "bairro_texto", texto: "Centro" }, catalogoRuim, ctx);
    expect(d.acao).toBe("chamar_atendente");
    semPromessa(d.mensagem);
  });

  it("ao vivo: restart não responde de novo, jitter não grava, precisão ruim não sobrescreve, 0,0 e TTL", () => {
    const base = { lat: -4.21, lon: -44.45 };
    const primeira = decidirAtualizacaoAoVivo(null, base, 0);
    expect(primeira.responderCliente).toBe(true);
    const parou = decidirAtualizacaoAoVivo(primeira.posicao, null, 1_000, "parou", {
      jaRespondeuCliente: primeira.jaRespondeuCliente,
    });
    const retomada = decidirAtualizacaoAoVivo(parou.posicao, base, 2_000, "posicao", {
      jaRespondeuCliente: parou.jaRespondeuCliente,
    });
    expect(retomada).toMatchObject({ acao: "guardar", responderCliente: false, motivo: "retomada" });

    // Jitter ±0,001° (~222 m) a cada 1 s: piso de tempo segura todas.
    let atual = { ...base, atualizadoEm: 0 };
    for (let i = 1; i <= 5; i++) {
      const d = decidirAtualizacaoAoVivo(
        atual, { lat: base.lat + (i % 2 ? 0.001 : -0.001), lon: base.lon }, i * 1_000,
      );
      expect(d.acao).toBe("ignorar");
      atual = d.posicao!;
    }

    const boa = { ...base, precisao: 5, atualizadoEm: 0 };
    const imprecisa = decidirAtualizacaoAoVivo(boa, { ...base, precisao: 5000 }, 61_000);
    expect(imprecisa).toMatchObject({ acao: "ignorar", motivo: "precisao_baixa" });
    expect(imprecisa.posicao).toBe(boa);

    expect(decidirAtualizacaoAoVivo(null, { lat: 0, lon: 0 }, 0))
      .toMatchObject({ acao: "ignorar", posicao: null, responderCliente: false, motivo: "invalida" });

    const velha = { ...base, atualizadoEm: 0 };
    expect(posicaoAoVivoExpirada(velha, TTL_AO_VIVO_MS + 1)).toBe(true);
    const seteDias = 7 * 24 * 60 * 60_000;
    expect(decidirAtualizacaoAoVivo(velha, base, seteDias))
      .toMatchObject({ acao: "guardar", responderCliente: false, motivo: "retomada" });
    expect(decidirAtualizacaoAoVivo(velha, null, seteDias))
      .toMatchObject({ acao: "apagar", posicao: null, motivo: "expirada" });
  });

  it("menores: tempo sem ler o mapa, endereço com bairro fora nega sem loop, texto gigante não trava", async () => {
    const ler = vi.fn(async (): Promise<MapaEntregaPublicado> => { throw new Error("redis fora"); });
    const fonteQuebrada: FonteMapaEntrega = {
      lerMapaPublicado: ler,
      lerCatalogoVigente: async () => catalogo,
    };
    const tempo = await responderMapaEntrega({ tipo: "pergunta_tempo" }, fonteQuebrada, ctx);
    expect(tempo.mensagem).toContain("40-60 minutos");
    expect(ler).not.toHaveBeenCalled();

    const enderecoFora = await responderMapaEntrega(
      { tipo: "endereco_ou_cep", texto: "Rua das Flores, 123, Jardim Azul" }, fonteOk(), ctx,
    );
    expect(enderecoFora.resultadoBairro?.tipo).toBe("fora");
    expect(enderecoFora.opcoes).toEqual(["retirada", "atendente"]);
    semPromessa(enderecoFora.mensagem);

    const gigante = avaliarBairroTexto("jardim azul ".repeat(2000), cobertura);
    expect(gigante.tipo).toBe("fora");

    const santaLuzia = await responderMapaEntrega(
      { tipo: "bairro_texto", texto: "entregam no Santa Luzia?" }, fonteOk(), ctx,
    );
    expect(santaLuzia.mensagem).toContain("no bairro *Santa Luzia*");
    expect(santaLuzia.mensagem).not.toContain("no Santa Luzia");
  });
});

describe("segunda correção da reauditoria (itens 1-3)", () => {
  const semPromessa = (mensagem: string | null) => {
    expect(mensagem).not.toContain("R$");
    expect(mensagem).not.toContain(LINK);
  };

  it("item 1: referência/negação/rua fora da lista antiga não prometem o bairro errado", async () => {
    for (const texto of [
      "moro longe do Centro, no Jardim Azul",
      "moro fora do Centro, no Jardim Azul",
      "antes eu morava no Centro, agora é Jardim Azul",
      "trabalho no Centro, moro no Jardim Azul",
      "moro passando o Centro, no Jardim Azul",
      "moro em frente ao Centro, no Jardim Azul",
      "moro distante do Centro, no Jardim Azul",
      "minha casa fica longe do Centro, no Jardim Azul",
      "sou do Jardim Azul, trabalho no Centro",
    ]) {
      const d = await responderMapaEntrega({ tipo: "bairro_texto", texto }, fonteOk(), ctx);
      expect(d.resultadoBairro?.tipo, texto).toBe("fora");
      expect(d.opcoes, texto).toEqual(["retirada", "atendente"]);
      semPromessa(d.mensagem);
      expect(d.linkIncluido, texto).toBe(false);
    }
    // Negação e via valem pela cláusula inteira, sem janela curta.
    for (const texto of [
      "não moro de jeito nenhum aqui no Centro",
      "rua muito longa principal do Centro, 123",
      "avenida principal bem longa do Centro, 123",
    ]) {
      const d = await responderMapaEntrega({ tipo: "bairro_texto", texto }, fonteOk(), ctx);
      expect(d.acao, texto).toBe("perguntar");
      semPromessa(d.mensagem);
      expect(d.linkIncluido, texto).toBe(false);
    }
    // Menção limpa + outro lugar nomeado: perguntar, nunca prometer direto.
    const outroLugar = await responderMapaEntrega(
      { tipo: "bairro_texto", texto: "trabalho no Centro, Jardim Azul" }, fonteOk(), ctx,
    );
    expect(outroLugar.acao).toBe("perguntar");
    semPromessa(outroLugar.mensagem);
    // E o caminho bom continua: moradia declarada atendida promete normal.
    const bom = await responderMapaEntrega(
      { tipo: "bairro_texto", texto: "trabalho no Tucum, moro no Centro" }, fonteOk(), ctx,
    );
    expect(bom.acao).toBe("perguntar"); // dois atendidos citados: qual é o dele?
    semPromessa(bom.mensagem);
    const soCentro = await responderMapaEntrega(
      { tipo: "bairro_texto", texto: "moro no Centro, obrigado" }, fonteOk(), ctx,
    );
    expect(soCentro.mensagem).toContain("R$ 3,00");
  });

  it("item 2: confirmação com correção para bairro fora não libera o candidato", async () => {
    for (const texto of [
      "sim, mas meu bairro é Jardim Azul",
      "sim, mas é Jardim Azul",
      "confirmado, Jardim Azul",
      "aham, é Jardim Azul",
      "sim, Jardim Azul",
    ]) {
      const d = await responderMapaEntrega(
        { tipo: "confirmacao_candidato", texto, candidato: "Centro" }, fonteOk(), ctx,
      );
      expect(d.resultadoBairro?.tipo, texto).toBe("fora");
      expect(d.opcoes, texto).toEqual(["retirada", "atendente"]);
      semPromessa(d.mensagem);
      expect(d.linkIncluido, texto).toBe(false);
    }
    // Incerteza na frase nunca libera direto: pergunta de novo.
    for (const texto of ["talvez seja esse", "acho que é esse", "pode ser esse"]) {
      const d = await responderMapaEntrega(
        { tipo: "confirmacao_candidato", texto, candidato: "Centro" }, fonteOk(), ctx,
      );
      expect(d.acao, texto).toBe("perguntar");
      expect(d.candidatoPendente, texto).toBe("Centro");
      semPromessa(d.mensagem);
    }
    // Confirmação limpa continua liberando.
    for (const texto of ["sim, obrigado", "sim, pode entregar aqui", "é esse aí"]) {
      const d = await responderMapaEntrega(
        { tipo: "confirmacao_candidato", texto, candidato: "Centro" }, fonteOk(), ctx,
      );
      expect(d.mensagem, texto).toContain("R$ 3,00");
    }
  });

  it("item 3: removido por alias remove; rótulo colidindo é falha do mapa", async () => {
    for (const [removido, pergunta] of [
      ["Santos Antônio", "Santo Antônio"],
      ["Posto Recreio", "Proximo ao posto Recreio"],
      ["Perto do posto recreio", "posto recreio"],
    ] as const) {
      const mapa = { ...mapaInicial, removidos: [removido] };
      const sem = montarCobertura(mapa, catalogo);
      expect(sem.bairros.some((b) => b.nome === pergunta), removido).toBe(false);
      const d = await responderMapaEntrega(
        { tipo: "bairro_texto", texto: pergunta }, fonteOk(mapa), ctx,
      );
      expect(d.resultadoBairro?.tipo, removido).toBe("fora");
      semPromessa(d.mensagem);
      expect(d.linkIncluido, removido).toBe(false);
    }
    // Remover pelo rótulo renomeado também remove.
    const renomeado: MapaEntregaPublicado = {
      versao: 960,
      removidos: ["Centro Novo"],
      areas: mapaInicial.areas.map((a) =>
        a.bairro === "Centro" ? { ...a, bairro: "Centro Novo", fee: 4, taxaDoCatalogo: false } : a,
      ),
    };
    expect(montarCobertura(renomeado, catalogo).bairros.some((b) => b.chave === "centro")).toBe(false);

    // Rótulo colidindo com outro bairro apaga bairro em silêncio: falha.
    const colide: MapaEntregaPublicado = {
      versao: 961,
      removidos: [],
      areas: mapaInicial.areas.map((a) =>
        a.bairro === "Centro" ? { ...a, bairro: "Tucum", fee: 9, taxaDoCatalogo: false } : a,
      ),
    };
    expect(() => montarCobertura(colide, catalogo)).toThrow();
    const d = await responderMapaEntrega(
      { tipo: "bairro_texto", texto: "moro no Tucum" }, fonteOk(colide), ctx,
    );
    expect(d.acao).toBe("chamar_atendente");
    semPromessa(d.mensagem);

    // Dois rótulos iguais também são falha, não um bairro sumido.
    const doisRotulos: MapaEntregaPublicado = {
      versao: 962,
      removidos: [],
      areas: mapaInicial.areas.map((a) =>
        a.bairro === "Centro" || a.bairro === "Tucum" ? { ...a, bairro: "Bairro Novo" } : a,
      ),
    };
    expect(() => montarCobertura(doisRotulos, catalogo)).toThrow();
  });
});

describe("terceira correção da reauditoria 2 (item 2 + preferenciais)", () => {
  const semPromessa = (mensagem: string | null) => {
    expect(mensagem).not.toContain("R$");
    expect(mensagem).not.toContain(LINK);
  };

  it("2a: correção de uma palavra sem vírgula não libera o candidato", async () => {
    for (const texto of [
      "sim Alvorada",
      "confirmado Alvorada",
      "aham Alvorada",
      "isso Alvorada",
      "ok Alvorada",
      "uhum Alvorada",
      "certo Alvorada",
      "beleza Alvorada",
      "com certeza Alvorada",
    ]) {
      const d = await responderMapaEntrega(
        { tipo: "confirmacao_candidato", texto, candidato: "Centro" }, fonteOk(), ctx,
      );
      expect(d.resultadoBairro?.tipo, texto).toBe("fora");
      expect(d.opcoes, texto).toEqual(["retirada", "atendente"]);
      semPromessa(d.mensagem);
      expect(d.linkIncluido, texto).toBe(false);
    }
    // Confirmação limpa com conversa comum continua liberando.
    for (const texto of [
      "sim, obrigado", "sim, pode entregar aqui", "esse aí mesmo", "sei sim",
      "tá bom", "sim senhor", "sim, pode mandar", "ok então", "sim entendi",
      "com certeza", "sim Tucum",
    ]) {
      const d = await responderMapaEntrega(
        { tipo: "confirmacao_candidato", texto, candidato: "Centro" }, fonteOk(), ctx,
      );
      expect(d.mensagem, texto).toContain("R$ 3,00");
      expect(d.linkIncluido, texto).toBe(true);
    }
  });

  it("2b: incerteza fora da lista antiga pergunta de novo, sem liberar nem negar", async () => {
    for (const texto of [
      "acho esse",
      "parece esse",
      "deve ser esse",
      "deve ser sim",
      "creio que é esse",
      "imagino que sim",
      "penso que é esse",
      "acho sim",
      "parece sim",
      "talvez seja esse",
      "acho que é esse",
      "pode ser esse",
      "provavelmente é esse",
      "acho que sim",
      "sim não sei",
    ]) {
      const d = await responderMapaEntrega(
        { tipo: "confirmacao_candidato", texto, candidato: "Centro" }, fonteOk(), ctx,
      );
      expect(d.acao, texto).toBe("perguntar");
      expect(d.candidatoPendente, texto).toBe("Centro");
      expect(d.mensagem, texto).not.toContain("não entrega");
      semPromessa(d.mensagem);
      expect(d.linkIncluido, texto).toBe(false);
    }
  });

  it("preferenciais: resíduo curto, negação sem 'não' e arredores/divisa não prometem nem negam direto", async () => {
    // Outro lugar de nome curto sobrando: pergunta, nunca promete o limpo.
    const sul = await responderMapaEntrega(
      { tipo: "bairro_texto", texto: "trabalho no Centro, Sul" }, fonteOk(), ctx,
    );
    expect(sul.acao).toBe("perguntar");
    semPromessa(sul.mensagem);
    expect(sul.linkIncluido).toBe(false);

    // Negação por locução, sem "não": pergunta, sem taxa/link.
    for (const texto of ["de jeito nenhum é Centro", "de forma alguma é Centro"]) {
      const d = await responderMapaEntrega({ tipo: "bairro_texto", texto }, fonteOk(), ctx);
      expect(d.acao, texto).toBe("perguntar");
      semPromessa(d.mensagem);
      expect(d.linkIncluido, texto).toBe(false);
    }

    // Arredores/imediações/divisa/entrada: confirma o candidato, não nega.
    for (const texto of [
      "moro nos arredores do Centro",
      "moro nas imediações do Centro",
      "moro na divisa do Centro",
      "moro na entrada do Centro",
    ]) {
      const d = await responderMapaEntrega({ tipo: "bairro_texto", texto }, fonteOk(), ctx);
      expect(d.resultadoBairro?.tipo, texto).toBe("confirmar_candidato");
      expect(d.candidatoPendente, texto).toBe("Centro");
      expect(d.mensagem, texto).not.toContain("não entrega");
      semPromessa(d.mensagem);
      expect(d.linkIncluido, texto).toBe(false);
    }

    // Controles legítimos intactos.
    for (const texto of ["Vocês entregam no Centro?", "moro no Centro, não no Tucum"]) {
      const d = await responderMapaEntrega({ tipo: "bairro_texto", texto }, fonteOk(), ctx);
      expect(d.mensagem, texto).toContain("R$ 3,00");
    }
  });
});
