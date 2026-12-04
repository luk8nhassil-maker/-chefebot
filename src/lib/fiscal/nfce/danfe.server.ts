import "server-only";
import QRCode from "qrcode";
import { lerDocumento } from "./emissao.server";
import { dinheiroXml, escapeXml as h } from "./xml.server";

export async function gerarDanfe(nota: Awaited<ReturnType<typeof lerDocumento>>) {
  const e = nota.espelho;
  const qr = await QRCode.toDataURL(nota.documento.qr, { width: 200, margin: 4 });
  const status = nota.ambiente === "simulacao" ? "SIMULAÇÃO — SEM VALOR FISCAL" :
    nota.ambiente === "homologacao" ? "EMISSÃO EM HOMOLOGAÇÃO — SEM VALOR FISCAL" : "DANFE NFC-e";
  return '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>DANFE NFC-e</title>' +
    '<style>body{font:12px system-ui,sans-serif;margin:16px auto;max-width:72mm;padding:0 3mm}h1{font-size:15px;text-align:center}h2{font-size:13px;text-align:center}p{margin:4px 0}section{border-top:1px dashed;margin-top:7px;padding-top:7px}table{width:100%;border-collapse:collapse}td,th{text-align:left;padding:3px 2px;vertical-align:top}small{overflow-wrap:anywhere}figure{text-align:center;margin:8px 0}strong{font-size:13px}@media print{body{margin:0}section{break-inside:avoid}}</style></head><body>' +
    "<h1>" + h(e.emitente) + "</h1><p>CNPJ " + h(nota.cnpj) + " · IE " + h(e.ie) + "</p><p>" + h(e.endereco) + "</p>" +
    "<h2>Documento Auxiliar da Nota Fiscal de Consumidor Eletrônica</h2><h2>" + h(status) + "</h2>" +
    "<section><table><thead><tr><th>Item</th><th>Qtd.</th><th>Unitário</th><th>Total</th></tr></thead><tbody>" +
    e.itens.map(i => "<tr><td>" + h(i.nome) + "<br><small>" + h(i.codigo) + "</small></td><td>" +
      h(i.quantidade + " " + i.unidade) + "</td><td>" + dinheiroXml(i.unitario) + "</td><td>" + dinheiroXml(i.total) + "</td></tr>").join("") +
    "</tbody></table></section><section><p>Quantidade de itens: " + e.itens.length + "</p>" +
    (e.desconto ? "<p>Desconto R$ " + dinheiroXml(e.desconto) + "</p>" : "") +
    (e.frete ? "<p>Frete R$ " + dinheiroXml(e.frete) + "</p>" : "") +
    "<strong>Total R$ " + dinheiroXml(e.total) + "</strong>" +
    e.pagamentos.map(p => "<p>" + h(p.nome) + " R$ " + dinheiroXml(p.valor) + "</p>").join("") +
    "</section><section><p>Consulte pela chave de acesso:</p><small>" + h(nota.documento.consulta) + "</small><p>" +
    h(nota.chave.replace(/(.{4})/g, "$1 ").trim()) + '</p><figure><img width="200" height="200" alt="QR Code da NFC-e" src="' + qr +
    '"></figure></section><section>' +
    (e.destinatario ? "<p>CPF do consumidor: " + h(e.destinatario.cpf) + "</p><p>Entrega: " +
      h(e.destinatario.endereco) + "</p>" : "<p>Consumidor não identificado</p>") +
    "<p>NFC-e nº " + nota.numero + " · série " + h(nota.serie) + "</p><p>Emissão: " + h(nota.documento.emitidaEm) + "</p>" +
    (nota.protocolo ? "<p>Protocolo de autorização: " + h(nota.protocolo) + "</p><p>Autorização: " +
      h(nota.recebidoEm ?? "") + "</p>" : "<p>Sem protocolo de autorização da SEFAZ.</p>") + "</section></body></html>";
}
