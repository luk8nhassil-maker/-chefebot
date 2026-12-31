import { describe, it, expect } from "vitest";
import {
  criarSessao, decidirResposta, textoSequencia, etapaEfetiva, saudacaoPorHora,
  gerarCodigo, montarLink, emitirCodigo, resolverAberturaLink,
  registrarPedidoComCodigo, verificarSilencio30min, atendenteRespondeu,
  pedidoEntregue, ehDesistencia, classificarLinkCliente,
  iniciarRajada, adicionarNaRajada, tickRajada, cancelarRajadaPorAtendente,
  mensagemCompleta, encerrarConversa, analisarUrlCliente, querPedirDeVerdade,
  ehDuvida, MENSAGEM_DESPEDIDA, MAX_CODIGOS_VIVOS,
  type SessaoConversa, type Acao,
} from "./index";

const T0 = 1_700_000_000_000;
const MIN = 60 * 1000;
// Aleatoriedade determinística: bytes crescentes a cada chamada.
function aleatorioFixo() {
  let n = 0;
  return (qtd: number) => Uint8Array.from({ length: qtd }, () => (n++) % 251);
}
const op = () => ({ horaLocal: 20, aleatorio: aleatorioFixo() });
const enviar = (acoes: Acao[]) => acoes.find((a) => a.tipo === "enviar") as Extract<Acao, { tipo: "enviar" }> | undefined;
const temLink = (acoes: Acao[]) => acoes.some((a) => (a.tipo === "enviar" && !!a.link) || a.tipo === "enviar_so_link");

describe("sequência de 9 aprovada + loop 6→7→8→9", () => {
  it("texto exato das 9 (link sem código = texto aprovado)", () => {
    const L = "chefedapizza.com.br/cardapio";
    expect(textoSequencia(1, L, 20)).toBe(`😊 Boa noite! Pra pedir mais rápido, toca no link e escolhe o que você quer: ${L}`);
    expect(textoSequencia(2, L, 20)).toBe(`🙏 Tá chegando muito pedido agora, e a atendente pode demorar pra te responder. Pelo link você já adianta tudo: ${L}`);
    expect(textoSequencia(3, L, 20)).toBe(`😓 Ela ainda tá ocupada com os pedidos. Pra não ficar esperando, toca aqui e escolhe o que você quer: ${L}`);
    expect(textoSequencia(4, L, 20)).toBe(`🥺 Por aqui pode demorar um pouquinho, viu? Pelo link é mais rápido: ${L}`);
    expect(textoSequencia(5, L, 20)).toBe(`😅 Tem muita gente falando aqui agora. Pelo link você pede na hora: ${L}`);
    expect(textoSequencia(6, L, 20)).toBe(`⏳ A atendente, no momento, está muito ocupada. Pelo link você pede na hora: ${L}`);
    expect(textoSequencia(7, L, 20)).toBe(`⚡ A atendente, no momento, ainda está ocupada. Toca no link e já confirma: ${L}`);
    expect(textoSequencia(8, L, 20)).toBe(`👀 A atendente, no momento, não consegue responder. Pelo link seu pedido entra na hora: ${L}`);
    expect(textoSequencia(9, L, 20)).toBe(`💛 A atendente, no momento, continua muito ocupada. Pra resolver agora, toca no link: ${L}`);
  });
  it("saudação por horário", () => {
    expect(saudacaoPorHora(8)).toBe("Bom dia");
    expect(saudacaoPorHora(15)).toBe("Boa tarde");
    expect(saudacaoPorHora(20)).toBe("Boa noite");
    expect(saudacaoPorHora(2)).toBe("Boa noite");
    expect(textoSequencia(1, "L", 9)).toContain("Bom dia!");
    expect(textoSequencia(1, "L", 13)).toContain("Boa tarde!");
  });
  it("depois da 9ª só gira 6,7,8,9,6 (nunca volta à saudação)", () => {
    expect([10, 11, 12, 13, 14, 15].map(etapaEfetiva)).toEqual([6, 7, 8, 9, 6, 7]);
    let s = criarSessao("55999990000");
    const etapas: number[] = [];
    for (let i = 0; i < 14; i++) {
      const r = decidirResposta(s, { tipo: "texto", texto: "oi quero pedir" }, T0 + i * MIN, op());
      s = r.sessao;
      etapas.push(enviar(r.acoes)!.etapa!);
      expect(enviar(r.acoes)!.link).toMatch(/^chefedapizza\.com\.br\/cardapio\?c=[a-z2-9]{8}$/);
    }
    expect(etapas).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 6, 7, 8, 9, 6]);
  });
  it("atendente responde: para e zera; silêncio depois", () => {
    let s = criarSessao("55999990000");
    s = decidirResposta(s, { tipo: "texto", texto: "oi" }, T0, op()).sessao;
    s = decidirResposta(s, { tipo: "texto", texto: "oi" }, T0 + MIN, op()).sessao;
    expect(s.etapaEnviada).toBe(2);
    s = atendenteRespondeu(s);
    expect(s.etapaEnviada).toBe(0);
    expect(s.codigos.every((c) => !c.vivo)).toBe(true);
    const r = decidirResposta(s, { tipo: "texto", texto: "e aí?" }, T0 + 2 * MIN, op());
    expect(temLink(r.acoes)).toBe(false);
    expect(r.acoes).toContainEqual({ tipo: "silencio", motivo: "atendente_assumiu" });
  });
});

describe("códigos irmãos", () => {
  it("código curto, sem caracteres confusos, link oficial com ?c=", () => {
    const c = gerarCodigo(aleatorioFixo());
    expect(c).toHaveLength(8);
    expect(c).toMatch(/^[a-z2-9]+$/);
    expect(montarLink(c)).toBe(`chefedapizza.com.br/cardapio?c=${c}`);
    expect(montarLink()).toBe("chefedapizza.com.br/cardapio");
  });
  it("vários códigos irmãos vivos p/ mesmo número, diferentes entre si", () => {
    let s = criarSessao("55999990000");
    const alea = aleatorioFixo();
    const codigos: string[] = [];
    for (let i = 0; i < 3; i++) {
      const e = emitirCodigo(s, T0 + i, { aleatorio: alea });
      s = e.sessao; codigos.push(e.codigo);
    }
    expect(new Set(codigos).size).toBe(3);
    expect(s.codigos.filter((c) => c.vivo)).toHaveLength(3);
  });
  it("abrir link não prova clique e não zera relógio; código morto = cardápio normal", () => {
    let s: SessaoConversa = { ...criarSessao("55999990000"), ultimaAtividadeMs: T0 };
    const e = emitirCodigo(s, T0, op()); s = e.sessao;
    const abertura = resolverAberturaLink(s, e.codigo);
    expect(abertura.valido).toBe(true);
    expect(abertura.provaCliqueDoDono).toBe(false);
    expect(abertura.zeraRelogio).toBe(false);
    expect(abertura.sessao.ultimaAtividadeMs).toBe(T0);
    const morto = resolverAberturaLink(s, "zzzzzzzz");
    expect(morto.valido).toBe(false);
    expect(morto.destino).toBe("cardapio_normal");
    expect(morto.sessao.ultimaAtividadeMs).toBe(T0);
  });
  it("só pedido com número igual ao dono conta; amigo não interfere; todos morrem juntos", () => {
    let s = criarSessao("55 99 99999-0000");
    const alea = aleatorioFixo();
    const e1 = emitirCodigo(s, T0, { aleatorio: alea }); s = e1.sessao;
    const e2 = emitirCodigo(s, T0, { aleatorio: alea }); s = { ...e2.sessao, etapaEnviada: 4, ultimaAtividadeMs: T0 };
    // amigo usa link copiado (irmão antigo) e pede com outro número
    const amigo = registrarPedidoComCodigo(s, e1.codigo, "55888887777", T0 + 5 * MIN);
    expect(amigo.contouParaDono).toBe(false);
    expect(amigo.sessao.etapaEnviada).toBe(4);
    expect(amigo.sessao.ultimaAtividadeMs).toBe(T0);
    expect(amigo.sessao.codigos.every((c) => c.vivo)).toBe(true);
    // dono usa link antigo e pede com o próprio número: vale
    const dono = registrarPedidoComCodigo(s, e1.codigo, "99999990000", T0 + 6 * MIN);
    expect(dono.contouParaDono).toBe(true);
    expect(dono.sessao.etapaEnviada).toBe(0);
    expect(dono.sessao.codigos.every((c) => !c.vivo)).toBe(true); // irmãos morrem juntos
    expect(dono.sessao.ultimaAtividadeMs).toBe(T0 + 6 * MIN);
    // código morto não conta nem mexe
    const morto = registrarPedidoComCodigo(dono.sessao, e2.codigo, "99999990000", T0 + 7 * MIN);
    expect(morto.contouParaDono).toBe(false);
    expect(morto.sessao.ultimaAtividadeMs).toBe(T0 + 6 * MIN);
  });
  it("30min sem mensagem/pedido: desistiu, zera, mata códigos, nada sozinho; volta é 1ª", () => {
    let s = criarSessao("55999990000");
    s = decidirResposta(s, { tipo: "texto", texto: "oi" }, T0, op()).sessao;
    const antes = verificarSilencio30min(s, T0 + 29 * MIN);
    expect(antes.desistiu).toBe(false);
    const depois = verificarSilencio30min(s, T0 + 30 * MIN);
    expect(depois.desistiu).toBe(true);
    expect(depois.acoes).toEqual([]);
    expect(depois.sessao.etapaEnviada).toBe(0);
    expect(depois.sessao.codigos.every((c) => !c.vivo)).toBe(true);
    const volta = decidirResposta(s, { tipo: "texto", texto: "oi de novo" }, T0 + 31 * MIN, op());
    expect(enviar(volta.acoes)!.etapa).toBe(1);
  });
  it("desistência explícita mata códigos e para; negação não é desistência", () => {
    expect(ehDesistencia("desisti")).toBe(true);
    expect(ehDesistencia("não quero mais")).toBe(true);
    expect(ehDesistencia("desistiii")).toBe(true);
    expect(ehDesistencia("não quero cancelar")).toBe(false);
    expect(ehDesistencia("ainda quero")).toBe(false);
    expect(ehDesistencia("tá demorando")).toBe(false); // dúvida não encerra
    let s = criarSessao("55999990000");
    s = decidirResposta(s, { tipo: "texto", texto: "oi" }, T0, op()).sessao;
    const r = decidirResposta(s, { tipo: "texto", texto: "desisti, deixa pra lá" }, T0 + MIN, op());
    expect(temLink(r.acoes)).toBe(false);
    expect(r.sessao.etapaEnviada).toBe(0);
    expect(r.sessao.codigos.every((c) => !c.vivo)).toBe(true);
  });
});

describe("mensagens picadas (relógio injetável, sem setTimeout)", () => {
  it("curta espera 2s com digitando; completa responde direto", () => {
    expect(mensagemCompleta("oi")).toBe(false);
    expect(mensagemCompleta("quero pedir")).toBe(true);
    const curta = iniciarRajada("oi", T0);
    expect(curta.acoes).toEqual([{ tipo: "digitando" }]);
    expect(curta.estado.prazoMs).toBe(T0 + 2000);
    expect(tickRajada(curta.estado, T0 + 1999).responder).toBe(false);
    const libera = tickRajada(curta.estado, T0 + 2000);
    expect(libera.responder).toBe(true);
    expect(libera.textoJunto).toBe("oi");
    expect("contaInsistencia" in libera).toBe(false); // contagem única: decidirResposta
    const completa = iniciarRajada("quero fazer um pedido", T0);
    expect(completa.estado.digitando).toBe(false);
    expect(tickRajada(completa.estado, T0).responder).toBe(true);
  });
  it("segunda junta/reanalisa até 4s da primeira; conjunto completo responde antes", () => {
    const r1 = iniciarRajada("oi", T0);
    const r2 = adicionarNaRajada(r1.estado, "boa noite", T0 + 1500);
    expect(r2.estado.prazoMs).toBe(T0 + 4000);
    expect(r2.estado.digitando).toBe(true);
    const r3 = adicionarNaRajada(r1.estado, "quero pedir", T0 + 1500);
    expect(r3.estado.prazoMs).toBe(T0 + 1500); // virou completo: antes do teto
    expect(tickRajada(r3.estado, T0 + 1500).textoJunto).toBe("oi\nquero pedir");
  });
  it("teto absoluto 5s desde a primeira, nunca reinicia; uma resposta só", () => {
    let e = iniciarRajada("oi", T0).estado;
    e = adicionarNaRajada(e, "ei", T0 + 1000).estado;
    e = adicionarNaRajada(e, "alguém", T0 + 3000).estado;
    expect(e.prazoMs).toBe(T0 + 5000);
    e = adicionarNaRajada(e, "aí", T0 + 4900).estado;
    expect(e.prazoMs).toBe(T0 + 5000); // 4ª não empurra
    const fim = tickRajada(e, T0 + 5000);
    expect(fim.responder).toBe(true); // rajada inteira = uma resposta
    expect(tickRajada(fim.estado, T0 + 6000).responder).toBe(false); // não responde 2x
  });
  it("desistência no meio para; atendente cancela", () => {
    const r1 = iniciarRajada("oi", T0);
    const r2 = adicionarNaRajada(r1.estado, "desisti", T0 + 500);
    expect(r2.estado.encerrada).toBe(true);
    expect(tickRajada(r2.estado, T0 + 9999).responder).toBe(false);
    const cancelada = cancelarRajadaPorAtendente(r1.estado);
    expect(tickRajada(cancelada, T0 + 9999).responder).toBe(false);
  });
});

describe("regra geral por estado", () => {
  it("cozinha: só preparo sem link; saiu: só caminho sem link; não avança etapa", () => {
    const cozinha: SessaoConversa = { ...criarSessao("55999990000"), statusPedido: "cozinha", etapaEnviada: 3 };
    const r1 = decidirResposta(cozinha, { tipo: "texto", texto: "cadê meu pedido?" }, T0, op());
    expect(enviar(r1.acoes)!.texto).toContain("cozinha");
    expect(temLink(r1.acoes)).toBe(false);
    expect(r1.sessao.etapaEnviada).toBe(3);
    const saiu: SessaoConversa = { ...cozinha, statusPedido: "saiu" };
    const r2 = decidirResposta(saiu, { tipo: "texto", texto: "já saiu?" }, T0, op());
    expect(enviar(r2.acoes)!.texto).toContain("saiu para entrega");
    expect(temLink(r2.acoes)).toBe(false);
    // figurinha em andamento não recebe texto de status (só quem pergunta)
    const fig = decidirResposta(saiu, { tipo: "figurinha" }, T0, op());
    expect(fig.acoes).toEqual([{ tipo: "silencio", motivo: "pedido_em_andamento_sem_pergunta" }]);
  });
  it("intenção urgente (gancho área 5) passa na frente de cozinha/saiu, sem link", () => {
    const saiu: SessaoConversa = { ...criarSessao("55999990000"), statusPedido: "saiu" };
    const r = decidirResposta(saiu, { tipo: "texto", texto: "quero cancelar" }, T0, {
      ...op(), intencaoUrgente: (e) => (e.tipo === "texto" && e.texto.includes("cancelar") ? "cancelar" : null),
    });
    expect(r.acoes).toContainEqual({ tipo: "avisar_atendente", motivo: "cancelar", urgente: true });
    expect(temLink(r.acoes)).toBe(false);
  });
  it("entregue volta à 1ª", () => {
    let s: SessaoConversa = { ...criarSessao("55999990000"), etapaEnviada: 7, atendenteAssumiu: true, statusPedido: "saiu" };
    s = pedidoEntregue(s);
    const r = decidirResposta(s, { tipo: "texto", texto: "oi quero pedir de novo" }, T0, op());
    expect(enviar(r.acoes)!.etapa).toBe(1);
  });
  it("silêncio em cozinha/saiu não é desistência de 30min", () => {
    const s: SessaoConversa = { ...criarSessao("55999990000"), statusPedido: "cozinha", ultimaAtividadeMs: T0 };
    expect(verificarSilencio30min(s, T0 + 60 * MIN).desistiu).toBe(false);
  });
});

describe("link enviado pelo cliente", () => {
  const s0 = () => criarSessao("55999990000");
  it("classifica sem abrir", () => {
    expect(classificarLinkCliente("https://chefedapizza.com.br/cardapio?c=abc")).toBe("oficial");
    expect(classificarLinkCliente("https://maps.app.goo.gl/xyz")).toBe("mapa");
    expect(classificarLinkCliente("https://www.google.com/maps/place/x")).toBe("mapa");
    expect(classificarLinkCliente("https://link.mercadopago.com.br/abc")).toBe("pagamento");
    expect(classificarLinkCliente("https://bit.ly/abc")).toBe("encurtado");
    expect(classificarLinkCliente("https://site-estranho.example/abc")).toBe("desconhecido");
  });
  it("oficial: cardápio com código novo", () => {
    const r = decidirResposta(s0(), { tipo: "link", url: "chefedapizza.com.br/cardapio" }, T0, op());
    expect(enviar(r.acoes)!.link).toMatch(/\?c=/);
  });
  it("mapa: guarda e avisa, sem cardápio; palavra junto segue intenção", () => {
    const r = decidirResposta(s0(), { tipo: "link", url: "https://maps.app.goo.gl/xyz" }, T0, op());
    expect(r.acoes).toContainEqual({ tipo: "guardar_localizacao", url: "https://maps.app.goo.gl/xyz" });
    expect(temLink(r.acoes)).toBe(false);
    const comPedido = decidirResposta(s0(), { tipo: "link", url: "https://maps.app.goo.gl/xyz", textoJunto: "quero pedir" }, T0, op());
    expect(comPedido.acoes.some((a) => a.tipo === "guardar_localizacao")).toBe(true);
    expect(temLink(comPedido.acoes)).toBe(true);
  });
  it("pagamento: avisa atendente sem confirmar, sem cardápio", () => {
    const r = decidirResposta(s0(), { tipo: "link", url: "https://link.mercadopago.com.br/abc" }, T0, op());
    expect(r.acoes).toContainEqual({ tipo: "avisar_atendente", motivo: "link_pagamento_nao_confirmar", urgente: true });
    expect(temLink(r.acoes)).toBe(false);
  });
  it("desconhecido/encurtado: não abre, avisa, sem link", () => {
    for (const url of ["https://bit.ly/abc", "https://estranho.example/x"]) {
      const r = decidirResposta(s0(), { tipo: "link", url }, T0, op());
      expect(temLink(r.acoes)).toBe(false);
      expect(r.acoes.some((a) => a.tipo === "avisar_atendente")).toBe(true);
    }
  });
  it("atendente assumiu: silêncio mesmo com link", () => {
    const s = atendenteRespondeu(s0());
    const r = decidirResposta(s, { tipo: "link", url: "https://maps.app.goo.gl/xyz" }, T0, op());
    expect(r.acoes).toEqual([{ tipo: "silencio", motivo: "atendente_assumiu" }]);
  });
});

describe("tipos de entrada que contam insistência/sequência", () => {
  const s0 = () => criarSessao("55999990000");
  it("figurinha/GIF: avança sequência, reação emoji uma vez só", () => {
    const r1 = decidirResposta(s0(), { tipo: "figurinha" }, T0, op());
    expect(enviar(r1.acoes)!.etapa).toBe(1);
    expect(r1.acoes).toContainEqual({ tipo: "reagir", emoji: "😊" });
    const r2 = decidirResposta(r1.sessao, { tipo: "gif" }, T0 + MIN, op());
    expect(enviar(r2.acoes)!.etapa).toBe(2);
    expect(r2.acoes.some((a) => a.tipo === "reagir")).toBe(false);
  });
  it("só emoji/?/...: avança; raiva avisa; coração pós-entrega agradece sem link", () => {
    expect(enviar(decidirResposta(s0(), { tipo: "pontuacao", texto: "?" }, T0, op()).acoes)!.etapa).toBe(1);
    expect(enviar(decidirResposta(s0(), { tipo: "pontuacao", texto: "..." }, T0, op()).acoes)!.etapa).toBe(1);
    const raiva = decidirResposta(s0(), { tipo: "emoji", emoji: "😡" }, T0, op());
    expect(raiva.acoes).toContainEqual({ tipo: "avisar_atendente", motivo: "cliente_bravo" });
    expect(temLink(raiva.acoes)).toBe(true);
    const entregue: SessaoConversa = { ...s0(), statusPedido: "entregue" };
    const coracao = decidirResposta(entregue, { tipo: "emoji", emoji: "❤️" }, T0, op());
    expect(coracao.acoes).toEqual([{ tipo: "reagir", emoji: "💛" }]);
    expect(coracao.contouInsistencia).toBe(false);
  });
  it("chamada não atendida: 1ª link curto sem avançar, 2ª avança, 3ª urgente, rajada agrupa", () => {
    const r1 = decidirResposta(s0(), { tipo: "chamada_nao_atendida" }, T0, op());
    expect(r1.acoes.some((a) => a.tipo === "enviar_so_link")).toBe(true);
    expect(r1.sessao.etapaEnviada).toBe(0);
    // rajada: 2ª chamada logo em seguida agrupa (sem nova mensagem)
    const rajada = decidirResposta(r1.sessao, { tipo: "chamada_nao_atendida" }, T0 + 10 * 1000, op());
    expect(temLink(rajada.acoes)).toBe(false);
    // 2ª de verdade (fora da rajada, sessão só com 1 chamada): avança
    const r2 = decidirResposta(r1.sessao, { tipo: "chamada_nao_atendida" }, T0 + 5 * MIN, op());
    expect(enviar(r2.acoes)!.etapa).toBe(1);
    // 3ª: urgente + avança
    const r3 = decidirResposta(r2.sessao, { tipo: "chamada_nao_atendida" }, T0 + 10 * MIN, op());
    expect(r3.acoes).toContainEqual({ tipo: "avisar_atendente", motivo: "chamada_insistente", urgente: true });
    expect(enviar(r3.acoes)!.etapa).toBe(2);
  });
  it("produto catálogo: só link do cardápio, sem pré-escolher, conta insistência", () => {
    const r = decidirResposta(s0(), { tipo: "produto_catalogo", produtoId: "pizza-x" }, T0, op());
    expect(r.acoes).toHaveLength(1);
    expect(r.acoes[0].tipo).toBe("enviar_so_link");
    expect(JSON.stringify(r.acoes)).not.toContain("pizza-x");
    expect(r.contouInsistencia).toBe(true);
    expect(r.sessao.etapaEnviada).toBe(1);
  });
  it("resposta a status: quer pedir = link, elogio = reação, reclamação = aviso", () => {
    const pedir = decidirResposta(s0(), { tipo: "resposta_status", intencao: "quer_pedir" }, T0, op());
    expect(temLink(pedir.acoes)).toBe(true);
    const elogio = decidirResposta(s0(), { tipo: "resposta_status", intencao: "elogio" }, T0, op());
    expect(elogio.acoes).toEqual([{ tipo: "reagir", emoji: "💛" }]);
    const reclamacao = decidirResposta(s0(), { tipo: "resposta_status", intencao: "reclamacao" }, T0, op());
    expect(reclamacao.acoes).toContainEqual({ tipo: "avisar_atendente", motivo: "reclamacao_status", urgente: true });
    expect(temLink(reclamacao.acoes)).toBe(false);
  });
  it("grupo: silêncio + aviso de entrada, não conta", () => {
    const r = decidirResposta(s0(), { tipo: "grupo" }, T0, op());
    expect(r.acoes).toContainEqual({ tipo: "avisar_atendente", motivo: "entrada_grupo" });
    expect(temLink(r.acoes)).toBe(false);
    expect(r.sessao.etapaEnviada).toBe(0);
  });
});

describe("encaminhada forte", () => {
  const s0 = (): SessaoConversa => ({ ...criarSessao("55999990000"), etapaEnviada: 2, ultimaAtividadeMs: T0 });
  it("só encaminhada ignora: não conta, não zera 30min", () => {
    const r = decidirResposta(s0(), { tipo: "encaminhada", texto: "corrente da sorte" }, T0 + 10 * MIN, op());
    expect(temLink(r.acoes)).toBe(false);
    expect(r.contouInsistencia).toBe(false);
    expect(r.sessao.etapaEnviada).toBe(2);
    expect(r.sessao.ultimaAtividadeMs).toBe(T0); // relógio intacto
  });
  it("várias correntes: quieto temporário; atendente responder desbloqueia e zera", () => {
    let s = s0();
    for (let i = 0; i < 3; i++) {
      s = decidirResposta(s, { tipo: "encaminhada", texto: "corrente" }, T0 + i * MIN, op()).sessao;
    }
    expect(s.quietoAteMs).not.toBeNull();
    const durante = decidirResposta(s, { tipo: "texto", texto: "quero pedir" }, T0 + 5 * MIN, op());
    expect(temLink(durante.acoes)).toBe(false);
    expect(durante.acoes).toContainEqual({ tipo: "silencio", motivo: "quieto_correntes" });
    const desbloqueada = { ...atendenteRespondeu(s), atendenteAssumiu: false };
    expect(desbloqueada.quietoAteMs).toBeNull();
    expect(desbloqueada.correntesSeguidas).toBe(0);
    expect(desbloqueada.etapaEnviada).toBe(0);
  });
  it("texto próprio junto segue a intenção", () => {
    const r = decidirResposta(s0(), { tipo: "encaminhada", texto: "corrente", textoProprio: "quero pedir" }, T0 + MIN, op());
    expect(enviar(r.acoes)!.etapa).toBe(3);
    expect(temLink(r.acoes)).toBe(true);
  });
});

describe("auditoria: cozinha/saiu/quieto não engolem alertas", () => {
  const em = (statusPedido: "cozinha" | "saiu"): SessaoConversa =>
    ({ ...criarSessao("55999990000"), statusPedido, etapaEnviada: 3, ultimaAtividadeMs: T0 });
  it("pagamento em cozinha avisa urgente sem link; mapa em saiu guarda e avisa", () => {
    const pag = decidirResposta(em("cozinha"),
      { tipo: "link", url: "https://link.mercadopago.com.br/abc" }, T0, op());
    expect(pag.acoes).toContainEqual({ tipo: "avisar_atendente", motivo: "link_pagamento_nao_confirmar", urgente: true });
    expect(temLink(pag.acoes)).toBe(false);
    const mapa = decidirResposta(em("saiu"),
      { tipo: "link", url: "https://maps.app.goo.gl/xyz" }, T0, op());
    expect(mapa.acoes.some((a) => a.tipo === "guardar_localizacao")).toBe(true);
    expect(mapa.acoes.some((a) => a.tipo === "avisar_atendente")).toBe(true);
    expect(temLink(mapa.acoes)).toBe(false);
  });
  it("3ª chamada e reclamação em cozinha avisam; desconhecido em saiu avisa", () => {
    const s3: SessaoConversa = { ...em("cozinha"), chamadasNaoAtendidas: 2 };
    const chamada = decidirResposta(s3, { tipo: "chamada_nao_atendida" }, T0, op());
    expect(chamada.acoes).toContainEqual({ tipo: "avisar_atendente", motivo: "chamada_insistente", urgente: true });
    expect(temLink(chamada.acoes)).toBe(false);
    const rec = decidirResposta(em("cozinha"), { tipo: "resposta_status", intencao: "reclamacao" }, T0, op());
    expect(rec.acoes).toContainEqual({ tipo: "avisar_atendente", motivo: "reclamacao_status", urgente: true });
    const desc = decidirResposta(em("saiu"), { tipo: "link", url: "https://bit.ly/x" }, T0, op());
    expect(desc.acoes.some((a) => a.tipo === "avisar_atendente")).toBe(true);
    expect(temLink(desc.acoes)).toBe(false);
  });
  it("cancelar/desistir em cozinha/saiu SEM gancho avisa atendente, não encerra", () => {
    for (const status of ["cozinha", "saiu"] as const) {
      for (const texto of ["quero cancelar", "desisti"]) {
        const r = decidirResposta(em(status), { tipo: "texto", texto }, T0, op()); // sem intencaoUrgente
        expect(r.acoes).toContainEqual(
          { tipo: "avisar_atendente", motivo: "cancelar_pedido_em_andamento", urgente: true });
        expect(temLink(r.acoes)).toBe(false);
        expect(r.sessao.statusPedido).toBe(status); // não encerrou por conta própria
        expect(r.sessao.etapaEnviada).toBe(3);
      }
    }
  });
  it("quieto não bloqueia desisti, localização, pagamento nem urgente", () => {
    const quieto: SessaoConversa = { ...criarSessao("55999990000"), quietoAteMs: T0 + 10 * MIN, ultimaAtividadeMs: T0 };
    const desisti = decidirResposta(quieto, { tipo: "texto", texto: "desisti" }, T0, op());
    expect(enviar(desisti.acoes)!.texto).toBe(MENSAGEM_DESPEDIDA);
    expect(desisti.sessao.quietoAteMs).toBeNull();
    const mapa = decidirResposta(quieto, { tipo: "link", url: "https://maps.app.goo.gl/xyz" }, T0, op());
    expect(mapa.acoes.some((a) => a.tipo === "guardar_localizacao")).toBe(true);
    const pag = decidirResposta(quieto, { tipo: "link", url: "https://nubank.com.br/pagar/x" }, T0, op());
    expect(pag.acoes.some((a) => a.tipo === "avisar_atendente")).toBe(true);
    const urgente = decidirResposta(quieto, { tipo: "texto", texto: "quero falar com dono" }, T0,
      { ...op(), intencaoUrgente: () => "dono" });
    expect(urgente.acoes).toContainEqual({ tipo: "avisar_atendente", motivo: "dono", urgente: true });
  });
});

describe("auditoria: encaminhada com textoProprio", () => {
  const s0 = (): SessaoConversa => ({ ...criarSessao("55999990000"), etapaEnviada: 2, ultimaAtividadeMs: T0 });
  it("tipo texto + encaminhada + textoProprio desisti: para, não manda link", () => {
    const r = decidirResposta(s0(),
      { tipo: "texto", encaminhada: true, texto: "corrente da sorte", textoProprio: "desisti" }, T0, op());
    expect(temLink(r.acoes)).toBe(false);
    expect(enviar(r.acoes)!.texto).toBe(MENSAGEM_DESPEDIDA);
  });
  it("corrente com 'desisti' + texto próprio 'quero pedir': segue o próprio", () => {
    const r = decidirResposta(s0(),
      { tipo: "texto", encaminhada: true, texto: "desisti de tudo", textoProprio: "quero pedir" }, T0, op());
    expect(temLink(r.acoes)).toBe(true);
    expect(enviar(r.acoes)!.etapa).toBe(3);
  });
  it("textoProprio só espaços = só encaminhada (ignora, não avança)", () => {
    const r = decidirResposta(s0(),
      { tipo: "encaminhada", texto: "corrente", textoProprio: "   " }, T0, op());
    expect(temLink(r.acoes)).toBe(false);
    expect(r.sessao.etapaEnviada).toBe(2);
    expect(r.sessao.correntesSeguidas).toBe(1);
  });
  it("correntes seguidas de verdade: mensagem real no meio zera a contagem", () => {
    let s = s0();
    const corrente = { tipo: "encaminhada", texto: "corrente" } as const;
    s = decidirResposta(s, corrente, T0, op()).sessao;
    s = decidirResposta(s, corrente, T0 + MIN, op()).sessao;
    expect(s.correntesSeguidas).toBe(2);
    s = decidirResposta(s, { tipo: "link", url: "https://maps.app.goo.gl/xyz" }, T0 + 2 * MIN, op()).sessao;
    expect(s.correntesSeguidas).toBe(0); // mapa real quebra a sequência
    s = decidirResposta(s, corrente, T0 + 3 * MIN, op()).sessao;
    expect(s.quietoAteMs).toBeNull(); // 1 corrente só, sem quieto
  });
  it("grupo tem anti-spam; encaminhada/grupo com atendente assumiu não avisam nem contam", () => {
    const r1 = decidirResposta(s0(), { tipo: "grupo" }, T0, op());
    expect(r1.acoes.some((a) => a.tipo === "avisar_atendente")).toBe(true);
    const r2 = decidirResposta(r1.sessao, { tipo: "grupo" }, T0 + MIN, op());
    expect(r2.acoes).toEqual([{ tipo: "silencio", motivo: "grupo_anti_spam" }]);
    const humana = atendenteRespondeu(s0());
    expect(decidirResposta(humana, { tipo: "grupo" }, T0, op()).acoes)
      .toEqual([{ tipo: "silencio", motivo: "atendente_assumiu" }]);
    const enc = decidirResposta(humana, { tipo: "encaminhada", texto: "corrente" }, T0, op());
    expect(enc.sessao.correntesSeguidas).toBe(0);
  });
});

describe("auditoria: desistência completa, despedida e dúvida (área 2)", () => {
  it("certezas e jeitos errados aprovados", () => {
    for (const t of ["não precisa", "para por aí", "encerra", "já comprei em outro lugar",
      "desisti de esperar", "não quero", "fica para outro dia", "dezisti", "desitir",
      "cansela", "nao qero mais", "nao quero mas", "n quero mais", "dexa pra la",
      "nao vou pedi", "já pedi em outro luga", "cansei d espera"]) {
      expect(ehDesistencia(t), t).toBe(true);
    }
    expect(ehDesistencia("eskese")).toBe(false); // esquece = dúvida
    expect(ehDuvida("eskese")).toBe(true);
    expect(ehDesistencia("ainda quero cancelar")).toBe(true);
    expect(ehDesistencia("pode parar de mandar link, quero pedir")).toBe(false);
    expect(ehDesistencia("não quero cancelar")).toBe(false);
  });
  it("desistência manda última mensagem sem link e 'obrigado' não ressuscita", () => {
    let s = criarSessao("55999990000");
    s = decidirResposta(s, { tipo: "texto", texto: "oi" }, T0, op()).sessao;
    const r = decidirResposta(s, { tipo: "texto", texto: "não precisa" }, T0 + MIN, op());
    expect(enviar(r.acoes)!.texto).toBe(MENSAGEM_DESPEDIDA);
    expect(temLink(r.acoes)).toBe(false);
    const obrigado = decidirResposta(r.sessao, { tipo: "texto", texto: "obrigado" }, T0 + 2 * MIN, op());
    expect(temLink(obrigado.acoes)).toBe(false);
    const voltou = decidirResposta(r.sessao, { tipo: "texto", texto: "quero pedir" }, T0 + 3 * MIN, op());
    expect(enviar(voltou.acoes)!.etapa).toBe(1); // querer pedir reabre
  });
  it("dúvida acolhe com mensagem aprovada e cai no ciclo 6–9", () => {
    const r = decidirResposta(criarSessao("55999990000"),
      { tipo: "texto", texto: "tá demorando" }, T0, op());
    expect(enviar(r.acoes)!.texto).toContain("Entendi sua pressa");
    expect(enviar(r.acoes)!.etapa).toBe(6); // não é saudação etapa 1
    expect(temLink(r.acoes)).toBe(true);
    const insiste = decidirResposta(r.sessao, { tipo: "texto", texto: "ainda tá demorando" }, T0 + MIN, op());
    expect(enviar(insiste.acoes)!.etapa).toBe(7);
  });
});

describe("auditoria: picadas trava, vencida, completa e contagem", () => {
  it("trava ~20s: mensagem logo depois da resposta não manda outro link já", () => {
    const r1 = iniciarRajada("oi", T0);
    const fim = tickRajada(r1.estado, T0 + 2000);
    expect(fim.responder).toBe(true);
    expect(fim.estado.travaAteMs).toBe(T0 + 22000);
    const depois = adicionarNaRajada(fim.estado, "ei", T0 + 3000);
    expect(depois.estado.prazoMs).toBe(T0 + 22000); // segura até a trava
    expect(tickRajada(depois.estado, T0 + 10000).responder).toBe(false);
    expect(tickRajada(depois.estado, T0 + 22000).responder).toBe(true);
    // certeza fura a trava
    const certeza = adicionarNaRajada(fim.estado, "desisti", T0 + 3000);
    expect(certeza.estado.encerrada).toBe(true);
    expect(enviar(certeza.acoes)!.texto).toBe(MENSAGEM_DESPEDIDA);
    // iniciarRajada com trava explícita também segura
    const nova = iniciarRajada("quero pedir", T0 + 3000, { travaAteMs: T0 + 22000 });
    expect(nova.estado.prazoMs).toBe(T0 + 22000);
  });
  it("rajada vencida não junta mensagem 1min depois (tick antes)", () => {
    const r1 = iniciarRajada("oi", T0);
    const tarde = adicionarNaRajada(r1.estado, "ei", T0 + 60 * 1000);
    expect(tarde.estado.textos).toEqual(["oi"]); // não misturou
    expect(tarde.acoes).toEqual([{ tipo: "silencio", motivo: "rajada_vencida_tick_antes" }]);
  });
  it("'completa' menos frágil: palavra solta e saudação longa esperam", () => {
    for (const t of ["quero", "link", "preço", "boa noite tudo bem com voces", "oi boa noite"]) {
      expect(mensagemCompleta(t), t).toBe(false);
    }
    expect(mensagemCompleta("quero pedir")).toBe(true);
    expect(mensagemCompleta("vocês estão abertos?")).toBe(true);
    expect(mensagemCompleta("manda o cardapio")).toBe(true);
  });
  it("desistência na rajada traz despedida; em andamento avisa atendente", () => {
    const r = iniciarRajada("desisti", T0);
    expect(enviar(r.acoes)!.texto).toBe(MENSAGEM_DESPEDIDA);
    const emAndamento = iniciarRajada("quero cancelar", T0, { pedidoEmAndamento: true });
    expect(emAndamento.acoes).toContainEqual(
      { tipo: "avisar_atendente", motivo: "cancelar_pedido_em_andamento", urgente: true });
    expect(temLink(emAndamento.acoes)).toBe(false);
  });
});

describe("auditoria: link do cliente por host, intenção junto", () => {
  const s0 = () => criarSessao("55999990000");
  it("substring não classifica: pixel/pixabay/evil/cardapio-falso", () => {
    expect(classificarLinkCliente("https://pixel.com/x")).toBe("desconhecido");
    expect(classificarLinkCliente("https://exemplo.com/pixabay")).toBe("desconhecido");
    expect(classificarLinkCliente("https://evil.com/?x=maps.google.com")).toBe("desconhecido");
    expect(classificarLinkCliente("https://evil.com/waze.com")).toBe("desconhecido");
    expect(classificarLinkCliente("https://chefedapizza.com.br/cardapio-falso")).toBe("desconhecido");
    expect(classificarLinkCliente("https://chefedapizza.com.br.evil.com/cardapio")).toBe("desconhecido");
    expect(classificarLinkCliente("https://maps.google.com@evil.com/x")).toBe("desconhecido");
    expect(classificarLinkCliente("https://www.google.com/maps/place/x")).toBe("mapa");
    expect(classificarLinkCliente("javascript:alert(1)")).toBe("desconhecido");
    // URL guardada é só a de mapa, normalizada e sem credencial
    expect(analisarUrlCliente("https://evil.com/waze.com").urlSegura).toBeNull();
    expect(analisarUrlCliente("https://user:senha@maps.app.goo.gl/xyz").urlSegura)
      .toBe("https://maps.app.goo.gl/xyz");
  });
  it("mapa+'meu endereço' e pagamento+'pix' NÃO mandam sequência", () => {
    const mapa = decidirResposta(s0(),
      { tipo: "link", url: "https://maps.app.goo.gl/xyz", textoJunto: "meu endereço" }, T0, op());
    expect(mapa.acoes.some((a) => a.tipo === "guardar_localizacao")).toBe(true);
    expect(temLink(mapa.acoes)).toBe(false);
    const pag = decidirResposta(s0(),
      { tipo: "link", url: "https://link.mercadopago.com.br/abc", textoJunto: "já vou pagar no pix" }, T0, op());
    expect(temLink(pag.acoes)).toBe(false);
    expect(querPedirDeVerdade("meu endereço")).toBe(false);
    expect(querPedirDeVerdade("quero pedir")).toBe(true);
  });
  it("desconhecido/encurtado + 'quero pedir': avisa e segue a intenção", () => {
    const r = decidirResposta(s0(),
      { tipo: "link", url: "https://bit.ly/abc", textoJunto: "quero pedir" }, T0, op());
    expect(r.acoes.some((a) => a.tipo === "avisar_atendente")).toBe(true);
    expect(temLink(r.acoes)).toBe(true);
  });
});

describe("auditoria: encerramento zera, 30min idempotente, códigos com teto", () => {
  it("encerrarConversa zera relógio/correntes/quieto/reação/chamadas", () => {
    const s: SessaoConversa = {
      ...criarSessao("55999990000"), etapaEnviada: 5, ultimaAtividadeMs: T0,
      correntesSeguidas: 2, quietoAteMs: T0 + 10 * MIN, reagiuFigurinha: true,
      chamadasNaoAtendidas: 3, ultimaChamadaMs: T0,
    };
    const fim = encerrarConversa(s, "30min");
    expect(fim.ultimaAtividadeMs).toBeNull();
    expect(fim.correntesSeguidas).toBe(0);
    expect(fim.quietoAteMs).toBeNull();
    expect(fim.reagiuFigurinha).toBe(false);
    expect(fim.chamadasNaoAtendidas).toBe(0);
    // idempotente: varredura repetida não repete desistiu
    const uma = verificarSilencio30min({ ...s, quietoAteMs: null }, T0 + 31 * MIN);
    expect(uma.desistiu).toBe(true);
    expect(verificarSilencio30min(uma.sessao, T0 + 32 * MIN).desistiu).toBe(false);
    expect(verificarSilencio30min(uma.sessao, T0 + 90 * MIN).desistiu).toBe(false);
  });
  it("pedido do dono vira cozinha (sem etapa 1 depois); sem DDD não confere", () => {
    let s = criarSessao("55999990000");
    const e = emitirCodigo(s, T0, op()); s = e.sessao;
    const semDdd = registrarPedidoComCodigo(s, e.codigo, "999990000", T0 + MIN);
    expect(semDdd.contouParaDono).toBe(false);
    expect(semDdd.motivo).toBe("numero_sem_ddd_nao_confere");
    const dono = registrarPedidoComCodigo(s, e.codigo, "55999990000", T0 + MIN);
    expect(dono.contouParaDono).toBe(true);
    expect(dono.sessao.statusPedido).toBe("cozinha");
    const depois = decidirResposta(dono.sessao, { tipo: "texto", texto: "oi" }, T0 + 2 * MIN, op());
    expect(temLink(depois.acoes)).toBe(false); // não ressuscita sequência
  });
  it("emitirCodigo: fonte travada não trava em loop; array vazio gera código; teto de vivos", () => {
    const travada = () => new Uint8Array(8).fill(7);
    let s = criarSessao("55999990000");
    const codigos = new Set<string>();
    for (let i = 0; i < 5; i++) {
      const e = emitirCodigo(s, T0 + i, { aleatorio: travada });
      s = e.sessao; codigos.add(e.codigo);
    }
    expect(codigos.size).toBe(5); // terminou e diferenciou
    expect(gerarCodigo(() => new Uint8Array(0))).toMatch(/^[a-z2-9]{8}$/);
    const alea = aleatorioFixo();
    let s2 = criarSessao("55999990000");
    for (let i = 0; i < MAX_CODIGOS_VIVOS + 10; i++) {
      s2 = emitirCodigo(s2, T0 + i, { aleatorio: alea }).sessao;
    }
    expect(s2.codigos.filter((c) => c.vivo)).toHaveLength(MAX_CODIGOS_VIVOS);
    expect(s2.codigos.length).toBeLessThanOrEqual(MAX_CODIGOS_VIVOS);
  });
  it("chamada a cada 50s não agrupa p/ sempre nem spama urgente", () => {
    let s = criarSessao("55999990000");
    let urgentes = 0;
    for (let i = 0; i < 6; i++) {
      const r = decidirResposta(s, { tipo: "chamada_nao_atendida" }, T0 + i * 50 * 1000, op());
      s = r.sessao;
      urgentes += r.acoes.filter((a) => a.tipo === "avisar_atendente" && a.urgente).length;
    }
    expect(urgentes).toBe(1); // só ao virar 3ª; cooldown segura o resto
  });
  it("coração fora de entregue reage sem link e sem contar", () => {
    const r = decidirResposta(criarSessao("55999990000"), { tipo: "emoji", emoji: "❤️" }, T0, op());
    expect(r.acoes).toEqual([{ tipo: "reagir", emoji: "💛" }]);
    expect(r.contouInsistencia).toBe(false);
  });
});

describe("reauditoria: host mapa, negação quero pedir, ? genérica em andamento", () => {
  const s0 = () => criarSessao("55999990000");
  const em = (statusPedido: "cozinha" | "saiu"): SessaoConversa =>
    ({ ...criarSessao("55999990000"), statusPedido, etapaEnviada: 3, ultimaAtividadeMs: T0 });

  it("A: maps.google.<sufixo real> é mapa; sufixo atacante é desconhecido", () => {
    for (const url of [
      "https://maps.google.com.evil.com/",
      "https://maps.google.evil.com/",
      "https://maps.google.co.uk.evil.com/x",
      "https://maps.google.com.br.evil.com/x",
    ]) {
      expect(classificarLinkCliente(url), url).toBe("desconhecido");
      expect(analisarUrlCliente(url).urlSegura, url).toBeNull();
    }
    for (const url of [
      "https://maps.google.com/?q=rua+x",
      "https://maps.google.com.br/?q=rua+x",
      "https://maps.google.co.uk/?q=rua+x",
    ]) {
      expect(classificarLinkCliente(url), url).toBe("mapa");
      expect(analisarUrlCliente(url).urlSegura, url).toBe(url);
    }
    // Em saiu, host atacante NÃO guarda localização: avisa como desconhecido
    const r = decidirResposta(em("saiu"),
      { tipo: "link", url: "https://maps.google.com.evil.com/" }, T0, op());
    expect(r.acoes.some((a) => a.tipo === "guardar_localizacao")).toBe(false);
    expect(r.acoes).toContainEqual({ tipo: "avisar_atendente", motivo: "link_desconhecido" });
    expect(temLink(r.acoes)).toBe(false);
  });

  it("B: negação antes/depois de 'quero pedir' não é querer pedir", () => {
    for (const t of [
      "não quero pedir", "nunca quero pedir", "quero pedir não",
      "quero pedir não, obrigado", "para de mandar link, não quero pedir",
      "não quero pedir, para de mandar link", "não manda o link",
      "manda o link não", "não quero o cardápio",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(false);
    }
    // Controles positivos: negação de outra coisa não apaga o querer pedir
    for (const t of [
      "quero pedir", "não quero cancelar, quero pedir",
      "desisti da coca, quero pedir só pizza",
      "pode parar de mandar link, quero pedir", "não quero cebola, quero pedir",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(true);
    }
    expect(ehDesistencia("para de mandar link, não quero pedir")).toBe(true);
    expect(ehDesistencia("quero pedir não, obrigado")).toBe(true);
    expect(ehDesistencia("pode parar de mandar link, quero pedir")).toBe(false);
  });

  it("B: texto, cooldown e link junto com 'não quero pedir' não mandam link", () => {
    // Texto comum: despedida sem link (nunca etapa 1)
    for (const t of ["para de mandar link, não quero pedir",
      "não quero pedir, para de mandar link", "quero pedir não, obrigado"]) {
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
    }
    // Cooldown pós-desistência: não reabre
    const encerrada = decidirResposta(s0(), { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    const noCooldown = decidirResposta(encerrada,
      { tipo: "texto", texto: "para de mandar link, não quero pedir" }, T0 + MIN, op());
    expect(temLink(noCooldown.acoes)).toBe(false);
    expect(noCooldown.acoes).toEqual([{ tipo: "silencio", motivo: "desistencia_ja_encerrada" }]);
    // Link desconhecido junto: avisa, sem sequência com link
    const comLink = decidirResposta(s0(),
      { tipo: "link", url: "https://bit.ly/abc", textoJunto: "não quero pedir" }, T0, op());
    expect(comLink.acoes.some((a) => a.tipo === "avisar_atendente")).toBe(true);
    expect(temLink(comLink.acoes)).toBe(false);
  });

  it("C: '?' genérica em cozinha/saiu avisa atendente, sem texto de status", () => {
    for (const status of ["cozinha", "saiu"] as const) {
      for (const texto of ["vocês têm coca?", "qual o preço da pizza?",
        "meu endereço é rua x, tá?"]) {
        const r = decidirResposta(em(status), { tipo: "texto", texto }, T0, op());
        expect(enviar(r.acoes), `${status}: ${texto}`).toBeUndefined();
        expect(temLink(r.acoes), `${status}: ${texto}`).toBe(false);
        expect(r.acoes).toContainEqual(
          { tipo: "avisar_atendente", motivo: "pergunta_em_andamento" });
        expect(r.sessao.etapaEnviada).toBe(3);
      }
      // Pergunta de status de verdade continua recebendo o status
      const statusR = decidirResposta(em(status),
        { tipo: "texto", texto: "cadê meu pedido?" }, T0, op());
      expect(enviar(statusR.acoes)!.texto).toContain(
        status === "cozinha" ? "cozinha" : "saiu para entrega");
      expect(statusR.acoes.some((a) => a.tipo === "avisar_atendente")).toBe(false);
    }
    const demorando = decidirResposta(em("cozinha"),
      { tipo: "texto", texto: "tá demorando?" }, T0, op());
    expect(enviar(demorando.acoes)!.texto).toContain("cozinha");
  });
});

describe("reauditoria2: B negação com palavra no meio, C status com contexto", () => {
  const s0 = () => criarSessao("55999990000");
  const em = (statusPedido: "cozinha" | "saiu"): SessaoConversa =>
    ({ ...criarSessao("55999990000"), statusPedido, etapaEnviada: 3, ultimaAtividadeMs: T0 });
  const NEGADOS = [
    "nunca mais quero pedir", "para de mandar link, nunca mais quero pedir",
    "nunca mais vou pedir", "nunca mais quero uma pizza",
    "nunca mais manda o link", "não mais quero pedir",
    "jamais mais vou pedir", "nem pensar quero pedir",
    "de jeito nenhum quero pedir", "quero pedir nunca mais",
    "manda o link nunca mais", "nem pensar em pedir",
    "nunca mais vou querer pedir", "não peço mais aqui",
    "nunca mais, quero pedir", "de jeito nenhum, manda o link",
  ];

  it("B: negação com palavra no meio não é querer pedir e é desistência", () => {
    for (const t of NEGADOS) {
      expect(querPedirDeVerdade(t), t).toBe(false);
      expect(ehDesistencia(t), t).toBe(true);
    }
    // Controles positivos da reauditoria: negação de outra coisa não apaga
    for (const t of [
      "não quero cancelar quero pedir", "não quero pizza quero pedir",
      "não, quero pedir sim", "não quero cancelar, quero pedir",
      "desisti da coca, quero pedir só pizza",
      "nunca mais quero coca, quero pedir pizza",
      "pode parar de mandar link, quero pedir",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(true);
      expect(ehDesistencia(t), t).toBe(false);
    }
  });

  it("B: texto, cooldown, link junto e rajada não mandam link", () => {
    for (const t of NEGADOS.slice(0, 9)) {
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(true);
      expect(enviar(rajada.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      expect(tickRajada(rajada.estado, T0).responder, t).toBe(false);
    }
    // Cooldown pós-desistência: não reabre a conversa
    const encerrada = decidirResposta(s0(), { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    const noCooldown = decidirResposta(encerrada,
      { tipo: "texto", texto: "nunca mais quero pedir" }, T0 + MIN, op());
    expect(temLink(noCooldown.acoes)).toBe(false);
    expect(noCooldown.acoes).toEqual([{ tipo: "silencio", motivo: "desistencia_ja_encerrada" }]);
    // Link desconhecido junto: avisa e despede, sem sequência com link
    const comLink = decidirResposta(s0(),
      { tipo: "link", url: "https://bit.ly/abc", textoJunto: "nunca mais quero pedir" }, T0, op());
    expect(comLink.acoes.some((a) => a.tipo === "avisar_atendente")).toBe(true);
    expect(temLink(comLink.acoes)).toBe(false);
    expect(enviar(comLink.acoes)!.texto).toBe(MENSAGEM_DESPEDIDA);
    // Picada: "nunca mais" + "quero pedir" junta e desiste
    const picada = adicionarNaRajada(iniciarRajada("nunca mais", T0).estado, "quero pedir", T0 + 500);
    expect(picada.estado.encerrada).toBe(true);
    expect(enviar(picada.acoes)!.texto).toBe(MENSAGEM_DESPEDIDA);
    // Com pedido em andamento: aviso urgente, sem link nem despedida
    const emAndamento = decidirResposta(em("cozinha"),
      { tipo: "texto", texto: "nunca mais quero pedir" }, T0, op());
    expect(emAndamento.acoes).toContainEqual(
      { tipo: "avisar_atendente", motivo: "cancelar_pedido_em_andamento", urgente: true });
    expect(temLink(emAndamento.acoes)).toBe(false);
  });

  it("C: palavra de status sozinha não basta — genérica avisa, sem status", () => {
    for (const status of ["cozinha", "saiu"] as const) {
      for (const texto of [
        "o motoboy tem troco?", "o motoboy aceita pix?",
        "o entregador aceita cartão?", "vocês têm coca pronta?",
        "a coca tá pronta?", "tem previsão de abrir domingo?",
        "qual a previsão do tempo?", "qual o status do meu cadastro?",
        "a pizza saiu do forno?", "saiu pizza nova no cardapio?",
        "chegou coca nova?", "tem demora pra abrir?",
        "coca pronta?", "quando abre?",
      ]) {
        const r = decidirResposta(em(status), { tipo: "texto", texto }, T0, op());
        expect(enviar(r.acoes), `${status}: ${texto}`).toBeUndefined();
        expect(temLink(r.acoes), `${status}: ${texto}`).toBe(false);
        expect(r.acoes, `${status}: ${texto}`).toContainEqual(
          { tipo: "avisar_atendente", motivo: "pergunta_em_andamento" });
        expect(r.sessao.etapaEnviada).toBe(3);
      }
    }
  });

  it("C: status de verdade continua recebendo o texto de status", () => {
    for (const texto of [
      "meu pedido tá pronto?", "o entregador já saiu?", "cadê meu pedido?",
      "tá demorando?", "já saiu?", "cadê?", "tem previsão de entrega?",
      "minha pizza já saiu?", "onde tá meu pedido?", "quanto tempo demora?",
      "o motoboy tá chegando?", "qual o status do meu pedido?",
      "meu pedido com coca tá pronto?",
    ]) {
      const r = decidirResposta(em("cozinha"), { tipo: "texto", texto }, T0, op());
      expect(enviar(r.acoes)!.texto, texto).toContain("cozinha");
      expect(temLink(r.acoes), texto).toBe(false);
      expect(r.acoes.some((a) => a.tipo === "avisar_atendente"), texto).toBe(false);
    }
    const saiu = decidirResposta(em("saiu"),
      { tipo: "texto", texto: "o entregador já saiu?" }, T0, op());
    expect(enviar(saiu.acoes)!.texto).toContain("saiu para entrega");
  });

  it("C: pergunta sem '?', 1 palavra e '???' em andamento não some", () => {
    for (const texto of ["vocês têm coca", "qual o preco da pizza", "coca?", "preço?", "preço"]) {
      const r = decidirResposta(em("cozinha"), { tipo: "texto", texto }, T0, op());
      expect(enviar(r.acoes), texto).toBeUndefined();
      expect(r.acoes, texto).toContainEqual(
        { tipo: "avisar_atendente", motivo: "pergunta_em_andamento" });
    }
    const pont = decidirResposta(em("cozinha"), { tipo: "pontuacao", texto: "???" }, T0, op());
    expect(pont.acoes).toContainEqual(
      { tipo: "avisar_atendente", motivo: "pergunta_em_andamento" });
    expect(temLink(pont.acoes)).toBe(false);
    // Saudação/agradecimento continua silêncio sem aviso nem status
    for (const texto of ["oi", "obrigado", "boa noite", "tá bom"]) {
      const r = decidirResposta(em("cozinha"), { tipo: "texto", texto }, T0, op());
      expect(r.acoes, texto).toEqual(
        [{ tipo: "silencio", motivo: "pedido_em_andamento_sem_pergunta" }]);
    }
  });

  it("C: querer pedir mais em andamento avisa, sem status nem link", () => {
    const produto = decidirResposta(em("cozinha"), { tipo: "produto_catalogo" }, T0, op());
    expect(produto.acoes).toContainEqual(
      { tipo: "avisar_atendente", motivo: "quer_pedir_em_andamento" });
    expect(temLink(produto.acoes)).toBe(false);
    const status = decidirResposta(em("cozinha"),
      { tipo: "resposta_status", intencao: "quer_pedir" }, T0, op());
    expect(enviar(status.acoes)).toBeUndefined();
    expect(status.acoes).toContainEqual(
      { tipo: "avisar_atendente", motivo: "quer_pedir_em_andamento" });
    const link = decidirResposta(em("cozinha"),
      { tipo: "link", url: "chefedapizza.com.br/cardapio", textoJunto: "quero pedir mais" }, T0, op());
    expect(link.acoes).toContainEqual(
      { tipo: "avisar_atendente", motivo: "quer_pedir_em_andamento" });
    expect(temLink(link.acoes)).toBe(false);
  });
});

describe("reauditoria3: B generalizando construção, C pergunta curta genérica", () => {
  const s0 = () => criarSessao("55999990000");
  const em = (statusPedido: "cozinha" | "saiu"): SessaoConversa =>
    ({ ...criarSessao("55999990000"), statusPedido, etapaEnviada: 3, ultimaAtividadeMs: T0 });
  // B: mesma construção, substantivo/quantificador trocado — e
  // combinações fora da lista da reauditoria (generalização).
  const NEGADOS_FORTE = [
    "de forma nenhuma quero pedir", "de maneira alguma quero pedir",
    "de modo nenhum quero pedir", "de modo algum quero pedir",
    "de jeito algum quero pedir", "em hipótese alguma quero pedir",
    "em hipótese nenhuma quero pedir", "jamais em tempo algum quero pedir",
    "de forma alguma quero pedir", "de maneira nenhuma quero pedir",
    "sob hipótese alguma quero pedir", "em circunstância alguma quero pedir",
    "de nenhuma forma quero pedir", "em tempo nenhum vou pedir",
    "de modo nenhum manda o link",
  ];
  // B2: negação forte depois da frase, separada por pontuação.
  const NEGADOS_DEPOIS = [
    "quero pedir, nunca mais", "quero pedir. nunca mais",
    "quero pedir... nunca mais", "manda o link, de jeito nenhum",
    "quero pedir, de forma nenhuma", "manda o link. em hipótese alguma",
  ];
  // B3: cadeia verbal, "mais" em qualquer posição.
  const NEGADOS_CADEIA = [
    "não vou mais pedir", "não vou mais comprar aqui",
    "não vou mais querer pedir", "não vou comprar mais",
    "não quero mais comprar", "jamais vou comprar",
    "jamais compro aqui", "nunca vou comprar aqui",
    "não quero mais pedir", "não vou pedir mais",
    "nunca mais vou comprar", "não compro mais aqui",
    "não pretendo pedir", "jamais peço aqui",
  ];
  // Menores da mesma família: recusa explícita de link/pedir.
  const NEGADOS_MENORES = [
    "não me manda mais link", "não manda mais link",
    "não mandem mais link", "nem manda link", "não quero link nenhum",
    "parem de mandar link", "para com esse link", "link não, obrigado",
    "pedir eu não quero", "quero não", "nuunca mais quero pedir",
  ];
  const TODOS_NEGADOS = [
    ...NEGADOS_FORTE, ...NEGADOS_DEPOIS, ...NEGADOS_CADEIA, ...NEGADOS_MENORES,
  ];

  it("B: construção generalizada não é querer pedir e é desistência", () => {
    for (const t of TODOS_NEGADOS) {
      expect(querPedirDeVerdade(t), t).toBe(false);
      expect(ehDesistencia(t), t).toBe(true);
    }
  });

  it("B: positivos da reauditoria continuam positivos", () => {
    for (const t of [
      "não quero cancelar quero pedir", "não quero pizza quero pedir",
      "não, quero pedir sim", "não quero cancelar, quero pedir",
      "desisti da coca, quero pedir só pizza", "não quero coca, manda o link",
      "de jeito nenhum quero coca, quero pedir pizza",
      "nem pensar em coca, quero pedir", "não mais coca, quero pedir",
      "nunca mais quero coca mas quero pedir pizza",
      // B2 cuidado: trecho seguinte nega o ITEM, não o pedir.
      "quero pedir, nunca mais coca", "quero pedir nunca mais coca",
      "parem de mandar link, quero pedir",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(true);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
    }
  });

  it("B: texto, cooldown, link junto, rajada e cozinha (urgente) sem link", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of TODOS_NEGADOS) {
      // texto puro: despedida sem link, nunca etapa 1
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      // cooldown pós-desistência: não reabre
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(temLink(cd.acoes), t).toBe(false);
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "desistencia_ja_encerrada" }]);
      // link desconhecido junto: avisa E despede, sem sequência
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes.some((a) => a.tipo === "avisar_atendente"), t).toBe(true);
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      // rajada: encerra com despedida, tick não libera p/ etapa 1
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(true);
      expect(enviar(rajada.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      expect(tickRajada(rajada.estado, T0 + 10 * MIN).responder, t).toBe(false);
      // cozinha: aviso URGENTE de cancelar, sem link nem despedida
      const coz = decidirResposta(em("cozinha"), { tipo: "texto", texto: t }, T0, op());
      expect(coz.acoes, t).toContainEqual(
        { tipo: "avisar_atendente", motivo: "cancelar_pedido_em_andamento", urgente: true });
      expect(temLink(coz.acoes), t).toBe(false);
      expect(enviar(coz.acoes), t).toBeUndefined();
    }
  });

  it("C: pergunta curta genérica em cozinha/saiu avisa, sem texto de status", () => {
    for (const status of ["cozinha", "saiu"] as const) {
      for (const texto of [
        "onde vocês ficam?", "onde vocês estão?", "vocês ficam onde?",
        "onde é?", "onde fica?", "quando começa?", "começa quando?",
        "quando vocês voltam?", "chegou alguém?", "saiu alguém?",
        "cadê vocês?", "o motoboy vem buscar?", "a caminho de onde?",
        "minha pizza de ontem tava pronta?",
      ]) {
        const r = decidirResposta(em(status), { tipo: "texto", texto }, T0, op());
        expect(enviar(r.acoes), `${status}: ${texto}`).toBeUndefined();
        expect(temLink(r.acoes), `${status}: ${texto}`).toBe(false);
        expect(r.acoes, `${status}: ${texto}`).toContainEqual(
          { tipo: "avisar_atendente", motivo: "pergunta_em_andamento" });
        expect(r.sessao.etapaEnviada).toBe(3);
      }
    }
  });

  it("C: status curto de verdade continua recebendo o texto de status", () => {
    for (const texto of [
      "meu pedido tá pronto?", "o entregador já saiu?", "cadê meu pedido?",
      "já saiu?", "já chegou?", "tá demorando?", "previsão de entrega?",
      "onde tá meu pedido?", "quando chega meu pedido?", "cadê o motoboy?",
      "cadê?", "tá pronto?", "onde tá?", "quando chega?", "tá a caminho?",
    ]) {
      const r = decidirResposta(em("cozinha"), { tipo: "texto", texto }, T0, op());
      expect(enviar(r.acoes)!.texto, texto).toContain("cozinha");
      expect(temLink(r.acoes), texto).toBe(false);
      expect(r.acoes.some((a) => a.tipo === "avisar_atendente"), texto).toBe(false);
    }
    const saiu = decidirResposta(em("saiu"),
      { tipo: "texto", texto: "já saiu?" }, T0, op());
    expect(enviar(saiu.acoes)!.texto).toContain("saiu para entrega");
  });

  it("C menor: saudação/agradecimento com '?' não gera aviso em andamento", () => {
    for (const texto of ["oi?", "obrigado?", "tá bom?", "boa noite?"]) {
      const r = decidirResposta(em("cozinha"), { tipo: "texto", texto }, T0, op());
      expect(r.acoes, texto).toEqual(
        [{ tipo: "silencio", motivo: "pedido_em_andamento_sem_pergunta" }]);
    }
    // Palavra com conteúdo + "?" continua avisando.
    const coca = decidirResposta(em("cozinha"), { tipo: "texto", texto: "coca?" }, T0, op());
    expect(coca.acoes).toContainEqual(
      { tipo: "avisar_atendente", motivo: "pergunta_em_andamento" });
  });
});

describe("reauditoria4: opt-out claro + urgente junto de link", () => {
  const s0 = () => criarSessao("55999990000");
  const em = (statusPedido: "cozinha" | "saiu"): SessaoConversa =>
    ({ ...criarSessao("55999990000"), statusPedido, etapaEnviada: 3, ultimaAtividadeMs: T0 });
  // Bloqueante 1: opt-out comum de WhatsApp (objeto mensagem/cardápio/
  // lista/interesse, não só link) — lista exata da reauditoria 4.
  const OPT_OUT = [
    "para de mandar mensagem", "para de enviar mensagem",
    "para de mandar msg", "chega de mensagem",
    "não me manda mais mensagem", "não me envia mais nada",
    "não quero receber mais nada", "não quero receber mensagem",
    "não me chama mais", "me tira dessa lista", "me remove da lista",
    "exclui meu número", "não tenho interesse", "sem interesse",
    "não tenho interesse nenhum", "não insista",
    "para de mandar cardápio", "não manda mais esse cardápio",
    "não quero mais esse cardápio", "não vou mais querer nada aqui",
    "não quero mais saber de pizza", "já falei que não quero",
  ];
  // Mesma construção, verbo/objeto trocado (generalização, fora da lista).
  const OPT_OUT_VARIANTES = [
    "parem de enviar mensagens", "pare de me mandar msg",
    "chega de mandar cardápio", "não me envie mais mensagens",
    "não envia mais nada", "nunca mais me manda mensagem",
    "não me ligue mais", "para de me ligar", "me tira da lista",
    "remove meu número", "exclui meu contato", "quero sair da lista",
    "me descadastra", "sem nenhum interesse",
    "não tenho nenhum interesse", "não me interessa mais",
    "para de insistir", "não fica insistindo",
    "não quero mais saber disso", "já disse que não quero",
    "não quero receber spam", "me deixa em paz",
    "não fala mais comigo", "não me procura mais",
    "não me manda mais", "chega de propaganda", "basta de mensagem",
    "não quero mais contato", "para de receber mensagem",
    "não é pra mandar mais mensagem",
    "não quero que você me mande mensagem",
    "não tenho interesse em pizza", "sem interesse em pedir",
    "para de mandar menssagem", "não insista por favor",
    "chega dessas mensagens", "não vou mais querer saber de pizza",
    "não quero participar disso", "não tenho interesse obrigado",
  ];
  const TODOS_OPT_OUT = [...OPT_OUT, ...OPT_OUT_VARIANTES];

  it("opt-out: desistência sem link em texto, cooldown, link junto, rajada e cozinha/saiu", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of TODOS_OPT_OUT) {
      expect(querPedirDeVerdade(t), t).toBe(false);
      expect(ehDesistencia(t), t).toBe(true);
      // texto puro: despedida sem link, nunca etapa 1
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      // cooldown pós-desistência: não reabre
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(temLink(cd.acoes), t).toBe(false);
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "desistencia_ja_encerrada" }]);
      // link desconhecido junto: avisa E despede, sem sequência
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes.some((a) => a.tipo === "avisar_atendente"), t).toBe(true);
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      // rajada: encerra com despedida, tick não libera p/ etapa 1
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(true);
      expect(enviar(rajada.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      expect(tickRajada(rajada.estado, T0 + 10 * MIN).responder, t).toBe(false);
      // cozinha/saiu: aviso URGENTE de cancelar, sem link nem despedida
      for (const status of ["cozinha", "saiu"] as const) {
        const coz = decidirResposta(em(status), { tipo: "texto", texto: t }, T0, op());
        expect(coz.acoes, `${status}: ${t}`).toContainEqual(
          { tipo: "avisar_atendente", motivo: "cancelar_pedido_em_andamento", urgente: true });
        expect(temLink(coz.acoes), `${status}: ${t}`).toBe(false);
        expect(enviar(coz.acoes), `${status}: ${t}`).toBeUndefined();
      }
    }
  });

  it("opt-out: positivos vizinhos continuam com link", () => {
    for (const t of [
      // Positivos exatos da reauditoria 4.
      "para de mandar mensagem de voz, quero pedir",
      "sem interesse na coca, quero pedir pizza",
      "não tenho interesse em coca, manda o link",
      "para de mandar cardápio velho, manda o link novo",
      // Vizinhos da mesma família.
      "não insista na coca, quero pedir pizza",
      "me tira a coca do pedido, quero pedir",
      "para de mandar propaganda, quero pedir",
      "não quero cancelar, quero pedir",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(true);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
    }
  });

  it("opt-out: escopo/item e recusa simples de link não são desistência", () => {
    for (const t of [
      "não tenho interesse em coca", "sem interesse na coca",
      "para de mandar mensagem de voz", "para de mandar cardápio velho",
      "tira a coca do pedido", "remove o queijo", "não manda mais coca",
      "me tira uma dúvida", "não chama o motoboy mais",
      "para de chamar o motoboy", "não quero saber de coca",
      "já falei que não quero coca", "não insista na coca",
      "chega de demora", "não manda esse cardápio",
      // Decisão registrada anterior: recusa simples de link.
      "não quero receber link", "não manda o link", "não quero esse link",
    ]) {
      expect(ehDesistencia(t), t).toBe(false);
    }
  });

  // Bloqueante 2: urgente no texto junto de link não é engolido.
  const TEXTO_URGENTE = "quero falar com atendente urgente, paguei e não chegou";
  const ganchoLink = (e: { tipo: string; textoJunto?: string }) =>
    e.tipo === "link" && e.textoJunto?.includes("urgente") ? "urgente_area5" : null;
  const ganchoTexto = (e: { tipo: string; texto?: string }) =>
    e.tipo === "texto" && e.texto?.includes("urgente") ? "urgente_area5" : null;

  it("urgente junto de link oficial/mapa/desconhecido: base preservada + aviso urgente, sem link", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    const estados: Array<[string, SessaoConversa]> = [
      ["normal", { ...s0(), etapaEnviada: 2, ultimaAtividadeMs: T0 }],
      ["cozinha", em("cozinha")],
      ["saiu", em("saiu")],
      ["quieto", { ...s0(), etapaEnviada: 2, ultimaAtividadeMs: T0, quietoAteMs: T0 + 30 * MIN }],
      ["cooldown", encerrada],
    ];
    const links: Array<[string, string, string | null]> = [
      ["oficial", "chefedapizza.com.br/cardapio", null],
      ["mapa", "https://maps.google.com/?q=rua+x", "localizacao_recebida"],
      ["desconhecido", "https://exemplo.com/abc", "link_desconhecido"],
      ["encurtado", "https://bit.ly/abc", "link_encurtado"],
      ["pagamento", "https://mercadopago.com.br/pagar/x", "link_pagamento_nao_confirmar"],
    ];
    for (const [nomeEstado, sessao] of estados) {
      for (const [nomeLink, url, motivoBase] of links) {
        const r = decidirResposta(sessao,
          { tipo: "link", url, textoJunto: TEXTO_URGENTE }, T0 + MIN,
          { ...op(), intencaoUrgente: ganchoLink });
        const rotulo = `${nomeEstado}/${nomeLink}`;
        expect(r.acoes, rotulo).toContainEqual(
          { tipo: "avisar_atendente", motivo: "urgente_area5", urgente: true });
        if (motivoBase) {
          expect(r.acoes.some((a) =>
            a.tipo === "avisar_atendente" && a.motivo === motivoBase), rotulo).toBe(true);
        }
        if (nomeLink === "mapa") {
          expect(r.acoes.some((a) => a.tipo === "guardar_localizacao"), rotulo).toBe(true);
        }
        expect(temLink(r.acoes), rotulo).toBe(false);
        expect(enviar(r.acoes), rotulo).toBeUndefined();
        expect(r.contouInsistencia, rotulo).toBe(false);
        expect(r.sessao.etapaEnviada, rotulo).toBe(sessao.etapaEnviada);
      }
    }
  });

  it("urgente junto de link: gancho que só reconhece texto também avisa; atendente assumiu = silêncio", () => {
    // Gancho da área 5 escrito só p/ entrada texto: o textoJunto chega
    // como texto e o urgente não some.
    const r = decidirResposta(s0(),
      { tipo: "link", url: "chefedapizza.com.br/cardapio", textoJunto: TEXTO_URGENTE },
      T0, { ...op(), intencaoUrgente: ganchoTexto });
    expect(r.acoes).toContainEqual(
      { tipo: "avisar_atendente", motivo: "urgente_area5", urgente: true });
    expect(temLink(r.acoes)).toBe(false);
    // Urgente vence querer pedir junto do link oficial (sem sequência).
    const querEurgente = decidirResposta(s0(),
      { tipo: "link", url: "chefedapizza.com.br/cardapio", textoJunto: "quero pedir, mas é urgente falar com atendente" },
      T0, { ...op(), intencaoUrgente: ganchoLink });
    expect(querEurgente.acoes).toContainEqual(
      { tipo: "avisar_atendente", motivo: "urgente_area5", urgente: true });
    expect(temLink(querEurgente.acoes)).toBe(false);
    // Atendente assumiu: silêncio total, gancho nem é chamado.
    let chamou = false;
    const assumiu: SessaoConversa = { ...s0(), atendenteAssumiu: true };
    const silencioTotal = decidirResposta(assumiu,
      { tipo: "link", url: "https://maps.google.com/?q=x", textoJunto: TEXTO_URGENTE },
      T0, { ...op(), intencaoUrgente: () => { chamou = true; return "urgente_area5"; } });
    expect(silencioTotal.acoes).toEqual(
      [{ tipo: "silencio", motivo: "atendente_assumiu" }]);
    expect(chamou).toBe(false);
    // Sem urgente, link oficial continua o caminho normal (sequência).
    const normal = decidirResposta(s0(),
      { tipo: "link", url: "chefedapizza.com.br/cardapio", textoJunto: "quero pedir" },
      T0, { ...op(), intencaoUrgente: ganchoLink });
    expect(temLink(normal.acoes)).toBe(true);
  });
});

describe("reauditoria5: famílias de opt-out claro por construção (slots)", () => {
  const s0 = () => criarSessao("55999990000");
  const em = (statusPedido: "cozinha" | "saiu"): SessaoConversa =>
    ({ ...criarSessao("55999990000"), statusPedido, etapaEnviada: 3, ultimaAtividadeMs: T0 });
  // Furos da reauditoria 5: famílias que escapavam de ehDesistencia.
  const FUROS = [
    // parar/não-me-…-mais + incomodar/importunar/encher (o saco)
    "para de incomodar", "não me incomoda mais",
    "para de importunar", "não me importuna mais",
    "para de encher o saco", "não me enche mais", "não enche o saco",
    // deletar/deleta + número/cadastro/contato; exclusão + alvo
    "deleta meu número", "deletar meu cadastro", "deleta meu contato",
    "quero a exclusão do meu número",
    "solicito a exclusão do meu cadastro",
    // não aguento/suporto mais receber (mensagem/isso)
    "não aguento mais receber mensagem",
    "não suporto mais receber isso", "não aguento mais receber",
    // não autorizo + contato/mensagens/envio/mais contato
    "não autorizo contato", "não autorizo mensagens",
    "não autorizo o envio de mensagens", "não autorizo mais contato",
    // cliente
    "não quero ser cliente", "não sou mais cliente",
    "não quero mais ser cliente", "não quero ser cliente daí",
    // interesse zero invertido; coisas genérico; encerra/fecha cadastro
    "interesse zero", "para de mandar coisas",
    "para de enviar essas coisas",
    "encerra meu cadastro", "fecha meu cadastro",
  ];
  // Mesmos slots, peças trocadas (generalização, fora da lista).
  const VARIANTES = [
    "parem de incomodar", "pare de me importunar",
    "chega de incomodar", "não incomoda mais", "para de me encher",
    "parem de encher meu saco", "não me perturba mais",
    "deleta o meu cadastro", "quero deletar meu número",
    "me deleta", "exclusão do meu número",
    "solicito a remoção do meu contato",
    "quero a exclusão do cadastro",
    "não suporto mais isso", "não aguento receber mais mensagem",
    "não aguento mais essas mensagens",
    "não suporto mais receber spam", "cansado de receber mensagem",
    "não permito contato", "não aceito mais mensagens",
    "contato não autorizado", "não autorizo ligação",
    "não autorizo o envio do cardápio",
    "não sou cliente daí", "não sou mais cliente de vocês",
    "não quero continuar sendo cliente",
    "quero deixar de ser cliente", "deixei de ser cliente",
    "interesse é zero", "interesse nenhum",
    "chega de coisas", "não me manda mais coisas",
    "quero encerrar meu cadastro", "fecha o meu cadastro",
    "encerramento do meu cadastro",
    "não me incomodem mais", "não autorizo receber mensagens",
    "não autorizo que me mandem mensagem",
    "não aguento mais receber essas coisas",
  ];
  const TODOS = [...FUROS, ...VARIANTES];

  it("opt-out novo: despedida sem link em texto, rajada, cooldown, link junto e cozinha/saiu", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of TODOS) {
      expect(querPedirDeVerdade(t), t).toBe(false);
      expect(ehDesistencia(t), t).toBe(true);
      // texto puro: despedida sem link, nunca etapa 1
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      // rajada: encerra com despedida, tick não libera
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(true);
      expect(enviar(rajada.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      expect(tickRajada(rajada.estado, T0 + 10 * MIN).responder, t).toBe(false);
      // cooldown pós-desistência: não reabre
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(temLink(cd.acoes), t).toBe(false);
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "desistencia_ja_encerrada" }]);
      // link desconhecido junto: avisa E despede, sem sequência
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes.some((a) => a.tipo === "avisar_atendente"), t).toBe(true);
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      // cozinha/saiu: aviso URGENTE de cancelar, sem link nem despedida
      for (const status of ["cozinha", "saiu"] as const) {
        const coz = decidirResposta(em(status), { tipo: "texto", texto: t }, T0, op());
        expect(coz.acoes, `${status}: ${t}`).toContainEqual(
          { tipo: "avisar_atendente", motivo: "cancelar_pedido_em_andamento", urgente: true });
        expect(temLink(coz.acoes), `${status}: ${t}`).toBe(false);
        expect(enviar(coz.acoes), `${status}: ${t}`).toBeUndefined();
      }
    }
  });

  it("opt-out novo: positivos vizinhos com querer pedir continuam com link", () => {
    for (const t of [
      // Positivos exatos da reauditoria 5.
      "deleta a coca do pedido, quero pedir",
      "encerra o pedido anterior, quero pedir outro",
      "não autorizo a entrega sem troco, quero pedir",
      "sem interesse na coca, quero pedir pizza",
      // Vizinhos da mesma família: item/querer pedir positivo vence.
      "fecha o pedido, quero pedir",
      "não aguento mais esperar, quero pedir",
      "interesse zero na coca, quero pedir pizza",
      "para de mandar coisas erradas, quero pedir",
      "para de incomodar o motoboy, quero pedir",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(true);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
    }
  });

  it("opt-out novo: escopo/item sem querer pedir não é desistência", () => {
    for (const t of [
      // Positivos exatos da reauditoria 5 (sem querer pedir junto).
      "tira a coca", "me tira uma dúvida",
      // Mesmo slot, objeto fora do escopo: item/pedido/conta/espera.
      "deleta a coca do pedido", "exclusão da coca do pedido",
      "encerra o pedido anterior", "fecha a conta",
      "não autorizo a entrega sem troco", "não aceito cartão",
      "interesse zero na coca", "para de mandar coisas erradas",
      "não aguento mais esperar", "não suporto mais a demora",
      "para de incomodar o motoboy",
      // Ambíguos de propósito fora: pode ser correção/"tá tudo bem".
      "não sou cliente", "não me incomoda",
    ]) {
      expect(ehDesistencia(t), t).toBe(false);
    }
  });
});

describe("reauditoria6: opt-out por slots verbo/objeto/alvo/canal (A–H)", () => {
  const s0 = () => criarSessao("55999990000");
  const em = (statusPedido: "cozinha" | "saiu"): SessaoConversa =>
    ({ ...criarSessao("55999990000"), statusPedido, etapaEnviada: 3, ultimaAtividadeMs: T0 });
  // Famílias exatas da reauditoria 6 (recebiam link em texto+rajada).
  const FUROS = [
    // A. Imperativo plural de vocês + alvo
    "excluam meu número", "removam meu cadastro", "apaguem meu telefone",
    "deletem meus dados", "tirem meu número da lista",
    "retirem meu cadastro", "encerrem meu cadastro",
    "fechem meu cadastro", "cancelem meu número", "excluam da lista",
    // B. Alvo telefone/celular/zap/dados/nome, esquecer/desativar
    "apaga meu telefone", "exclui meu celular", "remove meu zap",
    "apaga meus dados", "exclui meus dados", "tira meu nome",
    "esquece meu número", "desativa meu cadastro",
    // C. Contatar/telefonar/ligações/chamadas, canal depois
    "não me contate mais", "não me contatem mais",
    "parem de me contatar", "não quero ser contatado",
    "não me telefona mais", "para de me telefonar",
    "não quero receber ligações", "não quero receber chamadas",
    "não quero ligações", "não me chama mais no whatsapp",
    "não me ligue mais no celular",
    // D. Objeto marketing + quantificador
    "para de mandar oferta", "chega de mandar novidade",
    "parem de enviar divulgação", "para de fazer publicidade",
    "chega de propaganda", "parem de mandar spam",
    "não quero promoção", "não quero mais receber oferta",
    "não quero receber qualquer coisa",
    "não quero nenhum tipo de mensagem",
    "não quero nenhum tipo de propaganda",
    // E. Consentimento
    "revogo meu consentimento", "retiro meu consentimento",
    "não dei permissão pra mandar", "não dei autorização pra mandar",
    "não consinto em receber", "recuso receber mensagens",
    "não autorizo uso do meu número",
    "não autorizo vocês a me mandarem mensagem",
    // F. Conversa/sair/bloquear/deixar de mandar
    "não quero mais conversa", "não quero falar com vocês",
    "não quero conversar com vocês", "não falo mais com vocês",
    "quero sair disso", "quero sair do grupo", "quero sair da conversa",
    "me tira disso", "deixa de mandar mensagem",
    "deixem de enviar mensagem", "vou bloquear esse número",
    "me bloqueia",
    // G. Interesse + receber
    "não tenho interesse em receber mensagens",
    "não me interessa mais receber nada",
    // H. Cancelamento/inscrição
    "solicito o cancelamento do meu cadastro",
    "quero o cancelamento do meu número", "cancela minha inscrição",
    "quero cancelar minha inscrição", "me desinscreve",
  ];
  // Mesmos slots, peças trocadas (generalização, fora da lista).
  const VARIANTES = [
    "excluam meu contato", "removam meu telefone da lista",
    "apaguem meu cadastro", "tirem meu nome da lista",
    "cancelem minha inscrição", "encerrem minha inscrição",
    "esqueçam meu número", "desativem meu cadastro", "apaga meu zap",
    "exclui meu nome", "remove meus dados", "tira meu celular",
    "esquece meu telefone", "desativa minha inscrição",
    "quero que excluam meu número", "exclua meu telefone",
    "apaguem meus dados",
    "não me contata mais", "não contatem mais",
    "parem de me telefonar", "para de me contatar",
    "não quero ser chamado", "não quero mais ser contatado",
    "não me telefone mais", "não quero receber ligação nenhuma",
    "chega de ligação", "não quero chamadas",
    "não me chama mais pelo zap", "não me contata pelo whatsapp",
    "deixem de me ligar", "não me procurem mais",
    "chega de oferta", "basta de publicidade",
    "parem de fazer divulgação", "para de enviar novidades",
    "não me envia divulgação", "não quero novidades",
    "não quero receber nenhuma oferta", "não quero mais oferta",
    "para de mandar qualquer coisa",
    "não me manda nenhum tipo de propaganda",
    "chega de fazer propaganda", "não quero receber divulgação",
    "deixem de mandar oferta",
    "revogando meu consentimento", "retiro minha autorização",
    "não dei meu consentimento",
    "vocês não têm minha permissão pra mandar mensagem",
    "não dei autorização para vocês mandarem mensagem",
    "não consinto em receber mensagens", "recuso mensagens",
    "recuso ligações", "não autorizo o uso dos meus dados",
    "não autorizo vocês a me ligarem",
    "sem meu consentimento não manda",
    "não quero conversa", "não quero mais falar com vocês",
    "não converso mais com vocês", "quero sair do whatsapp",
    "me tira do grupo", "deixa de me chamar", "deixem de incomodar",
    "vou bloquear vocês", "bloqueia meu número", "me bloqueiem",
    "quero sair da lista",
    "sem interesse em receber mensagens",
    "não tenho interesse em receber nada",
    "interesse zero em receber mensagem",
    "não me interessa receber oferta",
    "solicito cancelamento do cadastro",
    "quero o cancelamento da minha inscrição",
    "quero me desinscrever", "desinscreve meu número",
    "cancelamento do meu número",
  ];
  const TODOS = [...FUROS, ...VARIANTES];

  it("opt-out A–H: despedida sem link em texto, rajada, cooldown, link junto e cozinha/saiu", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of TODOS) {
      expect(querPedirDeVerdade(t), t).toBe(false);
      expect(ehDesistencia(t), t).toBe(true);
      // texto puro: despedida sem link, nunca etapa 1
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      // rajada: encerra com despedida, tick não libera
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(true);
      expect(enviar(rajada.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      expect(tickRajada(rajada.estado, T0 + 10 * MIN).responder, t).toBe(false);
      // cooldown pós-desistência: não reabre
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(temLink(cd.acoes), t).toBe(false);
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "desistencia_ja_encerrada" }]);
      // link desconhecido junto: avisa E despede, sem sequência
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes.some((a) => a.tipo === "avisar_atendente"), t).toBe(true);
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      // cozinha/saiu: aviso URGENTE de cancelar, sem link nem despedida
      for (const status of ["cozinha", "saiu"] as const) {
        const coz = decidirResposta(em(status), { tipo: "texto", texto: t }, T0, op());
        expect(coz.acoes, `${status}: ${t}`).toContainEqual(
          { tipo: "avisar_atendente", motivo: "cancelar_pedido_em_andamento", urgente: true });
        expect(temLink(coz.acoes), `${status}: ${t}`).toBe(false);
        expect(enviar(coz.acoes), `${status}: ${t}`).toBeUndefined();
      }
    }
  });

  it("opt-out A–H: positivos com querer pedir continuam com link", () => {
    for (const t of [
      // Positivos exatos da reauditoria 6.
      "excluam a coca do pedido, quero pedir",
      "apaga meus dados do pedido anterior, quero pedir outro",
      "não quero ofertas hoje, quero pedir uma pizza",
      "não quero ligação, quero pedir pelo zap",
      "para de mandar oferta da coca, quero pedir pizza",
      "não tenho interesse na coca, quero pedir pizza",
      // Vizinhos: item/escopo + querer pedir positivo vence.
      "tira meu nome do pedido, quero pedir",
      "não quero conversa agora, quero pedir uma pizza",
      "cancela minha inscrição na coca, quero pedir",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(true);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
    }
  });

  it("opt-out A–H: escopo de item/dúvida/preço/demora não é desistência", () => {
    for (const t of [
      "excluam a coca do pedido", "apaga meus dados do pedido anterior",
      "tira meu nome do pedido", "não chama o motoboy mais",
      "para de chamar o motoboy", "não quero saber de coca",
      "para de fazer pizza", "não autorizo a entrega sem troco",
      "recuso a coca", "não dei permissão pra entregar sem troco",
      "não tenho interesse em receber coca", "quero sair pra entrega",
      "bloquear a coca do pedido", "deixa eu pedir",
      "não quero esse cardápio", "não manda o link",
      "encerra o pedido anterior", "fecha a conta",
      "tá demorando", "qual o preço da pizza?", "vocês têm coca?",
    ]) {
      expect(ehDesistencia(t), t).toBe(false);
    }
  });
});

describe("reauditoria7: opt-out por slots objeto/alvo/verbo/envio/canal/freguês", () => {
  const s0 = () => criarSessao("55999990000");
  const em = (statusPedido: "cozinha" | "saiu"): SessaoConversa =>
    ({ ...criarSessao("55999990000"), statusPedido, etapaEnviada: 3, ultimaAtividadeMs: T0 });
  // Famílias exatas da reauditoria 7 (opt-out sem link, texto+rajada).
  const FUROS = [
    // Objeto novo no slot de mensagem/oferta
    "para de mandar notificação", "chega de mandar aviso",
    "parem de enviar lembrete", "para de mandar cupom",
    "chega de enviar sms", "parem de mandar e-mail",
    "para de enviar desconto", "não quero receber notificação",
    "não quero receber aviso", "não quero receber lembrete",
    "não quero receber cupom", "não quero receber sms",
    "não quero receber e-mail", "não quero receber desconto",
    "não me manda mais aviso", "não me manda mais cupom",
    "recuso receber aviso", "recuso receber cupom",
    "recuso receber e-mail",
    // Alvo conta/perfil/e-mail (singular e plural de vocês)
    "exclui minha conta", "apaga meu perfil", "remove meu e-mail",
    "excluam minha conta", "apaguem meu perfil", "removam meu email",
    "exclusão da minha conta", "cancelamento do meu perfil",
    "quero o cancelamento da minha conta",
    // Verbo de remoção novo + alvo cadastro/número/nome/contato
    "limpa meu cadastro", "risca meu número", "corta meu nome",
    "suspende meu cadastro", "inativa meu cadastro",
    "desabilita meu contato", "zera meu cadastro",
    "dá baixa no meu cadastro", "limpem meu cadastro",
    "risquem meu número", "cortem meu contato",
    "suspendam meu cadastro", "inativem meu cadastro",
    "desabilitem meu número", "zerem meu cadastro",
    "deem baixa no meu número",
    // Interromper o envio de mensagens (singular/plural)
    "interrompe o envio de mensagens", "suspende o envio de mensagens",
    "cessa o envio de mensagens", "para o envio de mensagens",
    "cancela o envio de mensagens", "encerra o envio de mensagens",
    "bloqueia o envio de mensagens", "interrompam o envio de mensagem",
    "cessem o envio de mensagem", "parem o envio de mensagens",
    // Recusa direta
    "sem contato", "zero contato", "contato zero", "nenhum contato mais",
    "sem mensagens", "nada de mensagem", "nada de propaganda",
    "nada de oferta", "dispenso mensagens", "dispenso contato",
    "dispenso ofertas", "dispenso propaganda",
    "não faço questão de receber mensagens",
    // Papo/assunto/conversa
    "não quero mais papo com vocês", "não quero mais assunto com vocês",
    "sem papo", "encerra essa conversa", "fecha essa conversa",
    "acabou a conversa", "conversa encerrada",
    // Consentimento
    "não concordo em receber mensagens", "não concordo com o envio",
    "não aprovo o envio", "discordo do envio de mensagens",
    // Abordar/acionar
    "não me aborda mais", "não me aciona mais", "para de me abordar",
    "parem de me acionar", "não quero ser abordado",
    "não quero ser acionado",
    // Canal instagram/telegram
    "não me chama mais no instagram", "não me ligue mais pelo telegram",
    // Freguês / não volto
    "não sou mais freguês", "não quero ser freguês", "não volto mais aqui",
  ];
  // Mesmos slots, peças trocadas (generalização, fora da lista).
  const VARIANTES = [
    "chega de notificação", "basta de aviso", "deixem de mandar lembrete",
    "não quero cupons", "não quero mais receber desconto",
    "não me envia sms", "recuso receber notificações",
    "para de mandar emails", "chega de desconto",
    "exclua minha conta", "apague meu perfil", "remova meu email",
    "exclusão do meu perfil", "cancelamento da minha conta",
    "excluam meus emails",
    "limpa meu número", "risca meu cadastro", "corta meu contato",
    "suspende meu contato", "inativa meu número",
    "desabilita meu cadastro", "zera meu número", "dá baixa no meu nome",
    "limpem meus cadastros",
    "interrompe o envio de propaganda", "suspendam o envio de ofertas",
    "cessa o envio", "bloqueiem o envio de mensagem",
    "interrupção do envio de mensagens",
    "sem propaganda", "sem oferta", "nenhuma mensagem mais",
    "mensagem zero", "nada de contato", "nada de cupom",
    "dispenso aviso", "dispenso receber mensagens",
    "não faço questão de contato", "não faço questão de receber oferta",
    "não quero papo", "sem assunto", "encerrem essa conversa",
    "fechem o assunto", "acabou o papo", "papo encerrado",
    "conversa fechada",
    "não concordo em receber oferta",
    "não concordo com o envio de mensagens",
    "não aprovo o envio de propaganda", "discordo de receber mensagens",
    "discordo do contato",
    "não me abordem mais", "parem de me abordar", "para de me acionar",
    "não quero ser abordada", "não quero mais ser acionado",
    "não me chama mais pelo instagram", "não me ligue mais no telegram",
    "para de me chamar no instagram",
    "não sou freguês daí", "quero deixar de ser freguês",
    "não volto mais", "nunca mais volto aqui", "não vou voltar mais aqui",
  ];
  const TODOS = [...FUROS, ...VARIANTES];

  it("opt-out reauditoria7: despedida sem link em texto, rajada, cooldown, link junto e cozinha/saiu", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of TODOS) {
      expect(querPedirDeVerdade(t), t).toBe(false);
      expect(ehDesistencia(t), t).toBe(true);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(true);
      expect(enviar(rajada.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      expect(tickRajada(rajada.estado, T0 + 10 * MIN).responder, t).toBe(false);
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(temLink(cd.acoes), t).toBe(false);
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "desistencia_ja_encerrada" }]);
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes.some((a) => a.tipo === "avisar_atendente"), t).toBe(true);
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      for (const status of ["cozinha", "saiu"] as const) {
        const coz = decidirResposta(em(status), { tipo: "texto", texto: t }, T0, op());
        expect(coz.acoes, `${status}: ${t}`).toContainEqual(
          { tipo: "avisar_atendente", motivo: "cancelar_pedido_em_andamento", urgente: true });
        expect(temLink(coz.acoes), `${status}: ${t}`).toBe(false);
        expect(enviar(coz.acoes), `${status}: ${t}`).toBeUndefined();
      }
    }
  });

  it("opt-out reauditoria7: item/escopo com querer pedir continua com link", () => {
    for (const t of [
      "não quero cupom, quero pedir",
      "não quero aviso, quero pedir pizza",
      "dispenso a coca, quero pedir pizza",
      "apaga a conta do pedido, quero pedir",
      "encerra a conversa anterior, quero pedir outro",
      "limpa a mesa, quero pedir",
      "corta a pizza, quero pedir",
      "suspende a entrega de hoje, quero pedir amanhã",
      "não quero aviso pro motoboy, quero pedir",
      "dispenso o cupom, quero pedir pizza",
      "sem contato com a coca, quero pedir",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(true);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
    }
  });

  it("opt-out reauditoria7: escopo/item/demora sem querer pedir não é desistência", () => {
    for (const t of [
      "limpa a mesa", "corta a pizza", "suspende a entrega de hoje",
      "para de mandar aviso pro motoboy", "dispenso a coca",
      "tá demorando", "zero desconto", "desconto zero", "nenhum cupom",
      "não concordo com o preço", "discordo do preço",
      "não aprovo a entrega sem troco", "interrompe o envio do pedido",
      "cancela o envio da entrega", "dá baixa no pedido",
      "encerra a conversa anterior", "fecha a conta",
      "não volto mais hoje", "sem demora", "para de abordar o motoboy",
      "não aborda o motoboy mais", "apaga a conta do pedido",
      "não sou freguês",
    ]) {
      expect(ehDesistencia(t), t).toBe(false);
    }
  });
});

describe("reauditoria8: opt-out por slots objeto/alvo/verbo/escrever/disparar/recusa/lista", () => {
  const s0 = () => criarSessao("55999990000");
  const em = (statusPedido: "cozinha" | "saiu"): SessaoConversa =>
    ({ ...criarSessao("55999990000"), statusPedido, etapaEnviada: 3, ultimaAtividadeMs: T0 });
  // Famílias da reauditoria 8 (opt-out sem link, texto+rajada):
  // objeto recado/alerta/comunicado/campanha/conteúdo, alvo registro/
  // ficha/histórico/endereço/assinatura + assinante, elimina/destrói/
  // some com, não salva/guarda, apaga tudo meu, escrever/disparar,
  // prefiro não receber/rejeito/cancelar recebimento, estar na lista.
  const FUROS = [
    "para de mandar recado", "chega de mandar alerta", "parem de enviar comunicado",
    "para de enviar campanha", "chega de mandar conteúdo", "não quero receber recado",
    "não quero receber alerta", "não quero receber comunicado", "não quero receber campanha",
    "não quero receber conteúdo", "não me manda mais recado", "não me manda mais alerta",
    "não me manda mais comunicado", "não me manda mais campanha", "não me manda mais conteúdo",
    "dispenso recado", "dispenso alerta", "dispenso comunicado",
    "dispenso campanha", "dispenso conteúdo", "recuso receber recado",
    "recuso receber alerta", "recuso receber comunicado", "recuso receber campanha",
    "recuso receber conteúdo", "sem recado", "sem alerta",
    "sem comunicado", "sem campanha", "sem conteúdo",
    "chega de recado", "basta de alerta", "deixem de mandar comunicado",
    "não quero campanhas", "não quero mais receber conteúdo", "não me envia recado",
    "recuso receber alertas", "para de mandar comunicados", "sem campanhas",
    "dispenso receber conteúdo", "nada de campanha", "nenhum recado mais",
    "apaga meu registro", "exclui minha ficha", "remove meu histórico",
    "apaga meu endereço", "exclui minha assinatura", "apaguem meus registros",
    "excluam minhas fichas", "removam meus históricos", "apaguem meus endereços",
    "excluam minhas assinaturas", "exclusão do meu registro", "exclusão da minha ficha",
    "exclusão do meu histórico", "exclusão do meu endereço", "exclusão da minha assinatura",
    "cancelamento do meu registro", "cancelamento da minha ficha", "cancelamento do meu histórico",
    "cancelamento do meu endereço", "cancelamento da minha assinatura", "não quero mais ser assinante",
    "quero deixar de ser assinante", "apague meu registro", "exclua minha ficha",
    "remova meu histórico", "cancelamento dos meus registros", "exclusão das minhas fichas",
    "não quero ser assinante", "não sou mais assinante", "deixei de ser assinante",
    "não quero continuar sendo assinante", "cancela minha assinatura", "quero cancelar minha assinatura",
    "cancela meu registro", "elimina meu cadastro", "elimina meu número",
    "eliminem meu cadastro", "destrói meu cadastro", "destrói meus dados",
    "some com meu número", "some com meu cadastro", "não salva meu número",
    "não guarda meus dados", "não salva meus dados", "não guarda meu número",
    "apaga tudo meu", "elimine meu número", "eliminem meus dados",
    "destrua meu cadastro", "destruam meus dados", "sumam com meu número",
    "some com meus dados", "não salvem meu número", "não guardem meus dados",
    "exclui tudo meu", "eliminem tudo meu", "apaga tudo o que é meu",
    "apaguem tudo meu", "elimina meu registro", "destrói minha ficha",
    "some com minha assinatura", "não me escreve mais", "para de me escrever",
    "parem de me escrever", "não quero que me escrevam", "para de disparar mensagem",
    "não dispara mais mensagem pra mim", "parem com os disparos", "chega de disparo",
    "não quero disparo", "não me escreva mais", "não me escrevam mais",
    "deixem de me escrever", "para de escrever pra mim", "não quero que me escreva",
    "para de disparar mensagens", "parem de disparar mensagem", "não dispara mensagem pra mim",
    "não me dispara mais", "chega de disparos", "não quero disparos",
    "não quero receber disparo", "dispenso disparo", "sem disparo",
    "recuso receber disparo", "parem com o disparo", "basta de disparo",
    "prefiro não receber mensagens", "prefiro não receber contato", "rejeito mensagens",
    "rejeito contato", "quero cancelar o recebimento de mensagens", "cancela o recebimento de mensagens",
    "prefiro não receber mensagem", "prefiro não receber ofertas", "prefiro não receber nada",
    "prefiro não receber recado", "preferia não receber mensagens", "prefiro não receber mais mensagens",
    "rejeito receber mensagens", "rejeito oferta", "rejeito recado",
    "rejeito disparo", "quero rejeitar mensagens", "quero cancelar o recebimento de contato",
    "quero cancelar o recebimento de ofertas", "cancele o recebimento de mensagens", "cancelem o recebimento de propaganda",
    "cancelamento do recebimento de mensagens", "cancela meu recebimento de mensagens", "quero cancelar o recebimento",
    "não quero estar na lista", "não quero ficar na lista", "não quero estar nessa lista",
    "não quero estar em nenhuma lista", "não quero permanecer na lista", "não quero continuar na lista",
    "não queria estar na lista", "não quero estar na lista de vocês",
  ];
  // Mesmos slots, peças trocadas (generalização, fora da lista).
  const VARIANTES = [
    "chega de campanha", "parem de mandar conteúdo", "não quero recado",
    "sem nenhum alerta", "dispenso esse conteúdo", "recuso recado",
    "para com esse recado", "não autorizo campanha", "tira meu registro",
    "retira minha ficha", "esquece meu endereço", "desativa minha assinatura",
    "limpa meu histórico", "dá baixa na minha assinatura", "exclusão dos meus endereços",
    "cancelamento das minhas assinaturas", "não quero ser mais assinante", "não sou assinante daí",
    "elimina meus dados", "eliminem minha conta", "destrói meu número",
    "some com minha ficha", "não salva meu cadastro", "não guarda meu endereço",
    "não quero que salvem meu número", "exclui tudo de mim", "some com tudo meu",
    "não me escreve", "parem de escrever pra mim", "para de me escrever mensagem",
    "não escreve mensagem pra mim", "não quero que disparem mensagem", "parem de disparar",
    "chega de disparar mensagem", "sem disparos", "nada de disparo",
    "prefiro não receber mais contato", "prefiro não ser contatado", "rejeito receber contato",
    "rejeito qualquer mensagem", "cancela o recebimento de recado", "cancela o recebimento de disparo",
    "quero cancelar meu recebimento de mensagens", "interrompe o recebimento de mensagens", "não quero mais estar na lista",
    "não pretendo estar na lista", "não quero ficar nessa lista", "não quero estar em lista nenhuma",
  ];
  const TODOS = [...FUROS, ...VARIANTES];

  it("opt-out reauditoria8: despedida sem link em texto, rajada, cooldown, link junto e cozinha/saiu", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of TODOS) {
      expect(querPedirDeVerdade(t), t).toBe(false);
      expect(ehDesistencia(t), t).toBe(true);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(true);
      expect(enviar(rajada.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      expect(tickRajada(rajada.estado, T0 + 10 * MIN).responder, t).toBe(false);
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(temLink(cd.acoes), t).toBe(false);
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "desistencia_ja_encerrada" }]);
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes.some((a) => a.tipo === "avisar_atendente"), t).toBe(true);
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      for (const status of ["cozinha", "saiu"] as const) {
        const coz = decidirResposta(em(status), { tipo: "texto", texto: t }, T0, op());
        expect(coz.acoes, `${status}: ${t}`).toContainEqual(
          { tipo: "avisar_atendente", motivo: "cancelar_pedido_em_andamento", urgente: true });
        expect(temLink(coz.acoes), `${status}: ${t}`).toBe(false);
        expect(enviar(coz.acoes), `${status}: ${t}`).toBeUndefined();
      }
    }
  });

  it("opt-out reauditoria8: item/terceiro/troco/pedido anterior com querer pedir continua com link", () => {
    for (const t of [
      "elimina a coca do pedido, quero pedir",
      "prefiro não receber troco, quero pedir",
      "apaga meu registro do pedido anterior, quero pedir outro",
      "para de mandar recado pro motoboy, quero pedir",
      "não quero campanha hoje, quero pedir pizza",
      "dispenso a coca, quero pedir pizza",
      "rejeito a coca, quero pedir pizza",
      "não guarda meu troco, quero pedir",
      "para de disparar mensagem pro motoboy, quero pedir",
      "não quero disparo hoje, quero pedir",
      "não quero estar na lista de espera, quero pedir",
      "quero estar na lista, quero pedir",
      "cancela o recebimento do pedido anterior, quero pedir outro",
      "apaga tudo do pedido anterior, quero pedir outro",
      "não quero alerta pro motoboy, quero pedir",
      "não salva meu troco, quero pedir",
      "rejeito o troco, quero pedir",
      "prefiro não receber campanha hoje, quero pedir",
      "elimina meu registro do pedido anterior, quero pedir outro",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(true);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
    }
  });

  it("opt-out reauditoria8: escopo/item/terceiro/demora sem querer pedir não é desistência", () => {
    for (const t of [
      "elimina a coca do pedido",
      "prefiro não receber troco",
      "apaga meu registro do pedido anterior",
      "tá demorando",
      "para de mandar recado pro motoboy",
      "não quero receber alerta pro entregador",
      "apaga meu endereço do pedido anterior",
      "exclusão do meu registro do pedido anterior",
      "cancelamento da minha ficha do pedido anterior",
      "remove meu histórico do pedido anterior",
      "destrói a pizza",
      "some com a coca",
      "não guarda troco",
      "não salva a coca",
      "apaga tudo do pedido",
      "para de escrever pro motoboy",
      "não escreve pro motoboy mais",
      "para de disparar mensagem pro motoboy",
      "não dispara mensagem pro entregador",
      "prefiro não receber a coca",
      "rejeito a coca",
      "rejeito o troco",
      "cancela o recebimento do pedido",
      "escreve meu endereço",
      "quero estar na lista",
      "para de mandar alerta para o motoboy",
      "não me manda mais recado pro entregador",
      "dispenso recado pro motoboy",
      "apaga meu histórico do pedido",
      "exclusão da minha assinatura do pedido anterior",
      "cancelamento do meu endereço do pedido anterior",
      "elimina tudo do pedido anterior",
      "não guarda meu endereço do pedido anterior",
      "para de escrever o endereço",
      "cancela o recebimento da entrega",
    ]) {
      expect(ehDesistencia(t), t).toBe(false);
    }
  });
});

describe("reauditoria9: opt-out por slots objeto/alvo/sair/fora/verbo/consentimento passado", () => {
  const s0 = () => criarSessao("55999990000");
  const em = (statusPedido: "cozinha" | "saiu"): SessaoConversa =>
    ({ ...criarSessao("55999990000"), statusPedido, etapaEnviada: 3, ultimaAtividadeMs: T0 });
  // Famílias da reauditoria 9 (opt-out sem link, texto+rajada):
  // objeto texto/catálogo/atualização/convite/marketing/informação/
  // panfleto/folheto/folder/lixo/besteira/sorteio/pesquisa no slot
  // mensagem/oferta, alvo informações/localização/usuário/login/
  // acesso/participação + sair da base/cadastro/sistema/canal, me
  // tira da base/do canal, me coloca/quero ficar fora da lista,
  // esquece de mim, perseguir/pressionar, me deixa sossegado,
  // encerra/fecha meu perfil, não piso/apareço mais aqui e
  // consentimento passado (não autorizei, retirei autorização/
  // consentimento, não quero ser perturbado).
  const OBJETOS = ["texto", "catálogo", "atualização", "convite",
    "marketing", "informação", "panfleto", "folheto", "folder", "lixo",
    "besteira", "sorteio", "pesquisa"];
  const FUROS: string[] = [];
  for (const o of OBJETOS) FUROS.push(
    `para de mandar ${o}`, `chega de mandar ${o}`, `parem de enviar ${o}`,
    `não quero receber ${o}`, `não quero ${o}`, `não me manda mais ${o}`,
    `dispenso ${o}`, `recuso receber ${o}`, `sem ${o}`, `chega de ${o}`,
    `não autorizo ${o}`, `prefiro não receber ${o}`, `rejeito ${o}`,
    `para de fazer ${o}`, `deixem de mandar ${o}`,
    `não quero mais receber ${o}`,
  );
  FUROS.push(
    "não quero textos", "não quero catálogos", "chega de atualizações",
    "não quero convites", "não quero informações", "dispenso panfletos",
    "sem folhetos", "para de mandar folders", "chega de besteiras",
    "não quero sorteios", "recuso pesquisas", "nada de marketing",
    "nenhum texto mais", "para com esse texto", "para com esse catálogo",
    "apaga minhas informações", "exclui minha localização",
    "remove meu usuário", "cancela meu login", "exclui meu acesso",
    "cancela minha participação", "apaguem minhas informações",
    "excluam minha localização", "removam meu usuário",
    "cancelem meu login", "exclusão das minhas informações",
    "exclusão da minha localização", "exclusão do meu usuário",
    "cancelamento do meu login", "cancelamento do meu acesso",
    "cancelamento da minha participação", "tira minha localização",
    "retira meu acesso", "esquece meu usuário", "desativa meu login",
    "limpa minhas informações", "dá baixa no meu usuário",
    "dá baixa no meu acesso", "não salva minha localização",
    "não guarda minhas informações", "não guarda meu usuário",
    "quero cancelar minha participação", "quero cancelar meu acesso",
    "elimina meu usuário", "some com minha localização",
    "destrói minhas informações", "encerra meu acesso",
    "fecha minha participação", "encerramento do meu perfil",
    "fechamento do meu perfil",
    "quero sair da base", "quero sair do cadastro",
    "quero sair do sistema", "quero sair do canal", "sair da base",
    "sair do canal", "quero sair dessa base", "quero sair desse canal",
    "me tira da base", "me tira do canal", "me tira do sistema",
    "me remove da base", "me exclui do canal", "remove da base",
    "tira do canal", "exclui do sistema",
    "me coloca fora da lista", "quero ficar fora da lista",
    "me deixa fora da lista", "me põe fora da lista",
    "quero permanecer fora da lista", "quero estar fora da lista",
    "prefiro ficar fora da lista", "me mantém fora da lista",
    "quero ficar fora da base", "me coloca fora do canal",
    "ficar fora da lista", "me coloca de vez fora da lista",
    "quero ficar de vez fora da lista",
    "esquece de mim", "esqueçam de mim", "esqueça de mim", "me esquece",
    "me esqueçam", "esquece que eu existo", "esqueçam que eu existo",
    "para de me perseguir", "parem de me perseguir",
    "para de me pressionar", "parem de me pressionar",
    "não me persegue mais", "não me pressiona mais",
    "não me persiga mais", "não me pressione mais",
    "chega de me perseguir", "deixem de me pressionar",
    "chega de perseguição", "chega de pressão", "não quero pressão",
    "sem perseguição", "para de me pressionar pra pedir",
    "não me pressiona mais pra pedir",
    "me deixa sossegado", "me deixa sossegada", "me deixem sossegado",
    "deixa eu sossegado", "quero ficar sossegado",
    "encerra meu perfil", "fecha meu perfil", "encerrem meu perfil",
    "fechem meu perfil", "quero encerrar meu perfil",
    "encerrar meu perfil", "fechar meu perfil",
    "não piso mais aqui", "não apareço mais aqui",
    "nunca mais piso aqui", "nunca mais apareço aqui",
    "não piso mais aí", "não apareço mais daí", "jamais apareço aqui",
    "não vou aparecer mais aqui", "não piso mais", "não apareço mais",
    "não apareço aqui nunca mais",
    "eu não autorizei receber mensagens",
    "eu não autorizei esse contato", "não autorizei receber mensagens",
    "não autorizei esse contato", "nunca autorizei contato",
    "não autorizei mensagens", "não permiti esse contato",
    "não aceitei receber mensagens",
    "não concordei em receber mensagens",
    "não aprovei o envio de mensagens",
    "eu não autorizei vocês a me mandarem mensagem",
    "retirei minha autorização", "retirei meu consentimento",
    "retiro minha autorização", "revoguei meu consentimento",
    "retirada da minha autorização", "revogação do meu consentimento",
    "minha autorização foi retirada", "meu consentimento foi revogado",
    "não quero ser perturbado", "não quero ser perturbada",
    "não quero ser mais perturbado", "prefiro não ser perturbado",
    "não quero ser perseguido", "não quero ser pressionado",
  );
  // Mesmos slots, peças trocadas (generalização, fora da lista).
  const VARIANTES = [
    "chega desse marketing", "sem nenhum convite",
    "não quero receber nenhum texto", "para de mandar qualquer pesquisa",
    "basta de sorteio", "nada de panfleto", "dispenso esse folder",
    "recuso esse lixo", "não me envia besteira",
    "apaga todas as minhas informações", "exclua meu acesso",
    "remova minha participação", "cancelamento das minhas informações",
    "exclusão do meu acesso", "não salvem minha localização",
    "quero sair de vez da base", "quero sair definitivamente do canal",
    "me tira de vez da base", "me deixa fora disso",
    "quero ficar fora disso", "esquece que existo",
    "para de perseguir com mensagem", "deixa de me pressionar",
    "me deixe sossegada", "encerra esse perfil", "fecha o meu perfil",
    "não piso aqui mais", "eu nunca autorizei vocês me mandarem mensagem",
    "retirei a autorização de contato", "não quero mais ser perturbado",
  ];
  const TODOS = [...FUROS, ...VARIANTES];

  it("opt-out reauditoria9: despedida sem link em texto, rajada, cooldown, link junto e cozinha/saiu", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of TODOS) {
      expect(querPedirDeVerdade(t), t).toBe(false);
      expect(ehDesistencia(t), t).toBe(true);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(true);
      expect(enviar(rajada.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      expect(tickRajada(rajada.estado, T0 + 10 * MIN).responder, t).toBe(false);
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(temLink(cd.acoes), t).toBe(false);
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "desistencia_ja_encerrada" }]);
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes.some((a) => a.tipo === "avisar_atendente"), t).toBe(true);
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      for (const status of ["cozinha", "saiu"] as const) {
        const coz = decidirResposta(em(status), { tipo: "texto", texto: t }, T0, op());
        expect(coz.acoes, `${status}: ${t}`).toContainEqual(
          { tipo: "avisar_atendente", motivo: "cancelar_pedido_em_andamento", urgente: true });
        expect(temLink(coz.acoes), `${status}: ${t}`).toBe(false);
        expect(enviar(coz.acoes), `${status}: ${t}`).toBeUndefined();
      }
    }
  });

  it("opt-out reauditoria9: escopo com querer pedir continua com link", () => {
    for (const t of [
      "para de mandar texto de voz, quero pedir",
      "para de mandar catálogo velho, manda o link novo",
      "não quero convite hoje, quero pedir",
      "para de mandar texto pro motoboy, quero pedir",
      "não quero marketing hoje, quero pedir pizza",
      "dispenso a pesquisa, quero pedir",
      "apaga minhas informações do pedido anterior, quero pedir outro",
      "apaga minha localização do pedido anterior, quero pedir",
      "não quero ficar na lista de espera, quero pedir",
      "quero ficar fora da lista de espera, quero pedir",
      "me coloca na lista de espera, quero pedir",
      "esquece a coca, quero pedir",
      "para de perseguir o motoboy, quero pedir",
      "encerra meu perfil do pedido anterior, quero pedir",
      "não autorizei a entrega sem troco, quero pedir",
      "não quero ser perturbado hoje, quero pedir",
      "quero sair pra entrega, quero pedir",
      "deixa a coca fora da lista, quero pedir",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(true);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
    }
  });

  it("opt-out reauditoria9: escopo/item/terceiro/demora sem querer pedir não é desistência", () => {
    for (const t of [
      "para de mandar texto de voz",
      "para de mandar catálogo velho",
      "para de mandar texto pro motoboy",
      "não me manda mais convite pro entregador",
      "dispenso texto pro motoboy",
      "sem pesquisa pro motoboy",
      "apaga minhas informações do pedido anterior",
      "exclusão da minha localização do pedido anterior",
      "remove meu usuário do pedido anterior",
      "não guarda minha localização do pedido anterior",
      "tá demorando",
      "esquece a coca",
      "para de perseguir o motoboy",
      "não persegue o motoboy mais",
      "encerra o pedido anterior",
      "fecha a conta",
      "encerra meu perfil anterior",
      "não apareço mais hoje",
      "não piso mais hoje",
      "não autorizei a entrega sem troco",
      "não aceitei o troco",
      "quero sair pra entrega",
      "me coloca na lista de espera",
      "deixa a coca fora da lista",
      "quero ficar na lista",
      "manda o catálogo novo",
      "quero informação do preço",
      "qual o preço da pesquisa",
    ]) {
      expect(ehDesistencia(t), t).toBe(false);
    }
  });
});

describe("reauditoria10: opt-out por slots objeto/alvo/verbo/consentimento/cliente/quieto/denúncia/torrar", () => {
  const s0 = () => criarSessao("55999990000");
  const em = (statusPedido: "cozinha" | "saiu"): SessaoConversa =>
    ({ ...criarSessao("55999990000"), statusPedido, etapaEnviada: 3, ultimaAtividadeMs: T0 });
  // Famílias da reauditoria 10 (opt-out sem link, texto+rajada):
  // objeto bilhete/circular/postagem/publicação/story/stories/
  // abordagem/insistência no slot mensagem/oferta, alvo cpf/
  // documento/foto/vínculo/conversa(s) em apaga/remove/exclui/
  // excluam/cancelamento/encerra, verbo descarta/descartem, joga
  // fora e bloqueia + cadastro/número, consentimento (não dei meu
  // ok/liberdade pra mandar, sem meu ok, não liberei contato/vocês a
  // mandar, não pedi pra receber/esse contato, não solicitei
  // mensagens/contato, nunca me cadastrei pra receber isso, não
  // assinei nada), cliente (perderam um cliente, deixei/parei de
  // comprar aqui, não tenho vontade de receber mensagem), me deixem
  // quieto/quero ficar quieto/me deixa tranquilo/sai do meu pé, vou
  // denunciar/denunciei/marcar/marquéi como spam e para/parem de
  // torrar minha paciência/não torra minha paciência.
  const OBJETOS = ["bilhete", "circular", "postagem", "publicação",
    "story", "stories", "abordagem", "insistência"];
  const FUROS: string[] = [];
  for (const o of OBJETOS) FUROS.push(
    `para de mandar ${o}`, `chega de mandar ${o}`, `parem de enviar ${o}`,
    `não quero receber ${o}`, `não quero ${o}`, `não me manda mais ${o}`,
    `dispenso ${o}`, `recuso receber ${o}`, `sem ${o}`, `chega de ${o}`,
    `não autorizo ${o}`, `prefiro não receber ${o}`, `rejeito ${o}`,
    `para de fazer ${o}`, `deixem de mandar ${o}`,
    `não quero mais receber ${o}`,
  );
  FUROS.push(
    "não quero bilhetes", "chega de circulares", "dispenso postagens",
    "sem publicações", "não quero abordagens", "chega de insistências",
    "para com esse bilhete", "nenhuma abordagem mais",
    "apaga meu cpf", "remove meu documento", "exclui minha foto",
    "excluam meu vínculo", "apaga nossas conversas", "apaga a conversa",
    "remove minha conversa", "apaguem meu cpf", "removam meu documento",
    "excluam minha foto", "apaga meu vínculo", "remove nossas conversas",
    "exclui a conversa", "cancelamento do meu cpf",
    "cancelamento do meu documento", "cancelamento da minha foto",
    "cancelamento do meu vínculo", "cancelamento da conversa",
    "exclusão do meu cpf", "encerra meu vínculo", "encerra a conversa",
    "encerrem meu vínculo", "fecha meu vínculo", "encerra meu documento",
    "dá baixa no meu cpf", "não guarda meu cpf", "não salva minha foto",
    "descarta meu cadastro", "descartem meu número",
    "descarta meu documento", "joga fora meu cadastro",
    "joga meu número fora", "joga fora minha foto",
    "joguem fora meu vínculo", "bloqueia meu cadastro",
    "bloqueia meu número", "bloqueiem meu cadastro",
    "não dei meu ok pra mandar", "sem meu ok", "sem meu ok não manda",
    "não dei ok pra mandar mensagem",
    "não dei meu ok pra receber mensagem",
    "não liberei contato", "não liberei vocês a mandar",
    "não liberei vocês a me mandarem mensagem", "nunca liberei contato",
    "não dei liberdade pra mandar",
    "não dei liberdade pra vocês mandarem",
    "não pedi pra receber", "não pedi esse contato",
    "não pedi pra receber mensagem", "não pedi pra receber isso",
    "não solicitei mensagens", "não solicitei contato",
    "nunca solicitei contato", "não solicitei receber mensagens",
    "nunca me cadastrei pra receber isso",
    "não me cadastrei pra receber mensagem", "nunca me cadastrei nisso",
    "não cadastrei meu número pra receber mensagem",
    "não assinei nada", "nunca assinei nada", "não assinei isso",
    "perderam um cliente", "vocês perderam um cliente",
    "perderam cliente", "perdeu uma cliente",
    "vocês vão perder um cliente", "perderam mais um cliente",
    "deixei de comprar aqui", "parei de comprar aqui",
    "deixei de pedir aqui", "parei de comprar de vocês",
    "deixei de comprar",
    "não tenho vontade de receber mensagem",
    "sem vontade de receber mensagens",
    "não tenho vontade de receber nada",
    "não tenho nenhuma vontade de receber contato",
    "me deixem quieto", "quero ficar quieto", "me deixa tranquilo",
    "sai do meu pé", "me deixa quieto", "me deixe quieta",
    "deixa eu quieto", "quero ficar tranquila", "quero estar quieto",
    "prefiro ficar quieto", "saiam do meu pé", "saia do meu pé",
    "sai logo do meu pé",
    "vou denunciar", "denunciei", "vou marcar como spam",
    "marquei como spam", "marcar como spam", "vou denunciar vocês",
    "denunciei vocês", "denunciei como spam",
    "vou denunciar esse número", "marquei vocês como spam",
    "vou marcar esse número como spam", "marcaram como spam",
    "para de torrar minha paciência",
    "parem de torrar minha paciência", "não torra minha paciência",
    "chega de torrar minha paciência", "não torrem minha paciência",
    "deixa de torrar minha paciência", "para de torrar a paciência",
  );
  // Mesmos slots, peças trocadas (generalização, fora da lista).
  const VARIANTES = [
    "chega desse bilhete", "sem nenhuma postagem",
    "não quero receber nenhum story", "para de mandar qualquer circular",
    "basta de publicação", "nada de abordagem", "dispenso essa insistência",
    "recuso esse bilhete", "não me envia postagem",
    "apaga todos os meus documentos", "exclua meu vínculo",
    "remova minha foto", "cancelamento das nossas conversas",
    "exclusão da minha foto", "não salvem meu documento",
    "descartem meu cadastro", "joga meu cadastro fora",
    "não dei meu ok pra vocês mandarem mensagem",
    "nunca pedi esse contato", "não solicitei esse contato",
    "perderam um freguês", "parei de pedir aqui",
    "sem vontade de receber contato", "me deixem tranquila",
    "quero ficar quieta", "sai do meu pé por favor",
    "denunciei esse contato como spam", "marquei esse contato como spam",
    "não torra a minha paciência",
  ];
  const TODOS = [...FUROS, ...VARIANTES];

  it("opt-out reauditoria10: despedida sem link em texto, rajada, cooldown, link junto e cozinha/saiu", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of TODOS) {
      expect(querPedirDeVerdade(t), t).toBe(false);
      expect(ehDesistencia(t), t).toBe(true);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(true);
      expect(enviar(rajada.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      expect(tickRajada(rajada.estado, T0 + 10 * MIN).responder, t).toBe(false);
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(temLink(cd.acoes), t).toBe(false);
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "desistencia_ja_encerrada" }]);
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes.some((a) => a.tipo === "avisar_atendente"), t).toBe(true);
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      for (const status of ["cozinha", "saiu"] as const) {
        const coz = decidirResposta(em(status), { tipo: "texto", texto: t }, T0, op());
        expect(coz.acoes, `${status}: ${t}`).toContainEqual(
          { tipo: "avisar_atendente", motivo: "cancelar_pedido_em_andamento", urgente: true });
        expect(temLink(coz.acoes), `${status}: ${t}`).toBe(false);
        expect(enviar(coz.acoes), `${status}: ${t}`).toBeUndefined();
      }
    }
  });

  it("opt-out reauditoria10: escopo com querer pedir continua com link", () => {
    for (const t of [
      "para de mandar bilhete de rifa, quero pedir",
      "não quero story hoje, quero pedir",
      "dispenso a postagem, quero pedir pizza",
      "apaga meu cpf do pedido anterior, quero pedir outro",
      "apaga meu documento do pedido anterior, quero pedir",
      "apaga a conversa anterior, quero pedir",
      "descarta a coca, quero pedir",
      "joga fora a coca, quero pedir",
      "não liberei o troco, quero pedir",
      "não pedi pra receber troco, quero pedir",
      "não assinei o pedido, quero pedir",
      "quem deu meu número pra vocês, quero pedir",
      "me deixa quieto que vou escolher, manda o link",
      "me deixa tranquilo que vou escolher, manda o link",
      "sai do meu pé que vou pedir, manda o link",
      "fica tranquilo, quero pedir",
      "para de mandar foto, quero pedir",
      "arquiva meu cadastro, quero pedir",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(true);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
    }
  });

  it("opt-out reauditoria10: escopo/item/terceiro/troco e menores excluídos não são desistência", () => {
    for (const t of [
      "para de mandar bilhete pro motoboy",
      "não me manda mais story pro entregador",
      "dispenso bilhete pro motoboy",
      "apaga meu cpf do pedido anterior",
      "apaga meu documento do pedido anterior",
      "exclusão do meu cpf do pedido anterior",
      "remove minha foto do pedido anterior",
      "apaga a conversa anterior",
      "cancelamento da conversa do pedido anterior",
      "encerra meu vínculo do pedido anterior",
      "não guarda meu cpf do pedido anterior",
      "joga fora a coca", "joga a coca fora",
      "descarta a coca", "descarta a coca do pedido", "bloqueia a coca",
      "não liberei o troco",
      "não dei meu ok pra entregar sem troco",
      "não dei liberdade pra entregar",
      "não pedi pizza", "não pedi pra receber troco",
      "não solicitei troco", "não assinei o pedido",
      "não me cadastrei pra receber troco",
      "sem liberdade pra escolher",
      "parei de comprar coca", "parei de comprar hoje",
      "deixei de comprar hoje",
      "não tenho vontade de pizza",
      "não tenho vontade de receber troco",
      "fica tranquilo",
      "vou denunciar o motoboy",
      "marcar o pedido",
      "para de torrar a pizza",
      "tá demorando",
      // Menores ambíguos fora do escopo (não incluir):
      "para de mandar figurinha", "não quero figurinha",
      "para de mandar áudio", "não quero vídeo",
      "para de mandar foto", "não quero foto",
      "para de mandar cobrança", "não quero cobrança",
      "não quero venda", "para de fazer venda",
      "arquiva meu cadastro", "arquivem meu número",
      "para de me alugar", "não me aluga mais",
      "quem autorizou vocês a mandar mensagem",
      "quem deu meu número pra vocês",
      "quem autorizou esse contato",
    ]) {
      expect(ehDesistencia(t), t).toBe(false);
    }
  });
});

describe("reauditoria11: opt-out por slots consentimento passado/reportar/paciência/post-comercial/rg-nossa conversa/desfaz-anula/cliente", () => {
  const s0 = () => criarSessao("55999990000");
  const em = (statusPedido: "cozinha" | "saiu"): SessaoConversa =>
    ({ ...criarSessao("55999990000"), statusPedido, etapaEnviada: 3, ultimaAtividadeMs: T0 });
  // Famílias da reauditoria 11 (28 frases + variantes vizinhas):
  // consentimento passado negado (autorizei/permiti/consentimento/
  // inscrevi/fiz cadastro/ser contatado-chamado, com nunca/não),
  // reportar = denunciar, paciência (torraram/encheram/acabou/sem),
  // objeto post/comercial, cansado/cansada/farto dessa insistência,
  // alvo rg e nossa conversa, verbo desfaz/anula + cadastro e
  // cliente (acabaram/acabou de perder, vontade de comprar aqui).
  const FUROS = [
    "nunca autorizei vocês a mandar",
    "não dei meu consentimento pra receber",
    "nunca permiti que mandassem mensagem",
    "não pedi pra ser contatado",
    "não solicitei ser chamado",
    "nunca me inscrevi pra receber isso",
    "não me inscrevi em nada",
    "não fiz cadastro pra receber mensagem",
    "não autorizei o uso do meu whatsapp",
    "não pedi pra ser chamado",
    "nunca me inscrevi nisso",
    "vou reportar como spam",
    "reportei vocês como spam",
    "vou reportar vocês",
    "reportei esse número como spam",
    "já torraram minha paciência",
    "minha paciência acabou com vocês",
    "estou sem paciência pra essas mensagens",
    "não enche minha paciência",
    "para de encher minha paciência",
    "encheram minha paciência",
    "torraram minha paciência",
    "cansado dessa insistência",
    "cansada dessa insistência",
    "farto dessa insistência",
    "para de mandar post pra mim",
    "para de mandar posts pra mim",
    "não quero comercial de vocês",
    "apaga meu rg",
    "exclui meu rg",
    "encerra nossa conversa por aqui",
    "fecha nossa conversa",
    "desfaz meu cadastro",
    "anula meu cadastro",
    "desfazem meu cadastro",
    "anulem meu cadastro",
    "acabaram de perder um cliente",
    "acabou de perder um cliente",
    "não tenho vontade de comprar aqui",
    "sem vontade de comprar aqui",
  ];
  // Mesmos slots, peças trocadas (generalização, fora da lista).
  const VARIANTES = [
    "não autorizei vocês a mandar mensagem",
    "nunca autorizei que me mandassem mensagem",
    "não permiti que me ligassem",
    "jamais permiti contato",
    "não dei permissão pra receber mensagem",
    "nunca dei meu consentimento pra mandar",
    "não dei consentimento pra ser chamado",
    "não têm meu consentimento pra receber",
    "não pedi pra ser ligado",
    "não solicitei ser contatado",
    "nunca pedi pra ser abordado",
    "não me inscrevi pra receber mensagem",
    "jamais me inscrevi nisso",
    "não me inscrevi em lista nenhuma",
    "nunca fiz cadastro pra receber isso",
    "não fiz nenhum cadastro",
    "não fiz cadastro nenhum",
    "não fiz inscrição pra receber mensagem",
    "não autorizei o uso do meu cpf",
    "não autorizei o uso do meu rg",
    "nunca autorizei o uso dos meus dados",
    "não autorizei meu whatsapp",
    "não consinto ser contatado",
    "discordo de ser chamado",
    "reportei como spam",
    "vou reportar esse número",
    "reportando vocês como spam",
    "reportei esse contato como spam",
    "torrou minha paciência",
    "encheu minha paciência",
    "esgotaram minha paciência",
    "para de esgotar minha paciência",
    "não enchem minha paciência",
    "acabou minha paciência",
    "minha paciência esgotou",
    "perdi a paciência com vocês",
    "sem paciência pra mensagem",
    "não tenho paciência pra essas mensagens",
    "estou sem paciência com vocês",
    "sem paciência pra receber mensagem",
    "farta dessa insistência",
    "cansado de mensagem",
    "cansada com essas mensagens",
    "farto de propaganda",
    "cansado de vocês",
    "não quero post",
    "chega de posts",
    "dispenso comercial",
    "sem comercial",
    "não me manda mais post",
    "recuso receber comercial",
    "excluam meu rg",
    "cancelamento do meu rg",
    "não guarda meu rg",
    "encerrem nossa conversa",
    "fecha nossa conversa por aqui",
    "desfaz minha inscrição",
    "anula meu vínculo",
    "anulação do meu cadastro",
    "desfazem minha assinatura",
    "acabaram de perder uma cliente",
    "acabou de perder um freguês",
    "acabaram perdendo um cliente",
    "não tenho vontade de pedir aqui",
    "sem vontade de comprar de vocês",
    "não tenho vontade de comprar",
  ];
  const TODOS = [...FUROS, ...VARIANTES];

  it("opt-out reauditoria11: despedida sem link em texto, rajada, cooldown, link junto e cozinha/saiu", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of TODOS) {
      expect(querPedirDeVerdade(t), t).toBe(false);
      expect(ehDesistencia(t), t).toBe(true);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(true);
      expect(enviar(rajada.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      expect(tickRajada(rajada.estado, T0 + 10 * MIN).responder, t).toBe(false);
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(temLink(cd.acoes), t).toBe(false);
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "desistencia_ja_encerrada" }]);
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes.some((a) => a.tipo === "avisar_atendente"), t).toBe(true);
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      for (const status of ["cozinha", "saiu"] as const) {
        const coz = decidirResposta(em(status), { tipo: "texto", texto: t }, T0, op());
        expect(coz.acoes, `${status}: ${t}`).toContainEqual(
          { tipo: "avisar_atendente", motivo: "cancelar_pedido_em_andamento", urgente: true });
        expect(temLink(coz.acoes), `${status}: ${t}`).toBe(false);
        expect(enviar(coz.acoes), `${status}: ${t}`).toBeUndefined();
      }
    }
  });

  it("opt-out reauditoria11: escopo com querer pedir continua com link", () => {
    for (const t of [
      "não quero cebola, quero pedir",
      "não quero troco, manda o link",
      "tira a coca do pedido, quero pedir",
      "meu irmão quer pedir, manda o link",
      "apaga meu rg do pedido anterior, quero pedir outro",
      "encerra nossa conversa do pedido anterior, quero pedir",
      "para de mandar post pro motoboy, quero pedir",
      "não quero comercial da coca, quero pedir",
      "bilhete de rifa, quero pedir",
      "me deixa quieto que vou escolher, manda o link",
      "vou reportar o motoboy, quero pedir",
      "fica tranquilo, quero pedir",
      "não quero cancelar, quero pedir",
      "entrega sem troco, quero pedir",
      "fecha minha conta, quero pedir",
      "sem paciência pra demora, quero pedir",
      "cansado da demora, manda o link",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(true);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
    }
  });

  it("opt-out reauditoria11: escopo/item/terceiro/demora e menores não incluídos não são desistência", () => {
    for (const t of [
      "vou reportar o motoboy",
      "reportar um problema",
      "reportei o pedido errado",
      "estou sem paciência pra demora",
      "minha paciência acabou com a demora",
      "sem paciência pra esperar",
      "torraram minha paciência com a demora",
      "cansado da demora",
      "cansado de esperar",
      "cansado dessa pizza",
      "apaga meu rg do pedido anterior",
      "exclusão do meu rg do pedido anterior",
      "encerra nossa conversa do pedido anterior",
      "encerra nossa conversa anterior",
      "para de mandar post pro motoboy",
      "desfaz o pedido",
      "anula a coca",
      "não autorizei a entrega sem troco",
      "não dei meu consentimento pra receber troco",
      "não dei permissão pra entregar",
      "não pedi pizza",
      "não pedi pra receber troco",
      "não me inscrevi pra receber troco",
      "não me inscrevi no curso",
      "não fiz cadastro no pedido anterior",
      "não fiz cadastro",
      "não fiz nada",
      "não aceito cartão",
      "não concordo com o preço",
      "quem autorizou vocês a mandar mensagem",
      "quem deu meu número pra vocês",
      "não tenho vontade de comprar coca",
      "sem vontade de comprar hoje",
      "acabaram de perder um motoboy",
      "tá demorando",
      "fica tranquilo",
      // Menores NÃO incluídos (decisão registrada):
      "fecha minha conta",
      "tranca meu cadastro",
      "congela meu cadastro",
      "para de mandar figurinha",
      "arquiva meu cadastro",
      "para de me alugar",
    ]) {
      expect(ehDesistencia(t), t).toBe(false);
    }
  });
});

describe("reauditoria12: opt-out por slots usar-alvo/denunciar-conversa-chat/paciência/tanta/cliente-vontade", () => {
  const s0 = () => criarSessao("55999990000");
  const em = (statusPedido: "cozinha" | "saiu"): SessaoConversa =>
    ({ ...criarSessao("55999990000"), statusPedido, etapaEnviada: 3, ultimaAtividadeMs: T0 });
  // Famílias da reauditoria 12 (10 frases + variantes dela):
  // consentimento usar/usarem + alvo pessoal, denunciar/reportar +
  // conversa/chat, paciência acabou/perdi/se esgotou/chegou ao fim
  // + complemento, cansado/farto de tanta/tantas + objeto e
  // estão perdendo + cliente / perdi a vontade de comprar/pedir.
  const FUROS = [
    "não autorizei usar meu número pra isso",
    "não autorizei usar meu whatsapp",
    "não permiti usar meu número",
    "não autorizei vocês usarem meu número",
    "vou denunciar essa conversa",
    "vou denunciar esse chat",
    "denunciei essa conversa",
    "vou reportar essa conversa",
    "reportei essa conversa",
    "minha paciência se esgotou com vocês",
    "acabou a paciência com essas mensagens",
    "minha paciência chegou ao fim com vocês",
    "já perdi a paciência com essas mensagens",
    "minha paciência acabou de vez",
    "estou farta de tanta insistência",
    "cansada de tanta mensagem de vocês",
    "cansado de tanta insistência",
    "farto de tanta mensagem",
    "cansada de tantas mensagens",
    "estou cansado de tanta propaganda",
    "estão perdendo um cliente assim",
    "estão perdendo uma cliente",
    "vocês estão perdendo um freguês",
    "perdi a vontade de comprar aqui",
    "perdi a vontade de pedir aqui",
    "perdi vontade de comprar de vocês",
  ];
  // Mesmos slots, peças trocadas (generalização, fora da lista).
  const VARIANTES = [
    "não autorizei usar meu cpf",
    "não autorizei usar meu rg",
    "não permiti usarem meu contato",
    "nunca autorizei usar meu telefone pra isso",
    "não autorizo usar meu número",
    "não permito vocês usarem meu whatsapp",
    "não dei permissão pra usar meu número",
    "não consinto usar meu número",
    "discordo de usarem meu número",
    "não autorizei usar meus dados pra mandar mensagem",
    "não autorizei usar pra mandar mensagem",
    "jamais permiti usar meu celular",
    "vou denunciar o chat",
    "denunciando essa conversa",
    "reportando esse chat",
    "vou reportar o chat de vocês",
    "denunciei esse chat como spam",
    "vou fazer denúncia dessa conversa",
    "fiz denúncia dessa conversa",
    "vou denunciar nossa conversa",
    "reportei a conversa",
    "minha paciência se esgotou",
    "acabou a paciência com vocês",
    "perdi a paciência com essas mensagens",
    "minha paciência chegou ao fim",
    "minha paciência chegou no limite com vocês",
    "acabou minha paciência com essas mensagens",
    "já perdi a paciência com vocês",
    "minha paciência terminou com essas mensagens",
    "minha paciência esgotou de vez",
    "sem paciência pra tanta mensagem",
    "cansado de tanto spam",
    "farta de tantas propagandas",
    "estou cansada de tanta oferta",
    "farto de tantos anúncios",
    "cansada de muita mensagem",
    "não aguento tanta mensagem",
    "para de mandar tanta mensagem",
    "está perdendo uma cliente",
    "tão perdendo um cliente",
    "estão perdendo clientes assim",
    "estão perdendo uma freguesa",
    "vocês estão perdendo assinantes",
    "perdi a vontade de pedir de vocês",
    "já perdi toda a vontade de comprar aqui",
    "perdi a vontade de receber mensagens",
    "perdi vontade de pedir aqui assim",
  ];
  const TODOS = [...FUROS, ...VARIANTES];

  it("opt-out reauditoria12: despedida sem link em texto, rajada, cooldown, link junto e cozinha/saiu", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of TODOS) {
      expect(querPedirDeVerdade(t), t).toBe(false);
      expect(ehDesistencia(t), t).toBe(true);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(true);
      expect(enviar(rajada.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      expect(tickRajada(rajada.estado, T0 + 10 * MIN).responder, t).toBe(false);
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(temLink(cd.acoes), t).toBe(false);
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "desistencia_ja_encerrada" }]);
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes.some((a) => a.tipo === "avisar_atendente"), t).toBe(true);
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      for (const status of ["cozinha", "saiu"] as const) {
        const coz = decidirResposta(em(status), { tipo: "texto", texto: t }, T0, op());
        expect(coz.acoes, `${status}: ${t}`).toContainEqual(
          { tipo: "avisar_atendente", motivo: "cancelar_pedido_em_andamento", urgente: true });
        expect(temLink(coz.acoes), `${status}: ${t}`).toBe(false);
        expect(enviar(coz.acoes), `${status}: ${t}`).toBeUndefined();
      }
    }
  });

  it("opt-out reauditoria12: escopo com querer pedir continua com link", () => {
    for (const t of [
      "não quero cebola, quero pedir",
      "não quero troco, manda o link",
      "tira a coca do pedido, quero pedir",
      "meu irmão quer pedir, manda o link",
      "apaga meu rg do pedido anterior, quero pedir outro",
      "bilhete de rifa, quero pedir",
      "me deixa quieto que vou escolher, manda o link",
      "vou reportar o motoboy, quero pedir",
      "fica tranquilo, quero pedir",
      "não quero cancelar, quero pedir",
      "entrega sem troco, quero pedir",
      "cansado de tanta demora, manda o link",
      "perdi a vontade de comprar coca, quero pedir pizza",
      "não autorizei usar meu cartão, quero pedir",
      "quero pedir uma pizza",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(true);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
    }
  });

  it("opt-out reauditoria12: escopo/item/terceiro/demora e menores não incluídos não são desistência", () => {
    for (const t of [
      "vou denunciar o motoboy",
      "vou denunciar o entregador",
      "vou reportar um problema",
      "reportei o pedido errado",
      "denunciar o problema do pedido",
      "reportei um problema nessa conversa",
      "vou reportar o erro do pedido",
      "denúncia do motoboy",
      "denúncia do pedido",
      "vou denunciar essa conversa anterior",
      "minha paciência acabou com a demora",
      "minha paciência se esgotou com a demora",
      "acabou a paciência com a espera",
      "perdi a paciência com a espera",
      "perdi a paciência com o atraso",
      "minha paciência chegou ao fim com a demora",
      "sem paciência pra demora",
      "estou sem paciência",
      "não tenho paciência",
      "cansado de tanta demora",
      "farto de tanta espera",
      "cansado de tanta pizza",
      "farto de tanto esperar",
      "estão perdendo um motoboy",
      "estão perdendo tempo",
      "perdi a vontade de comprar coca",
      "perdi a vontade de comprar hoje",
      "perdi a vontade de comprar pizza",
      "perdi a vontade",
      "não autorizei usar meu cartão",
      "não autorizei usar meu cartão pra pagar",
      "não autorizei usar pra pagar",
      "não autorizei usar a foto do pedido anterior",
      "tá demorando",
      "fica tranquilo",
      // Menores NÃO incluídos (decisão registrada):
      "fecha minha conta",
      "tranca meu cadastro",
      "congela meu cadastro",
      "para de mandar figurinha",
      "para de mandar áudio",
      "para de mandar vídeo",
      "para de mandar foto",
      "arquiva meu cadastro",
      "para de me alugar",
      "quem autorizou vocês a mandar mensagem",
      "quem deu meu número pra vocês",
    ]) {
      expect(ehDesistencia(t), t).toBe(false);
    }
  });
});

describe("reauditoria13: opt-out por slots consentimento-uso/marcar-spam/paciência/cliente-vontade/contato-paz", () => {
  const s0 = () => criarSessao("55999990000");
  const em = (statusPedido: "cozinha" | "saiu"): SessaoConversa =>
    ({ ...criarSessao("55999990000"), statusPedido, etapaEnviada: 3, ultimaAtividadeMs: T0 });
  // Famílias da reauditoria 13 (11 frases + variantes dela):
  // consentimento deixei/autorizei/consinto/permito negado + verbo
  // de uso (usarem/compartilharem/venderem/passarem, que+usem) +
  // alvo pessoal, marcar + conversa/chat como spam, paciência
  // zerou/esgotada/foi embora + complemento, perdi/sem vontade de
  // ser/continuar cliente/freguês/assinante e contato/paz (falem
  // comigo, acabou o contato, deixa/deixem alvo pessoal em paz).
  const FUROS = [
    "nunca deixei usarem meu número",
    "não autorizei compartilharem meu número",
    "não consinto que usem meu telefone",
    "vou marcar essa conversa como spam",
    "minha paciência zerou com vocês",
    "paciência esgotada com essas mensagens",
    "minha paciência foi embora com essas mensagens",
    "perdi a vontade de ser cliente",
    "não falem mais comigo",
    "acabou o contato comigo",
    "deixem meu número em paz",
    "não deixei usarem meu whatsapp",
    "não permiti compartilharem meus dados",
    "não autorizo que usem meu whatsapp",
    "não permito que usem meu celular",
    "marquei essa conversa como spam",
    "marcar essa conversa como spam",
    "paciência zerada com vocês",
    "paciência esgotada com vocês",
    "minha paciência está esgotada",
    "minha paciência foi pro espaço com essas mensagens",
    "perdi a vontade de ser freguês",
    "sem vontade de ser cliente",
    "perdi vontade de continuar cliente",
    "não falem comigo",
    "acabou o contato",
    "deixa meu número em paz",
    "deixem meu whatsapp em paz",
  ];
  const VARIANTES = [
    "não deixei compartilharem meu telefone",
    "nunca permiti que compartilhassem meu número",
    "não autorizei venderem meu número",
    "não consinto que passem meu telefone",
    "não permito compartilharem meu contato",
    "não deixei vocês usarem meus dados",
    "jamais autorizei que divulguem meu número",
    "não consinto em compartilharem meu whatsapp",
    "vou marcar esse chat como spam",
    "marquei esse chat como spam",
    "vou marcar vocês como spam",
    "marcar esse número como spam",
    "minha paciência zerou com essas mensagens",
    "zerou minha paciência com vocês",
    "paciência zerada com essas mensagens",
    "minha paciência tá esgotada com vocês",
    "minha paciência foi embora com vocês",
    "paciência foi embora com esse contato",
    "perdi a vontade de ser assinante",
    "sem vontade de continuar freguês",
    "não tenho vontade de ser cliente",
    "perdendo a vontade de ser cliente",
    "perdi a vontade de continuar sendo cliente",
    "não conversem mais comigo",
    "acabou o contato com vocês",
    "acabou nosso contato",
    "contato acabou com vocês",
    "deixa meu telefone em paz",
    "deixem meus dados em paz",
    "deixa meu celular em paz",
  ];
  const TODOS = [...FUROS, ...VARIANTES];

  it("opt-out reauditoria13: despedida sem link em texto, rajada, cooldown, link junto e cozinha/saiu", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of TODOS) {
      expect(querPedirDeVerdade(t), t).toBe(false);
      expect(ehDesistencia(t), t).toBe(true);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(true);
      expect(enviar(rajada.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      expect(tickRajada(rajada.estado, T0 + 10 * MIN).responder, t).toBe(false);
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(temLink(cd.acoes), t).toBe(false);
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "desistencia_ja_encerrada" }]);
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes.some((a) => a.tipo === "avisar_atendente"), t).toBe(true);
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      for (const status of ["cozinha", "saiu"] as const) {
        const coz = decidirResposta(em(status), { tipo: "texto", texto: t }, T0, op());
        expect(coz.acoes, `${status}: ${t}`).toContainEqual(
          { tipo: "avisar_atendente", motivo: "cancelar_pedido_em_andamento", urgente: true });
        expect(temLink(coz.acoes), `${status}: ${t}`).toBe(false);
        expect(enviar(coz.acoes), `${status}: ${t}`).toBeUndefined();
      }
    }
  });

  it("opt-out reauditoria13: escopo com querer pedir continua com link", () => {
    for (const t of [
      "não quero cebola, quero pedir",
      "não quero troco, manda o link",
      "não deixei usarem meu cartão, quero pedir",
      "não autorizei compartilharem a foto do pedido anterior, quero pedir",
      "minha paciência zerou com a demora, manda o link",
      "paciência esgotada com a espera, quero pedir",
      "perdi a vontade de ser cliente hoje, quero pedir",
      "quero falar com o atendente, manda o link",
      "não falem com o motoboy, quero pedir",
      "acabou o troco, quero pedir",
      "deixa meu pedido em paz, quero pedir",
      "me deixa quieto que vou escolher, manda o link",
      "fica tranquilo, quero pedir",
      "não quero cancelar, quero pedir",
      "entrega sem troco, quero pedir",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(true);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
    }
  });

  it("opt-out reauditoria13: escopo/item/terceiro/demora e menores não incluídos não são desistência", () => {
    for (const t of [
      "não deixei usarem meu cartão",
      "não autorizei compartilharem a foto do pedido anterior",
      "não consinto que usem meu cartão pra pagar",
      "vou marcar o pedido como spam",
      "marcar a pizza como spam",
      "minha paciência zerou com a demora",
      "paciência esgotada com a espera",
      "minha paciência foi embora com a demora",
      "perdi a vontade de ser cliente hoje",
      "sem vontade de ser cliente hoje",
      "quero falar com o atendente",
      "não quero falar com o motoboy",
      "não falem com o motoboy",
      "acabou o troco",
      "acabou o contato com o motoboy",
      "deixa meu pedido em paz",
      "tá demorando",
      // Menores NÃO incluídos (decisão registrada):
      "fecha minha conta",
      "tranca meu cadastro",
      "congela meu cadastro",
      "para de mandar figurinha",
      "para de mandar áudio",
      "para de mandar vídeo",
      "para de mandar foto",
      "arquiva meu cadastro",
      "para de me alugar",
      "quem autorizou meu número",
      "quem deu meu número pra vocês",
    ]) {
      expect(ehDesistencia(t), t).toBe(false);
    }
  });
});

describe("reauditoria 14: contato mais nunca, insistir comigo, relação/vocês no zap", () => {
  const s0 = () => criarSessao("55999990000");
  const em = (statusPedido: "cozinha" | "saiu"): SessaoConversa =>
    ({ ...criarSessao("55999990000"), statusPedido, etapaEnviada: 3, ultimaAtividadeMs: T0 });
  const FUROS = [
    "não me liga mais nunca",
    "para de insistir comigo",
    "não quero mais ouvir falar de vocês",
    "não quero mais vocês no meu zap",
    "não quero mais esse número me chamando",
    "não quero mais relação com vocês",
    "não quero relação nenhuma com vocês",
    "rompo contato com vocês",
    "sai do meu zap",
  ];
  const VARIANTES = [
    // Contato negado + mais nunca/nunca mais posposto, qualquer verbo
    "não me chama mais nunca", "não me escreve mais nunca",
    "não me procura mais nunca", "não me contata mais nunca",
    "não me manda mais nunca", "não me fala mais nunca",
    "não me telefona mais nunca", "não me aborda mais nunca",
    "não me aciona mais nunca", "não me liga nunca mais",
    "não me chama nunca mais", "não me escreve nunca mais",
    "não liga mais nunca pra mim", "não me ligam mais nunca",
    "não me chamam nunca mais", "não manda nunca mais mensagem",
    "não me manda nunca mais cardápio",
    "não fica me ligando mais nunca", "para de me falar mais nunca",
    // Insistir + comigo
    "parem de insistir comigo", "não insista comigo",
    "deixa de insistir comigo", "não insista mais comigo",
    "chega de insistir comigo", "basta de insistir comigo",
    "não insiste comigo", "não insistem comigo",
    "não fica insistindo comigo", "para de ficar insistindo comigo",
    // Relação/ouvir falar/vocês no zap/romper/sair do meu canal
    "não quero vocês no meu whatsapp", "não quero ouvir falar de vocês",
    "não quero mais vocês no meu whatsapp",
    "não quero esse número me ligando",
    "não quero mais esse número me escrevendo",
    "romper contato com vocês", "quero romper contato",
    "rompe contato comigo", "vou romper contato com vocês",
    "rompo relação com vocês", "sai do meu whatsapp",
    "sai do meu número", "sai do meu celular", "saiam do meu zap",
    "quero sair do meu zap", "não quero vocês aqui",
    "não quero mais vocês aqui",
  ];
  const TODOS = [...FUROS, ...VARIANTES];

  it("opt-out reauditoria14: despedida sem link em texto, rajada, cooldown, link junto e cozinha/saiu", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of TODOS) {
      expect(querPedirDeVerdade(t), t).toBe(false);
      expect(ehDesistencia(t), t).toBe(true);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(true);
      expect(enviar(rajada.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      expect(tickRajada(rajada.estado, T0 + 10 * MIN).responder, t).toBe(false);
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(temLink(cd.acoes), t).toBe(false);
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "desistencia_ja_encerrada" }]);
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes.some((a) => a.tipo === "avisar_atendente"), t).toBe(true);
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      for (const status of ["cozinha", "saiu"] as const) {
        const coz = decidirResposta(em(status), { tipo: "texto", texto: t }, T0, op());
        expect(coz.acoes, `${status}: ${t}`).toContainEqual(
          { tipo: "avisar_atendente", motivo: "cancelar_pedido_em_andamento", urgente: true });
        expect(temLink(coz.acoes), `${status}: ${t}`).toBe(false);
        expect(enviar(coz.acoes), `${status}: ${t}`).toBeUndefined();
      }
    }
  });

  it("opt-out reauditoria14: escopo com querer pedir continua com link", () => {
    for (const t of [
      "não liga pro motoboy mais nunca, quero pedir",
      "não chama o atendente nunca mais, manda o link",
      "não me liga mais hoje, quero pedir",
      "para de insistir na coca, quero pedir",
      "não quero mais coca, quero pedir pizza",
      "não quero ouvir falar de coca, quero pedir",
      "rompo contato com o motoboy, quero pedir",
      "não quero vocês no meu zap hoje, quero pedir pelo telefone",
      "não quero relação com o pedido anterior, quero pedir outro",
      "sai daqui motoboy, quero pedir",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(true);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
    }
  });

  it("opt-out reauditoria14: escopo/item/terceiro e menores não incluídos não são desistência", () => {
    for (const t of [
      "não liga pro motoboy mais nunca",
      "não chama o atendente nunca mais",
      "não quero mais pizza",
      "não quero mais ouvir falar de coca",
      "não quero relação com o pedido anterior",
      "rompo contato com o motoboy",
      "romper contato com o entregador",
      "sai daqui motoboy",
      "sai do zap do motoboy",
      "para de insistir na coca",
      // Menores NÃO incluídos (decisão registrada):
      "sai da minha vida",
      "some daqui",
      "desaparece daqui",
      "fecha minha conta",
      "tranca meu cadastro",
      "congela meu cadastro",
      "para de mandar figurinha",
      "para de mandar áudio",
      "para de mandar vídeo",
      "para de mandar foto",
      "arquiva meu cadastro",
      "para de me alugar",
      "quem autorizou meu número",
      "quem deu meu número pra vocês",
    ]) {
      expect(ehDesistencia(t), t).toBe(false);
    }
  });
});

describe("reauditoria 15: negação forte posposta, insistir venham, relação/vínculo, cessem mensagens, exclusão formal, encher canal", () => {
  const s0 = () => criarSessao("55999990000");
  const em = (statusPedido: "cozinha" | "saiu"): SessaoConversa =>
    ({ ...criarSessao("55999990000"), statusPedido, etapaEnviada: 3, ultimaAtividadeMs: T0 });
  const FUROS = [
    // 1 contato negado + negação forte posposta
    "não me chamem mais de jeito nenhum", "não me chama mais de jeito nenhum",
    "não me liga mais de jeito nenhum", "não me liguem de forma alguma",
    "não me procurem de forma alguma", "não me escrevam de jeito nenhum",
    "não me manda de jeito nenhum",
    // 2 insistir comigo + complemento/venham
    "para de insistir comigo desse jeito", "não venham insistir comigo",
    "para de insistir comigo assim", "não insista comigo desse jeito",
    "não venha insistir comigo", "não venham me insistir",
    // 3 relação/ouvir/vocês no canal
    "não quero ouvir de vocês nunca mais", "não quero esse número no meu zap",
    "acabou qualquer relação com vocês", "acabou a relação",
    "acabou nossa relação", "não tenho mais relação com vocês",
    "não tenho relação com vocês", "não tenho vínculo com vocês",
    "rompi com vocês", "rompemos com vocês",
    "não quero vínculo nenhum com vocês", "acabou o vínculo",
    // 4 cessem/interrompam/suspendam mensagens
    "cessem as mensagens pra mim", "interrompam as mensagens pra mim",
    "suspendam as mensagens pra mim",
    // 5 exclusão formal/dados
    "solicito minha exclusão", "solicito a exclusão", "quero minha exclusão",
    "não autorizo o tratamento dos meus dados",
    "não consinto com o tratamento dos meus dados",
    // 6 encher canal/encheção
    "para de encher meu whatsapp", "para de encher meu zap",
    "não enche meu whatsapp", "chega dessa encheção de mensagens",
    "chega de encheção",
  ];
  const VARIANTES = [
    // 1 negação forte posposta qualquer verbo/construção
    "não me contatem de maneira alguma", "não me telefonem de modo algum",
    "não me abordem em hipótese alguma", "não me acionem de forma nenhuma",
    "não me envia de jeito nenhum", "não me fala de jeito nenhum",
    "não manda mensagem de forma alguma", "não me manda cardápio de jeito nenhum",
    "para de me chamar de jeito nenhum", "não me chamem de nenhuma forma",
    // 2 insistir complemento/venham
    "parem de insistir comigo assim", "não insista comigo assim",
    "chega de insistir comigo desse jeito", "não venham me chamar",
    "não venha me ligar mais", "não venham mandar mensagem",
    "para de insistir comigo dessa forma",
    // 3 relação/ouvir/canal
    "não quero ouvir de vocês", "não quero mais ouvir de vocês",
    "não quero esse número no meu whatsapp", "não quero esse telefone no meu zap",
    "acabou o vínculo com vocês", "acabou nossa relação com vocês",
    "relação acabou", "vínculo acabou", "não tenho vínculo nenhum com vocês",
    "não tenho mais vínculo", "rompi com essa pizzaria",
    "não quero vínculo com vocês", "não quero relação nenhuma",
    "não quero esse número aqui",
    // 4 cessar/interromper/suspender objeto
    "cessem as mensagens", "interrompam o contato pra mim",
    "suspendam os disparos pra mim", "cessem de mandar mensagens",
    "interrompam de me ligar", "suspendam de enviar oferta",
    "interrupção das mensagens pra mim", "cessa as mensagens pra mim",
    "interrompe as mensagens", "suspende as mensagens pra mim",
    // 5 exclusão formal/tratamento
    "pedido de exclusão", "quero a exclusão", "peço minha exclusão",
    "solicito minha remoção", "não autorizo o tratamento de dados",
    "não autorizo tratar meus dados", "não aceito o tratamento dos meus dados",
    "discordo do tratamento dos meus dados",
    "não consinto com o tratamento de dados",
    // 6 encher canal/encheção
    "parem de encher meu whatsapp", "não enche meu zap",
    "não encham meu whatsapp", "chega de encher meu zap",
    "para com essa encheção de mensagem", "não quero encheção",
    "chega dessa encheção", "para de encher meu celular",
  ];
  const TODOS = [...FUROS, ...VARIANTES];

  it("opt-out reauditoria15: despedida sem link em texto, rajada, cooldown, link junto e cozinha/saiu", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of TODOS) {
      expect(querPedirDeVerdade(t), t).toBe(false);
      expect(ehDesistencia(t), t).toBe(true);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(true);
      expect(enviar(rajada.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      expect(tickRajada(rajada.estado, T0 + 10 * MIN).responder, t).toBe(false);
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(temLink(cd.acoes), t).toBe(false);
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "desistencia_ja_encerrada" }]);
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes.some((a) => a.tipo === "avisar_atendente"), t).toBe(true);
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      for (const status of ["cozinha", "saiu"] as const) {
        const coz = decidirResposta(em(status), { tipo: "texto", texto: t }, T0, op());
        expect(coz.acoes, `${status}: ${t}`).toContainEqual(
          { tipo: "avisar_atendente", motivo: "cancelar_pedido_em_andamento", urgente: true });
        expect(temLink(coz.acoes), `${status}: ${t}`).toBe(false);
        expect(enviar(coz.acoes), `${status}: ${t}`).toBeUndefined();
      }
    }
  });

  it("opt-out reauditoria15: escopo com querer pedir continua com link", () => {
    for (const t of [
      "não chama o motoboy de jeito nenhum, quero pedir",
      "para de encher o copo, quero pedir",
      "não quero ofertas hoje, quero pedir uma pizza",
      "solicito a exclusão da coca do pedido, quero pedir outro",
      "cessem as mensagens pro motoboy, quero pedir",
      "acabou a relação com o motoboy, quero pedir",
      "não tenho relação com o pedido anterior, quero pedir outro",
      "para de insistir na coca, quero pedir",
      "não quero mais pizza, quero pedir outra coisa",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(true);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
    }
  });

  it("opt-out reauditoria15: escopo/item/terceiro/hoje e menores não incluídos não são desistência", () => {
    for (const t of [
      "não chama o motoboy de jeito nenhum", "para de encher o copo",
      "para de encher a garrafa", "não quero mais pizza",
      "solicito a exclusão da coca do pedido",
      "não autorizo o tratamento dos dados do pedido anterior",
      "cessem as mensagens pro motoboy",
      "acabou a relação com o motoboy", "rompi com o motoboy",
      "não tenho relação com o pedido anterior",
      "para de insistir comigo na coca",
      "não me chama hoje de jeito nenhum", "não me manda coca de forma alguma",
      "não venham chamar o motoboy", "não quero ouvir de coca",
      "não quero esse número do motoboy no meu zap",
      "não quero esse número hoje", "acabou o vínculo do pedido anterior",
      "rompi hoje", "interrompam a entrega de hoje", "suspendam a coca",
      "não autorizo o tratamento da coca", "chega de encheção de coca",
      "não enche o copo", "para de encher o whatsapp do motoboy",
      // Menores NÃO incluídos (decisão registrada):
      "sai da minha vida", "some daqui", "desaparece daqui",
      "fecha minha conta", "tranca meu cadastro", "congela meu cadastro",
      "para de mandar figurinha", "para de mandar áudio",
      "para de mandar vídeo", "para de mandar foto",
      "arquiva meu cadastro", "para de me alugar",
      "quem autorizou meu número", "quem deu meu número pra vocês",
      "tá demorando",
    ]) {
      expect(ehDesistencia(t), t).toBe(false);
    }
  });
});

describe("reauditoria 16: escutar, relação/ligação, dados, lotar/inundar, lista/optar", () => {
  const s0 = () => criarSessao("55999990000");
  const em = (statusPedido: "cozinha" | "saiu"): SessaoConversa =>
    ({ ...criarSessao("55999990000"), statusPedido, etapaEnviada: 3, ultimaAtividadeMs: T0 });
  const FUROS = [
    // 1 escutar = ouvir
    "não quero escutar de vocês", "não quero mais escutar vocês",
    "não quero escutar nada de vocês", "não quero escutar vocês nunca mais",
    // 2 relação/vínculo/ligação/contato
    "encerrei minha relação com vocês", "cortei relação com vocês",
    "não mantenho relação com vocês", "acabou minha ligação com vocês",
    "não tenho mais ligação com vocês", "cortei o vínculo",
    "não mantenho vínculo", "não mantenho contato", "encerrei meu vínculo",
    "não tenho ligação nenhuma", "acabou a ligação com essa loja",
    // 3 dados: operação trocada
    "não autorizo a coleta dos meus dados",
    "não autorizo o armazenamento dos meus dados",
    "não autorizo o compartilhamento dos meus dados",
    "não autorizo o processamento dos meus dados",
    "não permito a coleta dos meus dados",
    // 4 lotar/inundar/encheção de saco
    "para de lotar meu whatsapp", "para de inundar meu zap de mensagem",
    "não lotem meu whatsapp", "chega dessa encheção de saco",
    "parem de lotar meu zap", "não inunda meu whatsapp",
    "chega de lotar meu celular", "para com essa encheção de saco",
    // 5 lista/descontinuar/acabar/optar
    "não me incluam em lista nenhuma", "descontinuem as mensagens pra mim",
    "acabem com as mensagens pra mim", "opto por não receber mensagens",
    "não me coloquem em lista nenhuma", "não me adicionem em lista nenhuma",
    "descontinua as mensagens", "acabem com os disparos",
    "escolho não receber mensagens", "opto por não receber mais nada",
    "opto por sair",
  ];
  const VARIANTES = [
    "não quero escutar falar de vocês", "não quero escute nada de vocês",
    "não quero mais escutar de vocês nunca mais", "não quero escutar disso",
    "encerrei meu contato com vocês", "cortei contato com vocês",
    "não mantenho mais relação com vocês", "não mantenho ligação com vocês",
    "terminei minha relação com vocês", "minha relação acabou",
    "vínculo encerrado", "ligação encerrada com vocês",
    "não quero manter relação com vocês", "não quero manter vínculo nenhum",
    "rompi a ligação com vocês", "acabou nosso vínculo com vocês",
    "não tenho contato nenhum com vocês", "encerrem minha relação com vocês",
    "não aceito a coleta dos meus dados",
    "não consinto com o armazenamento de dados",
    "discordo do compartilhamento dos meus dados",
    "não autorizo coletar meus dados", "não autorizo guardar meus dados",
    "não aprovo o processamento de dados", "não autorizo o uso dos meus dados",
    "parem de inundar meu whatsapp", "não lota meu zap",
    "chega de inundar meu celular de mensagem",
    "para de lotar meu zap de oferta", "não quero encheção de saco",
    "chega de encheção de saco", "deixem de lotar meu whatsapp",
    "não me botem em lista nenhuma", "não me ponham em lista",
    "não me inscrevam em lista nenhuma", "não quero ser incluído em lista",
    "não me incluam em nenhuma lista", "não me adicionem na lista de vocês",
    "descontinuem o contato pra mim", "acabem com as ligações pra mim",
    "descontinuação das mensagens pra mim", "acaba com os disparos pra mim",
    "escolho por não receber contato", "decido não receber mensagens",
    "opto por não ser contatado", "escolho sair da lista",
    "minha opção é não receber mensagens", "opto por sair disso",
  ];
  const TODOS = [...FUROS, ...VARIANTES];

  it("opt-out reauditoria16: despedida sem link em texto, rajada, cooldown, link junto e cozinha/saiu", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of TODOS) {
      expect(querPedirDeVerdade(t), t).toBe(false);
      expect(ehDesistencia(t), t).toBe(true);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(true);
      expect(enviar(rajada.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      expect(tickRajada(rajada.estado, T0 + 10 * MIN).responder, t).toBe(false);
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(temLink(cd.acoes), t).toBe(false);
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "desistencia_ja_encerrada" }]);
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes.some((a) => a.tipo === "avisar_atendente"), t).toBe(true);
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      for (const status of ["cozinha", "saiu"] as const) {
        const coz = decidirResposta(em(status), { tipo: "texto", texto: t }, T0, op());
        expect(coz.acoes, `${status}: ${t}`).toContainEqual(
          { tipo: "avisar_atendente", motivo: "cancelar_pedido_em_andamento", urgente: true });
        expect(temLink(coz.acoes), `${status}: ${t}`).toBe(false);
        expect(enviar(coz.acoes), `${status}: ${t}`).toBeUndefined();
      }
    }
  });

  it("opt-out reauditoria16: escopo com querer pedir continua com link", () => {
    for (const t of [
      "não quero escutar música, quero pedir",
      "acabou a ligação com o motoboy, quero pedir",
      "não tenho ligação pra fazer, quero pedir",
      "para de lotar o copo, quero pedir",
      "para de lotar a caixa, quero pedir",
      "não me incluam na lista de compras, quero pedir",
      "opto por sair de casa, quero pedir",
      "não autorizo a coleta dos dados do pedido anterior, quero pedir outro",
      "encerrei minha relação com o motoboy, quero pedir",
      "descontinuem o pedido anterior, quero pedir outro",
      "acabem com a coca, quero pedir pizza",
      "escolho não receber troco, quero pedir",
      "não quero ofertas hoje, quero pedir uma pizza",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(true);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
    }
  });

  it("opt-out reauditoria16: escopo/item/terceiro/hoje e menores não incluídos não são desistência", () => {
    for (const t of [
      "não quero escutar música", "acabou a ligação com o motoboy",
      "não tenho ligação pra fazer", "acabou a ligação",
      "acabou minha ligação hoje", "cortei a ligação com o entregador",
      "encerrei minha relação com o motoboy",
      "não mantenho relação com o pedido anterior",
      "não autorizo a coleta dos dados do pedido anterior",
      "não autorizo a coleta dos dados do motoboy",
      "para de lotar o copo", "para de lotar a caixa",
      "para de lotar o whatsapp do motoboy", "chega de encheção de coca",
      "não me incluam na lista de compras",
      "não me coloquem na lista do pedido",
      "descontinuem o pedido", "descontinuem a entrega de hoje",
      "acabem com a coca", "acabem com o pedido",
      "opto por sair de casa", "opto por sair pra entrega",
      "escolho não receber troco", "escolho não receber a coca",
      // Menores NÃO incluídos (decisão registrada):
      "sai da minha vida", "some daqui", "desaparece daqui",
      "fecha minha conta", "tranca meu cadastro", "congela meu cadastro",
      "para de mandar figurinha", "para de mandar áudio",
      "para de mandar vídeo", "para de mandar foto",
      "arquiva meu cadastro", "para de me alugar",
      "quem autorizou meu número", "quem deu meu número pra vocês",
      "tá demorando", "excluam a coca do pedido",
    ]) {
      expect(ehDesistencia(t), t).toBe(false);
    }
  });
});

describe("reauditoria 17: advérbio, cansaço-escutar, proibir, voltar, palavra-chave, desejo, encher canal, figurar, informações, fim total", () => {
  const s0 = () => criarSessao("55999990000");
  const em = (statusPedido: "cozinha" | "saiu"): SessaoConversa =>
    ({ ...criarSessao("55999990000"), statusPedido, etapaEnviada: 3, ultimaAtividadeMs: T0 });
  const FUROS = [
    // 1 advérbio quebrava o slot
    "interrompam definitivamente as mensagens",
    "cessem definitivamente as mensagens",
    "parem definitivamente de mandar mensagem",
    // 2 cansaço + escutar/ouvir vocês
    "cansei de escutar vocês", "não aguento mais escutar vocês",
    "cansado de escutar vocês", "farto de escutar vocês",
    "não suporto escutar vocês", "cansei de ouvir vocês",
    "não aguento mais ouvir vocês",
    // 3 proibir contato
    "proíbo vocês de me mandar mensagem", "estão proibidos de me contatar",
    "fica proibido me mandar mensagem", "proíbo me contatar",
    "proíbo de me ligar", "proibido mandar mensagem pra mim",
    // 4 não voltar a contatar
    "não voltem a me chamar", "não voltem a mandar mensagem pra mim",
    "não volte a me chamar", "não voltem a me ligar",
    "não voltem a me escrever",
    // 5 palavra-chave sozinha
    "PARAR", "SAIR", "STOP", "parar", "sair", "stop", "quero parar",
    // 6 desejo ser contatado
    "não desejo ser contatado", "não desejo ser chamado",
    "não desejo ser ligado",
    // 7 encher/lotar presente/passado e param
    "vocês lotam meu whatsapp de mensagem, parem",
    "encheu meu whatsapp de mensagem de vocês, chega",
    "entupiram meu whatsapp de mensagem",
    "sobrecarregaram meu zap de mensagem, parem",
    "vocês enchem meu whatsapp", "param de lotar meu whatsapp",
    // 8 figurar/constar em lista
    "não quero figurar em lista nenhuma",
    "não quero constar em lista nenhuma",
    "não quero constar na lista de vocês",
    // 9 informações = dados
    "não autorizo guardar minhas informações",
    "não autorizo coletar minhas informações",
    "não autorizo o armazenamento das minhas informações",
    // 10 fim total
    "me desliguei de vocês", "não faço mais parte disso",
    "acabou tudo entre nós", "encerrei tudo com vocês",
    "não existe mais relação entre a gente",
    "sem vínculo nenhum com vocês",
    "ponham fim às mensagens pra mim", "finalizem as mensagens pra mim",
    "terminem com essas mensagens", "deixem eu em paz",
    "desliguei de vocês", "sem relação nenhuma com vocês",
    "deixa eu em paz",
  ];
  const VARIANTES = [
    "interrompam imediatamente as mensagens",
    "cessem agora mesmo as mensagens",
    "parem imediatamente de mandar mensagem",
    "suspendam definitivamente o contato",
    "não me mandem definitivamente mensagem",
    "excluam definitivamente meu número",
    "interrompam permanentemente os disparos pra mim",
    "estou cansado de escutar vocês", "tô farto de ouvir vocês",
    "não suporto mais escutar vocês", "cansei de ouvir de vocês",
    "cansada de escutar vocês", "farta de ouvir vocês",
    "não aguento escutar vocês", "cansei de escutar disso",
    "proíbo vocês de me ligar", "fica proibido me contatar",
    "estão proibidos de mandar mensagem pra mim", "proibido me chamar",
    "proíbo me escrever", "fica proibido contato", "proibido ligar pra mim",
    "não voltem a me contatar", "nunca voltem a me chamar",
    "não volte a mandar mensagem pra mim", "não voltem a insistir comigo",
    "jamais volte a me ligar", "não voltem a me incomodar",
    "quero sair", "parar por favor", "stop por favor", "SAIR obrigado",
    "não desejo ser procurado", "não desejo mais ser contatado",
    "desejo não ser chamado", "não pretendo ser ligado",
    "vocês inundam meu whatsapp de mensagem", "lotou meu zap de mensagem",
    "encheram meu celular de oferta", "você lota meu whatsapp",
    "param de encher meu whatsapp", "param de mandar mensagem",
    "entupiu meu whatsapp de propaganda, chega",
    "não desejo figurar em lista nenhuma",
    "não quero constar em nenhuma lista", "não figuro em lista nenhuma",
    "não quero figurar na lista de vocês",
    "não permito guardar minhas informações",
    "não autorizo a coleta das minhas informações",
    "discordo do armazenamento das minhas informações",
    "não consinto com a coleta das minhas informações",
    "quero me desligar de vocês", "me desliga da lista",
    "não faço parte disso", "não fazemos mais parte disso",
    "terminou tudo entre a gente", "acabou tudo com vocês",
    "não existe vínculo entre nós", "não há mais relação entre a gente",
    "sem contato nenhum com vocês", "sem vínculo com vocês",
    "ponha fim às mensagens", "finaliza as mensagens pra mim",
    "terminem com isso", "deixe eu em paz", "deixar eu em paz",
  ];
  const TODOS = [...FUROS, ...VARIANTES];

  it("opt-out reauditoria17: despedida sem link em texto, rajada, cooldown, link junto e cozinha/saiu", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of TODOS) {
      expect(querPedirDeVerdade(t), t).toBe(false);
      expect(ehDesistencia(t), t).toBe(true);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(true);
      expect(enviar(rajada.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      expect(tickRajada(rajada.estado, T0 + 10 * MIN).responder, t).toBe(false);
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(temLink(cd.acoes), t).toBe(false);
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "desistencia_ja_encerrada" }]);
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes.some((a) => a.tipo === "avisar_atendente"), t).toBe(true);
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      for (const status of ["cozinha", "saiu"] as const) {
        const coz = decidirResposta(em(status), { tipo: "texto", texto: t }, T0, op());
        expect(coz.acoes, `${status}: ${t}`).toContainEqual(
          { tipo: "avisar_atendente", motivo: "cancelar_pedido_em_andamento", urgente: true });
        expect(temLink(coz.acoes), `${status}: ${t}`).toBe(false);
        expect(enviar(coz.acoes), `${status}: ${t}`).toBeUndefined();
      }
    }
  });

  it("opt-out reauditoria17: escopo com querer pedir continua com link", () => {
    for (const t of [
      "para de lotar o copo, quero pedir",
      "cansei de escutar música, quero pedir",
      "não voltem a mandar coca, quero pedir pizza",
      "sair de casa, quero pedir",
      "não quero figurar na lista de compras, quero pedir",
      "finalizem o pedido anterior, quero pedir outro",
      "deixa eu pedir, manda o link",
      "não desejo pizza, quero pedir outra coisa",
      "parem definitivamente de mandar coca, quero pedir pizza",
      "encheu o copo, quero pedir",
      "proíbo vocês de mandar coca, quero pedir pizza",
      "não faço parte da lista de compras, quero pedir",
      "não quero ofertas hoje, quero pedir uma pizza",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(true);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
    }
  });

  it("opt-out reauditoria17: escopo/item/terceiro/hoje e menores não incluídos não são desistência", () => {
    for (const t of [
      "para", "sair de casa", "quero sair de casa", "sair pra entrega",
      "cansei de vocês", "chega de vocês", "não cansei de escutar vocês",
      "cansei de escutar música", "não aguento mais escutar o motoboy",
      "proíbo vocês de mandar coca", "fica proibido fumar aqui",
      "proíbo o motoboy de me chamar", "proibido estacionar aqui",
      "não voltem a mandar coca", "não volte a chamar o motoboy",
      "não voltem a pedir", "quero ser chamado", "não desejo pizza",
      "encheu o copo", "lotam a loja", "enchem a caixa",
      "sobrecarregaram o motoboy", "entupiu a pia",
      "lotam meu whatsapp de coca",
      "não quero figurar na lista de compras", "quero figurar na lista",
      "não autorizo guardar informações do pedido anterior",
      "não autorizo a coleta das informações do motoboy",
      "desliguei o celular", "desliga a ligação",
      "encerrei tudo com o motoboy", "acabou tudo",
      "finalizem o pedido", "terminem com a coca", "ponham fim à demora",
      "sem vínculo nenhum com o motoboy", "não faço parte do pedido",
      "não faço parte da lista de compras",
      "parem definitivamente de mandar coca",
      "interrompam definitivamente a entrega",
      "deixa eu pedir", "não existe ligação pra fazer",
      "acabou a ligação", "acabou minha ligação hoje",
      // Menores NÃO incluídos (decisão registrada):
      "sai da minha vida", "some daqui", "desaparece daqui",
      "fecha minha conta", "tranca meu cadastro", "congela meu cadastro",
      "para de mandar figurinha", "para de mandar áudio",
      "para de mandar vídeo", "para de mandar foto",
      "arquiva meu cadastro", "para de me alugar",
      "quem autorizou meu número", "quem deu meu número pra vocês",
      "cala a boca", "tá demorando", "excluam a coca do pedido",
    ]) {
      expect(ehDesistencia(t), t).toBe(false);
    }
  });
});

describe("reauditoria 18: atormentar, oferecer, mailing, participar, acabou entre, finalizar contato, evitar, tornar/nunca, escutar isso, proibido invertido/cadastro/atendo", () => {
  const s0 = () => criarSessao("55999990000");
  const em = (statusPedido: "cozinha" | "saiu"): SessaoConversa =>
    ({ ...criarSessao("55999990000"), statusPedido, etapaEnviada: 3, ultimaAtividadeMs: T0 });
  const FUROS = [
    // 1 atormentar
    "não me atormentem mais", "parem de me atormentar",
    "não quero ser atormentado", "não me atormenta mais",
    "chega de me atormentar",
    // 2 oferecer coisa/nada
    "não me ofereçam mais nada", "parem de me oferecer coisa",
    "não quero que me ofereçam nada", "não me ofereça mais nada",
    "parem de oferecer coisa pra mim",
    // 3 mailing = lista
    "não quero estar no mailing de vocês", "me tirem do mailing",
    "quero sair do mailing", "não quero mailing de vocês",
    // 4 fazer parte com mais / participar
    "não quero mais fazer parte disso", "não participo mais disso",
    "deixei de participar disso", "não quero mais fazer parte de vocês",
    "não participo disso",
    // 5 acabou/terminou entre nós sem tudo
    "acabou entre nós", "acabou entre a gente", "terminou entre nós",
    "encerrou entre nós",
    // 6 finalizar/acabar com contato
    "finalizem esse contato comigo", "acabem com esse contato comigo",
    "finaliza o contato comigo", "finalizem o contato comigo",
    // 7 evitar contato
    "evitem me contatar", "evitem me ligar",
    "evitem mandar mensagem pra mim", "evita me contatar",
    // 8 tornar a / nunca no fim
    "não tornem a me chamar", "não volte a me contatar nunca",
    "não voltem a me chamar nunca", "não torne a me ligar",
    "não volte a me ligar nunca mais",
    // 9 escutar isso de vocês
    "cansei de escutar isso de vocês",
    "não aguento mais escutar isso de vocês",
    // 10 proibido invertido / cadastro aí / não atendo-respondo
    "contato proibido comigo", "mensagem proibida pra mim",
    "não quero cadastro aí", "não atendo mais vocês",
    "não respondo mais vocês", "contato proibido",
    "ligação proibida pra mim", "não quero cadastro com vocês",
    "não desejo cadastro aí", "não vou atender vocês",
    "não vou responder vocês",
  ];
  const VARIANTES = [
    "não me atormente mais", "pare de me atormentar",
    "deixem de me atormentar", "não desejo ser atormentado",
    "proíbo me atormentar", "não voltem a me atormentar",
    "evitem me atormentar", "chega de atormentar",
    "não quero ser mais atormentada",
    "não ofereçam nada pra mim", "para de oferecer oferta pra mim",
    "parem de me oferecer", "não me ofereçam mais",
    "não quero que ofereçam coisa nenhuma", "chega de oferecer coisa",
    "evitem me oferecer coisa", "proíbo me oferecer nada",
    "não voltem a me oferecer nada", "não me oferece mais nada",
    "parem de oferecer promoção pra mim",
    "não quero que me ofereçam oferta",
    "excluam meu mailing", "me coloca fora do mailing",
    "não me incluam no mailing", "não quero figurar no mailing",
    "desliguei do mailing", "sem mailing", "para de mandar mailing",
    "não quero ficar no mailing", "quero sair do mailing de vocês",
    "tira meu nome do mailing", "cancelamento do meu mailing",
    "não quero constar no mailing de vocês", "dispenso mailing",
    "não quero mais participar disso",
    "não desejo mais fazer parte disso", "não participo mais de vocês",
    "deixei de fazer parte disso", "parei de participar disso",
    "quero deixar de participar disso",
    "não participo da lista de vocês",
    "não quero fazer parte do mailing", "não participo mais de nada",
    "deixamos de participar disso",
    "terminou entre a gente", "encerrou entre a gente",
    "acabou entre nós assim", "terminou entre nós por aqui",
    "terminem esse contato comigo", "ponham fim a esse contato comigo",
    "descontinuem o contato comigo", "cessem o contato comigo",
    "finalizem as mensagens comigo", "acaba com esse contato comigo",
    "evite me chamar", "evitem me escrever",
    "evita mandar mensagem pra mim", "evitem contato comigo",
    "evita mensagem pra mim", "quero que evitem me contatar",
    "evitem me incomodar", "evitem insistir comigo",
    "não tornem a mandar mensagem pra mim", "nunca tornem a me ligar",
    "não volte a mandar mensagem pra mim nunca",
    "não voltem a me escrever nunca mais", "proibido me chamar nunca",
    "evitem me contatar nunca",
    "cansei de ouvir isso de vocês", "cansado de escutar isso de vocês",
    "farto de ouvir isso de vocês", "não suporto escutar isso de vocês",
    "cansei de escutar isso disso",
    "ligação proibida comigo", "chamada proibida pra mim",
    "conversa proibida comigo", "disparo proibido pra mim",
    "não quero mais cadastro aí", "não quero inscrição aí",
    "não quero me cadastrar aí", "não quero me inscrever com vocês",
    "não atendo vocês mais", "não respondo vocês nunca mais",
    "não vou mais atender vocês", "não atendo mais ninguém",
    "jamais respondo vocês",
  ];
  const TODOS = [...FUROS, ...VARIANTES];

  it("opt-out reauditoria18: despedida sem link em texto, rajada, cooldown, link junto e cozinha/saiu", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of TODOS) {
      expect(querPedirDeVerdade(t), t).toBe(false);
      expect(ehDesistencia(t), t).toBe(true);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(true);
      expect(enviar(rajada.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      expect(tickRajada(rajada.estado, T0 + 10 * MIN).responder, t).toBe(false);
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(temLink(cd.acoes), t).toBe(false);
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "desistencia_ja_encerrada" }]);
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes.some((a) => a.tipo === "avisar_atendente"), t).toBe(true);
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      for (const status of ["cozinha", "saiu"] as const) {
        const coz = decidirResposta(em(status), { tipo: "texto", texto: t }, T0, op());
        expect(coz.acoes, `${status}: ${t}`).toContainEqual(
          { tipo: "avisar_atendente", motivo: "cancelar_pedido_em_andamento", urgente: true });
        expect(temLink(coz.acoes), `${status}: ${t}`).toBe(false);
        expect(enviar(coz.acoes), `${status}: ${t}`).toBeUndefined();
      }
    }
  });

  it("opt-out reauditoria18: escopo com querer pedir continua com link", () => {
    for (const t of [
      "para de atormentar o motoboy, quero pedir",
      "não me ofereçam coca hoje, quero pedir pizza",
      "parem de oferecer coca, quero pedir",
      "não quero que me ofereçam coca hoje, quero pedir",
      "quero sair do mailing de compras, quero pedir",
      "não participo da lista de compras, quero pedir",
      "finalizem o pedido anterior, quero pedir outro",
      "evitem chamar o motoboy, quero pedir",
      "não tornem a mandar coca, quero pedir pizza",
      "cansei de escutar música, quero pedir",
      "não quero cadastro hoje, quero pedir",
      "não atendo o motoboy hoje, quero pedir",
      "acabou a ligação, quero pedir",
      "não quero ofertas hoje, quero pedir uma pizza",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(true);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
    }
  });

  it("opt-out reauditoria18: escopo/item/terceiro/hoje e menores não incluídos não são desistência", () => {
    for (const t of [
      "para de atormentar o motoboy", "não me atormenta",
      "não me ofereçam mais coca", "parem de oferecer coca",
      "para de oferecer pizza", "não quero que me ofereçam pizza",
      "quero figurar no mailing", "quero estar no mailing",
      "não participo da lista de compras", "não participo do pedido",
      "deixei de participar da lista de compras",
      "não quero fazer parte da lista de compras",
      "não participo do sorteio", "deixei de participar do sorteio",
      "acabou entre nós o pedido", "acabou entre o motoboy e eu",
      "acabou entre nós a promoção",
      "finalizem contato com o motoboy", "finalizem o pedido",
      "evitem chamar o motoboy", "evitem mandar coca", "evitem o motoboy",
      "não tornem a chamar o motoboy", "não tornem a pedir",
      "não volte a me mandar coca nunca",
      "cansei de escutar isso do motoboy", "cansei de escutar música",
      "cansei de escutar isso", "cansei de vocês", "chega de vocês",
      "mensagem proibida pro motoboy", "oferta proibida hoje",
      "não quero cadastro", "não atendo o motoboy",
      "não respondo o pedido", "não atendo hoje",
      "não atendo ninguém hoje", "não respondo hoje vocês",
      "não quero figurar na lista de compras", "sair de casa",
      "acabou a ligação", "para de lotar o copo", "tá demorando",
      "excluam a coca do pedido",
      // Menores NÃO incluídos (decisão registrada):
      "sai da minha vida", "some daqui", "desaparece daqui",
      "fecha minha conta", "tranca meu cadastro", "congela meu cadastro",
      "para de mandar figurinha", "para de mandar áudio",
      "para de mandar vídeo", "para de mandar foto",
      "arquiva meu cadastro", "para de me alugar",
      "quem autorizou meu número", "quem deu meu número pra vocês",
      "cala a boca", "para",
    ]) {
      expect(ehDesistencia(t), t).toBe(false);
    }
  });
});

describe("reauditoria 19: irritar/aborrecer/estressar/chatear, mostrar/vender/empurrar, manter lista, integrar/pertencer, acabou entre mim, romper/quebrar, falar comigo, escutar daí, perfil/ninguém daí", () => {
  const s0 = () => criarSessao("55999990000");
  const em = (statusPedido: "cozinha" | "saiu"): SessaoConversa =>
    ({ ...criarSessao("55999990000"), statusPedido, etapaEnviada: 3, ultimaAtividadeMs: T0 });
  const FUROS = [
    // 1 incômodo outros verbos
    "não me irritem mais", "parem de me irritar", "não me aborreçam mais",
    "chega de me aborrecer", "não quero ser irritado",
    "não me estressem mais", "parem de me estressar",
    "não me chateiem mais", "parem de me chatear",
    // 2 mostrar/vender/empurrar + genérico
    "não me mostrem mais oferta", "parem de me mostrar promoção",
    "não quero que me mostrem nada", "não me vendam mais nada",
    "parem de tentar me vender coisa", "não tentem me vender nada",
    "parem de me empurrar oferta",
    // 3 manter na lista/mailing negado
    "não me mantenham na lista de vocês", "não me mantém no mailing",
    // 4 integrar/pertencer/participação
    "não quero integrar isso", "não quero mais integrar a lista",
    "não pertenço mais a isso", "não quero pertencer a essa lista",
    "quero sair dessa participação",
    // 5 acabou/terminou outros sujeitos
    "acabou entre mim e vocês", "terminou entre mim e vocês",
    "acabou a relação entre nós", "acabou o vínculo entre nós",
    "acabou nossa relação comercial",
    // 6 romper/quebrar/encerrar de vez contato comigo
    "rompam o contato comigo", "quebra esse contato comigo",
    "rompe esse contato comigo de vez",
    "encerrem de vez esse contato comigo",
    // 7 evitar falar comigo
    "evitem falar comigo", "evita falar comigo",
    // 8 voltar/tornar a falar comigo
    "não voltem a falar comigo nunca", "não tornem a falar comigo",
    // 9 escutar isso/daí
    "chega de escutar isso de vocês", "cansei de ouvir isso daí",
    // 10 perfil/meu cadastro aí, ninguém daí, deixei/parei
    "não quero perfil aí", "não quero meu cadastro aí",
    "não atendo mais ninguém daí", "não respondo mais ninguém daí",
    "deixei de responder vocês", "parei de atender vocês",
    "não vou mais responder ninguém daí",
  ];
  const VARIANTES = [
    "não me irrita mais", "pare de me irritar", "chega de me irritar",
    "não quero ser aborrecido", "não quero ser chateado",
    "não me irrite mais", "deixem de me irritar",
    "não desejo ser irritada", "proíbo me irritar",
    "evitem me aborrecer", "não voltem a me chatear",
    "chega de me estressar", "não quero ser mais estressado",
    "não me vende mais nada", "parem de me vender",
    "não me mostra mais nada", "parem de me mostrar nada",
    "não quero que me vendam nada", "chega de me empurrar oferta",
    "evitem me vender coisa", "proíbo me mostrar oferta",
    "não voltem a me vender nada",
    "parem de tentar vender coisa pra mim",
    "não me empurrem mais nada", "não me mostre mais promoção",
    "pare de tentar me empurrar desconto",
    "não me mantenha nessa lista", "não me mantenham nesse mailing",
    "não quero que me mantenham na lista", "não me manter no mailing",
    "não me mantenham na lista", "jamais me mantenham nesse mailing",
    "não quero integrar a lista de vocês", "não quero pertencer a isso",
    "não quero mais pertencer a isso", "não integro essa lista",
    "quero sair dessa participação de vocês", "não desejo integrar isso",
    "acabou entre mim e a pizzaria", "terminou entre mim e vocês de vez",
    "terminou a relação entre nós", "acabou o vínculo entre a gente",
    "terminou nossa relação comercial com vocês",
    "encerrou entre mim e vocês", "acabou entre mim e vocês de vez",
    "quebrem esse contato comigo", "rompam de vez o contato comigo",
    "encerra de vez esse contato comigo",
    "finalizem de vez esse contato comigo",
    "evitem falar comigo de vez", "evita falar comigo de novo",
    "evitem conversar comigo", "proibido falar comigo",
    "não voltem a falar comigo", "não torne a falar comigo",
    "não volte a conversar comigo",
    "não tornem a conversar comigo nunca",
    "chega de ouvir isso daí", "farto de escutar isso daí",
    "para de escutar isso de vocês", "não quero escutar isso daí",
    "não quero meu perfil aí", "não atendo ninguém daí",
    "não respondo ninguém daí", "deixei de atender vocês",
    "parei de responder vocês", "não desejo perfil aí",
    "não quero mais perfil aí", "não vou atender ninguém daí",
    "deixei de responder ninguém daí", "parei de atender vocês daí",
  ];
  const TODOS = [...FUROS, ...VARIANTES];

  it("opt-out reauditoria19: despedida sem link em texto, rajada, cooldown, link junto e cozinha/saiu", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of TODOS) {
      expect(querPedirDeVerdade(t), t).toBe(false);
      expect(ehDesistencia(t), t).toBe(true);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(true);
      expect(enviar(rajada.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      expect(tickRajada(rajada.estado, T0 + 10 * MIN).responder, t).toBe(false);
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(temLink(cd.acoes), t).toBe(false);
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "desistencia_ja_encerrada" }]);
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes.some((a) => a.tipo === "avisar_atendente"), t).toBe(true);
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      for (const status of ["cozinha", "saiu"] as const) {
        const coz = decidirResposta(em(status), { tipo: "texto", texto: t }, T0, op());
        expect(coz.acoes, `${status}: ${t}`).toContainEqual(
          { tipo: "avisar_atendente", motivo: "cancelar_pedido_em_andamento", urgente: true });
        expect(temLink(coz.acoes), `${status}: ${t}`).toBe(false);
        expect(enviar(coz.acoes), `${status}: ${t}`).toBeUndefined();
      }
    }
  });

  it("opt-out reauditoria19: escopo com querer pedir continua com link", () => {
    for (const t of [
      "tira meu nome da lista de compras, quero pedir",
      "não quero oferta hoje, quero pedir",
      "para de irritar o motoboy, quero pedir",
      "não me mostrem mais coca, quero pedir pizza",
      "parem de tentar me vender coca, quero pedir",
      "não me mantenham na lista de compras, quero pedir",
      "não quero integrar a lista de compras, quero pedir",
      "acabou a ligação, quero pedir",
      "rompam o contato com o motoboy, quero pedir",
      "evitem falar com o motoboy, quero pedir",
      "cansei de escutar música, quero pedir",
      "não quero perfil hoje, quero pedir",
      "deixei de responder o motoboy, quero pedir",
      "sair de casa, quero pedir",
      "tá demorando, quero pedir",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(true);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
    }
  });

  it("opt-out reauditoria19: escopo/item/terceiro/hoje, vazamentos fechados e menores não incluídos não são desistência", () => {
    for (const t of [
      // Vazamentos de escopo fechados nesta correção:
      "tira meu nome da lista de compras", "não quero oferta hoje",
      "quero sair da lista de compras",
      "me coloca fora da lista de compras",
      "excluam meu nome da lista de compras",
      "tira meu nome da lista de pedidos",
      "não quero mais oferta hoje", "não quero mensagem hoje",
      "não quero ofertas hoje",
      "para de irritar o motoboy", "não me irrita",
      "chega de estresse", "não estresse mais",
      "para de chatear o motoboy", "não me chateia",
      "não me mostrem mais coca", "parem de vender pizza",
      "parem de me vender coisa hoje",
      "parem de tentar me vender coca",
      "não tentem me vender coca hoje",
      "me mantenham na lista de vocês",
      "não me mantenham na lista de compras",
      "não me mantenham na lista de pedidos",
      "não quero integrar a lista de compras",
      "não pertenço à lista de compras",
      "não quero integrar o pedido",
      "quero sair da participação do pedido",
      "acabou entre mim e o motoboy",
      "acabou a relação entre nós o pedido",
      "acabou a ligação entre nós",
      "acabou a relação comercial com o motoboy",
      "rompam o contato com o motoboy",
      "quebra esse contato com o motoboy",
      "quebra o contato do pedido", "encerrem de vez o pedido",
      "evitem falar com o motoboy", "evitem falar comigo hoje",
      "não voltem a falar com o motoboy",
      "não voltem a falar comigo hoje",
      "chega de escutar música", "chega de escutar isso do motoboy",
      "cansei de ouvir o motoboy", "cansei de ouvir música daí",
      "cansei de vocês", "chega de vocês",
      "não quero perfil", "não quero perfil hoje",
      "não quero meu perfil hoje", "não quero cadastro do pedido",
      "não atendo ninguém hoje", "deixei de responder o motoboy",
      "parei de atender hoje", "deixei de responder",
      "parei de atender o pedido",
      "sair de casa", "acabou a ligação", "para de lotar o copo",
      "tá demorando",
      // Menores NÃO incluídos (decisão registrada), incl. raros:
      "sai da minha vida", "some daqui", "desaparece daqui",
      "fecha minha conta", "tranca meu cadastro", "congela meu cadastro",
      "para de mandar figurinha", "para de mandar áudio",
      "para de mandar vídeo", "para de mandar foto",
      "arquiva meu cadastro", "para de me alugar",
      "quem autorizou meu número", "quem deu meu número pra vocês",
      "cala a boca", "para",
      "não me apoquentem mais", "não me apresentem mais nada",
      "parem de me propor coisa",
    ]) {
      expect(ehDesistencia(t), t).toBe(false);
    }
  });
});

describe("reauditoria 20: enervar/tirar do sério, ofertar, segurar/prender/deixar lista, parceria/de vez no meio, alvo aí, qualificador hoje/ontem/motoboy/pedido anterior em todos os verbos", () => {
  const s0 = () => criarSessao("55999990000");
  const em = (statusPedido: "cozinha" | "saiu"): SessaoConversa =>
    ({ ...criarSessao("55999990000"), statusPedido, etapaEnviada: 3, ultimaAtividadeMs: T0 });
  const FUROS = [
    // 1 enervar / tirar do sério
    "não me enervem mais", "parem de me enervar", "não quero ser enervado",
    "chega de me enervar", "não me tirem do sério", "parem de me tirar do sério",
    // 2 ofertar + genérico
    "não me ofertem mais nada", "parem de me ofertar promoção",
    // 3 segurar/prender/deixar na lista
    "não me segurem nessa lista", "não me prendam nessa lista",
    "não me deixem nessa lista",
    // 4 acabou parceria / de vez no meio
    "acabou a parceria entre nós", "terminou a parceria com vocês",
    "acabou de vez entre mim e vocês",
    // 5 alvo aí
    "não quero minha ficha aí", "não quero meu registro aí",
    "não quero meu nome aí", "não quero meu número aí",
    "não quero minha conta aí de novo",
  ];
  const VARIANTES = [
    // confirmação de classe da reauditoria 20
    "não me enerva mais", "pare de me enervar", "não quero ser enervada",
    "evitem me enervar", "não me tire do sério", "chega de me tirar do sério",
    "não me oferta mais nada", "parem de me ofertar nada",
    "chega de me ofertar promoção", "não quero que me ofertem nada",
    "não me deixem na lista", "não me segurem no mailing",
    "não me prendam no mailing", "não me segura nessa lista",
    "não me deixem nessa lista de vocês",
    "acabou a parceria com vocês", "terminou a parceria entre nós",
    "encerrou a parceria com vocês", "encerrou a parceria entre nós",
    "terminou de vez entre mim e vocês", "encerrou de vez entre mim e vocês",
    "não quero minha assinatura aí",
    // vizinhas de construção
    "não me enerve mais", "deixem de me enervar", "não desejo ser enervado",
    "proíbo me enervar", "não voltem a me enervar", "não me enervam mais",
    "basta de me enervar", "prefiro não ser enervado",
    "para de me tirar do sério", "chega de tirar do sério",
    "evitem me tirar do sério", "não quero que me tirem do sério",
    "não me tira do sério", "não quero ser tirado do sério",
    "não desejo ser tirada do sério", "parem de tirar do sério",
    "basta de me tirar do sério", "proibido me tirar do sério",
    "não voltem a me tirar do sério",
    "chega de ofertar", "não me ofertem mais", "parem de me ofertar",
    "evitem me ofertar coisa", "proíbo me ofertar oferta",
    "não voltem a me ofertar nada", "parem de tentar me ofertar desconto",
    "não me ofertam mais nada", "deixem de me ofertar", "para de ofertar",
    "parem de ofertar", "evitem ofertar", "proibido ofertar",
    "não voltem a ofertar", "chega de oferecer",
    "não me deixem no mailing", "não me prende nessa lista",
    "não me deixe nessa lista", "não quero que me segurem nessa lista",
    "não me segurem na lista de vocês", "jamais me deixem nessa lista",
    "não me deixem nesse mailing", "não me segure nessa lista",
    "acabou de vez entre nós", "terminou de vez entre nós",
    "acabou a parceria com a pizzaria", "parceria acabou",
    "parceria encerrada com vocês", "não tenho parceria com vocês",
    "sem parceria nenhuma com vocês", "não quero parceria com vocês",
    "rompam a parceria comigo", "acabou de vez a parceria entre nós",
    "acabou de vez com vocês", "terminou de vez com vocês",
    "acabou com vocês", "acabou de vez tudo entre nós",
    "terminou de vez entre a gente", "encerrou de vez entre nós",
    "não quero minha conta aí", "não desejo meu nome aí",
    "não quero mais minha ficha aí", "não quero meu registro aí de novo",
    "não quero ficha aí", "não quero registro aí",
    "não desejo minha assinatura aí", "não quero mais meu nome aí",
    "não quero meu nome com vocês", "não quero minha ficha com vocês",
    "não quero telefone aí", "não quero meu contato aí",
    // objeto sem qualificador continua opt-out
    "dispenso oferta", "não me mandem oferta", "chega de oferta",
    "não quero oferta de vocês", "dispenso mensagem", "sem oferta",
    "recuso oferta", "não quero receber oferta", "não aceito oferta",
    "evitem mandar oferta", "proibido mandar oferta",
    "não tenho interesse em oferta", "não quero saber de oferta",
    "cansado de oferta",
  ];
  const TODOS = [...FUROS, ...VARIANTES];

  it("opt-out reauditoria20: despedida sem link em texto, rajada, cooldown, link junto e cozinha/saiu", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of TODOS) {
      expect(querPedirDeVerdade(t), t).toBe(false);
      expect(ehDesistencia(t), t).toBe(true);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(true);
      expect(enviar(rajada.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      expect(tickRajada(rajada.estado, T0 + 10 * MIN).responder, t).toBe(false);
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(temLink(cd.acoes), t).toBe(false);
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "desistencia_ja_encerrada" }]);
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes.some((a) => a.tipo === "avisar_atendente"), t).toBe(true);
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      for (const status of ["cozinha", "saiu"] as const) {
        const coz = decidirResposta(em(status), { tipo: "texto", texto: t }, T0, op());
        expect(coz.acoes, `${status}: ${t}`).toContainEqual(
          { tipo: "avisar_atendente", motivo: "cancelar_pedido_em_andamento", urgente: true });
        expect(temLink(coz.acoes), `${status}: ${t}`).toBe(false);
        expect(enviar(coz.acoes), `${status}: ${t}`).toBeUndefined();
      }
    }
  });

  it("opt-out reauditoria20: escopo com querer pedir continua com link", () => {
    for (const t of [
      "dispenso oferta hoje, quero pedir",
      "não me mandem oferta hoje, quero pedir",
      "chega de oferta hoje, quero pedir",
      "não quero oferta do motoboy, quero pedir",
      "não quero mensagem do pedido anterior, quero pedir",
      "dispenso oferta de vocês hoje, quero pedir",
      "não me enervem mais, quero pedir",
      "parem de me ofertar promoção, quero pedir",
      "chega de ofertar, quero pedir",
      "não me segurem nessa lista, quero pedir",
      "não me segurem nessa lista de compras, quero pedir",
      "acabou a parceria entre nós, quero pedir",
      "acabou com vocês, quero pedir",
      "não quero minha ficha aí, quero pedir",
      "não quero meu nome aí, quero pedir",
      "sair de casa, quero pedir",
      "tá demorando, quero pedir",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(true);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
    }
  });

  it("opt-out reauditoria20: qualificador hoje/ontem/motoboy/pedido anterior, escopo/item/terceiro e menores não incluídos não são desistência", () => {
    for (const t of [
      // Vazamento fechado: qualificador em todos os verbos.
      "dispenso oferta hoje", "não me mandem oferta hoje",
      "chega de oferta hoje", "não quero oferta do motoboy",
      "não quero mensagem do pedido anterior",
      "recuso oferta hoje", "não quero receber oferta hoje",
      "sem oferta hoje", "dispenso promoção hoje",
      "chega de promoção hoje", "não me mandem promoção hoje",
      "não quero desconto do motoboy", "não quero mensagem de ontem",
      "não quero oferta de ontem", "dispenso mensagem do pedido anterior",
      "para de mandar oferta hoje", "parem de mandar promoção hoje",
      "não me manda oferta hoje", "recuso receber oferta hoje",
      "dispenso receber oferta hoje", "sem promoção hoje",
      "sem mensagem de ontem", "chega de mensagem de ontem",
      "não quero promoção do motoboy", "não quero mensagem do motoboy",
      "dispenso oferta do motoboy", "recuso mensagem de ontem",
      "não quero receber mensagem do pedido anterior",
      "não me mandem mensagem do pedido anterior",
      "chega de desconto do motoboy", "sem desconto do motoboy",
      "não aceito oferta hoje", "não autorizo oferta hoje",
      "evitem mandar oferta hoje", "proibido mandar oferta hoje",
      "não voltem a mandar oferta hoje", "não quero saber de oferta hoje",
      "não tenho interesse em oferta hoje", "cansado de oferta hoje",
      "não aguento mais oferta hoje", "para de oferecer oferta hoje",
      "não me ofereçam oferta hoje", "não me ofertem oferta hoje",
      "interrompam as mensagens de ontem", "cessem a oferta de hoje",
      "não quero mensagem hoje", "dispenso mensagem hoje",
      "dispenso oferta de vocês hoje", "sem mensagem pra mim hoje",
      "chega de oferta pra mim hoje", "não quero receber oferta pra mim hoje",
      "para de mandar mensagem pra mim hoje", "não me mandem mais oferta hoje",
      "dispenso promoção do motoboy", "recuso desconto de ontem",
      "sem mensagem do pedido anterior",
      "chega de mensagem do pedido anterior",
      "não quero saber de mensagem de ontem",
      "não tenho interesse em desconto do motoboy",
      "interesse zero em oferta hoje", "não me interessa oferta hoje",
      "prefiro não receber oferta hoje", "opto por não receber oferta hoje",
      "cancela o recebimento de oferta hoje",
      "não faço questão de oferta hoje", "rejeito oferta hoje",
      "não concordo com oferta hoje", "discordo da oferta de hoje",
      "não pedi oferta hoje", "não solicitei mensagem de ontem",
      "finalizem as mensagens de ontem", "ponham fim às mensagens de ontem",
      "acabou a conversa de ontem", "contato proibido hoje",
      "mensagem proibida de ontem", "não quero oferta pra hoje",
      "dispenso oferta de hoje", "sem oferta de ontem",
      "não quero mensagem dele", "dispenso mensagem dela",
      "para de mandar aviso hoje", "chega de cupom hoje", "sem cupom hoje",
      "dispenso cupom do motoboy", "não quero novidade hoje",
      "recuso novidade de ontem", "não quero ser enervado hoje",
      // Escopo das famílias novas.
      "para de enervar o motoboy", "não me enerva",
      "não me tirem do sério hoje", "para de tirar o motoboy do sério",
      "chega de tirar a coca do sério", "quero tirar do sério",
      "ele me tira do sério",
      "parem de me ofertar coca", "não me ofertem mais coca",
      "parem de ofertar pizza", "chega de me ofertar promoção hoje",
      "chega de ofertar hoje", "evitem ofertar coca",
      "não me segurem nessa lista de compras",
      "não me prendam na lista de compras",
      "não me deixem na lista de compras",
      "não me deixem nessa lista de pedidos", "me segurem nessa lista",
      "não me segurem no pedido", "não me deixem nessa lista hoje",
      "acabou a parceria com o motoboy",
      "acabou de vez entre mim e o motoboy",
      "acabou a parceria do pedido", "terminou de vez o pedido",
      "acabou de vez a ligação", "acabou com a coca",
      "não quero parceria com o motoboy", "parceria com vocês",
      "não quero minha ficha hoje", "não quero meu nome hoje",
      "não quero minha ficha", "não quero meu número",
      "não quero minha assinatura hoje", "não quero meu número hoje",
      "não quero assinatura", "não quero registro",
      "não quero meu registro do pedido", "não quero meu nome de novo",
      "sair de casa", "acabou a ligação", "para de lotar o copo",
      "tá demorando",
      // Menores NÃO incluídos (decisão registrada), incl. raros:
      "sai da minha vida", "some daqui", "desaparece daqui",
      "fecha minha conta", "fecha conta", "tranca meu cadastro",
      "congela meu cadastro", "para de mandar figurinha",
      "para de mandar áudio", "para de mandar vídeo",
      "para de mandar foto", "arquiva meu cadastro",
      "para de me alugar", "quem autorizou meu número",
      "quem deu meu número pra vocês", "cala a boca",
      "chega de vocês", "cansei de vocês", "para",
      "não me apoquentem mais", "não me apresentem mais nada",
      "parem de me propor coisa",
    ]) {
      expect(ehDesistencia(t), t).toBe(false);
    }
  });
});

describe("reauditoria 21: tirar/perder paciência, deixar/ficar nervoso, ser+particípio, lista/cadastro/nome, parceria invertida/fim, histórico/endereço aí, ofertar qualquer/tentar vender, qualificador amanhã/essa semana/esse mês/item", () => {
  const s0 = () => criarSessao("55999990000");
  const em = (statusPedido: "cozinha" | "saiu"): SessaoConversa =>
    ({ ...criarSessao("55999990000"), statusPedido, etapaEnviada: 3, ultimaAtividadeMs: T0 });
  const FUROS = [
    // 1 tirar/perder a paciência, deixar nervoso, ser+particípio
    "não me tirem a paciência", "parem de me tirar a paciência",
    "não me façam perder a paciência", "chega de tirar minha paciência",
    "não me deixem nervoso", "parem de me deixar nervoso",
    "cansado de ser enervado", "não aguento mais ser tirado do sério",
    "farto de ser enervado", "cansada de ser tirada do sério",
    // 2 lista/cadastro
    "não me deixem preso nessa lista", "não me prendam no cadastro de vocês",
    "não me segurem no cadastro", "não me deixem cadastrado",
    "não quero ficar cadastrado aí", "não me mantenham cadastrado",
    "não quero meu nome nessa lista", "meu nome fora dessa lista",
    "deixem de me manter nessa lista",
    // 3 parceria invertida/fim
    "parceria com vocês acabou", "rompeu a parceria entre nós",
    "fim da parceria com vocês", "quebrou a parceria com vocês",
    "parceria entre nós acabou", "é o fim da parceria",
    // 4 alvo aí
    "não quero meu histórico aí", "não quero meu endereço aí",
    "não deixem meu número aí",
    // 5 ofertar qualquer/tentar vender
    "evitem me ofertar qualquer coisa", "parem de tentar vender pra mim",
  ];
  const VARIANTES = [
    // confirmação de classe da reauditoria 21
    "não tirem minha paciência", "para de tirar minha paciência",
    "chega de me fazer perder a paciência", "não quero perder a paciência",
    "cansado de perder a paciência com vocês", "não me deixe nervosa",
    "chega de me deixar nervoso", "não quero ficar nervoso com vocês",
    "não suporto ser enervado", "não aguento ser enervado",
    "não quero ficar no cadastro de vocês", "não me deixem no cadastro",
    "não quero meu nome na lista de vocês", "não me segurem cadastrado",
    "não me prendam cadastrado", "deixem de me segurar nessa lista",
    "fim da parceria entre nós", "parceria com vocês terminou",
    "não quero meu histórico com vocês", "não quero meu endereço com vocês",
    "não desejo meu histórico aí", "não quero mais meu endereço aí",
    "evitem me ofertar qualquer promoção", "não me ofertem qualquer coisa",
    // vizinhas de construção
    "não tire minha paciência", "deixem de tirar minha paciência",
    "evitem tirar minha paciência", "não quero que tirem minha paciência",
    "para de me fazer perder a paciência", "não desejo perder a paciência",
    "farta de perder a paciência com vocês", "basta de me tirar a paciência",
    "não me deixem nervosa", "evitem me deixar nervoso",
    "não quero ficar nervosa", "chega de me deixar irritado",
    "não me façam ficar nervoso", "cansado de ficar nervoso com vocês",
    "farto de ser irritado", "não suporto mais ser enervada",
    "cansada de ser irritada", "não aguento mais ser enervado",
    "chega de ser enervado", "prefiro não ser tirado do sério",
    "não me tire a paciência", "parem de tirar minha paciência",
    "chega de me tirar a paciência", "não façam eu perder a paciência",
    "evitem me fazer perder a paciência", "proíbo tirar minha paciência",
    "não voltem a tirar minha paciência", "cansada de perder a paciência",
    "não aguento perder a paciência",
    "chega de perder a paciência com vocês",
    "não deixem eu nervoso", "parem de deixar eu nervoso",
    "não quero que me deixem nervoso", "cansado de ser contatado",
    "farto de ser chamado", "não suporto ser chamado",
    "cansei de ser enervado", "chega de ser irritado",
    "não me deixem presa nessa lista", "não me prendam no cadastro",
    "não quero ficar cadastrada aí", "não me mantenham cadastrada",
    "meu nome fora da lista", "quero meu nome fora dessa lista",
    "deixem meu nome fora dessa lista", "não deixem meu nome nessa lista",
    "chega de me manter nessa lista", "parem de me segurar no cadastro",
    "não quero estar cadastrado aí", "não quero ficar preso nessa lista",
    "evitem me manter nessa lista",
    "não me segurem preso nessa lista",
    "não me mantenham preso nessa lista",
    "deixem de me prender nessa lista", "para de me manter no cadastro",
    "não me deixem inscrito aí", "não quero ficar inscrito aí",
    "não quero permanecer cadastrado aí", "meu número fora dessa lista",
    "nome fora da lista", "não quero meu número nessa lista",
    "deixem de me deixar nessa lista",
    "parceria entre nós terminou", "quebrou a parceria entre nós",
    "rompeu a parceria com vocês", "fim da parceria",
    "quero o fim da parceria com vocês", "parceria com a pizzaria acabou",
    "nossa parceria com vocês acabou", "parceria chegou ao fim",
    "parceria com vocês encerrou", "relação com vocês acabou",
    "vínculo entre nós acabou", "fim da relação com vocês",
    "fim do vínculo entre nós", "é o fim do contato com vocês",
    "quebrou nossa parceria", "parceria da pizzaria acabou",
    "não deixem meu número com vocês", "não deixem meu histórico aí",
    "não quero histórico aí", "não quero endereço aí de novo",
    "não deixem meu endereço aí", "não segurem meu número aí",
    "não quero meu histórico aí de novo",
    "não desejo meu endereço com vocês",
    "parem de ofertar qualquer coisa", "não me ofereçam qualquer coisa",
    "parem de vender pra mim", "evitem tentar vender pra mim",
    "não vendam pra mim", "chega de tentar vender pra mim",
    "parem de tentar vender qualquer coisa pra mim",
    "evitem ofertar qualquer coisa", "proíbo ofertar qualquer coisa",
    "não voltem a ofertar qualquer coisa",
    "parem de tentar me vender pra mim", "evitem tentar me vender",
    "não tentem vender pra mim", "chega de vender pra mim",
    // objeto sem qualificador continua opt-out
    "dispenso oferta", "não quero oferta de vocês", "sem promoção",
    "não me mandem promoção", "chega de mensagem",
  ];
  const TODOS = [...FUROS, ...VARIANTES];

  it("opt-out reauditoria21: despedida sem link em texto, rajada, cooldown, link junto e cozinha/saiu", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of TODOS) {
      expect(querPedirDeVerdade(t), t).toBe(false);
      expect(ehDesistencia(t), t).toBe(true);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(true);
      expect(enviar(rajada.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      expect(tickRajada(rajada.estado, T0 + 10 * MIN).responder, t).toBe(false);
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(temLink(cd.acoes), t).toBe(false);
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "desistencia_ja_encerrada" }]);
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes.some((a) => a.tipo === "avisar_atendente"), t).toBe(true);
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      for (const status of ["cozinha", "saiu"] as const) {
        const coz = decidirResposta(em(status), { tipo: "texto", texto: t }, T0, op());
        expect(coz.acoes, `${status}: ${t}`).toContainEqual(
          { tipo: "avisar_atendente", motivo: "cancelar_pedido_em_andamento", urgente: true });
        expect(temLink(coz.acoes), `${status}: ${t}`).toBe(false);
        expect(enviar(coz.acoes), `${status}: ${t}`).toBeUndefined();
      }
    }
  });

  it("opt-out reauditoria21: escopo com querer pedir continua com link", () => {
    for (const t of [
      "não quero oferta amanhã, quero pedir",
      "dispenso oferta essa semana, quero pedir",
      "chega de oferta esse mês, quero pedir",
      "não quero oferta da coca, quero pedir",
      "sem promoção da coca, quero pedir",
      "não me tirem a paciência, quero pedir",
      "não me deixem nervoso, quero pedir",
      "cansado de ser enervado, quero pedir",
      "não me deixem preso nessa lista, quero pedir",
      "não quero meu nome nessa lista de compras, quero pedir",
      "parceria com vocês acabou, quero pedir",
      "fim da parceria com vocês, quero pedir",
      "não quero meu histórico aí, quero pedir",
      "evitem me ofertar qualquer coisa, quero pedir",
      "parem de tentar vender pra mim, quero pedir",
      "sair de casa, quero pedir",
      "tá demorando, quero pedir",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(true);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
    }
  });

  it("opt-out reauditoria21: qualificador amanhã/essa semana/esse mês/semana que vem/item, escopo/terceiro/hoje e menores não incluídos não são desistência", () => {
    for (const t of [
      // Vazamento fechado: temporal/item em todos os verbos.
      "não quero oferta amanhã", "dispenso oferta amanhã",
      "não me mandem oferta amanhã", "não quero oferta essa semana",
      "dispenso mensagem essa semana", "não me mandem oferta essa semana",
      "chega de oferta esse mês", "não quero oferta da coca",
      "dispenso oferta da pizza", "não me mandem promoção da coca",
      "recuso oferta amanhã", "sem oferta essa semana",
      "chega de mensagem amanhã", "não quero receber oferta essa semana",
      "dispenso desconto essa semana", "não quero promoção da coca",
      "recuso oferta da pizza", "sem promoção da coca",
      "chega de oferta da coca", "não quero mensagem essa semana",
      "não quero oferta semana que vem", "dispenso mensagem semana que vem",
      "não quero oferta esse mês", "dispenso promoção esse mês",
      "sem mensagem amanhã", "não aceito oferta amanhã",
      "não autorizo oferta essa semana", "evitem mandar oferta amanhã",
      "proibido mandar oferta essa semana",
      "não voltem a mandar oferta amanhã",
      "não quero saber de oferta essa semana",
      "não tenho interesse em oferta amanhã",
      "cansado de oferta essa semana",
      "para de oferecer oferta amanhã", "não me ofertem oferta essa semana",
      "interrompam as mensagens essa semana", "cessem a oferta de amanhã",
      "prefiro não receber oferta amanhã",
      "opto por não receber oferta essa semana",
      "cancela o recebimento de oferta amanhã", "rejeito oferta da coca",
      "não pedi oferta amanhã", "finalizem as mensagens essa semana",
      "não quero oferta da próxima semana",
      "dispenso oferta do mês que vem",
      "não quero promoção do combo", "sem desconto da pizza",
      "não quero ser enervado amanhã", "não autorizo envio amanhã",
      "oferta não autorizada amanhã",
      "não quero oferta no fim de semana", "dispenso mensagem da semana",
      "não quero promoção da próxima semana", "sem oferta mês que vem",
      "chega de desconto do combo", "não me mandem oferta da pizza",
      "não quero mensagem de amanhã", "dispenso oferta pra amanhã",
      // Escopo das famílias novas.
      "para de tirar a paciência do motoboy",
      "não me tirem a paciência hoje", "ele me tira a paciência",
      "não me deixem nervoso hoje", "para de deixar o motoboy nervoso",
      "cansado de ser enervado hoje",
      "não quero perder a paciência com a demora",
      "tirar a paciência do motoboy",
      "não me deixem nervoso com a demora",
      "cansado de ser enervado essa semana",
      "não aguento ser enervado amanhã",
      "não me deixem preso nessa lista de compras",
      "não quero meu nome nessa lista de compras",
      "meu nome fora dessa lista de compras",
      "não me prendam no cadastro do pedido",
      "não quero ficar cadastrado hoje", "me deixem nessa lista",
      "não me deixem nessa lista de pedidos",
      "não quero meu nome na lista de pedidos",
      "meu nome fora da lista de pedidos",
      "não me deixem preso", "não quero ficar preso",
      "não quero ser preso",
      "fim da parceria com o motoboy", "parceria com o motoboy acabou",
      "rompeu a parceria do pedido", "fim do pedido",
      "quebrou a parceria com o entregador",
      "parceria com vocês", "fim da parceria com o pedido",
      "parceria do pedido acabou", "fim da ligação", "ligação acabou",
      "não quero meu histórico do pedido anterior",
      "não quero meu endereço hoje", "não deixem meu número hoje",
      "não quero meu histórico", "não deixem meu pedido aí",
      "não deixem meu número com o motoboy",
      "evitem me ofertar qualquer coca",
      "parem de tentar vender coca pra mim",
      "parem de tentar vender pra mim hoje", "parem de vender pizza",
      "evitem me ofertar qualquer pizza",
      "parem de tentar vender pra mim essa semana",
      "sair de casa", "tá demorando", "acabou a ligação",
      // Menores NÃO incluídos (decisão registrada), incl. raros:
      "sai da minha vida", "some daqui", "desaparece daqui",
      "fecha minha conta", "fecha conta", "tranca meu cadastro",
      "congela meu cadastro", "para de mandar figurinha",
      "para de mandar áudio", "para de mandar vídeo",
      "para de mandar foto", "arquiva meu cadastro",
      "para de me alugar", "quem autorizou meu número",
      "quem deu meu número pra vocês", "cala a boca",
      "chega de vocês", "cansei de vocês", "para",
      "não me apoquentem mais", "não me apresentem mais nada",
      "parem de me propor coisa", "não me exasperem mais",
      "parem de me exasperar", "não quero ser exasperado",
      "não tolero ser enervado",
    ]) {
      expect(ehDesistencia(t), t).toBe(false);
    }
  });
});

describe("reauditoria 22: verbo de recusa + alvo pessoal + aí/aqui/com vocês", () => {
  const s0 = () => criarSessao("55999990000");
  const em = (statusPedido: "cozinha" | "saiu"): SessaoConversa =>
    ({ ...criarSessao("55999990000"), statusPedido, etapaEnviada: 3, ultimaAtividadeMs: T0 });
  const FUROS = [
    // exatas da reauditoria 22
    "não aceito meu histórico aí", "não aceito meu endereço aí",
    "não aceito meu nome aí", "não aceito meu cadastro aí",
    "não aceito meu perfil aí", "não autorizo meu histórico aí",
    "não permito meu nome aí", "dispenso meu histórico aí",
    "recuso meu histórico aí", "rejeito meu endereço aí",
    "não aceito meu histórico com vocês", "dispenso meu nome com vocês",
    "não aceito meu nome com vocês", "recuso meu endereço com vocês",
  ];
  const VARIANTES = [
    // verbos negados vizinhos do mesmo slot, alvo/sinal trocados
    "não concordo meu histórico aí", "não aprovo meu nome com vocês",
    "não consinto meu endereço aí", "não aceitei meu cadastro aí",
    "não autorizei meu perfil com vocês", "não permiti meu histórico aqui",
    "não concordei meu nome aí", "não aprovei meu endereço com vocês",
    "não consenti meu cadastro aí", "não aceitamos meu histórico aí",
    "não autorizamos meu nome com vocês", "não permitimos meu endereço aí",
    "não concordamos meu perfil aí", "não aprovamos meu cadastro com vocês",
    "não consentimos meu histórico aqui", "nunca aceito meu nome aí",
    "jamais autorizo meu histórico com vocês",
    "discordo meu histórico aí", "discordando meu nome com vocês",
    "não faço questão do meu histórico aí",
    "não faço questão do meu nome com vocês",
    // dispenso/recuso/rejeito e formas vizinhas
    "dispenso meu endereço com vocês", "dispenso meu cadastro aqui",
    "dispensando meu perfil aí", "dispensamos meu histórico com vocês",
    "dispensei meu nome aí", "quero dispensar meu endereço aí",
    "recuso meu nome aqui", "recusar meu cadastro aí",
    "recusando meu perfil com vocês", "recusei meu histórico aí",
    "recusamos meu endereço com vocês", "rejeito meu nome aí",
    "rejeita meu cadastro com vocês", "rejeitar meu perfil aí",
    "rejeitando meu histórico aqui", "rejeitei meu endereço aí",
    "rejeitamos meu nome com vocês",
    // resto dos alvos pessoais do slot
    "não aceito meu número aí", "dispenso meu número com vocês",
    "recuso minha ficha aí", "rejeito meu registro com vocês",
    "não autorizo minha assinatura aí", "dispenso minha conta com vocês",
    "não permito meu telefone aí", "recuso meu celular com vocês",
    "dispenso meu zap aí", "não aceito meu contato com vocês",
    "recuso meu e-mail aí", "dispenso meus dados com vocês",
    "não aceito minha inscrição aí", "dispenso meu whatsapp com vocês",
    "não aceito meus dados aí", "dispenso minhas fichas aí",
    "recuso meus registros com vocês", "rejeito meus históricos aí",
    "não autorizo meus endereços com vocês",
    // sinal aqui/mais/nenhum/lista/cadastro, sem posse, de novo
    "não aceito meu histórico aqui", "dispenso meu nome aqui",
    "não aceito mais meu histórico", "dispenso mais meu nome aí",
    "não aceito nenhum histórico aí", "recuso histórico nenhum aí",
    "não aceito meu nome nessa lista", "dispenso meu nome na lista",
    "recuso meu nome no cadastro", "não aceito histórico aí",
    "dispenso nome com vocês", "não aceito meu histórico aí de novo",
    "não aceito qualquer histórico aí", "dispenso receber meu nome aí",
    "não aceito meu nome de vocês", "rejeito meu perfil aqui de novo",
  ];
  const TODOS = [...FUROS, ...VARIANTES];

  it("opt-out reauditoria22: despedida sem link em texto, rajada, cooldown, link junto e cozinha/saiu", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of TODOS) {
      expect(querPedirDeVerdade(t), t).toBe(false);
      expect(ehDesistencia(t), t).toBe(true);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(true);
      expect(enviar(rajada.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      expect(tickRajada(rajada.estado, T0 + 10 * MIN).responder, t).toBe(false);
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(temLink(cd.acoes), t).toBe(false);
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "desistencia_ja_encerrada" }]);
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes.some((a) => a.tipo === "avisar_atendente"), t).toBe(true);
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      for (const status of ["cozinha", "saiu"] as const) {
        const coz = decidirResposta(em(status), { tipo: "texto", texto: t }, T0, op());
        expect(coz.acoes, `${status}: ${t}`).toContainEqual(
          { tipo: "avisar_atendente", motivo: "cancelar_pedido_em_andamento", urgente: true });
        expect(temLink(coz.acoes), `${status}: ${t}`).toBe(false);
        expect(enviar(coz.acoes), `${status}: ${t}`).toBeUndefined();
      }
    }
  });

  it("opt-out reauditoria22: querer pedir junto vence com link", () => {
    for (const t of [
      "não aceito meu histórico aí, quero pedir",
      "dispenso meu nome com vocês, quero pedir",
      "recuso meu endereço aí, quero pedir",
      "rejeito meu perfil aqui, quero pedir",
      "não autorizo meu cadastro aí, quero pedir",
      "não aceito meu histórico aí hoje, quero pedir",
      "não quero meu login aí, quero pedir",
      // famílias preservadas da correção 22
      "não me tirem a paciência, quero pedir",
      "não quero meu nome nessa lista, quero pedir",
      "parceria com vocês acabou, quero pedir",
      "evitem me ofertar qualquer coisa, quero pedir",
      "não quero oferta amanhã, quero pedir",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(true);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
    }
  });

  it("opt-out reauditoria22: hoje/ontem/item/motoboy/pedido anterior, sem sinal e menores não são desistência", () => {
    for (const t of [
      // qualificador temporal/item/terceiro/pedido quebra o slot
      "não aceito meu histórico aí hoje", "não aceito meu histórico aí ontem",
      "dispenso meu nome com vocês hoje", "recuso meu endereço aí amanhã",
      "rejeito meu perfil aí essa semana",
      "não autorizo meu cadastro com vocês esse mês",
      "não aceito meu nome aí semana que vem",
      "dispenso meu histórico aí da coca",
      "não aceito meu cadastro aí da pizza",
      "recuso meu nome aí do combo",
      "não aceito meu histórico com o motoboy",
      "dispenso meu endereço aí pro motoboy",
      "recuso meu nome aí com o entregador",
      "não aceito o nome do motoboy aí",
      "não aceito meu histórico do pedido anterior aí",
      "não aceito meu histórico aí do pedido anterior",
      "dispenso meu endereço do pedido anterior com vocês",
      "não aceito meu nome na lista de compras aí",
      "dispenso meu nome aí na lista de compras",
      "recuso meu nome na lista de pedidos",
      "não aceito meu nome aí com demora",
      // alvo direto do consentimento com qualificador também quebra
      "não aceito meu número aí hoje", "não aceito meus dados aí hoje",
      "não autorizo meu e-mail com vocês ontem",
      "não aceito meu número aí da coca",
      "não aceito meu número do pedido anterior",
      "discordo meu número aí hoje",
      // sem sinal aí/aqui/com vocês segue fora
      "não aceito meu histórico", "dispenso meu histórico",
      "recuso meu nome", "rejeito meu endereço",
      "não autorizo meu cadastro", "dispenso minha conta",
      "não aceito meu perfil", "não aceito minha ficha",
      // contrário/positivo não entra
      "aceito meu histórico aí", "autorizo meu nome aí",
      "quero meu histórico aí", "não dispenso meu nome aí",
      "não recuso meu nome aí", "não discordo meu nome aí",
      // menores SEM decisão continuam fora, incl. login
      "não quero meu login aí", "não quero meu login com vocês",
      "não aceito meu login aí", "dispenso meu login aí",
      "sai da minha vida", "some daqui", "desaparece daqui",
      "fecha minha conta", "fecha conta", "tranca meu cadastro",
      "congela meu cadastro", "para de mandar figurinha",
      "para de mandar áudio", "para de mandar vídeo",
      "para de mandar foto", "arquiva meu cadastro",
      "para de me alugar", "quem autorizou meu número",
      "quem deu meu número pra vocês", "cala a boca",
      "chega de vocês", "cansei de vocês", "para",
      "não me apoquentem mais", "não me apresentem mais nada",
      "parem de me propor coisa", "não me exasperem mais",
      "não tolero ser enervado",
    ]) {
      expect(ehDesistencia(t), t).toBe(false);
    }
  });
});

describe("reauditoria 23: cadeia negada, enfático, ter/que fique, topicalizado, cpf/rg/dado/guardado", () => {
  const s0 = () => criarSessao("55999990000");
  const em = (statusPedido: "cozinha" | "saiu"): SessaoConversa =>
    ({ ...criarSessao("55999990000"), statusPedido, etapaEnviada: 3, ultimaAtividadeMs: T0 });
  // exatas da reauditoria 23 (sonda principal + confirmação de
  // classe) + menores vizinhos incluídos (documento, esgotem)
  const FUROS = [
    "jamais vou aceitar meu cadastro aí", "nunca vou autorizar meu histórico com vocês",
    "não quero aceitar meu histórico aí", "não pretendo aceitar meu nome aí",
    "dispenso totalmente meu cadastro com vocês", "recuso completamente meu histórico aí",
    "não aceito meu histórico aí não", "dispenso sim meu nome aí",
    "dispenso ter meu nome aí", "recuso ter meu cadastro com vocês",
    "não quero que meu nome fique aí", "meu histórico aí eu não aceito",
    "meu nome com vocês eu dispenso", "meu cadastro aí eu recuso",
    "aí meu histórico eu não aceito", "dispenso meu cpf aí",
    "recuso meu rg com vocês", "não aceito meu documento aí",
    "não aceito nenhum dado meu aí", "dispenso qualquer dado meu com vocês",
    "não quero meu nome guardado aí", "não quero meus dados guardados com vocês",
    "não esgotem minha paciência", "nunca vou aceitar meu nome aí",
    "jamais vou autorizar meu cadastro com vocês", "não vou aceitar meu histórico aí",
    "não vou autorizar meu nome aí", "não desejo aceitar meu nome aí",
    "recuso totalmente meu cadastro com vocês", "não aceito totalmente meu nome aí",
    "dispenso meu nome totalmente aí", "recuso meu histórico completamente com vocês",
    "dispenso meu nome aí não", "recuso meu cadastro com vocês não",
    "não autorizo meu histórico aí não", "recuso sim meu nome aí",
    "dispenso ter meu histórico com vocês", "rejeito ter meu nome aí",
    "não quero que meu histórico fique com vocês", "não desejo que meu nome fique aí",
    "meu endereço aí eu recuso", "meu perfil com vocês eu não aceito",
    "meus dados aí eu dispenso", "rejeito meu cpf com vocês",
    "dispenso meu rg aí", "recuso qualquer dado meu aí",
    "não autorizo nenhum dado meu com vocês", "não quero meu histórico guardado aí",
    "dispenso meu nome guardado aí",
  ];
  // variantes de construção fora da lista, mesmos slots
  const VARIANTES = [
    "não vou mais aceitar meu nome aí", "nunca mais vou autorizar meu cadastro aí",
    "não pretendo mais autorizar meu histórico com vocês", "jamais pretendo aceitar meu nome aí",
    "não desejo autorizar meu endereço aí", "não queria aceitar meu perfil aí",
    "não vou querer aceitar meu nome aí", "não volto a autorizar meu nome com vocês",
    "nunca vou permitir meu cadastro aí", "jamais vou consentir meu histórico aí",
    "não quero concordar meu nome aí", "eu não vou aceitar meu nome aí",
    "não eu vou aceitar meu nome aí", "não vou aceitar nenhum dado meu aí",
    "jamais vou aceitar meu cpf aí", "não pretendo aceitar meu documento aí",
    "dispenso absolutamente meu nome aí", "recuso meu nome sim aí",
    "não aceito sim meu nome aí", "dispenso mesmo meu nome aí",
    "meu nome aí eu dispenso totalmente", "não quero totalmente meu nome aí",
    "não quero meu nome aí não", "dispenso meu nome com vocês sim",
    "rejeito completamente meu cadastro aí", "não autorizo meu nome totalmente com vocês",
    "não quero ter meu nome aí", "não pretendo ter meu cadastro com vocês",
    "dispenso que meu nome fique aí", "recuso que meu histórico fique com vocês",
    "não aceito ter meu nome aí", "não quero que fique meu nome aí",
    "não quero que meu nome permaneça aí", "não desejo ter meu histórico aí",
    "rejeito ter meu cpf aí", "dispenso ter nenhum dado meu aí",
    "meu nome aí eu não quero", "meu nome aí eu não vou aceitar",
    "meu nome aí eu não quero aceitar", "meu cpf aí eu dispenso",
    "meu documento com vocês eu recuso", "nenhum dado meu aí eu não aceito",
    "meu nome guardado aí eu dispenso", "oi meu nome aí eu dispenso",
    "meu nome na lista eu dispenso", "meu histórico aqui eu rejeito",
    "aí meu nome eu dispenso", "meu nome aí dispenso",
    "meu nome aí eu não aceito não", "não quero meu cpf aí",
    "não quero meu documento com vocês", "dispenso meu documento aí",
    "rejeito meu rg aí", "não aceito qualquer dado meu aí",
    "recuso nenhum dado meu com vocês", "não quero nenhum dado meu aí",
    "não quero meu cadastro guardado com vocês", "recuso meu nome guardado aí",
    "não aceito meus dados guardados aí", "não quero meu nome salvo aí",
    "não quero meu nome cadastrado aí", "dispenso dados guardados aí",
    "não esgote minha paciência", "parem de esgotar minha paciência",
  ];
  const TODOS = [...FUROS, ...VARIANTES];

  it("opt-out reauditoria23: despedida sem link em texto, rajada, cooldown, link junto e cozinha/saiu", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of TODOS) {
      expect(querPedirDeVerdade(t), t).toBe(false);
      expect(ehDesistencia(t), t).toBe(true);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(true);
      expect(enviar(rajada.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      expect(tickRajada(rajada.estado, T0 + 10 * MIN).responder, t).toBe(false);
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(temLink(cd.acoes), t).toBe(false);
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "desistencia_ja_encerrada" }]);
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes.some((a) => a.tipo === "avisar_atendente"), t).toBe(true);
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      for (const status of ["cozinha", "saiu"] as const) {
        const coz = decidirResposta(em(status), { tipo: "texto", texto: t }, T0, op());
        expect(coz.acoes, `${status}: ${t}`).toContainEqual(
          { tipo: "avisar_atendente", motivo: "cancelar_pedido_em_andamento", urgente: true });
        expect(temLink(coz.acoes), `${status}: ${t}`).toBe(false);
        expect(enviar(coz.acoes), `${status}: ${t}`).toBeUndefined();
      }
    }
  });

  it("opt-out reauditoria23: querer pedir junto vence com link", () => {
    for (const t of [
      "jamais vou aceitar meu cadastro aí, quero pedir",
      "dispenso totalmente meu nome com vocês, quero pedir",
      "meu nome aí eu dispenso, quero pedir",
      "não quero que meu nome fique aí, quero pedir",
      "dispenso meu cpf aí, quero pedir",
      "não quero meu nome guardado aí, quero pedir",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(true);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
    }
  });

  it("opt-out reauditoria23: hoje/ontem/item/motoboy/pedido anterior, sem sinal, positivo e menores não são desistência", () => {
    for (const t of [
      "não aceito meu histórico hoje aí",
      "dispenso meu nome hoje com vocês",
      "recuso meu endereço amanhã aí",
      "não autorizo meu cadastro essa semana aí",
      "não aceito meu histórico de hoje aí",
      "dispenso meu nome de ontem com vocês",
      "não aceito meu número hoje aí",
      "dispenso meus dados ontem com vocês",
      "não aceito meu whatsapp aí da coca",
      "recuso meu celular aí hoje",
      "não permito meu telefone com vocês amanhã",
      "não aceito meu cpf aí hoje",
      "eu não aceito meu histórico",
      "dispenso totalmente meu nome",
      "aceito meu nome com vocês",
      "autorizo meu histórico aqui",
      "não dispenso meu histórico com vocês",
      "não quero meu login aí",
      "sai da minha vida",
      "some daqui",
      "desaparece daqui",
      "fecha conta",
      "tranca meu cadastro",
      "congela meu cadastro",
      "para de mandar figurinha",
      "arquiva meu cadastro",
      "para de me alugar",
      "quem autorizou meu número",
      "cala a boca",
      "chega de vocês",
      "cansei de vocês",
      "para",
      "não me apoquentem mais",
      "não me apresentem mais nada",
      "parem de me propor coisa",
      "não me exasperem mais",
      "não tolero ser enervado",
      "jamais vou aceitar meu cadastro aí hoje",
      "nunca vou autorizar meu histórico com vocês ontem",
      "não quero aceitar meu nome aí amanhã",
      "não pretendo aceitar meu nome essa semana aí",
      "dispenso totalmente meu cadastro com vocês hoje",
      "recuso completamente meu histórico aí da coca",
      "não aceito meu histórico aí não hoje",
      "dispenso sim meu nome aí do combo",
      "dispenso ter meu nome aí hoje",
      "recuso ter meu cadastro com vocês da pizza",
      "não quero que meu nome fique aí hoje",
      "não desejo que meu nome fique aí com o motoboy",
      "meu histórico aí eu não aceito hoje",
      "meu nome com vocês eu dispenso hoje",
      "meu cadastro hoje aí eu recuso",
      "meu nome da coca aí eu dispenso",
      "meu nome aí eu dispenso da coca",
      "dispenso meu cpf aí hoje",
      "recuso meu rg com vocês ontem",
      "não aceito meu documento aí da coca",
      "não aceito nenhum dado meu aí hoje",
      "dispenso qualquer dado meu com vocês do pedido anterior",
      "não quero meu nome guardado aí hoje",
      "não quero meus dados guardados com vocês essa semana",
      "não esgotem minha paciência com a demora",
      "não esgotem minha paciência hoje",
      "jamais vou aceitar meu cadastro",
      "não quero aceitar meu nome",
      "recuso completamente meu histórico",
      "dispenso ter meu nome",
      "não quero que meu nome fique",
      "meu nome eu dispenso",
      "meu histórico eu não aceito",
      "dispenso meu cpf",
      "recuso meu rg",
      "não aceito meu documento",
      "não aceito nenhum dado meu hoje",
      "não quero meu nome guardado",
      "aceito meu nome aí",
      "meu nome aí eu aceito",
      "meu nome aí eu não dispenso",
      "não vou dispensar meu nome aí",
      "não pretendo recusar meu nome aí",
      "quero meu nome guardado aí",
      "autorizo meu cpf aí",
      "dispenso meu login aí",
      "meu login aí eu dispenso",
      "para de mandar áudio",
    ]) {
      expect(ehDesistencia(t), t).toBe(false);
    }
  });
});

describe("reauditoria 24: flexão futuro/condicional/gerúndio, cessativo/penso, advérbio comum de vez/pra sempre", () => {
  const s0 = () => criarSessao("55999990000");
  const em = (statusPedido: "cozinha" | "saiu"): SessaoConversa =>
    ({ ...criarSessao("55999990000"), statusPedido, etapaEnviada: 3, ultimaAtividadeMs: T0 });
  // exatas da reauditoria 24 (sonda principal + confirmação de
  // classe) + menores vizinhos incluídos (categoricamente/
  // terminantemente/mesmo assim, seja+particípio, mantido/
  // armazenado, esgotaram de vez) + variantes de construção
  const TODOS = [
    "jamais aceitarei meu cadastro aí",
    "nunca autorizarei meu histórico com vocês",
    "não aceitarei meu nome aí",
    "jamais autorizaria meu nome aí",
    "não aceitaria meu cadastro com vocês",
    "não estou aceitando meu nome aí",
    "não vou ficar aceitando meu histórico aí",
    "jamais permitirei meu nome aí",
    "nunca concordarei meu cadastro aí",
    "não aprovarei meu histórico com vocês",
    "jamais consentirei meu nome aí",
    "eu nunca aceitarei meus dados aí",
    "meu nome aí eu jamais aceitarei",
    "jamais permitiria meu nome aí",
    "nunca concordaria meu cadastro aí",
    "não aprovaria meu histórico aí",
    "meu nome aí eu não aceitaria",
    "não estou autorizando meu nome aí",
    "não estou permitindo meu cadastro aí",
    "não vou ficar autorizando meu nome aí",
    "jamais vou estar aceitando meu nome aí",
    "deixo de autorizar meu nome aí",
    "paro de autorizar meu cadastro com vocês",
    "não penso em aceitar meu nome aí",
    "jamais penso em autorizar meu histórico aí",
    "deixei de autorizar meu nome aí",
    "parei de aceitar meu cadastro aí",
    "deixo de aceitar meu nome aí",
    "paro de permitir meu histórico com vocês",
    "não penso em autorizar meu nome aí",
    "dispenso de vez meu nome aí",
    "recuso de vez meu cadastro com vocês",
    "dispenso mesmo assim meu nome aí",
    "dispenso categoricamente meu nome aí",
    "recuso terminantemente meu histórico aí",
    "dispenso de uma vez meu nome aí",
    "recuso de uma vez por todas meu cadastro aí",
    "dispenso pra sempre meu nome aí",
    "dispenso meu nome aí pra sempre",
    "recuso meu cadastro aí de vez",
    "dispenso definitivamente meu nome aí",
    "não aceito nunca mais meu nome aí",
    "não quero que meu nome seja guardado aí",
    "vocês esgotaram de vez minha paciência",
    "não quero que meu nome seja mantido aí",
    "não quero que meus dados sejam guardados aí",
    "não quero meu nome mantido aí",
    "não quero meu nome armazenado aí",
    "não quero meus dados mantidos com vocês",
    "meu nome armazenado aí eu dispenso",
    "vou dispensar meu nome aí",
    "estou dispensando meu nome aí",
    "dispensarei meu nome aí",
    "recusaria meu cadastro aí",
    "deixarei de autorizar meu nome aí",
    "meu nome aí eu deixo de autorizar",
    "meu nome aí eu não penso em aceitar",
    "não estou pensando em aceitar meu nome aí",
    "dispenso por completo meu nome aí",
    "dispenso para sempre meu nome aí",
    "não aceito de vez meu nome aí",
    "meu nome aí eu dispenso de vez",
    "meu nome aí eu não estou aceitando",
    "vou deixar de autorizar meu nome aí",
    "quero deixar de autorizar meu nome aí",
    "pretendo parar de aceitar meu cadastro aí",
    "meu nome aí eu vou deixar de autorizar",
    "meu nome aí eu vou dispensar",
    "meu nome aí eu estou dispensando",
    "não aceitando meu nome aí",
    "não aceitaremos meu nome aí",
    "jamais consentiria meu histórico com vocês",
    "não estou concordando meu nome aí",
    "não vou estar autorizando meu nome aí",
    "deixo de vez de autorizar meu nome aí",
    "paro de uma vez por todas de autorizar meu nome aí",
    "dispenso meu nome pra sempre aí",
    "recuso pra sempre meu cadastro com vocês",
    "não autorizo pra sempre meu nome aí",
    "meu nome aí eu recuso de vez",
    "não quero que meu nome seja armazenado aí",
    "não quero que meus dados sejam mantidos com vocês",
    "dispenso meu nome mantido aí",
    "vocês esgotaram de uma vez por todas minha paciência",
    "esgotaram minha paciência de vez",
  ];

  it("opt-out reauditoria24: despedida sem link em texto, rajada, cooldown, link junto e cozinha/saiu", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of TODOS) {
      expect(querPedirDeVerdade(t), t).toBe(false);
      expect(ehDesistencia(t), t).toBe(true);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(true);
      expect(enviar(rajada.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      expect(tickRajada(rajada.estado, T0 + 10 * MIN).responder, t).toBe(false);
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(temLink(cd.acoes), t).toBe(false);
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "desistencia_ja_encerrada" }]);
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes.some((a) => a.tipo === "avisar_atendente"), t).toBe(true);
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      for (const status of ["cozinha", "saiu"] as const) {
        const coz = decidirResposta(em(status), { tipo: "texto", texto: t }, T0, op());
        expect(coz.acoes, `${status}: ${t}`).toContainEqual(
          { tipo: "avisar_atendente", motivo: "cancelar_pedido_em_andamento", urgente: true });
        expect(temLink(coz.acoes), `${status}: ${t}`).toBe(false);
        expect(enviar(coz.acoes), `${status}: ${t}`).toBeUndefined();
      }
    }
  });

  it("opt-out reauditoria24: querer pedir junto vence com link", () => {
    for (const t of [
      "jamais aceitarei meu cadastro aí, quero pedir",
      "dispenso de vez meu nome aí, quero pedir",
      "deixo de autorizar meu nome aí, quero pedir",
      "não estou aceitando meu nome aí, quero pedir",
      "recuso de uma vez por todas meu cadastro aí, quero pedir",
      "não quero que meu nome seja guardado aí, quero pedir",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(true);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
    }
  });

  it("opt-out reauditoria24: hoje/ontem/item/motoboy/pedido anterior, sem sinal, positivo, contrário e menores não são desistência", () => {
    for (const t of [
      "jamais aceitarei meu cadastro aí hoje",
      "dispenso de vez meu nome com vocês ontem",
      "meu nome aí eu jamais vou aceitar essa semana",
      "aceitarei meu nome aí",
      "quero que meus dados fiquem aí",
      "não dispenso de vez meu nome aí",
      "não vou deixar de autorizar meu nome aí",
      "não aceitarei meu nome aí da coca",
      "deixo de autorizar meu nome aí hoje",
      "não penso em aceitar meu nome com o motoboy",
      "dispenso pra sempre meu nome aí do pedido anterior",
      "não estou aceitando meu nome",
      "deixo de autorizar meu nome",
      "dispenso de vez meu nome",
      "aceitaria meu nome aí",
      "estou aceitando meu nome aí",
      "penso em aceitar meu nome aí",
      "não deixo de autorizar meu nome aí",
      "não paro de autorizar meu nome aí",
      "dispenso de vez em quando meu nome aí",
      "não quero meu login aí",
      "meu login aí eu dispenso",
      "sai da minha vida",
      "fecha conta",
      "tranca meu cadastro aí",
      "para de mandar figurinha",
      "arquiva meu cadastro aí",
      "quem autorizou meu número",
      "cala a boca",
      "chega de vocês",
      "para",
      "não me apoquentem mais",
      "não tolero ser enervado",
      "não quero que meu nome seja guardado aí hoje",
      "vocês esgotaram de vez minha paciência com a demora",
      "vocês esgotaram de vez minha paciência hoje",
      "meu nome aí eu não vou deixar de autorizar",
      "não quero deixar de autorizar meu nome aí",
      "vou deixar de autorizar meu nome aí hoje",
      "quero deixar de autorizar meu nome",
      "deixo de autorizar meu nome aí da coca",
      "não estou aceitando meu nome aí hoje",
      "jamais aceitarei meu nome com o motoboy",
      "dispenso de vez meu login aí",
      "recuso pra sempre meu nome essa semana aí",
      "não penso em aceitar meu nome aí amanhã",
      "aceitando meu nome aí",
      "estou dispensando meu nome",
      "dispensarei meu nome",
      "não dispensarei meu nome aí",
      "para de mandar áudio",
      "para de mandar vídeo",
      "para de mandar foto",
      "não quero meu login com vocês",
      "some daqui",
      "desaparece daqui",
      "congela meu cadastro aí",
      "arquiva meu cadastro",
      "quem deu meu número",
      "cansei de vocês",
      "não me apresentem mais nada",
      "parem de me propor coisa",
      "não me exasperem mais",
      "não quero que meu nome seja guardado",
      "meu nome armazenado eu dispenso",
      "dispenso meu nome aí de vez em quando",
      "jamais aceitarei meu cadastro aí do pedido anterior",
    ]) {
      expect(ehDesistencia(t), t).toBe(false);
    }
  });
});

describe("reauditoria 25: de vez/pra sempre nas outras famílias, agora/já no cessativo, pensei", () => {
  const s0 = () => criarSessao("55999990000");
  const em = (statusPedido: "cozinha" | "saiu"): SessaoConversa =>
    ({ ...criarSessao("55999990000"), statusPedido, etapaEnviada: 3, ultimaAtividadeMs: T0 });
  // exatas da reauditoria 25 + vizinhas de construção (caminho e
  // resto do advérbio, famílias anteriores, topicalizado) +
  // menores incluídos (imperfeito, estarei + gerúndio)
  const TODOS = [
    "não me liguem de vez",
    "não me chamem mais de vez",
    "parem de insistir comigo de vez",
    "não me ofertem nada de vez",
    "parem de me vender coisa de vez",
    "parem de me vender coisa pra sempre",
    "não me procurem mais pra sempre",
    "não me liguem pra sempre",
    "não me liguem para sempre",
    "não me liguem de uma vez por todas",
    "não me chamem de vez",
    "não me chamem mais pra sempre",
    "não me procurem de vez",
    "parem de insistir comigo pra sempre",
    "parem de insistir comigo de uma vez por todas",
    "não me ofertem nada pra sempre",
    "não me ofertem de vez nada",
    "parem de me vender de vez coisa",
    "não me mandem mensagem de vez",
    "não me mandem mais mensagem pra sempre",
    "parem de mandar mensagem de vez",
    "para de me mandar oferta pra sempre",
    "não quero receber mensagem de vez",
    "dispenso mensagens de vez",
    "chega de mensagem pra sempre",
    "não me escrevam de vez",
    "não me contatem mais de vez",
    "parem de me ligar de vez",
    "parem de me chamar pra sempre",
    "não insista comigo de vez",
    "acabou de vez entre nós",
    "acabou pra sempre entre nós",
    "acabou de vez nossa relação",
    "minha paciência acabou de vez",
    "vocês esgotaram minha paciência pra sempre",
    "quero sair de vez da lista",
    "me deixa de vez fora da lista",
    "não quero mais papo de vez",
    "sem mensagem de vez",
    "não tenho interesse de vez",
    "não me incomodem de vez",
    "parem de me incomodar pra sempre",
    "não me irritem de vez",
    "não falem comigo de vez",
    "não me fala de vez",
    "não volto de vez",
    "não apareço de vez",
    "não quero cardápio de vez",
    "não quero de vez cardápio",
    "zero cupom de vez",
    "nenhum desconto pra sempre",
    "não aguento mais de vez",
    "deixo de participar de vez disso",
    "não me ofereçam de vez nada",
    "não sou cliente de vez",
    "de vez não me liguem",
    "parem de uma vez de insistir comigo",
    "não me ofertem de uma vez por todas nada",
    "deixo agora de autorizar meu nome aí",
    "deixo já de autorizar meu nome aí",
    "paro agora de aceitar meu cadastro aí",
    "meu nome aí eu deixo agora de autorizar",
    "paro já de permitir meu histórico com vocês",
    "meu nome aí eu paro já de aceitar",
    "deixei agora de autorizar meu nome aí",
    "vou deixar agora de autorizar meu nome aí",
    "quero parar já de aceitar meu cadastro aí",
    "deixo agora mesmo de autorizar meu nome aí",
    "deixando agora de autorizar meu nome aí",
    "meu nome aí eu vou agora deixar de autorizar",
    "deixo agora de participar disso",
    "paro já de mandar mensagem",
    "deixo agora de ser cliente",
    "nunca pensei em aceitar meu nome aí",
    "jamais pensei em autorizar meu nome aí",
    "não pensei em autorizar meu cadastro aí",
    "meu nome aí eu nunca pensei em aceitar",
    "não pensando em aceitar meu nome aí",
    "jamais pensando em autorizar meu cadastro aí",
    "nem pensei em aceitar meu nome aí",
    "não pensei mais em aceitar meu nome aí",
    "jamais vou pensar em aceitar meu nome aí",
    "não quero pensar em aceitar meu nome aí",
    "meu nome aí eu não vou pensar em aceitar",
    "não aceitava meu nome aí",
    "jamais autorizava meu cadastro aí",
    "não permitia meu nome aí",
    "nunca concordava meu histórico aí",
    "jamais aprovava meu cadastro com vocês",
    "não consentia meu nome aí",
    "meu nome aí eu não aceitava",
    "dispensava meu nome aí",
    "não aceitávamos meu nome aí",
    "deixava de autorizar meu nome aí",
    "não estarei aceitando meu nome aí",
    "jamais estarei autorizando meu cadastro com vocês",
    "não estaremos aceitando meu nome aí",
    "meu nome aí eu não estarei aceitando",
    "não estarei mais aceitando meu nome aí",
    "não estarei pensando em aceitar meu nome aí",
  ];

  it("opt-out reauditoria25: despedida sem link em texto, rajada, cooldown, link junto e cozinha/saiu", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of TODOS) {
      expect(querPedirDeVerdade(t), t).toBe(false);
      expect(ehDesistencia(t), t).toBe(true);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(true);
      expect(enviar(rajada.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      expect(tickRajada(rajada.estado, T0 + 10 * MIN).responder, t).toBe(false);
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(temLink(cd.acoes), t).toBe(false);
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "desistencia_ja_encerrada" }]);
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes.some((a) => a.tipo === "avisar_atendente"), t).toBe(true);
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      for (const status of ["cozinha", "saiu"] as const) {
        const coz = decidirResposta(em(status), { tipo: "texto", texto: t }, T0, op());
        expect(coz.acoes, `${status}: ${t}`).toContainEqual(
          { tipo: "avisar_atendente", motivo: "cancelar_pedido_em_andamento", urgente: true });
        expect(temLink(coz.acoes), `${status}: ${t}`).toBe(false);
        expect(enviar(coz.acoes), `${status}: ${t}`).toBeUndefined();
      }
    }
  });

  it("opt-out reauditoria25: querer pedir junto vence com link", () => {
    for (const t of [
      "não me liguem de vez, quero pedir",
      "parem de insistir comigo de vez, quero pedir",
      "não me ofertem nada de vez, quero pedir uma pizza",
      "deixo agora de autorizar meu nome aí, quero pedir",
      "nunca pensei em aceitar meu nome aí, quero pedir",
      "não aceitava meu nome aí, quero pedir",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(true);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
    }
  });

  it("opt-out reauditoria25: de vez em quando, hoje/item/motoboy/pedido anterior, sem sinal, positivo, contrário e menores não são desistência", () => {
    for (const t of [
      "não me liguem de vez em quando",
      "não me chamem mais de vez em quando",
      "parem de insistir comigo de vez em quando",
      "não me ofertem nada de vez em quando",
      "parem de me vender coisa de vez em quando",
      "não me mandem mensagem de vez em quando",
      "dispenso meu nome aí de vez em quando",
      "não me liguem de vez hoje",
      "não me chamem mais de vez hoje",
      "parem de insistir comigo de vez na coca",
      "não me ofertem nada de vez hoje",
      "parem de me vender coisa de vez hoje",
      "não me procurem mais pra sempre hoje",
      "não me liguem de vez pro motoboy",
      "não me mandem mensagem de vez do pedido anterior",
      "não me liguem de vez essa semana",
      "não me ofertem nada de vez do pedido anterior",
      "não me incomodem de vez hoje",
      "não volto de vez hoje",
      "não quero cardápio de vez hoje",
      "não quero cardápio da coca de vez",
      "zero cupom de vez hoje",
      "não aguento mais a demora de vez",
      "deixo agora de participar da lista de compras",
      "paro já de mandar coca",
      "paro já de mandar mensagem hoje",
      "deixo agora de autorizar meu nome aí hoje",
      "paro já de aceitar meu cadastro aí essa semana",
      "nunca pensei em aceitar meu nome aí hoje",
      "não pensei em autorizar meu cadastro com o motoboy",
      "não aceitava meu nome aí hoje",
      "não estarei aceitando meu nome aí hoje",
      "deixo agora de autorizar meu nome",
      "nunca pensei em aceitar meu nome",
      "não aceitava meu nome",
      "não estarei aceitando meu nome",
      "dispenso de vez meu nome",
      "pensei em aceitar meu nome aí",
      "aceitava meu nome aí",
      "estarei aceitando meu nome aí",
      "não deixo agora de autorizar meu nome aí",
      "não paro já de aceitar meu cadastro aí",
      "meu nome aí eu não deixo agora de autorizar",
      "não dispensava meu nome aí",
      "dispenso meu login aí de vez",
      "sai da minha vida de vez",
      "some daqui de vez",
      "desaparece daqui pra sempre",
      "fecha conta de vez",
      "tranca meu cadastro aí de vez",
      "congela meu cadastro aí",
      "para de mandar figurinha de vez",
      "para de mandar áudio de vez",
      "para de mandar vídeo de vez",
      "para de mandar foto de vez",
      "arquiva meu cadastro aí de vez",
      "quem autorizou meu número de vez",
      "quem deu meu número de vez",
      "cala a boca de vez",
      "chega de vocês de vez",
      "cansei de vocês de vez",
      "para de vez",
      "não me apoquentem mais de vez",
      "não me apresentem mais nada de vez",
      "parem de me propor coisa de vez",
      "não me exasperem mais de vez",
      "não tolero ser enervado de vez",
      "voltem a me mandar mensagem de vez",
    ]) {
      expect(ehDesistencia(t), t).toBe(false);
    }
  });
});

describe("reauditoria 26: qualificador de escopo quebra em todos os slots, com/sem de vez/pra sempre", () => {
  const s0 = () => criarSessao("55999990000");
  const em = (statusPedido: "cozinha" | "saiu"): SessaoConversa =>
    ({ ...criarSessao("55999990000"), statusPedido, etapaEnviada: 3, ultimaAtividadeMs: T0 });
  // Exatas da reauditoria 26 + vizinhas de construção: qualificador
  // item/temporal/motoboy/pedido anterior em todos os slots, com e
  // sem advérbio (de vez/pra sempre/totalmente), antes ou depois
  // dele e antes do slot. Escopo NÃO é desistência: segue a
  // sequência/link normal nos 5 caminhos.
  const ESCOPO = [
    "zero desconto de vez na coca",
    "zero cupom de vez na coca",
    "nenhum desconto pra sempre na coca",
    "zero desconto na coca de vez",
    "zero desconto pra sempre na coca",
    "não me enviem mensagem de vez na coca",
    "não me mandem mensagem de vez na coca",
    "não me enviem mensagem na coca de vez",
    "dispenso propaganda pra sempre na coca",
    "não quero receber oferta de vez na coca",
    "parem de me ligar de vez essa semana",
    "me removam de vez da lista essa semana",
    "não conversem comigo de vez essa semana",
    "parem de me telefonar pra sempre essa semana",
    "parem de me telefonar pra sempre hoje",
    "parem de me telefonar pra sempre pro motoboy",
    // sem advérbio, advérbio antes do qualificador/slot, totalmente
    "zero desconto na coca",
    "parem de me ligar essa semana",
    "na coca zero desconto de vez",
    "essa semana parem de me ligar de vez",
    "de vez parem de me ligar essa semana",
    "zero desconto totalmente na coca",
    "não me liguem totalmente essa semana",
    "totalmente parem de me telefonar pro motoboy",
    "dispenso propaganda da pizza de vez",
    "dispenso propaganda do combo pra sempre",
    "não quero receber oferta da pizza totalmente",
    "zero desconto de vez da pizza",
    "zero cupom pra sempre do combo",
    "não me enviem mensagem de vez da pizza",
    "chega de mensagem de vez na coca",
    "sem mensagem pra sempre na coca",
    // temporal em todos os slots/posições
    "me removam da lista de vez hoje",
    "me removam hoje de vez da lista",
    "não conversem comigo pra sempre amanhã",
    "parem de me telefonar de vez ontem",
    "parem de me telefonar de vez esse mês",
    "parem de me telefonar de vez semana que vem",
    "parem de me telefonar de vez mês que vem",
    "não me liguem de vez amanhã",
    "dispenso propaganda de vez essa semana",
    "zero desconto de vez hoje",
    "nenhum cupom pra sempre essa semana",
    "não quero receber oferta de vez amanhã",
    "apaguem meu número de vez essa semana",
    "excluam meu cadastro pra sempre hoje",
    "quero sair da lista de vez essa semana",
    "não tenho interesse de vez essa semana",
    // motoboy/pedido anterior/do pedido em todos os slots
    "não me enviem mensagem de vez do pedido anterior",
    "não me enviem mensagem do pedido anterior de vez",
    "zero desconto de vez do pedido anterior",
    "zero desconto de vez pro motoboy",
    "dispenso propaganda pra sempre pro motoboy",
    "me removam de vez da lista do pedido anterior",
    "não conversem comigo de vez com o motoboy",
    "não me liguem de vez pro entregador",
    "apaguem meu número de vez do pedido anterior",
    "não quero receber oferta de vez da entrega",
    "não me mandem mensagem totalmente do pedido",
    "me removam de vez da lista de compras",
  ];

  it("opt-out reauditoria26: escopo segue sequência/link normal em texto, rajada, cooldown, link junto e cozinha/saiu", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of ESCOPO) {
      expect(querPedirDeVerdade(t), t).toBe(false);
      expect(ehDesistencia(t), t).toBe(false);
      // texto puro: sequência normal etapa 1 com link, sem despedida
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
      expect(enviar(r.acoes)!.etapa, t).toBe(1);
      expect(enviar(r.acoes)!.texto, t).not.toBe(MENSAGEM_DESPEDIDA);
      // rajada não encerra e o tick libera p/ responder normal
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(false);
      const tick = tickRajada(rajada.estado, T0 + 10 * MIN);
      expect(tick.responder, t).toBe(true);
      expect(tick.textoJunto, t).toBe(t);
      // cooldown: silêncio normal do cooldown, sem repetir despedida
      // e sem o motivo de desistência já encerrada
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(temLink(cd.acoes), t).toBe(false);
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "conversa_encerrada_cooldown" }]);
      // link junto: avisa do link, sem despedida nem sequência
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes, t).toContainEqual(
        { tipo: "avisar_atendente", motivo: "link_encurtado" });
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes), t).toBeUndefined();
      // cozinha/saiu: pergunta normal em andamento, nunca o aviso
      // urgente de cancelar pedido, sem link nem texto de status
      for (const status of ["cozinha", "saiu"] as const) {
        const coz = decidirResposta(em(status), { tipo: "texto", texto: t }, T0, op());
        expect(coz.acoes, `${status}: ${t}`).toEqual([
          { tipo: "avisar_atendente", motivo: "pergunta_em_andamento" },
          { tipo: "silencio", motivo: "pergunta_em_andamento" },
        ]);
        expect(temLink(coz.acoes), `${status}: ${t}`).toBe(false);
        expect(enviar(coz.acoes), `${status}: ${t}`).toBeUndefined();
      }
    }
  });

  it("opt-out reauditoria26: querer pedir junto vence com link e claro sem qualificador encerra (incl. menor deixar)", () => {
    for (const t of [
      "zero desconto de vez na coca, quero pedir",
      "parem de me ligar de vez essa semana, quero pedir",
      "parem de me telefonar pra sempre pro motoboy, quero pedir",
      "me removam de vez da lista essa semana, quero pedir uma pizza",
      "não me enviem mensagem na coca de vez, quero pedir",
      "dispenso propaganda pra sempre na coca, quero pedir",
      "zero desconto de vez, quero pedir",
      "nunca pensei em deixar meu nome aí, quero pedir",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(true);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
      expect(enviar(r.acoes)!.texto, t).not.toBe(MENSAGEM_DESPEDIDA);
    }
    // Claro sem qualificador continua encerrando (81/81 da
    // reauditoria) + menor incluído: pensei em deixar + alvo aí
    for (const t of [
      "zero desconto de vez",
      "zero cupom pra sempre",
      "nenhum desconto pra sempre",
      "não me enviem mensagem de vez",
      "não me mandem mensagem pra sempre",
      "dispenso propaganda pra sempre",
      "não quero receber oferta de vez",
      "parem de me ligar de vez",
      "me removam de vez da lista",
      "não conversem comigo de vez",
      "parem de me telefonar pra sempre",
      "não me liguem totalmente",
      "não quero mais saber de pizza",
      "não tenho interesse em pizza",
      "nunca pensei em deixar meu nome aí",
      "jamais pensei em deixar meu cadastro aí",
      "não pensei em deixar meu nome com vocês",
      "meu nome aí eu nunca pensei em deixar",
      "não quero deixar meu nome aí",
      "não vou deixar meu nome aí",
    ]) {
      expect(ehDesistencia(t), t).toBe(true);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
    }
  });

  it("opt-out reauditoria26: de vez em quando, sem sinal, positivo, contrário e menores sem decisão não são desistência", () => {
    for (const t of [
      "não me liguem de vez em quando",
      "zero desconto de vez em quando",
      "parem de me ligar de vez em quando",
      "dispenso propaganda de vez em quando",
      // menor deixar: positivo, sem sinal, contrário, com escopo
      "pensei em deixar meu nome aí",
      "nunca pensei em deixar meu nome",
      "não quero deixar de autorizar meu nome aí",
      "não vou deixar de autorizar meu nome aí",
      "não pensei em deixar de aceitar meu nome aí",
      "meu nome aí eu não vou deixar de autorizar",
      "nunca pensei em deixar meu nome aí hoje",
      "nunca pensei em deixar meu login aí",
      // sem sinal/positivo/contrário de sempre
      "dispenso de vez meu nome",
      "aceito meu nome aí de vez",
      "não dispenso meu nome aí de vez",
      "zero desconto",
      "não quero cardápio",
      // menores sem decisão continuam FORA, também com advérbio
      "dispenso meu login aí de vez",
      "sai da minha vida pra sempre",
      "some daqui de vez",
      "desaparece daqui de vez",
      "fecha conta de vez",
      "tranca meu cadastro aí de vez",
      "congela meu cadastro aí pra sempre",
      "para de mandar figurinha de vez",
      "para de mandar áudio pra sempre",
      "para de mandar vídeo de vez",
      "para de mandar foto de vez",
      "arquiva meu cadastro aí de vez",
      "não quero alugar de vez",
      "quem autorizou meu número de vez",
      "quem deu meu número pra sempre",
      "cala a boca de vez",
      "chega de vocês de vez",
      "cansei de vocês pra sempre",
      "para de vez",
      "não me apoquentem mais de vez",
      "não me apresentem mais nada de vez",
      "parem de me propor coisa de vez",
      "não me exasperem mais de vez",
      "não tolero ser enervado de vez",
    ]) {
      expect(ehDesistencia(t), t).toBe(false);
    }
  });
});

describe("reauditoria 27: nessa/nesse, último/última, dia da semana/feriado e topicalizado quebram o escopo", () => {
  const s0 = () => criarSessao("55999990000");
  const em = (statusPedido: "cozinha" | "saiu"): SessaoConversa =>
    ({ ...criarSessao("55999990000"), statusPedido, etapaEnviada: 3, ultimaAtividadeMs: T0 });
  // Exatas da reauditoria 27 + vizinhas da mesma classe por
  // construção: nessa/nesse/nesta/neste semana/mês/ano, semana/mês/
  // ano passado(a)/retrasado(a), último/última pedido/entrega/
  // compra, dia da semana (no/de/próximo/último/…-feira), feriado,
  // véspera, aniversário/data comemorativa, mês nomeado — com/sem
  // advérbio (de vez/pra sempre/para sempre/de uma vez por todas/
  // totalmente), antes ou depois dele e antes do slot, e o
  // qualificador topicalizado por vírgula (antes ou depois).
  // Escopo NÃO é desistência: sequência/link normal nos 5 caminhos.
  const ESCOPO = [
    // exatas que vazavam na reauditoria 27
    "não me enviem mensagem totalmente nessa semana",
    "zero cupom pra sempre nesse ano",
    "dispenso propaganda de vez nessa semana",
    "me removam da lista pra sempre nessa semana",
    "não conversem comigo de vez nesse mês",
    "dispenso propaganda de vez do último pedido",
    "zero cupom pra sempre da última entrega",
    "apaguem meu número pra sempre da última entrega",
    "não quero receber oferta de vez da última compra",
    "não me mandem mensagem totalmente do último pedido",
    "me tirem da lista pra sempre do último pedido",
    "sem ligação pra sempre no domingo",
    "zero cupom pra sempre na segunda",
    "dispenso propaganda totalmente no feriado",
    "sem mensagem pra sempre de domingo",
    // nessa/nesse/nesta/neste em todos os slots/posições
    "nessa semana parem de me ligar de vez",
    "parem de me ligar nessa semana de vez",
    "zero cupom nessa semana",
    "dispenso propaganda para sempre neste mês",
    "me removam da lista de uma vez por todas nesse ano",
    "não conversem comigo totalmente nesta semana",
    "sem mensagem de vez nesse mês",
    "apaguem meu número pra sempre nesta semana",
    "não me liguem de vez nesse ano",
    "zero desconto totalmente neste ano",
    "não quero receber oferta pra sempre nessa semana",
    // semana/mês/ano passado(a)/retrasado(a)
    "zero cupom pra sempre semana passada",
    "dispenso propaganda de vez semana retrasada",
    "não me liguem pra sempre mês retrasado",
    "me removam da lista de vez ano retrasado",
    "zero desconto totalmente mês passado",
    "sem ligação pra sempre ano passado",
    "não me mandem mensagem de vez semana retrasada",
    // último/última pedido/entrega/compra em todos os slots
    "zero desconto de vez do último pedido",
    "dispenso propaganda da última compra",
    "última entrega parem de me ligar de vez",
    "não me mandem mensagem da última entrega pra sempre",
    "me tirem da lista de vez da última compra",
    "apaguem meu número do último pedido",
    "não quero receber oferta pra sempre do último pedido",
    "sem mensagem totalmente da última entrega",
    "zero cupom de vez da última compra",
    "não conversem comigo pra sempre do último pedido",
    // dia da semana/feriado/véspera/aniversário/data comemorativa
    "não me liguem de vez no sábado",
    "zero cupom pra sempre na sexta",
    "dispenso propaganda totalmente de terça",
    "sem mensagem pra sempre quarta feira",
    "parem de me ligar de vez quinta-feira",
    "não me mandem mensagem pra sempre próximo domingo",
    "zero desconto de vez próxima segunda",
    "dispenso propaganda pra sempre último domingo",
    "sem ligação de vez na véspera",
    "zero cupom pra sempre na véspera do feriado",
    "dispenso propaganda totalmente no aniversário",
    "sem mensagem pra sempre em data comemorativa",
    "não me liguem de vez no natal",
    "zero desconto pra sempre final de semana",
    "dispenso propaganda de vez em dezembro",
    "zero cupom pra sempre dia das mães",
    "não me enviem mensagem totalmente no feriado",
    "me removam da lista de vez no domingo",
    // topicalizado com vírgula: qualificador puro antes/depois
    "essa semana, parem de me ligar de vez",
    "na coca, zero desconto de vez",
    "nessa semana, dispenso propaganda pra sempre",
    "no domingo, sem ligação pra sempre",
    "do último pedido, dispenso propaganda de vez",
    "parem de me ligar de vez, essa semana",
    "zero desconto de vez, na coca",
    "essa semana, por favor, parem de me ligar de vez",
    "no feriado, zero cupom pra sempre",
  ];

  it("opt-out reauditoria27: escopo segue sequência/link normal em texto, rajada, cooldown, link junto e cozinha/saiu", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of ESCOPO) {
      expect(querPedirDeVerdade(t), t).toBe(false);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
      expect(enviar(r.acoes)!.etapa, t).toBe(1);
      expect(enviar(r.acoes)!.texto, t).not.toBe(MENSAGEM_DESPEDIDA);
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(false);
      const tick = tickRajada(rajada.estado, T0 + 10 * MIN);
      expect(tick.responder, t).toBe(true);
      expect(tick.textoJunto, t).toBe(t);
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(temLink(cd.acoes), t).toBe(false);
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "conversa_encerrada_cooldown" }]);
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes, t).toContainEqual(
        { tipo: "avisar_atendente", motivo: "link_encurtado" });
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes), t).toBeUndefined();
      for (const status of ["cozinha", "saiu"] as const) {
        const coz = decidirResposta(em(status), { tipo: "texto", texto: t }, T0, op());
        expect(coz.acoes, `${status}: ${t}`).toEqual([
          { tipo: "avisar_atendente", motivo: "pergunta_em_andamento" },
          { tipo: "silencio", motivo: "pergunta_em_andamento" },
        ]);
        expect(temLink(coz.acoes), `${status}: ${t}`).toBe(false);
        expect(enviar(coz.acoes), `${status}: ${t}`).toBeUndefined();
      }
    }
  });

  it("opt-out reauditoria27: querer pedir junto vence com link e claro sem qualificador encerra", () => {
    for (const t of [
      "zero cupom pra sempre nesse ano, quero pedir",
      "dispenso propaganda de vez do último pedido, quero pedir",
      "sem ligação pra sempre no domingo, quero pedir uma pizza",
      "essa semana, parem de me ligar de vez, quero pedir",
      "zero desconto de vez, quero pedir",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(true);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
      expect(enviar(r.acoes)!.texto, t).not.toBe(MENSAGEM_DESPEDIDA);
    }
    // Claro sem qualificador continua encerrando — inclusive as
    // guardas da classe nova: nessa lista/nesse mailing não são
    // período, última vez não é último pedido, outro trecho com
    // negação decide sozinho ("hoje não").
    for (const t of [
      "zero cupom pra sempre",
      "dispenso propaganda de vez",
      "sem ligação pra sempre",
      "não me enviem mensagem totalmente",
      "me removam da lista pra sempre",
      "não me mantenham nessa lista de vez",
      "não me segurem nesse mailing pra sempre",
      "não quero meu nome nessa lista de vez",
      "não me liguem de vez, é a última vez que aviso",
      "não me liguem de vez, hoje não",
      "não quero mais saber de pizza",
      "nunca pensei em deixar meu nome aí",
      "não quero deixar meu nome aí",
    ]) {
      expect(ehDesistencia(t), t).toBe(true);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
    }
  });

  it("opt-out reauditoria27: de vez em quando, sem sinal, positivo, contrário e menores sem decisão não são desistência", () => {
    for (const t of [
      "não me liguem de vez em quando",
      "zero cupom pra sempre de vez em quando",
      "dispenso propaganda de vez em quando nessa semana",
      "pensei em deixar meu nome aí",
      "nunca pensei em deixar meu nome",
      "não quero deixar de autorizar meu nome aí",
      "nunca pensei em deixar meu login aí",
      "dispenso de vez meu nome",
      "zero desconto",
      // menores sem decisão continuam FORA, também com advérbio
      "dispenso meu login aí de vez",
      "sai da minha vida pra sempre",
      "some daqui de vez",
      "desaparece daqui de vez",
      "fecha conta de vez",
      "tranca meu cadastro aí de vez",
      "congela meu cadastro aí pra sempre",
      "para de mandar figurinha de vez",
      "para de mandar áudio pra sempre",
      "para de mandar vídeo de vez",
      "para de mandar foto de vez",
      "arquiva meu cadastro aí de vez",
      "não quero alugar de vez",
      "quem autorizou meu número de vez",
      "quem deu meu número pra sempre",
      "cala a boca de vez",
      "chega de vocês de vez",
      "cansei de vocês pra sempre",
      "para de vez",
      "não me apoquentem mais de vez",
      "não me apresentem mais nada de vez",
      "parem de me propor coisa de vez",
      "não me exasperem mais de vez",
      "não tolero ser enervado de vez",
    ]) {
      expect(ehDesistencia(t), t).toBe(false);
    }
  });
});

describe("reauditoria 28: limitador/hora do dia/período/naquela/seguinte/atual/item/festa-data/penúltimo/situação e guarda deixar contato/telefone", () => {
  const s0 = () => criarSessao("55999990000");
  const em = (statusPedido: "cozinha" | "saiu"): SessaoConversa =>
    ({ ...criarSessao("55999990000"), statusPedido, etapaEnviada: 3, ultimaAtividadeMs: T0 });
  // Exatas da reauditoria 28 + vizinhas da mesma classe por
  // construção: limitador temporário (por enquanto/por ora/por
  // agora/no momento/temporariamente), hora do dia (de
  // madrugada/manhã/tarde/noite, à noite), período nomeado
  // (quinzena/trimestre/semestre/período/época/temporada),
  // naquela/seguinte/atual/nesses dias, item qualquer após
  // preposição em slot de desconto/cupom/oferta/mensagem
  // (na maionese e vizinhos, sem lista fechada), feriadão/mês
  // nomeado solto/dia 25, penúltimo pedido/entrega/compra,
  // situação (de férias/no trabalho/viajando) e primeira semana
  // — com/sem advérbio (de vez/pra sempre/para sempre/de uma vez
  // por todas/totalmente), antes ou depois dele e topicalizado.
  // Escopo NÃO é desistência: sequência/link normal nos 5 caminhos.
  const ESCOPO = [
    // exatas que vazavam na reauditoria 28
    "sem ligação de vez por enquanto",
    "parem de me ligar pra sempre por ora",
    "zero cupom pra sempre de madrugada",
    "sem ligação pra sempre de manhã",
    "sem mensagem totalmente nessa quinzena",
    "não me mandem mensagem pra sempre nesse período",
    "me removam da lista de vez naquela semana",
    "zero cupom de vez mês seguinte",
    "sem mensagem pra sempre nesses dias",
    "sem desconto pra sempre na maionese",
    "sem mensagem totalmente no feriadão",
    "sem ligação pra sempre dezembro",
    "não me enviem mensagem pra sempre do penúltimo pedido",
    "sem mensagem pra sempre de férias",
    "zero cupom pra sempre no trabalho",
    "dispenso propaganda totalmente na primeira semana",
    // limitador temporário em todos os slots/posições
    "não conversem comigo totalmente por agora",
    "por enquanto, parem de me ligar de vez",
    "parem de me ligar de vez, por enquanto",
    "por enquanto zero cupom pra sempre",
    "sem ligação pra sempre no momento",
    "dispenso propaganda de vez temporariamente",
    "zero desconto para sempre provisoriamente",
    "me removam da lista pra sempre por ora",
    "não me liguem de uma vez por todas por enquanto",
    "por ora, sem mensagem totalmente",
    // hora do dia
    "sem ligação de madrugada",
    "dispenso propaganda totalmente à noite",
    "não me enviem mensagem de vez durante a noite",
    "zero desconto totalmente nessa noite",
    "dispenso propaganda de vez nesta manhã",
    "de madrugada, sem ligação pra sempre",
    "sem ligação totalmente, de manhã",
    "de madrugada sem ligação pra sempre",
    "zero cupom pra sempre de tarde",
    "não me mandem mensagem pra sempre pela manhã",
    // período nomeado / naquela / seguinte / atual / nesses dias
    "zero desconto pra sempre nesse trimestre",
    "dispenso propaganda de vez nesse semestre",
    "me removam da lista totalmente nessa época",
    "zero cupom pra sempre nessa temporada",
    "não conversem comigo pra sempre naquele mês",
    "zero desconto totalmente naquele ano",
    "dispenso propaganda pra sempre semana seguinte",
    "não me enviem mensagem pra sempre ano seguinte",
    "dispenso propaganda pra sempre semana atual",
    "sem mensagem pra sempre naquela quinzena",
    "zero cupom de vez nesse bimestre",
    "dispenso propaganda totalmente nessa fase",
    // item qualquer após preposição (sem lista fechada)
    "não quero receber oferta pra sempre de morango",
    "sem desconto de vez no ketchup",
    "zero cupom totalmente na mostarda",
    "dispenso propaganda pra sempre na lasanha",
    "sem mensagem de vez na esfirra",
    "não me mandem oferta pra sempre de salada",
    "na maionese, sem desconto pra sempre",
    "sem desconto pra sempre, na maionese",
    // festa/data/mês solto
    "sem mensagem totalmente no são joão",
    "zero desconto de vez janeiro",
    "não me mandem mensagem pra sempre no dia 25",
    "dispenso propaganda de vez, no feriadão",
    "sem ligação pra sempre na festa junina",
    "zero cupom totalmente no halloween",
    "dispenso propaganda pra sempre fevereiro",
    // penúltimo / situação / ordinal
    "me removam da lista de vez da penúltima entrega",
    "do penúltimo pedido, sem mensagem totalmente",
    "zero cupom pra sempre da penúltima compra",
    "sem mensagem pra sempre em férias",
    "zero cupom pra sempre no expediente",
    "não conversem comigo de vez viajando",
    "dispenso propaganda totalmente na segunda semana",
    "sem mensagem pra sempre na primeira quinzena",
    "no trabalho, zero cupom pra sempre",
    "de férias, sem mensagem pra sempre",
  ];

  it("opt-out reauditoria28: escopo segue sequência/link normal em texto, rajada, cooldown, link junto e cozinha/saiu", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of ESCOPO) {
      expect(querPedirDeVerdade(t), t).toBe(false);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
      expect(enviar(r.acoes)!.etapa, t).toBe(1);
      expect(enviar(r.acoes)!.texto, t).not.toBe(MENSAGEM_DESPEDIDA);
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(false);
      const tick = tickRajada(rajada.estado, T0 + 10 * MIN);
      expect(tick.responder, t).toBe(true);
      expect(tick.textoJunto, t).toBe(t);
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(temLink(cd.acoes), t).toBe(false);
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "conversa_encerrada_cooldown" }]);
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes, t).toContainEqual(
        { tipo: "avisar_atendente", motivo: "link_encurtado" });
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes), t).toBeUndefined();
      for (const status of ["cozinha", "saiu"] as const) {
        const coz = decidirResposta(em(status), { tipo: "texto", texto: t }, T0, op());
        expect(coz.acoes, `${status}: ${t}`).toEqual([
          { tipo: "avisar_atendente", motivo: "pergunta_em_andamento" },
          { tipo: "silencio", motivo: "pergunta_em_andamento" },
        ]);
        expect(temLink(coz.acoes), `${status}: ${t}`).toBe(false);
        expect(enviar(coz.acoes), `${status}: ${t}`).toBeUndefined();
      }
    }
  });

  it("opt-out reauditoria28: querer pedir junto vence com link e claro sem qualificador encerra", () => {
    for (const t of [
      "sem ligação de vez por enquanto, quero pedir",
      "sem desconto pra sempre na maionese, quero pedir uma pizza",
      "zero cupom pra sempre no trabalho, quero pedir",
      "por enquanto, parem de me ligar de vez, quero pedir",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(true);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
      expect(enviar(r.acoes)!.texto, t).not.toBe(MENSAGEM_DESPEDIDA);
    }
    // Claro sem qualificador continua encerrando — inclusive as
    // guardas da classe: nessa lista/nesse mailing não são
    // período, última vez não é penúltimo/último pedido, saber/
    // interesse genérico e deixar contato/telefone claro.
    for (const t of [
      "zero cupom pra sempre",
      "sem ligação pra sempre",
      "não me mantenham nessa lista de vez",
      "não me segurem nesse mailing pra sempre",
      "não me liguem de vez, é a última vez que aviso",
      "não quero mais saber de pizza",
      "sem interesse em pizza",
      "não quero deixar meu contato aí",
      "nunca pensei em deixar meu contato aí",
      "jamais pensei em deixar meu contato aí",
      "não quero deixar meu telefone aí de vez",
      "não me mandem mensagem de jeito nenhum",
      "sem mensagem de vocês de vez",
      "não quero receber oferta de vocês pra sempre",
    ]) {
      expect(ehDesistencia(t), t).toBe(true);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
    }
  });

  it("opt-out reauditoria28: guarda deixar contato/telefone, de vez em quando e menores sem decisão não são desistência", () => {
    for (const t of [
      // positivo/sem sinal do deixar também com contato/telefone
      "pensei em deixar meu contato aí",
      "pensei em deixar meu contato com vocês",
      "jamais pensei em deixar meu contato",
      "nunca pensei em deixar meu contato",
      "pensei em deixar meu telefone aí",
      "jamais pensei em deixar meu telefone",
      "quero deixar meu contato aí",
      "vou deixar meu telefone aí",
      // guardas do deixar já estabelecidas
      "pensei em deixar meu nome aí",
      "nunca pensei em deixar meu nome",
      "não quero deixar de autorizar meu nome aí",
      "não vou deixar de aceitar meu contato aí",
      "nunca pensei em deixar meu login aí",
      // de vez em quando continua quebrando
      "não me liguem de vez em quando",
      "zero cupom pra sempre de vez em quando",
      // menores sem decisão continuam FORA, também com advérbio
      "dispenso meu login aí de vez",
      "sai da minha vida pra sempre",
      "some daqui de vez",
      "desaparece daqui de vez",
      "fecha conta de vez",
      "tranca meu cadastro aí de vez",
      "congela meu cadastro aí pra sempre",
      "para de mandar figurinha de vez",
      "para de mandar áudio pra sempre",
      "para de mandar vídeo de vez",
      "para de mandar foto de vez",
      "arquiva meu cadastro aí de vez",
      "não quero alugar de vez",
      "quem autorizou meu número de vez",
      "quem deu meu número pra sempre",
      "cala a boca de vez",
      "chega de vocês de vez",
      "cansei de vocês pra sempre",
      "para de vez",
      "não me apoquentem mais de vez",
      "não me apresentem mais nada de vez",
      "parem de me propor coisa de vez",
      "não me exasperem mais de vez",
      "não tolero ser enervado de vez",
    ]) {
      expect(ehDesistencia(t), t).toBe(false);
    }
  });
});

describe("reauditoria 29: duração/até, período demonstrativo, terceiro qualquer, gerúndio de situação, daqui a X e ao entardecer", () => {
  const s0 = () => criarSessao("55999990000");
  const em = (statusPedido: "cozinha" | "saiu"): SessaoConversa =>
    ({ ...criarSessao("55999990000"), statusPedido, etapaEnviada: 3, ultimaAtividadeMs: T0 });
  // Exatas que vazavam na reauditoria 29 (sonda principal + onda
  // 2) + vizinhas da mesma classe por construção: limitador de
  // duração/até (por uns dias/algumas semanas/tempo limitado,
  // durante uns dias, até eu voltar/avisar/segunda ordem/novo
  // aviso/lá), período demonstrativo fora da lista (nesse
  // verão/inverno/ciclo/etapa/estação/quadrimestre/semestre/
  // natal), terceiro fora da lista de papéis (pro gerente/
  // chefe/síndico, pra namorada/babá/secretária/diarista — sem
  // lista fechada), gerúndio de situação (dormindo/trabalhando/
  // estudando/descansando/comendo), daqui a X e ao entardecer/
  // amanhecer/anoitecer — com/sem advérbio (de vez/pra sempre/
  // totalmente), antes ou depois dele e topicalizado.
  // Escopo NÃO é desistência: sequência/link normal nos 5 caminhos.
  const ESCOPO = [
    // duração/até — exatas da reauditoria 29
    "sem ligação pra sempre por uns dias",
    "parem de me ligar de vez por algumas semanas",
    "não me mandem mensagem totalmente durante uns dias",
    "dispenso propaganda de vez até eu voltar",
    "sem mensagem pra sempre até eu avisar",
    "me removam da lista de vez por dois dias",
    "não conversem comigo pra sempre durante duas semanas",
    "sem ligação de vez por 15 dias",
    "zero desconto totalmente por uns meses",
    "pra sempre sem ligação por uns dias",
    "sem ligação por uns dias",
    "sem mensagem de vez por três dias",
    "zero desconto pra sempre por algumas horas",
    "dispenso propaganda totalmente por vários dias",
    "me removam da lista de vez durante um mês",
    "sem ligação totalmente até eu chegar",
    "zero cupom de vez até segunda ordem",
    "não conversem comigo pra sempre até eu pedir",
    "sem mensagem totalmente por tempo limitado",
    "dispenso oferta pra sempre por poucos dias",
    "sem ligação de vez por um tempo",
    "sem mensagem pra sempre por alguns dias",
    "zero cupom totalmente por alguns meses",
    "sem ligação de vez até novo aviso",
    "sem mensagem pra sempre até lá",
    "por uns dias, sem ligação pra sempre",
    "durante uns dias, sem ligação pra sempre",
    "até eu voltar, sem ligação pra sempre",
    "sem ligação pra sempre, até eu voltar",
    "totalmente sem ligação por uns dias",
    "não me liguem de vez por uns dias",
    "não me mandem mensagem de vez até novo aviso",
    // período demonstrativo fora da lista — exatas
    "sem ligação pra sempre nesse verão",
    "zero cupom de vez nesse inverno",
    "dispenso propaganda totalmente nessa primavera",
    "não me mandem mensagem pra sempre nesse outono",
    "sem mensagem de vez nesse quadrimestre",
    "me removam da lista pra sempre nesse ciclo",
    "zero desconto totalmente nessa etapa",
    "dispenso propaganda pra sempre nessa estação",
    "nesse verão, sem ligação pra sempre",
    "zero cupom pra sempre, nesse inverno",
    "nesse ciclo, sem ligação pra sempre",
    "nessa etapa, zero desconto de vez",
    "zero desconto de vez nessa fase",
    "sem ligação pra sempre nesse semestre",
    "zero cupom totalmente nesse trimestre",
    "sem mensagem de vez nesse natal",
    "dispenso propaganda pra sempre nesse ano novo",
    "pra sempre sem ligação nesse verão",
    "sem ligação nesse verão",
    "sem ligação pra sempre, nesse verão",
    "parem de me ligar pra sempre nesse verão",
    "sem desconto pra sempre nesse ciclo",
    // terceiro qualquer após pro/pra/para — exatas
    "sem mensagem de vez pro gerente",
    "sem ligação totalmente pra namorada",
    "zero desconto de vez pro chefe",
    "não enviem mensagem pra sempre pra secretária",
    "sem mensagem de vez pro síndico",
    "sem ligação pra sempre pra babá",
    "zero cupom totalmente pro professor",
    "dispenso propaganda de vez pra diarista",
    "pro gerente, sem mensagem de vez",
    "pra namorada, sem ligação totalmente",
    "de vez sem mensagem pro gerente",
    "sem mensagem pro gerente",
    "sem mensagem de vez, pro gerente",
    "zero desconto de vez pra namorada",
    // gerúndio de situação — exatas
    "sem ligação de vez dormindo",
    "dispenso propaganda totalmente trabalhando",
    "sem ligação de vez descansando",
    "dispenso propaganda pra sempre estudando",
    "zero cupom totalmente cozinhando",
    "dormindo, sem ligação de vez",
    "sem ligação de vez comendo",
    "sem ligação dormindo",
    "sem ligação de vez, dormindo",
    "trabalhando, dispenso propaganda totalmente",
    "não conversem comigo totalmente estudando",
    "não enviem propaganda pra sempre descansando",
    // daqui a X / anteontem / ao entardecer — exatas
    "sem ligação de vez daqui a uma semana",
    "zero cupom pra sempre anteontem",
    "me removam da lista totalmente ao entardecer",
    "sem ligação de vez daqui a três dias",
    "zero cupom pra sempre daqui a um mês",
    "sem mensagem totalmente daqui a pouco",
    "me removam da lista de vez ao amanhecer",
    "sem mensagem pra sempre daqui a dias",
    "zero cupom de vez daqui a um ano",
    "zero cupom de vez ao anoitecer",
    "sem ligação daqui a uma semana",
    "sem ligação ao entardecer",
    "sem ligação até eu voltar",
    "sem ligação de vez, daqui a uma semana",
    "sem ligação totalmente, ao entardecer",
    "daqui a uma semana, sem ligação de vez",
    "ao entardecer, me removam da lista totalmente",
    "me removam da lista pra sempre daqui a um mês",
    "dispenso propaganda de vez ao anoitecer",
    "cuidando das crianças, sem ligação de vez",
    "sem ligação pra sempre, assistindo tv",
    "anteontem, sem ligação de vez",
    "sem ligação pra sempre, anteontem",
  ];

  it("opt-out reauditoria29: escopo segue sequência/link normal em texto, rajada, cooldown, link junto e cozinha/saiu", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of ESCOPO) {
      expect(querPedirDeVerdade(t), t).toBe(false);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
      expect(enviar(r.acoes)!.etapa, t).toBe(1);
      expect(enviar(r.acoes)!.texto, t).not.toBe(MENSAGEM_DESPEDIDA);
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(false);
      const tick = tickRajada(rajada.estado, T0 + 10 * MIN);
      expect(tick.responder, t).toBe(true);
      expect(tick.textoJunto, t).toBe(t);
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(temLink(cd.acoes), t).toBe(false);
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "conversa_encerrada_cooldown" }]);
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes, t).toContainEqual(
        { tipo: "avisar_atendente", motivo: "link_encurtado" });
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes), t).toBeUndefined();
      for (const status of ["cozinha", "saiu"] as const) {
        const coz = decidirResposta(em(status), { tipo: "texto", texto: t }, T0, op());
        expect(coz.acoes, `${status}: ${t}`).toEqual([
          { tipo: "avisar_atendente", motivo: "pergunta_em_andamento" },
          { tipo: "silencio", motivo: "pergunta_em_andamento" },
        ]);
        expect(temLink(coz.acoes), `${status}: ${t}`).toBe(false);
        expect(enviar(coz.acoes), `${status}: ${t}`).toBeUndefined();
      }
    }
  });

  it("opt-out reauditoria29: querer pedir junto vence com link e claro sem qualificador encerra", () => {
    for (const t of [
      "sem ligação por uns dias, quero pedir",
      "sem mensagem pro gerente, quero pedir",
      "sem ligação dormindo, quero pedir",
      "nesse verão, sem ligação pra sempre, quero pedir uma pizza",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(true);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
      expect(enviar(r.acoes)!.texto, t).not.toBe(MENSAGEM_DESPEDIDA);
    }
    // Claro sem qualificador continua encerrando — inclusive as
    // guardas da classe: nessa lista/nesse mailing não são
    // período, pra mim/com vocês e pro meu celular/whatsapp não
    // são terceiro, última vez, boa noite, saber/interesse
    // genérico, de jeito nenhum, deixar contato/telefone claro,
    // gerúndio do próprio opt-out (insistindo/ligando), por
    // completo/por aqui/opto por, despedida até logo em trecho
    // separado, daqui pra frente e chegou ao fim/limite.
    // Menores registrados sem decisão, não mexidos: tira meu
    // login aí de vez, some do meu celular de vez e para com
    // isso de vez continuam encerrando como já estavam.
    for (const t of [
      "zero cupom pra sempre",
      "sem ligação de vez",
      "não me mantenham nessa lista de vez",
      "não me segurem nesse mailing pra sempre",
      "não me liguem de vez, é a última vez que aviso",
      "boa noite, sem ligação pra sempre",
      "sem ligação pra sempre, boa noite",
      "não quero mais saber de pizza",
      "sem interesse em desconto",
      "não quero saber de cupom",
      "não me mandem mensagem de jeito nenhum",
      "não dispara mais mensagem pra mim",
      "cessem as mensagens pra mim de vez",
      "recuso meu cadastro com vocês",
      "não mandem mensagem pro meu celular de vez",
      "não mandem mensagem pro meu whatsapp pra sempre",
      "sem mensagem pra mim de vez",
      "não liguem pra mim de vez",
      "não liguem pra ninguém de vez",
      "chega desse marketing de vez",
      "para de insistir comigo desse jeito de vez",
      "não quero meu nome nessa lista de vez",
      "quero sair dessa lista de vez",
      "não fica insistindo comigo de vez",
      "para de ficar insistindo comigo pra sempre",
      "não quero esse número me ligando de vez",
      "não quero deixar meu contato aí",
      "nunca pensei em deixar meu contato aí",
      "não quero deixar meu telefone aí de vez",
      "não me liguem de uma vez por todas",
      "dispenso por completo meu nome aí",
      "encerra nossa conversa por aqui de vez",
      "opto por não receber mensagens de vez",
      "sem ligação pra sempre, até logo",
      "sem ligação de vez, até mais",
      "não me liguem daqui pra frente de vez",
      "sem ligação daqui pra frente pra sempre",
      "minha paciência chegou ao fim com vocês de vez",
      "minha paciência chegou ao limite de vez",
      "está perdendo uma cliente",
      "minha paciência está esgotada",
      // menores registrados sem decisão, não mexidos
      "tira meu login aí de vez",
      "some do meu celular de vez",
      "para com isso de vez",
    ]) {
      expect(ehDesistencia(t), t).toBe(true);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
    }
  });

  it("opt-out reauditoria29: de vez em quando, guardas do deixar e menores sem decisão não são desistência", () => {
    for (const t of [
      // de vez em quando continua quebrando
      "não me liguem de vez em quando",
      "zero cupom pra sempre de vez em quando",
      // guardas do deixar nome/contato/telefone
      "pensei em deixar meu contato aí",
      "quero deixar meu contato aí pra sempre",
      "não vou deixar de passar meu contato aí",
      "pensei em deixar meu nome aí",
      "nunca pensei em deixar meu login aí",
      // menores sem decisão continuam FORA, também com advérbio
      "dispenso meu login aí de vez",
      "sai da minha vida pra sempre",
      "some daqui de vez",
      "desaparece daqui pra sempre",
      "fecha conta de vez",
      "tranca meu cadastro aí de vez",
      "congela meu cadastro aí pra sempre",
      "para de mandar figurinha de vez",
      "para de mandar áudio pra sempre",
      "arquiva meu cadastro aí de vez",
      "não quero alugar de vez",
      "quem autorizou meu número de vez",
      "quem deu meu número pra sempre",
      "cala a boca de vez",
      "chega de vocês de vez",
      "cansei de vocês pra sempre",
      "para de vez",
      "não me apoquentem mais de vez",
      "não me apresentem mais nada de vez",
      "parem de me propor coisa de vez",
      "não me exasperem mais de vez",
      "não tolero ser enervado de vez",
      "zero cupom eternamente",
    ]) {
      expect(ehDesistencia(t), t).toBe(false);
    }
  });
});

describe("reauditoria 30: fração, crase, fazendo+objeto, daqui sem a, só+temporal, enquanto+negação, antes/depois topicalizado, saber/interesse item qualquer e zero+permanentemente", () => {
  const s0 = () => criarSessao("55999990000");
  const em = (statusPedido: "cozinha" | "saiu"): SessaoConversa =>
    ({ ...criarSessao("55999990000"), statusPedido, etapaEnviada: 3, ultimaAtividadeMs: T0 });
  // Exatas da reauditoria 30 (sonda principal + onda 2) + vizinhas
  // da mesma classe por construção — escopo NÃO encerra em nenhum
  // slot, com/sem advérbio (de vez/pra sempre/totalmente), antes
  // ou depois dele e topicalizado: duração com fração meia/meio,
  // terceiro com crase à/ao qualquer, gerúndio fazendo + objeto
  // qualquer, daqui sem "a", só/somente/apenas + temporal,
  // enquanto + cláusula qualquer e antes/depois + complemento
  // topicalizado (e sem topicalizar).
  const ESCOPO = [
    // 1. duração com fração — exatas e vizinhas
    "dispenso propaganda totalmente por meia hora",
    "sem ligação de vez por meia hora",
    "zero cupom pra sempre por meio dia",
    "dispenso oferta totalmente por meio mês",
    "sem mensagem pra sempre por meia semana",
    "zero desconto de vez durante meia hora",
    "sem ligação totalmente durante meio dia",
    "por meia hora, sem ligação pra sempre",
    "sem ligação pra sempre, por meia hora",
    "totalmente sem ligação por meia hora",
    "sem ligação por meia hora",
    "não me liguem de vez por meio dia",
    "me removam da lista pra sempre por meia semana",
    "zero cupom totalmente durante meio mês",
    "durante meia hora, zero cupom de vez",
    "sem mensagem de vez por meio período",
    // 2. terceiro com crase à/ao qualquer — exatas e vizinhas
    "sem ligação pra sempre à gerente",
    "sem mensagem de vez à namorada",
    "zero cupom totalmente à secretária",
    "dispenso propaganda pra sempre à babá",
    "sem ligação de vez ao gerente",
    "sem mensagem totalmente ao chefe",
    "zero desconto pra sempre à diarista",
    "não enviem mensagem de vez à entregadora",
    "à gerente, sem ligação pra sempre",
    "sem ligação pra sempre, à namorada",
    "ao chefe, zero cupom de vez",
    "totalmente sem mensagem à secretária",
    "sem ligação à gerente",
    "sem mensagem de vez à minha gerente",
    // 3. gerúndio fazendo + objeto qualquer — exatas e vizinhas
    "dispenso propaganda totalmente fazendo comida",
    "sem ligação de vez fazendo bolo",
    "zero cupom pra sempre fazendo faxina",
    "sem mensagem totalmente fazendo compras",
    "dispenso oferta de vez fazendo almoço",
    "fazendo comida, sem ligação pra sempre",
    "sem ligação pra sempre, fazendo bolo",
    "totalmente dispenso propaganda fazendo faxina",
    "sem ligação fazendo comida",
    "não me liguem de vez fazendo exercício",
    "zero desconto totalmente fazendo a comida",
    "me removam da lista pra sempre fazendo um bolo",
    // 4. daqui sem "a" — exatas e vizinhas
    "daqui uns dias, sem ligação pra sempre",
    "daqui um mês, zero cupom de vez",
    "daqui uma semana, sem mensagem totalmente",
    "daqui uns minutos, dispenso propaganda pra sempre",
    "daqui poucos dias, sem ligação de vez",
    "sem ligação pra sempre, daqui uns dias",
    "sem ligação pra sempre daqui uns dias",
    "zero cupom de vez daqui um mês",
    "totalmente sem ligação daqui uma semana",
    "sem ligação daqui uns dias",
    "daqui meia hora, sem ligação de vez",
    "sem mensagem totalmente daqui poucos dias",
    // 5. só/somente/apenas + temporal — exatas e vizinhas
    "zero cupom pra sempre só agora",
    "só hoje, sem ligação pra sempre",
    "só agora, zero cupom de vez",
    "sem mensagem de vez só agora",
    "só amanhã, sem ligação totalmente",
    "sem ligação pra sempre, só hoje",
    "totalmente sem ligação só agora",
    "sem ligação só agora",
    "zero desconto pra sempre só nessa semana",
    "só nessa semana, zero desconto de vez",
    "sem mensagem totalmente somente agora",
    "apenas hoje, sem ligação pra sempre",
    "sem ligação de vez só depois",
    // 6. enquanto + cláusula qualquer — exatas e vizinhas
    "sem mensagem pra sempre enquanto eu não voltar",
    "sem ligação de vez enquanto eu não chegar",
    "zero cupom totalmente enquanto não avisar",
    "dispenso propaganda pra sempre enquanto eu não pedir",
    "enquanto eu não voltar, sem ligação pra sempre",
    "sem ligação pra sempre, enquanto eu não chegar",
    "totalmente sem mensagem enquanto não avisar",
    "sem ligação enquanto eu não voltar",
    "não me liguem de vez enquanto estiver trabalhando",
    "zero desconto totalmente enquanto isso",
    // 7. antes/depois + complemento topicalizado — exatas e vizinhas
    "antes do almoço, sem ligação de vez",
    "depois do almoço, sem ligação pra sempre",
    "antes do jantar, zero cupom totalmente",
    "antes das seis, sem mensagem de vez",
    "antes de almoçar, dispenso propaganda pra sempre",
    "depois da janta, sem ligação totalmente",
    "antes da entrega, zero desconto de vez",
    "sem ligação de vez, antes do almoço",
    "sem ligação de vez antes do almoço",
    "zero cupom pra sempre depois da entrega",
    "totalmente antes do almoço, sem ligação pra sempre",
    "depois que eu voltar, sem ligação de vez",
  ];

  it("opt-out reauditoria30: escopo segue sequência/link normal em texto, rajada, cooldown, link junto e cozinha/saiu", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of ESCOPO) {
      expect(querPedirDeVerdade(t), t).toBe(false);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
      expect(enviar(r.acoes)!.etapa, t).toBe(1);
      expect(enviar(r.acoes)!.texto, t).not.toBe(MENSAGEM_DESPEDIDA);
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(false);
      const tick = tickRajada(rajada.estado, T0 + 10 * MIN);
      expect(tick.responder, t).toBe(true);
      expect(tick.textoJunto, t).toBe(t);
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(temLink(cd.acoes), t).toBe(false);
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "conversa_encerrada_cooldown" }]);
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes, t).toContainEqual(
        { tipo: "avisar_atendente", motivo: "link_encurtado" });
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes), t).toBeUndefined();
      for (const status of ["cozinha", "saiu"] as const) {
        const coz = decidirResposta(em(status), { tipo: "texto", texto: t }, T0, op());
        expect(coz.acoes, `${status}: ${t}`).toEqual([
          { tipo: "avisar_atendente", motivo: "pergunta_em_andamento" },
          { tipo: "silencio", motivo: "pergunta_em_andamento" },
        ]);
        expect(temLink(coz.acoes), `${status}: ${t}`).toBe(false);
        expect(enviar(coz.acoes), `${status}: ${t}`).toBeUndefined();
      }
    }
  });

  it("opt-out reauditoria30: saber/interesse de item qualquer e zero+item+permanentemente/definitivamente encerram nos 5 caminhos", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of [
      // 8. saber/interesse de item qualquer — exatas e vizinhas
      // (sem lista fechada de item promocional)
      "não quero saber de brinde",
      "não quero saber de combo",
      "não quero saber de brinde de vez",
      "não quero mais saber de brinde",
      "sem interesse em brinde",
      "não tenho interesse em brinde",
      "sem interesse em combo pra sempre",
      "não quero saber de voucher totalmente",
      "sem interesse em cashback de vez",
      "não quero mais saber de amostra",
      "zero interesse em brinde de vez",
      "interesse zero em combo pra sempre",
      // 9. zero + item + permanentemente/definitivamente — exatas
      // e vizinhas (mesma construção do de vez/pra sempre)
      "zero oferta permanentemente",
      "zero cupom permanentemente",
      "zero desconto permanentemente",
      "zero oferta definitivamente",
      "zero cupom definitivamente",
      "zero desconto definitivamente",
      "permanentemente zero oferta",
      "zero propaganda permanentemente",
      "zero mensagem permanentemente",
    ]) {
      expect(ehDesistencia(t), t).toBe(true);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "desistencia_ja_encerrada" }]);
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes.some((a) => a.tipo === "avisar_atendente"), t).toBe(true);
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(true);
      expect(enviar(rajada.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      expect(tickRajada(rajada.estado, T0 + 10 * MIN).responder, t).toBe(false);
      for (const status of ["cozinha", "saiu"] as const) {
        const coz = decidirResposta(em(status), { tipo: "texto", texto: t }, T0, op());
        expect(coz.acoes, `${status}: ${t}`).toContainEqual(
          { tipo: "avisar_atendente", motivo: "cancelar_pedido_em_andamento", urgente: true });
        expect(temLink(coz.acoes), `${status}: ${t}`).toBe(false);
        expect(enviar(coz.acoes), `${status}: ${t}`).toBeUndefined();
      }
    }
  });

  it("opt-out reauditoria30: querer pedir junto vence com link e claro sem qualificador encerra com as guardas da classe", () => {
    for (const t of [
      "sem ligação por meia hora, quero pedir",
      "sem mensagem à gerente, quero pedir",
      "dispenso propaganda fazendo comida, quero pedir uma pizza",
      "daqui uns dias, sem ligação pra sempre, quero pedir",
      "só hoje, sem ligação pra sempre, quero pedir",
      "antes do almoço, sem ligação de vez, quero pedir",
      "não quero saber de brinde, quero pedir pizza",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(true);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
      expect(enviar(r.acoes)!.texto, t).not.toBe(MENSAGEM_DESPEDIDA);
    }
    // Claro sem qualificador continua encerrando — inclusive as
    // guardas da classe: nessa lista/nesse mailing, última vez,
    // boa noite, saber/interesse genérico, de jeito nenhum, por
    // favor, até mais/logo, daqui pra frente, pra mim/ninguém,
    // fazendo + objeto de opt-out e a + objeto/alvo já
    // estabelecido. Menores registrados sem decisão, não mexidos.
    for (const t of [
      "zero cupom pra sempre",
      "sem ligação de vez",
      "não me mantenham nessa lista de vez",
      "não me segurem nesse mailing pra sempre",
      "não me liguem de vez, é a última vez que aviso",
      "boa noite, sem ligação pra sempre",
      "não quero mais saber de pizza",
      "sem interesse em desconto",
      "não quero saber de cupom",
      "não me mandem mensagem de jeito nenhum",
      "sem ligação pra sempre, por favor",
      "sem ligação de vez, até mais",
      "sem ligação pra sempre, até logo",
      "não me liguem daqui pra frente de vez",
      "sem mensagem pra mim de vez",
      "não liguem pra ninguém de vez",
      "para de ficar fazendo propaganda de vez",
      "dispenso a propaganda totalmente",
      "encerra a conversa de vez",
      "não quero deixar meu contato aí",
      "nunca pensei em deixar meu contato aí",
      // menores registrados sem decisão, não mexidos
      "tira meu login aí de vez",
      "some do meu celular de vez",
      "para com isso de vez",
    ]) {
      expect(ehDesistencia(t), t).toBe(true);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
    }
  });

  it("opt-out reauditoria30: de vez em quando, guardas do deixar, saber de item de comida/terceiro e menores sem decisão não são desistência", () => {
    for (const t of [
      // de vez em quando continua quebrando
      "não me liguem de vez em quando",
      "zero cupom pra sempre de vez em quando",
      // guardas do deixar nome/contato/telefone
      "pensei em deixar meu contato aí",
      "quero deixar meu contato aí pra sempre",
      "pensei em deixar meu nome aí",
      // saber/interesse de item de comida ou de terceiro segue
      // escopo (item promocional qualquer encerra, comida não)
      "não quero saber de coca",
      "sem interesse na coca",
      "não tenho interesse em coca",
      "não quero saber de esfirra de vez",
      "sem interesse em suco pra sempre",
      "não quero saber do motoboy",
      "sem interesse em figurinha de vez",
      "não quero saber de áudio pra sempre",
      // menores sem decisão continuam FORA, também com advérbio
      "dispenso meu login aí de vez",
      "sai da minha vida pra sempre",
      "some daqui de vez",
      "fecha conta de vez",
      "tranca meu cadastro aí de vez",
      "congela meu cadastro aí pra sempre",
      "para de mandar figurinha de vez",
      "para de mandar áudio pra sempre",
      "arquiva meu cadastro aí de vez",
      "não quero alugar de vez",
      "quem autorizou meu número de vez",
      "cala a boca de vez",
      "chega de vocês de vez",
      "cansei de vocês pra sempre",
      "para de vez",
      "não me apoquentem mais de vez",
      "não me apresentem mais nada de vez",
      "parem de me propor coisa de vez",
      "não me exasperem mais de vez",
      "não tolero ser enervado de vez",
      // eternamente: menor inconsistente registrado, sem decisão
      // (zero cupom eternamente fora; não mexido nesta correção)
      "zero cupom eternamente",
    ]) {
      expect(ehDesistencia(t), t).toBe(false);
    }
  });
});

describe("reauditoria 31: zero+item qualquer+advérbio definitivo e não mandem/enviem pra mim/ninguém sem objeto", () => {
  const s0 = () => criarSessao("55999990000");
  const em = (statusPedido: "cozinha" | "saiu"): SessaoConversa =>
    ({ ...criarSessao("55999990000"), statusPedido, etapaEnviada: 3, ultimaAtividadeMs: T0 });
  // Exatas da reauditoria 31 (sonda principal + onda 2) + vizinhas
  // da mesma classe por construção — claro NÃO encerrava e recebe
  // link: zero + item qualquer (sem lista fechada, mesma abertura
  // do saber/interesse) + advérbio definitivo em qualquer posição
  // do trecho, e não mandem/enviem/manda/envia + pra mim/ninguém
  // sem objeto, com ou sem advérbio (sinal pra mim/ninguém em
  // todos os verbos de envio).
  const CLARO = [
    // 1. zero + item qualquer + advérbio — exatas e onda 2
    "zero brinde permanentemente",
    "zero voucher definitivamente",
    "zero clube permanentemente",
    "zero rifa definitivamente",
    "zero selo de vez",
    "zero cashback pra sempre",
    "zero adesivo totalmente",
    "zero chaveiro permanentemente",
    "zero amostra definitivamente",
    "zero vale de vez",
    "zero pontos pra sempre",
    "zero clube de vez",
    "zero rifa pra sempre",
    "zero brinde totalmente",
    "zero voucher de vez",
    "zero brinde de vez",
    "zero clube pra sempre",
    // advérbio em qualquer posição do trecho e mesmo slot
    // nenhum/nenhuma e item + zero
    "permanentemente zero brinde",
    "zero totalmente voucher",
    "definitivamente zero clube",
    "zero rifa de uma vez por todas",
    "nenhum brinde de vez",
    "nenhuma rifa pra sempre",
    "brinde zero de vez",
    "voucher zero pra sempre",
    "sorteio zero de vez",
    // rodízio: consistente com saber de rodízio, que já encerrava
    "zero rodízio de vez",
    // genérico já estabelecido no saber/interesse (pedido/
    // compra), mesmo slot zero
    "zero pedido totalmente",
    "zero compra de vez",
    // 2. não mandem/enviem pra mim/ninguém sem objeto — exatas
    // e vizinhas (verbo/alvo, com/sem advérbio)
    "não mandem pra ninguém de vez",
    "não enviem pra mim pra sempre",
    "não mandem pra mim de vez",
    "não mandem pra ninguém",
    "não enviem pra mim",
    "não manda pra mim de vez",
    "não envia pra ninguém",
    "não mandem pra gente de vez",
    "nunca mandem pra mim",
    "jamais enviem pra ninguém de vez",
    "não quero que mandem pra mim de vez",
    "não disparem pra mim de vez",
    "não mandem pra mim totalmente",
  ];

  it("opt-out reauditoria31: zero+item qualquer e não mandem/enviem pra mim/ninguém encerram nos 5 caminhos", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of CLARO) {
      expect(ehDesistencia(t), t).toBe(true);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "desistencia_ja_encerrada" }]);
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes.some((a) => a.tipo === "avisar_atendente"), t).toBe(true);
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(true);
      expect(enviar(rajada.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      expect(tickRajada(rajada.estado, T0 + 10 * MIN).responder, t).toBe(false);
      for (const status of ["cozinha", "saiu"] as const) {
        const coz = decidirResposta(em(status), { tipo: "texto", texto: t }, T0, op());
        expect(coz.acoes, `${status}: ${t}`).toContainEqual(
          { tipo: "avisar_atendente", motivo: "cancelar_pedido_em_andamento", urgente: true });
        expect(temLink(coz.acoes), `${status}: ${t}`).toBe(false);
        expect(enviar(coz.acoes), `${status}: ${t}`).toBeUndefined();
      }
    }
  });

  it("opt-out reauditoria31: escopo segue sequência/link normal em texto, rajada, cooldown, link junto e cozinha/saiu", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of [
      // escopo das classes anteriores continua quebrando
      "dispenso propaganda totalmente por meia hora",
      "sem ligação pra sempre à gerente",
      "zero cupom pra sempre fazendo faxina",
      "daqui uns dias, sem ligação pra sempre",
      "só hoje, sem ligação pra sempre",
      "sem mensagem pra sempre enquanto eu não voltar",
      "antes do almoço, sem ligação de vez",
      // zero + comida/terceiro/menor continua fora/escopo
      "zero suco de vez",
      "zero refrigerante pra sempre",
      "zero coca totalmente",
      "zero açaí de vez",
      "zero sobremesa pra sempre",
      "zero bolo de vez",
      "zero esfirra totalmente",
      "zero pizza de vez",
      "zero combo pra sempre",
      "zero gerente de vez",
      "zero motoboy pra sempre",
      "zero entregador de vez",
      "zero figurinha de vez",
      "zero vídeo pra sempre",
      "zero cobrança totalmente",
      "zero login de vez",
      "zero alugar de vez",
      "zero trabalhar pra sempre",
      "zero entrega de vez",
      // zero + item qualquer SEM advérbio continua fora
      "zero brinde",
      "zero voucher",
      "zero clube",
      // qualificador depois do item qualquer quebra
      "zero brinde hoje",
      "zero brinde essa semana",
      "zero brinde pra gerente",
      // de vez em quando continua quebrando nas duas famílias
      "zero brinde de vez em quando",
      "não mandem pra mim de vez em quando",
      // terceiro/item/hoje no mandar/enviar continua escopo
      "não mandem pra gerente de vez",
      "não enviem pra gerente",
      "não mandem coca pra mim",
      "não mandem pra mim coca",
      "não mandem pra mim hoje",
      // sem negação não é opt-out
      "mandem pra ninguém de vez",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(false);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
      expect(enviar(r.acoes)!.etapa, t).toBe(1);
      expect(enviar(r.acoes)!.texto, t).not.toBe(MENSAGEM_DESPEDIDA);
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(false);
      const tick = tickRajada(rajada.estado, T0 + 10 * MIN);
      expect(tick.responder, t).toBe(true);
      expect(tick.textoJunto, t).toBe(t);
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(temLink(cd.acoes), t).toBe(false);
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "conversa_encerrada_cooldown" }]);
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes, t).toContainEqual(
        { tipo: "avisar_atendente", motivo: "link_encurtado" });
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes), t).toBeUndefined();
      for (const status of ["cozinha", "saiu"] as const) {
        const coz = decidirResposta(em(status), { tipo: "texto", texto: t }, T0, op());
        expect(coz.acoes, `${status}: ${t}`).toEqual([
          { tipo: "avisar_atendente", motivo: "pergunta_em_andamento" },
          { tipo: "silencio", motivo: "pergunta_em_andamento" },
        ]);
        expect(temLink(coz.acoes), `${status}: ${t}`).toBe(false);
        expect(enviar(coz.acoes), `${status}: ${t}`).toBeUndefined();
      }
    }
  });

  it("opt-out reauditoria31: querer pedir junto vence com link e claro sem qualificador encerra com as guardas da classe", () => {
    for (const t of [
      "zero brinde de vez, quero pedir pizza",
      "não mandem pra mim de vez, quero pedir",
      "não quero saber de brinde, quero pedir pizza",
      "sem ligação por meia hora, quero pedir",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(true);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
      expect(enviar(r.acoes)!.texto, t).not.toBe(MENSAGEM_DESPEDIDA);
    }
    // Claro sem qualificador continua encerrando — guardas da
    // classe: nessa lista/mailing, última vez, boa noite, de
    // jeito nenhum, por favor, até mais/logo, daqui pra frente,
    // fazendo propaganda claro, só não me liguem, pra mim/
    // ninguém com objeto, saber/interesse de item qualquer e
    // zero+item conhecido+permanentemente. Menores registrados
    // sem decisão, não mexidos.
    for (const t of [
      "não me mantenham nessa lista de vez",
      "não me segurem nesse mailing pra sempre",
      "não me liguem de vez, é a última vez que aviso",
      "boa noite, sem ligação pra sempre",
      "não me mandem mensagem de jeito nenhum",
      "sem ligação pra sempre, por favor",
      "sem ligação de vez, até mais",
      "sem ligação pra sempre, até logo",
      "não me liguem daqui pra frente de vez",
      "para de ficar fazendo propaganda de vez",
      "só não me liguem mais",
      "não mandem mensagem pra ninguém de vez",
      "não liguem pra ninguém de vez",
      "não quero saber de brinde",
      "sem interesse em clube pra sempre",
      "zero oferta permanentemente",
      "não quero deixar meu contato aí",
      // menores registrados sem decisão, não mexidos
      "tira meu login aí de vez",
      "some do meu celular de vez",
      "para com isso de vez",
    ]) {
      expect(ehDesistencia(t), t).toBe(true);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
    }
  });

  it("opt-out reauditoria31: guardas do deixar, saber de comida/terceiro/menor e menores sem decisão não são desistência", () => {
    for (const t of [
      // guardas do deixar nome/contato/telefone
      "pensei em deixar meu contato aí",
      "quero deixar meu contato aí pra sempre",
      "pensei em deixar meu nome aí",
      // saber/interesse de comida/terceiro/menor continua fora
      "não quero saber de coca",
      "não quero saber de açaí de vez",
      "sem interesse em sobremesa pra sempre",
      "não quero saber do gerente",
      "sem interesse em figurinha de vez",
      "não quero saber de cobrança pra sempre",
      // menores sem decisão continuam FORA, também com advérbio
      "dispenso meu login aí de vez",
      "sai da minha vida pra sempre",
      "some daqui de vez",
      "fecha conta de vez",
      "tranca meu cadastro aí de vez",
      "congela meu cadastro aí pra sempre",
      "arquiva meu cadastro aí de vez",
      "para de mandar figurinha de vez",
      "quem autorizou meu número de vez",
      "cala a boca de vez",
      "chega de vocês de vez",
      "não me apoquentem mais de vez",
      // eternamente e sem+rodízio: menores inconsistentes
      // registrados, sem decisão (não mexidos nesta correção)
      "zero cupom eternamente",
      "zero brinde eternamente",
      "sem rodízio pra sempre",
    ]) {
      expect(ehDesistencia(t), t).toBe(false);
    }
  });
});

describe("reauditoria 32: intensificador mesmo/mesma/próprio/própria/de verdade no slot sem objeto", () => {
  const s0 = () => criarSessao("55999990000");
  const em = (statusPedido: "cozinha" | "saiu"): SessaoConversa =>
    ({ ...criarSessao("55999990000"), statusPedido, etapaEnviada: 3, ultimaAtividadeMs: T0 });
  // Exatas da reauditoria 32 (sonda principal + onda 2) + vizinhas
  // da mesma classe por construção — claro NÃO encerrava e recebe
  // link: intensificador mesmo/mesma/próprio/própria/de verdade
  // (guarda que não muda o sentido, igual por favor/até mais) em
  // qualquer posição do slot mandem/enviem/liguem/telefonem +
  // pra mim/ninguém/gente sem objeto, e nos slots vizinhos onde
  // coube sem risco (me + verbo, parem de, com objeto, zero/saber
  // de item qualquer).
  const CLARO = [
    // exatas da sonda principal e da onda 2
    "não mandem pra mim mesmo de vez",
    "não enviem pra mim mesmo pra sempre",
    "não liguem pra mim mesmo de vez",
    "não mandem pra mim de verdade",
    "não mandem pra mim mesma de vez",
    "não mandem para mim mesmo",
    "não enviem pra gente mesmo de vez",
    "não mandem pra ninguém mesmo de vez",
    "não telefonem pra mim mesmo de vez",
    "não mandem mesmo pra mim de vez",
    "não mandem pra mim de vez mesmo",
    "não me liguem mesmo de vez",
    "não mandem pra mim próprio de vez",
    "não enviem para mim própria pra sempre",
    // intensificador em qualquer posição, verbo/alvo trocados
    "mesmo não mandem pra mim de vez",
    "não mesmo mandem pra mim",
    "de verdade não enviem pra ninguém pra sempre",
    "não enviem de verdade pra gente",
    "não telefonem mesmo pra mim",
    "não liguem pra gente própria de vez",
    "não mandem próprio pra mim de vez",
    "não enviem pra mim de verdade pra sempre",
    "não liguem de verdade pra mim mesmo",
    "não me telefonem mesmo pra sempre",
    "não mandem pra ninguém de verdade",
    "não telefonem pra gente mesmo pra sempre",
    // slots vizinhos onde coube sem risco
    "não me mandem mais mesmo de vez",
    "não me enviem mais de verdade",
    "parem de mandar pra mim mesmo de vez",
    "para de me ligar mesmo",
    "parem de me telefonar de verdade",
    "não mandem mensagem pra mim mesmo de vez",
    "sem mensagem pra mim mesmo de vez",
    "zero mimo mesmo de vez",
    "zero mimo de verdade de vez",
    "não quero saber de mimo mesmo",
    "não quero saber de mimo de verdade",
    "sem interesse em mimo mesmo",
    // mesmo assim: mesma guarda concessiva
    "não mandem pra mim mesmo assim",
    "mesmo assim não mandem pra mim de vez",
  ];

  it("opt-out reauditoria32: intensificador encerra nos 5 caminhos", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of CLARO) {
      expect(ehDesistencia(t), t).toBe(true);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "desistencia_ja_encerrada" }]);
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes.some((a) => a.tipo === "avisar_atendente"), t).toBe(true);
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(true);
      expect(enviar(rajada.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      expect(tickRajada(rajada.estado, T0 + 10 * MIN).responder, t).toBe(false);
      for (const status of ["cozinha", "saiu"] as const) {
        const coz = decidirResposta(em(status), { tipo: "texto", texto: t }, T0, op());
        expect(coz.acoes, `${status}: ${t}`).toContainEqual(
          { tipo: "avisar_atendente", motivo: "cancelar_pedido_em_andamento", urgente: true });
        expect(temLink(coz.acoes), `${status}: ${t}`).toBe(false);
        expect(enviar(coz.acoes), `${status}: ${t}`).toBeUndefined();
      }
    }
  });

  it("opt-out reauditoria32: escopo segue sequência/link normal em texto, rajada, cooldown, link junto e cozinha/saiu", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of [
      // só pra mim continua escopo fora, com/sem intensificador
      "não mandem só pra mim de vez",
      "não mandem só pra mim mesmo de vez",
      // escopo das classes anteriores continua quebrando
      "não mandem pra mim mesmo hoje",
      "não mandem pra mim mesmo essa semana",
      "não mandem pra gerente mesmo de vez",
      "não mandem pra minha própria mãe de vez",
      "para de mandar mensagem nessa própria semana",
      "não mandem pra mim mesmo fazendo faxina",
      "não mandem pra mim mesmo por meia hora",
      "não mandem pra mim mesmo enquanto eu não voltar",
      "antes do almoço mesmo, não mandem pra mim de vez",
      "daqui uns dias mesmo, não mandem pra mim de vez",
      "não mandem coca pra mim mesmo",
      "zero coca mesmo de vez",
      // de vez em quando continua quebrando nas duas famílias
      "não mandem pra mim mesmo de vez em quando",
      "zero mimo mesmo de vez em quando",
      // sem negação não é opt-out
      "mandem pra mim mesmo de vez",
      // zero + item qualquer sem advérbio definitivo continua
      // fora (de verdade/mesmo não são o advérbio)
      "zero mimo de verdade",
      "zero mimo mesmo",
      // eternamente/sem+item/dispenso+item/fecha conta: menores
      // sem decisão, não mexidos (intensificador não os abre)
      "não mandem pra mim mesmo eternamente",
      "zero mimo mesmo eternamente",
      "sem rodízio mesmo pra sempre",
      "sem mimo mesmo pra sempre",
      "dispenso mimo mesmo de vez",
      "fecha conta mesmo de vez",
      "fecha minha conta mesmo de vez",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(false);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
      expect(enviar(r.acoes)!.etapa, t).toBe(1);
      expect(enviar(r.acoes)!.texto, t).not.toBe(MENSAGEM_DESPEDIDA);
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(false);
      const tick = tickRajada(rajada.estado, T0 + 10 * MIN);
      expect(tick.responder, t).toBe(true);
      expect(tick.textoJunto, t).toBe(t);
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(temLink(cd.acoes), t).toBe(false);
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "conversa_encerrada_cooldown" }]);
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes, t).toContainEqual(
        { tipo: "avisar_atendente", motivo: "link_encurtado" });
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes), t).toBeUndefined();
      for (const status of ["cozinha", "saiu"] as const) {
        const coz = decidirResposta(em(status), { tipo: "texto", texto: t }, T0, op());
        expect(coz.acoes, `${status}: ${t}`).toEqual([
          { tipo: "avisar_atendente", motivo: "pergunta_em_andamento" },
          { tipo: "silencio", motivo: "pergunta_em_andamento" },
        ]);
        expect(temLink(coz.acoes), `${status}: ${t}`).toBe(false);
        expect(enviar(coz.acoes), `${status}: ${t}`).toBeUndefined();
      }
    }
  });

  it("opt-out reauditoria32: querer pedir junto vence com link e claro com guardas encerra", () => {
    for (const t of [
      "não mandem pra mim mesmo de vez, quero pedir",
      "não mandem pra mim de verdade, quero pedir pizza",
      "zero mimo mesmo de vez, quero pedir pizza",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(true);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
      expect(enviar(r.acoes)!.texto, t).not.toBe(MENSAGEM_DESPEDIDA);
    }
    // Guardas da classe com intensificador: nessa lista/mailing,
    // última vez, boa noite, de jeito nenhum, por favor, até
    // mais/logo, daqui pra frente, fazendo propaganda claro, só
    // não me liguem, ao mesmo tempo. Menores registrados sem
    // decisão, não mexidos.
    for (const t of [
      "não me mantenham nessa lista mesmo de vez",
      "não me segurem nesse mailing mesmo pra sempre",
      "não me liguem mesmo de vez, é a última vez que aviso",
      "boa noite, não mandem pra mim mesmo",
      "não me mandem mensagem mesmo de jeito nenhum",
      "não mandem pra mim mesmo, por favor",
      "sem ligação mesmo de vez, até mais",
      "sem ligação de verdade pra sempre, até logo",
      "não me liguem mesmo daqui pra frente de vez",
      "para de ficar fazendo propaganda mesmo de vez",
      "só não me liguem mesmo mais",
      "não mandem mensagem pra mim ao mesmo tempo",
      "não quero deixar meu próprio contato aí",
      // menores registrados sem decisão, não mexidos
      "tira meu login aí mesmo de vez",
      "some do meu celular mesmo de vez",
      "para com isso mesmo de vez",
      "fecha meu cadastro mesmo de vez",
    ]) {
      expect(ehDesistencia(t), t).toBe(true);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
    }
  });

  it("opt-out reauditoria32: guardas do deixar, saber de comida/terceiro/menor e menores sem decisão não são desistência", () => {
    for (const t of [
      // guardas do deixar nome/contato/telefone com intensificador
      "pensei em deixar meu contato aí mesmo",
      "quero deixar meu próprio contato aí",
      "pensei em deixar meu próprio nome aí",
      // saber/interesse de comida/terceiro/menor continua fora
      "não quero saber de coca mesmo",
      "não quero saber de açaí mesmo de vez",
      "sem interesse em sobremesa mesmo pra sempre",
      "não quero saber do gerente mesmo",
      "sem interesse em figurinha mesmo de vez",
      "não quero saber de cobrança mesmo pra sempre",
      // menores sem decisão continuam FORA, também com
      // intensificador e advérbio
      "dispenso meu login aí mesmo de vez",
      "sai da minha vida mesmo pra sempre",
      "some daqui mesmo de vez",
      "tranca meu cadastro aí mesmo de vez",
      "congela meu cadastro aí mesmo pra sempre",
      "arquiva meu cadastro aí mesmo de vez",
      "para de mandar figurinha mesmo de vez",
      "quem autorizou meu número mesmo de vez",
      "cala a boca mesmo de vez",
      "chega de vocês mesmo de vez",
      "não me apoquentem mesmo mais de vez",
    ]) {
      expect(ehDesistencia(t), t).toBe(false);
    }
  });
});

describe("reauditoria 33: intensificador sinônimo, comida salgado/doce e alvo nós", () => {
  const s0 = () => criarSessao("55999990000");
  const em = (statusPedido: "cozinha" | "saiu"): SessaoConversa =>
    ({ ...criarSessao("55999990000"), statusPedido, etapaEnviada: 3, ultimaAtividadeMs: T0 });
  // Exatas da reauditoria 33 (sonda principal + onda 2) + vizinhas
  // das 3 classes por construção: (1) intensificador sinônimo
  // realmente/de fato/pra valer/sério é a mesma guarda de
  // mesmo/próprio/de verdade, qualquer posição/dobrado/plural;
  // (2) comida salgado/doce é item do cardápio e fica fora nas
  // famílias zero/saber/interesse; (3) alvo pra nós/nós mesmos é
  // o mesmo sinal de pra mim/gente em todos os verbos.
  const CLARO = [
    // exatas da sonda principal e da onda 2 — intensificador
    "não mandem pra mim realmente de vez",
    "não liguem pra mim de fato de vez",
    "não enviem pra gente pra valer",
    "não telefonem pra mim sério mesmo de vez",
    "não mandem realmente pra mim de vez",
    "não enviem pra ninguém realmente pra sempre",
    "de fato não telefonem pra mim",
    "não mandem de fato pra gente de vez",
    "não enviem pra mim pra valer de vez",
    "pra valer, não liguem pra mim de vez",
    "não enviem pra mim sério de vez",
    "não mandem pra mim de vez sério",
    "realmente não mandem pra mim de vez",
    "sério, não mandem pra mim de vez",
    "é sério mesmo, não liguem pra mim de vez",
    "não mandem pra mim de vez, é sério",
    // intensificador em qualquer posição, dobrado, plural,
    // caixa alta e sem acento
    "não mandem pra mim realmente realmente de vez",
    "não mandem pra mim sério sério de vez",
    "não mandem pra mim de fato de fato de vez",
    "não mandem pra mim pra valer pra valer de vez",
    "NÃO MANDEM PRA MIM REALMENTE DE VEZ",
    "nao mandem pra mim serio de vez",
    "não mandem pra mim séria de vez",
    "não mandem pra gente sérias de vez",
    "não telefonem sério pra mim pra sempre",
    "não liguem pra gente realmente de vez",
    // slots vizinhos onde coube sem risco
    "não me liguem realmente de vez",
    "não me telefonem de fato pra sempre",
    "parem de mandar pra mim realmente de vez",
    "para de me ligar sério",
    "não mandem mensagem pra mim de fato de vez",
    "sem mensagem pra mim pra valer de vez",
    "zero mimo realmente de vez",
    "zero mimo sério de vez",
    "não quero saber de mimo realmente",
    "sem interesse em mimo de fato",
    // exatas da sonda principal e da onda 2 — alvo nós
    "não mandem pra nós mesmos de vez",
    "não enviem pra nós de verdade pra sempre",
    "não mandem pra nós de vez",
    "não enviem para nós de vez",
    "não mandem pra nós mesmos pra sempre",
    "não liguem pra nós pra sempre",
    "não telefonem pra nós mesmos de vez",
    "não me mandem mais pra nós de vez",
    // alvo nós em todos os verbos, com/sem intensificador
    "não mandem pra nós realmente de vez",
    "não enviem pra nós sério pra sempre",
    "não liguem pra nós de fato de vez",
    "não telefonem pra nós pra valer",
    "não mandem pra nós mesmas de vez",
    "não mandem pra nós sérios de vez",
    "não mandem mensagem pra nós de vez",
    "parem de mandar pra nós de vez",
    "não mandem pra nós",
    // vizinhos do mesmo alvo/intensificador (sonda de construção)
    "não nos mandem mais de vez",
    "não nos liguem mais de vez",
    "pra nós, não mandem de vez",
    "não mandem pra nós dois de vez",
    "não mandem a nós de vez",
    "não mandem pra a gente de vez",
    "não mandem pra mim falando sério de vez",
    "não mandem pra mim é verdade de vez",
    "não mandem pra mim na real de vez",
    "não mandem pra mim sem brincadeira de vez",
  ];

  it("opt-out reauditoria33: intensificador sinônimo e alvo nós encerram nos 5 caminhos", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of CLARO) {
      expect(ehDesistencia(t), t).toBe(true);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "desistencia_ja_encerrada" }]);
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes.some((a) => a.tipo === "avisar_atendente"), t).toBe(true);
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(true);
      expect(enviar(rajada.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      expect(tickRajada(rajada.estado, T0 + 10 * MIN).responder, t).toBe(false);
      for (const status of ["cozinha", "saiu"] as const) {
        const coz = decidirResposta(em(status), { tipo: "texto", texto: t }, T0, op());
        expect(coz.acoes, `${status}: ${t}`).toContainEqual(
          { tipo: "avisar_atendente", motivo: "cancelar_pedido_em_andamento", urgente: true });
        expect(temLink(coz.acoes), `${status}: ${t}`).toBe(false);
        expect(enviar(coz.acoes), `${status}: ${t}`).toBeUndefined();
      }
    }
  });

  it("opt-out reauditoria33: comida salgado/doce e escopo seguem sequência/link normal nos 5 caminhos", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of [
      // exatas da sonda principal — comida nas famílias
      // zero/saber/interesse, com/sem intensificador
      "zero coxinha de verdade pra sempre",
      "sem interesse em coxinha de verdade",
      "zero quibe de vez",
      "não quero saber de empada",
      "sem interesse em enroladinho",
      "zero churros pra sempre",
      "não quero saber de pudim de vez",
      "sem interesse em brigadeiro realmente",
      "zero coxinhas de vez",
      "não quero saber de coxinhas",
      // só pra mim/nós continua escopo fora, com/sem intensificador
      "não mandem só pra mim realmente de vez",
      "não mandem só pra nós de vez",
      // escopo continua visível ao veto com o intensificador novo
      "não mandem pra minha mãe realmente de vez",
      "não mandem pra minha mãe sério de vez",
      "não mandem pra gerente de fato de vez",
      "nessa semana realmente não mandem pra mim de vez",
      "não mandem pra mim na casa sério de vez",
      "não mandem pra um cara sério de vez",
      "não mandem pra mim hoje realmente",
      "não mandem pra nós hoje de vez",
      "não mandem pra nós pra gerente de vez",
      // de vez em quando continua quebrando nas duas famílias
      "não mandem pra mim realmente de vez em quando",
      "zero mimo realmente de vez em quando",
      // sem negação não é opt-out; sem advérbio definitivo o
      // zero+item continua fora (intensificador não é o advérbio)
      "mandem pra nós de vez",
      "zero mimo realmente",
      "zero coxinha realmente",
      // menores sem decisão, não mexidos (intensificador não abre)
      "não mandem pra mim realmente eternamente",
      "sem mimo realmente pra sempre",
      "dispenso mimo sério de vez",
      "fecha minha conta realmente de vez",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(false);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
      expect(enviar(r.acoes)!.etapa, t).toBe(1);
      expect(enviar(r.acoes)!.texto, t).not.toBe(MENSAGEM_DESPEDIDA);
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(false);
      const tick = tickRajada(rajada.estado, T0 + 10 * MIN);
      expect(tick.responder, t).toBe(true);
      expect(tick.textoJunto, t).toBe(t);
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(temLink(cd.acoes), t).toBe(false);
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "conversa_encerrada_cooldown" }]);
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes, t).toContainEqual(
        { tipo: "avisar_atendente", motivo: "link_encurtado" });
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes), t).toBeUndefined();
      for (const status of ["cozinha", "saiu"] as const) {
        const coz = decidirResposta(em(status), { tipo: "texto", texto: t }, T0, op());
        expect(coz.acoes, `${status}: ${t}`).toEqual([
          { tipo: "avisar_atendente", motivo: "pergunta_em_andamento" },
          { tipo: "silencio", motivo: "pergunta_em_andamento" },
        ]);
        expect(temLink(coz.acoes), `${status}: ${t}`).toBe(false);
        expect(enviar(coz.acoes), `${status}: ${t}`).toBeUndefined();
      }
    }
  });

  it("opt-out reauditoria33: querer pedir junto vence com link e guardas com intensificador novo encerram", () => {
    for (const t of [
      "não mandem pra mim realmente de vez, quero pedir",
      "não mandem pra nós de vez, quero pedir pizza",
      "zero coxinha de vez, quero pedir pizza",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(true);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
      expect(enviar(r.acoes)!.texto, t).not.toBe(MENSAGEM_DESPEDIDA);
    }
    // Guardas da classe com intensificador novo: nessa
    // lista/mailing, última vez, boa noite, de jeito nenhum, por
    // favor, até mais, daqui pra frente, fazendo propaganda
    // claro, só não me liguem. "Tirar do sério" é idiom próprio,
    // não intensificador: continua encerrando. Menores
    // registrados sem decisão, não mexidos.
    for (const t of [
      "não me mantenham nessa lista realmente de vez",
      "não me segurem nesse mailing de fato pra sempre",
      "não me liguem sério de vez, é a última vez que aviso",
      "boa noite, não mandem pra nós realmente",
      "não me mandem mensagem pra valer de jeito nenhum",
      "não mandem pra mim realmente, por favor",
      "sem ligação sério de vez, até mais",
      "não me liguem de fato daqui pra frente",
      "para de ficar fazendo propaganda realmente de vez",
      "só não me liguem realmente mais",
      "não me tirem do sério",
      "parem de me tirar do sério realmente",
      // menores registrados sem decisão, não mexidos
      "tira meu login aí realmente de vez",
      "some do meu celular sério de vez",
      "para com isso de fato de vez",
      "fecha meu cadastro realmente de vez",
    ]) {
      expect(ehDesistencia(t), t).toBe(true);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
    }
    // Menor registrado sem decisão, não unificado: saber de
    // pizza (genérico aprovado) encerra, zero pizza (comida no
    // zero) continua fora.
    expect(ehDesistencia("não quero saber de pizza")).toBe(true);
    expect(ehDesistencia("zero pizza de vez")).toBe(false);
  });

  it("opt-out reauditoria33: comida nas 3 famílias, deixar, sério adjetivo e menores sem decisão não são desistência", () => {
    // Salgado/doce da onda 2 nas 3 famílias + vizinhos do
    // cardápio (plural, variante e item afim) — comida nunca é
    // alvo de opt-out nessas famílias.
    const comidas = ["coxinha", "quibe", "empada", "enroladinho",
      "churros", "pudim", "brigadeiro", "coxinhas", "kibe",
      "empadinha", "risole", "croquete", "tapioca", "lasanha",
      "sushi", "brigadeiros", "pudins", "morango"];
    for (const comida of comidas) {
      for (const t of [`zero ${comida} de vez`,
        `não quero saber de ${comida}`,
        `zero ${comida} mesmo de vez`,
        `sem interesse em ${comida} realmente`]) {
        expect(ehDesistencia(t), t).toBe(false);
      }
    }
    for (const t of [
      // guardas do deixar nome/contato com intensificador novo
      "pensei em deixar meu contato aí realmente",
      "quero deixar meu contato aí sério",
      // saber/interesse de terceiro/menor continua fora
      "não quero saber do gerente realmente",
      "sem interesse em figurinha sério de vez",
      // sério como adjetivo de pessoa/coisa não vira opt-out
      "ele é sério",
      "tô sério",
      "não mandem pra minha mãe séria de vez",
      "não mandem mensagem séria hoje pra mim de vez",
      // menores sem decisão continuam FORA, também com
      // intensificador novo e advérbio
      "dispenso meu login aí realmente de vez",
      "sai da minha vida de fato pra sempre",
      "some daqui pra valer de vez",
      "tranca meu cadastro aí realmente de vez",
      "congela meu cadastro aí sério pra sempre",
      "arquiva meu cadastro aí de fato de vez",
      "para de mandar figurinha realmente de vez",
      "quem autorizou meu número de fato de vez",
      "cala a boca sério de vez",
      "chega de vocês realmente de vez",
      "não me apoquentem realmente mais de vez",
    ]) {
      expect(ehDesistencia(t), t).toBe(false);
    }
  });
});

describe("reauditoria 34: comida fora da lista não encerra, nós/conosco uniforme, fazendo propaganda", () => {
  const s0 = () => criarSessao("55999990000");
  const em = (statusPedido: "cozinha" | "saiu"): SessaoConversa =>
    ({ ...criarSessao("55999990000"), statusPedido, etapaEnviada: 3, ultimaAtividadeMs: T0 });
  // Claro das 3 classes: alvo pra nós/mim/gente/ninguém e
  // comigo/conosco uniforme em todos os verbos de contato/
  // envio/falar (chamem incluído), e negação + ficar fazendo
  // + objeto igual parem de fazer. Promo reconhecido idem.
  const CLARO = [
    "não chamem pra nós de vez",
    "não chamem pra mim de vez",
    "não chamem pra gente de vez",
    "não chamem pra ninguém de vez",
    "não chama pra nós de vez",
    "não chamem pra nós",
    "não chamem pra nós mesmos pra sempre",
    "não liguem conosco de vez",
    "não mandem conosco de vez",
    "não enviem conosco de vez",
    "não chamem conosco de vez",
    "não telefonem conosco de vez",
    "não falem conosco de vez",
    "não falem pra nós de vez",
    "não contatem conosco de vez",
    "não escrevam conosco de vez",
    "não procurem conosco de vez",
    "não abordem conosco de vez",
    "não acionem pra nós de vez",
    "parem de chamar pra nós de vez",
    "parem de chamar conosco de vez",
    "parem de ligar conosco de vez",
    "parem de mandar conosco de vez",
    "evitem chamar pra nós",
    "evitem ligar conosco",
    "evitem mandar conosco",
    "não voltem a chamar pra nós",
    "não voltem a ligar conosco",
    "pra nós, não chamem de vez",
    "não chamem de vez, pra nós",
    // fazendo propaganda: mesma guarda de parem de fazer
    "Não fiquem fazendo propaganda pra gente de fato",
    "não fiquem fazendo propaganda",
    "não fiquem fazendo propaganda pra mim",
    "não ficam fazendo propaganda pra gente",
    "não fique fazendo propaganda",
    "não estejam fazendo propaganda pra gente",
    "não façam propaganda pra gente",
    "não façam propaganda de vez",
    "parem de fazer propaganda",
    "para de ficar fazendo propaganda de vez",
    "evitem fazer propaganda",
    "não voltem a fazer propaganda",
    // promo/comunicação reconhecido continua encerrando
    "zero brinde de vez",
    "zero chaveiro de vez",
    "zero boné de vez",
    "zero imã de vez",
    "zero adesivo de vez",
    "zero copo de vez",
    "zero ecobag de vez",
    "zero caneca de vez",
    "não quero saber de brinde",
    "sem interesse em clube",
    "zero mimo de vez",
    "zero rodízio de vez",
  ];

  it("opt-out reauditoria34: chamem pra nós, conosco, fazendo propaganda e promo reconhecido encerram nos 5 caminhos", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of CLARO) {
      expect(ehDesistencia(t), t).toBe(true);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "desistencia_ja_encerrada" }]);
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes.some((a) => a.tipo === "avisar_atendente"), t).toBe(true);
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(true);
      expect(enviar(rajada.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      expect(tickRajada(rajada.estado, T0 + 10 * MIN).responder, t).toBe(false);
      for (const status of ["cozinha", "saiu"] as const) {
        const coz = decidirResposta(em(status), { tipo: "texto", texto: t }, T0, op());
        expect(coz.acoes, `${status}: ${t}`).toContainEqual(
          { tipo: "avisar_atendente", motivo: "cancelar_pedido_em_andamento", urgente: true });
        expect(temLink(coz.acoes), `${status}: ${t}`).toBe(false);
        expect(enviar(coz.acoes), `${status}: ${t}`).toBeUndefined();
      }
    }
  });

  it("opt-out reauditoria34: comida fora da lista e escopo seguem sequência/link nos 5 caminhos", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of [
      // comida nova fora da lista nas famílias zero/saber/interesse
      "zero canelone de vez",
      "não quero saber de canelone",
      "sem interesse em canelone",
      "zero goiabada de vez",
      "não quero saber de goiabada",
      "sem interesse em empadão",
      "zero broa de vez",
      "não quero saber de cuca",
      "sem interesse em dadinho",
      "zero rondelli de vez",
      "não quero saber de champanhe",
      "interesse zero em canelone",
      "canelone zero de vez",
      // escopo do alvo uniforme continua fora
      "não chamem pra gerente de vez",
      "não liguem conosco hoje",
      "só pra nós não chamem de vez",
      "não chamem só pra nós de vez",
      "não chamem pra nós hoje",
      "não chamem pra nós de vez em quando",
      "mandem pra nós de vez",
      // fazendo + comida/hoje/terceiro continua fora
      "não fiquem fazendo comida",
      "não fiquem fazendo propaganda hoje",
      "não fiquem fazendo propaganda pro motoboy",
      "não façam propaganda hoje",
      // menores sem decisão, não mexidos
      "sem mimo pra sempre",
      "dispenso mimo de vez",
      "zero pizza de vez",
      "zero combo de vez",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(false);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
      expect(enviar(r.acoes)!.etapa, t).toBe(1);
      expect(enviar(r.acoes)!.texto, t).not.toBe(MENSAGEM_DESPEDIDA);
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(false);
      const tick = tickRajada(rajada.estado, T0 + 10 * MIN);
      expect(tick.responder, t).toBe(true);
      expect(tick.textoJunto, t).toBe(t);
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(temLink(cd.acoes), t).toBe(false);
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "conversa_encerrada_cooldown" }]);
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes, t).toContainEqual(
        { tipo: "avisar_atendente", motivo: "link_encurtado" });
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes), t).toBeUndefined();
      for (const status of ["cozinha", "saiu"] as const) {
        const coz = decidirResposta(em(status), { tipo: "texto", texto: t }, T0, op());
        expect(coz.acoes, `${status}: ${t}`).toEqual([
          { tipo: "avisar_atendente", motivo: "pergunta_em_andamento" },
          { tipo: "silencio", motivo: "pergunta_em_andamento" },
        ]);
        expect(temLink(coz.acoes), `${status}: ${t}`).toBe(false);
        expect(enviar(coz.acoes), `${status}: ${t}`).toBeUndefined();
      }
    }
  });

  it("opt-out reauditoria34: querer pedir junto vence com link e guardas encerram", () => {
    for (const t of [
      "não chamem pra nós de vez, quero pedir pizza",
      "não liguem conosco de vez, quero pedir",
      "não fiquem fazendo propaganda, quero pedir pizza",
      "zero canelone de vez, quero pedir pizza",
      "zero brinde de vez, quero pedir pizza",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(true);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
      expect(enviar(r.acoes)!.texto, t).not.toBe(MENSAGEM_DESPEDIDA);
    }
    // Guardas preservadas + saber de pizza/combo (genérico
    // aprovado) encerra, zero pizza/combo continua fora.
    for (const t of [
      "não me mantenham nessa lista de vez",
      "não me segurem nesse mailing pra sempre",
      "não me liguem de vez, é a última vez que aviso",
      "boa noite, não chamem pra nós de vez",
      "não chamem pra nós de jeito nenhum",
      "não liguem conosco, por favor",
      "não chamem pra nós de vez, até mais",
      "não liguem conosco daqui pra frente",
      "para de ficar fazendo propaganda de vez",
      "só não me liguem mais",
      "não quero saber de pizza",
      "sem interesse em pizza",
      "não quero saber de combo",
      // menores registrados sem decisão, não mexidos
      "tira meu login aí de vez",
      "some do meu celular de vez",
      "para com isso de vez",
    ]) {
      expect(ehDesistencia(t), t).toBe(true);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
    }
    expect(ehDesistencia("zero pizza de vez")).toBe(false);
    expect(ehDesistencia("zero combo de vez")).toBe(false);
  });

  it("opt-out reauditoria34: sonda ampla de comidas fora do código não encerra; promo reconhecido encerra", () => {
    // Lista nova, não usada no código (conferido: nenhum nome
    // aparece em index.ts) — lógica invertida: comida/
    // desconhecido não encerra em zero/saber/interesse, com/
    // sem intensificador e invertido.
    const comidas = ("canelone goiabada empadao broa cuca dadinho rondelli champanhe aligot arancini babaganoush baklava bibimbap blini borsch bratwurst cannoli carpaccio cassoulet chimichanga ciabatta confit croque dimsum dolma edamame escargot farfalle fettuccine galette gazpacho gnocchi goulash granola halloumi harissa jambalaya katsu kimchi korma laksa linguine madeleine manti mascarpone mezze minestrone miso mochi moussaka muesli orzo padthai pakora pannacotta papadum pesto pho pierogi pita poutine prosciutto ragout ratatouille rendang rigatoni roti saganaki satay schnitzel shakshuka souffle spanakopita spatzle stroopwafel tagine takoyaki tapenade tartare tortellini tzatziki vindaloo wonton yakitori ziti barreado bobo caldinho canjiquinha chimarrao dobradinha manicoba mungunza quibebe tacaca tucupi tutu atolada ambrosia bemcasado cartola manue merengue moleque sagu suspiro espumante prosecco sidra hidromel saque soju mezcal pisco grappa conhaque licor vermute aperol campari tonica mate terere ayran lassi horchata tepache kvass chicha masato").split(" ");
    expect(comidas.length).toBeGreaterThanOrEqual(100);
    for (const comida of comidas) {
      for (const t of [
        `zero ${comida} de vez`, `zero ${comida} pra sempre`,
        `zero ${comida} mesmo de vez`,
        `não quero saber de ${comida}`,
        `não quero saber de ${comida} de verdade`,
        `sem interesse em ${comida}`,
        `não tenho interesse em ${comida}`,
        `interesse zero em ${comida}`,
        `${comida} zero de vez`, `nenhum ${comida} de vez`,
      ]) {
        expect(ehDesistencia(t), t).toBe(false);
      }
    }
    // Desconhecido qualquer também não encerra (invertido).
    for (const x of ["blorvex", "tumbalaca", "zunidor", "quelpina", "frondela"]) {
      expect(ehDesistencia(`zero ${x} de vez`), x).toBe(false);
      expect(ehDesistencia(`não quero saber de ${x}`), x).toBe(false);
      expect(ehDesistencia(`sem interesse em ${x}`), x).toBe(false);
    }
    // Promo/comunicação/mercadoria reconhecida encerra nas
    // mesmas famílias, singular e plural.
    const promo = ("brinde mimo voucher vale cashback clube rifa amostra selo ponto bonus premio presente lembrancinha souvenir recompensa vantagem beneficio credito fidelidade rodizio kit ingresso frete vip evento live flyer banner poster cartaz encarte outdoor newsletter chaveiro adesivo bone ima copo caneca camiseta garrafa sacola ecobag calendario agenda caneta caderno broche balao mochila pulseira brindes vouchers clubes rifas pontos premios presentes vantagens beneficios cartazes chaveiros adesivos bones copos canecas camisetas").split(" ");
    for (const item of promo) {
      for (const t of [
        `zero ${item} de vez`,
        `não quero saber de ${item}`,
        `sem interesse em ${item}`,
      ]) {
        expect(ehDesistencia(t), t).toBe(true);
      }
    }
  });
});

describe("reauditoria 35: com a gente/a gente objeto, ficar fazendo, saber plural e diminutivo", () => {
  const s0 = () => criarSessao("55999990000");
  const em = (statusPedido: "cozinha" | "saiu"): SessaoConversa =>
    ({ ...criarSessao("55999990000"), statusPedido, etapaEnviada: 3, ultimaAtividadeMs: T0 });
  // Claro das 4 classes + menores: com a gente/a gente objeto
  // é o mesmo alvo de conosco/pra gente em todos os verbos/
  // cabeças, ficar/estar fazendo vale em todas as cabeças,
  // saber/interesse aceita comunicação reconhecida no plural
  // e anúncio, e diminutivo do reconhecido deriva do singular.
  const CLARO = [
    "não falem com a gente de vez",
    "não conversem com a gente de vez",
    "chega de conversar com a gente",
    "evitem conversar com a gente",
    "não voltem a falar com a gente",
    "parem de falar com a gente",
    "para de conversar com a gente",
    "deixa de falar com a gente",
    "proibido falar com a gente",
    "não chamem a gente de vez",
    "não liguem a gente de vez",
    "não telefonem a gente de vez",
    "não contatem a gente de vez",
    "não procurem a gente de vez",
    "não abordem a gente de vez",
    "não acionem a gente de vez",
    "não escrevam a gente de vez",
    "não mandem a gente de vez",
    "não enviem a gente de vez",
    "não disparem a gente de vez",
    "parem de chamar a gente",
    "evitem chamar a gente",
    "não voltem a chamar a gente",
    "proibido chamar a gente",
    "não mandem com a gente de vez",
    "parem de mandar com a gente",
    "evitem incomodar a gente",
    "não voltem a incomodar a gente",
    "com a gente, não falem de vez",
    "a gente, não chamem de vez",
    "a gente não quer saber de promoções",
    // ficar/estar fazendo uniforme nas cabeças fazer/fazendo
    "não voltem a ficar fazendo propaganda",
    "não volte a ficar fazendo propaganda",
    "não tornem a ficar fazendo propaganda",
    "não torne a ficar fazendo anúncio",
    "não voltem a ficar fazendo oferta",
    "não voltem a ficar fazer propaganda",
    "não voltem a estar fazendo propaganda",
    "evitem ficar fazendo propaganda",
    "parem de ficar fazendo propaganda",
    "evitem estar fazendo propaganda",
    "parem de estar fazendo propaganda",
    "proibido ficar fazendo propaganda",
    "não voltem a fazer propaganda",
    // saber/interesse plural de comunicação + anúncio
    "não quero saber de promoções",
    "sem interesse em promoções",
    "não quero saber de propagandas",
    "não quero saber de anúncios",
    "não quero saber de anúncio",
    "sem interesse em anúncio",
    "não quero saber de cupons",
    "não quero saber de notificações",
    "não quero saber de lembretes",
    "não quero saber de descontos",
    "não quero saber de sorteios",
    "não quero saber de panfletos",
    "não quero saber de recados",
    "não quero saber de avisos",
    "não quero saber de convites",
    "não quero saber de catálogos",
    "não quero saber de bilhetes",
    "não quero saber de postagens",
    "não quero saber de comunicados",
    "não quero saber de folhetos",
    "não quero saber de alertas",
    "interesse zero em promoções",
    "zero anúncio de vez",
    "zero anúncios de vez",
    // diminutivo do reconhecido por derivação
    "zero propagandinha de vez",
    "não quero saber de propagandinha",
    "sem interesse em propagandinha",
    "zero ofertinha de vez",
    "zero cuponzinho de vez",
    "zero brindinho de vez",
    "não quero saber de recadinho",
    "zero avisinho de vez",
    "zero mensagenzinha de vez",
    "zero promoçãozinha de vez",
    "zero anunciozinho de vez",
    "zero descontinho de vez",
    "zero sorteiozinho de vez",
    "zero mimozinho de vez",
    "zero chaveirinho de vez",
    "zero adesivinho de vez",
    "zero bonezinho de vez",
    "zero copinho de vez",
    "zero canecinha de vez",
    "zero canequinha de vez",
    "zero camisetinha de vez",
    "zero garrafinha de vez",
    "zero sacolinha de vez",
    "zero mochilinha de vez",
    "zero pulseirinha de vez",
    "zero propagandinhas de vez",
    "não mandem propagandinha pra mim",
    "parem de fazer propagandinha",
    "não fiquem fazendo propagandinha",
    "chega de propagandinha",
    // menor: enviar sem objeto + canal uniforme
    "não mandem pra mim no whatsapp de vez",
    "não mandem pra gente no zap de vez",
    "não enviem pra nós no instagram de vez",
    "não mandem pra mim pelo telegram de vez",
    "parem de mandar pra mim no whatsapp",
    "evitem mandar pra mim no whatsapp",
    "não voltem a mandar pra mim no whatsapp",
  ];

  it("opt-out reauditoria35: com a gente, ficar fazendo, saber plural/anúncio e diminutivo encerram nos 5 caminhos", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of CLARO) {
      expect(ehDesistencia(t), t).toBe(true);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "desistencia_ja_encerrada" }]);
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes.some((a) => a.tipo === "avisar_atendente"), t).toBe(true);
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(true);
      expect(enviar(rajada.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      expect(tickRajada(rajada.estado, T0 + 10 * MIN).responder, t).toBe(false);
      for (const status of ["cozinha", "saiu"] as const) {
        const coz = decidirResposta(em(status), { tipo: "texto", texto: t }, T0, op());
        expect(coz.acoes, `${status}: ${t}`).toContainEqual(
          { tipo: "avisar_atendente", motivo: "cancelar_pedido_em_andamento", urgente: true });
        expect(temLink(coz.acoes), `${status}: ${t}`).toBe(false);
        expect(enviar(coz.acoes), `${status}: ${t}`).toBeUndefined();
      }
    }
  });

  it("opt-out reauditoria35: escopo, comida diminutivo e só topicalizado seguem sequência/link nos 5 caminhos", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of [
      // escopo do alvo com a gente/a gente continua fora
      "não falem só com a gente de vez",
      "só com a gente não falem de vez",
      "não falem com a gente hoje",
      "não chamem só a gente de vez",
      "não chamem a gente hoje",
      "não chamem a gente pra gerente de vez",
      "falem com a gente de vez",
      "não falem com a gente de vez em quando",
      "não falem com a gente essa semana",
      "com a gente hoje, não liguem de vez",
      // fazendo + comida/hoje/terceiro continua fora
      "não voltem a ficar fazendo comida",
      "não voltem a ficar fazendo propaganda hoje",
      "não voltem a ficar fazendo propaganda pro motoboy",
      // saber/interesse/zero com qualificador continua fora
      "não quero saber de promoções hoje",
      "sem interesse em promoções do motoboy",
      "zero promoções hoje de vez",
      "não quero saber de propagandinha hoje",
      // comida/desconhecido/menor diminutivo não abre
      "zero coxinhinha de vez",
      "não quero saber de coxinhinha",
      "sem interesse em pizzinha",
      "zero pizzinha de vez",
      "não quero saber de pizzinha",
      "zero esfirrinha de vez",
      "zero pastelzinho de vez",
      "zero brigadeirinho de vez",
      "zero suquinho de vez",
      "zero trombexinho de vez",
      "não quero saber de zarnilinho",
      "zero figurinhinha de vez",
      "zero audiozinho de vez",
      "zero cobrancinha de vez",
      // menor: só pra X topicalizado uniforme fora
      "só pra mim não liguem de vez",
      "só pra nós não liguem de vez",
      "só pra gente não liguem de vez",
      "só pra ninguém não liguem de vez",
      "só pra mim, não liguem de vez",
      "só pra gerente, não liguem de vez",
      "só pra mim, não chamem de vez",
      "só pra mim, não mandem de vez",
      // menores sem decisão, não mexidos
      "sem mimo pra sempre",
      "dispenso mimo de vez",
      "zero pizza de vez",
      "zero combo de vez",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(false);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
      expect(enviar(r.acoes)!.etapa, t).toBe(1);
      expect(enviar(r.acoes)!.texto, t).not.toBe(MENSAGEM_DESPEDIDA);
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(false);
      const tick = tickRajada(rajada.estado, T0 + 10 * MIN);
      expect(tick.responder, t).toBe(true);
      expect(tick.textoJunto, t).toBe(t);
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(temLink(cd.acoes), t).toBe(false);
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "conversa_encerrada_cooldown" }]);
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes, t).toContainEqual(
        { tipo: "avisar_atendente", motivo: "link_encurtado" });
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes), t).toBeUndefined();
      for (const status of ["cozinha", "saiu"] as const) {
        const coz = decidirResposta(em(status), { tipo: "texto", texto: t }, T0, op());
        expect(coz.acoes, `${status}: ${t}`).toEqual([
          { tipo: "avisar_atendente", motivo: "pergunta_em_andamento" },
          { tipo: "silencio", motivo: "pergunta_em_andamento" },
        ]);
        expect(temLink(coz.acoes), `${status}: ${t}`).toBe(false);
        expect(enviar(coz.acoes), `${status}: ${t}`).toBeUndefined();
      }
    }
  });

  it("opt-out reauditoria35: querer pedir junto vence com link e guardas encerram", () => {
    for (const t of [
      "não falem com a gente de vez, quero pedir pizza",
      "não chamem a gente de vez, quero pedir",
      "não voltem a ficar fazendo propaganda, quero pedir pizza",
      "não quero saber de promoções, quero pedir pizza",
      "zero propagandinha de vez, quero pedir pizza",
      "não mandem pra mim no whatsapp de vez, quero pedir pizza",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(true);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
      expect(enviar(r.acoes)!.texto, t).not.toBe(MENSAGEM_DESPEDIDA);
    }
    for (const t of [
      "acabou entre a gente",
      "terminou a relação entre a gente",
      "boa noite, não falem com a gente de vez",
      "não chamem a gente de jeito nenhum",
      "não falem com a gente, por favor",
      "só não me liguem mais",
      "não quero saber de pizza",
      "sem interesse em combo",
    ]) {
      expect(ehDesistencia(t), t).toBe(true);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
    }
    expect(ehDesistencia("a gente quer pedir pizza")).toBe(false);
    expect(ehDesistencia("zero pizza de vez")).toBe(false);
  });

  it("opt-out reauditoria35: sonda reconhecido singular/plural/diminutivo encerra; comida diminutivo fora", () => {
    const singular = ("brinde mimo voucher vale cashback clube rifa amostra selo ponto bonus premio presente lembrancinha souvenir recompensa vantagem beneficio credito fidelidade rodizio pedido compra kit ingresso frete vip evento live transmissao oferta promocao desconto novidade divulgacao publicidade propaganda spam mensagem anuncio notificacao aviso lembrete campanha marketing convite bilhete panfleto folheto folder flyer banner poster cartaz encarte outdoor newsletter broadcast push comercial post story publicacao postagem circular texto recado alerta comunicado conteudo disparo catalogo atualizacao informacao pesquisa abordagem insistencia perseguicao pressao enchecao mailing ligacao chamada conversa papo assunto contato cardapio menu cupom sorteio besteira lixo coisa nada chaveiro adesivo bone ima copo caneca camiseta camisa garrafa squeeze sacola ecobag calendario agenda caneta lapis caderno bloco broche botton pin patch flamula balao bexiga regua estojo mochila bolsa toalha chinelo meia luva cachecol gorro viseira avental cracha cordao pulseira").split(" ");
    const plural = ("brindes mimos vouchers vales clubes rifas amostras selos pontos premios presentes lembrancinhas souvenirs recompensas vantagens beneficios creditos fidelidades rodizios pedidos compras kits ingressos fretes vips eventos lives transmissoes ofertas promocoes descontos novidades divulgacoes publicidades propagandas mensagens anuncios notificacoes avisos lembretes campanhas convites bilhetes panfletos folhetos folders flyers banners posters cartazes encartes outdoors newsletters broadcasts pushes comerciais posts stories publicacoes postagens circulares textos recados alertas comunicados conteudos disparos catalogos atualizacoes informacoes pesquisas abordagens insistencias enchecoes mailings ligacoes chamadas conversas papos assuntos contatos cardapios menus cupons sorteios besteiras lixos coisas chaveiros adesivos bones imas copos canecas camisetas camisas garrafas squeezes sacolas ecobags calendarios agendas canetas cadernos blocos broches bottons pins patches flamulas baloes bexigas reguas estojos mochilas bolsas toalhas chinelos meias luvas cachecois gorros viseiras aventais crachas cordoes pulseiras").split(" ");
    const diminutivo = ("brindinho mimozinho voucherzinho valezinho cashbackzinho clubinho rifinha amostrinha selinho pontinho bonusinho premiozinho presentinho lembrancinhinha souvenirzinho recompensinha vantagenzinha beneficiozinho creditinho fidelidadezinha rodiziozinho pedidinho comprinha kitzinho ingressinho fretinho vipzinho eventinho livezinha transmissaozinha ofertinha promocaozinha descontinho novidadezinha divulgacaozinha publicidadezinha propagandinha spamzinho mensagenzinha anunciozinho notificacaozinha avisinho lembretezinho campanhinha marketingzinho convitezinho bilhetezinho panfletinho folhetinho folderzinho flyerzinho bannerzinho posterzinho cartazinho encartezinho outdoorzinho newsletterzinho broadcastzinho pushzinho comercialzinha postzinho storyzinha publicacaozinha postagenzinha circularzinha textinho recadinho alertinha comunicadozinho conteudinho disparozinho catalogozinho atualizacaozinha informacaozinha pesquisinha abordagenzinha insistenciazinha perseguicaozinha pressaozinha enchecaozinha mailingzinho ligacaozinha chamadinha conversinha papinho assuntinho contatinho cardapiozinho menuzinho cuponzinho sorteiozinho besteirinha lixinho coisinha chaveirinho adesivinho bonezinho imazinho copinho canecinha canequinha camisetinha camisinha garrafinha squeezezinha sacolinha ecobagzinha calendariozinho agendinha canetinha lapisinho caderninho bloquinho brochezinho bottonzinho pinzinho patchzinho flamulazinha balaozinho bexiguinha reguinha estojinho mochilinha bolsinha toalhinha chinelinho meiazinha luvinha cachecolzinho gorrinho viseirinha aventalzinho crachazinho cordaozinho pulseirinha propagandinhas cuponzinhos brindinhos mensagenzinhas ofertinhas recadinhos").split(" ");
    for (const item of [...singular, ...plural, ...diminutivo]) {
      for (const t of [
        `zero ${item} de vez`,
        `não quero saber de ${item}`,
        `sem interesse em ${item}`,
        `interesse zero em ${item}`,
      ]) {
        expect(ehDesistencia(t), t).toBe(true);
      }
    }
    // Comida diminutivo nova (base fora das categorias
    // reconhecidas) não encerra em nenhuma família, igual
    // comida singular/plural da reauditoria 34.
    const comidasDiminutivo = ("javalizinho codorninha lagostinha tambaquizinho pirarucuzinho tucunarezinho surubinzinho trairinha lambarizinho pacuzinho bagrezinho corvininha robalinho garoupinha badejinho xareuzinho cavalinha tainhinha parguinho ciobinha pescadinha merluzinha linguadinho arraiazinha tubaraozinho manjarzinho gelatinha muffinzinho baguetezinha pretzelzinho bagelzinho pancakezinha beijuzinho quindaozinho sericaiazinha alfeninzinho meladinho garapinha jatobazinho cajamanguinha cajaraninha grumixaminha cambucizinho uvaiazinha guabirobinha sapotizinho lichiazinha rambutanzinho mangostaozinho duriaozinho jaquinha atemoiazinha biribinha araticunzinho marolinho coxinhinha pizzinha esfirrinha brigadeirinho suquinho cervejinha queijinho docinho bolinho").split(" ");
    for (const item of comidasDiminutivo) {
      for (const t of [
        `zero ${item} de vez`,
        `não quero saber de ${item}`,
        `sem interesse em ${item}`,
        `interesse zero em ${item}`,
        `${item} zero de vez`,
      ]) {
        expect(ehDesistencia(t), t).toBe(false);
      }
    }
    for (const x of ["trombexinho", "zarnilinho", "vandeliazinha",
      "zurpicozinho", "quelvantinho", "frumbelinha",
      "figurinhinha", "audiozinho", "videozinho",
      "cobrancinha", "vendinha", "loginzinho"]) {
      expect(ehDesistencia(`zero ${x} de vez`), x).toBe(false);
      expect(ehDesistencia(`não quero saber de ${x}`), x).toBe(false);
      expect(ehDesistencia(`sem interesse em ${x}`), x).toBe(false);
    }
  });
});

describe("reauditoria 36: falar/conversar gerúndio e topicalizado sem vírgula", () => {
  const s0 = () => criarSessao("55999990000");
  const em = (statusPedido: "cozinha" | "saiu"): SessaoConversa =>
    ({ ...criarSessao("55999990000"), statusPedido, etapaEnviada: 3, ultimaAtividadeMs: T0 });
  // Claro do FURO + menores: falando/conversando é o mesmo
  // sinal de falar/conversar (e de ligando/chamando) em todas
  // as cabeças ficar/estar, alvo topicalizado sem vírgula é o
  // mesmo com vírgula, msgs vale no saber/interesse, sujeito
  // a gente dispensa/nós dispensamos é dispenso e não fiquem
  // incomodando dispensa o "mais".
  const CLARO = [
    "não fiquem falando com a gente",
    "não fiquem falando comigo",
    "não estejam conversando com a gente",
    "não fica falando comigo",
    "não fique falando com a gente",
    "para de ficar conversando comigo",
    "evitem ficar falando comigo",
    "evitem estar conversando com a gente",
    "parem de ficar falando com a gente",
    "parem de estar conversando comigo",
    "chega de ficar falando comigo",
    "deixa de ficar conversando com a gente",
    "não voltem a ficar falando com a gente",
    "não tornem a ficar conversando comigo",
    "proibido ficar falando com a gente",
    "proibido estar conversando comigo",
    // topicalizado sem vírgula igual com vírgula
    "comigo não falem de vez",
    "comigo não conversem mais",
    "conosco não falem de vez",
    "com a gente não falem de vez",
    "com a gente não conversem mais",
    "pra mim não falem de vez",
    "a gente não falem de vez",
    // menores
    "não quero saber de msgs",
    "sem interesse em msgs",
    "interesse zero em msgs",
    "a gente dispensa propaganda de vez",
    "nós dispensamos propaganda de vez",
    "a gente dispensa mensagens de vez",
    "não fiquem me incomodando",
    "não fiquem incomodando a gente",
  ];

  it("opt-out reauditoria36: gerúndio falar/conversar, topicalizado sem vírgula e menores encerram nos 5 caminhos", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of CLARO) {
      expect(ehDesistencia(t), t).toBe(true);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "desistencia_ja_encerrada" }]);
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes.some((a) => a.tipo === "avisar_atendente"), t).toBe(true);
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(true);
      expect(enviar(rajada.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      expect(tickRajada(rajada.estado, T0 + 10 * MIN).responder, t).toBe(false);
      for (const status of ["cozinha", "saiu"] as const) {
        const coz = decidirResposta(em(status), { tipo: "texto", texto: t }, T0, op());
        expect(coz.acoes, `${status}: ${t}`).toContainEqual(
          { tipo: "avisar_atendente", motivo: "cancelar_pedido_em_andamento", urgente: true });
        expect(temLink(coz.acoes), `${status}: ${t}`).toBe(false);
        expect(enviar(coz.acoes), `${status}: ${t}`).toBeUndefined();
      }
    }
  });

  it("opt-out reauditoria36: escopo só/temporal/terceiro segue sequência/link nos 5 caminhos", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of [
      "não fiquem falando comigo hoje",
      "não fiquem falando com a gente essa semana",
      "não fiquem falando com o motoboy",
      "evitem ficar falando com o gerente",
      "só comigo não falem de vez",
      "só com a gente não conversem de vez",
      "comigo hoje não falem de vez",
      "comigo não falem hoje",
      "comigo não falem com o motoboy de vez",
      "comigo não falem de vez em quando",
      "não quero saber de msgs hoje",
      "a gente dispensa pizza de vez",
      "a gente dispensa mimo de vez",
      "ele dispensa propaganda de vez",
      "não fiquem incomodando o motoboy",
      "não me incomodem",
      // menores sem decisão, não mexidos
      "sem mimo pra sempre",
      "dispenso mimo de vez",
      "zero pizza de vez",
      "zero combo de vez",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(false);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
      expect(enviar(r.acoes)!.etapa, t).toBe(1);
      expect(enviar(r.acoes)!.texto, t).not.toBe(MENSAGEM_DESPEDIDA);
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(false);
      const tick = tickRajada(rajada.estado, T0 + 10 * MIN);
      expect(tick.responder, t).toBe(true);
      expect(tick.textoJunto, t).toBe(t);
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(temLink(cd.acoes), t).toBe(false);
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "conversa_encerrada_cooldown" }]);
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes, t).toContainEqual(
        { tipo: "avisar_atendente", motivo: "link_encurtado" });
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes), t).toBeUndefined();
      for (const status of ["cozinha", "saiu"] as const) {
        const coz = decidirResposta(em(status), { tipo: "texto", texto: t }, T0, op());
        expect(coz.acoes, `${status}: ${t}`).toEqual([
          { tipo: "avisar_atendente", motivo: "pergunta_em_andamento" },
          { tipo: "silencio", motivo: "pergunta_em_andamento" },
        ]);
        expect(temLink(coz.acoes), `${status}: ${t}`).toBe(false);
        expect(enviar(coz.acoes), `${status}: ${t}`).toBeUndefined();
      }
    }
  });

  it("opt-out reauditoria36: querer pedir junto vence com link e guardas encerram", () => {
    for (const t of [
      "não fiquem falando com a gente, quero pedir pizza",
      "comigo não falem de vez, quero pedir",
      "a gente dispensa propaganda, quero pedir pizza",
      "não quero saber de msgs, quero pedir pizza",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(true);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
      expect(enviar(r.acoes)!.texto, t).not.toBe(MENSAGEM_DESPEDIDA);
    }
    for (const t of [
      "boa noite, não fiquem falando com a gente",
      "não fiquem falando com a gente, por favor",
      "comigo não falem de jeito nenhum",
      "não quero saber de pizza",
      "só não me liguem mais",
    ]) {
      expect(ehDesistencia(t), t).toBe(true);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
    }
  });

  it("opt-out reauditoria36: sonda matriz gerúndio/topicalizado uniforme; escopo fora", () => {
    // Gerúndio falando/conversando em todas as cabeças
    // ficar/estar, igual infinitivo e outros gerúndios.
    for (const cabeca of ["não fiquem", "não estejam", "não fica",
      "não fique", "não esteja", "evitem ficar", "evitem estar",
      "parem de ficar", "parem de estar", "para de ficar",
      "chega de ficar", "deixa de ficar", "não voltem a ficar",
      "não tornem a ficar", "não volte a ficar", "não torne a ficar",
      "não voltem a estar", "proibido ficar", "proibido estar"]) {
      for (const verbo of ["falando", "conversando"]) {
        for (const alvo of ["comigo", "com a gente", "conosco"]) {
          const t = `${cabeca} ${verbo} ${alvo}`;
          expect(ehDesistencia(t), t).toBe(true);
        }
      }
    }
    // Topicalizado sem vírgula igual com vírgula, todos os alvos.
    for (const alvo of ["comigo", "conosco", "com a gente",
      "pra mim", "pra gente", "pra nós", "pra ninguém", "a gente"]) {
      for (const verbo of ["falem", "conversem"]) {
        for (const adv of ["de vez", "mais"]) {
          expect(ehDesistencia(`${alvo} não ${verbo} ${adv}`),
            `${alvo} não ${verbo} ${adv}`).toBe(true);
          expect(ehDesistencia(`${alvo}, não ${verbo} ${adv}`),
            `${alvo}, não ${verbo} ${adv}`).toBe(true);
        }
      }
    }
    // Topicalizado sem vírgula também nas outras cabeças,
    // igual com vírgula.
    for (const t of ["comigo parem de falar de vez",
      "comigo evitem falar de vez", "comigo proibido falar de vez",
      "pra mim não chamem de vez", "a gente não chamem de vez"]) {
      expect(ehDesistencia(t), t).toBe(true);
    }
    // Menores nas variantes vizinhas.
    for (const t of ["não quero saber de msgs", "sem interesse em msgs",
      "interesse zero em msgs", "a gente dispensa propaganda de vez",
      "nós dispensamos propaganda de vez",
      "a gente dispensa mensagens de vez", "não fiquem me incomodando",
      "não fiquem incomodando a gente", "não estejam incomodando a gente"]) {
      expect(ehDesistencia(t), t).toBe(true);
    }
    // Escopo continua fora na matriz nova.
    for (const t of ["não fiquem falando comigo hoje",
      "não estejam conversando comigo essa semana",
      "evitem ficar falando com o motoboy",
      "só comigo não falem de vez", "só pra mim não conversem de vez",
      "comigo hoje não falem de vez", "comigo não falem hoje",
      "não quero saber de msgs hoje", "a gente dispensa pizza de vez",
      "ele dispensa propaganda de vez",
      "só comigo parem de falar de vez",
      "comigo hoje parem de falar de vez",
      "pra gerente não chamem de vez", "comigo vocês podem falar",
      "não fiquem incomodando o motoboy", "não me incomodem"]) {
      expect(ehDesistencia(t), t).toBe(false);
    }
  });
});

describe("reauditoria 37: prefixo de guarda sem vírgula e coordenação de gerúndios", () => {
  const s0 = () => criarSessao("55999990000");
  const em = (statusPedido: "cozinha" | "saiu"): SessaoConversa =>
    ({ ...criarSessao("55999990000"), statusPedido, etapaEnviada: 3, ultimaAtividadeMs: T0 });
  // Claro do FURO + menores: prefixo de guarda/saudação sem
  // vírgula ou com dois-pontos + topicalizado falar/conversar
  // encerra igual com vírgula, coordenação de gerúndios com
  // "e" encerra em todas as cabeças/pares, sem/nada de falar
  // comigo e cmg são o mesmo sinal.
  const CLARO = [
    "boa noite comigo não falem mais",
    "oi comigo não falem mais",
    "então comigo não falem mais",
    "última vez: com a gente não conversem mais",
    "boa tarde com a gente não conversem de vez",
    "bom dia conosco não falem mais",
    "olha comigo não falem mais",
    "escuta pra mim não falem de vez",
    "atenção pra nós não conversem mais",
    "por favor a gente não falem mais",
    "boa noite comigo não fiquem falando",
    "boa noite comigo parem de falar de vez",
    "oi com a gente evitem falar de vez",
    // coordenação de gerúndios
    "evitem ficar ligando e falando comigo",
    "proibido ficar ligando e falando comigo",
    "não fiquem ligando e falando comigo",
    "não estejam ligando e chamando a gente",
    "parem de ficar ligando e falando comigo",
    "não fiquem me ligando e incomodando",
    "evitem ficar mandando e ligando pra mim",
    "proibido estar escrevendo e falando comigo",
    "não voltem a ficar ligando e falando comigo",
    // menores
    "sem falar comigo",
    "nada de falar comigo",
    "sem conversar com a gente",
    "nada de ficar conversando com a gente",
    "não falem cmg",
    "cmg não falem de vez",
    "não fiquem falando cmg",
    "sem falar cmg",
  ];

  it("opt-out reauditoria37: prefixo sem vírgula, coordenação e menores encerram nos 5 caminhos", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of CLARO) {
      expect(ehDesistencia(t), t).toBe(true);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "desistencia_ja_encerrada" }]);
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes.some((a) => a.tipo === "avisar_atendente"), t).toBe(true);
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(true);
      expect(enviar(rajada.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      expect(tickRajada(rajada.estado, T0 + 10 * MIN).responder, t).toBe(false);
      for (const status of ["cozinha", "saiu"] as const) {
        const coz = decidirResposta(em(status), { tipo: "texto", texto: t }, T0, op());
        expect(coz.acoes, `${status}: ${t}`).toContainEqual(
          { tipo: "avisar_atendente", motivo: "cancelar_pedido_em_andamento", urgente: true });
        expect(temLink(coz.acoes), `${status}: ${t}`).toBe(false);
        expect(enviar(coz.acoes), `${status}: ${t}`).toBeUndefined();
      }
    }
  });

  it("opt-out reauditoria37: escopo só/temporal/terceiro/comida segue sequência/link nos 5 caminhos", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of [
      "boa noite só comigo não falem",
      "boa noite só comigo não falem de vez",
      "última vez: só com a gente não conversem mais",
      "boa noite comigo não falem hoje",
      "oi comigo não falem essa semana",
      "boa noite pra gerente não falem de vez",
      "boa noite comigo vocês podem falar",
      "não fiquem ligando e falando comigo hoje",
      "evitem ficar ligando e falando comigo essa semana",
      "proibido ficar ligando e falando com o motoboy",
      "evitem ficar ligando e fazendo comida",
      "não fiquem ligando pra mim e fazendo comida",
      "vocês ficam ligando e falando comigo",
      "sem falar com o motoboy",
      "nada de falar com o gerente",
      "sem falar comigo hoje",
      "nada de pizza",
      "só cmg não falem de vez",
      "não falem cmg hoje",
      // menores sem decisão, não mexidos
      "sem mimo pra sempre",
      "dispenso mimo de vez",
      "zero pizza de vez",
      "zero combo de vez",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(false);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
      expect(enviar(r.acoes)!.etapa, t).toBe(1);
      expect(enviar(r.acoes)!.texto, t).not.toBe(MENSAGEM_DESPEDIDA);
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(false);
      const tick = tickRajada(rajada.estado, T0 + 10 * MIN);
      expect(tick.responder, t).toBe(true);
      expect(tick.textoJunto, t).toBe(t);
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(temLink(cd.acoes), t).toBe(false);
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "conversa_encerrada_cooldown" }]);
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes, t).toContainEqual(
        { tipo: "avisar_atendente", motivo: "link_encurtado" });
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes), t).toBeUndefined();
      for (const status of ["cozinha", "saiu"] as const) {
        const coz = decidirResposta(em(status), { tipo: "texto", texto: t }, T0, op());
        expect(coz.acoes, `${status}: ${t}`).toEqual([
          { tipo: "avisar_atendente", motivo: "pergunta_em_andamento" },
          { tipo: "silencio", motivo: "pergunta_em_andamento" },
        ]);
        expect(temLink(coz.acoes), `${status}: ${t}`).toBe(false);
        expect(enviar(coz.acoes), `${status}: ${t}`).toBeUndefined();
      }
    }
  });

  it("opt-out reauditoria37: querer pedir junto vence com link e guardas encerram", () => {
    for (const t of [
      "boa noite comigo não falem mais, quero pedir pizza",
      "evitem ficar ligando e falando comigo, quero pedir",
      "sem falar comigo, quero pedir pizza",
      "não falem cmg, quero pedir",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(true);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
      expect(enviar(r.acoes)!.texto, t).not.toBe(MENSAGEM_DESPEDIDA);
    }
    for (const t of [
      "boa noite, comigo não falem mais",
      "boa noite não falem comigo mais",
      "boa noite pra mim não liguem mais",
      "boa noite não fiquem falando comigo",
      "comigo não falem de jeito nenhum",
      "só não me liguem mais",
      "não quero saber de pizza",
    ]) {
      expect(ehDesistencia(t), t).toBe(true);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
    }
  });

  it("opt-out reauditoria37: sonda matriz prefixo/coordenação uniforme; escopo fora", () => {
    // Prefixo de guarda/saudação sem vírgula e com
    // dois-pontos igual com vírgula, todos os restos.
    for (const prefixo of ["boa noite", "boa tarde", "bom dia",
      "olha", "escuta", "atenção", "por favor", "última vez",
      "oi", "então"]) {
      for (const resto of ["comigo não falem mais",
        "com a gente não conversem mais",
        "comigo não conversem de vez",
        "pra mim não falem de vez",
        "a gente não falem mais",
        "comigo não fiquem falando"]) {
        expect(ehDesistencia(`${prefixo} ${resto}`),
          `${prefixo} ${resto}`).toBe(true);
        expect(ehDesistencia(`${prefixo}: ${resto}`),
          `${prefixo}: ${resto}`).toBe(true);
        expect(ehDesistencia(`${prefixo}, ${resto}`),
          `${prefixo}, ${resto}`).toBe(true);
      }
    }
    // Coordenação de gerúndios em todas as cabeças/pares,
    // igual cada gerúndio sozinho na mesma cabeça.
    for (const cabeca of ["evitem ficar", "evitem estar",
      "proibido ficar", "proibido estar", "não fiquem",
      "não estejam", "não fica", "não fique", "parem de ficar",
      "para de ficar", "chega de ficar", "deixa de ficar",
      "não voltem a ficar", "não tornem a ficar",
      "evitem", "proibido"]) {
      for (const par of ["ligando e falando comigo",
        "falando e ligando comigo",
        "ligando e chamando a gente",
        "mandando e ligando pra mim",
        "escrevendo e falando comigo",
        "telefonando e conversando com a gente",
        "incomodando e ligando pra mim",
        "ligando e incomodando a gente",
        "falando comigo e ligando",
        "ligando pra mim e falando",
        "me ligando e incomodando"]) {
        expect(ehDesistencia(`${cabeca} ${par}`),
          `${cabeca} ${par}`).toBe(true);
      }
    }
    // Menores nas variantes vizinhas.
    for (const t of ["sem falar comigo", "nada de falar comigo",
      "sem conversar com a gente", "nada de conversar comigo",
      "sem ficar falando comigo", "sem ligar pra mim",
      "nada de mandar mensagem pra mim", "não falem cmg",
      "cmg não falem de vez", "evitem falar cmg",
      "boa noite cmg não falem mais"]) {
      expect(ehDesistencia(t), t).toBe(true);
    }
    // Escopo continua fora na matriz nova.
    for (const t of ["boa noite só comigo não falem",
      "oi só pra mim não falem de vez",
      "boa noite comigo não falem hoje",
      "oi comigo não falem essa semana",
      "boa noite pra gerente não falem de vez",
      "boa noite comigo vocês podem falar",
      "hoje comigo não falem de vez",
      "não fiquem ligando e falando comigo hoje",
      "evitem ficar ligando e fazendo comida",
      "proibido ficar ligando e falando com o motoboy",
      "sem falar com o motoboy", "nada de pizza",
      "só cmg não falem de vez", "não falem cmg hoje"]) {
      expect(ehDesistencia(t), t).toBe(false);
    }
  });
});

describe("reauditoria 38: vocativo sem vírgula, coordenação ou/ainda/também e mista infinitivo+ficar", () => {
  const s0 = () => criarSessao("55999990000");
  const em = (statusPedido: "cozinha" | "saiu"): SessaoConversa =>
    ({ ...criarSessao("55999990000"), statusPedido, etapaEnviada: 3, ultimaAtividadeMs: T0 });
  // Claro do FURO: vocativo/saudação comum sem vírgula +
  // topicalizado (alongamento idem, pera aí na ordem normal
  // também), coordenação de gerúndios com ou/e ainda/
  // também e/ou então uniforme nas cabeças e mista
  // infinitivo/conjugado + ficar gerúndio nas cabeças fortes.
  const CLARO = [
    "moça comigo não falem mais",
    "galera comigo não falem mais",
    "salve comigo não falem mais",
    "peraí com a gente não conversem de vez",
    "pera aí comigo não falem mais",
    "pera aí não falem comigo mais",
    "espera aí pra mim não falem de vez",
    "mano comigo não falem mais",
    "cara com a gente não conversem de vez",
    "irmão comigo não fiquem falando",
    "chefe comigo parem de falar de vez",
    "dona comigo não falem mais",
    "eae comigo não falem mais",
    "oie comigo não falem mais",
    "bom diaa comigo não falem mais",
    "boa noitee com a gente não conversem de vez",
    "olhaa comigo não falem mais",
    "porfavor comigo não falem mais",
    "Maria comigo não falem mais",
    "dona Maria comigo não falem mais",
    // coordenação ou/e ainda/também e/ou então
    "evitem ficar ligando ou falando comigo",
    "proibido ficar ligando ou falando comigo",
    "não fiquem ligando e ainda falando comigo",
    "proibido ficar ligando também e falando comigo",
    "evitem ficar ligando ou então falando comigo",
    "não estejam falando ou ligando pra mim",
    "não voltem a ficar ligando ou falando comigo",
    // mista infinitivo/conjugado + ficar gerúndio
    "evitem ligar e ficar falando comigo",
    "proibido ligar e ficar falando comigo",
    "evitem falar comigo e ficar ligando pra mim",
    "não liguem e fiquem falando comigo",
  ];

  it("opt-out reauditoria38: vocativo, coordenação ou/ainda/também e mista encerram nos 5 caminhos", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of CLARO) {
      expect(ehDesistencia(t), t).toBe(true);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "desistencia_ja_encerrada" }]);
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes.some((a) => a.tipo === "avisar_atendente"), t).toBe(true);
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(true);
      expect(enviar(rajada.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      expect(tickRajada(rajada.estado, T0 + 10 * MIN).responder, t).toBe(false);
      for (const status of ["cozinha", "saiu"] as const) {
        const coz = decidirResposta(em(status), { tipo: "texto", texto: t }, T0, op());
        expect(coz.acoes, `${status}: ${t}`).toContainEqual(
          { tipo: "avisar_atendente", motivo: "cancelar_pedido_em_andamento", urgente: true });
        expect(temLink(coz.acoes), `${status}: ${t}`).toBe(false);
        expect(enviar(coz.acoes), `${status}: ${t}`).toBeUndefined();
      }
    }
  });

  it("opt-out reauditoria38: escopo só/temporal/terceiro/comida segue sequência/link nos 5 caminhos", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of [
      "moça só comigo não falem mais",
      "moça comigo não falem hoje",
      "galera comigo não falem essa semana",
      "peraí pra gerente não falem de vez",
      "galera comigo vocês podem falar",
      "hoje comigo não falem de vez",
      "essa semana comigo não falem de vez",
      "moça comigo não falem de vez em quando",
      "evitem ficar ligando ou falando comigo hoje",
      "proibido ficar ligando ou falando comigo essa semana",
      "não fiquem ligando e ainda falando com o motoboy",
      "evitem ficar ligando ou fazendo comida",
      "vocês ficam ligando ou falando comigo",
      "evitem ligar e ficar falando comigo hoje",
      "evitem ligar e ficar fazendo comida",
      "vocês ligam e ficam falando comigo",
      "não liguem e fiquem falando comigo essa semana",
      // menores sem decisão, não mexidos
      "sem mimo pra sempre",
      "dispenso mimo de vez",
      "zero pizza de vez",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(false);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
      expect(enviar(r.acoes)!.etapa, t).toBe(1);
      expect(enviar(r.acoes)!.texto, t).not.toBe(MENSAGEM_DESPEDIDA);
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(false);
      const tick = tickRajada(rajada.estado, T0 + 10 * MIN);
      expect(tick.responder, t).toBe(true);
      expect(tick.textoJunto, t).toBe(t);
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(temLink(cd.acoes), t).toBe(false);
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "conversa_encerrada_cooldown" }]);
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes, t).toContainEqual(
        { tipo: "avisar_atendente", motivo: "link_encurtado" });
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes), t).toBeUndefined();
      for (const status of ["cozinha", "saiu"] as const) {
        const coz = decidirResposta(em(status), { tipo: "texto", texto: t }, T0, op());
        expect(coz.acoes, `${status}: ${t}`).toEqual([
          { tipo: "avisar_atendente", motivo: "pergunta_em_andamento" },
          { tipo: "silencio", motivo: "pergunta_em_andamento" },
        ]);
        expect(temLink(coz.acoes), `${status}: ${t}`).toBe(false);
        expect(enviar(coz.acoes), `${status}: ${t}`).toBeUndefined();
      }
    }
  });

  it("opt-out reauditoria38: querer pedir junto vence com link e guardas encerram", () => {
    for (const t of [
      "moça comigo não falem mais, quero pedir pizza",
      "evitem ficar ligando ou falando comigo, quero pedir",
      "não fiquem ligando e ainda falando comigo, quero pedir pizza",
      "evitem ligar e ficar falando comigo, quero pedir",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(true);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
      expect(enviar(r.acoes)!.texto, t).not.toBe(MENSAGEM_DESPEDIDA);
    }
    for (const t of [
      "moça, comigo não falem mais",
      "moça não falem comigo mais",
      "galera não fiquem falando comigo",
      "parem de ficar ligando ou falando comigo",
      "chega de ligar e ficar falando comigo",
      "não falem comigo e fiquem ligando pra mim",
      "evitem ficar ligando e falar comigo",
    ]) {
      expect(ehDesistencia(t), t).toBe(true);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
    }
  });

  it("opt-out reauditoria38: sonda matriz vocativo/conector/mista uniforme; escopo fora", () => {
    // Vocativo/saudação comum sem vírgula igual com vírgula
    // e igual a ordem normal, todos os restos topicalizados.
    for (const vocativo of ["salve", "peraí", "pera aí",
      "espera aí", "moça", "rapaz", "meu amigo", "senhora",
      "atendente", "galera", "turma", "querida", "povo",
      "meninas", "boa", "irmão", "parceiro", "chefe", "dona",
      "seu moço", "minha filha", "amor", "vida", "bem",
      "cara", "mano", "véi", "eae", "fala", "hey", "oiê",
      "oie", "bom diaa", "boa noitee", "olhaa", "porfavor",
      "Maria", "dona Maria", "seu João"]) {
      for (const resto of ["comigo não falem mais",
        "com a gente não conversem de vez",
        "pra mim não falem de vez",
        "comigo não fiquem falando"]) {
        expect(ehDesistencia(`${vocativo} ${resto}`),
          `${vocativo} ${resto}`).toBe(true);
        expect(ehDesistencia(`${vocativo}, ${resto}`),
          `${vocativo}, ${resto}`).toBe(true);
      }
      expect(ehDesistencia(`${vocativo} não falem comigo mais`),
        `${vocativo} não falem comigo mais`).toBe(true);
    }
    // Coordenação com ou/e ainda/também e/ou então em todas
    // as cabeças, igual e/nem e igual cada gerúndio sozinho.
    for (const cabeca of ["evitem ficar", "evitem estar",
      "proibido ficar", "proibido estar", "não fiquem",
      "não estejam", "não fica", "não fique", "parem de ficar",
      "chega de ficar", "deixa de ficar", "não voltem a ficar",
      "não tornem a ficar", "evitem", "proibido",
      "para de ficar"]) {
      for (const par of ["ligando ou falando comigo",
        "ligando e ainda falando comigo",
        "ligando também e falando comigo",
        "ligando ou então falando comigo",
        "falando ou ligando pra mim",
        "mandando msgs ou ligando pra mim"]) {
        expect(ehDesistencia(`${cabeca} ${par}`),
          `${cabeca} ${par}`).toBe(true);
      }
    }
    // Mista infinitivo/conjugado + ficar gerúndio nas
    // cabeças fortes, igual parem/chega e igual a inversa.
    for (const t of ["evitem ligar e ficar falando comigo",
      "proibido ligar e ficar falando comigo",
      "evitem falar comigo e ficar ligando pra mim",
      "proibido falar comigo e ficar ligando pra mim",
      "não liguem e fiquem falando comigo",
      "não chamem e fiquem falando comigo",
      "evitem ligar ou ficar falando comigo",
      "não liguem ou fiquem falando comigo",
      "evitem ligar e ainda ficar falando comigo",
      "parem de ligar e ficar falando comigo",
      "chega de ligar e ficar falando comigo",
      "evitem ficar ligando e falar comigo"]) {
      expect(ehDesistencia(t), t).toBe(true);
    }
    // Escopo continua fora na matriz nova.
    for (const t of ["moça só comigo não falem mais",
      "galera comigo não falem hoje",
      "salve comigo não falem essa semana",
      "peraí pra gerente não falem de vez",
      "hoje comigo não falem de vez",
      "essa semana comigo não falem de vez",
      "evitem ficar ligando ou falando comigo hoje",
      "proibido ficar ligando ou fazendo comida",
      "não fiquem ligando e ainda falando com o motoboy",
      "vocês ficam ligando ou falando comigo",
      "evitem ligar e ficar falando comigo hoje",
      "evitem ligar e ficar fazendo comida",
      "vocês ligam e ficam falando comigo"]) {
      expect(ehDesistencia(t), t).toBe(false);
    }
  });
});

describe("reauditoria 39: ô + vocativo sem vírgula, coordenação e/ou/barra/formal e vocativo no fim", () => {
  const s0 = () => criarSessao("55999990000");
  const em = (statusPedido: "cozinha" | "saiu"): SessaoConversa =>
    ({ ...criarSessao("55999990000"), statusPedido, etapaEnviada: 3, ultimaAtividadeMs: T0 });
  // Claro do FURO: ô/o/ôô + vocativo sem vírgula +
  // topicalizado, coordenação com e/ou e barra nas cabeças
  // fortes (formais bem como/assim como/tanto quanto/nem
  // tampouco/então e idem, mista/sem/nada/topicalizado
  // também) e vocativo no fim com ligar/chamar/telefonar
  // nas duas ordens.
  const CLARO = [
    "ô moça comigo não falem mais",
    "o moça comigo não falem mais",
    "ôô moça comigo não falem mais",
    "ô galera com a gente não conversem de vez",
    "ô chefe pra mim não falem de vez",
    "ô mano pra mim não falem de vez",
    "ô vizinho pra mim não falem de vez",
    "ô Maria Clara comigo não falem mais",
    "ô dona Maria Clara comigo não falem mais",
    "ô seu João Pedro pra mim não falem de vez",
    // coordenação e/ou, barra e formais
    "evitem ficar ligando e/ou falando comigo",
    "proibido ficar ligando/falando comigo",
    "não fiquem ligando e/ou falando comigo",
    "não estejam ligando/falando comigo",
    "não voltem a ficar ligando e/ou falando comigo",
    "evitem ligando/falando comigo",
    "proibido ligando e/ou falando comigo",
    "evitem ficar ligando bem como falando comigo",
    "evitem ficar ligando assim como falando comigo",
    "evitem ficar ligando tanto quanto falando comigo",
    "evitem ficar ligando nem tampouco falando comigo",
    "evitem ficar ligando então e falando comigo",
    "evitem ligar e/ou falar comigo",
    "não liguem/falem comigo",
    "sem ligar e/ou falar comigo",
    "nada de ligar/falar comigo",
    "comigo não fiquem ligando/falando",
    // vocativo no fim, topicalizado e ordem normal
    "pra mim não liguem mais chefe",
    "pra mim não liguem mais moça",
    "comigo não liguem mais chefe",
    "pra mim não chamem mais chefe",
    "pra mim não telefonem mais chefe",
    "com a gente não liguem mais galera",
    "pra nós não liguem mais chefe",
    "pra mim não liguem de vez chefe",
    "não liguem pra mim mais chefe",
    "não chamem pra mim mais chefe",
    "não telefonem pra mim mais moça",
  ];

  it("opt-out reauditoria39: ô+vocativo, e/ou/barra/formal e vocativo final encerram nos 5 caminhos", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of CLARO) {
      expect(ehDesistencia(t), t).toBe(true);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "desistencia_ja_encerrada" }]);
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes.some((a) => a.tipo === "avisar_atendente"), t).toBe(true);
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(true);
      expect(enviar(rajada.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      expect(tickRajada(rajada.estado, T0 + 10 * MIN).responder, t).toBe(false);
      for (const status of ["cozinha", "saiu"] as const) {
        const coz = decidirResposta(em(status), { tipo: "texto", texto: t }, T0, op());
        expect(coz.acoes, `${status}: ${t}`).toContainEqual(
          { tipo: "avisar_atendente", motivo: "cancelar_pedido_em_andamento", urgente: true });
        expect(temLink(coz.acoes), `${status}: ${t}`).toBe(false);
        expect(enviar(coz.acoes), `${status}: ${t}`).toBeUndefined();
      }
    }
  });

  it("opt-out reauditoria39: escopo só/temporal/terceiro/comida segue sequência/link nos 5 caminhos", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of [
      "ô moça só comigo não falem mais",
      "ô moça comigo não falem hoje",
      "ô galera comigo não falem essa semana",
      "ô moça pra gerente não falem de vez",
      "ô moça comigo vocês podem falar",
      "evitem ficar ligando e/ou falando comigo hoje",
      "proibido ficar ligando/falando comigo essa semana",
      "evitem ficar ligando bem como falando com o motoboy",
      "evitem ficar ligando e/ou fazendo comida",
      "evitem ficar ligando/fazendo comida",
      "vocês ficam ligando e/ou falando comigo",
      "vocês ficam ligando/falando comigo",
      "pra mim não liguem hoje chefe",
      "não liguem pra mim mais hoje chefe",
      "não liguem pra gerente mais chefe",
      "não liguem mais pra chefe",
      "vocês liguem pra mim chefe",
      // menores sem decisão, não mexidos
      "sem mimo pra sempre",
      "dispenso mimo de vez",
      "zero pizza de vez",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(false);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
      expect(enviar(r.acoes)!.etapa, t).toBe(1);
      expect(enviar(r.acoes)!.texto, t).not.toBe(MENSAGEM_DESPEDIDA);
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(false);
      const tick = tickRajada(rajada.estado, T0 + 10 * MIN);
      expect(tick.responder, t).toBe(true);
      expect(tick.textoJunto, t).toBe(t);
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(temLink(cd.acoes), t).toBe(false);
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "conversa_encerrada_cooldown" }]);
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes, t).toContainEqual(
        { tipo: "avisar_atendente", motivo: "link_encurtado" });
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes), t).toBeUndefined();
      for (const status of ["cozinha", "saiu"] as const) {
        const coz = decidirResposta(em(status), { tipo: "texto", texto: t }, T0, op());
        expect(coz.acoes, `${status}: ${t}`).toEqual([
          { tipo: "avisar_atendente", motivo: "pergunta_em_andamento" },
          { tipo: "silencio", motivo: "pergunta_em_andamento" },
        ]);
        expect(temLink(coz.acoes), `${status}: ${t}`).toBe(false);
        expect(enviar(coz.acoes), `${status}: ${t}`).toBeUndefined();
      }
    }
  });

  it("opt-out reauditoria39: querer pedir junto vence com link e guardas encerram", () => {
    for (const t of [
      "ô moça comigo não falem mais, quero pedir pizza",
      "evitem ficar ligando e/ou falando comigo, quero pedir",
      "não fiquem ligando/falando comigo, quero pedir",
      "pra mim não liguem mais chefe, quero pedir pizza",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(true);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
      expect(enviar(r.acoes)!.texto, t).not.toBe(MENSAGEM_DESPEDIDA);
    }
    for (const t of [
      "ô moça, comigo não falem mais",
      "ô moça não falem comigo mais",
      "ô comigo não falem mais",
      "ei moça comigo não falem mais",
      "parem de ficar ligando e/ou falando comigo",
      "chega de ficar ligando/falando comigo",
      "deixa de ficar ligando bem como falando comigo",
      "comigo não falem mais moça",
      "pra mim não falem mais chefe",
    ]) {
      expect(ehDesistencia(t), t).toBe(true);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
    }
  });

  it("opt-out reauditoria39: sonda matriz ô+vocativo/conector/vocativo final uniforme; escopo fora", () => {
    // Ô/o/ôô + vocativo sem vírgula igual com vírgula e
    // igual a ordem normal, todos os restos topicalizados.
    for (const part of ["ô", "o", "ôô"]) {
      for (const vocativo of ["moça", "galera", "chefe",
        "mano", "vizinho", "colega", "amigo", "dona",
        "rapaz", "turma", "pessoal", "gente", "atendente",
        "Maria Clara", "dona Maria Clara",
        "seu João Pedro", "meu amigo", "gente boa"]) {
        for (const resto of ["comigo não falem mais",
          "com a gente não conversem de vez",
          "pra mim não falem de vez"]) {
          expect(ehDesistencia(`${part} ${vocativo} ${resto}`),
            `${part} ${vocativo} ${resto}`).toBe(true);
        }
      }
    }
    // Coordenação e/ou, barra e formais em todas as
    // cabeças, igual parem/chega/deixa e igual e/ou ainda.
    for (const cabeca of ["evitem ficar", "evitem estar",
      "proibido ficar", "proibido estar", "não fiquem",
      "não estejam", "não voltem a ficar", "evitem",
      "proibido", "parem de ficar", "chega de ficar",
      "deixa de ficar"]) {
      for (const par of ["ligando e/ou falando comigo",
        "ligando/falando comigo",
        "ligando bem como falando comigo",
        "ligando assim como falando comigo",
        "ligando tanto quanto falando comigo",
        "ligando nem tampouco falando comigo",
        "ligando então e falando comigo"]) {
        expect(ehDesistencia(`${cabeca} ${par}`),
          `${cabeca} ${par}`).toBe(true);
      }
    }
    // Vocativo no fim em todos os verbos, nas duas ordens,
    // igual falar já encerrava.
    for (const verbo of ["liguem", "chamem", "telefonem",
      "falem", "conversem", "escrevam", "contatem"]) {
      for (const vocativo of ["chefe", "moça", "galera",
        "Maria Clara"]) {
        expect(ehDesistencia(
          `pra mim não ${verbo} mais ${vocativo}`),
          `pra mim não ${verbo} mais ${vocativo}`).toBe(true);
        expect(ehDesistencia(
          `não ${verbo} pra mim mais ${vocativo}`),
          `não ${verbo} pra mim mais ${vocativo}`).toBe(true);
        expect(ehDesistencia(
          `comigo não ${verbo} mais ${vocativo}`),
          `comigo não ${verbo} mais ${vocativo}`).toBe(true);
      }
    }
    // Escopo continua fora na matriz nova.
    for (const t of ["ô moça só comigo não falem mais",
      "ô moça comigo não falem hoje",
      "ô galera comigo não falem essa semana",
      "evitem ficar ligando e/ou falando comigo hoje",
      "evitem ficar ligando/fazendo comida",
      "evitem ficar ligando bem como fazendo comida",
      "vocês ficam ligando e/ou falando comigo",
      "pra mim não liguem hoje chefe",
      "não liguem pra gerente mais chefe",
      "vocês liguem pra mim chefe"]) {
      expect(ehDesistencia(t), t).toBe(false);
    }
  });
});

describe("reauditoria 40: tanto X quanto Y uniforme e intensificador sem não", () => {
  const s0 = () => criarSessao("55999990000");
  const em = (statusPedido: "cozinha" | "saiu"): SessaoConversa =>
    ({ ...criarSessao("55999990000"), statusPedido, etapaEnviada: 3, ultimaAtividadeMs: T0 });
  // Claro do FURO: "tanto X quanto Y" nas cabeças que
  // voltaram (proibido estar, não voltem a ficar, sem/nada
  // de ficar ou direto), gerúndio/infinitivo/pares novos, e
  // intensificador inicial sem "não" com
  // liguem/telefonem/chamem/falem.
  const CLARO = [
    "proibido estar tanto ligando quanto falando comigo",
    "proibido estar tanto telefonando quanto chamando pra mim",
    "proibido estar tanto ligar quanto falar comigo",
    "não voltem a ficar tanto ligando quanto falando comigo",
    "não voltem a ficar tanto ligar quanto falar comigo",
    "sem ficar tanto ligando quanto falando comigo",
    "nada de ficar tanto ligando quanto falando comigo",
    "sem tanto ligar quanto falar comigo",
    "nada de tanto ligar quanto falar comigo",
    "sem tanto ligando quanto falando comigo",
    "nada de tanto ligando quanto falando comigo",
    "sem ficar tanto telefonando quanto chamando pra mim",
    "proibido estar tanto contatando quanto escrevendo pra mim",
    "nada de tanto mandar mensagem quanto ligar pra mim",
    "sem tanto ligar pra mim quanto falar comigo",
    // intensificador sem "não"
    "de jeito nenhum me liguem mais",
    "de jeito nenhum me telefonem mais",
    "de jeito nenhum me chamem mais",
    "de jeito nenhum falem comigo mais",
    "de jeito nenhum liguem pra mim mais",
    "de forma alguma me liguem mais",
    "de maneira nenhuma me liguem mais",
    "de forma nenhuma me telefonem mais",
    "de maneira alguma falem comigo mais",
    "de jeito nenhum comigo falem mais",
    "de jeito nenhum pra mim liguem mais",
    "ô chefe de jeito nenhum me liguem mais",
    "de jeito nenhum, me liguem mais",
    "me liguem mais, de jeito nenhum",
    "me liguem mais de jeito nenhum",
  ];

  it("opt-out reauditoria40: tanto X quanto Y e intensificador sem não encerram nos 5 caminhos", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of CLARO) {
      expect(ehDesistencia(t), t).toBe(true);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "desistencia_ja_encerrada" }]);
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes.some((a) => a.tipo === "avisar_atendente"), t).toBe(true);
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(true);
      expect(enviar(rajada.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      expect(tickRajada(rajada.estado, T0 + 10 * MIN).responder, t).toBe(false);
      for (const status of ["cozinha", "saiu"] as const) {
        const coz = decidirResposta(em(status), { tipo: "texto", texto: t }, T0, op());
        expect(coz.acoes, `${status}: ${t}`).toContainEqual(
          { tipo: "avisar_atendente", motivo: "cancelar_pedido_em_andamento", urgente: true });
        expect(temLink(coz.acoes), `${status}: ${t}`).toBe(false);
        expect(enviar(coz.acoes), `${status}: ${t}`).toBeUndefined();
      }
    }
  });

  it("opt-out reauditoria40: escopo hoje/essa semana/terceiro/comida/positivo segue sequência/link nos 5 caminhos", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of [
      "proibido estar tanto ligando quanto falando comigo hoje",
      "sem tanto ligar quanto falar comigo essa semana",
      "nada de tanto ligando quanto falando amanhã",
      "proibido estar tanto ligando quanto fazendo comida",
      "sem tanto fazendo comida quanto ligando pra mim",
      "vocês ficam tanto ligando quanto falando comigo",
      "proibido estar tanto ligando quanto falando pra gerente",
      "sem tanto ligar quanto falar pro motoboy",
      "de jeito nenhum me liguem hoje",
      "de forma alguma falem comigo essa semana",
      "de maneira nenhuma liguem pra gerente mais",
      "de jeito nenhum falem com o motoboy mais",
      "de jeito nenhum mandem coca mais",
      "de jeito nenhum vocês podem falar comigo",
      "hoje, de jeito nenhum, me liguem mais",
      "me liguem mais, de jeito nenhum, hoje",
      // menores sem decisão, não mexidos
      "sem mimo",
      "dispenso mimo",
      "zero pizza",
      "sem rodízio",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(false);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
      expect(enviar(r.acoes)!.etapa, t).toBe(1);
      expect(enviar(r.acoes)!.texto, t).not.toBe(MENSAGEM_DESPEDIDA);
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(false);
      const tick = tickRajada(rajada.estado, T0 + 10 * MIN);
      expect(tick.responder, t).toBe(true);
      expect(tick.textoJunto, t).toBe(t);
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(temLink(cd.acoes), t).toBe(false);
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "conversa_encerrada_cooldown" }]);
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes, t).toContainEqual(
        { tipo: "avisar_atendente", motivo: "link_encurtado" });
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes), t).toBeUndefined();
      for (const status of ["cozinha", "saiu"] as const) {
        const coz = decidirResposta(em(status), { tipo: "texto", texto: t }, T0, op());
        expect(coz.acoes, `${status}: ${t}`).toEqual([
          { tipo: "avisar_atendente", motivo: "pergunta_em_andamento" },
          { tipo: "silencio", motivo: "pergunta_em_andamento" },
        ]);
        expect(temLink(coz.acoes), `${status}: ${t}`).toBe(false);
        expect(enviar(coz.acoes), `${status}: ${t}`).toBeUndefined();
      }
    }
  });

  it("opt-out reauditoria40: querer pedir junto vence com link e guardas encerram", () => {
    for (const t of [
      "proibido estar tanto ligando quanto falando comigo, quero pedir pizza",
      "sem tanto ligar quanto falar comigo, quero pedir",
      "de jeito nenhum me liguem mais, quero pedir pizza",
      "de forma alguma falem comigo mais, quero pedir",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(true);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
      expect(enviar(r.acoes)!.texto, t).not.toBe(MENSAGEM_DESPEDIDA);
    }
    for (const t of [
      "proibido estar ligando tanto quanto falando comigo",
      "sem ligando tanto quanto falando comigo",
      "evitem ficar tanto ligando quanto falando comigo",
      "parem de ficar tanto ligando quanto falando comigo",
      "de jeito nenhum não me liguem mais",
      "não me liguem de jeito nenhum",
      "de jeito nenhum comigo não falem mais",
      "não me liguem mais",
    ]) {
      expect(ehDesistencia(t), t).toBe(true);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
    }
  });

  it("opt-out reauditoria40: sonda matriz tanto X quanto Y em todas as cabeças e intensificador nos verbos; escopo fora", () => {
    // Tanto X quanto Y uniforme em todas as cabeças, em
    // gerúndio e infinitivo, igual "ligando tanto quanto
    // falando" já encerrava.
    for (const cabeca of ["evitem ficar", "proibido ficar",
      "proibido estar", "não fiquem", "não estejam",
      "não voltem a ficar", "evitem", "proibido",
      "evite ficar", "não fique", "nunca fiquem",
      "jamais estejam", "sem ficar", "nada de ficar",
      "sem", "nada de", "parem de ficar", "chega de ficar",
      "deixa de ficar", "parem de"]) {
      for (const par of ["tanto ligando quanto falando comigo",
        "tanto telefonando quanto chamando pra mim"]) {
        expect(ehDesistencia(`${cabeca} ${par}`),
          `${cabeca} ${par}`).toBe(true);
      }
    }
    for (const cabeca of ["evitem ficar", "proibido ficar",
      "proibido estar", "não fiquem", "não estejam",
      "não voltem a ficar", "evitem", "proibido",
      "sem ficar", "nada de ficar", "sem", "nada de",
      "parem de ficar", "chega de ficar", "deixa de ficar",
      "parem de"]) {
      for (const par of ["tanto ligar quanto falar comigo",
        "tanto telefonar quanto chamar pra mim"]) {
        expect(ehDesistencia(`${cabeca} ${par}`),
          `${cabeca} ${par}`).toBe(true);
      }
    }
    // Intensificador sem "não" em todos os verbos da
    // guarda, sinônimos da mesma construção idem.
    for (const frase of ["de jeito nenhum", "de forma alguma",
      "de maneira nenhuma", "de forma nenhuma",
      "de maneira alguma", "de modo nenhum"]) {
      for (const resto of ["me liguem mais",
        "me telefonem mais", "me chamem mais",
        "falem comigo mais"]) {
        expect(ehDesistencia(`${frase} ${resto}`),
          `${frase} ${resto}`).toBe(true);
      }
    }
    // Escopo continua fora na matriz nova.
    for (const t of [
      "proibido estar tanto ligando quanto falando comigo hoje",
      "sem tanto ligar quanto falar comigo essa semana",
      "proibido estar tanto ligando quanto fazendo comida",
      "vocês ficam tanto ligando quanto falando comigo",
      "de jeito nenhum me liguem hoje",
      "de forma alguma falem comigo essa semana",
      "de maneira nenhuma liguem pra gerente mais",
      "de jeito nenhum quero coca",
      "sem mimo", "dispenso mimo", "zero pizza",
      "sem rodízio",
    ]) {
      expect(ehDesistencia(t), t).toBe(false);
    }
  });
});

describe("reauditoria 41: tanto X, quanto Y com vírgula, item pizza/cardápio no intensificador e em momento algum", () => {
  const s0 = () => criarSessao("55999990000");
  const em = (statusPedido: "cozinha" | "saiu"): SessaoConversa =>
    ({ ...criarSessao("55999990000"), statusPedido, etapaEnviada: 3, ultimaAtividadeMs: T0 });
  // Claro do FURO: "tanto X, quanto Y" com vírgula nas cabeças
  // que voltaram (proibido estar, não voltem/tornem a ficar,
  // sem/nada de ficar ou direto), gerúndio/infinitivo/pares
  // novos/tripla/vocativo, e "em momento algum/nenhum" nos
  // mesmos restos de em tempo/hipótese algum.
  const CLARO = [
    "proibido estar tanto ligando, quanto falando comigo",
    "proibido estar tanto telefonando, quanto chamando pra mim",
    "proibido estar tanto ligar, quanto falar comigo",
    "não voltem a ficar tanto ligando, quanto falando comigo",
    "não tornem a ficar tanto ligar, quanto falar comigo",
    "sem ficar tanto ligando, quanto falando comigo",
    "nada de ficar tanto ligando, quanto falando comigo",
    "sem tanto ligar, quanto falar comigo",
    "nada de tanto ligar, quanto falar comigo",
    "sem tanto ligando, quanto falando comigo",
    "nada de tanto ligando, quanto falando comigo",
    "sem tanto incomodando, quanto procurando a gente",
    "proibido estar tanto ligando, quanto falando, quanto chamando comigo",
    "ô doutora, proibido estar tanto ligando, quanto falando comigo",
    "doutora sem tanto ligar, quanto falar comigo",
    // em momento algum/nenhum, mesma construção do intensificador
    "em momento algum me liguem mais",
    "em momento algum me telefonem mais",
    "em momento algum me escrevam mais",
    "em momento algum falem comigo mais",
    "em momento nenhum falem comigo mais",
    "de momento algum me liguem mais",
    "em nenhum momento me liguem mais",
    "em momento algum comigo falem mais",
    "me liguem mais em momento algum",
    "em momento algum, me liguem mais",
    "me liguem mais, em momento algum",
    "evitem me ligar em momento algum",
  ];

  it("opt-out reauditoria41: tanto X, quanto Y com vírgula e em momento algum encerram nos 5 caminhos", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of CLARO) {
      expect(ehDesistencia(t), t).toBe(true);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "desistencia_ja_encerrada" }]);
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes.some((a) => a.tipo === "avisar_atendente"), t).toBe(true);
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(true);
      expect(enviar(rajada.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      expect(tickRajada(rajada.estado, T0 + 10 * MIN).responder, t).toBe(false);
      for (const status of ["cozinha", "saiu"] as const) {
        const coz = decidirResposta(em(status), { tipo: "texto", texto: t }, T0, op());
        expect(coz.acoes, `${status}: ${t}`).toContainEqual(
          { tipo: "avisar_atendente", motivo: "cancelar_pedido_em_andamento", urgente: true });
        expect(temLink(coz.acoes), `${status}: ${t}`).toBe(false);
        expect(enviar(coz.acoes), `${status}: ${t}`).toBeUndefined();
      }
    }
  });

  it("opt-out reauditoria41: escopo e item pizza/cardápio no intensificador seguem sequência/link nos 5 caminhos", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of [
      // escopo do tanto com vírgula e do momento
      "proibido estar tanto ligando, quanto falando comigo hoje",
      "sem tanto ligar, quanto falar comigo essa semana",
      "proibido estar tanto ligando, quanto fazendo comida",
      "vocês podem tanto ligar, quanto falar comigo",
      "proibido estar tanto ligando, quanto falando pra gerente",
      "em momento algum me liguem hoje",
      "em momento algum falem comigo essa semana",
      "em momento algum vocês podem falar comigo",
      // item pizza/cardápio veta no intensificador igual com "não"
      "de jeito nenhum mandem pizza mais",
      "não mandem pizza mais",
      "de jeito nenhum quero pizza",
      "não quero pizza",
      "de jeito nenhum quero uma pizza",
      "de jeito nenhum quero cardápio",
      "não quero cardápio",
      "de jeito nenhum quero o cardápio",
      "em momento algum quero pizza",
      "quero pizza, de jeito nenhum",
      "de jeito nenhum, quero cardápio",
      "de jeito nenhum quero coca",
      // menores sem decisão, não mexidos
      "sem mimo",
      "dispenso mimo",
      "zero pizza",
      "sem rodízio",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(false);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
      expect(enviar(r.acoes)!.etapa, t).toBe(1);
      expect(enviar(r.acoes)!.texto, t).not.toBe(MENSAGEM_DESPEDIDA);
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(false);
      const tick = tickRajada(rajada.estado, T0 + 10 * MIN);
      expect(tick.responder, t).toBe(true);
      expect(tick.textoJunto, t).toBe(t);
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(temLink(cd.acoes), t).toBe(false);
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "conversa_encerrada_cooldown" }]);
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes, t).toContainEqual(
        { tipo: "avisar_atendente", motivo: "link_encurtado" });
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes), t).toBeUndefined();
      for (const status of ["cozinha", "saiu"] as const) {
        const coz = decidirResposta(em(status), { tipo: "texto", texto: t }, T0, op());
        expect(coz.acoes, `${status}: ${t}`).toEqual([
          { tipo: "avisar_atendente", motivo: "pergunta_em_andamento" },
          { tipo: "silencio", motivo: "pergunta_em_andamento" },
        ]);
        expect(temLink(coz.acoes), `${status}: ${t}`).toBe(false);
        expect(enviar(coz.acoes), `${status}: ${t}`).toBeUndefined();
      }
    }
  });

  it("opt-out reauditoria41: querer pedir junto vence com link e guardas encerram", () => {
    for (const t of [
      "proibido estar tanto ligando, quanto falando comigo, quero pedir pizza",
      "sem tanto ligar, quanto falar comigo, quero pedir",
      "de jeito nenhum quero pizza, quero pedir",
      "de jeito nenhum mandem pizza mais, quero pedir pizza",
      "em momento algum me liguem mais, quero pedir pizza",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(true);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
      expect(enviar(r.acoes)!.texto, t).not.toBe(MENSAGEM_DESPEDIDA);
    }
    for (const t of [
      // sem vírgula e e/ou com vírgula já encerravam
      "proibido estar tanto ligando quanto falando comigo",
      "sem tanto ligar quanto falar comigo",
      "proibido estar ligando, e/ou falando comigo",
      "sem ligando, e falando comigo",
      // outra negação forte e pedir/link/cardápio-objeto seguem
      "nunca mais quero uma pizza",
      "nem pensar quero pizza",
      "de jeito nenhum quero pedir",
      "de jeito nenhum manda o link",
      "de jeito nenhum quero saber de pizza",
      "de jeito nenhum mandem cardápio mais",
      "de jeito nenhum quero mais cardápio",
      "em tempo algum me liguem mais",
      "em hipótese alguma me liguem mais",
      "não me liguem mais",
    ]) {
      expect(ehDesistencia(t), t).toBe(true);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
    }
  });

  it("opt-out reauditoria41: sonda matriz tanto X, quanto Y em todas as cabeças, momento nos restos e item vetado; escopo fora", () => {
    // Tanto X, quanto Y com vírgula uniforme em todas as
    // cabeças, em gerúndio e infinitivo, igual sem vírgula.
    for (const cabeca of ["evitem ficar", "proibido ficar",
      "proibido estar", "não fiquem", "não estejam",
      "não voltem a ficar", "não tornem a ficar", "evitem",
      "proibido", "evite ficar", "não fique", "nunca fiquem",
      "jamais estejam", "sem ficar", "nada de ficar",
      "sem", "nada de", "parem de ficar", "chega de ficar",
      "deixa de ficar", "parem de"]) {
      for (const par of ["tanto ligando, quanto falando comigo",
        "tanto telefonando, quanto chamando pra mim"]) {
        expect(ehDesistencia(`${cabeca} ${par}`),
          `${cabeca} ${par}`).toBe(true);
      }
    }
    for (const cabeca of ["evitem ficar", "proibido ficar",
      "proibido estar", "não fiquem", "não estejam",
      "não voltem a ficar", "evitem", "proibido",
      "sem ficar", "nada de ficar", "sem", "nada de",
      "parem de ficar", "chega de ficar", "deixa de ficar",
      "parem de"]) {
      for (const par of ["tanto ligar, quanto falar comigo",
        "tanto telefonar, quanto chamar pra mim"]) {
        expect(ehDesistencia(`${cabeca} ${par}`),
          `${cabeca} ${par}`).toBe(true);
      }
    }
    // Momento na construção do intensificador, nos mesmos
    // restos de tempo/hipótese, também invertido.
    for (const frase of ["em momento algum", "em momento nenhum",
      "de momento algum", "de momento nenhum",
      "sob momento algum", "em nenhum momento",
      "de nenhum momento"]) {
      for (const resto of ["me liguem mais",
        "me telefonem mais", "me escrevam mais",
        "falem comigo mais"]) {
        expect(ehDesistencia(`${frase} ${resto}`),
          `${frase} ${resto}`).toBe(true);
      }
    }
    // Item pizza/cardápio veta em todo intensificador da
    // construção, igual com "não" e igual coca já vetava.
    for (const frase of ["de jeito nenhum", "de forma alguma",
      "de maneira nenhuma", "em hipótese alguma",
      "em momento algum", "de nenhuma forma",
      "em nenhuma hipótese"]) {
      for (const resto of ["quero pizza", "quero uma pizza",
        "mandem pizza mais", "quero cardápio",
        "quero o cardápio", "quero menu", "quero coca"]) {
        expect(ehDesistencia(`${frase} ${resto}`),
          `${frase} ${resto}`).toBe(false);
        expect(querPedirDeVerdade(`${frase} ${resto}`),
          `${frase} ${resto}`).toBe(false);
      }
    }
    // Escopo continua fora na matriz nova.
    for (const t of [
      "proibido estar tanto ligando, quanto falando comigo hoje",
      "sem tanto ligar, quanto falar comigo essa semana",
      "proibido estar tanto ligando, quanto fazendo comida",
      "vocês ficam tanto ligando, quanto falando comigo",
      "em momento algum me liguem hoje",
      "em momento algum falem comigo essa semana",
      "em momento algum liguem pra gerente mais",
      "de jeito nenhum quero pizza hoje",
      "sem mimo", "dispenso mimo", "zero pizza",
      "sem rodízio",
    ]) {
      expect(ehDesistencia(t), t).toBe(false);
    }
  });
});

describe("reauditoria 42: hora/ocasião/caso/situação/instante no intensificador, item sozinho com artigo, tanto…como e sem/nada de voltar a ficar, em algum momento positivo", () => {
  const s0 = () => criarSessao("55999990000");
  const em = (statusPedido: "cozinha" | "saiu"): SessaoConversa =>
    ({ ...criarSessao("55999990000"), statusPedido, etapaEnviada: 3, ultimaAtividadeMs: T0 });
  // Claro do FURO: substantivos vizinhos de momento/tempo na
  // construção do intensificador, tanto…como nas cabeças de
  // sempre e sem/nada de voltar a ficar/ligar até sem tanto.
  const CLARO = [
    "em hora alguma me liguem mais",
    "em hora nenhuma falem comigo mais",
    "de hora alguma me chamem mais",
    "em nenhuma hora me escrevam mais",
    "em ocasião alguma me liguem mais",
    "em ocasião nenhuma falem comigo mais",
    "em nenhuma ocasião me liguem mais",
    "em caso algum me liguem mais",
    "em caso nenhum falem comigo mais",
    "em nenhum caso me liguem mais",
    "em situação alguma me liguem mais",
    "em nenhuma situação falem comigo mais",
    "em instante algum me liguem mais",
    "em nenhum instante falem comigo mais",
    "em segundo algum me liguem mais",
    "me liguem mais em hora alguma",
    "em hora alguma, me liguem mais",
    "evitem me ligar em hora alguma",
    // tanto…como, mesma correlativa de tanto…quanto
    "proibido estar tanto ligando, como falando comigo",
    "proibido estar tanto ligando como falando comigo",
    "proibido estar tanto ligar, como falar comigo",
    "sem tanto ligando, como falando comigo",
    "nada de tanto ligando, como falando comigo",
    "sem tanto ligar, como falar comigo",
    "não voltem a ficar tanto ligando, como falando comigo",
    "sem ficar tanto ligando, como falando comigo",
    // sem/nada de voltar a ficar/ligar, até sem tanto
    "sem voltar a ficar ligando",
    "sem voltar a ligar",
    "nada de voltar a ficar ligando",
    "nada de voltar a ligar",
    "sem voltar a ficar tanto ligando, quanto falando comigo",
    "nada de voltar a ficar tanto ligando, quanto falando comigo",
    "sem voltar a ficar tanto ligando, como falando comigo",
  ];

  it("opt-out reauditoria42: hora/ocasião/caso/situação/instante, tanto…como e voltar a ficar encerram nos 5 caminhos", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of CLARO) {
      expect(ehDesistencia(t), t).toBe(true);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "desistencia_ja_encerrada" }]);
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes.some((a) => a.tipo === "avisar_atendente"), t).toBe(true);
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(true);
      expect(enviar(rajada.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      expect(tickRajada(rajada.estado, T0 + 10 * MIN).responder, t).toBe(false);
      for (const status of ["cozinha", "saiu"] as const) {
        const coz = decidirResposta(em(status), { tipo: "texto", texto: t }, T0, op());
        expect(coz.acoes, `${status}: ${t}`).toContainEqual(
          { tipo: "avisar_atendente", motivo: "cancelar_pedido_em_andamento", urgente: true });
        expect(temLink(coz.acoes), `${status}: ${t}`).toBe(false);
        expect(enviar(coz.acoes), `${status}: ${t}`).toBeUndefined();
      }
    }
  });

  it("opt-out reauditoria42: item sozinho com artigo, em algum momento positivo e escopo seguem sequência/link nos 5 caminhos", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of [
      // item sozinho com artigo veta igual sem artigo
      "de jeito nenhum uma pizza",
      "de jeito nenhum a pizza",
      "de jeito nenhum um cardápio",
      "de jeito nenhum o cardápio",
      "de jeito nenhum o menu",
      "de forma alguma uma pizza",
      "em hipótese alguma o cardápio",
      "em hora alguma uma pizza",
      "em ocasião alguma o cardápio",
      "uma pizza, de jeito nenhum",
      // veto de pizza/cardápio nos substantivos novos
      "em hora alguma quero pizza",
      "em ocasião alguma quero cardápio",
      "em caso algum quero uma pizza",
      "em situação alguma mandem pizza mais",
      // algum/alguma antes do substantivo é positivo
      "em algum momento me liguem mais",
      "em algum momento falem comigo mais",
      "em alguma hora me liguem mais",
      "em alguma ocasião falem comigo mais",
      "em algum caso me chamem mais",
      "de alguma forma me liguem mais",
      // escopo das famílias novas
      "em hora alguma me liguem hoje",
      "em ocasião alguma falem comigo essa semana",
      "em caso algum liguem pra gerente mais",
      "em situação alguma vocês podem falar comigo",
      "proibido estar tanto ligando, como falando comigo hoje",
      "proibido estar tanto ligando, como fazendo comida",
      "vocês podem tanto ligar, como falar comigo",
      "sem voltar a ficar ligando hoje",
      "sem voltar a casa",
      // menores sem decisão, não mexidos
      "sem mimo",
      "dispenso mimo",
      "zero pizza",
      "sem rodízio",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(false);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
      expect(enviar(r.acoes)!.etapa, t).toBe(1);
      expect(enviar(r.acoes)!.texto, t).not.toBe(MENSAGEM_DESPEDIDA);
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(false);
      const tick = tickRajada(rajada.estado, T0 + 10 * MIN);
      expect(tick.responder, t).toBe(true);
      expect(tick.textoJunto, t).toBe(t);
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(temLink(cd.acoes), t).toBe(false);
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "conversa_encerrada_cooldown" }]);
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes, t).toContainEqual(
        { tipo: "avisar_atendente", motivo: "link_encurtado" });
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes), t).toBeUndefined();
      for (const status of ["cozinha", "saiu"] as const) {
        const coz = decidirResposta(em(status), { tipo: "texto", texto: t }, T0, op());
        expect(coz.acoes, `${status}: ${t}`).toEqual([
          { tipo: "avisar_atendente", motivo: "pergunta_em_andamento" },
          { tipo: "silencio", motivo: "pergunta_em_andamento" },
        ]);
        expect(temLink(coz.acoes), `${status}: ${t}`).toBe(false);
        expect(enviar(coz.acoes), `${status}: ${t}`).toBeUndefined();
      }
    }
    // "em algum momento quero pizza" é querer positivo.
    expect(querPedirDeVerdade("em algum momento quero pizza")).toBe(true);
    expect(ehDesistencia("em algum momento quero pizza")).toBe(false);
  });

  it("opt-out reauditoria42: querer pedir junto vence com link e guardas encerram", () => {
    for (const t of [
      "em hora alguma me liguem mais, quero pedir pizza",
      "proibido estar tanto ligando, como falando comigo, quero pedir",
      "sem voltar a ficar ligando, quero pedir pizza",
      "de jeito nenhum uma pizza, quero pedir",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(true);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
      expect(enviar(r.acoes)!.texto, t).not.toBe(MENSAGEM_DESPEDIDA);
    }
    for (const t of [
      // guardas nos substantivos novos e controles de sempre
      "em hora alguma quero pedir",
      "em ocasião alguma manda o link",
      "em caso algum quero saber de pizza",
      "em situação alguma mandem cardápio mais",
      "em instante algum quero mais cardápio",
      "nunca mais uma pizza",
      "nem pensar uma pizza",
      "em nenhum momento me liguem mais",
      "de nenhuma forma me liguem mais",
      "em momento algum me liguem mais",
      "sem ficar tanto ligando, quanto falando comigo",
      "não voltem a ficar tanto ligando, quanto falando comigo",
    ]) {
      expect(ehDesistencia(t), t).toBe(true);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
    }
  });

  it("opt-out reauditoria42: sonda matriz substantivos novos, item com artigo, tanto…como nas cabeças e voltar a; escopo fora", () => {
    // Substantivos novos em todas as formas da construção,
    // nos mesmos restos de momento/tempo/hipótese.
    for (const frase of ["em hora alguma", "em hora nenhuma",
      "de hora alguma", "sob hora alguma", "em nenhuma hora",
      "em ocasião alguma", "em nenhuma ocasião",
      "em caso algum", "em nenhum caso",
      "em situação alguma", "em nenhuma situação",
      "em instante algum", "em nenhum instante",
      "em segundo algum", "em nenhum segundo"]) {
      for (const resto of ["me liguem mais", "falem comigo mais",
        "me chamem mais", "me escrevam mais"]) {
        expect(ehDesistencia(`${frase} ${resto}`),
          `${frase} ${resto}`).toBe(true);
      }
    }
    // Item sozinho com artigo veta em todo intensificador.
    for (const frase of ["de jeito nenhum", "de forma alguma",
      "em hipótese alguma", "em momento algum", "em hora alguma",
      "em ocasião alguma", "em nenhum caso"]) {
      for (const item of ["uma pizza", "a pizza", "um cardápio",
        "o cardápio", "o menu", "pizza", "cardápio"]) {
        expect(ehDesistencia(`${frase} ${item}`),
          `${frase} ${item}`).toBe(false);
        expect(querPedirDeVerdade(`${frase} ${item}`),
          `${frase} ${item}`).toBe(false);
      }
    }
    // Tanto…como uniforme em todas as cabeças, gerúndio e
    // infinitivo, com/sem vírgula, igual tanto…quanto.
    for (const cabeca of ["evitem ficar", "proibido ficar",
      "proibido estar", "não fiquem", "não estejam",
      "não voltem a ficar", "não tornem a ficar", "evitem",
      "proibido", "evite ficar", "não fique", "nunca fiquem",
      "jamais estejam", "sem ficar", "nada de ficar",
      "sem", "nada de", "parem de ficar", "chega de ficar",
      "deixa de ficar", "parem de", "sem voltar a ficar",
      "nada de voltar a ficar"]) {
      for (const par of ["tanto ligando, como falando comigo",
        "tanto ligando como falando comigo",
        "tanto telefonando, como chamando pra mim"]) {
        expect(ehDesistencia(`${cabeca} ${par}`),
          `${cabeca} ${par}`).toBe(true);
      }
    }
    for (const cabeca of ["proibido estar", "sem", "nada de",
      "não voltem a ficar", "sem ficar", "evitem"]) {
      for (const par of ["tanto ligar, como falar comigo",
        "tanto ligar como falar comigo"]) {
        expect(ehDesistencia(`${cabeca} ${par}`),
          `${cabeca} ${par}`).toBe(true);
      }
    }
    // Sem/nada de voltar/tornar a ficar/ligar e vizinhos.
    for (const t of [
      "sem voltar a ficar ligando", "sem voltar a ligar",
      "nada de voltar a ficar ligando", "nada de voltar a ligar",
      "sem tornar a ficar ligando", "nada de tornar a ligar",
      "sem voltar a falar comigo",
      "sem voltar a mandar mensagem pra mim",
      "evitem voltar a ligar", "proibido voltar a ficar ligando",
    ]) {
      expect(ehDesistencia(t), t).toBe(true);
    }
    // Algum/alguma antes é positivo; escopo continua fora.
    for (const t of [
      "em algum momento me liguem mais",
      "em alguma hora me liguem mais",
      "em alguma ocasião falem comigo mais",
      "em algum caso me chamem mais",
      "em alguma situação me escrevam mais",
      "em algum instante me liguem mais",
      "de alguma forma me liguem mais",
      "em hora alguma me liguem hoje",
      "em ocasião alguma falem comigo essa semana",
      "em caso algum liguem pra gerente mais",
      "proibido estar tanto ligando, como falando comigo hoje",
      "sem tanto ligar, como falar comigo essa semana",
      "vocês ficam tanto ligando, como falando comigo",
      "sem voltar a ficar ligando essa semana",
      "sem voltar a pedir pizza",
      "sem mimo", "dispenso mimo", "zero pizza",
      "sem rodízio",
    ]) {
      expect(ehDesistencia(t), t).toBe(false);
    }
  });
});

describe("reauditoria 43: por motivo algum/por nenhuma razão, item com determinante aquela/outra, parem de voltar a ficar e continuar aspectual", () => {
  const s0 = () => criarSessao("55999990000");
  const em = (statusPedido: "cozinha" | "saiu"): SessaoConversa =>
    ({ ...criarSessao("55999990000"), statusPedido, etapaEnviada: 3, ultimaAtividadeMs: T0 });
  // Claro do FURO: a preposição/nome comuns do intensificador,
  // voltar aspectual nas cabeças parem/chega/deixa de e
  // continuar aspectual em todas as cabeças.
  const CLARO = [
    "por motivo algum me liguem mais",
    "por nenhum motivo falem comigo mais",
    "por razão alguma me chamem mais",
    "por nenhuma razão me escrevam mais",
    "me liguem mais por motivo algum",
    "por motivo algum, me liguem mais",
    "chefe por nenhuma razão me liguem mais",
    "por razão alguma me liguem mais de vez",
    "evitem me ligar por motivo algum",
    "por motivo algum tanto ligando, como falando comigo",
    // parem/chega/deixa/pare/para de voltar a ficar/estar/ligar
    "parem de voltar a ligar",
    "chega de voltar a ligar",
    "deixa de voltar a falar comigo",
    "pare de voltar a me ligar",
    "para de voltar a ficar ligando",
    "parem de voltar a estar ligando",
    "chega de voltar a ficar tanto ligando, como falando comigo",
    "parem de tornar a ligar",
    // continuar aspectual em todas as cabeças
    "não continuem me ligando mais",
    "não continua me ligando",
    "não continue me ligando",
    "sem continuar ligando",
    "nada de continuar ligando",
    "sem continuar a ligar",
    "nada de continuar a falar comigo",
    "evitem continuar ligando",
    "proibido continuar ligando",
    "evite continuar falando comigo",
    "parem de continuar ligando",
    "chega de continuar falando comigo",
    "deixa de continuar ligando",
    "sem continuar tanto ligando, como falando comigo",
    "não continuem tanto ligando, quanto falando comigo",
    // guarda de outra negação com determinante no item
    "jamais quero aquela pizza",
    "jamais quero outra pizza",
    "não quero mais outro cardápio",
    "não quero mais aquele cardápio",
  ];

  it("opt-out reauditoria43: por motivo/razão, voltar nas cabeças parem e continuar encerram nos 5 caminhos", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of CLARO) {
      expect(ehDesistencia(t), t).toBe(true);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "desistencia_ja_encerrada" }]);
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes.some((a) => a.tipo === "avisar_atendente"), t).toBe(true);
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(true);
      expect(enviar(rajada.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      expect(tickRajada(rajada.estado, T0 + 10 * MIN).responder, t).toBe(false);
      for (const status of ["cozinha", "saiu"] as const) {
        const coz = decidirResposta(em(status), { tipo: "texto", texto: t }, T0, op());
        expect(coz.acoes, `${status}: ${t}`).toContainEqual(
          { tipo: "avisar_atendente", motivo: "cancelar_pedido_em_andamento", urgente: true });
        expect(temLink(coz.acoes), `${status}: ${t}`).toBe(false);
        expect(enviar(coz.acoes), `${status}: ${t}`).toBeUndefined();
      }
    }
  });

  it("opt-out reauditoria43: item com determinante aquela/outra veta, positivo e escopo seguem sequência/link nos 5 caminhos", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of [
      // item com determinante veta igual uma/essa no intensificador
      "de jeito nenhum aquela pizza",
      "de jeito nenhum aquele cardápio",
      "de jeito nenhum outra pizza",
      "de jeito nenhum outro cardápio",
      "de jeito nenhum uma outra pizza",
      "de jeito nenhum essa outra pizza",
      "aquela pizza, de jeito nenhum",
      "outra pizza de jeito nenhum",
      "em hora alguma quero aquela pizza",
      "em ocasião alguma quero outra pizza",
      "em situação alguma mandem aquela pizza mais",
      "de jeito nenhum mandem outra pizza",
      "por motivo algum quero pizza",
      "por nenhuma razão quero uma pizza",
      "por motivo algum aquela pizza",
      // algum/alguma antes é positivo; não quero mais + pizza idem uma
      "por algum motivo me liguem mais",
      "por alguma razão falem comigo mais",
      "não quero mais aquela pizza",
      "não quero mais outra pizza",
      // escopo das famílias novas
      "por motivo algum me liguem hoje",
      "por nenhuma razão falem comigo essa semana",
      "por motivo algum liguem pra gerente mais",
      "parem de voltar a ligar hoje",
      "parem de voltar a fazer comida",
      "chega de voltar a ligar pra gerente",
      "parem de voltar a casa",
      "não continuem ligando hoje",
      "sem continuar fazendo comida",
      "evitem continuar ligando pra gerente",
      "vocês podem continuar ligando",
      "podem continuar falando comigo",
      // menores sem decisão, não mexidos
      "sem mimo",
      "dispenso mimo",
      "zero pizza",
      "sem rodízio",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(false);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
      expect(enviar(r.acoes)!.etapa, t).toBe(1);
      expect(enviar(r.acoes)!.texto, t).not.toBe(MENSAGEM_DESPEDIDA);
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(false);
      const tick = tickRajada(rajada.estado, T0 + 10 * MIN);
      expect(tick.responder, t).toBe(true);
      expect(tick.textoJunto, t).toBe(t);
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(temLink(cd.acoes), t).toBe(false);
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "conversa_encerrada_cooldown" }]);
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes, t).toContainEqual(
        { tipo: "avisar_atendente", motivo: "link_encurtado" });
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes), t).toBeUndefined();
      for (const status of ["cozinha", "saiu"] as const) {
        const coz = decidirResposta(em(status), { tipo: "texto", texto: t }, T0, op());
        expect(coz.acoes, `${status}: ${t}`).toEqual([
          { tipo: "avisar_atendente", motivo: "pergunta_em_andamento" },
          { tipo: "silencio", motivo: "pergunta_em_andamento" },
        ]);
        expect(temLink(coz.acoes), `${status}: ${t}`).toBe(false);
        expect(enviar(coz.acoes), `${status}: ${t}`).toBeUndefined();
      }
    }
    // "por algum motivo quero pizza" é querer positivo.
    expect(querPedirDeVerdade("por algum motivo quero pizza")).toBe(true);
    expect(ehDesistencia("por algum motivo quero pizza")).toBe(false);
  });

  it("opt-out reauditoria43: querer pedir junto vence com link e guardas encerram", () => {
    for (const t of [
      "por motivo algum me liguem mais, quero pedir pizza",
      "parem de voltar a ligar, quero pedir pizza",
      "sem continuar ligando, quero pedir pizza",
      "de jeito nenhum aquela pizza, quero pedir",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(true);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
      expect(enviar(r.acoes)!.texto, t).not.toBe(MENSAGEM_DESPEDIDA);
    }
    for (const t of [
      // guardas no intensificador novo
      "por motivo algum quero pedir",
      "por nenhuma razão manda o link",
      "por razão alguma quero saber de pizza",
      "por nenhum motivo mandem cardápio mais",
      "por motivo algum quero mais cardápio",
      // guarda de outra negação com determinante, igual uma/essa
      "nunca mais aquela pizza",
      "nem pensar outra pizza",
      "jamais quero uma pizza",
      "jamais quero essa pizza",
      "não quero mais o cardápio",
      // controles de sempre
      "em momento algum me liguem mais",
      "sem voltar a ligar",
      "evitem voltar a ligar",
      "parem de ficar ligando",
      "não fiquem ligando",
    ]) {
      expect(ehDesistencia(t), t).toBe(true);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
    }
  });

  it("opt-out reauditoria43: sonda matriz por motivo/razão, determinante, voltar nas cabeças parem e continuar; escopo fora", () => {
    // Por motivo/razão em todas as formas, nos mesmos restos
    // de em hora/momento alguma.
    for (const frase of ["por motivo algum", "por nenhum motivo",
      "por razão alguma", "por nenhuma razão"]) {
      for (const resto of ["me liguem mais", "falem comigo mais",
        "me chamem mais", "me escrevam mais", "me procurem mais",
        "conversem comigo mais"]) {
        expect(ehDesistencia(`${frase} ${resto}`),
          `${frase} ${resto}`).toBe(true);
      }
    }
    // Item com determinante veta em todo intensificador.
    for (const frase of ["de jeito nenhum", "de forma alguma",
      "em hipótese alguma", "em momento algum", "em hora alguma",
      "em ocasião alguma", "em nenhum caso", "por motivo algum"]) {
      for (const item of ["aquela pizza", "aquele cardápio",
        "outra pizza", "outro cardápio", "uma outra pizza",
        "um outro cardápio", "essa outra pizza",
        "aquela outra pizza"]) {
        expect(ehDesistencia(`${frase} ${item}`),
          `${frase} ${item}`).toBe(false);
        expect(querPedirDeVerdade(`${frase} ${item}`),
          `${frase} ${item}`).toBe(false);
      }
    }
    // Voltar/tornar a uniforme nas cabeças parem/chega/deixa.
    for (const cabeca of ["parem", "chega", "deixa", "pare", "para"]) {
      for (const resto of ["de voltar a ligar",
        "de voltar a falar comigo", "de voltar a me ligar",
        "de voltar a ficar ligando", "de voltar a estar ligando",
        "de voltar a ficar tanto ligando, como falando comigo",
        "de tornar a ligar", "de tornar a ficar ligando"]) {
        expect(ehDesistencia(`${cabeca} ${resto}`),
          `${cabeca} ${resto}`).toBe(true);
      }
    }
    // Continuar aspectual em todas as cabeças e na coordenação.
    for (const t of [
      "não continuem ligando", "não continuem me ligando mais",
      "não continua me ligando", "não continue me ligando",
      "não continuem a ligar", "sem continuar ligando",
      "nada de continuar ligando", "sem continuar a ligar",
      "nada de continuar a falar comigo",
      "sem continuar falando comigo", "evitem continuar ligando",
      "proibido continuar ligando", "evite continuar falando comigo",
      "parem de continuar ligando", "chega de continuar falando comigo",
      "deixa de continuar ligando", "pare de continuar me ligando",
      "para de continuar falando comigo",
      "sem continuar tanto ligando, como falando comigo",
      "não continuem tanto ligando, quanto falando comigo",
      "parem de continuar tanto ligando, como falando comigo",
      "evitem continuar tanto ligando, como falando comigo",
      "proibido continuar tanto ligando, como falando comigo",
      "nada de continuar tanto ligando, como falando comigo",
    ]) {
      expect(ehDesistencia(t), t).toBe(true);
    }
    // Positivo/escopo/menores continuam fora.
    for (const t of [
      "por algum motivo me liguem mais",
      "por alguma razão falem comigo mais",
      "por motivo algum me liguem hoje",
      "por nenhuma razão falem comigo essa semana",
      "parem de voltar a ligar hoje",
      "parem de voltar a fazer comida",
      "parem de voltar a pedir pizza",
      "vocês podem voltar a ligar",
      "não continuem ligando hoje",
      "sem continuar fazendo comida",
      "evitem continuar ligando pra gerente",
      "vocês podem continuar ligando",
      "continuem ligando",
      "não quero mais aquela pizza",
      "sem mimo", "dispenso mimo", "zero pizza",
      "sem rodízio",
    ]) {
      expect(ehDesistencia(t), t).toBe(false);
    }
  });
});

describe("reauditoria 44: item com modificador, nunca mais/nem pensar plural, infinitivo pessoal aspectual e picada oi + item vetado", () => {
  const s0 = () => criarSessao("55999990000");
  const em = (statusPedido: "cozinha" | "saiu"): SessaoConversa =>
    ({ ...criarSessao("55999990000"), statusPedido, etapaEnviada: 3, ultimaAtividadeMs: T0 });
  const CLARO = [
    // nunca mais/nem pensar + item plural, igual singular
    "nunca mais pizzas", "nunca mais as pizzas",
    "nunca mais aquelas pizzas", "nunca mais outras pizzas",
    "nunca mais estas pizzas", "nunca mais essas pizzas",
    "nunca mais os cardápios", "nunca mais outros cardápios",
    "nunca mais aqueles cardápios", "nunca mais menus",
    "nunca mais os menus", "nem pensar pizzas",
    "nem pensar outras pizzas", "nem pensar os cardápios",
    "nem pensar menus", "nunca mais pizzas grandes",
    // infinitivo pessoal do aspectual em nada de/parem de
    "nada de continuarem ligando", "nada de continuarem a ligar",
    "nada de continuarem falando comigo",
    "nada de continuarem me ligando", "nada de ficarem ligando",
    "nada de voltarem a ligar", "parem de continuarem ligando",
    "chega de continuarem ligando", "deixa de continuarem ligando",
    "basta de continuarem ligando", "deixem de continuarem ligando",
    "parem de ficarem ligando", "chega de voltarem a ligar",
    "sem vocês continuarem ligando",
  ];

  it("opt-out reauditoria44: plural nunca mais/nem pensar e pessoal aspectual encerram nos 5 caminhos", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of CLARO) {
      expect(ehDesistencia(t), t).toBe(true);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "desistencia_ja_encerrada" }]);
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes.some((a) => a.tipo === "avisar_atendente"), t).toBe(true);
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(true);
      expect(enviar(rajada.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      expect(tickRajada(rajada.estado, T0 + 10 * MIN).responder, t).toBe(false);
      for (const status of ["cozinha", "saiu"] as const) {
        const coz = decidirResposta(em(status), { tipo: "texto", texto: t }, T0, op());
        expect(coz.acoes, `${status}: ${t}`).toContainEqual(
          { tipo: "avisar_atendente", motivo: "cancelar_pedido_em_andamento", urgente: true });
        expect(temLink(coz.acoes), `${status}: ${t}`).toBe(false);
        expect(enviar(coz.acoes), `${status}: ${t}`).toBeUndefined();
      }
    }
  });

  it("opt-out reauditoria44: item com modificador veta e escopo/menores seguem sequência/link nos 5 caminhos", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of [
      // item completo com modificador veta igual item sozinho
      "de jeito nenhum pizza grande",
      "de jeito nenhum uma pizza grande",
      "de jeito nenhum essa pizza grande",
      "de jeito nenhum aquela pizza grande",
      "de jeito nenhum outra pizza grande",
      "de jeito nenhum esta pizza grande",
      "de jeito nenhum cardápio novo",
      "de jeito nenhum o cardápio novo",
      "de jeito nenhum pizza de calabresa",
      "de jeito nenhum uma pizza de calabresa",
      "em hora alguma pizza grande",
      "por motivo algum pizza grande",
      "pizza grande, de jeito nenhum",
      "pizza grande de jeito nenhum",
      "outra pizza de jeito nenhum",
      "de jeito nenhum pizzas grandes",
      "de jeito nenhum cardápios novos",
      "de jeito nenhum menu novo",
      // controles e escopo depois do item completo
      "de jeito nenhum quero pizza grande",
      "de jeito nenhum mandem pizza grande mais",
      "de jeito nenhum pizza grande hoje",
      "de jeito nenhum pizza grande essa semana",
      "nada de continuarem fazendo comida",
      "parem de continuarem ligando hoje",
      "nada de voltarem a casa",
      "podem continuarem ligando",
      // menores sem decisão, não mexidos
      "sem mimo", "dispenso mimo", "zero pizza", "sem rodízio",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(false);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
      expect(enviar(r.acoes)!.etapa, t).toBe(1);
      expect(enviar(r.acoes)!.texto, t).not.toBe(MENSAGEM_DESPEDIDA);
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(false);
      const tick = tickRajada(rajada.estado, T0 + 10 * MIN);
      expect(tick.responder, t).toBe(true);
      expect(tick.textoJunto, t).toBe(t);
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(temLink(cd.acoes), t).toBe(false);
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "conversa_encerrada_cooldown" }]);
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes, t).toContainEqual(
        { tipo: "avisar_atendente", motivo: "link_encurtado" });
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes), t).toBeUndefined();
      for (const status of ["cozinha", "saiu"] as const) {
        const coz = decidirResposta(em(status), { tipo: "texto", texto: t }, T0, op());
        expect(coz.acoes, `${status}: ${t}`).toEqual([
          { tipo: "avisar_atendente", motivo: "pergunta_em_andamento" },
          { tipo: "silencio", motivo: "pergunta_em_andamento" },
        ]);
        expect(temLink(coz.acoes), `${status}: ${t}`).toBe(false);
        expect(enviar(coz.acoes), `${status}: ${t}`).toBeUndefined();
      }
    }
  });

  it("opt-out reauditoria44: picada oi + item vetado não encerra a rajada; claro picado encerra", () => {
    for (const t of [
      "de jeito nenhum uma pizza", "de jeito nenhum aquela pizza",
      "de jeito nenhum pizza grande", "de jeito nenhum cardápio novo",
      "por motivo algum quero pizza", "sem mimo",
    ]) {
      const r1 = iniciarRajada("oi", T0);
      const r2 = adicionarNaRajada(r1.estado, t, T0 + 500);
      expect(r2.estado.encerrada, t).toBe(false);
      expect(enviar(r2.acoes), t).toBeUndefined();
      const tick = tickRajada(r2.estado, r2.estado.prazoMs);
      expect(tick.responder, t).toBe(true);
    }
    for (const t of [
      "nunca mais outras pizzas", "nada de continuarem ligando",
      "parem de ficarem ligando", "por motivo nenhum me liguem mais",
    ]) {
      const r1 = iniciarRajada("oi", T0);
      const r2 = adicionarNaRajada(r1.estado, t, T0 + 500);
      expect(r2.estado.encerrada, t).toBe(true);
      expect(enviar(r2.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
    }
  });

  it("opt-out reauditoria44: querer pedir junto vence com link e guardas encerram", () => {
    for (const t of [
      "de jeito nenhum pizza grande, quero pedir",
      "nunca mais outras pizzas, quero pedir",
      "nada de continuarem ligando, quero pedir",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(true);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
      expect(enviar(r.acoes)!.texto, t).not.toBe(MENSAGEM_DESPEDIDA);
    }
    for (const t of [
      "de jeito nenhum me liguem mais",
      "de jeito nenhum quero pedir",
      "por motivo algum quero mais cardápio",
      "por motivo algum quero mais cardápio novo",
      "de jeito nenhum mandem cardápio novo mais",
      "de jeito nenhum pizza grande me liguem mais",
      "não quero mais o cardápio novo",
      "nunca mais uma pizza", "nem pensar outra pizza",
      "jamais quero outras pizzas",
      "nada de continuar ligando", "parem de continuar ligando",
      "sem continuarem ligando", "evitem continuarem ligando",
    ]) {
      expect(ehDesistencia(t), t).toBe(true);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
    }
  });

  it("opt-out reauditoria44: sonda matriz modificador, plural e pessoal aspectual; escopo fora", () => {
    // Item com modificador veta em todo intensificador.
    for (const frase of ["de jeito nenhum", "de forma alguma",
      "em hora alguma", "em momento algum", "por motivo algum",
      "por nenhuma razão"]) {
      for (const item of ["pizza grande", "uma pizza grande",
        "essa pizza grande", "aquela pizza grande",
        "outra pizza grande", "esta pizza grande",
        "cardápio novo", "o cardápio novo", "pizza de calabresa",
        "uma pizza de calabresa"]) {
        expect(ehDesistencia(`${frase} ${item}`),
          `${frase} ${item}`).toBe(false);
        expect(querPedirDeVerdade(`${frase} ${item}`),
          `${frase} ${item}`).toBe(false);
      }
    }
    // Número do item uniforme em nunca mais/nem pensar.
    for (const cabeca of ["nunca mais", "nem pensar"]) {
      for (const item of ["pizzas", "as pizzas", "aquelas pizzas",
        "outras pizzas", "estas pizzas", "essas pizzas",
        "os cardápios", "outros cardápios", "aqueles cardápios",
        "menus", "os menus"]) {
        expect(ehDesistencia(`${cabeca} ${item}`),
          `${cabeca} ${item}`).toBe(true);
      }
    }
    // Infinitivo pessoal do aspectual em todas as cabeças.
    for (const cabeca of ["nada de", "parem de", "chega de",
      "deixa de", "basta de", "deixem de", "sem", "evitem",
      "proibido"]) {
      for (const forma of ["continuarem ligando",
        "continuarem a ligar", "continuarem falando comigo",
        "ficarem ligando", "voltarem a ligar"]) {
        expect(ehDesistencia(`${cabeca} ${forma}`),
          `${cabeca} ${forma}`).toBe(true);
      }
    }
    // Escopo/comida/positivo/menores continuam fora.
    for (const t of [
      "de jeito nenhum pizza grande hoje",
      "de jeito nenhum cardápio novo essa semana",
      "nada de continuarem fazendo comida",
      "parem de ficarem fazendo comida",
      "nada de voltarem a casa",
      "nada de continuarem ligando hoje",
      "parem de continuarem ligando essa semana",
      "nada de ficarem ligando pro gerente",
      "podem continuarem ligando",
      "sem mimo", "dispenso mimo", "zero pizza", "sem rodízio",
    ]) {
      expect(ehDesistencia(t), t).toBe(false);
    }
  });
});

describe("reauditoria 45: item completo com modificador geral veta no intensificador", () => {
  const s0 = () => criarSessao("55999990000");
  const em = (statusPedido: "cozinha" | "saiu"): SessaoConversa =>
    ({ ...criarSessao("55999990000"), statusPedido, etapaEnviada: 3, ultimaAtividadeMs: T0 });
  const ITENS = [
    "pizza portuguesa", "pizza marguerita", "pizza calabresa",
    "pizza especial", "pizza tradicional", "pizza da casa",
    "pizza doce", "pizza com catupiry", "pizza sem cebola",
    "cardápio atualizado", "o cardápio atualizado",
    "cardápio digital", "cardápio completo", "cardápio da casa",
    "menu atualizado", "menu do dia", "pizzas portuguesas",
    "cardápios atualizados", "menus atualizados",
  ];
  const CLARO = [
    // sinal depois do item completo encerra
    "de jeito nenhum pizza portuguesa me liguem mais",
    "de jeito nenhum cardápio atualizado me liguem mais",
    "de jeito nenhum menu do dia mandem mensagem mais",
    "de jeito nenhum pizza da casa falem comigo mais",
    // nunca mais/nem pensar/não quero mais/jamais quero encerram
    "nunca mais pizza portuguesa", "nem pensar cardápio atualizado",
    "não quero mais cardápio atualizado",
    "não quero mais cardápio da casa", "não quero mais menu do dia",
    "não quero mais o menu do dia",
    "jamais quero pizza portuguesa", "jamais quero cardápio digital",
    "nunca mais pizzas portuguesas", "nem pensar menus atualizados",
    // guardas querer mais/mandem/manda cardápio/menu completo
    "de jeito nenhum mandem cardápio atualizado mais",
    "de jeito nenhum mandem cardápio da casa mais",
    "de jeito nenhum quero mais menu do dia",
    "de jeito nenhum manda o cardápio atualizado",
  ];

  it("opt-out reauditoria45: sinal depois e guardas do item completo encerram nos 5 caminhos", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of CLARO) {
      expect(ehDesistencia(t), t).toBe(true);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "desistencia_ja_encerrada" }]);
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes.some((a) => a.tipo === "avisar_atendente"), t).toBe(true);
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(true);
      expect(enviar(rajada.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      expect(tickRajada(rajada.estado, T0 + 10 * MIN).responder, t).toBe(false);
      for (const status of ["cozinha", "saiu"] as const) {
        const coz = decidirResposta(em(status), { tipo: "texto", texto: t }, T0, op());
        expect(coz.acoes, `${status}: ${t}`).toContainEqual(
          { tipo: "avisar_atendente", motivo: "cancelar_pedido_em_andamento", urgente: true });
        expect(temLink(coz.acoes), `${status}: ${t}`).toBe(false);
        expect(enviar(coz.acoes), `${status}: ${t}`).toBeUndefined();
      }
    }
  });

  it("opt-out reauditoria45: item completo veta e escopo/menores seguem sequência/link nos 5 caminhos", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of [
      ...ITENS.map((item) => `de jeito nenhum ${item}`),
      "pizza portuguesa, de jeito nenhum",
      "pizza portuguesa de jeito nenhum",
      "cardápio atualizado, de jeito nenhum",
      "menu do dia de jeito nenhum",
      // querer/mandem o item veta igual; escopo depois fora
      "de jeito nenhum quero pizza portuguesa",
      "de jeito nenhum mandem pizza portuguesa mais",
      "de jeito nenhum pizza portuguesa hoje",
      "de jeito nenhum cardápio atualizado essa semana",
      "de jeito nenhum menu do dia hoje",
      "de jeito nenhum pizza portuguesa pro gerente",
      "não quero mais pizza portuguesa",
      "não quero mais cardápio hoje",
      // menores sem decisão, não mexidos
      "sem mimo", "dispenso mimo", "zero pizza", "sem rodízio",
      "não quero mais estes cardápios",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(false);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
      expect(enviar(r.acoes)!.etapa, t).toBe(1);
      expect(enviar(r.acoes)!.texto, t).not.toBe(MENSAGEM_DESPEDIDA);
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(false);
      const tick = tickRajada(rajada.estado, T0 + 10 * MIN);
      expect(tick.responder, t).toBe(true);
      expect(tick.textoJunto, t).toBe(t);
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(temLink(cd.acoes), t).toBe(false);
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "conversa_encerrada_cooldown" }]);
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes, t).toContainEqual(
        { tipo: "avisar_atendente", motivo: "link_encurtado" });
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes), t).toBeUndefined();
      for (const status of ["cozinha", "saiu"] as const) {
        const coz = decidirResposta(em(status), { tipo: "texto", texto: t }, T0, op());
        expect(coz.acoes, `${status}: ${t}`).toEqual([
          { tipo: "avisar_atendente", motivo: "pergunta_em_andamento" },
          { tipo: "silencio", motivo: "pergunta_em_andamento" },
        ]);
        expect(temLink(coz.acoes), `${status}: ${t}`).toBe(false);
        expect(enviar(coz.acoes), `${status}: ${t}`).toBeUndefined();
      }
    }
  });

  it("opt-out reauditoria45: picada oi + item completo vetado não encerra a rajada; claro picado encerra", () => {
    for (const item of ITENS) {
      const t = `de jeito nenhum ${item}`;
      const r1 = iniciarRajada("oi", T0);
      const r2 = adicionarNaRajada(r1.estado, t, T0 + 500);
      expect(r2.estado.encerrada, t).toBe(false);
      expect(enviar(r2.acoes), t).toBeUndefined();
      const tick = tickRajada(r2.estado, r2.estado.prazoMs);
      expect(tick.responder, t).toBe(true);
    }
    for (const t of [
      "nunca mais pizza portuguesa", "nem pensar cardápio atualizado",
      "de jeito nenhum pizza portuguesa me liguem mais",
    ]) {
      const r1 = iniciarRajada("oi", T0);
      const r2 = adicionarNaRajada(r1.estado, t, T0 + 500);
      expect(r2.estado.encerrada, t).toBe(true);
      expect(enviar(r2.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
    }
  });

  it("opt-out reauditoria45: querer pedir junto vence com link e guardas encerram", () => {
    for (const t of [
      "de jeito nenhum pizza portuguesa, quero pedir",
      "nunca mais pizza portuguesa, quero pedir",
      "não quero mais cardápio da casa, quero pedir",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(true);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
      expect(enviar(r.acoes)!.texto, t).not.toBe(MENSAGEM_DESPEDIDA);
    }
    for (const t of CLARO) {
      expect(ehDesistencia(t), t).toBe(true);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
    }
  });

  it("opt-out reauditoria45: sonda matriz modificador geral em todo intensificador e topicalizado; escopo/menores fora", () => {
    for (const frase of ["de jeito nenhum", "de forma alguma",
      "em hora alguma", "em momento algum", "por motivo algum",
      "por nenhuma razão", "em hipótese alguma",
      "de maneira nenhuma"]) {
      for (const item of ITENS) {
        expect(ehDesistencia(`${frase} ${item}`),
          `${frase} ${item}`).toBe(false);
        expect(querPedirDeVerdade(`${frase} ${item}`),
          `${frase} ${item}`).toBe(false);
      }
    }
    for (const item of ITENS) {
      expect(ehDesistencia(`${item}, de jeito nenhum`), item).toBe(false);
      expect(ehDesistencia(`${item} de jeito nenhum`), item).toBe(false);
    }
    // Escopo/menores preservados como estavam.
    for (const t of [
      "de jeito nenhum pizza portuguesa hoje",
      "de jeito nenhum cardápio atualizado essa semana",
      "de jeito nenhum menu do dia pro gerente",
      "não quero mais cardápio da casa hoje",
      "sem mimo", "dispenso mimo", "zero pizza", "sem rodízio",
    ]) {
      expect(ehDesistencia(t), t).toBe(false);
    }
    for (const t of [
      "de jeito nenhum pizza portuguesa só hoje",
      "de jeito nenhum pizza portuguesa pra minha mãe",
      "de jeito nenhum pizza qualquer",
      "de jeito nenhum minha pizza",
    ]) {
      expect(ehDesistencia(t), t).toBe(true);
    }
  });
});

describe("reauditoria 46: item completo com grau/temporal/finalidade/lugar/conteúdo veta no intensificador", () => {
  const s0 = () => criarSessao("55999990000");
  const em = (statusPedido: "cozinha" | "saiu"): SessaoConversa =>
    ({ ...criarSessao("55999990000"), statusPedido, etapaEnviada: 3, ultimaAtividadeMs: T0 });
  const ITENS = [
    // grau no modificador
    "pizza bem recheada", "pizza muito recheada",
    "pizza com muito queijo", "pizza com muita mussarela",
    "pizza com pouco molho", "pizza sem muito molho",
    "cardápio bem completo", "cardápio todo atualizado",
    "pizza toda recheada", "menu bem atualizado",
    "pizzas bem recheadas",
    // complemento temporal
    "cardápio da semana", "menu da semana", "pizza da semana",
    "cardápios da semana", "menus da semana",
    "cardápio do mês", "menu do mês", "pizza do mês",
    // finalidade e lugar
    "pizza pra viagem", "pizza para entrega", "pizza pra levar",
    "menu pra almoço", "menu para almoço", "menu para jantar",
    "cardápio para pedidos", "pizza assada no forno",
    "pizza no forno", "pizza no forno a lenha",
    "cardápio em foto", "cardápio no site", "menu no whatsapp",
    "cardápio em pdf",
    // conteúdo do item
    "menu com sobremesa", "menu com sobremesas",
    "cardápio com desconto", "cardápio com promoções",
    "cardápio com ofertas", "pizza com desconto",
    "cardápio sem desconto",
    // combinados
    "pizza bem recheada com muito queijo",
    "cardápio bem completo da semana",
    "menu com sobremesa para almoço",
    "pizza no forno pra viagem",
  ];
  const CLARO = [
    // sinal depois do item completo encerra
    "de jeito nenhum pizza bem recheada me liguem mais",
    "de jeito nenhum cardápio da semana mandem mensagem mais",
    "de jeito nenhum menu com sobremesa falem comigo mais",
    "de jeito nenhum pizza pra viagem me liguem mais",
    "de jeito nenhum cardápio em foto mandem mensagem mais",
    // nunca mais/nem pensar/jamais quero encerram
    "nunca mais pizza bem recheada", "nem pensar cardápio da semana",
    "jamais quero menu com sobremesa",
    "nunca mais pizzas bem recheadas",
    // guardas querer mais/mandem/manda cardápio/menu completo
    "de jeito nenhum quero mais cardápio da semana",
    "de jeito nenhum mandem menu com sobremesa mais",
    "de jeito nenhum manda o cardápio em foto",
    // guarda não quero mais cardápio/menu completo novo
    "não quero mais cardápio da semana",
    "não quero mais menu da semana",
    "não quero mais menu com sobremesa",
    "não quero mais cardápio em pdf",
    "não quero mais menu para almoço",
    "não quero mais cardápio bem completo",
    "não quero mais cardápio com desconto",
    "não quero mais menu do mês",
    "não quero mais cardápio para pedidos",
  ];

  it("opt-out reauditoria46: sinal depois e guardas do item completo encerram nos 5 caminhos", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of CLARO) {
      expect(ehDesistencia(t), t).toBe(true);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "desistencia_ja_encerrada" }]);
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes.some((a) => a.tipo === "avisar_atendente"), t).toBe(true);
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(true);
      expect(enviar(rajada.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
      expect(tickRajada(rajada.estado, T0 + 10 * MIN).responder, t).toBe(false);
      for (const status of ["cozinha", "saiu"] as const) {
        const coz = decidirResposta(em(status), { tipo: "texto", texto: t }, T0, op());
        expect(coz.acoes, `${status}: ${t}`).toContainEqual(
          { tipo: "avisar_atendente", motivo: "cancelar_pedido_em_andamento", urgente: true });
        expect(temLink(coz.acoes), `${status}: ${t}`).toBe(false);
        expect(enviar(coz.acoes), `${status}: ${t}`).toBeUndefined();
      }
    }
  });

  it("opt-out reauditoria46: item completo veta e escopo/menores seguem sequência/link nos 5 caminhos", () => {
    const encerrada = decidirResposta(s0(),
      { tipo: "texto", texto: "desisti" }, T0, op()).sessao;
    for (const t of [
      ...ITENS.map((item) => `de jeito nenhum ${item}`),
      "pizza bem recheada, de jeito nenhum",
      "cardápio da semana de jeito nenhum",
      "menu com sobremesa, de jeito nenhum",
      // querer/mandem o item veta igual; escopo depois fora
      "de jeito nenhum quero pizza bem recheada",
      "de jeito nenhum mandem pizza bem recheada mais",
      "de jeito nenhum pizza bem recheada hoje",
      "de jeito nenhum cardápio da semana hoje",
      "de jeito nenhum menu com sobremesa essa semana",
      "de jeito nenhum pizza pra viagem pro gerente",
      "não quero mais pizza bem recheada",
      "não quero mais cardápio hoje",
      "não quero mais cardápio essa semana",
      "não quero mais cardápio da semana hoje",
      // menores sem decisão, não mexidos
      "sem mimo", "dispenso mimo", "zero pizza", "sem rodízio",
      "não quero mais estes cardápios",
      "não quero mais estas mensagens",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(false);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
      expect(enviar(r.acoes)!.etapa, t).toBe(1);
      expect(enviar(r.acoes)!.texto, t).not.toBe(MENSAGEM_DESPEDIDA);
      const rajada = iniciarRajada(t, T0);
      expect(rajada.estado.encerrada, t).toBe(false);
      const tick = tickRajada(rajada.estado, T0 + 10 * MIN);
      expect(tick.responder, t).toBe(true);
      expect(tick.textoJunto, t).toBe(t);
      const cd = decidirResposta(encerrada, { tipo: "texto", texto: t }, T0 + MIN, op());
      expect(temLink(cd.acoes), t).toBe(false);
      expect(cd.acoes, t).toEqual(
        [{ tipo: "silencio", motivo: "conversa_encerrada_cooldown" }]);
      const comLink = decidirResposta(s0(),
        { tipo: "link", url: "https://bit.ly/abc", textoJunto: t }, T0, op());
      expect(comLink.acoes, t).toContainEqual(
        { tipo: "avisar_atendente", motivo: "link_encurtado" });
      expect(temLink(comLink.acoes), t).toBe(false);
      expect(enviar(comLink.acoes), t).toBeUndefined();
      for (const status of ["cozinha", "saiu"] as const) {
        const coz = decidirResposta(em(status), { tipo: "texto", texto: t }, T0, op());
        expect(coz.acoes, `${status}: ${t}`).toEqual([
          { tipo: "avisar_atendente", motivo: "pergunta_em_andamento" },
          { tipo: "silencio", motivo: "pergunta_em_andamento" },
        ]);
        expect(temLink(coz.acoes), `${status}: ${t}`).toBe(false);
        expect(enviar(coz.acoes), `${status}: ${t}`).toBeUndefined();
      }
    }
  });

  it("opt-out reauditoria46: picada oi + item completo vetado não encerra a rajada; claro picado encerra", () => {
    for (const item of ITENS) {
      const t = `de jeito nenhum ${item}`;
      const r1 = iniciarRajada("oi", T0);
      const r2 = adicionarNaRajada(r1.estado, t, T0 + 500);
      expect(r2.estado.encerrada, t).toBe(false);
      expect(enviar(r2.acoes), t).toBeUndefined();
      const tick = tickRajada(r2.estado, r2.estado.prazoMs);
      expect(tick.responder, t).toBe(true);
    }
    for (const t of [
      "nunca mais pizza bem recheada", "nem pensar cardápio da semana",
      "de jeito nenhum menu com sobremesa falem comigo mais",
    ]) {
      const r1 = iniciarRajada("oi", T0);
      const r2 = adicionarNaRajada(r1.estado, t, T0 + 500);
      expect(r2.estado.encerrada, t).toBe(true);
      expect(enviar(r2.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
    }
  });

  it("opt-out reauditoria46: querer pedir junto vence com link e guardas encerram", () => {
    for (const t of [
      "de jeito nenhum pizza bem recheada, quero pedir",
      "nunca mais cardápio da semana, quero pedir",
      "não quero mais menu com sobremesa, quero pedir",
    ]) {
      expect(querPedirDeVerdade(t), t).toBe(true);
      expect(ehDesistencia(t), t).toBe(false);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(true);
      expect(enviar(r.acoes)!.texto, t).not.toBe(MENSAGEM_DESPEDIDA);
    }
    for (const t of CLARO) {
      expect(ehDesistencia(t), t).toBe(true);
      const r = decidirResposta(s0(), { tipo: "texto", texto: t }, T0, op());
      expect(temLink(r.acoes), t).toBe(false);
      expect(enviar(r.acoes)!.texto, t).toBe(MENSAGEM_DESPEDIDA);
    }
  });

  it("opt-out reauditoria46: sonda matriz grau/temporal/finalidade/lugar/conteúdo em todo intensificador e topicalizado; escopo/menores fora", () => {
    for (const frase of ["de jeito nenhum", "de forma alguma",
      "em hora alguma", "em momento algum", "por motivo algum",
      "por nenhuma razão", "em hipótese alguma",
      "de maneira nenhuma"]) {
      for (const item of ITENS) {
        expect(ehDesistencia(`${frase} ${item}`),
          `${frase} ${item}`).toBe(false);
        expect(querPedirDeVerdade(`${frase} ${item}`),
          `${frase} ${item}`).toBe(false);
      }
    }
    for (const item of ITENS) {
      expect(ehDesistencia(`${item}, de jeito nenhum`), item).toBe(false);
      expect(ehDesistencia(`${item} de jeito nenhum`), item).toBe(false);
      expect(ehDesistencia(`oi de jeito nenhum ${item}`), item).toBe(false);
    }
    // Escopo/menores preservados como estavam.
    for (const t of [
      "de jeito nenhum pizza bem recheada hoje",
      "de jeito nenhum menu com sobremesa essa semana",
      "de jeito nenhum cardápio da semana pro gerente",
      "não quero mais cardápio da semana hoje",
      "sem mimo", "dispenso mimo", "zero pizza", "sem rodízio",
    ]) {
      expect(ehDesistencia(t), t).toBe(false);
    }
    for (const t of [
      "de jeito nenhum pizza bem recheada só hoje",
      "de jeito nenhum pizza bem recheada pra minha mãe",
      "de jeito nenhum cardápio qualquer",
      "de jeito nenhum minha pizza",
      // conteúdo solto continua quebrando; opt-out em outro
      // trecho decide como sempre
      "de jeito nenhum pizza sobremesa",
      "de jeito nenhum cardápio desconto",
      "de jeito nenhum cardápio sem desconto, parem de me ligar",
    ]) {
      expect(ehDesistencia(t), t).toBe(true);
    }
  });
});
