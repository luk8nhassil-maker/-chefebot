import { afterEach, expect, test, vi } from 'vitest'
import { aguardarGpsSaida, gpsSaidaUtil } from './gpsSaidaEntregador'

afterEach(() => { vi.useRealTimers() })
const pos = (accuracy: number, timestamp = Date.now()) => ({
  coords: { latitude: -4.21, longitude: -44.45, accuracy }, timestamp,
}) as GeolocationPosition

function gpsFake() {
  let receber: PositionCallback | undefined, falhar: PositionErrorCallback | undefined
  const geo = {
    watchPosition: vi.fn((a: PositionCallback, b?: PositionErrorCallback | null) => { receber = a; falhar = b ?? undefined; return 12 }),
    clearWatch: vi.fn(),
  }
  return { geo, fix: (a: number) => receber?.(pos(a)), negou: () => falhar?.({ code: 1 } as GeolocationPositionError) }
}

test('ignora leitura grosseira, aceita a próxima precisão válida e encerra a busca', async () => {
  const { geo, fix } = gpsFake()
  const pronta = vi.fn()
  const executou = aguardarGpsSaida(geo).then(pronta)
  fix(600)
  expect(pronta).not.toHaveBeenCalled()
  expect(geo.clearWatch).not.toHaveBeenCalled()
  fix(30)
  await executou
  expect(pronta).toHaveBeenCalledOnce()
  expect(geo.clearWatch).toHaveBeenCalledExactlyOnceWith(12)
})

test('se o GPS continuar impreciso, permite tentar outra vez sem inventar posição', async () => {
  vi.useFakeTimers()
  const { geo, fix } = gpsFake()
  const erro = expect(aguardarGpsSaida(geo)).rejects.toThrow('GPS impreciso')
  fix(700)
  await vi.advanceTimersByTimeAsync(14000)
  await erro
  expect(geo.clearWatch).toHaveBeenCalledOnce()
})

test('permissão negada ou saída da tela para a busca', async () => {
  const { geo, negou } = gpsFake()
  const bloqueou = expect(aguardarGpsSaida(geo)).rejects.toThrow('Libere a localização')
  negou()
  await bloqueou
  const cancelador = new AbortController()
  const cancelou = expect(aguardarGpsSaida(geo,cancelador.signal)).rejects.toHaveProperty('name','AbortError')
  cancelador.abort()
  await cancelou
  expect(geo.clearWatch).toHaveBeenCalledTimes(2)
  expect(gpsSaidaUtil(pos(20,Date.now()-11000))).toBe(false)
})
