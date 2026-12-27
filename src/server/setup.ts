import type { Config } from './config.js';
import { Integrations, type SecretBox } from './integrations.js';
import { Bureau } from './bureau.js';
import { fileStorage, type Storage } from './store.js';

export function createStorage(config: Pick<Config, 'dataDir'>): Storage {
  return fileStorage(config.dataDir);
}

export interface Services {
  bureau: Bureau;
  integrations: Integrations;
}

/**
 * Bureau over live providers where credentials exist, from the environment or
 * from Settings, and mock ones everywhere else.
 */
export function createServices(
  config: Config,
  options: { secrets?: SecretBox; fetch?: typeof fetch } = {},
): Services {
  const storage = createStorage(config);
  const integrations = new Integrations(config, storage, options);
  const bureau = new Bureau(integrations.providers, storage, { historyDays: config.historyDays });
  return { bureau, integrations };
}

export function createBureau(config: Config): Bureau {
  return createServices(config).bureau;
}
