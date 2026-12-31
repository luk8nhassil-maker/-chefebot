// Entradas do cliente que geram aviso pra atendente (aprovado 2026-12-30).
// Cada entrada vira: aviso(s) + o que o robô faz/não faz.
// Regras que valem pra todas: não mandar link por causa disso, não baixar
// vídeo/arquivo, não abrir link desconhecido nem visualização única,
// sem IA paga. Atendente já assumiu -> robô quieto (só registra o aviso).
// INTENÇÃO URGENTE roda também em editada, citada e legenda de foto/vídeo:
// "cancela meu pedido" nesses formatos vira aviso urgente de cancelar
// (não fica quieto atrás do formato) — correção da auditoria 2026-12-31.
// A integração deve gravar TODOS os avisos de `avisos` (ids distintos por
// tipo), não só `aviso`, pra segunda intenção não se perder.

import {
  ehUrgente,
  normalizarTelefone,
  type Aviso,
  type TipoAviso,
} from "./avisos";
import {
  RESPOSTA_ROBO_INTENCAO,
  detectarIntencoesUrgentes,
  normalizarTexto,
} from "./intencaoUrgente";

export type EntradaCliente =
  | { kind: "video"; legenda?: string }
  | { kind: "audio" }
  | { kind: "foto"; legenda?: string; comprovanteConferencia?: boolean }
  | { kind: "arquivo"; nomeArquivo?: string; pdfPix?: boolean }
  | { kind: "visualizacao-unica" }
  | { kind: "localizacao"; latitude: number; longitude: number; paraEntrega?: boolean }
  | { kind: "contato"; nomeContato?: string; telefoneContato?: string }
  | { kind: "reacao"; emoji: string }
  | { kind: "enquete" }
  | { kind: "editada"; textoNovo: string }
  | { kind: "citada"; texto: string; textoCitado?: string }
  | { kind: "link"; url: string };

export interface ContextoEntrada {
  /** Qualquer formato; guardado normalizado no aviso. */
  telefone: string;
  nome?: string;
  pedidoId?: string;
  /** Atendente já está falando com o cliente: robô não responde nada. */
  atendenteAssumiu?: boolean;
  agora: number;
  /** Id da mensagem do WhatsApp (base dos ids dos avisos; evita duplicar). */
  id: string;
}

export interface ResultadoEntrada {
  /** Aviso principal (urgente ganha do quieto), ou null se nada gera aviso. */
  aviso: Aviso | null;
  /** TODOS os avisos pra gravar (formato + intenções), ids distintos. */
  avisos: Aviso[];
  urgente: boolean;
  /** Texto que o robô responde, ou null pra ficar quieto. Nunca leva link. */
  responder: string | null;
  enviarLink: false;
  /** Vídeo/arquivo/visualização única: nunca baixar nem guardar. */
  baixar: false;
  /** Link desconhecido/visualização única: nunca abrir. */
  abrir: false;
  destinoAviso: "card" | "agrupado" | null;
}

const RECEBIDO = "Recebi aqui 😊 Obrigado!";

const EMOJIS_NEGATIVOS = new Set([
  "👎", "😡", "😠", "🤬", "😤", "🙁", "☹️", "☹", "😞", "😟", "😢", "😭", "💔", "😖", "😣",
  "🙄", "😒", "🤮", "🫤",
]);

/** Host é exatamente o domínio ou subdomínio dele (não "evil<dominio>"). */
function hostEh(host: string, dominio: string): boolean {
  return host === dominio || host.endsWith(`.${dominio}`);
}

const DOMINIOS_PAGAMENTO = [
  "mercadopago.com.br",
  "mercadopago.com",
  "pagseguro.uol.com.br",
  "pagseguro.com.br",
  "infinitepay.io",
  "infinitepay.com.br",
  "picpay.com",
  "nubank.com.br",
  "nu.com.br",
];

