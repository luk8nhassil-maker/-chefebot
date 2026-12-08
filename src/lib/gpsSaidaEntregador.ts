import { enviarAmostraGps } from './trajetoEntrega'

export function gpsSaidaUtil(p: GeolocationPosition | null, agora = Date.now()): p is GeolocationPosition {
  if (!p) return false
  const { latitude: lat, longitude: lng, accuracy } = p.coords
  return accuracy > 0 && accuracy <= 100 &&
    enviarAmostraGps(null, { lat, lng, timestamp: p.timestamp }, agora)
}

// A primeira posição pode ser aproximada. Espera uma leitura recente antes
// de permitir a saída; a precisão exigida e o envio ao cliente não mudam.
export function aguardarGpsSaida(geo: Pick<Geolocation, 'watchPosition' | 'clearWatch'>, signal?: AbortSignal): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    let id: number | undefined, terminou = false, houveLeituraImprecisa = false
    const encerrar = (pos?: GeolocationPosition, erro?: Error) => {
      if (terminou) return
      terminou = true
      clearTimeout(prazo)
      if (id !== undefined) geo.clearWatch(id)
      signal?.removeEventListener('abort', cancelar)
      if (pos) resolve(pos)
      else reject(erro ?? Error('GPS indisponível.'))
    }
    const cancelar = () => encerrar(undefined, new DOMException('Busca cancelada', 'AbortError'))
    const prazo = setTimeout(() => encerrar(undefined, Error(houveLeituraImprecisa
      ? 'GPS impreciso. Tente de novo em local aberto.'
      : 'Não consegui obter sua localização. Confira a permissão e tente de novo.')), 14000)
    if (signal?.aborted) { cancelar(); return }
    signal?.addEventListener('abort', cancelar, { once: true })
    try {
      id = geo.watchPosition(pos => {
        if (gpsSaidaUtil(pos)) encerrar(pos)
        else houveLeituraImprecisa = true
      }, erro => {
        if (erro.code === 1) encerrar(undefined, Error('Libere a localização nas configurações do navegador e tente de novo.'))
        // Sem sinal ou timeout do dispositivo podem melhorar dentro do nosso prazo.
      }, { enableHighAccuracy: true, maximumAge: 0, timeout: 14000 })
      if (terminou && id !== undefined) geo.clearWatch(id)
    } catch {
      encerrar(undefined, Error('Não consegui acessar o GPS deste aparelho.'))
    }
  })
}
