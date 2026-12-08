"use client"

import { useMemo, useState, useSyncExternalStore } from "react"
import "./limpezaOperacionalPainel.css"
import { animarIlustracao } from "./limpezaOperacionalMovimento.mjs"
import {
  listarPendencias,
  acaoPrincipal,
  acaoSecundaria,
  acaoTerciaria,
  LIMIAR_NOVO_SEM_ACEITE_MIN,
  LIMIAR_REAVISO_PREPARO_MIN,
  LIMIAR_REAVISO_ENTREGA_MIN,
  type PedidoLimpeza,
  type Pendencia,
  type OpcaoResolucao,
} from "@/lib/limpezaOperacionalPedidos"
import {
  MOTIVOS_PROBLEMA_ENTREGA,
  ROTULOS_PROBLEMA_ENTREGA,
  mensagemProblemaEntrega,
  MOTIVO_RETIRADA_ATRASADA,
  type MotivoProblemaEntrega,
} from "@/lib/problemaEntrega"

// Decisão operacional: o gate é obrigatório no painel ativo. A variável antiga
// de rollout não pode mais desligar a cobrança em produção.
export function limpezaOperacionalAtiva(): boolean {
  return true
}

export type ResolverPendencia = (pendencia: Pendencia, opcao: OpcaoResolucao) => Promise<void | false>

type Props = {
  pedidos: readonly PedidoLimpeza[]
  onResolver: ResolverPendencia
  ativo?: boolean
}

const CADENCIA_RECLASSIFICACAO_MS = 1_000
let relogioAgora = 0
const ouvintesRelogio = new Set<() => void>()
let intervaloRelogio: number | null = null

function avancarRelogio() {
  if (typeof document !== "undefined" && document.visibilityState !== "visible") return
  relogioAgora = Date.now()
  ouvintesRelogio.forEach((notificar) => notificar())
}

function assinarRelogio(onChange: () => void): () => void {
  ouvintesRelogio.add(onChange)
  if (intervaloRelogio === null) {
    relogioAgora = Date.now()
    intervaloRelogio = window.setInterval(avancarRelogio, CADENCIA_RECLASSIFICACAO_MS)
    document.addEventListener("visibilitychange", avancarRelogio)
  }
  return () => {
    ouvintesRelogio.delete(onChange)
    if (ouvintesRelogio.size === 0 && intervaloRelogio !== null) {
      window.clearInterval(intervaloRelogio)
      document.removeEventListener("visibilitychange", avancarRelogio)
      intervaloRelogio = null
    }
  }
}

const lerRelogio = () => relogioAgora
const lerRelogioNoServidor = () => 0

type BotaoOcupado = "principal" | "secundaria" | "terciaria" | "entrega"

function instrucaoCurta(p: Pendencia): string {
  if (p.motivo === "pagamento_pix_pendente") return "Confira no Mercado Pago."
  if (p.status === "novo") return "Decida: fazer, aguardar ou cancelar."
  if (p.status === "em_preparo") return "Atualize se avançou ou continua fazendo."
  if (p.modalidade === "retirada") return "Confirme se retirou ou ainda está aguardando."
  if (p.modalidade === "dine_in") return "Confirme se foi servido ou ainda está aguardando."
  return "Confirme se entregou ou ainda está a caminho."
}

function resultadoPrincipal(p: Pendencia): string {
  if (p.motivo === "pagamento_pix_pendente") return "Se confirmado, o Pix sai da fila. Se não, continua pendente."
  if (p.status === "novo") return "Move o pedido para Fazendo."
  if (p.status === "em_preparo") {
    if (p.modalidade === "retirada") return "Move o pedido para Pronto para retirada."
    if (p.modalidade === "dine_in") return "Move o pedido para Pronto para servir."
    return "Move o pedido para Na rua."
  }
  return "Finaliza este pedido."
}

function resultadoSecundario(p: Pendencia): string {
  const minutos = p.status === "novo"
    ? LIMIAR_NOVO_SEM_ACEITE_MIN
    : p.status === "em_preparo"
      ? LIMIAR_REAVISO_PREPARO_MIN
      : LIMIAR_REAVISO_ENTREGA_MIN
  return `O alerta volta em ${minutos} min.`
}

