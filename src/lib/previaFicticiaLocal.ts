// Prévia fictícia SÓ local/dev (Lucas, 2027-01-01): ele pediu para olhar
// Bilhetes, ponto da pizzaria e painel sem cair na tela de login/acesso.
//
// Regra de segurança: isto NÃO é autenticação e NÃO abre dado real.
// - Só liga com NODE_ENV=development E ?previa=ficticia na URL.
// - Em produção (build production) a condição é sempre falsa, mesmo com o
//   parâmetro na URL: as telas seguem pedindo login/sessão como antes.
// - Nenhuma API, cookie, sessão ou regra do servidor é afrouxada aqui:
//   as telas só trocam a leitura real por dados fictícios deste arquivo e
//   bloqueiam salvar/agir enquanto a prévia está ligada.
import type { PedidoClienteResumo } from "./clientePedidos";

export const PARAMETRO_PREVIA_FICTICIA = "previa";
export const VALOR_PREVIA_FICTICIA = "ficticia";

export function previaFicticiaLocalAtiva(
  busca: string | URLSearchParams | null | undefined,
  ambiente: string | undefined = process.env.NODE_ENV,
): boolean {
  if (ambiente !== "development") return false;
  if (!busca) return false;
  const params = typeof busca === "string" ? new URLSearchParams(busca) : busca;
  return params.get(PARAMETRO_PREVIA_FICTICIA) === VALOR_PREVIA_FICTICIA;
}

export function previaFicticiaLocalNaUrlAtual(): boolean {
  if (typeof window === "undefined") return false;
  return previaFicticiaLocalAtiva(window.location.search);
}

export const AVISO_PREVIA_FICTICIA =
  "Prévia fictícia local — só para olhar. Nada aqui é real nem é salvo.";

// ── Bilhetes fictícios (/cliente/pedidos?previa=ficticia) ──────────────
// Sem rotaAoVivo/mapaAguardandoLocalizacao de propósito: abrir um bilhete
// da prévia nunca chama rastreio, mapa nem API.
export function bilhetesPreviaFicticia(): PedidoClienteResumo[] {
  return [
    {
      id: "previa-ficticia-bilhete-9904",
      numero: 9904,
      cliente: "Cliente fictício",
      data: "01/01/2027",
      horario: "19:42",
      total: 105,
      status: "novo",
      tipoEntrega: "delivery",
      itens: ["1× Pizza grande", "1× Coca-Cola 2 litros"],
      itensOficiais: [
        {
          nome: "Pizza grande",
          detalhe: "Metade Calabresa · metade Frango com catupiry · borda recheada de catupiry",
          quantidade: 1,
          totalCents: 9000,
        },
        { nome: "Coca-Cola 2 litros", quantidade: 1, totalCents: 1500 },
      ],
      pagamento: "Pix",
      bairro: "Centro",
    },
    {
      id: "previa-ficticia-bilhete-9903",
      numero: 9903,
      cliente: "Cliente fictício",
      data: "01/01/2027",
      horario: "19:18",
      total: 72,
      status: "em_preparo",
      tipoEntrega: "delivery",
      itens: ["1× Pizza média", "1× Guaraná 1 litro"],
      itensOficiais: [
        {
          nome: "Pizza média",
          detalhe: "Mussarela · massa bem assada",
          quantidade: 1,
          totalCents: 6000,
        },
        { nome: "Guaraná 1 litro", quantidade: 1, totalCents: 1200 },
      ],
      pagamento: "Dinheiro ao receber",
      bairro: "Centro",
    },
    {
      id: "previa-ficticia-bilhete-9902",
      numero: 9902,
      cliente: "Cliente fictício",
      data: "01/01/2027",
      horario: "18:57",
      total: 58,
      status: "saiu_entrega",
      tipoEntrega: "delivery",
      itens: ["1× Pizza média"],
      itensOficiais: [
        {
          nome: "Pizza média",
          detalhe: "Calabresa · cebola",
          quantidade: 1,
          totalCents: 5800,
        },
      ],
      pagamento: "Cartão ao receber",
      bairro: "Centro",
    },
    {
      id: "previa-ficticia-bilhete-9901",
      numero: 9901,
      cliente: "Cliente fictício",
      data: "31/12/2026",
      horario: "20:05",
      total: 90,
      status: "entregue",
      tipoEntrega: "delivery",
      itens: ["1× Pizza grande"],
      itensOficiais: [
        {
          nome: "Pizza grande",
          detalhe: "Frango com catupiry",
          quantidade: 1,
          totalCents: 9000,
        },
      ],
      pagamento: "Pix",
      bairro: "Centro",
    },
  ];
}

