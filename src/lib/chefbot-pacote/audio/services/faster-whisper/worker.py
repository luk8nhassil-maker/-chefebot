#!/usr/bin/env python3
"""Worker faster-whisper isolado do ChefBot (área 3/12 — Áudio).

Serviço separado, FORA da produção. Sem chave, sem serviço pago.
- Carrega o modelo sob demanda (só quando chega áudio), quantizado int8.
- Um áudio por vez (lock).
- Corta silêncio com o VAD embutido do faster-whisper (Silero).
- Descarrega o modelo e dorme depois de ocioso (não paga memória parado).
- Protocolo: JSON por linha no stdin/stdout, para testar sem HTTP.

Pedido:  {"audio_base64": "...", "modelo": "base", "prompt": "...",
          "max_segundos": 120}
         {"comando": "descarregar"}  -> solta o modelo já
Resposta: {"ok": true, "texto": "...", "confianca": 0.0-1.0,
           "modelo": "base", "duracao_audio_seg": 12.3,
           "duracao_util_seg": 8.1, "tempo_ms": 1234,
           "memoria_mb": 400.0}
Erro:     {"ok": false, "erro": "descricao_curta"}

Correções da auditoria 2026-12-31 (item 3):
- Validação ANTES de carregar: allowlist de modelo (só base/small),
  limite de tamanho do base64/bytes, max_segundos clampado ao teto.
  Pedido inválido nunca baixa/carrega modelo.
- _ultimo_uso é marcado na carga e em TODA tentativa (sucesso ou erro):
  modelo carregado sempre descarrega depois do ocioso, nunca fica
  pagando memória parado por causa de um erro.
- O teto max_segundos vale ANTES do processamento pesado: o áudio é
  decodificado (faster_whisper.decode_audio) e cortado no teto antes de
  VAD/encode — áudio de 10 min não gasta 10 min de modelo.
- Descarregar faz gc + malloc_trim e, com AUDIO_ENCERRAR_AO_DESCARREGAR=1
  (padrão no main), ENCERRA o processo ocioso: memória zero de verdade,
  sem depender do RSS voltar sozinho. Quem supervisiona (ciclo de vida
  TS) sobe o processo de novo no próximo áudio.

Correções da reauditoria 2026-12-31 (itens A e B):
- A: o vigia encerra o processo AINDA DENTRO do lock. Antes ele soltava
  o lock e só depois chamava os._exit(0): pedido novo podia pegar o lock
  liberado, começar a transcrever e morrer no meio, sem resposta. Agora
  pedido novo nunca começa a transcrever num processo que está saindo;
  ele espera no lock e o supervisor (que vê o processo morrer sem
  resposta para aquele pedido) reenvia no processo novo.
- B: o comando {"comando": "descarregar"} também encerra o processo
  quando encerrar_ao_descarregar está ligado (antes só soltava o modelo
  e o vigia nunca encerrava depois, pois exige modelo carregado — o
  "dormindo = sem processo" do ciclo TS era mentira). O comando RESPONDE
  antes de sair: processar devolve {"descarregado": true,
  "encerrando": true} e marca a saída pendente; quem chama escreve a
  resposta e então chama encerrar_se_pendente() (o main já faz isso).

Correção da reauditoria 2 (item F, mesma classe do B): erro de carga
(biblioteca ausente/OOM/download) ou só pedidos inválidos também não
deixam o processo vivo sem modelo para sempre. O worker marca a última
atividade (subida, toda tentativa — válida, inválida ou com erro de
carga — e JSON inválido no main) e o vigia encerra SEM modelo após o
ocioso desde a última atividade, dentro do lock igual ao item A. Com
AUDIO_ENCERRAR_AO_DESCARREGAR=0 continua opt-out: sem modelo o vigia
não encerra (processo fica de propósito). Pedido que chega com a saída
já pendente/encerrada não recarrega o modelo: responde
worker_encerrando e o supervisor reenvia no processo novo.

A importação do faster_whisper é preguiçosa: sem a biblioteca instalada,
as funções puras e os testes (test_worker.py) rodam mesmo assim.
NÃO instalar/baixar modelo sem aprovação — ver README.md.
"""

