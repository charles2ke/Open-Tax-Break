import type { UsLocality, UsState } from '@tax-break/tax-engine';

type UsStateSelection = UsState | '';

export function changeUsState<T extends {
  state: UsStateSelection;
  locality: UsLocality | '';
  localTaxRate: number;
}>(
  form: T,
  state: UsStateSelection,
): Omit<T, 'state' | 'locality' | 'localTaxRate'> & {
  state: UsStateSelection;
  locality: '';
  localTaxRate: number;
} {
  return { ...form, state, locality: '', localTaxRate: 0 };
}
