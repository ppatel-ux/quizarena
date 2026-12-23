import { PageRequests } from '../../core/http/page-requests';
import { Component, computed, effect, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatToolbarModule } from '@angular/material/toolbar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';

import { AuthService } from '../../core/auth/auth.service';
import { getRoleDefaultRoute } from '../../core/routing/return-url';
import { ThemeService } from '../../core/services/theme.service';
import { ROLE_LABELS, ROLE_NAVIGATION } from './navigation.config';

@Component({
  selector: 'app-shell',
  imports: [
    MatButtonModule,
    MatToolbarModule,
    MatTooltipModule,
    RouterLink,
    RouterLinkActive,
    RouterOutlet,
  ],
  templateUrl: './app-shell.html',
  styleUrl: './app-shell.scss',
})
export class AppShell {
  private readonly requests = new PageRequests();
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly themeService = inject(ThemeService);

  protected readonly authState = this.auth.state;
  protected readonly currentUser = this.auth.currentUser;
  protected readonly isDarkTheme = this.themeService.isDark;
  protected readonly roleNavigation = ROLE_NAVIGATION;
  protected readonly roleLabels = ROLE_LABELS;
  protected readonly themeButtonText = computed(() =>
    this.isDarkTheme() ? 'Light theme' : 'Dark theme',
  );

  constructor() {
    effect(() => {
      const user = this.currentUser();
      const roleInUrl = this.router.parseUrl(this.router.url).root.children['primary']?.segments[0]
        ?.path;
      if (user && roleInUrl !== user.role) {
        void this.router.navigateByUrl(getRoleDefaultRoute(user.role), { replaceUrl: true });
      }
    });
  }

  protected toggleTheme(): void {
    this.themeService.toggleTheme();
  }

  protected retrySession(): void {
    this.requests.run(this.auth.retryInitialization());
  }

  protected logout(): void {
    this.auth.logout();
  }
}
