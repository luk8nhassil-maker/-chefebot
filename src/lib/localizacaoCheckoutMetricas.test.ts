import { describe, expect, it } from 'vitest';
import { diaLocalizacaoCheckout, lerEventoLocalizacaoCheckout, resumirLocalizacaoCheckout } from './localizacaoCheckoutMetricas';

const visita='32e89ece-6559-4fcd-9cd1-8bda1d24e0c5';
const bit=(evento:string)=>lerEventoLocalizacaoCheckout({visita,evento})!.mascara;
describe('resumo de localização por visita',()=>{
  it('não mistura quem não tentou com quem tentou e não teve resposta',()=>{
    const r = resumirLocalizacaoCheckout({[bit('abriu')]:12,[bit('tentou')]:3});
    expect(r).toMatchObject({abriram:15,semTentar:12,tentaram:3,aguardandoGps:3,naoEncontraram:0,semConfirmar:15});
  });
  it('mede confirmação, sugestão e recuperação manual separadamente',()=>{
    const r = resumirLocalizacaoCheckout({
      [bit('negou')|bit('manual_confirmado')]:3,[bit('falhou')|bit('local_confirmado')]:4,
      [bit('sugestao_confirmada')]:2,[bit('endereco_sugerido')]:5,
    });
    expect(r).toMatchObject({abriram:14,negaramPermissao:3,falhaGps:4,naoEncontraram:3,gpsEncontrado:11,
      sugestaoExibida:7,sugestaoConfirmada:2,localConfirmado:6,recuperaramNoManual:3,semConfirmar:5});
  });
  it('recusa campos adicionais e usa o dia de Alto Alegre',()=>{
    expect(lerEventoLocalizacaoCheckout({visita,evento:'abriu',lon:0})).toBeNull();
    expect(lerEventoLocalizacaoCheckout({visita:'alguem@exemplo.com',evento:'abriu'})).toBeNull();
    expect(diaLocalizacaoCheckout(new Date('2026-12-06T02:59:00Z'))).toBe('2026-12-05');
  });
});
