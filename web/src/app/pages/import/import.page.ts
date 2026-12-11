import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ApiService, parseError } from '../../core/api.service';
import { Contact, EntryType, ImportPreview, ImportPreviewRow, ImportResult, ImportRowInput } from '../../core/models';
import { formatPaise, rupeesToPaise } from '../../core/money';
import { Icon } from '../../shared/icon';
import { MoneyPipe } from '../../shared/money.pipe';
import { VoiceRecorder } from '../../shared/voice-recorder';

const MAX_CHARS = 5000;

const EXAMPLE = `Gave Rahul 1500 for petrol
Borrowed 2k from Amit yesterday
Priya - tea & snacks 350, I paid
Neha paid me back 500`;

interface EditRow {
  include: boolean;
  person: string; // 'c:<contactId>' or 'new'
  newName: string;
  type: EntryType;
  amount: string; // rupees, as typed
  date: string;
  due: string;
  note: string;
  source: ImportPreviewRow;
}

type Step = 'paste' | 'review' | 'done';

@Component({
  selector: 'app-import-page',
  imports: [FormsModule, RouterLink, Icon, MoneyPipe, VoiceRecorder],
  template: `
    <div class="mb-4 flex items-center gap-2">
      <a routerLink="/" aria-label="Back to ledger" class="-ml-2 grid h-11 w-11 place-items-center rounded-full hover:bg-surface-2">
        <app-icon name="back" [size]="22" [stroke]="2" />
      </a>
      <div>
        <h1 class="font-display text-2xl font-bold tracking-tight">Smart import</h1>
        <p class="text-sm text-muted">Speak, type or paste your notes. We'll turn them into entries.</p>
      </div>
    </div>

    <!-- 1 · Paste -->
    @if (step() === 'paste') {
      <div class="card p-4">
        <app-voice-recorder (transcribed)="addSpoken($event)" />
        <label class="label" for="import-text">Your notes</label>
        <textarea id="import-text" class="input min-h-56 resize-y leading-relaxed" [(ngModel)]="text" [maxlength]="maxChars"
          placeholder="e.g. Gave Rahul 1500 for petrol&#10;Borrowed 2k from Amit yesterday&#10;Paid Priya 350 for tea"></textarea>
        <div class="mt-1.5 flex items-center justify-between text-xs text-muted">
          <button type="button" class="min-h-9 font-semibold text-accent hover:underline" (click)="text = example">Try an example</button>
          <span [class.text-give]="text.length > maxChars - 200">{{ text.length }} / {{ maxChars }}</span>
        </div>
        @if (error()) { <p class="field-error" role="alert">{{ error() }}</p> }
        <button type="button" class="btn-primary mt-4 w-full" (click)="read()" [disabled]="loading() || !text.trim()">
          @if (loading()) {
            <span class="h-4 w-4 animate-spin rounded-full border-2 border-on-accent border-t-transparent" aria-hidden="true"></span>
            Reading your notes…
          } @else {
            <app-icon name="sparkle" [size]="18" />Read my notes
          }
        </button>
      </div>

      <ul class="mt-4 space-y-2 px-1 text-sm text-muted">
        <li class="flex gap-2"><app-icon name="check" [size]="16" class="mt-0.5 text-get" />Write the way you usually do. English, Hindi and Hinglish all work</li>
        <li class="flex gap-2"><app-icon name="check" [size]="16" class="mt-0.5 text-get" />Amounts like 2k, 1.5L or ₹2,000/- and dates like "yesterday" or "12 Nov"</li>
        <li class="flex gap-2"><app-icon name="check" [size]="16" class="mt-0.5 text-get" />Nothing is saved until you review and confirm</li>
      </ul>
    }

    <!-- 2 · Review -->
    @if (step() === 'review') {
      <div class="mb-3 flex items-center justify-between">
        <p class="text-sm text-muted">
          Found <b class="text-ink">{{ rows().length }}</b> {{ rows().length === 1 ? 'entry' : 'entries' }}.
          Check each one, then import.
        </p>
        <button type="button" class="min-h-9 text-sm font-semibold text-accent" (click)="toggleAll()">
          {{ allIncluded() ? 'Select none' : 'Select all' }}
        </button>
      </div>

      @if (rows().length === 0) {
        <div class="card p-6 text-center">
          <p class="font-semibold">No transactions found</p>
          <p class="mt-1 text-sm text-muted">Try writing who, how much, and whether you gave or got it.</p>
        </div>
      }

      <div class="space-y-3">
        @for (row of rows(); track $index; let i = $index) {
          <article class="card p-4 transition" [class.opacity-55]="!row.include" [attr.aria-label]="'Entry ' + (i + 1)">
            <div class="mb-3 flex items-start gap-3">
              <input type="checkbox" class="mt-1 h-5 w-5 shrink-0 accent-[var(--t-accent)]" [(ngModel)]="row.include" [attr.aria-label]="'Import entry ' + (i + 1)" />
              <div class="min-w-0 flex-1">
                <p class="truncate font-semibold">{{ row.source.name || 'Unknown person' }}</p>
                <p class="text-xs text-muted">
                  {{ row.type === 'gave' ? 'You gave' : 'You got' }} {{ paise(row) | money }}
                </p>
              </div>
              @if (row.source.confidence === 'low') {
                <span class="rounded-full bg-warn-soft px-2 py-0.5 text-xs font-semibold text-warn">Check this</span>
              } @else if (personBadge(row); as badge) {
                <span class="rounded-full bg-surface-2 px-2 py-0.5 text-xs font-semibold text-muted">{{ badge }}</span>
              }
            </div>

            @if (row.source.problems.length) {
              <ul class="mb-3 space-y-1 rounded-btn bg-warn-soft px-3 py-2 text-sm text-warn">
                @for (p of row.source.problems; track p) { <li>{{ p }}</li> }
              </ul>
            }

            <div class="grid gap-3">
              <div>
                <label class="label" [for]="'person-' + i">Person</label>
                <select class="input" [id]="'person-' + i" [(ngModel)]="row.person">
                  @if (suggestions(row.source).length) {
                    <optgroup label="Suggested">
                      @for (c of suggestions(row.source); track c.id) {
                        <option [value]="'c:' + c.id">{{ c.name }}</option>
                      }
                    </optgroup>
                  }
                  <option value="new">+ New person{{ row.newName ? ': ' + row.newName : '' }}</option>
                  @if (contacts().length) {
                    <optgroup label="Your people">
                      @for (c of contacts(); track c.id) {
                        <option [value]="'c:' + c.id">{{ c.name }}</option>
                      }
                    </optgroup>
                  }
                </select>
                @if (row.person === 'new') {
                  <input class="input mt-2" [(ngModel)]="row.newName" maxlength="100" placeholder="Name of the new person" [attr.aria-label]="'New person name for entry ' + (i + 1)" />
                }
              </div>

              <div class="grid grid-cols-2 gap-3">
                <div class="grid grid-cols-2 gap-1 self-end rounded-btn bg-surface-2 p-1" role="group" [attr.aria-label]="'Direction for entry ' + (i + 1)">
                  <button type="button" class="min-h-10 rounded-[calc(var(--t-radius-btn)-4px)] text-sm font-semibold"
                    [class]="row.type === 'gave' ? 'bg-give text-on-give' : 'text-muted'" [attr.aria-pressed]="row.type === 'gave'"
                    (click)="row.type = 'gave'">Gave</button>
                  <button type="button" class="min-h-10 rounded-[calc(var(--t-radius-btn)-4px)] text-sm font-semibold"
                    [class]="row.type === 'got' ? 'bg-get text-on-get' : 'text-muted'" [attr.aria-pressed]="row.type === 'got'"
                    (click)="row.type = 'got'">Got</button>
                </div>
                <div>
                  <label class="label" [for]="'amount-' + i">Amount (₹)</label>
                  <input class="input num" [id]="'amount-' + i" inputmode="decimal" [(ngModel)]="row.amount" />
                </div>
              </div>

              <div class="grid grid-cols-2 gap-3">
                <div>
                  <label class="label" [for]="'date-' + i">Date</label>
                  <input class="input" type="date" [id]="'date-' + i" [(ngModel)]="row.date" />
                </div>
                <div>
                  <label class="label" [for]="'note-' + i">Note</label>
                  <input class="input" [id]="'note-' + i" [(ngModel)]="row.note" placeholder="Optional" maxlength="255" />
                </div>
              </div>
              @if (row.include && rowError(row); as e) { <p class="field-error">{{ e }}</p> }
            </div>
          </article>
        }
      </div>

      @if (preview()?.ignored?.length) {
        <details class="card mt-3 p-4 text-sm">
          <summary class="cursor-pointer font-medium text-muted">{{ preview()!.ignored.length }} line(s) skipped</summary>
          <ul class="mt-2 list-disc space-y-1 pl-5 text-muted">
            @for (line of preview()!.ignored; track $index) { <li>{{ line }}</li> }
          </ul>
        </details>
      }

      @if (error()) { <p class="field-error mt-3" role="alert">{{ error() }}</p> }

      <div class="h-24"></div>
      <div class="fixed inset-x-0 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-10 px-4 sm:static sm:mt-4 sm:px-0">
        <div class="mx-auto flex max-w-3xl gap-2">
          <button type="button" class="btn-outline shadow-lg shadow-black/10" (click)="step.set('paste')" [disabled]="loading()">Edit text</button>
          <button type="button" class="btn-primary flex-1 shadow-lg shadow-black/10" (click)="save()" [disabled]="loading() || !canImport()">
            {{ loading() ? 'Importing…' : 'Import ' + includedCount() + (includedCount() === 1 ? ' entry' : ' entries') }}
          </button>
        </div>
      </div>
    }

    <!-- 3 · Done -->
    @if (step() === 'done' && result(); as r) {
      <div class="card p-8 text-center">
        <span class="mx-auto grid h-14 w-14 place-items-center rounded-full bg-get-soft text-get"><app-icon name="check" [size]="28" [stroke]="2.5" /></span>
        <p class="mt-4 font-display text-xl font-bold">Imported {{ r.entries_created }} {{ r.entries_created === 1 ? 'entry' : 'entries' }}</p>
        @if (r.contacts_created) {
          <p class="mt-1 text-sm text-muted">and added {{ r.contacts_created }} new {{ r.contacts_created === 1 ? 'person' : 'people' }}</p>
        }
        <div class="mt-6 grid gap-2">
          <a routerLink="/" class="btn-primary">Go to ledger</a>
          <button type="button" class="btn-outline" (click)="reset()">Import more</button>
        </div>
      </div>
    }
  `,
})
export class ImportPage {
  private api = inject(ApiService);

