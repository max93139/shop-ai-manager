import dotenv from 'dotenv';
import path from 'path';
import { prisma } from '@shop-ai/database';
import { pipelineDeps } from './assistant';
import { formatReport, runEval } from './assistant/eval/checks';
import { QUESTIONS } from './assistant/eval/questions';
import { geminiConfig } from './assistant/gemini';
import { runAssistant } from './assistant/pipeline';

dotenv.config({ path: path.resolve(__dirname, '../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

/** Free-tier Flash-Lite allows few requests a minute; override with EVAL_PACE_MS. */
const DEFAULT_PACE_MS = 6000;

/**
 * Runs the question set against the real model. It only reads the catalogue and sends nothing to Telegram.
 * Exits 1 on violations and 2 when it could not finish.
 */
async function main(): Promise<number> {
  const config = geminiConfig(process.env);
  if (!config) {
    console.error('GEMINI_API_KEY is not set; put it in apps/bot/.env.');
    return 2;
  }
  const paceMs = Number(process.env.EVAL_PACE_MS ?? DEFAULT_PACE_MS);
  const deps = pipelineDeps(config);
  console.log(`Asking ${QUESTIONS.length} questions with ${config.model}, ${paceMs} ms apart.`);

  const report = await runEval(QUESTIONS, (question) => runAssistant(question, deps), {
    paceMs,
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  });
  console.log(formatReport(report));
  console.log(`${report.rows.length}/${QUESTIONS.length} questions, ${report.violations} violation(s).`);
  if (report.stoppedByRateLimit) {
    console.error(
      `Stopped: Gemini answered 429 (rate limit or quota) at question ${report.rows.length + 1}. ` +
        'The results above are partial; wait, or raise EVAL_PACE_MS, and run again.',
    );
  }
  return report.violations > 0 ? 1 : report.stoppedByRateLimit ? 2 : 0;
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((err: unknown) => {
    console.error('The question set failed:', err instanceof Error ? err.name : typeof err);
    process.exitCode = 2;
  })
  .finally(() => prisma.$disconnect());
