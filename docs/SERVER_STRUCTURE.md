# REBORN Discord — Server Structure

> Generated from `src/config/blueprint` by `npm run docs:structure`. Do not edit by hand.

## Stages

Stages are additive. Activating a later stage only creates what is new; nothing is removed.

- **Pre-Launch** (`prelaunch`): 27 channel(s)
- **Public Launch** (`launch`): 1 channel(s) — 🔊 Coworking
- **Scale** (`scale`): 3 channel(s) — 🎤・ama-sessions, 💼・services-and-hiring, 🎙️ Town Hall

Archived channels (retired by the Pre-Launch restructure) are kept only on servers where they already exist: moved to ARCHIVE, hidden from members, read-only for staff. They are never created on a new server.

## Visible channels per member group

| Member group             | Pre-Launch | Public Launch | Scale |
| ------------------------ | ---------- | ------------- | ----- |
| New member (unverified)  | 3          | 3             | 3     |
| Verified member          | 13         | 14            | 17    |
| Verified + Bump Reminder | 14         | 15            | 18    |
| Moderator                | 40         | 41            | 44    |
| Administrator            | 40         | 41            | 44    |
| Founder                  | 40         | 41            | 44    |

Staff counts include the archive on a migrated server. Discord default channels left from server creation are not managed and not counted (see docs/MIGRATION.md).

## Categories and channels

### START HERE

| Channel            | Type         | Stage      | Access                                               | Purpose                                                                                                  |
| ------------------ | ------------ | ---------- | ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| #👋・welcome       | Text         | Pre-Launch | Everyone (incl. unverified) · read-only (staff post) | Welcome to REBORN. Every project deserves a second life. About, roadmap and verification.                |
| #📜・rules         | Text         | Pre-Launch | Everyone (incl. unverified) · read-only (staff post) | Read and accept the rules to unlock the community.                                                       |
| #📢・announcements | Announcement | Pre-Launch | Everyone (incl. unverified) · read-only (staff post) | Official REBORN news, development updates and events. Follow this channel to get updates in your server. |
| #🎭・choose-roles  | Text         | Pre-Launch | Verified members · read-only (staff post)            | Getting started, interests and opt-in notifications. Change them any time.                               |

### COMMUNITY

| Channel            | Type                   | Stage      | Access                                                                                                                   | Purpose                                                                                                            |
| ------------------ | ---------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| #💬・general       | Text                   | Pre-Launch | Verified members · open                                                                                                  | Main conversation. Keep it friendly, keep it useful.                                                               |
| #👤・introductions | Text (slowmode 21600s) | Pre-Launch | Verified members · open                                                                                                  | Who you are, what you build, what you are looking for. One introduction per member.                                |
| #🌐・web3-talk     | Text (slowmode 5s)     | Pre-Launch | Verified members · open                                                                                                  | Protocols, infrastructure, market structure. No shilling, no price calls.                                          |
| #🎤・ama-sessions  | Forum                  | Scale      | Verified members · posts via bot commands, replies open                                                                  | Archive of AMA sessions. Each session has its own post with questions and answers.                                 |
| #🔔・bump          | Text                   | Pre-Launch | Founder, REBORN Team, Administrator, Moderator, Community Manager, Bump Reminder · open · Integration: DISBOARD may post | Help REBORN grow: run /bump (DISBOARD) when it is available. Visible to members with Bump Reminder. Commands only. |

### BUILDERS & MARKETPLACE

| Channel                                                                                                 | Type                 | Stage      | Access                                                  | Purpose                                                                                       |
| ------------------------------------------------------------------------------------------------------- | -------------------- | ---------- | ------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| #🚀・project-showcase                                                                                   | Forum                | Pre-Launch | Verified members · posts via bot commands, replies open | Show what you built with /showcase. Constructive feedback only. Not a marketplace listing.    |
| #🤝・networking                                                                                         | Forum                | Pre-Launch | Verified members · open                                 | Find cofounders, developers and collaborators, or build in public. Pick a tag for every post. |
| Structured cofounder requests: /cofounder. Reply in the post first; move to DMs only by mutual consent. |
| Never pay to "join" a team.                                                                             |
| #♻️・marketplace                                                                                        | Forum (slowmode 10s) | Pre-Launch | Verified members · open                                 | Community marketplace. Listings are community submissions, not verified REBORN offers.        |
| Selling, Buying and Project Revival posts are created with /listing (structured, reviewed).             |
| Use the Discussion tag for questions, valuations and handovers. Never send funds via DM.                |
| #💼・services-and-hiring                                                                                | Forum                | Scale      | Verified members · open                                 | Offer services or hire builders. No upfront payment requests in public threads.               |

