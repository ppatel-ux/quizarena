import { Component, computed, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';

import type { AttemptAnswer, AttemptAnswerValue, AttemptQuestion } from '../../../../core/models/question.models';
import { ShortTextQuestionComponent } from './short-text-question/short-text-question';

@Component({
  selector: 'app-question-renderer',
  imports: [MatButtonModule, ShortTextQuestionComponent],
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
    return Boolean(answer?.optionIds?.length || answer?.text || typeof answer?.value === 'boolean');
  });

  protected toggleOption(id: string, checked: boolean): void {
    const question = this.question();
    if (question.type !== 'multiple' || this.disabled() || this.readOnly()) return;

    // Keep the same order as the question, even when choices are clicked out of order.
    const selected = new Set(this.answer()?.optionIds);
    if (checked) selected.add(id);
    else selected.delete(id);

    const optionIds = question.options.map((option) => option.id).filter((id) => selected.has(id));
    this.answerChange.emit({ optionIds });
  }
}
