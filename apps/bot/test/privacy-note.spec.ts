import { UNANSWERED_RETENTION_DAYS } from '@shop-ai/types';
import { privacyNote } from '../src/assistant';

describe('privacyNote', () => {
  it.each([true, false])('says what not to write and how long questions are kept, assistant on: %s', (on) => {
    const note = privacyNote(on);
    expect(note).toContain('Не пишіть у питаннях особисті дані');
    expect(note).toContain(`до ${UNANSWERED_RETENTION_DAYS} днів`);
  });

  it('names the AI assistant only while it is on', () => {
    expect(privacyNote(true)).toContain('AI-асистент');
    expect(privacyNote(false)).not.toContain('AI');
  });
});
