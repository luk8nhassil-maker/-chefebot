import "server-only";
import { request } from "node:https";
import { podeTransmitirNfce } from "./ambiente.server";
import type { SegredosNfce } from "./config.server";
import type { AmbienteSefaz, CenarioNfce } from "./modelo";
import { ambienteXml, leitorXmlFiscal, namespaceNfe, tag, type DocumentoNfce } from "./xml.server";

export type RespostaNfce =
  | { tipo: "autorizada"; protocolo: string; recebidoEm: string; xmlProcessado: string }
  | { tipo: "simulada" }
  | { tipo: "rejeitada"; mensagem: string }
  | { tipo: "ausente" }
  | { tipo: "indeterminada"; mensagem: string };

const endpoint = {
  homologacao: "https://nfce-homologacao.svrs.rs.gov.br",
  producao: "https://nfce.svrs.rs.gov.br",
};
const ws = {
  enviar: { caminho: "/ws/NfeAutorizacao/NFeAutorizacao4.asmx", nome: "NFeAutorizacao4", operacao: "nfeAutorizacaoLote" },
  consultar: { caminho: "/ws/NfeConsulta/NfeConsulta4.asmx", nome: "NFeConsultaProtocolo4", operacao: "nfeConsultaNF" },
};
type AcaoSefaz = keyof typeof ws;

export function interpretarSefaz(raw: string, d: DocumentoNfce, ambiente: AmbienteSefaz, acao: AcaoSefaz): RespostaNfce {
  if (/<!DOCTYPE|<!ENTITY/i.test(raw)) throw new Error("Resposta fiscal incompatível.");
  const body = leitorXmlFiscal.parse(raw)?.Envelope?.Body;
  const container = body?.nfeResultMsg ?? body?.nfeAutorizacaoLoteResponse?.nfeResultMsg ??
    body?.nfeConsultaNFResponse?.nfeResultMsg;
  const resultado = acao === "enviar" ? container?.retEnviNFe : container?.retConsSitNFe;
  if (!resultado || resultado.tpAmb !== ambienteXml(ambiente)) throw new Error("Resposta fora do ambiente fiscal esperado.");
  const info = resultado.protNFe?.infProt;
  if (info?.cStat === "100" || info?.cStat === "150") {
    if (info.tpAmb !== ambienteXml(ambiente) || info.chNFe !== d.chave ||
        info.digVal !== d.digest || !/^\d{15,17}$/.test(info.nProt) || !Number.isFinite(Date.parse(info.dhRecbto)))
      throw new Error("Protocolo não corresponde ao XML enviado.");
    // Mantém o protocolo original com atributos/eventual assinatura, sem serializar o XML assinado novamente.
    const protocoloXml = /<protNFe(?=[\s>])[\s\S]*?<\/protNFe>/.exec(raw)?.[0];
    if (!protocoloXml || /<protNFe(?=[\s>])[\s\S]*?<\/protNFe>[\s\S]*?<protNFe(?=[\s>])/.test(raw))
      throw new Error("Protocolo ausente ou ambíguo.");
    return { tipo: "autorizada", protocolo: info.nProt, recebidoEm: info.dhRecbto,
      xmlProcessado: '<nfeProc xmlns="' + namespaceNfe + '" versao="4.00">' + d.xml + protocoloXml + "</nfeProc>" };
  }
  const codigo = String(info?.cStat ?? resultado.cStat ?? "");
  if (acao === "consultar" && codigo === "217" && resultado.chNFe === d.chave) return { tipo: "ausente" };
  if (acao === "consultar" || ["100", "150", "103", "104", "105", "106", "108", "109", "204", "539", "656", "999"].includes(codigo) ||
      !/^\d{3}$/.test(codigo)) return { tipo: "indeterminada",
    mensagem: "A SEFAZ ainda não confirmou a situação da nota" + (/^\d{3}$/.test(codigo) ? " (" + codigo + ")." : ".") };
  const motivo = typeof (info?.xMotivo ?? resultado.xMotivo) === "string" ? String(info?.xMotivo ?? resultado.xMotivo) : "";
  const mensagemOficial = motivo.replace(/[\x00-\x1F\x7F]/g, "").trim().slice(0, 500);
  const orientacao = mensagensRejeicao[codigo];
  return { tipo: "rejeitada", mensagem: "SEFAZ (" + codigo + "): " +
    (mensagemOficial || "Rejeição sem descrição.") + (orientacao ? " " + orientacao : "") };
}

