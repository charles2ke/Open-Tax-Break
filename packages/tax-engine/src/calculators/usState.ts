import { calculateSlabTax } from './slabTax';
import { SlabBracket, UsFilingStatus, UsState } from '../types';

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/** An amount that depends on the filing status. */
export type PerFilingStatus<T> = Record<UsFilingStatus, T>;

export interface UsStateTaxConfig {
  name: string;
  /** Tax year of the rates and brackets. */
  taxYear: number;
  /** Standard deduction (0 where the state offers none). */
  standardDeduction: PerFilingStatus<number>;
  /**
   * Personal exemption, where the state grants it as a deduction from income. States that grant it
   * as a tax credit instead (e.g. California, Oregon, Arkansas, Iowa) are encoded as 0 because
   * those credits are not modelled.
   */
  personalExemption: PerFilingStatus<number>;
  /** Brackets by filing status. Empty lists mean the state levies no tax on wage income. */
  brackets: PerFilingStatus<SlabBracket[]>;
  /** Income-based reduction of the standard deduction. */
  standardDeductionPhaseOut?: PerFilingStatus<PhaseOut>;
  /** Income-based reduction of the personal exemption. */
  personalExemptionPhaseOut?: PerFilingStatus<PhaseOut>;
  /** Utah grants a credit that phases out with income instead of a standard deduction. */
  taxpayerCredit?: PerFilingStatus<PhaseOut & { amount: number }>;
  /** Known limitation of this state's figures, shown next to the estimate. */
  note?: string;
}

/** Reduces an amount by `rate` for every dollar of income above `start`. */
export interface PhaseOut {
  start: number;
  rate: number;
}

export interface UsStateTaxResult {
  state: UsState;
  stateDeduction: number;
  stateTaxableIncome: number;
  stateTax: number;
}

/**
 * Expands `[single, joint, head of household, married separate]`. Head of household and married
 * separate default to the single amount.
 */
function by<T>(
  single: T,
  joint: T,
  headOfHousehold: T = single,
  marriedSeparate: T = single,
): PerFilingStatus<T> {
  return { single, marriedJoint: joint, headOfHousehold, marriedSeparate };
}

function same<T>(value: T): PerFilingStatus<T> {
  return by(value, value);
}

/** Builds brackets from the rates and the income at which each rate after the first starts. */
function bands(rates: number[], starts: number[]): SlabBracket[] {
  return rates.map((rate, index) => ({
    from: index === 0 ? 0 : starts[index - 1],
    to: index < starts.length ? starts[index] : null,
    rate,
  }));
}

function flat(rate: number): PerFilingStatus<SlabBracket[]> {
  return same(bands([rate], []));
}

const NO_INCOME_TAX: Omit<UsStateTaxConfig, 'name'> = {
  taxYear: 2026,
  standardDeduction: same(0),
  personalExemption: same(0),
  brackets: same<SlabBracket[]>([]),
};

/** States that adopt the 2026 federal standard deduction. */
const FEDERAL_DEDUCTION = by(16100, 32200, 24150);
const NONE = same(0);

const DC_RATES = [0.04, 0.06, 0.065, 0.085, 0.0925, 0.0975, 0.1075];
const CA_RATES = [0.01, 0.02, 0.04, 0.06, 0.08, 0.093, 0.103, 0.113, 0.123];
const CT_RATES = [0.02, 0.045, 0.055, 0.06, 0.065, 0.069, 0.0699];
const HI_RATES = [
  0.014, 0.032, 0.055, 0.064, 0.068, 0.072, 0.076, 0.079, 0.0825, 0.09, 0.1, 0.11,
];
const HI_STARTS = [9600, 14400, 19200, 24000, 36000, 48000, 125000, 175000, 225000, 275000, 325000];
const MD_RATES = [0.02, 0.03, 0.04, 0.0475, 0.05, 0.0525, 0.055, 0.0575, 0.0625, 0.065];
const ME_RATES = [0.058, 0.0675, 0.0715, 0.0915];
const MN_RATES = [0.0535, 0.068, 0.0785, 0.0985];
const NE_RATES = [0.0246, 0.0351, 0.0455];
const NJ_JOINT_RATES = [0.014, 0.0175, 0.0245, 0.035, 0.05525, 0.0637, 0.0897, 0.1075];
const NM_RATES = [0.015, 0.032, 0.043, 0.047, 0.049, 0.059];
const NY_RATES = [0.039, 0.044, 0.0515, 0.054, 0.059, 0.0685, 0.0965, 0.103, 0.109];
const ND_RATES = [0, 0.0195, 0.025];
const OK_RATES = [0, 0.025, 0.035, 0.045];
const OR_RATES = [0.0475, 0.0675, 0.0875, 0.099];
const VT_RATES = [0.0335, 0.066, 0.076, 0.0875];
const WI_RATES = [0.035, 0.044, 0.053, 0.0765];
const WV_RATES = [0.0211, 0.0281, 0.0316, 0.0422, 0.0458];

