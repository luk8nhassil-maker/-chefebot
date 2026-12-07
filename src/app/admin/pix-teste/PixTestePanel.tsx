"use client";
import { useRef, useState } from "react";
type Teste = { pedidoId: string; numero: number; total: number; statusToken: string; pix?: { provider?: string; qrCode?: string } };

export default function PixTestePanel() {
  const emCurso = useRef(false);
  const [carregando, setCarregando] = useState(false);
  const [resposta, setResposta] = useState<Teste | null>(null);
  const [aviso, setAviso] = useState("");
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
      <button type="button" onClick={copiar}>Copiar código Pix</button>
      <textarea readOnly aria-label="Código Pix copia e cola" rows={4} value={resposta.pix?.qrCode} />
      <a href="/pedidos">Conferir no painel</a>
    </section>}
    {aviso && <p role="status">{aviso}</p>}
  </main>;
}
