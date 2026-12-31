import {
  avaliarBairroTexto,
  avaliarConfirmacaoCandidato,
  normalizarTexto,
  type ResultadoBairroTexto,
} from "./bairroTexto";
import {
  carregarCobertura,
  formatarTaxa,
  type CoberturaVigente,
  type FonteMapaEntrega,
} from "./fonte";
import { avaliarPonto, type PontoCompartilhado, type ResultadoPonto } from "./ponto";

/**
 * Ganchos de prioridade: quem manda antes do mapa.
 * A integração preenche a partir do estado real da conversa/loja/pedido.
 */
export type ContextoAtendimento = {
  /** Número bloqueado no painel: robô quieto, sem link/aviso/contagem. */
  numeroBloqueado?: boolean;
  /** Atendente assumiu: robô não responde (localização ainda é guardada fora daqui). */
  atendenteAssumiu?: boolean;
  /** Pedido na cozinha ou saiu para entrega: status manda, sem link à toa. */
  pedidoEmCozinhaOuEntrega?: boolean;
  /** Loja fechada (horário/fechar agora/feriado): avisa uma vez, sem link. */
  lojaFechada?: boolean;
  /**
   * Tempo GERAL configurado (ex.: CONFIG_BOT.tempoEntregaDelivery).
   * Nunca inventar tempo por bairro; sem configuração, não promete tempo.
   */
  tempoEntregaGeral?: string | null;
  /** Link do cardápio já com o código da conversa (?c=...), montado pela área do link. */
  linkCardapioComCodigo?: string | null;
};

export type EntradaMapaEntrega =
  | { tipo: "bairro_texto"; texto: string }
  | { tipo: "confirmacao_candidato"; texto: string; candidato: string }
  | { tipo: "localizacao"; ponto: PontoCompartilhado }
  | { tipo: "endereco_ou_cep"; texto: string }
  | { tipo: "pergunta_tempo"; texto?: string };

export type DecisaoMapaEntrega = {
  acao: "responder" | "perguntar" | "chamar_atendente" | "silencio";
  /** Mensagem pronta para o cliente; null quando é silêncio. */
  mensagem: string | null;
  /** Aviso para o painel/atendente, quando precisa de humano. */
  avisarAtendente?: string;
  /** Opções oferecidas ao cliente quando não entrega. */
  opcoes?: Array<"retirada" | "atendente">;
  /** Candidato aguardando confirmação (guardar na sessão; sem taxa ainda). */
  candidatoPendente?: string;
  /** Chave para a sessão não repetir o mesmo aviso (ex.: loja fechada). */
  chaveDedupe?: string;
  linkIncluido: boolean;
  resultadoBairro?: ResultadoBairroTexto;
  resultadoPonto?: ResultadoPonto;
  versaoMapa?: number;
};

const silencio = (chaveDedupe: string): DecisaoMapaEntrega => ({
  acao: "silencio",
  mensagem: null,
  chaveDedupe,
  linkIncluido: false,
});

function comLink(mensagem: string, ctx: ContextoAtendimento): { mensagem: string; linkIncluido: boolean } {
  if (!ctx.linkCardapioComCodigo) return { mensagem, linkIncluido: false };
  return {
    mensagem: `${mensagem}\n\nPra pedir, é só abrir o cardápio: ${ctx.linkCardapioComCodigo}`,
    linkIncluido: true,
  };
}

function tempoGeral(ctx: ContextoAtendimento): string {
  const tempo = ctx.tempoEntregaGeral?.trim();
  return tempo ? ` Tempo geral de entrega: ${tempo}.` : "";
}

