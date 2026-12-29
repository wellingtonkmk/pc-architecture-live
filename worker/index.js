// Optional thin Cloudflare Worker wrapper (cloudflare.config.ts currently deploys ./web static assets directly via web/_headers).
// Zero user telemetry ever touches Cloudflare (strictly localhost-only collector design).
export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/ping") {
      return new Response(
        JSON.stringify({
          ok: true,
          app: "pc-architecture-live",
          mode: "localhost-only",
          hint: "Run the Windows/Linux/macOS local agent on 127.0.0.1:8765 to stream your PC's own live metrics.",
        }),
        {
          status: 200,
          headers: {
            "content-type": "application/json; charset=utf-8",
            "cache-control": "no-store",
            "x-content-type-options": "nosniff",
          },
        }
      );
    }

    const res = await env.ASSETS.fetch(request);
    const headers = new Headers(res.headers);
    headers.set("content-security-policy", "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self' http://127.0.0.1:8765; object-src 'none'; base-uri 'self'; frame-ancestors 'self'");
    headers.set("x-content-type-options", "nosniff");
    headers.set("referrer-policy", "strict-origin-when-cross-origin");
    headers.set("x-frame-options", "SAMEORIGIN");
    headers.set("permissions-policy", "camera=(), microphone=(), geolocation=()");

    if (url.pathname === "/sw.js" || url.pathname === "/" || url.pathname.endsWith(".html")) {
      headers.set("cache-control", "no-cache");
    } else if (url.pathname.startsWith("/icons/")) {
      headers.set("cache-control", "public, max-age=86400");
    }

    return new Response(res.body, {
      status: res.status,
      statusText: res.statusText,
      headers,
    });
  },
};
