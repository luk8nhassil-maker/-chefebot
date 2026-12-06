import { describe, expect, it } from 'vitest';
import { criarVisita, lerVisita } from './localizacaoCheckoutToken';
const chave='ambiente-de-testes-localizacao-segredo-ficticio';
const inicio=Date.UTC(2026,11,6,2,59);
describe('token temporário da visita',()=>{
  it('não expõe identidade e valida só no período configurado',()=>{
    const token=criarVisita(chave,inicio);
    expect(lerVisita(token,chave,inicio)?.inicio).toBe(inicio);
    expect(lerVisita(token,chave,inicio+2*60*60*1000)).toBeNull();
    expect(lerVisita(token,chave,inicio-1)).toBeNull();
    expect(lerVisita(token,'outra-chave',inicio)).toBeNull();
  });
  it('distingue visitas sem receber telefone, endereço ou identificação de pedido',()=>{
    const a=lerVisita(criarVisita(chave,inicio),chave,inicio);
    const b=lerVisita(criarVisita(chave,inicio),chave,inicio);
    expect(a?.id).not.toBe(b?.id);
    expect(Object.keys(a??{}).sort()).toEqual(['id','inicio']);
    expect(lerVisita('endereco-ou-telefone',chave,inicio)).toBeNull();
  });
});
