// Avisos agrupados da atendente (pacote ChefBot, área 5/12).
// Módulo puro: sem rede, sem banco, sem dependência nova.
// Regras aprovadas por Lucas em 2026-12-30 (ver ~/workspace/chefbot/palavras-desistencia.md):
// - Botão "Avisos N", uma linha por cliente, ícones do que chegou + hora do último.
// - Urgente destaca; o resto fica quieto.
// - Atendente respondeu -> some o botão e o painel daquele cliente,
//   EXCETO decisão pendente (mudar/cancelar) e estorno pendente: esses só
//   saem quando ela decide / confirma que devolveu o Pix (auditoria 2026-12-31).
// - Sem área de conversa no painel (a atendente responde no WhatsApp).
// - Pedido nasceu -> o aviso vai pro card do pedido; sem pedido, fica no agrupado.
//   Urgente no card CONTINUA contando no botão "Avisos N" e acendendo o
//   vermelho (decisão registrada na correção da auditoria).
// - Aviso NÃO expira sozinho (corrige o TTL de 10min do escalonamento atual:
//   ESCALONAMENTO_TTL_MS em src/lib/escalonamento.ts). Só sai quando a
//   atendente responde/decide/resolve.
// - Telefone é normalizado aqui dentro (contrato fixo): só dígitos, sem
//   "+", sem sufixo de JID ("@s.whatsapp.net"), BR sem DDI ganha "55" e
//   celular BR sem o nono dígito (JID antigo) ganha o "9" — com e sem 9
//   são o MESMO cliente. Identificador "@lid" NÃO é telefone: vira
//   "lid:<dígitos>", nunca casa com telefone; a integração precisa
//   resolver lid->telefone antes de chamar, senão o aviso fica numa
//   linha separada e responder pelo telefone não limpa essa linha.
// - Id resolvido fica lembrado (idsResolvidos): reentrega do mesmo webhook
//   depois de responder/decidir NÃO ressuscita o aviso. A integração precisa
//   persistir o EstadoAvisos inteiro, incluindo idsResolvidos. Janela de
//   poda: só os últimos MAX_IDS_RESOLVIDOS ids ficam (ver constante).
// - resolverAviso NUNCA apaga estorno-pendente: estorno só sai por
//   confirmarEstornoDevolvido (intencaoUrgente.ts). Mudar/cancelar sem
//   pedido têm saída no agrupado (LinhaCliente.protegidos + decisão).

export type TipoAviso =
  | "video"
  | "audio"
  | "foto"
  | "arquivo"
  | "visualizacao-unica"
  | "link-pagamento"
  | "link-mapa"
  | "link-desconhecido"
  | "localizacao"
  | "localizacao-entrega"
  | "contato"
  | "reacao-negativa"
  | "enquete"
  | "editada-endereco"
  | "editada-pedido"
  | "citada-duvida-pedido"
  | "comprovante-conferencia"
  | "reclamacao"
  | "pedir-atendente"
  | "pedir-dono"
  | "mudar-pedido"
  | "cancelar-pedido"
  | "estorno-pendente";

/** Tipos que destacam (vermelho forte). O resto fica quieto. */
export const TIPOS_URGENTES: ReadonlySet<TipoAviso> = new Set<TipoAviso>([
  "comprovante-conferencia", // comprovante esperando conferência
  "localizacao-entrega", // localização para entrega
  "reclamacao",
  "pedir-atendente",
  "pedir-dono",
  "mudar-pedido",
  "cancelar-pedido",
  "estorno-pendente", // Pix pago cancelado: dinheiro pra devolver
]);

export function ehUrgente(tipo: TipoAviso): boolean {
  return TIPOS_URGENTES.has(tipo);
}

/**
 * Tipos que NÃO somem quando a atendente só responde ao cliente:
 * decisão ainda pendente e dinheiro ainda pra devolver.
 * Só saem por decisão/confirmação explícita (resolverAviso /
 * decidirPedidoCliente / confirmarEstornoDevolvido).
 */
