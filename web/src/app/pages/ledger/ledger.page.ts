import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { ApiService, parseError } from '../../core/api.service';
import { Contact, Entry, EntryType } from '../../core/models';
import { daysSince, whatsappLink } from '../../core/money';
import { ContactForm } from '../../shared/contact-form';
import { EntryForm } from '../../shared/entry-form';
import { Icon } from '../../shared/icon';
import { MoneyPipe, NiceDatePipe } from '../../shared/money.pipe';

/** One person's full ledger: balance, history, Gave / Got buttons. */
@Component({
  selector: 'app-ledger-page',
  imports: [RouterLink, MoneyPipe, NiceDatePipe, EntryForm, ContactForm, Icon],
  template: `
    <a routerLink="/people" class="mb-3 inline-flex items-center gap-1 text-sm font-medium text-muted hover:text-ink">
      <app-icon name="back" [size]="16" [stroke]="2" />All people
    </a>

    @if (error()) {
      <p class="card p-4 text-sm text-give">{{ error() }}</p>
    }

    @if (contact(); as c) {
      <section class="card mb-4 p-5">
        <div class="flex items-start gap-3">
          <span class="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-surface-2 font-display text-lg font-bold text-ink">
            {{ c.name.charAt(0).toUpperCase() }}
          </span>
          <div class="min-w-0 flex-1">
            <h1 class="truncate font-display text-xl font-bold">{{ c.name }}</h1>
            <p class="truncate text-sm text-muted">{{ c.phone || 'No phone number' }}@if (c.note) { · {{ c.note }} }</p>
          </div>
          <button class="btn-ghost px-2.5 py-1.5 text-sm" (click)="editingContact.set(true)">Edit</button>
        </div>

        <div class="mt-5 rounded-[calc(var(--t-radius)-6px)] p-4"
          [class]="c.balance_paise > 0 ? 'bg-get-soft' : c.balance_paise < 0 ? 'bg-give-soft' : 'bg-surface-2'">
          @if (c.balance_paise === 0) {
            <p class="font-semibold text-muted">All settled ✓</p>
          } @else {
            <p class="text-sm text-muted">{{ c.balance_paise > 0 ? c.name + ' owes you' : 'You owe ' + c.name }}</p>
            <p class="num mt-0.5 text-[34px] leading-tight font-bold tracking-tight" [class]="c.balance_paise > 0 ? 'amount-get' : 'amount-give'">{{ c.balance_paise | money }}</p>
            @if (overdue(); as o) {
              <p class="mt-1 text-xs font-medium text-warn">⏰ {{ o }}</p>
            }
          }
        </div>

        @if (c.balance_paise !== 0) {
          <a class="btn mt-3 w-full border border-get bg-surface text-get hover:bg-get-soft"
            [href]="whatsapp()" target="_blank" rel="noopener">
            <app-icon name="chat" [size]="18" />Send WhatsApp reminder
          </a>
        }
      </section>

      <h2 class="mb-2 font-display text-lg font-bold">History</h2>
      @if (entries().length === 0) {
        <div class="card p-8 text-center text-sm text-muted">
          No entries yet. Tap <b>Gave</b> or <b>Got</b> below to add one.
        </div>
      } @else {
        <ul class="card divide-y divide-line overflow-hidden">
          @for (e of withRunning(); track e.entry.id) {
            <li>
              <button type="button" class="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-surface-2" (click)="edit(e.entry)">
                <div class="min-w-0 flex-1">
                  <p class="text-sm font-medium">{{ e.entry.entry_date | niceDate }}</p>
                  <p class="truncate text-xs text-muted">
                    {{ e.entry.note || (e.entry.type === 'gave' ? 'You gave' : 'You got') }}
                    @if (e.entry.due_date) { · due {{ e.entry.due_date | niceDate }} }
                  </p>
                  <p class="text-[11px] text-muted">Bal. {{ e.running >= 0 ? '+' : '−' }}{{ e.running | money }}</p>
                </div>
                <div class="w-24 text-right">
                  @if (e.entry.type === 'gave') { <p class="num amount-give font-bold">{{ e.entry.amount_paise | money }}</p><p class="text-[11px] text-muted">gave</p> }
                </div>
                <div class="w-24 text-right">
                  @if (e.entry.type === 'got') { <p class="num amount-get font-bold">{{ e.entry.amount_paise | money }}</p><p class="text-[11px] text-muted">got</p> }
                </div>
              </button>
            </li>
          }
        </ul>
      }

      <!-- Action bar: sits above the mobile bottom nav -->
      <div class="fixed inset-x-0 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-10 px-4 sm:static sm:mt-6 sm:px-0">
        <div class="mx-auto grid max-w-3xl grid-cols-2 gap-3">
          <button class="btn-gave min-h-14 text-base shadow-lg shadow-black/10" (click)="add('gave')"><app-icon name="up" [size]="18" [stroke]="2.2" />Gave</button>
          <button class="btn-got min-h-14 text-base shadow-lg shadow-black/10" (click)="add('got')"><app-icon name="down" [size]="18" [stroke]="2.2" />Got</button>
        </div>
      </div>
      <div class="h-24 sm:hidden"></div>

      <app-entry-form
        [open]="entryOpen()"
        [contactId]="c.id"
        [contactName]="c.name"
        [initialType]="newType()"
        [entry]="editing()"
        (closed)="entryOpen.set(false)"
        (saved)="afterSave()"
      />
      <app-contact-form [open]="editingContact()" [contact]="c" (closed)="editingContact.set(false)" (saved)="afterContactSave($event)" />

      <button class="mt-8 min-h-11 text-sm font-medium text-give hover:underline" (click)="deleteContact()">
        Delete {{ c.name }}
      </button>
    } @else if (!error()) {
      <div class="card h-48 animate-pulse bg-surface-2"></div>
    }
  `,
})
export class LedgerPage {
  /** Route param, bound via withComponentInputBinding(). */
  readonly id = input.required<string>();

