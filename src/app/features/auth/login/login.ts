import {
  Component,
  ChangeDetectionStrategy,
  DestroyRef,
  inject,
  signal
} from '@angular/core';

import {
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators
} from '@angular/forms';

import { HttpErrorResponse } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatButtonModule } from '@angular/material/button';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';

import { AuthService } from '../../../core/auth/auth.service';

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
  styleUrl: './login.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class Login {
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly destroyRef = inject(DestroyRef);
  private readonly auth = inject(AuthService);
  protected readonly authState = this.auth.state;
  protected readonly isLoggingIn = this.auth.isLoggingIn;
  protected readonly isAuthenticated = this.auth.isAuthenticated;
  protected readonly currentUser = this.auth.currentUser;
  protected readonly persistenceWarning =
    this.auth.persistenceWarning;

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

  protected retrySession(): void {
    void this.auth.retryInitialization();
  }
  protected onSubmit(): void {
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

    this.auth.login({
      email,
      password
    })
    .pipe(takeUntilDestroyed(this.destroyRef))
    .subscribe({
      next: () => {
        this.loginForm.controls.password.reset();
        this.hidePassword.set(true);
      },
      error: (error: unknown) => {
        this.loginError.set(this.getLoginErrorMessage(error));
      }
    });
  }

  private getLoginErrorMessage(error: unknown): string {
    if (!(error instanceof HttpErrorResponse)) {
      return 'Unable to sign in. Please try again.';
    }

    switch (error.status) {
      case 0:
        return 'Unable to connect to the server. Check your connection and try again.';

      case 400:
        return 'Please check your login details and try again.';

      case 401:
        return 'Incorrect email or password.';

      case 403:
        return 'Your account has been deactivated. Please contact your administrator.';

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