'use client'

import { useEffect, useMemo, useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { extrairValorPixCopiaEColaCentavos } from '@/lib/pixCopiaECola'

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
        const doCodigoSalvo = data.bloqueioManual.pixLinkOuCodigo
          ? extrairValorPixCopiaEColaCentavos(data.bloqueioManual.pixLinkOuCodigo)
          : null
        if (doCodigoSalvo !== null) setValor(formatarInputReais(doCodigoSalvo))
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
              : data?.error === 'pix_crc_invalido'
                ? 'Esse código Pix está incompleto ou foi alterado. Copie o código de novo no Nubank e cole aqui.'
                : data?.error === 'valor_divergente_codigo_pix'
                  ? `O valor digitado é diferente do valor do código Pix${data?.valorCodigoCentavos ? ` (${moeda(data.valorCodigoCentavos)})` : ''}. Corrija para o mesmo valor.`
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

  // O código Pix copia-e-cola já traz o valor dentro dele (tag EMV 54).
  // Ao colar, o campo valor é preenchido sozinho com esse valor.
  const valorCodigoCentavos = useMemo(
    () => (pix.trim() ? extrairValorPixCopiaEColaCentavos(pix.trim()) : null),
    [pix],
  )
  const valorDigitadoCentavos = parseValorReais(valor)
  const valorDivergente =
    valorCodigoCentavos !== null &&
    valorDigitadoCentavos !== null &&
    valorDigitadoCentavos !== valorCodigoCentavos

  function aoMudarPix(texto: string) {
    setPix(texto)
    const doCodigo = extrairValorPixCopiaEColaCentavos(texto.trim())
    if (doCodigo !== null) setValor(formatarInputReais(doCodigo))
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
    if (valorDivergente && valorCodigoCentavos !== null) {
      setMensagem(
        `O valor digitado é diferente do valor do código Pix (${moeda(valorCodigoCentavos)}). Corrija para o mesmo valor antes de bloquear.`,
      )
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
    <main className="mx-auto w-full max-w-xl p-4 text-zinc-50 sm:p-6">
      <h1 className="text-2xl font-black">Bloqueio do plano</h1>
      <p className="mt-1 text-sm font-medium text-zinc-300">
        Sua chave mestre. Você bloqueia, a tela do atendente mostra o Pix. Pagou, você desbloqueia.
      </p>
      {preview && (
        <p className="mt-3 rounded-xl border border-amber-500/50 bg-amber-950 px-3 py-2 text-sm font-bold text-amber-200">
          Ambiente de teste (preview): nada aqui mexe no sistema real.
        </p>
      )}

      <section className="mt-5 rounded-2xl border border-zinc-700 bg-zinc-900 p-4 shadow-lg">
        <p className={`text-base font-black ${bloqueado ? 'text-red-400' : 'text-emerald-400'}`}>
          {carregando
            ? 'Carregando...'
            : bloqueado
              ? `🔒 Bloqueado${estado?.valorCentavos ? ` — ${moeda(estado.valorCentavos)}` : ''}`
              : '🔓 Liberado'}
        </p>
        {estado?.updatedAt && (
          <p className="mt-1 text-xs font-medium text-zinc-400">
            Última mudança: {new Date(estado.updatedAt).toLocaleString('pt-BR')}
            {estado.updatedBy ? ` por ${estado.updatedBy}` : ''}
          </p>
        )}
      </section>

      <section className="mt-4 rounded-2xl border border-zinc-700 bg-zinc-900 p-4 shadow-lg">
        <label className="block text-sm font-black text-zinc-50" htmlFor="valor-bloqueio">
          Valor que eles devem (em reais)
        </label>
        <input
          id="valor-bloqueio"
          value={valor}
          onChange={(e) => setValor(e.target.value)}
          inputMode="decimal"
          placeholder="249,99"
          className="mt-2 w-full rounded-xl border border-zinc-600 bg-zinc-950 px-4 py-3 text-lg font-black text-white placeholder:font-semibold placeholder:text-zinc-500 focus:border-amber-400 focus:outline-none"
        />

        <label className="mt-4 block text-sm font-black text-zinc-50" htmlFor="pix-bloqueio">
          Link ou código Pix do Nubank
        </label>
        <textarea
          id="pix-bloqueio"
          value={pix}
          onChange={(e) => aoMudarPix(e.target.value)}
          rows={3}
          placeholder="Cole aqui o link ou o código Pix da cobrança"
          className="mt-2 w-full rounded-xl border border-zinc-600 bg-zinc-950 px-4 py-3 text-sm font-semibold text-white placeholder:font-semibold placeholder:text-zinc-500 focus:border-amber-400 focus:outline-none"
        />
        <p className="mt-1 text-xs font-medium text-zinc-400">
          Gere a cobrança Pix no app Nubank e cole aqui. O valor do código é reconhecido sozinho. Pix não tem taxa.
        </p>
        {valorCodigoCentavos !== null && !valorDivergente && (
          <p className="mt-3 rounded-xl border border-emerald-500/50 bg-emerald-950 px-3 py-2 text-sm font-black text-emerald-200">
            Valor no código: {moeda(valorCodigoCentavos)} — já preenchido acima.
          </p>
        )}
        {valorDivergente && valorCodigoCentavos !== null && (
          <p className="mt-3 rounded-xl border border-red-500/60 bg-red-950 px-3 py-2 text-sm font-black text-red-200">
            Atenção: o valor digitado é diferente do valor do código Pix ({moeda(valorCodigoCentavos)}).
            Corrija para o mesmo valor para poder bloquear.
          </p>
        )}
        {(valorCodigoCentavos !== null || pix.trim().startsWith('https://')) && (
          <div className="mt-4 text-center">
            <div className="mx-auto w-fit max-w-full rounded-3xl bg-white p-3 shadow-lg">
              <QRCodeSVG
                value={pix.trim()}
                size={192}
                level="M"
                marginSize={2}
                bgColor="#ffffff"
                fgColor="#000000"
                className="h-auto w-full max-w-[220px]"
                aria-label="Prévia do QR Code que a tela do atendente vai mostrar"
              />
            </div>
            <p className="mt-2 text-xs font-bold text-zinc-300">
              Prévia do QR Code: é esse que aparece na tela do atendente para escanear e pagar.
            </p>
          </div>
        )}

        <button
          type="button"
          disabled={salvando || carregando || valorDivergente}
          onClick={() => void bloquear()}
          className="mt-5 w-full rounded-2xl bg-red-600 px-4 py-4 text-base font-black text-white shadow-lg shadow-red-950/50 hover:bg-red-500 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {salvando ? 'Salvando...' : bloqueado ? 'Bloquear de novo com estes dados' : 'Bloquear agora'}
        </button>
        <button
          type="button"
          disabled={salvando || carregando || !bloqueado}
          onClick={() => void desbloquear()}
          className="mt-3 w-full rounded-2xl bg-emerald-600 px-4 py-4 text-base font-black text-white shadow-lg shadow-emerald-950/50 hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-40"
        >
          Desbloquear
        </button>

        {mensagem && (
          <p className="mt-4 rounded-xl border border-zinc-600 bg-zinc-950 px-3 py-2 text-sm font-bold text-zinc-50">{mensagem}</p>
        )}
      </section>
    </main>
  )
}
