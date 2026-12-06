import { describe,expect,it } from 'vitest';
import { preencherEnderecoGps } from './enderecoGps';
const bairros=[{name:'Centro'},{name:'Tucum'}];
const q={status:'endereco',bairro:'Tucum',rua:'Rua São Benedito'};
describe('preenchimento do endereço por GPS',()=>{
  it('aplica rua e bairro no mesmo toque sem inventar número ou referência',()=>{
    expect(preencherEnderecoGps({rua:''},q,bairros)).toEqual({indice:'1',sugestao:{bairro:'Tucum',rua:'Rua São Benedito'},preencherRua:'Rua São Benedito'});
  });
  it('mantém rua vazia quando o sistema só encontrou o bairro',()=>{
    expect(preencherEnderecoGps({rua:''},{status:'bairro',bairro:'Tucum'},bairros)?.preencherRua).toBeNull();
  });
  it('não sobrescreve rua ou bairro e não completa com bairro de catálogo inexistente',()=>{
    expect(preencherEnderecoGps({rua:'Outra rua'},q,bairros)).toBeNull();
    expect(preencherEnderecoGps({bairro:'Centro',rua:''},q,bairros)).toBeNull();
    expect(preencherEnderecoGps({rua:''},{...q,bairro:'Outro'},bairros)).toBeNull();
    expect(preencherEnderecoGps({bairro:'Tucum',rua:'Rua São Benedito'},q,bairros)?.preencherRua).toBeNull();
    expect(preencherEnderecoGps({rua:'Outra rua'},{status:'bairro',bairro:'Tucum'},bairros)).toBeNull();
  });
});
