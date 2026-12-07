#!/usr/bin/env python3
"""Exercita os escritores compartilhados no Redis Lua, só em servidor descartável."""
import json
import os
from pathlib import Path
import re
import secrets
import socket
import subprocess
import sys
import tempfile
import time

root = Path(__file__).resolve().parents[2]
server_path, cli_path = map(str, (Path(p).absolute() for p in sys.argv[1:]))


def lua(path, name):
    source = (root / path).read_text()
    return re.search(rf'const {name} = `([^\x60]+)`', source).group(1)


s_atribuir = lua("src/app/api/orders/route.ts", "SALVAR_ATRIBUICAO_LUA")
s_gravar = lua("src/lib/comandas.ts", "PERSISTIR_COMANDAS_LUA")
s_liberar = lua("src/lib/comandas.ts", "LIBERAR_COMANDAS_LUA")
s_liberar_ed = lua("src/lib/pedidoEdicao.ts", "LIBERAR_MUTEX_EDICAO_LUA")
s_rascunho = lua("src/lib/salaoEdicao.server.ts", "RESERVAR_EDICAO_RASCUNHO_LUA")
migration = "src/app/api/internal/limpeza-pedidos-teste-20260820/route.ts"
s_migrar = lua(migration, "EXECUTAR_MIGRACAO_LUA")
s_reverter = lua(migration, "REVERTER_MIGRACAO_LUA")

with tempfile.TemporaryDirectory() as tmp, socket.socket() as probe:
    probe.bind(("127.0.0.1", 0))
    port = str(probe.getsockname()[1])
    probe.close()
    secret = secrets.token_hex(24)
    server = subprocess.Popen([server_path, "--bind", "127.0.0.1", "--port", port,
                               "--requirepass", secret, "--save", "", "--appendonly", "no",
                               "--dir", tmp], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    def cli(*args):
        return subprocess.check_output([cli_path, "-h", "127.0.0.1", "-p", port, "--raw", *args],
                                       env={**os.environ, "REDISCLI_AUTH": secret},
                                       text=True, stderr=subprocess.DEVNULL).rstrip("\n")

    def write(script, keys, *argv):
        return cli("EVAL", script, str(len(keys)), *keys, *argv)

    def stale(key):
        cli("SET", key, "antigo", "PX", "20")
        expires = time.monotonic() + 2
        while time.monotonic() < expires:
            if cli("SET", key, "sucessor", "NX") == "OK":
                return
            time.sleep(.005)
        raise AssertionError("o Redis não expirou a reserva de teste")

    try:
        for i in range(80):
            try:
                if cli("PING") == "PONG":
                    break
            except subprocess.CalledProcessError:
                pass
            time.sleep(.025)
        else:
            raise RuntimeError("Redis descartável não respondeu")

        order_lock = "pedidos:mutex:global"
        cmd_lock = "salao:comandas:mutex"
        ed_lock = "pedido:edit:mutex:o"
        p, c, rev, fila = "pedidos", "salao:comandas", "pedidos:revision", "entregador:pedidos:t"
        inicial = '[{"id":"novo"}]'
        cli("MSET", p, inicial, c, inicial, rev, "1")
        stale(cmd_lock)
        assert write(s_gravar, [cmd_lock, c], "antigo", "[]") == "0"
        assert write(s_liberar, [cmd_lock], "antigo") == "0"
        assert cli("GET", cmd_lock) == "sucessor" and cli("GET", c) == inicial
        assert write(s_gravar, [cmd_lock, c], "sucessor", inicial) == "1"
        stale(ed_lock)
        assert write(s_liberar_ed, [ed_lock], "antigo") == "0"
        assert cli("GET", ed_lock) == "sucessor"
        assert write(s_liberar_ed, [ed_lock], "sucessor") == "1"

        conta_lock, reserva = "salao:conta:lock:v1:c1", "salao:edicao:v1:c1"
        stale(conta_lock)
        atual = '{"tipo":"oficial","token":"B","rodadaId":"r1","pedidoId":"p1"}'
        cli("SET", reserva, atual)
        for acao in ("abrir", "renovar", "liberar"):
            assert write(s_rascunho, [conta_lock, reserva], "antigo", "A", "r1", acao, "{}", "90") == "0"
            assert write(s_rascunho, [conta_lock, reserva], "sucessor", "B", "r1", acao, "{}", "90") == "0"
        assert cli("GET", reserva) == atual

        stale(order_lock)
        assert write(s_atribuir, [p, fila, fila, rev, order_lock], "[]", "o", '{"pedidoId":"o"}', "0", "90", "antigo") == "0"
        assert cli("GET", p) == inicial and cli("GET", rev) == "1" and cli("EXISTS", fila) == "0"
        assert write(s_atribuir, [p, fila, fila, rev, order_lock], inicial, "o", '{"pedidoId":"o"}', "0", "90", "sucessor") == "1"
        assert json.loads(cli("GET", fila)) == [{"pedidoId": "o"}]
        assert cli("GET", rev) == "2"

        mk = [order_lock, cmd_lock, p, c, rev, "backup", "marcador"]
        assert write(s_migrar, mk, "sucessor", "antigo", "[]", "[]", "{}", "{}", "60") == "0"
        assert cli("GET", p) == inicial and cli("GET", c) == inicial and cli("EXISTS", "backup", "marcador") == "0"
        assert write(s_migrar, mk, "sucessor", "sucessor", "[]", "[]", "{}", "{}", "60") == "1"
        assert cli("GET", p) == cli("GET", c) == "[]" and cli("GET", rev) == "3"
        assert int(cli("TTL", "backup")) > 0 and int(cli("TTL", "marcador")) > 0

        undo = [order_lock, cmd_lock, p, c, rev, "marcador", "rollback"]
        stale(order_lock)
        assert write(s_reverter, undo, "antigo", "sucessor", inicial, inicial, "{}", "60") == "0"
        assert cli("GET", p) == cli("GET", c) == "[]" and cli("GET", rev) == "3"
        assert cli("EXISTS", "marcador") == "1" and cli("EXISTS", "rollback") == "0"
        assert write(s_reverter, undo, "sucessor", "sucessor", inicial, inicial, "{}", "60") == "1"
        assert cli("GET", p) == cli("GET", c) == inicial and cli("GET", rev) == "4"
        assert cli("EXISTS", "marcador") == "0" and int(cli("TTL", "rollback")) > 0
        print("Redis real local: atribuição, comandas, liberação de edição e migração/rollback rejeitam writers vencidos.")
    finally:
        server.terminate()
        server.wait(timeout=5)
