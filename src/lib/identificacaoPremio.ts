/** Regras puras da identificação de quem ganha prêmio (sem I/O, usável no navegador).
 * É pedida uma vez por cliente: no primeiro prêmio, ou já, se ele recebeu um antes. */
export type MotivoIdentificacao = "usar_premio" | "ja_recebeu";
export type DadosIdentificacao = { nome: string; cpf: string; nascimento: string };
export type SituacaoIdentificacao = "pendente" | "conferido" | "dados_errados";

export type IdentificacaoPainel = {
  id: string;
  final: string;
  nome: string;
  cpf: string;
  nascimento: string | null;
  confirmadoEm: string;
  situacao: SituacaoIdentificacao;
  revisadoEm: string | null;
  revisadoPor: string | null;
  bloqueado: boolean;
  pedidoNumero: number | null;
};

export const CODIGO_IDENTIFICACAO_NECESSARIA = "identificacao_premio_necessaria";
export const ALERTA_DADOS_ERRADOS = "Dados do prêmio não conferem na Receita";

export function cpfValido(cpf: string): boolean {
  if (!/^\d{11}$/.test(cpf) || /^(\d)\1+$/.test(cpf)) return false;
  return [9, 10].every((tamanho) => {
    const soma = [...cpf.slice(0, tamanho)].reduce((s, n, i) => s + Number(n) * (tamanho + 1 - i), 0);
    return ((soma * 10) % 11) % 10 === Number(cpf[tamanho]);
  });
}

export function formatarCpf(valor: string): string {
  const d = valor.replace(/\D/g, "").slice(0, 11);
  return d.replace(/^(\d{3})(\d)/, "$1.$2").replace(/^(\d{3}\.\d{3})(\d)/, "$1.$2").replace(/^(\d{3}\.\d{3}\.\d{3})(\d)/, "$1-$2");
}

export function formatarNascimento(valor: string): string {
  const d = valor.replace(/\D/g, "").slice(0, 8);
  return [d.slice(0, 2), d.slice(2, 4), d.slice(4)].filter(Boolean).join("/");
}

/** Aceita o que o cliente digitou e devolve a forma canônica, ou o campo a corrigir. */
export function validarDados(
  bruto: { nome?: unknown; cpf?: unknown; nascimento?: unknown },
  agora = Date.now(),
): { ok: true; dados: DadosIdentificacao } | { ok: false; campo: keyof DadosIdentificacao; erro: string } {
  const nome = typeof bruto.nome === "string" ? bruto.nome.normalize("NFC").trim().replace(/\s+/g, " ") : "";
  if (nome.length > 120 || !/^[\p{L}\p{M}'’.\- ]+$/u.test(nome) || nome.split(" ").filter((p) => /\p{L}/u.test(p)).length < 2) {
    return { ok: false, campo: "nome", erro: "Digite seu nome completo, como está no documento." };
  }
  const cpf = typeof bruto.cpf === "string" && bruto.cpf.length <= 20 ? bruto.cpf.replace(/\D/g, "") : "";
  if (!cpfValido(cpf)) return { ok: false, campo: "cpf", erro: "Este CPF não é válido. Confira os números." };
  const m = typeof bruto.nascimento === "string" ? bruto.nascimento.match(/^(\d{2})\/(\d{2})\/(\d{4})$/) : null;
  const data = m ? new Date(Date.UTC(+m[3], +m[2] - 1, +m[1])) : null;
  if (!m || !data || data.getUTCDate() !== +m[1] || data.getUTCMonth() !== +m[2] - 1 || +m[3] < 1900 || data.getTime() > agora) {
    return { ok: false, campo: "nascimento", erro: "Confira a data de nascimento (dia/mês/ano)." };
  }
  return { ok: true, dados: { nome, cpf, nascimento: m[0] } };
}
