export const ambientesNfce = ["simulacao", "homologacao", "producao"] as const;
export type AmbienteNfce = typeof ambientesNfce[number];
export type AmbienteSefaz = Exclude<AmbienteNfce, "simulacao">;
export const cenariosNfce = ["autorizar", "rejeitar", "sem_resposta", "reenvio"] as const;
export type CenarioNfce = typeof cenariosNfce[number];

export const camposEndereco = [
  ["logradouro", "Logradouro"], ["numero", "Número"], ["bairro", "Bairro"],
  ["codigoMunicipio", "Código IBGE"], ["municipio", "Município"], ["cep", "CEP"],
] as const;
export type EnderecoNfce = Record<typeof camposEndereco[number][0], string>;

export const camposRegra = [
  ["ncm", "NCM"], ["cfop", "CFOP"], ["csosn", "CSOSN"], ["origem", "Origem"],
  ["pis", "CST PIS"], ["cofins", "CST COFINS"], ["unidade", "Unidade"],
  ["gtin", "GTIN ou SEM GTIN"], ["cest", "CEST (se aplicável)"],
] as const;
export type RegraNfce = Record<typeof camposRegra[number][0], string>;

export type ConfiguracaoNfce = {
  endereco: EnderecoNfce;
  natureza: string;
  series: Record<AmbienteSefaz, { serie: string; inicio: string; cscId: string; qrVersao: "2" | "3" }>;
  regras: Record<string, RegraNfce>;
};

export const enderecoVazio: EnderecoNfce = {
  logradouro: "", numero: "", bairro: "", codigoMunicipio: "", municipio: "", cep: "",
};
export const regraVazia: RegraNfce = {
  ncm: "", cfop: "", csosn: "", origem: "", pis: "", cofins: "", unidade: "", gtin: "", cest: "",
};
export const configuracaoVazia: ConfiguracaoNfce = {
  endereco: enderecoVazio, natureza: "",
  series: {
    homologacao: { serie: "", inicio: "", cscId: "", qrVersao: "3" },
    producao: { serie: "", inicio: "", cscId: "", qrVersao: "3" },
  },
  regras: {},
};

export type PedidoNfceResumo = {
  id: string;
  numero?: number;
  totalCents: number;
  modalidade: string;
  endereco?: string;
  produtos: Array<{ codigo: string; nome: string; precisaRegra: boolean }>;
};

export type SituacaoNfce = "enviando" | "indeterminada" | "rejeitada" | "simulada" | "autorizada";
export type NotaNfceResumo = {
  estado: SituacaoNfce;
  chave: string;
  numero: number;
  mensagem: string;
  ambiente: AmbienteNfce;
  protocolo?: string;
};
