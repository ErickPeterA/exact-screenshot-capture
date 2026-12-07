import "./lib/error-capture";

import { randomBytes, timingSafeEqual } from "node:crypto";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";
import { query } from "./lib/db.server";
import { safeJourneyAdminNext } from "./lib/journey-admin-next";
import { startJourneyInviteExpirationWorker } from "./lib/journey-invite-expiration.server";
import { startJourneyEventOutboxWorker } from "./lib/journey-events.server";
import { startJourneyResultEmailWorker } from "./lib/journey-result-email.server";
import {
  createJourneyAdminSession,
  exchangeCrmSsoCode,
  getJourneyAdminSessionFromToken,
  JOURNEY_ADMIN_COOKIE,
  serializeJourneyAdminCookie,
} from "./lib/journey-admin-auth.server";
import {
  createGmailAuthorizationUrl,
  exchangeGmailAuthorizationCode,
} from "./lib/journey-gmail-oauth.server";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

function withNoIndexHeaders(response: Response) {
  const headers = new Headers(response.headers);
  headers.set("x-robots-tag", "noindex, nofollow");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

let serverEntryPromise: Promise<ServerEntry> | undefined;

startJourneyEventOutboxWorker();
startJourneyInviteExpirationWorker();
startJourneyResultEmailWorker();

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    try {
      const pathname = new URL(request.url).pathname;
      if (request.method === "GET" && pathname === "/auth/sso") {
        return withNoIndexHeaders(await handleSsoCallback(request));
      }
      if (request.method === "GET" && pathname === "/auth/gmail") {
        return withNoIndexHeaders(await handleGmailAuthorizationStart(request));
      }
      if (request.method === "GET" && pathname === "/auth/gmail/callback") {
        return withNoIndexHeaders(await handleGmailAuthorizationCallback(request));
      }
      if (request.method === "GET" && pathname === "/health") {
        try {
          await query("SELECT 1");
          return withNoIndexHeaders(Response.json({ status: "ok", database: "jornada" }));
        } catch (error) {
          console.error("Health check database query failed", error);
          return withNoIndexHeaders(
            Response.json({ status: "error", database: "unavailable" }, { status: 503 }),
          );
        }
      }
      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      return withNoIndexHeaders(await normalizeCatastrophicSsrResponse(response));
    } catch (error) {
      console.error(error);
      return withNoIndexHeaders(
        new Response(renderErrorPage(), {
          status: 500,
          headers: { "content-type": "text/html; charset=utf-8" },
        }),
      );
    }
  },
};

async function handleSsoCallback(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code") ?? "";
  const requestedNext = url.searchParams.get("next");
  try {
    const user = await exchangeCrmSsoCode(code);
    const session = await createJourneyAdminSession(user);
    const next = safeJourneyAdminNext(requestedNext);
    // Keep this as a plain HTTP redirect. This callback is handled before
    // TanStack Start, so throwing TanStack's redirect Response would be
    // caught by the error boundary. A relative Location also prevents a
    // reverse proxy's internal host/protocol from leaking into the redirect.
    const headers = new Headers({
      location: next,
      "cache-control": "no-store",
    });
    headers.append("set-cookie", serializeJourneyAdminCookie(session.token, session.expiresAt));
    return new Response(null, { status: 303, headers });
  } catch {
    return new Response(renderSsoError(), {
      status: 401,
      headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
    });
  }
}

const GMAIL_OAUTH_STATE_COOKIE = "journey_gmail_oauth_state";

async function requireRawAdminRequest(request: Request) {
  if (
    process.env["NODE_ENV"] !== "production" &&
    process.env["DEV_BYPASS_JOURNEY_ADMIN"] === "true"
  )
    return;
  const token = readCookie(request, JOURNEY_ADMIN_COOKIE);
  if (!(await getJourneyAdminSessionFromToken(token)))
    throw new Error("Acesso administrativo nao autorizado.");
}

async function handleGmailAuthorizationStart(request: Request) {
  try {
    await requireRawAdminRequest(request);
    const state = randomBytes(32).toString("base64url");
    const headers = new Headers({
      location: createGmailAuthorizationUrl(state),
      "cache-control": "no-store",
    });
    headers.append("set-cookie", serializeShortCookie(GMAIL_OAUTH_STATE_COOKIE, state, 600));
    return new Response(null, { status: 303, headers });
  } catch (error) {
    console.error("Could not start Gmail OAuth", error);
    return new Response(
      renderGmailOAuthResult(false, "Nao foi possivel iniciar a conexao com o Gmail."),
      {
        status: 401,
        headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
      },
    );
  }
}

async function handleGmailAuthorizationCallback(request: Request) {
  const url = new URL(request.url);
  try {
    await requireRawAdminRequest(request);
    const expectedState = readCookie(request, GMAIL_OAUTH_STATE_COOKIE) ?? "";
    const receivedState = url.searchParams.get("state") ?? "";
    if (!safeEqual(expectedState, receivedState)) throw new Error("Estado OAuth invalido.");
    const code = url.searchParams.get("code") ?? "";
    if (!code) throw new Error("Google nao retornou o codigo OAuth.");
    await exchangeGmailAuthorizationCode(code);
    const headers = new Headers({
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
    });
    headers.append("set-cookie", serializeShortCookie(GMAIL_OAUTH_STATE_COOKIE, "", 0));
    return new Response(
      renderGmailOAuthResult(true, "Conta remetente da VG conectada com sucesso."),
      { headers },
    );
  } catch (error) {
    console.error("Gmail OAuth callback failed", error);
    return new Response(
      renderGmailOAuthResult(false, "Nao foi possivel conectar a conta remetente do Gmail."),
      {
        status: 400,
        headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
      },
    );
  }
}

function readCookie(request: Request, name: string) {
  const prefix = `${name}=`;
  return request.headers
    .get("cookie")
    ?.split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix))
    ?.slice(prefix.length);
}

function serializeShortCookie(name: string, value: string, maxAge: number) {
  const secure = process.env["NODE_ENV"] === "production" ? "; Secure" : "";
  return `${name}=${value}; Path=/auth/gmail; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

function safeEqual(left: string, right: string) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length > 0 && a.length === b.length && timingSafeEqual(a, b);
}

function renderGmailOAuthResult(success: boolean, message: string) {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Gmail da Jornada</title></head><body><main><h1>${success ? "Gmail conectado" : "Conexao nao concluida"}</h1><p>${message}</p><p>Esta autorizacao pertence somente a conta remetente da VG. Os clientes da Jornada nao precisam autorizar o Google.</p></main></body></html>`;
}

function renderSsoError() {
  return '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Acesso indisponível</title></head><body><main><h1>Não foi possível acessar a Jornada</h1><p>Volte ao CRM e tente novamente.</p></main></body></html>';
}
