"use client"

import { useEffect, useRef, useState, type FormEvent } from "react"

export function useCancelamentosSalao(comandaId: string, habilitado: boolean) {
  const endpoint = "/api/salao/comandas/" + encodeURIComponent(comandaId) + "/cancelamentos"
  const [estado, setEstado] = useState<{ podeRegistrar: boolean; canceladas: string[] } | null>(null)
  const [falhou, setFalhou] = useState(false)
  const [tentativa, setTentativa] = useState(0)
  useEffect(() => {
    if (!habilitado) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => controller.abort("prazo"), 8000)
    void fetch(endpoint, { cache: "no-store", credentials: "same-origin", signal: controller.signal }).then(async resposta => {
      if (!resposta.ok) throw new Error()
      const dados = await resposta.json()
      if (!controller.signal.aborted && dados.ok === true && Array.isArray(dados.canceladas)) {
        setEstado({ podeRegistrar: dados.podeRegistrar === true, canceladas: dados.canceladas })
        setFalhou(false)
      } else if (!controller.signal.aborted) setFalhou(true)
    }).catch(() => { if (!controller.signal.aborted || controller.signal.reason === "prazo") setFalhou(true) })
      .finally(() => window.clearTimeout(timer))
    return () => { window.clearTimeout(timer); controller.abort() }
  }, [endpoint, habilitado, tentativa])
  return {
    estado, falhou, endpoint,
    tentarNovamente: () => { setFalhou(false); setTentativa(x => x + 1) },
    registrar: (id: string) => setEstado(atual => atual && { ...atual, canceladas: [...new Set([...atual.canceladas, id])] }),
  }
}

export default function CancelarConcluidoSalao({ endpoint, rodadaId, onRegistrado }: {
  endpoint: string; rodadaId: string; onRegistrado: (id: string) => void
}) {
  const [aberto, setAberto] = useState(false)
  const [senha, setSenha] = useState("")
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState("")
  const emVoo = useRef(false)

  async function registrar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    if (emVoo.current || !senha.trim()) return
    emVoo.current = true
    setSalvando(true)
    setErro("")
    try {
      const corpo = JSON.stringify({ rodadaId, senha })
      setSenha("")
      const res = await fetch(endpoint, {
        method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
        body: corpo, signal: AbortSignal.timeout(10_000),
      })
      const dados = await res.json().catch(() => null)
      if (!res.ok || dados?.ok !== true) {
        setErro(dados?.error || "Não consegui confirmar o registro. Tente novamente.")
        return
      }
      onRegistrado(rodadaId)
      setAberto(false)
    } catch { setErro("Não consegui confirmar o registro. Tente novamente.") }
    finally { emVoo.current = false; setSalvando(false) }
  }

  if (!aberto) return <button type="button" className="sal-sec-link" onClick={() => setAberto(true)}>Cancelar pedido</button>
  return <form aria-label="Confirmar cancelamento" onSubmit={registrar} style={{ display: "grid", gap: 8 }}>
    <p style={{ margin: 0 }}>O cancelamento fica no histórico. Não devolve dinheiro nem altera o pagamento.</p>
    <label>Senha de administrador <input type="password" autoComplete="current-password" required maxLength={200} value={senha} disabled={salvando} onChange={e => setSenha(e.target.value)} /></label>
    {erro && <p role="alert">{erro}</p>}
    <button type="submit" className="sal-sec-link" disabled={salvando || !senha.trim()}>{salvando ? "Registrando…" : "Registrar cancelamento"}</button>
    <button type="button" className="sal-sec-link" disabled={salvando} onClick={() => { setAberto(false); setSenha(""); setErro("") }}>Voltar sem cancelar</button>
  </form>
}
