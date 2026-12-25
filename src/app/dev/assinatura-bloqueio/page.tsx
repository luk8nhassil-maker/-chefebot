'use client'

import { useEffect, useState } from 'react'

type BloqueioManual = {
  blocked: boolean
  valorCentavos: number | null
  pixLinkOuCodigo: string | null
  updatedAt: string | null
  updatedBy: string | null
}

function moeda(centavos: number) {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(centavos / 100)
}

/** Aceita "249,99", "249.99", "R$ 249,99" e "250". Retorna centavos ou null. */
function parseValorReais(texto: string): number | null {
  const limpo = texto.replace(/[R$\s]/g, '')
  if (!limpo) return null
  const normalizado = limpo.includes(',')
    ? limpo.replace(/\./g, '').replace(',', '.')
    : limpo
  const valor = Number(normalizado)
  if (!Number.isFinite(valor) || valor <= 0) return null
  return Math.round(valor * 100)
}

function formatarInputReais(centavos: number | null): string {
  if (!centavos) return ''
  return (centavos / 100).toFixed(2).replace('.', ',')
}

export default function AssinaturaBloqueioPage() {
  const [estado, setEstado] = useState<BloqueioManual | null>(null)
  const [preview, setPreview] = useState(false)
  const [valor, setValor] = useState('')
  const [pix, setPix] = useState('')
  const [carregando, setCarregando] = useState(true)
  const [salvando, setSalvando] = useState(false)
  const [mensagem, setMensagem] = useState('')

  useEffect(() => {
    fetch('/api/dev/assinatura-bloqueio', { cache: 'no-store', credentials: 'same-origin' })
      .then(async (res) => {
        const data = await res.json().catch(() => null)
        if (!res.ok || !data?.ok) throw new Error('load_failed')
        setEstado(data.bloqueioManual)
        setPreview(Boolean(data.preview))
        setValor((atual) => atual || formatarInputReais(data.bloqueioManual.valorCentavos))
        setPix((atual) => atual || data.bloqueioManual.pixLinkOuCodigo || '')
      })
      .catch(() => setMensagem('Não consegui carregar. Você está logado como Dev?'))
      .finally(() => setCarregando(false))
  }, [])

  async function enviar(body: Record<string, unknown>) {
    setSalvando(true)
    setMensagem('')
    try {
      const res = await fetch('/api/dev/assinatura-bloqueio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(body),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok || !data?.ok) {
        setMensagem(
          data?.error === 'valor_invalido'
            ? 'Valor inválido. Digite o valor em reais, por exemplo 249,99.'
            : data?.error === 'pix_invalido'
              ? 'Link ou código Pix inválido. Cole o link https ou o código copia-e-cola do Nubank.'
              : 'Não consegui salvar agora. Tente de novo.',
        )
        return false
      }
      setEstado(data.bloqueioManual)
      setPreview(Boolean(data.preview))
      return true
    } catch {
      setMensagem('Não consegui salvar agora. Tente de novo.')
      return false
    } finally {
      setSalvando(false)
    }
  }

  async function bloquear() {
    const valorCentavos = parseValorReais(valor)
    if (!valorCentavos) {
      setMensagem('Digite o valor em reais, por exemplo 249,99.')
      return
    }
    if (!pix.trim()) {
      setMensagem('Cole o link ou o código Pix da cobrança do Nubank.')
      return
    }
    const ok = window.confirm(
      `Bloquear agora?\n\nA tela do atendente trava na hora e mostra ${moeda(valorCentavos)} para pagar no Pix.`,
    )
    if (!ok) return
    if (await enviar({ action: 'bloquear', valorCentavos, pixLinkOuCodigo: pix.trim() })) {
      setMensagem('Bloqueado. A tela do atendente já está travada com o Pix.')
    }
  }

  async function desbloquear() {
    if (await enviar({ action: 'desbloquear' })) {
      setMensagem('Desbloqueado. A tela de pagamento some e o sistema volta ao normal.')
    }
  }

  const bloqueado = estado?.blocked === true

  return (
    <main className="mx-auto w-full max-w-xl p-4 sm:p-6">
      <h1 className="text-2xl font-black">Bloqueio do plano</h1>
      <p className="mt-1 text-sm text-zinc-500">
        Sua chave mestre. Você bloqueia, a tela do atendente mostra o Pix. Pagou, você desbloqueia.
      </p>
      {preview && (
        <p className="mt-3 rounded-xl bg-amber-100 px-3 py-2 text-sm font-semibold text-amber-900">
          Ambiente de teste (preview): nada aqui mexe no sistema real.
        </p>
      )}

      <section className="mt-5 rounded-2xl border border-zinc-200 bg-white p-4">
        <p className="text-sm font-bold">
          {carregando
            ? 'Carregando...'
            : bloqueado
              ? `🔒 Bloqueado${estado?.valorCentavos ? ` — ${moeda(estado.valorCentavos)}` : ''}`
              : '🔓 Liberado'}
        </p>
        {estado?.updatedAt && (
          <p className="mt-1 text-xs text-zinc-500">
            Última mudança: {new Date(estado.updatedAt).toLocaleString('pt-BR')}
            {estado.updatedBy ? ` por ${estado.updatedBy}` : ''}
          </p>
        )}
      </section>

      <section className="mt-4 rounded-2xl border border-zinc-200 bg-white p-4">
        <label className="block text-sm font-bold" htmlFor="valor-bloqueio">
          Valor que eles devem (em reais)
        </label>
        <input
          id="valor-bloqueio"
          value={valor}
          onChange={(e) => setValor(e.target.value)}
          inputMode="decimal"
          placeholder="249,99"
          className="mt-2 w-full rounded-xl border border-zinc-300 px-4 py-3 text-lg font-bold"
        />

        <label className="mt-4 block text-sm font-bold" htmlFor="pix-bloqueio">
          Link ou código Pix do Nubank
        </label>
        <textarea
          id="pix-bloqueio"
          value={pix}
          onChange={(e) => setPix(e.target.value)}
          rows={3}
          placeholder="Cole aqui o link ou o código Pix da cobrança"
          className="mt-2 w-full rounded-xl border border-zinc-300 px-4 py-3 text-sm"
        />
        <p className="mt-1 text-xs text-zinc-500">
          Gere a cobrança Pix no app Nubank com o mesmo valor e cole aqui. Pix não tem taxa.
        </p>

        <button
          type="button"
          disabled={salvando || carregando}
          onClick={() => void bloquear()}
          className="mt-5 w-full rounded-2xl bg-red-600 px-4 py-4 text-base font-black text-white disabled:opacity-50"
        >
          {salvando ? 'Salvando...' : bloqueado ? 'Bloquear de novo com estes dados' : 'Bloquear agora'}
        </button>
        <button
          type="button"
          disabled={salvando || carregando || !bloqueado}
          onClick={() => void desbloquear()}
          className="mt-3 w-full rounded-2xl bg-emerald-600 px-4 py-4 text-base font-black text-white disabled:opacity-40"
        >
          Desbloquear
        </button>

        {mensagem && (
          <p className="mt-4 rounded-xl bg-zinc-100 px-3 py-2 text-sm font-semibold">{mensagem}</p>
        )}
      </section>
    </main>
  )
}
