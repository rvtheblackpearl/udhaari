import { Component, inject, input, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { parseError } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { normalizeEmail } from '../../core/email';
import { AuthLayout } from './auth-layout';

@Component({
  selector: 'app-reset-page',
  imports: [FormsModule, RouterLink, AuthLayout],
  template: `
    <app-auth-layout title="Set a new password"
      [subtitle]="'If ' + (address || 'that email') + ' has an Udhaari account, a 6-digit code is on its way.'">
      <form (ngSubmit)="submit()" class="space-y-4" novalidate>
        @if (!email()) {
          <div>
            <label class="label" for="email">Email</label>
            <input id="email" name="email" class="input" type="email" [(ngModel)]="address" autocomplete="email" maxlength="255" />
          </div>
        }
        <div>
          <label class="label" for="code">Code from the email</label>
          <input id="code" name="code" class="input num text-center text-2xl font-bold tracking-[0.4em]" [(ngModel)]="code"
            inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="••••••" />
          @if (fields()['code']; as e) { <p class="field-error">{{ e }}</p> }
        </div>
        <div>
          <label class="label" for="password">New password</label>
          <input id="password" name="password" class="input" type="password" [(ngModel)]="password"
            autocomplete="new-password" placeholder="At least 8 characters" maxlength="1000" />
          @if (fields()['password']; as e) { <p class="field-error">{{ e }}</p> }
        </div>
        @if (error()) { <p class="field-error" role="alert">{{ error() }}</p> }
        <button class="btn-primary w-full py-3" type="submit" [disabled]="loading()">
          {{ loading() ? 'Saving…' : 'Set password and log in' }}
        </button>
      </form>
      <p class="mt-6 text-center text-sm text-muted">
        No code? <a routerLink="/forgot" class="font-semibold text-accent hover:underline">Send another</a>
      </p>
    </app-auth-layout>
  `,
})
export class ResetPage implements OnInit {
  private auth = inject(AuthService);
  private router = inject(Router);

  /** From ?email= (withComponentInputBinding). */
  readonly email = input<string>('');
  protected address = '';
  protected code = '';
  protected password = '';
  protected readonly loading = signal(false);
  protected readonly error = signal('');
  protected readonly fields = signal<Record<string, string>>({});

  ngOnInit(): void {
    this.address = this.email();
  }

  protected submit(): void {
    const local: Record<string, string> = {};
    const code = this.code.replace(/\D/g, '');
    if (code.length !== 6) local['code'] = 'Enter the 6-digit code from the email.';
    if (this.password.length < 8) local['password'] = 'Password must be at least 8 characters.';
    this.fields.set(local);
    if (!this.address.trim()) this.error.set('Enter your email.');
    if (Object.keys(local).length || !this.address.trim()) return;

    this.loading.set(true);
    this.error.set('');
    this.auth.resetPassword(normalizeEmail(this.address), code, this.password).subscribe({
      next: () => this.router.navigateByUrl('/'),
      error: (err) => {
        const p = parseError(err);
        this.fields.set(p.fields);
        this.error.set(Object.keys(p.fields).length ? (p.fields['email'] ?? '') : p.message);
        this.loading.set(false);
      },
    });
  }
}
