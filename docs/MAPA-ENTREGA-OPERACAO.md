# Editor de bairros e taxas

Abra **Pedidos → Mapa de entrega** com sessão do Atendimento. O editor usa os mesmos comandos do piloto. Salvar rascunho, testar uma taxa e restaurar uma cópia não alteram o que o cliente recebe. Publicar uma área/lote atualiza o mapa usado para os próximos pedidos, após validar contornos, divisas, nomes e taxas. Pedidos e tentativas de Pix já gravados conservam os valores anteriores.

## Base inicial da migração

- Os contornos aprovados do piloto foram conferidos na revisão 955. O catálogo da loja continua sendo a fonte das taxas existentes que não foram redefinidas por uma publicação. As três áreas novas têm taxas da versão ativa do piloto: Piçarreira da Caxuxa (R$ 10), Urucuzal (R$ 20) e Povoado São José (R$ 30).
- Santo Antônio e Próximo ao Posto Recreio continuam como bairros do catálogo sem contorno publicado no mapa da loja. A área que o piloto guardava como Posto Recreio e exibia como “Santos Antônio” não foi importada até confirmar a identidade.
- Não foram importados pontos de teste, credenciais, pedidos, histórico de clientes ou cópias antigas do piloto. Rascunhos do editor anterior da própria loja são lidos sem excluir o conteúdo original.
- O link do cliente e o checkout consultam o mesmo mapa publicado. O checkout conserva o bairro escolhido por nome e pede nova conferência se a taxa mudou. A entrega já iniciada não precisa de nova confirmação do cliente por causa desta versão.

## Conferência e volta

Teste os pontos internos e de divisa e confirme os valores com o Atendimento. Para recuperar uma área, restaure uma versão como **rascunho**, revise o efeito e publique. Antes de inverter uma publicação, confirme que o novo contorno não ocupa área de um bairro vizinho. Nunca use um pedido ou cobrança real para verificar uma publicação.
