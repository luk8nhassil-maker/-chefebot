"use client";

import { useEffect, useId, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import ConfirmDialog from "@/components/ConfirmDialog";
import styles from "./controle-whatsapp.module.css";

type Estado = { tipo: "carregando" } | { tipo: "confirmado"; ativo: boolean } | { tipo: "indisponivel" };

async function lerAutomacao(signal?: AbortSignal): Promise<boolean> {
  const resposta = await fetch("/api/bot-status", { cache: "no-store", credentials: "same-origin", signal });
  if (!resposta.ok) throw new Error("Leitura indisponível");
  const dados: unknown = await resposta.json();
  const ativo = dados && typeof dados === "object" && "roboNovo" in dados ? dados.roboNovo : null;
  if (typeof ativo !== "boolean") throw new Error("Estado não confirmado");
  // Autocorreção: o botão antigo pausava o atendimento global
  // (bot_ativo) e foi substituído por este. Se o global ficou desligado,
  // nenhum robô responde — religa mantendo a escolha atual (novo/antigo).
  const globalAtivo = dados && typeof dados === "object" && "ativo" in dados ? dados.ativo : null;
  if (globalAtivo === false) await salvarAutomacao(ativo, signal ?? new AbortController().signal);
  return ativo;
}

async function salvarAutomacao(destino: boolean, signal: AbortSignal): Promise<boolean> {
  const resposta = await fetch("/api/bot-status", {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
    signal,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ roboNovo: destino, source: "painel_toggle" }),
  });
  if (!resposta.ok) throw new Error("Alteração sem confirmação");
  const dados: unknown = await resposta.json();
  if (!dados || typeof dados !== "object" || !("ok" in dados) || dados.ok !== true
      || !("roboNovo" in dados) || dados.roboNovo !== destino) throw new Error("Estado não confirmado");
  return destino;
}

export default function ControleWhatsAppPedidos({ onRoboNovo }: { onRoboNovo?: (ativo: boolean) => void } = {}) {
  const titulo = useId();
  const [estado, setEstado] = useState<Estado>({ tipo: "carregando" });
  const [confirmar, setConfirmar] = useState<boolean | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [retorno, setRetorno] = useState<string | null>(null);
  const [tentativa, setTentativa] = useState(0);
  const envioEmAndamento = useRef(false);

  useEffect(() => {
    const leitura = new AbortController();
    const prazo = window.setTimeout(() => {
      leitura.abort();
      setEstado({ tipo: "indisponivel" });
      setErro("A consulta demorou. Tente atualizar.");
    }, 8000);
    void lerAutomacao(leitura.signal).then(
      ativo => {
        if (!leitura.signal.aborted) {
          setEstado({ tipo: "confirmado", ativo });
          setErro(null);
        }
      },
      () => {
        if (!leitura.signal.aborted) {
          setEstado({ tipo: "indisponivel" });
          setErro("Não consegui consultar a automação. Tente atualizar.");
        }
      },
    ).finally(() => window.clearTimeout(prazo));
    return () => { window.clearTimeout(prazo); leitura.abort(); };
  }, [tentativa]);

  function recarregar() {
    if (envioEmAndamento.current) return;
    setEstado({ tipo: "carregando" });
    setErro(null);
    setRetorno(null);
    setTentativa(n => n + 1);
  }

  async function aplicar() {
    if (confirmar === null || estado.tipo !== "confirmado" || envioEmAndamento.current) return;
    const destino = confirmar;
    envioEmAndamento.current = true;
    setSalvando(true);
    setErro(null);
    setRetorno(null);
    const escrita = new AbortController();
    const prazo = window.setTimeout(() => escrita.abort(), 8000);
    try {
      const ativo = await salvarAutomacao(destino, escrita.signal);
      setEstado({ tipo: "confirmado", ativo });
      setRetorno(ativo ? "Robô novo ativado." : "Robô novo pausado. O robô antigo voltou.");
    } catch {
      // Uma resposta perdida pode acontecer depois de o servidor gravar.
      // Não mostramos o último estado conhecido como atual e não repetimos o POST.
      setEstado({ tipo: "indisponivel" });
      setErro("Não consegui confirmar a mudança. Atualize o estado antes de tentar de novo.");
    } finally {
      window.clearTimeout(prazo);
      envioEmAndamento.current = false;
      setSalvando(false);
      setConfirmar(null);
    }
  }

  useEffect(() => {
    if (estado.tipo === "confirmado") onRoboNovo?.(estado.ativo);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [estado]);

  const estadoTexto = estado.tipo === "carregando"
    ? "Consultando robô novo…"
    : estado.tipo === "indisponivel"
      ? "Estado do robô novo desconhecido"
      : estado.ativo
        ? "Robô novo ativo"
        : "Robô novo pausado";

  return <>
    <section className={styles.card} aria-labelledby={titulo}>
      <div className={styles.linha}>
        <div className={styles.texto}>
          <h2 id={titulo}>WhatsApp</h2>
          <span aria-hidden="true" className={styles.ponto} title={estadoTexto} data-ativo={estado.tipo === "confirmado" ? String(estado.ativo) : "desconhecido"} />
          <span role="status" className={styles.sr}>{estadoTexto}</span>
        </div>
        {estado.tipo === "confirmado" && (
          <button
            type="button"
            className={styles.acao}
            aria-label={estado.ativo ? "Usar robô antigo" : "Ativar robô novo"}
            disabled={salvando}
            onClick={() => { setRetorno(null); setConfirmar(!estado.ativo); }}
          >{estado.ativo ? "Usar robô antigo" : "Ativar"}</button>
        )}
        <button type="button" className={`${styles.acao} ${styles.atualizar}`} disabled={salvando || estado.tipo === "carregando"} aria-label="Atualizar estado" title="Atualiza a automação, não verifica a conexão do WhatsApp." onClick={recarregar}>
          <RefreshCw size={17} aria-hidden="true" />
        </button>
        <span className={styles.sr}>Conexão do WhatsApp não verificada.</span>
      </div>
      {erro && <p className={styles.erro} role="alert">{erro}</p>}
      {retorno && <p className={styles.retorno} role="status">{retorno}</p>}
    </section>
    <ConfirmDialog
      aberto={confirmar !== null}
      titulo={confirmar ? "Ativar o robô novo?" : "Usar o robô antigo?"}
      descricao={confirmar
        ? "O robô novo volta a atender no WhatsApp. Conversas assumidas pela equipe continuam manuais."
        : "Só o robô novo desliga. O robô antigo volta a atender exatamente como antes."}
      confirmarLabel={confirmar ? "Sim, ativar" : "Sim, usar o antigo"}
      cancelarLabel="Voltar"
      ocupado={salvando}
      ocupadoLabel="Confirmando…"
      tom={confirmar ? "sucesso" : "atencao"}
      onConfirmar={() => { void aplicar(); }}
      onCancelar={() => setConfirmar(null)}
    />
  </>;
}