function classificarLink(url: string): TipoAviso | null {
  let host = "";
  let caminho = "";
  try {
    const u = new URL(url);
    host = u.hostname.toLowerCase();
    caminho = u.pathname.toLowerCase();
  } catch {
    return "link-desconhecido";
  }
  // Link oficial do cardápio: fluxo normal, não é aviso.
  // "evilchefedapizza.com.br" NÃO é oficial.
  if (hostEh(host, "chefedapizza.com.br")) return null;
  if (
    DOMINIOS_PAGAMENTO.some((d) => hostEh(host, d)) ||
    caminho.includes("pix") ||
    caminho.includes("pagamento") ||
    caminho.includes("checkout")
  ) {
    return "link-pagamento"; // avisa, nunca confirma pagamento por link
  }
  if (
    hostEh(host, "maps.google.com") ||
    hostEh(host, "maps.google.com.br") ||
    ((hostEh(host, "google.com") || hostEh(host, "google.com.br")) &&
      caminho.includes("maps")) ||
    host === "maps.app.goo.gl" ||
    (host === "goo.gl" && caminho.includes("maps")) ||
    hostEh(host, "waze.com") ||
    hostEh(host, "openstreetmap.org")
  ) {
    return "link-mapa"; // guarda e avisa, com botão de mapa
  }
  return "link-desconhecido"; // não abrir; atendente olha
}

function editadaGeraAviso(textoNovo: string): TipoAviso | null {
  const norm = normalizarTexto(textoNovo);
  if (
    /\b(rua|avenida|av|bairro|quadra|lote|casa|numero|endereco|cep|apartamento|bloco)\b/.test(norm)
  ) {
    return "editada-endereco";
  }
  if (/\b(pedido|sabor|piza|borda|tamanho|refrigerante|bebida|item)\b/.test(norm)) {
    return "editada-pedido";
  }
  return null; // edição comum: sem aviso (desistência editada é da área dela)
}

function citadaEhDuvidaPedido(texto: string, textoCitado?: string): boolean {
  const norm = normalizarTexto(texto);
  if (/\b(obrigado|obrigada|valeu|agradeco)\b/.test(norm) && !texto.includes("?")) {
    return false; // citado de agradecimento: sem resposta, sem aviso
  }
  const duvida =
    texto.includes("?") ||
    /\b(cade|como|onde|quando|quanto|qual|porque|por que)\b/.test(norm);
  if (!duvida) return false;
  const citado = normalizarTexto(textoCitado ?? "");
  const contextoPedido =
    /\b(pedido|piza|sabor|entrega|pix|pagamento|total|valor|endereco)\b/.test(citado) ||
    /\b(pedido|entrega|pix)\b/.test(norm);
  return contextoPedido;
}