export const TIPOS_PROTEGIDOS: ReadonlySet<TipoAviso> = new Set<TipoAviso>([
  "mudar-pedido",
  "cancelar-pedido",
  "estorno-pendente",
]);

export function ehProtegido(tipo: TipoAviso): boolean {
  return TIPOS_PROTEGIDOS.has(tipo);
}

export const ROTULO_TIPO: Record<TipoAviso, string> = {
  video: "Vídeo",
  audio: "Áudio",
  foto: "Foto",
  arquivo: "Arquivo",
  "visualizacao-unica": "Visualização única",
  "link-pagamento": "Link de pagamento",
  "link-mapa": "Link de mapa",
  "link-desconhecido": "Link desconhecido",
  localizacao: "Localização",
  "localizacao-entrega": "Localização da entrega",
  contato: "Contato compartilhado",
  "reacao-negativa": "Reação negativa",
  enquete: "Enquete",
  "editada-endereco": "Editou o endereço",
  "editada-pedido": "Editou o pedido",
  "citada-duvida-pedido": "Dúvida sobre o pedido",
  "comprovante-conferencia": "Comprovante pra conferir",
  reclamacao: "Reclamação",
  "pedir-atendente": "Quer atendente",
  "pedir-dono": "Quer o dono",
  "mudar-pedido": "Quer mudar o pedido",
  "cancelar-pedido": "Quer cancelar o pedido",
  "estorno-pendente": "Estorno pendente",
};

export interface Aviso {
  id: string;
  /** Qualquer formato na entrada; guardado normalizado (normalizarTelefone). */
  telefone: string;
  nome?: string;
  tipo: TipoAviso;
  criadoEm: number; // epoch ms
  /** Motivo escrito (ex.: "Cliente quer cancelar: 'cancela meu pedido'"). */
  motivo?: string;
  /** Detalhe curto (nome do arquivo, contato compartilhado, legenda...). */
  detalhe?: string;
  /** Quando o pedido existe, o aviso mora no card, não no agrupado. */
  pedidoId?: string;
  /** Botão de mapa (localização). */
  mapaUrl?: string;
}

export interface EstadoAvisos {
  avisos: Aviso[];
  /**
   * Ids já resolvidos/removidos. Reentrega com um desses ids é ignorada
   * (não ressuscita). Opcional só pra estados antigos salvos sem o campo;
   * toda função deste módulo devolve o campo preenchido.
   */
  idsResolvidos?: string[];
}

/** Congelado: ninguém contamina o estado vazio compartilhado por mutação. */
export const ESTADO_VAZIO: EstadoAvisos = Object.freeze({
  avisos: Object.freeze([]) as unknown as Aviso[],
  idsResolvidos: Object.freeze([]) as unknown as string[],
});

/** O identificador é um "@lid" do WhatsApp (não é telefone)? */
export function ehLid(telefone: string): boolean {
  const bruto = String(telefone ?? "").trim().toLowerCase();
  return bruto.endsWith("@lid") || bruto.startsWith("lid:");
}

/**
 * Formato único de telefone do módulo: só dígitos.
 * "+55 86 99999-0000", "5586999990000@s.whatsapp.net" e "86999990000"
 * viram todos "5586999990000". Celular BR sem o nono dígito (formato
 * antigo de JID, "558699990000" / "8699990000") ganha o "9" e casa com
 * a forma com 9; fixo (assinante começando 2-5) não ganha. Número
 * curto de teste fica como está.
 * "@lid" não é telefone e não tem como virar telefone aqui: vira
 * "lid:<dígitos>" (namespace próprio, nunca colide com telefone).
 * Garantia exigida da integração: resolver lid->telefone na Evolution
 * antes de gravar/limpar; sem isso, aviso do lid e resposta pelo
 * telefone são clientes diferentes neste módulo (registrado, não some
 * em silêncio dentro de um número inventado).
 */
