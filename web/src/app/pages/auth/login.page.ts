import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { parseError } from '../../core/api.service';
import { AuthLayout } from './auth-layout';

@Component({
  selector: 'app-login-page',
  imports: [ReactiveFormsModule, RouterLink, AuthLayout],
  template: `
    <app-auth-layout title="Welcome back 👋" subtitle="Log in to your account">
      <form [formGroup]="form" (ngSubmit)="submit()" class="space-y-4" novalidate>
        @if (error()) {
          <p class="rounded-btn bg-give-soft px-3.5 py-2.5 text-sm text-give" role="alert">
            {{ error() }}
          </p>
        }
        <div>
          <label class="label" for="email">Email</label>
          <input id="email" class="input" type="email" formControlName="email" autocomplete="email" placeholder="you@example.com" maxlength="255" />
        </div>
        <div>
          <div class="flex items-baseline justify-between">
            <label class="label" for="password">Password</label>
            <a routerLink="/forgot" class="text-sm font-medium text-accent hover:underline">Forgot password?</a>
          </div>
          <input id="password" class="input" type="password" formControlName="password" autocomplete="current-password" placeholder="••••••••" maxlength="1000" />
        </div>
        <button class="btn-primary w-full py-3" type="submit" [disabled]="loading()">
          {{ loading() ? 'Logging in…' : 'Log in' }}
        </button>
      </form>
      <p class="mt-6 text-center text-sm text-muted">
        New here?
        <a routerLink="/register" class="font-semibold text-accent hover:underline">Create an account</a>
      </p>
    </app-auth-layout>
  `,
})
export class LoginPage {
  private auth = inject(AuthService);
  private router = inject(Router);

  protected readonly loading = signal(false);
  protected readonly error = signal('');
  protected readonly form = inject(FormBuilder).nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', Validators.required],
  });

  submit(): void {
    if (this.form.invalid) {
      this.error.set('Enter your email and password.');
      return;
    }
    this.loading.set(true);
    this.error.set('');
    const { email, password } = this.form.getRawValue();
    this.auth.login(email, password).subscribe({
      next: () => this.router.navigateByUrl('/'),
      error: (err) => {
        this.error.set(parseError(err).message);
        this.loading.set(false);
      },
    });
  }
}
