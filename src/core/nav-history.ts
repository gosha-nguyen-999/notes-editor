import { isSameOrInside, remapPath } from "./page-paths";

export const MAX_HISTORY = 100;

export class NavHistory {
  private entries: string[] = [];
  private index = -1;

  current(): string | null {
    if (this.index < 0 || this.index >= this.entries.length) {
      return null;
    }
    return this.entries[this.index];
  }

  canBack(): boolean {
    return this.index > 0;
  }

  canForward(): boolean {
    return this.index >= 0 && this.index < this.entries.length - 1;
  }

  /** Adds a page after the current one, dropping any forward pages. Visiting the current page does nothing. Oldest dropped beyond MAX_HISTORY. */
  visit(path: string): void {
    if (this.current() === path) {
      return;
    }

    this.entries.length = this.index + 1;
    this.entries.push(path);
    this.index = this.entries.length - 1;

    if (this.entries.length > MAX_HISTORY) {
      const excess = this.entries.length - MAX_HISTORY;
      this.entries.splice(0, excess);
      this.index -= excess;
    }
  }

  back(): string | null {
    if (!this.canBack()) {
      return null;
    }
    this.index -= 1;
    return this.entries[this.index];
  }

  forward(): string | null {
    if (!this.canForward()) {
      return null;
    }
    this.index += 1;
    return this.entries[this.index];
  }

  remap(from: string, to: string): void {
    for (let i = 0; i < this.entries.length; i++) {
      this.entries[i] = remapPath(this.entries[i], from, to);
    }
  }

  /** After a page goes to the trash: removes it and the pages below it, joins equal neighbours.
   *  If the current page was removed, the nearest earlier page becomes current. */
  forget(path: string): void {
    const next: string[] = [];
    let nextIndex = -1;

    for (let i = 0; i < this.entries.length; i++) {
      const entry = this.entries[i];
      if (isSameOrInside(entry, path)) {
        continue;
      }
      if (next.length > 0 && next[next.length - 1] === entry) {
        if (i <= this.index) {
          nextIndex = next.length - 1;
        }
        continue;
      }
      next.push(entry);
      if (i <= this.index) {
        nextIndex = next.length - 1;
      }
    }

    this.entries = next;
    this.index = next.length === 0 ? -1 : Math.max(0, nextIndex);
  }
}
