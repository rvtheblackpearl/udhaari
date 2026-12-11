import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ApiService, parseError } from '../../core/api.service';
import { AskAnswer } from '../../core/models';
import { Icon } from '../../shared/icon';
import { MoneyPipe, NiceDatePipe } from '../../shared/money.pipe';
import { VoiceRecorder } from '../../shared/voice-recorder';
import { SubpageHeader } from '../settings/subpage-header';

interface Turn {
  question: string;
  answer?: AskAnswer;
  error?: string;
}

const EXAMPLES = [
  'Who owes me the most?',
  'How much has Rahul paid me back since June?',
  'Who is overdue?',
  'Mujhe total kitne paise lene hain?',
  'What did I spend on petrol for others last month?',
];

/** "Ask your ledger": type or speak a question; the server answers from your own data. */
@Component({
  selector: 'app-ask-page',
  imports: [FormsModule, RouterLink, Icon, MoneyPipe, NiceDatePipe, VoiceRecorder, SubpageHeader],
  template: `
    <app-subpage-header title="Ask your ledger" back="/" />

    @if (turns().length === 0) {
      <p class="mb-3 text-sm text-muted">Ask in English, Hindi or Hinglish. Answers come straight from your ledger.</p>
      <div class="mb-5 flex flex-wrap gap-2">
        @for (q of examples; track q) {
          <button class="rounded-full border border-line bg-surface px-3.5 py-2 text-sm hover:bg-surface-2" (click)="ask(q)">{{ q }}</button>
        }
      </div>
    }

    <div class="space-y-4 pb-40">
      @for (t of turns(); track $index) {
        <div class="flex justify-end">
          <p class="max-w-[85%] rounded-card rounded-br-md bg-accent px-4 py-2.5 text-sm text-on-accent">{{ t.question }}</p>
        </div>
        @if (t.answer; as a) {
          <div class="card p-4">
            <p class="font-medium leading-relaxed">{{ a.answer }}</p>
            @if (a.people.length) {
              <ul class="mt-3 divide-y divide-line">
                @for (p of a.people; track p.id) {
                  <li>
                    <a [routerLink]="['/people', p.id]" class="flex items-center gap-3 py-2.5 hover:opacity-80">
                      <span class="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-surface-2 text-sm font-semibold">{{ p.name.charAt(0).toUpperCase() }}</span>
                      <span class="min-w-0 flex-1">
                        <span class="block truncate text-sm font-semibold">{{ p.name }}</span>
                        <span class="block truncate text-xs text-muted">{{ p.detail }}</span>
                      </span>
                      <span class="num text-sm font-bold" [class]="p.balance_paise > 0 ? 'text-get' : p.balance_paise < 0 ? 'text-give' : 'text-muted'">
                        {{ p.balance_paise | money }}
                      </span>
                    </a>
                  </li>
                }
              </ul>
            }
            @if (a.entries.length) {
              <ul class="mt-3 divide-y divide-line">
                @for (e of a.entries; track e.id) {
                  <li>
                    <a [routerLink]="['/people', e.contact_id]" class="flex items-center gap-3 py-2 hover:opacity-80">
                      <span class="min-w-0 flex-1">
                        <span class="block truncate text-sm font-medium">{{ e.contact_name }}</span>
                        <span class="block truncate text-xs text-muted">@if (e.note) { {{ e.note }} · }{{ e.entry_date | niceDate }}</span>
                      </span>
                      <span class="num text-sm font-bold" [class]="e.type === 'gave' ? 'text-give' : 'text-get'">
                        {{ e.type === 'gave' ? 'Gave' : 'Got' }} {{ e.amount_paise | money }}
                      </span>
                    </a>
                  </li>
                }
              </ul>
            }
          </div>
        } @else if (t.error) {
          <p class="rounded-btn bg-give-soft px-4 py-3 text-sm text-give" role="alert">{{ t.error }}</p>
        } @else {
          <div class="card flex items-center gap-2 p-4 text-sm text-muted" role="status">
            <app-icon name="sparkle" [size]="16" /> Looking through your ledger…
          </div>
        }
      }
    </div>

    <form (ngSubmit)="ask(question)" class="fixed inset-x-0 bottom-24 z-10 mx-auto max-w-lg px-4">
      <div class="card space-y-2 p-2 shadow-lg">
        <div class="flex items-center gap-2">
          <input name="question" class="input flex-1 border-0" [(ngModel)]="question" maxlength="300"
            placeholder="Ask about your ledger…" autocomplete="off" aria-label="Your question" />
          <button class="btn-primary px-4" type="submit" [disabled]="busy() || !question.trim()" aria-label="Ask">
            <app-icon name="next" [size]="18" [stroke]="2.2" />
          </button>
        </div>
        <app-voice-recorder (transcribed)="ask($event)" label="Ask by voice" hint="e.g. &quot;Who owes me the most?&quot;" [divider]="false" />
      </div>
    </form>
  `,
})
export class AskPage {
  private api = inject(ApiService);
  protected readonly examples = EXAMPLES;
  protected readonly turns = signal<Turn[]>([]);
  protected readonly busy = signal(false);
  protected question = '';

  protected ask(raw: string): void {
    const question = raw.trim().slice(0, 300);
    if (!question || this.busy()) return;
    this.question = '';
    this.busy.set(true);
    const index = this.turns().length;
    this.turns.update((t) => [...t, { question }]);
    const settle = (patch: Partial<Turn>) => {
      this.turns.update((t) => t.map((turn, i) => (i === index ? { ...turn, ...patch } : turn)));
      this.busy.set(false);
      setTimeout(() => window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' }));
    };
    this.api.ask(question).subscribe({
      next: (answer) => settle({ answer }),
      error: (err) => {
        const p = parseError(err);
        settle({ error: p.fields['question'] ?? p.message });
      },
    });
  }
}
