import "server-only";
import { createHash, randomInt } from "node:crypto";
import { XMLParser, XMLValidator } from "fast-xml-parser";
import { SignedXml } from "xml-crypto";
import type { CadastroFiscalGuardado } from "../cadastroFiscal";
import type { CertificadoNfce } from "./config.server";
import { ErroNfce } from "./config.server";
import type { AmbienteNfce, ConfiguracaoNfce, EnderecoNfce } from "./modelo";
import type { prepararPedido } from "./pedido.server";

export const namespaceNfe = "http://www.portalfiscal.inf.br/nfe";
const semValorFiscal = "NF-E EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL";
const produtoHomologacao = "NOTA FISCAL EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL";
export const ambienteXml = (a: AmbienteNfce) => a === "producao" ? "1" : "2";
export const dinheiroXml = (cents: number) => (cents / 100).toFixed(2);

export function escapeXml(v: string | number): string {
  return String(v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]!);
}

export function tag(n: string, v: string | number): string {
  return "<" + n + ">" + escapeXml(v) + "</" + n + ">";
}

function campos(v: Record<string, string | number>): string {
  return Object.entries(v).map(([k, valor]) => tag(k, valor)).join("");
}

function endereco(e: EnderecoNfce): string {
  return campos({ xLgr: e.logradouro, nro: e.numero, xBairro: e.bairro,
    cMun: e.codigoMunicipio, xMun: e.municipio, UF: "MA", CEP: e.cep, cPais: 1058, xPais: "BRASIL" });
}

export type DocumentoNfce = {
  chave: string; xml: string; digest: string; qr: string; consulta: string; emitidaEm: string;
};

