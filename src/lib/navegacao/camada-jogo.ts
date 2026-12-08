import type { Map as MapaGL } from 'maplibre-gl'
import type { Coordenada, Pixel } from './mapa.mjs'
import { estilo } from './estilo-jogo.mjs'

export type CameraJogo = {center: Coordenada; zoom: number; bearing: number}
type Projetar = (p: Coordenada) => Pixel

export function cameraTemCamada({ center, zoom }: CameraJogo) {
  return zoom >= 13 && center.lat >= -4.237 && center.lat <= -4.184 &&
    center.lon >= -44.482 && center.lon <= -44.424
}

export function criarCamadaJogo(host: HTMLElement, em: HTMLElement, redesenhar: () => void, pitch: number) {
  let mapa: MapaGL | undefined, ativo = true, pronto = false, visivel = false, tresD = true
  let estado = '', dimensoes = ''
  const controles = document.createElement('div')
  controles.className = 'chefe-camada-jogo-seletor'
  controles.setAttribute('role', 'group')
  controles.setAttribute('aria-label', 'Visão do mapa')
  const criarBotao = (titulo: string) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.textContent = titulo
    controles.append(b)
    return b
  }
  const dois = criarBotao('2D'), tres = criarBotao('3D')
  const atualizar = () => {
    const em3d = pronto && visivel && tresD
    dois.setAttribute('aria-pressed', String(!em3d))
    tres.setAttribute('aria-pressed', String(em3d))
    tres.disabled = !pronto || !visivel
  }
  const mostrar = (v: boolean) => {
    const mudou = visivel !== v
    visivel = v
    host.dataset.mapaVisivel = String(v)
    if (mudou) atualizar()
  }
  function escolher(v: boolean) {
    tresD = v
    atualizar()
    redesenhar()
  }
  for (const t of ['pointerdown', 'mousedown', 'touchstart', 'dblclick', 'keydown', 'wheel']) {
    controles.addEventListener(t, e => e.stopPropagation())
  }
  dois.onclick = () => escolher(false)
  tres.onclick = () => escolher(true)
  em.append(controles)
  atualizar()
  const destruirMapa = () => {
    const anterior = mapa
    mapa = undefined
    anterior?.remove()
  }
  const falhou = () => {
    if (!ativo) return
    pronto = false; mostrar(false); atualizar()
    destruirMapa()
    redesenhar()
  }
  let prazo: ReturnType<typeof setTimeout> | undefined = setTimeout(falhou, 8500)
  const limparPrazo = () => { clearTimeout(prazo); prazo = undefined }
  void import('maplibre-gl').then(lib => {
    if (!ativo || !prazo) return
    const tema = estilo('/mapa-entregas/alto-alegre-jogo.geojson')
    // Nunca mostrar nesta camada os limites, rotas ou pedidos fictícios do piloto.
    tema.layers = tema.layers.filter(x => !['cidade','limite','bairro-fundo','bairro-borda','rota','rota-glow'].includes(x.id))
    delete tema.sources.sobre; delete tema.sources.destinos
    mapa = new lib.Map({ container: host, style: tema, center: [-44.451,-4.211], zoom: 17,
      interactive: false, attributionControl: false, renderWorldCopies: false, fadeDuration: 0,
      pixelRatio: Math.max(1, Math.min(2, window.devicePixelRatio || 1)), maxZoom: 22 })
    mapa.on('error', () => { if (!pronto) { limparPrazo(); falhou() } })
    mapa.getCanvas().addEventListener('webglcontextlost', () => { limparPrazo(); falhou() }, { once: true })
    mapa.once('load', () => {
      if (!ativo || !mapa) return
      limparPrazo(); pronto = true
      redesenhar()
    })
  }).catch(() => { limparPrazo(); falhou() })
  return {
    projetor(c: CameraJogo, normal: Projetar): Projetar {
      if (!pronto || !mapa || !cameraTemCamada(c) || !host.clientWidth || !host.clientHeight) {
        mostrar(false); return normal
      }
      try {
        const d = host.clientWidth+':'+host.clientHeight
        if (d !== dimensoes) { dimensoes = d; mapa.resize() }
        const inclinacao = tresD ? pitch : 0
        const chave = [c.center.lon,c.center.lat,c.zoom,c.bearing,inclinacao].join('/')
        if (chave !== estado) {
          estado = chave
          mapa.jumpTo({center:[c.center.lon,c.center.lat],zoom:c.zoom-1,bearing:c.bearing,pitch:inclinacao})
        }
        mostrar(true)
        return p => mapa?.project([p.lon,p.lat]) ?? normal(p)
      } catch {
        falhou(); return normal
      }
    },
    mostrando: () => visivel,
    remover() { ativo = false; limparPrazo(); destruirMapa(); controles.remove(); host.removeAttribute('data-mapa-visivel') },
  }
}
