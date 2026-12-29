/** Keep local project writes in invocation order, including explicit save and delete.
 * A failed write must never block the next retry. */
export class ProjectWrites {
  private tail: Promise<void> = Promise.resolve();
  enqueue<T>(write: () => Promise<T>): Promise<T> {
    const next = this.tail.then(write);
    this.tail = next.then(() => undefined, () => undefined);
    return next;
  }
  idle(): Promise<void> { return this.tail; }
}
