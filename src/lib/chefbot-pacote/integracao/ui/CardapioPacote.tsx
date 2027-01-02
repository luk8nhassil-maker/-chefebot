"use client";

// Cardápio (pacote ChefBot, áreas 9/10): Trabalhe conosco (botão +
// formulário) e escolha de agendamento no checkout. O servidor
// revalida tudo (vaga, candidatura, horário) — aqui é só a tela.

import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { FormularioTrabalheConosco } from "../../emprego/componentes";
import type { Vaga } from "../../emprego/modelo";
import { CalendarioAgendamento } from "../../agendamento/AgendamentoPicker";
import { rotuloDataHora, type ConfigAgendamento } from "../../agendamento";
import { horarioNaData, lerSemana, type ConfigHorario } from "../../../horarioFuncionamento";

function IconeMaleta({ tamanho = 17 }: { tamanho?: number }) {
  return (
    <svg data-icone-maleta="sim" width={tamanho} height={tamanho} viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false" style={{ flexShrink: 0 }}>
      <path d="M9 7V5.8C9 4.8 9.8 4 10.8 4h2.4C14.2 4 15 4.8 15 5.8V7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <rect x="3.5" y="7" width="17" height="12.5" rx="2.5" stroke="currentColor" strokeWidth="2" />
      <path d="M3.5 12.2h17M9.5 12.2v1.6c0 .7.6 1.2 1.3 1.2h2.4c.7 0 1.3-.5 1.3-1.2v-1.6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function TrabalheConoscoCardapio({ lugar = "topo" }: { lugar?: "topo" | "rodape" } = {}) {
  const [vagas, setVagas] = useState<Vaga[]>([]);
  const [carregado, setCarregado] = useState(false);
  const [aberto, setAberto] = useState(false);
  useEffect(() => {
    fetch("/api/emprego", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((dados) => setVagas(dados?.vagas ?? []))
      .catch(() => {})
      .finally(() => setCarregado(true));
    // Link do WhatsApp (cardapio#trabalhe-conosco) abre o formulário direto.
    if (window.location.hash === "#trabalhe-conosco") queueMicrotask(() => setAberto(true));
  }, []);
  // Decisão de Lucas (2027-01-01): sem vaga real o botão SOME do topo
  // (cardápio limpo pra pedir) e sobra só um convite discreto no rodapé
  // pra deixar contato. Com vaga real, topo forte: maleta + nome +
  // bolinha "tem vaga". Nome mantido: maleta sozinha nem todo mundo lê.
  // Nada aparece antes da resposta real: nunca anuncia vaga falsa nem
  // pisca rodapé à toa.
  const temVaga = vagas.some((v) => v.status === "aberta");
  const mostrarTopo = carregado && lugar === "topo" && temVaga;
  const mostrarRodape = carregado && lugar === "rodape" && !temVaga;
  return (
    <>
      {mostrarRodape && (
        <button
          type="button"
          onClick={() => setAberto(true)}
          data-tem-vaga="nao"
          data-lugar="rodape"
          aria-label="Quer trabalhar aqui? Deixe seu contato"
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            margin: "0 auto",
            gap: 6,
            minHeight: 44,
            padding: "8px 10px",
            border: "none",
            background: "transparent",
            color: "var(--text-secondary, #7d7264)",
            fontSize: 12.5,
            fontWeight: 650,
            cursor: "pointer",
            fontFamily: "system-ui, -apple-system, sans-serif",
            textDecoration: "underline",
            textUnderlineOffset: 3,
          }}
        >
          <IconeMaleta tamanho={15} />
          Quer trabalhar aqui? Deixe seu contato
        </button>
      )}
      {mostrarTopo && (
      <button
        type="button"
        onClick={() => setAberto(true)}
        data-tem-vaga="sim"
        data-lugar="topo"
        aria-label="Trabalhe conosco — tem vaga aberta"
        style={{
          flexShrink: 1,
          minWidth: 0,
          whiteSpace: "nowrap",
          minHeight: 44,
          padding: "8px clamp(8px, 2.5vw, 14px)",
          borderRadius: 12,
          display: "inline-flex",
          alignItems: "center",
          gap: 7,
          border: "2px solid #e8930c",
          background: "#ffb020",
          color: "#3a2f1f",
          boxShadow: "0 2px 8px rgba(232,147,12,.35)",
          fontSize: "clamp(12px, 3.4vw, 14px)",
          fontWeight: 800,
          cursor: "pointer",
          fontFamily: "system-ui, -apple-system, sans-serif",
          transition: "background .25s ease, border-color .25s ease, color .25s ease",
        }}
      >
        <IconeMaleta />
        Trabalhe conosco
        {temVaga && (
          <span
            aria-hidden="true"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 5,
              padding: "2px 8px",
              borderRadius: 999,
              background: "#3a2f1f",
              color: "#ffd98a",
              fontSize: 10.5,
              fontWeight: 800,
              letterSpacing: ".2px",
            }}
          >
            <span style={{ width: 7, height: 7, borderRadius: "50%", background: "#ffb020" }} />
            tem vaga
          </span>
        )}
      </button>
      )}
      {/* Portal: o botão mora dentro do topo de vidro e backdrop-filter
          prende position:fixed dentro da barra — o formulário nasceria
          do tamanho do topo. No body ele cobre a tela como antes. */}
      {aberto && createPortal(
        <div
          role="dialog" 
          aria-modal="true"
          aria-label="Trabalhe conosco"
          onClick={() => setAberto(false)}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 300,
            background: "rgba(51,46,41,0.65)",
            overflowY: "auto",
            padding: "16px 12px",
            boxSizing: "border-box",
          }}
        >
          <div
            id="trabalhe-conosco"
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: 560, margin: "0 auto", textAlign: "left" }}
          >
            <button
              type="button"
              onClick={() => setAberto(false)}
              aria-label="Fechar"
              style={{
                display: "block",
                marginLeft: "auto",
                marginBottom: 8,
                width: 40,
                height: 40,
                borderRadius: 12,
                border: "1px solid var(--border, #e3dcd2)",
                background: "var(--surface, #fffdf9)",
                color: "var(--foreground, #332e29)",
                fontWeight: 800,
                boxShadow: "var(--shadow-md, 0 4px 12px rgba(51,46,41,.08))",
                fontSize: 18,
                cursor: "pointer",
              }}
            >
              ✕
            </button>
            <FormularioTrabalheConosco
              vagas={vagas}
              onEnviar={async (entrada) => {
                const r = await fetch("/api/emprego", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify(entrada),
                });
                if (!r.ok) throw new Error("candidatura");
              }}
            />
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}

