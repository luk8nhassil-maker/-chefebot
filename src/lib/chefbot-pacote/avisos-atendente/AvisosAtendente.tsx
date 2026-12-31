"use client";

// Botão "Avisos N" + lista agrupada (uma linha por cliente) e avisos do card.
// Visual escuro forte e legível, combinando com src/app/pedidos/page.tsx
// (fundo #192230, vermelho --danger #dc2626, fonte Archivo).
// Sem área de conversa: a atendente responde no WhatsApp; aqui ela só vê
// quem chamou, o que chegou (ícones), a hora e o motivo urgente.

import { useState, type CSSProperties } from "react";
import {
  Banknote,
  Bell,
  ChevronDown,
  CircleX,
  CreditCard,
  Crown,
  Eye,
  Image as ImageIcon,
  Link2,
  ListChecks,
  Map as MapIcon,
  MapPin,
  MessageCircle,
  Mic,
  Paperclip,
  PenLine,
  Pencil,
  ReceiptText,
  ThumbsDown,
  TriangleAlert,
  User,
  UserCheck,
  Video,
  type LucideIcon,
} from "lucide-react";
import {
  ROTULO_TIPO,
  ehUrgente,
  type Aviso,
  type LinhaCliente,
  type TipoAviso,
} from "./avisos";
import type { DecisaoAtendente } from "./intencaoUrgente";

const ICONE_TIPO: Record<TipoAviso, LucideIcon> = {
  video: Video,
  audio: Mic,
  foto: ImageIcon,
  arquivo: Paperclip,
  "visualizacao-unica": Eye,
  "link-pagamento": CreditCard,
  "link-mapa": MapIcon,
  "link-desconhecido": Link2,
  localizacao: MapPin,
  "localizacao-entrega": MapPin,
  contato: User,
  "reacao-negativa": ThumbsDown,
  enquete: ListChecks,
  "editada-endereco": PenLine,
  "editada-pedido": PenLine,
  "citada-duvida-pedido": MessageCircle,
  "comprovante-conferencia": ReceiptText,
  reclamacao: TriangleAlert,
  "pedir-atendente": UserCheck,
  "pedir-dono": Crown,
  "mudar-pedido": Pencil,
  "cancelar-pedido": CircleX,
  "estorno-pendente": Banknote,
};

const FONTE = "'Archivo', system-ui, sans-serif";

/** Hoje: "19:42". Outro dia: "30/12 19:42" (aviso não expira; ontem ≠ hoje). */
function hora(epochMs: number, agora = new Date()): string {
  const d = new Date(epochMs);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const mesmoDia =
    d.getFullYear() === agora.getFullYear() &&
    d.getMonth() === agora.getMonth() &&
    d.getDate() === agora.getDate();
  if (mesmoDia) return `${hh}:${mm}`;
  const dd = String(d.getDate()).padStart(2, "0");
  const mes = String(d.getMonth() + 1).padStart(2, "0");
  return `${dd}/${mes} ${hh}:${mm}`;
}

/**
 * Só link de mapa conhecido vira href clicável (nada de URL do cliente
 * crua). MESMA lista de classificarLink em entradas.ts — incluindo
 * google.com.br / maps.google.com.br / goo.gl/maps, que antes viravam
 * aviso sem botão e sem URL visível (reauditoria, furo 2). Mudou lá,
 * muda aqui (teste de componente cobre google.com.br).
 */
function mapaSeguro(url?: string): string | undefined {
  if (!url) return undefined;
  try {
    const u = new URL(url);
    if (u.protocol !== "https:") return undefined;
    const host = u.hostname.toLowerCase();
    const caminho = u.pathname.toLowerCase();
    const hostEh = (dominio: string) => host === dominio || host.endsWith(`.${dominio}`);
    const ok =
      hostEh("maps.google.com") ||
      hostEh("maps.google.com.br") ||
      ((hostEh("google.com") || hostEh("google.com.br")) && caminho.includes("maps")) ||
      host === "maps.app.goo.gl" ||
      (host === "goo.gl" && caminho.includes("maps")) ||
      hostEh("waze.com") ||
      hostEh("openstreetmap.org");
    return ok ? url : undefined;
  } catch {
    return undefined;
  }
}

const BOTAO_ACAO: CSSProperties = {
  padding: "8px 11px",
  borderRadius: 10,
  border: "none",
  fontSize: 13,
  fontWeight: 900,
  cursor: "pointer",
  fontFamily: FONTE,
};

/**
 * Botões de saída de UM aviso — mesmos no card e na linha agrupada.
 * Protegido sem pedido (mudar/cancelar/estorno no agrupado) usa estes
 * botões: sem eles ficava preso para sempre (reauditoria, furo 1).
 * Estorno nunca tem "Resolvido": só "Já devolvi o Pix".
 */
