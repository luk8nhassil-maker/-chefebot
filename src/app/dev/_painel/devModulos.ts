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
    {nome:'Radar de vendas',href:'/dev/radar-vendas',descricao:'Indicações e conversões pagas'},
    {nome:'Ranking de prospecção',href:'/dev/ranking-prospeccao',descricao:'Acompanhar a prospecção'},
    {nome:'Ranking de retenção',href:'/dev/ranking-retencao',descricao:'Acompanhar a retenção'},
    {nome:'Ranking 3',href:'/dev/ranking3',descricao:'Painel operacional do Ranking 3'},
    {nome:'Ranking 3 · prévia',href:'/dev/ranking3-preview',descricao:'Área de avaliação do Ranking 3'},
    {nome:'Pesquisa de preferência',href:'/dev/pesquisa-preferencia',descricao:'Consultar preferências'},
  ]},
  {nome:'Sistema',itens:[
    {nome:'IA / MCP',href:'/dev/mcp',descricao:'Ferramentas para a inteligência do sistema'},
    {nome:'Redis',href:'/dev/redis-status',descricao:'Verificar a saúde do armazenamento'},
    {nome:'Padrões e logs',href:'#diagnostico-dev',descricao:'Editar padrões e consultar últimos eventos'},
    {nome:'Acessos de teste',href:'#acessos-dev',descricao:'Ver e liberar acessos de teste'},
    {nome:'Reset operacional',href:'#reset-dev',descricao:'Área reservada de manutenção'},
  ]},
] as const;

const integracoesDev={nome:'Integrações',itens:[
  {nome:'MiroFish',href:'/dev/integracoes/mirofish',descricao:'Estado da integração de simulação'},
  {nome:'Custos de infraestrutura',href:'/dev/custos',descricao:'Consultar cobranças e estimativas'},
  {nome:'OpenCost',href:'/dev/integracoes/opencost',descricao:'Estado da integração de estimativas'},
]} as const;

export function gruposDisponiveisDev(preview=false){
  return gruposDev.map(g=>({nome:g.nome,itens:g.itens.filter(m=>preview||m.href!=='/dev/ranking3-preview')}));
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
