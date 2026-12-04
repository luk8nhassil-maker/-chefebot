import { describe, expect, it, vi } from "vitest";
import { SignedXml } from "xml-crypto";
import { criarRascunhoFiscal } from "../cadastroFiscal";
import { podeTransmitirNfce, validarInstalacaoLocal } from "./ambiente.server";
import { abrirCaixa, certDeTeste, proteger } from "./config.server";
import { configuracaoVazia } from "./modelo";
import { codigoFicticio, enderecoFicticio, pedidoFicticio, prepararPedido, regraFicticia } from "./pedido.server";
import { interpretarSefaz, simularSefaz } from "./sefaz.server";
import { montarXmlNfce } from "./xml.server";

const config = {
  ...configuracaoVazia, natureza: "Venda fictícia", endereco: enderecoFicticio, regras: { [codigoFicticio]: regraFicticia },
};
const emitente = criarRascunhoFiscal("teste", {
  cnpj: "11222333000181", razaoSocial: "Emitente de teste", nomeFantasia: "Teste", inscricaoEstadual: "123456789",
  uf: "MA", municipio: "São Luís", regimeTributario: "simples_nacional", declaracaoResponsavel: true,
}, "2026-11-30T22:00:00Z");
function documento() {
  return montarXmlNfce({ config, pedido: prepararPedido(pedidoFicticio, config), emitente,
    ambiente: "homologacao", numero: 12, serie: "1", certificado: certDeTeste(), agora: new Date("2026-12-01T01:30:00Z") });
}
function resposta(d: ReturnType<typeof documento>, ambiente = "2", digest = d.digest, chave = d.chave) {
  return "<Envelope><Body><nfeResultMsg><retEnviNFe><tpAmb>" + ambiente +
    "</tpAmb><cStat>104</cStat><protNFe versao=\"4.00\"><infProt><tpAmb>" + ambiente +
    "</tpAmb><verAplic>TESTE</verAplic><chNFe>" + chave + "</chNFe><dhRecbto>2026-11-30T22:30:00-03:00</dhRecbto>" +
    "<nProt>121260000000001</nProt><digVal>" + digest +
    "</digVal><cStat>100</cStat><xMotivo>Autorizado</xMotivo></infProt></protNFe></retEnviNFe></nfeResultMsg></Body></Envelope>";
}