function decisaoBairro(
  resultado: ResultadoBairroTexto,
  ctx: ContextoAtendimento,
  versaoMapa: number,
): DecisaoMapaEntrega {
  switch (resultado.tipo) {
    case "atendido": {
      const base = `Sim, entregamos no bairro *${resultado.bairro.nome}* 🛵 Taxa de entrega: *${formatarTaxa(resultado.bairro.taxa)}*.${tempoGeral(ctx)}`;
      const { mensagem, linkIncluido } = comLink(base, ctx);
      return { acao: "responder", mensagem, linkIncluido, resultadoBairro: resultado, versaoMapa };
    }
    case "confirmar_candidato":
      // Taxa só depois de confirmar: aqui nenhum valor aparece.
      return {
        acao: "perguntar",
        mensagem: `Você quis dizer *${resultado.candidato.nome}*? Me confirma pra eu passar a taxa certinha 😊`,
        candidatoPendente: resultado.candidato.nome,
        linkIncluido: false,
        resultadoBairro: resultado,
        versaoMapa,
      };
    case "ambiguo":
      return {
        acao: "perguntar",
        mensagem: `Qual desses é o seu bairro: ${resultado.candidatos.map((c) => `*${c.nome}*`).join(" ou ")}?`,
        linkIncluido: false,
        resultadoBairro: resultado,
        versaoMapa,
      };
    case "fora":
      return {
        acao: "responder",
        mensagem:
          "Nesse bairro a gente ainda não entrega 😕 Você pode retirar aqui na loja ou falar com um atendente pra ver o que dá pra fazer.",
        opcoes: ["retirada", "atendente"],
        linkIncluido: false,
        resultadoBairro: resultado,
        versaoMapa,
      };
    case "nao_identificado":
      return {
        acao: "perguntar",
        mensagem: "Qual é o seu bairro? Ou me manda sua localização que eu confiro na hora 📍",
        linkIncluido: false,
        resultadoBairro: resultado,
        versaoMapa,
      };
  }
}

function decisaoPonto(
  resultado: ResultadoPonto,
  ctx: ContextoAtendimento,
  versaoMapa: number,
): DecisaoMapaEntrega {
  switch (resultado.tipo) {
    case "dentro": {
      const base = `Recebi sua localização 📍 Você está no bairro *${resultado.bairro.nome}* e a gente entrega aí 🛵 Taxa de entrega: *${formatarTaxa(resultado.bairro.taxa)}*.${tempoGeral(ctx)}`;
      const { mensagem, linkIncluido } = comLink(base, ctx);
      return { acao: "responder", mensagem, linkIncluido, resultadoPonto: resultado, versaoMapa };
    }
    case "divisa_ou_incerto":
      // Divisa/precisão fraca: não promete entrega nem taxa.
      return {
        acao: "chamar_atendente",
        mensagem:
          "Recebi sua localização 📍 Seu ponto ficou bem na divisa da área, então não consigo confirmar a entrega por aqui. Já chamo um atendente pra conferir com você, tá?",
        avisarAtendente: "Localização na divisa/incerta: conferir cobertura manualmente.",
        opcoes: ["atendente"],
        linkIncluido: false,
        resultadoPonto: resultado,
        versaoMapa,
      };
    case "fora_dos_poligonos":
      // Pode ser bairro atendido sem contorno: pergunta antes de negar.
      return {
        acao: "perguntar",
        mensagem:
          "Recebi sua localização 📍 Ela não caiu nas áreas que consigo conferir pelo mapa. Qual é o seu bairro? Se preferir, chamo um atendente.",
        opcoes: ["atendente"],
        linkIncluido: false,
        resultadoPonto: resultado,
        versaoMapa,
      };
    case "fora_definitivo":
      return {
        acao: "responder",
        mensagem:
          "Recebi sua localização 📍 Infelizmente aí a gente não entrega 😕 Você pode retirar aqui na loja ou falar com um atendente.",
        opcoes: ["retirada", "atendente"],
        linkIncluido: false,
        resultadoPonto: resultado,
        versaoMapa,
      };
    case "invalido":
      return {
        acao: "perguntar",
        mensagem: "Não consegui ler essa localização 😕 Me fala seu bairro ou manda a localização de novo?",
        linkIncluido: false,
        resultadoPonto: resultado,
        versaoMapa,
      };
  }
}

/** CEP brasileiro (com ou sem hífen) sozinho não prova cobertura. */
export function pareceCep(texto: string): boolean {
  return /\b\d{5}-?\d{3}\b/.test(texto ?? "");
}

/**
 * Ponto de entrada do WhatsApp para pergunta de entrega/bairro/localização.
 * Ordem: bloqueado > atendente > cozinha/entrega > fechado > mapa.
 * Falha do mapa nunca inventa cobertura: chama atendente sem taxa/link.
 */
