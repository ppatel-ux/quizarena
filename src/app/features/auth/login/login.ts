import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { PageRequests } from '../../../core/http/page-requests';
import { Component, effect, inject, signal } from '@angular/core';

import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';

import { ActivatedRoute, Router } from '@angular/router';

import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatButtonModule } from '@angular/material/button';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';

import { AuthService } from '../../../core/auth/auth.service';
import { UserRole } from '../../../core/models/auth.models';
import { ApiError } from '../../../core/models/api-error.model';
import { getRoleDefaultRoute, getValidatedReturnUrl } from '../../../core/routing/return-url';

@Component({
  selector: 'app-login',
  imports: [
    ReactiveFormsModule,
    MatFormFieldModule,
    MatInputModule,
    MatButtonModule,
    MatProgressSpinnerModule,
  ],
  templateUrl: './login.html',
  styleUrl: './login.scss',
})
export class Login {
  private readonly requests = new PageRequests();
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  protected readonly authState = this.auth.state;
  protected readonly isLoggingIn = this.auth.isLoggingIn;
  protected readonly persistenceWarning = this.auth.persistenceWarning;

  protected readonly hidePassword = signal(true);
  protected readonly loginError = signal<string | null>(null);

  protected readonly loginForm = this.fb.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', Validators.required],
  });

  constructor() {
    effect(() => {
      const user = this.auth.currentUser();
      if (user && !this.auth.isLoggingIn()) {
        this.navigateAfterAuthentication(user.role);
      }
    });

    this.loginForm.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => {
      this.loginError.set(null);
    });
  }

  protected togglePasswordVisibility(): void {
    this.hidePassword.update((hidden) => !hidden);
  }

  protected retrySession(): void {
    this.requests.run(this.auth.retryInitialization());
  }

  protected onSubmit(): void {
    if (this.isLoggingIn() || this.authState().status !== 'unauthenticated') return;

    this.loginError.set(null);

    if (this.loginForm.invalid) {
      this.loginForm.markAllAsTouched();
      return;
    }

    const { email, password } = this.loginForm.getRawValue();
    this.requests.run(this.auth.login({ email, password }), {
      next: () => this.loginForm.controls.password.reset(),
      error: (error) => {
        this.loginError.set(
          error instanceof ApiError ? error.message : 'Unable to sign in. Please try again.',
        );
      },
    });
  }

  private navigateAfterAuthentication(role: UserRole): void {
    const returnUrl = this.route.snapshot.queryParamMap.get('returnUrl');

    const destination =
      getValidatedReturnUrl(this.router, returnUrl, role) ?? getRoleDefaultRoute(role);
    void this.router.navigateByUrl(destination, { replaceUrl: true });
  }
}
