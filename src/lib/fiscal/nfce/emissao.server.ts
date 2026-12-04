import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { redis } from "@/lib/redis";
import { chaveCadastroFiscal } from "../chaveCadastro.server";
import type { CadastroFiscalGuardado, RegimeDeclarado } from "../cadastroFiscal";
import { carregarQuestionario, chaveQuestionarioFiscal } from "../questionario.server";
import { cnpjValido } from "../cnpj";
import {
  abrirA1, abrirCaixa, certDeTeste, ErroNfce, faltasNfce, lerConfiguracao, lerEndereco,
  objeto, perfilNfce, proteger, type ConfigGuardadaNfce, type SegredosNfce,
} from "./config.server";
import { ambientesNfce, cenariosNfce, configuracaoVazia, type AmbienteNfce,
  type AmbienteSefaz, type CenarioNfce, type NotaNfceResumo } from "./modelo";
import {
  codigoFicticio, enderecoFicticio, nomePagamento, pedidoFicticio, pedidoResumo,
  prepararPedido, regraFicticia, type PedidoFiscalFonte,
} from "./pedido.server";
import { conversarSefaz, simularSefaz, type RespostaNfce } from "./sefaz.server";
import { modoHomologacaoLocal, pedidoLocalNfceId, podeTransmitirNfce } from "./ambiente.server";
import { montarXmlNfce, type DocumentoNfce } from "./xml.server";

const PREFIXO = "fiscal:nfce65:v1:";
export const CONFIRMACAO_PRODUCAO = "ATIVAR EMISSÃO REAL";
const TEMPO_OPERACAO = 35_000;

const CONFIG_CAS = `
-- nfce-config-cas
local atual = redis.call('GET', KEYS[1])
if (atual and cjson.decode(atual).revisao or '') ~= ARGV[1] then return 0 end
redis.call('SET', KEYS[1], ARGV[2])
return 1
`;
const RESERVAR = `
-- nfce-reservar
if redis.call('EXISTS', KEYS[1]) == 1 then return 0 end
local atual = redis.call('GET', KEYS[2])
if tonumber(atual or '0') ~= tonumber(ARGV[1]) then return 0 end
if ARGV[4] ~= '' then
  local config = redis.call('GET', KEYS[3])
  local emitente = redis.call('GET', KEYS[4])
  if not config or not emitente or cjson.decode(config).revisao ~= ARGV[4]
    or tostring(cjson.decode(emitente).versao) ~= ARGV[5] then return -1 end
end
redis.call('SET', KEYS[1], ARGV[3])
redis.call('SET', KEYS[2], ARGV[2])
redis.call('ZADD', KEYS[5], ARGV[6], KEYS[1])
return 1
`;
const NOTA_CAS = `
-- nfce-nota-cas
local atual = redis.call('GET', KEYS[1])
if not atual or cjson.decode(atual).versao ~= ARGV[1] then return 0 end
if ARGV[3] ~= '' then
  local config = redis.call('GET', KEYS[2])
  local emitente = redis.call('GET', KEYS[3])
  if not config or not emitente or cjson.decode(config).revisao ~= ARGV[3]
    or tostring(cjson.decode(emitente).versao) ~= ARGV[4] then return 0 end
end
redis.call('SET', KEYS[1], ARGV[2])
return 1
`;

function chaveConfig(dono: string): string {
  return PREFIXO + "config:" + chaveCadastroFiscal(dono).split(":").at(-1);
}

function indiceNotas(dono: string): string { return chaveConfig(dono) + ":historico"; }

function ambienteReal(a: AmbienteNfce): a is AmbienteSefaz { return a !== "simulacao"; }