export async function responderMapaEntrega(
  entrada: EntradaMapaEntrega,
  fonte: FonteMapaEntrega,
  ctx: ContextoAtendimento = {},
): Promise<DecisaoMapaEntrega> {
  if (ctx.numeroBloqueado) return silencio("numero_bloqueado");
  if (ctx.atendenteAssumiu) return silencio("atendente_assumiu");
  if (ctx.pedidoEmCozinhaOuEntrega) return silencio("pedido_em_andamento");
  if (ctx.lojaFechada) {
    return {
      acao: "responder",
      mensagem: "Agora a gente está fechado 😴 Quando abrir, é só chamar aqui que a gente te atende!",
      chaveDedupe: "loja_fechada",
      linkIncluido: false,
    };
  }

  // Tempo geral não depende do mapa: responde (ou chama atendente) sem ler
  // mapa/catálogo — Redis fora não bloqueia o tempo já configurado.
  if (entrada.tipo === "pergunta_tempo") {
    const tempo = ctx.tempoEntregaGeral?.trim();
    if (!tempo) {
      return {
        acao: "chamar_atendente",
        mensagem: "Já chamo um atendente pra te confirmar o tempo de entrega, tá?",
        avisarAtendente: "Cliente perguntou tempo de entrega e não há tempo geral configurado.",
        opcoes: ["atendente"],
        linkIncluido: false,
      };
    }
    const { mensagem, linkIncluido } = comLink(
      `Nosso tempo geral de entrega é de ${tempo} 🛵`,
      ctx,
    );
    return { acao: "responder", mensagem, linkIncluido };
  }

  const leitura = await carregarCobertura(fonte);
  if (!leitura.ok) {
    return {
      acao: "chamar_atendente",
      mensagem:
        "Não consegui conferir a entrega agora 😕 Já chamo um atendente pra te confirmar, tá?",
      avisarAtendente: `Mapa de entrega indisponível (${leitura.detalhe}): confirmar cobertura manualmente.`,
      opcoes: ["atendente"],
      linkIncluido: false,
    };
  }
  const cobertura: CoberturaVigente = leitura.cobertura;

  switch (entrada.tipo) {
    case "bairro_texto":
      return decisaoBairro(avaliarBairroTexto(entrada.texto, cobertura), ctx, cobertura.versaoMapa);
    case "confirmacao_candidato": {
      const resultado = avaliarConfirmacaoCandidato(entrada.texto, entrada.candidato, cobertura);
      if (resultado.tipo === "indefinido") {
        // Não reconhecido ("não sei", resposta solta): pergunta de novo,
        // mantendo o candidato — nunca vira "não entrega".
        return {
          acao: "perguntar",
          mensagem: `É o bairro *${entrada.candidato}* mesmo? Me responde sim ou não 😊`,
          candidatoPendente: entrada.candidato,
          linkIncluido: false,
          versaoMapa: cobertura.versaoMapa,
        };
      }
      if (resultado.tipo === "recusado") {
        return {
          acao: "perguntar",
          mensagem: "Sem problema! Qual é o seu bairro então? Ou me manda sua localização 📍",
          linkIncluido: false,
          versaoMapa: cobertura.versaoMapa,
        };
      }
      return decisaoBairro(resultado, ctx, cobertura.versaoMapa);
    }
    case "localizacao":
      return decisaoPonto(avaliarPonto(entrada.ponto, cobertura), ctx, cobertura.versaoMapa);
    case "endereco_ou_cep": {
      // Endereço/CEP sozinho não prova cobertura (rua conhecida também não,
      // sem API paga). Se o texto traz o bairro junto, vale o bairro.
      const comBairro = avaliarBairroTexto(entrada.texto, cobertura);
      if (comBairro.tipo !== "nao_identificado") {
        // Bairro nomeado junto ao endereço vale pelo bairro — inclusive
        // fora da lista (nega com retirada/atendente, sem perguntar de novo)
        // e dois citados/negado+referência (pergunta, sem prometer).
        return decisaoBairro(comBairro, ctx, cobertura.versaoMapa);
      }
      return {
        acao: "perguntar",
        mensagem: pareceCep(entrada.texto) || normalizarTexto(entrada.texto)
          ? "Pra eu confirmar a entrega, me fala seu bairro ou manda sua localização 📍 Só o endereço/CEP eu não consigo conferir."
          : "Qual é o seu bairro? Ou me manda sua localização que eu confiro 📍",
        linkIncluido: false,
        versaoMapa: cobertura.versaoMapa,
      };
    }

  }
}
