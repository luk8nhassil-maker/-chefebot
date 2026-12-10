import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
const { mapaAtivo, gpsAtivo, lerMapa, lerGPS, lerAreas } = vi.hoisted(() => ({
  mapaAtivo:vi.fn(), gpsAtivo:vi.fn(), lerMapa:vi.fn(), lerGPS:vi.fn(), lerAreas:vi.fn(),
}))
vi.mock('@/lib/mapaColaborativoToken', () => ({mapaColaborativoAtivo:mapaAtivo}))
vi.mock('@/lib/mapaColaborativoStore', () => ({lerColaboracoes:lerMapa}))
vi.mock('@/lib/localizacaoCheckoutToken', () => ({analyticsLocalizacaoAtivo:gpsAtivo}))
vi.mock('@/lib/localizacaoCheckoutStore', () => ({lerLocalizacaoCheckout:lerGPS}))
vi.mock('@/lib/editorAreasMapaPublicacao.server', () => ({lerAreasPublicadasMapa:lerAreas}))

import { carregarPanorama } from './carregarPanorama'
import { centroCelulaColab } from '@/lib/mapaColaborativo'

beforeEach(() => { vi.resetAllMocks() })
afterEach(() => vi.useRealTimers())

describe('Fontes reais do Dev', () => {
  it('não consulta coleta desligada e não mostra zero como dado coletado', async () => {
    mapaAtivo.mockReturnValue(false); gpsAtivo.mockReturnValue(false)
    const dados = await carregarPanorama()
    expect(lerMapa).not.toHaveBeenCalled()
    expect(lerGPS).not.toHaveBeenCalled()
    expect(lerAreas).not.toHaveBeenCalled()
    expect(dados).toMatchObject({atualizadoEm:null,erro:false,mapa:{recebidos:null,marcas:[]},gps:{visitas:null,serie:[]}})
  })
  it('mantém o resumo do GPS quando o mapa falha; zero válido permanece zero', async () => {
    mapaAtivo.mockReturnValue(true); gpsAtivo.mockReturnValue(true)
    lerAreas.mockResolvedValue([])
    lerMapa.mockRejectedValue(new Error('rede indisponível'))
    lerGPS.mockResolvedValue({ totals:{abriram:9,tentaram:5,gpsConfirmadoExclusivo:0},series:[
      {dia:'2026-12-08',abriram:1,tentaram:0,gpsConfirmadoExclusivo:0},
      {dia:'2026-12-09',abriram:0,tentaram:0,gpsConfirmadoExclusivo:0},
      {dia:'2026-12-10',abriram:8,tentaram:5,gpsConfirmadoExclusivo:0},
    ] })
    const dados = await carregarPanorama()
    expect(lerGPS).toHaveBeenCalledWith(7,expect.any(Date))
    expect(dados).toMatchObject({erro:true,mapa:{disponivel:false},gps:{visitas:9,tentaram:5,confirmaram:0}})
    for(const chave of ['visitas','tentaram','confirmaram'] as const){
      expect(dados.gps.serie.reduce((s,d)=>s+d[chave],0)).toBe(dados.gps[chave]);
    }
  })
  it('calcula cobertura só em bairros publicados e envia apenas regiões aproximadas', async () => {
    mapaAtivo.mockReturnValue(true)
    const p=centroCelulaColab(44,60)
    const quadra = (d:number) => [{lat:p.lat-.001+d,lon:p.lon-.001},{lat:p.lat-.001+d,lon:p.lon+.001},{lat:p.lat+.001+d,lon:p.lon+.001},{lat:p.lat+.001+d,lon:p.lon-.001}]
    lerAreas.mockResolvedValue([{chave:'Tucum',bairro:'Tucum',points:quadra(.005)},{chave:'Ville',bairro:'Residencial Ville',points:quadra(0)},{chave:'Centro',bairro:'Centro',points:quadra(.01)}])
    lerMapa.mockResolvedValue({ recebidos:27,totalGrupos:5,confirmados:2,
      areas:[{x:45,y:63,total:6,aprovado:true,pendentes:1,confirmados:1}],
      porBairro:[{bairro:'Residencial Ville',trechos:2},{bairro:'Cidade Nova',trechos:3},{bairro:'ville',trechos:1}],
      itens:[{bairro:'Residencial Ville',x:44,y:60,aprovado:false,rua:'Não deve entrar no panorama',origens:['não incluir']},
        {bairro:'Residencial Ville',x:44,y:61,aprovado:true,rua:'Outra sugestão',origens:[]}],
    })
    const dados = await carregarPanorama()
    expect(dados.mapa).toMatchObject({recebidos:27,emRevisao:1,confirmados:1,cobertura:{total:3,cobertos:1,faltam:2,percentual:33}})
    expect(dados.mapa.marcas).toEqual([{x:expect.any(Number),y:expect.any(Number),total:6,pendentes:1,confirmados:1}])
    expect(JSON.stringify(dados)).not.toContain('Não deve')
  })
  it('mantém contribuições se a lista de contornos falha e não inventa porcentagem', async () => {
    mapaAtivo.mockReturnValue(true)
    lerAreas.mockRejectedValue(new Error('sem rede'))
    lerMapa.mockResolvedValue({recebidos:0,totalGrupos:0,confirmados:0,areas:[],porBairro:[]})
    expect(await carregarPanorama()).toMatchObject({erro:true,mapa:{recebidos:0,cobertura:null}})
  })
  it('na virada do dia usa o mesmo horário para as duas janelas, e GPS lento não esconde contribuições', async () => {
    vi.useFakeTimers()
    const antes = new Date('2026-12-10T02:59:59Z')
    vi.setSystemTime(antes)
    mapaAtivo.mockReturnValue(true); gpsAtivo.mockReturnValue(true)
    lerAreas.mockResolvedValue([])
    lerMapa.mockResolvedValue({recebidos:8,totalGrupos:0,confirmados:0,areas:[],porBairro:[]})
    let rejeitar!: (motivo:Error)=>void
    lerGPS.mockReturnValue(new Promise((_resolve,reject)=>{rejeitar=reject}))
    const leitura=carregarPanorama()
    await vi.advanceTimersByTimeAsync(4000)
    expect(lerMapa).toHaveBeenCalledWith(antes)
    expect(lerGPS).toHaveBeenCalledWith(7,antes)
    expect(await leitura).toMatchObject({erro:true,mapa:{recebidos:8},gps:{visitas:null,tentaram:null,confirmaram:null}})
    rejeitar(new Error('Falha atrasada do GPS'))
  })
})
