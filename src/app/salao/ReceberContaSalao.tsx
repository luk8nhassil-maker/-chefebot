"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { Banknote, CheckCircle2, CircleAlert, LoaderCircle } from "lucide-react"
import { identificarFechamentoSalao, limparIdentificadorFechamentoSalao, lerIdentificadorFechamentoSalao } from "@/lib/salaoFechamentoClient"
import { norm } from "@/lib/pedidoAppItens"

type Conta = {
  status: "aberta" | "conta_solicitada" | "fechando" | "fechada"
}

type ComandaOperacional = {
  id: string
  numero: number
  cliente?: string
  mesa?: string
  complemento?: string
  conta: Conta
  totalAtivoCentavos: number
}

type FormPagamento = {
  forma: string
  troco: string
  valorPix: string
  valorDinheiro: string
}

const VAZIO: FormPagamento = { forma: "", troco: "", valorPix: "", valorDinheiro: "" }
const FONT = "'Archivo', sans-serif"

function moeda(centavos: number) {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(centavos / 100)
}

function ehDinheiro(valor: string) {
  return norm(valor).includes("dinheiro")
}

function ehMisto(valor: string) {
  const n = norm(valor)
  return n.includes("misto") || (n.includes("pix") && n.includes("dinheiro"))
}

type Props = {
  comandaId: string
  onVoltar: () => void
  onSessaoExpirada: () => void
  onFechada?: () => void
  onExcluirDaTela?: () => void
  dentroDoBilhete?: boolean
}

