import { afterEach, expect, it, vi } from "vitest";
import { emitirGpsCheckout, verificarGpsCheckout } from "./gpsCheckoutToken.server";

afterEach(()=>vi.unstubAllEnvs());
const ponto={lat:-4.2109,lng:-44.451};
const agora=1_795_000_000_000;
it("vincula GPS, ponto, bairro e prazo sem carregar as coordenadas no token",()=>{
  vi.stubEnv("AUTH_SECRET","a".repeat(32));
  const {gpsConfirmacao,gpsValidoAte}=emitirGpsCheckout(ponto,"Centro",agora)!;
  expect(gpsConfirmacao).toMatch(/^\d{13}\.[a-f0-9]{64}$/);
  expect(verificarGpsCheckout(gpsConfirmacao,ponto,"Centro",agora)).toBe(true);
  expect(verificarGpsCheckout(gpsConfirmacao,ponto,"DR",agora)).toBe(false);
  expect(verificarGpsCheckout(gpsConfirmacao,{...ponto,lng:-44.46},"Centro",agora)).toBe(false);
  expect(verificarGpsCheckout(gpsConfirmacao,ponto,"Centro",gpsValidoAte)).toBe(false);
  expect(verificarGpsCheckout(gpsConfirmacao.slice(0,-1)+"z",ponto,"Centro",agora)).toBe(false);
  vi.stubEnv("AUTH_SECRET","");
  expect(emitirGpsCheckout(ponto,"Centro",agora)).toBeNull();
  expect(verificarGpsCheckout(gpsConfirmacao,ponto,"Centro",agora)).toBe(false);
});

it("separa a confirmação do GPS da confirmação de um ponto marcado",()=>{
  vi.stubEnv("AUTH_SECRET","a".repeat(32));
  const manual=emitirGpsCheckout(ponto,"Centro",agora,"mapa")!;
  expect(verificarGpsCheckout(manual.gpsConfirmacao,ponto,"Centro",agora,"mapa")).toBe(true);
  expect(verificarGpsCheckout(manual.gpsConfirmacao,ponto,"Centro",agora,"gps")).toBe(false);
});
