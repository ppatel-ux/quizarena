import { Dialog } from '@angular/cdk/dialog';
import {
  Component,
  effect,
  inject
} from '@angular/core';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import { Router, RouterOutlet } from '@angular/router';

import { AuthService } from './core/auth/auth.service';
import { UserRole } from './core/models/auth.models';
import { NotificationService } from './core/services/notification.service';

@Component({
  selector: 'app-root',
  imports: [
    RouterOutlet,
    MatSnackBarModule
  ],
  templateUrl: './app.html',
  styleUrl: './app.scss'
})
export class App {
  private readonly dialogs = inject(Dialog);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly notifications = inject(NotificationService);

  constructor() {
    effect(() => {
      const event = this.auth.invalidationEvent();

      if (!event) {
        return;
      }

      this.dialogs.closeAll();
      const url = this.router.url;
      const prefix = this.router.parseUrl(url).root.children['primary']?.segments[0]?.path;
      const protectedPage = Object.values(UserRole).some(role => role === prefix);

      if (prefix === 'no-access' || protectedPage) {
        if (event.reason === 'manual-logout' || prefix === 'no-access') {
          void this.router.navigateByUrl('/login', { replaceUrl: true });
        } else {
          void this.router.navigate(['/login'], {
            queryParams: { returnUrl: url },
            replaceUrl: true
          });
        }
      }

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
  }
}