export default function ReceberContaSalao({ comandaId, onVoltar, onSessaoExpirada, onFechada, onExcluirDaTela, dentroDoBilhete = false }: Props) {
  const Container = dentroDoBilhete ? "section" : "main"
  const altura = dentroDoBilhete ? undefined : "100dvh"
  const largura = dentroDoBilhete ? "100%" : 520
  const [comanda, setComanda] = useState<ComandaOperacional | null>(null)
  const [pagamentos, setPagamentos] = useState<string[]>([])
  const [form, setForm] = useState<FormPagamento>(VAZIO)
  const [carregando, setCarregando] = useState(true)
  const [processando, setProcessando] = useState(false)
  const [erro, setErro] = useState("")
  const [fechada, setFechada] = useState(false)
  const [tentativaAnterior, setTentativaAnterior] = useState(false)
  const requestIdRef = useRef<string | null>(null)
  const processandoRef = useRef(false)

  const carregar = useCallback(async () => {
    if (!comandaId) return
    try {
      const contaRes = await fetch(`/api/salao/comandas/${encodeURIComponent(comandaId)}/pagamento`, { cache: "no-store", credentials: "same-origin" })
      if (contaRes.status === 401) {
        onSessaoExpirada()
        return
      }
      const conta = await contaRes.json().catch(() => null)
      if (!contaRes.ok || conta?.ok !== true || conta.comanda?.id !== comandaId) {
        setErro(conta?.error || "Não foi possível carregar esta conta agora.")
        return
      }
      const encontrada: ComandaOperacional = conta.comanda
      setComanda(encontrada)
      setTentativaAnterior(Boolean(lerIdentificadorFechamentoSalao(comandaId)))
      if (encontrada.conta.status === "fechada") {
        setErro("")
        limparIdentificadorFechamentoSalao(comandaId)
        setFechada(true)
        return
      }
      if (encontrada.conta.status === "fechando") {
        // Retomar usa exclusivamente o pagamento já gravado no servidor.
        setErro("")
        return
      }
      const cardapioRes = await fetch("/api/cardapio", { cache: "no-store", credentials: "same-origin" })
      const cardapio = await cardapioRes.json().catch(() => null)
      if (!cardapioRes.ok || !Array.isArray(cardapio?.payments)) {
        setErro("Não foi possível carregar as formas de pagamento.")
        return
      }
      setPagamentos(cardapio.payments.filter((item: unknown): item is string => typeof item === "string" && item.trim().length > 0))
      setErro("")
    } catch {
      setErro("Não foi possível carregar esta conta agora. Verifique a conexão.")
    } finally {
      setCarregando(false)
    }
  }, [comandaId, onSessaoExpirada])

  useEffect(() => {
    (async () => { await carregar() })()
  }, [carregar])

  async function confirmarPagamento() {
    if (!comanda || processandoRef.current) return
    const retomar = comanda.conta.status === "fechando"
    if (!retomar && !form.forma) return
    if (comanda.conta.status !== "conta_solicitada" && comanda.conta.status !== "fechando") {
      setErro("Peça a conta antes de registrar o pagamento.")
      return
    }

    if (!retomar) {
      try {
        requestIdRef.current = identificarFechamentoSalao(comanda.id, requestIdRef.current ?? undefined)
      } catch {
        setErro("Não foi possível iniciar o fechamento com segurança.")
        return
      }
    }

    processandoRef.current = true
    setProcessando(true)
    setErro("")
    try {
      const response = await fetch(`/api/salao/comandas/${encodeURIComponent(comanda.id)}/pagamento`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(retomar ? { retomar: true } : {
          requestId: requestIdRef.current,
          totalEsperadoCentavos: comanda.totalAtivoCentavos,
          pagamento: form.forma,
          ...(ehDinheiro(form.forma) && !ehMisto(form.forma) ? { troco: form.troco || "Sem troco" } : {}),
          ...(ehMisto(form.forma) ? { valorPix: form.valorPix, valorDinheiro: form.valorDinheiro } : {}),
        }),
      })
      if (response.status === 401) { onSessaoExpirada(); return }
      const data = await response.json().catch(() => null)
      if (!response.ok || data?.ok !== true || data?.estado?.status !== "fechada") {
        await carregar()
        setErro(data?.error || "Não foi possível confirmar o fechamento. Não receba outro pagamento.")
        return
      }
      requestIdRef.current = null
      limparIdentificadorFechamentoSalao(comanda.id)
      setFechada(true)
    } catch {
      await carregar()
      setErro("Não foi possível confirmar se o fechamento terminou. Tente novamente, sem receber outro pagamento.")
    } finally {
      processandoRef.current = false
      setProcessando(false)
    }
  }

  function tentarCarregar() {
    if (processandoRef.current) return
    setCarregando(true)
    void carregar()
  }

  if (carregando) {
    return <Container aria-label={dentroDoBilhete ? "Receber pagamento da comanda" : undefined} style={{ minHeight: altura, display: "grid", placeItems: "center", background: "var(--background)" }}>
      <section style={{ display: "grid", justifyItems: "center", gap: 12 }}>
        <LoaderCircle className="animate-spin" />
        <button type="button" onClick={onVoltar}>{dentroDoBilhete ? "‹ Voltar ao bilhete" : "‹ Voltar ao Salão"}</button>
      </section>
    </Container>
  }

  if (fechada) {
    return (
      <Container aria-label={dentroDoBilhete ? "Receber pagamento da comanda" : undefined} style={{ minHeight: altura, background: "var(--background)", color: "var(--foreground)", fontFamily: FONT, display: "grid", placeItems: "center", padding: 20 }}>
        <section style={{ width: "100%", maxWidth: 430, background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 18, padding: 22, display: "grid", gap: 14, textAlign: "center" }}>
          <CheckCircle2 size={46} color="var(--success)" style={{ margin: "0 auto" }} />
          <h1 style={{ margin: 0, fontSize: 23 }}>Pagamento confirmado</h1>
          <p style={{ margin: 0, color: "var(--foreground-secondary)", lineHeight: 1.45 }}>Pedido realizado com sucesso. A cozinha continua acompanhando o preparo.</p>
          {onExcluirDaTela && <button type="button" onClick={() => {
            if (window.confirm("Tirar o bilhete desta tela? A venda continua no caixa.")) onExcluirDaTela()
          }}>Excluir da tela</button>}
          <button onClick={onFechada ?? onVoltar} style={{ height: 50, border: 0, borderRadius: 12, background: "var(--primary)", color: "var(--primary-foreground)", fontWeight: 900, fontFamily: FONT, cursor: "pointer" }}>{dentroDoBilhete ? "Voltar às comandas" : "Voltar ao Salão"}</button>
        </section>
      </Container>
    )
  }

  if (!comanda) {
    return (
      <Container aria-label={dentroDoBilhete ? "Receber pagamento da comanda" : undefined} style={{ minHeight: altura, background: "var(--background)", color: "var(--foreground)", fontFamily: FONT, display: "grid", placeItems: "center", padding: 20 }}>
        <section style={{ width: "100%", maxWidth: 430, display: "grid", gap: 12, textAlign: "center" }}>
          <CircleAlert size={38} style={{ margin: "0 auto" }} />
          <strong role="alert">{erro || "Comanda não encontrada."}</strong>
          <button type="button" onClick={tentarCarregar} style={{ height: 48, border: 0, borderRadius: 12, background: "var(--primary)", color: "var(--primary-foreground)", fontWeight: 900 }}>Tentar novamente</button>
          <button onClick={() => onVoltar()} style={{ height: 48, borderRadius: 12, border: "1px solid var(--border)", background: "var(--surface)", color: "var(--foreground)", fontWeight: 900, fontFamily: FONT, cursor: "pointer" }}>{dentroDoBilhete ? "Voltar ao bilhete" : "Voltar ao Salão"}</button>
        </section>
      </Container>
    )
  }

  const misto = ehMisto(form.forma)
  const dinheiro = ehDinheiro(form.forma) && !misto
  const emFechamento = comanda.conta.status === "fechando"
  const contaPronta = comanda.conta.status === "conta_solicitada" || emFechamento
  const podeConfirmar = contaPronta && (emFechamento || Boolean(form.forma))

  return (
    <Container aria-label={dentroDoBilhete ? "Receber pagamento da comanda" : undefined} style={{ minHeight: altura, background: "var(--background)", color: "var(--foreground)", fontFamily: FONT, padding: dentroDoBilhete ? 0 : "18px 16px 90px" }}>
      <div style={{ width: "100%", maxWidth: largura, margin: "0 auto", display: "grid", gap: 14 }}>
        <button disabled={processando} onClick={onVoltar} style={{ justifySelf: "start", minHeight: 44, border: 0, background: "transparent", color: "var(--foreground-secondary)", fontWeight: 800, fontFamily: FONT, cursor: "pointer" }}>{dentroDoBilhete ? "‹ Voltar ao bilhete" : "‹ Voltar"}</button>

        <section className={dentroDoBilhete ? "sl-pay" : undefined} style={dentroDoBilhete ? undefined : { background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 18, overflow: "hidden" }}>
          <div className={dentroDoBilhete ? "sl-pay-title" : undefined} style={dentroDoBilhete ? undefined : { padding: 18, display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
            <div>
              <span style={{ display: "block", color: "var(--brand-text)", fontSize: 11, fontWeight: 900, textTransform: "uppercase" }}>Comanda #{comanda.numero}</span>
              {dentroDoBilhete ? <h2 style={{ margin: "4px 0 0", fontSize: 20 }}>Receber pagamento</h2> : <h1 style={{ margin: "4px 0 0", fontSize: 22 }}>{comanda.cliente || "Atendimento"}</h1>}
              <p style={{ margin: "3px 0 0", color: "var(--foreground-secondary)", fontSize: 13 }}>{comanda.mesa ? `Mesa ${comanda.mesa}${comanda.complemento ? ` · ${comanda.complemento}` : ""}` : "Sem mesa"}</p>
            </div>
            <strong style={{ fontSize: 24, whiteSpace: "nowrap" }}>{moeda(comanda.totalAtivoCentavos)}</strong>
          </div>

          <div style={{ ...(dentroDoBilhete ? {} : { borderTop: "1px solid var(--border)", padding: 18 }), display: "grid", gap: 14 }}>
            {emFechamento ? <p style={{ margin: 0, color: "var(--attention-text)" }}>Já existe um pagamento registrado. Retome o fechamento sem receber novamente.</p> : <div>
              <p style={{ margin: "0 0 9px", fontSize: 13, fontWeight: 900 }}>Como recebeu?</p>
              <div role="radiogroup" aria-label="Forma de pagamento" className={dentroDoBilhete ? "sl-pay-methods" : undefined} style={dentroDoBilhete ? undefined : { display: "grid", gridTemplateColumns: "repeat(2,minmax(0,1fr))", gap: 8 }}>
                {pagamentos.map((forma) => {
                  const selecionada = form.forma === forma
                  return (
                    <button
                      key={forma}
                      type="button"
                      role="radio"
                      aria-checked={selecionada}
                      className={dentroDoBilhete ? "sl-button sl-pay-method" : undefined}
                      onClick={() => setForm({ ...VAZIO, forma })}
                      disabled={!contaPronta || processando}
                      style={dentroDoBilhete ? undefined : { minHeight: 48, padding: "8px 10px", borderRadius: 12, border: selecionada ? "2px solid var(--primary)" : "1px solid var(--border)", background: selecionada ? "var(--primary-soft)" : "var(--background)", color: "var(--foreground)", fontWeight: 900, fontFamily: FONT, cursor: "pointer" }}
                    >
                      {forma === "Cartao" ? "Cartão" : forma}
                    </button>
                  )
                })}
              </div>
            </div>}

            {!emFechamento && dinheiro && (
              <label style={{ display: "grid", gap: 6, fontSize: 12, fontWeight: 900 }}>
                Troco
                <input value={form.troco} onChange={(event) => setForm((atual) => ({ ...atual, troco: event.target.value }))} placeholder="Sem troco ou valor recebido" inputMode="decimal" style={{ height: 48, borderRadius: 11, border: "1px solid var(--border)", background: "var(--background)", color: "var(--foreground)", padding: "0 12px", fontWeight: 700, fontFamily: FONT }} />
              </label>
            )}

            {!emFechamento && misto && (
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                <label style={{ display: "grid", gap: 6, fontSize: 12, fontWeight: 900 }}>Valor no Pix<input value={form.valorPix} onChange={(event) => setForm((atual) => ({ ...atual, valorPix: event.target.value }))} inputMode="decimal" style={{ height: 48, borderRadius: 11, border: "1px solid var(--border)", background: "var(--background)", color: "var(--foreground)", padding: "0 10px", fontWeight: 700, fontFamily: FONT, minWidth: 0 }} /></label>
                <label style={{ display: "grid", gap: 6, fontSize: 12, fontWeight: 900 }}>Em dinheiro<input value={form.valorDinheiro} onChange={(event) => setForm((atual) => ({ ...atual, valorDinheiro: event.target.value }))} inputMode="decimal" style={{ height: 48, borderRadius: 11, border: "1px solid var(--border)", background: "var(--background)", color: "var(--foreground)", padding: "0 10px", fontWeight: 700, fontFamily: FONT, minWidth: 0 }} /></label>
              </div>
            )}

            {tentativaAnterior && !emFechamento && <p style={{ margin: 0, color: "var(--attention-text)" }}>Já houve uma tentativa. Confirme só o pagamento que você recebeu; não receba novamente.</p>}
            {erro && <p role="alert" style={{ margin: 0, padding: 10, borderRadius: 10, background: "var(--danger-soft)", color: "var(--danger)", fontSize: 12.5, fontWeight: 700 }}>{erro}</p>}
            {erro && pagamentos.length === 0 && !emFechamento && <button type="button" onClick={tentarCarregar} disabled={processando} className={dentroDoBilhete ? "sl-button" : undefined}>Atualizar formas de pagamento</button>}
            {!contaPronta && <p style={{ margin: 0, color: "var(--attention-text)", fontSize: 12.5, fontWeight: 800 }}>Peça a conta antes de receber o pagamento.</p>}

            <button disabled={!podeConfirmar || processando} onClick={() => void confirmarPagamento()} style={{ height: 52, border: 0, borderRadius: 12, background: podeConfirmar ? "var(--primary)" : "var(--border)", color: "var(--primary-foreground)", fontWeight: 900, fontFamily: FONT, cursor: podeConfirmar ? "pointer" : "not-allowed", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 8 }}>
              <Banknote size={18} /> {processando ? "Confirmando…" : emFechamento ? "Retomar fechamento" : `Receber ${moeda(comanda.totalAtivoCentavos)} e fechar comanda`}
            </button>
          </div>
        </section>
      </div>
    </Container>
  )
}
