import React from "react";
import { EventoComprovante, ResumoMonitoramento } from "./monitoramento";

// Painel Dev — monitoramento do comprovante ponta a ponta.
// Componente isolado (NÃO ligado em rota; integração é da área 12).
// Visual escuro forte e legível: fundo quase preto, texto branco,
// cores com peso (verde/âmbar/vermelho), nada de card branco fraco.

const CORES = {
  fundo: "#0a0e13",
  painel: "#131a22",
  borda: "#2b3a49",
  texto: "#f4f7fa",
  textoFraco: "#a9bac9",
  verde: "#22c55e",
  ambar: "#f59e0b",
  vermelho: "#ef4444",
  azul: "#38bdf8",
} as const;

const ROTULO_EVENTO: Record<EventoComprovante["tipo"], string> = {
  entrada: "Entrada",
  pix_pendente_conferido: "Pix conferido",
  atendente_assumiu: "Atendente assumiu",
  leitura_gratis: "Leitura grátis",
  ia_paga: "IA paga",
  cache: "Cache (sem gasto)",
  campos_comparacao: "Campos x pedido",
  duplicado: "Duplicado",
  suspeita_falso: "Suspeita de falso",
  agendado: "Agendado",
  confirmacao_mercado_pago: "Confirmado: Mercado Pago",
  confirmacao_manual_atendente: "Confirmado: atendente (banco)",
  decisao: "Decisão",
  mensagem_enviada: "Mensagem enviada",
  erro: "Erro",
  alerta: "Alerta",
};

function corEvento(tipo: EventoComprovante["tipo"]): string {
  if (tipo === "erro" || tipo === "duplicado" || tipo === "suspeita_falso") return CORES.vermelho;
  if (tipo === "alerta" || tipo === "agendado" || tipo === "ia_paga") return CORES.ambar;
  if (tipo.startsWith("confirmacao") || tipo === "cache" || tipo === "leitura_gratis")
    return CORES.verde;
  return CORES.azul;
}

function hora(iso: string): string {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).format(new Date(iso));
}

function Cartao({ titulo, valor, cor }: { titulo: string; valor: string; cor?: string }) {
  return (
    <div style={{
      background: CORES.painel, border: `1px solid ${CORES.borda}`,
      borderRadius: 10, padding: "10px 12px", minWidth: 120, flex: "1 1 120px",
    }}>
      <div style={{ color: CORES.textoFraco, fontSize: 12, fontWeight: 700, textTransform: "uppercase" }}>
        {titulo}
      </div>
      <div style={{ color: cor ?? CORES.texto, fontSize: 22, fontWeight: 800 }}>{valor}</div>
    </div>
  );
}

