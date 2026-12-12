export const eventosLocalizacaoCliente = ['abriu','gps_clique','gps_negado','gps_impreciso','gps_indisponivel','gps_tempo','gps_erro','mapa_abriu','mapa_arrastou','mapa_enviou','avancou'] as const;
export type EventoLocalizacaoCliente = typeof eventosLocalizacaoCliente[number];
export type ResultadoLocalizacaoServidor = 'gps_validado'|'gps_sem_area'|'gps_divisa'|'mapa_validado'|'mapa_validado_arrastando'|'mapa_rejeitado';

export type MedicaoLocalizacao = {visita:string; tentativa:number; tempo?:number; arrastou?:boolean};

export function lerMedicaoLocalizacao(valor:unknown):MedicaoLocalizacao|null{
 if(!valor||typeof valor!=='object'||Array.isArray(valor))return null;
 const v=valor as Record<string,unknown>;
 if(Object.keys(v).some(k=>!['visita','tentativa','tempo','arrastou'].includes(k))||
 typeof v.visita!=='string'||!/^\d{13}\.[a-f0-9-]{36}\.[a-zA-Z0-9_-]{43}$/.test(v.visita)||
 typeof v.tentativa!=='number'||!Number.isInteger(v.tentativa)||v.tentativa<0||v.tentativa>20||
 (v.tempo!==undefined&&(typeof v.tempo!=='number'||!Number.isInteger(v.tempo)||v.tempo<0||v.tempo>60000))||
 (v.arrastou!==undefined&&typeof v.arrastou!=='boolean'))return null;
 return v as MedicaoLocalizacao;
}
export function grupoLocalizacao(ua:string){
 if(/iPhone|iPad|iPod/i.test(ua))return /CriOS/i.test(ua)?'chrome_ios':/Safari/i.test(ua)&&!/EdgiOS|FxiOS/i.test(ua)?'safari_ios':'outro_ios';
 if(/Android/i.test(ua))return /Chrome/i.test(ua)&&!/SamsungBrowser|EdgA/i.test(ua)?'chrome_android':'outro_android';
 return 'outro';
}
