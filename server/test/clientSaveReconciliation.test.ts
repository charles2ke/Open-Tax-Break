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
      const state = mocks.state;
      if (!(index in state)) state[index] = initial;
      return [
        state[index],
        (value: unknown) => {
          state[index] = typeof value === 'function' ? value(state[index]) : value;
        },
      ];
    },
    useRef: (initial: unknown) => {
      const index = mocks.index++;
      if (!(index in mocks.state)) mocks.state[index] = { current: initial };
      return mocks.state[index];
    },
    useLayoutEffect: (effect: () => () => void, deps: unknown[]) => {
      const index = mocks.index++;
      const previous = mocks.state[index] as { deps: unknown[]; cleanup: () => void } | undefined;
      if (!previous || deps.some((dep, i) => dep !== previous.deps[i])) {
        previous?.cleanup();
        mocks.state[index] = { deps, cleanup: effect() };
      }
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

  it.each(['saved', 'conflict', 'error'] as const)(
    'ignores a pending %s response after navigating to a new calculation',
    async (outcome) => {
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
      const oldResult = compareRegimes(input);
      const newResult = compareRegimes({
        ...input,
        salary: { ...input.salary!, basic: 2_000_000 },
      });
      let finishOld!: (value: { id: number; result: RegimeComparisonResult }) => void;
      let failOld!: (reason: unknown) => void;
      let finishNew!: (value: { id: number; result: RegimeComparisonResult }) => void;
      mocks.save
        .mockImplementationOnce(
          () =>
            new Promise((resolve, reject) => {
              finishOld = resolve;
              failOld = reject;
            }),
        )
        .mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              finishNew = resolve;
            }),
        );
      const onUpdateResult = vi.fn();
      const onBack = vi.fn();
      const oldView = ResultsView({
        input,
        result: oldResult,
        onUpdateResult,
        onBack,
        onRequireLogin: vi.fn(),
      });
      const oldSaveProps = findElements(oldView, SaveExportActions)[0].props;
      mocks.state = [];
      mocks.index = 0;
      const oldSave = SaveExportActions(oldSaveProps as Parameters<typeof SaveExportActions>[0]);
      const pendingOld = findElements(oldSave, 'button')[0].props.onClick();
      const oldState = mocks.state;

      const nav = (oldView.props.children as unknown[])[0] as { props: { onBack: () => void } };
      nav.props.onBack();
      expect(onBack).toHaveBeenCalledOnce();
      for (const hook of oldState) {
        if (hook && typeof hook === 'object' && 'cleanup' in hook) {
          (hook as { cleanup: () => void }).cleanup();
        }
      }
      mocks.state = [];
      mocks.index = 0;
      const newView = ResultsView({
        input,
        result: newResult,
        onUpdateResult,
        onBack,
        onRequireLogin: vi.fn(),
      });
      const newSaveProps = findElements(newView, SaveExportActions)[0].props;
      mocks.state = [];
      const renderNewSave = () => {
        mocks.index = 0;
        return SaveExportActions(newSaveProps as Parameters<typeof SaveExportActions>[0]);
      };
      const pendingNew = findElements(renderNewSave(), 'button')[0].props.onClick();
      if (outcome === 'saved') finishOld({ id: 7, result: newResult });
      else if (outcome === 'conflict') {
        failOld(new ApiError('Changed', 409, { code: 'calculation_changed', result: oldResult }));
      } else failOld(new Error('Failed'));
      await pendingOld;

      expect(onUpdateResult).not.toHaveBeenCalled();
      expect(findElements(renderNewSave(), 'button')[0].props.disabled).toBe(true);
      expect(findElements(renderNewSave(), 'a')).toHaveLength(0);
      finishNew({ id: 8, result: newResult });
      await pendingNew;
      expect(findElements(renderNewSave(), 'a')).toHaveLength(2);
    },
  );

  it('discards a pending save when the displayed calculation changes in place', async () => {
    let finish!: (value: { id: number; result: RegimeComparisonResult }) => void;
    mocks.save.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const onChangedResult = vi.fn();
    const input = { assessmentYear: 'FY2026-27' } as TaxCalculationInput;
    const first = {} as RegimeComparisonResult;
    const second = { new: { totalTaxLiability: 42 } } as RegimeComparisonResult;
    const render = (result: RegimeComparisonResult) => {
      mocks.index = 0;
      return SaveExportActions({
        input,
        result,
        onChangedResult,
        onRequireLogin: vi.fn(),
        reviewRequired: false,
      });
    };
    const pending = findElements(render(first), 'button')[0].props.onClick();
    render(second);
    finish({ id: 7, result: first });
    await pending;
    expect(onChangedResult).not.toHaveBeenCalled();
    expect(findElements(render(second), 'button')[0].props.disabled).toBe(false);
    expect(findElements(render(second), 'a')).toHaveLength(0);
  });

  it('clears saved exports when a different calculation is displayed', async () => {
    const input = { assessmentYear: 'FY2026-27' } as TaxCalculationInput;
    const first = {} as RegimeComparisonResult;
    const second = { new: { totalTaxLiability: 42 } } as RegimeComparisonResult;
    mocks.save.mockResolvedValueOnce({ id: 7, result: first });
    const render = (result: RegimeComparisonResult) => {
      mocks.index = 0;
      return SaveExportActions({
        input,
        result,
        onChangedResult: vi.fn(),
        onRequireLogin: vi.fn(),
        reviewRequired: false,
      });
    };
    await findElements(render(first), 'button')[0].props.onClick();
    expect(findElements(render(first), 'a')).toHaveLength(2);
    expect(findElements(render(second), 'a')).toHaveLength(0);
    expect(findElements(render(second), 'button')[0].props.disabled).toBe(false);
    expect(findElements(render(first), 'a')).toHaveLength(0);
  });
});
