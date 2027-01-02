import { consultarTentativas, medicaoTentativasAtiva } from '@/lib/localizacaoTentativasStore.server'
import { mapaColaborativoAtivo } from '@/lib/mapaColaborativoToken'
import { lerColaboracoes } from '@/lib/mapaColaborativoStore'
import { lerAreasPublicadasMapa } from '@/lib/editorAreasMapaPublicacao.server'
import { lerSemana, type ConfigHorario } from '@/lib/horarioFuncionamento'
import { redis } from '@/lib/redis'
import { coberturaContribuicoes } from './coberturaContribuicoes'

const PRAZO_LEITURA_MS = 4000
// Mesmo padrão do cardápio quando a loja nunca salvou o horário.
const HORARIO_PADRAO: ConfigHorario = { horaAbertura: 18, horaFechamento: 23 }

async function lerSemTravar<T>(ler:()=>Promise<T>):Promise<T|null>{
  let timer:ReturnType<typeof setTimeout>|undefined
  try{
    const prazo=new Promise<null>(resolve=>{timer=setTimeout(()=>resolve(null),PRAZO_LEITURA_MS)})
    return await Promise.race([Promise.resolve().then(ler),prazo])
  }catch{return null}
  finally{if(timer!==undefined)clearTimeout(timer)}
}

/** Só os campos de horário vão para a tela; config inválida vira null. */
function horarioDaTela(c: ConfigHorario): ConfigHorario | null {
  if (!lerSemana(c)) return null
  const { horaAbertura, minutoAbertura, horaFechamento, minutoFechamento, horariosSemana, diasDiferentes } = c
  return { horaAbertura, minutoAbertura, horaFechamento, minutoFechamento, horariosSemana, diasDiferentes }
}

/** Números da Visão geral. `null` = não deu para ler; nunca vira zero. */
export async function carregarPanorama() {
  const mapaAtivo = mapaColaborativoAtivo()
  const gpsAtivo = medicaoTentativasAtiva()
  const agora = new Date()
  const [mapa, gps, areas, config] = await Promise.all([
    mapaAtivo ? lerSemTravar(()=>lerColaboracoes(agora)) : null,
    gpsAtivo ? lerSemTravar(()=>consultarTentativas(7,agora.getTime())) : null,
    mapaAtivo ? lerSemTravar(lerAreasPublicadasMapa) : null,
    lerSemTravar(async()=>({valor:await redis.get<ConfigHorario>('config:pizzaria')})),
  ])
  const sugestoes=mapa?.itens??[]
  return {
    horario: config && horarioDaTela(config.valor ?? HORARIO_PADRAO),
    mapa: {
      ativo: mapaAtivo, recebidos: mapa?.recebidos ?? null,
      emRevisao: mapa ? sugestoes.filter(s=>!s.aprovado).length : null,
      desenho: mapa ? {areas:mapa.areas,areasEmColeta:mapa.areasEmColeta} : null,
      cobertura: mapa && areas ? coberturaContribuicoes(areas,sugestoes) : null,
    },
    gps: { ativo: gpsAtivo, visitas: gps ? gps.total.sessoes ?? 0 : null, marcaram: gps ? gps.total.validaram ?? 0 : null },
  }
}
export type DadosPanorama = Awaited<ReturnType<typeof carregarPanorama>>
