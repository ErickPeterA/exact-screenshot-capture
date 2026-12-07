import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

import { query } from "./db.server";

const GMAIL_SEND_SCOPE = "https://www.googleapis.com/auth/gmail.send";

function required(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} nao configurado.`);
  return value;
}

export function gmailRedirectUri() {
  return (
    process.env["GOOGLE_REDIRECT_URI"] ??
    `${required("PUBLIC_APP_URL").replace(/\/$/, "")}/auth/gmail/callback`
  );
}

export function createGmailAuthorizationUrl(state: string) {
  const params = new URLSearchParams({
    client_id: required("GOOGLE_CLIENT_ID"),
    redirect_uri: gmailRedirectUri(),
    response_type: "code",
    scope: `${GMAIL_SEND_SCOPE} openid email`,
    access_type: "offline",
    include_granted_scopes: "true",
    prompt: "consent",
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
}

export async function exchangeGmailAuthorizationCode(code: string) {
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: required("GOOGLE_CLIENT_ID"),
      client_secret: required("GOOGLE_CLIENT_SECRET"),
      redirect_uri: gmailRedirectUri(),
      grant_type: "authorization_code",
    }),
    signal: AbortSignal.timeout(15_000),
  });
  const payload = (await response.json().catch(() => null)) as {
    access_token?: unknown;
    refresh_token?: unknown;
    id_token?: unknown;
    error_description?: unknown;
  } | null;
  if (
    !response.ok ||
    typeof payload?.access_token !== "string" ||
    typeof payload.refresh_token !== "string" ||
    typeof payload.id_token !== "string"
  ) {
    throw new Error(
      typeof payload?.error_description === "string"
        ? payload.error_description
        : "Google nao retornou um refresh token.",
    );
  }
  const identity = parseGoogleIdentity(payload.id_token);
  if (typeof identity.email !== "string" || !identity.email.includes("@")) {
    throw new Error("Google nao confirmou o e-mail da conta remetente.");
  }
  await query(
    `INSERT INTO journey_gmail_credentials (id,refresh_token_encrypted,sender_email,connected_at,updated_at)
     VALUES (1,$1,$2,now(),now())
     ON CONFLICT (id) DO UPDATE SET refresh_token_encrypted=EXCLUDED.refresh_token_encrypted,
       sender_email=EXCLUDED.sender_email,connected_at=now(),updated_at=now()`,
    [encrypt(payload.refresh_token), identity.email.toLowerCase()],
  );
}

function parseGoogleIdentity(idToken: string): { email?: unknown } {
  try {
    const payload = idToken.split(".")[1];
    return payload
      ? (JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
          email?: unknown;
        })
      : {};
  } catch {
    return {};
  }
}

export async function getGmailAccessToken() {
  const { rows } = await query<{ refresh_token_encrypted: string; sender_email: string }>(
    "SELECT refresh_token_encrypted,sender_email FROM journey_gmail_credentials WHERE id=1",
  );
  const credential = rows[0];
  if (!credential) throw new Error("Conta remetente Gmail ainda nao conectada.");
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: required("GOOGLE_CLIENT_ID"),
      client_secret: required("GOOGLE_CLIENT_SECRET"),
      refresh_token: decrypt(credential.refresh_token_encrypted),
      grant_type: "refresh_token",
    }),
    signal: AbortSignal.timeout(15_000),
  });
  const payload = (await response.json().catch(() => null)) as {
    access_token?: unknown;
    error_description?: unknown;
  } | null;
  if (!response.ok || typeof payload?.access_token !== "string") {
    throw new Error(
      typeof payload?.error_description === "string"
        ? payload.error_description
        : "Falha ao renovar acesso ao Gmail.",
    );
  }
  return { accessToken: payload.access_token, senderEmail: credential.sender_email };
}

function encryptionKey() {
  const key = Buffer.from(required("GOOGLE_GMAIL_TOKEN_ENCRYPTION_KEY"), "base64");
  if (key.length !== 32)
    throw new Error("GOOGLE_GMAIL_TOKEN_ENCRYPTION_KEY deve conter 32 bytes em base64.");
  return key;
}

function encrypt(value: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), ciphertext].map((part) => part.toString("base64url")).join(".");
}

function decrypt(value: string) {
  const [ivEncoded, tagEncoded, ciphertextEncoded] = value.split(".");
  if (!ivEncoded || !tagEncoded || !ciphertextEncoded) throw new Error("Token Gmail invalido.");
  const decipher = createDecipheriv(
    "aes-256-gcm",
    encryptionKey(),
    Buffer.from(ivEncoded, "base64url"),
  );
  decipher.setAuthTag(Buffer.from(tagEncoded, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(ciphertextEncoded, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}