async function carregar(dono: string) {
  const cadastro = chaveQuestionarioFiscal(dono);
  const chave = chaveConfig(dono);
  const [questionario, guardada] = await Promise.all([
    carregarQuestionario(dono), redis.get<ConfigGuardadaNfce>(chave),
  ]);
  const r = questionario.respostas;
  const cnpj = r.cnpj.replace(/[.\/\-\s]/g, "").toUpperCase();
  const emitente: CadastroFiscalGuardado | null = cnpjValido(cnpj) && r.razaoSocial && r.uf && r.municipio ? {
    titularConta: dono, schemaVersion: 1, situacao: "rascunho_pendente_vinculo", declaracaoResponsavel: true,
    atualizadoEm: questionario.atualizadoEm, cnpj, razaoSocial: r.razaoSocial, nomeFantasia: r.nomeFantasia,
    inscricaoEstadual: r.inscricaoEstadual, municipio: r.municipio, uf: r.uf,
    regimeTributario: r.regimeTributario as RegimeDeclarado,
  } : null;
  const endereco = { logradouro: r.logradouro, numero: r.numero, bairro: r.bairro,
    codigoMunicipio: r.codigoIBGE, municipio: r.municipio, cep: r.cep.replace(/-/g, "") };
  const segredos = abrirCaixa(guardada?.caixa, chave);
  const perfil = perfilNfce(emitente, endereco, questionario.versao);
  return { emitente, guardada, segredos, perfil, chave, cadastro,
    versaoCadastro: questionario.versao, credenciado: r.credenciamentoNfce === "habilitado",
    configuracao: { ...(guardada?.configuracao ?? configuracaoVazia), endereco },
  };
}

type DadosConfiguracao = Awaited<ReturnType<typeof carregar>>;

async function salvarConfig(d: DadosConfiguracao, nova: ConfigGuardadaNfce): Promise<void> {
  if (await redis.eval(CONFIG_CAS, [d.chave], [d.guardada?.revisao ?? "", JSON.stringify(nova)]) !== 1)
    throw new ErroNfce("A configuração foi alterada em outra aba. Reabra o painel.", 409);
}

function estadoConfig(d: DadosConfiguracao) {
  const homologacao = faltasNfce(d.emitente, d.configuracao, "homologacao", d.segredos);
  const producao = faltasNfce(d.emitente, d.configuracao, "producao", d.segredos);
  if (!d.credenciado) producao.push("Confirmação do credenciamento NFC-e no cadastro fiscal");
  const perfilAtual = d.guardada?.perfil === d.perfil;
  if (d.guardada && !perfilAtual) {
    homologacao.push("Revise e salve a configuração após alterar os dados do emitente");
    producao.push("Revise e salve a configuração após alterar os dados do emitente");
  }
  const homologada = perfilAtual && d.guardada?.homologada === d.perfil;
  const ativa = !!(podeTransmitirNfce("producao") && homologada && !producao.length && d.guardada?.ativada);
  return {
    configuracao: d.configuracao, revisao: d.guardada?.revisao ?? "",
    emitente: d.emitente ? { nome: d.emitente.razaoSocial, uf: d.emitente.uf } : null,
    segredosSalvos: { a1: !!d.segredos.pfx, homologacao: !!d.segredos.csc.homologacao, producao: !!d.segredos.csc.producao },
    faltas: { homologacao, producao }, homologada, ativa,
    ativada: perfilAtual ? d.guardada?.ativada : undefined,
    transmissaoDisponivel: podeTransmitirNfce("homologacao"), homologacaoLocal: modoHomologacaoLocal(),
    podeAtivar: podeTransmitirNfce("producao") && homologada && !producao.length,
  };
}

function pedidoDeHomologacaoLocal(): PedidoFiscalFonte {
  const totalCents = 100;
  const nota = pedidoFicticio.snapshotOficial!;
  return {
    ...pedidoFicticio, id: pedidoLocalNfceId, numero: 1, total: 1,
    snapshotOficial: { ...nota, subtotalCents: totalCents, totalCents,
      itens: [{ ...nota.itens[0], nome: "Produto de teste da padaria", precoUnitarioCents: totalCents, totalCents }] },
  };
}

export async function painelNfce(dono: string) {
  const d = await carregar(dono);
  const [pedidos, chavesNotas] = await Promise.all([
    modoHomologacaoLocal() ? [pedidoDeHomologacaoLocal()] : redis.get<PedidoFiscalFonte[]>("pedidos"), redis.zrange<string[]>(indiceNotas(dono), 0, 29, { rev: true }),
  ]);
  const notas = chavesNotas.length ? await redis.mget<Array<NotaGuardada | null>>(...chavesNotas) : [];
  return {
    ...estadoConfig(d),
    historico: notas.flatMap(n => n?.titular === dono ? [{ ...resumir(n), pedido: n.pedido }] : []),
    pedidos: (pedidos ?? []).filter(p => p.snapshotOficial && p.status !== "cancelado").slice(-150).reverse()
      .map(p => pedidoResumo(p, d.configuracao)),
  };
}