const mensagensRejeicao: Record<string, string> = {
  "203": "o emitente não está habilitado para NFC-e. Confira o credenciamento.",
  "215": "o XML não segue o leiaute fiscal aceito.",
  "225": "o XML não segue o leiaute fiscal aceito.",
  "386": "confira o CFOP indicado pelo contador para este tipo de venda.",
  "464": "confira o CSC do ambiente e o QR Code da nota.",
};

export async function conversarSefaz(acao: AcaoSefaz, ambiente: AmbienteSefaz, documento: DocumentoNfce,
  segredos: SegredosNfce, numero: number): Promise<RespostaNfce> {
  if (!podeTransmitirNfce(ambiente))
    return { tipo: "indeterminada", mensagem: "Transmissão bloqueada pelo servidor neste ambiente." };
  const w = ws[acao];
  const dados = acao === "enviar"
    ? '<enviNFe xmlns="' + namespaceNfe + '" versao="4.00">' + tag("idLote", numero) + tag("indSinc", 1) + documento.xml + "</enviNFe>"
    : '<consSitNFe xmlns="' + namespaceNfe + '" versao="4.00">' + tag("tpAmb", ambienteXml(ambiente)) +
      tag("xServ", "CONSULTAR") + tag("chNFe", documento.chave) + "</consSitNFe>";
  const ns = namespaceNfe + "/wsdl/" + w.nome;
  const envelope = '<?xml version="1.0" encoding="UTF-8"?><soap12:Envelope xmlns:soap12="http://www.w3.org/2003/05/soap-envelope"><soap12:Body>' +
    '<nfeDadosMsg xmlns="' + ns + '">' + dados + "</nfeDadosMsg></soap12:Body></soap12:Envelope>";
  try {
    const xml = await new Promise<string>((resolve, reject) => {
      const req = request(endpoint[ambiente] + w.caminho, {
        method: "POST", pfx: Buffer.from(segredos.pfx!, "base64"), passphrase: segredos.senha,
        minVersion: "TLSv1.2", signal: AbortSignal.timeout(10000),
        headers: { "Content-Type": 'application/soap+xml; charset=utf-8; action="' + ns + "/" + w.operacao + '"',
          "Content-Length": Buffer.byteLength(envelope) },
      }, res => {
        if (res.statusCode !== 200) { res.resume(); reject(new Error("Resposta HTTP fiscal inválida.")); return; }
        let bytes = 0;
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => {
          bytes += chunk.length;
          if (bytes > 600_000) req.destroy(new Error("Resposta fiscal acima do limite."));
          else chunks.push(chunk);
        });
        res.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
        res.on("error", reject);
      });
      req.on("error", reject);
      req.end(envelope);
    });
    return interpretarSefaz(xml, documento, ambiente, acao);
  } catch {
    return { tipo: "indeterminada", mensagem: "Sem resposta confirmada da SEFAZ. Consulte a mesma chave antes de reenviar." };
  }
}

export function simularSefaz(acao: AcaoSefaz, cenario: CenarioNfce, reenvio = false): RespostaNfce {
  if (cenario === "rejeitar") return { tipo: "rejeitada", mensagem: "Rejeição simulada (225): o XML não segue o leiaute esperado." };
  if (cenario === "reenvio" && acao === "consultar") return { tipo: "ausente" };
  if (acao === "enviar" && !reenvio && (cenario === "sem_resposta" || cenario === "reenvio"))
    return { tipo: "indeterminada", mensagem: "Envio simulado sem resposta. Consulte a situação da mesma chave." };
  return { tipo: "simulada" };
}
