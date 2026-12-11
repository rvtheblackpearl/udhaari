import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { parseError } from '../../core/api.service';
import { emailProblem, normalizeEmail } from '../../core/email';
import { AuthService } from '../../core/auth.service';
import { isUpiId } from '../../core/money';
import { SubpageHeader } from './subpage-header';

@Component({
  selector: 'app-profile-page',
  imports: [ReactiveFormsModule, SubpageHeader],
  template: `
    <app-subpage-header title="Profile" />

    <div class="mb-6 flex flex-col items-center text-center">
      <span class="grid h-20 w-20 place-items-center rounded-full bg-accent font-display text-3xl font-bold text-on-accent">{{ initial() }}</span>
      <p class="mt-3 font-display text-xl font-bold">{{ auth.user()?.name }}</p>
      <p class="text-sm text-muted">{{ auth.user()?.email }}</p>
    </div>

    <form [formGroup]="form" (ngSubmit)="save()" class="card space-y-4 p-5" novalidate>
      <div>
        <label class="label" for="p-name">Name</label>
        <input id="p-name" class="input" formControlName="name" autocomplete="name" maxlength="100" />
        @if (fields()['name']; as e) { <p class="field-error">{{ e }}</p> }
      </div>
      <div>
        <label class="label" for="p-email">Email</label>
        <input id="p-email" class="input" type="email" formControlName="email" autocomplete="email" maxlength="255" />
        @if (fields()['email']; as e) { <p class="field-error">{{ e }}</p> }
      </div>
      <div>
        <label class="label" for="p-upi">UPI ID <span class="font-normal text-muted/80">(optional)</span></label>
        <input id="p-upi" class="input" formControlName="upi_id" autocomplete="off" autocapitalize="off" spellcheck="false"
          maxlength="64" placeholder="yourname@okhdfcbank" />
        <p class="mt-1 text-xs text-muted">People in your groups get a “Pay with UPI” button that opens their UPI app with the amount filled in.</p>
        @if (fields()['upi_id']; as e) { <p class="field-error">{{ e }}</p> }
      </div>
      @if (emailChanged()) {
        <div>
          <label class="label" for="p-current">Current password</label>
          <input id="p-current" class="input" type="password" formControlName="current_password"
            autocomplete="current-password" maxlength="1000" placeholder="Needed to change your email" />
          @if (fields()['current_password']; as e) { <p class="field-error">{{ e }}</p> }
        </div>
      }
      @if (error()) { <p class="field-error" role="alert">{{ error() }}</p> }
      @if (saved()) { <p class="rounded-btn bg-get-soft px-3.5 py-2.5 text-sm font-medium text-get" role="status">Profile saved.</p> }
      <button class="btn-primary w-full" type="submit" [disabled]="saving() || form.pristine">
        {{ saving() ? 'Saving…' : 'Save changes' }}
      </button>
    </form>
  `,
})
export class ProfilePage {
  protected readonly auth = inject(AuthService);
  protected readonly saving = signal(false);
  protected readonly saved = signal(false);
  protected readonly error = signal('');
  protected readonly fields = signal<Record<string, string>>({});
  protected readonly form = inject(FormBuilder).nonNullable.group({
    name: [this.auth.user()?.name ?? '', Validators.required],
    email: [this.auth.user()?.email ?? '', Validators.required],
    current_password: [''],
    upi_id: [this.auth.user()?.upi_id ?? ''],
  });

  protected emailChanged(): boolean {
    return normalizeEmail(this.form.controls.email.value) !== (this.auth.user()?.email ?? '');
  }

  protected initial(): string {
    return (this.auth.user()?.name ?? '?').charAt(0).toUpperCase();
  }

  save(): void {
    const local: Record<string, string> = {};
    if (this.form.controls.name.invalid) local['name'] = 'Name is required.';
    const emailError = emailProblem(this.form.controls.email.value);
    if (emailError) local['email'] = emailError;
    const upi = this.form.controls.upi_id.value.trim();
    if (upi && !isUpiId(upi)) local['upi_id'] = 'Enter a UPI ID like name@okhdfcbank.';
    this.fields.set(local);
    this.saved.set(false);
    if (Object.keys(local).length) return;

    const { name, email, current_password, upi_id } = this.form.getRawValue();
    if (this.emailChanged() && !current_password) {
      this.fields.set({ current_password: 'Enter your current password to change your email.' });
      return;
    }
    this.saving.set(true);
    this.error.set('');
    this.auth.updateProfile(name.trim(), normalizeEmail(email), this.emailChanged() ? current_password : '', upi_id.trim().toLowerCase()).subscribe({
      next: (res) => {
        this.saving.set(false);
        this.saved.set(true);
        this.form.reset({ name: res.data.name, email: res.data.email, current_password: '', upi_id: res.data.upi_id ?? '' });
      },
      error: (err) => {
        const p = parseError(err);
        this.fields.set(p.fields);
        this.error.set(Object.keys(p.fields).length ? '' : p.message);
        this.saving.set(false);
      },
    });
  }
}
