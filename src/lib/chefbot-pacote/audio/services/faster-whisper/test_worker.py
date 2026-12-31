"""Testes do worker — rodam SEM faster-whisper instalado.

Uso: python3 -m unittest test_worker -v   (nesta pasta)

Inclui as regressões da auditoria 2026-12-31 (item 3): allowlist de
modelo, validação antes de carregar, descarregar mesmo após erro,
teto de segundos antes do processamento.
"""

import base64
import json
import os
import threading
import time
import unittest

import worker


def pedido_valido(**extra):
    pedido = {
        "audio_base64": base64.b64encode(b"audio-falso-ogg").decode(),
        "modelo": "base",
        "max_segundos": 120,
    }
    pedido.update(extra)
    return pedido


class SegmentoFake:
    def __init__(self, start, end, text="quero pizza"):
        self.start = start
        self.end = end
        self.text = text
        self.avg_logprob = -0.1
        self.no_speech_prob = 0.01


class InfoFake:
    duration = 5.0


class ModeloFake:
    def __init__(self, erro=False):
        self.erro = erro
        self.chamadas = 0

    def transcribe(self, entrada, **kwargs):
        self.chamadas += 1
        if self.erro:
            raise RuntimeError("decode falhou")
        return iter([SegmentoFake(0, 2)]), InfoFake()


class TestConfianca(unittest.TestCase):
    def test_fala_clara_confianca_alta(self):
        segmentos = [
            {"start": 0, "end": 2, "avg_logprob": -0.1, "no_speech_prob": 0.01},
            {"start": 2, "end": 4, "avg_logprob": -0.2, "no_speech_prob": 0.02},
        ]
        self.assertGreater(worker.agregar_confianca(segmentos), 0.75)

    def test_ruido_confianca_baixa(self):
        segmentos = [{"start": 0, "end": 3, "avg_logprob": -1.5, "no_speech_prob": 0.8}]
        self.assertLess(worker.agregar_confianca(segmentos), 0.1)

    def test_sem_segmentos_zero(self):
        self.assertEqual(worker.agregar_confianca([]), 0.0)
        self.assertEqual(worker.duracao_util([]), 0.0)

    def test_duracao_util_soma_fala(self):
        segmentos = [{"start": 1, "end": 3}, {"start": 5, "end": 6.5}]
        self.assertEqual(worker.duracao_util(segmentos), 3.5)

    def test_confianca_nan_nao_propaga(self):
        segmentos = [
            {"start": 0, "end": 2, "avg_logprob": float("nan"),
             "no_speech_prob": float("nan")}
        ]
        self.assertEqual(worker.agregar_confianca(segmentos), 0.0)


class TestOciosidade(unittest.TestCase):
    def test_descarrega_so_depois_do_limite(self):
        self.assertFalse(worker.deve_descarregar(1000, 1000 + 119, ocioso_seg=120))
        self.assertTrue(worker.deve_descarregar(1000, 1000 + 120, ocioso_seg=120))

    def test_sem_uso_nao_descarrega(self):
        self.assertFalse(worker.deve_descarregar(None, 999999))


class TestResposta(unittest.TestCase):
    def test_monta_resposta_completa(self):
        segmentos = [{"start": 0, "end": 2, "avg_logprob": -0.1, "no_speech_prob": 0.0}]
        r = worker.montar_pedido_resposta(" quero pizza ", segmentos, "base", 5.0, 900, 410.2)
        self.assertTrue(r["ok"])
        self.assertEqual(r["texto"], "quero pizza")
        self.assertEqual(r["duracao_util_seg"], 2.0)
        self.assertEqual(r["tempo_ms"], 900)

    def test_prompt_tem_vocabulario_decisao(self):
        for palavra in ("desisti", "cancela", "calabresa", "atendente"):
            self.assertIn(palavra, worker.PROMPT_PADRAO)


