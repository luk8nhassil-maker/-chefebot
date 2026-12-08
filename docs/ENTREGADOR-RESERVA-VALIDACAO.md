# Validação controlada: reserva de entregas

- Os novos fluxos exigem as flags server-only `CHEFE_COZINHA_RESERVA=1` e `CHEFE_COZINHA_RESERVA_ENTREGADORES` (IDs explícitos, não telefones). O mapa interno exige `CHEFE_MAPA_ATENDIMENTO=1`. Sem flags, mantenha o fluxo corrente. Não use IDs reais nem dados de produção na integração de CI.
- No ambiente isolado, faça entrar um bilhete de entrega na cozinha, consulte com dois logins fictícios autorizados, confirme que só um reserva, que o restaurante continua em preparo e que não há mensagem ao reservar. Na saída, valide a outbox de teste e a atualização do mapa interno; sem rota ou com GPS vencido o ponto do entregador não pode aparecer.
- A resposta anterior à reserva não deve ter telefone, coordenadas nem dados de pagamento. O mapa do atendimento não deve fornecer dados pessoais nem ser acessível a clientes.
- As taxas exibidas são as taxas dos pedidos com histórico disponível, não dinheiro repassado ao entregador.
- O mapa interno reutiliza as vias públicas do recorte validado no piloto de Alto Alegre; atribuição visível ao OpenStreetMap. A linha vem do grafo local. Se não houver rota, não desenhar um atalho em linha reta.
- Antes de ativar na loja: validar GPS no celular, sincronização com outro aparelho e notificação com destinatário de teste autorizado. Não usar o ambiente do cliente para preparar o teste. A entrega na rua é a última validação operacional, depois de conferir o fluxo em ambiente isolado.

### Camada do piloto — recorte de Alto Alegre

- A camada visual usa a paleta aprovada no piloto Chefe Rota Privada (aa81a8f) e a mesma versão do MapLibre (5.17.0), instalada por dependência fixa e carregada somente nos mapas de navegação/rastreio.
- A geometria pública reproduz o recorte OSM do piloto (OpenStreetMap, ODbL, consulta de 08/12/2026). Guarda somente feições de ruas, água, construções, bosques e árvores, e os atributos de estilo. Não porta limites de área, pedidos, posições nem rotas simuladas.
- A fonte do GPS, o grafo local, as telas e as ações de iniciar/concluir não mudam. A alternância 2D/3D mexe só na inclinação dentro do recorte. Fora dele ou sem WebGL, funciona o mapa anterior.

### “Vai comigo” sem pino

- Um bilhete elegível, sem pino e sem entregador, exibe somente o número e o botão de saída manual. Não há leitura antecipada de dados do cliente nem criação de sessão GPS.
- A confirmação passa pelo mesmo controle de acesso e trava do pedido. Salva a saída no Atendimento e põe um aviso sem link na fila existente do WhatsApp. Repetir não duplica o aviso.
- A entrega manual fica fora da sequência de rotas e do mapa. Pode ser concluída pelo próprio entregador, sem interromper outra rota guiada. Se for desfeita, uma nova confirmação explícita fica disponível; a confirmação anterior não vale novamente.
