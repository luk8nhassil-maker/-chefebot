import { describe, expect, test } from "vitest";

import {
  avisoLojaCandidatura,
  candidaturaDuplicada,
  criarCandidatura,
  criarVaga,
  fecharVaga,
  linkWhatsAppCandidato,
  listarCandidatosPainel,
  marcarCandidatura,
  reabrirVaga,
  resumoPainelEmprego,
  validarCandidatura,
  vagasAbertas,
  type Vaga,
} from "./modelo";

const AGORA = new Date("2026-12-31T00:30:00.000Z");

function vagaAberta(): Vaga {
  const r = criarVaga({ titulo: "Pizzaiolo — noite", tipo: "pizzaiolo" }, { agora: AGORA, id: "v1" });
  if (!r.ok) throw new Error("fixture");
  return r.vaga;
}

describe("vaga: dono abre, fecha e reabre", () => {
  test("criar vaga válida nasce aberta com tipo", () => {
    const v = vagaAberta();
    expect(v.status).toBe("aberta");
    expect(v.tipo).toBe("pizzaiolo");
    expect(v.criadaEm).toBe(AGORA.toISOString());
  });

  test("título curto ou tipo inválido não cria", () => {
    expect(criarVaga({ titulo: "Oi", tipo: "pizzaiolo" }).ok).toBe(false);
    // @ts-expect-error tipo fora da lista
    expect(criarVaga({ titulo: "Vaga boa", tipo: "gerente" }).ok).toBe(false);
  });

  test("fechar e reabrir muda estado sem perder dados", () => {
    const v = vagaAberta();
    const fechada = fecharVaga(v, AGORA);
    expect(fechada.status).toBe("fechada");
    expect(fechada.fechadaEm).toBe(AGORA.toISOString());
    expect(vagasAbertas([fechada])).toEqual([]);
    const reaberta = reabrirVaga(fechada);
    expect(reaberta.status).toBe("aberta");
    expect(reaberta.fechadaEm).toBeUndefined();
    expect(fecharVaga(fechada)).toBe(fechada); // idempotente
  });
});

describe("candidatura: formulário nome/telefone/experiência/vaga", () => {
  test("candidato escolhe vaga aberta e aparece pra loja", () => {
    const v = vagaAberta();
    const r = criarCandidatura(
      { nome: "Maria Silva", telefone: "(86) 99999-8888", experiencia: "2 anos de atendente", vagaId: "v1" },
      [v],
      { agora: AGORA, id: "c1" },
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.candidatura.vagaTitulo).toBe("Pizzaiolo — noite");
    expect(r.candidatura.telefoneNacional).toBe("86999998888");
    expect(r.candidatura.status).toBe("novo");
    expect(linkWhatsAppCandidato(r.candidatura)).toBe("https://wa.me/5586999998888");
  });

  test("sem vaga aberta: deixa contato e experiência (banco de talentos)", () => {
    const r = criarCandidatura(
      { nome: "João Pedro", telefone: "86988887777", experiencia: "entregador há 1 ano", vagaId: null },
      [],
      { agora: AGORA, id: "c2" },
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.candidatura.vagaId).toBeNull();
    expect(r.candidatura.vagaTitulo).toBeNull();
  });

  test("sem experiência não barra", () => {
    const r = validarCandidatura({ nome: "Ana Clara", telefone: "86977776666" }, []);
    expect(r.ok).toBe(true);
  });

  test("nome vazio e telefone sem DDD/inválido dão erro claro", () => {
    const r = validarCandidatura({ nome: "", telefone: "9999" }, []);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.erros.nome).toBeTruthy();
    expect(r.erros.telefone).toContain("DDD");
  });

  test("vaga fechada ou inexistente não aceita candidatura nela", () => {
    const fechada = fecharVaga(vagaAberta(), AGORA);
    const r1 = validarCandidatura(
      { nome: "Maria Silva", telefone: "86999998888", vagaId: "v1" },
      [fechada],
    );
    expect(r1.ok).toBe(false);
    if (!r1.ok) expect(r1.erros.vaga).toContain("fechar");
    const r2 = validarCandidatura(
      { nome: "Maria Silva", telefone: "86999998888", vagaId: "nao-existe" },
      [fechada],
    );
    expect(r2.ok).toBe(false);
  });

  // auditoria 2026-12-31 item 3: telefone impossível/estrangeiro barra
  test("telefone inválido de verdade barra (DDD, celular, repetido, estrangeiro, letra, fixo)", () => {
    const invalidos = [
      "00 99999-9999", // DDD 00 não existe
      "10 99999-8888", // DDD 10 não existe
      "86 12345-6789", // celular de 9 sem começar com 9
      "86 99999-9999", // placeholder repetido
      "+1 415 555 0132", // estrangeiro (wa.me chamaria outra pessoa)
      "86abc99999-9999", // letras no meio
      "86 3232-1010", // fixo em campo WhatsApp
    ];
    for (const telefone of invalidos) {
      const r = validarCandidatura({ nome: "Maria Silva", telefone }, []);
      expect(r.ok, telefone).toBe(false);
      if (!r.ok) expect(r.erros.telefone).toBeTruthy();
    }
  });

  // reauditoria item 5: placeholder 9+repetido barra; exemplo da tela é válido
  test("placeholder 9+repetido barra e o exemplo mostrado é aceito", () => {
    for (const telefone of ["86 90000-0000", "86 91111-1111", "86 98888-8888", "86 91212-1212"]) {
      expect(validarCandidatura({ nome: "Maria Silva", telefone }, []).ok, telefone).toBe(false);
    }
    const exemplo = validarCandidatura({ nome: "Maria Silva", telefone: "86 98888-7777" }, []);
    expect(exemplo.ok).toBe(true);
    const erro = validarCandidatura({ nome: "Maria Silva", telefone: "9999" }, []);
    expect(erro.ok).toBe(false);
    if (!erro.ok) expect(erro.erros.telefone).toContain("86 98888-7777");
  });

  test("formatos legítimos: zero de tronco e + 55 com espaço entram", () => {
    for (const telefone of ["0 86 98888-7777", "+ 55 86 98888-7777"]) {
      const r = validarCandidatura({ nome: "Maria Silva", telefone }, []);
      expect(r.ok, telefone).toBe(true);
      if (r.ok) expect(r.dados.telefoneNacional).toBe("86988887777");
    }
  });

  test("celular antigo sem o 9 entra e grava já com o 9", () => {
    const r = validarCandidatura({ nome: "Maria Silva", telefone: "86 8888-7777" }, []);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.dados.telefoneNacional).toBe("86988887777");
  });

  test("nome com lixo barra, nome curto legítimo entra", () => {
    expect(validarCandidatura({ nome: "123 Maria !!!", telefone: "86999998888" }, []).ok).toBe(false);
    expect(validarCandidatura({ nome: "<script>alert(1)</script>", telefone: "86999998888" }, []).ok).toBe(false);
    expect(validarCandidatura({ nome: "Li", telefone: "86999998888" }, []).ok).toBe(true);
  });

  test("telefone com 55 na frente normaliza", () => {
    const r = validarCandidatura({ nome: "Maria Silva", telefone: "+55 86 99999-8888" }, []);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.dados.telefoneNacional).toBe("86999998888");
  });
});

