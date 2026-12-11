export type ZonaColaborativa={bairro:string;x:number;y:number};
export type ContribuicaoMapa=ZonaColaborativa&{rua:string};
export const PASSO_GRADE=.00018; // cerca de 20 m, usado só no agrupamento interno
export const DISTANCIA_JUNTAR_M=34;
export const PASSO_VISIVEL=9; // aproximadamente 180 m exibidos no Dev
export const MIN_VISITAS=3;
// ~540 m: uma contribuição mostra só uma região ampla, não a quadra.
export const PASSO_COLETA_VISIVEL=27;
export const MIN_VISITAS_COLETA=1;
const MAX_X=1056, MAX_Y=834;
const ORIGEM_LAT=-4.30, ORIGEM_LON=-44.55;
export function quadraColaborativa(bairro:string,lat:number,lon:number):ZonaColaborativa|null{
  if(!Number.isFinite(lat)||!Number.isFinite(lon)||lat<ORIGEM_LAT||lat>-4.15||lon<ORIGEM_LON||lon>-44.36)return null;
  return {bairro,x:Math.floor((lon-ORIGEM_LON)/PASSO_GRADE),y:Math.floor((lat-ORIGEM_LAT)/PASSO_GRADE)};
}
export function validarZona(z:unknown):ZonaColaborativa|null{
  if(!z||typeof z!=='object')return null;
  const {bairro,x,y}=z as ZonaColaborativa;
  return typeof bairro==='string'&&bairro.length>0&&bairro.length<=55&&Number.isInteger(x)&&Number.isInteger(y)&&x>=0&&y>=0&&x<=MAX_X&&y<=MAX_Y?{bairro,x,y}:null;
}
export function nomeDeRua(valor:unknown){
  if(typeof valor!=='string')return null;
  const nome=valor.normalize('NFC').trim().replace(/ +/g,' ');
  // Sugestão opcional só de nome de via: sem número, complemento, telefone
  // ou referência digitada junto. Ruas com números podem ser revisadas fora do envio automático.
  if(nome.length<5||nome.length>70||!/^[\p{L}][\p{L} '.-]+$/u.test(nome))return null;
  if(!/^(?:rua|avenida|travessa|estrada|alameda|praça|rodovia|viela|beco|quadra|av\.?) /iu.test(nome))return null;
  if(/\b(?:casa|apto|residência|fundos|bloco|cep|whatsapp|telefone)\b|\bem frente\b|\bao lado\b|\bperto de\b|\bpróximo a\b/iu.test(nome))return null;
  return nome.toLocaleLowerCase('pt-BR').replace(/\p{L}+/gu,(p,i)=>i===0||!['da','de','do','das','dos','e'].includes(p)?p[0].toUpperCase()+p.slice(1):p);
}
export function chaveContribuicao(z:ZonaColaborativa,rua:string){
  return JSON.stringify([z.bairro,z.x,z.y,rua]);
}
export function lerItemMapa(key:string):ContribuicaoMapa|null{
  try{
    const [bairro,x,y,rua]=JSON.parse(key);
    const zona=validarZona({bairro,x,y});
    const nome=nomeDeRua(rua);
    return zona&&nome?{...zona,rua:nome}:null;
  }catch{return null;}
}
export function celulaNoMapa(x:number,y:number){
  const lon=ORIGEM_LON+x*PASSO_GRADE,lat=ORIGEM_LAT+(y+1)*PASSO_GRADE;
  const step=PASSO_GRADE*25700;
  return {x:197+(lon+44.451)*25700,y:385-(lat+4.211)*25700,step};
}
export function centroCelulaColab(x:number,y:number){
  return {lat:ORIGEM_LAT+(y+.5)*PASSO_GRADE,lon:ORIGEM_LON+(x+.5)*PASSO_GRADE};
}
export function estadoAreaColaborativa({pendentes,confirmados}:{pendentes:number;confirmados:number}){
  if(pendentes>0&&confirmados>0)return 'mista';
  if(pendentes>0)return 'pendente';
  if(confirmados>0)return 'confirmada';
  return 'coletando';
}
type Observacao=ContribuicaoMapa&{chave:string;total:number;aprovado:boolean};
export function agruparGotas<T extends ZonaColaborativa>(pontos:T[]):T[][]{
  const raizes=pontos.map((_,i)=>i);
  const raiz=(n:number)=>{
    while(raizes[n]!==n){raizes[n]=raizes[raizes[n]];n=raizes[n];}
    return n;
  };
  const chave=(b:string,x:number,y:number)=>JSON.stringify([b,x,y]);
  const local=new Map<string,number>();
  const alcance=Math.ceil(DISTANCIA_JUNTAR_M/(PASSO_GRADE*111000));
  pontos.forEach((p,i)=>{
    for(let dx=-alcance;dx<=alcance;dx++)for(let dy=-alcance;dy<=alcance;dy++){
      if(Math.hypot(dx,dy)*PASSO_GRADE*111000>DISTANCIA_JUNTAR_M)continue;
      const anterior=local.get(chave(p.bairro,p.x+dx,p.y+dy));
      if(anterior!==undefined)raizes[raiz(i)]=raiz(anterior);
    }
    local.set(chave(p.bairro,p.x,p.y),i);
  });
  const grupos=new Map<number,T[]>();
  pontos.forEach((p,i)=>{const r=raiz(i);const g=grupos.get(r)??[];g.push(p);grupos.set(r,g);});
  return [...grupos.values()];
}
export function resumirMapa(totais:Map<string,number>, aprovados:Set<string>, ignorados:Set<string>){
  const keys=new Set([...totais.keys(),...aprovados]);
  const observacoes=[...keys].flatMap(chave=>{
    if(ignorados.has(chave))return [];
    const item=lerItemMapa(chave),total=totais.get(chave)??0,aprovado=aprovados.has(chave);
    return item?[{...item,chave,total,aprovado}]:[];
  });
  const grupos=agruparGotas<Observacao>(observacoes);
  const itens:(Observacao&{origens:string[]})[]=[];
  const visiveis=new Map<string,{x:number;y:number;total:number;aprovado:boolean;pendentes:number;confirmados:number}>();
  const coletaVisivel=new Map<string,{x:number;y:number;total:number}>();
  const porBairro=new Map<string,{bairro:string;trechos:number;confirmados:number}>();
  let totalGrupos=0,confirmados=0;
  for(const g of grupos){
    const total=g.reduce((s,n)=>s+n.total,0);
    const aprovado=g.some(p=>p.aprovado);
    if(total<MIN_VISITAS&&!aprovado){
      // Use blocos fixos. Nunca envie posição média, nome ou célula original
      // de contribuição isolada para o mapa.
      for(const obs of g){
        if(obs.total<MIN_VISITAS_COLETA)continue;
        const centro=(v:number)=>Math.floor(v/PASSO_COLETA_VISIVEL)*PASSO_COLETA_VISIVEL+PASSO_COLETA_VISIVEL/2;
        const x=centro(obs.x),y=centro(obs.y),id=x+':'+y;
        coletaVisivel.set(id,{x,y,total:obs.total+(coletaVisivel.get(id)?.total??0)});
      }
      continue;
    }
    totalGrupos++;
    if(aprovado)confirmados++;
    const bairro=g[0].bairro;
    const resumoBairro=porBairro.get(bairro)??{bairro,trechos:0,confirmados:0};
    resumoBairro.trechos++;
    if(aprovado)resumoBairro.confirmados++;
    porBairro.set(bairro,resumoBairro);
    const peso=g.reduce((s,n)=>s+Math.max(1,n.total),0);
    const aprox=(e:'x'|'y')=>Math.floor(g.reduce((s,n)=>s+n[e]*Math.max(1,n.total),0)/peso/PASSO_VISIVEL)*PASSO_VISIVEL+PASSO_VISIVEL/2;
    const x=aprox('x'),y=aprox('y');
    const k=x+':'+y;
    const nomes=new Map<string,Observacao[]>();
    for(const p of g)nomes.set(p.rua,[...(nomes.get(p.rua)??[]),p]);
    let pendentes=0,confirmadosNaArea=0;
    for(const nome of nomes.values()){
      const quantidade=nome.reduce((s,n)=>s+n.total,0);
      const repres=[...nome].sort((a,b)=>Number(b.aprovado)-Number(a.aprovado)||b.total-a.total||a.chave.localeCompare(b.chave))[0];
      if(quantidade>=MIN_VISITAS||repres.aprovado){
        itens.push({...repres,total:quantidade,origens:nome.map(n=>n.chave)});
        if(repres.aprovado)confirmadosNaArea++;
        else pendentes++;
      }
    }
    const anterior=visiveis.get(k);
    visiveis.set(k,{x,y,total:total+(anterior?.total??0),aprovado:aprovado||Boolean(anterior?.aprovado),
      pendentes:pendentes+(anterior?.pendentes??0),confirmados:confirmadosNaArea+(anterior?.confirmados??0)});
  }
  itens.sort((a,b)=>Number(a.aprovado)-Number(b.aprovado)||b.total-a.total||a.rua.localeCompare(b.rua,'pt-BR'));
  return {itens,areas:[...visiveis.values()],areasEmColeta:[...coletaVisivel.values()],totalGrupos,confirmados,porBairro:[...porBairro.values()].sort((a,b)=>a.bairro.localeCompare(b.bairro,'pt-BR')),recebidos:[...totais.values()].reduce((a,b)=>a+b,0)};
}
