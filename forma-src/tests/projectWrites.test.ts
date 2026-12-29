import { describe, it, expect } from 'vitest';
import { ProjectWrites } from '../src/platform/projectWrites';

const deferred = () => { let resolve!: () => void; const promise = new Promise<void>(r => { resolve = r; }); return { promise, resolve }; };

describe('local project writes', () => {
  it('the explicit save stays last after a slow draft write', async () => {
    const q = new ProjectWrites(), gate = deferred(), states: string[] = [];
    const draft = q.enqueue(async () => { await gate.promise; states.push('draft'); });
    const retained = q.enqueue(async () => { states.push('saved'); });
    await Promise.resolve();
    expect(states).toEqual([]);
    gate.resolve(); await Promise.all([draft, retained]); await q.idle();
    expect(states).toEqual(['draft', 'saved']);
  });
  it('discard cannot be undone by an in-flight write', async () => {
    const q = new ProjectWrites(), gate = deferred(), records = new Map<string, number>();
    const edit = q.enqueue(async () => { await gate.promise; records.set('p', 520); });
    const discard = q.enqueue(async () => { records.delete('p'); });
    gate.resolve(); await Promise.all([edit, discard]);
    expect(records.has('p')).toBe(false);
  });
  it('a rejected write is reported, but the next retry still runs', async () => {
    const q = new ProjectWrites();
    const bad = q.enqueue(async () => { throw new Error('disk full'); });
    const retry = q.enqueue(async () => 600);
    await expect(bad).rejects.toThrow('disk full');
    await expect(retry).resolves.toBe(600);
    await q.idle();
  });
});