function BotoesAviso({
  aviso,
  onDecisao,
  onEstornoDevolvido,
  onResolver,
}: {
  aviso: Aviso;
  onDecisao: (aviso: Aviso, decisao: DecisaoAtendente) => void;
  onEstornoDevolvido: (aviso: Aviso) => void;
  onResolver?: (aviso: Aviso) => void;
}) {
  return (
    <>
      {mapaSeguro(aviso.mapaUrl) && (
        <a
          href={mapaSeguro(aviso.mapaUrl)}
          target="_blank"
          rel="noreferrer"
          style={{ ...BOTAO_ACAO, background: "#f59e0b", color: "#192230", textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 5 }}
        >
          <MapPin size={14} aria-hidden /> Mapa
        </a>
      )}
      {aviso.tipo === "mudar-pedido" && (
        <>
          <button type="button" style={{ ...BOTAO_ACAO, background: "#16a34a", color: "#ffffff" }} onClick={() => onDecisao(aviso, "aceitar-mudanca")}>
            Aceitar mudança
          </button>
          <button type="button" style={{ ...BOTAO_ACAO, background: "#3b4a5f", color: "#ffffff" }} onClick={() => onDecisao(aviso, "nao-da-mais")}>
            Não dá mais
          </button>
          <button type="button" style={{ ...BOTAO_ACAO, background: "#dc2626", color: "#ffffff" }} onClick={() => onDecisao(aviso, "cancelar")}>
            Cancelar pedido
          </button>
        </>
      )}
      {aviso.tipo === "cancelar-pedido" && (
        <>
          <button type="button" style={{ ...BOTAO_ACAO, background: "#dc2626", color: "#ffffff" }} onClick={() => onDecisao(aviso, "cancelar")}>
            Cancelar pedido
          </button>
          <button type="button" style={{ ...BOTAO_ACAO, background: "#3b4a5f", color: "#ffffff" }} onClick={() => onDecisao(aviso, "nao-da-mais")}>
            Não dá mais
          </button>
        </>
      )}
      {aviso.tipo === "estorno-pendente" && (
        <button type="button" style={{ ...BOTAO_ACAO, background: "#16a34a", color: "#ffffff" }} onClick={() => onEstornoDevolvido(aviso)}>
          Já devolvi o Pix
        </button>
      )}
      {aviso.tipo !== "mudar-pedido" &&
        aviso.tipo !== "cancelar-pedido" &&
        aviso.tipo !== "estorno-pendente" &&
        onResolver && (
          <button type="button" style={{ ...BOTAO_ACAO, background: "#16a34a", color: "#ffffff" }} onClick={() => onResolver(aviso)}>
            Resolvido
          </button>
        )}
    </>
  );
}

export interface AvisosAtendenteProps {
  linhas: LinhaCliente[];
  /**
   * OBRIGATÓRIO: N do botão = totalBotaoAvisos(estado), conta também
   * quem só tem aviso no card. Era opcional e omitir voltava em
   * silêncio à invisibilidade do urgente no card (reauditoria, furo 4).
   */
  totalBotao: number;
  /** OBRIGATÓRIO: temUrgente(estado) — urgente no card acende o vermelho. */
  temUrgenteBotao: boolean;
  /**
   * OBRIGATÓRIO: decisão sobre protegido SEM pedido na linha agrupada
   * (ligar em aplicarDecisao). Sem isto o protegido ficava preso.
   */
  onDecisao: (aviso: Aviso, decisao: DecisaoAtendente) => void;
  /** OBRIGATÓRIO: "Já devolvi o Pix" do estorno no agrupado. */
  onEstornoDevolvido: (aviso: Aviso) => void;
  abertoInicial?: boolean;
  /** Toque numa linha (ex.: abrir o WhatsApp daquele cliente). */
  onAbrirCliente?: (telefone: string) => void;
}