export function normalizarTelefone(telefone: string): string {
  const bruto = String(telefone ?? "").trim();
  if (ehLid(bruto)) return `lid:${bruto.replace(/\D/g, "")}`;
  let digitos = bruto.split("@")[0].replace(/\D/g, "");
  if (digitos.startsWith("00")) digitos = digitos.slice(2); // discagem internacional
  // BR sem DDI: DDD + 8/9 dígitos -> ganha o 55. Com DDI (12/13) fica.
  if (digitos.length === 10 || digitos.length === 11) digitos = `55${digitos}`;
  // Celular BR sem o 9: 55 + DDD + 8 dígitos começando 6-9 -> insere o 9.
  if (
    digitos.length === 12 &&
    digitos.startsWith("55") &&
    /^[6-9]/.test(digitos.slice(4))
  ) {
    digitos = `${digitos.slice(0, 4)}9${digitos.slice(4)}`;
  }
  return digitos;
}

/**
 * Janela de retenção dos ids resolvidos: ficam só os últimos 2000.
 * É a janela anti-ressurreição: precisa ser maior que a reentrega de
 * webhook (horas/poucos dias). 2000 ids resolvidos cobrem isso com
 * folga no volume de uma pizzaria e limitam o estado persistido
 * (antes crescia para sempre). Se o volume passar de 2000 resoluções
 * dentro da janela de reentrega, aumentar aqui — não remover a poda.
 */
export const MAX_IDS_RESOLVIDOS = 2000;

function novoEstado(avisos: Aviso[], idsResolvidos: string[] = []): EstadoAvisos {
  const unicos = [...new Set(idsResolvidos)];
  return { avisos, idsResolvidos: unicos.slice(-MAX_IDS_RESOLVIDOS) };
}

function idsResolvidosDe(estado: EstadoAvisos): string[] {
  return estado.idsResolvidos ?? [];
}

/**
 * Adiciona sem duplicar: mesmo id já presente OU já resolvido (reentrega
 * de webhook depois de responder/decidir) não entra de novo.
 * Telefone é guardado normalizado.
 */
export function adicionarAviso(estado: EstadoAvisos, aviso: Aviso): EstadoAvisos {
  if (estado.avisos.some((a) => a.id === aviso.id)) return estado;
  if (idsResolvidosDe(estado).includes(aviso.id)) return estado;
  return novoEstado(
    [...estado.avisos, { ...aviso, telefone: normalizarTelefone(aviso.telefone) }],
    idsResolvidosDe(estado),
  );
}

/** Adiciona vários (ex.: todas as intenções de uma mensagem) com o mesmo dedupe. */
export function adicionarAvisos(estado: EstadoAvisos, avisos: Aviso[]): EstadoAvisos {
  return avisos.reduce(adicionarAviso, estado);
}

export interface LinhaCliente {
  telefone: string; // normalizado
  nome?: string;
  /** Ícones do que chegou, sem repetir, na ordem do mais recente pro mais antigo. */
  icones: TipoAviso[];
  contagens: Partial<Record<TipoAviso, number>>;
  total: number;
  ultimoEm: number;
  urgente: boolean;
  /** Quando o urgente mais antigo chegou (quem espera há mais tempo). */
  primeiroUrgenteEm?: number;
  /** TODOS os motivos urgentes escritos, do mais antigo pro mais recente. */
  motivosUrgentes: string[];
  /** Detalhes curtos visíveis na linha (arquivo, contato, legenda...). */
  detalhes: string[];
  mapaUrl?: string;
  /**
   * Avisos protegidos SEM pedido desta linha (mudar/cancelar/estorno),
   * espera mais antiga primeiro. São a saída do agrupado: responder no
   * WhatsApp não limpa protegido, então a linha precisa dos botões de
   * decisão/confirmação sobre estes avisos — sem eles o aviso ficava
   * preso para sempre (reauditoria, furo 1).
   */
  protegidos: Aviso[];
}

/**
 * Agrupa os avisos SEM pedido: uma linha por cliente (telefone normalizado,
 * então "+5586..." e "5586...@s.whatsapp.net" são a mesma linha).
 * Urgentes primeiro; entre urgentes, quem espera há mais tempo primeiro;
 * entre quietos, quem chegou por último primeiro.
 */
