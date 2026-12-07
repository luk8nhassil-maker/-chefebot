import { createHash, timingSafeEqual } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { redis } from "@/lib/redis";
import { adquirirMutexComandas, liberarMutexComandas } from "@/lib/comandas";
import { CHAVE_MUTEX_PEDIDOS, CHAVE_REVISAO_PEDIDOS, adquirirMutexPedidos, liberarMutexPedidos } from "@/lib/pedidosConcorrencia";
import {
  faturamentoDosPedidosEntregues,
  resumirRiscosLaterais,
  selecionarComandasDeTeste,
  selecionarPedidosDeTeste,
  totalDosPedidos,
  type RegistroComandaTeste,
  type RegistroPedidoTeste,
} from "@/lib/limpezaPedidosTeste";

export const dynamic = "force-dynamic";

const MIGRATION_ID = "limpeza-pedidos-teste-20260820";
const TOKEN_HASH_HEX = "0eb5c1daa98d8601dc4cf6dc778f91a9c6ea74aa8d0225abe58fe144459f9063";
const BACKUP_KEY = `backup:migracao:${MIGRATION_ID}`;
const MIGRATION_KEY = `migracao:${MIGRATION_ID}`;
const ROLLBACK_KEY = `migracao:${MIGRATION_ID}:rollback`;
const BACKUP_TTL = 30 * 24 * 60 * 60;
const CHAVE_COMANDAS = "salao:comandas";
const CHAVE_MUTEX_COMANDAS = "salao:comandas:mutex";
// Nenhum rollback regrava um snapshot depois de perder um dos mutexes.
const EXECUTAR_MIGRACAO_LUA = `
if redis.call("GET", KEYS[1]) ~= ARGV[1] or redis.call("GET", KEYS[2]) ~= ARGV[2] then return 0 end
redis.call("INCR", KEYS[5])
redis.call("MSET", KEYS[3], ARGV[3], KEYS[4], ARGV[4], KEYS[6], ARGV[5], KEYS[7], ARGV[6])
redis.call("EXPIRE", KEYS[6], ARGV[7])
redis.call("EXPIRE", KEYS[7], ARGV[7])
return 1
`;

const REVERTER_MIGRACAO_LUA = `
if redis.call("GET", KEYS[1]) ~= ARGV[1] or redis.call("GET", KEYS[2]) ~= ARGV[2] then return 0 end
redis.call("INCR", KEYS[5])
redis.call("MSET", KEYS[3], ARGV[3], KEYS[4], ARGV[4])
redis.call("DEL", KEYS[6])
redis.call("SET", KEYS[7], ARGV[5], "EX", ARGV[6])
return 1
`;

function respostaMigracaoIncerta() {
  return NextResponse.json(
    { ok: false, error: "Não foi possível confirmar a manutenção. Verifique o estado antes de tentar novamente." },
    { status: 503 },
  );
}

type Pedido = RegistroPedidoTeste & Record<string, unknown>;
type Comanda = RegistroComandaTeste & Record<string, unknown>;

type Backup = {
  migrationId: string;
  criadoEm: string;
  fingerprint: string;
  pedidos: Pedido[];
  comandas: Comanda[];
};

type RegistroMigracao = {
  migrationId: string;
  executadoEm: string;
  fingerprint: string;
  pedidosRemovidos: number;
  comandasRemovidas: number;
  faturamentoRemovido: number;
  backupKey: string;
};

function tokenValido(token: string | null): boolean {
  if (!token) return false;
  const recebido = createHash("sha256").update(token).digest();
  const esperado = Buffer.from(TOKEN_HASH_HEX, "hex");
  return recebido.length === esperado.length && timingSafeEqual(recebido, esperado);
}

function stringSegura(valor: unknown): string {
  return typeof valor === "string" ? valor : "";
}

function numeroSeguro(valor: unknown): number | null {
  return typeof valor === "number" && Number.isFinite(valor) ? valor : null;
}

function resumoPedido(pedido: Pedido) {
  return {
    id: stringSegura(pedido.id),
    numero: numeroSeguro(pedido.numero),
    cliente: stringSegura(pedido.cliente),
    total: numeroSeguro(pedido.total),
    status: stringSegura(pedido.status),
  };
}

function resumoComanda(comanda: Comanda) {
  return {
    id: stringSegura(comanda.id),
    numero: numeroSeguro(comanda.numero),
    cliente: stringSegura(comanda.cliente),
    status: stringSegura(comanda.status),
  };
}

