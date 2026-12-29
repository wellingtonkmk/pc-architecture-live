// Cloudflare CLI (cf) configuration for Live PC Architecture Flow
// Deployed to Workers + Workers Static Assets at https://idihome.net
export default {
  name: "pc-architecture-live",
  main: "worker/index.js",
  compatibilityDate: "2026-12-29",
  assets: {
    directory: "./web",
    binding: "ASSETS",
    notFoundHandling: "single-page-application",
  },
  routes: [
    { pattern: "idihome.net", customDomain: true },
    { pattern: "www.idihome.net", customDomain: true },
  ],
  observability: {
    enabled: true,
    traces: {
      enabled: true,
    },
  },
};
