import { classificarEntrada } from "./classificar";
import { compararComPedido, Comparacao } from "./comparar";
import {
  camposFaltantes,
  camposSuficientes,
  extrairCamposDoTexto,
  ExtratorTextoPdf,
  normalizarCodigo,
  LeitorLocalFoto,
  mesclarCampos,
} from "./leituraLocal";
import { custoLeituraUsd, EventoComprovante } from "./monitoramento";
import {
  CAMPOS_VAZIOS,
  CamposComprovante,
  Classificacao,
  ContextoConversa,
  EntradaMidia,
  LIMITES_PADRAO,
  LimitesComprovante,
  PedidoPixEsperado,
} from "./tipos";

// Fluxo seguro do comprovante. Tudo que toca o mundo real entra por
// interface injetada (portas) — a integração liga Mercado Pago, cache,
// download, IA paga e mensagens. Este módulo só decide.
//
// Ordem dura:
// 1. classifica (foto comum/arquivo/visualização única não abrem nem pagam)
// 2. atendente assumiu / sem Pix pendente / pedido confirmado => sem IA
// 3. confere Pix ANTES de tudo (MP confirmou/cancelou = acabou, quieto,
//    mesmo com tentativas esgotadas ou arquivo grande — sonda J/D)
// 4. limite de tentativas REIVINDICADO atomicamente (registrarTentativa
//    devolve o total já incrementado; rajada paralela não fura —
//    reauditoria D) e de tamanho/páginas
// 5. cache por hash: mesmo arquivo = uma leitura só (inclusive reprovado;
//    ERRO transitório de IA e IA que volta VAZIA não entram no cache —
//    sonda F / reauditoria B)
// 6. leitura grátis primeiro (texto do PDF / OCR local; legenda NUNCA
//    vira campo lido — sondas A/A2/K)
// 7. IA paga só se faltar dado E Pix continuar pendente e atendente não
//    tiver assumido no meio (reconfere os dois antes de gastar)
// 8. reconfere Pix DEPOIS da leitura (confirmou/cancelou no meio = cancela)
// 9. compara primeiro; SÓ se tudo bate reivindica E2E E código de
//    autenticação (os DOIS, normalizados, gravação atômica) — nao_bate
//    não queima o código do legítimo (reauditoria C); dono diferente
//    nesse ponto = repetido e bloqueia
// 10. decisão NUNCA aprova: entrega p/ atendente confirmar no banco
//     ou aguarda Mercado Pago. Quem confirmar primeiro ganha.

export interface LeituraPaga {
  campos: Partial<CamposComprovante>;
  tokensEntrada: number;
  tokensSaida: number;
}

/** IA devolveu algum campo útil? Vazio = não leu (recusa/leitura vazia). */
function leituraPagaTemCampoUtil(campos: Partial<CamposComprovante>): boolean {
  const textoUtil = (v: string | null | undefined) =>
    typeof v === "string" && v.trim().length > 0;
  return (
    (typeof campos.valor === "number" && Number.isFinite(campos.valor)) ||
    textoUtil(campos.chavePix) ||
    textoUtil(campos.recebedor) ||
    textoUtil(campos.dataPagamento) ||
    textoUtil(campos.horaPagamento) ||
    textoUtil(campos.e2eId) ||
    textoUtil(campos.codigoAutenticacao) ||
    (campos.status != null && campos.status !== "desconhecido")
  );
}