export async function configurarNfce(dono: string, entrada: unknown) {
  const v = objeto(entrada);
  const d = await carregar(dono);
  if (v.revisao !== (d.guardada?.revisao ?? ""))
    throw new ErroNfce("A configuração foi alterada em outra aba. Reabra o painel.", 409);
  const configuracao = lerConfiguracao(v.configuracao, d.configuracao.endereco);
  const credenciais = objeto(v.credenciais);
  if (modoHomologacaoLocal() && credenciais.producao)
    throw new ErroNfce("O CSC de produção é bloqueado nesta instalação.", 403);
  // Um A1 fica associado ao CNPJ com que foi validado. Ao trocar emitente,
  // o administrador deve informar credenciais do novo titular.
  const mudouEmitente = !!(d.guardada && d.guardada.perfil !== d.perfil);
  const segredos: SegredosNfce = mudouEmitente && d.guardada?.cnpj !== d.emitente?.cnpj
    ? { csc: {} } : { ...d.segredos, csc: { ...d.segredos.csc } };
  const pfx = typeof credenciais.pfx === "string" ? credenciais.pfx : "";
  const senha = typeof credenciais.senha === "string" ? credenciais.senha : "";
  if (senha && !pfx) throw new ErroNfce("Envie o arquivo A1 junto com a senha.");
  if (pfx) {
    if (!d.emitente) throw new ErroNfce("Salve os dados do emitente antes de cadastrar o A1.");
    if (pfx.length > 100_000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(pfx) || senha.length > 256)
      throw new ErroNfce("Arquivo A1 ou senha fora do formato aceito.");
    abrirA1(pfx, senha, d.emitente.cnpj);
    segredos.pfx = pfx;
    segredos.senha = senha;
  }
  for (const a of ["homologacao", "producao"] as const) {
    const csc = credenciais[a];
    if (csc !== undefined && csc !== "") {
      if (typeof csc !== "string" || !/^[\x21-\x7E]{16,36}$/.test(csc))
        throw new ErroNfce("Confira o CSC de " + a + ".");
      segredos.csc[a] = csc;
    }
  }
  const caixa = segredos.pfx || Object.keys(segredos.csc).length ? proteger(segredos, d.chave) : undefined;
  await salvarConfig(d, {
    configuracao, caixa, perfil: d.perfil, cnpj: d.emitente?.cnpj, revisao: randomUUID(),
  });
  return { ok: true };
}

export async function ativarProducao(dono: string, confirmacao: unknown, desligar = false) {
  if (modoHomologacaoLocal()) throw new ErroNfce("Emissão em produção bloqueada nesta instalação.", 403);
  const d = await carregar(dono);
  if (!d.guardada) throw new ErroNfce("Salve a configuração fiscal primeiro.");
  if (!desligar && (confirmacao !== CONFIRMACAO_PRODUCAO || !estadoConfig(d).podeAtivar))
    throw new ErroNfce("Produção bloqueada. Valide a configuração atual em homologação e confirme a ativação.", 409);
  await salvarConfig(d, { ...d.guardada, revisao: randomUUID(),
    ativada: desligar ? undefined : { por: dono, em: new Date().toISOString() },
  });
  return { ok: true };
}

type NotaGuardada = NotaNfceResumo & {
  versao: string; pedido: string; titular: string; perfil: string; revisaoConfig: string;
  documento: DocumentoNfce; xmlProcessado?: string; recebidoEm?: string; serie: string; cnpj: string;
  cenario?: CenarioNfce; iniciada: number; repeticoes: number;
  espelho: {
    emitente: string; endereco: string; ie: string; total: number; desconto: number; frete: number;
    itens: Array<{ nome: string; codigo: string; unidade: string; quantidade: number; unitario: number; total: number }>;
    pagamentos: Array<{ nome: string; valor: number }>; destinatario?: { cpf: string; endereco: string };
  };
};

function escopoNota(dono: string, a: AmbienteNfce, id: string, cenario: CenarioNfce) {
  // Uma nota ativa por pedido em cada ambiente fiscal, mesmo sob outro login.
  // Simulações são isoladas por usuário e cenário e usam somente fixture.
  const identificador = a === "simulacao" ? [dono, cenario, id].join(":") : id;
  return PREFIXO + "nota:" + a + ":" + createHash("sha256").update(identificador).digest("hex");
}

