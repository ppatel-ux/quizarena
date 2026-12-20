import { Component, input, output } from '@angular/core';

import type { AttemptQuestionProgress } from '../../../../core/models/exam-attempt.model';

@Component({
  selector: 'app-question-palette',
  templateUrl: './question-palette.html',
  styleUrl: './question-palette.scss',
})
export class QuestionPalette {
  readonly items = input.required<readonly AttemptQuestionProgress[]>();
  readonly questionSelected = output<number>();

  protected accessibleLabel(item: AttemptQuestionProgress): string {
    const answer = item.isAnswered ? 'answered' : 'unanswered';
    const review = item.isMarkedForReview ? ', marked for review' : '';
    return `Question ${item.questionNumber}, ${answer}${review}`;
  }
}