### SUPPORT

| Channel                                                                                                     | Type  | Stage      | Access                                    | Purpose                                                                                                   |
| ----------------------------------------------------------------------------------------------------------- | ----- | ---------- | ----------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| #💡・feedback                                                                                               | Forum | Pre-Launch | Verified members · open                   | Feature requests, bug reports and suggestions for REBORN. Pick a tag for every post.                      |
| Structured suggestions with voting: /suggest. Private feedback: /feedback. Status tags are set by the team. |
| #🎫・support                                                                                                | Text  | Pre-Launch | Verified members · read-only (staff post) | Open a private ticket, report a scam or read the FAQ. Tickets are private threads only you and staff see. |

### VOICE

| Channel             | Type  | Stage         | Access                  | Purpose |
| ------------------- | ----- | ------------- | ----------------------- | ------- |
| 🔊 Community Lounge | Voice | Pre-Launch    | Verified members · open |         |
| 🔊 Coworking        | Voice | Public Launch | Verified members · open |         |
| 🎙️ Town Hall        | Stage | Scale         | Verified members · open |         |

### TEAM — PRIVATE

| Channel           | Type  | Stage      | Access                                                                   | Purpose                                                          |
| ----------------- | ----- | ---------- | ------------------------------------------------------------------------ | ---------------------------------------------------------------- |
| #team-chat        | Text  | Pre-Launch | Founder, REBORN Team, Administrator, Moderator, Community Manager · open | Internal team discussion.                                        |
| #mod-queue        | Text  | Pre-Launch | Founder, REBORN Team, Administrator, Moderator, Community Manager · open | Reports, new tickets and items waiting for a moderator decision. |
| #growth-reports   | Text  | Pre-Launch | Founder, REBORN Team, Administrator, Moderator, Community Manager · open | Weekly growth, retention, invite source and DISBOARD reports.    |
| #private-feedback | Text  | Pre-Launch | Founder, REBORN Team, Administrator, Moderator, Community Manager · open | Private feedback submitted with /feedback.                       |
| Team Room         | Voice | Pre-Launch | Founder, REBORN Team, Administrator, Moderator, Community Manager · open |                                                                  |

### SYSTEMS — PRIVATE

| Channel            | Type | Stage      | Access                                                                | Purpose                                                                    |
| ------------------ | ---- | ---------- | --------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| #mod-log           | Text | Pre-Launch | Founder, Administrator, Moderator · open                              | Moderation actions: warnings, timeouts, deletions, false-positive reviews. |
| #member-log        | Text | Pre-Launch | Founder, Administrator, Moderator · open                              | Joins, leaves, verifications, invite attribution.                          |
| #ticket-log        | Text | Pre-Launch | Founder, Administrator, Moderator · open                              | Ticket notifications and transcripts.                                      |
| #automod-log       | Text | Pre-Launch | Founder, Administrator, Moderator · open                              | Native Discord AutoMod alerts and Discord safety alerts.                   |
| #wick-log          | Text | Pre-Launch | Founder, Administrator, Moderator · open · Integration: Wick may post | Wick security logs (anti-nuke, anti-raid). Configure Wick to log here.     |
| #bot-status        | Text | Pre-Launch | Founder, Administrator, Moderator · open                              | Availability of REBORN Bot and integrated third-party bots.                |
| #bot-log           | Text | Pre-Launch | Founder, Administrator, Moderator · open                              | REBORN Bot operational events, configuration changes and builder runs.     |
| #community-updates | Text | Pre-Launch | Founder, Administrator, Moderator · open                              | Discord Community Server updates channel (required by Discord).            |

