import type { Metadata } from "next";
import CampeoesClient from "./CampeoesClient";
import "./campeoes.css";

export const metadata: Metadata = { title: "Campeões · Ranking do Chefe", robots: { index: false, follow: false } };

export default function CampeoesPage() {
  // Navegação não lê nem serializa qualquer resultado, nem em prefetch.
  return <CampeoesClient />;
}
