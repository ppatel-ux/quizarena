import { Component, computed, input, output } from '@angular/core';
import { MatRadioModule } from '@angular/material/radio';

import type {
  AttemptAnswer,
  AttemptAnswerValue,
  SingleChoiceQuestion as SingleChoiceQuestionModel,
} from '../../models/question.models';

@Component({
  selector: 'app-single-choice-question',
  imports: [MatRadioModule],
  template: `
    <mat-radio-group
      [value]="selectedOptionId()"
      [disabled]="disabled() || readOnly()"
      [attr.aria-label]="'Choose one answer for question ' + question().number"
      [attr.aria-describedby]="'question-text-' + question().id"
      (change)="selectOption($event.value)"
    >
      @for (option of question().options; track option.id) {
        <mat-radio-button class="answer-option" [value]="option.id">
          <span class="option-text">{{ option.text }}</span>
        </mat-radio-button>
      }
    </mat-radio-group>
  `,
  styles: [
    `
      :host {
        display: block;
        min-width: 0;
      }

      mat-radio-group {
        display: grid;
        gap: var(--qa-space-sm);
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
export class SingleChoiceQuestionComponent {
  readonly question = input.required<SingleChoiceQuestionModel>();
  readonly answer = input<AttemptAnswer | null>(null);
  readonly disabled = input(false);
  readonly readOnly = input(false);
  readonly answerChange = output<AttemptAnswerValue>();

  protected readonly selectedOptionId = computed(() => this.answer()?.optionIds?.[0] ?? null);

  protected selectOption(optionId: unknown): void {
    const question = this.question();
    if (
      this.disabled() ||
      this.readOnly() ||
      typeof optionId !== 'string' ||
      !question.options.some((option) => option.id === optionId)
    ) {
      return;
    }

    this.answerChange.emit({ optionIds: [optionId] });
  }
}
