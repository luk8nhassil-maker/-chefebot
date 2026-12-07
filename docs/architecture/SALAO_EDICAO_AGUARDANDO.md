# Edição de comanda registrada, ainda aguardando

A candidata tem API e interface integradas, desligadas por padrão.
`CHEFEBOT_SALAO_EDICAO_OFICIAL=1` habilita o botão no terminal autenticado do
Salão; nunca o habilita em Vercel Preview. Pilotos isolados exigem Redis
descartável e itens fictícios; não usar credenciais de pagamento, impressão,
WhatsApp ou banco da loja.

Com a flag ligada, a comanda aguarda o clique do atendente antes de ir à
cozinha. O painel não inicia nem imprime por polling; o servidor também
recusa o pedido silencioso de uma aba antiga, sem o status que o
atendente viu. O clique e seu direito único de imprimir são preservados.
Com a flag desligada, o comportamento automático anterior não muda.

## Comportamento

- Em **Aguardando**, uma rodada registrada com pedido oficial ainda novo,
  conta aberta, snapshot íntegro e nenhum preparo/pagamento pode ser editada.
- É o mesmo seletor de produtos e a mesma comanda. Itens podem ser removidos,
  substituídos ou adicionados. É preciso manter pelo menos um item no pedido.
- A lista original, inteira, permanece até confirmar. Sair ou deixar expirar
  a sessão não salva o rascunho local. Depois que a cozinha aceitou, só se
  pode adicionar um novo lote pelo fluxo existente.
- Confirmar não cria pedido, não repete aviso, Pix ou impressão, e não muda
  identidade, número, mesa, data ou observação já registrada.
- Itens com identidade e quantidade originais preservam o preço do snapshot
  oficial. Produto novo, substituído ou com quantidade alterada usa o preço
  atualizado do servidor. O preço vindo do navegador não é autoridade.
- Duas janelas competem: se a primeira reservar, o painel não inicia
  preparo; se o painel iniciar antes, o editor não abre. Depois de salvar,
  a cozinha recebe os itens novos. A expiração normal da reserva é 90s.
- Resposta perdida: repetir mesma intenção e token, não montar outra
  confirmação. O recibo de commit dura 24h e não repete alteração. Depois
  disso, recarregar a comanda para ler o estado oficial; não insistir em
  um pedido antigo. Se a autenticação expirar no meio, abrir outra sessão.
- Comandas antigas sem snapshot estruturado continuam utilizáveis, mas não
  são candidatas à edição oficial. Não converter texto de bilhete em preço.

## Concorrência e preço

A ordem de mutexes do editor é conta → pedidos globais → comandas. O
aceite da cozinha usa pedido individual → pedidos globais. Não se adquire
conta sob o lock global. A precificação não segura mutex; ao gravar,
a API compara novamente o vínculo, os snapshots e o conteúdo original.
A reserva está ligada ao cookie autenticado e a um identificador aleatório
da aba. O orçamento e a liberação da sessão conferem propriedade no Redis.

`salaoLeaseOficialAtomico.ts` e `salaoEdicaoOficialAtomica.ts` verificam
posse, revisão, expiração pelo Redis, ausência de preparo/claim, conta
aberta e vínculo único. A edição grava pedido, rodada, revisão e recibo
juntos. A aceitação da cozinha confere a reserva na mesma execução que
grava status e claim de impressão. Retorno manual a **Novo** não reabre a
edição se o histórico do preparo/claim já existe.

Os escritores de pedidos (criação, mutação comum, cartão do atendente e
atribuição de entregador), comandas (itens, identificação, status, entre
outros) e a migração com rollback agora conferem os respectivos tokens na
escrita. A migração muda os dois arrays em uma só execução.
Impressão física não foi validada: se o preparo foi confirmado, mas a
resposta se perdeu, conferir se saiu um bilhete e só então reimprimir.

## Ensaios

- `scripts/qa/verificar-edicao-oficial-salao.py` e
  `scripts/qa/verificar-escritores-salao.py`: Lua executado em Redis real
  descartável, incluindo exclusão/rollback e escritores vencidos.
- `vitest.pedidos-fencing-redis.config.mts`: backend com Redis descartável
  local (HTTP). Exige flag `CHEFEBOT_TEST_FENCING_REDIS=1` e token reservado
  a testes. Simula dois terminais, os dois vencedores, preço original após
  aumentar catálogo, preço novo após adicionar, lease vencido e retry.
- `src/app/salao/page.test.tsx`: catálogo/UX, retirada do último item ainda
  como rascunho, voltar à comanda e confirmação incerta sem duplicidade.

Nada disso executa cobrança, mensagem, impressão física ou pedido de verdade.
