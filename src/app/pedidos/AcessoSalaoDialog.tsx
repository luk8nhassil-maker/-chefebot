"use client";

import { useEffect, useId, useRef, useState } from "react";
import { X } from "lucide-react";
import { useDialogA11y } from "@/components/useDialogA11y";
import { formatarTelefoneExibicao, normalizarTelefoneBrasil } from "@/lib/telefone";
import css from "./acesso-salao.module.css";

const API = "/api/pedidos/salao/acesso";
const LINK = "https://chefedapizza.com.br/salao/login";

export default function AcessoSalaoDialog({ onFechar }: { onFechar: () => void }) {
  const id = useId();
  const ocupado = useRef(false);
  const dialog = useDialogA11y(true, () => { if (!ocupado.current) onFechar(); }, { focoNoContainer: true });
  const [telefone, setTelefone] = useState("");
  const [salvo, setSalvo] = useState("");
  const [fase, setFase] = useState<"carregando" | "pronto" | "erro" | "restrito">("carregando");
  const [tentativa, setTentativa] = useState(0);
  const [acao, setAcao] = useState<"salvar" | "enviar" | null>(null);
  const [aviso, setAviso] = useState("");
  const [erro, setErro] = useState("");
  const numero = normalizarTelefoneBrasil(telefone)?.nacional;
  const jaSalvo = Boolean(numero && numero === salvo);

  useEffect(() => {
    const abort = new AbortController();
    fetch(API, { cache: "no-store", signal: abort.signal }).then(async (r) => {
      if (abort.signal.aborted) return;
      if (r.status === 401 || r.status === 403) { setFase("restrito"); return; }
      const data = await r.json();
      if (abort.signal.aborted) return;
      if (!r.ok || !data.ok) throw new Error();
      const cadastrado = normalizarTelefoneBrasil(data.whatsappAtendimento)?.nacional ?? "";
      setTelefone(formatarTelefoneExibicao(cadastrado));
      setSalvo(cadastrado);
      setFase("pronto");
    }).catch(() => { if (!abort.signal.aborted) setFase("erro"); });
    return () => abort.abort();
  }, [tentativa]);

  async function executar(tipo: "salvar" | "enviar") {
    if (ocupado.current || !numero || (tipo === "enviar" && !jaSalvo)) return;
    ocupado.current = true;
    setAcao(tipo);
    setErro("");
    setAviso("");
    try {
      const r = await fetch(API, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ acao: tipo, whatsappAtendimento: numero }),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok || !data.ok) {
        setErro(data.error || "Não foi possível concluir agora. Tente de novo.");
      } else if (tipo === "salvar") {
        setSalvo(numero);
        setAviso("Número salvo. Nenhuma mensagem foi enviada.");
      } else if (data.linkEnviado) {
        setAviso("Link enviado pelo WhatsApp.");
      } else {
        setErro("O número continua salvo, mas o link não foi enviado. Tente de novo ou copie o link.");
      }
    } catch {
      setErro("Não consegui confirmar. Verifique a conexão antes de tentar de novo.");
    } finally {
      ocupado.current = false;
      setAcao(null);
    }
  }

  async function copiar() {
    try {
      await navigator.clipboard.writeText(LINK);
      setErro("");
      setAviso("Link copiado.");
    } catch {
      setErro("Não deu para copiar. Selecione o link abaixo e copie manualmente.");
    }
  }

  return <div className={css.fundo} onClick={() => { if (!ocupado.current) onFechar(); }}>
    <div ref={dialog} className={css.dialog} role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1} onClick={(e) => e.stopPropagation()}>
      <div className={css.topo}>
        <h2 id={id}>Acesso do salão</h2>
        <button type="button" className={css.fechar} aria-label="Fechar" disabled={acao !== null} onClick={onFechar}><X size={22} aria-hidden="true" /></button>
      </div>
      {fase === "carregando" && <p role="status">Carregando…</p>}
      {fase === "restrito" && <p role="alert">Entre com a conta da equipe para enviar o link do Salão.</p>}
      {fase === "erro" && <><p role="alert">Não foi possível carregar o número.</p><button type="button" className={css.secundario} onClick={() => { setFase("carregando"); setTentativa(tentativa + 1); }}>Tentar de novo</button></>}
      {fase === "pronto" && <>
        <p>O número é só para receber o link. Para abrir o Salão, a pessoa entra com a conta da equipe.</p>
        <form onSubmit={(e) => { e.preventDefault(); if (!jaSalvo) void executar("salvar"); }}>
          <label htmlFor={id + "-tel"}>WhatsApp com DDD</label>
          <input id={id + "-tel"} type="tel" autoComplete="off" disabled={acao !== null} value={telefone} placeholder="(99) 90000-0000"
            onChange={(e) => {
              const valor = e.target.value;
              setTelefone(formatarTelefoneExibicao(normalizarTelefoneBrasil(valor)?.nacional ?? valor));
              setAviso(""); setErro("");
            }} />
          {aviso && <p className={css.sucesso} role="status">{aviso}</p>}
          {erro && <p className={css.erro} role="alert">{erro}</p>}
          <div className={css.acoes}>
            <button type="button" className={css.secundario} onClick={() => void copiar()}>Copiar link</button>
            {jaSalvo
              ? <button type="button" disabled={acao !== null} className={css.primario} onClick={() => void executar("enviar")}>{acao === "enviar" ? "Enviando…" : "Enviar link"}</button>
              : <button type="submit" disabled={!numero || acao !== null} className={css.primario}>{acao === "salvar" ? "Salvando…" : "Salvar número"}</button>}
          </div>
        </form>
        <a className={css.link} href={LINK} target="_blank" rel="noreferrer">{LINK}</a>
        <a className={`${css.link} ${css.caixaMobile}`} href="/pedidos/salao">Abrir caixa do Salão</a>
      </>}
    </div>
  </div>;
}
