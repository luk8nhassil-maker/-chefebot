import { useId } from "react";

// Mesma paleta das embalagens já usadas no cardápio. São ilustrações,
// não fotografia da embalagem que o fornecedor tem em estoque.
const PALETAS = {
  "guarana-antarctica-original": ["#238452", "#a3d288", "#7e4b29", "GUARANÁ"],
  "guarana-antarctica-zero": ["#344442", "#adbd9a", "#304738", "ZERO"],
  pepsi: ["#2767c0", "#8eb6f2", "#59403a", "PEPSI"],
  "coca-cola": ["#dc343c", "#ff9290", "#57302b", "COCA-COLA"],
  jesus: ["#d94484", "#ffd5e8", "#df527e", "JESUS"],
  "fanta-laranja": ["#d34f09", "#ffdb7c", "#ed8e2e", "FANTA"],
  "fanta-uva": ["#8052be", "#c9a8fa", "#592e7c", "FANTA"],
  kuat: ["#527b2a", "#d3df90", "#705032", "KUAT"],
  refrigerante: ["#587575", "#c8e2d3", "#91734d", "REFRI"],
} as const;

const EMBALAGENS = {
  "2-l": { ml: 2000, escalaX: 1.23, escalaY: 1.13 },
  "1-5-l": { ml: 1500, escalaX: 1.13, escalaY: 1.06 },
  "1-l": { ml: 1000, escalaX: 1, escalaY: 1 },
  "600-ml": { ml: 600, escalaX: .85, escalaY: .87 },
  "350-ml-lata": { ml: 350, escalaX: 1, escalaY: 1 },
} as const;

export function identificarArteBebidaSemCadastro(id: string) {
  const volume = (Object.keys(EMBALAGENS) as (keyof typeof EMBALAGENS)[]).find(v => id.endsWith("-" + v));
  if (!volume) return null;
  const marca = id.slice(0, -(volume.length + 1));
  if (!Object.hasOwn(PALETAS, marca)) return null;
  return { ...EMBALAGENS[volume], marca: marca as keyof typeof PALETAS, lata: volume === "350-ml-lata" };
}

export function ArteBebidaSemCadastro({ varianteId }: { varianteId: string }) {
  const uid = useId();
  const arte = identificarArteBebidaSemCadastro(varianteId);
  if (!arte) return null;
  const [rotulo, brilho, liquido, nome] = PALETAS[arte.marca];
  const corpo = arte.lata
    ? "M23 20 Q36 17 49 20 L50 57 Q50 63 36 64 Q22 63 22 57 Z"
    : "M32 12 H40 L40 18 C40 21 46 23 47 28 Q48 32 47 39 L46 46 Q47 54 47 58 Q47 63 42 63 L30 63 Q25 63 25 58 Q25 53 26 46 L25 39 Q24 31 25 28 C26 23 32 21 32 18 Z";
  const yRotulo = arte.lata ? 26 : 32;

  return (
    <svg aria-hidden="true" focusable="false" className="pilot-bebida-arte-interna" viewBox="0 0 72 72"
      width={44} height={44} data-volume={arte.ml} data-variante={arte.marca}>
      <defs>
        <radialGradient id={uid + "-sombra"}>
          <stop stopColor="#251417" stopOpacity=".32" />
          <stop offset="1" stopColor="#251417" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={uid + "-liquido"}>
          <stop stopColor="#2f2527" /><stop offset=".19" stopColor={liquido} /><stop offset=".34" stopColor={brilho} />
          <stop offset=".56" stopColor={liquido} /><stop offset=".85" stopColor={liquido} /><stop offset="1" stopColor="#34292b" />
        </linearGradient>
        <linearGradient id={uid + "-rotulo"}>
          <stop stopColor="#222428" /><stop offset=".18" stopColor={rotulo} /><stop offset=".32" stopColor={brilho} />
          <stop offset=".49" stopColor={rotulo} /><stop offset=".85" stopColor={rotulo} /><stop offset="1" stopColor="#282529" />
        </linearGradient>
        <clipPath id={uid + "-corpo"}><path d={corpo} /></clipPath>
      </defs>
      <ellipse cx="36" cy="65" rx={16 * arte.escalaX} ry="4.8" fill={`url(#${uid}-sombra)`} />
      <g transform={`translate(36 62) scale(${arte.escalaX} ${arte.escalaY}) translate(-36 -62)`}>
        <path d={corpo} fill={arte.lata ? `url(#${uid}-rotulo)` : `url(#${uid}-liquido)`} stroke="#332c30" strokeOpacity=".24" strokeWidth=".7" />
        <g clipPath={`url(#${uid}-corpo)`}>
          <rect x="21" y={yRotulo} width="30" height="18" fill={`url(#${uid}-rotulo)`} />
          <path d={`M20 ${yRotulo + 14} Q36 ${yRotulo + 23} 52 ${yRotulo + 8}`} fill="none" stroke={brilho} strokeOpacity=".7" strokeWidth="1.2" />
          <text x="36" y={yRotulo + 10} textAnchor="middle" fill="#fff" fontFamily="sans-serif" fontWeight="800"
            fontSize={nome.length > 7 ? 3.2 : 4.4} stroke="#29212b" strokeWidth=".6" paintOrder="stroke">{nome}</text>
        </g>
        {arte.lata ? <>
          <ellipse cx="36" cy="20" rx="13" ry="3.5" fill="#c5c7c9" />
          <ellipse cx="36" cy="19.6" rx="10.7" ry="2.5" fill="none" stroke="#787e83" />
          <ellipse cx="36" cy="19.4" rx="2.7" ry="1" fill="#757b84" />
          <path d="M23 58 Q36 63 49 58" stroke="#e4e4df" strokeOpacity=".7" fill="none" />
        </> : <>
          <path d="M30 11 Q30 9 32 9 H40 Q42 9 42 11 V15 H30 Z" fill={`url(#${uid}-rotulo)`} />
          <path d="M32 11v2.5m2.7-2.5v2.5m2.7-2.5v2.5m2.7-2.5v2.5" stroke="#fff" strokeOpacity=".46" strokeWidth=".55" />
          <path d="M30 24 Q28 26 28 32 M29 51 L28 57 Q29 60 32 60" stroke="#fff" strokeOpacity=".38" fill="none" strokeLinecap="round" />
        </>}
      </g>
    </svg>
  );
}
