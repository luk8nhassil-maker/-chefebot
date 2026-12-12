import { createHmac, timingSafeEqual } from "node:crypto";
import { GPS_CHECKOUT_VALIDADE_MS } from "./gpsCheckout";

type Origem = "gps" | "mapa";
type Ponto = { lat:number; lng:number };
const segredo = () => {
  const s=process.env.AUTH_SECRET;
  return s && s.length>=32 ? s : null;
};
const assinar = (p:Ponto,bairro:string,exp:number,s:string,origem:Origem) =>
  createHmac("sha256",s).update(JSON.stringify([origem==="mapa"?"chefe:mapa-checkout:v1":"chefe:gps-checkout:v1",p.lat,p.lng,bairro.trim(),exp])).digest("hex");

export function emitirGpsCheckout(p:Ponto,bairro:string,agora=Date.now(),origem:Origem="gps") {
  const s=segredo();
  if(!s)return null;
  const gpsValidoAte=agora+GPS_CHECKOUT_VALIDADE_MS;
  return {gpsConfirmacao:`${gpsValidoAte}.${assinar(p,bairro,gpsValidoAte,s,origem)}`,gpsValidoAte};
}
export function verificarGpsCheckout(token:unknown,p:Ponto,bairro:string,agora=Date.now(),origem:Origem="gps"){
  const s=segredo();
  if(!s||typeof bairro!=="string"||typeof token!=="string"||!/^\d{13}\.[a-f0-9]{64}$/.test(token))return false;
  const [exp,mac]=token.split(".");
  const expira=Number(exp);
  return expira>agora&&expira<=agora+GPS_CHECKOUT_VALIDADE_MS&&timingSafeEqual(Buffer.from(mac),Buffer.from(assinar(p,bairro,expira,s,origem)));
}
