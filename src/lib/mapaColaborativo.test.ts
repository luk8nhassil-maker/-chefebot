import { describe,expect,it } from 'vitest';
import { agruparGotas,celulaNoMapa,centroCelulaColab,chaveContribuicao,estadoAreaColaborativa,nomeDeRua,quadraColaborativa,resumirMapa } from './mapaColaborativo';
import { criarComprovanteMapa,lerComprovanteMapa } from './mapaColaborativoToken';

const ponto=quadraColaborativa('Tucum',-4.217,-44.456)!;
const chave=chaveContribuicao(ponto,'Rua de Exemplo');
const segredo='chave-de-teste-que-nunca-vai-para-loja-1234';
const agora=1796568400000;
describe('mapa colaborativo local',()=>{
  it('agrupa pontos próximos e recusa coordenadas fora do recorte',()=>{
    expect(Object.keys(ponto).sort()).toEqual(['bairro','x','y']);
    expect(quadraColaborativa('Tucum',-4.21701,-44.45601)).toEqual(ponto);
    expect(quadraColaborativa('Tucum',0,0)).toBeNull();
    expect(celulaNoMapa(ponto.x,ponto.y).step).toBeCloseTo(4.626);
    const centro=centroCelulaColab(ponto.x,ponto.y);
    expect(quadraColaborativa(ponto.bairro,centro.lat,centro.lon)).toEqual(ponto);
  });
  it('valida e uniformiza nome da rua sem aceitar número ou referência',()=>{
    expect(nomeDeRua('  RUA  DE EXEMPLO ')).toBe('Rua de Exemplo');
    expect(nomeDeRua('Rua do Caju 24')).toBeNull();
    expect(nomeDeRua('Rua do Caju em frente ao Bar')).toBeNull();
    expect(nomeDeRua('Rua do Caju, em frente ao Bar')).toBeNull();
    expect(nomeDeRua('Rua da Casa Azul')).toBeNull();
    expect(nomeDeRua('<script>alert()</script>')).toBeNull();
  });
  it('mostra uma região ampla desde o primeiro envio, sem rua nem quadra',()=>{
    const out=resumirMapa(new Map([[chave,1]]),new Set(),new Set());
    expect(out).toMatchObject({itens:[],areas:[],porBairro:[],confirmados:0,recebidos:1});
    expect(out.areasEmColeta).toHaveLength(1);
    const zona=out.areasEmColeta[0];
    expect(Object.keys(zona).sort()).toEqual(['total','x','y']);
    expect(zona).toEqual({x:Math.floor(ponto.x/27)*27+13.5,y:Math.floor(ponto.y/27)*27+13.5,total:1});
    expect(resumirMapa(new Map([[chave,1]]),new Set(),new Set([chave])).areasEmColeta).toEqual([]);
  });
  it('soma contribuições dispersas no mesmo bloco amplo sem liberar revisão',()=>{
    const a=chaveContribuicao({...ponto,x:83,y:83},'Rua de Exemplo');
    const b=chaveContribuicao({...ponto,x:90,y:90},'Rua do Lago');
    const fora=chaveContribuicao({...ponto,x:118,y:118},'Rua da Lagoa');
    const out=resumirMapa(new Map([[a,1],[b,1],[fora,1]]),new Set(),new Set());
    expect(out.areas).toEqual([]);
    expect(out.itens).toEqual([]);
    expect(out.areasEmColeta).toEqual([{x:94.5,y:94.5,total:2},{x:121.5,y:121.5,total:1}]);
    expect(out.recebidos).toBe(3);
  });
  it('conta uma célula só, mesmo com duas sugestões concorrentes',()=>{
    const outra=chaveContribuicao(ponto,'Travessa de Exemplo');
    const out=resumirMapa(new Map([[chave,3],[outra,4]]),new Set([chave]),new Set());
    expect(out.itens).toHaveLength(2);
    expect(out.areas).toHaveLength(1);
    expect(out.confirmados).toBe(1);
    expect(out.recebidos).toBe(7);
    expect(out.areas[0]).toMatchObject({pendentes:1,confirmados:1});
    expect(estadoAreaColaborativa(out.areas[0])).toBe('mista');
  });
  it('marca região como coletando quando os votos não bastam para nenhum nome',()=>{
    const outra=chaveContribuicao(ponto,'Travessa de Exemplo');
    const terceira=chaveContribuicao(ponto,'Praça de Exemplo');
    const out=resumirMapa(new Map([[chave,1],[outra,1],[terceira,1]]),new Set(),new Set());
    expect(out.itens).toEqual([]);
    expect(out.areas[0]).toMatchObject({total:3,pendentes:0,confirmados:0});
    expect(estadoAreaColaborativa(out.areas[0])).toBe('coletando');
  });
  it('soma regiões distintas exibidas no mesmo bloco sem perder sugestões pendentes',()=>{
    const a=chaveContribuicao({...ponto,x:99,y:99},'Rua de Exemplo');
    const b=chaveContribuicao({...ponto,x:107,y:107},'Rua do Lago');
    const out=resumirMapa(new Map([[a,4],[b,3]]),new Set([a]),new Set());
    expect(out.totalGrupos).toBe(2);
    expect(out.areas).toEqual([{x:103.5,y:103.5,total:7,aprovado:true,pendentes:1,confirmados:1}]);
  });
  it('ignoradas somem e confirmadas permanecem depois da retenção dos contadores',()=>{
    const outra=chaveContribuicao(ponto,'Travessa de Exemplo');
    const out=resumirMapa(new Map([[outra,4]]),new Set([chave]),new Set([outra]));
    expect(out.itens.map(x=>x.chave)).toEqual([chave]);
    expect(out.confirmados).toBe(1);
  });
  it('junta gotas próximas do mesmo bairro sem perder a contagem',()=>{
    const viz={...ponto,x:ponto.x+1,y:ponto.y+1};
    const longe={...ponto,x:ponto.x+5};
    expect(agruparGotas([ponto,viz,longe])).toHaveLength(2);
    expect(agruparGotas([ponto,{...viz,bairro:'Centro'}])).toHaveLength(2);
    const vizNome=chaveContribuicao(viz,'Rua de Exemplo');
    const out=resumirMapa(new Map([[chave,1],[vizNome,2]]),new Set(),new Set());
    expect(out.totalGrupos).toBe(1);
    expect(out.areas.map(p=>p.total)).toEqual([3]);
    expect(out.areasEmColeta).toEqual([]);
    expect(out.itens.map(p=>p.total)).toEqual([3]);
    expect(out.recebidos).toBe(3);
  });
  it('permite juntar dois pontos, mas só exibe a região com evidência suficiente',()=>{
    const viz={...ponto,x:ponto.x+1};
    const k=chaveContribuicao(viz,'Rua de Exemplo');
    expect(agruparGotas([ponto,viz])).toHaveLength(1);
    const out=resumirMapa(new Map([[chave,1],[k,1]]),new Set(),new Set());
    expect(out.areas).toHaveLength(0);
    expect(out.recebidos).toBe(2);
  });
  it('resume só os trechos elegíveis por bairro, sem coordenadas',()=>{
    const centro=chaveContribuicao({...ponto,bairro:'Centro'},'Rua de Exemplo');
    const baixa=chaveContribuicao({...ponto,bairro:'Outro'},'Rua de Exemplo');
    const out=resumirMapa(new Map([[chave,3],[centro,5],[baixa,1]]),new Set([chave]),new Set());
    expect(out.porBairro).toEqual([
      {bairro:'Centro',trechos:1,confirmados:0},
      {bairro:'Tucum',trechos:1,confirmados:1},
    ]);
  });
  it('assina só bairro e célula, com validade curta',()=>{
    const token=criarComprovanteMapa(ponto,segredo,agora);
    expect(JSON.parse(Buffer.from(token.split('.')[0],'base64url').toString())).toMatchObject(ponto);
    expect(Object.keys(JSON.parse(Buffer.from(token.split('.')[0],'base64url').toString())).sort()).toEqual(['bairro','i','n','x','y']);
    expect(lerComprovanteMapa(token,segredo,agora)).toMatchObject(ponto);
    expect(lerComprovanteMapa(token,segredo,agora+7200000)).toBeNull();
    expect(lerComprovanteMapa(token+'x',segredo,agora)).toBeNull();
    expect(lerComprovanteMapa(token,'segredo errado',agora)).toBeNull();
  });
});
