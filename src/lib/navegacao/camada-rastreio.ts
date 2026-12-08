import type { Map as LeafletMap } from 'leaflet'
import type { PontoEntrega } from '@/lib/trajetoEntrega'
import { criarCamadaJogo } from './camada-jogo'

const ns = 'http://www.w3.org/2000/svg'
const pos = (p: PontoEntrega) => ({ lat: p.lat, lon: p.lng })

/** Renderiza apenas o que já foi validado pela sessão real de rastreio. */
export function montarCamadaRastreio(mapa: LeafletMap) {
  const raiz = mapa.getContainer()
  raiz.classList.add('chefe-camada-jogo-rastreio')
  const grupo = document.createElement('div')
  grupo.className = 'chefe-camada-jogo'
  grupo.setAttribute('aria-hidden', 'true')
  const host = document.createElement('div')
  host.style.cssText = 'position:absolute;inset:0'
  const svg = document.createElementNS(ns, 'svg')
  const linha = document.createElementNS(ns, 'polyline')
  linha.setAttribute('fill','none')
  linha.setAttribute('stroke','#8ce9ff')
  linha.setAttribute('stroke-width','4.5')
  linha.setAttribute('stroke-linecap','round')
  linha.setAttribute('stroke-linejoin','round')
  const destino = document.createElementNS(ns, 'circle')
  destino.setAttribute('r','7')
  destino.setAttribute('fill','#ffcf33')
  destino.setAttribute('stroke','#111b25')
  destino.setAttribute('stroke-width','2')
  svg.append(linha,destino)
  const moto = document.createElement('img')
  moto.src = '/mapa-entregas/moto.svg'
  moto.alt = ''
  moto.className = 'chefe-camada-jogo-ponto'
  grupo.append(host, svg, moto)
  raiz.append(grupo)
  let d: PontoEntrega | undefined, p: PontoEntrega | undefined, rumo = 0, caminho: PontoEntrega[] = []
  const camada = criarCamadaJogo(host, raiz, pintar, 40)
  function pintar() {
    const c = mapa.getCenter()
    const projetar = camada.projetor({center:pos({lat:c.lat,lng:c.lng}),zoom:mapa.getZoom(),bearing:0},
      p => mapa.latLngToContainerPoint([p.lat,p.lon]))
    grupo.dataset.mapaVisivel = String(camada.mostrando())
    if (!camada.mostrando()) return
    linha.setAttribute('points',caminho.map(pos).map(projetar).map(q=>q.x+','+q.y).join(' '))
    destino.style.visibility = d ? '' : 'hidden'
    if (d) {
      const q = projetar(pos(d))
      destino.setAttribute('cx',String(q.x));destino.setAttribute('cy',String(q.y))
    }
    moto.style.visibility = p ? '' : 'hidden'
    if (p) {
      const q = projetar(pos(p))
      // Projetar a direção em tela também ao inclinar a câmera.
      const angulo = rumo * Math.PI / 180
      const adiante = projetar({lat:p.lat+Math.cos(angulo)*.0001,lon:p.lng+Math.sin(angulo)*.0001})
      const rotacao = Math.atan2(adiante.x-q.x,q.y-adiante.y)*180/Math.PI
      moto.style.transform = 'translate3d('+q.x+'px,'+q.y+'px,0) translate(-50%,-50%) rotate('+rotacao+'deg)'
    }
  }
  mapa.on('move zoom resize', pintar)
  return {
    atual(ponto: PontoEntrega | undefined, direcao: number | null = null) { p = ponto; if (direcao!==null) rumo = direcao; pintar() },
    percurso(alvo: PontoEntrega | undefined, trajeto: PontoEntrega[]) { d = alvo; caminho = trajeto; pintar() },
    remover() { mapa.off('move zoom resize', pintar); camada.remover(); grupo.remove(); raiz.classList.remove('chefe-camada-jogo-rastreio') },
  }
}
