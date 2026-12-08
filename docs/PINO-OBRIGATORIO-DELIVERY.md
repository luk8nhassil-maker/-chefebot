# Pino obrigatório no checkout público de delivery

A primeira etapa (este rascunho) mostra só “Usar minha localização” na
entrada de Delivery. Com GPS válido abre o formulário preenchido e editável.

Com a chave de teste `NEXT_PUBLIC_CHEFE_CHECKOUT_GPS_OBRIGATORIO=1`, o
cliente só avança depois de permitir localização e confirmar o pino. Se a
permissão é negada, a tela inicial explica como liberar e o mesmo botão permite
uma nova tentativa. A loja não consegue abrir o aviso do navegador à força.
Se a permissão estiver concedida, mas a posição for imprecisa ou falhar,
o mapa permite marcar o destino. Uma localização antiga recuperada de um
rascunho não libera o passo de pagamento.

Essa chave fica desligada por padrão e só protege a interface, não é prova
de permissão no servidor. Com a chave desligada, o endereço escrito e a
regra atual de pedido continuam disponíveis. Nenhuma taxa/forma de pagamento
muda neste rascunho.

## Antes de tornar obrigatório

- Verificar cada bairro **vendido na loja real**, inclusive Santo Antônio e
  os bairros cadastrados apenas no menu ativo. O mapa padrão não tem um
  polígono de Santo Antônio. Corrigir os nomes de bairros em ambas as
  validações sem adivinhar limites ou aceitar o centro do bairro como casa.
- Após confirmar o ponto (manual ou GPS), exigir validação do servidor
  antes de qualquer Pix, reserva ou criação de novo pedido público de
  delivery. Associar ao pedido o ponto, o endereço e a revisão pela mesma
  chave usada pelo entregador; não depender de um POST posterior ao pedido.
- Proteger com chave de ativação desligada por padrão. Preservar pedidos já
  criados, tentativas em recuperação, atendimento/manual, retirada e Salão.
  Testar a validade do pino até a saída do entregador (hoje expira em 6 h),
  mudança de endereço, retentativas, perda de rede e bairros limítrofes.
- Se a área não foi confirmada, explicar e permitir ajustar o ponto. Não
  cobrar nem mandar o pedido para uma casa suposta; oferecer retirada ou
  contato com o Atendimento se não for possível confirmar.