export interface PortasComprovante {
  /** Estado atual no Mercado Pago / pedido. "confirmado" encerra tudo. */
  conferirPix(pedidoId: string): Promise<"pendente" | "confirmado" | "cancelado" | "sem_pedido">;
  /** Baixa os bytes (só chamado quando podeAbrir). Null = falhou. */
  baixarArquivo(): Promise<Uint8Array | null>;
  /** Hash do conteúdo (ex.: sha256 hex). Mesmo arquivo = mesmo hash. */
  hashArquivo(bytes: Uint8Array): string;
  /**
   * Cache de leitura por hash — guarda inclusive leitura reprovada, mas
   * só campos lidos do ARQUIVO (nunca da legenda) e nunca erro de IA.
   */
  cacheLer(hash: string): Promise<CamposComprovante | null>;
  cacheGravar(hash: string, campos: CamposComprovante): Promise<void>;
  /**
   * Confere E grava o uso de um código (E2E ou autenticação, já
   * normalizado: só letras/números maiúsculos) de forma ATÔMICA
   * (ex.: Redis SET NX + GET, ou insert com unique). Devolve o pedido
   * DONO do código: o próprio pedidoId se acabou de gravar (ou já era
   * dele), ou o outro pedido se já estava usado lá. Sem isto, código
   * repetido nunca é marcado e a trava não existe na prática (sonda E).
   */
  gravarCodigoUsado(codigoNormalizado: string, pedidoId: string): Promise<string>;
  /**
   * REIVINDICA uma vaga de tentativa neste pedido: incremento ATÔMICO
   * (ex.: Redis INCR / update ... returning) e devolve o TOTAL já
   * incrementado, incluindo esta tentativa. O fluxo barra por esse
   * total, não pelo retrato `tentativasAnteriores` — webhook em rajada
   * paralela (todas com o mesmo retrato) não fura o limite nem paga IA
   * sem teto (reauditoria D). Devolver void/valor velho reabre o furo.
   */
  registrarTentativa(pedidoId: string): Promise<number>;
  /**
   * Atendente assumiu AGORA? Reconferido antes da IA paga e depois da
   * leitura (ele pode assumir no meio). Opcional, mas sem ele o robô
   * pode falar por cima do atendente.
   */
  conferirAtendente?(): Promise<boolean>;
  extratorTextoPdf?: ExtratorTextoPdf;
  leitorLocalFoto?: LeitorLocalFoto;
  /** IA paga (ex.: Anthropic). Só chamada nas condições do fluxo. */
  iaPaga(bytes: Uint8Array, mimetype: string): Promise<LeituraPaga>;
  agora(): Date;
  registrarEvento?(evento: EventoComprovante): void;
}

export type DecisaoComprovante =
  | "sem_leitura" // foto comum/arquivo/visualização única/atendente/sem Pix
  | "ja_confirmado_mp" // Mercado Pago confirmou: acabou, sem mensagem dupla
  | "pix_cancelado" // Pix cancelado/sem pedido: acabou, quieto, sem "conferindo"
  | "arquivo_recusado" // passou do limite de tamanho/páginas/resolução
  | "tentativas_esgotadas" // caiu para o atendente
  | "codigo_repetido" // E2E/código já usado em outro pedido: bloqueia
  | "pronto_para_atendente" // campos batem: atendente confirma no banco
  | "nao_bate_atendente" // algo não bateu/agendado/falso: atendente decide
  | "erro_leitura_atendente";

export interface ResultadoFluxo {
  classificacao: Classificacao;
  decisao: DecisaoComprovante;
  campos: CamposComprovante | null;
  comparacao: Comparacao | null;
  usouCache: boolean;
  usouIaPaga: boolean;
  custoUsd: number;
  /** Mensagem p/ cliente (sem link). Null = quieto / sem mensagem dupla. */
  mensagemCliente: string | null;
  avisoAtendente: string | null;
  eventos: EventoComprovante[];
}

export interface EntradaFluxo {
  entrada: EntradaMidia;
  contexto: ContextoConversa;
  pedido: PedidoPixEsperado | null;
  /** Tentativas anteriores de comprovante neste pedido. */
  tentativasAnteriores: number;
  limites?: Partial<LimitesComprovante>;
}