class TestValidacaoAntesDeCarregar(unittest.TestCase):
    """Auditoria item 3: pedido inválido nunca carrega/baixa modelo."""

    def _worker_com_fabrica(self, erro=False):
        criados = []

        def fabrica(nome):
            criados.append(nome)
            return ModeloFake(erro=erro)

        w = worker.WorkerTranscricao(fabrica_modelo=fabrica, vigiar=False)
        return w, criados

    def test_modelo_fora_da_allowlist_rejeitado_sem_carregar(self):
        w, criados = self._worker_com_fabrica()
        r = w.processar(pedido_valido(modelo="large-v3"))
        self.assertFalse(r["ok"])
        self.assertIn("modelo_nao_permitido", r["erro"])
        self.assertEqual(criados, [])
        self.assertIsNone(w._modelo)

    def test_base64_invalido_rejeitado_sem_carregar(self):
        w, criados = self._worker_com_fabrica()
        r = w.processar(pedido_valido(audio_base64="!!!nao-e-base64!!!"))
        self.assertFalse(r["ok"])
        self.assertEqual(criados, [])

    def test_audio_grande_demais_rejeitado_sem_carregar(self):
        w, criados = self._worker_com_fabrica()
        grande = "A" * (worker.MAX_AUDIO_BASE64_CHARS + 1)
        r = w.processar(pedido_valido(audio_base64=grande))
        self.assertFalse(r["ok"])
        self.assertIn("audio_grande_demais", r["erro"])
        self.assertEqual(criados, [])

    def test_max_segundos_clampado_ao_teto_e_invalido_rejeitado(self):
        _, max_seg, _, _ = worker.validar_pedido(pedido_valido(max_segundos=99999))
        self.assertEqual(max_seg, worker.TETO_MAX_SEGUNDOS)
        for invalido in (0, -5, float("nan"), float("inf"), "abc"):
            with self.assertRaises(ValueError):
                worker.validar_pedido(pedido_valido(max_segundos=invalido))

    def test_pedido_valido_transcreve_com_modelo_fake(self):
        w, criados = self._worker_com_fabrica()
        r = w.processar(pedido_valido())
        self.assertTrue(r["ok"])
        self.assertEqual(r["texto"], "quero pizza")
        self.assertEqual(criados, ["base"])


class TestDescarregarAposErro(unittest.TestCase):
    """Auditoria item 3: erro depois de carregar não prende o modelo."""

    def test_erro_na_transcricao_marca_ultimo_uso_e_descarrega(self):
        w = worker.WorkerTranscricao(
            fabrica_modelo=lambda nome: ModeloFake(erro=True), vigiar=False)
        r = w.processar(pedido_valido())
        self.assertFalse(r["ok"])
        # Modelo continua carregado, mas com _ultimo_uso marcado:
        self.assertIsNotNone(w._modelo)
        self.assertIsNotNone(w._ultimo_uso)
        # ...então o vigia descarrega depois do ocioso (antes: nunca).
        self.assertTrue(
            worker.deve_descarregar(w._ultimo_uso, time.time() + 121, ocioso_seg=120))

    def test_comando_descarregar_solta_modelo(self):
        w = worker.WorkerTranscricao(
            fabrica_modelo=lambda nome: ModeloFake(), vigiar=False)
        self.assertTrue(w.processar(pedido_valido())["ok"])
        self.assertIsNotNone(w._modelo)
        r = w.processar({"comando": "descarregar"})
        self.assertTrue(r["ok"])
        self.assertIsNone(w._modelo)
        self.assertIsNone(w._ultimo_uso)


class TestTetoAntesDoProcessamento(unittest.TestCase):
    def test_cortar_no_teto_limita_amostras_e_reporta_original(self):
        amostras = list(range(16000 * 600))  # 10 min a 16kHz
        cortadas, duracao_original, foi_cortado = worker.cortar_no_teto(
            amostras, 120)
        self.assertTrue(foi_cortado)
        self.assertEqual(len(cortadas), 16000 * 120)
        self.assertEqual(duracao_original, 600.0)

    def test_abaixo_do_teto_nao_corta(self):
        amostras = list(range(16000 * 10))
        cortadas, duracao_original, foi_cortado = worker.cortar_no_teto(
            amostras, 120)
        self.assertFalse(foi_cortado)
        self.assertEqual(len(cortadas), len(amostras))
        self.assertEqual(duracao_original, 10.0)