export function montarXmlNfce(p: {
  pedido: ReturnType<typeof prepararPedido>; emitente: CadastroFiscalGuardado;
  config: ConfiguracaoNfce; ambiente: AmbienteNfce; numero: number; serie: string;
  certificado: CertificadoNfce; csc?: string; agora: Date;
}): DocumentoNfce {
  const { pedido, emitente, config, ambiente, numero, serie, certificado } = p;
  // Maranhão usa UTC-03:00. A competência da chave acompanha dhEmi local.
  const emitidaEm = new Date(p.agora.getTime() - 3 * 3600000).toISOString().slice(0, 19) + "-03:00";
  const anoMes = emitidaEm.slice(2, 4) + emitidaEm.slice(5, 7);
  let cNF = String(randomInt(10000000, 100000000));
  if (Number(cNF) === numero) cNF = cNF === "99999999" ? "10000000" : String(Number(cNF) + 1);
  const base = "21" + anoMes + emitente.cnpj + "65" + serie.padStart(3, "0") + String(numero).padStart(9, "0") + "1" + cNF;
  const soma = [...base].reverse().reduce((acc, digito, i) => acc + Number(digito) * (2 + i % 8), 0);
  const dv = (11 - soma % 11) % 11;
  const chave = base + (dv === 10 ? 0 : dv);
  const tpAmb = ambienteXml(ambiente);
  const s = pedido.snapshot;
  const fretes = ratear(s.taxaEntregaCents, pedido.itens.map(i => i.totalCents));
  const descontos = ratear(s.descontoFidelidadeCents, pedido.itens.map(i => i.totalCents));
  const itens = pedido.itens.map((i, idx) => {
    const r = i.regra;
    const descricao = idx === 0 && tpAmb === "2"
      ? produtoHomologacao : [i.nome, i.detalhe].filter(Boolean).join(" — ").slice(0, 120);
    const prod = campos({ cProd: i.codigo, cEAN: r.gtin, xProd: descricao, NCM: r.ncm,
      ...(r.cest ? { CEST: r.cest } : {}), CFOP: r.cfop, uCom: r.unidade,
      qCom: i.quantidade.toFixed(4), vUnCom: dinheiroXml(i.precoUnitarioCents), vProd: dinheiroXml(i.totalCents),
      cEANTrib: r.gtin, uTrib: r.unidade, qTrib: i.quantidade.toFixed(4), vUnTrib: dinheiroXml(i.precoUnitarioCents),
      ...(fretes[idx] ? { vFrete: dinheiroXml(fretes[idx]) } : {}),
      ...(descontos[idx] ? { vDesc: dinheiroXml(descontos[idx]) } : {}), indTot: 1 });
    const icms = "<ICMSSN102>" + campos({ orig: r.origem, CSOSN: r.csosn }) + "</ICMSSN102>";
    return '<det nItem="' + (idx + 1) + '"><prod>' + prod + "</prod><imposto><ICMS>" + icms +
      "</ICMS><PIS><PISNT>" + tag("CST", r.pis) + "</PISNT></PIS><COFINS><COFINSNT>" +
      tag("CST", r.cofins) + "</COFINSNT></COFINS></imposto></det>";
  }).join("");
  const ide = campos({ cUF: 21, cNF, natOp: config.natureza, mod: 65, serie, nNF: numero, dhEmi: emitidaEm,
    tpNF: 1, idDest: 1, cMunFG: config.endereco.codigoMunicipio, tpImp: 4, tpEmis: 1, cDV: chave.slice(-1),
    tpAmb, finNFe: 1, indFinal: 1, indPres: pedido.entrega ? 4 : 1, indIntermed: 0, procEmi: 0, verProc: "ChefeBot 1.0" });
  const emit = tag("CNPJ", emitente.cnpj) + tag("xNome", emitente.razaoSocial) +
    (emitente.nomeFantasia ? tag("xFant", emitente.nomeFantasia) : "") +
    "<enderEmit>" + endereco(config.endereco) + "</enderEmit>" + campos({ IE: emitente.inscricaoEstadual, CRT: 1 });
  const dest = pedido.entrega ? "<dest>" + tag("CPF", pedido.entrega.cpf) +
    (tpAmb === "2" ? tag("xNome", semValorFiscal) : "") +
    "<enderDest>" + endereco(pedido.entrega.endereco) + "</enderDest>" + tag("indIEDest", 9) + "</dest>" : "";
  const totais = campos({ vBC: "0.00", vICMS: "0.00", vICMSDeson: "0.00", vFCP: "0.00",
    vBCST: "0.00", vST: "0.00", vFCPST: "0.00", vFCPSTRet: "0.00", vProd: dinheiroXml(s.subtotalCents),
    vFrete: dinheiroXml(s.taxaEntregaCents), vSeg: "0.00", vDesc: dinheiroXml(s.descontoFidelidadeCents),
    vII: "0.00", vIPI: "0.00", vIPIDevol: "0.00", vPIS: "0.00", vCOFINS: "0.00", vOutro: "0.00", vNF: dinheiroXml(s.totalCents) });
  const pagamentos = pedido.pagamentos.map(({ tipo, valor }) => "<detPag>" +
    campos({ tPag: tipo, vPag: dinheiroXml(valor) }) +
    (["03", "04", "17"].includes(tipo) ? "<card>" + tag("tpIntegra", 2) + "</card>" : "") + "</detPag>").join("");
  const consulta = ambiente === "simulacao" ? "https://simulacao.invalid/nfce" : "www.sefaz.ma.gov.br/nfce/consulta";
  const portalQr = ambiente === "simulacao" ? consulta :
    "https://www." + (ambiente === "homologacao" ? "hom." : "") + "nfce.sefaz.ma.gov.br/portal/consultarNFCe.jsp";
  const versao = ambiente === "simulacao" ? "3" : config.series[ambiente].qrVersao;
  let dadosQr = [chave, versao, tpAmb].join("|");
  if (versao === "2") {
    const id = Number(config.series[ambiente as "producao" | "homologacao"].cscId);
    dadosQr += "|" + id;
    dadosQr += "|" + createHash("sha1").update(dadosQr + p.csc).digest("hex").toUpperCase();
  }
  const qr = portalQr + "?p=" + dadosQr;
  const xmlBase = '<NFe xmlns="' + namespaceNfe + '"><infNFe Id="NFe' + chave + '" versao="4.00"><ide>' + ide +
    "</ide><emit>" + emit + "</emit>" + dest + itens + "<total><ICMSTot>" + totais + "</ICMSTot></total>" +
    "<transp><modFrete>9</modFrete></transp><pag>" + pagamentos + "</pag></infNFe><infNFeSupl>" +
    tag("qrCode", qr) + tag("urlChave", consulta) + "</infNFeSupl></NFe>";
  const signature = new SignedXml({ privateKey: certificado.chavePem, publicCert: certificado.certPem,
    signatureAlgorithm: "http://www.w3.org/2000/09/xmldsig#rsa-sha1",
    canonicalizationAlgorithm: "http://www.w3.org/TR/2001/REC-xml-c14n-20010315" });
  signature.addReference({ xpath: "//*[local-name()='infNFe']", digestAlgorithm: "http://www.w3.org/2000/09/xmldsig#sha1",
    transforms: ["http://www.w3.org/2000/09/xmldsig#enveloped-signature", "http://www.w3.org/TR/2001/REC-xml-c14n-20010315"] });
  signature.computeSignature(xmlBase, { location: { reference: "//*[local-name()='infNFeSupl']", action: "after" } });
  const xml = signature.getSignedXml();
  const digest = /<DigestValue>([^<]+)<\/DigestValue>/.exec(xml)?.[1];
  if (!digest || XMLValidator.validate(xml) !== true) throw new ErroNfce("Falha ao preparar a assinatura do XML fiscal.");
  return { chave, xml, digest, qr, consulta, emitidaEm };
}

function ratear(total: number, pesos: number[]): number[] {
  const soma = pesos.reduce((a, b) => a + b, 0);
  if (!total || !soma) return pesos.map(() => 0);
  let anterior = BigInt(0);
  let acumulado = BigInt(0);
  return pesos.map(peso => {
    acumulado += BigInt(peso) * BigInt(total);
    const progresso = acumulado / BigInt(soma);
    const parcela = progresso - anterior;
    anterior = progresso;
    return Number(parcela);
  });
}

export const leitorXmlFiscal = new XMLParser({
  removeNSPrefix: true, parseTagValue: false, ignoreAttributes: false,
  processEntities: { enabled: true, maxEntitySize: 128, maxExpansionDepth: 2, maxTotalExpansions: 5000, maxExpandedLength: 1048576 },
});
