import type { PontoEntrega } from '@/lib/trajetoEntrega'

type Fix = PontoEntrega & { timestamp: number }
type Trecho = { ponto: PontoEntrega; rumo: number | null }

const LIMITE_FRESCOR_MS = 30_000
const DURACAO_MS = 650
const LAT_M = 111195
const LON_M = 110900
const distancia = (a: PontoEntrega, b: PontoEntrega) => Math.hypot((a.lat - b.lat) * LAT_M, (a.lng - b.lng) * LON_M)
const rumo = (de: PontoEntrega, ate: PontoEntrega) =>
  (Math.atan2((ate.lng - de.lng) * LON_M, (ate.lat - de.lat) * LAT_M) * 180 / Math.PI + 360) % 360
const misturar = (a: PontoEntrega, b: PontoEntrega, t: number): PontoEntrega =>
  ({ lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t })

function projetar(p: PontoEntrega, linha: PontoEntrega[]) {
  let melhor: { ponto: PontoEntrega; i: number; t: number; erro: number } | undefined
  for (let i = 1; i < linha.length; i++) {
    const a = linha[i - 1], b = linha[i]
    const x = (b.lng - a.lng) * LON_M, y = (b.lat - a.lat) * LAT_M
    const d2 = x * x + y * y
    if (!(d2 > 0)) continue
    const t = Math.max(0, Math.min(1, ((p.lng - a.lng) * LON_M * x + (p.lat - a.lat) * LAT_M * y) / d2))
    const ponto = misturar(a, b, t)
    const erro = distancia(p, ponto)
    if (!melhor || erro < melhor.erro) melhor = { ponto, i, t, erro }
  }
  return melhor
}

function pontosEntre(de: PontoEntrega, ate: PontoEntrega, linha: PontoEntrega[]) {
  const a = projetar(de, linha), b = projetar(ate, linha)
  // Só usa a linha conhecida quando as duas leituras são próximas e avançam nela.
  if (!a || !b || a.erro > 8 || b.erro > 8 || b.i + b.t < a.i + a.t) return null
  const pontos = [de, a.ponto, ...linha.slice(a.i, b.i), b.ponto, ate]
  const metros = pontos.slice(1).reduce((soma, p, i) => soma + distancia(p, pontos[i]), 0)
  // Nunca simula um desvio através de um laço do mapa ou uma rota ambígua.
  return metros <= Math.max(25, distancia(de, ate) * 2.5) ? pontos : null
}

function interpolar(pontos: PontoEntrega[]) {
  const partes = pontos.slice(1).flatMap((ate, i) => {
    const de = pontos[i], m = distancia(de, ate)
    return m > .01 ? [{ de, ate, m, rumo: rumo(de, ate) }] : []
  })
  const total = partes.reduce((soma, p) => soma + p.m, 0)
  return (t: number): Trecho => {
    let restante = t * total
    for (const parte of partes) {
      if (restante < parte.m) return { ponto: misturar(parte.de, parte.ate, restante / parte.m), rumo: parte.rumo }
      restante -= parte.m
    }
    return { ponto: pontos[pontos.length - 1], rumo: partes.at(-1)?.rumo ?? null }
  }
}

export function movimentoRastreioCliente({
  desenhar, ocultar, reduzido, visivel, agora, quadro, cancelarQuadro,
}: {
  desenhar: (t: Trecho) => void; ocultar: () => void;
  reduzido: () => boolean; visivel: () => boolean; agora: () => number;
  quadro: (cb: FrameRequestCallback) => number; cancelarQuadro: (id: number) => void;
}) {
  let ultimo: Fix | undefined, mostrado: PontoEntrega | undefined
  let frame: number | undefined, precisaInstantaneo = true
  const parar = () => {
    if (frame !== undefined) cancelarQuadro(frame)
    frame = undefined
  }
  const fresco = (fix: Fix) => Number.isFinite(fix.timestamp) && agora() - fix.timestamp < LIMITE_FRESCOR_MS
  const pintar = (t: Trecho) => { mostrado = t.ponto; desenhar(t) }
  function suspender() {
    parar()
    precisaInstantaneo = true
    ocultar()
  }
  return {
    mover(fix: Fix, linha: PontoEntrega[]) {
      if (!fresco(fix) || !visivel()) { suspender(); return }
      if (!precisaInstantaneo && ultimo && fix.timestamp <= ultimo.timestamp) return
      parar()
      const de = mostrado
      const salto = de ? distancia(de, fix) : Infinity
      const rua = de && pontosEntre(de, fix, linha)
      const animar = (rua || salto <= 20) && !precisaInstantaneo && de && ultimo && fresco(ultimo) && !reduzido() && salto >= .6 && salto <= 150
      ultimo = fix
      precisaInstantaneo = false
      const mover = interpolar(rua || (de ? [de, fix] : [fix]))
      if (!animar) { pintar(mover(1)); return }
      const inicio = performance.now()
      const animacao = (agoraFrame: number) => {
        frame = undefined
        if (!visivel() || !fresco(fix)) { suspender(); return }
        const t = reduzido() ? 1 : Math.max(0, Math.min(1, (agoraFrame - inicio) / DURACAO_MS))
        // A mesma desaceleração suave do mapa do motoboy.
        pintar(mover(t * t * (3 - 2 * t)))
        if (t < 1) frame = quadro(animacao)
      }
      frame = quadro(animacao)
    },
    suspender,
    destruir: parar,
  }
}
