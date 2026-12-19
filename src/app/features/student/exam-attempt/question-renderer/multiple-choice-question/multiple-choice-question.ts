import { Component, input, output } from '@angular/core';
import { MatCheckboxModule } from '@angular/material/checkbox';

import type {
  AttemptAnswer,
  AttemptAnswerValue,
  MultipleChoiceQuestion as MultipleChoiceQuestionModel,
} from '../../models/question.models';

@Component({
  selector: 'app-multiple-choice-question',
  imports: [MatCheckboxModule],
  template: `
    <fieldset
      class="option-group"
      [attr.aria-describedby]="'question-text-' + question().id"
    >
      <legend>Select all that apply for question {{ question().number }}</legend>
      @for (option of question().options; track option.id) {
        <mat-checkbox
          class="answer-option"
          [checked]="isSelected(option.id)"
          [disabled]="disabled() || readOnly()"
          (change)="updateSelection(option.id, $event.checked)"
        >
          <span class="option-text">{{ option.text }}</span>
        </mat-checkbox>
      }
    </fieldset>
  `,
  styles: [
    `
      :host {
        display: block;
        min-width: 0;
      }

      .option-group {
        display: grid;
        gap: var(--qa-space-sm);
        min-width: 0;
        margin: 0;
        padding: 0;
        border: 0;
      }

      .option-group legend {
        margin-bottom: var(--qa-space-sm);
        color: var(--qa-color-text-secondary);
      }

      .answer-option {
        display: block;
        width: 100%;
        min-height: 44px;
      }

      .option-text {
        display: block;
        overflow-wrap: anywhere;
        white-space: normal;
      }
    `,
  ],
})
export class MultipleChoiceQuestionComponent {
  readonly question = input.required<MultipleChoiceQuestionModel>();
  readonly answer = input<AttemptAnswer | null>(null);
  readonly disabled = input(false);
  readonly readOnly = input(false);
  readonly answerChange = output<AttemptAnswerValue>();

  protected isSelected(optionId: string): boolean {
    return this.answer()?.optionIds?.includes(optionId) ?? false;
  }

  protected updateSelection(optionId: string, checked: boolean): void {
    const question = this.question();
    if (
      this.disabled() ||
      this.readOnly() ||
      !question.options.some((option) => option.id === optionId)
    ) {
      return;
    }

    const selectedOptionIds = new Set(this.answer()?.optionIds ?? []);
    if (checked) {
      selectedOptionIds.add(optionId);
    } else {
      selectedOptionIds.delete(optionId);
    }

    const optionIds = question.options
      .filter((option) => selectedOptionIds.has(option.id))
      .map((option) => option.id);
    this.answerChange.emit({ optionIds });
  }
}
