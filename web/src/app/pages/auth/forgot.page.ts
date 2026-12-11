import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { parseError } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { emailProblem, normalizeEmail } from '../../core/email';
import { AuthLayout } from './auth-layout';

@Component({
  selector: 'app-forgot-page',
  imports: [FormsModule, RouterLink, AuthLayout],
  template: `
    <app-auth-layout title="Forgot your password?" subtitle="Enter your email and we'll send you a code to set a new one.">
      <form (ngSubmit)="submit()" class="space-y-4" novalidate>
        <div>
          <label class="label" for="email">Email</label>
          <input id="email" name="email" class="input" type="email" [(ngModel)]="email" autocomplete="email"
            placeholder="you@example.com" maxlength="255" />
          @if (error()) { <p class="field-error" role="alert">{{ error() }}</p> }
        </div>
        <button class="btn-primary w-full py-3" type="submit" [disabled]="loading()">
          {{ loading() ? 'Sending…' : 'Send code' }}
        </button>
      </form>
      <p class="mt-6 text-center text-sm text-muted">
        Remembered it? <a routerLink="/login" class="font-semibold text-accent hover:underline">Log in</a>
      </p>
    </app-auth-layout>
  `,
})
export class ForgotPage {
  private auth = inject(AuthService);
  private router = inject(Router);

  protected email = '';
  protected readonly loading = signal(false);
  protected readonly error = signal('');

  protected submit(): void {
    const problem = this.email.trim() ? emailProblem(this.email) : 'Enter your email.';
    if (problem && !problem.startsWith('Check your email')) {
      this.error.set(problem);
      return;
    }
    const email = normalizeEmail(this.email);
    this.loading.set(true);
    this.error.set('');
    this.auth.forgotPassword(email).subscribe({
      next: () => this.router.navigate(['/reset'], { queryParams: { email } }),
      error: (err) => {
        const p = parseError(err);
        this.error.set(p.fields['email'] ?? p.message);
        this.loading.set(false);
      },
    });
  }
}
