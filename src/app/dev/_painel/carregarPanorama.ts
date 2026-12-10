import { analyticsLocalizacaoAtivo } from '@/lib/localizacaoCheckoutToken'
import { lerLocalizacaoCheckout } from '@/lib/localizacaoCheckoutStore'
import { celulaNoMapa } from '@/lib/mapaColaborativo'
import { mapaColaborativoAtivo } from '@/lib/mapaColaborativoToken'
import { lerColaboracoes } from '@/lib/mapaColaborativoStore'
import { lerAreasPublicadasMapa } from '@/lib/editorAreasMapaPublicacao.server'
import { coberturaContribuicoes } from './coberturaContribuicoes'

const PRAZO_LEITURA_MS = 4000

async function lerSemTravar<T>(ler:()=>Promise<T>):Promise<T|null>{
  let timer:ReturnType<typeof setTimeout>|undefined
  try{
    const prazo=new Promise<null>(resolve=>{timer=setTimeout(()=>resolve(null),PRAZO_LEITURA_MS)})
    return await Promise.race([Promise.resolve().then(ler),prazo])
  }catch{return null}
  finally{if(timer!==undefined)clearTimeout(timer)}
}

export async function carregarPanorama() {
  const mapaAtivo = mapaColaborativoAtivo()
  const gpsAtivo = analyticsLocalizacaoAtivo()
  const agora = new Date()
  const [mapa, gps, areas] = await Promise.all([
    mapaAtivo ? lerSemTravar(()=>lerColaboracoes(agora)) : null,
    gpsAtivo ? lerSemTravar(()=>lerLocalizacaoCheckout(7,agora)) : null,
    mapaAtivo ? lerSemTravar(lerAreasPublicadasMapa) : null,
  ])
  const sugestoes=mapa?.itens??[]
  const confirmadas=sugestoes.filter(s=>s.aprovado).length
  return {
    atualizadoEm: mapa || gps ? new Date().toISOString() : null,
    erro: (mapaAtivo && (!mapa || !areas)) || (gpsAtivo && !gps),
    mapa: {
      ativo: mapaAtivo, disponivel: Boolean(mapa), recebidos: mapa?.recebidos ?? null,
      emRevisao: mapa ? sugestoes.length-confirmadas : null,
      confirmados: mapa ? confirmadas : null,
      cobertura: mapa && areas ? coberturaContribuicoes(areas,sugestoes) : null,
      marcas: mapa?.areas.map(({x, y, total, pendentes, confirmados}) => {
        const celula = celulaNoMapa(x, y)
        return {x: celula.x + celula.step / 2, y: celula.y + celula.step / 2, total, pendentes, confirmados}
      }) ?? [],
    },
    gps: {
      ativo: gpsAtivo, visitas: gps?.totals.abriram ?? null, tentaram: gps?.totals.tentaram ?? null,
      confirmaram: gps?.totals.gpsConfirmadoExclusivo ?? null,
      serie: gps?.series.map(({dia, abriram, tentaram, gpsConfirmadoExclusivo}) =>
        ({dia, visitas:abriram, tentaram, confirmaram: gpsConfirmadoExclusivo})) ?? [],
    },
  }
}
export type DadosPanorama = Awaited<ReturnType<typeof carregarPanorama>>
