import 'server-only';

export type WhatsAppOutcome = { ok: true; id: string | null } | { ok: false; reason: 'not_configured' | 'failed'; message: string };

/** True when every credential needed to send through the WhatsApp Business Cloud API is present. */
export function whatsappConfigured(): boolean {
  return Boolean(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID);
}

/**
 * Sends the approved invitation template through the WhatsApp Business Cloud API.
 * The template must contain ONE body variable, {{1}}, which receives the private invitation link.
 * Business-initiated messages to guests can only be sent as approved templates.
 */
export async function sendInvitationWhatsApp(to: string, viewUrl: string, origin?: string): Promise<WhatsAppOutcome> {
  const token = process.env.WHATSAPP_TOKEN;
  const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  if (!token || !phoneId) {
    return { ok: false, reason: 'not_configured', message: 'WhatsApp API is not configured (set WHATSAPP_TOKEN and WHATSAPP_PHONE_NUMBER_ID).' };
  }
  const version = process.env.WHATSAPP_API_VERSION || 'v27.0';
  const digits = to.replace(/\D/g, '');
  if (digits.length < 8) return { ok: false, reason: 'failed', message: 'This guest has no valid WhatsApp number.' };
  try {
    const res = await fetch(`https://graph.facebook.com/${version}/${encodeURIComponent(phoneId)}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: digits,
        type: 'template',
        template: {
          name: process.env.WHATSAPP_TEMPLATE_NAME || 'wedding_invitation',
          // The approved template is in language "en" (not en_US). Fixed here on purpose: a stale env value caused error #132001.
          language: { code: 'en' },
          components: [
            // The approved template has a PDF (document) header: every send must include it or Meta rejects the message.
            {
              type: 'header',
              parameters: [{ type: 'document', document: { link: `${(origin || process.env.NEXT_PUBLIC_SITE_URL || 'https://abigaelandbrenton.vercel.app').replace(/\/$/, '')}/Abigael-Brenton-Invitation.pdf`, filename: 'Abigael & Brenton - Wedding Invitation.pdf' } }],
            },
            { type: 'body', parameters: [{ type: 'text', text: viewUrl }] },
          ],
        },
      }),
      cache: 'no-store',
    });
    const data = (await res.json().catch(() => ({}))) as { messages?: { id?: string }[]; error?: { message?: string; code?: number } };
    if (!res.ok) {
      return { ok: false, reason: 'failed', message: data.error?.message ? `WhatsApp: ${data.error.message}` : 'WhatsApp rejected the message.' };
    }
    return { ok: true, id: data.messages?.[0]?.id ?? null };
  } catch {
    return { ok: false, reason: 'failed', message: 'Could not reach WhatsApp. Please try again.' };
  }
}
