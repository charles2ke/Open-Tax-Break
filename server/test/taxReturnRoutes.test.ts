import { compareRegimes, getConfig } from '@tax-break/tax-engine';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '../src/db';
import { saveConfigOverride } from '../src/db/configRepository';
import * as efiling from '../src/services/efilingProvider';
import { startAuthenticatedApp } from './authenticatedRouteHelper';

const input = {
  assessmentYear: 'FY2026-27' as const,
  ageCategory: 'below60' as const,
  salary: {
    basic: 1_500_000,
    hraReceived: 0,
    rentPaid: 0,
    cityType: 'metro' as const,
    lta: 0,
    specialAllowance: 0,
  },
};
const taxpayer = {
  pan: 'ABCDE1234F',
  firstName: 'Asha',
  lastName: 'Kumar',
  dateOfBirth: '1990-04-15',
};

describe('saved tax return routes', () => {
  let app: Awaited<ReturnType<typeof startAuthenticatedApp>>;

  beforeEach(async () => {
    app = await startAuthenticatedApp();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await app.close();
  });

  it('requires authentication and rejects invalid input and mismatched years without saving', async () => {
    const body = { assessmentYear: input.assessmentYear, input };
    expect(
      (await app.request('/api/tax-returns', { method: 'POST', body, authenticated: false }))
        .status,
    ).toBe(401);
    for (const invalid of [
      { ...body, input: { ...input, ageCategory: 'invalid' } },
      { ...body, input: { ...input, salary: { ...input.salary, basic: -1 } } },
      { ...body, assessmentYear: 'FY2025-26' },
      { ...body, label: 'x'.repeat(121) },
      { assessmentYear: input.assessmentYear },
    ]) {
      expect(
        (await app.request('/api/tax-returns', { method: 'POST', body: invalid })).status,
      ).toBe(400);
    }
    expect(await (await app.request('/api/tax-returns')).json()).toEqual([]);
  });

  it('ignores a tampered client result and saves a calculation using effective configuration', async () => {
    const config = structuredClone(getConfig(input.assessmentYear));
    config.new.standardDeduction = 150_000;
    saveConfigOverride(input.assessmentYear, config, app.user.id);
    const expected = compareRegimes(input, config);
    const response = await app.request('/api/tax-returns', {
      method: 'POST',
      body: {
        assessmentYear: input.assessmentYear,
        label: 'estimate',
        input,
        result: { recommendedRegime: 'forged' },
      },
    });
    expect(response.status).toBe(201);
    const saved = (await response.json()) as { id: number; input: unknown; result: unknown };
    expect(saved).toMatchObject({
      assessmentYear: input.assessmentYear,
      label: 'estimate',
      input,
      result: expected,
    });
    const fetched = await app.request(`/api/tax-returns/${saved.id}`);
    expect(fetched.status).toBe(200);
    expect(await fetched.json()).toMatchObject({ input, result: expected });
    const withoutResult = await app.request('/api/tax-returns', {
      method: 'POST',
      body: { assessmentYear: input.assessmentYear, input },
    });
    expect(withoutResult.status).toBe(201);
    expect(await withoutResult.json()).toMatchObject({ input, result: expected });
  });

  it('only saves an expected result that matches the current calculation', async () => {
    const previous = compareRegimes(input, getConfig(input.assessmentYear));
    const config = structuredClone(getConfig(input.assessmentYear));
    config.new.standardDeduction = 150_000;
    saveConfigOverride(input.assessmentYear, config, app.user.id);
    const current = compareRegimes(input, config);
    const body = {
      assessmentYear: input.assessmentYear,
      input,
      result: { recommendedRegime: 'forged' },
      expectedResult: previous,
    };
    const conflict = await app.request('/api/tax-returns', { method: 'POST', body });
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toMatchObject({ code: 'calculation_changed', result: current });
    expect(await (await app.request('/api/tax-returns')).json()).toEqual([]);

    const missingExpected = await app.request('/api/tax-returns', {
      method: 'POST',
      body: { ...body, expectedResult: null },
    });
    expect(missingExpected.status).toBe(409);
    expect(await (await app.request('/api/tax-returns')).json()).toEqual([]);

    const saved = await app.request('/api/tax-returns', {
      method: 'POST',
      body: { ...body, expectedResult: current },
    });
    expect(saved.status).toBe(201);
    expect(await saved.json()).toMatchObject({ input, result: current });
  });

  it('recalculates the saved input for the ITR sent to the filing provider', async () => {
    const fileReturn = vi.fn().mockResolvedValue({
      status: 'submitted',
      acknowledgementNumber: 'test-ack',
      submittedAt: '2026-01-01T00:00:00Z',
      message: 'simulated',
      provider: 'mock',
      simulated: true,
    });
    vi.spyOn(efiling, 'getEFilingProvider').mockReturnValue({
      name: 'mock',
      simulated: true,
      fileReturn,
    } as unknown as efiling.EFilingProvider);
    const saved = (await (
      await app.request('/api/tax-returns', {
        method: 'POST',
        body: {
          assessmentYear: input.assessmentYear,
          input,
          result: compareRegimes(input, getConfig(input.assessmentYear)),
        },
      })
    ).json()) as { id: number };
    const response = await app.request(`/api/tax-returns/${saved.id}/efile`, {
      method: 'POST',
      body: { taxpayer },
    });
    expect(response.status).toBe(200);
    expect(fileReturn).toHaveBeenCalledOnce();
    const payload = fileReturn.mock.calls[0][0];
    const expected = compareRegimes(input, getConfig(input.assessmentYear));
    const breakdown = expected[expected.recommendedRegime];
    expect(payload).toMatchObject({
      userId: app.user.id,
      taxReturnId: saved.id,
      assessmentYear: input.assessmentYear,
      itrForm: 'ITR-1',
      itrJson: {
        ITR: {
          ITR1: {
            ITR1_IncomeDeductions: {
              GrossTotIncome: Math.round(breakdown.grossTotalIncome),
              TotalIncome: Math.round(breakdown.taxableIncome),
            },
            ITR1_TaxComputation: { NetTaxLiability: Math.round(breakdown.totalTaxLiability) },
          },
        },
      },
    });
  });

  it('does not file if the saved result differs from the current recalculation', async () => {
    const fileReturn = vi.fn();
    vi.spyOn(efiling, 'getEFilingProvider').mockReturnValue({
      name: 'mock',
      simulated: true,
      fileReturn,
    } as unknown as efiling.EFilingProvider);
    const saved = (await (
      await app.request('/api/tax-returns', {
        method: 'POST',
        body: {
          assessmentYear: input.assessmentYear,
          input,
          result: compareRegimes(input, getConfig(input.assessmentYear)),
        },
      })
    ).json()) as { id: number };
    getDb()
      .prepare('UPDATE tax_returns SET result_json = ? WHERE id = ?')
      .run(JSON.stringify({ recommendedRegime: 'forged' }), saved.id);
    const response = await app.request(`/api/tax-returns/${saved.id}/efile`, {
      method: 'POST',
      body: { taxpayer },
    });
    expect(response.status).toBe(409);
    expect(fileReturn).not.toHaveBeenCalled();
  });

  it('does not file an outdated calculation after effective tax rules change', async () => {
    const fileReturn = vi.fn();
    vi.spyOn(efiling, 'getEFilingProvider').mockReturnValue({
      name: 'mock',
      simulated: true,
      fileReturn,
    } as unknown as efiling.EFilingProvider);
    const saved = (await (
      await app.request('/api/tax-returns', {
        method: 'POST',
        body: {
          assessmentYear: input.assessmentYear,
          input,
          result: compareRegimes(input, getConfig(input.assessmentYear)),
        },
      })
    ).json()) as { id: number };
    const config = structuredClone(getConfig(input.assessmentYear));
    config.new.standardDeduction = 150_000;
    saveConfigOverride(input.assessmentYear, config, app.user.id);
    expect(compareRegimes(input, config)).not.toEqual(
      compareRegimes(input, getConfig(input.assessmentYear)),
    );
    const response = await app.request(`/api/tax-returns/${saved.id}/efile`, {
      method: 'POST',
      body: { taxpayer },
    });
    expect(response.status).toBe(409);
    expect(fileReturn).not.toHaveBeenCalled();
  });

  it('rejects invalid or year-mismatched saved input before contacting the filing provider', async () => {
    const fileReturn = vi.fn();
    vi.spyOn(efiling, 'getEFilingProvider').mockReturnValue({
      name: 'mock',
      simulated: true,
      fileReturn,
    } as unknown as efiling.EFilingProvider);
    const saved = (await (
      await app.request('/api/tax-returns', {
        method: 'POST',
        body: {
          assessmentYear: input.assessmentYear,
          input,
          result: compareRegimes(input, getConfig(input.assessmentYear)),
        },
      })
    ).json()) as { id: number };
    for (const badInput of [
      { ...input, ageCategory: 'invalid' },
      { ...input, assessmentYear: 'FY2025-26' },
    ]) {
      getDb()
        .prepare('UPDATE tax_returns SET input_json = ? WHERE id = ?')
        .run(JSON.stringify(badInput), saved.id);
      expect(
        (
          await app.request(`/api/tax-returns/${saved.id}/efile`, {
            method: 'POST',
            body: { taxpayer },
          })
        ).status,
      ).toBe(400);
    }
    expect(fileReturn).not.toHaveBeenCalled();
  });
});
