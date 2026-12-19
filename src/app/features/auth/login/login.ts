import {
  Component,
  DestroyRef,
  inject,
  signal
} from '@angular/core';

import {
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators
} from '@angular/forms';

import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';

import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatButtonModule } from '@angular/material/button';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';

import { AuthService } from '../../../core/auth/auth.service';
import { UserRole } from '../../../core/auth/models/auth.models';
import { ApiError } from '../../../core/models/api-error.model';
import {
  getRoleDefaultRoute,
  getValidatedReturnUrl
} from '../../../core/routing/return-url';

@Component({
  selector: 'app-login',
  imports: [
    ReactiveFormsModule,
    MatFormFieldModule,
    MatInputModule,
    MatButtonModule,
    MatProgressSpinnerModule
  ],
  templateUrl: './login.html',
  styleUrl: './login.scss'
})
export class Login {
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly destroyRef = inject(DestroyRef);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  protected readonly authState = this.auth.state;
  protected readonly isLoggingIn = this.auth.isLoggingIn;
  protected readonly isAuthenticated = this.auth.isAuthenticated;
  protected readonly currentUser = this.auth.currentUser;
  protected readonly persistenceWarning = this.auth.persistenceWarning;

  protected readonly hidePassword = signal(true);
  protected readonly loginError = signal<string | null>(null);

  protected readonly loginForm = this.fb.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', Validators.required]
  });

  constructor() {
    this.loginForm.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.loginError.set(null);
      });
  }

  protected togglePasswordVisibility(): void {
    this.hidePassword.update(hidden => !hidden);
  }

  protected async retrySession(): Promise<void> {
    await this.auth.retryInitialization();

    const user = this.auth.currentUser();

    if (user) {
      this.navigateAfterAuthentication(user.role);
    }
  }
  protected async onSubmit(): Promise<void> {
    if (
      this.isLoggingIn() ||
      this.isAuthenticated() ||
      this.authState().status !== 'unauthenticated'
    ) {
      return;
    }

    this.loginError.set(null);

    if (this.loginForm.invalid) {
      this.loginForm.markAllAsTouched();
      return;
    }

    const { email, password } = this.loginForm.getRawValue();

    try {
      const user = await this.auth.login({ email, password });
      this.loginForm.controls.password.reset();
      this.hidePassword.set(true);
      this.navigateAfterAuthentication(user.role);
    } catch (error: unknown) {
      this.loginError.set(this.getLoginErrorMessage(error));
    }
  }

  private navigateAfterAuthentication(role: UserRole): void {
    const returnUrl = this.route.snapshot.queryParamMap.get('returnUrl');
    const destination =
      getValidatedReturnUrl(this.router, returnUrl, role) ??
      getRoleDefaultRoute(role);

    void this.router.navigateByUrl(destination);
  }

  private getLoginErrorMessage(error: unknown): string {
    if (!(error instanceof ApiError)) {
      return 'Unable to sign in. Please try again.';
    }

    if (error.code === 'INVALID_CREDENTIALS') {
      return 'Incorrect email or password.';
    }

    if (error.code === 'ACCOUNT_DEACTIVATED') {
      return 'Your account has been deactivated. Please contact your administrator.';
    }

    switch (error.status) {
      case 0:
        return 'Unable to connect to the server. Check your connection and try again.';

      case 400:
        return 'Please check your login details and try again.';

      case 401:
        return 'Incorrect email or password.';

      case 429:
        return 'Too many requests. Please try again later.';

      default:
        if (error.status >= 500) {
          return 'The server is temporarily unavailable. Please try again.';
        }

        return 'Unable to sign in. Please try again.';
    }
  }
}