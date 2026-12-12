import { expect, it } from "vitest";
import { chromeNoIOS, lerRetomadaGps } from "./gpsChromeIos";

it("isola Chrome em iPhone/iPad e não muda Android ou Safari",()=>{
  expect(chromeNoIOS("Mozilla/5.0 (iPhone) CriOS/130.0")).toBe(true);
  expect(chromeNoIOS("Mozilla/5.0 (Macintosh) CriOS/130.0",5)).toBe(true);
  expect(chromeNoIOS("Mozilla/5.0 (iPhone) Version/18 Safari/604")).toBe(false);
  expect(chromeNoIOS("Mozilla/5.0 (Android) Chrome/130")).toBe(false);
});
it("preserva somente a etapa e o contador recente, nunca uma confirmação",()=>{
  const salvo={em:1000,repeticoes:2,aviso:"repetir"};
  expect(lerRetomadaGps(salvo,1001)).toEqual(salvo);
  expect(lerRetomadaGps({...salvo,aviso:"confirmado"},1001)).toBeNull();
  expect(lerRetomadaGps({...salvo,repeticoes:9},1001)).toBeNull();
  expect(lerRetomadaGps(salvo,30*60_000+1000)).toBeNull();
});
