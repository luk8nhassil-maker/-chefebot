import type { RotaEntrega } from "../trajetoEntrega";
import type { Coordenada } from "./mapa.mjs";
export type Manobra = { title: string; detail: string; distance?: string; direction?: "left" | "right"; meters?: number; corner?: [number, number]; speech?: string };
export function pilotGuidance(route: RotaEntrega, accuracy: number, origin?: Coordenada): Manobra;
export function pilotVoice(button: HTMLButtonElement, options?: {host?: Window & typeof globalThis; onUnavailable?: () => void; onToggle?: () => void; now?: () => number}):
  {update(step: Manobra | null): void; suspend(): void; reset(): void; close(): void};