### ARCHIVE

| Channel                 | Type         | Stage      | Access                         | Purpose                                                                                                                                                                            |
| ----------------------- | ------------ | ---------- | ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #getting-started        | Text         | Pre-Launch | Staff only · read-only archive | Archived during the Pre-Launch restructure. Read-only, staff only. Previously: How this server works and where to begin.                                                           |
| #about-reborn           | Text         | Pre-Launch | Staff only · read-only archive | Archived during the Pre-Launch restructure. Read-only, staff only. Previously: What REBORN is, who it is for, and how it works.                                                    |
| #roadmap                | Text         | Pre-Launch | Staff only · read-only archive | Archived during the Pre-Launch restructure. Read-only, staff only. Previously: Where REBORN is heading. Updated by the team.                                                       |
| #development-updates    | Announcement | Pre-Launch | Staff only · read-only archive | Archived during the Pre-Launch restructure. Read-only, staff only. Previously: Build log from the REBORN team: shipped features, fixes and progress.                               |
| #feature-requests       | Forum        | Pre-Launch | Staff only · read-only archive | Archived during the Pre-Launch restructure. Read-only, staff only. Previously: Feature requests before the restructure. New suggestions go to the feedback forum.                  |
| #off-topic              | Text         | Pre-Launch | Staff only · read-only archive | Archived during the Pre-Launch restructure. Read-only, staff only. Previously: Everything else. Rules still apply.                                                                 |
| #build-in-public        | Forum        | Pre-Launch | Staff only · read-only archive | Archived during the Pre-Launch restructure. Read-only, staff only. Previously: Build logs before the restructure. New build logs go to the networking forum (Build in Public tag). |
| #developer-talk         | Text         | Pre-Launch | Staff only · read-only archive | Archived during the Pre-Launch restructure. Read-only, staff only. Previously: Engineering talk: stacks, smart contracts, infra, code review.                                      |
| #marketplace-discussion | Text         | Pre-Launch | Staff only · read-only archive | Archived during the Pre-Launch restructure. Read-only, staff only. Previously: Marketplace talk before the restructure. Continue in the marketplace forum (Discussion tag).        |
| #faq                    | Text         | Pre-Launch | Staff only · read-only archive | Archived during the Pre-Launch restructure. Read-only, staff only. Previously: Answers to common questions. Now in the support panel.                                              |
| #report-a-scam          | Text         | Pre-Launch | Staff only · read-only archive | Archived during the Pre-Launch restructure. Read-only, staff only. Previously: Scam reports. Now a button in the support panel and the Report message app.                         |
| #events                 | Text         | Pre-Launch | Staff only · read-only archive | Archived during the Pre-Launch restructure. Read-only, staff only. Previously: Events. Now announced in announcements and Discord Events.                                          |
| Builders Room           | Voice        | Pre-Launch | Staff only · read-only archive |                                                                                                                                                                                    |

### LEGACY — EMPTY (kept only if it exists)

| Channel | Type | Stage | Access | Purpose |
| ------- | ---- | ----- | ------ | ------- |

## Forum tags

- **#🎤・ama-sessions**: Upcoming, Archived
- **#🚀・project-showcase**: SaaS, Web3, AI, Mobile, Dev Tools, Community, Other
- **#🤝・networking** (tag required): Find a Cofounder, Looking for Developers, Collaboration, Build in Public, Filled (bot/staff only)
- **#♻️・marketplace** (tag required): Selling (bot/staff only), Buying (bot/staff only), Project Revival (bot/staff only), Discussion, SaaS, Web3, Mobile, Community, Content, Other, Sold (bot/staff only), Revived (bot/staff only), Closed (bot/staff only)
- **#💼・services-and-hiring** (tag required): Hiring, For Hire, Audit
- **#💡・feedback** (tag required): Feature Request, Bug Report, Suggestion, Under Review (bot/staff only), Planned (bot/staff only), Shipped (bot/staff only), Declined (bot/staff only)

## Roles (top → bottom)

