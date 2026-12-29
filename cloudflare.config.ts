// Typed Cloudflare CLI (cf) configuration for Live PC Architecture Flow
// Deployed via Workers Static Assets to https://pc.idihome.net
export default {
  worker: {
    name: "pc-architecture-live",
    compatibilityDate: "2026-12-29",
    assets: {
      notFoundHandling: "single-page-application",
    },
    domains: ["pc.idihome.net"],
    observability: {
      enabled: true,
      traces: {
        enabled: true,
      },
    },
  },
};