export function classificarEntrada(
  entrada: EntradaCliente,
  ctx: ContextoEntrada,
): ResultadoEntrada {
  let tipo: TipoAviso | null = null;
  let motivo: string | undefined;
  let detalhe: string | undefined;
  let mapaUrl: string | undefined;
  let responder: string | null = null;
  /** Texto onde procurar intenção urgente (editada/citada/legenda). */
  let textoIntencao: string | undefined;

  switch (entrada.kind) {
    case "video":
      // Não baixar nem guardar: só aviso; a atendente vê no WhatsApp.
      tipo = "video";
      motivo = "Vídeo recebido — ver no WhatsApp (robô não baixa)";
      detalhe = entrada.legenda?.trim() || undefined;
      textoIntencao = entrada.legenda;
      break;
    case "audio":
      tipo = "audio";
      motivo = "Áudio recebido";
      break;
    case "foto":
      textoIntencao = entrada.legenda;
      if (entrada.comprovanteConferencia) {
        tipo = "comprovante-conferencia";
        motivo = "Comprovante esperando conferência";
        detalhe = entrada.legenda?.trim() || undefined;
      } else {
        // Foto comum: lê a legenda, aviso agrupado, sem IA paga.
        tipo = "foto";
        detalhe = entrada.legenda?.trim() || undefined;
        responder = RECEBIDO;
      }
      break;
    case "arquivo":
      if (entrada.pdfPix) {
        tipo = "comprovante-conferencia";
        motivo = "Comprovante (PDF) esperando conferência";
        detalhe = entrada.nomeArquivo;
      } else {
        // Arquivo qualquer: não abrir/baixar, só o nome no aviso.
        tipo = "arquivo";
        detalhe = entrada.nomeArquivo;
        responder = RECEBIDO;
      }
      break;
    case "visualizacao-unica":
      // Robô não abre nem guarda; só avisa.
      tipo = "visualizacao-unica";
      motivo = "Foto/vídeo de visualização única — robô não abre";
      responder = RECEBIDO;
      break;
    case "localizacao": {
      tipo = entrada.paraEntrega ? "localizacao-entrega" : "localizacao";
      const valida =
        Number.isFinite(entrada.latitude) &&
        Number.isFinite(entrada.longitude) &&
        entrada.latitude >= -90 &&
        entrada.latitude <= 90 &&
        entrada.longitude >= -180 &&
        entrada.longitude <= 180;
      if (valida) {
        motivo = entrada.paraEntrega
          ? "Localização recebida para a entrega"
          : "Localização recebida";
        mapaUrl = `https://www.google.com/maps?q=${entrada.latitude},${entrada.longitude}`;
      } else {
        // Coordenada lixo não vira botão de mapa; atendente vê o aviso.
        motivo = "Localização recebida sem coordenada válida (sem botão de mapa)";
        detalhe = `${entrada.latitude},${entrada.longitude}`;
      }
      responder = "Recebi sua localização 📍 Obrigado!";
      break;
    }
    case "contato":
      tipo = "contato";
      detalhe = [entrada.nomeContato, entrada.telefoneContato]
        .filter(Boolean)
        .join(" · ") || undefined;
      motivo = "Contato compartilhado";
      break;
    case "reacao":
      // Positiva: sem resposta, sem link, sem aviso. Negativa: avisa.
      if (EMOJIS_NEGATIVOS.has(entrada.emoji.trim())) {
        tipo = "reacao-negativa";
        detalhe = entrada.emoji;
        motivo = "Cliente reagiu mal a uma mensagem";
      }
      break;
    case "enquete":
      // Não votar, não responder link: só aviso agrupado.
      tipo = "enquete";
      motivo = "Cliente mandou uma enquete";
      break;
    case "editada":
      textoIntencao = entrada.textoNovo;
      tipo = editadaGeraAviso(entrada.textoNovo);
      if (tipo) {
        motivo =
          tipo === "editada-endereco"
            ? `Cliente editou o endereço: "${entrada.textoNovo.trim()}"`
            : `Cliente editou algo do pedido: "${entrada.textoNovo.trim()}"`;
      }
      break;
    case "citada":
      // Intenção vale no texto que o cliente escreveu agora (não no citado,
      // que pode ser mensagem antiga/do robô).
      textoIntencao = entrada.texto;
      if (citadaEhDuvidaPedido(entrada.texto, entrada.textoCitado)) {
        tipo = "citada-duvida-pedido";
        motivo = `Dúvida sobre o pedido: "${entrada.texto.trim()}"`;
      }
      break;
    case "link":
      tipo = classificarLink(entrada.url);
      if (tipo === "link-pagamento") {
        motivo = "Cliente mandou link de pagamento (não confirma pagamento)";
        detalhe = entrada.url;
      } else if (tipo === "link-mapa") {
        motivo = "Cliente mandou link de mapa";
        mapaUrl = entrada.url;
        // URL também escrita no detalhe: se o botão Mapa não liberar o
        // domínio, a atendente não perde o link (reauditoria, furo 2).
        detalhe = entrada.url;
      } else if (tipo === "link-desconhecido") {
        motivo = "Cliente mandou link desconhecido (robô não abre)";
        detalhe = entrada.url;
      }
      break;
  }

  const base = {
    telefone: normalizarTelefone(ctx.telefone),
    nome: ctx.nome,
    criadoEm: ctx.agora,
    pedidoId: ctx.pedidoId,
  };

  const avisos: Aviso[] = [];
  if (tipo) {
    avisos.push({ ...base, id: ctx.id, tipo, motivo, detalhe, mapaUrl });
  }

  // Intenção urgente em editada/citada/legenda: vira aviso urgente próprio,
  // para o robô com a resposta de intenção (sem link, sem promessa).
  const intencoes = textoIntencao ? detectarIntencoesUrgentes(textoIntencao) : [];
  for (const intencao of intencoes) {
    if (avisos.some((a) => a.tipo === intencao.tipo)) continue;
    avisos.push({
      ...base,
      id: `${ctx.id}:${intencao.tipo}`,
      tipo: intencao.tipo,
      motivo: intencao.motivo,
    });
  }
  if (intencoes.length > 0) responder = RESPOSTA_ROBO_INTENCAO;

  // Atendente assumiu: robô quieto, mas o aviso continua registrado.
  if (ctx.atendenteAssumiu) responder = null;

  // Principal: urgente primeiro (intenção ganha do formato quieto).
  const ordenados = [...avisos].sort(
    (a, b) => Number(ehUrgente(b.tipo)) - Number(ehUrgente(a.tipo)),
  );
  const aviso = ordenados[0] ?? null;

  return {
    aviso,
    avisos,
    urgente: avisos.some((a) => ehUrgente(a.tipo)),
    responder,
    enviarLink: false,
    baixar: false,
    abrir: false,
    destinoAviso: aviso ? (ctx.pedidoId ? "card" : "agrupado") : null,
  };
}
