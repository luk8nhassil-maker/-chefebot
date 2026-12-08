"use client";

import Image from "next/image";
import type { ReactNode } from "react";

// Decorative artwork only. Hosts own the category button and its behavior.
export function CategoryFigure({ food, children }: { food: string; children: ReactNode }) {
  return (
    <span className={food === "bebida" ? "pilot-category-figure pilot-drink-stack" : "pilot-category-figure"}
      data-food={food} aria-hidden="true">
      {food === "bebida" ? [
        { name: "fanta-uva", position: "left" }, { name: "guarana-antarctica", position: "right" }, { name: "coca-cola", position: "front" },
      ].map(({ name, position }) => (
        <Image key={name} className="pilot-drink-mini" data-position={position} src={`/cardapio/ilustracoes/home/${name}.webp`}
          width={44} height={44} alt="" loading="lazy" decoding="async" unoptimized draggable={false} onError={(e) => { e.currentTarget.hidden = true; }} />
      )) : (
        <Image className="pilot-category-art" src={`/cardapio/ilustracoes/home/${food}.webp`} width={128} height={128}
          alt="" loading="lazy" decoding="async" unoptimized draggable={false} onError={(e) => { e.currentTarget.hidden = true; }} />
      )}
      <span className="pilot-category-fallback">{children}</span>
    </span>
  );
}
