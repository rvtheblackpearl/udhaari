import { Component, ElementRef, afterNextRender, computed, inject, signal, viewChild } from '@angular/core';
import { AuthService } from '../../core/auth.service';
import { ThemeId, ThemeService } from '../../core/theme.service';
import { Icon } from '../../shared/icon';
import { SubpageHeader } from './subpage-header';

@Component({
  selector: 'app-appearance-page',
  imports: [Icon, SubpageHeader],
  template: `
    <app-subpage-header title="Appearance" />

    <!-- Appearance -->
    <section aria-labelledby="appearance-heading" class="mb-8">
      <div class="mb-3 flex items-end justify-between">
        <div>
          <h2 id="appearance-heading" class="font-display text-lg font-bold">Theme</h2>
          <p class="text-sm text-muted">Swipe to try a theme. It applies instantly.</p>
        </div>
        <div class="hidden gap-2 sm:flex">
          <button type="button" class="btn-outline h-11 w-11 !px-0" aria-label="Previous theme" (click)="step(-1)" [disabled]="index() === 0">
            <app-icon name="back" [stroke]="2" />
          </button>
          <button type="button" class="btn-outline h-11 w-11 !px-0" aria-label="Next theme" (click)="step(1)" [disabled]="index() === themes.length - 1">
            <app-icon name="next" [stroke]="2" />
          </button>
        </div>
      </div>

      <div #track (scroll)="onScroll()" role="radiogroup" aria-label="Theme"
           class="no-scrollbar relative -mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto scroll-smooth px-[12%] pt-1 pb-3 sm:mx-0 sm:px-[30%]">
        @for (t of themes; track t.id; let i = $index) {
          <button type="button" role="radio" [attr.aria-checked]="theme.theme() === t.id" [attr.aria-label]="t.name + ' theme'"
                  [attr.data-theme]="t.id" (click)="select(i)"
                  class="w-[76%] shrink-0 snap-center text-left transition duration-300 sm:w-[40%]"
                  [style.transform]="index() !== i ? 'scale(0.94)' : null" [style.opacity]="index() !== i ? 0.7 : null">
            <!-- Live preview, drawn with this card's own theme variables -->
            <div class="overflow-hidden rounded-card border border-line bg-canvas font-sans text-ink shadow-xl shadow-black/10"
                 [style.outline]="theme.theme() === t.id ? '2px solid var(--t-accent)' : null" style="outline-offset: 3px">
              <div class="p-3.5">
                <div class="flex items-center justify-between">
                  <span class="font-display text-[15px] font-bold">Hi, {{ firstName() }}</span>
                  <span class="grid h-7 w-7 place-items-center rounded-full bg-accent text-xs font-bold text-on-accent">{{ initial() }}</span>
                </div>
                <div class="mt-3 rounded-[calc(var(--t-radius)-6px)] bg-hero p-3 text-on-hero">
                  <p class="text-[10px] tracking-wide text-hero-muted uppercase">Net balance</p>
                  <p class="num text-2xl leading-tight font-bold">−₹650.50</p>
                  <div class="mt-2 grid grid-cols-2 gap-1.5">
                    <div class="rounded-[calc(var(--t-radius)-12px)] bg-hero-chip px-2 py-1.5">
                      <p class="hero-chip-label text-[9px] text-hero-muted">You will get</p>
                      <p class="num text-xs font-bold text-hero-get">₹1,349.50</p>
                    </div>
                    <div class="rounded-[calc(var(--t-radius)-12px)] bg-hero-chip px-2 py-1.5">
                      <p class="hero-chip-label text-[9px] text-hero-muted">You will give</p>
                      <p class="num text-xs font-bold text-hero-give">₹2,000</p>
                    </div>
                  </div>
                </div>
                <div class="mt-3 divide-y divide-line rounded-[calc(var(--t-radius)-8px)] border border-line bg-surface">
                  @for (row of sample; track row.name) {
                    <div class="flex items-center gap-2 px-2.5 py-2">
                      <span class="grid h-6 w-6 place-items-center rounded-[8px] bg-surface-2 text-[10px] font-bold">{{ row.name.charAt(0) }}</span>
                      <span class="flex-1 text-xs font-medium">{{ row.name }}</span>
                      <span class="num text-xs font-bold" [class]="row.gave ? 'text-give' : 'text-get'">{{ row.amount }}</span>
                    </div>
                  }
                </div>
                <div class="mt-3 grid grid-cols-2 gap-1.5">
                  <span class="grid h-8 place-items-center rounded-[calc(var(--t-radius-btn)-6px)] bg-give text-xs font-bold text-on-give">Gave</span>
                  <span class="grid h-8 place-items-center rounded-[calc(var(--t-radius-btn)-6px)] bg-get text-xs font-bold text-on-get">Got</span>
                </div>
              </div>
            </div>
          </button>
        }
      </div>

      <!-- Name of the theme in focus + dots -->
      <div class="mt-2 text-center">
        <p class="font-display text-base font-bold">
          {{ focused().name }}
          @if (theme.theme() === focused().id) {
            <span class="ml-1 inline-flex items-center gap-1 rounded-full bg-get-soft px-2 py-0.5 align-middle text-xs font-semibold text-get">
              <app-icon name="check" [size]="12" [stroke]="2.5" />In use
            </span>
          }
        </p>
        <p class="text-sm text-muted">{{ focused().tagline }}</p>
        <div class="mt-3 flex justify-center gap-1.5">
          @for (t of themes; track t.id; let i = $index) {
            <button type="button" (click)="select(i)" [attr.aria-label]="'Show ' + t.name"
                    class="grid h-6 min-w-6 place-items-center">
              <span class="block h-2 rounded-full transition-all"
                    [class]="index() === i ? 'w-6 bg-accent' : 'w-2 bg-line'"></span>
            </button>
          }
        </div>
      </div>
    </section>

  `,
})
export class AppearancePage {
  protected readonly auth = inject(AuthService);
  protected readonly theme = inject(ThemeService);
  protected readonly themes = this.theme.themes;

