import { NextRequest, NextResponse } from "next/server";
import { redis } from "@/lib/redis";
import { verifyToken } from "@/lib/auth";
import { diasExpedienteValidos } from "@/lib/expedienteEconomicoCliente";
import { diaLocal, diasDiferentesParaSalvar, ERRO_HORARIO, horarioParaSalvar, lerDiasDiferentes, lerHorario, lerSemana, semanaParaSalvar, type DiaDiferenteSalvo, type DiaHorarioSalvo } from "@/lib/horarioFuncionamento";

export type ConfigPizzaria = {
  nomePizzaria: string;
  horaAbertura: number;
  minutoAbertura?: number;
  horaFechamento: number;
  minutoFechamento?: number;
  horariosSemana?: DiaHorarioSalvo[];
  diasDiferentes?: DiaDiferenteSalvo[];
  modoEconomicoCliente?: boolean;
  diasExpedienteCliente?: number[];
  chavePix: string;
  nomeTitularPix: string;
  limitePico: number;
  whatsappPizzaria: string;
  tempoEntregaDelivery: string;
  tempoEntregaRetirada: string;
  // campos do onboarding
  endereco?: string;
  // Ponto da pizzaria no mapa (Lucas, 2027-01-01): origem da rota até
  // a casa do cliente quando não há motoboy acionado/GPS ao vivo.
  enderecoLat?: number;
  enderecoLng?: number;
  aceitaDinheiro?: boolean;
  aceitaCartao?: boolean;
  temMotoboy?: boolean;
  fazDelivery?: boolean;
  aceitaRetirada?: boolean;
};

const CONFIG_PADRAO: ConfigPizzaria = {
  nomePizzaria: "Chefe da Pizza",
  horaAbertura: 18,
  horaFechamento: 23,
  chavePix: "",
  nomeTitularPix: "",
  limitePico: 0,
  whatsappPizzaria: "",
  tempoEntregaDelivery: "40-60 minutos",
  tempoEntregaRetirada: "20-30 minutos",
};

async function checkAuth(req: NextRequest) {
  const token = req.cookies.get("auth-token")?.value ?? null;
  if (!token) return null;
  const payload = await verifyToken(token);
  if (!payload || !["admin", "atendente", "dev"].includes(payload.role as string)) return null;
  return payload;
}

// Resposta de gravação: atendente nunca recebe chave/titular Pix de
// volta, em nenhum método (GET já tirava; PATCH de horário vazava).
function respostaConfig(auth: { role?: unknown }, config: ConfigPizzaria) {
  if (auth.role !== "admin" && auth.role !== "dev") {
    const { chavePix, nomeTitularPix, ...resto } = config;
    return NextResponse.json({ ok: true, config: resto });
  }
  return NextResponse.json({ ok: true, config });
}

export async function GET(req: NextRequest) {
  const auth = await checkAuth(req);
  if (!auth) return NextResponse.json({ error: "Nao autorizado" }, { status: 401 });
  const config = await redis.get<ConfigPizzaria>("config:pizzaria") ?? CONFIG_PADRAO;
  if (auth.role !== "admin" && auth.role !== "dev") {
    const { chavePix, nomeTitularPix, ...resto } = config;
    return NextResponse.json(resto);
  }
  return NextResponse.json(config);
}

// Tela que só conhece um horário (ex.: configuração inicial): com a semana já
// salva, ele vale para os dias que abrem; dia fechado continua fechado.
function horarioUnico(existing: ConfigPizzaria | null, horario: NonNullable<ReturnType<typeof lerHorario>>) {
  const semana = existing?.horariosSemana === undefined ? null : lerSemana(existing);
  return {
    ...horarioParaSalvar(horario),
    ...(semana && { horariosSemana: semanaParaSalvar(semana.map(dia => dia && horario)) }),
  };
}