export function AvisosAtendente({
  linhas: linhasRecebidas,
  totalBotao,
  temUrgenteBotao,
  onDecisao,
  onEstornoDevolvido,
  abertoInicial = false,
  onAbrirCliente,
}: AvisosAtendenteProps) {
  const [aberto, setAberto] = useState(abertoInicial);

  const total = totalBotao;
  // Ninguém esperando em lugar nenhum: botão e painel somem.
  if (total === 0 && linhasRecebidas.length === 0) return null;

  // Não confia na ordem de quem chamou: urgente primeiro, espera mais
  // antiga primeiro; quieto depois, recente primeiro.
  const linhas = [...linhasRecebidas].sort((a, b) => {
    if (a.urgente !== b.urgente) return a.urgente ? -1 : 1;
    if (a.urgente && b.urgente) {
      return (a.primeiroUrgenteEm ?? a.ultimoEm) - (b.primeiroUrgenteEm ?? b.ultimoEm);
    }
    return b.ultimoEm - a.ultimoEm;
  });

  const temUrgente = temUrgenteBotao;

  return (
    <div style={{ fontFamily: FONTE }}>
      <button
        type="button"
        aria-expanded={aberto}
        onClick={() => setAberto((v) => !v)}
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 8,
          padding: "10px 14px",
          borderRadius: 12,
          border: temUrgente ? "2px solid #dc2626" : "2px solid #3b4a5f",
          background: temUrgente ? "#dc2626" : "#192230",
          color: "#ffffff",
          fontSize: 16,
          fontWeight: 900,
          cursor: "pointer",
          fontFamily: FONTE,
        }}
      >
        <Bell size={19} aria-hidden />
        {`Avisos ${total}`}
        <ChevronDown
          size={17}
          aria-hidden
          style={{ transform: aberto ? "rotate(180deg)" : undefined }}
        />
      </button>

      {aberto && (
        <div
          role="list"
          aria-label="Clientes esperando a atendente"
          style={{
            marginTop: 8,
            borderRadius: 14,
            border: "2px solid #3b4a5f",
            background: "#141c28",
            overflow: "hidden",
            maxWidth: 460,
          }}
        >
          {linhas.length === 0 && (
            <div style={{ padding: "12px 14px", color: "#fecaca", fontSize: 14, fontWeight: 800 }}>
              {temUrgente
                ? "Urgente esperando no card do pedido."
                : "Aviso esperando no card do pedido."}
            </div>
          )}
          {linhas.map((linha) => (
            <div
              key={linha.telefone}
              role="listitem"
              style={{
                padding: "12px 14px",
                borderBottom: "1px solid #2a3648",
                borderLeft: linha.urgente ? "6px solid #dc2626" : "6px solid transparent",
                background: linha.urgente ? "rgba(220,38,38,0.22)" : "transparent",
                color: "#ffffff",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <button
                type="button"
                onClick={() => onAbrirCliente?.(linha.telefone)}
                style={{
                  flex: 1,
                  minWidth: 0,
                  textAlign: "left",
                  background: "none",
                  border: "none",
                  color: "#ffffff",
                  cursor: onAbrirCliente ? "pointer" : "default",
                  fontFamily: FONTE,
                  padding: 0,
                }}
              >
                <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <strong style={{ fontSize: 16, fontWeight: 900 }}>
                    {linha.nome ?? linha.telefone}
                  </strong>
                  {linha.urgente && (
                    <span
                      style={{
                        background: "#dc2626",
                        color: "#ffffff",
                        fontSize: 11,
                        fontWeight: 900,
                        padding: "2px 7px",
                        borderRadius: 999,
                        letterSpacing: 0.5,
                      }}
                    >
                      URGENTE
                    </span>
                  )}
                  <span style={{ marginLeft: "auto", color: "#c3cedb", fontSize: 13, fontWeight: 700 }}>
                    {hora(linha.ultimoEm)}
                  </span>
                </span>

                <span style={{ display: "flex", gap: 6, marginTop: 6, flexWrap: "wrap" }}>
                  {linha.icones.map((tipo) => {
                    const Icone = ICONE_TIPO[tipo];
                    const qtd = linha.contagens[tipo] ?? 1;
                    return (
                      <span
                        key={tipo}
                        title={ROTULO_TIPO[tipo]}
                        aria-label={ROTULO_TIPO[tipo]}
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 3,
                          padding: "3px 7px",
                          borderRadius: 999,
                          background: ehUrgente(tipo) ? "#dc2626" : "#2a3648",
                          color: "#ffffff",
                          fontSize: 12,
                          fontWeight: 800,
                        }}
                      >
                        <Icone size={14} aria-hidden />
                        {qtd > 1 ? qtd : null}
                      </span>
                    );
                  })}
                </span>

                {linha.motivosUrgentes.map((motivo) => (
                  <span
                    key={motivo}
                    style={{
                      display: "block",
                      marginTop: 6,
                      color: "#fecaca",
                      fontSize: 13,
                      fontWeight: 700,
                      lineHeight: 1.35,
                    }}
                  >
                    {motivo}
                  </span>
                ))}
                {(linha.detalhes ?? []).map((detalhe) => (
                  <span
                    key={detalhe}
                    style={{
                      display: "block",
                      marginTop: 4,
                      color: "#c3cedb",
                      fontSize: 13,
                      fontWeight: 700,
                      lineHeight: 1.35,
                    }}
                  >
                    {detalhe}
                  </span>
                ))}
              </button>

              {mapaSeguro(linha.mapaUrl) && (
                <a
                  href={mapaSeguro(linha.mapaUrl)}
                  target="_blank"
                  rel="noreferrer"
                  style={{
                    flexShrink: 0,
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 5,
                    padding: "8px 11px",
                    borderRadius: 10,
                    background: "#f59e0b",
                    color: "#192230",
                    fontSize: 13,
                    fontWeight: 900,
                    textDecoration: "none",
                    fontFamily: FONTE,
                  }}
                >
                  <MapPin size={15} aria-hidden />
                  Mapa
                </a>
              )}
              </div>
              {/* Saída do protegido sem pedido: responder no WhatsApp não
                  limpa mudar/cancelar/estorno, então a decisão mora aqui
                  na linha agrupada também (reauditoria, furo 1). */}
              {(linha.protegidos ?? []).map((aviso) => (
                <div
                  key={aviso.id}
                  style={{ display: "flex", gap: 7, marginTop: 9, flexWrap: "wrap", alignItems: "center" }}
                >
                  <span style={{ fontSize: 13, fontWeight: 900, color: "#fecaca" }}>
                    {ROTULO_TIPO[aviso.tipo]}
                  </span>
                  <BotoesAviso
                    aviso={aviso}
                    onDecisao={onDecisao}
                    onEstornoDevolvido={onEstornoDevolvido}
                  />
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Avisos dentro do card do pedido (motivo escrito + decisão da atendente)
// ---------------------------------------------------------------------------

export interface AvisosNoCardProps {
  avisos: Aviso[];
  /** OBRIGATÓRIO (ligar em aplicarDecisao): omitir recriava card sem saída. */
  onDecisao: (aviso: Aviso, decisao: DecisaoAtendente) => void;
  /** OBRIGATÓRIO: "Já devolvi o Pix" (confirmarEstornoDevolvido). */
  onEstornoDevolvido: (aviso: Aviso) => void;
  /**
   * OBRIGATÓRIO. Saída pra aviso sem decisão própria (dono, atendente,
   * reclamação, comprovante e os quietos): "Resolvido" -> resolverAviso.
   * Estorno NÃO usa isto: só sai pelo "Já devolvi o Pix" (e resolverAviso
   * recusa estorno no módulo também).
   */
  onResolver: (aviso: Aviso) => void;
}

export function AvisosNoCard({ avisos: avisosRecebidos, onDecisao, onEstornoDevolvido, onResolver }: AvisosNoCardProps) {
  if (avisosRecebidos.length === 0) return null;
  // Urgente primeiro (espera mais antiga primeiro), quieto depois.
  const avisos = [...avisosRecebidos].sort((a, b) => {
    const ua = ehUrgente(a.tipo);
    const ub = ehUrgente(b.tipo);
    if (ua !== ub) return ua ? -1 : 1;
    return ua ? a.criadoEm - b.criadoEm : b.criadoEm - a.criadoEm;
  });
  return (
    <div style={{ fontFamily: FONTE, display: "grid", gap: 8 }}>
      {avisos.map((aviso) => {
        const Icone = ICONE_TIPO[aviso.tipo];
        const urgente = ehUrgente(aviso.tipo);
        return (
          <div
            key={aviso.id}
            style={{
              borderRadius: 12,
              padding: "11px 13px",
              background: urgente ? "rgba(220,38,38,0.22)" : "#192230",
              border: urgente ? "2px solid #dc2626" : "2px solid #3b4a5f",
              color: "#ffffff",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <Icone size={17} aria-hidden />
              <strong style={{ fontSize: 15, fontWeight: 900 }}>
                {ROTULO_TIPO[aviso.tipo]}
              </strong>
              <span style={{ marginLeft: "auto", color: "#c3cedb", fontSize: 12, fontWeight: 700 }}>
                {hora(aviso.criadoEm)}
              </span>
            </div>
            {aviso.motivo && (
              <div style={{ marginTop: 5, fontSize: 13, fontWeight: 700, lineHeight: 1.4, color: "#e7edf5" }}>
                {aviso.motivo}
              </div>
            )}
            {aviso.detalhe && aviso.detalhe !== aviso.motivo && (
              <div style={{ marginTop: 3, fontSize: 13, fontWeight: 700, lineHeight: 1.4, color: "#c3cedb" }}>
                {aviso.detalhe}
              </div>
            )}

            <div style={{ display: "flex", gap: 7, marginTop: 9, flexWrap: "wrap" }}>
              <BotoesAviso
                aviso={aviso}
                onDecisao={onDecisao}
                onEstornoDevolvido={onEstornoDevolvido}
                onResolver={onResolver}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}
