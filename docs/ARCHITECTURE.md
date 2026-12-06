# Architecture

```
src/
  core/        env (zod), logger (pino + secret scrubbing), db (node:sqlite, migrations), permission helpers
  config/      brand, blueprint (roles, channels, content, AutoMod, guild settings), permission profiles,
               external bot registry, custom IDs
  builder/     REST API adapter, desired-state, planner, executor + journal, rollback, backup, report, CLI
  bot/         client bootstrap, interaction router, modules, schedulers, health server
  scripts/     deploy-commands, db backup, invite URLs, permission audit, structure doc generator
tests/         unit + integration (in-memory Discord REST fake)
deploy/        systemd units, logrotate, journald, backup cron
```

## Two independent programs sharing one database

- **Server Builder** (`npm run builder`) — a one-shot CLI that talks only to Discord REST. It turns the blueprint for a
  stage into a desired state, diffs it with the live guild, and produces an ordered plan.
- **Community Bot** (`npm run bot`) — a long-running gateway client. It reads the builder's `resources` table to find
  channels and roles by blueprint key, so renaming a channel in Discord does not break the bot.

## Builder pipeline

1. `blueprintForStage(stage)` — stages are cumulative (prelaunch ⊂ launch ⊂ scale).
2. Desired payloads contain references (`{{role:moderator}}`, `{{channel:rules}}`) resolved at execution time.
3. Planner matches live objects by stored ID, then by name (adoption), and emits ops in dependency order: roles →
   categories → text channels → Community enablement → announcement/stage channels → settings → AutoMod → panels → role
   order. Unchanged objects produce no ops (idempotent).
4. Plan hash = sha256 of the canonical plan. `apply` recomputes the plan and refuses to run if the hash differs.
5. Executor backs up the guild, runs ops, journals each change (before/after) and records the run. Optional ops
   (cosmetic) continue on failure; required ops stop the run.
6. Rollback walks a run's journal in reverse.

Rate limits are handled by `@discordjs/rest` (bucket queues, 429 retry), tested against the fake.

## Bot runtime

- Router: custom IDs `module:action[:args]`, longest-prefix routing; slash commands by name; access level enforced
  before handlers; user-facing errors (`UserError`) vs. hidden internal errors.
- Modules: onboarding, tickets, moderation, engagement, marketplace, growth, external bots, admin. Each contributes
  commands, components, event listeners and scheduled jobs.
- Scheduler: DB backup (daily), bump reminders, weekly growth report, external bot monitor (5 min), member count + milestones (hourly).
- Health: HTTP `/healthz` (DB) and `/readyz` (gateway).

## Data model (SQLite)

Core: `kv`, `guild_config`, `resources`, `builder_runs`, `builder_journal`.
Community: `members`, `member_events`, `tickets`, `warnings`, `mod_cases`, `reports`, `suggestions`, `votes`,
`ama_sessions`, `ama_questions`, `submissions`, `reputation`, `daily_stats`, `user_activity`.
Growth: `bumps`, `invites`, `milestones`, `external_bots`, `scheduled_jobs`.
Migrations are append-only and transactional.

## Key decisions

- `node:sqlite` (built into Node 22) instead of a native addon: no compiler on ARM VMs.
- Granular permissions instead of Administrator, generated from the blueprint so they cannot drift.
- Native Discord polls and scheduled events instead of custom implementations.
- Bots never moderate other bots; responsibilities with third-party bots are split (see `EXTERNAL_BOTS.md`).
