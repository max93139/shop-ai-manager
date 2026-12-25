import { prisma } from '@shop-ai/database';
import { Bot } from 'grammy';
import { launchBot } from '../../src/launch';
import { stopOnSignals } from '../../src/shutdown';

/** A bot without network that is handling one update, with an open Prisma connection, when the signal arrives. */
const bot = new Bot('1:test', { botInfo: { id: 1, is_bot: true, first_name: 'Test', username: 'test_bot' } as any });
let polls = 0;
bot.api.config.use(async (_prev, method, _payload, signal) => {
  if (method !== 'getUpdates') return { ok: true, result: true as any };
  polls += 1;
  if (polls === 1) return { ok: true, result: [{ update_id: 1, message: { message_id: 1 } }] as any };
  const pending = setInterval(() => undefined, 1000);
  return new Promise((_resolve, reject) => {
    (signal as any)?.addEventListener('abort', () => {
      clearInterval(pending);
      reject(new Error('aborted'));
    });
  });
});
bot.use(async () => {
  await prisma.$queryRaw`SELECT 1`;
  console.log('handling');
  await new Promise((resolve) => setTimeout(resolve, 300));
  await prisma.$queryRaw`SELECT 1`;
  console.log('handled');
});

stopOnSignals(launchBot(bot), async () => {
  await prisma.$disconnect();
  console.log('disconnected');
});
