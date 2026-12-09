import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { parseError } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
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
        <input id="p-name" class="input" formControlName="name" autocomplete="name" />
        @if (fields()['name']; as e) { <p class="field-error">{{ e }}</p> }
      </div>
      <div>
        <label class="label" for="p-email">Email</label>
        <input id="p-email" class="input" type="email" formControlName="email" autocomplete="email" />
        @if (fields()['email']; as e) { <p class="field-error">{{ e }}</p> }
      </div>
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
    email: [this.auth.user()?.email ?? '', [Validators.required, Validators.email]],
  });

  protected initial(): string {
    return (this.auth.user()?.name ?? '?').charAt(0).toUpperCase();
  }

  save(): void {
    const local: Record<string, string> = {};
    if (this.form.controls.name.invalid) local['name'] = 'Name is required.';
    if (this.form.controls.email.invalid) local['email'] = 'Enter a valid email.';
    this.fields.set(local);
    this.saved.set(false);
    if (Object.keys(local).length) return;

    this.saving.set(true);
    this.error.set('');
    const { name, email } = this.form.getRawValue();
    this.auth.updateProfile(name.trim(), email.trim()).subscribe({
      next: (res) => {
        this.saving.set(false);
        this.saved.set(true);
        this.form.reset({ name: res.data.name, email: res.data.email });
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
