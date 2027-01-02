'use client'

import { useEffect, useMemo, useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { Bloco, border, botao, dataHora, Detalhes, Faixa, Painel, SemDados, TelaSimples, texto } from '@/components/TelaSimples'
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
  const [erroAbrir, setErroAbrir] = useState<string | null>(null)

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
      .catch(() => setErroAbrir('Confira a internet e se você entrou como desenvolvedor.'))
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
  const naoPodeBloquear = salvando || carregando || valorDivergente
  const campo: React.CSSProperties = { boxSizing: 'border-box', width: '100%', marginTop: 8, padding: '12px 14px', borderRadius: 12, border, background: 'var(--background)', color: 'var(--foreground)', fontFamily: 'inherit', fontSize: 16, fontWeight: 700 }
  const rotulo: React.CSSProperties = { display: 'block', fontSize: 15, fontWeight: 700 }
  const grande: React.CSSProperties = { ...botao, width: '100%', minHeight: 52, border: 'none', fontSize: 16 }

  const formulario = <>
    <label htmlFor="pix-bloqueio" style={rotulo}>1. Cole o código Pix da cobrança</label>
    <p style={{ ...texto, fontSize: 13 }}>Crie a cobrança no app do Nubank e copie o link ou o código.</p>
    <textarea id="pix-bloqueio" value={pix} onChange={(e) => aoMudarPix(e.target.value)} rows={3} placeholder="Cole aqui" style={{ ...campo, fontSize: 14, resize: 'vertical' }} />

    <label htmlFor="valor-bloqueio" style={{ ...rotulo, marginTop: 16 }}>2. Confira o valor, em reais</label>
    <input id="valor-bloqueio" value={valor} onChange={(e) => setValor(e.target.value)} inputMode="decimal" placeholder="249,99" style={{ ...campo, fontSize: 18 }} />
    {valorCodigoCentavos !== null && !valorDivergente && (
      <p style={{ margin: '8px 0 0', fontSize: 14, fontWeight: 700, color: 'var(--success-text)' }}>É o mesmo valor do código Pix: {moeda(valorCodigoCentavos)}.</p>
    )}
    {valorDivergente && valorCodigoCentavos !== null && (
      <p role="alert" style={{ margin: '8px 0 0', fontSize: 14, fontWeight: 700, color: 'var(--danger-text)' }}>
        O código Pix é de {moeda(valorCodigoCentavos)}. Coloque o mesmo valor para poder bloquear.
      </p>
    )}
    {(valorCodigoCentavos !== null || pix.trim().startsWith('https://')) && (
      <div style={{ marginTop: 16, textAlign: 'center' }}>
        <div style={{ width: 'fit-content', maxWidth: '100%', margin: '0 auto', padding: 12, borderRadius: 20, background: '#ffffff', border }}>
          <QRCodeSVG value={pix.trim()} size={192} level="M" marginSize={2} bgColor="#ffffff" fgColor="#000000" className="h-auto w-full max-w-[220px]" aria-label="Prévia do QR Code que a tela do atendente vai mostrar" />
        </div>
        <p style={{ ...texto, fontSize: 13, marginTop: 8 }}>É este QR Code que aparece para a loja pagar.</p>
      </div>
    )}

    <p style={{ ...rotulo, margin: '18px 0 8px' }}>3. Trave a tela do atendente</p>
    <button type="button" disabled={naoPodeBloquear} onClick={() => void bloquear()}
      style={{ ...grande, background: naoPodeBloquear ? 'var(--disabled-background)' : 'var(--danger-text)', color: naoPodeBloquear ? 'var(--disabled-foreground)' : 'var(--surface)', cursor: naoPodeBloquear ? 'not-allowed' : 'pointer' }}>
      {salvando ? 'Salvando…' : bloqueado ? 'Bloquear de novo com estes dados' : 'Bloquear agora'}
    </button>
  </>

  return <TelaSimples nome="Bloqueio do plano" pergunta="A loja está liberada ou travada para pagar o plano?">
    {preview && <p style={{ margin: '0 0 12px', padding: '10px 14px', borderRadius: 12, background: 'var(--attention-surface)', color: 'var(--attention-text)', fontSize: 14, fontWeight: 700 }}>
      Você está na versão de teste: nada aqui mexe na loja de verdade.
    </p>}

    {!estado && <SemDados erro={carregando ? null : erroAbrir} />}
    {estado && <Faixa rotulo="Situação do bloqueio" nivel={bloqueado ? 'atencao' : 'ok'}
      titulo={bloqueado ? `Loja travada${estado.valorCentavos ? `, cobrando ${moeda(estado.valorCentavos)}` : ''}` : 'Loja liberada'}
      acao={bloqueado ? 'Quando o dinheiro cair na sua conta, toque em Desbloquear.' : 'O atendente usa o sistema normalmente.'}>
      {(bloqueado || estado.updatedAt) && <div style={{ padding: 16, background: 'var(--surface)' }}>
        {bloqueado && <button type="button" disabled={salvando || carregando} onClick={() => void desbloquear()}
          style={{ ...grande, marginBottom: estado.updatedAt ? 12 : 0, background: 'var(--primary)', color: 'var(--primary-foreground)', opacity: salvando ? 0.6 : 1, cursor: salvando ? 'wait' : 'pointer' }}>
          {salvando ? 'Salvando…' : 'Desbloquear'}
        </button>}
        {estado.updatedAt && <p style={{ ...texto, fontSize: 13 }}>
          Última mudança em {dataHora(new Date(estado.updatedAt).getTime())}{estado.updatedBy ? `, por ${estado.updatedBy}` : ''}.
        </p>}
      </div>}
    </Faixa>}
    {mensagem && <p role="status" style={{ margin: '0 0 14px', padding: '12px 14px', borderRadius: 12, border, background: 'var(--surface)', fontSize: 15, fontWeight: 700, lineHeight: 1.4 }}>{mensagem}</p>}

    {bloqueado
      ? <Detalhes nome="Mudar o valor ou o código Pix"><div style={{ borderTop: border, padding: '14px 0' }}>{formulario}</div></Detalhes>
      : <Painel nome="Travar para cobrar">{formulario}</Painel>}
    <div style={{ height: 14 }} />
    <Detalhes nome="O que acontece quando eu travo?">
      <Bloco nome="Na loja"><p style={texto}>A tela do atendente para na hora e mostra o valor e o QR Code do Pix.</p></Bloco>
      <Bloco nome="Para liberar"><p style={texto}>O sistema não vê o pagamento sozinho. Você confere no Nubank e toca em Desbloquear. A tela volta ao normal.</p></Bloco>
    </Detalhes>
  </TelaSimples>
}
