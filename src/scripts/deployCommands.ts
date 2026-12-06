import { REST, Routes } from 'discord.js';
import { allCommandData } from '../bot/modules/index.js';
import { loadDotEnvFile, loadEnv } from '../core/env.js';

/** Registers slash commands for the REBORN guild only (instant propagation, not exposed elsewhere). */
async function main() {
  loadDotEnvFile();
  const env = loadEnv();
  const rest = new REST({ version: '10' }).setToken(env.DISCORD_TOKEN);
  const body = allCommandData();
  const res = (await rest.put(Routes.applicationGuildCommands(env.DISCORD_CLIENT_ID, env.DISCORD_GUILD_ID), {
    body,
  })) as unknown[];
  console.log(`Registered ${res.length} commands for guild ${env.DISCORD_GUILD_ID}.`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
