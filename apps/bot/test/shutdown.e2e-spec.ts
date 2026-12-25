import { spawn } from 'child_process';
import path from 'path';

/** Runs the fixture bot, sends `signals` once it is handling an update, and resolves when the process has ended. */
function runAndSignal(signals: NodeJS.Signals[]) {
  const args = ['-r', 'ts-node/register/transpile-only', path.join(__dirname, 'fixtures/signal-bot.ts')];
  const child = spawn(process.execPath, args, {
    cwd: path.resolve(__dirname, '..'),
    // Jest changes only its own copy of process.env, so the test database has to be passed on.
    env: { ...process.env },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const killer = setTimeout(() => child.kill('SIGKILL'), 15000);
  let output = '';
  let signalled = false;
  child.stdout.on('data', (chunk) => {
    output += chunk;
    if (signalled || !output.includes('handling')) return;
    signalled = true;
    signals.forEach((signal) => child.kill(signal));
  });
  return new Promise<{ code: number | null; output: string[] }>((resolve) => {
    child.on('close', (code) => {
      clearTimeout(killer);
      resolve({ code, output: output.trim().split('\n') });
    });
  });
}

describe('stopOnSignals', () => {
  it.each([[['SIGTERM']], [['SIGINT']], [['SIGINT', 'SIGTERM']]] as NodeJS.Signals[][][])(
    'on %j finishes the running handler, disconnects once and exits',
    async (signals) => {
      const result = await runAndSignal(signals);
      expect(result).toEqual({ code: 0, output: ['handling', 'handled', 'disconnected'] });
    },
  );
});
