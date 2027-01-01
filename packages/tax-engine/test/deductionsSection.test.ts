import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DeductionsSection } from '../../../client/src/components/DeductionsSection';
import { initialFormState } from '../../../client/src/formTypes';

describe('80D deduction controls', () => {
  it('describes the shared member limit for HUFs and separate parent limit for individuals', () => {
    const render = (taxpayerType: 'huf' | 'individual') =>
      renderToStaticMarkup(createElement(DeductionsSection, {
        form: { ...initialFormState, taxpayerType },
        onChange: () => {},
      }));
    const huf = render('huf');
    expect(huf).toContain('Additional HUF Members');
    expect(huf).toContain('Both HUF member fields share a ₹25,000 limit');
    expect(huf).toContain('not a separate parents allowance');
    expect(huf).toContain('An insured member in this group is a senior citizen');
    const individual = render('individual');
    expect(individual).toContain('Health Insurance (Parents)');
    expect(individual).toContain('Max ₹25,000 (₹50,000 if parents are senior citizens).');
  });
});
