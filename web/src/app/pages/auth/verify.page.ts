import { Component, inject, OnDestroy, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { parseError } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { AuthLayout } from './auth-layout';

/** Enter the 6-digit code we emailed. The ledger stays locked until this is done. */
@Component({
  selector: 'app-verify-page',
  imports: [FormsModule, AuthLayout],
  template: `
    <app-auth-layout title="Confirm your email" [subtitle]="'We sent a 6-digit code to ' + (auth.user()?.email ?? 'your email') + '.'">
      <form (ngSubmit)="verify()" class="space-y-4" novalidate>
        <div>
          <label class="label" for="code">Code</label>
          <input id="code" name="code" class="input num text-center text-2xl font-bold tracking-[0.4em]" [(ngModel)]="code"
            inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="••••••" (input)="onInput()" />
          @if (error()) { <p class="field-error" role="alert">{{ error() }}</p> }
          @if (notice()) { <p class="mt-2 text-sm text-get" role="status">{{ notice() }}</p> }
        </div>
        <button class="btn-primary w-full py-3" type="submit" [disabled]="loading() || code.length !== 6">
          {{ loading() ? 'Checking…' : 'Confirm' }}
        </button>
      </form>
      <div class="mt-6 space-y-2 text-center text-sm text-muted">
        <p>
          Didn't get it? Check spam, or
          <button type="button" class="font-semibold text-accent hover:underline disabled:opacity-50 disabled:no-underline"
            (click)="resend()" [disabled]="cooldown() > 0">
            {{ cooldown() > 0 ? 'send again in ' + cooldown() + 's' : 'send a new code' }}
          </button>
        </p>
        <p>
          Wrong email?
          <button type="button" class="font-semibold text-accent hover:underline" (click)="auth.logout()">Log out</button>
          and sign up again.
        </p>
      </div>
    </app-auth-layout>
  `,
})
export class VerifyPage implements OnInit, OnDestroy {
  protected readonly auth = inject(AuthService);
  private router = inject(Router);

  protected code = '';
  protected readonly loading = signal(false);
  protected readonly error = signal('');
  protected readonly notice = signal('');
  protected readonly cooldown = signal(0);
  private timer?: ReturnType<typeof setInterval>;

  ngOnInit(): void {
    // A cached profile may be out of date (e.g. confirmed on another device).
    this.auth.me().subscribe({ next: (res) => res.data.email_verified_at && this.router.navigateByUrl('/'), error: () => {} });
    // Make sure a code exists (older accounts never got one); doesn't replace one just sent.
    this.auth.sendCode(true).subscribe({ error: () => {} });
    this.startCooldown(60);
  }

  ngOnDestroy(): void {
    clearInterval(this.timer);
  }

  protected onInput(): void {
    this.code = this.code.replace(/\D/g, '').slice(0, 6);
    this.error.set('');
    if (this.code.length === 6) this.verify();
  }

  protected verify(): void {
    if (this.code.length !== 6 || this.loading()) return;
    this.loading.set(true);
    this.notice.set('');
    this.auth.verifyEmail(this.code).subscribe({
      next: () => this.router.navigateByUrl('/'),
      error: (err) => {
        const p = parseError(err);
        this.error.set(p.fields['code'] ?? p.message);
        this.loading.set(false);
      },
    });
  }

  protected resend(): void {
    this.error.set('');
    this.auth.sendCode().subscribe({
      next: () => {
        this.notice.set('A new code is on its way.');
        this.startCooldown(60);
      },
      error: (err) => {
        const p = parseError(err);
        this.error.set(p.fields['code'] ?? p.message);
      },
    });
  }

  private startCooldown(seconds: number): void {
    clearInterval(this.timer);
    this.cooldown.set(seconds);
    this.timer = setInterval(() => {
      this.cooldown.update((s) => Math.max(0, s - 1));
      if (this.cooldown() === 0) clearInterval(this.timer);
    }, 1000);
  }
}