function identificar(dono: string, a: string, id: string, cenario: string) {
  if (!ambientesNfce.includes(a as AmbienteNfce) || !/^[\w.:-]{1,100}$/.test(id) ||
      !cenariosNfce.includes(cenario as CenarioNfce))
    throw new ErroNfce("Pedido, ambiente ou cenário inválido.");
  if (a === "simulacao" && id !== pedidoFicticio.id) throw new ErroNfce("A simulação usa apenas o pedido fictício.");
  if (modoHomologacaoLocal() && a !== "simulacao") {
    if (a !== "homologacao") throw new ErroNfce("Emissão em produção bloqueada nesta instalação.", 403);
    if (id !== pedidoLocalNfceId) throw new ErroNfce("Somente o pedido de teste local pode ser transmitido.", 403);
  }
  const ambiente = a as AmbienteNfce;
  const teste = cenario as CenarioNfce;
  return { ambiente, cenario: teste, chave: escopoNota(dono, ambiente, id, teste) };
}

function resumir(nota: NotaGuardada): NotaNfceResumo {
  const { estado, chave, numero, mensagem, ambiente, protocolo } = nota;
  return { estado, chave, numero, mensagem, ambiente, protocolo };
}

async function lerNota(chave: string, dono: string) {
  const nota = await redis.get<NotaGuardada>(chave);
  if (nota && nota.titular !== dono) throw new ErroNfce("Nota vinculada a outro administrador.", 403);
  return nota;
}

export async function lerDocumento(dono: string, a: string, id: string, cenario: string) {
  const tipo = identificar(dono, a, id, cenario);
  const nota = await lerNota(tipo.chave, dono);
  if (!nota) throw new ErroNfce("Nota não encontrada.", 404);
  return nota;
}

async function transicao(chave: string, atual: NotaGuardada, campos: Partial<NotaGuardada>,
  d?: DadosConfiguracao): Promise<NotaGuardada | null> {
  const nova = { ...atual, ...campos, versao: randomUUID() };
  return await redis.eval(NOTA_CAS, [chave, d?.chave ?? chave, d?.cadastro ?? chave],
    [atual.versao, JSON.stringify(nova), d?.guardada?.revisao ?? "", d ? String(d.versaoCadastro) : ""]) === 1 ? nova : null;
}

function autorizarEnvio(d: DadosConfiguracao, a: AmbienteSefaz) {
  if (!podeTransmitirNfce(a)) throw new ErroNfce("Envio à SEFAZ bloqueado neste ambiente. Use a simulação local.", 409);
  if (a === "producao" && !estadoConfig(d).ativa) throw new ErroNfce("Emissão real bloqueada.", 409);
  const faltas = faltasNfce(d.emitente, d.configuracao, a, d.segredos);
  if (!d.guardada || d.guardada.perfil !== d.perfil)
    throw new ErroNfce("Depois de editar o emitente, revise e salve a configuração fiscal.", 409);
  if (faltas.length) throw new ErroNfce("Confira: " + faltas.join("; ") + ".");
}

function formatarEndereco(e: typeof enderecoFicticio): string {
  return [e.logradouro + ", " + e.numero, e.bairro, e.municipio + " — MA", "CEP " + e.cep].join(" · ");
}

