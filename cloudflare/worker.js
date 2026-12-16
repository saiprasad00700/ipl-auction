/**
 * SS AUCTION Cloudflare edge router
 *
 * Production traffic is pinned to Server 1 only.
 * Existing ssau_origin cookies are intentionally ignored so every visitor,
 * including returning visitors previously pinned to Server 2/3, reaches Server 1.
 * Firebase realtime connections remain direct to Firebase.
 */

const ORIGIN = "https://ipl-auction-ootx.onrender.com";

function makeTargetUrl(requestUrl) {
  const incoming = new URL(requestUrl);
  const target = new URL(ORIGIN);
  target.pathname = incoming.pathname;
  target.search = incoming.search;
  return target;
}

async function probeServer1() {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4000);
  try {
    const response = await fetch(ORIGIN + "/health", {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: controller.signal,
      cf: { cacheTtl: 0, cacheEverything: false },
    });
    if (!response.ok) return false;
    const body = await response.json();
    return body?.ok === true;
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
  }
}

function edgeError() {
  return new Response("SS AUCTION Server 1 is temporarily unavailable. Please refresh in a moment.", {
    status: 503,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      "Retry-After": "10",
      "X-SSAuction-Edge": "server1-unavailable",
    },
  });
}

export default {
  async fetch(request) {
    const url = new URL(request.url);

    if (url.pathname === "/__edge-health") {
      const healthy = await probeServer1();
      return Response.json({
        ok: healthy,
        service: "ss-auction-edge-router",
        activeOrigin: "server1",
        origins: {
          server1: healthy ? "healthy" : "unhealthy",
          server2: "disabled",
          server3: "disabled",
        },
        timestamp: new Date().toISOString(),
      }, {
        status: healthy ? 200 : 503,
        headers: { "Cache-Control": "no-store" },
      });
    }

    try {
      const targetUrl = makeTargetUrl(request.url);
      const headers = new Headers(request.headers);
      headers.set("X-Forwarded-Host", url.host);
      headers.set("X-Forwarded-Proto", "https");
      headers.set("X-SSAuction-Origin", "server1");

      const upstreamRequest = new Request(targetUrl.toString(), request);
      const forwardedRequest = new Request(upstreamRequest, { headers });
      const response = await fetch(forwardedRequest, {
        redirect: "manual",
        cf: { cacheEverything: false },
      });

      const responseHeaders = new Headers(response.headers);
      responseHeaders.set("X-SSAuction-Edge", "server1");
      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers: responseHeaders,
      });
    } catch {
      // Do not fail over to another server: all production traffic stays on Server 1.
      return edgeError();
    }
  },
};
