# Imagem opcional no ajuste do pino

- Fonte: [INPE/Brazil Data Cube, CBERS-4A/WPM, cena de 29/08/2026](https://data.inpe.br/bdc/stac/v1/collections/CB4A-WPM-PCA-FUSED-1/items/CBERS4A_WPM_PCA_RGB321_20260829_205_118).
- Licença: [Creative Commons Atribuição 4.0](https://creativecommons.org/licenses/by/4.0/), indicada pela [coleção do INPE](https://data.inpe.br/bdc/stac/v1/collections/CB4A-WPM-PCA-FUSED-1).
- Derivação: recorte, reprojeção para EPSG:4326 e conversão para WebP da cena pública; bbox em graus: oeste −44,480, sul −4,237, leste −44,424, norte −4,185. A imagem é histórica, não em tempo real. O recorte e o mapa normal usam a mesma transformação de coordenadas do seletor.
- O arquivo fica no próprio site e é carregado sob demanda. Não há chave, conta, envio do GPS para um fornecedor de mapa, validação geográfica sobre a fotografia nem alteração da taxa. Fora do recorte ou em caso de erro na imagem, o mapa normal permanece disponível com aviso. A confirmação do endereço continua exigindo “Usar este ponto”.

## Rótulos e zoom
Sobre a foto, os nomes de vias e números disponíveis são da API pública do
[OpenStreetMap](https://api.openstreetmap.org/api/0.6/map?bbox=-44.480,-4.237,-44.424,-4.185)
(recorte coletado em 08/12/2026, contribuições sob ODbL 1.0). Os quatro rótulos
de bairros são os mesmos do mapa normal. Não usamos endereços do cadastro de
clientes nem adivinhamos números ausentes. Para regenerar:
`python src/lib/rotasLocais/import_rotulos_cliente.py recorte.osm public/mapa-alto-alegre-localizacao.svg src/app/cardapio/rotulos-alto-alegre.json`.
Rótulos menores aparecem ao aproximar; não participam da validação de endereços.
O zoom de até 8× ajuda a ajustar o pino, mas não aumenta a resolução da foto.
A miniatura do seletor é um recorte reduzido da mesma imagem INPE; o crédito fica visível desde a abertura.
