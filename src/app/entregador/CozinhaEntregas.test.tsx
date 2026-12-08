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

test('bilhete sem pino só oferece Vai comigo e não busca dados do cliente', async () => {
 const carregar=vi.fn(),reservar=vi.fn(),sairSemPino=vi.fn(async()=>{})
 render(<CozinhaEntregas bilhetes={[{pedidoId:'sem-pino',numeroPedido:106,pinoConfirmado:false}]} reservados={0}
   carregar={carregar} reservar={reservar} sairSemPino={sairSemPino} concluir={()=>{}} />)
 fireEvent.click(screen.getByRole('button',{name:/#106 Pino não confirmado/}))
 expect(screen.getByRole('dialog')).toBeInTheDocument()
 expect(screen.queryByRole('button',{name:'Pegar pedido'})).toBeNull()
 expect(sairSemPino).not.toHaveBeenCalled()
 fireEvent.click(screen.getByRole('button',{name:'Vai comigo'}))
 await screen.findByRole('button',{name:/#106 Pino não confirmado/})
 expect(sairSemPino).toHaveBeenCalledExactlyOnceWith('sem-pino')
 expect(carregar).not.toHaveBeenCalled()
 expect(reservar).not.toHaveBeenCalled()
})
