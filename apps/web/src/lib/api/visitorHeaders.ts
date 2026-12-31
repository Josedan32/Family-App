/**
 * Tells the API who is asking, so it counts attempts per visitor: to it, every
 * request comes from this server. Built only from `x-real-ip`, which the host
 * writes itself, and never from what the browser says about its address.
 *
 * Server only: the secret is what makes the API believe the address.
 */
export function visitorHeaders(incoming: Headers): Record<string, string> {
  const secret = process.env.WEB_PROXY_SECRET;
  const address = incoming.get("x-real-ip");
  if (!secret || !address) return {};
  return { "X-Client-IP": address, "X-Proxy-Secret": secret };
}
