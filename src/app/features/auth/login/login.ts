import {
  Component,
  DestroyRef,
  effect,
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
import { UserRole } from '../../../core/models/auth.models';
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

  protected readonly authState = this.auth.state; // current authentication state, can be 'authenticated', 'unauthenticated', or 'initializing'
  protected readonly isLoggingIn = this.auth.isLoggingIn; // true if login request is in progress, false otherwise
  protected readonly isAuthenticated = this.auth.isAuthenticated; // true if user is authenticated, false otherwise
  protected readonly currentUser = this.auth.currentUser; // current authenticated user, null if not authenticated
  protected readonly persistenceWarning = this.auth.persistenceWarning; // true if there is a warning about session persistence, false otherwise

  protected readonly hidePassword = signal(true);
  protected readonly loginError = signal<string | null>(null);

  protected readonly loginForm = this.fb.group({
    // both have empty string as default value, so that form is valid only when both fields are filled
    email: ['', [Validators.required, Validators.email]],
    password: ['', Validators.required]
  });

  constructor() {
    effect(() => {
      const user = this.auth.currentUser();
      if (user && !this.auth.isLoggingIn()) {
        this.navigateAfterAuthentication(user.role);
      }
    });

    this.loginForm.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        // reset login error message when user changes form values on incorrect password or login attempt 
        this.loginError.set(null);
      });
  }

  protected togglePasswordVisibility(): void {
    this.hidePassword.update(hidden => !hidden);
  }

  // if user is already authenticated, navigate to appropriate route based on user role
  protected async retrySession(): Promise<void> {
    await this.auth.retryInitialization();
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

    // validate form before submitting
    if (this.loginForm.invalid) {
      this.loginForm.markAllAsTouched();
      return;
    }
    
    // get email and password from form values
    const { email, password } = this.loginForm.getRawValue();

    //call auth service to login with provided credentials 
    // if successful navigate to appropriate route based on user role, if failed show error message
    try {
      await this.auth.login({ email, password });
      this.loginForm.controls.password.reset();
      this.hidePassword.set(true);
    } catch (error: unknown) {
      this.loginError.set(this.getLoginErrorMessage(error));
    }
  }

  private navigateAfterAuthentication(role: UserRole): void {
    const returnUrl = this.route.snapshot.queryParamMap.get('returnUrl'); // get returnUrl from query params, if any

    const destination =
      getValidatedReturnUrl(this.router, returnUrl, role) ?? 
      getRoleDefaultRoute(role);
      // destination stores the route to navigate to after successful login, 
      // if returnUrl is valid then navigate to returnUrl, else navigate to default route based on user role
    void this.router.navigateByUrl(destination, { replaceUrl: true });
  }

  private getLoginErrorMessage(error: unknown): string {
    if (!(error instanceof ApiError)) {
      // if error is not an instance of ApiError, return generic error message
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
