import type { Metadata } from "next";
import FontesLocaisPreload from "./FontesLocaisPreload";
import AssinaturaChefeBotGate from "@/components/AssinaturaChefeBotGate";
import "./fontes-locais.css";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL("https://chefedapizza.com.br"),
  title: "Chefe da Pizza — Cardápio",
  description: "Peça pelo cardápio digital.",
  openGraph: {
    type: "website",
    locale: "pt_BR",
    siteName: "Chefe da Pizza",
    title: "Chefe da Pizza — Cardápio",
    description: "Peça pelo cardápio digital.",
    url: "https://chefedapizza.com.br/cardapio",
    images: [
      {
        url: "https://chefedapizza.com.br/og-chefe-da-pizza-v2.png",
        width: 1200,
        height: 630,
        type: "image/png",
        alt: "Logo da Chefe da Pizza",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Chefe da Pizza — Cardápio",
    description: "Peça pelo cardápio digital.",
    images: ["https://chefedapizza.com.br/og-chefe-da-pizza-v2.png"],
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
            __html: process.env.NODE_ENV === "production" ? `
              if ('serviceWorker' in navigator) {
                window.addEventListener('load', function() {
                  navigator.serviceWorker.register('/sw.js', {
                    scope: '/',
                    updateViaCache: 'none'
                  }).catch(function() {});
                });
              }
            ` : `
              // Dev/local: chunks não têm hash e o SW servia chunk velho
              // (ChunkLoadError/SyntaxError ao voltar de Bilhetes p/ Início).
              // Desregistra e limpa caches antigos; produção não muda.
              if ('serviceWorker' in navigator) {
                navigator.serviceWorker.getRegistrations().then(function(regs) {
                  regs.forEach(function(r) { r.unregister(); });
                }).catch(function() {});
              }
              if ('caches' in window) {
                caches.keys().then(function(keys) {
                  keys.filter(function(k) { return k.indexOf('chefebot-') === 0; })
                    .forEach(function(k) { caches.delete(k); });
                }).catch(function() {});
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