import base64
import binascii
import gc
import json
import math
import os
import sys
import tempfile
import threading
import time

PROMPT_PADRAO = (
    "Conversa de WhatsApp com uma pizzaria, em português do Brasil. "
    "O cliente pode falar: desisti, desistir, cancela, cancelar, "
    "não quero mais, não precisa mais, atendente, cadê meu pedido, "
    "tá demorando. Produtos e palavras comuns: pizza, calabresa, "
    "mussarela, portuguesa, frango com catupiry, quatro queijos, "
    "borda recheada, metade, tamanho família, refrigerante, suco, "
    "entrega, retirada, endereço, bairro, cardápio, promoção."
)

def _ocioso_do_ambiente():
    """AUDIO_OCIOSO_SEG são: inválido/NaN/inf/<=0 volta ao padrão 120.

    Antes, AUDIO_OCIOSO_SEG=abc derrubava o import (processo nem subia)
    e -5 era aceito (vigia encerrando na hora / nunca, conforme o sinal).
    """
    bruto = os.environ.get("AUDIO_OCIOSO_SEG", "120")
    try:
        valor = float(bruto)
    except (TypeError, ValueError):
        return 120.0
    if not math.isfinite(valor) or valor <= 0:
        return 120.0
    return valor


OCIOSO_PARA_DORMIR_SEG = _ocioso_do_ambiente()

# Allowlist dura: nada de large-v3/medium baixando/carregando por pedido.
MODELOS_PERMITIDOS = ("base", "small")
MODELO_PADRAO = os.environ.get("AUDIO_MODELO", "base")
if MODELO_PADRAO not in MODELOS_PERMITIDOS:
    MODELO_PADRAO = "base"

