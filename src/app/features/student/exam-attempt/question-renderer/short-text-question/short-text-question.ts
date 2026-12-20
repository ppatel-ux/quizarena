import { Component, input, output } from '@angular/core';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';

import type {
  AttemptAnswer,
  AttemptAnswerValue,
  ShortTextQuestion as ShortTextQuestionModel,
} from '../../../../../core/models/question.models';

@Component({
  selector: 'app-short-text-question',
  imports: [MatFormFieldModule, MatInputModule],
  template: `
    <mat-form-field appearance="outline">
      <mat-label>Answer to question {{ question().number }}</mat-label>
      <input
        matInput
        type="text"
        maxlength="500"
        [attr.aria-describedby]="
          'question-text-' + question().id + ' short-text-answer-hint-' + question().id
        "
        [value]="answer()?.text ?? ''"
        [disabled]="disabled()"
        [readonly]="readOnly()"
        (input)="updateText($event)"
      />
      <mat-hint [id]="'short-text-answer-hint-' + question().id">
        Up to 500 characters. Entered text is preserved as written.
      </mat-hint>
    </mat-form-field>
  `,
  styles: [
    `
      :host {
        display: block;
        min-width: 0;
      }

      mat-form-field {
        width: 100%;
      }
    `,
  ],
})
export class ShortTextQuestionComponent {
  readonly question = input.required<ShortTextQuestionModel>();
  readonly answer = input<AttemptAnswer | null>(null);
  readonly disabled = input(false);
  readonly readOnly = input(false);
  readonly answerChange = output<AttemptAnswerValue>();

  protected updateText(event: Event): void {
    if (
      this.disabled() ||
      this.readOnly() ||
      !(event.target instanceof HTMLInputElement)
    ) {
      return;
    }

    this.answerChange.emit({ text: event.target.value });
  }
}
