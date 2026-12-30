import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as efiling from '../src/services/efilingProvider';
import { startAuthenticatedApp } from './authenticatedRouteHelper';

describe('Form 26AS integration routes', () => {
  let app: Awaited<ReturnType<typeof startAuthenticatedApp>>;

  beforeEach(async () => {
    app = await startAuthenticatedApp();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await app.close();
  });

  it('blocks live downloads before contacting the provider and advertises them as unavailable', async () => {
    const fetchForm26AS = vi.fn().mockResolvedValue('statement');
    const provider = {
      name: 'eri',
      simulated: false,
      fetchForm26AS,
    } as unknown as efiling.EFilingProvider;
    vi.spyOn(efiling, 'getEFilingProvider').mockReturnValue(provider);

    const status = await app.request('/api/integrations/status');
    expect(await status.json()).toMatchObject({
      efiling: { provider: 'eri', simulated: false },
      form26ASDownload: false,
    });

    const response = await app.request('/api/integrations/form-26as', {
      method: 'POST',
      body: { assessmentYear: 'FY2026-27', pan: 'ABCDE1234F' },
    });
    expect(response.status).toBe(501);
    expect(await response.json()).toEqual({
      error: 'Form 26AS download is unavailable until taxpayer authorization is verified.',
    });
    expect(fetchForm26AS).not.toHaveBeenCalled();
  });

  it('reports missing download capability and rejects authenticated requests', async () => {
    vi.spyOn(efiling, 'getEFilingProvider').mockReturnValue({
      name: 'mock',
      simulated: true,
    } as efiling.EFilingProvider);
    expect(await (await app.request('/api/integrations/status')).json()).toMatchObject({
      form26ASDownload: false,
    });
    const response = await app.request('/api/integrations/form-26as', {
      method: 'POST',
      body: { assessmentYear: 'FY2026-27', pan: 'ABCDE1234F' },
    });
    expect(response.status).toBe(501);
    expect(await response.json()).toMatchObject({ error: expect.stringContaining('Upload') });
  });

  it('allows a simulated download, validates input and requires authentication', async () => {
    const fetchForm26AS = vi
      .fn()
      .mockResolvedValue('1^194IA^05-Mar-2025^F^15-Mar-2025^5000000.00^50000.00^50000.00');
    vi.spyOn(efiling, 'getEFilingProvider').mockReturnValue({
      name: 'simulated',
      simulated: true,
      fetchForm26AS,
    } as unknown as efiling.EFilingProvider);
    expect(await (await app.request('/api/integrations/status')).json()).toMatchObject({
      form26ASDownload: true,
    });
    const body = { assessmentYear: 'FY2026-27', pan: 'abcde1234f' };
    expect(
      (
        await app.request('/api/integrations/form-26as', {
          method: 'POST',
          body,
          authenticated: false,
        })
      ).status,
    ).toBe(401);
    expect(
      (
        await app.request('/api/integrations/form-26as', {
          method: 'POST',
          body: { ...body, pan: 'bad' },
        })
      ).status,
    ).toBe(400);
    expect(fetchForm26AS).not.toHaveBeenCalled();
    const response = await app.request('/api/integrations/form-26as', { method: 'POST', body });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      source: 'simulated',
      summary: { totalTaxPaid: 50_000, otherIncome: 0 },
    });
    expect(fetchForm26AS).toHaveBeenCalledOnce();
    expect(fetchForm26AS).toHaveBeenCalledWith({
      userId: app.user.id,
      assessmentYear: body.assessmentYear,
      pan: 'ABCDE1234F',
    });
  });
});
