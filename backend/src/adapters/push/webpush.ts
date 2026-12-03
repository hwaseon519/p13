import * as webpush from 'web-push';
import type { PushMessage, PushProvider, PushSubscriptionData } from './types.js';

export class WebPushProvider implements PushProvider {
  enabled: boolean;
  publicKey: string | null;
  constructor(pub?: string, priv?: string, subject = 'mailto:admin@example.com') {
    this.enabled = !!(pub && priv);
    this.publicKey = pub ?? null;
    if (this.enabled) webpush.setVapidDetails(subject, pub!, priv!);
  }
  async send(sub: PushSubscriptionData, msg: PushMessage) {
    if (!this.enabled) return 'error' as const;
    try {
      await webpush.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        JSON.stringify(msg),
        { TTL: 600 },
      );
      return 'ok' as const;
    } catch (e: any) {
      if (e?.statusCode === 404 || e?.statusCode === 410) return 'gone' as const;
      return 'error' as const;
    }
  }
}