  protected readonly maxChars = MAX_CHARS;
  protected readonly example = EXAMPLE;
  protected text = '';
  protected readonly step = signal<Step>('paste');
  protected readonly loading = signal(false);
  protected readonly error = signal('');
  protected readonly preview = signal<ImportPreview | null>(null);
  protected readonly rows = signal<EditRow[]>([]);
  protected readonly contacts = signal<Contact[]>([]);
  protected readonly result = signal<ImportResult | null>(null);
  private readonly byId = computed(() => new Map(this.contacts().map((c) => [c.id, c])));

  /** Adds what the user said to the notes, on a new line, so they can review it before reading. */
  addSpoken(text: string): void {
    this.text = this.text.trim() ? `${this.text.trimEnd()}\n${text}` : text;
    queueMicrotask(() => document.getElementById('import-text')?.focus());
  }

  read(): void {
    this.loading.set(true);
    this.error.set('');
    this.api.contacts().subscribe({ next: (list) => this.contacts.set(list.sort((a, b) => a.name.localeCompare(b.name))) });
    this.api.previewImport(this.text).subscribe({
      next: (preview) => {
        this.preview.set(preview);
        this.rows.set(preview.rows.map((r) => this.toEditRow(r)));
        this.step.set('review');
        this.loading.set(false);
        window.scrollTo({ top: 0 });
      },
      error: (err) => {
        const p = parseError(err);
        this.error.set(p.fields['text'] ?? p.message);
        this.loading.set(false);
      },
    });
  }

