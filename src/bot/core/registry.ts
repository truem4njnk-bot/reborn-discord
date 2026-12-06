import type {
  AutocompleteInteraction,
  ButtonInteraction,
  ChatInputCommandInteraction,
  MessageContextMenuCommandInteraction,
  ModalSubmitInteraction,
  RESTPostAPIApplicationCommandsJSONBody,
  StringSelectMenuInteraction,
  UserContextMenuCommandInteraction,
} from 'discord.js';
import type { BotContext } from './context.js';
import type { AccessLevel } from './guards.js';

export interface SlashCommand {
  name: string;
  /** Minimum access, enforced server-side for every invocation (subcommands may enforce stricter levels). */
  level: AccessLevel;
  data: RESTPostAPIApplicationCommandsJSONBody;
  execute(i: ChatInputCommandInteraction, ctx: BotContext): Promise<void>;
  autocomplete?(i: AutocompleteInteraction, ctx: BotContext): Promise<void>;
}

export interface ContextCommand {
  name: string;
  level: AccessLevel;
  data: RESTPostAPIApplicationCommandsJSONBody;
  execute(
    i: MessageContextMenuCommandInteraction | UserContextMenuCommandInteraction,
    ctx: BotContext,
  ): Promise<void>;
}

export type ComponentInteraction = ButtonInteraction | StringSelectMenuInteraction | ModalSubmitInteraction;

export interface ComponentHandler {
  /** Custom ID prefix (module:action). The remainder after ':' is passed as args. */
  prefix: string;
  level: AccessLevel;
  handle(i: ComponentInteraction, args: string[], ctx: BotContext): Promise<void>;
}

export interface BotModule {
  name: string;
  commands?: SlashCommand[];
  contextCommands?: ContextCommand[];
  components?: ComponentHandler[];
  /** Registers gateway listeners (messageCreate, guildMemberAdd, ...). */
  register?(ctx: BotContext): void;
  /** Periodic work, invoked by the scheduler. */
  jobs?: { id: string; everyMs: number; run(ctx: BotContext): Promise<void> }[];
}
