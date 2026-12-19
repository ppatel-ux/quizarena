import { Component, computed, input, output } from '@angular/core';
import { MatRadioModule } from '@angular/material/radio';

import type {
  AttemptAnswer,
  AttemptAnswerValue,
  TrueFalseQuestion as TrueFalseQuestionModel,
} from '../../models/question.models';

@Component({
  selector: 'app-true-false-question',
  imports: [MatRadioModule],
  template: `
    <mat-radio-group
      [value]="selectedValue()"
      [disabled]="disabled() || readOnly()"
      [attr.aria-label]="'Choose true or false for question ' + question().number"
      [attr.aria-describedby]="'question-text-' + question().id"
      (change)="selectValue($event.value)"
    >
      <mat-radio-button class="answer-option" [value]="true">True</mat-radio-button>
      <mat-radio-button class="answer-option" [value]="false">False</mat-radio-button>
    </mat-radio-group>
  `,
  styles: [
    `
      :host {
        display: block;
        min-width: 0;
      }

      mat-radio-group {
        display: flex;
        flex-wrap: wrap;
        gap: var(--qa-space-md);
      }

      .answer-option {
        min-height: 44px;
      }
    `,
  ],
})
export class TrueFalseQuestionComponent {
  readonly question = input.required<TrueFalseQuestionModel>();
  readonly answer = input<AttemptAnswer | null>(null);
  readonly disabled = input(false);
  readonly readOnly = input(false);
  readonly answerChange = output<AttemptAnswerValue>();

  protected readonly selectedValue = computed(() => {
    const value = this.answer()?.value;
    return typeof value === 'boolean' ? value : null;
  });

  protected selectValue(value: unknown): void {
    if (this.disabled() || this.readOnly() || typeof value !== 'boolean') {
      return;
    }

    this.answerChange.emit({ value });
  }
}
