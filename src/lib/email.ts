import "server-only";
import { Resend } from "resend";
import { getAuthEnv } from "@/lib/env";

let resendClient: Resend | null = null;

function getResendClient(apiKey: string): Resend {
  if (!resendClient) {
    resendClient = new Resend(apiKey);
  }
  return resendClient;
}

export class EmailDeliveryError extends Error {
  public readonly code: "NOT_CONFIGURED" | "RESTRICTED_RECIPIENT" | "DELIVERY_FAILED";

  constructor(
    message: string,
    code: "NOT_CONFIGURED" | "RESTRICTED_RECIPIENT" | "DELIVERY_FAILED"
  ) {
    super(message);
    this.name = "EmailDeliveryError";
    this.code = code;
  }
}

interface SendOtpEmailParams {
  email: string;
  otp: string;
  type: "sign-in" | "email-verification" | "forget-password" | "change-email";
}

function escapeHtml(input: string): string {
  return input
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function buildOtpHtml(otp: string, type: SendOtpEmailParams["type"]): string {
  const safeOtp = escapeHtml(otp);
  const heading =
    type === "email-verification"
      ? "Verify your email address"
      : "Your PATCH sign-in code";
  const subtext =
    type === "email-verification"
      ? "Use the one-time code below to verify your email address for PATCH."
      : "Enter this one-time code to sign in to your PATCH workspace. It expires in 5 minutes and can only be used once.";

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${heading}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#faf9f6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Roboto,sans-serif;color:#111110;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:40px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:460px;background-color:#ffffff;border:1px solid #e8e6df;border-radius:20px;overflow:hidden;">
            <tr>
              <td style="padding:36px 32px 28px 32px;">
                <div style="font-size:13px;font-weight:700;letter-spacing:0.18em;color:#111110;margin-bottom:28px;">
                  PATCH<span style="display:inline-block;width:6px;height:6px;border-radius:9999px;background-color:#ddf272;border:1px solid #111110;margin-left:3px;vertical-align:super;"></span>
                </div>
                <h1 style="margin:0 0 10px 0;font-family:Georgia,'Times New Roman',serif;font-size:28px;font-weight:400;letter-spacing:-0.02em;color:#111110;">
                  ${heading}
                </h1>
                <p style="margin:0 0 24px 0;font-size:14px;line-height:1.6;color:#5c5b55;">
                  ${subtext}
                </p>
                <div style="background-color:#faf9f6;border:1px solid #e8e6df;border-radius:14px;padding:22px;text-align:center;margin-bottom:24px;">
                  <span style="font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;font-size:32px;font-weight:600;letter-spacing:0.28em;color:#111110;display:inline-block;padding-left:0.28em;">
                    ${safeOtp}
                  </span>
                </div>
                <p style="margin:0;font-size:12px;line-height:1.5;color:#8b8980;">
                  If you didn't request this code, you can safely ignore this email. Never share this code with anyone.
                </p>
              </td>
            </tr>
            <tr>
              <td style="padding:16px 32px;border-top:1px solid #f0eee7;background-color:#faf9f6;font-size:11px;color:#8b8980;">
                Sent by PATCH &middot; Expires in 5 minutes
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export async function sendOtpEmail({
  email,
  otp,
  type,
}: SendOtpEmailParams): Promise<void> {
  const env = getAuthEnv();

  if (!env.resendApiKey) {
    throw new EmailDeliveryError(
      "Email delivery is not configured yet. Add RESEND_API_KEY in your environment.",
      "NOT_CONFIGURED"
    );
  }

  const resend = getResendClient(env.resendApiKey);
  const subject =
    type === "email-verification"
      ? "Verify your email for PATCH"
      : "Your PATCH sign-in code";

  const { error } = await resend.emails.send({
    from: env.emailFrom,
    to: email,
    subject,
    html: buildOtpHtml(otp, type),
    text: `Your PATCH verification code is ${otp}. It expires in 5 minutes and can only be used once. If you did not request this, you can safely ignore this email.`,
  });

  if (error) {
    const rawMessage = error.message || "";
    const isTestingRestriction =
      rawMessage.toLowerCase().includes("only send testing emails") ||
      rawMessage.toLowerCase().includes("verify a domain") ||
      rawMessage.toLowerCase().includes("validation_error");

    if (isTestingRestriction) {
      console.error(
        "[email] Resend rejected recipient due to sender domain restriction."
      );
      throw new EmailDeliveryError(
        "Email delivery is restricted in test mode. Verify a custom sender domain in Resend or send to the authorized Resend account email.",
        "RESTRICTED_RECIPIENT"
      );
    }

    console.error("[email] Resend delivery failed:", error.name);
    throw new EmailDeliveryError(
      "Unable to deliver verification email right now. Please try again shortly.",
      "DELIVERY_FAILED"
    );
  }
}
