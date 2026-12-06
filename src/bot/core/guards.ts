import {
  PermissionFlagsBits,
  type GuildMember,
  type Interaction,
  type PermissionResolvable,
} from 'discord.js';

export type AccessLevel = 'admin' | 'moderator' | 'community' | 'member';

/**
 * Access is decided from the member's real, server-computed permissions (interaction.memberPermissions), never from
 * role names. Slash command default permissions only hide commands in the UI; this check is the enforcement.
 */
export const LEVEL_PERMISSION: Record<Exclude<AccessLevel, 'member'>, PermissionResolvable> = {
  admin: PermissionFlagsBits.ManageGuild,
  moderator: PermissionFlagsBits.ModerateMembers,
  community: PermissionFlagsBits.ManageEvents,
};

export function hasLevel(interaction: Interaction, level: AccessLevel): boolean {
  if (level === 'member') return true;
  const perms = interaction.memberPermissions;
  if (!perms || !interaction.inGuild()) return false;
  if (perms.has(PermissionFlagsBits.Administrator)) return true;
  if (level === 'community')
    return (
      perms.has(LEVEL_PERMISSION.community) ||
      perms.has(LEVEL_PERMISSION.moderator) ||
      perms.has(LEVEL_PERMISSION.admin)
    );
  if (level === 'moderator')
    return perms.has(LEVEL_PERMISSION.moderator) || perms.has(LEVEL_PERMISSION.admin);
  return perms.has(LEVEL_PERMISSION.admin);
}

export function isStaffMember(member: GuildMember | null | undefined): boolean {
  if (!member) return false;
  const p = member.permissions;
  return (
    p.has(PermissionFlagsBits.Administrator) ||
    p.has(PermissionFlagsBits.ManageGuild) ||
    p.has(PermissionFlagsBits.ModerateMembers) ||
    p.has(PermissionFlagsBits.ManageMessages)
  );
}

/** A moderator may only act on members strictly below their own highest role (Discord's own hierarchy rule). */
export function canActOn(actor: GuildMember, target: GuildMember): boolean {
  if (target.id === target.guild.ownerId) return false;
  if (actor.id === actor.guild.ownerId) return true;
  return actor.roles.highest.comparePositionTo(target.roles.highest) > 0;
}
