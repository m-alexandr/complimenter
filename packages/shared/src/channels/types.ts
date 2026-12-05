export type ChannelKey = 'tg' | 'email' | 'push';

export interface DeliveryPayload {
  complimentId: string;
  personName: string;
  relationship: string;
  text: string;
}

export interface DeliveryResult {
  ok: boolean;
  error?: string;
  meta?: Record<string, unknown>;
}

export interface DeliveryChannel {
  key: ChannelKey;
  validateConfig(config: unknown): config is Record<string, unknown>;
  send(payload: DeliveryPayload, config: unknown): Promise<DeliveryResult>;
}
