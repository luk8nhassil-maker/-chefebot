import { inside, margin } from '@/lib/delivery-local-fixtures/geo.mjs'
import { centroCelulaColab, type ZonaColaborativa } from '@/lib/mapaColaborativo'

type Ponto = {lat:number;lon:number}
type Area = {chave:string;bairro:string;points:readonly Ponto[]}
const nome = (s:string) => s.trim().normalize('NFD').replace(/\p{M}/gu,'').toLocaleLowerCase('pt-BR')
  .replace(/\s+/g,' ').replace(/^ville$/,'residencial ville').replace(/^jerumenha$/,'gerumenha')

// A unidade medida é bairro, não rua ou extensão territorial. Uma célula de
// cerca de 20 m perto da divisa não comprova a qual contorno pertence.
export function coberturaContribuicoes(areas:readonly Area[], sugestoes:readonly ZonaColaborativa[]){
  const publicadas=areas.map(a=>({
    ...a, nomes:new Set([nome(a.chave),nome(a.bairro)]),
    lat0:Math.min(...a.points.map(p=>p.lat)),lat1:Math.max(...a.points.map(p=>p.lat)),
    lon0:Math.min(...a.points.map(p=>p.lon)),lon1:Math.max(...a.points.map(p=>p.lon)),
  }))
  const comDados=new Set<string>()
  for(const sugestao of sugestoes){
    const p=centroCelulaColab(sugestao.x,sugestao.y)
    const situadas=publicadas.filter(a=>p.lat>=a.lat0&&p.lat<=a.lat1&&p.lon>=a.lon0&&p.lon<=a.lon1&&inside(p,a.points))
    if(situadas.length!==1)continue
    const a=situadas[0]
    if(!comDados.has(a.chave)&&a.nomes.has(nome(sugestao.bairro))&&margin(p,a.points)>15)comDados.add(a.chave)
  }
  const total=new Set(areas.map(a=>a.chave)).size, cobertos=comDados.size
  return {total,cobertos,faltam:total-cobertos,percentual:total ? Math.floor(cobertos*100/total) : null}
}
