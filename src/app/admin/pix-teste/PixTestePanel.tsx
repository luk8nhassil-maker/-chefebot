"use client";
import { useEffect, useRef, useState } from "react";
type StatusTeste = { status?: string; pixConfirmado?: boolean; pagamentoStatus?: string; pix?: { confirmadoPor?: string } };
const etapas: Record<string,string> = { novo: "Na fila", em_preparo: "Enviado à cozinha", saiu_entrega: "Pronto para retirada", entregue: "Finalizado", cancelado: "Cancelado" };
type Teste = { pedidoId: string; numero: number; total: number; statusToken: string; pix?: { provider?: string; qrCode?: string } };

export default function PixTestePanel() {
  const emCurso = useRef(false);
  const [carregando, setCarregando] = useState(false);
  const [resposta, setResposta] = useState<Teste | null>(null);
  const [aviso, setAviso] = useState("");
  const [status, setStatus] = useState<StatusTeste | null>(null);
  const [falhaStatus, setFalhaStatus] = useState(false);
  const [rodada, setRodada] = useState(0);
  useEffect(() => {
    if (!resposta?.statusToken || !resposta.pedidoId) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const limite = Date.now() + 180_000;
    const params = new URLSearchParams({ id: resposta.pedidoId, token: resposta.statusToken });
    async function conferir() {
      if (controller.signal.aborted || Date.now() > limite) return;
      try {
        if (document.visibilityState === "visible") {
          const r = await fetch("/api/pedido-app/status?" + params, { signal: controller.signal, cache: "no-store" });
          if (!r.ok) throw new Error("status_indisponivel");
          const dados = await r.json() as StatusTeste;
          if (!controller.signal.aborted) { setStatus(dados); setFalhaStatus(false); }
          if (dados.status === "entregue" || dados.status === "cancelado") return;
        }
      } catch { if (!controller.signal.aborted) setFalhaStatus(true); }
      if (!controller.signal.aborted) timer = setTimeout(conferir, 5_000);
    }
    void conferir();
    return () => { controller.abort(); if (timer) clearTimeout(timer); };
  }, [resposta, rodada]);

  async function gerar() {
    if (emCurso.current || resposta) return;
    emCurso.current = true;
    setCarregando(true);
    setAviso("");
    try {
      const req = await fetch("/api/admin/pix-teste", { method: "POST", headers: { "Content-Type": "application/json" }, body: '{"confirmar":true}' });
      const resposta = await req.json();
      if (!req.ok || !resposta.ok) setAviso(resposta.error ?? "Não foi possível criar o pedido de teste.");
      else if (resposta.total !== 0.01 || resposta.pix?.provider !== "mercadopago" || !resposta.pix.qrCode) {
        setAviso("Confira o pedido no painel. Não use Pix manual neste teste.");
      } else setResposta(resposta);
    } catch {
      setAviso("Sem resposta. Tentar de novo reaproveita o mesmo pedido de teste.");
    } finally { setCarregando(false); emCurso.current = false; }
  }
  async function copiar() {
    try { await navigator.clipboard.writeText(resposta?.pix?.qrCode ?? ""); setAviso("Código copiado."); }
    catch { setAviso("Não foi possível copiar. Selecione o código abaixo."); }
  }
  return <main style={{maxWidth: 560, margin: "auto", padding: 24}}>
    <a href="/pedidos" aria-label="Voltar ao painel de pedidos">‹ Pedidos</a>
    <h1>Pix privado · R$ 0,01</h1>
    <p>Retirada, sem produto físico. Cria uma cobrança real de teste, sem notificar clientes.</p>
    <p>Faça o pagamento no seu banco. No painel, confirme a entrada antes de testar a próxima etapa. Não preparar nem despachar.</p>
    {!resposta && <button type="button" onClick={gerar} disabled={carregando}>{carregando ? "Gerando…" : "Gerar pedido de teste · R$ 0,01"}</button>}
    {resposta && <section aria-label="Dados do Pix">
      <h2>Pedido #{resposta.numero}</h2>
      <p aria-live="polite">{status?.pixConfirmado
        ? ["webhook", "conciliador_mercadopago"].includes(status.pix?.confirmadoPor ?? "")
          ? "Pix confirmado automaticamente pelo Mercado Pago."
          : "Pix marcado como pago; a confirmação automática não foi comprovada."
        : falhaStatus ? "Não consegui ler o status agora."
        : status?.pagamentoStatus === "conferencia_manual" || status?.pagamentoStatus === "em_revisao"
          ? "Em conferência. O Pix ainda não foi confirmado automaticamente."
          : "Aguardando confirmação do Pix."}{status?.status && etapas[status.status] ? " " + etapas[status.status] + "." : ""}</p>
      <button type="button" onClick={() => setRodada(x => x+1)}>Atualizar status</button>
      <button type="button" onClick={copiar}>Copiar código Pix</button>
      <textarea readOnly aria-label="Código Pix copia e cola" rows={4} value={resposta.pix?.qrCode} />
      <a href="/pedidos">Abrir painel da equipe</a>
    </section>}
    {aviso && <p role="status">{aviso}</p>}
  </main>;
}