export function agruparAvisos(estado: EstadoAvisos): LinhaCliente[] {
  const porTelefone = new Map<string, Aviso[]>();
  for (const aviso of estado.avisos) {
    if (aviso.pedidoId) continue; // com pedido, o aviso é do card
    const telefone = normalizarTelefone(aviso.telefone);
    const lista = porTelefone.get(telefone) ?? [];
    lista.push(aviso);
    porTelefone.set(telefone, lista);
  }

  const linhas: LinhaCliente[] = [];
  for (const [telefone, lista] of porTelefone) {
    const recentes = [...lista].sort((a, b) => b.criadoEm - a.criadoEm);
    const urgentesAntigos = lista
      .filter((a) => ehUrgente(a.tipo))
      .sort((a, b) => a.criadoEm - b.criadoEm);
    const icones: TipoAviso[] = [];
    const contagens: Partial<Record<TipoAviso, number>> = {};
    for (const aviso of recentes) {
      if (!icones.includes(aviso.tipo)) icones.push(aviso.tipo);
      contagens[aviso.tipo] = (contagens[aviso.tipo] ?? 0) + 1;
    }
    linhas.push({
      telefone,
      nome: recentes.find((a) => a.nome)?.nome,
      icones,
      contagens,
      total: lista.length,
      ultimoEm: recentes[0].criadoEm,
      urgente: urgentesAntigos.length > 0,
      primeiroUrgenteEm: urgentesAntigos[0]?.criadoEm,
      motivosUrgentes: urgentesAntigos.map((a) => a.motivo ?? ROTULO_TIPO[a.tipo]),
      detalhes: [...new Set(recentes.map((a) => a.detalhe).filter(Boolean) as string[])],
      mapaUrl: recentes.find((a) => a.mapaUrl)?.mapaUrl,
      protegidos: lista
        .filter((a) => ehProtegido(a.tipo))
        .sort((a, b) => a.criadoEm - b.criadoEm),
    });
  }

  return linhas.sort((a, b) => {
    if (a.urgente !== b.urgente) return a.urgente ? -1 : 1;
    if (a.urgente && b.urgente) {
      // Espera mais antiga primeiro: urgente velho não fica atrás de novo.
      return (a.primeiroUrgenteEm ?? a.ultimoEm) - (b.primeiroUrgenteEm ?? b.ultimoEm);
    }
    return b.ultimoEm - a.ultimoEm;
  });
}

/**
 * N do botão "Avisos N": clientes esperando em QUALQUER lugar — agrupado
 * OU card do pedido. Urgente que já está no card conta e acende o botão;
 * sem isso, cancelar/estorno urgente ficava invisível (auditoria).
 */
export function totalBotaoAvisos(estado: EstadoAvisos): number {
  return new Set(estado.avisos.map((a) => normalizarTelefone(a.telefone))).size;
}

/** Tem urgente em qualquer lugar (agrupado ou card)? Acende o botão. */
export function temUrgente(estado: EstadoAvisos): boolean {
  return estado.avisos.some((a) => ehUrgente(a.tipo));
}

export function temUrgenteAgrupado(estado: EstadoAvisos): boolean {
  return estado.avisos.some((a) => !a.pedidoId && ehUrgente(a.tipo));
}

/**
 * Avisos que moram no card de um pedido: urgentes primeiro (espera mais
 * antiga primeiro), depois os quietos recentes.
 */
export function avisosDoCard(estado: EstadoAvisos, pedidoId: string): Aviso[] {
  return estado.avisos
    .filter((a) => a.pedidoId === pedidoId)
    .sort((a, b) => {
      const ua = ehUrgente(a.tipo);
      const ub = ehUrgente(b.tipo);
      if (ua !== ub) return ua ? -1 : 1;
      return ua ? a.criadoEm - b.criadoEm : b.criadoEm - a.criadoEm;
    });
}

