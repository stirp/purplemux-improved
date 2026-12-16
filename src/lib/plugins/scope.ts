type TDispose = () => void;

export class PluginScope {
  private readonly controller = new AbortController();
  private readonly disposers = new Set<TDispose>();
  readonly signal = this.controller.signal;

  add = (cleanup: TDispose): TDispose => {
    const dispose = () => {
      if (this.disposers.delete(dispose)) cleanup();
    };
    this.disposers.add(dispose);
    if (this.signal.aborted) dispose();
    return dispose;
  };

  cancel = () => this.controller.abort();

  dispose = () => {
    this.cancel();
    for (const dispose of [...this.disposers].reverse()) {
      try { dispose(); } catch { console.error('Plugin cleanup failed'); }
    }
  };
}

export class PluginRegistry<T> {
  private readonly entries = new Map<string, T>();

  register = (scope: PluginScope, id: string, value: T) => {
    scope.signal.throwIfAborted();
    if (this.entries.has(id)) throw new Error(`Duplicate contribution: ${id}`);
    this.entries.set(id, value);
    return scope.add(() => this.entries.delete(id));
  };

  get = (id: string) => this.entries.get(id);
}

export const withSignal = async <T>(signal: AbortSignal, run: () => T | Promise<T>): Promise<T> => {
  signal.throwIfAborted();
  let abort!: () => void;
  const cancelled = new Promise<never>((_, reject) => {
    abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
  });
  try {
    const result = await Promise.race([cancelled, run()]);
    signal.throwIfAborted();
    return result;
  } finally {
    signal.removeEventListener('abort', abort);
  }
};
