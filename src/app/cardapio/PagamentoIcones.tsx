// Ícones premium desenhados das formas de pagamento (Lucas): mesmo desenho
// nas opções de pagamento e no bilhete, pra cor + forma virarem padrão na
// cabeça do cliente. Pix = losango verde-água, dinheiro = cédula verde
// escuro, cartão = cartão âmbar com chip, misto = metade/metade.
// Traço fino arredondado e miolo suave na cor atual (currentColor):
// quem usa decide a cor, o desenho é um só.

type IconeProps = { size?: number };

function base(size: number) {
  return {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };
}

export function IconePix({ size = 20 }: IconeProps) {
  return (
    <svg {...base(size)}>
      <rect x="5.1" y="5.1" width="13.8" height="13.8" rx="3.6" transform="rotate(45 12 12)" fill="currentColor" fillOpacity=".13" />
      <path d="M12 8.2c.5 1.9 1.3 2.7 3.2 3.2-1.9.5-2.7 1.3-3.2 3.2-.5-1.9-1.3-2.7-3.2-3.2 1.9-.5 2.7-1.3 3.2-3.2Z" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function IconeDinheiro({ size = 20 }: IconeProps) {
  return (
    <svg {...base(size)}>
      <rect x="2.6" y="6" width="18.8" height="12" rx="2.6" fill="currentColor" fillOpacity=".12" />
      <circle cx="12" cy="12" r="3.1" />
      <path d="M2.6 9.2c1.5 0 2.6 1.1 2.6 2.6M21.4 14.8c-1.5 0-2.6-1.1-2.6-2.6" />
    </svg>
  );
}

export function IconeCartao({ size = 20 }: IconeProps) {
  return (
    <svg {...base(size)}>
      <rect x="2.6" y="5.4" width="18.8" height="13.2" rx="2.8" fill="currentColor" fillOpacity=".12" />
      <path d="M2.6 9.6h18.8" />
      <rect x="5.6" y="12.6" width="4.2" height="3" rx="1" />
      <path d="M14.8 14.1h3.6" />
    </svg>
  );
}

