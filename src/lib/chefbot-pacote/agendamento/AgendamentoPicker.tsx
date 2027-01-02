"use client";

// Componente isolado do fluxo receber/agendamento (área 9/12).
// Visual escuro forte e legível, pensado pra celular: alvos de toque
// grandes, texto branco sobre fundo escuro, destaque âmbar só no escolhido.
// Não depende de CSS global — estilos inline pra integrar sem quebrar nada.

import { Fragment, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import {
  ESTADO_INICIAL,
  opcoesVisiveis,
  resumoPronto,
  transitar,
  type EstadoFluxo,
} from "./fluxo";
import { diaISOLocal, rotuloDataHora, rotuloDia, rotuloHora } from "./fuso";
import { ROTULO_TIPO, type ConfigAgendamento, type OpcaoReceber, type TipoRecebimento } from "./tipos";
import { diasDoCalendario, horariosDoDia, validarAgendamento } from "./validar";

// Segue o tema do cardápio (claro/escuro) pelas variáveis da página;
// fora dela, cai no escuro forte original. Sem preto absoluto.
const cores = {
  fundo: "var(--bg, #24201d)",
  cartao: "var(--surface, #2e2925)",
  cartaoEscolhido: "#ffe9b8",
  borda: "var(--line-strong, #4a3b2c)",
  destaque: "#ffb020",
  texto: "var(--text, #f4eee6)",
  textoSuave: "var(--text-sub, #d8c9b8)",
  desligado: "var(--text-sub, #6f6154)",
};

const estiloOpcao = (escolhida: boolean): CSSProperties => ({
  display: "flex",
  alignItems: "center",
  gap: 12,
  width: "100%",
  minHeight: 60,
  padding: "14px 16px",
  marginBottom: 10,
  borderRadius: 14,
  border: `2px solid ${escolhida ? cores.destaque : cores.borda}`,
  background: escolhida ? cores.cartaoEscolhido : cores.cartao,
  color: escolhida ? "#332e29" : cores.texto,
  fontSize: 17,
  fontWeight: 700,
  textAlign: "left",
  cursor: "pointer",
});

const estiloChip = (escolhido: boolean, desligado = false): CSSProperties => ({
  minHeight: 48,
  padding: "10px 14px",
  borderRadius: 12,
  border: `2px solid ${escolhido ? cores.destaque : cores.borda}`,
  background: escolhido ? cores.cartaoEscolhido : cores.cartao,
  color: desligado ? cores.desligado : escolhido ? "#332e29" : cores.texto,
  fontSize: 16,
  fontWeight: 700,
  cursor: desligado ? "not-allowed" : "pointer",
  whiteSpace: "nowrap",
});

const DESCRICAO: Record<OpcaoReceber, string> = {
  delivery: "Levamos até você",
  dine_in: "Comer aqui na pizzaria",
  retirada: "Sem taxa de entrega",
  agendamento: "Escolher dia e hora",
};

const TITULO_OPCAO: Record<OpcaoReceber, string> = {
  ...ROTULO_TIPO,
  agendamento: "Agendamento",
};

const estiloVoltar: CSSProperties = {
  width: "100%",
  minHeight: 48,
  marginTop: 8,
  borderRadius: 14,
  border: `2px solid ${cores.borda}`,
  background: "transparent",
  color: cores.texto,
  fontSize: 16,
  fontWeight: 700,
  cursor: "pointer",
};

export function OpcoesReceber({
  estado,
  onEscolher,
  onVoltar,
}: {
  estado: EstadoFluxo;
  onEscolher: (opcao: OpcaoReceber) => void;
  /** Voltar: receber_agendado -> calendário; pronto -> etapa anterior. */
  onVoltar?: () => void;
}) {
  // Pronto NÃO é tela em branco (auditoria item 5): mostra o resumo, deixa
  // trocar o tipo (agendamento mantido) e voltar.
  if (estado.etapa === "pronto") {
    const tipos: TipoRecebimento[] = ["delivery", "dine_in", "retirada"];
    return (
      <div>
        <h2 style={{ color: cores.texto, fontSize: 22, margin: "0 0 14px" }}>
          Como prefere receber?
        </h2>
        <p
          role="status"
          style={{ color: cores.destaque, fontSize: 17, fontWeight: 700, margin: "0 0 14px" }}
        >
          {estado.agendadoParaISO
            ? `Agendado para ${rotuloDataHora(Date.parse(estado.agendadoParaISO))} · ${TITULO_OPCAO[estado.tipo]}`
            : `Pra agora · ${TITULO_OPCAO[estado.tipo]}`}
        </p>
        {tipos.map((tipo) => (
          <button
            key={tipo}
            type="button"
            aria-pressed={estado.tipo === tipo}
            style={estiloOpcao(estado.tipo === tipo)}
            onClick={() => onEscolher(tipo)}
          >
            <span>
              {TITULO_OPCAO[tipo]}
              <span
                style={{
                  display: "block",
                  color: cores.textoSuave,
                  fontSize: 14,
                  fontWeight: 500,
                  marginTop: 2,
                }}
              >
                {DESCRICAO[tipo]}
              </span>
            </span>
          </button>
        ))}
        {onVoltar && (
          <button type="button" style={estiloVoltar} onClick={onVoltar}>
            Voltar
          </button>
        )}
      </div>
    );
  }

  const opcoes = opcoesVisiveis(estado);
  if (opcoes.length === 0) return null;
  return (
    <div>
      <h2 style={{ color: cores.texto, fontSize: 22, margin: "0 0 14px" }}>
        Como prefere receber?
      </h2>
      {estado.etapa === "receber_agendado" && (
        <p
          role="status"
          style={{
            color: cores.destaque,
            fontSize: 17,
            fontWeight: 700,
            margin: "0 0 14px",
          }}
        >
          Agendado para {rotuloDataHora(Date.parse(estado.agendadoParaISO))}
        </p>
      )}
      {opcoes.map((opcao) => (
        <button
          key={opcao}
          type="button"
          style={estiloOpcao(false)}
          onClick={() => onEscolher(opcao)}
        >
          <span>
            {TITULO_OPCAO[opcao]}
            <span
              style={{
                display: "block",
                color: cores.textoSuave,
                fontSize: 14,
                fontWeight: 500,
                marginTop: 2,
              }}
            >
              {DESCRICAO[opcao]}
            </span>
          </span>
        </button>
      ))}
      {estado.etapa === "receber_agendado" && onVoltar && (
        <button type="button" style={estiloVoltar} onClick={onVoltar}>
          Voltar e trocar dia/hora
        </button>
      )}
    </div>
  );
}

export function CalendarioAgendamento({
  config,
  agoraISO,
  inicialISO,
  onConfirmar,
  onVoltar,
  minimalista = false,
}: {
  config: ConfigAgendamento;
  /** Modal do cardápio: só título, dia, hora, resumo e confirmar. */
  minimalista?: boolean;
  /** Injetável pra teste; em produção NÃO passar (usa o relógio real). */
  agoraISO?: string;
  /** Dia/hora já escolhidos antes (voltar pra trocar mantém a escolha). */
  inicialISO?: string | null;
  onConfirmar: (agendadoParaISO: string) => void;
  onVoltar: () => void;
}) {
  // Relógio injetado (só teste; produção não passa agoraISO) manda:
  // misturar com o relógio real fazia o calendário pular para "hoje"
  // de verdade e os testes com data fixa quebrarem no dia seguinte.
  const relogio = () => {
    const injetado = agoraISO ? Date.parse(agoraISO) : NaN;
    return new Date(Number.isFinite(injetado) ? injetado : Date.now()).toISOString();
  };
  const [agora, setAgora] = useState(relogio);
  // Modal aprovado (Lucas, 2027-01-01): fileira cobre o mês seguinte
  // inteiro, com selo "próximo mês" — horizonte curto (14d) escondia
  // o mês seguinte. Cliente e servidor usam o mesmo horizonte (62d).
  const configEfetiva = useMemo(
    () => minimalista
      ? { ...config, horizonteMaxDias: Math.max(config.horizonteMaxDias ?? 0, 62) }
      : config,
    [config, minimalista],
  );
  const dias = useMemo(() => diasDoCalendario(agora, configEfetiva), [agora, configEfetiva]);
  const primeiroAberto = dias.find((d) => d.aberto)?.diaISO ?? dias[0]?.diaISO;
  const diaInicial = inicialISO ? diaISOLocal(Date.parse(inicialISO)) : undefined;
  // UX sênior (Lucas, 2027-01-01): nada aparece do nada. O primeiro dia
  // aberto já nasce escolhido, então dia, hora, resumo e confirmar estão
  // todos na tela desde a abertura, sempre no mesmo lugar — só acendem.
  const [diaEscolhido, setDiaEscolhido] = useState<string | undefined>(
    diaInicial && dias.some((d) => d.diaISO === diaInicial && d.aberto)
      ? diaInicial
      : primeiroAberto,
  );
  const [horaEscolhida, setHoraEscolhida] = useState<string | null>(inicialISO ?? null);
  const [erro, setErro] = useState<string | null>(null);
  // Dias roláveis pro lado (Lucas, 2027-01-01): toque rola nativo;
  // mouse arrasta a fileira e a rodinha anda de lado. Arrastou, o clique
  // no dia é segurado pra não trocar a escolha sem querer.
  const fileiraDias = useRef<HTMLDivElement | null>(null);
  const arrasto = useRef<{ inicioX: number; inicioScroll: number; moveu: boolean } | null>(null);
  const segurarClique = useRef(0);
  const [arrastando, setArrastando] = useState(false);
  const comecarArrasto = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!minimalista || e.pointerType === "touch" || e.button !== 0) return;
    const el = fileiraDias.current;
    if (!el) return;
    arrasto.current = { inicioX: e.clientX, inicioScroll: el.scrollLeft, moveu: false };
  };
  const moverArrasto = (e: ReactPointerEvent<HTMLDivElement>) => {
    const a = arrasto.current;
    const el = fileiraDias.current;
    if (!a || !el) return;
    const dx = e.clientX - a.inicioX;
    if (!a.moveu && Math.abs(dx) > 6) { a.moveu = true; setArrastando(true); el.setPointerCapture(e.pointerId); }
    if (a.moveu) el.scrollLeft = a.inicioScroll - dx;
  };
  const terminarArrasto = () => {
    if (arrasto.current?.moveu) segurarClique.current = Date.now();
    arrasto.current = null;
    setArrastando(false);
  };
  // Todos os meses na mesma fileira (Lucas, 2027-01-01): rolou, o mês
  // do topo troca sozinho conforme o primeiro cartão visível — sem
  // calendário cheio e sem botão de mês pra caçar.
  const [mesNaFileira, setMesNaFileira] = useState<string | null>(null);
  const atualizarMesRolagem = () => {
    const el = fileiraDias.current;
    if (!el) return;
    const botoes = el.querySelectorAll<HTMLElement>("button[data-dia]");
    for (const b of botoes) {
      if (b.offsetLeft + b.offsetWidth > el.scrollLeft + 8) {
        const mes = b.dataset.dia?.slice(0, 7) ?? null;
        setMesNaFileira((atual) => (atual === mes ? atual : mes));
        return;
      }
    }
  };
  // Trocar reserva longe (mês seguinte): a fileira já abre no dia
  // escolhido, não no começo — senão a escolha fica escondida.
  useEffect(() => {
    if (!minimalista) return;
    const el = fileiraDias.current;
    const alvo = diaEscolhido ? el?.querySelector<HTMLElement>(`button[data-dia="${diaEscolhido}"]`) : null;
    if (el && alvo && alvo.offsetLeft > el.clientWidth) el.scrollLeft = Math.max(0, alvo.offsetLeft - 8);
    atualizarMesRolagem();
    // Só na abertura: depois quem manda é a rolagem do cliente.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const horarios = useMemo(
    () => (diaEscolhido ? horariosDoDia(diaEscolhido, agora, configEfetiva) : []),
    [diaEscolhido, agora, configEfetiva],
  );

  const diaSel = dias.find((d) => d.diaISO === diaEscolhido);
  // Mês visível (auditoria Lucas, 2027-01-01): sem ele, a fileira de dias
  // não diz de que mês é o número. Fica ao lado de "Dia", sempre no mesmo
  // lugar; só o texto troca quando o dia escolhido muda de mês.
  const mesReferencia = mesNaFileira ?? diaSel?.diaISO.slice(0, 7);
  const mesBruto = mesReferencia
    ? new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric" }).format(
        new Date(`${mesReferencia}-15T12:00:00`),
      )
    : "";
  const mesVisivel = mesBruto ? mesBruto.charAt(0).toUpperCase() + mesBruto.slice(1) : "";
  // Sair do mês atual tem que ser óbvio (Lucas, 2027-01-01): selo fixo
  // ao lado do mês — "mês atual" vira "próximo mês" em verde-água leve
  // ao rolar — e os cartões do mês seguinte ganham o mesmo tom leve.
  // O selo nasce na tela (nada aparece do nada); só texto e cor trocam.
  const mesAtual = diaISOLocal(Date.parse(agora)).slice(0, 7);
  const distanciaDoMes = (mes: string) =>
    (Number(mes.slice(0, 4)) - Number(mesAtual.slice(0, 4))) * 12 +
    (Number(mes.slice(5, 7)) - Number(mesAtual.slice(5, 7)));
  const distanciaVisivel = mesReferencia ? distanciaDoMes(mesReferencia) : 0;
  const seloMes =
    distanciaVisivel <= 0 ? "mês atual" : distanciaVisivel === 1 ? "próximo mês" : `em ${distanciaVisivel} meses`;
  return (
    <section aria-label="Calendário de agendamento" style={minimalista ? { textAlign: "left", padding: 0, fontFamily: "inherit" } : { background: cores.cartao, border: `1px solid ${cores.borda}`, borderRadius: 20, padding: "18px 16px 16px", boxShadow: "0 10px 30px rgba(51,46,41,.08)", textAlign: "left" }}>
      {minimalista ? (<>
        <h2 style={{ color: cores.texto, fontFamily: "var(--font-ui, Archivo, sans-serif)", fontSize: 25, lineHeight: 1.12, letterSpacing: "-.03em", margin: "0 44px 5px 0", fontWeight: 650 }}>Agendar</h2>
        {/* Espaçamento por grupo (Lucas, 2027-01-01): grupos longe,
            dentro junto. Título respira antes do Dia; rótulo colado
            no seu grupo; reserva e Confirmar colados como um bloco. */}
        <p style={{ color: cores.textoSuave, fontSize: 14.5, lineHeight: 1.4, margin: "0 0 26px" }}>Escolha dia e hora</p>
      </>) : (<>
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 4 }}>
        <span aria-hidden="true" style={{ display: "grid", placeItems: "center", width: 38, height: 38, borderRadius: 12, background: "#ffe9b8", fontSize: 19 }}>📅</span>
        <h2 style={{ color: cores.texto, fontSize: 20, lineHeight: 1.15, margin: 0, fontWeight: 850 }}>Agendar pra quando?</h2>
      </div>
      <p style={{ color: cores.textoSuave, fontSize: 14, lineHeight: 1.45, margin: "0 0 18px 48px" }}>Escolha o dia e a hora. A gente guarda sua reserva.</p>
      </>)}

      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: minimalista ? 8 : 10 }}>
        {!minimalista && <span style={{ display: "grid", placeItems: "center", width: 24, height: 24, borderRadius: "50%", background: cores.destaque, color: "#332e29", fontSize: 13, fontWeight: 900 }}>1</span>}
        <strong style={minimalista ? { color: cores.textoSuave, fontSize: 12, fontWeight: 600, letterSpacing: ".09em", textTransform: "uppercase" } : { color: cores.texto, fontSize: 15 }}>{minimalista ? "Dia" : "Escolha o dia"}</strong>
        {minimalista && mesVisivel && <span style={{ marginLeft: "auto", display: "inline-flex", alignItems: "center", gap: 7, minWidth: 0 }}><span style={{ color: cores.texto, fontSize: 14, fontWeight: 600, letterSpacing: "-.01em", whiteSpace: "nowrap" }}>{mesVisivel}</span><span style={{ flex: "0 0 auto", minWidth: 86, textAlign: "center", borderRadius: 999, padding: "3px 9px", fontSize: 11, fontWeight: 600, letterSpacing: ".02em", whiteSpace: "nowrap", background: distanciaVisivel > 0 ? "#dff3ee" : "color-mix(in srgb, var(--text, #332e29) 6%, transparent)", color: distanciaVisivel > 0 ? "#24705f" : cores.textoSuave, transition: "background .18s ease, color .18s ease" }}>{seloMes}</span></span>}
      </div>
      <div ref={fileiraDias} role="group" aria-label="Dia"
        onScroll={minimalista ? atualizarMesRolagem : undefined}
        onPointerDown={comecarArrasto} onPointerMove={moverArrasto} onPointerUp={terminarArrasto} onPointerCancel={terminarArrasto}
        onClickCapture={(e) => { if (segurarClique.current && Date.now() - segurarClique.current < 1000) { segurarClique.current = 0; e.preventDefault(); e.stopPropagation(); } }}
        onWheel={(e) => { const el = fileiraDias.current; if (minimalista && el && Math.abs(e.deltaY) > Math.abs(e.deltaX)) el.scrollLeft += e.deltaY; }}
        style={{ display: "flex", gap: 8, overflowX: "auto", overflowY: "hidden", padding: minimalista ? "2px 2px 6px" : "2px 2px 10px", scrollbarWidth: "none", ...(minimalista ? { cursor: arrastando ? "grabbing" : "grab", touchAction: "pan-x", overscrollBehaviorX: "contain", WebkitOverflowScrolling: "touch", userSelect: "none" } : {}) }}>
        {dias.map((dia, indice) => {
          const sel = diaEscolhido === dia.diaISO;
          const partes = rotuloDia(dia.diaISO).split(", ");
          // Referência do Lucas (2027-01-01): fileira de cartões com faixa
          // colorida no topo (dia da semana) e número grande embaixo;
          // sábado e domingo em coral suave (vermelho forte parecia erro).
          // Só nos dias do modal.
          const diaSemana = new Date(`${dia.diaISO}T12:00:00`).getDay();
          const fimDeSemana = diaSemana === 0 || diaSemana === 6;
          // Escolhido com destaque de verdade (auditoria): faixa mais
          // forte, borda grossa, fundo tingido, sombra e leve subida —
          // bate o olho e sabe qual dia está marcado, sem peso na letra.
          // Peso só no escolhido (Lucas, 2027-01-01): não selecionado
          // leve em tudo — faixa, número, mês, borda e sombra — pra
          // fileira respirar e o olho ir direto ao dia marcado.
          const corFaixa = fimDeSemana ? (sel ? "#f4b3a4" : "#ffe7e1") : sel ? "#6d7cff" : "color-mix(in srgb, #8b9cf9 15%, transparent)";
          const corNumero = fimDeSemana ? (sel ? "#a8432f" : "#d97763") : sel ? "#5563e8" : "color-mix(in srgb, var(--text, #332e29) 82%, transparent)";
          const mesCurto = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"][Number(dia.diaISO.slice(5, 7)) - 1];
          const mesSeguinte = minimalista && distanciaDoMes(dia.diaISO.slice(0, 7)) > 0;
          const virouMes = minimalista && indice > 0 && dia.diaISO.slice(0, 7) !== dias[indice - 1].diaISO.slice(0, 7);
          const nomeMes = new Intl.DateTimeFormat("pt-BR", { month: "long" }).format(new Date(`${dia.diaISO}T12:00:00`));
          return (
            <Fragment key={dia.diaISO}>
            {virouMes && <span aria-hidden="true" style={{ flex: "0 0 auto", alignSelf: "stretch", display: "grid", placeItems: "center", writingMode: "vertical-rl", transform: "rotate(180deg)", background: "#dff3ee", color: "#24705f", borderRadius: 999, fontSize: 11, fontWeight: 600, letterSpacing: ".12em", textTransform: "uppercase", padding: "8px 3px" }}>{nomeMes}</span>}
            <button data-dia={dia.diaISO} type="button" disabled={!dia.aberto} aria-pressed={sel} aria-label={minimalista ? rotuloDia(dia.diaISO) : undefined} title={dia.motivoFechado ?? undefined}
              style={minimalista ? { flex: "0 0 66px", minHeight: 80, borderRadius: 16, borderWidth: 1, borderStyle: "solid", borderColor: sel ? (fimDeSemana ? "#e0785f" : corFaixa) : mesSeguinte ? "color-mix(in srgb, #2fa38a 24%, transparent)" : "color-mix(in srgb, var(--text, #332e29) 8%, transparent)", background: sel ? `color-mix(in srgb, ${corFaixa} 22%, ${cores.cartao})` : mesSeguinte ? `color-mix(in srgb, #2fa38a 9%, ${cores.cartao})` : cores.cartao, color: cores.texto, cursor: dia.aberto ? "pointer" : "not-allowed", opacity: dia.aberto ? 1 : .45, padding: 0, overflow: "hidden", transform: sel ? "translateY(-2px)" : "none", boxShadow: sel ? (fimDeSemana ? "0 12px 26px rgba(224,120,95,.32)" : "0 12px 26px rgba(85,99,232,.28)") : "none", transition: "background .18s ease, border-color .18s ease, box-shadow .18s ease, transform .18s ease", fontFamily: "inherit" } : { flex: "0 0 72px", minHeight: 68, borderRadius: 16, border: `2px solid ${sel ? cores.destaque : cores.borda}`, background: sel ? "#ffe9b8" : cores.fundo, color: !dia.aberto ? cores.desligado : sel ? "#332e29" : cores.texto, cursor: dia.aberto ? "pointer" : "not-allowed", opacity: dia.aberto ? 1 : .55, padding: "9px 4px", boxShadow: sel ? "0 6px 16px rgba(255,176,32,.28)" : "none" }}
              onClick={() => { setDiaEscolhido(dia.diaISO); setHoraEscolhida(null); setErro(null); }}>
              <span style={minimalista ? { display: "block", background: corFaixa, color: fimDeSemana ? (sel ? "#8f3524" : "#c46552") : sel ? "#fff" : "color-mix(in srgb, var(--text, #332e29) 55%, #5563e8)", fontSize: 11.5, fontWeight: sel ? 650 : 500, letterSpacing: ".04em", textTransform: "uppercase", padding: "7px 2px 6px", transition: "background .18s ease, color .18s ease" } : { display: "block", fontSize: 12, fontWeight: 750, textTransform: "capitalize" }}>{partes[0]?.replace(".", "")}</span>
              <span style={minimalista ? { display: "block", color: corNumero, fontSize: 25, lineHeight: 1.15, fontWeight: sel ? 700 : 450, letterSpacing: "-.02em", padding: "8px 2px 1px", transition: "color .18s ease" } : { display: "block", fontSize: 17, fontWeight: 900, marginTop: 4 }}>{minimalista ? String(Number(dia.diaISO.slice(8, 10))) : partes[1] ?? rotuloDia(dia.diaISO)}</span>
              {minimalista && <span style={{ display: "block", color: sel ? corNumero : mesSeguinte ? "color-mix(in srgb, #2fa38a 72%, var(--text, #332e29))" : cores.textoSuave, fontSize: 10.5, fontWeight: sel ? 650 : 500, letterSpacing: ".07em", textTransform: "uppercase", padding: "0 2px 8px" }}>{mesCurto}</span>}
              {!dia.aberto && <span style={{ display: "block", fontSize: 10.5, fontWeight: minimalista ? 500 : 700, marginTop: 2 }}>Fechado</span>}
            </button>
            </Fragment>
          );
        })}
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 8, margin: minimalista ? "22px 0 8px" : "8px 0 10px" }}>
        {!minimalista && <span style={{ display: "grid", placeItems: "center", width: 24, height: 24, borderRadius: "50%", background: cores.destaque, color: "#332e29", fontSize: 13, fontWeight: 900 }}>2</span>}
        <strong style={minimalista ? { color: cores.textoSuave, fontSize: 12, fontWeight: 600, letterSpacing: ".09em", textTransform: "uppercase" } : { color: cores.texto, fontSize: 15 }}>{minimalista ? "Hora" : "Escolha a hora"}</strong>
        {diaSel && <span style={{ color: cores.textoSuave, fontSize: 13, fontWeight: minimalista ? 500 : 650, minWidth: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>· {rotuloDia(diaSel.diaISO)}</span>}
        {/* Período único (Lucas, 2027-01-01): a pizzaria abre às 18h,
            então as horas são só da noite — selo fixo no mesmo lugar,
            sem agrupar tarde/noite nem inventar outro período. */}
        {minimalista && <span style={{ marginLeft: "auto", flex: "0 0 auto", borderRadius: 999, padding: "3px 10px", fontSize: 11, fontWeight: 600, letterSpacing: ".02em", whiteSpace: "nowrap", background: "color-mix(in srgb, #6d7cff 14%, transparent)", color: "color-mix(in srgb, #6d7cff 72%, var(--text, #332e29))" }}>Noite</span>}
      </div>
      {horarios.length === 0 ? (
        <p role="status" style={{ color: cores.textoSuave, background: cores.fundo, border: `1px dashed ${cores.borda}`, borderRadius: 14, fontSize: 14.5, lineHeight: 1.45, margin: minimalista ? "0 0 24px" : "0 0 14px", padding: "14px" }}>Sem horário livre nesse dia. Escolha outro dia.</p>
      ) : (
        <div role="group" aria-label="Hora" style={{ display: "grid", gridTemplateColumns: minimalista ? "repeat(auto-fill, minmax(96px, 1fr))" : "repeat(auto-fill, minmax(76px, 1fr))", gap: minimalista ? 12 : 8, marginBottom: minimalista ? 24 : 14, ...(minimalista ? { maxHeight: 180, overflowY: "auto", padding: "4px 4px 4px 0", scrollbarWidth: "thin" } : {}) }}>
          {horarios.map((iso) => {
            const sel = horaEscolhida === iso;
            return <button key={iso} type="button" aria-pressed={sel} style={minimalista ? { minHeight: 52, borderRadius: 999, border: "1.5px solid transparent", background: sel ? cores.texto : "color-mix(in srgb, var(--text, #332e29) 5%, transparent)", color: sel ? cores.fundo : "color-mix(in srgb, var(--text, #332e29) 82%, transparent)", fontSize: 15.5, fontWeight: sel ? 700 : 500, letterSpacing: "-.01em", cursor: "pointer", boxShadow: sel ? "0 10px 24px rgba(51,46,41,.22)"   : "none", transition: "background .18s ease, color .18s ease, box-shadow .18s ease", fontFamily: "inherit" } : { minHeight: 48, borderRadius: 13, border: `2px solid ${sel ? cores.destaque : cores.borda}`, background: sel ? cores.destaque : cores.fundo, color: sel ? "#332e29" : cores.texto, fontSize: 15.5, fontWeight: 850, cursor: "pointer", boxShadow: sel ? "0 6px 16px rgba(255,176,32,.30)" : "none" }} onClick={() => { setHoraEscolhida(iso); setErro(null); }}>{rotuloHora(Date.parse(iso))}</button>;
          })}
        </div>
      )}

      {minimalista ? (
        // Resumo sempre no mesmo lugar e tamanho: só o texto acende.
        // Hierarquia (Lucas, 2027-01-01): a data salta grande e forte;
        // "Sua reserva" e o texto de espera ficam pequenos e leves —
        // antes estava tudo no mesmo peso e o olho não sabia onde ir.
        <div role="status" style={{ minHeight: 72, display: "grid", placeItems: "center", background: horaEscolhida ? "color-mix(in srgb, #ffb020 16%, transparent)" : "color-mix(in srgb, var(--text, #332e29) 4%, transparent)", border: "1.5px solid transparent", borderRadius: 22, padding: "10px 16px", margin: "0 0 10px", textAlign: "center", color: horaEscolhida ? cores.texto : cores.textoSuave, transition: "background .18s ease, color .18s ease" }}>
          {horaEscolhida ? <span><span style={{ display: "block", fontSize: 10.5, fontWeight: 600, letterSpacing: ".08em", textTransform: "uppercase", opacity: .62 }}>Sua reserva</span><strong style={{ display: "block", fontSize: 23, lineHeight: 1.2, marginTop: 3, fontWeight: 700, letterSpacing: "-.02em" }}>{rotuloDataHora(Date.parse(horaEscolhida))}</strong></span> : <span style={{ fontSize: 13.5, fontWeight: 500 }}>{diaSel ? `${rotuloDia(diaSel.diaISO)} · escolha a hora` : "Escolha o dia e a hora"}</span>}
        </div>
      ) : horaEscolhida && <div role="status" style={{ display: "flex", gap: 10, alignItems: "center", background: "#fff4d6", border: "1px solid #f2cf7e", borderRadius: 14, padding: "12px 14px", marginBottom: 12, color: "#4a3a1f" }}><span aria-hidden="true">✓</span><span style={{ fontSize: 14.5, lineHeight: 1.4 }}><strong>Sua reserva:</strong> {rotuloDataHora(Date.parse(horaEscolhida))}</span></div>}
      {erro && <p role="alert" style={{ color: "#9a3412", background: "#fff1e8", border: "1px solid #f3c2a8", borderRadius: 14, fontSize: 14.5, fontWeight: 700, lineHeight: 1.45, margin: "0 0 12px", padding: "12px 14px" }}>{erro}</p>}

      <button type="button" disabled={!horaEscolhida} style={minimalista ? { width: "100%", minHeight: 58, borderRadius: 999, border: "none", background: horaEscolhida ? "linear-gradient(180deg, #ffb93a, #ffa812)" : "color-mix(in srgb, var(--text, #332e29) 8%, transparent)", color: horaEscolhida ? "#332e29" : cores.desligado, fontSize: 16.5, fontWeight: 650, letterSpacing: "-.01em", cursor: horaEscolhida ? "pointer" : "not-allowed", boxShadow: horaEscolhida ? "0 14px 30px rgba(255,168,18,.38)" : "none", padding: "10px 14px", transition: "background .18s ease, color .18s ease, box-shadow .18s ease", fontFamily: "inherit" } : { width: "100%", minHeight: 56, borderRadius: 16, border: "none", background: horaEscolhida ? cores.destaque : cores.fundo, color: horaEscolhida ? "#332e29" : cores.desligado, fontSize: 16.5, fontWeight: 900, cursor: horaEscolhida ? "pointer" : "not-allowed", boxShadow: horaEscolhida ? "0 8px 20px rgba(255,176,32,.35)" : "none", padding: "10px 14px" }}
        onClick={() => { if (!horaEscolhida) return; const agoraDoClique = relogio(); const validacao = validarAgendamento(horaEscolhida, agoraDoClique, configEfetiva); if (!validacao.ok) { setErro(validacao.mensagem); setHoraEscolhida(null); setAgora(agoraDoClique); return; } onConfirmar(validacao.agendadoParaISO); }}>
        {minimalista ? "Continuar" : horaEscolhida ? `Agendar para ${rotuloDataHora(Date.parse(horaEscolhida))}` : "Escolha um horário"}
      </button>
      {!minimalista && <button type="button" onClick={onVoltar} style={{ ...estiloVoltar, border: "none", minHeight: 46, marginTop: 4, color: cores.textoSuave, fontSize: 14.5 }}>Voltar</button>}
    </section>
  );
}

