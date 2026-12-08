import { describe, expect, it, vi } from 'vitest'
import { movimentoRastreioCliente } from './movimentoRastreioCliente'

const a = { lat: -4.21, lng: -44.45 }
const esquina = { lat: a.lat, lng: a.lng + .0003 }
const b = { lat: a.lat + .0003, lng: esquina.lng }
const rota = [a, esquina, b, { lat: b.lat + .001, lng: b.lng }]

function montar() {
  let data = 50_000, visivel = true, reduzido = false, id = 0, inicio = 0
  const frames = new Map<number, FrameRequestCallback>()
  const desenhar = vi.fn(), ocultar = vi.fn()
  const mapa = movimentoRastreioCliente({
    desenhar, ocultar, visivel: () => visivel, reduzido: () => reduzido, agora: () => data,
    quadro: cb => { inicio = performance.now(); frames.set(++id, cb); return id },
    cancelarQuadro: key => { frames.delete(key) },
  })
  return {
    ...mapa, desenhar, ocultar, frames,
    data: (n: number) => { data = n }, visivel: (v: boolean) => { visivel = v },
    reduzido: () => { reduzido = true },
    passo: (ms: number) => {
      const [quadro] = frames
      if (!quadro) throw Error('animação não agendada')
      frames.delete(quadro[0]); quadro[1](inicio + ms)
    },
  }
}

describe('movimento do mapa do cliente', () => {
  it('acompanha a curva da rota conhecida e para exatamente na última leitura', () => {
    const m = montar()
    m.mover({ ...a, timestamp: 40_000 }, rota)
    expect(m.desenhar.mock.lastCall?.[0].ponto).toMatchObject(a)
    m.mover({ ...b, timestamp: 50_000 }, rota)
    m.passo(325)
    const meio = m.desenhar.mock.lastCall?.[0]
    expect(meio.ponto.lng).toBeCloseTo(esquina.lng, 5)
    expect(meio.ponto.lat).toBeCloseTo(esquina.lat, 5)
    m.passo(1000)
    expect(m.desenhar.mock.lastCall?.[0].ponto).toMatchObject(b)
    expect(m.desenhar.mock.lastCall?.[0].rumo).toBe(0)
    expect(m.frames.size).toBe(0)
  })

  it('com movimento reduzido, chega no ponto real imediatamente', () => {
    const m = montar()
    m.mover({ ...a, timestamp: 40_000 }, rota)
    m.reduzido()
    m.mover({ ...b, timestamp: 50_000 }, rota)
    expect(m.frames.size).toBe(0)
    expect(m.desenhar.mock.lastCall?.[0].ponto).toMatchObject(b)
  })

  it('descarta a animação em segundo plano e recomeça de imediato ao retomar', () => {
    const m = montar()
    m.mover({ ...a, timestamp: 40_000 }, rota)
    m.mover({ ...b, timestamp: 50_000 }, rota)
    m.visivel(false)
    m.suspender()
    expect(m.ocultar).toHaveBeenCalled()
    expect(m.frames.size).toBe(0)
    m.visivel(true)
    m.mover({ ...b, timestamp: 50_000 }, rota)
    expect(m.frames.size).toBe(0)
    expect(m.desenhar.mock.lastCall?.[0].ponto).toMatchObject(b)
  })

  it('não anima leituras antigas e suspende movimento se expirar durante o desenho', () => {
    const m = montar()
    m.mover({ ...a, timestamp: 20_000 }, rota)
    expect(m.ocultar).toHaveBeenCalledOnce()
    expect(m.desenhar).not.toHaveBeenCalled()
    m.mover({ ...a, timestamp: 47_000 }, rota)
    m.mover({ ...b, timestamp: 49_000 }, rota)
    m.data(79_000)
    m.passo(200)
    expect(m.ocultar).toHaveBeenCalledTimes(2)
    expect(m.desenhar).toHaveBeenCalledOnce()
    expect(m.frames.size).toBe(0)
  })

  it('não desenha 60 m de movimento em linha reta fora da rota conhecida', () => {
    const m = montar()
    m.mover({ ...a, timestamp: 45_000 }, rota)
    const fora = { ...a, lng: a.lng - .00054 }
    m.mover({ ...fora, timestamp: 50_000 }, rota)
    expect(m.frames.size).toBe(0)
    expect(m.desenhar.mock.lastCall?.[0].ponto).toMatchObject(fora)
  })

  it('ignora leitura repetida ou fora de ordem e não anima um salto de GPS', () => {
    const m = montar()
    m.mover({ ...a, timestamp: 45_000 }, rota)
    m.mover({ ...b, timestamp: 45_000 }, rota)
    m.mover({ ...b, timestamp: 44_000 }, rota)
    expect(m.desenhar).toHaveBeenCalledOnce()
    const longe = { ...b, lat: b.lat + .008 }
    m.mover({ ...longe, timestamp: 50_000 }, rota)
    expect(m.frames.size).toBe(0)
    expect(m.desenhar.mock.lastCall?.[0].ponto).toMatchObject(longe)
  })
})
