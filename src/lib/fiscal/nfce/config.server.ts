import "server-only";
import { createCipheriv, createDecipheriv, createHash, createPrivateKey, randomBytes, X509Certificate } from "node:crypto";
import forge from "node-forge";
import { camposEndereco, camposRegra, type AmbienteSefaz, type ConfiguracaoNfce, type EnderecoNfce, type RegraNfce } from "./modelo";
import type { CadastroFiscalGuardado } from "../cadastroFiscal";

export class ErroNfce extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

export type SegredosNfce = { pfx?: string; senha?: string; csc: Partial<Record<AmbienteSefaz, string>> };
export type CertificadoNfce = { chavePem: string; certPem: string; fim: string };
export type ConfigGuardadaNfce = {
  configuracao: ConfiguracaoNfce;
  caixa?: string;
  perfil: string;
  cnpj?: string;
  revisao: string;
  homologada?: string;
  ativada?: { por: string; em: string };
};

export function objeto(valor: unknown): Record<string, unknown> {
  if (!valor || typeof valor !== "object" || Array.isArray(valor)) throw new ErroNfce("Dados fiscais inválidos.");
  return valor as Record<string, unknown>;
}

function texto(valor: unknown, max: number, pattern = /^[^\x00-\x1F\x7F]*$/u): string {
  if (typeof valor !== "string" || valor.trim().length > max || !pattern.test(valor.trim()))
    throw new ErroNfce("Confira o formato dos campos fiscais.");
  return valor.trim();
}

export function lerEndereco(valor: unknown): EnderecoNfce {
  const v = objeto(valor);
  const limites = { logradouro: 60, numero: 60, bairro: 60, codigoMunicipio: 7, municipio: 60, cep: 8 };
  return Object.fromEntries(camposEndereco.map(([k]) => [k, texto(v[k], limites[k])])) as EnderecoNfce;
}

export function enderecoCompleto(e: EnderecoNfce): boolean {
  return /^[2]1\d{5}$/.test(e.codigoMunicipio) && /^\d{8}$/.test(e.cep) &&
    e.logradouro.length >= 2 && e.logradouro.length <= 60 && !!e.numero && e.numero.length <= 60 &&
    e.bairro.length >= 2 && e.bairro.length <= 60 && e.municipio.length >= 2 && e.municipio.length <= 60;
}

export function regraCompleta(r?: RegraNfce): r is RegraNfce {
  return !!r && /^\d{8}$/.test(r.ncm) && /^5\d{3}$/.test(r.cfop) &&
    /^(102|103|300|400)$/.test(r.csosn) && /^[0-8]$/.test(r.origem) &&
    /^0[4-9]$/.test(r.pis) && /^0[4-9]$/.test(r.cofins) &&
    /^[\p{L}\d]{1,6}$/u.test(r.unidade) && /^(SEM GTIN|\d{8}|\d{12,14})$/.test(r.gtin) &&
    (!r.cest || /^\d{7}$/.test(r.cest));
}

export function lerConfiguracao(valor: unknown, endereco: EnderecoNfce): ConfiguracaoNfce {
  const v = objeto(valor);
  const series = objeto(v.series);
  const lerSerie = (a: AmbienteSefaz): ConfiguracaoNfce["series"][AmbienteSefaz] => {
    const s = objeto(series[a]);
    if (s.qrVersao !== "2" && s.qrVersao !== "3") throw new ErroNfce("Selecione a versão do QR Code.");
    return { qrVersao: s.qrVersao,
      serie: texto(s.serie, 3, /^(|0|[1-9]\d{0,2})$/), inicio: texto(s.inicio, 9, /^(|[1-9]\d{0,8})$/),
      cscId: texto(s.cscId, 6, /^\d*$/),
    };
  };
  const regras = Object.entries(objeto(v.regras));
  if (regras.length > 500) throw new ErroNfce("Limite de regras fiscais excedido.");
  const regrasValidas = regras.map(([codigo, entrada]) => {
    if (!/^[0-9a-f]{24}$/.test(codigo)) throw new ErroNfce("Produto fiscal inválido.");
    const r = objeto(entrada);
    return [codigo, Object.fromEntries(camposRegra.map(([k]) => [k, texto(r[k], 14)])) as RegraNfce] as const;
  });
  return { endereco, natureza: texto(v.natureza, 60),
    series: { homologacao: lerSerie("homologacao"), producao: lerSerie("producao") },
    regras: Object.fromEntries(regrasValidas) };
}

export function chaveProtecao(): Buffer {
  const material = process.env.NFCE_CHAVE_PROTECAO ?? "";
  if (!/^[a-fA-F0-9]{64}$/.test(material)) throw new ErroNfce("Instalação fiscal sem chave de proteção no servidor.", 503);
  return Buffer.from(material, "hex");
}

export function proteger(segredos: SegredosNfce, escopo: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", chaveProtecao(), iv);
  cipher.setAAD(Buffer.from(escopo));
  const dados = Buffer.concat([cipher.update(JSON.stringify(segredos)), cipher.final()]);
  return [iv, cipher.getAuthTag(), dados].map(v => v.toString("base64")).join(".");
}

export function abrirCaixa(caixa: string | undefined, escopo: string): SegredosNfce {
  if (!caixa) return { csc: {} };
  const [iv, tag, dados] = caixa.split(".").map(v => Buffer.from(v, "base64"));
  const decipher = createDecipheriv("aes-256-gcm", chaveProtecao(), iv);
  decipher.setAAD(Buffer.from(escopo));
  decipher.setAuthTag(tag);
  return JSON.parse(Buffer.concat([decipher.update(dados), decipher.final()]).toString("utf8")) as SegredosNfce;
}

