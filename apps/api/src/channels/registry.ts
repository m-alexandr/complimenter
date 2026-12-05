import type { ChannelKey, DeliveryChannel } from '@org/shared';
import { EmailChannel, PushChannel, TgChannel } from './impl';

/**
 * §11.2 — adding a channel means a new file plus one line here. The dispatcher
 * never needs to change.
 */
export const channelRegistry: Record<ChannelKey, DeliveryChannel> = {
  tg: new TgChannel(),
  email: new EmailChannel(),
  push: new PushChannel(),
};

export function getChannel(key: string): DeliveryChannel | null {
  return (channelRegistry as Record<string, DeliveryChannel>)[key] ?? null;
}

export const CHANNEL_KEYS = Object.keys(channelRegistry) as ChannelKey[];