export async function processarComprovante(
  dados: EntradaFluxo,
  portas: PortasComprovante,
): Promise<ResultadoFluxo> {
  const limites: LimitesComprovante = { ...LIMITES_PADRAO, ...dados.limites };
  const eventos: EventoComprovante[] = [];
  const pedidoId = dados.pedido?.pedidoId ?? null;
  const clienteId = dados.pedido?.clienteId ?? null;
  const emitir = (e: Omit<EventoComprovante, "em" | "pedidoId" | "clienteId">) => {
    const evento: EventoComprovante = {
      ...e, em: portas.agora().toISOString(), pedidoId, clienteId,
    };
    eventos.push(evento);
    portas.registrarEvento?.(evento);
  };
  const classificacao = classificarEntrada(dados.entrada, dados.contexto);
  emitir({ tipo: "entrada", entrada: classificacao.tipo, detalhe: classificacao.motivos.join(",") });

  const fim = (
    decisao: DecisaoComprovante,
    extra: Partial<ResultadoFluxo> = {},
  ): ResultadoFluxo => {
    emitir({ tipo: "decisao", entrada: classificacao.tipo, detalhe: decisao });
    const mensagemFinal =
      extra.mensagemCliente !== undefined
        ? extra.mensagemCliente
        : classificacao.mensagemRecebido;
    if (mensagemFinal) emitir({ tipo: "mensagem_enviada", entrada: classificacao.tipo });
    return {
      classificacao, decisao, campos: null, comparacao: null,
      usouCache: false, usouIaPaga: false, custoUsd: 0,
      mensagemCliente: classificacao.mensagemRecebido,
      avisoAtendente: classificacao.avisoAtendente,
      ...extra, eventos,
    };
  };

  // Atendente assumiu: quieto, sem abrir, sem IA. Só aviso agrupado.
  if (dados.contexto.atendenteAssumiu) {
    emitir({ tipo: "atendente_assumiu", entrada: classificacao.tipo });
    return fim("sem_leitura", { mensagemCliente: null });
  }
  // Foto comum / arquivo / visualização única: recebido sem link, sem gasto.
  if (!classificacao.podeAbrir) return fim("sem_leitura");
  // Comprovante sem Pix pendente (ou pedido já confirmado): não lê, não paga.
  if (!dados.contexto.pixPendente || !dados.pedido || dados.contexto.pedidoJaConfirmado) {
    return fim("sem_leitura");
  }
  const pedido = dados.pedido;
  const ehPdf = classificacao.tipo === "pdf_pix";
  const maxBytes = ehPdf ? limites.maxBytesPdf : limites.maxBytesFoto;

  // MP manda: confere ANTES de limites/tentativas/leitura/gasto. Confirmou
  // = acabou quieto (sonda J); cancelado/sem pedido = acabou quieto, sem
  // "estamos conferindo" p/ pedido que não existe mais (sonda D).
  const antes = await portas.conferirPix(pedido.pedidoId);
  emitir({ tipo: "pix_pendente_conferido", detalhe: `antes:${antes}` });
  if (antes === "confirmado") {
    return fim("ja_confirmado_mp", { mensagemCliente: null, avisoAtendente: null });
  }
  if (antes !== "pendente") {
    return fim("pix_cancelado", {
      mensagemCliente: null,
      avisoAtendente: `Comprovante recebido mas Pix está "${antes}" no pedido ${pedidoId} — robô não leu nem respondeu.`,
    });
  }

  // Tentativas limitadas: depois do limite, só atendente (sem nova leitura).
  // O retrato é só atalho; quem decide é a reivindicação atômica abaixo.
  const esgotadas = () => {
    emitir({ tipo: "alerta", detalhe: "tentativas_esgotadas" });
    return fim("tentativas_esgotadas", {
      mensagemCliente: "Recebi! Nossa equipe vai conferir seu pagamento. ✅",
      avisoAtendente: `Tentativas de comprovante esgotadas no pedido ${pedidoId} — conferir no banco.`,
    });
  };
  if (dados.tentativasAnteriores >= limites.maxTentativas) return esgotadas();
  // Reivindica a vaga atomicamente e barra pelo total devolvido
  // (reauditoria D): 6 entradas paralelas com retrato 0 reivindicam
  // 1..6 e só as 3 primeiras seguem p/ download/IA paga.
  const totalTentativas = await portas.registrarTentativa(pedido.pedidoId);
  const totalEfetivo =
    typeof totalTentativas === "number" && Number.isFinite(totalTentativas)
      ? totalTentativas
      : dados.tentativasAnteriores + 1; // porta fora do contrato: não piora
  if (totalEfetivo > limites.maxTentativas) return esgotadas();

  // Limites antes de baixar/gastar.
  if (dados.entrada.tamanhoBytes != null && dados.entrada.tamanhoBytes > maxBytes) {
    emitir({ tipo: "alerta", detalhe: `arquivo_acima_do_limite:${dados.entrada.tamanhoBytes}` });
    return fim("arquivo_recusado", {
      mensagemCliente: "Recebi! 📄 O arquivo veio muito grande pra eu ler aqui — nossa equipe vai conferir. ✅",
      avisoAtendente: `Comprovante acima do limite de tamanho no pedido ${pedidoId}.`,
    });
  }
  if (
    (dados.entrada.larguraPx ?? 0) > limites.maxLadoPx ||
    (dados.entrada.alturaPx ?? 0) > limites.maxLadoPx
  ) {
    return fim("arquivo_recusado", {
      mensagemCliente: "Recebi! 📷 A foto veio grande demais pra eu ler aqui — nossa equipe vai conferir. ✅",
      avisoAtendente: `Foto acima do limite de resolução no pedido ${pedidoId}.`,
    });
  }
  if (ehPdf && dados.entrada.paginasPdf != null && dados.entrada.paginasPdf > limites.maxPaginasPdf) {
    return fim("arquivo_recusado", {
      mensagemCliente: "Recebi! 📄 O PDF tem páginas demais pra eu ler aqui — nossa equipe vai conferir. ✅",
      avisoAtendente: `PDF com ${dados.entrada.paginasPdf} páginas no pedido ${pedidoId}.`,
    });
  }

  const bytes = await portas.baixarArquivo();
  if (!bytes) {
    emitir({ tipo: "erro", detalhe: "download_falhou" });
    return fim("erro_leitura_atendente", {
      mensagemCliente: "Comprovante recebido! 📄 Nossa equipe vai verificar em instantes. ✅",
      avisoAtendente: `Não consegui baixar o comprovante do pedido ${pedidoId}.`,
    });
  }
  if (bytes.byteLength > maxBytes) {
    emitir({ tipo: "alerta", detalhe: `bytes_acima_do_limite:${bytes.byteLength}` });
    return fim("arquivo_recusado", {
      mensagemCliente: "Recebi! O arquivo veio muito grande pra eu ler aqui — nossa equipe vai conferir. ✅",
      avisoAtendente: `Comprovante acima do limite de tamanho no pedido ${pedidoId}.`,
    });
  }

  const hash = portas.hashArquivo(bytes);
  let campos = await portas.cacheLer(hash);
  const usouCache = campos !== null;
  let usouIaPaga = false;
  let custoUsd = 0;

  if (usouCache) {
    emitir({ tipo: "cache", hashArquivo: hash, detalhe: "leitura_reaproveitada" });
  } else {
    // Leitura grátis primeiro: SÓ do arquivo (texto do PDF / OCR local).
    // Legenda NUNCA semeia campo: é texto do cliente, não o comprovante
    // (sondas A/A2); e como não entra, também não vaza p/ o cache (K).
    campos = { ...CAMPOS_VAZIOS };
    const inicioGratis = portas.agora().getTime();
    try {
      if (ehPdf && portas.extratorTextoPdf) {
        const extraido = await portas.extratorTextoPdf.extrair(bytes);
        if (extraido) {
          if (extraido.paginas > limites.maxPaginasPdf) {
            return fim("arquivo_recusado", {
              mensagemCliente: "Recebi! 📄 O PDF tem páginas demais pra eu ler aqui — nossa equipe vai conferir. ✅",
              avisoAtendente: `PDF com ${extraido.paginas} páginas no pedido ${pedidoId}.`,
            });
          }
          campos = extrairCamposDoTexto(extraido.texto);
        }
      } else if (!ehPdf && portas.leitorLocalFoto) {
        const texto = await portas.leitorLocalFoto.ler(bytes);
        if (texto) campos = extrairCamposDoTexto(texto);
      }
    } catch {
      emitir({ tipo: "erro", detalhe: "leitura_gratis_falhou", hashArquivo: hash });
    }
    emitir({
      tipo: "leitura_gratis", hashArquivo: hash,
      duracaoMs: portas.agora().getTime() - inicioGratis,
      detalhe: camposSuficientes(campos) ? "suficiente" : `faltou:${camposFaltantes(campos).join(",")}`,
    });

    // IA paga só se faltar dado E o Pix continuar pendente E o atendente
    // não tiver assumido no meio (não gastar nem falar por cima dele).
    if (!camposSuficientes(campos)) {
      if (portas.conferirAtendente && (await portas.conferirAtendente())) {
        emitir({ tipo: "atendente_assumiu", entrada: classificacao.tipo, detalhe: "antes_da_ia" });
        return fim("sem_leitura", { mensagemCliente: null, campos });
      }
      const antesIa = await portas.conferirPix(pedido.pedidoId);
      emitir({ tipo: "pix_pendente_conferido", detalhe: `antes_ia:${antesIa}` });
      if (antesIa === "confirmado") {
        return fim("ja_confirmado_mp", { mensagemCliente: null, avisoAtendente: null, campos });
      }
      if (antesIa !== "pendente") {
        return fim("pix_cancelado", {
          mensagemCliente: null, campos,
          avisoAtendente: `Pix virou "${antesIa}" antes da leitura paga no pedido ${pedidoId} — IA não foi chamada.`,
        });
      }
      {
        const inicioIa = portas.agora().getTime();
        try {
          const leitura = await portas.iaPaga(bytes, dados.entrada.mimetype ?? "image/jpeg");
          usouIaPaga = true;
          campos = mesclarCampos(campos, leitura.campos);
          custoUsd = custoLeituraUsd(
            leitura.tokensEntrada, leitura.tokensSaida,
            limites.precoUsdPorMilTokensEntrada, limites.precoUsdPorMilTokensSaida,
          );
          emitir({
            tipo: "ia_paga", hashArquivo: hash,
            tokensEntrada: leitura.tokensEntrada, tokensSaida: leitura.tokensSaida,
            custoUsd, duracaoMs: portas.agora().getTime() - inicioIa,
          });
          if (custoUsd > limites.alertaCustoUsdPorLeitura) {
            emitir({ tipo: "alerta", detalhe: `leitura_cara_usd_${custoUsd}` });
          }
          if (!leituraPagaTemCampoUtil(leitura.campos)) {
            // IA voltou VAZIA sem lançar (reauditoria B): é "não lido",
            // não "lido e reprovado". Não grava no cache — gravar os
            // campos insuficientes envenenaria o arquivo igual ao erro
            // lançado (sonda F) e o reenvio nunca rechamaria a IA.
            emitir({ tipo: "erro", detalhe: "ia_paga_vazia", hashArquivo: hash });
            return fim("erro_leitura_atendente", {
              campos, usouIaPaga, custoUsd,
              mensagemCliente: "Comprovante recebido! 📄 Nossa equipe vai verificar em instantes. ✅",
              avisoAtendente: `Leitura do comprovante voltou vazia no pedido ${pedidoId} — conferir no banco.`,
            });
          }
        } catch {
          emitir({ tipo: "erro", detalhe: "ia_paga_falhou", hashArquivo: hash });
          // Falha transitória NÃO entra no cache (sonda F): gravar os
          // campos insuficientes travaria o arquivo p/ sempre e o
          // reenvio nunca rechamaria a IA. Cache é p/ leitura feita
          // (inclusive reprovada), não p/ erro.
          return fim("erro_leitura_atendente", {
            campos, usouIaPaga, custoUsd,
            mensagemCliente: "Comprovante recebido! 📄 Nossa equipe vai verificar em instantes. ✅",
            avisoAtendente: `Leitura do comprovante falhou no pedido ${pedidoId} — conferir no banco.`,
          });
        }
      }
    }
    // Cache inclusive de leitura reprovada/incompleta COM campo lido:
    // mesmo arquivo, 1 leitura. Só campos do arquivo (legenda nunca
    // entrou) e só quando a leitura terminou (erro/IA vazia saíram
    // antes, sem gravar — reauditoria B).
    await portas.cacheGravar(hash, campos);
  }

  if (!campos) campos = { ...CAMPOS_VAZIOS };

  // MP manda: reconfere DEPOIS da leitura. Confirmou = cancela, sem dupla
  // msg. Cancelou/sumiu no meio = cancela também (sonda D): nada de
  // "estamos conferindo" nem aviso de confirmar no banco p/ pedido morto,
  // e nenhum código é gravado como usado.
  const depois = await portas.conferirPix(pedido.pedidoId);
  emitir({ tipo: "pix_pendente_conferido", detalhe: `depois:${depois}` });
  if (depois === "confirmado") {
    return fim("ja_confirmado_mp", {
      campos, usouCache, usouIaPaga, custoUsd,
      mensagemCliente: null, avisoAtendente: null,
    });
  }
  if (depois !== "pendente") {
    return fim("pix_cancelado", {
      campos, usouCache, usouIaPaga, custoUsd,
      mensagemCliente: null,
      avisoAtendente: `Pix virou "${depois}" durante a leitura no pedido ${pedidoId} — decisão cancelada, código não gravado.`,
    });
  }
  // Atendente assumiu durante a leitura: robô cala e não grava código.
  if (portas.conferirAtendente && (await portas.conferirAtendente())) {
    emitir({ tipo: "atendente_assumiu", entrada: classificacao.tipo, detalhe: "depois_da_leitura" });
    return fim("sem_leitura", {
      campos, usouCache, usouIaPaga, custoUsd, mensagemCliente: null,
    });
  }

  // Comparar PRIMEIRO (reauditoria C): código só é reivindicado quando
  // tudo bate. Gravar em qualquer desfecho deixava quem manda primeiro
  // — mesmo errado/falso — queimar o código de quem pagou de verdade.
  let comparacao = compararComPedido(campos, pedido, {
    agoraIso: portas.agora().toISOString(),
  });

  let codigoRepetido = false;
  if (comparacao.tudoBate) {
    // Confere E2E **e** código de autenticação (sonda E), normalizados,
    // gravando o uso de cada um (reivindicação atômica na porta — é ela
    // que decide a corrida entre dois pedidos batendo ao mesmo tempo).
    // Dono diferente aqui sim = repetido.
    const codigos = [
      ...new Set(
        [campos.e2eId, campos.codigoAutenticacao]
          .filter((c): c is string => !!c)
          .map(normalizarCodigo)
          .filter((c) => c.length >= 10),
      ),
    ];
    for (const codigo of codigos) {
      const dono = await portas.gravarCodigoUsado(codigo, pedido.pedidoId);
      if (dono !== pedido.pedidoId) codigoRepetido = true;
    }
    if (codigoRepetido) {
      comparacao = compararComPedido(campos, pedido, {
        codigoJaUsadoEmOutroPedido: true,
        agoraIso: portas.agora().toISOString(),
      });
    }
  }
  emitir({ tipo: "campos_comparacao", hashArquivo: hash, detalhe: comparacao.resumo });
  if (comparacao.alertas.includes("duplicado")) emitir({ tipo: "duplicado", hashArquivo: hash });
  if (comparacao.alertas.includes("suspeita_falso")) emitir({ tipo: "suspeita_falso", hashArquivo: hash });
  if (comparacao.alertas.includes("agendado")) emitir({ tipo: "agendado", hashArquivo: hash });

  if (codigoRepetido) {
    return fim("codigo_repetido", {
      campos, comparacao, usouCache, usouIaPaga, custoUsd,
      mensagemCliente: "Hmm, esse comprovante já foi usado em outro pedido. 😕 Confere o Pix e manda o comprovante deste pedido, por favor.",
      avisoAtendente: `Código de comprovante repetido no pedido ${pedidoId} — bloqueado.`,
    });
  }

  // Nunca aprova sozinho (PDF idem): atendente confirma no banco, ou MP.
  if (comparacao.tudoBate) {
    return fim("pronto_para_atendente", {
      campos, comparacao, usouCache, usouIaPaga, custoUsd,
      mensagemCliente: "Comprovante recebido! ✅ Estamos conferindo seu pagamento.",
      avisoAtendente: `Comprovante bate com o pedido ${pedidoId} (${comparacao.resumo}). Confirmar no banco ou aguardar Mercado Pago.`,
    });
  }
  return fim("nao_bate_atendente", {
    campos, comparacao, usouCache, usouIaPaga, custoUsd,
    mensagemCliente: "Comprovante recebido! Nossa equipe vai conferir seu pagamento. ✅",
    avisoAtendente: `Comprovante NÃO bateu no pedido ${pedidoId} (${comparacao.resumo}; alertas: ${comparacao.alertas.join(",") || "nenhum"}). Conferir no banco.`,
  });
}