| Role                  | Kind         | Color   | Self-assignable | Permissions                                                                                                                                                                                                                                                                                                                            | Description                                                                                                   |
| --------------------- | ------------ | ------- | --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Founder               | staff        | #FFFFFF | no              | ViewAuditLog, ViewGuildInsights, ManageGuild, ManageRoles, ManageChannels, ManageWebhooks, ManageGuildExpressions, CreateGuildExpressions, ManageEvents, CreateEvents, KickMembers, BanMembers, ModerateMembers, ManageMessages, PinMessages, ManageThreads, ManageNicknames, MentionEveryone, MuteMembers, DeafenMembers, MoveMembers | REBORN founders. Full administrative scope.                                                                   |
| REBORN Team           | staff        | #0A66FF | no              | —                                                                                                                                                                                                                                                                                                                                      | Identity role for REBORN employees. Grants team channel access, no moderation powers by itself.               |
| Administrator         | staff        | #0B1FD6 | no              | ViewAuditLog, ViewGuildInsights, ManageGuild, ManageRoles, ManageChannels, ManageWebhooks, ManageGuildExpressions, CreateGuildExpressions, ManageEvents, CreateEvents, KickMembers, BanMembers, ModerateMembers, ManageMessages, PinMessages, ManageThreads, ManageNicknames, MentionEveryone, MuteMembers, DeafenMembers, MoveMembers | Server administration.                                                                                        |
| Moderator             | staff        | #3D85FF | no              | ViewAuditLog, KickMembers, BanMembers, ModerateMembers, ManageMessages, PinMessages, ManageThreads, ManageNicknames, MuteMembers, DeafenMembers, MoveMembers                                                                                                                                                                           | Moderation: warnings, timeouts, reports, tickets.                                                             |
| Community Manager     | staff        | #6EA3FF | no              | ManageEvents, CreateEvents, ManageThreads, ManageMessages, PinMessages, MentionEveryone                                                                                                                                                                                                                                                | Events, announcements, community programs.                                                                    |
| REBORN Bot            | system       | none    | no              | —                                                                                                                                                                                                                                                                                                                                      | Managed integration role created by Discord when the bot is invited. The builder only verifies its position.  |
| Integration: DISBOARD | system       | none    | no              | —                                                                                                                                                                                                                                                                                                                                      | Applied by REBORN Bot to DISBOARD only. Channel access: #bump.                                                |
| Integration: Wick     | system       | none    | no              | —                                                                                                                                                                                                                                                                                                                                      | Applied by REBORN Bot to Wick only. Read access to community channels, write access to #wick-log.             |
| Integration: Statbot  | system       | none    | no              | —                                                                                                                                                                                                                                                                                                                                      | Applied by REBORN Bot to Statbot only. Read-only access to community channels for analytics.                  |
| Early Supporter       | status       | #A8C8FF | no              | —                                                                                                                                                                                                                                                                                                                                      | Members who joined and contributed before public launch.                                                      |
| Community Member      | status       | none    | no              | —                                                                                                                                                                                                                                                                                                                                      | Earned through sustained, genuine participation. Unlocks structured marketplace submissions (anti-scam gate). |
| Verified Member       | status       | none    | no              | CreateInstantInvite, ChangeNickname                                                                                                                                                                                                                                                                                                    | Accepted the rules and passed verification. Grants access to the community.                                   |
| Founder / Builder     | interest     | none    | yes             | —                                                                                                                                                                                                                                                                                                                                      | Building or running a project.                                                                                |
| Developer             | interest     | none    | yes             | —                                                                                                                                                                                                                                                                                                                                      | Writes code, ships products.                                                                                  |
| Buyer                 | interest     | none    | yes             | —                                                                                                                                                                                                                                                                                                                                      | Looking to acquire projects.                                                                                  |
| Seller                | interest     | none    | yes             | —                                                                                                                                                                                                                                                                                                                                      | Looking to sell or hand over a project.                                                                       |
| Event Alerts          | notification | none    | yes             | —                                                                                                                                                                                                                                                                                                                                      | Opt-in pings for AMAs, Spaces and community events.                                                           |
| Bump Reminder         | notification | none    | yes             | —                                                                                                                                                                                                                                                                                                                                      | Opt-in ping when the next DISBOARD bump is available. Never assigned automatically.                           |

