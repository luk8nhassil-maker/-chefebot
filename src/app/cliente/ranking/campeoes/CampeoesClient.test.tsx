import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HistoricoCampeoes } from "./CampeoesClient";

describe("tela Campeões sem dados reais", () => {
  it("não mostra ganhador de demonstração ou convite Story enquanto carrega ou sem login", () => {
    for (const tipo of ["carregando", "login"] as const) {
      const html = renderToStaticMarkup(<HistoricoCampeoes estado={{ tipo }} tentar={() => {}} />);
      expect(html).not.toMatch(/Campeão anônimo|Story/);
      expect(html).toMatch(tipo === "login" ? /Entrar na minha conta/ : /Carregando campeões/);
    }
  });
  it("distingue erro, vazio e lista com campeões confirmados", () => {
    expect(renderToStaticMarkup(<HistoricoCampeoes estado={{ tipo: "erro" }} tentar={() => {}} />)).toMatch(/Tentar de novo/);
    expect(renderToStaticMarkup(<HistoricoCampeoes estado={{ tipo: "pronto", campeoes: [] }} tentar={() => {}} />)).toMatch(/Ainda não há campeões/);
    const html = renderToStaticMarkup(<HistoricoCampeoes estado={{ tipo: "pronto", campeoes: [{ temporada: 2, fim: "2026-12-01T06:00:00Z", pontos: 3 }] }} tentar={() => {}} />);
    expect(html).toMatch(/Campeão anônimo/);
    expect(html).toMatch(/3 estrelas/);
  });
});
