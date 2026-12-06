import type { PermissionFlagsBits } from 'discord.js';

export type Perm = keyof typeof PermissionFlagsBits;

export const STAGES = ['prelaunch', 'launch', 'scale'] as const;
export type Stage = (typeof STAGES)[number];

export const STAGE_LABELS: Record<Stage, string> = {
  prelaunch: 'Pre-Launch',
  launch: 'Public Launch',
  scale: 'Scale',
};

export function stageIndex(stage: Stage): number {
  return STAGES.indexOf(stage);
}

export function isStage(value: string): value is Stage {
  return (STAGES as readonly string[]).includes(value);
}

export type RoleKind = 'staff' | 'system' | 'status' | 'interest' | 'notification';

export interface RoleSpec {
  key: string;
  name: string;
  color: number;
  hoist: boolean;
  mentionable: boolean;
  permissions: Perm[];
  kind: RoleKind;
  stage: Stage;
  description: string;
  /** Members may give themselves this role through the role panel. Only allowed for interest/notification kinds. */
  selfAssignable: boolean;
  /** Managed roles (bot integration roles) are never created by the builder, only checked. */
  managed?: boolean;
}

/** Target of a permission overwrite: '@everyone' or a role key. */
export type OverwriteTarget = '@everyone' | `role:${string}`;

export interface OverwriteSpec {
  target: OverwriteTarget;
  allow?: Perm[];
  deny?: Perm[];
}

export type ChannelKind = 'text' | 'announcement' | 'voice' | 'forum' | 'stage';

export interface ForumSpec {
  tags: { name: string; moderated?: boolean }[];
  /** Forum layout: 1 list, 2 gallery. */
  layout?: 1 | 2;
  /** Sort: 0 latest activity, 1 creation date. */
  sort?: 0 | 1;
  /** Members can only reply in posts; new posts are created through bot commands (structured submissions). */
  botOnlyPosts?: boolean;
  /** Every new post must carry at least one tag (Discord forum flag REQUIRE_TAG). */
  requireTag?: boolean;
}

/**
 * Lifecycle fields shared by categories and channels for migrations of a live server.
 * - formerKeys: earlier blueprint keys of the same Discord object. The builder re-keys the stored mapping instead of
 *   creating a new channel, so IDs, history, invites and third-party bot settings are kept.
 * - archived: kept only if it already exists (found through the stored mapping); never created on a new server and
 *   never adopted by name. Used for retired channels that are hidden instead of deleted.
 */
export interface LifecycleSpec {
  formerKeys?: string[];
  archived?: boolean;
}

export interface CategorySpec extends LifecycleSpec {
  key: string;
  name: string;
  stage: Stage;
  overwrites: OverwriteSpec[];
}

export interface ChannelSpec extends LifecycleSpec {
  key: string;
  name: string;
  kind: ChannelKind;
  category: string;
  stage: Stage;
  topic?: string;
  /** Extra overwrites appended to the category overwrites (channel stays explicit, never relies on sync state). */
  overwrites?: OverwriteSpec[];
  slowmode?: number;
  userLimit?: number;
  forum?: ForumSpec;
}

export interface AutoModSpec {
  key: string;
  name: string;
  /** 1 keyword, 3 spam, 4 keyword preset, 5 mention spam, 6 member profile */
  triggerType: 1 | 3 | 4 | 5 | 6;
  eventType: 1 | 2;
  triggerMetadata: Record<string, unknown>;
  actions: ('block' | 'alert' | 'timeout' | 'block_interaction')[];
  timeoutSeconds?: number;
  blockMessage?: string;
  exemptRoles: string[];
  exemptChannels?: string[];
  /** Optional rules do not abort a run if Discord rejects them (feature availability differs between guilds). */
  optional?: boolean;
}

export interface ButtonSpec {
  customId?: string;
  url?: string;
  label: string;
  style: 'primary' | 'secondary' | 'success' | 'danger' | 'link';
}

export interface SelectSpec {
  customId: string;
  placeholder: string;
  minValues: number;
  maxValues: number;
  options: { label: string; value: string; description?: string }[];
}

export interface EmbedSpec {
  title?: string;
  description?: string;
  color?: number;
  fields?: { name: string; value: string; inline?: boolean }[];
  footer?: string;
  image?: string;
  thumbnail?: string;
}

export interface MessagePayloadSpec {
  content?: string;
  embeds: EmbedSpec[];
  rows?: (ButtonSpec[] | SelectSpec)[];
}

/** Resolves blueprint keys to Discord mentions. Unknown references render as readable placeholders in dry-run. */
export interface MentionResolver {
  /** Active stage, so panels can show only features available now. */
  stage: Stage;
  channel(key: string): string;
  role(key: string): string;
}

export interface MessageSpec {
  key: string;
  channel: string;
  stage: Stage;
  pin: boolean;
  build: (m: MentionResolver) => MessagePayloadSpec;
}

export interface GuildSettingsSpec {
  verificationLevel: 0 | 1 | 2 | 3 | 4;
  explicitContentFilter: 0 | 1 | 2;
  defaultMessageNotifications: 0 | 1;
  description: string;
  preferredLocale: string;
  systemChannel: string;
  /** Bit flags: 1 suppress join notifications, 4 suppress setup tips, 8 suppress join sticker replies. */
  systemChannelFlags: number;
  community: {
    enable: boolean;
    rulesChannel: string;
    publicUpdatesChannel: string;
    safetyAlertsChannel: string;
  };
}

export interface Blueprint {
  everyonePermissions: Perm[];
  roles: RoleSpec[];
  categories: CategorySpec[];
  channels: ChannelSpec[];
  automod: AutoModSpec[];
  messages: MessageSpec[];
  guild: GuildSettingsSpec;
  /**
   * Keys that were managed by earlier blueprint versions and are intentionally no longer managed (for example panels
   * left in archived channels). The planner neither warns about them nor prunes them.
   */
  retired?: string[];
}
