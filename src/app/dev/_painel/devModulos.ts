export const gruposDev=[
  {nome:'Localização',itens:[
    {nome:'Mapa colaborativo',href:'/dev/analytics/mapa-colaborativo',descricao:'Nomes de rua que os clientes sugeriram, para conferir'},
    {nome:'Analytics de localização',href:'/dev/analytics/localizacao',descricao:'Os clientes conseguem marcar o lugar da entrega?'},
    {nome:'Jornada dos usuários',href:'/dev/monitoramento-usuarios',descricao:'O que um cliente fez no site e onde parou'},
  ]},
  {nome:'Operação',itens:[
    {nome:'Central WhatsApp',href:'/dev/whatsapp/monitoramento',descricao:'Está tudo bem? Fila, falhas e conexão'},
    {nome:'Entrega WhatsApp',href:'/dev/entrega-whatsapp',descricao:'Mensagens do robô que chegaram, por Android e iPhone'},
    {nome:'Fila WhatsApp',href:'/dev/whatsapp-inbox',descricao:'O robô está lendo as mensagens dos clientes?'},
    {nome:'WhatsApp técnico',href:'/dev/whatsapp',descricao:'Conexão e teste de verdade no celular'},
    {nome:'Pix',href:'/dev/pix',descricao:'Quantos pagaram e quem confirmou'},
    {nome:'Bloqueio do plano',href:'/dev/assinatura-bloqueio',descricao:'Travar ou liberar a loja para cobrar o plano'},
    {nome:'Painel administrativo',href:'/admin',descricao:'Pedidos, vendas, cardápio e configurações da loja'},
  ]},
  {nome:'Crescimento',itens:[
    {nome:'Radar de vendas',href:'/dev/radar-vendas',descricao:'Pizzarias indicadas e quais viraram clientes pagantes'},
    {nome:'Ranking de prospecção',href:'/dev/ranking-prospeccao',descricao:'Exemplo com dados inventados'},
    {nome:'Ranking de retenção',href:'/dev/ranking-retencao',descricao:'Exemplo com dados inventados'},
    {nome:'Ranking 3',href:'/dev/ranking3',descricao:'Conferir o ranking dos clientes. Tela técnica'},
    {nome:'Ranking 3 · prévia',href:'/dev/ranking3-preview',descricao:'Exemplo com dados inventados'},
    {nome:'Pesquisa de preferência',href:'/dev/pesquisa-preferencia',descricao:'Clientes que estão comprando menos. Não envia mensagem'},
  ]},
  {nome:'Sistema',itens:[
    {nome:'IA / MCP',href:'/dev/mcp',descricao:'O robô está entendendo os clientes? Tela técnica'},
    {nome:'Redis',href:'/dev/redis-status',descricao:'A memória do sistema, onde ficam os pedidos. Tela técnica'},
    {nome:'Erros do sistema',href:'#erros-dev',descricao:'O que deu errado nos últimos 7 dias'},
    {nome:'O que o robô aprendeu',href:'#diagnostico-dev',descricao:'Ver e corrigir o que ele entende de cada frase'},
    {nome:'Acessos de teste',href:'#acessos-dev',descricao:'Logins criados para outras pizzarias'},
    {nome:'Apagar pedidos e conversas',href:'#reset-dev',descricao:'Limpa tudo e não tem volta. Pede senha'},
  ]},
] as const;

// Estas páginas só abrem no ambiente de teste: na loja dariam "não encontrada".
const SO_NA_PREVIA=new Set<string>(['/dev/ranking3-preview','/dev/ranking-prospeccao','/dev/ranking-retencao']);

const integracoesDev={nome:'Integrações',itens:[
  {nome:'MiroFish',href:'/dev/integracoes/mirofish',descricao:'Simulação de cenários. Ainda não está ligado'},
  {nome:'Custos de infraestrutura',href:'/dev/custos',descricao:'Quanto custa manter o sistema no ar'},
  {nome:'OpenCost',href:'/dev/integracoes/opencost',descricao:'Estimativa de gastos. Ainda não está ligado'},
]} as const;

export function gruposDisponiveisDev(preview=false){
  return gruposDev.map(g=>({nome:g.nome,itens:g.itens.filter(m=>preview||!SO_NA_PREVIA.has(m.href))}));
}

export function navegacaoDev(preview=false){
  return [...gruposDisponiveisDev(preview),integracoesDev];
}

const normalizar=(v:string)=>v.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu,' ').trim();
export function buscarFerramentasDev(busca:string,preview=false){
  const termo=normalizar(busca);
  if(!termo)return [];
  return navegacaoDev(preview).flatMap(({itens})=>[...itens])
    .filter(m=>normalizar(m.nome+' '+m.descricao).includes(termo));
}
