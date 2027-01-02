"use client";
import { useEffect, useRef, useState } from "react";
import {
  deCampoHora, descreverSemana, diaLocal,
  ERRO_HORARIO, lerHorario, lerSemana,
  NOMES_DIAS, NOMES_DIAS_CURTOS, ORDEM_DIAS, paraCampoHora, semanaParaSalvar,
  type ConfigHorario, type Horario,
} from "@/lib/horarioFuncionamento";

type DiaEditavel = { abre: string; fecha: string; fechado: boolean; vinteQuatro: boolean };

function semanaEditavel(salvo: ConfigHorario): DiaEditavel[] {
  const semana = lerSemana(salvo) ?? Array.from({ length: 7 }, () => ({ inicio: 1080, fim: 1380 }));
  return semana.map(horario => horario
    ? {
        abre: paraCampoHora(Math.floor(horario.inicio / 60), horario.inicio % 60),
        fecha: paraCampoHora(Math.floor((horario.fim > 1440 ? horario.fim - 1440 : horario.fim) / 60), horario.fim % 60),
        fechado: false,
        vinteQuatro: horario.inicio === 0 && horario.fim === 1440,
      }
    : { abre: "18:00", fecha: "23:00", fechado: true, vinteQuatro: false });
}

/**
 * Horário por dia da semana (Lucas, 2027-01-02): seg–dom tocáveis, abre e
 * fecha minuto a minuto, dia fechado e 24 horas por dia. Salva sozinho ao
 * mexer — sem botão Salvar. Na prévia fictícia não grava nada, só mostra.
 */
