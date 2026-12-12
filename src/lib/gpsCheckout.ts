// Flag separada do pino manual; ativar com o respectivo servidor na loja oficial.
export const gpsCheckoutObrigatorio = () => process.env.NEXT_PUBLIC_CHEFE_GPS_CONFIRMACAO_V2 === "1";
export const GPS_CHECKOUT_VALIDADE_MS = 15 * 60_000;
export const GPS_CHECKOUT_REPETIR = "Confirme o endereço no mapa ou use sua localização para continuar.";
