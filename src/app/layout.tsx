import type { Metadata } from "next";
import FontesLocaisPreload from "./FontesLocaisPreload";
import AssinaturaChefeBotGate from "@/components/AssinaturaChefeBotGate";
import "./fontes-locais.css";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL("https://chefedapizza.com.br"),
  title: "ChefeBot — Chefe da Pizza",
  description: "Sistema de atendimento via WhatsApp para a Chefe da Pizza",
  openGraph: {
    type: "website",
    locale: "pt_BR",
    siteName: "Chefe da Pizza",
    title: "ChefeBot — Chefe da Pizza",
    description: "Sistema de atendimento via WhatsApp para a Chefe da Pizza",
    url: "https://chefedapizza.com.br/cardapio",
    images: [
      {
        url: "https://chefedapizza.com.br/logo-chefe-da-pizza.jpg",
        width: 1080,
        height: 1080,
        type: "image/jpeg",
        alt: "Logo da Chefe da Pizza",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "ChefeBot — Chefe da Pizza",
    description: "Sistema de atendimento via WhatsApp para a Chefe da Pizza",
    images: ["https://chefedapizza.com.br/logo-chefe-da-pizza.jpg"],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="pt-BR"
      data-theme="light"
      className="h-full antialiased"
    >
      <head>
        <FontesLocaisPreload />
        <meta name="application-name" content="ChefeBot" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
        <meta name="apple-mobile-web-app-title" content="ChefeBot" />
        <meta name="theme-color" content="#ffcd00" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover" />
        <link rel="manifest" href="/manifest.json" />
        <link rel="apple-touch-icon" href="/icon-192.png" />
        {/* Inicializa o tema ANTES da hidratação para evitar flash.
            Padrão fixo = Light. Nunca segue o tema do SO/navegador:
            só ativa Dark quando o usuário salvou explicitamente 'dark'. */}
        <script
          dangerouslySetInnerHTML={{
            __html: `
              (function(){
                try {
                  var t = localStorage.getItem('chefebot-theme');
                  document.documentElement.setAttribute('data-theme', t === 'dark' ? 'dark' : 'light');
                } catch (e) {
                  document.documentElement.setAttribute('data-theme', 'light');
                }
              })();
            `,
          }}
        />
        <script
          dangerouslySetInnerHTML={{
            __html: `
              if ('serviceWorker' in navigator) {
                window.addEventListener('load', function() {
                  navigator.serviceWorker.register('/sw.js', {
                    scope: '/',
                    updateViaCache: 'none'
                  }).catch(function() {});
                });
              }
            `,
          }}
        />
      </head>
      <body className="min-h-full flex flex-col">
        {children}
        <AssinaturaChefeBotGate />
      </body>
    </html>
  );
}
