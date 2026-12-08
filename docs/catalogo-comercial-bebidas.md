# Gestão comercial de bebidas (preparada, desligada por padrão)

A opção **Gerenciar bebidas** fica em Cardápio e no editor administrativo
somente quando `CHEFEBOT_BEBIDAS_COMERCIAIS=1`. O servidor restringe leitura e
escrita a admin e dev autenticados, mesmo que alguém acesse o endereço
diretamente. Estoque e ingredientes permanecem com seus controles e papéis
atuais. Não é necessário alterar as credenciais atuais da loja.

## Escopo e invariantes

- Cadastro de novas bebidas com ID aleatório estável, preço em centavos e
  nome comercial fixo. O mesmo nome não pode ser cadastrado novamente,
  inclusive se o registro anterior estiver arquivado.
- Edição de preço de bebidas oficiais e novas, com revisão concorrente
  conferida no momento da gravação e auditoria limitada a 500 resultados.
- Arquivamento reversível de bebidas novas. Não apaga snapshots, pedidos
  confirmados nem identificação. Uma bebida vinculada a uma promoção ativa
  não pode ser arquivada sem antes remover esse vínculo. Uma bebida arquivada
  deixa de ser aceita em novos pedidos.
- Cliente, pedido manual, Salão, precificação de checkout e Pix, bot e
  precificação promocional usam a mesma projeção de bebidas. O editor legado
  não substitui essa tabela. As referências promocionais existentes de
  bebidas por nome não são migradas; o campo de nome é imutável por isso.
- A fonte comercial de pizzas, tamanhos, preços promocionais fixos e
  adicionais não muda. Arquivamento de bebidas oficiais permanece no controle
  de estoque enquanto houver resgates antigos vinculados ao nome. Não há
  alteração de categoria nem CRUD comercial nas demais categorias.
- Uma falha na leitura da projeção habilitada resulta em indisponibilidade;
  nunca volta silenciosamente ao preço anterior.

## Antes de ativar numa instalação

1. Deixe a flag desligada durante a publicação regular.
2. Em ambiente privado com Redis separado, confira o catálogo/Pix mock e o
   manual/Salão depois de editar um preço. Dê replay de um pedido antigo e
   confirme que mantém o total anterior.
3. Compare preços, nomes/aliases legados, disponibilidade, promoções e
   campanhas de brindes reais antes da ativação. Com a flag ativa, preços das
   bebidas oficiais também prevalecem nas entradas legadas equivalentes;
   preços já divergentes podem mudar nesses caminhos ao ativar a flag mesmo
   antes da primeira edição pelo painel.
4. Faça rollout coordenado: as funções de catálogo, checkout, edição, bot e
   promoções precisam rodar a mesma versão e a mesma configuração. Não misture
   uma versão habilitada com outra que ignora a nova tabela.
5. Rollback: desligar a flag volta à leitura anterior, sem apagar a tabela
   versionada. Isso também interrompe venda das bebidas cadastradas pela
   função nova; trate pedidos pendentes e referências administrativas antes de
   desligar após uso real.

Os testes de rota estão em `src/app/api/cardapio/bebidas-comerciais/route.test.ts`.
