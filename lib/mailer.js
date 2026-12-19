// Email-ready delivery hook for password resets (zero external dependencies).
// In local/dev mode, prints the reset link cleanly to the server terminal.
// In production, configure MAIL_WEBHOOK_URL (+ optional MAIL_WEBHOOK_TOKEN) to forward to your email provider.

export async function sendPasswordResetEmail({ to, name, resetUrl, expiresMinutes = 30 }) {
  const webhookUrl = (process.env.MAIL_WEBHOOK_URL || '').trim();
  if (webhookUrl) {
    const headers = { 'Content-Type': 'application/json' };
    if (process.env.MAIL_WEBHOOK_TOKEN) {
      headers.Authorization = `Bearer ${process.env.MAIL_WEBHOOK_TOKEN}`;
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    try {
      const res = await fetch(webhookUrl, {
        method: 'POST',
        headers,
        signal: ctrl.signal,
        body: JSON.stringify({
          type: 'password_reset',
          to,
          subject: 'Reset your PrintFlow password',
          text: `Hi ${name || 'there'},\n\nReset your PrintFlow password using this link (valid for ${expiresMinutes} minutes):\n${resetUrl}\n\nIf you did not request this, you can ignore this message.`,
          resetUrl,
          expiresMinutes,
        }),
      });
      if (!res.ok) throw new Error(`Mail webhook responded with HTTP ${res.status}`);
      return { delivered: 'webhook' };
    } finally {
      clearTimeout(timer);
    }
  }

  console.log(
    `\n==========================================\n  PASSWORD RESET (local dev delivery)\n  To:      ${to}\n  Link:    ${resetUrl}\n  Expires: ${expiresMinutes} minutes\n==========================================\n`
  );
  return { delivered: 'console' };
}
