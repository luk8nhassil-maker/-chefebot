"use client";

// Controles isolados do painel: fechar agora, feriado/dia fechado e
// bloquear número. Sem rede e sem salvar sozinho — quem usa recebe o
// estado novo em onChange e persiste onde já persiste a config da loja.
// Visual escuro forte e legível, texto simples, botões grandes.

import { useState } from "react";
import {
  alternarFecharAgora,
  bloquearNumero,
  dataValida,
  definirExcecao,
  desbloquearNumero,
  normalizarTelefone,
  removerExcecao,
  telefoneValidoParaBloqueio,
  type ControlesLoja,
} from "./lojaFechada";

const cores = {
  fundo: "#0b1220",
  cartao: "#111c30",
  borda: "#2b3d5c",
  texto: "#f8fafc",
  textoFraco: "#cbd5e1",
  vermelho: "#dc2626",
  verde: "#16a34a",
  ambar: "#d97706",
  azul: "#2563eb",
} as const;

const estiloCartao: React.CSSProperties = {
  background: cores.cartao, border: `1px solid ${cores.borda}`,
  borderRadius: 14, padding: 16, color: cores.texto,
};
const estiloBotao = (fundo: string): React.CSSProperties => ({
  background: fundo, color: "#ffffff", border: "none", borderRadius: 10,
  padding: "12px 18px", fontSize: 16, fontWeight: 700, cursor: "pointer",
  minHeight: 48,
});
const estiloCampo: React.CSSProperties = {
  background: cores.fundo, color: cores.texto,
  border: `1px solid ${cores.borda}`, borderRadius: 10,
  padding: "12px 14px", fontSize: 16, minHeight: 48,
};
const estiloTitulo: React.CSSProperties = { fontSize: 18, fontWeight: 800, margin: "0 0 6px" };
const estiloAjuda: React.CSSProperties = { color: cores.textoFraco, fontSize: 14, margin: "0 0 12px" };

function formatarDataBr(data: string): string {
  return dataValida(data) ? `${data.slice(8, 10)}/${data.slice(5, 7)}/${data.slice(0, 4)}` : data;
}