class TestReauditoriaAB(unittest.TestCase):
    """Reauditoria itens A e B: vigia/comando encerram sem corrida."""

    def _worker(self, encerrar_ao_descarregar=True):
        criados = []
        encerramentos = []  # lock estava segurado em cada encerramento?

        def fabrica(nome):
            criados.append(nome)
            return ModeloFake()

        w = worker.WorkerTranscricao(
            fabrica_modelo=fabrica,
            encerrar_ao_descarregar=encerrar_ao_descarregar,
            vigiar=False,
            encerrar_processo=lambda: encerramentos.append(w._lock.locked()),
        )
        return w, criados, encerramentos

    def test_A_vigia_encerra_dentro_do_lock(self):
        w, criados, encerramentos = self._worker()
        self.assertTrue(w.processar(pedido_valido())["ok"])
        w._ultimo_uso = time.time() - 1000  # ocioso além do limite
        self.assertTrue(w._verificar_ociosidade())
        self.assertIsNone(w._modelo)
        # Encerrou 1x e COM o lock segurado (antes: soltava e depois saía).
        self.assertEqual(encerramentos, [True])
        # Sem modelo, o vigia não encerra de novo.
        self.assertFalse(w._verificar_ociosidade())
        self.assertEqual(encerramentos, [True])

    def test_A_pedido_novo_nao_comeca_a_transcrever_ao_encerrar(self):
        criados = []
        comecou_durante = []

        def fabrica(nome):
            criados.append(nome)
            return ModeloFake()

        def encerrar():
            # Pedido novo chega bem no instante de encerrar: ele NÃO pode
            # começar a transcrever (fica esperando no lock).
            t = threading.Thread(
                target=lambda: w.processar(pedido_valido()), daemon=True)
            t.start()
            t.join(timeout=0.3)
            comecou_durante.append(len(criados))
            encerramentos.append(t)

        encerramentos = []
        w = worker.WorkerTranscricao(
            fabrica_modelo=fabrica, encerrar_ao_descarregar=True,
            vigiar=False, encerrar_processo=encerrar)
        self.assertTrue(w.processar(pedido_valido())["ok"])
        self.assertEqual(criados, ["base"])
        w._ultimo_uso = time.time() - 1000
        self.assertTrue(w._verificar_ociosidade())
        # Durante o encerramento nenhum modelo novo foi carregado...
        self.assertEqual(comecou_durante, [1])
        # ...e o pedido esperou no lock (no processo real ele morre
        # esperando e o supervisor reenvia; aqui o fake não mata).
        encerramentos[0].join(timeout=2)
        self.assertFalse(encerramentos[0].is_alive())

    def test_A_vigia_sem_flag_so_descarrega(self):
        w, criados, encerramentos = self._worker(encerrar_ao_descarregar=False)
        self.assertTrue(w.processar(pedido_valido())["ok"])
        w._ultimo_uso = time.time() - 1000
        self.assertTrue(w._verificar_ociosidade())
        self.assertIsNone(w._modelo)
        self.assertEqual(encerramentos, [])

    def test_B_comando_descarregar_encerra_apos_responder(self):
        w, criados, encerramentos = self._worker()
        self.assertTrue(w.processar(pedido_valido())["ok"])
        r = w.processar({"comando": "descarregar"})
        # Responde ANTES de sair, avisando que vai encerrar.
        self.assertEqual(r, {"ok": True, "descarregado": True,
                             "encerrando": True})
        self.assertIsNone(w._modelo)
        self.assertEqual(encerramentos, [])  # ainda não saiu
        # Quem escreveu a resposta chama isto: sai, dentro do lock, 1x.
        self.assertTrue(w.encerrar_se_pendente())
        self.assertEqual(encerramentos, [True])
        self.assertFalse(w.encerrar_se_pendente())
        self.assertEqual(encerramentos, [True])

    def test_B_comando_sem_modelo_tambem_encerra_com_flag(self):
        w, criados, encerramentos = self._worker()
        r = w.processar({"comando": "descarregar"})
        self.assertTrue(r["encerrando"])
        self.assertTrue(w.encerrar_se_pendente())
        self.assertEqual(encerramentos, [True])

    def test_B_comando_sem_flag_nao_encerra(self):
        w, criados, encerramentos = self._worker(encerrar_ao_descarregar=False)
        self.assertTrue(w.processar(pedido_valido())["ok"])
        r = w.processar({"comando": "descarregar"})
        self.assertEqual(r, {"ok": True, "descarregado": True,
                             "encerrando": False})
        self.assertFalse(w.encerrar_se_pendente())
        self.assertEqual(encerramentos, [])


