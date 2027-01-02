export interface EntregadorCadastro {
  id: string
  nome: string
  telefone: string
  ativo: boolean
}

export interface PedidoEntregador {
  pedidoId: string
  entregadorId: string
  entregadorNome: string
  entregadorTelefone: string
  clienteNome: string
  clienteTelefone: string
  endereco: string
  ruaEntrega?: string
  bairroEntrega?: string
  referenciaEntrega?: string
  horarioPedido?: string
  numeroPedido?: number
  /** Taxa paga pelo cliente, não é repasse ao entregador. */
  taxaEntrega?: number
  entregueEm?: string
  destino?: { lat: number; lng: number }
  pinoRotaIndisponivel?: true
  rotaGpsAtivaSemPino?: true
  /** Versão opaca da saída autenticada para concluir mesmo sem GPS. */
  versaoConclusao?: string
  reservaCozinha?: boolean
  /** Saída pelo endereço, sem sessão de navegação. */
  saidaSemPinoId?: string
  total: number
  itens: string[]
  status: "pendente" | "em_rota" | "entregue"
  /** Atribuições anteriores à mudança já tentaram avisar na saída. */
  avisarAoIniciarRota?: boolean
  /** Migração: só retoma avisos de rotas já abertas pela outbox. */
  avisoInicioRotaOutbox?: true
  podeDesfazerEntrega?: boolean
  horarioSaida: string
}

export interface LocalizacaoEntregador {
  entregadorId: string
  pedidoId: string
  lat: number
  lng: number
  timestamp: number
  sessaoGpsId?: string
}

export type LocalizacaoPublica = Omit<LocalizacaoEntregador, "entregadorId" | "sessaoGpsId"> & {
  destino?: { lat: number; lng: number }
  /** Rota até a casa sem motoboy acionado: sem GPS inventado. */
  rotaSemMotoboy?: true
}
