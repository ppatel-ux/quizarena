import { Component, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';

import type { AttemptQuestionProgress } from '../models/exam-attempt.model';

@Component({
  selector: 'app-question-palette',
  imports: [MatButtonModule],
  template: `
    <nav class="question-palette" aria-labelledby="question-palette-title">
      <h2 id="question-palette-title">Question palette</h2>

      <ul class="palette-legend" aria-label="Question status legend">
        <li>
          <span class="legend-marker legend-marker--answered" aria-hidden="true">A</span>
          Answered
        </li>
        <li>
          <span class="legend-marker legend-marker--unanswered" aria-hidden="true">U</span>
          Unanswered
        </li>
        <li>
          <span class="legend-marker legend-marker--review" aria-hidden="true">R</span>
          Marked for review
        </li>
        <li>
          <span class="legend-marker legend-marker--current" aria-hidden="true">C</span>
          Current question
        </li>
      </ul>

      <div class="palette-grid">
        @for (item of items(); track item.questionId) {
          <button
            mat-stroked-button
            class="palette-question"
            type="button"
            [class.palette-question--answered]="item.isAnswered"
            [class.palette-question--unanswered]="!item.isAnswered"
            [class.palette-question--review]="item.isMarkedForReview"
            [class.palette-question--current]="item.isCurrent"
            [attr.aria-current]="item.isCurrent ? 'step' : null"
            [attr.aria-label]="accessibleLabel(item)"
            (click)="questionSelected.emit(item.questionId)"
          >
            <span class="question-number">{{ item.questionNumber }}</span>
            <span class="answer-state">{{ item.isAnswered ? 'Answered' : 'Unanswered' }}</span>
            @if (item.isMarkedForReview) {
              <span class="review-state">Review</span>
            }
            @if (item.isCurrent) {
              <span class="current-state">Current</span>
            }
          </button>
        }
      </div>
    </nav>
  `,
  styles: [
    `
      :host {
        display: block;
        min-width: 0;
      }

      .question-palette {
        display: grid;
        gap: var(--qa-space-md);
        min-width: 0;
        padding: var(--qa-space-lg);
        border: 1px solid var(--qa-color-border);
        border-radius: var(--qa-radius-lg);
        background: var(--qa-color-surface);
        color: var(--qa-color-text);
      }

      .question-palette h2 {
        margin: 0;
        font: var(--qa-font-title);
      }

      .palette-legend {
        display: flex;
        flex-wrap: wrap;
        gap: var(--qa-space-sm) var(--qa-space-md);
        margin: 0;
        padding: 0;
        list-style: none;
      }

      .palette-legend li {
        display: inline-flex;
        align-items: center;
        gap: var(--qa-space-xs);
        color: var(--qa-color-text-secondary);
        font-size: 0.875rem;
      }

      .legend-marker {
        display: grid;
        width: 24px;
        height: 24px;
        place-items: center;
        border: 1px solid var(--qa-color-border);
        border-radius: var(--qa-radius-sm);
        color: var(--qa-color-text);
        font-size: 0.75rem;
        font-weight: 700;
      }

      .legend-marker--answered {
        background: var(--qa-color-primary-container);
        color: var(--qa-color-on-primary-container);
      }

      .legend-marker--unanswered {
        background: var(--qa-color-surface-raised);
      }

      .legend-marker--review {
        border-color: var(--qa-color-warning);
        background: var(--qa-color-warning-container);
        color: var(--qa-color-on-warning-container);
      }

      .legend-marker--current {
        outline: 2px solid var(--qa-color-primary);
        outline-offset: 1px;
      }

      .palette-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(84px, 1fr));
        gap: var(--qa-space-sm);
      }

      .palette-question {
        display: grid;
        min-width: 0;
        min-height: 76px;
        align-content: center;
        justify-items: center;
        gap: 2px;
        padding: var(--qa-space-xs);
        border: 1px solid var(--qa-color-border);
        color: var(--qa-color-text);
        line-height: 1.2;
        white-space: normal;
      }

      .question-number {
        font-weight: 700;
      }

      .answer-state,
      .review-state,
      .current-state {
        font-size: 0.6875rem;
        overflow-wrap: anywhere;
      }

      .palette-question--answered {
        background: var(--qa-color-primary-container);
        color: var(--qa-color-on-primary-container);
      }

      .palette-question--unanswered {
        background: var(--qa-color-surface-raised);
      }

      .palette-question--review {
        border-color: var(--qa-color-warning);
        box-shadow: inset 0 0 0 1px var(--qa-color-warning);
      }

      .palette-question--current {
        outline: 3px solid var(--qa-color-primary);
        outline-offset: 2px;
      }

      :where(button):focus-visible {
        outline: 3px solid var(--qa-color-primary);
        outline-offset: 3px;
      }

      @media (max-width: 480px) {
        .question-palette {
          padding: var(--qa-space-md);
        }

        .palette-grid {
          grid-template-columns: repeat(auto-fill, minmax(76px, 1fr));
        }
      }
    `,
  ],
})
export class QuestionPalette {
  readonly items = input.required<readonly AttemptQuestionProgress[]>();
  readonly questionSelected = output<number>();

  protected accessibleLabel(item: AttemptQuestionProgress): string {
    const states = [
      item.isAnswered ? 'answered' : 'unanswered',
      item.isMarkedForReview ? 'marked for review' : null,
      item.isCurrent ? 'current question' : null,
    ].filter((state): state is string => state !== null);

    return `Question ${item.questionNumber}, ${states.join(', ')}`;
  }
}
