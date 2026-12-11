import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { parseError } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { Icon } from '../../shared/icon';
import { SubpageHeader } from './subpage-header';

@Component({
  selector: 'app-account-page',
  imports: [ReactiveFormsModule, SubpageHeader, Icon],
  template: `
    <app-subpage-header title="Account & security" />

    <section class="mb-6" aria-labelledby="pw-heading">
      <h2 id="pw-heading" class="mb-2 px-1 text-xs font-semibold tracking-wider text-muted uppercase">Change password</h2>
      <form [formGroup]="form" (ngSubmit)="changePassword()" class="card space-y-4 p-5" novalidate>
        <div>
          <label class="label" for="a-current">Current password</label>
          <input id="a-current" class="input" type="password" formControlName="current" autocomplete="current-password" maxlength="1000" />
          @if (fields()['current_password']; as e) { <p class="field-error">{{ e }}</p> }
        </div>
        <div>
          <label class="label" for="a-new">New password</label>
          <input id="a-new" class="input" type="password" formControlName="password" autocomplete="new-password" placeholder="At least 8 characters" maxlength="1000" />
          @if (fields()['password']; as e) { <p class="field-error">{{ e }}</p> }
        </div>
        @if (error()) { <p class="field-error" role="alert">{{ error() }}</p> }
        @if (changed()) {
          <p class="rounded-btn bg-get-soft px-3.5 py-2.5 text-sm font-medium text-get" role="status">
            Password changed. Your other devices have been signed out.
          </p>
        }
        <button class="btn-primary w-full" type="submit" [disabled]="busy()">
          {{ busy() ? 'Updating…' : 'Update password' }}
        </button>
      </form>
    </section>

    <section aria-labelledby="devices-heading">
      <h2 id="devices-heading" class="mb-2 px-1 text-xs font-semibold tracking-wider text-muted uppercase">Signed-in devices</h2>
      <div class="card divide-y divide-line overflow-hidden">
        <button type="button" (click)="auth.logout()" class="flex min-h-16 w-full items-center gap-3.5 px-4 text-left hover:bg-surface-2">
          <span class="grid h-10 w-10 place-items-center rounded-[12px] bg-surface-2"><app-icon name="logout" /></span>
          <span class="flex-1">
            <span class="block font-medium">Log out</span>
            <span class="block text-sm text-muted">Only on this device</span>
          </span>
        </button>
        <button type="button" (click)="logoutEverywhere()" [disabled]="busy()" class="flex min-h-16 w-full items-center gap-3.5 px-4 text-left text-give hover:bg-surface-2">
          <span class="grid h-10 w-10 place-items-center rounded-[12px] bg-give-soft"><app-icon name="devices" /></span>
          <span class="flex-1">
            <span class="block font-medium">Log out of all devices</span>
            <span class="block text-sm text-muted">Phone, laptop, everywhere you're signed in</span>
          </span>
        </button>
      </div>
    </section>
  `,
})
export class AccountPage {
  protected readonly auth = inject(AuthService);
  protected readonly busy = signal(false);
  protected readonly changed = signal(false);
  protected readonly error = signal('');
  protected readonly fields = signal<Record<string, string>>({});
  protected readonly form = inject(FormBuilder).nonNullable.group({
    current: ['', Validators.required],
    password: ['', [Validators.required, Validators.minLength(8)]],
  });

  changePassword(): void {
    const local: Record<string, string> = {};
    if (this.form.controls.current.invalid) local['current_password'] = 'Enter your current password.';
    if (this.form.controls.password.invalid) local['password'] = 'New password must be at least 8 characters.';
    this.fields.set(local);
    this.changed.set(false);
    if (Object.keys(local).length) return;

    this.busy.set(true);
    this.error.set('');
    const { current, password } = this.form.getRawValue();
    this.auth.changePassword(current, password).subscribe({
      next: () => {
        this.busy.set(false);
        this.changed.set(true);
        this.form.reset();
      },
      error: (err) => {
        const p = parseError(err);
        this.fields.set(p.fields);
        this.error.set(Object.keys(p.fields).length ? '' : p.message);
        this.busy.set(false);
      },
    });
  }

  logoutEverywhere(): void {
    if (!confirm('Log out of all devices? You will need to log in again everywhere.')) return;
    this.busy.set(true);
    this.auth.logoutEverywhere().subscribe({
      error: (err) => {
        this.error.set(parseError(err).message);
        this.busy.set(false);
      },
    });
  }
}
