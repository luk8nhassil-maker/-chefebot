"""Executable verification against the disposable CI Redis only; no production settings."""
import concurrent.futures
import os
import socket
import threading
import uuid
from pathlib import Path

if os.getenv("CHEFE_ESTOQUE_CAS_TEST") != "1":
    raise SystemExit("Disposable Redis only; explicitly enable with CHEFE_ESTOQUE_CAS_TEST=1")

here = Path(__file__).resolve().parent
snapshot_script = (here / "estoque-snapshot.lua").read_bytes()
cas_script = (here / "estoque-cas.lua").read_bytes()


class RedisError(RuntimeError):
    pass


class Client:
    def __init__(self):
        self.sock = socket.create_connection(("127.0.0.1", 6379), timeout=5)
        self.stream = self.sock.makefile("rb")

    def close(self):
        self.stream.close()
        self.sock.close()

    def reply(self):
        line = self.stream.readline()
        if len(line) < 3 or not line.endswith(b"\r\n"):
            raise RedisError("incomplete response")
        typ, body = line[:1], line[1:-2]
        if typ == b"-":
            raise RedisError(body.decode("utf-8", "replace"))
        if typ == b"+":
            return body
        if typ == b":":
            return int(body)
        if typ == b"$":
            n = int(body)
            if n == -1:
                return None
            data = self.stream.read(n)
            if len(data) != n or self.stream.read(2) != b"\r\n":
                raise RedisError("incomplete bulk response")
            return data
        if typ == b"*":
            return [self.reply() for _ in range(int(body))]
        raise RedisError("unrecognized response")

    def call(self, *args):
        raw = [a if isinstance(a, bytes) else str(a).encode() for a in args]
        self.sock.sendall(
            f"*{len(raw)}\r\n".encode()
            + b"".join(f"${len(a)}\r\n".encode() + a + b"\r\n" for a in raw)
        )
        return self.reply()

    def eval(self, script, keys, *args):
        return self.call("EVAL", script, len(keys), *keys, *args)


prefix = "chefe:teste:estoque-cas:" + uuid.uuid4().hex
keys = [f"{prefix}:{n}" for n in ("nomes", "metadados", "itens", "rev")]
token = lambda: uuid.uuid4().hex
admin = Client()


def snapshot(client=admin):
    return client.eval(snapshot_script, keys)


def apply(client, previous, changes, new_token=None, chosen_keys=None):
    args = [*previous, new_token or token()]
    for i in range(3):
        args.extend(("1", changes[i]) if i in changes else ("0", ""))
    return client.eval(cas_script, chosen_keys or keys, *args)


def denied(fn):
    try:
        fn()
    except RedisError:
        return
    raise AssertionError("expected an explicit rejection")


try:
    assert admin.call("PING") == b"PONG"
    initial = snapshot()
    assert initial == [b"0"] * 4
    assert apply(admin, initial, {0: '["Produto de teste"]', 1: '{}', 2: '{"a":true}'}) == 1
    first = snapshot()
    assert first[0] == '1:["Produto de teste"]'.encode()
    assert first[2] == b'1:{"a":true}'
    assert first[3].startswith(b"1:")
    assert apply(admin, initial, {0: "[]"}) == 0
    assert snapshot() == first

    # Same snapshot, two independent clients: exactly one succeeds.
    gate = threading.Barrier(2)
    def contender(id):
        connection = Client()
        try:
            gate.wait(timeout=8)
            return apply(connection, first, {2: '{"' + id + '":true}'})
        finally:
            connection.close()
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(contender, ("b", "c"))) == [0, 1]
    second = snapshot()
    assert second[:2] == first[:2]
    assert second[2] in (b'1:{"b":true}', b'1:{"c":true}')
    assert apply(admin, second, {2: '{"a":true}'}) == 1
    assert snapshot()[:3] == first[:3]
    assert snapshot()[3] != first[3]
    assert apply(admin, first, {2: "{}"}) == 0  # ABA

    before = snapshot()
    assert apply(admin, before, {}) == 2 and snapshot() == before
    denied(lambda: apply(admin, before, {0: "[]", 2: "{invalid}"}))
    denied(lambda: apply(admin, before, {1: "[]"}))
    denied(lambda: apply(admin, before, {0: "[]"}, new_token=before[3][2:].decode()))
    denied(lambda: apply(admin, before, {0: "[]"}, chosen_keys=[keys[0],keys[0],*keys[2:]]))
    assert snapshot() == before

    admin.call("SET", keys[1], "{ }") # manual legacy write after reading exact original bytes
    assert apply(admin, before, {0: "[]"}) == 0
    admin.call("SET", keys[2], "null")
    corrupt = snapshot()
    assert corrupt[2] == b"1:null"
    denied(lambda: apply(admin, corrupt, {2: "{}"}))
    assert snapshot() == corrupt

    admin.call("DEL", keys[2])
    before_wrong_type = snapshot()
    assert before_wrong_type[2] == b"0"
    admin.call("RPUSH", keys[2], "tipo-incompatível")
    denied(snapshot)
    # Stale earlier keys may reject as conflict before reaching the wrong type.
    assert apply(admin, before, {2: "{}"}) == 0
    # With fresh expectations for earlier keys, Redis must reject the wrong type.
    denied(lambda: apply(admin, before_wrong_type, {2: "{}"}))
    assert admin.call("LRANGE", keys[2], 0, -1) == ["tipo-incompatível".encode()]
    print("Redis descartável: chaves sujeitas a corrida, revisão, ABA e validação sem gravação parcial passaram.")
finally:
    admin.call("DEL", *keys)
    admin.close()