export async function POST(req: NextRequest) {
  const auth = await checkAuth(req);
  if (!auth) return NextResponse.json({ error: "Nao autorizado" }, { status: 401 });

  // Só o dono (admin/dev) grava Pix, identidade e limite de pico.
  // Atendente grava horário, tempo, ponto e modo econômico; o resto
  // que vier no corpo é ignorado e vale o que já está salvo — mesmo
  // que a tela seja aberta com ?de=admin-mais.
  const podeEditarPix = auth.role === "admin" || auth.role === "dev";
  const body = await req.json();
  if ((body.modoEconomicoCliente !== undefined && typeof body.modoEconomicoCliente !== "boolean") ||
      (body.diasExpedienteCliente !== undefined && !diasExpedienteValidos(body.diasExpedienteCliente))) {
    return NextResponse.json({ error: "Selecione pelo menos um dia válido para o modo econômico." }, { status: 400 });
  }
  // Sem horário no corpo, vale o que já está salvo; com horário, ele é validado.
  const horarioEnviado = body.horaAbertura !== undefined || body.horaFechamento !== undefined;
  const novoHorario = horarioEnviado ? lerHorario(body) : null;
  if (horarioEnviado && !novoHorario) {
    return NextResponse.json({ error: ERRO_HORARIO }, { status: 400 });
  }
  const diferentesEnviados = body.diasDiferentes !== undefined;
  const novosDiferentes = diferentesEnviados ? lerDiasDiferentes(body) : null;
  if (diferentesEnviados && !novosDiferentes) {
    return NextResponse.json({ error: ERRO_HORARIO }, { status: 400 });
  }
  const semanaEnviada = body.horariosSemana !== undefined;
  const novaSemana = semanaEnviada ? lerSemana(body) : null;
  if (semanaEnviada && !novaSemana) {
    return NextResponse.json({ error: ERRO_HORARIO }, { status: 400 });
  }
  const existing = await redis.get<ConfigPizzaria>("config:pizzaria");
  // Ponto da pizzaria: os dois juntos e dentro do recorte do mapa, ou
  // nenhum (null limpa). Nunca um ponto pela metade virando origem.
  const pontoLoja = body.enderecoLat === null && body.enderecoLng === null ? null
    : typeof body.enderecoLat === "number" && typeof body.enderecoLng === "number" &&
      body.enderecoLat >= -4.239 && body.enderecoLat <= -4.176 &&
      body.enderecoLng >= -44.489 && body.enderecoLng <= -44.423
      ? { enderecoLat: body.enderecoLat, enderecoLng: body.enderecoLng } : undefined;
  if ((body.enderecoLat !== undefined || body.enderecoLng !== undefined) && pontoLoja === undefined) {
    return NextResponse.json({ error: "Ponto da pizzaria inválido" }, { status: 400 });
  }
  const config: ConfigPizzaria = {
    ...existing,
    nomePizzaria: podeEditarPix ? (body.nomePizzaria || CONFIG_PADRAO.nomePizzaria) : (existing?.nomePizzaria ?? CONFIG_PADRAO.nomePizzaria),
    horaAbertura: existing?.horaAbertura ?? CONFIG_PADRAO.horaAbertura,
    horaFechamento: existing?.horaFechamento ?? CONFIG_PADRAO.horaFechamento,
    ...(novoHorario && horarioUnico(existing, novoHorario)),
    ...(novaSemana && { horariosSemana: semanaParaSalvar(novaSemana) }),
    ...(novosDiferentes && { diasDiferentes: diasDiferentesParaSalvar(novosDiferentes) }),
    ...(body.modoEconomicoCliente !== undefined && { modoEconomicoCliente: body.modoEconomicoCliente }),
    ...(body.diasExpedienteCliente !== undefined && { diasExpedienteCliente: body.diasExpedienteCliente }),
    // atendente nao pode alterar dados de Pix: preserva o valor ja salvo, ignorando o body
    chavePix: podeEditarPix ? (body.chavePix || "") : (existing?.chavePix ?? ""),
    nomeTitularPix: podeEditarPix ? (body.nomeTitularPix || "") : (existing?.nomeTitularPix ?? ""),
    limitePico: podeEditarPix ? (Number(body.limitePico) || 0) : (existing?.limitePico ?? 0),
    whatsappPizzaria: podeEditarPix ? (body.whatsappPizzaria || "") : (existing?.whatsappPizzaria ?? ""),
    tempoEntregaDelivery: body.tempoEntregaDelivery || CONFIG_PADRAO.tempoEntregaDelivery,
    tempoEntregaRetirada: body.tempoEntregaRetirada || CONFIG_PADRAO.tempoEntregaRetirada,
    ...(podeEditarPix && body.endereco !== undefined && { endereco: body.endereco }),
    ...(pontoLoja === null ? { enderecoLat: undefined, enderecoLng: undefined } : pontoLoja ?? {}),
    ...(podeEditarPix && body.aceitaDinheiro !== undefined && { aceitaDinheiro: Boolean(body.aceitaDinheiro) }),
    ...(podeEditarPix && body.aceitaCartao !== undefined && { aceitaCartao: Boolean(body.aceitaCartao) }),
    ...(podeEditarPix && body.temMotoboy !== undefined && { temMotoboy: Boolean(body.temMotoboy) }),
    ...(podeEditarPix && body.fazDelivery !== undefined && { fazDelivery: Boolean(body.fazDelivery) }),
    ...(podeEditarPix && body.aceitaRetirada !== undefined && { aceitaRetirada: Boolean(body.aceitaRetirada) }),
  };
  await redis.set("config:pizzaria", config);
  return respostaConfig(auth, config);
}

