// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { cameraTemCamada, criarCamadaJogo } from './camada-jogo'

const gl = vi.hoisted(() => ({ instances: [] as {frames:Record<string,unknown>[]; callbacks:Map<string,()=>void>; remove:()=>void}[] }))
vi.mock('maplibre-gl', () => ({
  Map: class {
    callbacks = new globalThis.Map<string, () => void>()
    frames: Record<string, unknown>[] = []
    remove = vi.fn()
    constructor() { gl.instances.push(this) }
    once(n: string, cb: () => void) { this.callbacks.set(n,cb) }
    on(n: string, cb: () => void) { this.callbacks.set(n,cb) }
    getCanvas() { return document.createElement('canvas') }
    resize() {}
    jumpTo(p: Record<string, unknown>) { this.frames.push(p) }
    project(p: number[]) { return { x:p[0],y:p[1] } }
  },
}))
const camera = { center:{lat:-4.211,lon:-44.45},zoom:17,bearing:41 }
const original = () => ({ x:1,y:2 })
const tela = () => {
  const raiz = document.createElement('div')
  const host = document.createElement('div')
  raiz.append(host); document.body.append(raiz)
  Object.defineProperties(host,{clientHeight:{value:600},clientWidth:{value:375}})
  return { raiz, host }
}
afterEach(()=> { document.body.innerHTML=''; gl.instances.length=0 })

it('usa 3D no recorte, alterna só a inclinação e mantém a projeção usada pela rota', async () => {
  const { raiz,host } = tela()
  const redraw = vi.fn()
  const camada = criarCamadaJogo(host,raiz,redraw,48)
  expect(camada.projetor(camera,original)).toBe(original)
  await vi.waitFor(()=>expect(gl.instances.length).toBe(1))
  const glmap = gl.instances[0]
  glmap.callbacks.get('load')!()
  expect(camada.projetor(camera,original)(camera.center)).toEqual({x:-44.45,y:-4.211})
  const [dois,tres] = raiz.querySelectorAll('button')
  expect(tres.getAttribute('aria-pressed')).toBe('true')
  dois.click()
  camada.projetor(camera,original)
  expect(glmap.frames).toEqual([
    {center:[-44.45,-4.211],zoom:16,bearing:41,pitch:48},
    {center:[-44.45,-4.211],zoom:16,bearing:41,pitch:0},
  ])
  const fora = { ...camera, center:{lat:-5,lon:-44} }
  expect(cameraTemCamada(fora)).toBe(false)
  expect(camada.projetor(fora,original)).toBe(original)
  expect(host.dataset.mapaVisivel).toBe('false')
  camada.remover()
  expect(glmap.remove).toHaveBeenCalledOnce()
  expect(raiz.querySelectorAll('button')).toHaveLength(0)
})

it('mantém o mapa existente antes de carregar ou se o motor 3D falhar',async () => {
  const { raiz,host } = tela()
  const camada = criarCamadaJogo(host,raiz,()=>{},40)
  await vi.waitFor(()=>expect(gl.instances.length).toBe(1))
  const glmap = gl.instances[0]
  glmap.callbacks.get('error')!()
  expect(camada.projetor(camera,original)).toBe(original)
  expect(raiz.querySelectorAll('button')[1].disabled).toBe(true)
  camada.remover()
})
