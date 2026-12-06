import { builderRequiredPerms } from '../builder/planner.js';
import { BLUEPRINT } from './blueprint/index.js';
import type { Perm } from './blueprint/types.js';

/**
 * Two permission profiles for the REBORN bot (least privilege):
 * - BUILD: temporary, while the Server Builder creates roles/channels. Discord forbids granting permissions you do not
 *   hold, so the builder needs every permission it assigns to roles.
 * - RUNTIME: what the 24/7 community bot needs afterwards. Reduce the bot role to this set after building.
 */
export const BUILD_PERMS: Perm[] = builderRequiredPerms(BLUEPRINT);

export const RUNTIME_PERMS: { perm: Perm; why: string; optional?: boolean }[] = [
  { perm: 'ViewChannel', why: 'Read channels it operates in' },
  { perm: 'SendMessages', why: 'Panels, logs, replies' },
  { perm: 'SendMessagesInThreads', why: 'Tickets, AMA threads, forum posts' },
  { perm: 'EmbedLinks', why: 'Branded embeds' },
  { perm: 'AttachFiles', why: 'Ticket transcripts' },
  { perm: 'ReadMessageHistory', why: 'Transcripts, panel updates' },
  { perm: 'ManageMessages', why: 'Delete spam/phishing messages' },
  { perm: 'PinMessages', why: 'Pin panels' },
  { perm: 'ManageThreads', why: 'Lock/archive tickets, apply forum status tags' },
  { perm: 'CreatePrivateThreads', why: 'Private ticket threads' },
  { perm: 'CreatePublicThreads', why: 'AMA question threads, forum posts' },
  { perm: 'ManageRoles', why: 'Verification, interest and notification roles (only roles below its own)' },
  { perm: 'ModerateMembers', why: 'Timeouts' },
  { perm: 'ManageEvents', why: 'Scheduled events and AMAs' },
  { perm: 'CreateEvents', why: 'Scheduled events and AMAs' },
  { perm: 'MentionEveryone', why: 'Ping opt-in notification roles (roles are not mentionable by members)' },
  { perm: 'CreateInstantInvite', why: 'Labeled campaign invites' },
  { perm: 'SendPolls', why: 'Community polls' },
  {
    perm: 'ManageGuild',
    why: 'Read invite use counts for invite tracking (Discord requirement)',
    optional: true,
  },
  { perm: 'ViewAuditLog', why: 'Identify who added an unapproved bot', optional: true },
];

export const RUNTIME_REQUIRED: Perm[] = RUNTIME_PERMS.filter((p) => !p.optional).map((p) => p.perm);
export const RUNTIME_ALL: Perm[] = RUNTIME_PERMS.map((p) => p.perm);

export function oauthUrl(
  clientId: string,
  permissions: bigint,
  scopes = ['bot', 'applications.commands'],
): string {
  const q = new URLSearchParams({
    client_id: clientId,
    scope: scopes.join(' '),
    permissions: permissions.toString(),
  });
  return `https://discord.com/oauth2/authorize?${q.toString()}`;
}
