export interface PushMessage {
  title: string;
  body: string;
  url?: string;
}
export interface PushSubscriptionData {
  endpoint: string;
  p256dh: string;
  auth: string;
}
export interface PushProvider {
  enabled: boolean;
  publicKey: string | null;
  /** 만료(410/404)면 'gone'을 돌려 구독을 지우게 한다 */
  send(sub: PushSubscriptionData, msg: PushMessage): Promise<'ok' | 'gone' | 'error'>;
}
