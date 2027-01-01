import { describe, expect, it } from 'vitest';
import {
  updateLatestStatementRead,
  updatePendingStatementReads,
} from '../../../client/src/statementReadTracker';

describe('updatePendingStatementReads', () => {
  it('keeps another read pending when an unmounted uploader finishes', () => {
    const firstRead = Symbol('first');
    const replacementRead = Symbol('replacement');
    let pending = updatePendingStatementReads(new Set(), firstRead, true);

    pending = updatePendingStatementReads(pending, replacementRead, true);
    pending = updatePendingStatementReads(pending, firstRead, false);

    expect(pending).toEqual(new Set([replacementRead]));
    expect(pending.size).toBe(1);
    pending = updatePendingStatementReads(pending, replacementRead, false);
    expect(pending.size).toBe(0);
  });

  it('prevents an older read from applying after a replacement starts or finishes', () => {
    const latest = new Map<string, symbol>();
    const first = Symbol('first');
    const replacement = Symbol('replacement');
    const firstIsLatest = updateLatestStatementRead(latest, 'form16', first, true);
    const replacementIsLatest = updateLatestStatementRead(latest, 'form16', replacement, true);

    expect(firstIsLatest()).toBe(false);
    expect(replacementIsLatest()).toBe(true);
    updateLatestStatementRead(latest, 'form16', first, false);
    expect(replacementIsLatest()).toBe(true);
    updateLatestStatementRead(latest, 'form16', replacement, false);
    expect(firstIsLatest()).toBe(false);
  });
});
