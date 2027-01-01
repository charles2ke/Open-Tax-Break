import { getConfig } from '../config';
import {
  AssessmentYearConfig,
  DeductionsBreakdown,
  ForeignIncomeEntry,
  Regime,
  TaxBreakdown,
  TaxCalculationInput,
} from '../types';
import { calculateBusinessIncome } from './business';
import { calculateCapitalGains } from './capitalGains';
import { calculateDeductions } from './deductions';
import { calculateHouseProperty } from './houseProperty';
import { calculateHraExemption } from './hra';
import { applyLossSetOff } from './lossSetOff';
import { calculateRebate87A } from './rebate';
import { calculateSlabTax } from './slabTax';
import { calculateSurcharge } from './surcharge';
import { calculateVda, vdaRegimeApplies } from './vda';

/** Maximum house property loss that can be set off against other heads (Section 71(3A)). */
const HOUSE_PROPERTY_LOSS_SET_OFF_CAP = 200000;

function calculateIncomeHeads(
  input: TaxCalculationInput,
  homeLoanInterestCap: number,
  regime: Regime,
): {
  salaryIncome: number;
  hraExemption: number;
  housePropertyIncome: number;
  excessHousePropertyLoss: number;
  otherIncomeTotal: number;
} {
  let salaryIncome = 0;
  let hraExemption = 0;
  if (input.salary) {
    const {
      basic,
      hraReceived,
      rentPaid,
      cityType,
      lta,
      specialAllowance,
      otherTaxableAllowances,
      perquisites,
      profitsInLieu,
    } = input.salary;
    // HRA exemption under Section 10(13A) is only available under the Old Regime; the entire
    // HRA received is taxable under the New Regime.
    const hraCalc = calculateHraExemption(basic, hraReceived, rentPaid, cityType);
    hraExemption = regime === 'old' ? hraCalc.exemptAmount : 0;
    const taxableHra = regime === 'old' ? hraCalc.taxableHra : Math.max(0, hraReceived);
    salaryIncome =
      Math.max(0, basic) +
      taxableHra +
      Math.max(0, lta) +
      Math.max(0, specialAllowance) +
      Math.max(0, otherTaxableAllowances ?? 0) +
      Math.max(0, perquisites ?? 0) +
      Math.max(0, profitsInLieu ?? 0);
  }

  // Interest deduction on a self-occupied house property (Section 24(b)) is disallowed under
  // the New Regime; a let-out property's interest deduction remains available under both regimes.
  const houseProperty = calculateHouseProperty(
    regime === 'new' && input.houseProperty?.type === 'self-occupied'
      ? undefined
      : input.houseProperty,
    homeLoanInterestCap,
  );

  // A loss from house property can only be set off against other heads of income up to
  // Rs 2,00,000 a year (Section 71(3A)); the balance is carried forward. Under the New Regime no
  // such set-off is allowed at all (Section 115BAC).
  const housePropertyIncome =
    houseProperty.incomeFromHouseProperty < 0
      ? regime === 'new'
        ? 0
        : Math.max(houseProperty.incomeFromHouseProperty, -HOUSE_PROPERTY_LOSS_SET_OFF_CAP)
      : houseProperty.incomeFromHouseProperty;

  const excessHousePropertyLoss =
    regime === 'old' ? Math.max(0, housePropertyIncome - houseProperty.incomeFromHouseProperty) : 0;

  const otherIncome = input.otherIncome;
  const otherIncomeTotal =
    Math.max(0, otherIncome?.savingsInterest ?? 0) +
    Math.max(0, otherIncome?.otherInterest ?? 0) +
    Math.max(0, otherIncome?.dividendIncome ?? 0) +
    Math.max(0, otherIncome?.otherIncome ?? 0);

  return {
    salaryIncome,
    hraExemption,
    housePropertyIncome,
    excessHousePropertyLoss,
    otherIncomeTotal,
  };
}

