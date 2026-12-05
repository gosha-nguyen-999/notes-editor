export const AUTOSAVE_DELAY_MS = 500;

export interface AutosaverOptions {
  save(path: string, text: string): Promise<void>;
  delayMs?: number; // default AUTOSAVE_DELAY_MS
  onError?(path: string, err: unknown): void;
}

interface PageSaveState {
  dirtyText: string | null;
  dueNow: boolean;
  timer: ReturnType<typeof setTimeout> | null;
  inFlight: Promise<void> | null;
}

export class Autosaver {
  private readonly saveFn: (path: string, text: string) => Promise<void>;
  private readonly delayMs: number;
  private readonly onError?: (path: string, err: unknown) => void;
  private readonly pages = new Map<string, PageSaveState>();

  constructor(options: AutosaverOptions) {
    this.saveFn = options.save;
    this.delayMs = options.delayMs ?? AUTOSAVE_DELAY_MS;
    this.onError = options.onError;
  }

  /** The page's text changed. Saves after `delayMs` with no further change. */
  change(path: string, text: string): void {
    // A change to a different page saves any previously waiting page straight away.
    for (const [otherPath, otherState] of this.pages.entries()) {
      if (otherPath === path) continue;
      if (otherState.timer !== null) {
        clearTimeout(otherState.timer);
        otherState.timer = null;
        otherState.dueNow = true;
        void this.pump(otherPath);
      }
    }

    const state = this.getOrCreate(path);
    if (state.timer !== null) {
      clearTimeout(state.timer);
      state.timer = null;
    }

    state.dirtyText = text;
    state.dueNow = false;
    state.timer = setTimeout(() => {
      state.timer = null;
      state.dueNow = true;
      void this.pump(path);
    }, this.delayMs);
  }

  /** Saves all unsaved text now and waits for every save in progress. Never throws. */
  async flush(): Promise<void> {
    const tasks: Promise<void>[] = [];

    for (const [path, state] of [...this.pages.entries()]) {
      if (state.timer !== null) {
        clearTimeout(state.timer);
        state.timer = null;
      }
      if (state.dirtyText !== null) {
        state.dueNow = true;
      }
      if (state.inFlight !== null || (state.dueNow && state.dirtyText !== null)) {
        tasks.push(this.pump(path));
      }
    }

    if (tasks.length > 0) {
      await Promise.all(tasks);
    }
  }

  /** True while any page (or a specific page if given) has unsaved text: waiting, saving, or after a failed save. */
  hasPending(path?: string): boolean {
    if (path !== undefined) {
      const state = this.pages.get(path);
      return state !== undefined && (state.dirtyText !== null || state.inFlight !== null);
    }

    for (const state of this.pages.values()) {
      if (state.dirtyText !== null || state.inFlight !== null) {
        return true;
      }
    }
    return false;
  }

  private getOrCreate(path: string): PageSaveState {
    let state = this.pages.get(path);
    if (!state) {
      state = {
        dirtyText: null,
        dueNow: false,
        timer: null,
        inFlight: null,
      };
      this.pages.set(path, state);
    }
    return state;
  }

  private pump(path: string): Promise<void> {
    const state = this.pages.get(path);
    if (!state) return Promise.resolve();
    if (state.inFlight !== null) return state.inFlight;
    if (!state.dueNow || state.dirtyText === null) return Promise.resolve();

    const run = (async () => {
      try {
        while (state.dueNow && state.dirtyText !== null) {
          const textToSave = state.dirtyText;
          state.dirtyText = null;
          state.dueNow = false;

          try {
            await this.saveFn(path, textToSave);
          } catch (err: unknown) {
            if (state.dirtyText === null) {
              state.dirtyText = textToSave;
            }
            state.dueNow = false;
            this.onError?.(path, err);
            break;
          }
        }
      } finally {
        state.inFlight = null;
        if (state.dirtyText === null && state.timer === null) {
          this.pages.delete(path);
        }
      }
    })();

    state.inFlight = run;
    return run;
  }
}
