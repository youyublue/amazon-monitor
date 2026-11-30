export class VisitGate {
  private tail: Promise<void> = Promise.resolve();
  private lastFinished = 0;
  readonly intervalMs: number;
  constructor(intervalMs = 0) { this.intervalMs = intervalMs; }
  run<T>(work: () => Promise<T>): Promise<T> {
    const next = this.tail.then(async () => {
      const remaining = this.intervalMs - (Date.now() - this.lastFinished);
      if (remaining > 0) await new Promise(resolve => setTimeout(resolve, remaining));
      try { return await work(); }
      finally { this.lastFinished = Date.now(); }
    });
    this.tail = next.then(() => {}, () => {});
    return next;
  }
}
