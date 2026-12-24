"use client";
import { useState } from "react";
import {
  deCampoHora, ERRO_HORARIO, formatarHora, horarioParaSalvar, lerHorario, paraCampoHora, type HorarioSalvo,
} from "@/lib/horarioFuncionamento";

/**
 * Edição do horário da loja, minuto a minuto. Abertura e fechamento só são
 * gravados juntos, no botão; `salvo` é sempre o que o servidor confirmou.
 */
export default function HorarioFuncionamentoForm({ salvo, onSalvo }: {
  salvo: HorarioSalvo;
  onSalvo: (horario: Required<HorarioSalvo>) => void;
}) {
  const [abre, setAbre] = useState(() => paraCampoHora(salvo.horaAbertura, salvo.minutoAbertura));
  const [fecha, setFecha] = useState(() => paraCampoHora(salvo.horaFechamento, salvo.minutoFechamento));
  const [salvando, setSalvando] = useState(false);
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);
  const valendo = lerHorario(salvo);
  const is24h = valendo?.inicio === 0 && valendo.fim === 1440;

  async function salvar(abertura: string, fechamento: string) {
    const a = deCampoHora(abertura);
    const f = deCampoHora(fechamento);
    const horario = a && f && lerHorario({
      horaAbertura: a.hora, minutoAbertura: a.minuto, horaFechamento: f.hora, minutoFechamento: f.minuto,
    });
    if (!horario) { setAviso({ ok: false, texto: ERRO_HORARIO }); return; }
    setSalvando(true);
    setAviso(null);
    try {
      const res = await fetch("/api/configuracoes", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(horarioParaSalvar(horario)),
      });
      const dados = await res.json().catch(() => null);
      const confirmado = res.ok ? lerHorario(dados?.config) : null;
      if (!confirmado) throw new Error(typeof dados?.error === "string" ? dados.error : "");
      const gravado = horarioParaSalvar(confirmado);
      setAbre(paraCampoHora(gravado.horaAbertura, gravado.minutoAbertura));
      setFecha(paraCampoHora(gravado.horaFechamento, gravado.minutoFechamento));
      onSalvo(gravado);
      setAviso({ ok: true, texto: "Horário salvo!" });
    } catch (erro) {
      setAviso({ ok: false, texto: (erro instanceof Error && erro.message) || "Não consegui salvar. O horário anterior continua valendo." });
    } finally {
      setSalvando(false);
    }
  }

  const campo = {
    width: "100%", minHeight: 52, padding: "12px 14px", fontSize: 16, boxSizing: "border-box" as const,
    background: "var(--surface)", color: "var(--foreground)", border: "1px solid var(--border)", borderRadius: 10, fontFamily: "inherit",
  };
  const rotulo = { display: "block", marginBottom: 4, fontSize: 12, color: "var(--foreground-secondary)" };
  const botao = { width: "100%", minHeight: 48, padding: 12, borderRadius: 10, fontSize: 14, fontWeight: 700, fontFamily: "inherit", cursor: salvando ? "not-allowed" : "pointer" };

  return (
    <div style={{ display: "grid", gap: 12 }}>
      <button type="button" disabled={salvando} onClick={() => is24h ? salvar("18:00", "23:00") : salvar("00:00", "00:00")}
        style={{ ...botao, background: is24h ? "var(--success-soft)" : "var(--surface-secondary)", border: "1px solid var(--border)", color: is24h ? "var(--success)" : "var(--foreground-secondary)" }}>
        {is24h ? "Aberto 24 horas: toque para desativar" : "Ativar 24 horas"}
      </button>
      <div style={{ display: "flex", gap: 10 }}>
        <label style={{ flex: 1, minWidth: 0 }}>
          <span style={rotulo}>Abre às</span>
          <input type="time" step={60} value={abre} onChange={e => { setAbre(e.target.value); setAviso(null); }} style={campo} />
        </label>
        <label style={{ flex: 1, minWidth: 0 }}>
          <span style={rotulo}>Fecha às</span>
          <input type="time" step={60} value={fecha} onChange={e => { setFecha(e.target.value); setAviso(null); }} style={campo} />
        </label>
      </div>
      <button type="button" disabled={salvando} onClick={() => salvar(abre, fecha)}
        style={{ ...botao, background: "var(--primary)", border: "none", color: "var(--primary-foreground)", opacity: salvando ? 0.6 : 1 }}>
        {salvando ? "Salvando..." : "Salvar horário"}
      </button>
      {aviso && <p role={aviso.ok ? "status" : "alert"} style={{ margin: 0, fontSize: 13, fontWeight: 700, color: aviso.ok ? "var(--success)" : "var(--danger)" }}>{aviso.texto}</p>}
      <p style={{ margin: 0, fontSize: 13, color: "var(--foreground-secondary)" }}>
        {valendo
          ? <>Valendo no site: <strong>{is24h ? "24 horas" : `das ${formatarHora(valendo.inicio)} às ${formatarHora(valendo.fim)}`}</strong></>
          : "O horário salvo é inválido. Defina e salve de novo."}
      </p>
    </div>
  );
}
