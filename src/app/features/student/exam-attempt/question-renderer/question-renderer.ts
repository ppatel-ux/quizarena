import { Component, computed, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';

import type {
  AttemptAnswer,
  AttemptAnswerValue,
  AttemptQuestion,
} from '../models/question.models';
import { MultipleChoiceQuestionComponent } from './multiple-choice-question/multiple-choice-question';
import { ShortTextQuestionComponent } from './short-text-question/short-text-question';
import { SingleChoiceQuestionComponent } from './single-choice-question/single-choice-question';
import { TrueFalseQuestionComponent } from './true-false-question/true-false-question';

@Component({
  selector: 'app-question-renderer',
  imports: [
    MatButtonModule,
    MultipleChoiceQuestionComponent,
    ShortTextQuestionComponent,
    SingleChoiceQuestionComponent,
    TrueFalseQuestionComponent,
  ],
  templateUrl: './question-renderer.html',
  styleUrl: './question-renderer.scss',
})
export class QuestionRenderer {
  readonly question = input.required<AttemptQuestion>();
  readonly answer = input<AttemptAnswer | null>(null);
  readonly disabled = input(false);
  readonly readOnly = input(false);
  readonly answerChange = output<AttemptAnswerValue>();
  readonly clearAnswer = output<void>();

  protected readonly answerInstructions = computed(() => {
    switch (this.question().type) {
      case 'single':
        return 'Select one answer.';
      case 'multiple':
        return 'Select all answers that apply.';
      case 'truefalse':
        return 'Choose True or False.';
      case 'text':
        return 'Enter a short answer.';
    }

    return 'Choose an answer for this question.';
  });

  protected readonly hasAnswerValue = computed(() => {
    const answer = this.answer();
    return (
      answer !== null &&
      (answer.optionIds !== undefined ||
        answer.value !== undefined ||
        answer.text !== undefined)
    );
  });
}
