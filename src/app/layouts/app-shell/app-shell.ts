import { BreakpointObserver } from '@angular/cdk/layout';
import {
  Component,
  computed,
  effect,
  inject,
  signal
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatSidenavModule } from '@angular/material/sidenav';
import { MatToolbarModule } from '@angular/material/toolbar';
import {
  NavigationEnd,
  Router,
  RouterLink,
  RouterLinkActive,
  RouterOutlet
} from '@angular/router';
import { filter, map } from 'rxjs';

import { AuthService } from '../../core/auth/auth.service';
import { UserRole } from '../../core/models/auth.models';
import {
  getRoleDefaultRoute,
  getRolePathPrefix
} from '../../core/routing/return-url';
import { ThemeService } from '../../core/services/theme.service';
import {
  ROLE_LABELS,
  ROLE_NAVIGATION
} from './navigation.config';

@Component({
  selector: 'app-shell',
  imports: [
    MatButtonModule,
    MatSidenavModule,
    MatToolbarModule,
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
  private readonly breakpointObserver = inject(BreakpointObserver);  // to observe the screen size and determine if the device is a handset or not
  private readonly themeService = inject(ThemeService);

  private readonly handsetQuery = '(max-width: 767px)';
  private readonly _mobileNavigationOpen = signal(false);

  protected readonly authState = this.auth.state;
  protected readonly currentUser = this.auth.currentUser;
  protected readonly isDarkTheme = this.themeService.isDark;
  protected readonly mobileNavigationOpen =
    this._mobileNavigationOpen.asReadonly();
  protected readonly isHandset = toSignal(
    this.breakpointObserver
      .observe(this.handsetQuery)
      .pipe(map(state => state.matches)),
    {
      initialValue: this.breakpointObserver.isMatched(
        this.handsetQuery
      )
    }
  );
  protected readonly sidenavMode = computed(
    () => this.isHandset() ? 'over' : 'side' // if the device is a handset, the sidenav will be in 'over' mode, otherwise it will be in 'side' mode
  );
  protected readonly sidenavOpened = computed(
    () => !this.isHandset() || this.mobileNavigationOpen() // if the device is not a handset, the sidenav will be opened, otherwise it will be opened only if the mobile navigation is open
  );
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
      const invalidation = this.auth.invalidationEvent();
      // if the session was invalidated, check if the user is on a role route and redirect them to the login page

      if (invalidation) {
        if (this.isRoleRoute(this.router.url)) {
          if (invalidation.reason === 'manual-logout') {
            void this.router.navigateByUrl('/login');
          } else {
            void this.router.navigate(['/login'], {
              queryParams: {
                returnUrl: this.router.url
              }
            });
          }
        }

        return;
      }

      const state = this.auth.state();

      if (state.status !== 'authenticated') {
        return;
      }

      const rolePrefix = getRolePathPrefix(state.user.role);
      const currentPrefix = this.getCurrentRoutePrefix();
      const accountChanged =
        this.previousUserId !== null &&
        this.previousUserId !== state.user.id;

      this.previousUserId = state.user.id;

      if (accountChanged || currentPrefix !== rolePrefix) {
        void this.router.navigateByUrl(
          getRoleDefaultRoute(state.user.role)
        );
      }
    });

    effect(() => {
      if (this.isHandset()) {
        this._mobileNavigationOpen.set(false);
      }
    });

    this.router.events
      .pipe(
        filter(
          (event): event is NavigationEnd =>
            event instanceof NavigationEnd
        ),
        takeUntilDestroyed()
      )
      .subscribe(() => {
        if (this.isHandset()) {
          this._mobileNavigationOpen.set(false);
        }
      });
  }

  protected toggleMobileNavigation(): void {
    this._mobileNavigationOpen.update(open => !open);
  }

  protected onSidenavOpenedChange(opened: boolean): void {
    if (this.isHandset()) {
      this._mobileNavigationOpen.set(opened);
    }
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
        currentPrefix === getRolePathPrefix(state.user.role)
          ? currentUrl
          : getRoleDefaultRoute(state.user.role);

      void this.router.navigateByUrl(destination);
    }
  }

  protected logout(): void {
    this.auth.logout();
  }

  private isRoleRoute(url: string): boolean {
    const prefix = this.getCurrentRoutePrefix(url);

    return Object.values(UserRole).some(
      role => getRolePathPrefix(role) === prefix
    );
  }

  private getCurrentRoutePrefix(url = this.router.url): string | null {
    const primary =
      this.router.parseUrl(url).root.children['primary'];

    return primary?.segments[0]?.path ?? null;
  }
}
