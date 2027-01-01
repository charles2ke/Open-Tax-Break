import { calculateSlabTax } from './slabTax';
import { SlabBracket, UsFilingStatus, UsLocality, UsState } from '../types';

export interface UsLocalTaxConfig {
  name: string;
  state: UsState;
  /**
   * What the tax is charged on: state taxable income, wages and self-employment profit, all gross
   * income, or the state income tax itself (a surcharge).
   */
  base: 'stateTaxableIncome' | 'earnedIncome' | 'grossIncome' | 'stateTax';
  brackets: Record<UsFilingStatus, SlabBracket[]>;
  personalExemption?: number;
}

export interface UsLocalTaxBase {
  stateTaxableIncome: number;
  earnedIncome: number;
  grossIncome: number;
  stateTax: number;
  dependentsUnder17?: number;
  otherDependents?: number;
}

function flat(rate: number): Record<UsFilingStatus, SlabBracket[]> {
  const brackets = [{ from: 0, to: null, rate }];
  return {
    single: brackets,
    marriedJoint: brackets,
    marriedSeparate: brackets,
    headOfHousehold: brackets,
  };
}

function graduated(
  rates: number[],
  single: number[],
  joint: number[],
  headOfHousehold: number[] = joint,
): Record<UsFilingStatus, SlabBracket[]> {
  const bands = (starts: number[]): SlabBracket[] =>
    rates.map((rate, index) => ({
      from: index === 0 ? 0 : starts[index - 1],
      to: index < starts.length ? starts[index] : null,
      rate,
    }));
  return {
    single: bands(single),
    marriedJoint: bands(joint),
    marriedSeparate: bands(single),
    headOfHousehold: bands(headOfHousehold),
  };
}

function maryland(name: string, brackets: UsLocalTaxConfig['brackets']): UsLocalTaxConfig {
  return { name, state: 'MD', base: 'stateTaxableIncome', brackets };
}

/**
 * 2026 resident local income taxes. Other localities (e.g. Ohio municipalities and Indiana
 * counties) are covered by entering a flat rate and selecting its income or state-tax base.
 * Philadelphia uses the rate in force from 1 July 2026 for the whole year.
 */
export const US_LOCAL_TAX_CONFIGS: Record<UsLocality, UsLocalTaxConfig> = {
  'NY-NYC': {
    name: 'New York City',
    state: 'NY',
    base: 'stateTaxableIncome',
    brackets: graduated(
      [0.03078, 0.03762, 0.03819, 0.03876],
      [12000, 25000, 50000],
      [21600, 45000, 90000],
      [14400, 30000, 60000],
    ),
  },
  'NY-YONKERS': { name: 'Yonkers', state: 'NY', base: 'stateTax', brackets: flat(0.1675) },
  'PA-PHILADELPHIA': {
    name: 'Philadelphia',
    state: 'PA',
    base: 'earnedIncome',
    brackets: flat(0.03735),
  },
  'MI-DETROIT': {
    name: 'Detroit',
    state: 'MI',
    base: 'grossIncome',
    brackets: flat(0.024),
    personalExemption: 600,
  },
  'MD-ALLEGANY': maryland('Allegany County', flat(0.032)),
  'MD-ANNE-ARUNDEL': maryland(
    'Anne Arundel County',
    graduated([0.027, 0.0294, 0.032], [50000, 400000], [75000, 480000]),
  ),
  'MD-BALTIMORE-CITY': maryland('Baltimore City', flat(0.032)),
  'MD-BALTIMORE': maryland('Baltimore County', flat(0.032)),
  'MD-CALVERT': maryland('Calvert County', flat(0.032)),
  'MD-CAROLINE': maryland('Caroline County', flat(0.032)),
  'MD-CARROLL': maryland('Carroll County', flat(0.0303)),
  'MD-CECIL': maryland('Cecil County', flat(0.0274)),
  'MD-CHARLES': maryland('Charles County', flat(0.0303)),
  'MD-DORCHESTER': maryland('Dorchester County', flat(0.033)),
  'MD-FREDERICK': maryland(
    'Frederick County',
    graduated([0.0225, 0.0275, 0.0296, 0.032], [25000, 50000, 150000], [25000, 100000, 250000]),
  ),
  'MD-GARRETT': maryland('Garrett County', flat(0.0265)),
  'MD-HARFORD': maryland('Harford County', flat(0.0306)),
  'MD-HOWARD': maryland('Howard County', flat(0.032)),
  'MD-KENT': maryland('Kent County', flat(0.033)),
  'MD-MONTGOMERY': maryland('Montgomery County', flat(0.032)),
  'MD-PRINCE-GEORGES': maryland("Prince George's County", flat(0.032)),
  'MD-QUEEN-ANNES': maryland("Queen Anne's County", flat(0.032)),
  'MD-SOMERSET': maryland('Somerset County', flat(0.032)),
  'MD-ST-MARYS': maryland("St. Mary's County", flat(0.032)),
  'MD-TALBOT': maryland('Talbot County', flat(0.024)),
  'MD-WASHINGTON': maryland('Washington County', flat(0.0295)),
  'MD-WICOMICO': maryland('Wicomico County', flat(0.032)),
  'MD-WORCESTER': maryland('Worcester County', flat(0.0225)),
};

/** Lists the supported localities of a state (or all of them), sorted by name. */
export function listUsLocalities(state?: UsState): { code: UsLocality; name: string }[] {
  return (Object.keys(US_LOCAL_TAX_CONFIGS) as UsLocality[])
    .filter((code) => !state || US_LOCAL_TAX_CONFIGS[code].state === state)
    .map((code) => ({ code, name: US_LOCAL_TAX_CONFIGS[code].name }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Estimates the resident local income tax, excluding local credits. */
export function calculateUsLocalTax(
  locality: UsLocality,
  base: UsLocalTaxBase,
  filingStatus: UsFilingStatus = 'single',
): number {
  const config = US_LOCAL_TAX_CONFIGS[locality];
  let amount = Math.max(0, base[config.base]);
  if (config.personalExemption) {
    const dependents =
      Math.max(0, base.dependentsUnder17 ?? 0) + Math.max(0, base.otherDependents ?? 0);
    const filingExemptions = filingStatus === 'marriedJoint' ? 2 : 1;
    const exemptionCount = filingExemptions + dependents;
    amount = Math.max(0, amount - exemptionCount * config.personalExemption);
  }
  return Math.round(calculateSlabTax(amount, config.brackets[filingStatus]) * 100) / 100;
}
