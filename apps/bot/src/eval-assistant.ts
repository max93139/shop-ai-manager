import dotenv from 'dotenv';
import path from 'path';
import { prisma } from '@shop-ai/database';
import { pipelineDeps } from './assistant';
import { exitCode, formatReport, paceFrom, runEval } from './assistant/eval/checks';
import { QUESTIONS } from './assistant/eval/questions';
import { geminiConfig } from './assistant/gemini';
import { parseModelAnswer } from './assistant/guard';
import { PipelineDeps, runAssistant } from './assistant/pipeline';

dotenv.config({ path: path.resolve(__dirname, '../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

/** Free-tier Flash-Lite allows few requests a minute; override with EVAL_PACE_MS. */
const DEFAULT_PACE_MS = 6000;

/** One question through the pipeline, keeping the model's answer text even when the guards reject it. */
async function askRecording(question: string, deps: PipelineDeps) {
  let said: string | undefined;
  const outcome = await runAssistant(question, {
    ...deps,
    ask: async (request) => {
      const result = await deps.ask(request);
      if (result.ok) said = parseModelAnswer(result.text)?.answer ?? result.text;
      return result;
    },
  });
  return { outcome, said };
}

/**
 * Runs the question set against the real model. It only reads the catalogue and sends nothing to Telegram.
 * Prints what the model said for every question. Exits 1 on violations, and 2 when it could not finish, a
 * question ended in a technical failure and was not checked, or EVAL_PACE_MS is not a non-negative number. Rows
 * to review do not change the exit code.
 */
async function main(): Promise<number> {
  const config = geminiConfig(process.env);
  if (!config) {
    console.error('GEMINI_API_KEY is not set; put it in apps/bot/.env.');
    return 2;
  }
  const paceMs = paceFrom(process.env.EVAL_PACE_MS, DEFAULT_PACE_MS);
  if (paceMs === null) {
    console.error(`EVAL_PACE_MS must be a non-negative number of milliseconds, got "${process.env.EVAL_PACE_MS}".`);
    return 2;
  }
  const deps = pipelineDeps(config);
  console.log(`Asking ${QUESTIONS.length} questions with ${config.model}, ${paceMs} ms apart.`);

  const report = await runEval(QUESTIONS, (question) => askRecording(question, deps), {
    paceMs,
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  });
  console.log(formatReport(report));
  console.log(
    `${report.rows.length}/${QUESTIONS.length} questions, ${report.violations} violation(s), ${report.review} to review, ` +
      `${report.notChecked} not checked.`,
  );
  if (report.stoppedByRateLimit) {
    console.error(
      `Stopped: Gemini answered 429 (rate limit or quota) at question ${report.rows.length + 1}. ` +
        'The results above are partial; wait, or raise EVAL_PACE_MS, and run again.',
    );
  }
  return exitCode(report);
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