export default function LimpezaOperacionalGate({ pedidos, onResolver, ativo = true }: Props) {
  const agora = useSyncExternalStore(assinarRelogio, lerRelogio, lerRelogioNoServidor)
  const [ocupado, setOcupado] = useState<BotaoOcupado | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [suprimidoId, setSuprimidoId] = useState<string | null>(null)
  const [problemaParaId, setProblemaParaId] = useState<string | null>(null)
  const [motivoProblema, setMotivoProblema] = useState<MotivoProblemaEntrega | null>(null)

  const pendencias = useMemo(() => listarPendencias(pedidos, agora), [pedidos, agora])

  const pendenciasVisiveis = pendencias.filter((p) => p.pedidoId !== suprimidoId)
  const atual = pendenciasVisiveis[0]
  if (!ativo || !atual) return null

  const principal = acaoPrincipal(atual)
  const secundaria = acaoSecundaria(atual)
  const terciaria = acaoTerciaria(atual)
  const problemaAberto = problemaParaId === atual.pedidoId
  const ehDelivery = atual.modalidade === "delivery"
  const ehRetirada = atual.modalidade === "retirada"
  const ehLocal = atual.modalidade === "dine_in"
  const telefone = String(atual.telefone || "").replace(/\D/g, "")
  const telefoneValido = !atual.semTelefone && telefone.length >= 10
  const telefoneWhatsApp = telefone.startsWith("55") ? telefone : `55${telefone}`
  const contatoJaEnviado = atual.entregaProblema?.contatoStatus === "enviado"
  const motivoContato = ehRetirada ? MOTIVO_RETIRADA_ATRASADA : motivoProblema
  const mensagemPrevista = motivoContato ? mensagemProblemaEntrega(motivoContato, atual.cliente || "Cliente") : ""

  function suprimirAteAtualizar() {
    const id = atual.pedidoId
    setSuprimidoId(id)
    window.setTimeout(() => setSuprimidoId((corrente) => corrente === id ? null : corrente), 25_000)
  }

  async function resolver(opcao: OpcaoResolucao, qual: BotaoOcupado) {
    if (ocupado) return
    setOcupado(qual)
    setErro(null)
    try {
      if (await onResolver(atual, opcao) !== false) suprimirAteAtualizar()
    } catch {
      setErro(opcao.acao === "verificou_pagamento" ? "Não consegui verificar o Pix agora. Tente novamente." : "Não consegui registrar. Tente novamente.")
    } finally {
      setOcupado(null)
    }
  }

  async function executarEntrega(body: Record<string, unknown>) {
    if (ocupado) return false
    setOcupado("entrega")
    setErro(null)
    try {
      const resposta = await fetch("/api/orders/problema-entrega", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: atual.pedidoId, ...body }),
      })
      const dados = await resposta.json().catch(() => ({})) as { error?: string }
      if (!resposta.ok) {
        setErro(dados.error || "Não consegui salvar. Tente novamente.")
        return false
      }
      setProblemaParaId(null)
      setMotivoProblema(null)
      suprimirAteAtualizar()
      return true
    } catch {
      setErro("Sem conexão. Tente novamente.")
      return false
    } finally {
      setOcupado(null)
    }
  }

  async function adiarRota(contexto: "ainda_na_rua" | "cliente_respondeu" | "ainda_aguardando_retirada" | "ainda_aguardando_servir") {
    await executarEntrega({ acao: "adiar", contexto })
  }

  async function enviarProblema() {
    if (!motivoProblema) return
    await executarEntrega({ acao: "contatar", motivo: motivoProblema })
  }

  async function enviarLembreteRetirada() {
    await executarEntrega({ acao: "contatar", motivo: MOTIVO_RETIRADA_ATRASADA })
  }

  async function registrarSemContato() {
    const motivo = ehRetirada ? MOTIVO_RETIRADA_ATRASADA : motivoProblema
    if (!motivo) return
    await executarEntrega({ acao: "registrar_sem_contato", motivo })
  }

  async function cancelarPix() {
    await resolver({ label: "Cancelar por Pix não pago", acao: "cancelou", status: "cancelado", tom: "perigo" }, "terciaria")
  }

  const total = pendenciasVisiveis.length
  const arte = problemaAberto ? (ehRetirada ? "avisar" : "problema")
    : atual.motivo === "pagamento_pix_pendente" ? "pix"
    : atual.status === "novo" ? "novo"
    : atual.status === "em_preparo" ? (ehRetirada ? "cozRetira" : ehLocal ? "cozSalao" : "cozinha")
    : (ehRetirada ? "retirada" : ehLocal ? "salao" : "rota")
  const numero = atual.numero != null ? `#${atual.numero}` : atual.pedidoId

  return (
    <div className="op-pendencia" role="dialog" aria-modal="true" aria-labelledby="limpeza-titulo" aria-describedby="limpeza-pedido limpeza-descricao">
      <div className="op-pendencia__painel">
        <header className="op-pendencia__cabecalho">
          <div className="op-pendencia__fila">
            <p className="op-pendencia__rotulo">Pendência operacional</p>
            {total > 1 && <p className="op-pendencia__contador">{`Mais ${total - 1} ${total === 2 ? "alerta" : "alertas"}`}</p>}
          </div>
          <div className="op-pendencia__arte" key={`${atual.pedidoId}:${arte}`} aria-hidden="true">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/atendimento-alertas-arte/${arte}.webp`} alt="" decoding="async" data-ilustracao={arte} onLoad={evento => animarIlustracao(evento.currentTarget)} />
            <span className="op-pendencia__interrogacao">?</span>
          </div>
          <h2 id="limpeza-titulo">
            {problemaAberto ? (ehRetirada ? "Avisar cliente" : "Resolver entrega") : atual.titulo}
          </h2>
        </header>
        <div id="limpeza-pedido" className="op-pendencia__pedido">
          <p className="op-pendencia__identificacao"><strong>Pedido {numero}</strong>{atual.cliente && <>{" "}<span>{atual.cliente}</span></>}</p>
          <span className="op-pendencia__tempo">Há {atual.idadeMinutos} min</span>
        </div>
        <p id="limpeza-descricao" className="op-pendencia__descricao">
          {problemaAberto ? (ehRetirada ? "Avise o cliente e acompanhe." : "Escolha o problema e registre.") : instrucaoCurta(atual)}
        </p>

        {erro && <p role="status" aria-live="polite" className="op-pendencia__erro">{erro}</p>}

        {problemaAberto && atual.motivo === "entrega_longa" ? (
          <div className="op-pendencia__acoes">
            <button type="button" disabled={!!ocupado} onClick={() => { setProblemaParaId(null); setMotivoProblema(null); setErro(null) }} className="op-pendencia__botao op-pendencia__botao--voltar">← Voltar</button>
            {ehRetirada ? (
              <>
                <strong>Cliente ainda não retirou</strong>
                <p className="op-pendencia__descricao">Depois: revisar em {LIMIAR_REAVISO_ENTREGA_MIN} min.</p>
                {mensagemPrevista && <div className="op-pendencia__mensagem">{mensagemPrevista}</div>}
                {!contatoJaEnviado && telefoneValido && <button disabled={!!ocupado} onClick={enviarLembreteRetirada} type="button" className="op-pendencia__botao op-pendencia__botao--principal">AVISAR CLIENTE</button>}
                {(contatoJaEnviado || !telefoneValido || !!erro) && <button disabled={!!ocupado} onClick={registrarSemContato} type="button" className="op-pendencia__botao op-pendencia__botao--secundario">{contatoJaEnviado ? "AINDA SEM RESPOSTA · REVER EM 5 MIN" : "REGISTRAR · REVER EM 5 MIN"}</button>}
              </>
            ) : (
              <>
                <strong>O que aconteceu?</strong>
                <div className="op-pendencia__motivos">
                  {MOTIVOS_PROBLEMA_ENTREGA.map((motivo) => <button key={motivo} disabled={!!ocupado} onClick={() => { setMotivoProblema(motivo); setErro(null) }} className="op-pendencia__botao op-pendencia__botao--motivo" aria-pressed={motivoProblema === motivo}>{ROTULOS_PROBLEMA_ENTREGA[motivo]}</button>)}
                </div>
                {motivoProblema && <div className="op-pendencia__mensagem">{mensagemPrevista}</div>}
                {motivoProblema && telefoneValido && !contatoJaEnviado && <button disabled={!!ocupado} onClick={enviarProblema} type="button" className="op-pendencia__botao op-pendencia__botao--principal">ENVIAR AO CLIENTE</button>}
                {motivoProblema && (!telefoneValido || !!erro || contatoJaEnviado) && <button disabled={!!ocupado} onClick={registrarSemContato} type="button" className="op-pendencia__botao op-pendencia__botao--secundario">REGISTRAR · REVER EM 5 MIN</button>}
              </>
            )}
            {telefoneValido && (contatoJaEnviado || !!erro) && <div className="op-pendencia__contato"><a href={`https://wa.me/${telefoneWhatsApp}`} target="_blank" rel="noreferrer">WhatsApp</a><a href={`tel:+${telefoneWhatsApp}`}>Ligar</a></div>}
          </div>
        ) : atual.motivo === "pagamento_pix_pendente" ? (
          <div className="op-pendencia__acoes">
            <div className="op-pendencia__bloco op-pendencia__bloco--principal">
              <button autoFocus aria-describedby="limpeza-efeito-principal" disabled={!!ocupado} onClick={() => resolver(principal, "principal")} type="button" className="op-pendencia__botao op-pendencia__botao--principal">{ocupado === "principal" ? "CONFERINDO…" : "VERIFICAR PIX AGORA"}</button>
              <small id="limpeza-efeito-principal" className="op-pendencia__efeito">{resultadoPrincipal(atual)}</small>
            </div>
            <div className="op-pendencia__cancelar">
              <button disabled={!!ocupado} onClick={cancelarPix} type="button" className="op-pendencia__botao op-pendencia__botao--perigo">Cancelar por Pix não pago</button>
            </div>
          </div>
        ) : (
          <div className="op-pendencia__acoes">
            <div className="op-pendencia__bloco op-pendencia__bloco--principal">
              <button autoFocus aria-describedby="limpeza-efeito-principal" disabled={!!ocupado} onClick={() => resolver(principal, "principal")} type="button" className="op-pendencia__botao op-pendencia__botao--principal">{ocupado === "principal" ? "REGISTRANDO…" : principal.label}</button>
              <small id="limpeza-efeito-principal" className="op-pendencia__efeito">{resultadoPrincipal(atual)}</small>
            </div>

            {secundaria && atual.motivo === "entrega_longa" ? (
              <div className="op-pendencia__bloco">
                <button aria-describedby="limpeza-efeito-adiar" disabled={!!ocupado} onClick={() => adiarRota(ehRetirada ? "ainda_aguardando_retirada" : ehLocal ? "ainda_aguardando_servir" : "ainda_na_rua")} type="button" className="op-pendencia__botao op-pendencia__botao--secundario">{ocupado === "entrega" ? "REGISTRANDO…" : secundaria.label}</button>
                <small id="limpeza-efeito-adiar" className="op-pendencia__efeito">{resultadoSecundario(atual)}</small>
              </div>
            ) : secundaria ? (
              <div className="op-pendencia__bloco">
                <button aria-describedby="limpeza-efeito-adiar" disabled={!!ocupado} onClick={() => resolver(secundaria, "secundaria")} type="button" className="op-pendencia__botao op-pendencia__botao--secundario">{ocupado === "secundaria" ? "REGISTRANDO…" : secundaria.label}</button>
                <small id="limpeza-efeito-adiar" className="op-pendencia__efeito">{resultadoSecundario(atual)}</small>
              </div>
            ) : null}

            {atual.motivo === "entrega_longa" && contatoJaEnviado && ehDelivery && atual.exigirProblema && (
              <div className="op-pendencia__bloco">
                <button aria-describedby="limpeza-efeito-respondeu" disabled={!!ocupado} onClick={() => adiarRota("cliente_respondeu")} type="button" className="op-pendencia__botao op-pendencia__botao--secundario">CLIENTE RESPONDEU · DAR 5 MIN</button>
                <small id="limpeza-efeito-respondeu" className="op-pendencia__efeito">O alerta volta em {LIMIAR_REAVISO_ENTREGA_MIN} min.</small>
              </div>
            )}

            {atual.motivo === "entrega_longa" && atual.podeRelatarProblema && (
              <button disabled={!!ocupado} onClick={() => { setProblemaParaId(atual.pedidoId); setMotivoProblema(atual.entregaProblema?.motivo ?? null); setErro(null) }} type="button" className="op-pendencia__botao op-pendencia__botao--problema">⚠ {contatoJaEnviado ? "REVISAR PROBLEMA" : "PROBLEMA NA ENTREGA"}</button>
            )}

            {atual.motivo === "entrega_longa" && ehRetirada && atual.tentativasAdiamento >= 1 && (
              <button disabled={!!ocupado} onClick={() => { setProblemaParaId(atual.pedidoId); setMotivoProblema(null); setErro(null) }} type="button" className="op-pendencia__botao op-pendencia__botao--problema">{contatoJaEnviado ? "REVISAR CONTATO" : "AVISAR CLIENTE"}</button>
            )}

            {terciaria && (
              <div className="op-pendencia__cancelar">
                <button disabled={!!ocupado} onClick={() => resolver(terciaria, "terciaria")} type="button" className="op-pendencia__botao op-pendencia__botao--perigo">{ocupado === "terciaria" ? "REGISTRANDO…" : terciaria.label}</button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