  save(): void {
    const rows: ImportRowInput[] = this.rows()
      .filter((r) => r.include)
      .map((r) => ({
        contact_id: r.person === 'new' ? null : Number(r.person.slice(2)),
        new_contact_name: r.person === 'new' ? r.newName.trim() : null,
        type: r.type,
        amount_paise: this.paise(r),
        entry_date: r.date,
        due_date: r.due || null,
        note: r.note.trim() || null,
      }));

    this.loading.set(true);
    this.error.set('');
    this.api.importRows(rows).subscribe({
      next: (result) => {
        this.result.set(result);
        this.step.set('done');
        this.loading.set(false);
      },
      error: (err) => {
        this.error.set(parseError(err).message);
        this.loading.set(false);
      },
    });
  }

  reset(): void {
    this.text = '';
    this.rows.set([]);
    this.preview.set(null);
    this.result.set(null);
    this.step.set('paste');
  }

  protected paise(row: EditRow): number {
    const p = rupeesToPaise(row.amount);
    return Number.isFinite(p) ? p : 0;
  }

  protected rowError(row: EditRow): string {
    if (row.person === 'new' && !row.newName.trim()) return 'Pick a person or enter a name.';
    if (this.paise(row) <= 0) return 'Enter an amount.';
    if (!row.date) return 'Pick a date.';
    return '';
  }

