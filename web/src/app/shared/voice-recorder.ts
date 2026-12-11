import { Component, OnDestroy, computed, inject, input, output, signal } from '@angular/core';
import { ApiService, parseError } from '../core/api.service';
import { Icon } from './icon';

const MAX_SECONDS = 120;
const TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/ogg'];

type State = 'idle' | 'recording' | 'transcribing';

/** Tap to record, tap again to stop: the recording is sent to the server and the text is emitted. */
@Component({
  selector: 'app-voice-recorder',
  imports: [Icon],
  template: `
    @if (supported) {
      <div class="flex items-center gap-3">
        <button type="button" (click)="toggle()" [disabled]="state() === 'transcribing'"
          [attr.aria-label]="state() === 'recording' ? 'Stop recording' : label()"
          [attr.aria-pressed]="state() === 'recording'"
          class="relative grid h-14 w-14 shrink-0 place-items-center rounded-full transition active:scale-95 disabled:opacity-60"
          [class]="state() === 'recording' ? 'bg-give text-on-give' : 'bg-accent text-on-accent'">
          @if (state() === 'recording') {
            <span class="absolute inset-0 animate-ping rounded-full bg-give opacity-30" aria-hidden="true"></span>
            <app-icon name="stop" [size]="22" [stroke]="2.4" />
          } @else if (state() === 'transcribing') {
            <span class="h-5 w-5 animate-spin rounded-full border-2 border-on-accent border-t-transparent" aria-hidden="true"></span>
          } @else {
            <app-icon name="mic" [size]="24" />
          }
        </button>
        <div class="min-w-0 text-sm" aria-live="polite">
          @switch (state()) {
            @case ('recording') {
              <p class="font-semibold text-give">Listening… {{ clock() }}</p>
              <p class="text-muted">Tap to stop. Speak naturally, in any language.</p>
            }
            @case ('transcribing') {
              <p class="font-semibold">Turning your voice into text…</p>
            }
            @default {
              <p class="font-semibold">{{ label() }}</p>
              <p class="text-muted">{{ hint() }}</p>
            }
          }
          @if (error()) { <p class="mt-0.5 text-give" role="alert">{{ error() }}</p> }
        </div>
      </div>
      @if (divider()) {
      <div class="my-4 flex items-center gap-3 text-xs font-medium tracking-wide text-muted uppercase" aria-hidden="true">
        <span class="h-px flex-1 bg-line"></span>or type / paste<span class="h-px flex-1 bg-line"></span>
      </div>
      }
    }
  `,
})
export class VoiceRecorder implements OnDestroy {
  readonly transcribed = output<string>();
  readonly label = input('Speak your notes');
  readonly hint = input('e.g. "Gave Rahul 1500 for petrol"');
  /** The "or type / paste" divider under the button (Smart import). */
  readonly divider = input(true);

  private api = inject(ApiService);
  protected readonly supported =
    typeof window !== 'undefined' && 'MediaRecorder' in window && !!navigator.mediaDevices?.getUserMedia;
  protected readonly state = signal<State>('idle');
  protected readonly seconds = signal(0);
  protected readonly error = signal('');
  protected readonly clock = computed(() => {
    const s = this.seconds();
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  });

  private recorder?: MediaRecorder;
  private stream?: MediaStream;
  private chunks: Blob[] = [];
  private timer?: ReturnType<typeof setInterval>;

  toggle(): void {
    if (this.state() === 'recording') this.stop();
    else if (this.state() === 'idle') this.start();
  }

  ngOnDestroy(): void {
    clearInterval(this.timer);
    this.recorder?.state === 'recording' && this.recorder.stop();
    this.stream?.getTracks().forEach((t) => t.stop());
  }

  private async start(): Promise<void> {
    this.error.set('');
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch (e) {
      const denied = e instanceof DOMException && (e.name === 'NotAllowedError' || e.name === 'SecurityError');
      this.error.set(denied ? 'Microphone access is blocked. Allow it in your browser settings.' : 'No microphone found.');
      return;
    }

    const mimeType = TYPES.find((t) => MediaRecorder.isTypeSupported(t));
    this.recorder = new MediaRecorder(this.stream, mimeType ? { mimeType } : undefined);
    this.chunks = [];
    this.recorder.ondataavailable = (e) => e.data.size && this.chunks.push(e.data);
    this.recorder.onstop = () => this.send();
    this.recorder.start();

    this.seconds.set(0);
    this.state.set('recording');
    this.timer = setInterval(() => {
      this.seconds.update((s) => s + 1);
      if (this.seconds() >= MAX_SECONDS) this.stop();
    }, 1000);
  }

  private stop(): void {
    clearInterval(this.timer);
    this.state.set('transcribing');
    this.recorder?.stop();
    this.stream?.getTracks().forEach((t) => t.stop());
  }

  private send(): void {
    const type = this.recorder?.mimeType || 'audio/webm';
    const blob = new Blob(this.chunks, { type });
    if (blob.size < 1000) {
      this.error.set('That was too short. Hold on a bit longer.');
      this.state.set('idle');
      return;
    }

    const ext = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm';
    this.api.transcribe(blob, `voice-note.${ext}`).subscribe({
      next: ({ text }) => {
        this.state.set('idle');
        if (text.trim()) this.transcribed.emit(text.trim());
        else this.error.set("Didn't catch anything. Please try again.");
      },
      error: (err) => {
        const p = parseError(err);
        this.error.set(p.fields['audio'] ?? p.message);
        this.state.set('idle');
      },
    });
  }
}
