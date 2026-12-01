// One registry for everything the game adds: elements, listeners, observers,
// timers. Dismiss, crash and page hide all run it (extension doc, Section 5.8),
// so teardown can't forget anything.

export type Disposables = {
  /** Registers a cleanup; runs it at once if disposal already happened. */
  add(cleanup: () => void): void;
  /** Adds an event listener and registers its removal. */
  listen(target: EventTarget, type: string, handler: EventListenerOrEventListenerObject, options?: AddEventListenerOptions): void;
  /** Runs every cleanup once, newest first; keeps going on errors, then throws the first. */
  disposeAll(): void;
  readonly disposed: boolean;
};

export const createDisposables = (): Disposables => {
  const cleanups: (() => void)[] = [];
  let disposed = false;
  const self: Disposables = {
    add(cleanup) {
      if (disposed) cleanup();
      else cleanups.push(cleanup);
    },
    listen(target, type, handler, options) {
      target.addEventListener(type, handler, options);
      self.add(() => target.removeEventListener(type, handler, options));
    },
    disposeAll() {
      if (disposed) return;
      disposed = true;
      let first: unknown;
      while (cleanups.length > 0) {
        try {
          cleanups.pop()?.();
        } catch (error) {
          first ??= error;
        }
      }
      if (first !== undefined) throw first;
    },
    get disposed() {
      return disposed;
    },
  };
  return self;
};
