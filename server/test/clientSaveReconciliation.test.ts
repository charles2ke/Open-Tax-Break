import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  state: [] as unknown[],
  index: 0,
  save: vi.fn(),
}));

vi.mock('react', async (importOriginal) => {
  const react = await importOriginal<typeof import('react')>();
  return {
    ...react,
    useState: (initial?: unknown) => {
      const index = mocks.index++;
      if (!(index in mocks.state)) mocks.state[index] = initial;
      return [
        mocks.state[index],
        (value: unknown) => {
          mocks.state[index] = value;
        },
      ];
    },
  };
});

vi.mock('../../client/src/AuthContext', () => ({ useAuth: () => ({ user: { id: 1 } }) }));
vi.mock('../../client/src/api', () => ({
  ApiError: class ApiError extends Error {
    constructor(
      message: string,
      public status?: number,
      public body?: unknown,
    ) {
      super(message);
    }
  },
  saveTaxReturn: mocks.save,
  exportPdfUrl: (id: number) => `/pdf/${id}`,
  exportExcelUrl: (id: number) => `/excel/${id}`,
}));

import { ApiError } from '../../client/src/api';
import { SaveExportActions } from '../../client/src/components/SaveExportActions';
import { ResultsView } from '../../client/src/components/ResultsView';
import { calculationResultsMatch } from '../../client/src/components/calculationResultsMatch';
import { compareRegimes } from '@tax-break/tax-engine';
import type { RegimeComparisonResult, TaxCalculationInput } from '@tax-break/tax-engine';

interface TestElement {
  type: unknown;
  props: {
    children?: unknown;
    disabled: boolean;
    onClick: () => Promise<void>;
    onChangedResult: (result: RegimeComparisonResult, alreadySaved: boolean) => void;
    reviewRequired: boolean;
  };
}

function findElements(node: unknown, type: unknown): TestElement[] {
  if (!node || typeof node !== 'object') return [];
  if (Array.isArray(node)) return node.flatMap((child) => findElements(child, type));
  const element = node as TestElement;
  return [
    ...(element.type === type ? [element] : []),
    ...findElements(element.props?.children, type),
  ];
}

describe('save reconciliation', () => {
  beforeEach(() => {
    mocks.state = [];
    mocks.index = 0;
    mocks.save.mockReset();
  });

  it('updates the displayed calculation and hides exports until review', async () => {
    const updated = { new: { totalTaxLiability: 42 } } as RegimeComparisonResult;
    mocks.save.mockResolvedValueOnce({ id: 7, result: updated });
    const onChangedResult = vi.fn();
    const props = {
      input: { assessmentYear: 'FY2026-27' } as TaxCalculationInput,
      result: {} as RegimeComparisonResult,
      onRequireLogin: vi.fn(),
      onChangedResult,
      reviewRequired: false,
    };
    const render = (reviewRequired: boolean, result = props.result) => {
      mocks.index = 0;
      return SaveExportActions({ ...props, result, reviewRequired });
    };

    await findElements(render(false), 'button')[0].props.onClick();
    expect(onChangedResult).toHaveBeenCalledWith(updated, true);
    expect(findElements(render(true, updated), 'a')).toHaveLength(0);
    expect(mocks.save).toHaveBeenCalledTimes(1);
    expect(findElements(render(false, updated), 'a')).toHaveLength(2);
  });

  it('requires review and retries with the current result after a save conflict', async () => {
    const updated = { new: { totalTaxLiability: 42 } } as RegimeComparisonResult;
    mocks.save
      .mockRejectedValueOnce(
        new ApiError('Changed', 409, { code: 'calculation_changed', result: updated }),
      )
      .mockResolvedValueOnce({ id: 7, result: updated });
    const onChangedResult = vi.fn();
    const props = {
      input: { assessmentYear: 'FY2026-27' } as TaxCalculationInput,
      result: {} as RegimeComparisonResult,
      onRequireLogin: vi.fn(),
      onChangedResult,
      reviewRequired: false,
    };
    const render = (reviewRequired: boolean, result = props.result) => {
      mocks.index = 0;
      return SaveExportActions({ ...props, result, reviewRequired });
    };
    await findElements(render(false), 'button')[0].props.onClick();
    expect(mocks.save).toHaveBeenCalledWith(
      'FY2026-27',
      undefined,
      props.input,
      props.result,
      props.result,
    );
    expect(onChangedResult).toHaveBeenCalledWith(updated, false);
    expect(findElements(render(true, updated), 'button')[0].props.disabled).toBe(true);
    expect(findElements(render(true, updated), 'a')).toHaveLength(0);
    await findElements(render(false, updated), 'button')[0].props.onClick();
    expect(mocks.save).toHaveBeenLastCalledWith(
      'FY2026-27',
      undefined,
      props.input,
      updated,
      updated,
    );
    expect(findElements(render(false, updated), 'a')).toHaveLength(2);
  });

  it('does not request review for equivalent results with reordered keys', async () => {
    const result = {
      old: { tax: 2, income: 1 },
      new: { tax: 3 },
    } as unknown as RegimeComparisonResult;
    const saved = { new: { tax: 3 }, old: { income: 1, tax: 2 } };
    expect(calculationResultsMatch(result, saved)).toBe(true);
    mocks.save.mockResolvedValueOnce({ id: 8, result: saved });
    const onChangedResult = vi.fn();
    const props = {
      input: { assessmentYear: 'FY2026-27' } as TaxCalculationInput,
      result,
      onRequireLogin: vi.fn(),
      onChangedResult,
      reviewRequired: false,
    };
    await findElements(SaveExportActions(props), 'button')[0].props.onClick();
    expect(onChangedResult).not.toHaveBeenCalled();
  });

  it('displays the updated result and keeps saving blocked until review is acknowledged', () => {
    const input: TaxCalculationInput = {
      assessmentYear: 'FY2026-27',
      ageCategory: 'below60',
      salary: {
        basic: 1_500_000,
        hraReceived: 0,
        rentPaid: 0,
        cityType: 'metro',
        lta: 0,
        specialAllowance: 0,
      },
    };
    const result = compareRegimes(input);
    expect(Number.isFinite(result.old.totalTaxLiability)).toBe(true);
    expect(Number.isFinite(result.new.totalTaxLiability)).toBe(true);
    const onUpdateResult = vi.fn();
    const render = () => {
      mocks.index = 0;
      return ResultsView({
        input,
        result,
        onUpdateResult,
        onBack: vi.fn(),
        onRequireLogin: vi.fn(),
      });
    };
    findElements(render(), SaveExportActions)[0].props.onChangedResult(result, false);
    expect(onUpdateResult).toHaveBeenCalledWith(result);
    const reviewing = render();
    expect(findElements(reviewing, SaveExportActions)[0].props.reviewRequired).toBe(true);
    expect(
      findElements(reviewing, 'div').some((el) => (el.props as { role?: string }).role === 'alert'),
    ).toBe(true);
    const reviewButton = findElements(reviewing, 'button').find(
      (el) => el.props.children === 'I have reviewed the updated calculation',
    );
    expect(reviewButton).toBeDefined();
    void reviewButton!.props.onClick();
    expect(findElements(render(), SaveExportActions)[0].props.reviewRequired).toBe(false);
  });
});
