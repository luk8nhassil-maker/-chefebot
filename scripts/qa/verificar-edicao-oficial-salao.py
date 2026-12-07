#!/usr/bin/env python3
"""Exercita o Lua real em Redis local, sem conector/URL externa nem dados reais."""
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import os
import secrets
import socket
from pathlib import Path
import subprocess
import sys
import tempfile
import time

redis_server = str(Path(sys.argv[1]).absolute())
redis_cli = str(Path(sys.argv[2]).absolute())
source = Path(__file__).resolve().parents[2] / "src/lib/salaoEdicaoOficialAtomica.ts"
script = source.read_text().split("`", 2)[1]
script_lease = source.with_name("salaoLeaseOficialAtomico.ts").read_text().split("`", 2)[1]
script_cozinha = source.with_name("salaoCozinhaFence.server.ts").read_text().split("`", 2)[1]

with tempfile.TemporaryDirectory() as temp:
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = str(probe.getsockname()[1])
    password = secrets.token_hex(24)
    server = subprocess.Popen([redis_server, "--bind", "127.0.0.1", "--port", port, "--requirepass", password,
                               "--save", "", "--appendonly", "no", "--dir", temp], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    def cli(*args):
        return subprocess.check_output([redis_cli, "-h", "127.0.0.1", "-p", port, "--raw", *args],
                                       env={**os.environ, "REDISCLI_AUTH": password}, text=True,
                                       stderr=subprocess.DEVNULL).rstrip("\n")

    keys = ["pedidos:mutex:global", "salao:comandas:mutex", "salao:conta:lock:v1:c",
            "salao:conta:v1:c", "pedidos", "salao:comandas", "pedidos:revision", "pedido:auto-print-claim:o", "salao:edicao:v1:c", "teste:salvo:o"]
    tokens = ["mutex-pedido-A", "mutex-comandas-A", "mutex-conta-A"]
    to_json = lambda val: json.dumps(val, separators=(",", ":"), ensure_ascii=False)
    sha = lambda val: hashlib.sha1(val.encode()).hexdigest()

    def gravar(patch=None, conta=None, print_claim=None, rodada_patch=None):
        cli("FLUSHDB")
        r = {"id": "r", "status": "enviada", "pedidoId": "o", "itens": [{"qty": 1}], "subtotal": 50}
        r.update(rodada_patch or {})
        o = {"id": "o", "status": "novo", "pagamento": "Comanda em aberto", "tipoEntrega": "dine_in",
             "editStatus": "editing", "editSessionId": "sess-A", "salaoEditExpiresAtMs": int(time.time() * 1000) + 60000,
             "revision": 1, "total": 50, "itens": ["Refri"]}
        o.update(patch or {})
        other = {"id": "other", "itens": [], "status": "novo"}
        ped = to_json([o, other])
        comandas = to_json([{"id": "c", "status": "enviada", "rodadas": [r], "itens": []}])
        for key, token in zip(keys[:3], tokens):
            assert cli("SET", key, token) == "OK"
        assert cli("MSET", keys[4], ped, keys[5], comandas, keys[6], "10") == "OK"
        if conta is not None:
            cli("SET", keys[3], to_json(conta))
        if print_claim is not None:
            cli("SET", keys[7], print_claim)
        if o["editStatus"] == "editing":
            cli("SET", keys[8], to_json({"tipo": "oficial", "token": "sess-A", "rodadaId": "r", "pedidoId": "o"}), "PX", "90000")
        final = {**o, "editStatus": "edited", "lastEditSessionId": "sess-A", "revision": 2, "total": 64, "itens": ["Pizza"]}
        final.pop("editSessionId", None)
        final.pop("salaoEditExpiresAtMs", None)
        ped_novo = to_json([final, other])
        cmd_nova = to_json([{"id": "c", "status": "enviada", "rodadas": [{**r, "subtotal": 64}], "itens": []}])
        return ped, comandas, ped_novo, cmd_nova

    def tentar(estado, editor="sess-A", locks=None, fp="itens-hash-A"):
        ped, comandas, ped_novo, cmd_nova = estado
        return cli("EVAL", script, "10", *keys, *(locks or tokens), sha(ped), sha(comandas), "o", "c", "r", editor, ped_novo, cmd_nova, fp)

    def reserva(acao, ses="sess-A", locks=None):
        bruto = cli("GET", keys[4])
        pedidos = json.loads(bruto)
        pedido = pedidos[0]
        expira = int(time.time() * 1000) + 90000
        if acao == "cancelar":
            pedido.update(editStatus="none")
            pedido.pop("editSessionId", None)
            pedido.pop("editExpiresAt", None)
            pedido.pop("salaoEditExpiresAtMs", None)
        else:
            pedido.update(editStatus="editing", editSessionId=ses, salaoEditExpiresAtMs=expira,
                          editExpiresAt=time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(expira / 1000)))
        return cli("EVAL", script_lease, "9", *keys[:9], *(locks or tokens), sha(bruto), "o", "c", "r",
                   acao, ses, str(expira), to_json(pedidos))

    def cozinha(estado, kitchen_token, order_token=tokens[0]):
        ped = json.loads(estado[0])
        ped[0]["status"] = "em_preparo"
        return cli("EVAL", script_cozinha, "5", keys[0], "pedido:edit:mutex:o", keys[4], keys[6], keys[7],
                   order_token, kitchen_token, "o", "novo", "1", "timestamp-ficticio", to_json(ped))

    try:
        for _ in range(80):
            if server.poll() is not None:
                raise RuntimeError("Redis temporário não iniciou")
            try:
                if cli("PING") == "PONG":
                    break
            except subprocess.CalledProcessError:
                pass
            time.sleep(.025)
        else:
            raise RuntimeError("Redis temporário não respondeu")
        estado = gravar()
        assert tentar(estado, "sess-B") == "edicao_expirada"
        assert tentar(estado, locks=[tokens[0], "mutex-comandas-B", tokens[2]]) == "mutex_perdido"
        assert cli("GET", keys[4]) == estado[0] and cli("GET", keys[5]) == estado[1]
        assert tentar(estado) == "atualizado"
        assert cli("GET", keys[4]) == estado[2] and cli("GET", keys[5]) == estado[3]
        assert cli("GET", keys[6]) == "11"
        assert tentar(estado, locks=["vencido", "vencido", "vencido"]) == "ja_atualizado"
        assert tentar(estado, fp="itens-hash-alterado") == "repeticao_divergente"
        assert cli("EXISTS", keys[8]) == "0"
        assert cli("TTL", keys[9]).isdigit()
        assert cli("GET", keys[6]) == "11"
        assert tentar(gravar({"status": "em_preparo"})) == "pedido_nao_editavel"
        assert tentar(gravar({"preparoIniciadoEm": "2026-12-07T12:00:01Z"})) == "pedido_nao_editavel"
        assert tentar(gravar({"salaoEditExpiresAtMs": 1})) == "edicao_expirada"
        assert tentar(gravar(rodada_patch={"pedidoId": "avulso"})) == "vinculo_invalido"
        assert tentar(gravar(conta={"comandaId": "c", "status": "conta_solicitada"})) == "conta_bloqueada"
        assert tentar(gravar(print_claim="disparada")) == "impressao_ja_reivindicada"
        estado = gravar()
        cli("SET", keys[6], "inválida")
        assert cli("GET", keys[4]) == estado[0] and cli("GET", keys[5]) == estado[1]
        assert "ERR " in tentar(estado)
        assert cli("GET", keys[4]) == estado[0] and cli("GET", keys[5]) == estado[1]
        estado = gravar()
        with ThreadPoolExecutor(max_workers=3) as pool:
            mesmos = [pool.submit(tentar, estado) for _ in range(2)]
            outro = pool.submit(tentar, estado, "sess-B")
            assert sorted(job.result() for job in mesmos) == ["atualizado", "ja_atualizado"]
            assert outro.result() in {"edicao_expirada", "repeticao_divergente"}
        assert cli("GET", keys[6]) == "11"
        assert cli("GET", keys[4]) == estado[2] and cli("GET", keys[5]) == estado[3]
        sem_edicao = {"editStatus": "none"}
        estado = gravar(sem_edicao)
        cozinha_token = "mutex-cozinha-A"
        cli("SET", "pedido:edit:mutex:o", cozinha_token)
        assert cli("PEXPIRE", keys[0], "1") == "1"
        time.sleep(.02)
        cli("SET", keys[0], "novo-token-pedidos")
        assert cozinha(estado, cozinha_token) == "0"
        assert cli("GET", keys[4]) == estado[0] and cli("EXISTS", keys[7]) == "0"
        assert cli("GET", keys[6]) == "10"

        estado = gravar(sem_edicao)
        cli("PSETEX", "pedido:edit:mutex:o", "1", cozinha_token)
        time.sleep(.02)
        cli("SET", "pedido:edit:mutex:o", "novo-token-cozinha")
        assert cozinha(estado, cozinha_token) == "0"
        assert cli("GET", keys[4]) == estado[0] and cli("EXISTS", keys[7]) == "0"

        estado = gravar()
        cli("SET", "pedido:edit:mutex:o", cozinha_token)
        assert cozinha(estado, cozinha_token) == "0"
        assert cli("EXISTS", keys[7]) == "0"
        assert tentar(estado) == "atualizado"

        estado = gravar(sem_edicao)
        cli("SET", "pedido:edit:mutex:o", cozinha_token)
        with ThreadPoolExecutor(max_workers=2) as pool:
            concorrentes = [pool.submit(cozinha, estado, cozinha_token) for _ in range(2)]
            assert sorted(job.result() for job in concorrentes) == ["0", "2"]
        assert json.loads(cli("GET", keys[4]))[0]["status"] == "em_preparo"
        assert cli("GET", keys[7]) == "timestamp-ficticio" and cli("GET", keys[6]) == "11"
        assert tentar(estado) in {"impressao_ja_reivindicada", "dados_mudaram"}

        estado = gravar(sem_edicao, print_claim="original")
        cli("SET", "pedido:edit:mutex:o", cozinha_token)
        assert cozinha(estado, cozinha_token) == "1"
        assert cli("GET", keys[7]) == "original"
        estado = gravar(sem_edicao)
        assert reserva("abrir", locks=["vencido", tokens[1], tokens[2]]) == "mutex_perdido"
        assert reserva("abrir") == "reservado"
        assert json.loads(cli("GET", keys[4]))[0]["editSessionId"] == "sess-A"
        assert json.loads(cli("GET", keys[8]))["token"] == "sess-A"
        assert cli("PTTL", keys[8]).isdigit()
        assert reserva("abrir") == "ja_reservado"
        assert reserva("abrir", "sess-B") == "edicao_concorrente"
        assert reserva("renovar", "sess-B") == "edicao_expirada"
        assert reserva("renovar") == "reservado"
        assert reserva("cancelar", "sess-B") == "edicao_expirada"
        assert reserva("cancelar") == "cancelado"
        assert cli("EXISTS", keys[8]) == "0"
        assert json.loads(cli("GET", keys[4]))[0]["itens"] == ["Refri"]
        assert reserva("renovar") == "edicao_expirada"
        assert reserva("abrir", "sess-B") == "reservado"
        assert cli("PEXPIRE", keys[8], "1") == "1"
        time.sleep(.02)
        assert reserva("renovar", "sess-B") == "edicao_expirada"
        print("Redis real isolado: lease conjunto, edição/retry, locks vencidos, concorrência da cozinha e impressão única verificados.")
    finally:
        server.terminate()
        server.wait(timeout=5)