export async function emitirNfce(dono: string, entrada: unknown) {
  const v = objeto(entrada);
  const id = String(v.pedido ?? "");
  const { ambiente, cenario, chave } = identificar(dono, String(v.ambiente ?? ""), id, String(v.cenario ?? "autorizar"));
  const existente = await lerNota(chave, dono);
  if (existente) return resumir(existente);
  const d = ambienteReal(ambiente) ? await carregar(dono) : null;
  if (d && ambienteReal(ambiente)) autorizarEnvio(d, ambiente);
  const entrega = v.entrega ? objeto(v.entrega) : null;
  const pedido = !d ? pedidoFicticio : modoHomologacaoLocal() ? pedidoDeHomologacaoLocal()
    : ((await redis.get<PedidoFiscalFonte[]>("pedidos")) ?? []).find(p => p.id === id);
  if (!pedido) throw new ErroNfce("Pedido não encontrado entre os pedidos ativos.", 404);
  const config = d?.configuracao ?? {
    ...configuracaoVazia, natureza: "Venda simulada", endereco: enderecoFicticio, regras: { [codigoFicticio]: regraFicticia },
  };
  const emitente = d?.emitente ?? {
    titularConta: dono, cnpj: "00000000000000", razaoSocial: "Emitente fictício ChefeBot", nomeFantasia: "",
    inscricaoEstadual: "000000000", uf: "MA", municipio: enderecoFicticio.municipio,
    regimeTributario: "simples_nacional", atualizadoEm: "", schemaVersion: 1, situacao: "rascunho_pendente_vinculo",
    declaracaoResponsavel: true,
  } satisfies CadastroFiscalGuardado;
  const dadosPedido = prepararPedido(pedido, config, entrega && d ? {
    cpf: String(entrega.cpf ?? "").replace(/[.\- ]/g, ""), endereco: lerEndereco(entrega.endereco),
  } : undefined, v.retiradaPresencial === true);
  const certificado = d ? abrirA1(d.segredos.pfx!, d.segredos.senha!, emitente.cnpj) : certDeTeste();
  const serie = ambienteReal(ambiente) ? config.series[ambiente].serie : "1";
  const inicial = ambienteReal(ambiente) ? Number(config.series[ambiente].inicio) : 1;
  const sequencia = PREFIXO + "serie:" + ambiente + ":" + (d ? emitente.cnpj + ":" + serie : chave);
  const anterior = Number(await redis.get<number>(sequencia) ?? 0);
  const numero = anterior ? anterior + 1 : inicial;
  if (!Number.isSafeInteger(numero) || numero < 1 || numero > 999999999)
    throw new ErroNfce("A numeração fiscal da série está indisponível.", 409);
  if (anterior && inicial > numero) throw new ErroNfce("A série já está em uso. A próxima numeração deve respeitar a sequência registrada.", 409);

  const documento = montarXmlNfce({ pedido: dadosPedido, emitente, config, ambiente, numero, serie, certificado,
    csc: ambienteReal(ambiente) ? d?.segredos.csc[ambiente] : undefined, agora: new Date() });
  const nota: NotaGuardada = {
    versao: randomUUID(), estado: "enviando", chave: documento.chave, numero,
    mensagem: "Enviando a nota. Se demorar, consulte a situação pela mesma chave.",
    ambiente, titular: dono, pedido: id, perfil: d?.perfil ?? "", revisaoConfig: d?.guardada?.revisao ?? "",
    cnpj: emitente.cnpj, documento, serie, cenario: d ? undefined : cenario, iniciada: Date.now(), repeticoes: 0,
    espelho: {
      emitente: emitente.razaoSocial, endereco: formatarEndereco(config.endereco), ie: emitente.inscricaoEstadual,
      total: dadosPedido.snapshot.totalCents, desconto: dadosPedido.snapshot.descontoFidelidadeCents,
      frete: dadosPedido.snapshot.taxaEntregaCents,
      itens: dadosPedido.itens.map(i => ({ nome: i.nome, codigo: i.codigo, unidade: i.regra.unidade,
        quantidade: i.quantidade, unitario: i.precoUnitarioCents, total: i.totalCents })),
      pagamentos: dadosPedido.pagamentos.map(p => ({ nome: nomePagamento[p.tipo], valor: p.valor })),
      ...(dadosPedido.entrega ? { destinatario: { cpf: dadosPedido.entrega.cpf, endereco: formatarEndereco(dadosPedido.entrega.endereco) } } : {}),
    },
  };
  const gravou = await redis.eval(RESERVAR, [chave, sequencia, d?.chave ?? chave, d?.cadastro ?? chave, indiceNotas(dono)],
    [anterior, numero, JSON.stringify(nota), d?.guardada?.revisao ?? "", d ? String(d.versaoCadastro) : "", nota.iniciada]);
  if (gravou !== 1) {
    const concorrente = await lerNota(chave, dono);
    if (concorrente) return resumir(concorrente);
    throw new ErroNfce("Cadastro ou numeração fiscal mudou. Revise a configuração e tente novamente.", 409);
  }
  const resposta = ambienteReal(ambiente)
    ? await conversarSefaz("enviar", ambiente, documento, d!.segredos, numero)
    : simularSefaz("enviar", cenario);
  return guardarResposta(chave, nota, resposta, d);
}