// ---------------------------------------------------------------------------
// Quem confirmar primeiro ganha (Mercado Pago x atendente manual).
// A integração implementa `tentarConfirmar` de forma atômica (ex.: Redis
// SET NX / update condicional). Só o vencedor manda mensagem/confirma.

export type OrigemConfirmacao = "mercado_pago" | "manual_atendente";

export interface PortaConfirmacao {
  /** True só para o primeiro que confirmar este pedido. */
  tentarConfirmar(pedidoId: string, origem: OrigemConfirmacao): Promise<boolean>;
}

export async function confirmarPrimeiroGanha(
  porta: PortaConfirmacao,
  pedidoId: string,
  origem: OrigemConfirmacao,
  registrarEvento?: (e: EventoComprovante) => void,
  agora: Date = new Date(),
): Promise<{ ganhou: boolean; deveAvisarCliente: boolean }> {
  const ganhou = await porta.tentarConfirmar(pedidoId, origem);
  if (ganhou) {
    registrarEvento?.({
      tipo: origem === "mercado_pago" ? "confirmacao_mercado_pago" : "confirmacao_manual_atendente",
      em: agora.toISOString(), pedidoId,
    });
  }
  // Perdedor não confirma de novo nem manda mensagem duplicada.
  return { ganhou, deveAvisarCliente: ganhou };
}