describe("NFC-e modelo 65", () => {
  it("assina infNFe, usa a data local na chave e produz QR de homologação", () => {
    const d = documento();
    expect(d.chave).toMatch(/^21261111222333000181650010000000121\d{9}$/);
    const signature = /<Signature[\s\S]*?<\/Signature>/.exec(d.xml)?.[0];
    expect(signature).toBeDefined();
    const verifier = new SignedXml({ publicCert: certDeTeste().certPem, getCertFromKeyInfo: () => null });
    verifier.loadSignature(signature!);
    expect(verifier.checkSignature(d.xml)).toBe(true);
    expect(d.qr).toContain(d.chave + "|3|2");
    expect(d.xml).toContain("<vNF>25.00</vNF>");
    expect(d.xml).toContain("SEM VALOR FISCAL");
  });

  it("só aceita o protocolo se chave, ambiente e digest baterem", () => {
    const d = documento();
    expect(interpretarSefaz(resposta(d), d, "homologacao", "enviar"))
      .toMatchObject({ tipo: "autorizada", protocolo: "121260000000001", xmlProcessado: expect.stringContaining("<nfeProc") });
    expect(() => interpretarSefaz(resposta(d, "1"), d, "homologacao", "enviar")).toThrow("ambiente");
    expect(() => interpretarSefaz(resposta(d, "2", "outro"), d, "homologacao", "enviar")).toThrow("Protocolo");
    expect(() => interpretarSefaz(resposta(d, "2", d.digest, "0".repeat(44)), d, "homologacao", "enviar")).toThrow("Protocolo");
  });

  it("só permite repetir quando a consulta informa ausência para a chave original", () => {
    const d = documento();
    const consultar = (chave: string, status = "217") =>
      "<Envelope><Body><nfeResultMsg><retConsSitNFe><tpAmb>2</tpAmb><chNFe>" + chave + "</chNFe><cStat>" + status +
      "</cStat></retConsSitNFe></nfeResultMsg></Body></Envelope>";
    expect(interpretarSefaz(consultar(d.chave), d, "homologacao", "consultar")).toEqual({ tipo: "ausente" });
    expect(interpretarSefaz(consultar("0".repeat(44)), d, "homologacao", "consultar").tipo).toBe("indeterminada");
    expect(interpretarSefaz(consultar(d.chave, "204"), d, "homologacao", "consultar").tipo).toBe("indeterminada");
    expect(simularSefaz("enviar", "reenvio").tipo).toBe("indeterminada");
    expect(simularSefaz("consultar", "reenvio").tipo).toBe("ausente");
    expect(simularSefaz("enviar", "reenvio", true)).toEqual({ tipo: "simulada" });
  });

  it("bloqueia ausência de regra, pedido cancelado, total divergente e Pix aberto", () => {
    expect(() => prepararPedido(pedidoFicticio, configuracaoVazia)).toThrow("regra fiscal");
    expect(() => prepararPedido({ ...pedidoFicticio, status: "cancelado" }, config)).toThrow("cancelado");
    expect(() => prepararPedido({ ...pedidoFicticio, total: 24 }, config)).toThrow("não conferem");
    expect(() => prepararPedido({ ...pedidoFicticio, pagamento: "Pix" }, config)).toThrow("Pix precisa estar confirmado");
    expect(pedidoFicticio.total).toBe(25);
  });

  it("exige endereço na entrega e confirmação da presença na retirada", () => {
    const entrega = { ...pedidoFicticio.snapshotOficial!, entrega: { tipo: "delivery" as const } };
    expect(() => prepararPedido({ ...pedidoFicticio, snapshotOficial: entrega }, config)).toThrow("endereço completo");
    const pedido = { ...pedidoFicticio, snapshotOficial: { ...entrega, entrega: { tipo: "retirada" as const } } };
    expect(() => prepararPedido(pedido, config)).toThrow("presencialmente");
    expect(prepararPedido(pedido, config, undefined, true).snapshot.totalCents).toBe(2500);
  });

  it("protege os segredos com autenticação e escopo do administrador", () => {
    vi.stubEnv("NFCE_CHAVE_PROTECAO", "ab".repeat(32));
    try {
      const segredos = { pfx: "A1-teste", senha: "senha-ficticia", csc: { homologacao: "csc-ficticio" } };
      const caixa = proteger(segredos, "admin-1");
      expect(caixa).not.toContain(segredos.senha);
      expect(caixa).not.toContain(segredos.csc.homologacao);
      expect(abrirCaixa(caixa, "admin-1")).toEqual(segredos);
      expect(() => abrirCaixa(caixa, "admin-2")).toThrow();
    } finally { vi.unstubAllEnvs(); }
  });
});


describe("modo isolado de homologação", () => {
  it("só permite homologação com processo local e bloqueia produção na camada de transporte", () => {
    try {
      vi.stubEnv("NODE_ENV", "development");
      vi.stubEnv("VERCEL", undefined);
      vi.stubEnv("VERCEL_ENV", undefined);
      vi.stubEnv("NFCE_HOMOLOGACAO_LOCAL", "1");
      vi.stubEnv("AUTH_SECRET", "11".repeat(32));
      vi.stubEnv("KV_REST_API_TOKEN", "22".repeat(32));
      vi.stubEnv("KV_REST_API_URL", "http://127.0.0.1:16398");
      expect(podeTransmitirNfce("homologacao")).toBe(true);
      expect(podeTransmitirNfce("producao")).toBe(false);
      vi.stubEnv("KV_REST_API_URL", "https://nao-local.example.test");
      expect(() => validarInstalacaoLocal()).toThrow("Redis local");
      vi.stubEnv("KV_REST_API_URL", "http://127.0.0.1:16398");
      vi.stubEnv("VERCEL_ENV", "production");
      expect(() => podeTransmitirNfce("homologacao")).toThrow("Redis local");
    } finally { vi.unstubAllEnvs(); }
  });
});
