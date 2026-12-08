# Validação controlada: reserva de entregas

- Os novos fluxos exigem as flags server-only `CHEFE_COZINHA_RESERVA=1` e `CHEFE_COZINHA_RESERVA_ENTREGADORES` (IDs explícitos, não telefones). O mapa interno exige `CHEFE_MAPA_ATENDIMENTO=1`. Sem flags, mantenha o fluxo corrente. Não use IDs reais nem dados de produção na integração de CI.
- No ambiente isolado, faça entrar um bilhete de entrega na cozinha, consulte com dois logins fictícios autorizados, confirme que só um reserva, que o restaurante continua em preparo e que não há mensagem ao reservar. Na saída, valide a outbox de teste e a atualização do mapa interno; sem rota ou com GPS vencido o ponto do entregador não pode aparecer.
- A resposta anterior à reserva não deve ter telefone, coordenadas nem dados de pagamento. O mapa do atendimento não deve fornecer dados pessoais nem ser acessível a clientes.
- As taxas exibidas são as taxas dos pedidos com histórico disponível, não dinheiro repassado ao entregador.
- O mapa interno reutiliza as vias públicas do recorte validado no piloto de Alto Alegre; atribuição visível ao OpenStreetMap. A linha vem do grafo local. Se não houver rota, não desenhar um atalho em linha reta.
- Antes de ativar na loja: validar GPS no celular, sincronização com outro aparelho e notificação com destinatário de teste autorizado. Não usar o ambiente do cliente para preparar o teste. O visual 3D interativo do piloto ainda não é parte deste candidato.
