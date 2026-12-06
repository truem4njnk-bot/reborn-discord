/**
 * Snapshot of the blueprint that is live on the production server before the community restructure
 * (main @ 4dd0f31: 9 categories, 40 pre-launch channels). Used only to simulate the production migration in tests.
 */
import { BLUEPRINT } from '../../../src/config/blueprint/index.js';
import type { Blueprint } from '../../../src/config/blueprint/types.js';
import { CATEGORIES, CHANNELS } from './channels.js';
import { MESSAGES } from './content.js';

export const BLUEPRINT_V1: Blueprint = {
  ...BLUEPRINT,
  categories: CATEGORIES,
  channels: CHANNELS,
  messages: MESSAGES,
  retired: undefined,
};
