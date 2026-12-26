import { readFileSync } from 'fs';
import { join } from 'path';
import { GEMINI_TIMEOUT_MS } from '../src/assistant/gemini';
import { DRAIN_MS } from '../src/launch';
import { CLEANUP_MS } from '../src/shutdown';

/** Database reads before and after the model call: the search, the FAQ and the fresh stock read. */
const DATABASE_READS_MS = 5000;

describe('shutdown timing', () => {
  it('drains longer than a model call and the database reads around it', () => {
    expect(DRAIN_MS).toBeGreaterThanOrEqual(GEMINI_TIMEOUT_MS + DATABASE_READS_MS);
  });

  it('gets a stop grace period from Docker longer than the drain and the cleanup', () => {
    const compose = readFileSync(join(__dirname, '../../../docker-compose.yml'), 'utf8');
    const bot = /\n {2}bot:\n((?: {4}.*\n|\s*\n)+)/.exec(compose)?.[1] ?? '';
    const grace = /\n {4}stop_grace_period: (\d+)s\n/.exec(`\n${bot}`)?.[1];
    expect(Number(grace) * 1000).toBeGreaterThan(DRAIN_MS + CLEANUP_MS);
  });
});