/** California's additional 1% (Mental Health Services Tax) applies above $1,000,000. */
function california(starts: number[]): SlabBracket[] {
  const surtaxStart = 1000000;
  return bands(CA_RATES, starts).flatMap((band) => {
    const to = band.to ?? Infinity;
    if (to <= surtaxStart) return [band];
    if (band.from >= surtaxStart) return [{ ...band, rate: band.rate + 0.01 }];
    return [
      { ...band, to: surtaxStart },
      { from: surtaxStart, to: band.to, rate: band.rate + 0.01 },
    ];
  });
}

/**
 * 2026 state individual income-tax rates, brackets, standard deductions and personal exemptions by
 * filing status, collected in December 2026 from state revenue departments where they could be
 * found and from published rate tables otherwise. Known gaps are recorded in each state's `note`.
 *
 * Only tax on ordinary income is modelled. Tax credits (other than Utah's), itemised deductions,
 * deductions for dependents, benefit-recapture rules (New York, Connecticut) and payroll
 * contributions are excluded, as are deduction phase-outs unless a config defines one. Local
 * income taxes are in `usLocal.ts`.
 */
export const US_STATE_TAX_CONFIGS: Record<UsState, UsStateTaxConfig> = {
  AL: {
    name: 'Alabama',
    taxYear: 2026,
    standardDeduction: by(3000, 8500),
    personalExemption: by(1500, 3000, 3000),
    brackets: by(
      bands([0.02, 0.04, 0.05], [500, 3000]),
      bands([0.02, 0.04, 0.05], [1000, 6000]),
    ),
    note: 'The standard deduction shrinks as income rises; the maximum is used here.',
  },
  AK: { name: 'Alaska', ...NO_INCOME_TAX },
  AZ: {
    name: 'Arizona',
    taxYear: 2026,
    standardDeduction: FEDERAL_DEDUCTION,
    personalExemption: NONE,
    brackets: flat(0.025),
  },
  AR: {
    name: 'Arkansas',
    taxYear: 2026,
    standardDeduction: by(2470, 4940),
    personalExemption: NONE,
    brackets: same(bands([0, 0.02, 0.03, 0.034, 0.037], [5599, 11199, 15999, 26399])),
    note: 'Uses the schedule for net income up to $94,700 at every income.',
  },
  CA: {
    name: 'California',
    taxYear: 2026,
    standardDeduction: by(5900, 11800, 11800),
    personalExemption: NONE,
    brackets: by(
      california([11456, 27157, 42861, 59498, 75197, 384109, 460927, 768213]),
      california([22912, 54314, 85722, 118996, 150394, 768218, 921854, 1536426]),
      california([22927, 54316, 70018, 86654, 102356, 522385, 626860, 1044771]),
    ),
    note: 'The head-of-household start of the 11.3% bracket is approximate.',
  },
  CO: {
    name: 'Colorado',
    taxYear: 2026,
    standardDeduction: FEDERAL_DEDUCTION,
    personalExemption: NONE,
    brackets: flat(0.044),
  },
  CT: {
    name: 'Connecticut',
    taxYear: 2026,
    standardDeduction: NONE,
    personalExemption: by(15000, 24000, 19000, 12000),
    brackets: by(
      bands(CT_RATES, [10000, 50000, 100000, 200000, 250000, 500000]),
      bands(CT_RATES, [20000, 100000, 200000, 400000, 500000, 1000000]),
      bands(CT_RATES, [16000, 80000, 160000, 320000, 400000, 800000]),
    ),
    personalExemptionPhaseOut: by(
      { start: 30000, rate: 1 },
      { start: 48000, rate: 1 },
      { start: 38000, rate: 1 },
      { start: 24000, rate: 1 },
    ),
    note: 'The low-rate add-back, benefit recapture and personal tax credits are not modelled.',
  },
  DE: {
    name: 'Delaware',
    taxYear: 2026,
    standardDeduction: by(3250, 6500),
    personalExemption: same(110),
    brackets: same(
      bands([0, 0.022, 0.039, 0.048, 0.052, 0.0555, 0.066], [2000, 5000, 10000, 20000, 25000, 60000]),
    ),
  },
  DC: {
    name: 'District of Columbia',
    taxYear: 2026,
    standardDeduction: by(15000, 30000, 22500),
    personalExemption: NONE,
    brackets: same(bands(DC_RATES, [10000, 40000, 60000, 250000, 500000, 1000000])),
  },
  FL: { name: 'Florida', ...NO_INCOME_TAX },
  GA: {
    name: 'Georgia',
    taxYear: 2026,
    standardDeduction: by(15000, 30000),
    personalExemption: NONE,
    brackets: flat(0.0499),
  },
  HI: {
    name: 'Hawaii',
    taxYear: 2026,
    standardDeduction: by(8000, 16000, 12000),
    personalExemption: by(1144, 2288),
    brackets: by(
      bands(HI_RATES, HI_STARTS),
      bands(HI_RATES, HI_STARTS.map((start) => start * 2)),
      bands(HI_RATES, HI_STARTS.map((start) => start * 1.5)),
    ),
    note: 'Head-of-household brackets are assumed to be 1.5 times the single brackets.',
  },
  ID: {
    name: 'Idaho',
    taxYear: 2026,
    standardDeduction: FEDERAL_DEDUCTION,
    personalExemption: NONE,
    brackets: by(
      bands([0, 0.053], [4811]),
      bands([0, 0.053], [9622]),
      bands([0, 0.053], [9622]),
    ),
  },
  IL: {
    name: 'Illinois',
    taxYear: 2026,
    standardDeduction: NONE,
    personalExemption: by(2925, 5850),
    brackets: flat(0.0495),
  },
  IN: {
    name: 'Indiana',
    taxYear: 2026,
    standardDeduction: NONE,
    personalExemption: by(1000, 2000),
    brackets: flat(0.0295),
  },
  IA: {
    name: 'Iowa',
    taxYear: 2026,
    standardDeduction: FEDERAL_DEDUCTION,
    personalExemption: NONE,
    brackets: flat(0.038),
  },
  KS: {
    name: 'Kansas',
    taxYear: 2026,
    standardDeduction: by(3605, 8240, 6180, 4120),
    personalExemption: by(9160, 18320),
    brackets: by(
      bands([0.052, 0.0558], [23000]),
      bands([0.052, 0.0558], [46000]),
    ),
  },
  KY: {
    name: 'Kentucky',
    taxYear: 2026,
    standardDeduction: same(3360),
    personalExemption: NONE,
    brackets: flat(0.035),
  },
  LA: {
    name: 'Louisiana',
    taxYear: 2026,
    standardDeduction: by(12875, 25750, 25750),
    personalExemption: NONE,
    brackets: flat(0.03),
  },
  ME: {
    name: 'Maine',
    taxYear: 2026,
    standardDeduction: by(15300, 30600, 22950),
    personalExemption: by(5300, 10600),
    brackets: by(
      bands(ME_RATES, [27400, 64850, 1000000]),
      bands(ME_RATES, [54850, 129750, 1500000]),
      bands(ME_RATES, [41100, 97300, 1500000]),
      bands(ME_RATES, [27400, 64850, 750000]),
    ),
  },
  MD: {
    name: 'Maryland',
    taxYear: 2026,
    standardDeduction: by(3350, 6700, 6700),
    personalExemption: by(3200, 6400),
    brackets: by(
      bands(MD_RATES, [1000, 2000, 3000, 100000, 125000, 150000, 250000, 500000, 1000000]),
      bands(MD_RATES, [1000, 2000, 3000, 150000, 175000, 225000, 300000, 600000, 1200000]),
      bands(MD_RATES, [1000, 2000, 3000, 150000, 175000, 225000, 300000, 600000, 1200000]),
    ),
  },
  MA: {
    name: 'Massachusetts',
    taxYear: 2026,
    standardDeduction: NONE,
    personalExemption: by(4400, 8800, 6800),
    brackets: same(bands([0.05, 0.09], [1107750])),
  },
  MI: {
    name: 'Michigan',
    taxYear: 2026,
    standardDeduction: NONE,
    personalExemption: by(5900, 11800),
    brackets: flat(0.0425),
  },
  MN: {
    name: 'Minnesota',
    taxYear: 2026,
    standardDeduction: by(15300, 30600, 23000),
    personalExemption: NONE,
    brackets: by(
      bands(MN_RATES, [33310, 109430, 203150]),
      bands(MN_RATES, [48700, 193480, 337930]),
      bands(MN_RATES, [41010, 164800, 270060]),
      bands(MN_RATES, [24350, 96740, 168965]),
    ),
  },
  MS: {
    name: 'Mississippi',
    taxYear: 2026,
    standardDeduction: by(2300, 4600, 3400),
    personalExemption: by(6000, 12000, 8000),
    brackets: same(bands([0, 0.04], [10000])),
  },
  MO: {
    name: 'Missouri',
    taxYear: 2026,
    standardDeduction: FEDERAL_DEDUCTION,
    personalExemption: NONE,
    brackets: same(
      bands(
        [0, 0.02, 0.025, 0.03, 0.035, 0.04, 0.045, 0.047],
        [1348, 2696, 4044, 5392, 6740, 8088, 9436],
      ),
    ),
    note: 'Joint filers are taxed as if one spouse earned all the income.',
  },
  MT: {
    name: 'Montana',
    taxYear: 2026,
    standardDeduction: FEDERAL_DEDUCTION,
    personalExemption: NONE,
    brackets: by(
      bands([0.047, 0.0565], [47500]),
      bands([0.047, 0.0565], [95000]),
      bands([0.047, 0.0565], [71250]),
    ),
  },
  NE: {
    name: 'Nebraska',
    taxYear: 2026,
    standardDeduction: by(8850, 17700, 12950),
    personalExemption: NONE,
    brackets: by(
      bands(NE_RATES, [4130, 24760]),
      bands(NE_RATES, [8250, 49530]),
      bands(NE_RATES, [7700, 39620]),
    ),
  },
  NV: { name: 'Nevada', ...NO_INCOME_TAX },
  NH: { name: 'New Hampshire', ...NO_INCOME_TAX },
  NJ: {
    name: 'New Jersey',
    taxYear: 2026,
    standardDeduction: NONE,
    personalExemption: by(1000, 2000),
    brackets: by(
      bands(
        [0.014, 0.0175, 0.035, 0.05525, 0.0637, 0.0897, 0.1075],
        [20000, 35000, 40000, 75000, 500000, 1000000],
      ),
      bands(NJ_JOINT_RATES, [20000, 50000, 70000, 80000, 150000, 500000, 1000000]),
      bands(NJ_JOINT_RATES, [20000, 50000, 70000, 80000, 150000, 500000, 1000000]),
    ),
  },
  NM: {
    name: 'New Mexico',
    taxYear: 2026,
    standardDeduction: FEDERAL_DEDUCTION,
    personalExemption: NONE,
    brackets: by(
      bands(NM_RATES, [5500, 16500, 33500, 66500, 210000]),
      bands(NM_RATES, [8000, 25000, 50000, 100000, 315000]),
      bands(NM_RATES, [8000, 25000, 50000, 100000, 315000]),
      bands(NM_RATES, [4000, 12500, 25000, 50000, 157500]),
    ),
  },
  NY: {
    name: 'New York',
    taxYear: 2026,
    standardDeduction: by(8000, 16050, 11200),
    personalExemption: NONE,
    brackets: by(
      bands(NY_RATES, [8500, 11700, 13900, 80650, 215400, 1077550, 5000000, 25000000]),
      bands(NY_RATES, [17150, 23600, 27900, 161550, 323200, 2155350, 5000000, 25000000]),
      bands(NY_RATES, [12800, 17650, 20900, 107650, 269300, 1616450, 5000000, 25000000]),
    ),
    note: 'The benefit recapture above $107,650 of income is not modelled, so tax is understated there.',
  },
  NC: {
    name: 'North Carolina',
    taxYear: 2026,
    standardDeduction: by(12750, 25500, 19125),
    personalExemption: NONE,
    brackets: flat(0.0399),
  },
  ND: {
    name: 'North Dakota',
    taxYear: 2026,
    standardDeduction: FEDERAL_DEDUCTION,
    personalExemption: NONE,
    brackets: by(
      bands(ND_RATES, [49575, 250400]),
      bands(ND_RATES, [82800, 304850]),
      bands(ND_RATES, [66400, 277600]),
      bands(ND_RATES, [41400, 152425]),
    ),
  },
  OH: {
    name: 'Ohio',
    taxYear: 2026,
    standardDeduction: NONE,
    personalExemption: by(2650, 5300),
    brackets: same(bands([0, 0.0275], [26050])),
    note: 'Uses an earlier year\'s personal exemption because the 2026 amount was not found.',
  },
  OK: {
    name: 'Oklahoma',
    taxYear: 2026,
    standardDeduction: by(6350, 12700, 9350),
    personalExemption: by(1000, 2000),
    brackets: by(
      bands(OK_RATES, [3750, 4900, 7200]),
      bands(OK_RATES, [7500, 9800, 14400]),
      bands(OK_RATES, [7500, 9800, 14400]),
    ),
  },
  OR: {
    name: 'Oregon',
    taxYear: 2026,
    standardDeduction: by(2910, 5820, 4685),
    personalExemption: NONE,
    brackets: by(
      bands(OR_RATES, [4550, 11400, 125000]),
      bands(OR_RATES, [9100, 22800, 250000]),
      bands(OR_RATES, [9100, 22800, 250000]),
    ),
  },
  PA: {
    name: 'Pennsylvania',
    taxYear: 2026,
    standardDeduction: NONE,
    personalExemption: NONE,
    brackets: flat(0.0307),
  },
  RI: {
    name: 'Rhode Island',
    taxYear: 2026,
    standardDeduction: by(11200, 22400, 16800),
    personalExemption: by(5250, 10500),
    brackets: same(bands([0.0375, 0.0475, 0.0599], [82050, 186450])),
  },
  SC: {
    name: 'South Carolina',
    taxYear: 2026,
    standardDeduction: by(15000, 30000, 22500),
    personalExemption: NONE,
    brackets: same(bands([0.0199, 0.0521], [30000])),
    standardDeductionPhaseOut: by(
      { start: 40000, rate: 15000 / 55000 },
      { start: 80000, rate: 30000 / 110000 },
      { start: 60000, rate: 22500 / 82500 },
    ),
  },
  SD: { name: 'South Dakota', ...NO_INCOME_TAX },
  TN: { name: 'Tennessee', ...NO_INCOME_TAX },
  TX: { name: 'Texas', ...NO_INCOME_TAX },
  UT: {
    name: 'Utah',
    taxYear: 2026,
    standardDeduction: NONE,
    personalExemption: NONE,
    brackets: flat(0.0445),
    taxpayerCredit: by(
      { amount: 966, start: 18696, rate: 0.013 },
      { amount: 1932, start: 37392, rate: 0.013 },
      { amount: 1449, start: 28045, rate: 0.013 },
    ),
    note: 'Dependent exemptions are not included in the taxpayer credit.',
  },
  VT: {
    name: 'Vermont',
    taxYear: 2026,
    standardDeduction: by(7650, 15300),
    personalExemption: by(5300, 10600),
    brackets: by(
      bands(VT_RATES, [50750, 122850, 256300]),
      bands(VT_RATES, [84700, 204750, 312050]),
    ),
    note: 'Uses preliminary 2026 brackets and 2025 deductions; head of household uses the single brackets.',
  },
  VA: {
    name: 'Virginia',
    taxYear: 2026,
    standardDeduction: by(8750, 17500),
    personalExemption: by(930, 1860),
    brackets: same(bands([0.02, 0.03, 0.05, 0.0575], [3000, 5000, 17000])),
  },
  WA: { name: 'Washington', ...NO_INCOME_TAX },
  WV: {
    name: 'West Virginia',
    taxYear: 2026,
    standardDeduction: NONE,
    personalExemption: by(2000, 4000),
    brackets: by(
      bands(WV_RATES, [10000, 25000, 40000, 60000]),
      bands(WV_RATES, [10000, 25000, 40000, 60000]),
      bands(WV_RATES, [10000, 25000, 40000, 60000]),
      bands(WV_RATES, [5000, 12500, 20000, 30000]),
    ),
  },
  WI: {
    name: 'Wisconsin',
    taxYear: 2026,
    standardDeduction: by(13960, 25840, 18030, 12280),
    personalExemption: by(700, 1400),
    brackets: by(
      bands(WI_RATES, [15110, 51950, 332720]),
      bands(WI_RATES, [20150, 69260, 443630]),
      bands(WI_RATES, [15110, 51950, 332720]),
      bands(WI_RATES, [10080, 34630, 221815]),
    ),
    standardDeductionPhaseOut: by(
      { start: 20120, rate: 0.12 },
      { start: 29040, rate: 0.19778 },
      { start: 20120, rate: 0.22515 },
      { start: 13800, rate: 0.19778 },
    ),
    note: 'Married-separate upper brackets are half the joint ones; its deduction phase-out is approximate.',
  },
  WY: { name: 'Wyoming', ...NO_INCOME_TAX },
};