@everyone baseline: ViewChannel, ReadMessageHistory, AddReactions, UseApplicationCommands, SendMessages, SendMessagesInThreads, CreatePublicThreads, EmbedLinks, AttachFiles, UseExternalEmojis, Connect, Speak, Stream, UseVAD, RequestToSpeak. Visibility is controlled per category.

## Native AutoMod rules

| Rule                                     | Trigger         | Actions                      |
| ---------------------------------------- | --------------- | ---------------------------- |
| REBORN · Wallet & support scams          | Keyword / regex | block, alert                 |
| REBORN · Harmful language                | Keyword preset  | block, alert                 |
| REBORN · Spam                            | Spam            | block, alert                 |
| REBORN · Mention spam                    | Mention spam    | block, alert, timeout        |
| REBORN · Staff impersonation in profiles | Member profile  | block_interaction (optional) |

## Guild settings

- Verification level: 2 (Medium: registered on Discord for 5+ minutes)
- Explicit content filter: 2 (scan all members)
- Default notifications: mentions only
- Community: enabled, rules → rules, updates → #community-updates, safety alerts → #automod-log
- System messages → #member-log (join messages suppressed; the bot logs joins with invite attribution)

## Bot permission profiles

**Build (temporary):** ManageGuild, ManageRoles, ManageChannels, ViewChannel, SendMessages, EmbedLinks, ReadMessageHistory, PinMessages, ManageMessages, ViewAuditLog, ViewGuildInsights, ManageWebhooks, ManageGuildExpressions, CreateGuildExpressions, ManageEvents, CreateEvents, KickMembers, BanMembers, ModerateMembers, ManageThreads, ManageNicknames, MentionEveryone, MuteMembers, DeafenMembers, MoveMembers, CreateInstantInvite, ChangeNickname, AddReactions, UseApplicationCommands, SendMessagesInThreads, CreatePublicThreads, AttachFiles, UseExternalEmojis, Connect, Speak, Stream, UseVAD, RequestToSpeak, CreatePrivateThreads

**Runtime (24/7):**

- ViewChannel — Read channels it operates in
- SendMessages — Panels, logs, replies
- SendMessagesInThreads — Tickets, AMA threads, forum posts
- EmbedLinks — Branded embeds
- AttachFiles — Ticket transcripts
- ReadMessageHistory — Transcripts, panel updates
- ManageMessages — Delete spam/phishing messages
- PinMessages — Pin panels
- ManageThreads — Lock/archive tickets, apply forum status tags
- CreatePrivateThreads — Private ticket threads
- CreatePublicThreads — AMA question threads, forum posts
- ManageRoles — Verification, interest and notification roles (only roles below its own)
- ModerateMembers — Timeouts
- ManageEvents — Scheduled events and AMAs
- CreateEvents — Scheduled events and AMAs
- MentionEveryone — Ping opt-in notification roles (roles are not mentionable by members)
- CreateInstantInvite — Labeled campaign invites
- SendPolls — Community polls
- ManageGuild (optional) — Read invite use counts for invite tracking (Discord requirement)
- ViewAuditLog (optional) — Identify who added an unapproved bot

## Integrations

- **DISBOARD** (role "Integration: DISBOARD"): Public server listing. Members run /bump manually every 2 hours to move REBORN up the listing. Requested permissions: ViewChannel, SendMessages, EmbedLinks, ReadMessageHistory, CreateInstantInvite.
- **Wick** (role "Integration: Wick"): Second security layer: anti-nuke (mass channel/role deletion, mass bans, rogue admin actions). Requested permissions: ViewChannel, ReadMessageHistory, SendMessages, EmbedLinks, ViewAuditLog, ManageRoles, ManageChannels, ManageWebhooks, KickMembers, BanMembers, ModerateMembers, ManageMessages.
- **Statbot** (role "Integration: Statbot"): Analytics dashboard (messages, voice, members). REBORN Bot keeps its own privacy-light growth stats. Requested permissions: ViewChannel, ReadMessageHistory, SendMessages, EmbedLinks.
