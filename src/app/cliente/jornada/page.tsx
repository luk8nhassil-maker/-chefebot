import { redirect } from "next/navigation";

// Pontos, presentes e ranking saíram das telas do cliente (Brito, 2027-01-02).
// Quem ainda tem o endereço antigo salvo cai nos próprios bilhetes.
export default function PaginaEncerrada() {
  redirect("/cliente/pedidos");
}
