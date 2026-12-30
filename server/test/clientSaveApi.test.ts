import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RegimeComparisonResult, TaxCalculationInput } from '@tax-break/tax-engine';
import { ApiError, saveTaxReturn } from '../../client/src/api';

afterEach(() => vi.unstubAllGlobals());

describe('save API reconciliation', () => {
  it('sends the expected result and preserves the server conflict body', async () => {
    const input = { assessmentYear: 'FY2026-27' } as TaxCalculationInput;
    const result = { recommendedRegime: 'new' } as RegimeComparisonResult;
    const body = { code: 'calculation_changed', error: 'Changed', result: { new: {} } };
    const fetch = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify(body), {
          status: 409,
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    vi.stubGlobal('document', { cookie: '' });
    vi.stubGlobal('fetch', fetch);

    await expect(
      saveTaxReturn(input.assessmentYear, undefined, input, result, result),
    ).rejects.toMatchObject({
      message: 'Changed',
      status: 409,
      body,
    } satisfies Partial<ApiError>);
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({
      assessmentYear: input.assessmentYear,
      input,
      result,
      expectedResult: result,
    });
  });
});
