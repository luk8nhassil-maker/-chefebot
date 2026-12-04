import { createHash } from "node:crypto";

export function chaveCadastroFiscal(username: string): string {
  if (!/^[A-Za-z0-9_.-]{1,100}$/.test(username)) throw new Error("Identidade fiscal inválida.");
  return "fiscal:cadastro-dono:v1:" + createHash("sha256").update(username, "utf8").digest("hex");
}
