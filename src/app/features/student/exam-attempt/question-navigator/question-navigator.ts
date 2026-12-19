import { Component, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';

@Component({
  selector: 'app-question-navigator',
  imports: [MatButtonModule],
  template: `
    <nav class="question-navigator" aria-label="Question navigation">
      <button
        mat-stroked-button
        type="button"
        [disabled]="!canGoPrevious()"
        (click)="previous.emit()"
      >
        Previous
      </button>
      <p aria-live="polite">Question {{ currentQuestionNumber() }} of {{ totalQuestions() }}</p>
      <button
        mat-stroked-button
        type="button"
        [disabled]="!canGoNext()"
        (click)="next.emit()"
      >
        Next
      </button>
    </nav>
  `,
  styles: [
    `
      :host {
        display: block;
        min-width: 0;
      }

      .question-navigator {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--qa-space-md);
      }

      .question-navigator p {
        margin: 0;
        text-align: center;
      }

      .question-navigator button {
        min-width: 104px;
        min-height: 44px;
      }

      :where(button):focus-visible {
        outline: 3px solid var(--qa-color-primary);
        outline-offset: 3px;
      }

      @media (max-width: 480px) {
        .question-navigator {
          gap: var(--qa-space-sm);
        }

        .question-navigator button {
          min-width: 0;
          flex: 1 1 0;
        }

        .question-navigator p {
          flex: 1 1 auto;
        }
      }
    `,
  ],
})
export class QuestionNavigator {
  readonly currentQuestionNumber = input.required<number>();
  readonly totalQuestions = input.required<number>();
  readonly canGoPrevious = input(false);
  readonly canGoNext = input(false);
  readonly previous = output<void>();
  readonly next = output<void>();
}
