type Bairro={name:string};
type Sugestao={bairro:string; rua:string};

export function preencherEnderecoGps(
  atual:{bairro?:string; rua:string}, recebido:unknown, bairros:readonly Bairro[],
):{indice:string; sugestao:Sugestao; preencherRua:string|null}|null {
  if(!recebido||typeof recebido!=='object'||Array.isArray(recebido)) return null;
  const {status,bairro,rua}=recebido as Record<string,unknown>;
  if((status!=='bairro'&&status!=='endereco')||typeof bairro!=='string'||!bairro||bairro.length>100) return null;
  const nomeRua= status==='endereco' && typeof rua==='string' ? rua.trim() : '';
  if((status==='endereco'&&!nomeRua)||nomeRua.length>160) return null;
  const indice=bairros.findIndex(x=>x.name===bairro);
  if(indice<0||(atual.bairro&&atual.bairro!==bairro))return null;
  if(atual.rua.trim()&&atual.rua.trim()!==nomeRua)return null;
  return {indice:String(indice),sugestao:{bairro,rua:nomeRua},preencherRua:!atual.rua.trim()&&nomeRua?nomeRua:null};
}

// Renovar a rua sugerida pelo mapa não pode apagar o que a pessoa digitou.
export function ruaDepoisDeAjustarPino(atual:string, anterior:string|undefined, sugerida:string): string | null {
  return sugerida && (!atual.trim() || (!!anterior && atual.trim() === anterior)) ? sugerida : null;
}
