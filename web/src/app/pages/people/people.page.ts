import { Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Subject, debounceTime, distinctUntilChanged, switchMap, startWith, catchError, of } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ApiService, parseError } from '../../core/api.service';
import { Contact } from '../../core/models';
import { ContactForm } from '../../shared/contact-form';
import { MoneyPipe, NiceDatePipe } from '../../shared/money.pipe';

type Filter = 'all' | 'get' | 'give' | 'settled';

@Component({
  selector: 'app-people-page',
  imports: [RouterLink, MoneyPipe, NiceDatePipe, ContactForm],
  template: `
    <div class="mb-4 flex items-center justify-between">
      <h1 class="font-display text-2xl font-bold tracking-tight">People</h1>
      <button class="btn-primary px-3 py-1.5 text-sm" (click)="adding.set(true)">+ New person</button>
    </div>

    <input class="input mb-3" type="search" placeholder="Search by name or phone…" maxlength="100" (input)="search$.next($any($event.target).value)" />

    <div class="mb-4 flex gap-2 overflow-x-auto pb-1">
      @for (f of filters; track f.key) {
        <button type="button" class="min-h-9 shrink-0 rounded-full border px-3.5 py-1 text-sm font-medium transition"
          [class]="filter() === f.key
            ? 'border-accent bg-accent text-on-accent'
            : 'border-line text-muted'"
          (click)="filter.set(f.key)">
          {{ f.label }}
        </button>
      }
    </div>

    @if (error()) {
      <p class="card p-4 text-sm text-give">{{ error() }}</p>
    } @else if (contacts() === null) {
      <div class="space-y-2">
        @for (i of [1, 2, 3]; track i) { <div class="card h-16 animate-pulse bg-surface-2"></div> }
      </div>
    } @else if (visible().length === 0) {
      <div class="card p-8 text-center">
                <p class="mt-2 font-semibold">No one found</p>
        <p class="mt-1 text-sm text-muted">Add a person to get started.</p>
      </div>
    } @else {
      <ul class="card divide-y divide-line overflow-hidden">
        @for (c of visible(); track c.id) {
          <li>
            <a [routerLink]="['/people', c.id]" class="flex items-center gap-3 px-4 py-3 hover:bg-surface-2">
              <span class="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-surface-2 font-bold text-ink">
                {{ c.name.charAt(0).toUpperCase() }}
              </span>
              <div class="min-w-0 flex-1">
                <p class="truncate font-semibold">{{ c.name }}</p>
                <p class="truncate text-xs text-muted">
                  {{ c.last_entry_at ? 'Last: ' + (c.last_entry_at | niceDate) : 'No entries yet' }}
                </p>
              </div>
              <div class="text-right">
                @if (c.balance_paise === 0) {
                  <p class="text-sm font-medium text-muted">Settled ✓</p>
                } @else {
                  <p class="num font-bold" [class]="c.balance_paise > 0 ? 'amount-get' : 'amount-give'">{{ c.balance_paise | money }}</p>
                  <p class="text-[11px] text-muted">{{ c.balance_paise > 0 ? 'owes you' : 'you owe' }}</p>
                }
              </div>
            </a>
          </li>
        }
      </ul>
    }

    <app-contact-form [open]="adding()" (closed)="adding.set(false)" (saved)="onAdded($event)" />
  `,
})
export class PeoplePage {
  private api = inject(ApiService);
  private router = inject(Router);

  protected readonly search$ = new Subject<string>();
  protected readonly contacts = signal<Contact[] | null>(null);
  protected readonly error = signal('');
  protected readonly adding = signal(false);
  protected readonly filter = signal<Filter>('all');
  protected readonly filters: { key: Filter; label: string }[] = [
    { key: 'all', label: 'All' },
    { key: 'get', label: 'Owe you' },
    { key: 'give', label: 'You owe' },
    { key: 'settled', label: 'Settled' },
  ];
  protected readonly visible = computed(() => {
    const list = this.contacts() ?? [];
    switch (this.filter()) {
      case 'get': return list.filter((c) => c.balance_paise > 0);
      case 'give': return list.filter((c) => c.balance_paise < 0);
      case 'settled': return list.filter((c) => c.balance_paise === 0);
      default: return list;
    }
  });

  constructor() {
    this.search$
      .pipe(
        startWith(''),
        debounceTime(250),
        distinctUntilChanged(),
        switchMap((q) =>
          this.api.contacts(q.trim()).pipe(
            catchError((err) => {
              this.error.set(parseError(err).message);
              return of(null);
            }),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((list) => {
        if (list) {
          this.error.set('');
          this.contacts.set(list);
        }
      });
  }

  onAdded(c: Contact): void {
    this.adding.set(false);
    this.router.navigate(['/people', c.id]);
  }
}
