# Worker faster-whisper — serviço separado (NÃO está em produção)

Transcrição local, sem chave e sem serviço pago. Acorda só com áudio,
um por vez, modelo quantizado int8, corta silêncio (VAD), descarrega e
dorme ocioso para não pagar memória parado no Railway.

**Nada aqui foi instalado nem baixado.** `faster-whisper` não existe no
ambiente atual (conferido 2026-12-31) e modelo pesado só baixa com
aprovação do Lucas, fora de produção, medindo antes de ligar.

## Arquivos

- `worker.py` — worker mínimo: JSON por linha (stdin/stdout), modelo sob
  demanda, int8, `vad_filter`, prompt de vocabulário da pizzaria, vigia
  de ociosidade que descarrega o modelo (`AUDIO_OCIOSO_SEG`, padrão 120s).
  Correções da auditoria 2026-12-31: allowlist de modelo (só `base`/`small`
  — `large-v3` é rejeitado sem carregar), limite de tamanho do áudio
  (6MB) e validação do base64 ANTES de carregar, `max_segundos` clampado
  a 120s e aplicado cortando o áudio decodificado ANTES do VAD/encode,
  `_ultimo_uso` marcado também em erro (modelo nunca fica preso carregado)
  e descarregar encerra o processo ocioso por padrão
  (`AUDIO_ENCERRAR_AO_DESCARREGAR=1`) — memória zero de verdade; quem
  supervisiona sobe de novo no próximo áudio. Comando
  `{"comando": "descarregar"}` solta o modelo na hora.
- `test_worker.py` — testes sem a biblioteca (modelo fake injetado):
  `python3 -m unittest test_worker -v`

## Como testar com áudios reais (fora de produção, com aprovação)

1. Ambiente isolado (venv local ou serviço Railway separado de teste,
   nunca o de produção): `pip install faster-whisper` (traz ctranslate2;
   o modelo baixa na primeira carga — tamanhos aproximados em disco:
   tiny ~75MB, base ~145MB, small ~488MB; int8 usa menos memória).
2. Juntar 20–30 áudios reais anonimizados de clientes (com permissão):
   pedido normal, "desisti/cancela", dúvida de demora, rua/barulho,
   áudio longo, áudio da atendente. Anotar a transcrição correta de cada
   um (gabarito) numa planilha simples.
3. Rodar cada áudio no worker com `modelo: "base"` e repetir os incertos
   com `"small"`. Medir por áudio: acerto das palavras que decidem
   (desisti/cancela/atendente/produto), tempo (`tempo_ms`), memória
   (`memoria_mb`, RSS do processo) e confiança.
4. Critério sugerido para ligar: palavras de decisão certas em ≥ 95% dos
   áudios, tempo médio menor que a duração do áudio, memória do modelo
   leve abaixo de 1GB. Se `base` não passar, testar `small` como leve.
5. Custo Railway: só o tempo com modelo carregado conta
   (`segundosCarregadoAcumulados` em `../../workerCicloVida.ts` +
   `custoMemoriaCarregada` em `../../metricas.ts`). Multiplicar GB-hora
   pelo preço vigente do Railway na época — não usar preço chutado.
   Custo por áudio continua zero (sem API paga).
6. Compartilhar entre clientes no futuro: o mesmo worker atende várias
   lojas pela fila (um por vez); custo de memória divide entre elas.

## Protocolo

Pedido (uma linha JSON):
`{"audio_base64": "...", "modelo": "base", "prompt": "...", "max_segundos": 120}`

Resposta: `{"ok": true, "texto": "...", "confianca": 0.87, "modelo": "base",
"duracao_audio_seg": 12.3, "duracao_util_seg": 8.1, "tempo_ms": 1234,
"memoria_mb": 410.0}` — ou `{"ok": false, "erro": "..."}`.
Quem decide o caminho (não-entendeu, modelo maior, atendente com link)
é o TypeScript em `../../resultado.ts`, nunca o worker.
