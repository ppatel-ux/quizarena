import { Service, inject } from '@angular/core';
import { MatSnackBar } from '@angular/material/snack-bar';

const NOTIFICATION_CONFIG = {
  success: { label: 'Success', duration: 4000, politeness: 'polite' },
  error: { label: 'Error', duration: 8000, politeness: 'assertive' },
  warning: { label: 'Warning', duration: 6000, politeness: 'polite' },
  info: { label: 'Information', duration: 4000, politeness: 'polite' },
} as const;

const MAX_REMEMBERED_NOTIFICATIONS = 100;

type NotificationType = keyof typeof NOTIFICATION_CONFIG;
interface NotificationOptions {
  readonly duration?: number;
}

@Service()
export class NotificationService {
  private readonly snackBar = inject(MatSnackBar);

  private readonly duplicateWindowMs = 2000;
  private readonly recentNotifications = new Map<string, number>();

  success(message: string, options?: NotificationOptions): void {
    this.show('success', message, options);
  }

  error(message: string, options?: NotificationOptions): void {
    this.show('error', message, options);
  }

  warning(message: string, options?: NotificationOptions): void {
    this.show('warning', message, options);
  }

  info(message: string, options?: NotificationOptions): void {
    this.show('info', message, options);
  }

  private show(
    type: NotificationType,
    message: string,
    options?: NotificationOptions
  ): void {
    const text = message.trim();
    if (!text) {
      throw new Error('Notification messages must not be empty.');
    }

    const config = NOTIFICATION_CONFIG[type];
    const duration = options?.duration ?? config.duration;
    if (!Number.isFinite(duration) || duration < 0) {
      throw new RangeError('Notification duration must be a non-negative finite number.');
    }
    if (this.isDuplicate(type, text)) {
      return;
    }

    const announcement = `${config.label}: ${text}`;
    this.snackBar.open(announcement, 'Dismiss', {
      duration,
      horizontalPosition: 'center',
      verticalPosition: 'top',
      panelClass: ['qa-notification-snackbar', `qa-notification-snackbar--${type}`],
      politeness: config.politeness,
      announcementMessage: announcement,
    });
  }

  private isDuplicate(
    type: NotificationType,
    message: string
  ): boolean {
    const now = Date.now();
    const key = JSON.stringify([type, message]);
    const previous = this.recentNotifications.get(key);
    if (
      previous !== undefined &&
      now >= previous &&
      now - previous < this.duplicateWindowMs
    ) {
      return true;
    }

    this.recentNotifications.delete(key);
    this.recentNotifications.set(key, now);
    if (this.recentNotifications.size > MAX_REMEMBERED_NOTIFICATIONS) {
      const oldest = this.recentNotifications.keys().next().value;
      if (oldest !== undefined) {
        this.recentNotifications.delete(oldest);
      }
    }

    return false;
  }
}
