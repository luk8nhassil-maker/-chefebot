// Emprego / Trabalhe conosco (pacote ChefBot, área 10).
// GET público: só vagas abertas (cardápio). POST público: candidatura
// validada no servidor, com dedupe e aviso de baixa urgência pra loja.
// PUT/PATCH: painel (autenticado) abre/fecha/reabre vaga e marca contato.

import { NextRequest, NextResponse } from "next/server";
import { redis } from "@/lib/redis";
import { verifyToken } from "@/lib/auth";
import {
  avisoLojaCandidatura,
  candidaturaDuplicada,
  criarCandidatura,
  criarVaga,
  fecharVaga,
  marcarCandidatura,
  reabrirVaga,
  vagasAbertas,
  type EntradaCandidatura,
  type EntradaVaga,
} from "@/lib/chefbot-pacote/emprego/modelo";
import { adicionarAvisos } from "@/lib/chefbot-pacote/avisos-atendente";
import {
  lerCandidaturas,
  lerVagas,
  mutarAvisos,
  mutarCandidaturas,
  mutarVagas,
} from "@/lib/chefbot-pacote/integracao/persistencia";

async function autenticado(req: NextRequest) {
  const token = req.cookies.get("auth-token")?.value ?? null;
  if (!token) return null;
  const payload = await verifyToken(token);
  return payload && ["admin", "atendente", "dev"].includes(payload.role as string)
    ? payload
    : null;
}

export async function GET(req: NextRequest) {
  const vagas = await lerVagas(redis as never);
  if (await autenticado(req)) {
    const candidaturas = await lerCandidaturas(redis as never);
    return NextResponse.json({ ok: true, vagas, candidaturas });
  }
  return NextResponse.json({ ok: true, vagas: vagasAbertas(vagas) });
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as EntradaCandidatura | null;
  if (!body) return NextResponse.json({ ok: false, error: "Dados inválidos" }, { status: 400 });
  const vagas = await lerVagas(redis as never);
  const criada = criarCandidatura(body, vagas);
  if (!criada.ok) {
    return NextResponse.json({ ok: false, erros: criada.erros }, { status: 400 });
  }
  const candidaturas = await lerCandidaturas(redis as never);
  if (candidaturaDuplicada(candidaturas, criada.candidatura.telefoneNacional, criada.candidatura.vagaId)) {
    return NextResponse.json({ ok: true, duplicada: true });
  }
  await mutarCandidaturas(redis as never, (atuais) => [...atuais, criada.candidatura]);
  const aviso = avisoLojaCandidatura(criada.candidatura);
  await mutarAvisos(redis as never, (estado) =>
    adicionarAvisos(estado, [
      {
        id: `candidatura:${criada.candidatura.id}`,
        telefone: criada.candidatura.telefone,
        nome: criada.candidatura.nome,
        tipo: "contato",
        criadoEm: Date.now(),
        motivo: `${aviso.titulo}: ${aviso.texto}`,
      },
    ]),
  ).catch(() => {});
  return NextResponse.json({ ok: true });
}

export async function PUT(req: NextRequest) {
  if (!(await autenticado(req))) {
    return NextResponse.json({ error: "Nao autorizado" }, { status: 401 });
  }
  const body = (await req.json().catch(() => null)) as
    | { acao: "criar-vaga"; entrada: EntradaVaga }
    | { acao: "fechar-vaga" | "reabrir-vaga"; vagaId: string }
    | { acao: "marcar-contatado"; candidaturaId: string }
    | null;
  if (!body) return NextResponse.json({ ok: false }, { status: 400 });

  if (body.acao === "criar-vaga") {
    const criada = criarVaga(body.entrada);
    if (!criada.ok) return NextResponse.json({ ok: false, erros: criada.erros }, { status: 400 });
    const vagas = await mutarVagas(redis as never, (atuais) => [...atuais, criada.vaga]);
    return NextResponse.json({ ok: true, vagas });
  }
  if (body.acao === "fechar-vaga" || body.acao === "reabrir-vaga") {
    const vagas = await mutarVagas(redis as never, (atuais) =>
      atuais.map((v) =>
        v.id === body.vagaId ? (body.acao === "fechar-vaga" ? fecharVaga(v) : reabrirVaga(v)) : v,
      ),
    );
    return NextResponse.json({ ok: true, vagas });
  }
  if (body.acao === "marcar-contatado") {
    const candidaturas = await mutarCandidaturas(redis as never, (atuais) =>
      atuais.map((c) => (c.id === body.candidaturaId ? marcarCandidatura(c, "contatado") : c)),
    );
    return NextResponse.json({ ok: true, candidaturas });
  }
  return NextResponse.json({ ok: false }, { status: 400 });
}
