import type { Lang } from "@peru-ruc-lookup/i18n";
import { emailTexts } from "@peru-ruc-lookup/i18n/web/email";
import { randomUUID } from "node:crypto";

import type { AuthConfig } from "./config.ts";

const URL = "https://api.resend.com/emails";
const TIMEOUT = 10_000;
const ATTEMPTS = 3;

interface Code {
  to: string;
  code: string;
  minutes: number;
  lang: Lang;
}

function content({ code, minutes, lang }: Code) {
  const texts = emailTexts[lang];
  const muted = "margin:0;font-size:13px;line-height:20px;color:#737373";
  return {
    text: [texts.title, texts.intro, code, texts.expiry(minutes), texts.ignore].join("\n\n"),
    html: `<!doctype html>
<html lang="${lang}">
<body style="margin:0;padding:32px 16px;background:#f5f5f5;font-family:Helvetica,Arial,sans-serif;color:#0a0a0a">
<table role="presentation" align="center" width="100%" style="max-width:440px;background:#fff;border:1px solid #e5e5e5">
<tr><td style="padding:32px">
<p style="margin:0 0 24px;font-size:15px;font-weight:bold">${texts.title}</p>
<p style="margin:0 0 12px;font-size:15px">${texts.intro}</p>
<p style="margin:0 0 24px;padding:16px;background:#f5f5f5;text-align:center;font-family:monospace;font-size:30px;letter-spacing:8px">${code}</p>
<p style="${muted}">${texts.expiry(minutes)}</p>
<p style="${muted}">${texts.ignore}</p>
</td></tr>
</table>
</body>
</html>`,
  };
}

/** Sends a code with Resend, with the template of the deployment or the one of this file. */
export async function sendCode(
  config: NonNullable<AuthConfig["email"]>,
  message: Code,
): Promise<void> {
  const { code, minutes, lang, to } = message;
  const body = JSON.stringify({
    from: config.from,
    to: [to],
    subject: emailTexts[lang].subject,
    ...(config.templateId
      ? {
          template: {
            id: config.templateId,
            variables: { CODE: code, MINUTES: minutes, LANGUAGE: lang },
          },
        }
      : content(message)),
  });
  // The same key in every attempt, so that a retry never sends the email twice.
  const headers = {
    Authorization: `Bearer ${config.apiKey}`,
    "Content-Type": "application/json",
    "Idempotency-Key": randomUUID(),
    "User-Agent": "peru-ruc-lookup",
  };
  await attempt(1);

  async function attempt(number: number): Promise<void> {
    let problem: string;
    try {
      const signal = AbortSignal.timeout(TIMEOUT);
      const response = await fetch(URL, { method: "POST", headers, body, signal });
      if (response.ok) return;
      problem = `Resend answered ${response.status}`;
      if (response.status !== 429 && response.status < 500) throw new RejectedError(problem);
    } catch (error) {
      if (error instanceof RejectedError) throw error;
      problem = "Resend did not answer";
    }
    if (number === ATTEMPTS) throw new Error(problem);
    await new Promise((resolve) => setTimeout(resolve, 500 * number));
    await attempt(number + 1);
  }
}

/** Resend refused the email, so another attempt would fail too. */
class RejectedError extends Error {}
