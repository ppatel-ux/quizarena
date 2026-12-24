import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';

import { AuthService } from '../../../core/auth/auth.service';
import { getRoleDefaultRoute } from '../../../core/routing/return-url';

@Component({
  selector: 'app-no-access',
  imports: [RouterLink],
  templateUrl: './no-access.html',
  styleUrl: './no-access.scss',
})
export class NoAccess {
  private readonly auth = inject(AuthService);

  protected readonly destination = computed(() => {
    const role = this.auth.currentUser()?.role;
    return role ? getRoleDefaultRoute(role) : null;
  });
}
