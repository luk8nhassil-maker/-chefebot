"use client"

import Link from "next/link"
import { useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"

const card: React.CSSProperties = {
  background: "var(--surface)",
  border: "1px solid var(--surface-secondary)",
  borderRadius: 16,
  padding: 24,
}

export default function SalaoLoginPage() {
  const router = useRouter()
  const [erro, setErro] = useState<string | null>(null)
  const [precisaEntrar, setPrecisaEntrar] = useState(false)
  const [convite, setConvite] = useState("")
  const [abrindo, setAbrindo] = useState(false)
  const emCurso = useRef(false)

  async function abrirConvite() {
    if (!convite || emCurso.current) return
    emCurso.current = true
    setAbrindo(true)
    setErro(null)
    try {
      const r = await fetch("/api/salao/convite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ convite }),
      })
      if (r.status === 401) {
        setConvite("")
        window.history.replaceState(window.history.state, "", window.location.pathname)
        setErro("Este link já foi usado ou venceu. Peça um novo link pelo WhatsApp.")
        return
      }
      if (!r.ok) { setErro("Não foi possível abrir o Salão. Tente de novo."); return }
      window.history.replaceState(window.history.state, "", window.location.pathname)
      router.replace("/salao")
      router.refresh()
    } catch {
      setErro("Erro de conexão. Tente de novo.")
    } finally {
      emCurso.current = false
      setAbrindo(false)
    }
  }

  useEffect(() => {
    const ticket = new URLSearchParams(window.location.hash.slice(1)).get("convite")
    if (ticket) { setConvite(ticket); return }
    let cancelado = false
    async function entrar() {
      try {
        const r = await fetch("/api/salao/login", { method: "POST" })
        if (cancelado) return
        if (r.status === 401) { setPrecisaEntrar(true); return }
        if (!r.ok) { setErro("Não foi possível entrar agora."); return }
        router.replace("/salao")
        router.refresh()
      } catch {
        if (!cancelado) setErro("Erro de conexão. Tente novamente.")
      }
    }
    entrar()
    return () => { cancelado = true }
  }, [router])

  return (
    <div style={{ minHeight: "100svh", background: "var(--background)", display: "flex", alignItems: "center", justifyContent: "center", padding: 20, fontFamily: "'Archivo', sans-serif" }}>
      <div style={{ ...card, width: "100%", maxWidth: 340, display: "grid", gap: 12, textAlign: "center" }}>
        <span style={{ fontSize: 32 }}>🍽️</span>
        <p style={{ fontSize: 18, fontWeight: 900, color: "var(--foreground)", margin: 0 }}>Salão</p>
        {convite ? (
          <>
            <p>Abra o Salão neste celular. Não é preciso entrar com uma conta.</p>
            {erro && <p role="alert">{erro}</p>}
            <button type="button" disabled={abrindo} onClick={() => void abrirConvite()} style={{ minHeight: 46, border: 0, borderRadius: 12, background: "var(--primary)", color: "var(--primary-foreground)", fontWeight: 900 }}>
              {abrindo ? "Abrindo…" : "Abrir Salão"}
            </button>
          </>
        ) : precisaEntrar ? (
          <>
            <p>Abra o link recebido no WhatsApp cadastrado ou entre com a conta da equipe.</p>
            <Link href="/login?callbackUrl=%2Fsalao">Entrar como equipe</Link>
          </>
        ) : erro ? (
          <>
            <p role="alert" style={{ fontSize: 12.5, fontWeight: 700, color: "var(--danger)", margin: 0 }}>{erro}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              style={{ height: 46, border: "none", borderRadius: 12, background: "var(--primary)", color: "var(--primary-foreground)", fontSize: 14, fontWeight: 900, cursor: "pointer" }}
            >
              Tentar de novo
            </button>
          </>
        ) : (
          <p style={{ fontSize: 12.5, color: "var(--foreground-secondary)", margin: 0 }}>Entrando…</p>
        )}
      </div>
    </div>
  )
}
