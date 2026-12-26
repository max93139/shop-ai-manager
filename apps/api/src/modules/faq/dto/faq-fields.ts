import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsNotEmpty, IsString, MaxLength, ValidateIf } from 'class-validator';
import { FAQ_LIMITS } from '@shop-ai/types';

const trim = (value: unknown) => (typeof value === 'string' ? value.trim() : value);

/** Unlike `@IsOptional()`, skips validation only for an absent field, so `null` is still rejected. */
export const Omittable = () => ValidateIf((_, value) => value !== undefined);

const TextField = (maxLength: number) =>
  applyDecorators(
    Transform(({ value }) => trim(value)),
    IsString(),
    IsNotEmpty(),
    MaxLength(maxLength),
  );

export const QuestionField = () => TextField(FAQ_LIMITS.question);

export const AnswerField = () => TextField(FAQ_LIMITS.answer);

export const PhrasesField = () =>
  applyDecorators(
    Transform(({ value }) => (Array.isArray(value) ? value.map(trim) : value)),
    IsArray(),
    ArrayMaxSize(FAQ_LIMITS.phrases),
    IsString({ each: true }),
    MaxLength(FAQ_LIMITS.phrase, { each: true }),
  );

export const EnabledField = () => IsBoolean();
