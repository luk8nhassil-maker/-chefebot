const ABRIU = 1, TENTOU = 2, NEGOU = 4, FALHOU = 8, GPS = 16, SUGERIU = 32, CONFIRMOU_GPS = 64, CONFIRMOU_SUGESTAO = 128, MANUAL = 256, IMPRECISO=512, SEM_SUGESTAO=1024, ALTEROU=2048, PAGAMENTO=4096,
  RAPIDO=8192, LENTO=16384;

const eventos = {
  abriu: ABRIU,
  tentou: ABRIU | TENTOU,
  negou: ABRIU | TENTOU | NEGOU,
  falhou: ABRIU | TENTOU | FALHOU,
  gps_encontrado: ABRIU | TENTOU | GPS,
  endereco_sugerido: ABRIU | TENTOU | GPS | SUGERIU,
  local_confirmado: ABRIU | TENTOU | GPS | CONFIRMOU_GPS,
  sugestao_confirmada: ABRIU | TENTOU | GPS | SUGERIU | CONFIRMOU_GPS | CONFIRMOU_SUGESTAO,
  manual_confirmado: ABRIU | MANUAL,
  gps_impreciso: ABRIU | TENTOU | IMPRECISO,
  sem_sugestao: ABRIU | TENTOU | GPS | SEM_SUGESTAO,
  alterou_sugestao: ABRIU | TENTOU | GPS | SUGERIU | ALTEROU,
  avancou_pagamento: ABRIU | PAGAMENTO,
  gps_ate_3s: ABRIU | TENTOU | GPS | RAPIDO,
  gps_acima_3s: ABRIU | TENTOU | GPS | LENTO,
} as const;

export type EventoLocalizacaoCheckout = keyof typeof eventos;

export function lerEventoLocalizacaoCheckout(raw: unknown) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).length !== 2) return null;
  const { visita, evento } = raw as { visita?: unknown; evento?: unknown };
  if (typeof visita !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(visita) ||
    typeof evento !== 'string' || !Object.hasOwn(eventos, evento)) return null;
  return { visita, mascara: eventos[evento as EventoLocalizacaoCheckout] };
}

export function diaLocalizacaoCheckout(agora = new Date()) {
  return new Intl.DateTimeFormat('en-CA',{ timeZone:'America/Fortaleza',year:'numeric',month:'2-digit',day:'2-digit' }).format(agora);
}

export function resumirLocalizacaoCheckout(grupos: Record<string, unknown>) {
  const r = { abriram:0, semTentar:0, aguardandoGps:0, tentaram:0, negaramPermissao:0, falhaGps:0, naoEncontraram:0,
    gpsEncontrado:0, localConfirmado:0, sugestaoExibida:0, sugestaoConfirmada:0, seguiramManual:0, recuperaramNoManual:0, semConfirmar:0, impreciso:0, semSugestao:0, alterouSugestao:0, pagamento:0, gpsAte3s:0, gpsAcima3s:0, gpsConfirmadoExclusivo:0, manualExclusivo:0 };
  for (const [chave,valor] of Object.entries(grupos)) {
    const n=Number(valor), m=Number(chave);
    if (!Number.isSafeInteger(n) || n<=0 || !Number.isInteger(m) || m<1 || m>32767 || !(m&ABRIU)) continue;
    r.abriram+=n;
    if (!(m&TENTOU)) r.semTentar+=n; else r.tentaram+=n;
    if ((m&TENTOU) && !(m&(NEGOU|FALHOU|GPS|IMPRECISO))) r.aguardandoGps+=n;
    if (m&NEGOU) r.negaramPermissao+=n;
    if (m&FALHOU) r.falhaGps+=n;
    if ((m&(NEGOU|FALHOU|IMPRECISO)) && !(m&GPS)) r.naoEncontraram+=n;
    if (m&GPS) r.gpsEncontrado+=n;
    if (m&CONFIRMOU_GPS) r.localConfirmado+=n;
    if (m&SUGERIU) r.sugestaoExibida+=n;
    if (m&CONFIRMOU_SUGESTAO) r.sugestaoConfirmada+=n;
    if (m&MANUAL) r.seguiramManual+=n;
    if ((m&(NEGOU|FALHOU|IMPRECISO|SEM_SUGESTAO)) && (m&MANUAL) && !(m&CONFIRMOU_GPS)) r.recuperaramNoManual+=n;
    if (m&IMPRECISO) r.impreciso+=n;
    if (m&SEM_SUGESTAO) r.semSugestao+=n;
    if (m&ALTEROU) r.alterouSugestao+=n;
    if (m&PAGAMENTO) r.pagamento+=n;
    if (m&RAPIDO) r.gpsAte3s+=n; else if (m&LENTO) r.gpsAcima3s+=n;
    if(m&CONFIRMOU_GPS) r.gpsConfirmadoExclusivo+=n; else if(m&MANUAL) r.manualExclusivo+=n;
    if (!(m&(MANUAL|CONFIRMOU_GPS))) r.semConfirmar+=n;
  }
  return r;
}