/** Foreign tax credit (Section 90/91): the lower of the foreign tax and the Indian tax on it. */
function calculateForeignTaxCredit(
  entries: ForeignIncomeEntry[],
  indianTax: number,
  taxableIncome: number,
  salaryFraction: number,
  otherFraction: number,
  deductionFraction: number,
): number {
  if (taxableIncome <= 0) return 0;
  const averageRate = indianTax / taxableIncome;
  const credit = entries.reduce(
    (total, entry) => {
      const fraction =
        (entry.head === 'salary' ? salaryFraction : otherFraction) * deductionFraction;
      return (
        total +
        Math.min(
          Math.max(0, entry.taxPaid ?? 0),
          Math.max(0, entry.amount) * fraction * averageRate,
        )
      );
    },
    0,
  );
  return Math.min(credit, indianTax);
}

/**
 * Computes a full tax breakdown for a single regime. An explicit `configOverride` can be
 * supplied (e.g. by an admin-configured slab/deduction override) instead of the built-in
 * versioned config for the assessment year.
 */
export function calculateTaxForRegime(
  input: TaxCalculationInput,
  regime: Regime,
  configOverride?: AssessmentYearConfig,
): TaxBreakdown {
  const config = configOverride ?? getConfig(input.assessmentYear);
  const regimeConfig = config[regime];

  const residency = input.residency ?? 'resident';
  const isHuf = input.taxpayerType === 'huf';
  // The higher exemption limits and Section 80TTB are for resident senior individuals only.
  const ageCategory = residency === 'nonResident' || isHuf ? 'below60' : input.ageCategory;
  // Foreign income is outside the Indian net for non-residents and RNOR (unless it comes from a
  // business controlled from India, which is not modelled).
  const foreignIncome = residency === 'resident' ? (input.foreignIncome ?? []) : [];
  const foreignTotal = (matches: (entry: ForeignIncomeEntry) => boolean) =>
    foreignIncome.filter(matches).reduce((sum, entry) => sum + Math.max(0, entry.amount), 0);
  const foreignSalary = foreignTotal((entry) => entry.head === 'salary');
  const foreignOther = foreignTotal((entry) => entry.head !== 'salary');
  // Indian listed and unlisted shares remain within India's tax net regardless of residency.
  // Foreign gains are included only for residents; an omitted source is conservatively treated
  // as Indian.
  const esopGainIsTaxable =
    input.esopRsu?.gainSource !== 'foreign' || residency === 'resident';
  const esopGainsAreListed = input.esopRsu?.gainSource === 'indianListed';
  const esopShortTermGain = esopGainIsTaxable
    ? Math.max(0, input.esopRsu?.shortTermGain ?? 0)
    : 0;
  const esopLongTermGain = esopGainIsTaxable
    ? Math.max(0, input.esopRsu?.longTermGain ?? 0)
    : 0;

  const incomeHeads = calculateIncomeHeads(input, config.homeLoanInterestCap.selfOccupied, regime);
  const { hraExemption } = incomeHeads;
  const salaryIncome =
    incomeHeads.salaryIncome + Math.max(0, input.esopRsu?.perquisiteValue ?? 0) + foreignSalary;
  const standardDeduction = Math.min(regimeConfig.standardDeduction, salaryIncome);

  const business = calculateBusinessIncome(input.businessIncome);
  const vda = calculateVda(input.vda);
  const vdaIsSpecial = vdaRegimeApplies(input.assessmentYear);

  const {
    heads,
    salaryAfterSetOff,
    ordinaryVdaAfterSetOff,
    breakdown: losses,
  } = applyLossSetOff({
    heads: {
      houseProperty: incomeHeads.housePropertyIncome,
      otherSources: incomeHeads.otherIncomeTotal + foreignOther,
      business: business.nonSpeculativeTotal,
      speculative: business.speculativeTotal,
      equitySTCG:
        Math.max(0, input.capitalGains?.equitySTCG ?? 0) +
        (esopGainsAreListed ? esopShortTermGain : 0),
      otherSTCG:
        Math.max(0, input.capitalGains?.otherSTCG ?? 0) +
        (esopGainsAreListed ? 0 : esopShortTermGain),
      equityLTCG:
        Math.max(0, input.capitalGains?.equityLTCG ?? 0) +
        (esopGainsAreListed ? esopLongTermGain : 0),
      otherLTCG:
        Math.max(0, input.capitalGains?.otherLTCG ?? 0) +
        (esopGainsAreListed ? 0 : esopLongTermGain),
    },
    shortTermLoss: input.capitalGains?.shortTermLoss ?? 0,
    longTermLoss: input.capitalGains?.longTermLoss ?? 0,
    excessHousePropertyLoss: incomeHeads.excessHousePropertyLoss,
    salaryAfterStandardDeduction: salaryIncome - standardDeduction,
    ordinaryVda: vdaIsSpecial ? 0 : vda.taxableGains,
    broughtForward: input.broughtForwardLosses ?? [],
    assessmentYear: input.assessmentYear,
  });

  let capitalGains = calculateCapitalGains(heads, config.capitalGains);
  const businessIncomeAfterSetOff = heads.business + heads.speculative;
  const grossTotalIncome =
    salaryAfterSetOff +
    standardDeduction +
    heads.houseProperty +
    heads.otherSources +
    businessIncomeAfterSetOff +
    capitalGains.otherSTCGAddedToIncome +
    // Before Section 115BBH, crypto gains are treated as ordinary income.
    ordinaryVdaAfterSetOff;

  // Losses against a head are apportioned across its domestic and foreign components because
  // the input does not specify their allocation.
  const otherSourcesBeforeSetOff = incomeHeads.otherIncomeTotal + foreignOther;
  const otherFraction =
    otherSourcesBeforeSetOff > 0 ? heads.otherSources / otherSourcesBeforeSetOff : 0;
  const salaryFraction = salaryIncome > 0 ? salaryAfterSetOff / salaryIncome : 0;

  const deductionsBreakdown: DeductionsBreakdown = calculateDeductions(
    regime,
    ageCategory,
    config,
    // Sections 80CCD(1B) and 80E are for individuals only.
    isHuf ? { ...input.deductions, section80CCD1B: 0, section80E: 0 } : input.deductions,
    {
      savingsInterest: Math.max(0, input.otherIncome?.savingsInterest ?? 0) * otherFraction,
      otherInterest: Math.max(0, input.otherIncome?.otherInterest ?? 0) * otherFraction,
    },
    standardDeduction,
    input.taxpayerType,
  );

  const taxableIncome = Math.max(0, grossTotalIncome - deductionsBreakdown.total);

  const slabs = regimeConfig.slabs[ageCategory];
  if (residency !== 'nonResident') {
    const basicExemption = slabs.find((bracket) => bracket.rate > 0)?.from ?? Infinity;
    let remainingExemption = Math.max(
      0,
      basicExemption - taxableIncome - (vdaIsSpecial ? vda.taxableGains : 0),
    );
    // Apply the shortfall once, starting with the highest-rate eligible gains.
    const components = [
      {
        key: 'equitySTCGTax',
        income: capitalGains.equitySTCG,
        rate: config.capitalGains.equitySTCGRate,
      },
      {
        key: 'equityLTCGTax',
        income: capitalGains.equityLTCG - capitalGains.equityLTCGExemptionUsed,
        rate: config.capitalGains.equityLTCGRate,
      },
      {
        key: 'otherLTCGTax',
        income: capitalGains.otherLTCG,
        rate: config.capitalGains.otherLTCGRate,
      },
    ] as const;
    const taxes = { equitySTCGTax: 0, equityLTCGTax: 0, otherLTCGTax: 0 };
    for (const component of [...components].sort((a, b) => b.rate - a.rate)) {
      const adjustment = Math.min(component.income, remainingExemption);
      remainingExemption -= adjustment;
      taxes[component.key] = (component.income - adjustment) * component.rate;
    }
    capitalGains = {
      ...capitalGains,
      ...taxes,
      totalCapitalGainsTax: taxes.equitySTCGTax + taxes.equityLTCGTax + taxes.otherLTCGTax,
    };
  }
  const taxBeforeRebate = calculateSlabTax(taxableIncome, slabs);
  const capitalGainsTax = capitalGains.totalCapitalGainsTax;
  const vdaTax = vdaIsSpecial ? vda.tax : 0;

  // Section 87A eligibility includes special-rate income even though the slab tax itself is
  // calculated only on ordinary/slab-rate income. The rebate remains capped by taxBeforeRebate.
  const outsideSlabCapitalGains =
    capitalGains.equitySTCG +
    capitalGains.equityLTCG +
    capitalGains.otherLTCG;
  const rebateEligibilityIncome =
    taxableIncome +
    outsideSlabCapitalGains +
    (vdaIsSpecial ? vda.taxableGains : 0);
  const rebate =
    residency === 'nonResident' || isHuf
      ? 0
      : calculateRebate87A(
          rebateEligibilityIncome,
          taxBeforeRebate,
          regimeConfig.rebate87A,
          capitalGainsTax + vdaTax,
        );
  const taxAfterRebate = Math.max(0, taxBeforeRebate - rebate);

  const { surcharge, marginalRelief } = calculateSurcharge(
    taxableIncome,
    taxAfterRebate,
    regimeConfig.surchargeSlabs,
    slabs,
  );

  const taxPlusSurcharge = taxAfterRebate + surcharge;
  const slabCess = taxPlusSurcharge * regimeConfig.cessRate;

  // Capital gains taxed under Sections 111A/112/112A are taxed at flat/special rates outside
  // the slab computation above; they are still subject to health & education cess.
  // Section 115BBH tax sits outside the slabs too: no deduction, rebate or set-off reduces it.
  const cess = slabCess + (capitalGainsTax + vdaTax) * regimeConfig.cessRate;
  // Allocate non-interest Chapter VI-A deductions proportionally across remaining ordinary
  // income; the interest deduction is attributable to domestic interest instead.
  const incomeAfterInterestDeduction = Math.max(
    0,
    grossTotalIncome - standardDeduction - deductionsBreakdown.section80TTA_TTB,
  );
  const deductionFraction =
    incomeAfterInterestDeduction > 0
      ? Math.min(1, taxableIncome / incomeAfterInterestDeduction)
      : 0;
  const foreignTaxCredit = calculateForeignTaxCredit(
    foreignIncome,
    taxPlusSurcharge + slabCess,
    taxableIncome,
    salaryFraction,
    otherFraction,
    deductionFraction,
  );

  const totalTaxLiability = Math.round(
    taxPlusSurcharge + capitalGainsTax + vdaTax + cess - foreignTaxCredit,
  );

  const effectiveRateIncome =
    grossTotalIncome + outsideSlabCapitalGains + (vdaIsSpecial ? vda.taxableGains : 0);
  const effectiveTaxRate =
    effectiveRateIncome > 0 ? (totalTaxLiability / effectiveRateIncome) * 100 : 0;

  return {
    regime,
    grossTotalIncome,
    totalDeductions: deductionsBreakdown.total,
    deductionsBreakdown,
    taxableIncome,
    taxBeforeRebate,
    rebate,
    taxAfterRebate,
    surcharge,
    marginalRelief,
    cess,
    capitalGains,
    totalTaxLiability,
    effectiveTaxRate,
    taxableSalaryIncome: salaryIncome,
    hraExemption,
    // The New Regime has no inter-head set-off, so an excluded loss is not part of any head.
    housePropertyIncomeBeforeSetOff:
      regime === 'new'
        ? incomeHeads.housePropertyIncome
        : calculateHouseProperty(
            input.houseProperty,
            config.homeLoanInterestCap.selfOccupied,
          ).incomeFromHouseProperty,
    businessIncomeAfterSetOff,
    business,
    vda: { ...vda, tax: vdaTax },
    losses,
    foreign: { taxableForeignIncome: foreignSalary + foreignOther, foreignTaxCredit },
  };
}
