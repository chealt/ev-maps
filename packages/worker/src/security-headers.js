// The security headers every response gets: no framing (so a page, the admin
// pages especially, can't be clickjacked) and no MIME sniffing. The static
// files have the same in packages/app/public/_headers, as Cloudflare serves
// them without the Worker when no route asks for it first.
const SECURITY_HEADERS = {
  "content-security-policy": "frame-ancestors 'none'",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
};

// The response with the security headers, keeping its status and body.
const withSecurityHeaders = (response) => {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    headers.set(name, value);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
};

export { SECURITY_HEADERS, withSecurityHeaders };
