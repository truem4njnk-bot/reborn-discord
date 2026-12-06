import { MessageFlags, type Interaction, type RepliableInteraction } from 'discord.js';
import type { BotContext } from './context.js';
import { hasLevel } from './guards.js';
import type { BotModule, ComponentHandler, ContextCommand, SlashCommand } from './registry.js';

export class UserError extends Error {}

export async function replyEphemeral(i: RepliableInteraction, content: string): Promise<void> {
  const payload = { content, flags: MessageFlags.Ephemeral as const, allowedMentions: { parse: [] } };
  if (i.deferred || i.replied) await i.followUp(payload);
  else await i.reply(payload);
}

export class InteractionRouter {
  readonly slash = new Map<string, SlashCommand>();
  readonly context = new Map<string, ContextCommand>();
  readonly components: ComponentHandler[] = [];

  constructor(modules: BotModule[]) {
    for (const m of modules) {
      for (const c of m.commands ?? []) {
        if (this.slash.has(c.name)) throw new Error(`Duplicate command ${c.name}`);
        this.slash.set(c.name, c);
      }
      for (const c of m.contextCommands ?? []) this.context.set(c.name, c);
      this.components.push(...(m.components ?? []));
    }
    // Longest prefix first so "ticket:closeconfirm" wins over "ticket:close".
    this.components.sort((a, b) => b.prefix.length - a.prefix.length);
  }

  findComponent(customId: string): { handler: ComponentHandler; args: string[] } | undefined {
    for (const h of this.components) {
      if (customId === h.prefix || customId.startsWith(`${h.prefix}:`)) {
        const rest = customId.slice(h.prefix.length + 1);
        return { handler: h, args: rest ? rest.split(':') : [] };
      }
    }
    return undefined;
  }

  async handle(i: Interaction, ctx: BotContext): Promise<void> {
    ctx.metrics.interactions++;
    if (!i.inGuild() || i.guildId !== ctx.env.DISCORD_GUILD_ID) {
      if (i.isRepliable())
        await replyEphemeral(i, 'REBORN Bot only works inside the official REBORN server.');
      return;
    }
    try {
      if (i.isAutocomplete()) {
        const cmd = this.slash.get(i.commandName);
        if (cmd?.autocomplete && hasLevel(i, cmd.level)) await cmd.autocomplete(i, ctx);
        else await i.respond([]);
        return;
      }
      if (i.isChatInputCommand()) {
        const cmd = this.slash.get(i.commandName);
        if (!cmd) return;
        if (!hasLevel(i, cmd.level))
          return replyEphemeral(i, 'You do not have permission to use this command.');
        await cmd.execute(i, ctx);
        return;
      }
      if (i.isMessageContextMenuCommand() || i.isUserContextMenuCommand()) {
        const cmd = this.context.get(i.commandName);
        if (!cmd) return;
        if (!hasLevel(i, cmd.level))
          return replyEphemeral(i, 'You do not have permission to use this action.');
        await cmd.execute(i, ctx);
        return;
      }
      if (i.isButton() || i.isStringSelectMenu() || i.isModalSubmit()) {
        const found = this.findComponent(i.customId);
        if (!found)
          return replyEphemeral(i, 'This panel is outdated. Please use the latest message or /help.');
        if (!hasLevel(i, found.handler.level))
          return replyEphemeral(i, 'You do not have permission to do that.');
        await found.handler.handle(i, found.args, ctx);
      }
    } catch (err) {
      ctx.metrics.errors++;
      const userFacing = err instanceof UserError;
      if (!userFacing) {
        ctx.metrics.lastError = err instanceof Error ? err.message : String(err);
        ctx.logger.error({ err, type: i.type, user: i.user.id }, 'interaction failed');
      }
      if (i.isRepliable()) {
        await replyEphemeral(
          i,
          userFacing
            ? (err as Error).message
            : 'Something went wrong. The team has been notified; please try again later.',
        ).catch(() => undefined);
      }
    }
  }
}
