import { Component, ElementRef, effect, input, output, viewChild } from '@angular/core';

/** Bottom sheet on mobile, centred dialog on larger screens. Uses native <dialog>. */
@Component({
  selector: 'app-sheet',
  template: `
    <dialog
      #dlg
      class="fixed m-0 mt-auto w-full max-w-none bg-transparent p-0 backdrop:bg-black/50 backdrop:backdrop-blur-sm
             sm:m-auto sm:max-w-md"
      (close)="closed.emit()"
      (click)="onBackdrop($event)"
    >
      <div class="max-h-[90dvh] overflow-y-auto rounded-t-[calc(var(--t-radius)+8px)] border border-line bg-surface p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]
                  font-sans text-ink shadow-2xl sm:rounded-card">
        <div class="mx-auto mb-4 h-1.5 w-10 rounded-full bg-line sm:hidden"></div>
        <div class="mb-4 flex items-center justify-between">
          <h2 class="font-display text-lg font-bold">{{ title() }}</h2>
          <button type="button" class="btn-ghost px-2.5 py-1.5" (click)="dlg.close()" aria-label="Close">✕</button>
        </div>
        <ng-content />
      </div>
    </dialog>
  `,
})
export class Sheet {
  readonly open = input(false);
  readonly title = input('');
  readonly closed = output<void>();
  private dlg = viewChild.required<ElementRef<HTMLDialogElement>>('dlg');

  constructor() {
    effect(() => {
      const el = this.dlg().nativeElement;
      if (this.open() && !el.open) el.showModal();
      if (!this.open() && el.open) el.close();
    });
  }

  protected onBackdrop(ev: MouseEvent): void {
    if (ev.target === this.dlg().nativeElement) this.dlg().nativeElement.close();
  }
}
