// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { mapaDestino } from './mapa.mjs'
import { pilotGuidance, pilotVoice } from './orientacao.mjs'
import type { RotaEntrega } from '../trajetoEntrega'

const a={lat:-4.21,lon:-44.451}, b={lat:-4.2098,lon:-44.451}, c={lat:-4.2098,lon:-44.4508}
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals()})
it('mantém a seta ancorada e gira junto com a linha antes e depois da esquina',()=>{
 const surface=document.createElement('div'),tiles=document.createElement('div')
 Object.defineProperties(surface,{clientWidth:{value:375},clientHeight:{value:620}})
 let now=0,id=0
 const frames=new Map<number,FrameRequestCallback>()
 vi.spyOn(performance,'now').mockImplementation(()=>now)
 vi.stubGlobal('requestAnimationFrame',(f:FrameRequestCallback)=>{frames.set(++id,f);return id})
 vi.stubGlobal('cancelAnimationFrame',(n:number)=>frames.delete(n))
 const tick=()=>{now+=17;for(const [k,f] of [...frames]){frames.delete(k);f(now)}}
 let q:{x:number;y:number}|undefined
 const map=mapaDestino({surface,tiles,onChange(){},onPan(){},onCoverage(){},onDraw(project,live){if(live)q=project(live)},liveMotion:true,continuous:true,smoothZoom:true})
 const path=[a,b,c],angulo=()=>Number(tiles.style.transform.match(/-([0-9.]+)/)?.[1]??0)
 map.focusNavigation({lat:b.lat-.00009,lon:b.lon},{anchorY:.57});map.guideRoute(path,0)
 for(let i=0;i<40;i++)tick()
 const antes=angulo()
 map.followPosition(b)
 const curva:number[]=[]
 for(let i=0;i<40;i++){tick();curva.push(angulo())}
 expect(curva.at(-1)!).toBeGreaterThan(antes+20)
 expect(curva.every((v,i)=>i===0||Math.abs(v-curva[i-1])<5)).toBe(true)
 expect(q?.x).toBeCloseTo(187.5,1);expect(q?.y).toBeCloseTo(620*.57,1)
 map.followPosition(c);for(let i=0;i<65;i++)tick();expect(angulo()).toBeCloseTo(90,0)
 expect([...tiles.querySelectorAll('img')].every(n=>n.referrerPolicy==='strict-origin')).toBe(true)
 map.destroy();expect(tiles.children.length).toBe(0);expect(frames.size).toBe(0)
})

it('só orienta com posição boa; voz opcional não repete a curva',()=>{
 const rota:RotaEntrega={km:.15,shape:[[a.lon,a.lat],[b.lon+.0,b.lat+.0006],[c.lon+.0003,b.lat+.0006]],junctions:[1]}
 const step=pilotGuidance(rota,6,a);expect(step.direction).toBe('right')
 expect(pilotGuidance(rota,65,a).speech).toBeUndefined()
 const btn=document.createElement('button');const speak=vi.fn(),cancel=vi.fn()
 const host={speechSynthesis:{speak,cancel},SpeechSynthesisUtterance:class{constructor(public text:string){}}} as unknown as Window & typeof globalThis
 let now=0
 const voz=pilotVoice(btn,{host,now:()=>now})
 voz.update(step);expect(speak).not.toHaveBeenCalled();btn.click();expect(speak).toHaveBeenCalledTimes(1)
 now+=10000;voz.update(step);expect(speak).toHaveBeenCalledTimes(1)
 voz.suspend();expect(cancel).toHaveBeenCalledTimes(1)
 voz.close();btn.click();expect(speak).toHaveBeenCalledTimes(1)
})
