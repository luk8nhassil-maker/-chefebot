"use client";

import { useId, useRef, useState, type FormEvent } from "react";
import { useDialogA11y } from "@/components/useDialogA11y";
import { fetchCliente } from "@/lib/clienteSessaoFront";
import { formatarCpf, formatarNascimento, validarDados, type MotivoIdentificacao } from "@/lib/identificacaoPremio";

type Erro = { texto: string; campo?: string };

/** Identificação de quem ganha prêmio, pedida uma vez: dados pessoais, depois o
 * código que chega pelo WhatsApp da pizzaria. Quem libera é o servidor.
 * Sem telefone nem token, vale o telefone da conta logada. */
export default function IdentificacaoPremio({ motivo, telefone, whatsappToken, sessaoRef, onLiberado, onFechar }: {
  motivo: MotivoIdentificacao;
  telefone?: string;
  whatsappToken?: string;
  sessaoRef?: React.RefObject<string | null>;
  onLiberado: () => void;
  onFechar: () => void;
}) {
  const base = useId();
  const [nome, setNome] = useState("");
  const [cpf, setCpf] = useState("");
  const [nascimento, setNascimento] = useState("");
  const [codigo, setCodigo] = useState("");
  const [final, setFinal] = useState<string | null>(null);
  const [ticket, setTicket] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<Erro | null>(null);
  const [aviso, setAviso] = useState("");
  const nomeRef = useRef<HTMLInputElement | null>(null);
  const caixaRef = useDialogA11y(true, () => { if (!ocupado) onFechar(); }, { focoInicial: nomeRef });

  async function chamar(corpo: Record<string, unknown>) {
    setOcupado(true); setErro(null); setAviso("");
    try {
      const r = await fetchCliente("/api/cliente/premio-identificacao", {
        method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ telefone, whatsappToken, ...corpo }),
      }, sessaoRef?.current);
      const d = await r.json().catch(() => null);
      if (r.ok && d?.ok) return d as { liberado?: boolean; final?: string; ticket?: string };
      setErro({ texto: d?.error ?? "Não conseguimos liberar agora. Tente de novo.", campo: d?.campo });
    } catch {
      setErro({ texto: "Sem conexão. Tente de novo." });
    } finally {
      setOcupado(false);
    }
    return null;
  }

  async function pedirCodigo(reenvio = false) {
    const v = validarDados({ nome, cpf, nascimento });
    if (!v.ok) { setErro({ texto: v.erro, campo: v.campo }); return; }
    const d = await chamar({ acao: "enviar", nome, cpf, nascimento });
    if (d?.liberado) { onLiberado(); return; }
    if (!d) return;
    setFinal(d.final ?? "");
    setTicket(d.ticket ?? "");
    setCodigo("");
    if (reenvio) setAviso("Enviamos um novo código.");
  }

  async function enviar(e: FormEvent) {
    e.preventDefault();
    if (ocupado) return;
    if (final === null) { await pedirCodigo(); return; }
    if (codigo.length !== 6) { setErro({ texto: "Digite os 6 números do código.", campo: "codigo" }); return; }
    if ((await chamar({ acao: "confirmar", codigo, ticket }))?.liberado) onLiberado();
  }

  const campo = (id: string, rotulo: string, props: React.InputHTMLAttributes<HTMLInputElement> & { ref?: React.Ref<HTMLInputElement> }) => (
    <div className="ident-campo">
      <label htmlFor={base + id}>{rotulo}</label>
      <input id={base + id} disabled={ocupado} aria-invalid={erro?.campo === id || undefined}
        aria-describedby={erro?.campo === id ? `${base}erro` : undefined} {...props} />
    </div>
  );

  return (
    <div className="ident-fundo" role="presentation">
      <div ref={caixaRef} className="ident-caixa" role="dialog" aria-modal="true" aria-labelledby={`${base}titulo`}>
        <form onSubmit={enviar} noValidate>
          <h2 id={`${base}titulo`}>{final === null ? (motivo === "ja_recebeu" ? "Confirme seus dados para continuar" : "Confirme quem vai receber o prêmio") : "Digite o código do WhatsApp"}</h2>
          {final === null ? (
            <>
              <p>{motivo === "ja_recebeu" ? "Você já recebeu um prêmio nosso. Preencha para seguir usando o site e ganhando prêmios. " : ""}É só uma vez. Usamos estes dados para conferir o prêmio e evitar golpes. Dados falsos bloqueiam seus próximos prêmios.</p>
              {campo("nome", "Nome completo", { ref: nomeRef, value: nome, onChange: (e) => setNome(e.target.value), autoComplete: "name", maxLength: 120, placeholder: "Como está no documento" })}
              {campo("cpf", "CPF", { value: cpf, onChange: (e) => setCpf(formatarCpf(e.target.value)), inputMode: "numeric", autoComplete: "off", placeholder: "000.000.000-00" })}
              {campo("nascimento", "Data de nascimento", { value: nascimento, onChange: (e) => setNascimento(formatarNascimento(e.target.value)), inputMode: "numeric", autoComplete: "bday", placeholder: "dia/mês/ano" })}
            </>
          ) : (
            <>
              <p>A pizzaria enviou um código para o seu WhatsApp{final ? ` com final ${final}` : ""}. Ele vale por 10 minutos.</p>
              {campo("codigo", "Código de 6 números", { value: codigo, onChange: (e) => setCodigo(e.target.value.replace(/\D/g, "").slice(0, 6)), inputMode: "numeric", autoComplete: "one-time-code", autoFocus: true, placeholder: "000000" })}
              <div className="ident-links">
                <button type="button" className="ident-link" disabled={ocupado} onClick={() => void pedirCodigo(true)}>Enviar outro código</button>
                <button type="button" className="ident-link" disabled={ocupado} onClick={() => { setFinal(null); setErro(null); setAviso(""); }}>Corrigir dados</button>
              </div>
            </>
          )}
          <div aria-live="polite">
            {erro && <p id={`${base}erro`} className="ident-erro" role="alert">{erro.texto}</p>}
            {aviso && <p className="ident-aviso">{aviso}</p>}
          </div>
          <div className="ident-acoes">
            <button type="button" className="ident-voltar" disabled={ocupado} onClick={onFechar}>Voltar</button>
            <button type="submit" className="ident-ok" disabled={ocupado}>{ocupado ? "Aguarde…" : final === null ? "Receber código" : motivo === "ja_recebeu" ? "Confirmar" : "Liberar prêmio"}</button>
          </div>
        </form>
      </div>
      <style>{`
        .ident-fundo { position: fixed; inset: 0; z-index: 4000; display: flex; align-items: center; justify-content: center; padding: 16px; background: rgba(0,0,0,.62); }
        .ident-caixa { width: 100%; max-width: 420px; max-height: calc(100dvh - 32px); overflow-y: auto; box-sizing: border-box; padding: 20px; border-radius: 18px; border: 1px solid var(--border); background: var(--surface); color: var(--foreground); }
        .ident-caixa h2 { margin: 0; font-size: 19px; line-height: 1.25; font-weight: 800; }
        .ident-caixa p { margin: 8px 0 16px; font-size: 14px; line-height: 1.45; color: var(--foreground-secondary); }
        .ident-campo { margin-bottom: 12px; }
        .ident-campo label { display: block; margin-bottom: 6px; font-size: 14px; font-weight: 700; }
        .ident-campo input { display: block; width: 100%; box-sizing: border-box; min-height: 52px; padding: 0 14px; border: 1px solid var(--border-strong); border-radius: 13px; background: var(--surface); color: var(--foreground); font: inherit; font-size: 16px; }
        .ident-campo input:focus-visible, .ident-acoes button:focus-visible, .ident-link:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
        .ident-campo input[aria-invalid="true"] { border-color: var(--danger); }
        .ident-link { min-height: 44px; padding: 0; border: none; background: none; color: var(--foreground); font: inherit; font-size: 14px; font-weight: 700; text-decoration: underline; cursor: pointer; }
        .ident-links { display: flex; flex-wrap: wrap; gap: 8px 18px; margin-bottom: 8px; }
        .ident-caixa .ident-erro { margin: 4px 0 0; color: var(--danger-text); font-weight: 700; }
        .ident-caixa .ident-aviso { margin: 4px 0 0; }
        .ident-acoes { display: flex; gap: 10px; margin-top: 16px; }
        .ident-acoes button { min-height: 48px; border-radius: 13px; padding: 0 14px; font: inherit; font-size: 15px; font-weight: 800; cursor: pointer; }
        .ident-acoes button:disabled { opacity: .6; cursor: default; }
        .ident-voltar { border: 1px solid var(--border-strong); background: transparent; color: var(--foreground); }
        .ident-ok { flex: 1; border: none; background: var(--primary); color: var(--primary-foreground); }
      `}</style>
    </div>
  );
}