// ── Painel fictício (/pedidos?previa=ficticia) ─────────────────────────
// Formato mínimo que a tela do painel lê. Telefone/endereço são fictícios
// de propósito e as ações ficam bloqueadas na tela enquanto a prévia liga.
export type PedidoPainelPreviaFicticia = {
  id: string;
  numero: number;
  cliente: string;
  telefone: string;
  itens: string[];
  total: number;
  status: "novo" | "em_preparo" | "saiu_entrega" | "entregue" | "cancelado";
  horario: string;
  data: string;
  endereco: string;
  bairro: string;
  taxaEntrega: number;
  pagamento: string;
  tipoEntrega: string;
  horarioInicio: string;
  pizzasCount: number;
  pixConfirmado?: boolean;
  observacao?: string;
};

function horarioPrevia(minutosAtras: number, agora: Date): { horario: string; data: string; iso: string } {
  const quando = new Date(agora.getTime() - minutosAtras * 60_000);
  const dois = (n: number) => String(n).padStart(2, "0");
  return {
    horario: `${dois(quando.getHours())}:${dois(quando.getMinutes())}`,
    data: `${dois(quando.getDate())}/${dois(quando.getMonth() + 1)}/${quando.getFullYear()}`,
    iso: quando.toISOString(),
  };
}

export function pedidosPainelPreviaFicticia(agora: Date = new Date()): PedidoPainelPreviaFicticia[] {
  const base = agora.getTime();
  const novo = horarioPrevia(6, agora);
  const preparo = horarioPrevia(18, agora);
  const saiu = horarioPrevia(34, agora);
  const entregue = horarioPrevia(72, agora);
  return [
    {
      id: String(base - 6 * 60_000),
      numero: 9904,
      cliente: "Cliente fictício",
      telefone: "5500000000000",
      itens: ["1× Pizza grande — metade Calabresa, metade Frango com catupiry", "1× Coca-Cola 2 litros"],
      total: 105,
      status: "novo",
      horario: novo.horario,
      data: novo.data,
      endereco: "Rua Fictícia, 123",
      bairro: "Centro",
      taxaEntrega: 0,
      pagamento: "Pix",
      tipoEntrega: "delivery",
      horarioInicio: novo.iso,
      pizzasCount: 1,
      pixConfirmado: true,
      observacao: "Pedido fictício da prévia local.",
    },
    {
      id: String(base - 18 * 60_000),
      numero: 9903,
      cliente: "Cliente fictício",
      telefone: "5500000000000",
      itens: ["1× Pizza média — Mussarela", "1× Guaraná 1 litro"],
      total: 72,
      status: "em_preparo",
      horario: preparo.horario,
      data: preparo.data,
      endereco: "Rua Fictícia, 456",
      bairro: "Centro",
      taxaEntrega: 0,
      pagamento: "Dinheiro ao receber",
      tipoEntrega: "delivery",
      horarioInicio: preparo.iso,
      pizzasCount: 1,
    },
    {
      id: String(base - 34 * 60_000),
      numero: 9902,
      cliente: "Cliente fictício",
      telefone: "5500000000000",
      itens: ["1× Pizza média — Calabresa"],
      total: 58,
      status: "saiu_entrega",
      horario: saiu.horario,
      data: saiu.data,
      endereco: "Rua Fictícia, 789",
      bairro: "Centro",
      taxaEntrega: 0,
      pagamento: "Cartão ao receber",
      tipoEntrega: "delivery",
      horarioInicio: saiu.iso,
      pizzasCount: 1,
    },
    {
      id: String(base - 72 * 60_000),
      numero: 9901,
      cliente: "Cliente fictício",
      telefone: "5500000000000",
      itens: ["1× Pizza grande — Frango com catupiry"],
      total: 90,
      status: "entregue",
      horario: entregue.horario,
      data: entregue.data,
      endereco: "Rua Fictícia, 101",
      bairro: "Centro",
      taxaEntrega: 0,
      pagamento: "Pix",
      tipoEntrega: "delivery",
      horarioInicio: entregue.iso,
      pizzasCount: 1,
      pixConfirmado: true,
    },
  ];
}

export function entregadoresPreviaFicticia() {
  return [
    { id: "previa-ficticia-entregador-1", nome: "Motoboy fictício", telefone: "5500000000000", ativo: true },
  ];
}