async function guardarResposta(chave: string, nota: NotaGuardada, resposta: RespostaNfce, d: DadosConfiguracao | null) {
  let campos: Partial<NotaGuardada>;
  switch (resposta.tipo) {
    case "autorizada":
      campos = { estado: "autorizada", mensagem: "Autorizada pela SEFAZ.", protocolo: resposta.protocolo,
        xmlProcessado: resposta.xmlProcessado, recebidoEm: resposta.recebidoEm };
      break;
    case "simulada":
      campos = { estado: "simulada", mensagem: "Autorização simulada. Sem protocolo da SEFAZ e sem valor fiscal." };
      break;
    case "rejeitada": campos = { estado: "rejeitada", mensagem: resposta.mensagem }; break;
    case "indeterminada": campos = { estado: "indeterminada", mensagem: resposta.mensagem }; break;
    case "ausente":
      campos = { estado: "indeterminada", mensagem: "Nota ainda não localizada pela SEFAZ. Confira a chave antes de qualquer nova ação." };
  }
  const nova = await transicao(chave, nota, campos);
  if (nova?.ambiente === "homologacao" && nova.estado === "autorizada" && d)
    await registrarHomologacao(nova, d);
  const resultado = nova ?? await lerNota(chave, nota.titular);
  if (!resultado) throw new ErroNfce("O registro da nota está indisponível. Consulte a mesma chave.", 503);
  return resumir(resultado);
}

async function registrarHomologacao(nota: NotaGuardada, d: DadosConfiguracao) {
  if (!d.guardada || nota.revisaoConfig !== d.guardada.revisao || d.perfil !== nota.perfil) return;
  await redis.eval(CONFIG_CAS, [d.chave], [d.guardada.revisao, JSON.stringify({
    ...d.guardada, homologada: d.perfil, revisao: randomUUID(),
  })]);
}

export async function consultarNfce(dono: string, entrada: unknown, reenviar: boolean) {
  const v = objeto(entrada);
  const { ambiente, cenario, chave } = identificar(dono, String(v.ambiente ?? ""), String(v.pedido ?? ""), String(v.cenario ?? "autorizar"));
  const nota = await lerNota(chave, dono);
  if (!nota) throw new ErroNfce("Nota não encontrada.", 404);
  if (["autorizada", "simulada", "rejeitada"].includes(nota.estado)) {
    // Recupera a prova se houve interrupção entre gravar o protocolo e marcar o perfil.
    if (ambiente === "homologacao" && nota.estado === "autorizada")
      await registrarHomologacao(nota, await carregar(dono));
    return resumir(nota);
  }
  if (nota.estado === "enviando" && Date.now() - nota.iniciada < TEMPO_OPERACAO) return resumir(nota);
  const d = ambienteReal(ambiente) ? await carregar(dono) : null;
  if (d && (!podeTransmitirNfce(ambiente as AmbienteSefaz) || d.emitente?.cnpj !== nota.cnpj || !d.segredos.pfx || d.segredos.senha === undefined))
    throw new ErroNfce("A consulta exige o certificado do emitente desta nota.", 409);
  if (d) abrirA1(d.segredos.pfx!, d.segredos.senha!, nota.cnpj);
  if (d && reenviar && ambienteReal(ambiente)) {
    autorizarEnvio(d, ambiente);
    if (d.guardada?.revisao !== nota.revisaoConfig)
      throw new ErroNfce("A configuração mudou após este envio. Consulte a chave original antes de qualquer correção.", 409);
  }
  const atual = await transicao(chave, nota, { estado: "enviando", iniciada: Date.now(),
    mensagem: "Consultando a situação da mesma chave." });
  if (!atual) return resumir((await lerNota(chave, dono))!);
  const resposta = ambienteReal(ambiente)
    ? await conversarSefaz("consultar", ambiente, atual.documento, d!.segredos, atual.numero) : simularSefaz("consultar", cenario);
  if (resposta.tipo !== "ausente" || !reenviar || atual.repeticoes >= 1)
    return guardarResposta(chave, atual, resposta, d);
  const gravada = await transicao(chave, atual, { repeticoes: atual.repeticoes + 1,
    mensagem: "A chave não foi localizada. Reenviando o mesmo XML." }, d ?? undefined);
  if (!gravada) return guardarResposta(chave, atual, { tipo: "indeterminada",
    mensagem: "A configuração mudou após a consulta. O XML não foi reenviado." }, d);
  const repetida = ambienteReal(ambiente)
    ? await conversarSefaz("enviar", ambiente, gravada.documento, d!.segredos, gravada.numero)
    : simularSefaz("enviar", cenario, true);
  return guardarResposta(chave, gravada, repetida, d);
}

export { pedidoFicticio };
