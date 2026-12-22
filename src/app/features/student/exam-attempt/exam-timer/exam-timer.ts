import { Component, computed, input } from '@angular/core';
import type { TimerUrgency } from '../../../../core/models/exam-attempt.model';

@Component({
  selector: 'app-exam-timer',
  template: `
    <div
      class="timer"
      [class.timer--warning]="urgency() === 'warning'"
      [class.timer--critical]="urgency() === 'critical'"
      [class.timer--expired]="urgency() === 'expired'"
      role="timer"
      aria-label="Exam time remaining"
    >
      <span class="timer-label">Time remaining</span>
      <strong class="timer-value">{{ formattedTime() }}</strong>
      <span class="timer-status">{{ statusText() }}</span>
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
        min-width: 0;
      }

      .timer {
        display: grid;
        justify-items: center;
        gap: var(--qa-space-xs);
        min-width: 148px;
        padding: var(--qa-space-md) var(--qa-space-lg);
        border: 1px solid var(--qa-color-border);
        border-radius: var(--qa-radius-lg);
        background: var(--qa-color-surface-raised);
        color: var(--qa-color-text);
        text-align: center;
      }

      .timer-label,
      .timer-status {
        font-size: 0.875rem;
      }

      .timer-value {
        font-variant-numeric: tabular-nums;
        font-size: clamp(1.5rem, 5vw, 2rem);
        line-height: 1.15;
      }

      .timer-status {
        color: var(--qa-color-text-secondary);
      }

      .timer--warning {
        border-color: var(--qa-color-warning);
        background: var(--qa-color-warning-container);
        color: var(--qa-color-on-warning-container);
      }

      .timer--critical,
      .timer--expired {
        border-color: var(--qa-color-error);
        background: var(--qa-color-error-container);
        color: var(--qa-color-on-error-container);
      }

      @media (max-width: 480px) {
        .timer {
          min-width: 0;
          padding: var(--qa-space-sm) var(--qa-space-md);
        }
      }
    `,
  ],
})
export class ExamTimer {
  readonly remainingSeconds = input.required<number>();
  readonly expired = input(false);

  protected readonly urgency = computed<TimerUrgency>(() => {
    if (this.expired() || this.remainingSeconds() <= 0) {
      return 'expired';
    }
    if (this.remainingSeconds() <= 60) {
      return 'critical';
    }
    if (this.remainingSeconds() <= 300) {
      return 'warning';
    }
    return 'normal';
  });

  protected readonly formattedTime = computed(() => {
    const totalSeconds = Math.max(0, Math.ceil(this.remainingSeconds()));
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;

    return hours > 0
      ? `${this.pad(hours)}:${this.pad(minutes)}:${this.pad(seconds)}`
      : `${this.pad(minutes)}:${this.pad(seconds)}`;
  });

  protected readonly statusText = computed(() => {
    switch (this.urgency()) {
      case 'warning':
        return 'Five minutes or less';
      case 'critical':
        return 'One minute or less';
      case 'expired':
        return 'Time expired';
      default:
        return 'Timer runs until the server deadline';
    }
  });

  private pad(value: number): string {
    return String(value).padStart(2, '0');
  }
}
