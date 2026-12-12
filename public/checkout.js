// Checkout button: opens the Selar link saved on the HP-WP127 product in Admin.
// If no link is saved there, the button uses the link written on the button.
document.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-checkout]");
  if (!button) return;
  event.preventDefault();
  let target = button.getAttribute("href");
  try {
    const response = await fetch("https://gknhqzlkwepvlivqqfom.supabase.co/rest/v1/products?select=selar_checkout_url&name=ilike.*WP127*&published=eq.true&selar_checkout_url=not.is.null&limit=1",
      { headers: { apikey: "sb_publishable_5VyYe8mnPIsIO4LF7WXYow__djV-4fv" }, signal: AbortSignal.timeout(6000) });
    const [product] = await response.json();
    const url = new URL(product.selar_checkout_url);
    if (url.protocol === "https:" && /(^|\.)selar\.(com|co)$/.test(url.hostname)) target = url.href;
  } catch {}
  window.location.assign(target);
});
