import { Dialog } from '@angular/cdk/dialog';
import {
  Component,
  effect,
  inject
} from '@angular/core';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import { RouterOutlet } from '@angular/router';

import { LoadingService } from './core/services/loading.service';
import { AuthService } from './core/auth/auth.service';
import { NotificationService } from './core/services/notification.service';
import { ThemeService } from './core/theme/theme.service';

@Component({
  selector: 'app-root',
  imports: [
    RouterOutlet,
    MatProgressBarModule,
    MatSnackBarModule
  ],
  templateUrl: './app.html',
  styleUrl: './app.scss'
})
export class App {
  private readonly dialogs = inject(Dialog);
  private readonly auth = inject(AuthService);
  private readonly notifications = inject(NotificationService);
  private readonly themeService = inject(ThemeService);

  protected readonly isLoading =
    inject(LoadingService).isLoading;

  constructor() {
    effect(() => {
      const event = this.auth.invalidationEvent();

      if (!event) {
        return;
      }

      this.dialogs.closeAll();
      switch (event.reason) {
        case 'local-expiration':
        case 'server-expiration':
          this.notifications.warning(
            'Your session has expired. Sign in again to continue.'
          );
          return;
        case 'invalid-token':
          this.notifications.warning(
            'Your session is no longer valid. Sign in again to continue.'
          );
          return;
        case 'account-deactivated':
          this.notifications.error(
            'Your account has been deactivated. Contact an administrator.'
          );
          return;
        case 'missing-authentication':
          this.notifications.info(
            'Your session has ended. Sign in again to continue.'
          );
          return;
        case 'manual-logout':
          return;
      }
    });

    effect(() => {
      const warning = this.themeService.persistenceWarning();

      if (warning) {
        this.notifications.warning(warning);
      }
    });
  }
}
