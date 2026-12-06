import type { BotModule } from '../core/registry.js';
import { adminModule } from './admin.js';
import { engagementModule } from './engagement.js';
import { externalBotsModule } from './externalBots.js';
import { growthModule } from './growth.js';
import { marketplaceModule } from './marketplace.js';
import { moderationModule } from './moderation.js';
import { onboardingModule } from './onboarding.js';
import { ticketsModule } from './tickets.js';

export const MODULES: BotModule[] = [
  onboardingModule,
  moderationModule,
  ticketsModule,
  engagementModule,
  marketplaceModule,
  growthModule,
  externalBotsModule,
  adminModule,
];

export function allCommandData() {
  return MODULES.flatMap((m) => [
    ...(m.commands ?? []).map((c) => c.data),
    ...(m.contextCommands ?? []).map((c) => c.data),
  ]);
}