export function ControlesLojaFechada({
  valor, onChange, agora = () => Date.now(),
}: {
  valor: ControlesLoja;
  onChange: (novo: ControlesLoja) => void;
  /** Injetável p/ teste; padrão relógio real. */
  agora?: () => number;
}) {
  const [dataExcecao, setDataExcecao] = useState("");
  const [motivoExcecao, setMotivoExcecao] = useState("");
  const [telefone, setTelefone] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const fechadaAgora = valor.fecharAgora.ativo;

  const adicionarFeriado = () => {
    const { controles, erro: e } = definirExcecao(valor, {
      data: dataExcecao, tipo: "feriado",
      ...(motivoExcecao.trim() ? { motivoPublico: motivoExcecao.trim() } : {}),
    });
    if (e) { setErro(e); return; }
    setErro(null); setDataExcecao(""); setMotivoExcecao("");
    onChange(controles);
  };

  const bloquear = () => {
    if (!telefoneValidoParaBloqueio(telefone)) {
      setErro("Digite o número certo, com DDD. Ex.: 11 99999-9999.");
      return;
    }
    setErro(null); setTelefone("");
    onChange({ ...valor, bloqueados: bloquearNumero(valor.bloqueados, telefone, agora()) });
  };

  return (
    <section
      aria-label="Loja fechada e bloqueios"
      style={{
        background: cores.fundo, color: cores.texto, borderRadius: 16,
        padding: 16, display: "grid", gap: 16, fontFamily: "system-ui, sans-serif",
      }}
    >
      {erro && (
        <p role="alert" style={{
          background: "#450a0a", border: `1px solid ${cores.vermelho}`,
          borderRadius: 10, padding: "12px 14px", margin: 0, fontWeight: 700,
        }}>{erro}</p>
      )}

      <div style={estiloCartao}>
        <h3 style={estiloTitulo}>Fechar agora</h3>
        <p style={estiloAjuda}>
          {fechadaAgora
            ? "Loja FECHADA agora. Quem chamar recebe um aviso só, sem link. Cozinha e entrega seguem normais."
            : "Emergência? Fecha na hora. Quem chamar recebe um aviso só, sem link."}
        </p>
        <button
          type="button" aria-pressed={fechadaAgora}
          style={estiloBotao(fechadaAgora ? cores.verde : cores.vermelho)}
          onClick={() => { setErro(null); onChange(alternarFecharAgora(valor, !fechadaAgora, agora())); }}
        >
          {fechadaAgora ? "Reabrir loja" : "Fechar agora"}
        </button>
      </div>

      <div style={estiloCartao}>
        <h3 style={estiloTitulo}>Feriado / dia fechado</h3>
        <p style={estiloAjuda}>Nesse dia o robô avisa uma vez que está fechado, sem link.</p>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <input
            type="date" aria-label="Data do feriado" value={dataExcecao}
            onChange={(e) => setDataExcecao(e.target.value)} style={estiloCampo}
          />
          <input
            type="text" aria-label="Nome do feriado (opcional)" placeholder="Ex.: Natal"
            value={motivoExcecao} onChange={(e) => setMotivoExcecao(e.target.value)}
            style={{ ...estiloCampo, flex: "1 1 160px" }}
          />
          <button type="button" style={estiloBotao(cores.ambar)} onClick={adicionarFeriado}>
            Adicionar dia fechado
          </button>
        </div>
        {valor.excecoes.length > 0 && (
          <ul style={{ listStyle: "none", margin: "14px 0 0", padding: 0, display: "grid", gap: 8 }}>
            {valor.excecoes.map((e) => (
              <li key={e.data} style={{
                display: "flex", justifyContent: "space-between", alignItems: "center",
                gap: 10, background: cores.fundo, border: `1px solid ${cores.borda}`,
                borderRadius: 10, padding: "10px 14px", fontSize: 16,
              }}>
                <span>
                  <strong>{formatarDataBr(e.data)}</strong>
                  {e.motivoPublico ? ` — ${e.motivoPublico}` : ""}
                  {e.tipo === "horario-especial" ? " (horário especial)" : " (fechado)"}
                </span>
                <button
                  type="button" aria-label={`Remover ${formatarDataBr(e.data)}`}
                  style={{ ...estiloBotao(cores.azul), minHeight: 40, padding: "8px 14px" }}
                  onClick={() => onChange(removerExcecao(valor, e.data))}
                >Remover</button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div style={estiloCartao}>
        <h3 style={estiloTitulo}>Bloquear número</h3>
        <p style={estiloAjuda}>
          Número bloqueado: o robô fica totalmente quieto. Sem link, sem aviso. Desbloqueou, volta ao normal.
        </p>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <input
            type="tel" aria-label="Número para bloquear" placeholder="11 99999-9999"
            value={telefone} onChange={(e) => setTelefone(e.target.value)}
            style={{ ...estiloCampo, flex: "1 1 200px" }}
          />
          <button type="button" style={estiloBotao(cores.vermelho)} onClick={bloquear}>
            Bloquear número
          </button>
        </div>
        {valor.bloqueados.length > 0 && (
          <ul style={{ listStyle: "none", margin: "14px 0 0", padding: 0, display: "grid", gap: 8 }}>
            {valor.bloqueados.map((b) => (
              <li key={b.telefone} style={{
                display: "flex", justifyContent: "space-between", alignItems: "center",
                gap: 10, background: cores.fundo, border: `1px solid ${cores.borda}`,
                borderRadius: 10, padding: "10px 14px", fontSize: 16,
              }}>
                <span><strong>{normalizarTelefone(b.telefone)}</strong> (bloqueado)</span>
                <button
                  type="button" aria-label={`Desbloquear ${normalizarTelefone(b.telefone)}`}
                  style={{ ...estiloBotao(cores.verde), minHeight: 40, padding: "8px 14px" }}
                  onClick={() => onChange({ ...valor, bloqueados: desbloquearNumero(valor.bloqueados, b.telefone) })}
                >Desbloquear</button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
