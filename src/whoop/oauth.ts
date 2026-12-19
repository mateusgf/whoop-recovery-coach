import { config } from "../config.js";
import { store, type Tokens } from "../store.js";

const AUTH_URL = "https://api.prod.whoop.com/oauth/oauth2/auth";
const TOKEN_URL = "https://api.prod.whoop.com/oauth/oauth2/token";

// `offline` is required for Whoop to issue a refresh token.
const SCOPES = ["offline", "read:recovery", "read:cycles", "read:workout", "read:sleep", "read:profile"];

export function buildAuthorizeUrl(state: string): string {
  const url = new URL(AUTH_URL);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", config.WHOOP_CLIENT_ID);
  url.searchParams.set("redirect_uri", config.WHOOP_REDIRECT_URI);
  url.searchParams.set("scope", SCOPES.join(" "));
  url.searchParams.set("state", state); // Whoop requires >= 8 chars
  return url.toString();
}

async function requestToken(params: Record<string, string>): Promise<Tokens> {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: config.WHOOP_CLIENT_ID,
      client_secret: config.WHOOP_CLIENT_SECRET,
      ...params,
    }),
  });
  if (!res.ok) {
    throw new Error(`Whoop token request failed: ${res.status} ${await res.text()}`);
  }
  const body = (await res.json()) as { access_token: string; refresh_token: string; expires_in: number };
  const tokens: Tokens = {
    access_token: body.access_token,
    refresh_token: body.refresh_token,
    expires_at: Date.now() + body.expires_in * 1000,
  };
  await store.saveTokens(tokens);
  return tokens;
}

export function exchangeCode(code: string): Promise<Tokens> {
  return requestToken({
    grant_type: "authorization_code",
    code,
    redirect_uri: config.WHOOP_REDIRECT_URI,
  });
}

// Whoop refresh tokens are single-use, so parallel callers (e.g. /sync's Promise.all) must share
// one in-flight refresh; otherwise the losers send an already-rotated token and get a 400.
let refreshing: Promise<Tokens> | null = null;

/** Returns a valid access token, refreshing it if it expires within a minute. */
export async function getAccessToken(): Promise<string> {
  if (refreshing) return (await refreshing).access_token;

  const tokens = await store.getTokens();
  if (!tokens) throw new Error("Not connected to Whoop — visit /auth/whoop first");
  if (tokens.expires_at - Date.now() > 60_000) return tokens.access_token;

  refreshing ??= requestToken({
    grant_type: "refresh_token",
    refresh_token: tokens.refresh_token,
    scope: "offline",
  }).finally(() => {
    refreshing = null;
  });
  return (await refreshing).access_token;
}
