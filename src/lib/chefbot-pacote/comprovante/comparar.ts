import { dataValida, horaValida, normalizarCodigo } from "./leituraLocal";
import { CamposComprovante, PedidoPixEsperado, semAcentosMinusculo } from "./tipos";

// Comparação campo a campo com o pedido. Resultado ajuda o atendente;
// nunca aprova sozinho (nem PDF, nem foto).

export type ResultadoCampo = "bate" | "nao_bate" | "nao_lido";

export interface Comparacao {
  valor: ResultadoCampo;
  chave: ResultadoCampo;
  recebedor: ResultadoCampo;
  dataHora: ResultadoCampo;
  identificador: ResultadoCampo; // E2E ou código presente e bem-formado
  /** Sinais de problema p/ painel/atendente. */
  alertas: Array<"duplicado" | "suspeita_falso" | "agendado" | "nao_concluido" | "anterior_ao_pedido">;
  /** Tudo que foi lido bate com o pedido (ainda assim: atendente/MP confirma). */
  tudoBate: boolean;
  resumo: string;
}

function normalizarChave(chave: string): string {
  const t = chave.trim().toLowerCase();
  if (t.includes("@")) return t;
  // Chave aleatória (UUID) ou qualquer chave com letras: compara INTEIRA.
  // Descartar as letras fazia UUID diferente com mesmos dígitos "bater"
  // (auditoria sonda I).
  if (/[a-z]/.test(t)) return t.replace(/[^a-z0-9]/g, "");
  const digitos = t.replace(/\D/g, "");
  // Telefone com +55: compara sem o código do país.
  if (digitos.length === 13 && digitos.startsWith("55")) return digitos.slice(2);
  return digitos;
}

function recebedorBate(lido: string, esperado: string): boolean {
  const parar = new Set(["de", "da", "do", "das", "dos", "e", "ltda", "me", "eireli"]);
  const tokens = (s: string) =>
    semAcentosMinusculo(s)
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length >= 3 && !parar.has(w));
  const a = [...new Set(tokens(lido))];
  const b = new Set(tokens(esperado));
  if (a.length === 0 || b.size === 0) return false;
  const comuns = a.filter((w) => b.has(w)).length;
  // Recebedor fraco NÃO bate (sonda I): só "Pizza" p/ "Chefe da Pizza"
  // é genérico demais. Exige pelo menos 2 palavras em comum (ou a única
  // palavra esperada, se o nome esperado tiver uma só), cobrindo metade
  // do nome esperado e metade do lido.
  if (b.size === 1) return comuns === 1 && a.length <= 2;
  return comuns >= 2 && comuns / b.size >= 0.5 && comuns / a.length >= 0.5;
}

export function compararComPedido(
  campos: CamposComprovante,
  pedido: PedidoPixEsperado,
  opcoes: { codigoJaUsadoEmOutroPedido?: boolean; agoraIso: string },
): Comparacao {
  const alertas: Comparacao["alertas"] = [];

  const valor: ResultadoCampo =
    campos.valor === null
      ? "nao_lido"
      : Math.abs(campos.valor - pedido.valorEsperado) <= 0.01
        ? "bate"
        : "nao_bate";

  const chave: ResultadoCampo =
    campos.chavePix === null
      ? "nao_lido"
      : normalizarChave(campos.chavePix) === normalizarChave(pedido.chavePixEsperada)
        ? "bate"
        : "nao_bate";

  const recebedor: ResultadoCampo =
    campos.recebedor === null
      ? "nao_lido"
      : recebedorBate(campos.recebedor, pedido.recebedorEsperado)
        ? "bate"
        : "nao_bate";

  let dataHora: ResultadoCampo = "nao_lido";
  if (campos.dataPagamento) {
    // Data/hora inválida (31/02, 25:99 — sonda G) nunca é "bate", venha
    // do parse grátis ou da IA paga: é não-bate e cai no atendente.
    const mData = campos.dataPagamento.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const dataOk =
      !!mData && dataValida(Number(mData[1]), Number(mData[2]), Number(mData[3]));
    const horaOk = campos.horaPagamento === null || horaValida(campos.horaPagamento);
    if (!dataOk || !horaOk) {
      dataHora = "nao_bate";
      alertas.push("suspeita_falso");
    } else if (campos.horaPagamento === null) {
      // Hora ausente NUNCA vira meio-dia inventado (reauditoria A):
      // comprovante do mesmo dia sem hora pode ser anterior ao pedido.
      // Sem hora lida = nao_lido, tudoBate falso, cai no atendente.
      dataHora = "nao_lido";
    } else {
      const pagamento = new Date(
        `${campos.dataPagamento}T${campos.horaPagamento}:00-03:00`,
      ).getTime();
      const criado = new Date(pedido.criadoEmIso).getTime();
      const agora = new Date(opcoes.agoraIso).getTime();
      const toleranciaMs = 8 * 60 * 1000; // relógio do banco pode adiantar um pouco
      if (!Number.isFinite(pagamento) || !Number.isFinite(criado) || !Number.isFinite(agora)) {
        dataHora = "nao_lido";
      } else if (pagamento < criado - toleranciaMs) {
        dataHora = "nao_bate";
        alertas.push("anterior_ao_pedido");
      } else if (pagamento > agora + 5 * 60 * 1000) {
        dataHora = "nao_bate"; // hora no futuro: agendado ou falso
      } else {
        dataHora = "bate";
      }
    }
  }

  // Identificador só conta bem-formado (normalizado, >=10, com dígitos).
  const idOk = [campos.e2eId, campos.codigoAutenticacao].some((c) => {
    if (!c) return false;
    const n = normalizarCodigo(c);
    return n.length >= 10 && (n.match(/\d/g) ?? []).length >= 4;
  });
  const identificador: ResultadoCampo = idOk ? "bate" : "nao_lido";

  if (opcoes.codigoJaUsadoEmOutroPedido) alertas.push("duplicado");
  if (campos.status === "agendado") alertas.push("agendado");
  if (campos.status === "pendente" || campos.status === "cancelado")
    alertas.push("nao_concluido");
  if (
    (valor === "nao_bate" || chave === "nao_bate" || recebedor === "nao_bate") &&
    !alertas.includes("suspeita_falso")
  )
    alertas.push("suspeita_falso");

  const tudoBate =
    valor === "bate" &&
    (chave === "bate" || recebedor === "bate") &&
    chave !== "nao_bate" &&
    recebedor !== "nao_bate" &&
    dataHora === "bate" &&
    identificador === "bate" &&
    campos.status === "concluido" &&
    alertas.length === 0;

  const partes = [
    `valor ${valor}`,
    `chave ${chave}`,
    `recebedor ${recebedor}`,
    `data/hora ${dataHora}`,
    `código ${identificador}`,
    `status ${campos.status}`,
  ];
  return { valor, chave, recebedor, dataHora, identificador, alertas, tudoBate, resumo: partes.join(" · ") };
}
