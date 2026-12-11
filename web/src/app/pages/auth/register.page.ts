import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { emailProblem, normalizeEmail } from '../../core/email';
import { AuthService } from '../../core/auth.service';
import { parseError } from '../../core/api.service';
import { AuthLayout } from './auth-layout';

@Component({
  selector: 'app-register-page',
  imports: [ReactiveFormsModule, RouterLink, AuthLayout],
  template: `
    <app-auth-layout title="Create your account" subtitle="The easiest way to keep track of money you lend and borrow">
      <form [formGroup]="form" (ngSubmit)="submit()" class="space-y-4" novalidate>
        @if (error()) {
          <p class="rounded-btn bg-give-soft px-3.5 py-2.5 text-sm text-give" role="alert">
            {{ error() }}
          </p>
        }
        <div>
          <label class="label" for="name">Name</label>
          <input id="name" class="input" formControlName="name" autocomplete="name" placeholder="Your name" maxlength="100" />
          @if (fields()['name']; as e) { <p class="field-error">{{ e }}</p> }
        </div>
        <div>
          <label class="label" for="email">Email</label>
          <input id="email" class="input" type="email" formControlName="email" autocomplete="email" placeholder="you@example.com" maxlength="255" />
          @if (fields()['email']; as e) { <p class="field-error">{{ e }}</p> }
        </div>
        <div>
          <label class="label" for="password">Password</label>
          <input id="password" class="input" type="password" formControlName="password" autocomplete="new-password" placeholder="At least 8 characters" maxlength="1000" />
          @if (fields()['password']; as e) { <p class="field-error">{{ e }}</p> }
        </div>
        <button class="btn-primary w-full py-3" type="submit" [disabled]="loading()">
          {{ loading() ? 'Creating account…' : 'Create account' }}
        </button>
      </form>
      <p class="mt-6 text-center text-sm text-muted">
        Already have an account?
        <a routerLink="/login" class="font-semibold text-accent hover:underline">Log in</a>
      </p>
      <p class="mt-3 text-center text-xs text-muted">By creating an account you agree to our <a routerLink="/privacy" class="underline">privacy note</a>.</p>
    </app-auth-layout>
  `,
})
export class RegisterPage {
  private auth = inject(AuthService);
  private router = inject(Router);

  protected readonly loading = signal(false);
  protected readonly error = signal('');
  protected readonly fields = signal<Record<string, string>>({});
  protected readonly form = inject(FormBuilder).nonNullable.group({
    name: ['', Validators.required],
    email: ['', Validators.required],
    password: ['', [Validators.required, Validators.minLength(8)]],
  });

  submit(): void {
    const f = this.form.controls;
    const local: Record<string, string> = {};
    if (f.name.invalid) local['name'] = 'Name is required.';
    const emailError = emailProblem(f.email.value);
    if (emailError) local['email'] = emailError;
    if (f.password.invalid) local['password'] = 'Password must be at least 8 characters.';
    this.fields.set(local);
    if (Object.keys(local).length) return;

    this.loading.set(true);
    this.error.set('');
    const { name, email, password } = this.form.getRawValue();
    this.auth.register(name.trim(), normalizeEmail(email), password).subscribe({
      next: () => this.router.navigateByUrl('/'),
      error: (err) => {
        const p = parseError(err);
        this.error.set(Object.keys(p.fields).length ? '' : p.message);
        this.fields.set(p.fields);
        this.loading.set(false);
      },
    });
  }
}