function construirAlvos(pedidos: Pedido[], comandas: Comanda[]) {
  const pedidosTeste = selecionarPedidosDeTeste(pedidos);
  const comandasTeste = selecionarComandasDeTeste(comandas);
  const baseFingerprint = {
    pedidos: pedidosTeste.map(resumoPedido).sort((a, b) => a.id.localeCompare(b.id)),
    comandas: comandasTeste.map(resumoComanda).sort((a, b) => a.id.localeCompare(b.id)),
  };
  const fingerprint = createHash("sha256").update(JSON.stringify(baseFingerprint)).digest("hex");
  return {
    pedidosTeste,
    comandasTeste,
    fingerprint,
    faturamentoAfetado: faturamentoDosPedidosEntregues(pedidosTeste),
    totalNominal: totalDosPedidos(pedidosTeste),
    riscosLaterais: resumirRiscosLaterais(pedidosTeste),
    pedidos: baseFingerprint.pedidos,
    comandas: baseFingerprint.comandas,
  };
}

async function lerDados(): Promise<{ pedidos: Pedido[]; comandas: Comanda[] }> {
  const [pedidos, comandas] = await Promise.all([
    redis.get<Pedido[]>("pedidos"),
    redis.get<Comanda[]>(CHAVE_COMANDAS),
  ]);
  return {
    pedidos: Array.isArray(pedidos) ? pedidos : [],
    comandas: Array.isArray(comandas) ? comandas : [],
  };
}

async function comLocks<T>(fn: (tokenPedidos: string, tokenComandas: string) => Promise<T>): Promise<T> {
  const tokenPedidos = await adquirirMutexPedidos();
  let tokenComandas: string | null = null;
  try {
    tokenComandas = await adquirirMutexComandas();
    return await fn(tokenPedidos, tokenComandas);
  } finally {
    if (tokenComandas) await liberarMutexComandas(tokenComandas);
    await liberarMutexPedidos(tokenPedidos);
  }
}

async function verificarEstado() {
  const [{ pedidos, comandas }, migracao, backup] = await Promise.all([
    lerDados(),
    redis.get<RegistroMigracao>(MIGRATION_KEY),
    redis.get<Backup>(BACKUP_KEY),
  ]);
  const alvos = construirAlvos(pedidos, comandas);
  return {
    restantesPedidosTeste: alvos.pedidosTeste.length,
    restantesComandasTeste: alvos.comandasTeste.length,
    faturamentoTesteRestante: alvos.faturamentoAfetado,
    migracao: migracao ?? null,
    backupDisponivel: !!backup,
  };
}

