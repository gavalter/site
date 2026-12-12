const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
});

const clean = (value, max = 2000) => String(value ?? "").trim().slice(0, max);
const escapeHtml = (value) => clean(value).replace(/[&<>"']/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[char]));

export async function onRequestPost({ request, env }) {
  if (!env.RESEND_API_KEY) return json({ success: false, error: "Email service is not configured." }, 503);
  let data;
  try { data = await request.json(); } catch { return json({ success: false, error: "Invalid request." }, 400); }

  const name = clean(data.name, 120);
  const email = clean(data.email, 254);
  if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return json({ success: false, error: "A name and valid email are required." }, 400);
  }

  const fields = [
    ["Reference", clean(data.reference, 80)],
    ["Name", name], ["Business email", email], ["Phone / WhatsApp", clean(data.phone, 80)],
    ["Company", clean(data.company, 160)], ["Country", clean(data.country, 100)],
    ["Industry / product", clean(data.industry, 200)], ["Packaging material", clean(data.material, 200)],
    ["Estimated daily production volume", clean(data.volume, 160)],
    ["Current coding method", clean(data.currentMethod, 200)],
    ["Product / package of interest", clean(data.interest, 200)],
    ["Additional requirements", clean(data.requirements, 3000)],
  ];
  const textBody = fields.map(([label, value]) => `${label}: ${value || "Not provided"}`).join("\n");
  const htmlBody = fields.map(([label, value]) => `<p><strong>${escapeHtml(label)}:</strong><br>${escapeHtml(value || "Not provided")}</p>`).join("");
  const recipients = (env.SALES_EMAIL || "sales@gavalter.store").split(",").map((v) => v.trim()).filter(Boolean);
  const from = env.RESEND_FROM_EMAIL;
  if (!from) return json({ success: false, error: "Set RESEND_FROM_EMAIL to a verified sender address." }, 503);

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { "Authorization": `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from,
      to: recipients,
      reply_to: email,
      subject: `GAVALTER quote enquiry${data.reference ? ` — ${clean(data.reference, 80)}` : ""}`,
      text: textBody,
      html: `<h2>New GAVALTER website enquiry</h2>${htmlBody}`,
    }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) return json({ success: false, error: "Email provider did not accept the notification." }, 502);
  return json({ success: true, id: result.id || null });
}
