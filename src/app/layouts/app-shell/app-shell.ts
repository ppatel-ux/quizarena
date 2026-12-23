import {
  Component,
  computed,
  effect,
  inject
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatToolbarModule } from '@angular/material/toolbar';
import { MatTooltipModule } from '@angular/material/tooltip';
import {
  Router,
  RouterLink,
  RouterLinkActive,
  RouterOutlet
} from '@angular/router';

import { AuthService } from '../../core/auth/auth.service';
import { getRoleDefaultRoute } from '../../core/routing/return-url';
import { ThemeService } from '../../core/services/theme.service';
import {
  ROLE_LABELS,
  ROLE_NAVIGATION
} from './navigation.config';

@Component({
  selector: 'app-shell',
  imports: [
    MatButtonModule,
    MatToolbarModule,
    MatTooltipModule,
    RouterLink,
    RouterLinkActive,
    RouterOutlet
  ],
  templateUrl: './app-shell.html',
  styleUrl: './app-shell.scss'
})
export class AppShell {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly themeService = inject(ThemeService);

  protected readonly authState = this.auth.state;
  protected readonly currentUser = this.auth.currentUser;
  protected readonly isDarkTheme = this.themeService.isDark;
  protected readonly navigationItems = computed(() => {
    const user = this.currentUser();

    return user ? ROLE_NAVIGATION[user.role] : []; // if the user is logged in, return the navigation items for their role, otherwise return an empty array
  });
  protected readonly roleLabel = computed(() => {
    const user = this.currentUser();

    return user ? ROLE_LABELS[user.role] : ''; // if the user is logged in, return the label for their role, otherwise return an empty string
  });
  protected readonly themeButtonText = computed(
    () => this.isDarkTheme() ? 'Light theme' : 'Dark theme'
  );

  private previousUserId: number | null = null;

  constructor() {
    effect(() => {
      const state = this.auth.state();

      if (state.status !== 'authenticated') {
        return;
      }

      const rolePrefix = state.user.role;
      const currentPrefix = this.getCurrentRoutePrefix();
      const accountChanged =
        this.previousUserId !== null &&
        this.previousUserId !== state.user.id;

      this.previousUserId = state.user.id;

      if (accountChanged || currentPrefix !== rolePrefix) {
        void this.router.navigateByUrl(
          getRoleDefaultRoute(state.user.role),
          { replaceUrl: true }
        );
      }
    });
  }

  protected toggleTheme(): void {
    this.themeService.toggleTheme();
  }

  protected async retrySession(): Promise<void> {
    await this.auth.retryInitialization();

    const state = this.auth.state();

    if (state.status === 'authenticated') {
      const currentUrl = this.router.url;
      const currentPrefix = this.getCurrentRoutePrefix();
      const destination =
        currentPrefix === state.user.role
          ? currentUrl
          : getRoleDefaultRoute(state.user.role);

      void this.router.navigateByUrl(destination);
    }
  }

  protected logout(): void {
    this.auth.logout();
  }

  private getCurrentRoutePrefix(url = this.router.url): string | null {
    const primary =
      this.router.parseUrl(url).root.children['primary'];

    return primary?.segments[0]?.path ?? null;
  }
}
