import { onRequestPost } from "./quote-notification.js";

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname === "/api/quote-notification") {
      if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
      return onRequestPost({ request, env });
    }
    return env.ASSETS.fetch(request);
  },
};
