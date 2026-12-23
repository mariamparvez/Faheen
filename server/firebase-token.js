// Verifies a Firebase ID token from Google sign-in (Faheen's Firebase project). Shared by the billing worker and the admin portal.
export class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const JWKS_URL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
const enc = new TextEncoder();
const b64url = s => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "=")), c => c.charCodeAt(0));
let jwksCache = { at: 0, keys: [] };
async function jwks(fetcher) {
  if (Date.now() - jwksCache.at < 3600000 && jwksCache.keys.length) return jwksCache.keys;
  const res = await fetcher(JWKS_URL); if (!res.ok) throw new HttpError(503, "Sign-in keys unavailable");
  jwksCache = { at: Date.now(), keys: (await res.json()).keys || [] };
  return jwksCache.keys;
}
export function resetKeyCache() { jwksCache = { at: 0, keys: [] }; }

export async function verifyIdToken(token, projectId, fetcher = fetch) {
  const parts = (token || "").split("."); if (parts.length !== 3) throw new HttpError(401, "Sign in again");
  const head = JSON.parse(new TextDecoder().decode(b64url(parts[0])));
  const claims = JSON.parse(new TextDecoder().decode(b64url(parts[1])));
  if (head.alg !== "RS256") throw new HttpError(401, "Sign in again");
  const jwk = (await jwks(fetcher)).find(k => k.kid === head.kid); if (!jwk) throw new HttpError(401, "Sign in again");
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64url(parts[2]), enc.encode(parts[0] + "." + parts[1]));
  const now = Math.floor(Date.now() / 1000);
  if (!ok || claims.aud !== projectId || claims.iss !== `https://securetoken.google.com/${projectId}` || !claims.sub
    || claims.exp <= now || claims.iat > now + 60 || claims.firebase?.sign_in_provider !== "google.com" || !claims.email_verified)
    throw new HttpError(401, "Sign in again");
  return { uid: claims.sub, email: String(claims.email || "").toLowerCase(), name: claims.name || "" };
}