export function PainelDevComprovante({ resumo }: { resumo: ResumoMonitoramento }) {
  const t = resumo.totaisDia;
  return (
    <section
      aria-label="Monitoramento de comprovantes"
      style={{
        background: CORES.fundo, color: CORES.texto, borderRadius: 14,
        padding: 16, fontFamily: "system-ui, sans-serif",
      }}
    >
      <h2 style={{ margin: "0 0 4px", fontSize: 20, fontWeight: 800 }}>
        Comprovantes — monitoramento Dev
      </h2>
      <p style={{ margin: "0 0 12px", color: CORES.textoFraco, fontSize: 13 }}>
        Dia {resumo.dia} · entrada → Pix pendente → leitura grátis → IA paga →
        campos → decisão → Mercado Pago/atendente
      </p>

      {resumo.alertas.length > 0 && (
        <div style={{
          background: "#3a1408", border: `1px solid ${CORES.ambar}`, borderRadius: 10,
          padding: "10px 12px", marginBottom: 12,
        }}>
          {resumo.alertas.map((a) => (
            <div key={a} style={{ color: "#ffd9a0", fontWeight: 700, fontSize: 14 }}>⚠ {a}</div>
          ))}
        </div>
      )}

      <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginBottom: 14 }}>
        <Cartao titulo="Entradas" valor={String(t.entradas)} />
        <Cartao titulo="Leitura grátis" valor={String(t.leiturasGratis)} cor={CORES.verde} />
        <Cartao titulo="IA paga" valor={String(t.leiturasPagas)} cor={CORES.ambar} />
        <Cartao titulo="Cache sem gasto" valor={String(t.cacheAcertos)} cor={CORES.verde} />
        <Cartao titulo="Custo do dia" valor={`US$ ${t.custoUsd.toFixed(4)}`} cor={CORES.ambar} />
        <Cartao titulo="Tokens" valor={`${t.tokensEntrada + t.tokensSaida}`} />
        <Cartao titulo="Tempo médio IA" valor={t.tempoMedioIaMs != null ? `${t.tempoMedioIaMs} ms` : "—"} />
        <Cartao titulo="Duplicados" valor={String(t.duplicados)} cor={t.duplicados ? CORES.vermelho : undefined} />
        <Cartao titulo="Suspeita falso" valor={String(t.suspeitasFalso)} cor={t.suspeitasFalso ? CORES.vermelho : undefined} />
        <Cartao titulo="Agendados" valor={String(t.agendados)} cor={t.agendados ? CORES.ambar : undefined} />
        <Cartao titulo="Confirmado MP" valor={String(t.confirmadosMercadoPago)} cor={CORES.verde} />
        <Cartao titulo="Confirmado atendente" valor={String(t.confirmadosManual)} cor={CORES.verde} />
        <Cartao titulo="Erros" valor={String(t.erros)} cor={t.erros ? CORES.vermelho : undefined} />
      </div>

      <h3 style={{ margin: "0 0 8px", fontSize: 16, fontWeight: 800 }}>Eventos recentes</h3>
      {resumo.recentes.length === 0 ? (
        <p style={{ color: CORES.textoFraco }}>Nenhum evento neste dia.</p>
      ) : (
        <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 6 }}>
          {resumo.recentes.map((e, i) => (
            <li
              key={`${e.em}-${e.tipo}-${i}`}
              style={{
                background: CORES.painel, border: `1px solid ${CORES.borda}`,
                borderLeft: `5px solid ${corEvento(e.tipo)}`, borderRadius: 8,
                padding: "8px 10px", fontSize: 14,
              }}
            >
              <strong style={{ color: corEvento(e.tipo) }}>{ROTULO_EVENTO[e.tipo]}</strong>
              <span style={{ color: CORES.textoFraco }}> · {hora(e.em)}</span>
              {e.pedidoId && <span> · pedido {e.pedidoId}</span>}
              {e.clienteId && <span style={{ color: CORES.textoFraco }}> · cliente {e.clienteId}</span>}
              {e.entrada && <span style={{ color: CORES.textoFraco }}> · {e.entrada}</span>}
              {e.tipo === "ia_paga" && (
                <span>
                  {" "}· {e.tokensEntrada ?? 0}+{e.tokensSaida ?? 0} tokens · US${" "}
                  {(e.custoUsd ?? 0).toFixed(4)} · {e.duracaoMs ?? 0} ms
                </span>
              )}
              {e.detalhe && <div style={{ color: CORES.textoFraco }}>{e.detalhe}</div>}
            </li>
          ))}
        </ul>
      )}

      <h3 style={{ margin: "14px 0 8px", fontSize: 16, fontWeight: 800 }}>
        Custo por pedido / cliente (dia)
      </h3>
      <div style={{ display: "grid", gap: 4, fontSize: 14 }}>
        {Object.entries(resumo.porPedido).map(([id, tp]) => (
          <div key={`p-${id}`}>
            Pedido {id}: {tp.leiturasPagas} IA paga(s) · US$ {tp.custoUsd.toFixed(4)}
          </div>
        ))}
        {Object.entries(resumo.porCliente).map(([id, tc]) => (
          <div key={`c-${id}`} style={{ color: CORES.textoFraco }}>
            Cliente {id}: {tc.entradas} entrada(s) · US$ {tc.custoUsd.toFixed(4)}
          </div>
        ))}
        {Object.keys(resumo.porPedido).length === 0 && (
          <span style={{ color: CORES.textoFraco }}>Sem pedidos com evento neste dia.</span>
        )}
      </div>
    </section>
  );
}
