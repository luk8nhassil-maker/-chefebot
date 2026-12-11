import { renderToStaticMarkup } from 'react-dom/server';
import { describe,expect,it,vi } from 'vitest';
import { chaveContribuicao,resumirMapa } from '@/lib/mapaColaborativo';

const { ler }=vi.hoisted(()=>({ler:vi.fn()}));
vi.mock('next/headers',()=>({cookies:async()=>({get:()=>({value:'sessao-ficticia'})})}));
vi.mock('@/lib/auth',()=>({verifyToken:async()=>({role:'dev'})}));
vi.mock('@/lib/mapaColaborativoToken',()=>({mapaColaborativoAtivo:()=>true}));
vi.mock('@/lib/mapaColaborativoStore',()=>({lerColaboracoes:ler}));
import MapaColaborativoDev from './page';

describe('mapa colaborativo no Dev',()=>{
  it('mostra uma contribuição isolada como região ampla e não libera o nome para revisão',async()=>{
    const chave=chaveContribuicao({bairro:'Bairro Fictício',x:87,y:85},'Rua Inventada');
    ler.mockResolvedValue(resumirMapa(new Map([[chave,1]]),new Set(),new Set()));
    const html=renderToStaticMarkup(await MapaColaborativoDev({searchParams:Promise.resolve({})}));
    expect(html).toContain('1 contribuição na região aproximada');
    expect(html).toContain('stroke-dasharray="6 4"');
    expect(html).toContain('color:var(--dev-text, #E1F2FA)');
    expect(html).toContain('Um bloco pode atravessar mais de um bairro');
    expect(html).toContain('Nenhum trecho tem sugestões suficientes');
    expect(html).not.toContain('Rua Inventada');
    expect(html).not.toContain('Confirmar nome');
  });

  it('não desenha região alguma quando ainda não chegou contribuição',async()=>{
    ler.mockResolvedValue(resumirMapa(new Map(),new Set(),new Set()));
    const html=renderToStaticMarkup(await MapaColaborativoDev({searchParams:Promise.resolve({})}));
    expect(html).toContain('Nenhuma contribuição recebida');
    expect(html).not.toContain('stroke-dasharray="6 4"');
  });
});