/**
 * Pedido nasceu: todos os avisos daquele cliente sem pedido vão pro card.
 * Telefone comparado normalizado. Sem pedido, continuam no agrupado.
 */
export function pedidoNasceu(
  estado: EstadoAvisos,
  telefone: string,
  pedidoId: string,
): EstadoAvisos {
  const tel = normalizarTelefone(telefone);
  return novoEstado(
    estado.avisos.map((a) =>
      normalizarTelefone(a.telefone) === tel && !a.pedidoId ? { ...a, pedidoId } : a,
    ),
    idsResolvidosDe(estado),
  );
}

/**
 * Atendente respondeu àquele cliente: os avisos comuns dele somem do
 * botão/painel e do card (ela já está falando com ele), MAS decisão
 * pendente (mudar/cancelar) e estorno pendente FICAM até ela decidir /
 * confirmar a devolução — responder "já vou devolver" não apaga o estorno.
 * Ids removidos são lembrados: reentrega não ressuscita.
 */
export function limparAvisosDoCliente(
  estado: EstadoAvisos,
  telefone: string,
): { estado: EstadoAvisos; removidos: number; mantidos: number } {
  const tel = normalizarTelefone(telefone);
  const restantes: Aviso[] = [];
  const removidosIds: string[] = [];
  let mantidos = 0;
  for (const aviso of estado.avisos) {
    if (normalizarTelefone(aviso.telefone) !== tel) {
      restantes.push(aviso);
    } else if (ehProtegido(aviso.tipo)) {
      restantes.push(aviso);
      mantidos += 1;
    } else {
      removidosIds.push(aviso.id);
    }
  }
  return {
    estado: novoEstado(restantes, [...idsResolvidosDe(estado), ...removidosIds]),
    removidos: removidosIds.length,
    mantidos,
  };
}

function removerAviso(estado: EstadoAvisos, avisoId: string): EstadoAvisos {
  return novoEstado(
    estado.avisos.filter((a) => a.id !== avisoId),
    [...idsResolvidosDe(estado), avisoId],
  );
}

/**
 * Remove um aviso específico (atendente decidiu/resolveu aquele item).
 * O id fica lembrado: reentrega do mesmo aviso não ressuscita.
 * ESTORNO NÃO SAI POR AQUI: aviso "estorno-pendente" é recusado (estado
 * volta igual) — dinheiro pra devolver só sai por
 * confirmarEstornoDevolvido. Um "resolver" genérico da integração não
 * reabre o furo do estorno sumindo sem devolver (reauditoria, furo 6).
 * Mudar/cancelar podem sair por aqui depois da decisão da atendente
 * (é a saída do protegido sem pedido; ver aplicarDecisao).
 */
export function resolverAviso(estado: EstadoAvisos, avisoId: string): EstadoAvisos {
  const aviso = estado.avisos.find((a) => a.id === avisoId);
  if (!aviso || aviso.tipo === "estorno-pendente") return estado;
  return removerAviso(estado, avisoId);
}

/**
 * Remove SÓ um estorno, e só chamado por confirmarEstornoDevolvido
 * depois que a atendente confirmou a devolução do Pix. Não ligar em
 * botão genérico de resolver.
 */
export function removerEstornoConfirmado(
  estado: EstadoAvisos,
  avisoId: string,
): EstadoAvisos {
  const aviso = estado.avisos.find((a) => a.id === avisoId);
  if (!aviso || aviso.tipo !== "estorno-pendente") return estado;
  return removerAviso(estado, avisoId);
}

/**
 * Aviso não expira sozinho — nem em 10 minutos, nem em 24 horas.
 * Existe para deixar a regra explícita e testável (correção do TTL atual).
 */
export function avisoExpirado(_aviso: Aviso, _agora: number): false {
  return false;
}

/** Não remove nada; devolve cópia (nunca a mesma referência do estado). */
export function removerExpirados(estado: EstadoAvisos, _agora: number): EstadoAvisos {
  return novoEstado([...estado.avisos], idsResolvidosDe(estado));
}
