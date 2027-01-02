import { afterEach, describe, expect, test, vi } from "vitest";
import { baixarMidiaWhatsapp, mensagemParaBaixar } from "./baixarMidiaWhatsapp";
import { transcreverAudio } from "./transcribeAudio";

const config = { baseUrl: "https://evolution.exemplo.com", apiKey: "chave-teste", instanceName: "loja" };
const data = { key: { id: "abc", remoteJid: "x", fromMe: false }, message: { audioMessage: { seconds: 4 } }, pushName: "Cliente" };
const resposta = (corpo: unknown, status = 200) => vi.fn(async () => new Response(JSON.stringify(corpo), { status }));
afterEach(() => vi.unstubAllGlobals());

/** Imita a regra da Evolution: sem `message.message` nem `message.key`, recusa. */
const evolution = () => vi.fn(async (_url: string, init: RequestInit) => {
  const m = JSON.parse(String(init.body)).message;
  return m?.message || m?.key
    ? new Response(JSON.stringify({ base64: "QUJD", mimetype: "audio/ogg; codecs=opus" }))
    : new Response("{}", { status: 400 });
});

describe("baixarMidiaWhatsapp", () => {
  test("manda a mensagem inteira, com a identificação, e recebe o arquivo", async () => {
    const f = evolution(); vi.stubGlobal("fetch", f);
    expect(await baixarMidiaWhatsapp(config, data)).toEqual({ base64: "QUJD", mimetype: "audio/ogg; codecs=opus" });
    expect(JSON.parse(String(f.mock.calls[0][1].body))).toEqual({ message: { key: data.key, message: data.message } });
  });
  test("aceita também o evento inteiro", () => {
    expect(mensagemParaBaixar({ event: "messages.upsert", data })).toEqual(mensagemParaBaixar(data));
  });
  test.each([
    ["http_400", resposta({}, 400)],
    ["arquivo_vazio", resposta({ base64: "" })],
    ["TypeError", vi.fn(async () => { throw new TypeError("fetch failed https://segredo"); })],
  ])("diz o tipo da falha: %s", async (motivo, f) => {
    vi.stubGlobal("fetch", f); const falhou = vi.fn();
    expect(await baixarMidiaWhatsapp(config, data, falhou)).toBeNull();
    expect(falhou).toHaveBeenCalledExactlyOnceWith(motivo);
  });
  test("sem configuração ou sem identificação nem tenta", async () => {
    const f = evolution(); vi.stubGlobal("fetch", f); const falhou = vi.fn();
    await baixarMidiaWhatsapp(null, data, falhou);
    await baixarMidiaWhatsapp(config, { message: data.message }, falhou);
    expect(falhou.mock.calls).toEqual([["sem_configuracao"], ["sem_identificacao"]]);
    expect(f).not.toHaveBeenCalled();
  });
});

describe("transcreverAudio", () => {
  test("chave ou crédito recusado vira motivo; áudio sem fala não é falha", async () => {
    const falhou = vi.fn();
    vi.stubGlobal("fetch", resposta({}, 429));
    expect(await transcreverAudio("QUJD", "audio/ogg", falhou)).toBeNull();
    expect(falhou).toHaveBeenCalledExactlyOnceWith("http_429");
    vi.stubGlobal("fetch", resposta({ text: " " }));
    expect(await transcreverAudio("QUJD", "audio/ogg", falhou)).toBeNull();
    expect(falhou).toHaveBeenCalledTimes(1);
    vi.stubGlobal("fetch", resposta({ text: "quero uma pizza" }));
    expect(await transcreverAudio("QUJD", "audio/ogg", falhou)).toBe("quero uma pizza");
  });
});
