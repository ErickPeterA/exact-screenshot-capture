import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { existsSync } from "node:fs";

import puppeteer from "puppeteer-core";

import { query } from "./db.server";
import { getGmailAccessToken } from "./journey-gmail-oauth.server";

type Delivery = {
  id: string;
  session_id: string;
  recipient_email: string;
  attempt_count: number;
  pdf_data: Buffer | null;
};

let workerStarted = false;
let workerBusy = false;

function signingSecret() {
  const secret =
    process.env["RESULT_PDF_SECRET"] ?? process.env["GOOGLE_GMAIL_TOKEN_ENCRYPTION_KEY"];
  if (!secret) throw new Error("GOOGLE_GMAIL_TOKEN_ENCRYPTION_KEY nao configurado.");
  return secret;
}

export function createResultPdfSignature(sessionId: string) {
  return createHmac("sha256", signingSecret()).update(`result-pdf:${sessionId}`).digest("hex");
}

export function verifyResultPdfSignature(sessionId: string, signature: string) {
  try {
    const expected = Buffer.from(createResultPdfSignature(sessionId), "hex");
    const received = Buffer.from(signature, "hex");
    return expected.length === received.length && timingSafeEqual(expected, received);
  } catch {
    return false;
  }
}

async function renderResultPdf(sessionId: string) {
  const baseUrl = (process.env["RESULT_RENDER_BASE_URL"] ?? "http://127.0.0.1:3000").replace(
    /\/$/,
    "",
  );
  const signature = createResultPdfSignature(sessionId);
  const browser = await puppeteer.launch({
    executablePath: chromiumExecutablePath(),
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"],
  });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1 });
    await page.goto(
      `${baseUrl}/relatorio/${sessionId}?assinatura=${encodeURIComponent(signature)}`,
      {
        waitUntil: "networkidle0",
        timeout: 60_000,
      },
    );
    await page.waitForSelector('[data-pdf-result-ready="true"]', { timeout: 30_000 });
    await page.emulateMediaType("print");
    return Buffer.from(
      await page.pdf({
        format: "A4",
        printBackground: true,
        preferCSSPageSize: true,
        margin: { top: "0", right: "0", bottom: "0", left: "0" },
      }),
    );
  } finally {
    await browser.close();
  }
}

function chromiumExecutablePath() {
  const configured = process.env["CHROMIUM_EXECUTABLE_PATH"];
  const candidates = [
    configured,
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  ].filter((value): value is string => Boolean(value));
  const found = candidates.find((candidate) => existsSync(candidate));
  if (!found) throw new Error("Chromium nao encontrado para gerar o PDF.");
  return found;
}

async function claimDelivery() {
  const { rows } = await query<Delivery>(
    `UPDATE journey_result_deliveries SET status='processing',attempt_count=attempt_count+1,updated_at=now()
      WHERE id = (SELECT id FROM journey_result_deliveries
        WHERE status IN ('pending','failed') AND recipient_email IS NOT NULL
          AND next_attempt_at IS NOT NULL AND next_attempt_at <= now()
        ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT 1)
      RETURNING id,session_id,recipient_email,attempt_count,pdf_data`,
  );
  return rows[0] ?? null;
}

async function persistedPdf(delivery: Delivery) {
  if (delivery.pdf_data) return delivery.pdf_data;
  const pdf = await renderResultPdf(delivery.session_id);
  await query(
    "UPDATE journey_result_deliveries SET pdf_data=$2,pdf_generated_at=now(),updated_at=now() WHERE id=$1",
    [delivery.id, pdf],
  );
  return pdf;
}