export default function HorarioFuncionamentoForm({ salvo, previaFicticia = false, onSalvo }: {
  salvo: ConfigHorario;
  previaFicticia?: boolean;
  onSalvo: (config: Record<string, unknown>) => void;
}) {
  const [dias, setDias] = useState<DiaEditavel[]>(() => semanaEditavel(salvo));
  const [estado, setEstado] = useState<"quieto" | "salvando" | "salvo" | "erro">("quieto");
  const [aviso, setAviso] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sequencia = useRef(0);

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  function semanaValida(editaveis: DiaEditavel[]): (Horario | null)[] | null {
    const semana: (Horario | null)[] = [];
    for (const dia of editaveis) {
      if (dia.fechado) { semana.push(null); continue; }
      if (dia.vinteQuatro) { semana.push({ inicio: 0, fim: 1440 }); continue; }
      const a = deCampoHora(dia.abre);
      const f = deCampoHora(dia.fecha);
      const horario = a && f && lerHorario({
        horaAbertura: a.hora, minutoAbertura: a.minuto, horaFechamento: f.hora, minutoFechamento: f.minuto,
      });
      if (!horario) return null;
      semana.push(horario);
    }
    return semana;
  }

  function agendarSalvar(editaveis: DiaEditavel[]) {
    const semana = semanaValida(editaveis);
    if (!semana) { setEstado("erro"); setAviso(ERRO_HORARIO); return; }
    setAviso("");
    const horariosSemana = semanaParaSalvar(semana);
    // Sem Dia diferente na tela (Lucas, 2027-01-02): o que já tem
    // resolve. Salvar limpa qualquer dia diferente antigo, para não
    // ficar exceção escondida valendo no robô sem ninguém ver.
    const diasDiferentes: never[] = [];
    if (previaFicticia) { onSalvo({ horariosSemana, diasDiferentes }); return; }
    setEstado("salvando");
    if (timer.current) clearTimeout(timer.current);
    const minha = ++sequencia.current;
    timer.current = setTimeout(async () => {
      try {
        const res = await fetch("/api/configuracoes", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ horariosSemana, diasDiferentes }),
        });
        const dados = await res.json().catch(() => null);
        if (!res.ok || !dados?.config) throw new Error(typeof dados?.error === "string" ? dados.error : "");
        if (minha !== sequencia.current) return;
        onSalvo(dados.config);
        setEstado("salvo");
      } catch (erro) {
        if (minha !== sequencia.current) return;
        setEstado("erro");
        setAviso((erro instanceof Error && erro.message) || "Não consegui salvar. O horário anterior continua valendo.");
      }
    }, 600);
  }

  // Dias já vêm todos marcados (Lucas): marcado funciona, clicar desmarca
  // = fechado nesse dia, clicar de novo marca. Abre/Fecha e 24h valem
  // para todos os dias marcados.
  function aplicar(novos: DiaEditavel[]) { setDias(novos); agendarSalvar(novos); }
  function alternarDia(dia: number) {
    aplicar(dias.map((atual, i) => i === dia
      ? { ...atual, fechado: !atual.fechado, vinteQuatro: atual.fechado ? atual.vinteQuatro : false }
      : atual));
  }
  function mexerMarcados(mudanca: Partial<DiaEditavel>) {
    aplicar(dias.map(atual => atual.fechado ? atual : { ...atual, ...mudanca }));
  }

  // Ritmo único do card (Lucas): 16 entre grupos, 8 dentro do grupo.
  // Nada de respiro solto — título, campos, botão, dias e resumo seguem ele.
  const respiro = { entreGrupos: 16, dentroGrupo: 8 };
  const campo = {
    width: "100%", minWidth: 0, height: 64, minHeight: 64, padding: "0 10px",
    fontSize: 24, lineHeight: 1, fontWeight: 850, letterSpacing: ".02em",
    boxSizing: "border-box" as const, textAlign: "center" as const,
    background: "var(--background)", color: "var(--foreground)", border: "1px solid var(--border)",
    borderRadius: 16, fontFamily: "inherit", fontVariantNumeric: "tabular-nums",
    appearance: "none" as const, WebkitAppearance: "none" as const,
  };
  const botao24h = (ativa: boolean) => ({
    width: "100%", minHeight: 52, padding: "12px 16px", borderRadius: 16, fontSize: 15, fontWeight: 850,
    fontFamily: "inherit", cursor: "pointer", boxSizing: "border-box" as const,
    background: ativa ? "var(--primary)" : "var(--surface-secondary)",
    border: "1px solid var(--border)",
    color: ativa ? "var(--primary-foreground)" : "var(--foreground)",
  });
  const [hoje] = useState(() => diaLocal(Date.now()));
  const semanaAgora = semanaValida(dias);
  const marcados = dias.filter(d => !d.fechado);
  const editavel = marcados[0] ?? { abre: "18:00", fecha: "23:00", fechado: true, vinteQuatro: false };
  const travado = marcados.length === 0 || editavel.vinteQuatro;

  return (
    <div style={{ display: "grid", gap: respiro.entreGrupos }}>
      {/* Grupo do horário: Abre/Fecha em cima (Lucas) + botão 24h, juntos */}
      <div style={{ display: "grid", gap: respiro.dentroGrupo }}>
        <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)", gap: respiro.entreGrupos, alignItems: "start" }}>
          <label style={{ display: "grid", gap: respiro.dentroGrupo, minWidth: 0, fontSize: 13, fontWeight: 800, color: "var(--foreground-secondary)", textTransform: "uppercase", letterSpacing: "0.5px" }}>
            Abre
            <input type="time" step={60} aria-label="Abre às, nos dias marcados" value={editavel.abre}
              disabled={travado} onChange={e => mexerMarcados({ abre: e.target.value })}
              style={{ ...campo, opacity: travado ? 0.45 : 1 }} />
          </label>
          <label style={{ display: "grid", gap: respiro.dentroGrupo, minWidth: 0, fontSize: 13, fontWeight: 800, color: "var(--foreground-secondary)", textTransform: "uppercase", letterSpacing: "0.5px" }}>
            Fecha
            <input type="time" step={60} aria-label="Fecha às, nos dias marcados" value={editavel.fecha}
              disabled={travado} onChange={e => mexerMarcados({ fecha: e.target.value })}
              style={{ ...campo, opacity: travado ? 0.45 : 1 }} />
          </label>
        </div>
        {/* Um botão só (Lucas): Abrir 24 horas, largura toda */}
        <button type="button" aria-pressed={editavel.vinteQuatro} aria-label="Abrir 24 horas nos dias marcados"
          disabled={marcados.length === 0}
          onClick={() => mexerMarcados({ vinteQuatro: !editavel.vinteQuatro })}
          style={{ ...botao24h(editavel.vinteQuatro), opacity: marcados.length === 0 ? 0.45 : 1 }}>Abrir 24 horas</button>
      </div>


      {/* Layout EXATO do calendário Agendar do cliente
          (CalendarioAgendamento minimalista, Lucas 2027-01-02): mesma
          fileira rolável, mesmo cartão 66px/min-80/raio 16, mesma faixa
          colorida no topo, mesmo número grande e mesma linha de baixo,
          mesmas cores (semana índigo, fim de semana coral suave) e mesmo
          escolhido (fundo tingido, sombra, leve subida). Só o conteúdo
          troca: faixa SEG–DOM, número grande = hora que abre, linha de
          baixo = hora que fecha (ou fechado/24h). */}
      {/* Grupo dos dias: rótulo colado na fileira, no mesmo ritmo */}
      <div style={{ display: "grid", gap: respiro.dentroGrupo }}>
      <strong style={{ color: "var(--foreground-secondary)", fontSize: 12, fontWeight: 600, letterSpacing: ".09em", textTransform: "uppercase" }}>Dias que funciona</strong>
      <div aria-label="Dias que funciona"  style={{
        display: "flex", gap: respiro.dentroGrupo, overflowX: "auto", overflowY: "hidden", padding: "2px 2px 6px",
        scrollbarWidth: "none", touchAction: "pan-x", overscrollBehaviorX: "contain",
        WebkitOverflowScrolling: "touch", userSelect: "none",
      }}>
        {ORDEM_DIAS.map(dia => {
          const d = dias[dia];
          const sel = !d.fechado;
          const fimDeSemana = dia === 0 || dia === 6;
          const nome = NOMES_DIAS[dia][0].toUpperCase() + NOMES_DIAS[dia].slice(1);
          const corFaixa = fimDeSemana ? (sel ? "#f4b3a4" : "#ffe7e1") : sel ? "#6d7cff" : "color-mix(in srgb, #8b9cf9 15%, transparent)";
          const corNumero = fimDeSemana ? (sel ? "#a8432f" : "#d97763") : sel ? "#5563e8" : "color-mix(in srgb, var(--foreground) 82%, transparent)";
          const horaCurta = (valor: string) => {
            const [h, m] = valor.split(":");
            return m && m !== "00" ? `${Number(h)}h${m}` : `${Number(h)}h`;
          };
          const numero = d.fechado ? "—" : d.vinteQuatro ? "24h" : horaCurta(d.abre);
          const embaixo = d.fechado ? "Fechado" : d.vinteQuatro ? "aberto" : `às ${horaCurta(d.fecha)}`;
          return (
            <button key={dia} type="button" aria-pressed={sel}
              aria-label={`${nome}${dia === hoje ? ", hoje" : ""}${d.fechado ? ", fechado. Toque para funcionar" : d.vinteQuatro ? ", 24 horas. Toque para fechar" : `, abre ${d.abre}, fecha ${d.fecha}. Toque para fechar`}`}
              onClick={() => alternarDia(dia)}
              style={{
                flex: "0 0 66px", minHeight: 80, borderRadius: 16,
                border: `1px solid ${sel ? (fimDeSemana ? "#e0785f" : corFaixa) : "color-mix(in srgb, var(--foreground) 8%, transparent)"}`,
                background: sel ? `color-mix(in srgb, ${corFaixa} 22%, var(--surface))` : "var(--surface)",
                color: "var(--foreground)", cursor: "pointer",
                opacity: d.fechado && !sel ? .45 : 1,
                padding: 0, overflow: "hidden",
                transform: sel ? "translateY(-2px)" : "none",
                boxShadow: sel ? (fimDeSemana ? "0 12px 26px rgba(224,120,95,.32)" : "0 12px 26px rgba(85,99,232,.28)") : "none",
                transition: "background .18s ease, border-color .18s ease, box-shadow .18s ease, transform .18s ease",
                fontFamily: "inherit",
              }}>
              <span style={{
                display: "block", background: corFaixa,
                color: fimDeSemana ? (sel ? "#8f3524" : "#c46552") : sel ? "#fff" : "color-mix(in srgb, var(--foreground) 55%, #5563e8)",
                fontSize: 11.5, fontWeight: sel ? 650 : 500, letterSpacing: ".04em",
                textTransform: "uppercase", padding: "7px 2px 6px",
                transition: "background .18s ease, color .18s ease",
              }}>{NOMES_DIAS_CURTOS[dia]}</span>
              <span style={{
                display: "block", color: corNumero,
                fontSize: numero.length > 3 ? 20 : 25, lineHeight: 1.15,
                fontWeight: sel ? 700 : 450, letterSpacing: "-.02em",
                padding: numero.length > 3 ? "11px 2px 4px" : "8px 2px 1px",
                transition: "color .18s ease",
              }}>{numero}</span>
              <span style={{
                display: "block",
                color: sel ? corNumero : "var(--foreground-secondary)",
                fontSize: 10.5, fontWeight: sel ? 650 : 500, letterSpacing: ".07em",
                textTransform: "uppercase", padding: "0 2px 8px",
              }}>{embaixo}</span>
            </button>
          );
        })}
      </div>

      </div>

      {aviso && <p role="alert" style={{ margin: 0, fontSize: 13, fontWeight: 700, color: "var(--danger)" }}>{aviso}</p>}
      {/* Resumo dinâmico (Lucas): muda conforme os dias marcados */}
      <p style={{ margin: 0, fontSize: 13, color: "var(--foreground-secondary)" }}>
        <strong>{semanaAgora ? descreverSemana(semanaAgora) : "Horário inválido"}</strong>
        {!previaFicticia && estado === "salvando" ? " · Salvando…" : ""}
        {!previaFicticia && estado === "salvo" ? " · Salvo ✓" : ""}
      </p>
    </div>
  );
}
