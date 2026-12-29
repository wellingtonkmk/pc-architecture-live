// Cloudflare CLI (cf) configuration for Live PC Architecture Flow
// Deployed to Workers + Workers Static Assets at https://pc.idihome.net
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
    { pattern: "pc.idihome.net", customDomain: true },
  ],
  observability: {
    enabled: true,
    traces: {
      enabled: true,
    },
  },
};
