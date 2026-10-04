import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";

// base relativa: funciona em qualquer repositório do GitHub Pages
export default defineConfig({
  base: "./",
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["img/logo-hero.png", "img/logo-circle.png", "img/apple-touch-icon.png"],
      manifest: {
        name: "Duo Mariel",
        short_name: "Duo Mariel",
        description: "Repertório, pedidos de música e cifras do Duo Mariel",
        lang: "pt-BR",
        display: "standalone",
        background_color: "#0b0908",
        theme_color: "#0b0908",
        icons: [
          { src: "img/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "img/icon-512.png", sizes: "512x512", type: "image/png" },
          {
            src: "img/icon-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
      workbox: {
        // pdf.js é grande; garante que entre no precache
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        runtimeCaching: [
          {
            // PDFs de cifras: uma vez abertos, ficam disponíveis offline.
            // Nome do cache com versão: bastante coisa travou/recarregou no
            // meio de um download de cifra durante os testes, e o
            // CacheFirst nunca revalida — se algum aparelho guardou uma
            // resposta incompleta/corrompida, ficaria preso nela pra
            // sempre. Trocar o nome invalida tudo o que já foi guardado,
            // forçando um download limpo em qualquer aparelho.
            urlPattern: /supabase\.co\/storage\/v1\/object\/public\/cifras\/.*/i,
            handler: "CacheFirst",
            options: {
              cacheName: "cifras-v2",
              expiration: { maxEntries: 300 },
              cacheableResponse: { statuses: [200] },
            },
          },
          {
            // Dados do repertório/agenda/vídeos: rede primeiro, cache como reserva
            urlPattern: /supabase\.co\/rest\/v1\/.*/i,
            handler: "NetworkFirst",
            options: {
              cacheName: "dados",
              networkTimeoutSeconds: 4,
              expiration: { maxEntries: 60, maxAgeSeconds: 60 * 60 * 24 * 30 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }),
  ],
});
