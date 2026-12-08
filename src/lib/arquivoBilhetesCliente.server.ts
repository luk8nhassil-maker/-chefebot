import "server-only";
import { createHmac } from "node:crypto";
import { redis } from "./redis";
import { pagamentoDoBilhete } from "./bilhetesApresentacao";
import { paraResumoPublico, telefoneCanonicoBr, type PedidoClienteFonte, type PedidoClienteResumo } from "./clientePedidos";

export type BilheteClienteArquivado = {
  chave: string;
  bilhete: PedidoClienteResumo;
};

function chave(tipo: "conta" | "legado", valor: string): string {
  const segredo = process.env.BILHETES_ARQUIVO_SECRET?.trim() || process.env.AUTH_SECRET?.trim();
  if (!segredo) throw new Error("segredo_de_arquivo_bilhetes_ausente");
  const hash = createHmac("sha256", segredo).update(`bilhete:v1:${tipo}:${valor}`).digest("hex");
  return `cliente:bilhetes:v1:${hash}`;
}

function itemSemDadosOperacionais(valor: unknown): valor is string {
  return typeof valor === "string" && !!valor.trim() &&
    !/(?:^|[\r\n])\s*[\p{Emoji_Presentation}\s]*(?:telefone|endere[cç]o|refer[eê]ncia|observa[cç][aã]o|whatsapp|troco|chave pix|pix copia)\s*:/iu.test(valor) &&
    !/(?:https?:\/\/|\b\d{9,}\b)/i.test(valor);
}

/** Veja apenas o papel, não o pedido operacional. Nunca indexa ID+telefone juntos. */
export function prepararBilheteCliente(pedido: PedidoClienteFonte, totalCentavos: number | null): BilheteClienteArquivado | null {
  if (pedido.status !== "entregue" && pedido.status !== "cancelado") return null;
  const conta = pedido.clienteId;
  const telefone = !conta && telefoneCanonicoBr(pedido.telefone);
  if (!conta && !telefone) return null;
  const resumo = paraResumoPublico({ ...pedido, total: totalCentavos === null ? undefined : totalCentavos / 100 });
  const metodos = pagamentoDoBilhete(resumo.pagamento);
  const pagamento = metodos.includes("Prêmio") ? "Prêmio sem cobrança" : metodos.join(" + ");
  const bilhete: PedidoClienteResumo = {
    id: resumo.id, status: resumo.status, total: resumo.total,
    ...(typeof resumo.numero === "number" ? { numero: resumo.numero } : {}),
    ...(typeof resumo.data === "string" && /^\d{2}\/\d{2}\/\d{4}$/.test(resumo.data) ? { data: resumo.data } : {}),
    ...(typeof resumo.horario === "string" && /^\d{2}:\d{2}(?::\d{2})?$/.test(resumo.horario) ? { horario: resumo.horario } : {}),
    ...(["delivery", "retirada", "dine_in", "local", "consumo_local"].includes(resumo.tipoEntrega ?? "") ? { tipoEntrega: resumo.tipoEntrega } : {}),
    itens: resumo.itens.filter(itemSemDadosOperacionais),
    ...(resumo.itensOficiais?.length ? {
      itensOficiais: resumo.itensOficiais.filter(item => itemSemDadosOperacionais(item.nome)).map(({ detalhe, ...item }) => ({
        ...item, ...(itemSemDadosOperacionais(detalhe) ? { detalhe } : {}),
      })),
    } : {}),
    ...(pagamento ? { pagamento } : {}),
    ...(resumo.isArchived ? { isArchived: true } : {}),
  };
  return { chave: conta ? chave("conta", conta) : chave("legado", telefone as string), bilhete };
}

export async function lerBilhetesArquivados(clienteId: string, telefoneVerificado: string): Promise<PedidoClienteResumo[]> {
  const telefone = telefoneCanonicoBr(telefoneVerificado);
  const chaves = [chave("conta", clienteId), ...(telefone ? [chave("legado", telefone)] : [])];
  // Uma operação Redis na consulta do histórico, sem SCAN ou índice global.
  const papeis = await redis.eval(`
local saida = {}
for _, chave in ipairs(KEYS) do
  for _, papel in ipairs(redis.call("HVALS", chave)) do saida[#saida + 1] = papel end
end
return saida
`, chaves, []);
  if (!Array.isArray(papeis)) throw new Error("arquivo_bilhetes_resposta_invalida");
  return papeis.map((papel: unknown) => {
    const resumo = (typeof papel === "string" ? JSON.parse(papel) : papel) as PedidoClienteResumo | null;
    if (!resumo || typeof resumo.id !== "string" || !Array.isArray(resumo.itens) ||
        (resumo.status !== "entregue" && resumo.status !== "cancelado")) {
      throw new Error("arquivo_bilhete_invalido");
    }
    return resumo;
  });
}