async function deliver(delivery: Delivery) {
  const { rows } = await query<{ name: string; company: string }>(
    "SELECT name,company FROM journey_sessions WHERE id=$1",
    [delivery.session_id],
  );
  const session = rows[0];
  if (!session) throw new Error("Sessao da entrega nao encontrada.");
  const pdf = await persistedPdf(delivery);
  const { accessToken, senderEmail } = await getGmailAccessToken();
  const raw = buildMimeMessage({
    senderEmail,
    recipientEmail: delivery.recipient_email,
    name: session.name,
    company: session.company,
    pdf,
  });
  const response = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
    method: "POST",
    headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
    body: JSON.stringify({ raw }),
    signal: AbortSignal.timeout(30_000),
  });
  const payload = (await response.json().catch(() => null)) as {
    id?: unknown;
    error?: { message?: unknown };
  } | null;
  if (!response.ok || typeof payload?.id !== "string") {
    throw new Error(
      typeof payload?.error?.message === "string"
        ? payload.error.message
        : `Gmail API respondeu ${response.status}.`,
    );
  }
  return payload.id;
}

async function processQueue() {
  if (workerBusy) return;
  workerBusy = true;
  try {
    let delivery: Delivery | null;
    while ((delivery = await claimDelivery())) {
      try {
        const gmailMessageId = await deliver(delivery);
        await query(
          "UPDATE journey_result_deliveries SET status='sent',sent_at=now(),gmail_message_id=$2,last_error=NULL,next_attempt_at=NULL,updated_at=now() WHERE id=$1",
          [delivery.id, gmailMessageId],
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const delayMinutes = Math.min(60, 2 ** Math.min(delivery.attempt_count, 6));
        await query(
          "UPDATE journey_result_deliveries SET status='failed',last_error=$2,next_attempt_at=now()+($3 || ' minutes')::interval,updated_at=now() WHERE id=$1",
          [delivery.id, message.slice(0, 2000), delayMinutes],
        );
        console.error("Result Gmail delivery failed", { deliveryId: delivery.id, error });
      }
    }
  } catch (error) {
    console.error("Result Gmail worker failed", error);
  } finally {
    workerBusy = false;
  }
}

export function startJourneyResultEmailWorker() {
  if (workerStarted || process.env["DISABLE_RESULT_EMAIL_WORKER"] === "true") return;
  workerStarted = true;
  void query(
    "UPDATE journey_result_deliveries SET status='failed',next_attempt_at=now(),updated_at=now() WHERE status='processing' AND updated_at < now()-interval '15 minutes'",
  ).catch((error) => console.error("Could not recover result Gmail queue", error));
  const timer = setInterval(() => void processQueue(), 15_000);
  timer.unref();
  setTimeout(() => void processQueue(), 2_000).unref();
}

function buildMimeMessage(input: {
  senderEmail: string;
  recipientEmail: string;
  name: string;
  company: string;
  pdf: Buffer;
}) {
  const boundary = `journey-${randomUUID()}`;
  const html = `<p>Olá, <strong>${escapeHtml(input.name)}</strong>!</p><p>Obrigado por concluir a Jornada do Empreendedor.</p><p>O material em PDF anexado contém o resultado da sua Jornada e os principais pontos identificados no diagnóstico.</p><p>VG Gestão de Resultados</p>`;
  const filename = `resultado-jornada-${safeFilename(input.company)}.pdf`;
  const lines = [
    `From: ${encodedWord("VG Gestão de Resultados")} <${input.senderEmail}>`,
    `To: ${input.recipientEmail}`,
    `Subject: ${encodedWord(`Resultado da Jornada - ${input.company}`)}`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    wrapBase64(Buffer.from(html).toString("base64")),
    `--${boundary}`,
    `Content-Type: application/pdf; name="${filename}"`,
    "Content-Transfer-Encoding: base64",
    `Content-Disposition: attachment; filename="${filename}"`,
    "",
    wrapBase64(input.pdf.toString("base64")),
    `--${boundary}--`,
    "",
  ];
  return Buffer.from(lines.join("\r\n")).toString("base64url");
}

function encodedWord(value: string) {
  return `=?UTF-8?B?${Buffer.from(value).toString("base64")}?=`;
}
function wrapBase64(value: string) {
  return value.match(/.{1,76}/g)?.join("\r\n") ?? "";
}
function escapeHtml(value: string) {
  return value.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[c]!,
  );
}
function safeFilename(value: string) {
  return (
    value
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .toLowerCase() || "empresa"
  );
}
