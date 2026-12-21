import { Service, inject, signal } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { NotificationService } from './notification.service';

const THEME_STORAGE_KEY = 'quizarena:theme';

@Service()
export class ThemeService {
  private readonly document = inject(DOCUMENT);
  private readonly notifications = inject(NotificationService);
  private readonly _isDark = signal(false);
  readonly isDark = this._isDark.asReadonly();

  initialize(): void {
    const browser = this.document.defaultView;
    let isDark = false;
    try {
      isDark = browser?.matchMedia('(prefers-color-scheme: dark)').matches ?? false;
    } catch {
      // Use light mode if the system preference is unavailable.
    }

    try {
      const savedTheme = browser?.localStorage.getItem(THEME_STORAGE_KEY);
      if (savedTheme === 'light' || savedTheme === 'dark') {
        isDark = savedTheme === 'dark';
      }
    } catch {
      // Use the system preference if browser storage is unavailable.
    }
    this.applyTheme(isDark);
  }

  toggleTheme(): void {
    const isDark = !this.isDark();
    this.applyTheme(isDark);

    try {
      const storage = this.document.defaultView?.localStorage;
      if (storage) {
        storage.setItem(THEME_STORAGE_KEY, isDark ? 'dark' : 'light');
        return;
      }
    } catch {
      // The selected theme is still active for this visit.
    }
    this.notifications.warning('The theme changed for this visit but could not be saved.');
  }

  private applyTheme(isDark: boolean): void {
    this._isDark.set(isDark);
    this.document.documentElement.dataset['theme'] = isDark ? 'dark' : 'light';
  }
}
