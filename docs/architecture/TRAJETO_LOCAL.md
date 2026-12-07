# Trajeto local do ChefeBot

## Referências que norteiam o recorte

- [Motor de rotas da Uber](https://www.uber.com/us/en/blog/engineering-routing-engine/): separar mapa viário, encaixe do GPS nas ruas e previsões de tempo. O desenho em ruas mapeadas não prova trânsito nem tempo de chegada.
- [DeepETA](https://www.uber.com/us/en/blog/deepeta-how-uber-predicts-arrival-times/) e [previsões de tráfego](https://www.uber.com/us/en/blog/scaling-real-time-traffic/): a Uber usa histórico e sinais em tempo real em escala global. Isso não se transfere para uma operação local sem dados suficientes. Não mostramos uma ETA inventada.
- [H3](https://www.uber.com/us/en/blog/h3/): vale avaliar quando houver muitas corridas em várias áreas. Não é motor de rota e não substitui o limite nem a tarifa de um bairro.
- [OSRM](https://github.com/Project-OSRM/osrm-backend) e [Valhalla](https://github.com/valhalla/valhalla): ambos úteis para comparar rotas de OpenStreetMap. Não depender dos servidores de demonstração nem subir novos serviços nesta etapa. Se a expansão pedir instruções detalhadas e outro modo de transporte, comparar motores com rotas reais de moto e custos medidos.

## Decisão desta etapa

- Separar **autorização e estado da entrega** (ChefeBot), **posição recente** (mesma sessão do motoboy já publicada), **pino opcional** (chave do próprio pedido e validade de seis horas) e **cálculo de caminho** (dispositivo, grafo estático de Alto Alegre carregado sob demanda).
- A loja continua aceitando endereço escrito. A pessoa primeiro visualiza o ponto e depois opta por confirmar. O ponto só vale para o mesmo bairro do pedido, não define tarifa, e a ligação fica inválida se a revisão/endereço mudar. Salão, retirada, pedidos em edição e pedidos já em saída não permitem gravar pino. Não reutiliza GPS/consentimento de Analytics ou do mapa colaborativo.
- Reaproveitar o motor e a base geográfica já testados no piloto. Publicar os avisos/atribuição [OpenStreetMap/ODbL](https://www.openstreetmap.org/copyright). O recorte viário é estático; encerrada a entrega ou vencida a amostra, o cliente não recebe geolocalização. Sem rua válida, não desenhar linha reta como se fosse caminho.
- Sem novo banco, fila, serviço de mapas, roteamento pago ou modelo de IA. A posição só é enviada com amostra recente, a cada quatro segundos no máximo; se o motoboy estiver parado, só uma amostra nova a cada doze segundos. Ignora a aba oculta. Em simulação com um callback por segundo e ponto parado, são cinco envios em um minuto. Não é medida de economia da fatura.
- Início/retomada entrega o pino ao motoboy autorizado uma única vez, sem leitura adicional a cada ping do lado dele. Na tela do cliente, as leituras continuam subordinadas à autorização do GPS e ao estado da entrega.