export function abrirA1(pfx: string, senha: string, cnpj?: string): CertificadoNfce {
  try {
    const p12 = forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(forge.util.decode64(pfx)), senha);
    const chaves = p12.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[forge.pki.oids.pkcs8ShroudedKeyBag] ?? [];
    const simples = p12.getBags({ bagType: forge.pki.oids.keyBag })[forge.pki.oids.keyBag] ?? [];
    const chave = [...chaves, ...simples].find(b => b.key)?.key;
    if (!chave) throw new Error();
    const chavePem = forge.pki.privateKeyToPem(chave);
    const certificados = p12.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] ?? [];
    const cert = certificados.find(b => b.cert && new X509Certificate(forge.pki.certificateToPem(b.cert)).checkPrivateKey(
      // checkPrivateKey expects a KeyObject
      createPrivateKey(chavePem),
    ))?.cert;
    if (!cert || cert.validity.notBefore.getTime() > Date.now() || cert.validity.notAfter.getTime() <= Date.now()) throw new Error();
    if (cnpj && !certificadoCnpj(cert, cnpj)) throw new ErroNfce("O CNPJ do certificado A1 não corresponde ao emitente cadastrado.");
    return { chavePem, certPem: forge.pki.certificateToPem(cert), fim: cert.validity.notAfter.toISOString() };
  } catch (error) {
    if (error instanceof ErroNfce) throw error;
    throw new ErroNfce("Certificado A1 inválido, vencido ou com senha incorreta.");
  }
}


function certificadoCnpj(cert: forge.pki.Certificate, cnpj: string): boolean {
  // ICP-Brasil e-CNPJ: otherName 2.16.76.1.3.3. Forge expõe o ASN.1 bruto.
  const san = cert.getExtension("subjectAltName") as { value?: string } | null;
  if (!san?.value) return false;
  const raiz = forge.asn1.fromDer(san.value);
  return Array.isArray(raiz.value) && raiz.value.some(no => {
    if (no.tagClass !== forge.asn1.Class.CONTEXT_SPECIFIC || no.type !== 0 || !Array.isArray(no.value)) return false;
    const [oid, campo] = no.value;
    return typeof oid?.value === "string" && forge.asn1.derToOid(oid.value) === "2.16.76.1.3.3" &&
      Array.isArray(campo?.value) && campo.value[0]?.value === cnpj;
  });
}

export function certDeTeste(): CertificadoNfce {
  if (certificadoFicticio) return certificadoFicticio;
  const keys = forge.pki.rsa.generateKeyPair(2048);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = "01";
  cert.validity.notBefore = new Date("2020-01-01");
  cert.validity.notAfter = new Date("2099-01-01");
  const nome = [{ name: "commonName", value: "CHEFEBOT TESTE SEM VALOR FISCAL" }];
  cert.setSubject(nome);
  cert.setIssuer(nome);
  cert.sign(keys.privateKey, forge.md.sha256.create());
  return certificadoFicticio = {
    chavePem: forge.pki.privateKeyToPem(keys.privateKey),
    certPem: forge.pki.certificateToPem(cert), fim: cert.validity.notAfter.toISOString(),
  };
}
let certificadoFicticio: CertificadoNfce | undefined;

export function perfilNfce(c: CadastroFiscalGuardado | null, endereco: EnderecoNfce, versao: number): string {
  return createHash("sha256").update(JSON.stringify([c, endereco, versao])).digest("hex");
}

export function faltasNfce(c: CadastroFiscalGuardado | null, config: ConfiguracaoNfce, a: AmbienteSefaz, segredos: SegredosNfce): string[] {
  const faltas: string[] = [];
  const serie = config.series[a];
  if (!c) faltas.push("Cadastro do emitente");
  if (c && (c.uf !== "MA" || c.regimeTributario !== "simples_nacional" || !/^\d{14}$/.test(c.cnpj) ||
      !/^\d{9}$/.test(c.inscricaoEstadual) || c.razaoSocial.length < 2 || c.razaoSocial.length > 60 || c.nomeFantasia.length > 60))
    faltas.push("Emitente do Maranhão, Simples Nacional, CNPJ numérico, IE e nomes válidos para o leiaute");
  if (!enderecoCompleto(config.endereco)) faltas.push("Endereço fiscal completo");
  if (config.natureza.length < 2) faltas.push("Natureza da operação");
  if (!serie.serie || !serie.inicio || !seriePermitida(Number(serie.serie))) faltas.push("Série do contribuinte e número inicial");
  if (serie.qrVersao === "2" && (!Number(serie.cscId) || !segredos.csc[a])) faltas.push("CSC e ID do CSC");
  if (!Object.values(config.regras).some(regraCompleta)) faltas.push("Regra fiscal de pelo menos um produto");
  if (!segredos.pfx || segredos.senha === undefined) faltas.push("Certificado A1 e senha");
  else {
    try { abrirA1(segredos.pfx, segredos.senha, c?.cnpj); }
    catch (e) { faltas.push(e instanceof ErroNfce ? e.message : "Validade do certificado A1"); }
  }
  return faltas;
}

function seriePermitida(serie: number): boolean {
  return (serie >= 0 && serie <= 889) || (serie >= 920 && serie <= 969);
}