describe("painel: lista, duplicada, aviso sem urgência, resumo", () => {
  test("lista mais recentes primeiro e filtra por vaga/status", () => {
    const v = vagaAberta();
    const a = criarCandidatura({ nome: "Um Nome", telefone: "86911112222", vagaId: "v1" }, [v], {
      agora: new Date("2026-12-30T10:00:00Z"), id: "a",
    });
    const b = criarCandidatura({ nome: "Outro Nome", telefone: "86933334444", vagaId: null }, [v], {
      agora: new Date("2026-12-31T10:00:00Z"), id: "b",
    });
    if (!a.ok || !b.ok) throw new Error("fixture");
    const lista = [a.candidatura, b.candidatura];
    expect(listarCandidatosPainel(lista).map((c) => c.id)).toEqual(["b", "a"]);
    expect(listarCandidatosPainel(lista, { vagaId: "v1" }).map((c) => c.id)).toEqual(["a"]);
    expect(listarCandidatosPainel(lista, { vagaId: null }).map((c) => c.id)).toEqual(["b"]);
    expect(listarCandidatosPainel(lista, { status: "contatado" })).toEqual([]);
  });

  test("duplicada: mesmo telefone + mesma vaga, arquivada não conta", () => {
    const v = vagaAberta();
    const r = criarCandidatura({ nome: "Maria Silva", telefone: "86999998888", vagaId: "v1" }, [v], { id: "c1" });
    if (!r.ok) throw new Error("fixture");
    expect(candidaturaDuplicada([r.candidatura], "86999998888", "v1")?.id).toBe("c1");
    expect(candidaturaDuplicada([r.candidatura], "86999998888", null)).toBeNull();
    const arquivada = marcarCandidatura(r.candidatura, "arquivado");
    expect(candidaturaDuplicada([arquivada], "86999998888", "v1")).toBeNull();
  });

  test("duplicada pega mesmo número com/sem o 9 (auditoria item 5)", () => {
    const v = vagaAberta();
    const r = criarCandidatura({ nome: "Maria Silva", telefone: "86988887777", vagaId: "v1" }, [v], { id: "c1" });
    if (!r.ok) throw new Error("fixture");
    // registro antigo gravado sem o 9
    const antiga = { ...r.candidatura, telefoneNacional: "8688887777" };
    expect(candidaturaDuplicada([antiga], "86988887777", "v1")?.id).toBe("c1");
    expect(candidaturaDuplicada([r.candidatura], "8688887777", "v1")?.id).toBe("c1");
    expect(candidaturaDuplicada([antiga], "86988887777", null)).toBeNull();
  });

  test("aviso pra loja é sem urgência", () => {
    const r = criarCandidatura({ nome: "Maria Silva", telefone: "86999998888", vagaId: null }, [], { id: "c1" });
    if (!r.ok) throw new Error("fixture");
    const aviso = avisoLojaCandidatura(r.candidatura);
    expect(aviso.urgencia).toBe("baixa");
    expect(aviso.texto).toContain("Maria Silva");
    expect(aviso.texto).toContain("deixou contato");
  });

  test("resumo do painel conta abertas/novos/sem vaga", () => {
    const v = vagaAberta();
    const r = criarCandidatura({ nome: "Maria Silva", telefone: "86999998888", vagaId: null }, [v], { id: "c1" });
    if (!r.ok) throw new Error("fixture");
    expect(resumoPainelEmprego([v], [r.candidatura])).toEqual({
      vagasAbertas: 1, vagasFechadas: 0, candidatosNovos: 1, candidatosTotal: 1, semVaga: 1,
    });
  });
});
