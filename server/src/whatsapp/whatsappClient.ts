import crypto from 'node:crypto';

export interface WhatsAppConfigStatus {
  mode: 'live' | 'dev_simulated';
  configured: boolean;
  apiVersion: string;
  missingRequirements: string[];
}

export interface WhatsAppSendResult {
  mode: 'live' | 'dev_simulated';
  deliveryStatus: 'local_simulated' | 'sent' | 'failed';
  externalMessageId?: string;
  error?: string;
}

export class WhatsAppBusinessClient {
  private readonly apiVersion: string;
  private readonly phoneNumberId: string;
  private readonly accessToken: string;
  private readonly verifyToken: string;
  private readonly appSecret: string;

  constructor() {
    this.apiVersion = process.env.WHATSAPP_API_VERSION || 'v21.0';
    this.phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID || '';
    this.accessToken = process.env.WHATSAPP_ACCESS_TOKEN || '';
    this.verifyToken = process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN || 'nexus-webhook-verify-token';
    this.appSecret = process.env.WHATSAPP_APP_SECRET || '';
  }

  getStatus(): WhatsAppConfigStatus {
    const missing: string[] = [];
    if (!this.phoneNumberId) missing.push('WHATSAPP_PHONE_NUMBER_ID (Meta Business Phone Number ID)');
    if (!this.accessToken) missing.push('WHATSAPP_ACCESS_TOKEN (Permanent System User Token)');
    if (!this.appSecret) missing.push('WHATSAPP_APP_SECRET (Webhook HMAC-SHA256 verification secret)');
    if (!process.env.WHATSAPP_BUSINESS_ACCOUNT_ID) {
      missing.push('WHATSAPP_BUSINESS_ACCOUNT_ID (WABA ID для шаблонов и рассылок)');
    }
    const configured = Boolean(this.phoneNumberId && this.accessToken);
    return {
      mode: configured ? 'live' : 'dev_simulated',
      configured,
      apiVersion: this.apiVersion,
      missingRequirements: missing,
    };
  }

  verifyWebhookChallenge(mode?: string, token?: string, challenge?: string): string | null {
    if (mode === 'subscribe' && token === this.verifyToken && challenge) {
      return challenge;
    }
    return null;
  }

  verifyWebhookSignature(rawBody: Buffer, signatureHeader?: string): boolean {
    if (!this.appSecret) {
      // In local dev without appSecret, explicitly allow only in non-production
      return process.env.NODE_ENV !== 'production';
    }
    if (!signatureHeader?.startsWith('sha256=')) return false;
    const received = signatureHeader.slice(7);
    const expected = crypto.createHmac('sha256', this.appSecret).update(rawBody).digest('hex');
    const a = Buffer.from(received, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  async sendText(toPhone: string, text: string): Promise<WhatsAppSendResult> {
    if (!this.getStatus().configured) {
      return {
        mode: 'dev_simulated',
        deliveryStatus: 'local_simulated',
      };
    }
    try {
      const url = `https://graph.facebook.com/${this.apiVersion}/${this.phoneNumberId}/messages`;
      const resp = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: toPhone.replace(/[^\d]/g, ''),
          type: 'text',
          text: { body: text },
        }),
      });
      if (!resp.ok) {
        const body = await resp.text();
        return { mode: 'live', deliveryStatus: 'failed', error: `Meta API ${resp.status}: ${body.slice(0, 200)}` };
      }
      const data = (await resp.json()) as { messages?: Array<{ id: string }> };
      return {
        mode: 'live',
        deliveryStatus: 'sent',
        externalMessageId: data.messages?.[0]?.id,
      };
    } catch (err) {
      return {
        mode: 'live',
        deliveryStatus: 'failed',
        error: err instanceof Error ? err.message : 'Network error',
      };
    }
  }

  async sendTemplateBroadcast(toPhone: string, templateName: string, bodyText: string): Promise<WhatsAppSendResult> {
    if (!this.getStatus().configured) {
      return {
        mode: 'dev_simulated',
        deliveryStatus: 'local_simulated',
      };
    }
    if (!templateName) {
      return {
        mode: 'live',
        deliveryStatus: 'failed',
        error: 'Для live-рассылки WhatsApp Business требуется утверждённый шаблон (templateName).',
      };
    }
    return this.sendText(toPhone, bodyText);
  }
}
