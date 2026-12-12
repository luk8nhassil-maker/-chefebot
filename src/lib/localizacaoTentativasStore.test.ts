import {beforeEach,expect,it,vi} from 'vitest';
const fake=vi.hoisted(()=>({eval:vi.fn(async()=>1),hgetall:vi.fn(async()=>({sessoes:6,validaram:4,gps1:1,gps2:1,gps3:1,mapa_com_arrasto:1})),zcount:vi.fn(async()=>1)}));
vi.mock('@/lib/redis',()=>({redis:fake}));
import {criarVisitaTentativas,gravarTentativa,consultarTentativas} from './localizacaoTentativasStore.server';
import {lerMedicaoLocalizacao} from './localizacaoTentativas';
beforeEach(()=>{vi.clearAllMocks();vi.stubEnv('NEXT_PUBLIC_CHEFE_GPS_CONFIRMACAO_V2','1');vi.stubEnv('AUTH_SECRET','segredo-de-teste-'.repeat(4))});

it('valida a assinatura, proíbe campos pessoais e guarda só hash, evento, tentativa, tempo e categoria de aparelho',async()=>{
 const visita=criarVisitaTentativas(),m={visita,tentativa:2,tempo:1350};
 expect(lerMedicaoLocalizacao({...m,bairro:'Centro'})).toBeNull();
 expect(await gravarTentativa({...m,visita:visita.replace(/.$/,visita.endsWith('a')?'b':'a')},'gps_validado','')).toBe(false);
 expect(await gravarTentativa({...m,tentativa:0},'gps_validado','')).toBe(false);
 expect(await gravarTentativa(m,'gps_validado','iPhone CriOS/99')).toBe(true);
 const args=(fake.eval.mock.calls as unknown as [string,string[],unknown[]][])[0][2];
 expect(args[0]).toMatch(/^[0-9a-f]{64}$/);
 expect(args.slice(1,5)).toEqual(['gps_validado',2,1350,'chrome_ios']);
 expect(JSON.stringify(args)).not.toContain(visita);
});
it('separa o fluxo recente do que ficou sem confirmação',async()=>{
 const x=await consultarTentativas(1);
 expect(x.total.gps2).toBe(1);expect(x.andamento).toBe(1);expect(x.semConfirmacao).toBe(1);
});
