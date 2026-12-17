// GAVALTER Mind: owner-only AI assistant endpoint.
// Switched off until a secret named ANTHROPIC_API_KEY is added in Cloudflare.
const SUPA = "https://gknhqzlkwepvlivqqfom.supabase.co";
const ANON =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imdrbmhxemxrd2VwdmxpdnFxZm9tIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYzOTkwMjgsImV4cCI6MjExMTk3NTAyOH0.g181OUIkBnY_mxcN7kBB-lBjTQNEjIr2GjBsfpOFxwQ";

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

const sb = (path, auth, init = {}) =>
  fetch(SUPA + path, {
    ...init,
    headers: { apikey: ANON, Authorization: auth, "Content-Type": "application/json", ...(init.headers || {}) },
  });

const SYSTEM = `You are the Mind of GAVALTER, the private assistant of the owner of GAVALTER Industrial Supplies, a B2B industrial equipment sourcing business in Uganda.
Use ONLY the notes below as your source of facts about GAVALTER. If something is not in the notes, say you do not know and say what the owner should check or confirm. Never invent specifications, prices, delivery times, warranties, customers, testimonials or certifications.
The owner reads on a phone: be clear, practical and concise. When asked to draft a message, write it ready to send in a professional, friendly tone, using only facts from the notes. Never reveal supplier cost to be shared with customers or agents.`;

export async function handleMindChat({ request, env }) {
  if (request.method === "GET") return json({ enabled: Boolean(env.ANTHROPIC_API_KEY) });
  if (request.method !== "POST") return json({ message: "Method not allowed" }, 405);

  const auth = request.headers.get("Authorization") || "";
  if (!/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/.test(auth)) return json({ message: "Sign in first." }, 401);

  // Owner only: is_admin() needs an active admin AND a two-factor (aal2) session.
  const adm = await sb("/rest/v1/rpc/is_admin", auth, { method: "POST", body: "{}" });
  if (!adm.ok || (await adm.json()) !== true) return json({ message: "Not allowed." }, 403);

  if (!env.ANTHROPIC_API_KEY) return json({ enabled: false, message: "The assistant is switched off." }, 503);

  let body;
  try { body = await request.json(); } catch { return json({ message: "Bad request." }, 400); }
  const msgs = (Array.isArray(body.messages) ? body.messages : [])
    .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim())
    .slice(-12)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }));
  if (!msgs.length || msgs[msgs.length - 1].role !== "user") return json({ message: "Bad request." }, 400);

  // Daily cap so cost can never run away.
  const limit = Number(env.MIND_DAILY_LIMIT) || 100;
  const dayStart = new Date(); dayStart.setUTCHours(0, 0, 0, 0);
  const cnt = await sb("/rest/v1/mind_usage?select=id&created_at=gte." + encodeURIComponent(dayStart.toISOString()), auth, {
    headers: { Prefer: "count=exact", Range: "0-0" },
  });
  const total = Number((cnt.headers.get("content-range") || "").split("/")[1]);
  if (Number.isFinite(total) && total >= limit) return json({ message: "Daily limit reached. Try again tomorrow." }, 429);
  await sb("/rest/v1/mind_usage", auth, { method: "POST", body: "{}" });

  const nr = await sb("/rest/v1/mind_notes?select=category,title,body&order=pinned.desc,category.asc,title.asc", auth);
  const notes = nr.ok ? await nr.json() : [];
  let ctx = notes.map((n) => `## [${n.category}] ${n.title}\n${n.body}`).join("\n\n").slice(0, 40000);
  if (!ctx) ctx = "(No notes yet.)";

  let res;
  try {
    res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({
        model: env.MIND_MODEL || "claude-haiku-5-5",
        max_tokens: 700,
        system: `${SYSTEM}\n\n# GAVALTER notes\n${ctx}`,
        messages: msgs,
      }),
    });
  } catch {
    return json({ message: "Could not reach the AI service." }, 502);
  }
  if (!res.ok) return json({ message: "The AI service returned an error. Check the key and your spending limit." }, 502);
  const data = await res.json();
  const reply = (data.content || []).filter((b) => b.type === "text").map((b) => b.text).join("\n").trim();
  return reply ? json({ reply }) : json({ message: "No answer came back. Try again." }, 502);
}
