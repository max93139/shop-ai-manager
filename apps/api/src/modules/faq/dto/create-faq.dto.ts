import { IsUUID } from 'class-validator';
import { AnswerField, EnabledField, Omittable, PhrasesField, QuestionField } from './faq-fields';

export class CreateFaqDto {
  @QuestionField()
  question!: string;

  @Omittable()
  @PhrasesField()
  phrases?: string[];

  @AnswerField()
  answer!: string;

  @Omittable()
  @EnabledField()
  enabled?: boolean;

  /** The unanswered question this entry answers; it is removed from the list. */
  @Omittable()
  @IsUUID()
  sourceQuestionId?: string;
}
