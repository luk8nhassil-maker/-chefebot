// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { chromeNoIOS, consumirRecargaGps, prepararRecargaGps } from "./gpsChromeIos";

afterEach(()=>sessionStorage.clear());
const cart=[{name:"Pepsi Lata",qty:1}];
const salvar=()=>sessionStorage.setItem("cf_draft",JSON.stringify({screen:"sc-delivery",delType:"delivery",cart}));
it("isola Chrome em iPhone/iPad e não muda Android ou Safari",()=>{
  expect(chromeNoIOS("Mozilla/5.0 (iPhone) CriOS/130.0")).toBe(true);
  expect(chromeNoIOS("Mozilla/5.0 (Macintosh) CriOS/130.0",5)).toBe(true);
  expect(chromeNoIOS("Mozilla/5.0 (iPhone) Version/18 Safari/604")).toBe(false);
  expect(chromeNoIOS("Mozilla/5.0 (Android) Chrome/130")).toBe(false);
});
it("reabre uma vez, sem modificar a sacola",()=>{
  salvar();
  const rascunho=sessionStorage.getItem("cf_draft");
  expect(prepararRecargaGps(sessionStorage,cart,1000,2)).toBe(true);
  expect(consumirRecargaGps(sessionStorage,1001)).toBe(2);
  expect(consumirRecargaGps(sessionStorage,1002)).toBeNull();
  expect(sessionStorage.getItem("cf_draft")).toBe(rascunho);
});
it("não permite recarga sem sacola atual salva; marcador vence",()=>{
  expect(prepararRecargaGps(sessionStorage,cart,1000)).toBe(false);
  salvar();
  expect(prepararRecargaGps(sessionStorage,[{name:"Pepsi Lata",qty:2}],1000)).toBe(false);
  expect(prepararRecargaGps(sessionStorage,cart,1000)).toBe(true);
  expect(consumirRecargaGps(sessionStorage,301000)).toBeNull();
});
