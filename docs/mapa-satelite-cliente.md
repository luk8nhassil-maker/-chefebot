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

## Contorno e detalhe urbano

O modo satélite desenha as mesmas vias públicas já mapeadas em
`mapa-alto-alegre-localizacao.svg` (atribuídas a © OpenStreetMap). As linhas
não medem a largura da rua e não fazem parte da validação do endereço.

Um recorte da mesma cena do INPE mantém a resolução nativa de cerca de 2 m
em 25 blocos de 467 × 445 px sobre a área urbana (oeste −44,474, sul −4,230,
leste −44,432, norte −4,190). Só buscamos os blocos visíveis no zoom a
partir de 4,5×, após 180 ms de gesto estabilizado. Os arquivos são WebP no
próprio site; até quatro podem ser visíveis. A imagem geral continua por
baixo e cobre ponto fora da grade e falha de arquivo. Sem mapa de terceiros,
API ou envio do GPS. Mesmo na fonte nativa, não é possível confiar na foto
para reconhecer números, portões ou todos os telhados.

Para reproduzir, reprojete a cena TIFF original com `gdalwarp -ovr NONE
-t_srs EPSG:4326 -te -44.474 -4.230 -44.432 -4.190 -ts 2335 2225 -r bilinear`.
Exporte em PNG e divida sem redimensionar em uma grade de cinco por cinco,
com origem no canto superior esquerdo. Nomeie `linha-coluna.webp`, contando de
zero, na pasta `public/mapa-alto-alegre-detalhe-20260829`. Use qualidade WebP
de até 86, reduzindo somente se o bloco exceder 60 KiB.

Os cinco nomes de bairros desenhados no mapa normal e sobre o Satélite
(Centro, DR, Residencial Ville, Santa Luzia e Tucum) usam posições dentro da área reconhecida
pelo mesmo mapa de entrega. Testes verificam cada posição contra o pino.
Isso só altera os rótulos, não define nem altera divisas ou taxas.