/**
 * Agendamento no checkout (Lucas, 2027-01-01): reservar pra outro dia
 * (aniversário etc.) pelo calendário. O tipo de recebimento continua
 * sendo escolhido na tela "Como prefere receber?"; aqui é só dia/hora.
 * Horário vem do cardápio quando conhecido; o servidor revalida com a
 * config real + feriados e recusa fora do expediente.
 */
export function AgendamentoCheckout({
  onEscolher,
  valor = null,
  horario,
  abertoInicial = false,
  resumoAbaixo = true,
  onFechar,
  aposConfirmar,
}: {
  onEscolher: (agendadoParaISO: string | null) => void;
  valor?: string | null;
  /** Horário do cardápio: semana e dias diferentes, quando a loja salvou. */
  horario?: ConfigHorario;
  abertoInicial?: boolean;
  /** Na tela "Como prefere receber?" o resumo já vai na opção: nada abaixo. */
  resumoAbaixo?: boolean;
  /** Avisado ao fechar o modal sem escolher (pai destrava o botão). */
  onFechar?: () => void;
  /**
   * Passo seguinte DENTRO do mesmo modal (Lucas, 2027-01-01): tocou
   * "Continuar", a folha não fecha nem volta pra tela — só o conteúdo
   * de dentro troca (as três opções de como receber). Sem isto (ex.:
   * "Trocar" no pagamento), confirmar fecha o modal como sempre.
   */
  aposConfirmar?: (agendadoParaISO: string) => ReactNode;
}) {
  const [aberto, setAberto] = useState(abertoInicial);
  const [isoConfirmado, setIsoConfirmado] = useState<string | null>(null);
  // Sem horário do cardápio, vale o real da pizzaria (Lucas,
  // 2027-01-01): abre às 18h, período único da noite.
  const horarioLoja: ConfigHorario = lerSemana(horario) ? horario! : { horaAbertura: 18, horaFechamento: 23 };
  const config: ConfigAgendamento = {
    horarioDaLoja: (diaISO) => {
      const dia = horarioNaData(horarioLoja, diaISO);
      return dia ? { inicioMin: dia.inicio, fimMin: dia.fim } : null;
    },
    // Mesmo horizonte do modal aprovado e do servidor: mês seguinte inteiro.
    horizonteMaxDias: 62,
  };
  const fechar = () => { setAberto(false); setIsoConfirmado(null); onFechar?.(); };

  // Modal de verdade (Lucas, 2027-01-01): dia/hora só dentro do modal,
  // nada de bloco abaixo do botão. Esc fecha e a página atrás não rola.
  useEffect(() => {
    if (!aberto) return;
    const aoTeclar = (e: KeyboardEvent) => { if (e.key === "Escape") fechar(); };
    document.addEventListener("keydown", aoTeclar);
    const overflowAnterior = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", aoTeclar);
      document.body.style.overflow = overflowAnterior;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aberto]);

  if (aberto) {
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isoConfirmado ? "Como prefere receber?" : "Agendar para outro dia"}
        data-agendamento-modal="sim"
        data-agendamento-passo={isoConfirmado ? "receber" : "agendar"}
        onClick={fechar}
        style={{
          position: "fixed",
          inset: 0,
          zIndex: 400,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "rgba(38,32,27,0.55)",
          backdropFilter: "blur(10px) saturate(1.2)",
          WebkitBackdropFilter: "blur(10px) saturate(1.2)",
          padding: "12px",
          boxSizing: "border-box",
          overscrollBehavior: "contain",
        }}
      >
        <style>{`@keyframes agendar-modal-sobe{from{opacity:0;transform:translateY(18px) scale(.985)}to{opacity:1;transform:none}}@media (prefers-reduced-motion:reduce){[data-agendamento-modal] [data-agendamento-folha]{animation:none!important}}`}</style>
        <div
          data-agendamento-folha="sim"
          onClick={(e) => e.stopPropagation()}
          style={{
            width: "100%",
            maxWidth: 460,
            maxHeight: "calc(100dvh - 24px)",
            overflowY: "auto",
            overscrollBehavior: "contain",
            position: "relative",
            borderRadius: 30,
            background: "var(--surface, #fffdf9)",
            border: "1px solid color-mix(in srgb, var(--text, #332e29) 7%, transparent)",
            boxShadow: "0 32px 80px rgba(38,32,27,.38), 0 4px 16px rgba(38,32,27,.14)",
            padding: "22px 20px 20px",
            boxSizing: "border-box",
            textAlign: "left",
            animation: "agendar-modal-sobe .22s ease both",
          }}
        >
          <button
            type="button"
            onClick={fechar}
            aria-label="Fechar agendamento"
            autoFocus
            style={{
              position: "absolute",
              top: 16,
              right: 16,
              width: 36,
              height: 36,
              borderRadius: "50%",
              border: "none",
              background: "color-mix(in srgb, var(--text, #332e29) 7%, transparent)",
              color: "var(--text-sub, #7d7264)",
              fontSize: 15,
              fontWeight: 700,
              cursor: "pointer",
              display: "grid",
              placeItems: "center",
              zIndex: 1,
            }}
          >
            ✕
          </button>
          {isoConfirmado && aposConfirmar ? (
            // Mesmo modal, só o dentro recarrega (Lucas, 2027-01-01):
            // a folha fica, o conteúdo troca com a mesma subida suave.
            <div key="receber" style={{ animation: "agendar-modal-sobe .22s ease both" }}>
              {aposConfirmar(isoConfirmado)}
            </div>
          ) : (
            <CalendarioAgendamento
              minimalista
              config={config}
              inicialISO={valor}
              onConfirmar={(iso) => { onEscolher(iso); if (aposConfirmar) setIsoConfirmado(iso); else setAberto(false); }}
              onVoltar={fechar}
            />
          )}
          {valor && !isoConfirmado && (
            <button
              type="button"
              onClick={() => { onEscolher(null); setAberto(false); }}
              aria-label="Cancelar agendamento e pedir pra agora"
              style={{ width: "100%", minHeight: 46, marginTop: 6, borderRadius: 999, border: "none", background: "transparent", color: "var(--text-sub, #7d7264)", fontSize: 14.5, fontWeight: 750, cursor: "pointer" }}
            >
              Cancelar reserva · pedir pra agora
            </button>
          )}
        </div>
      </div>
    );
  }
  if (!valor) {
    if (!resumoAbaixo) return null;
    return (
      <div style={{ margin: "0 0 28px" }}>
        <button type="button" onClick={() => setAberto(true)} aria-haspopup="dialog" aria-label="Agendar para outro dia" style={{ width: "100%", minHeight: 52, borderRadius: 14, border: "2px solid var(--line-strong, #d8cfc2)", background: "var(--surface, #fffdf9)", color: "var(--text, #332e29)", fontSize: 16, fontWeight: 800, cursor: "pointer", padding: "10px 14px" }}>📅 Agendar para outro dia</button>
      </div>
    );
  }
  if (!resumoAbaixo) return null;
  // Pagamento (Lucas, 2027-01-01): só um selo, clean e minimalista.
  // Card grande competia com o pagamento. Hierarquia num olhar:
  // "Reserva" leve e menor diz o que é, a data é o peso do selo
  // (maior e mais forte), e "Trocar" é ação separada por divisória
  // — não compete com a data. Tocar no selo abre o mesmo modal,
  // onde também fica "Cancelar reserva · pedir pra agora". Fundo
  // verde-água quase nada (mesmo tom do agendar guardado): identifica
  // sem virar card. Sem âmbar, sem caixa alta, sem botão separado.
  // Agrupamento (Lucas, 2027-01-01): o selo pertence ao título
  // "Pagamento" (contexto, 19px dele) e fica longe do grupo
  // "Escolha o pagamento" + cards (28px): grupos longe, dentro junto.
  const rotulo = rotuloDataHora(Date.parse(valor));
  return (
    <div style={{ margin: "0 0 28px", textAlign: "center" }}>
      <button
        type="button"
        data-reserva-pagamento="sim"
        onClick={() => setAberto(true)}
        aria-haspopup="dialog"
        aria-label={`Reserva guardada para ${rotulo}. Trocar dia e hora`}
        style={{
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          flexWrap: "nowrap",
          whiteSpace: "nowrap",
          maxWidth: "100%",
          minHeight: 44,
          padding: "10px 16px",
          borderRadius: 999,
          border: "1px solid color-mix(in srgb, #14b8a6 22%, transparent)",
          background: "color-mix(in srgb, #14b8a6 7%, transparent)",
          color: "var(--text, #332e29)",
          fontSize: 13.5,
          lineHeight: 1.25,
          cursor: "pointer",
          fontFamily: "var(--font-ui)",
          boxSizing: "border-box",
        }}
      >
        <span style={{ display: "inline-flex", alignItems: "center", gap: 7, minWidth: 0 }}>
          <span aria-hidden="true" style={{ width: 7, height: 7, borderRadius: "50%", background: "#14b8a6", boxShadow: "0 0 0 3px color-mix(in srgb, #14b8a6 18%, transparent)", flexShrink: 0 }} />
          <span style={{ fontSize: 12.5, fontWeight: 600, opacity: .58 }}>Reserva</span>
          <strong style={{ fontSize: 15, fontWeight: 750, letterSpacing: "-.02em" }}>{rotulo}</strong>
        </span>
        <span aria-hidden="true" style={{ width: 1, height: 18, margin: "0 12px", background: "color-mix(in srgb, var(--text, #332e29) 14%, transparent)", flexShrink: 0 }} />
        <span data-reserva-acao="sim" style={{ display: "inline-flex", alignItems: "center", gap: 2, fontSize: 13, fontWeight: 700, color: "color-mix(in srgb, #14b8a6 72%, var(--text, #332e29))", flexShrink: 0 }}>
          Trocar
          <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" focusable="false"><path d="m9 5 7 7-7 7" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </span>
      </button>
    </div>
  );
}
