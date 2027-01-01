import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { NumberField } from '../../../client/src/components/NumberField';
import { initialUsFormState, UsSection } from '../../../client/src/components/UsSection';
import {
  initialSingaporeFormState,
  SingaporeSection,
} from '../../../client/src/components/SingaporeSection';

describe('number input steps', () => {
  it('allows fractional amounts by default and configures whole-number inputs', () => {
    const render = (step?: number | 'any') =>
      renderToStaticMarkup(createElement(NumberField, {
        label: 'Value',
        value: 0,
        onChange: () => {},
        step,
      }));
    expect(render()).toContain('step="any"');
    expect(render(1)).toContain('step="1"');
    expect(render(1)).toContain('inputMode="numeric"');
  });

  it('uses whole-number steps for US dependent counts but allows fractional local tax rates', () => {
    const markup = renderToStaticMarkup(createElement(UsSection, {
      form: initialUsFormState,
      onChange: () => {},
      step: 0,
    }));
    expect(markup).toMatch(/Children under 17(?:(?!<\/label>).)*step="1"/);
    expect(markup).toMatch(/Other dependents(?:(?!<\/label>).)*step="1"/);
    expect(markup).toMatch(/Local income tax rate(?:(?!<\/label>).)*step="any"/);
  });

  it('uses whole-number steps for Singapore dependent counts', () => {
    const markup = renderToStaticMarkup(createElement(SingaporeSection, {
      form: initialSingaporeFormState,
      onChange: () => {},
    }));
    expect(markup).toMatch(/Qualifying children(?:(?!<\/label>).)*step="1"/);
    expect(markup).toMatch(/Dependant parents(?:(?!<\/label>).)*step="1"/);
  });
});
