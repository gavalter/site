const API = "https://gknhqzlkwepvlivqqfom.supabase.co/auth/v1";
const KEY = "sb_publishable_5VyYe8mnPIsIO4LF7WXYow__djV-4fv";
const $ = (id) => document.getElementById(id);
const say = (text) => { $("message").textContent = text; };
const hash = new URLSearchParams(location.hash.slice(1));
let token = hash.get("access_token");
let factor = null;

async function call(path, method, body) {
  const headers = { apikey: KEY, "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(API + path, { method, headers, body: body && JSON.stringify(body) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.msg || data.error_description || data.message || "Something went wrong.");
  return data;
}

function onSubmit(id, work) {
  $(id).addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = event.target.querySelector("button");
    button.disabled = true;
    say("Please wait…");
    try { await work(); } catch (error) { say(error.message); }
    button.disabled = false;
  });
}

onSubmit("request", async () => {
  await call(`/recover?redirect_to=${encodeURIComponent(location.origin + "/reset-password")}`, "POST", { email: $("email").value.trim() });
  say("If that email has an account, a reset link is on its way. Open it on this device.");
});

onSubmit("update", async () => {
  if (factor) {
    const challenge = await call(`/factors/${factor}/challenge`, "POST", {});
    const verified = await call(`/factors/${factor}/verify`, "POST", { challenge_id: challenge.id, code: $("code").value.trim() });
    token = verified.access_token;
    factor = null;
    $("code").hidden = true;
    $("code").required = false;
  }
  await call("/user", "PUT", { password: $("password").value });
  $("update").hidden = true;
  say("Password changed. You can now log in.");
});

if (hash.get("error_description")) say(hash.get("error_description") + ". Request a new link.");
if (token) {
  history.replaceState(null, "", location.pathname);
  $("request").hidden = true;
  $("update").hidden = false;
  call("/user", "GET").then((user) => {
    const totp = (user.factors || []).find((f) => f.factor_type === "totp" && f.status === "verified");
    if (totp) { factor = totp.id; $("code").hidden = false; $("code").required = true; }
  }).catch((error) => say(error.message));
}