# Limites (áudio de WhatsApp de até 120s cabe folgado).
MAX_AUDIO_BYTES = 6 * 1024 * 1024
MAX_AUDIO_BASE64_CHARS = (MAX_AUDIO_BYTES * 4 // 3) + 1024
TETO_MAX_SEGUNDOS = 120.0
MAX_PROMPT_CHARS = 2000
TAXA_AMOSTRAGEM = 16000  # Hz, padrão do Whisper


# ---------- funções puras (testáveis sem faster-whisper) ----------

def agregar_confianca(segmentos):
    """Confiança 0..1 a partir dos segmentos do faster-whisper.

    Cada segmento traz avg_logprob (<=0) e no_speech_prob (0..1).
    Pondera pela duração do segmento. Valores inválidos (NaN/inf) são
    tratados como confiança zero do segmento, nunca propagados.
    """
    total = 0.0
    soma = 0.0
    for seg in segmentos:
        try:
            inicio = float(seg.get("start", 0))
            fim = float(seg.get("end", 0))
            avg_logprob = float(seg.get("avg_logprob", -1.0))
            no_speech = float(seg.get("no_speech_prob", 0.0))
        except (TypeError, ValueError):
            continue
        if not all(math.isfinite(v) for v in (inicio, fim, avg_logprob, no_speech)):
            continue
        duracao = max(0.0, fim - inicio)
        if duracao == 0:
            continue
        prob_fala = math.exp(max(-10.0, min(0.0, avg_logprob)))
        prob_fala *= 1.0 - max(0.0, min(1.0, no_speech))
        soma += prob_fala * duracao
        total += duracao
    if total == 0:
        return 0.0
    return max(0.0, min(1.0, soma / total))


def duracao_util(segmentos):
    """Segundos com fala (após o corte de silêncio do VAD)."""
    total = 0.0
    for s in segmentos:
        try:
            inicio = float(s.get("start", 0))
            fim = float(s.get("end", 0))
        except (TypeError, ValueError):
            continue
        if math.isfinite(inicio) and math.isfinite(fim):
            total += max(0.0, fim - inicio)
    return total


def deve_descarregar(ultimo_uso_em, agora, ocioso_seg=OCIOSO_PARA_DORMIR_SEG):
    """True se o modelo está carregado e ocioso além do limite."""
    if ultimo_uso_em is None:
        return False
    return (agora - ultimo_uso_em) >= ocioso_seg


def _numero_finito(valor, padrao=0.0):
    try:
        numero = float(valor)
    except (TypeError, ValueError):
        return padrao
    return numero if math.isfinite(numero) else padrao


def montar_pedido_resposta(texto, segmentos, modelo, duracao_audio, tempo_ms, memoria_mb):
    # NaN/Infinity nunca entram na resposta: json.dumps geraria NaN/
    # Infinity, que o JSON.parse do TS rejeita (menor da reauditoria 2).
    memoria = _numero_finito(memoria_mb, 0.0)
    return {
        "ok": True,
        "texto": texto.strip() if isinstance(texto, str) else "",
        "confianca": round(agregar_confianca(segmentos), 4),
        "modelo": modelo,
        "duracao_audio_seg": round(max(0.0, _numero_finito(duracao_audio)), 2),
        "duracao_util_seg": round(duracao_util(segmentos), 2),
        "tempo_ms": int(max(0.0, _numero_finito(tempo_ms))),
        "memoria_mb": round(memoria, 1) if memoria > 0 else None,
    }


def linha_json(resposta):
    """Uma linha JSON válida sempre (allow_nan=False + fallback)."""
    try:
        return json.dumps(resposta, ensure_ascii=False, allow_nan=False)
    except (TypeError, ValueError):
        return json.dumps(
            {"ok": False, "erro": "resposta_invalida"}, ensure_ascii=False)


def memoria_processo_mb():
    """RSS do processo em MB (Linux /proc; None onde não der)."""
    try:
        with open("/proc/self/status", encoding="utf-8") as arq:
            for linha in arq:
                if linha.startswith("VmRSS:"):
                    return int(linha.split()[1]) / 1024.0
    except (OSError, ValueError, IndexError):
        return None
    return None


def validar_pedido(pedido):
    """Valida o pedido ANTES de qualquer carga de modelo.

    Devolve (modelo, max_segundos, audio_bytes, prompt).
    Levanta ValueError com motivo curto se inválido — quem chama responde
    {"ok": false} sem ter baixado/carregado nada.
    """
    if not isinstance(pedido, dict):
        raise ValueError("pedido_invalido")

    modelo = pedido.get("modelo") or MODELO_PADRAO
    if modelo not in MODELOS_PERMITIDOS:
        raise ValueError(f"modelo_nao_permitido:{modelo}")

    bruto = pedido.get("max_segundos")
    if bruto is None:
        max_segundos = TETO_MAX_SEGUNDOS
    else:
        try:
            max_segundos = float(bruto)
        except (TypeError, ValueError):
            raise ValueError("max_segundos_invalido")
        if not math.isfinite(max_segundos) or max_segundos <= 0:
            raise ValueError("max_segundos_invalido")
        max_segundos = min(max_segundos, TETO_MAX_SEGUNDOS)

    audio_base64 = pedido.get("audio_base64")
    if not isinstance(audio_base64, str) or not audio_base64:
        raise ValueError("audio_base64_ausente")
    if len(audio_base64) > MAX_AUDIO_BASE64_CHARS + 128:
        raise ValueError("audio_grande_demais")
    bruto = audio_base64.strip()
    if bruto[:5].lower() == "data:":
        # data:audio/ogg;codecs=opus;base64,... (mesma regra do TS)
        cabecalho, _, resto = bruto.partition(",")
        if cabecalho.lower().endswith(";base64"):
            bruto = resto
    limpo = "".join(bruto.split())  # quebra de linha não muda o áudio
    if len(limpo) > MAX_AUDIO_BASE64_CHARS:
        raise ValueError("audio_grande_demais")
    try:
        audio = base64.b64decode(limpo, validate=True)
    except (binascii.Error, ValueError):
        raise ValueError("base64_invalido")
    if not audio:
        raise ValueError("audio_vazio")
    if len(audio) > MAX_AUDIO_BYTES:
        raise ValueError("audio_grande_demais")

    prompt = pedido.get("prompt") or PROMPT_PADRAO
    if not isinstance(prompt, str):
        prompt = PROMPT_PADRAO
    prompt = prompt[:MAX_PROMPT_CHARS]

    return modelo, max_segundos, audio, prompt


def cortar_no_teto(amostras, max_segundos, taxa=TAXA_AMOSTRAGEM):
    """Corta as amostras decodificadas no teto ANTES do VAD/encode.

    Devolve (amostras_cortadas, duracao_original_seg, foi_cortado).
    """
    total = len(amostras)
    duracao_original = total / float(taxa) if taxa else 0.0
    limite = int(max_segundos * taxa)
    if total <= limite:
        return amostras, duracao_original, False
    return amostras[:limite], duracao_original, True


def _devolver_memoria_ao_so():
    """gc + malloc_trim (Linux): tenta devolver o RSS ao sistema."""
    gc.collect()
    try:
        import ctypes

        ctypes.CDLL("libc.so.6").malloc_trim(0)
    except Exception:
        pass  # fora do Linux/glibc: o encerramento do processo resolve


# ---------- worker com modelo sob demanda ----------

class WorkerTranscricao:
    def __init__(self, fabrica_modelo=None, encerrar_ao_descarregar=False,
                 vigiar=True, encerrar_processo=None):
        self._modelo = None
        self._nome_modelo = None
        self._lock = threading.Lock()  # um áudio por vez
        self._ultimo_uso = None
        # Item F: última atividade do PROCESSO (subida ou tentativa,
        # mesmo inválida/com erro de carga e sem modelo). É o relógio
        # que o vigia usa para encerrar processo vivo sem modelo.
        self._ultima_atividade = time.time()
        # Encerramento já disparado (vigia/comando): nunca recarregar
        # modelo nem encerrar duas vezes (nos testes o fake não mata).
        self._encerrado = False
        # Injetável p/ teste sem faster-whisper; None = import preguiçoso.
        self._fabrica_modelo = fabrica_modelo
        self._encerrar_ao_descarregar = encerrar_ao_descarregar
        # Injetável p/ teste (não matar o processo de teste); o padrão é
        # sair de verdade. É chamado SEMPRE com o lock segurado (item A).
        self._encerrar_processo = encerrar_processo or (lambda: os._exit(0))
        # Comando descarregar com a flag ligada: responde primeiro, sai
        # depois via encerrar_se_pendente() (item B).
        self._encerrar_pendente = False
        if vigiar:
            self._vigia = threading.Thread(
                target=self._vigiar_ociosidade, daemon=True)
            self._vigia.start()

    def registrar_atividade(self):
        """Marca tentativa/uso agora (item F). O main chama p/ JSON
        inválido, que nem chega ao processar."""
        self._ultima_atividade = time.time()

    def _encerrar_agora(self):
        """Encerra 1x só. Chamar SEMPRE com o lock segurado (item A)."""
        if self._encerrado:
            return False
        self._encerrado = True
        self._encerrar_processo()
        return True

    def _carregar(self, nome_modelo):
        if self._encerrado or self._encerrar_pendente:
            raise RuntimeError("worker_encerrando")
        if nome_modelo not in MODELOS_PERMITIDOS:
            raise ValueError(f"modelo_nao_permitido:{nome_modelo}")
        if self._modelo is not None and self._nome_modelo == nome_modelo:
            return
        self._descarregar()
        if self._fabrica_modelo is not None:
            modelo = self._fabrica_modelo(nome_modelo)
        else:
            from faster_whisper import WhisperModel  # import preguiçoso

            # int8 = modelo compactado, leve de memória; CPU, sem GPU.
            modelo = WhisperModel(nome_modelo, device="cpu", compute_type="int8")
        self._modelo = modelo
        self._nome_modelo = nome_modelo
        # Invariante: modelo carregado => _ultimo_uso marcado. Mesmo se a
        # transcrição seguinte der erro, o vigia descarrega no ocioso.
        self._ultimo_uso = time.time()

    def _descarregar(self):
        self._modelo = None
        self._nome_modelo = None
        self._ultimo_uso = None
        _devolver_memoria_ao_so()

    def _verificar_ociosidade(self, agora=None):
        """Um passo do vigia. True se descarregou (e encerrou, se a flag).

        Item A: encerra AINDA DENTRO do lock — pedido novo não consegue
        começar a transcrever entre o descarregar e o sair. Ele fica
        esperando no lock; como o processo morre sem responder a ele, o
        supervisor reenvia esse áudio no processo novo (contrato do
        ciclo "dormindo" = sem processo, sobe de novo no próximo áudio).
        """
        agora = time.time() if agora is None else agora
        with self._lock:
            if self._encerrado:
                return False
            if self._modelo is None:
                # Item F: processo vivo SEM modelo (erro de carga, só
                # pedido inválido, ou nunca usado desde a subida) também
                # encerra após o ocioso — senão "dormindo" paga runtime
                # parado para sempre. Sem a flag é opt-out explícito
                # (AUDIO_ENCERRAR_AO_DESCARREGAR=0): fica vivo de
                # propósito e o vigia não faz nada.
                if not self._encerrar_ao_descarregar:
                    return False
                if self._ultima_atividade is None:
                    self._ultima_atividade = agora
                    return False
                if not deve_descarregar(self._ultima_atividade, agora):
                    return False
                self._descarregar()
                self._encerrar_agora()  # dentro do lock (item A)
                return True
            if not (
                self._ultimo_uso is None  # defensivo: não deveria acontecer
                or deve_descarregar(self._ultimo_uso, agora)
            ):
                return False
            self._descarregar()
            if self._encerrar_ao_descarregar:
                # Memória zero de verdade, sem soltar o lock antes.
                self._encerrar_agora()
            return True

    def _vigiar_ociosidade(self):
        # Dorme no máximo 5s, mas acompanha ocioso curto configurado
        # (ex.: 1s em teste não espera o ciclo de 5s para encerrar).
        intervalo = max(0.1, min(5.0, OCIOSO_PARA_DORMIR_SEG / 2))
        while True:
            time.sleep(intervalo)
            self._verificar_ociosidade()

    def encerrar_se_pendente(self):
        """Sai do processo se o comando descarregar pediu (item B).

        Chamar DEPOIS de escrever/flushar a resposta do comando. Encerra
        com o lock segurado, igual ao vigia (item A): nenhuma transcrição
        nova começa num processo que está saindo. Devolve True se saiu
        (nos testes, se o encerramento injetado foi chamado).
        """
        with self._lock:
            if not self._encerrar_pendente:
                return False
            self._encerrar_pendente = False
            return self._encerrar_agora()

    def processar(self, pedido):
        """Despacha comando ou transcrição. Erro vira {"ok": false}."""
        # Item F: toda tentativa conta como atividade (início e fim),
        # inclusive inválida e erro de carga sem modelo — o ocioso do
        # vigia conta da última tentativa, não da subida para sempre
        # nem nunca (que era o furo: sem modelo, _ultimo_uso=None).
        self.registrar_atividade()
        try:
            if isinstance(pedido, dict) and pedido.get("comando") == "descarregar":
                with self._lock:
                    self._descarregar()
                    # Item B: com a flag ligada, descarregar = processo
                    # morto (memória zero), igual ao vigia ocioso. A
                    # saída fica pendente para responder antes de sair.
                    if self._encerrar_ao_descarregar and not self._encerrado:
                        self._encerrar_pendente = True
                return {"ok": True, "descarregado": True,
                        "encerrando": self._encerrar_pendente or self._encerrado}
            if self._encerrado or self._encerrar_pendente:
                # Saída já decidida: não recarrega modelo num processo
                # que está morrendo; supervisor reenvia no processo novo.
                return {"ok": False, "erro": "worker_encerrando"}
            return self.transcrever(pedido)
        except Exception as exc:  # nunca derruba o loop; TS decide o caminho
            return {"ok": False, "erro": f"{type(exc).__name__}: {exc}"[:200]}
        finally:
            self.registrar_atividade()

    def transcrever(self, pedido):
        # 1) Validar TUDO antes de carregar: modelo, tamanho, base64, teto.
        nome_modelo, max_segundos, audio, prompt = validar_pedido(pedido)
        with self._lock:
            inicio = time.time()
            try:
                self._carregar(nome_modelo)
                segmentos, duracao_audio = self._transcrever_bytes(
                    audio, max_segundos, prompt)
            finally:
                # Sucesso OU erro: marca o uso para o vigia descarregar.
                # Erro de carga deixa _modelo=None (item F): quem conta
                # o ocioso aí é _ultima_atividade, marcada aqui dentro
                # do lock (o vigia não encerra entre o erro e a marca).
                if self._modelo is not None:
                    self._ultimo_uso = time.time()
                self.registrar_atividade()
            textos = [s["texto"] for s in segmentos]
            return montar_pedido_resposta(
                " ".join(textos),
                segmentos,
                nome_modelo,
                duracao_audio,
                (time.time() - inicio) * 1000,
                memoria_processo_mb(),
            )

    def _transcrever_bytes(self, audio, max_segundos, prompt):
        """Decodifica, corta no teto ANTES do modelo e transcreve."""
        entrada, duracao_original = self._preparar_entrada(audio, max_segundos)
        try:
            segmentos_iter, info = self._modelo.transcribe(
                entrada,
                language="pt",
                initial_prompt=prompt,
                vad_filter=True,  # corta silêncio (Silero VAD embutido)
                vad_parameters={"min_silence_duration_ms": 700},
                beam_size=1,  # rápido; qualidade vem do vocabulário
            )
            segmentos = []
            for seg in segmentos_iter:
                if seg.start > max_segundos:
                    break
                segmentos.append(
                    {
                        "start": seg.start,
                        "end": min(seg.end, max_segundos),
                        "avg_logprob": seg.avg_logprob,
                        "no_speech_prob": seg.no_speech_prob,
                        "texto": seg.text,
                    }
                )
            duracao = duracao_original
            if duracao is None:
                duracao = getattr(info, "duration", 0.0) or 0.0
            return segmentos, duracao
        finally:
            if isinstance(entrada, str):
                try:
                    os.unlink(entrada)
                except OSError:
                    pass

    def _preparar_entrada(self, audio, max_segundos):
        """Amostras cortadas no teto; fallback arquivo se decode indisponível.

        Devolve (entrada_para_transcribe, duracao_original_seg_ou_None).
        """
        with tempfile.NamedTemporaryFile(
            suffix=".ogg", delete=False) as tmp:
            tmp.write(audio)
            caminho = tmp.name
        try:
            from faster_whisper import decode_audio

            amostras = decode_audio(caminho, sampling_rate=TAXA_AMOSTRAGEM)
        except Exception:
            # Sem decode (biblioteca ausente/versão antiga/áudio ilegível
            # p/ o decoder): o transcribe pelo caminho tenta e erra lá se
            # for inválido; o teto de segmentos continua valendo, mas o
            # corte prévio não — registrar na medição real (README).
            return caminho, None
        os.unlink(caminho)
        cortadas, duracao_original, _ = cortar_no_teto(amostras, max_segundos)
        return cortadas, duracao_original


def main():
    encerrar = os.environ.get("AUDIO_ENCERRAR_AO_DESCARREGAR", "1") == "1"
    worker = WorkerTranscricao(encerrar_ao_descarregar=encerrar)
    for linha in sys.stdin:
        linha = linha.strip()
        if not linha:
            continue
        try:
            pedido = json.loads(linha)
        except Exception as exc:
            # Pedido inválido também é atividade (item F): o ocioso
            # conta dele, e depois o vigia encerra o processo sem modelo.
            worker.registrar_atividade()
            resposta = {"ok": False, "erro": f"{type(exc).__name__}: {exc}"[:200]}
        else:
            resposta = worker.processar(pedido)
        sys.stdout.write(linha_json(resposta) + "\n")
        sys.stdout.flush()
        # Item B: comando descarregar respondeu; agora sim sai do
        # processo (se a flag estiver ligada), sem ler o próximo pedido.
        worker.encerrar_se_pendente()


if __name__ == "__main__":
    main()
