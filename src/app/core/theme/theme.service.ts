import { Service, inject, signal } from '@angular/core';
import { DOCUMENT } from '@angular/common';

type Theme = 'light' | 'dark';

const THEME_STORAGE_KEY = 'quizarena:theme';
const SYSTEM_DARK_QUERY = '(prefers-color-scheme: dark)';

@Service()
export class ThemeService {
  private readonly document = inject(DOCUMENT);
  private readonly _isDark = signal(false);
  private readonly _persistenceWarning = signal<string | null>(null);

  readonly isDark = this._isDark.asReadonly();
  readonly persistenceWarning = this._persistenceWarning.asReadonly();

  initialize(): void {
    const theme = this.readStoredTheme() ?? this.getSystemTheme();
    this.applyTheme(theme);
  }

  toggleTheme(): void {
    const theme = this.isDark() ? 'light' : 'dark';
    this.applyTheme(theme);
    this.persistTheme(theme);
  }

  private readStoredTheme(): Theme | null {
    try {
      const storage = this.document.defaultView?.localStorage;
      if (!storage) {
        this._persistenceWarning.set(
          'Theme preferences are unavailable in this browser. Using the system preference.',
        );
        return null;
      }

      const storedTheme = storage.getItem(THEME_STORAGE_KEY);
      if (this.isTheme(storedTheme)) {
        return storedTheme;
      }
      if (storedTheme !== null) {
        storage.removeItem(THEME_STORAGE_KEY);
      }
      return null;
    } catch {
      this._persistenceWarning.set(
        'The saved theme could not be accessed. Using the system preference.',
      );
      return null;
    }
  }

  private getSystemTheme(): Theme {
    try {
      return this.document.defaultView?.matchMedia(SYSTEM_DARK_QUERY).matches ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  }

  private applyTheme(theme: Theme): void {
    this._isDark.set(theme === 'dark');
    const root = this.document.documentElement;

    root.dataset['theme'] = theme;
    root.style.colorScheme = theme;
  }

  private persistTheme(theme: Theme): void {
    try {
      const storage = this.document.defaultView?.localStorage;
      if (!storage) {
        this._persistenceWarning.set(
          'The theme changed for this visit but could not be saved.',
        );
        return;
      }

      storage.setItem(THEME_STORAGE_KEY, theme);
      this._persistenceWarning.set(null);
    } catch {
      this._persistenceWarning.set(
        'The theme changed for this visit but could not be saved.',
      );
    }
  }

  private isTheme(value: string | null): value is Theme {
    return value === 'light' || value === 'dark';
  }
}