class TestReauditoria2F(unittest.TestCase):
    """Reauditoria 2 item F: sem modelo também encerra após o ocioso."""

    def _worker(self, fabrica=None, encerrar_ao_descarregar=True):
        encerramentos = []
        w = worker.WorkerTranscricao(
            fabrica_modelo=fabrica or (lambda nome: ModeloFake()),
            encerrar_ao_descarregar=encerrar_ao_descarregar,
            vigiar=False,
            encerrar_processo=lambda: encerramentos.append(w._lock.locked()),
        )
        return w, encerramentos

    def test_F_erro_de_carga_sem_modelo_encerra_no_ocioso(self):
        def fabrica_que_falha(nome):
            raise RuntimeError("sem memoria")

        w, encerramentos = self._worker(fabrica=fabrica_que_falha)
        r = w.processar(pedido_valido())
        self.assertFalse(r["ok"])
        self.assertIsNone(w._modelo)
        self.assertIsNone(w._ultimo_uso)
        # Antes: vigia devolvia False para sempre (exigia modelo).
        self.assertFalse(w._verificar_ociosidade(agora=time.time() + 10))
        self.assertEqual(encerramentos, [])
        self.assertTrue(w._verificar_ociosidade(agora=time.time() + 99999))
        self.assertEqual(encerramentos, [True])  # dentro do lock (item A)
        # Uma vez só, mesmo com o fake não matando o processo.
        self.assertFalse(w._verificar_ociosidade(agora=time.time() + 99999))
        self.assertEqual(encerramentos, [True])

    def test_F_so_pedido_invalido_sem_modelo_encerra_no_ocioso(self):
        w, encerramentos = self._worker()
        r = w.processar(pedido_valido(audio_base64="!!!nao-e-base64!!!"))
        self.assertFalse(r["ok"])
        self.assertIsNone(w._modelo)
        self.assertTrue(w._verificar_ociosidade(agora=time.time() + 99999))
        self.assertEqual(encerramentos, [True])

    def test_F_sem_nenhum_pedido_encerra_desde_a_subida(self):
        w, encerramentos = self._worker()
        self.assertFalse(w._verificar_ociosidade(agora=time.time() + 10))
        self.assertTrue(w._verificar_ociosidade(agora=time.time() + 121))
        self.assertEqual(encerramentos, [True])

    def test_F_sem_flag_sem_modelo_nao_encerra_opt_out(self):
        def fabrica_que_falha(nome):
            raise RuntimeError("sem memoria")

        w, encerramentos = self._worker(
            fabrica=fabrica_que_falha, encerrar_ao_descarregar=False)
        self.assertFalse(w.processar(pedido_valido())["ok"])
        self.assertFalse(w._verificar_ociosidade(agora=time.time() + 99999))
        self.assertEqual(encerramentos, [])

    def test_F_relogio_voltando_nao_encerra_sem_modelo(self):
        w, encerramentos = self._worker()
        self.assertFalse(w.processar(pedido_valido(modelo="large-v3"))["ok"])
        self.assertFalse(w._verificar_ociosidade(agora=time.time() - 3600))
        self.assertEqual(encerramentos, [])

    def test_F_pedido_com_saida_pendente_nao_recarrega_modelo(self):
        criados = []

        def fabrica(nome):
            criados.append(nome)
            return ModeloFake()

        w, encerramentos = self._worker(fabrica=fabrica)
        r = w.processar({"comando": "descarregar"})
        self.assertTrue(r["encerrando"])
        # Antes da ressalva do item B: transcrever aqui recarregava o
        # modelo com a saída pendente. Agora responde worker_encerrando.
        r2 = w.processar(pedido_valido())
        self.assertFalse(r2["ok"])
        self.assertEqual(r2["erro"], "worker_encerrando")
        self.assertEqual(criados, [])
        self.assertTrue(w.encerrar_se_pendente())
        self.assertEqual(encerramentos, [True])


class TestMenoresReauditoria2(unittest.TestCase):
    def test_ocioso_do_ambiente_invalido_volta_ao_padrao(self):
        original = os.environ.get("AUDIO_OCIOSO_SEG")
        try:
            for invalido in ("abc", "-5", "0", "nan", "inf", ""):
                os.environ["AUDIO_OCIOSO_SEG"] = invalido
                self.assertEqual(worker._ocioso_do_ambiente(), 120.0)
            os.environ["AUDIO_OCIOSO_SEG"] = "30"
            self.assertEqual(worker._ocioso_do_ambiente(), 30.0)
        finally:
            if original is None:
                os.environ.pop("AUDIO_OCIOSO_SEG", None)
            else:
                os.environ["AUDIO_OCIOSO_SEG"] = original

    def test_resposta_nan_infinity_vira_json_valido(self):
        segmentos = [{"start": 0, "end": 2, "avg_logprob": -0.1,
                      "no_speech_prob": 0.0}]
        r = worker.montar_pedido_resposta(
            "quero pizza", segmentos, "base",
            float("nan"), float("inf"), float("nan"))
        linha = worker.linha_json(r)
        decodificado = json.loads(linha)  # JSON.parse do TS aceita
        self.assertEqual(decodificado["duracao_audio_seg"], 0.0)
        self.assertEqual(decodificado["tempo_ms"], 0)
        self.assertIsNone(decodificado["memoria_mb"])
        self.assertNotIn("NaN", linha)
        self.assertNotIn("Infinity", linha)
        # Mesmo uma resposta crua com NaN não sai inválida pela linha.
        self.assertEqual(
            json.loads(worker.linha_json({"x": float("nan")})),
            {"ok": False, "erro": "resposta_invalida"})

    def test_data_uri_com_codecs_aceito(self):
        audio = base64.b64encode(b"audio-falso-ogg").decode()
        pedido = pedido_valido(
            audio_base64=f"data:audio/ogg;codecs=opus;base64,{audio}")
        modelo, _, audio_bytes, _ = worker.validar_pedido(pedido)
        self.assertEqual(modelo, "base")
        self.assertEqual(audio_bytes, b"audio-falso-ogg")


if __name__ == "__main__":
    unittest.main()