  private readonly track = viewChild.required<ElementRef<HTMLElement>>('track');
  private settleTimer: ReturnType<typeof setTimeout> | undefined;

  /** The card currently centred in the carousel. */
  protected readonly index = signal(Math.max(0, this.themes.findIndex((t) => t.id === this.theme.theme())));
  protected readonly focused = computed(() => this.themes[this.index()]);
  protected readonly firstName = computed(() => this.auth.user()?.name?.split(' ')[0] || 'Ranjan');
  protected readonly initial = computed(() => this.firstName().charAt(0).toUpperCase());
  protected readonly sample = [
    { name: 'Rahul', amount: '+₹999.50', gave: false },
    { name: 'Amit', amount: '−₹2,000', gave: true },
  ];

  constructor() {
    afterNextRender(() => this.scrollTo(this.index(), 'instant'));
  }

  /** While swiping, track which card is centred; once the swipe settles, apply its theme. */
  protected onScroll(): void {
    const i = this.centredIndex();
    if (i !== this.index()) this.index.set(i);

    clearTimeout(this.settleTimer);
    this.settleTimer = setTimeout(() => this.apply(this.centredIndex()), 140);
  }

  protected select(i: number): void {
    this.index.set(i);
    this.scrollTo(i, 'smooth');
    this.apply(i);
  }

  protected step(delta: number): void {
    this.select(Math.min(this.themes.length - 1, Math.max(0, this.index() + delta)));
  }

  private apply(i: number): void {
    const id: ThemeId = this.themes[i].id;
    if (this.theme.theme() !== id) this.theme.set(id);
  }

  private scrollTo(i: number, behavior: ScrollBehavior): void {
    const track = this.track().nativeElement;
    const card = track.children[i] as HTMLElement | undefined;
    if (!card) return;
    track.scrollTo({ left: card.offsetLeft - (track.clientWidth - card.offsetWidth) / 2, behavior });
  }

  private centredIndex(): number {
    const track = this.track().nativeElement;
    const centre = track.scrollLeft + track.clientWidth / 2;
    let best = 0;
    let bestDistance = Infinity;
    Array.from(track.children).forEach((el, i) => {
      const card = el as HTMLElement;
      const distance = Math.abs(card.offsetLeft + card.offsetWidth / 2 - centre);
      if (distance < bestDistance) {
        best = i;
        bestDistance = distance;
      }
    });
    return best;
  }
}
