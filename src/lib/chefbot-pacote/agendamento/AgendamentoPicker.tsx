"use client";

// Componente isolado do fluxo receber/agendamento (área 9/12).
// Visual escuro forte e legível, pensado pra celular: alvos de toque
// grandes, texto branco sobre fundo escuro, destaque âmbar só no escolhido.
// Não depende de CSS global — estilos inline pra integrar sem quebrar nada.

import { useMemo, useState, type CSSProperties } from "react";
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

const cores = {
  fundo: "#171310",
  cartao: "#241d18",
  cartaoEscolhido: "#3a2a12",
  borda: "#4a3b2c",
  destaque: "#ffb020",
  texto: "#ffffff",
  textoSuave: "#d8c9b8",
  desligado: "#6f6154",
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
  color: cores.texto,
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
  color: desligado ? cores.desligado : cores.texto,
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
}: {
  config: ConfigAgendamento;
  /** Injetável pra teste; em produção NÃO passar (usa o relógio real). */
  agoraISO?: string;
  /** Dia/hora já escolhidos antes (voltar pra trocar mantém a escolha). */
  inicialISO?: string | null;
  onConfirmar: (agendadoParaISO: string) => void;
  onVoltar: () => void;
}) {
  // Relógio efetivo = o mais tarde entre o injetado (teste) e o real:
  // se a integração passar um agoraISO velho, ele não congela a tela.
  const relogio = () => {
    const real = Date.now();
    const injetado = agoraISO ? Date.parse(agoraISO) : NaN;
    return new Date(Number.isFinite(injetado) ? Math.max(real, injetado) : real).toISOString();
  };
  const [agora, setAgora] = useState(relogio);
  const dias = useMemo(() => diasDoCalendario(agora, config), [agora, config]);
  const primeiroAberto = dias.find((d) => d.aberto)?.diaISO ?? dias[0]?.diaISO;
  const diaInicial = inicialISO ? diaISOLocal(Date.parse(inicialISO)) : undefined;
  const [diaEscolhido, setDiaEscolhido] = useState<string | undefined>(
    diaInicial && dias.some((d) => d.diaISO === diaInicial && d.aberto)
      ? diaInicial
      : primeiroAberto,
  );
  const [horaEscolhida, setHoraEscolhida] = useState<string | null>(inicialISO ?? null);
  const [erro, setErro] = useState<string | null>(null);

  const horarios = useMemo(
    () => (diaEscolhido ? horariosDoDia(diaEscolhido, agora, config) : []),
    [diaEscolhido, agora, config],
  );

  return (
    <div style={{ background: cores.fundo, padding: 4 }}>
      <h2 style={{ color: cores.texto, fontSize: 22, margin: "0 0 6px" }}>
        Agendar pra quando?
      </h2>
      <p style={{ color: cores.textoSuave, fontSize: 15, margin: "0 0 16px" }}>
        Escolha o dia e a hora. O pedido entra na cozinha na hora certa.
      </p>

      <div
        role="group"
        aria-label="Dia"
        style={{ display: "flex", gap: 8, overflowX: "auto", paddingBottom: 8 }}
      >
        {dias.map((dia) => (
          <button
            key={dia.diaISO}
            type="button"
            disabled={!dia.aberto}
            aria-pressed={diaEscolhido === dia.diaISO}
            title={dia.motivoFechado ?? undefined}
            style={estiloChip(diaEscolhido === dia.diaISO, !dia.aberto)}
            onClick={() => {
              setDiaEscolhido(dia.diaISO);
              setHoraEscolhida(null);
              setErro(null);
            }}
          >
            {rotuloDia(dia.diaISO)}
          </button>
        ))}
      </div>

      {horarios.length === 0 ? (
        <p role="status" style={{ color: cores.textoSuave, fontSize: 16, margin: "16px 0" }}>
          Sem horário livre nesse dia. Escolha outro dia.
        </p>
      ) : (
        <div
          role="group"
          aria-label="Hora"
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(84px, 1fr))",
            gap: 8,
            margin: "12px 0",
          }}
        >
          {horarios.map((iso) => (
            <button
              key={iso}
              type="button"
              aria-pressed={horaEscolhida === iso}
              style={estiloChip(horaEscolhida === iso)}
              onClick={() => { setHoraEscolhida(iso); setErro(null); }}
            >
              {rotuloHora(Date.parse(iso))}
            </button>
          ))}
        </div>
      )}

      {erro && (
        <p role="alert" style={{ color: cores.destaque, fontSize: 16, fontWeight: 700, margin: "12px 0 0" }}>
          {erro}
        </p>
      )}

      <button
        type="button"
        disabled={!horaEscolhida}
        style={{
          width: "100%",
          minHeight: 56,
          borderRadius: 14,
          border: "none",
          background: horaEscolhida ? cores.destaque : cores.cartao,
          color: horaEscolhida ? "#1d1405" : cores.desligado,
          fontSize: 18,
          fontWeight: 800,
          cursor: horaEscolhida ? "pointer" : "not-allowed",
          marginTop: 8,
        }}
        onClick={() => {
          if (!horaEscolhida) return;
          // Revalida na hora de confirmar: escolheu e demorou, a
          // antecedência mínima pode ter vencido — a tela não promete
          // horário que a validação (e o servidor) recusaria.
          const agoraDoClique = relogio();
          const validacao = validarAgendamento(horaEscolhida, agoraDoClique, config);
          if (!validacao.ok) {
            setErro(validacao.mensagem);
            setHoraEscolhida(null);
            setAgora(agoraDoClique);
            return;
          }
          onConfirmar(validacao.agendadoParaISO);
        }}
      >
        {horaEscolhida
          ? `Agendar para ${rotuloDataHora(Date.parse(horaEscolhida))}`
          : "Escolha um horário"}
      </button>
      <button type="button" onClick={onVoltar} style={estiloVoltar}>
        Voltar
      </button>
    </div>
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