  private api = inject(ApiService);
  private router = inject(Router);

  protected readonly contact = signal<Contact | null>(null);
  protected readonly entries = signal<Entry[]>([]);
  protected readonly error = signal('');
  protected readonly entryOpen = signal(false);
  protected readonly editingContact = signal(false);
  protected readonly newType = signal<EntryType>('gave');
  protected readonly editing = signal<Entry | null>(null);

  /** Entries newest-first, each with the balance after it was applied. */
  protected readonly withRunning = computed(() => {
    const list = this.entries();
    let running = this.contact()?.balance_paise ?? 0;
    return list.map((entry) => {
      const row = { entry, running };
      running -= entry.type === 'gave' ? entry.amount_paise : -entry.amount_paise;
      return row;
    });
  });

  protected readonly whatsapp = computed(() => {
    const c = this.contact();
    return c ? whatsappLink(c.phone, c.name, c.balance_paise) : '';
  });

  protected readonly overdue = computed(() => {
    const c = this.contact();
    if (!c || c.balance_paise <= 0) return '';
    const due = this.entries().filter((e) => e.type === 'gave' && e.due_date).map((e) => e.due_date!).sort()[0];
    if (due) {
      const d = daysSince(due);
      if (d > 0) return `Overdue by ${d} day${d === 1 ? '' : 's'}`;
      if (d === 0) return 'Due today';
      return '';
    }
    const firstGave = this.entries().filter((e) => e.type === 'gave').map((e) => e.entry_date).sort()[0];
    const d = firstGave ? daysSince(firstGave) : 0;
    return d >= 30 ? `Pending for ${d} days` : '';
  });

  constructor() {
    effect(() => this.load(Number(this.id())));
  }

  load(id: number): void {
    forkJoin([this.api.contact(id), this.api.entries(id)]).subscribe({
      next: ([c, e]) => {
        this.error.set('');
        this.contact.set(c);
        this.entries.set(e);
      },
      error: (err) => this.error.set(parseError(err).message),
    });
  }

  add(type: EntryType): void {
    this.editing.set(null);
    this.newType.set(type);
    this.entryOpen.set(true);
  }

  edit(e: Entry): void {
    this.editing.set(e);
    this.entryOpen.set(true);
  }

  afterSave(): void {
    this.entryOpen.set(false);
    this.load(Number(this.id()));
  }

  afterContactSave(c: Contact): void {
    this.editingContact.set(false);
    this.contact.set(c);
  }

  deleteContact(): void {
    const c = this.contact();
    if (!c || !confirm(`Delete ${c.name} and all their entries? This cannot be undone.`)) return;
    this.api.deleteContact(c.id).subscribe({
      next: () => this.router.navigateByUrl('/people'),
      error: (err) => this.error.set(parseError(err).message),
    });
  }
}
