# Arquivo privado de bilhetes

O cron diário vigente guarda um resumo visual dos bilhetes entregues ou cancelados antes de retirar pedidos antigos da fila operacional. Se a gravação falha, a origem continua disponível. O cron e sua frequência não mudam; a antiga rota de limpeza passa pela mesma regra.

A chave de armazenamento usa HMAC sobre o ID exato da conta. Somente pedidos legados sem ID usam o telefone canônico e verificado. Hashes distintos preservam essa precedência. Sem nome, telefone, endereço, bairro, tokens Pix, notas ou GPS. O resumo não é uma nota fiscal.

`BILHETES_ARQUIVO_SECRET` é a chave dedicada; se ausente, usa-se `AUTH_SECRET` configurado (sem padrão de desenvolvimento). A chave ativa precisa permanecer igual para ler os registros já salvos. Se o arquivo começou usando `AUTH_SECRET`, manter a mesma chave ou migrar o arquivo com planejamento antes de ativar outra chave ou trocar o segredo. Não rotacionar silenciosamente. Sem chave, os pedidos identificáveis permanecem na origem e a API não apresenta histórico parcial como completo.

A lista mescla o arquivo e os pedidos ainda na operação, sem alterar os componentes de papel. Pedidos já removidos antes dessa mudança não são reconstruídos pelo extrato financeiro ou por suposição de identidade; só poderiam ser recuperados por migração específica de fonte autorizada com a ordem e a identidade verificáveis.
