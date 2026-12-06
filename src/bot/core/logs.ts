import type { Client, EmbedBuilder, MessageCreateOptions } from 'discord.js';
import type { ResourceStore } from '../../builder/resources.js';
import type { Logger } from '../../core/logger.js';

export type LogChannelKey =
  | 'mod_log'
  | 'member_log'
  | 'ticket_log'
  | 'bot_log'
  | 'bot_status'
  | 'mod_queue'
  | 'growth_reports'
  | 'private_feedback';

/** Sends to builder-managed log channels. Never throws: logging must not break the action being logged. */
export class LogService {
  constructor(
    private readonly client: Client,
    private readonly resources: ResourceStore,
    private readonly logger: Logger,
  ) {}

  async send(key: LogChannelKey, payload: EmbedBuilder | MessageCreateOptions): Promise<string | undefined> {
    const id = this.resources.id(key);
    if (!id) {
      this.logger.warn({ key }, 'log channel not configured (run the Server Builder)');
      return undefined;
    }
    try {
      const channel = await this.client.channels.fetch(id);
      if (!channel?.isSendable()) return undefined;
      const options: MessageCreateOptions =
        'toJSON' in payload && typeof payload.toJSON === 'function' && 'data' in payload
          ? { embeds: [payload as EmbedBuilder] }
          : (payload as MessageCreateOptions);
      const msg = await channel.send({ allowedMentions: { parse: [] }, ...options });
      return msg.id;
    } catch (err) {
      this.logger.warn({ key, err }, 'failed to send log message');
      return undefined;
    }
  }
}