  protected includedCount(): number {
    return this.rows().filter((r) => r.include).length;
  }

  protected allIncluded(): boolean {
    return this.rows().length > 0 && this.rows().every((r) => r.include);
  }

  protected canImport(): boolean {
    const included = this.rows().filter((r) => r.include);
    return included.length > 0 && included.every((r) => !this.rowError(r));
  }

  protected toggleAll(): void {
    const all = this.allIncluded();
    this.rows.update((rows) => rows.map((r) => ({ ...r, include: !all })));
  }

  /** Existing people the server thinks this row could mean, best first. */
  protected suggestions(row: ImportPreviewRow): Contact[] {
    const ids = [row.suggested_contact_id, ...row.candidates.map((c) => c.id)].filter((id): id is number => id !== null);
    return [...new Set(ids)].map((id) => this.byId().get(id)).filter((c): c is Contact => !!c);
  }

  protected personBadge(row: EditRow): string {
    if (row.person === 'new') return 'New person';
    if (row.source.contact_id !== null && row.person === 'c:' + row.source.contact_id) return '';
    if (row.source.suggested_contact_id !== null && row.person === 'c:' + row.source.suggested_contact_id) return 'Suggested match';
    return '';
  }

  private toEditRow(r: ImportPreviewRow): EditRow {
    const id = r.contact_id ?? r.suggested_contact_id;
    const blocking = r.problems.some((p) => /No name|No amount|too large/i.test(p));
    return {
      include: !blocking,
      person: id !== null ? 'c:' + id : 'new',
      newName: r.name,
      type: r.type,
      amount: r.amount_paise ? String(r.amount_paise / 100) : '',
      date: r.entry_date,
      due: r.due_date ?? '',
      note: r.note ?? '',
      source: r,
    };
  }

  protected readonly formatPaise = formatPaise;
}
