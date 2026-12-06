import { ChannelType, type ForumChannel, type MessageCreateOptions, type ThreadChannel } from 'discord.js';
import type { BotContext } from '../core/context.js';
import { requireChannelId } from '../core/helpers.js';
import { UserError } from '../core/router.js';

/** Creates a bot-authored forum post (members cannot create posts directly in structured forums). */
export async function createForumPost(
  ctx: BotContext,
  channelKey: string,
  name: string,
  message: MessageCreateOptions,
  tagNames: string[] = [],
): Promise<ThreadChannel> {
  const channel = await ctx.client.channels.fetch(requireChannelId(ctx, channelKey));
  if (!channel || channel.type !== ChannelType.GuildForum)
    throw new UserError('This forum is not set up yet.');
  const forum = channel as ForumChannel;
  const appliedTags = tagNames
    .map((t) => forum.availableTags.find((x) => x.name.toLowerCase() === t.toLowerCase())?.id)
    .filter((x): x is string => Boolean(x))
    .slice(0, 5);
  return forum.threads.create({
    name: name.slice(0, 100),
    message: { allowedMentions: { parse: [] }, ...message } as never,
    appliedTags,
    autoArchiveDuration: 10080,
  });
}

/** Replaces moderated status tags on a forum post while keeping topic tags. */
export async function setStatusTag(
  thread: ThreadChannel,
  status: string | null,
  statusNames: string[],
): Promise<void> {
  const parent = thread.parent;
  if (!parent || parent.type !== ChannelType.GuildForum) return;
  const statusIds = new Set(
    parent.availableTags
      .filter((t) => statusNames.some((s) => s.toLowerCase() === t.name.toLowerCase()))
      .map((t) => t.id),
  );
  const keep = thread.appliedTags.filter((id) => !statusIds.has(id));
  const add = status
    ? parent.availableTags.find((t) => t.name.toLowerCase() === status.toLowerCase())?.id
    : undefined;
  await thread.setAppliedTags([...keep, ...(add ? [add] : [])].slice(0, 5));
}
