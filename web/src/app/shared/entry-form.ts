import { Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { ApiService, parseError } from '../core/api.service';
import { Entry, EntryType } from '../core/models';
import { rupeesToPaise, todayISO } from '../core/money';
import { Sheet } from './sheet';

/** Add / edit a "gave" or "got" entry for one person. */
@Component({
  selector: 'app-entry-form',
  imports: [ReactiveFormsModule, Sheet],
  template: `
    <app-sheet [open]="open()" [title]="heading()" (closed)="closed.emit()">
      <form [formGroup]="form" (ngSubmit)="save()" class="space-y-4" novalidate>
        <div class="grid grid-cols-2 gap-1 rounded-btn bg-surface-2 p-1">
          <button type="button" class="min-h-11 rounded-[calc(var(--t-radius-btn)-4px)] text-sm font-semibold transition"
            [class]="type() === 'gave' ? 'bg-give text-on-give shadow' : 'text-muted'" [attr.aria-pressed]="type() === 'gave'"
            (click)="type.set('gave')">I gave</button>
          <button type="button" class="min-h-11 rounded-[calc(var(--t-radius-btn)-4px)] text-sm font-semibold transition"
            [class]="type() === 'got' ? 'bg-get text-on-get shadow' : 'text-muted'" [attr.aria-pressed]="type() === 'got'"
            (click)="type.set('got')">I got</button>
        </div>

        <div>
          <label class="label" for="e-amount">Amount (₹)</label>
          <div class="relative">
            <span class="pointer-events-none absolute inset-y-0 left-3.5 flex items-center num text-xl font-semibold text-muted">₹</span>
            <input id="e-amount" class="input num py-3 pl-9 text-2xl font-bold" type="text" inputmode="decimal"
              formControlName="amount" placeholder="0" autocomplete="off" />
          </div>
          @if (fields()['amount_paise']; as e) { <p class="field-error">{{ e }}</p> }
        </div>

        <div class="grid grid-cols-2 gap-3">
          <div>
            <label class="label" for="e-date">Date</label>
            <input id="e-date" class="input" type="date" formControlName="entry_date" [max]="today" />
            @if (fields()['entry_date']; as e) { <p class="field-error">{{ e }}</p> }
          </div>
          <div>
            <label class="label" for="e-due">Due date <span class="font-normal text-muted/80">(opt.)</span></label>
            <input id="e-due" class="input" type="date" formControlName="due_date" [min]="form.controls.entry_date.value || null" />
          </div>
        </div>

        <div>
          <label class="label" for="e-note">Note <span class="font-normal text-muted/80">(optional)</span></label>
          <input id="e-note" class="input" formControlName="note" placeholder="Fuel, dinner, rent…" autocomplete="off" maxlength="255" />
        </div>

        @if (error()) { <p class="field-error">{{ error() }}</p> }

        <div class="flex gap-2">
          @if (entry()) {
            <button type="button" class="btn-ghost text-give" (click)="remove()" [disabled]="saving()">Delete</button>
          }
          <button class="w-full py-3" type="submit" [class]="type() === 'gave' ? 'btn-gave' : 'btn-got'" [disabled]="saving()">
            {{ saving() ? 'Saving…' : 'Save' }}
          </button>
        </div>
      </form>
    </app-sheet>
  `,
})
export class EntryForm {
  readonly open = input(false);
  readonly contactId = input.required<number>();
  readonly contactName = input('');
  readonly initialType = input<EntryType>('gave');
  readonly entry = input<Entry | null>(null);
  readonly saved = output<void>();
  readonly closed = output<void>();

  private api = inject(ApiService);
  protected readonly today = todayISO();
  protected readonly type = signal<EntryType>('gave');
  protected readonly saving = signal(false);
  protected readonly error = signal('');
  protected readonly fields = signal<Record<string, string>>({});
  protected readonly heading = computed(() => {
    const who = this.contactName();
    if (this.entry()) return 'Edit entry';
    return this.type() === 'gave' ? `You gave ${who}` : `You got from ${who}`;
  });
  protected readonly form = inject(FormBuilder).nonNullable.group({
    amount: [''],
    entry_date: [todayISO()],
    due_date: [''],
    note: [''],
  });

  constructor() {
    effect(() => {
      if (!this.open()) return;
      const e = this.entry();
      this.type.set(e?.type ?? this.initialType());
      this.form.reset({
        amount: e ? String(e.amount_paise / 100) : '',
        entry_date: e?.entry_date ?? todayISO(),
        due_date: e?.due_date ?? '',
        note: e?.note ?? '',
      });
      this.fields.set({});
      this.error.set('');
      queueMicrotask(() => document.getElementById('e-amount')?.focus());
    });
  }

  save(): void {
    const v = this.form.getRawValue();
    const amount = rupeesToPaise(v.amount);
    const local: Record<string, string> = {};
    if (!Number.isFinite(amount) || amount <= 0) local['amount_paise'] = 'Enter a valid amount.';
    if (!v.entry_date) local['entry_date'] = 'Date is required.';
    this.fields.set(local);
    if (Object.keys(local).length) return;

    const input = {
      contact_id: this.contactId(),
      type: this.type(),
      amount_paise: amount,
      entry_date: v.entry_date,
      due_date: v.due_date || null,
      note: v.note.trim() || null,
    };
    const e = this.entry();
    this.saving.set(true);
    (e ? this.api.updateEntry(e.id, input) : this.api.createEntry(input)).subscribe({
      next: () => this.done(),
      error: (err) => this.fail(err),
    });
  }

  remove(): void {
    const e = this.entry();
    if (!e || !confirm('Delete this entry?')) return;
    this.saving.set(true);
    this.api.deleteEntry(e.id).subscribe({ next: () => this.done(), error: (err) => this.fail(err) });
  }

  private done(): void {
    this.saving.set(false);
    this.saved.emit();
  }

  private fail(err: unknown): void {
    const p = parseError(err);
    this.fields.set(p.fields);
    this.error.set(Object.keys(p.fields).length ? '' : p.message);
    this.saving.set(false);
  }
}