export async function PATCH(req: NextRequest) {
  const auth = await checkAuth(req);
  if (!auth) return NextResponse.json({ error: "Nao autorizado" }, { status: 401 });

  const body = await req.json();
  const existing = await redis.get<ConfigPizzaria>("config:pizzaria") ?? CONFIG_PADRAO;
  // Identidade salva sozinha (Lucas, 2027-01-02): PATCH parcial só com
  // nome e WhatsApp, só do dono, sem tocar horário, Pix nem o resto.
  if (body.nomePizzaria !== undefined || body.whatsappPizzaria !== undefined) {
    if (auth.role !== "admin" && auth.role !== "dev") {
      return NextResponse.json({ error: "Nao autorizado" }, { status: 403 });
    }
    const nome = typeof body.nomePizzaria === "string" ? body.nomePizzaria.trim() : existing.nomePizzaria;
    const whatsapp = typeof body.whatsappPizzaria === "string" ? body.whatsappPizzaria.replace(/\D/g, "") : existing.whatsappPizzaria;
    if (!nome || nome.length > 80 || (whatsapp !== "" && (whatsapp.length < 10 || whatsapp.length > 13))) {
      return NextResponse.json({ error: "Identidade inválida" }, { status: 400 });
    }
    const config: ConfigPizzaria = { ...existing, nomePizzaria: nome, whatsappPizzaria: whatsapp };
    await redis.set("config:pizzaria", config);
    return NextResponse.json({ ok: true, config });
  }
  // Tempo estimado salva sozinho (Lucas, 2027-01-02): PATCH parcial só com
  // os tempos, sem tocar horário, Pix nem o resto. Formato gravado segue
  // "40-60 minutos", que robô e confirmação já leem.
  if (body.tempoEntregaDelivery !== undefined || body.tempoEntregaRetirada !== undefined) {
    const tempoValido = (v: unknown) => {
      const m = typeof v === "string" ? /^(\d{1,3})-(\d{1,3}) minutos$/.exec(v) : null;
      return !!m && Number(m[1]) >= 5 && Number(m[2]) <= 240 && Number(m[1]) < Number(m[2]);
    };
    if ((body.tempoEntregaDelivery !== undefined && !tempoValido(body.tempoEntregaDelivery)) ||
        (body.tempoEntregaRetirada !== undefined && !tempoValido(body.tempoEntregaRetirada))) {
      return NextResponse.json({ error: "Tempo estimado inválido" }, { status: 400 });
    }
    const config: ConfigPizzaria = {
      ...existing,
      ...(body.tempoEntregaDelivery !== undefined && { tempoEntregaDelivery: body.tempoEntregaDelivery }),
      ...(body.tempoEntregaRetirada !== undefined && { tempoEntregaRetirada: body.tempoEntregaRetirada }),
    };
    await redis.set("config:pizzaria", config);
    return respostaConfig(auth, config);
  }
  if (body.horariosSemana !== undefined || body.diasDiferentes !== undefined) {
    const semana = body.horariosSemana !== undefined ? lerSemana(body) : lerSemana(existing);
    const diferentes = body.diasDiferentes !== undefined ? lerDiasDiferentes(body) : lerDiasDiferentes(existing);
    if (!semana || !diferentes) return NextResponse.json({ error: ERRO_HORARIO }, { status: 400 });
    // Campos antigos acompanham o dia de hoje (ou o próximo aberto) para
    // quem ainda lê só horaAbertura/horaFechamento não ficar para trás.
    const hoje = diaLocal(Date.now());
    const referencia = semana[hoje] ?? semana.find(dia => dia !== null) ?? null;
    const config: ConfigPizzaria = {
      ...existing,
      horariosSemana: semanaParaSalvar(semana),
      diasDiferentes: diasDiferentesParaSalvar(diferentes),
      ...(referencia && horarioParaSalvar(referencia)),
    };
    await redis.set("config:pizzaria", config);
    return respostaConfig(auth, config);
  }
  const horario = lerHorario(body);
  if (!horario) {
    return NextResponse.json({ error: ERRO_HORARIO }, { status: 400 });
  }
  const config: ConfigPizzaria = { ...existing, ...horarioUnico(existing, horario) };
  await redis.set("config:pizzaria", config);
  return respostaConfig(auth, config);
}
