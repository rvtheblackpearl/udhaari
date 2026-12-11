import { Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { ApiService, parseError } from '../core/api.service';
import { ExpenseInput, GroupExpense, GroupMember, SplitType } from '../core/models';
import { formatPaise, rupeesToPaise, todayISO } from '../core/money';
import { computeOwed } from '../core/splits';
import { Sheet } from './sheet';

const TYPES: { key: SplitType; label: string; hint: string }[] = [
  { key: 'equal', label: 'Equally', hint: 'Tick who it was for.' },
  { key: 'exact', label: 'Amounts', hint: 'Type what each person owes, in ₹.' },
  { key: 'percent', label: '%', hint: 'Percentages must add up to 100.' },
  { key: 'shares', label: 'Shares', hint: 'e.g. 2 for a couple, 1 for a single.' },
];

/** Add / edit a group expense: who paid, and how it's split. */
@Component({
  selector: 'app-expense-form',
  imports: [Sheet],
  template: `
    <app-sheet [open]="open()" [title]="expense() ? 'Edit expense' : 'Add expense'" (closed)="closed.emit()">
      <form class="space-y-4" (submit)="$event.preventDefault(); save()" novalidate>
        <div>
          <label class="label" for="x-desc">Description</label>
          <input id="x-desc" class="input" maxlength="100" placeholder="Dinner, cab, groceries…" autocomplete="off"
            [value]="description()" (input)="description.set($any($event.target).value)" />
          @if (fields()['description']; as e) { <p class="field-error">{{ e }}</p> }
        </div>

        <div class="grid grid-cols-[1fr_auto] gap-3">
          <div>
            <label class="label" for="x-amount">Amount (₹)</label>
            <div class="relative">
              <span class="pointer-events-none absolute inset-y-0 left-3.5 flex items-center num text-xl font-semibold text-muted">₹</span>
              <input id="x-amount" class="input num py-3 pl-9 text-2xl font-bold" inputmode="decimal" placeholder="0" autocomplete="off"
                [value]="amountText()" (input)="amountText.set($any($event.target).value)" />
            </div>
            @if (fields()['amount_paise']; as e) { <p class="field-error">{{ e }}</p> }
          </div>
          <div>
            <label class="label" for="x-date">Date</label>
            <input id="x-date" class="input py-3" type="date" [max]="today" [value]="date()" (input)="date.set($any($event.target).value)" />
          </div>
        </div>
        @if (fields()['expense_date']; as e) { <p class="field-error -mt-2">{{ e }}</p> }

        <!-- Who paid -->
        <div>
          <div class="mb-1.5 flex items-center justify-between">
            <span class="label mb-0">Paid by</span>
            <button type="button" class="text-xs font-semibold text-accent" (click)="multiPay.set(!multiPay())">
              {{ multiPay() ? 'One person paid' : 'More than one paid' }}
            </button>
          </div>
          @if (!multiPay()) {
            <select class="input" aria-label="Paid by" [value]="payer()" (change)="payer.set(+$any($event.target).value)">
              @for (m of members(); track m.id) { <option [value]="m.id" [selected]="m.id === payer()">{{ label(m) }}</option> }
            </select>
          } @else {
            <ul class="space-y-1.5">
              @for (m of members(); track m.id) {
                <li class="grid grid-cols-[1fr_8rem] items-center gap-2">
                  <span class="truncate text-sm">{{ label(m) }}</span>
                  <input class="input num py-2 text-right" inputmode="decimal" placeholder="₹0" [attr.aria-label]="'Paid by ' + m.name"
                    [value]="paidText()[m.id] ?? ''" (input)="setPaid(m.id, $any($event.target).value)" />
                </li>
              }
            </ul>
            <p class="mt-1 text-xs" [class]="payersTotal() === amount() ? 'text-muted' : 'text-give'">
              Paid so far {{ money(payersTotal()) }} of {{ money(amount()) }}
            </p>
          }
        </div>

        <!-- Split -->
        <div>
          <span class="label">Split</span>
          <div class="grid grid-cols-4 gap-1 rounded-btn bg-surface-2 p-1" role="radiogroup" aria-label="Split type">
            @for (t of types; track t.key) {
              <button type="button" role="radio" [attr.aria-checked]="splitType() === t.key"
                class="min-h-10 rounded-[calc(var(--t-radius-btn)-4px)] text-sm font-semibold transition"
                [class]="splitType() === t.key ? 'bg-accent text-on-accent shadow' : 'text-muted'"
                (click)="splitType.set(t.key)">{{ t.label }}</button>
            }
          </div>
          <p class="mt-1.5 text-xs text-muted">{{ hint() }}</p>
          <ul class="mt-2 space-y-1.5">
            @for (m of members(); track m.id) {
              <li class="grid grid-cols-[auto_1fr_auto] items-center gap-2">
                @if (splitType() === 'equal') {
                  <input type="checkbox" class="h-5 w-5 accent-[var(--t-accent)]" [checked]="included()[m.id]"
                    [attr.aria-label]="'Split with ' + m.name" (change)="toggle(m.id)" />
                } @else {
                  <input class="input num w-24 py-2 text-right" inputmode="decimal" [placeholder]="splitType() === 'shares' ? '0' : splitType() === 'percent' ? '0%' : '₹0'"
                    [attr.aria-label]="m.name + ' ' + splitType()" [value]="values()[splitType()][m.id] ?? ''" (input)="setValue(m.id, $any($event.target).value)" />
                }
                <span class="truncate text-sm">{{ label(m) }}</span>
                <span class="num text-sm" [class]="(preview().owed.get(m.id) ?? 0) > 0 ? 'font-semibold' : 'text-muted'">{{ money(preview().owed.get(m.id) ?? 0) }}</span>
              </li>
            }
          </ul>
          @if (preview().error) { <p class="field-error">{{ preview().error }}</p> }
          @if (fields()['splits']; as e) { <p class="field-error">{{ e }}</p> }
        </div>

        <div>
          <label class="label" for="x-note">Note <span class="font-normal text-muted/80">(optional)</span></label>
          <input id="x-note" class="input" maxlength="255" autocomplete="off" [value]="note()" (input)="note.set($any($event.target).value)" />
        </div>

        @if (error()) { <p class="field-error" role="alert">{{ error() }}</p> }
        <div class="flex gap-2">
          @if (expense()) {
            <button type="button" class="btn-ghost text-give" (click)="remove()" [disabled]="saving()">Delete</button>
          }
          <button class="btn-primary w-full py-3" type="submit" [disabled]="saving()">{{ saving() ? 'Saving…' : 'Save' }}</button>
        </div>
      </form>
    </app-sheet>
  `,
})
export class ExpenseForm {
  readonly open = input(false);
  readonly groupId = input.required<number>();
  readonly members = input.required<GroupMember[]>();
  readonly myMemberId = input.required<number>();
  readonly expense = input<GroupExpense | null>(null);
  readonly saved = output<{ deleted?: GroupExpense }>();
  readonly closed = output<void>();

  private api = inject(ApiService);
  protected readonly types = TYPES;
  protected readonly today = todayISO();

  protected readonly description = signal('');
  protected readonly amountText = signal('');
  protected readonly date = signal(todayISO());
  protected readonly note = signal('');
  protected readonly multiPay = signal(false);
  protected readonly payer = signal(0);
  protected readonly paidText = signal<Record<number, string>>({});
  protected readonly splitType = signal<SplitType>('equal');
  protected readonly included = signal<Record<number, boolean>>({});
  protected readonly values = signal<Record<'exact' | 'percent' | 'shares' | 'equal', Record<number, string>>>({ equal: {}, exact: {}, percent: {}, shares: {} });
  protected readonly saving = signal(false);
  protected readonly error = signal('');
  protected readonly fields = signal<Record<string, string>>({});

  protected readonly amount = computed(() => {
    const p = rupeesToPaise(this.amountText() || '0');
    return Number.isFinite(p) ? p : 0;
  });
  protected readonly hint = computed(() => TYPES.find((t) => t.key === this.splitType())!.hint);
  protected readonly payersTotal = computed(() => this.payers().reduce((s, p) => s + p.paid_paise, 0));
  protected readonly preview = computed(() => computeOwed(this.splitType(), this.amount(), this.splitParts()));

  constructor() {
    effect(() => {
      if (!this.open()) return;
      const e = this.expense();
      const members = this.members();
      this.error.set('');
      this.fields.set({});
      if (!e) {
        this.description.set('');
        this.amountText.set('');
        this.date.set(todayISO());
        this.note.set('');
        this.multiPay.set(false);
        this.payer.set(this.myMemberId());
        this.paidText.set({});
        this.splitType.set('equal');
        this.included.set(Object.fromEntries(members.map((m) => [m.id, true])));
        this.values.set({ equal: {}, exact: {}, percent: {}, shares: {} });
        return;
      }
      this.description.set(e.description);
      this.amountText.set(String(e.amount_paise / 100));
      this.date.set(e.expense_date.slice(0, 10));
      this.note.set(e.note ?? '');
      const payers = e.splits.filter((s) => s.paid_paise > 0);
      this.multiPay.set(payers.length > 1);
      this.payer.set(payers[0]?.member_id ?? this.myMemberId());
      this.paidText.set(Object.fromEntries(payers.map((s) => [s.member_id, String(s.paid_paise / 100)])));
      this.splitType.set(e.split_type);
      this.included.set(Object.fromEntries(members.map((m) => [m.id, e.splits.some((s) => s.member_id === m.id && s.owed_paise > 0)])));
      const v = { equal: {}, exact: {}, percent: {}, shares: {} } as Record<SplitType, Record<number, string>>;
      for (const s of e.splits) {
        if (!s.share_value) continue;
        if (e.split_type === 'exact') v.exact[s.member_id] = String(s.share_value / 100);
        if (e.split_type === 'percent') v.percent[s.member_id] = String(s.share_value / 100);
        if (e.split_type === 'shares') v.shares[s.member_id] = String(s.share_value);
      }
      this.values.set(v);
    });
  }

  protected label(m: GroupMember): string {
    return m.is_me ? `${m.name} (you)` : m.name;
  }

  protected money(paise: number): string {
    return formatPaise(paise);
  }

  protected setPaid(id: number, value: string): void {
    this.paidText.update((p) => ({ ...p, [id]: value }));
  }

  protected toggle(id: number): void {
    this.included.update((i) => ({ ...i, [id]: !i[id] }));
  }

  protected setValue(id: number, value: string): void {
    const type = this.splitType();
    this.values.update((v) => ({ ...v, [type]: { ...v[type], [id]: value } }));
  }

  private payers(): { member_id: number; paid_paise: number }[] {
    if (!this.multiPay()) return [{ member_id: this.payer(), paid_paise: this.amount() }];
    return this.members()
      .map((m) => ({ member_id: m.id, paid_paise: rupeesToPaise(this.paidText()[m.id] || '0') }))
      .filter((p) => Number.isFinite(p.paid_paise) && p.paid_paise > 0);
  }

  private splitParts(): { member_id: number; value: number }[] {
    const type = this.splitType();
    return this.members().map((m) => {
      if (type === 'equal') return { member_id: m.id, value: this.included()[m.id] ? 1 : 0 };
      const raw = this.values()[type][m.id] ?? '';
      const n = Number(raw.replace(/[,%₹\s]/g, '') || 0);
      if (!Number.isFinite(n) || n < 0) return { member_id: m.id, value: 0 };
      if (type === 'shares') return { member_id: m.id, value: Math.round(n) };
      return { member_id: m.id, value: Math.round(n * 100) }; // paise, or basis points
    });
  }

  save(): void {
    const local: Record<string, string> = {};
    if (!this.description().trim()) local['description'] = 'Add a short description.';
    if (this.amount() <= 0) local['amount_paise'] = 'Enter the amount.';
    this.fields.set(local);
    this.error.set('');
    if (Object.keys(local).length) return;
    if (this.multiPay() && this.payersTotal() !== this.amount()) {
      this.error.set(`What people paid adds up to ${this.money(this.payersTotal())}, but the expense is ${this.money(this.amount())}.`);
      return;
    }
    if (this.preview().error) return;

    const input: ExpenseInput = {
      description: this.description().trim(),
      amount_paise: this.amount(),
      expense_date: this.date(),
      note: this.note().trim() || null,
      split_type: this.splitType(),
      payers: this.payers(),
      splits: this.splitParts(),
    };
    this.saving.set(true);
    this.api.saveExpense(this.groupId(), input, this.expense()?.id).subscribe({
      next: () => {
        this.saving.set(false);
        this.saved.emit({});
      },
      error: (err) => this.fail(err),
    });
  }

  remove(): void {
    const e = this.expense();
    if (!e) return;
    this.saving.set(true);
    this.api.deleteExpense(this.groupId(), e.id).subscribe({
      next: () => {
        this.saving.set(false);
        this.saved.emit({ deleted: e });
      },
      error: (err) => this.fail(err),
    });
  }

  private fail(err: unknown): void {
    const p = parseError(err);
    this.saving.set(false);
    this.fields.set(p.fields);
    this.error.set(Object.keys(p.fields).length ? '' : p.message);
  }
}
