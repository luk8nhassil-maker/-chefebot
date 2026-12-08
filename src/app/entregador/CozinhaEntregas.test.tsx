// @vitest-environment jsdom
import { cleanup,fireEvent,render,screen } from '@testing-library/react'
import { afterEach,expect,test,vi } from 'vitest'
import CozinhaEntregas,{type BilheteCozinha} from './CozinhaEntregas'

const p={pedidoId:'loja-1001',numeroPedido:203}
const bilhete:BilheteCozinha={...p,clienteNome:'Cliente fictício',endereco:'Endereço de teste',itens:['1 Pizza Calabresa M']}
afterEach(cleanup)
test('fila começa vazia e só ativa Concluir seleção após reserva',()=>{
 const carregar=vi.fn(async()=>bilhete),reservar=vi.fn(async()=>{}),concluir=vi.fn()
 const {rerender}=render(<CozinhaEntregas bilhetes={[]} reservados={0} carregar={carregar} reservar={reservar} concluir={concluir}/>)
 expect(screen.getByRole('heading',{name:'Nenhum bilhete na cozinha'})).toBeVisible()
 expect(screen.queryByRole('button',{name:/Concluir seleção/})).toBeNull()
 rerender(<CozinhaEntregas bilhetes={[p]} reservados={0} carregar={carregar} reservar={reservar} concluir={concluir}/>)
 expect(screen.getByRole('button',{name:'Conferir pedido 203'})).toBeVisible()
 expect(screen.getByRole('button',{name:'Concluir seleção'})).toBeDisabled()
 rerender(<CozinhaEntregas bilhetes={[]} reservados={1} carregar={carregar} reservar={reservar} concluir={concluir}/>)
 fireEvent.click(screen.getByRole('button',{name:'Concluir seleção (1)'}))
 expect(concluir).toHaveBeenCalledOnce()
})
test('abrir bilhete não reserva, concorrência mantém o diálogo sem iniciar rota',async()=>{
 const reservar=vi.fn(async()=>{throw Error('Esse pedido já foi reservado.')})
 render(<CozinhaEntregas bilhetes={[p]} reservados={0} carregar={async()=>bilhete} reservar={reservar} concluir={vi.fn()}/>)
 fireEvent.click(screen.getByRole('button',{name:'Conferir pedido 203'}))
 const pegar=await screen.findByRole('button',{name:'Pegar pedido'})
 expect(reservar).not.toHaveBeenCalled()
 expect(screen.getByText('Endereço de teste')).toBeVisible()
 expect(screen.getByRole('heading',{name:'Cliente fictício'})).toBeVisible()
 fireEvent.click(pegar);fireEvent.click(pegar)
 expect(await screen.findByRole('alert')).toHaveTextContent('Esse pedido já foi reservado.')
 expect(reservar).toHaveBeenCalledOnce()
})

test('mostra o número sem pino, sem abrir detalhes ou permitir pegar', () => {
 const carregar=vi.fn(),reservar=vi.fn()
 render(<CozinhaEntregas bilhetes={[{pedidoId:'sem-pino',numeroPedido:106,pinoConfirmado:false}]} reservados={0} carregar={carregar} reservar={reservar} concluir={()=>{}} />)
 const card=screen.getByRole('button',{name:/#106 Pino não confirmado/})
 expect(card).toBeDisabled()
 fireEvent.click(card)
 expect(carregar).not.toHaveBeenCalled()
 expect(reservar).not.toHaveBeenCalled()
 expect(screen.queryByRole('dialog')).toBeNull()
})

test('bilhete sem pino usa os mesmos dados e só sai após confirmação', async () => {
 const sem={pedidoId:'sem-pino',numeroPedido:106,pinoConfirmado:false as const}
 const carregar=vi.fn(async()=>({...bilhete,...sem,referenciaEntrega:'Portão azul'})),reservar=vi.fn(),sairSemPino=vi.fn(async()=>{})
 render(<CozinhaEntregas bilhetes={[sem]} reservados={0} carregar={carregar} reservar={reservar} sairSemPino={sairSemPino} concluir={()=>{}} />)
 fireEvent.click(screen.getByRole('button',{name:/#106 Pino não confirmado/}))
 expect(screen.getByRole('button',{name:'Vai comigo'})).toBeDisabled()
 expect(await screen.findByRole('heading',{name:'Cliente fictício'})).toBeVisible()
 expect(screen.getByText('Endereço de teste')).toBeVisible()
 expect(screen.getByText('Portão azul')).toBeVisible()
 expect(screen.getByText('Pizza Calabresa M')).toBeVisible()
 expect(screen.queryByRole('button',{name:'Pegar pedido'})).toBeNull()
 expect(sairSemPino).not.toHaveBeenCalled()
 fireEvent.click(screen.getByRole('button',{name:'Vai comigo'}))
 await screen.findByRole('button',{name:/#106 Pino não confirmado/})
 expect(sairSemPino).toHaveBeenCalledExactlyOnceWith('sem-pino')
 expect(carregar).toHaveBeenCalledExactlyOnceWith('sem-pino',expect.any(AbortSignal))
 expect(reservar).not.toHaveBeenCalled()
})

test('continua oferecendo a ação manual sem inventar dados quando os detalhes não carregam', async () => {
 const sem={pedidoId:'sem-pino',numeroPedido:106,pinoConfirmado:false as const}
 const sairSemPino=vi.fn(async()=>{})
 render(<CozinhaEntregas bilhetes={[sem]} reservados={0} carregar={async()=>{throw Error('Sem conexão')}} reservar={vi.fn()} sairSemPino={sairSemPino} concluir={()=>{}} />)
 fireEvent.click(screen.getByRole('button',{name:/#106 Pino não confirmado/}))
 expect(await screen.findByText(/Confira o pedido com o Atendimento/)).toBeVisible()
 expect(screen.getByRole('button',{name:'Vai comigo'})).toBeEnabled()
 expect(screen.queryByText('Endereço de teste')).toBeNull()
 expect(sairSemPino).not.toHaveBeenCalled()
})
