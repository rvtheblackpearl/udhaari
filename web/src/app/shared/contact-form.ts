import { Component, effect, inject, input, output, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ApiService, parseError } from '../core/api.service';
import { Contact } from '../core/models';
import { Sheet } from './sheet';

/** Add / edit a person. Emits the saved contact. */
@Component({
  selector: 'app-contact-form',
  imports: [ReactiveFormsModule, Sheet],
  template: `
    <app-sheet [open]="open()" [title]="contact() ? 'Edit person' : 'New person'" (closed)="closed.emit()">
      <form [formGroup]="form" (ngSubmit)="save()" class="space-y-4" novalidate>
        <div>
          <label class="label" for="c-name">Naam</label>
          <input id="c-name" class="input" formControlName="name" placeholder="Rahul" autocomplete="off" maxlength="100" />
          @if (fields()['name']; as e) { <p class="field-error">{{ e }}</p> }
        </div>
        <div>
          <label class="label" for="c-phone">Phone <span class="font-normal text-muted/80">(for WhatsApp reminders)</span></label>
          <input id="c-phone" class="input" type="tel" inputmode="tel" formControlName="phone" placeholder="98765 43210" maxlength="20" />
          @if (fields()['phone']; as e) { <p class="field-error">{{ e }}</p> }
        </div>
        <div>
          <label class="label" for="c-note">Note <span class="font-normal text-muted/80">(optional)</span></label>
          <input id="c-note" class="input" formControlName="note" placeholder="College friend" maxlength="255" />
        </div>
        @if (error()) { <p class="field-error">{{ error() }}</p> }
        <button class="btn-primary w-full py-3" type="submit" [disabled]="saving()">
          {{ saving() ? 'Saving…' : 'Save' }}
        </button>
      </form>
    </app-sheet>
  `,
})
export class ContactForm {
  readonly open = input(false);
  readonly contact = input<Contact | null>(null);
  readonly saved = output<Contact>();
  readonly closed = output<void>();

  private api = inject(ApiService);
  protected readonly saving = signal(false);
  protected readonly error = signal('');
  protected readonly fields = signal<Record<string, string>>({});
  protected readonly form = inject(FormBuilder).group({
    name: ['', Validators.required],
    phone: [''],
    note: [''],
  });

  constructor() {
    effect(() => {
      if (!this.open()) return;
      const c = this.contact();
      this.form.reset({ name: c?.name ?? '', phone: c?.phone ?? '', note: c?.note ?? '' });
      this.fields.set({});
      this.error.set('');
    });
  }

  save(): void {
    if (this.form.controls.name.invalid) {
      this.fields.set({ name: 'Name is required.' });
      return;
    }
    const v = this.form.getRawValue();
    const input = { name: v.name!.trim(), phone: v.phone?.trim() || null, note: v.note?.trim() || null };
    const c = this.contact();
    this.saving.set(true);
    (c ? this.api.updateContact(c.id, input) : this.api.createContact(input)).subscribe({
      next: (res) => {
        this.saving.set(false);
        this.saved.emit(res);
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
