import { ImageResponse } from "next/og";

// Prévia larga do link (WhatsApp/Facebook): 1200x630, logo inteira no
// centro sobre fundo da marca — sem esticar, sem cortar, sem quadrado
// gigante. Nome com "-v2" faz o WhatsApp buscar a imagem nova em vez da
// prévia antiga guardada em cache.
export const runtime = "nodejs";

export async function GET() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#0a0a0a",
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="https://chefedapizza.com.br/logo-chefe-da-pizza.jpg"
          alt="Logo da Chefe da Pizza"
          width={560}
          height={560}
          style={{ objectFit: "contain" }}
        />
      </div>
    ),
    { width: 1200, height: 630 },
  );
}