export async function GET(req: NextRequest) {
  // Esta rota existe apenas durante a manutenção. Preview/local NUNCA podem
  // escrever na base real, mesmo com o token correto.
  if (process.env.VERCEL_ENV !== "production") {
    return NextResponse.json({ ok: false, error: "Manutenção permitida somente em produção" }, { status: 403 });
  }

  const url = new URL(req.url);
  if (!tokenValido(url.searchParams.get("token"))) {
    return NextResponse.json({ ok: false, error: "Não autorizado" }, { status: 401 });
  }

  const modo = url.searchParams.get("mode") || "dry-run";

  if (modo === "verify") {
    return NextResponse.json({ ok: true, mode: "verify", ...(await verificarEstado()) });
  }

  if (modo === "dry-run") {
    const { pedidos, comandas } = await lerDados();
    const alvos = construirAlvos(pedidos, comandas);
    return NextResponse.json({
      ok: true,
      mode: "dry-run",
      criterio: "palavra isolada teste/testes no nome do cliente, sem diferenciar maiúsculas",
      fingerprint: alvos.fingerprint,
      pedidosEncontrados: alvos.pedidosTeste.length,
      comandasEncontradas: alvos.comandasTeste.length,
      totalNominal: alvos.totalNominal,
      faturamentoAfetado: alvos.faturamentoAfetado,
      riscosLaterais: alvos.riscosLaterais,
      pedidos: alvos.pedidos,
      comandas: alvos.comandas,
    });
  }

  if (modo === "execute") {
    const fingerprintConfirmado = url.searchParams.get("fingerprint") || "";
    if (!fingerprintConfirmado) {
      return NextResponse.json({ ok: false, error: "Fingerprint do dry-run obrigatório" }, { status: 400 });
    }

    return comLocks(async (tokenPedidos, tokenComandas) => {
      const jaExecutada = await redis.get<RegistroMigracao>(MIGRATION_KEY);
      if (jaExecutada) {
        return NextResponse.json({ ok: true, mode: "execute", idempotente: true, ...(await verificarEstado()) });
      }

      const { pedidos, comandas } = await lerDados();
      const alvos = construirAlvos(pedidos, comandas);
      if (alvos.fingerprint !== fingerprintConfirmado) {
        return NextResponse.json(
          { ok: false, error: "Os dados mudaram desde o dry-run. Execute um novo dry-run.", fingerprintAtual: alvos.fingerprint },
          { status: 409 },
        );
      }

      if (alvos.pedidosTeste.length === 0 && alvos.comandasTeste.length === 0) {
        return NextResponse.json({ ok: true, mode: "execute", noop: true, ...(await verificarEstado()) });
      }

      const backupExistente = await redis.get<Backup>(BACKUP_KEY);
      if (backupExistente) {
        return NextResponse.json({ ok: false, error: "Backup pré-existente sem migração concluída. Operação interrompida." }, { status: 409 });
      }

      const backup: Backup = {
        migrationId: MIGRATION_ID,
        criadoEm: new Date().toISOString(),
        fingerprint: alvos.fingerprint,
        pedidos: alvos.pedidosTeste,
        comandas: alvos.comandasTeste,
      };
      const idsPedidos = new Set(alvos.pedidosTeste.map((p) => stringSegura(p.id)));
      const idsComandas = new Set(alvos.comandasTeste.map((c) => stringSegura(c.id)));
      const pedidosRestantes = pedidos.filter((p) => !idsPedidos.has(stringSegura(p.id)));
      const comandasRestantes = comandas.filter((c) => !idsComandas.has(stringSegura(c.id)));

      const registro: RegistroMigracao = {
        migrationId: MIGRATION_ID,
        executadoEm: new Date().toISOString(),
        fingerprint: alvos.fingerprint,
        pedidosRemovidos: alvos.pedidosTeste.length,
        comandasRemovidas: alvos.comandasTeste.length,
        faturamentoRemovido: alvos.faturamentoAfetado,
        backupKey: BACKUP_KEY,
      };
      const gravou = await redis.eval(
        EXECUTAR_MIGRACAO_LUA,
        [CHAVE_MUTEX_PEDIDOS, CHAVE_MUTEX_COMANDAS, "pedidos", CHAVE_COMANDAS, CHAVE_REVISAO_PEDIDOS, BACKUP_KEY, MIGRATION_KEY],
        [tokenPedidos, tokenComandas, JSON.stringify(pedidosRestantes), JSON.stringify(comandasRestantes), JSON.stringify(backup), JSON.stringify(registro), String(BACKUP_TTL)],
      ).catch(() => null);
      if (gravou !== 1) return respostaMigracaoIncerta();

      return NextResponse.json({
        ok: true,
        mode: "execute",
        pedidosRemovidos: alvos.pedidosTeste.length,
        comandasRemovidas: alvos.comandasTeste.length,
        faturamentoRemovido: alvos.faturamentoAfetado,
        backupKey: BACKUP_KEY,
        backupValidoPorDias: 30,
        restantesPedidosTeste: 0,
        restantesComandasTeste: 0,
      });
    });
  }

  if (modo === "rollback") {
    return comLocks(async (tokenPedidos, tokenComandas) => {
      const backup = await redis.get<Backup>(BACKUP_KEY);
      if (!backup) {
        return NextResponse.json({ ok: false, error: "Backup não encontrado" }, { status: 404 });
      }
      const { pedidos, comandas } = await lerDados();
      const idsPedidos = new Set(pedidos.map((p) => stringSegura(p.id)));
      const idsComandas = new Set(comandas.map((c) => stringSegura(c.id)));
      const restaurarPedidos = backup.pedidos.filter((p) => !idsPedidos.has(stringSegura(p.id)));
      const restaurarComandas = backup.comandas.filter((c) => !idsComandas.has(stringSegura(c.id)));

      const gravou = await redis.eval(
        REVERTER_MIGRACAO_LUA,
        [CHAVE_MUTEX_PEDIDOS, CHAVE_MUTEX_COMANDAS, "pedidos", CHAVE_COMANDAS, CHAVE_REVISAO_PEDIDOS, MIGRATION_KEY, ROLLBACK_KEY],
        [
          tokenPedidos, tokenComandas,
          JSON.stringify([...pedidos, ...restaurarPedidos]),
          JSON.stringify([...comandas, ...restaurarComandas]),
          JSON.stringify({ realizadoEm: new Date().toISOString(), pedidos: restaurarPedidos.length, comandas: restaurarComandas.length }),
          String(BACKUP_TTL),
        ],
      ).catch(() => null);
      if (gravou !== 1) return respostaMigracaoIncerta();

      return NextResponse.json({
        ok: true,
        mode: "rollback",
        pedidosRestaurados: restaurarPedidos.length,
        comandasRestauradas: restaurarComandas.length,
        ...(await verificarEstado()),
      });
    });
  }

  return NextResponse.json({ ok: false, error: "Modo inválido" }, { status: 400 });
}
