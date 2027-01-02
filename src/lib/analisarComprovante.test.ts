import { beforeEach, expect, test, vi } from "vitest";
const { criar } = vi.hoisted(() => ({ criar: vi.fn() }));
vi.mock("@anthropic-ai/sdk", () => ({ default: class { messages = { create: criar }; } }));
import { analisarComprovantePix } from "./analisarComprovante";

const ler = () => analisarComprovantePix("QUJD", "image/jpeg", 52, "chave", "Loja");
const texto = (text: string) => criar.mockResolvedValue({ content: [{ type: "text", text }] });
beforeEach(() => { criar.mockReset(); });

test("lê o JSON mesmo com comentário em volta", async () => {
  texto('Aqui está:\n```json\n{"valor": 52, "beneficiario": "Loja", "valido": true, "motivo": "aprovado"}\n```\nEspero ter ajudado.');
  expect(await ler()).toMatchObject({ valido: true, valorEncontrado: 52, beneficiario: "Loja" });
  expect((await ler()).falha).toBeUndefined();
});
test("resposta cortada ou serviço recusado nunca aprova e diz o motivo", async () => {
  texto('{"valor": 52, "chave": "abc');
  expect(await ler()).toMatchObject({ valido: false, motivo: "erro_leitura", falha: "resposta_invalida" });
  criar.mockImplementation(async () => { throw Object.assign(new Error("x"), { status: 401 }); });
  expect(await ler()).toMatchObject({ valido: false, valorEncontrado: null, falha: "http_401" });
});
