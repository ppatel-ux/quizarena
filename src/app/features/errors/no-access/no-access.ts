import {
  Component,
  computed,
  inject
} from '@angular/core';
import { RouterLink } from '@angular/router';

import { AuthService } from '../../../core/auth/auth.service';
import { getRoleDefaultRoute } from '../../../core/routing/return-url';
// returns def route based on role, if no role then returns login route

@Component({
  selector: 'app-no-access',
  imports: [RouterLink],
  templateUrl: './no-access.html',
  styleUrl: './no-access.scss'
})
export class NoAccess {
  private readonly auth = inject(AuthService);

  protected readonly destination = computed(() => {
    const role = this.auth.currentUser()?.role; // role or undefined

    return role ? getRoleDefaultRoute(role) : '/login'; 
    // if role is defined, return default route based on role, if no role then return login route
  });
}
