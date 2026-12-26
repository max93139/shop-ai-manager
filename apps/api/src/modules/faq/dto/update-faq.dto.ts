import { AnswerField, EnabledField, Omittable, PhrasesField, QuestionField } from './faq-fields';

export class UpdateFaqDto {
  @Omittable()
  @QuestionField()
  question?: string;

  @Omittable()
  @PhrasesField()
  phrases?: string[];

  @Omittable()
  @AnswerField()
  answer?: string;

  @Omittable()
  @EnabledField()
  enabled?: boolean;
}
