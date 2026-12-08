export type Coordenada = { lat: number; lon: number };
export type Pixel = {x: number; y: number};
export type SensorGps = Coordenada & { accuracy: number; at: number; heading?: number | null; speed?: number | null };
export function routeForwardBearing(origin: Coordenada, path: Coordenada[]): number | null;
export function rumoDeNavegacao(): {observe(fix: SensorGps): void; bearing(fallback: number | null, compass: number | null): number | null; reset(): void};
export function mapaDestino(options: {
  surface: HTMLElement; tiles: HTMLElement; onChange(p: Coordenada): void; onPan(): void; onCoverage(ok: boolean, settled: boolean): void;
  onDraw(project: (p: Coordenada) => Pixel, posicao: Coordenada | null, camera: {center: Coordenada; zoom: number; bearing: number}): void; liveMotion?: boolean; continuous?: boolean; smoothZoom?: boolean;
}): {
  track(p: Coordenada | null): void; focusNavigation(p: Coordenada, options?: {anchorY: number}): void;
  followPosition(p: Coordenada): void; guideRoute(path: Coordenada[] | null, fallback: number | null): void; redraw(): void; retry(): void; destroy(): void;
};