/** Lists the supported US states (plus DC), sorted by name, for UI selection. */
export function listUsStates(): { code: UsState; name: string }[] {
  return (Object.keys(US_STATE_TAX_CONFIGS) as UsState[])
    .map((code) => ({ code, name: US_STATE_TAX_CONFIGS[code].name }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Remaining amount after an income-based phase-out. */
function afterPhaseOut(amount: number, income: number, phaseOut?: PhaseOut): number {
  if (!phaseOut) return amount;
  return Math.max(0, amount - Math.max(0, income - phaseOut.start) * phaseOut.rate);
}

/**
 * Estimates the 2026 state income tax for a resident of the given state. The state deduction is
 * applied to federal gross income; state-specific add-backs and subtractions are not modelled.
 */
export function calculateUsStateTax(
  grossIncome: number,
  state: UsState,
  filingStatus: UsFilingStatus = 'single',
): UsStateTaxResult {
  const config = US_STATE_TAX_CONFIGS[state];
  const income = Math.max(0, grossIncome);

  let standardDeduction = afterPhaseOut(
    config.standardDeduction[filingStatus],
    income,
    config.standardDeductionPhaseOut?.[filingStatus],
  );
  // Wisconsin heads of household never get less than the single filer's sliding deduction.
  if (state === 'WI' && filingStatus === 'headOfHousehold') {
    standardDeduction = Math.max(
      standardDeduction,
      afterPhaseOut(
        config.standardDeduction.single,
        income,
        config.standardDeductionPhaseOut?.single,
      ),
    );
  }
  const personalExemption = afterPhaseOut(
    config.personalExemption[filingStatus],
    income,
    config.personalExemptionPhaseOut?.[filingStatus],
  );

  const stateDeduction = Math.min(income, round2(standardDeduction + personalExemption));
  const stateTaxableIncome = round2(income - stateDeduction);
  const credit = config.taxpayerCredit?.[filingStatus];
  const stateTax = round2(
    Math.max(
      0,
      calculateSlabTax(stateTaxableIncome, config.brackets[filingStatus]) -
        (credit ? afterPhaseOut(credit.amount, income, credit) : 0),
    ),
  );

  return { state, stateDeduction, stateTaxableIncome, stateTax };
}