/**
 * Fluxo completo isolado: receber (4) -> calendário -> receber (3) -> pronto.
 * Chama onPronto com o tipo e o agendamento (ou null = pra agora), e o
 * checkout segue normal a partir daí.
 */
export function FluxoReceber({
  config,
  agoraISO,
  onPronto,
}: {
  config: ConfigAgendamento;
  agoraISO?: string;
  onPronto: (resumo: {
    tipoEntrega: TipoRecebimento;
    agendadoParaISO: string | null;
  }) => void;
}) {
  const [estado, setEstado] = useState<EstadoFluxo>(ESTADO_INICIAL);
  const [ultimoAgendadoISO, setUltimoAgendadoISO] = useState<string | null>(null);

  const aplicar = (proximo: EstadoFluxo) => {
    setEstado(proximo);
    const resumo = resumoPronto(proximo);
    if (resumo) onPronto(resumo);
  };

  if (estado.etapa === "calendario") {
    return (
      <CalendarioAgendamento
        config={config}
        agoraISO={agoraISO}
        inicialISO={ultimoAgendadoISO}
        onConfirmar={(iso) => {
          setUltimoAgendadoISO(iso);
          aplicar(transitar(estado, { tipo: "escolher_data_hora", agendadoParaISO: iso }).estado);
        }}
        onVoltar={() => aplicar(transitar(estado, { tipo: "voltar" }).estado)}
      />
    );
  }

  return (
    <OpcoesReceber
      estado={estado}
      onEscolher={(opcao) =>
        aplicar(transitar(estado, { tipo: "escolher_opcao", opcao }).estado)
      }
      onVoltar={() => aplicar(transitar(estado, { tipo: "voltar" }).estado)}
    />
  );
}
