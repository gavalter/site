import { onRequestPost } from "./quote-notification.js";
import { handleMindChat } from "./mind-chat.js";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/quote-notification") {
      if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
      return onRequestPost({ request, env });
    }
    if (url.pathname === "/api/mind-chat") return handleMindChat({ request, env });
    // mind.gavalter.store (once the address is added in Cloudflare) opens the private Mind page.
    if (url.hostname.startsWith("mind.") && url.pathname === "/") {
      return env.ASSETS.fetch(new Request(new URL("/mind/", url), request));
    }
    return env.ASSETS.fetch(request);
  },
};
