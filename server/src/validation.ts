import {
  AgeCategory,
  ItrTaxpayerDetails,
  AssessmentYear,
  COMPARISON_CURRENCIES,
  ComparisonCurrency,
  COUNTRY_CURRENCIES,
  CountryTaxComparisonInput,
  InternationalTaxCalculationInput,
  ItrRecommenderInput,
  listAssessmentYears,
  listUsLocalities,
  listUsStates,
  TaxCalculationInput,
  TaxCountry,
  TaxesPaidBreakdown,
  UsLocalTaxBaseKind,
  UsState,
} from '@tax-break/tax-engine';

const VALID_AGE_CATEGORIES: AgeCategory[] = ['below60', '60to80', 'above80'];
const VALID_CITY_TYPES = ['metro', 'non-metro'];
const VALID_HOUSE_PROPERTY_TYPES = ['self-occupied', 'let-out'];
const VALID_INTERNATIONAL_COUNTRIES = ['ireland', 'netherlands', 'uk', 'us', 'singapore'];
const VALID_IRELAND_FILING_STATUSES = [
  'single',
  'singleParent',
  'marriedOneIncome',
  'marriedTwoIncomes',
];
const VALID_IRELAND_PENSION_AGE_BANDS = [
  'under30',
  '30to39',
  '40to49',
  '50to54',
  '55to59',
  '60plus',
];
const VALID_TAXPAYER_TYPES = ['individual', 'huf'];
const VALID_RESIDENCIES = ['resident', 'rnor', 'nonResident'];
const VALID_PRESUMPTIVE_SCHEMES = ['44AD', '44ADA'];
const VALID_LOSS_KINDS = [
  'business',
  'speculative',
  'shortTermCapital',
  'longTermCapital',
  'houseProperty',
];
const VALID_FOREIGN_INCOME_HEADS = ['salary', 'interest', 'dividend', 'other'];
const VALID_FOREIGN_ASSET_KINDS = ['bank', 'equity', 'esopRsu', 'property', 'other'];
const VALID_ESOP_GAIN_SOURCES = ['indianListed', 'indianUnlisted', 'foreign'];
const FINANCIAL_YEAR_PATTERN = /^FY\d{4}-\d{2}$/;
const MAX_TEXT_LENGTH = 200;
const MAX_LIST_ENTRIES = 100;
const VALID_STUDENT_LOAN_PLANS = ['none', 'plan1', 'plan2', 'plan4', 'plan5', 'postgraduate'];
const VALID_MARRIAGE_ALLOWANCES = ['none', 'transfer', 'receive'];
const UK_AMOUNT_FIELDS = [
  'bonus',
  'taxableBenefits',
  'selfEmploymentIncome',
  'rentalIncome',
  'savingsInterest',
  'dividendIncome',
  'pensionContributions',
  'giftAidDonations',
];
const VALID_US_FILING_STATUSES = ['single', 'marriedJoint', 'marriedSeparate', 'headOfHousehold'];
const VALID_US_LOCAL_TAX_BASES: UsLocalTaxBaseKind[] = [
  'stateTaxableIncome',
  'earnedIncome',
  'grossIncome',
  'stateTax',
];
const US_AMOUNT_FIELDS = [
  'bonus',
  'selfEmploymentIncome',
  'interestIncome',
  'ordinaryDividends',
  'qualifiedDividends',
  'shortTermCapitalGains',
  'longTermCapitalGains',
  'otherIncome',
  'retirementContributions',
  'hsaContributions',
  'studentLoanInterest',
  'itemizedDeductions',
];
const MAX_LOCAL_TAX_RATE = 20;

export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}

/**
 * Validates the optional snapshot metadata consumed by saved-return filing warnings.
 * The configuration is a full AssessmentYearConfig, not a partial client-side override.
 */
export function validateSavedReturnMetadata(
  assessmentYear: string,
  reconciliationIssues: unknown,
  effectiveConfig: unknown,
): void {
  if (reconciliationIssues != null) {
    if (!Array.isArray(reconciliationIssues)) {
      throw new ValidationError('reconciliationIssues must be a list');
    }
    reconciliationIssues.forEach((value, index) => {
      const path = `reconciliationIssues[${index}]`;
      const issue = assertObject(value, path);
      if (!issue) throw new ValidationError(`${path} must be an object`);
      if (typeof issue.id !== 'string') {
        throw new ValidationError(`${path}.id must be text`);
      }
      if (issue.severity !== 'warning' && issue.severity !== 'info') {
        throw new ValidationError(`${path}.severity must be warning or info`);
      }
      if (typeof issue.message !== 'string') {
        throw new ValidationError(`${path}.message must be text`);
      }
    });
  }

  if (effectiveConfig != null) {
    const config = assertObject(effectiveConfig, 'effectiveConfig');
    if (!config) throw new ValidationError('effectiveConfig must be an object');
    if (
      !listAssessmentYears().includes(config.assessmentYear as AssessmentYear)
    ) {
      throw new ValidationError(
        'effectiveConfig.assessmentYear must be a supported assessment year',
      );
    }
    if (config.assessmentYear !== assessmentYear) {
      throw new ValidationError('effectiveConfig.assessmentYear must match assessmentYear');
    }
    if (typeof config.label !== 'string') {
      throw new ValidationError('effectiveConfig.label must be text');
    }

    validateRegimeConfig(config.old, 'effectiveConfig.old');
    validateRegimeConfig(config.new, 'effectiveConfig.new');
    validateConfigCap(config.section80C, 'effectiveConfig.section80C');
    validateConfigCap(config.section80CCD1B, 'effectiveConfig.section80CCD1B');
    const section80D = assertObject(config.section80D, 'effectiveConfig.section80D');
    for (const field of [
      'selfAndFamilyCap',
      'selfAndFamilySeniorCap',
      'parentsCap',
      'parentsSeniorCap',
    ]) {
      validateConfigNumber(section80D?.[field], `effectiveConfig.section80D.${field}`);
    }
    validateConfigCap(config.section80TTA, 'effectiveConfig.section80TTA');
    validateConfigCap(config.section80TTB, 'effectiveConfig.section80TTB');
    const homeLoanInterestCap = assertObject(
      config.homeLoanInterestCap,
      'effectiveConfig.homeLoanInterestCap',
    );
    validateConfigNumber(
      homeLoanInterestCap?.selfOccupied,
      'effectiveConfig.homeLoanInterestCap.selfOccupied',
    );
    const capitalGains = assertObject(config.capitalGains, 'effectiveConfig.capitalGains');
    for (const field of [
      'equitySTCGRate',
      'equityLTCGRate',
      'equityLTCGExemption',
      'otherLTCGRate',
    ]) {
      validateConfigNumber(capitalGains?.[field], `effectiveConfig.capitalGains.${field}`);
    }
  }
}

function validateRegimeConfig(value: unknown, path: string): void {
  const regime = assertObject(value, path);
  if (!regime) throw new ValidationError(`${path} must be an object`);
  const slabs = assertObject(regime.slabs, `${path}.slabs`);
  if (!slabs) throw new ValidationError(`${path}.slabs must be an object`);
  for (const ageCategory of VALID_AGE_CATEGORIES) {
    const ageSlabs = slabs[ageCategory];
    if (!Array.isArray(ageSlabs) || ageSlabs.length === 0) {
      throw new ValidationError(`${path}.slabs.${ageCategory} must be a non-empty list`);
    }
    ageSlabs.forEach((value, index) => {
      const slabPath = `${path}.slabs.${ageCategory}[${index}]`;
      const slab = assertObject(value, slabPath);
      validateConfigNumber(slab?.from, `${slabPath}.from`);
      if (slab?.to !== null) validateConfigNumber(slab?.to, `${slabPath}.to`);
      validateConfigNumber(slab?.rate, `${slabPath}.rate`);
    });
  }

  validateConfigNumber(regime.standardDeduction, `${path}.standardDeduction`);
  const rebate = assertObject(regime.rebate87A, `${path}.rebate87A`);
  validateConfigNumber(rebate?.incomeLimit, `${path}.rebate87A.incomeLimit`);
  validateConfigNumber(rebate?.maxAmount, `${path}.rebate87A.maxAmount`);
  if (rebate?.marginalRelief !== undefined && typeof rebate.marginalRelief !== 'boolean') {
    throw new ValidationError(`${path}.rebate87A.marginalRelief must be a boolean`);
  }
  if (!Array.isArray(regime.surchargeSlabs)) {
    throw new ValidationError(`${path}.surchargeSlabs must be a list`);
  }
  regime.surchargeSlabs.forEach((value: unknown, index: number) => {
    const slabPath = `${path}.surchargeSlabs[${index}]`;
    const slab = assertObject(value, slabPath);
    validateConfigNumber(slab?.threshold, `${slabPath}.threshold`);
    validateConfigNumber(slab?.rate, `${slabPath}.rate`);
  });
  validateConfigNumber(regime.cessRate, `${path}.cessRate`);
}

function validateConfigCap(value: unknown, path: string): void {
  const config = assertObject(value, path);
  validateConfigNumber(config?.cap, `${path}.cap`);
}

function validateConfigNumber(value: unknown, path: string): void {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new ValidationError(`${path} must be a number`);
  }
}

function isNonNegativeNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function assertNonNegativeNumber(value: unknown, field: string): void {
  if (value === undefined) return;
  if (!isNonNegativeNumber(value)) {
    throw new ValidationError(`${field} must be a non-negative number`);
  }
}

/**
 * Validates and normalizes an incoming request body into a TaxCalculationInput.
 * Throws ValidationError with a descriptive message on invalid input.
 */
export function validateTaxCalculationInput(body: unknown): TaxCalculationInput {
  if (typeof body !== 'object' || body === null) {
    throw new ValidationError('Request body must be an object');
  }

  const input = body as Record<string, unknown>;

  const validAssessmentYears = listAssessmentYears();
  const assessmentYear = input.assessmentYear as AssessmentYear;
  if (!validAssessmentYears.includes(assessmentYear)) {
    throw new ValidationError(`assessmentYear must be one of: ${validAssessmentYears.join(', ')}`);
  }

  const ageCategory = input.ageCategory as AgeCategory;
  if (!VALID_AGE_CATEGORIES.includes(ageCategory)) {
    throw new ValidationError(`ageCategory must be one of: ${VALID_AGE_CATEGORIES.join(', ')}`);
  }

  const salary = input.salary as Record<string, unknown> | undefined;
  if (salary !== undefined) {
    if (typeof salary !== 'object' || salary === null) {
      throw new ValidationError('salary must be an object');
    }
    assertNonNegativeNumber(salary.basic, 'salary.basic');
    assertNonNegativeNumber(salary.hraReceived, 'salary.hraReceived');
    assertNonNegativeNumber(salary.rentPaid, 'salary.rentPaid');
    assertNonNegativeNumber(salary.lta, 'salary.lta');
    assertNonNegativeNumber(salary.specialAllowance, 'salary.specialAllowance');
    assertNonNegativeNumber(salary.otherTaxableAllowances, 'salary.otherTaxableAllowances');
    assertNonNegativeNumber(salary.perquisites, 'salary.perquisites');
    assertNonNegativeNumber(salary.profitsInLieu, 'salary.profitsInLieu');
    if (salary.cityType !== undefined && !VALID_CITY_TYPES.includes(salary.cityType as string)) {
      throw new ValidationError(`salary.cityType must be one of: ${VALID_CITY_TYPES.join(', ')}`);
    }
  }

  const houseProperty = input.houseProperty as Record<string, unknown> | undefined;
  if (houseProperty !== undefined) {
    if (typeof houseProperty !== 'object' || houseProperty === null) {
      throw new ValidationError('houseProperty must be an object');
    }
    if (!VALID_HOUSE_PROPERTY_TYPES.includes(houseProperty.type as string)) {
      throw new ValidationError(
        `houseProperty.type must be one of: ${VALID_HOUSE_PROPERTY_TYPES.join(', ')}`,
      );
    }
    assertNonNegativeNumber(houseProperty.homeLoanInterest, 'houseProperty.homeLoanInterest');
    assertNonNegativeNumber(houseProperty.annualRentReceived, 'houseProperty.annualRentReceived');
    assertNonNegativeNumber(houseProperty.municipalTaxesPaid, 'houseProperty.municipalTaxesPaid');
  }

  const otherIncome = input.otherIncome as Record<string, unknown> | undefined;
  if (otherIncome !== undefined) {
    if (typeof otherIncome !== 'object' || otherIncome === null) {
      throw new ValidationError('otherIncome must be an object');
    }
    assertNonNegativeNumber(otherIncome.savingsInterest, 'otherIncome.savingsInterest');
    assertNonNegativeNumber(otherIncome.otherInterest, 'otherIncome.otherInterest');
    assertNonNegativeNumber(otherIncome.dividendIncome, 'otherIncome.dividendIncome');
    assertNonNegativeNumber(otherIncome.otherIncome, 'otherIncome.otherIncome');
  }

  const deductions = input.deductions as Record<string, unknown> | undefined;
  if (deductions !== undefined) {
    if (typeof deductions !== 'object' || deductions === null) {
      throw new ValidationError('deductions must be an object');
    }
    assertNonNegativeNumber(deductions.section80C, 'deductions.section80C');
    assertNonNegativeNumber(deductions.section80CCD1B, 'deductions.section80CCD1B');
    assertNonNegativeNumber(deductions.section80E, 'deductions.section80E');
    assertNonNegativeNumber(deductions.section80G, 'deductions.section80G');

    const section80D = deductions.section80D as Record<string, unknown> | undefined;
    if (section80D !== undefined) {
      if (typeof section80D !== 'object' || section80D === null) {
        throw new ValidationError('deductions.section80D must be an object');
      }
      assertNonNegativeNumber(
        section80D.selfAndFamilyPremium,
        'deductions.section80D.selfAndFamilyPremium',
      );
      assertNonNegativeNumber(section80D.parentsPremium, 'deductions.section80D.parentsPremium');
    }
  }

  const capitalGains = input.capitalGains as Record<string, unknown> | undefined;
  if (capitalGains !== undefined) {
    if (typeof capitalGains !== 'object' || capitalGains === null) {
      throw new ValidationError('capitalGains must be an object');
    }
    assertNonNegativeNumber(capitalGains.equitySTCG, 'capitalGains.equitySTCG');
    assertNonNegativeNumber(capitalGains.equityLTCG, 'capitalGains.equityLTCG');
    assertNonNegativeNumber(capitalGains.otherSTCG, 'capitalGains.otherSTCG');
    assertNonNegativeNumber(capitalGains.otherLTCG, 'capitalGains.otherLTCG');
    assertNonNegativeNumber(capitalGains.shortTermLoss, 'capitalGains.shortTermLoss');
    assertNonNegativeNumber(capitalGains.longTermLoss, 'capitalGains.longTermLoss');
  }

  validateInvestorAndResidencyFields(input);
  assertNonNegativeNumber(input.taxAlreadyPaid, 'taxAlreadyPaid');

  return input as unknown as TaxCalculationInput;
}

function validateInvestorAndResidencyFields(input: Record<string, unknown>): void {
  assertOneOf(input.taxpayerType, VALID_TAXPAYER_TYPES, 'taxpayerType');
  assertOneOf(input.residency, VALID_RESIDENCIES, 'residency');

  const business = assertObject(input.businessIncome, 'businessIncome');
  if (business !== undefined) {
    assertBoolean(business.hasTradingActivity, 'businessIncome.hasTradingActivity');
    for (const field of ['regularProfitOrLoss', 'fnoProfitOrLoss', 'intradayProfitOrLoss']) {
      assertFiniteNumber(business[field], `businessIncome.${field}`);
    }
    const presumptive = assertObject(business.presumptive, 'businessIncome.presumptive');
    if (presumptive !== undefined) {
      if (!VALID_PRESUMPTIVE_SCHEMES.includes(presumptive.scheme as string)) {
        throw new ValidationError(
          `businessIncome.presumptive.scheme must be one of: ${VALID_PRESUMPTIVE_SCHEMES.join(', ')}`,
        );
      }
      assertNonNegativeFields(presumptive, 'businessIncome.presumptive', [
        'digitalReceipts',
        'cashReceipts',
      ]);
    }
  }

  assertNonNegativeFields(assertObject(input.vda, 'vda'), 'vda', [
    'gains',
    'losses',
    'saleConsideration',
    'tdsDeducted',
  ]);
  const esopRsu = assertObject(input.esopRsu, 'esopRsu');
  assertNonNegativeFields(esopRsu, 'esopRsu', [
    'perquisiteValue',
    'shortTermGain',
    'longTermGain',
  ]);
  if (esopRsu !== undefined) {
    assertOneOf(esopRsu.gainSource, VALID_ESOP_GAIN_SOURCES, 'esopRsu.gainSource');
  }

  forEachEntry(input.broughtForwardLosses, 'broughtForwardLosses', (entry, path) => {
    if (typeof entry.incurredIn !== 'string' || !FINANCIAL_YEAR_PATTERN.test(entry.incurredIn)) {
      throw new ValidationError(`${path}.incurredIn must look like FY2023-24`);
    }
    assertRequiredOneOf(entry.kind, VALID_LOSS_KINDS, `${path}.kind`);
    assertRequiredAmount(entry.amount, `${path}.amount`);
  });
  forEachEntry(input.foreignIncome, 'foreignIncome', (entry, path) => {
    assertText(entry.country, `${path}.country`);
    assertRequiredOneOf(entry.head, VALID_FOREIGN_INCOME_HEADS, `${path}.head`);
    assertRequiredAmount(entry.amount, `${path}.amount`);
    assertNonNegativeNumber(entry.taxPaid, `${path}.taxPaid`);
  });
  forEachEntry(input.foreignAssets, 'foreignAssets', (entry, path) => {
    assertText(entry.country, `${path}.country`);
    assertRequiredOneOf(entry.kind, VALID_FOREIGN_ASSET_KINDS, `${path}.kind`);
    assertText(entry.description, `${path}.description`);
    assertNonNegativeFields(entry, path, ['peakValue', 'closingValue']);
  });
}

function assertFiniteNumber(value: unknown, field: string): void {
  if (value !== undefined && (typeof value !== 'number' || !Number.isFinite(value))) {
    throw new ValidationError(`${field} must be a number`);
  }
}

function assertRequiredAmount(value: unknown, field: string): void {
  if (!isNonNegativeNumber(value)) {
    throw new ValidationError(`${field} must be a non-negative number`);
  }
}

function assertNonNegativeFields(
  value: Record<string, unknown> | undefined,
  path: string,
  fields: string[],
): void {
  if (value === undefined) return;
  for (const field of fields) {
    assertNonNegativeNumber(value[field], path ? `${path}.${field}` : field);
  }
}

function assertRequiredOneOf(value: unknown, allowed: string[], field: string): void {
  if (!allowed.includes(value as string)) {
    throw new ValidationError(`${field} must be one of: ${allowed.join(', ')}`);
  }
}

function assertOneOf(value: unknown, allowed: string[], field: string): void {
  if (value !== undefined) assertRequiredOneOf(value, allowed, field);
}

function assertText(value: unknown, field: string): void {
  if (typeof value !== 'string' || value.length > MAX_TEXT_LENGTH) {
    throw new ValidationError(`${field} must be text of at most ${MAX_TEXT_LENGTH} characters`);
  }
}

function forEachEntry(
  value: unknown,
  field: string,
  validate: (entry: Record<string, unknown>, path: string) => void,
): void {
  if (value === undefined) return;
  if (!Array.isArray(value) || value.length > MAX_LIST_ENTRIES) {
    throw new ValidationError(`${field} must be a list of at most ${MAX_LIST_ENTRIES} entries`);
  }
  value.forEach((item, index) => {
    const path = `${field}[${index}]`;
    const entry = assertObject(item, path);
    if (entry === undefined) throw new ValidationError(`${path} must be an object`);
    validate(entry, path);
  });
}

export function validateInternationalTaxCalculationInput(
  body: unknown,
): InternationalTaxCalculationInput {
  if (typeof body !== 'object' || body === null) {
    throw new ValidationError('Request body must be an object');
  }

  const input = body as Record<string, unknown>;
  if (!VALID_INTERNATIONAL_COUNTRIES.includes(input.country as string)) {
    throw new ValidationError(
      `country must be one of: ${VALID_INTERNATIONAL_COUNTRIES.join(', ')}`,
    );
  }
  if (!isNonNegativeNumber(input.annualIncome)) {
    throw new ValidationError('annualIncome must be a non-negative number');
  }
  if (input.state !== undefined) {
    const validStates = listUsStates().map((state) => state.code);
    if (typeof input.state !== 'string' || !validStates.includes(input.state as never)) {
      throw new ValidationError(`state must be one of: ${validStates.join(', ')}`);
    }
    if (input.country !== 'us') {
      throw new ValidationError('state is only supported when country is "us"');
    }
  }

  if (input.country === 'ireland') {
    validateIrelandFields(input);
  }
  if (input.country === 'netherlands') {
    validateNetherlandsFields(input);
  }
  if (input.country === 'uk') {
    assertNonNegativeFields(input, '', UK_AMOUNT_FIELDS);
    assertOneOf(input.studentLoanPlan, VALID_STUDENT_LOAN_PLANS, 'studentLoanPlan');
    assertOneOf(input.marriageAllowance, VALID_MARRIAGE_ALLOWANCES, 'marriageAllowance');
    assertBoolean(input.scottishTaxpayer, 'scottishTaxpayer');
    assertBoolean(input.voluntaryClass2, 'voluntaryClass2');
  }
  if (input.country === 'us') {
    validateUsFields(input);
  }

  return input as unknown as InternationalTaxCalculationInput;
}

const VALID_COMPARISON_COUNTRIES = Object.keys(COUNTRY_CURRENCIES) as TaxCountry[];

/**
 * Validates a cross-country comparison request. Only the known fields are copied, so a client
 * cannot supply its own exchange rates.
 */
export function validateCountryTaxComparisonInput(body: unknown): CountryTaxComparisonInput {
  if (typeof body !== 'object' || body === null) {
    throw new ValidationError('Request body must be an object');
  }
  const input = body as Record<string, unknown>;

  if (!isNonNegativeNumber(input.annualIncome)) {
    throw new ValidationError('annualIncome must be a non-negative number');
  }
  if (!COMPARISON_CURRENCIES.includes(input.currency as ComparisonCurrency)) {
    throw new ValidationError(`currency must be one of: ${COMPARISON_CURRENCIES.join(', ')}`);
  }
  const result: CountryTaxComparisonInput = {
    annualIncome: input.annualIncome,
    currency: input.currency as ComparisonCurrency,
  };

  if (input.countries !== undefined) {
    if (
      !Array.isArray(input.countries) ||
      input.countries.length === 0 ||
      input.countries.some((country) => !VALID_COMPARISON_COUNTRIES.includes(country))
    ) {
      throw new ValidationError(
        `countries must be a non-empty list of: ${VALID_COMPARISON_COUNTRIES.join(', ')}`,
      );
    }
    result.countries = input.countries as TaxCountry[];
  }
  if (input.usState !== undefined) {
    const validStates = listUsStates().map((state) => state.code);
    if (typeof input.usState !== 'string' || !validStates.includes(input.usState as UsState)) {
      throw new ValidationError(`usState must be one of: ${validStates.join(', ')}`);
    }
    result.usState = input.usState as UsState;
  }

  return result;
}

function validateUsFields(input: Record<string, unknown>): void {
  assertNonNegativeFields(input, '', US_AMOUNT_FIELDS);
  for (const field of ['dependentsUnder17', 'otherDependents']) {
    const value = input[field];
    if (value !== undefined && (!isNonNegativeNumber(value) || !Number.isInteger(value))) {
      throw new ValidationError(`${field} must be a non-negative integer`);
    }
  }
  assertOneOf(input.filingStatus, VALID_US_FILING_STATUSES, 'filingStatus');
  assertOneOf(input.localTaxBase, VALID_US_LOCAL_TAX_BASES, 'localTaxBase');
  if (input.locality !== undefined) {
    const localities = listUsLocalities(input.state as UsState | undefined);
    if (input.state === undefined || !localities.some(({ code }) => code === input.locality)) {
      throw new ValidationError('locality must be a listed locality in the chosen state');
    }
  }
  if (input.localTaxRate !== undefined) {
    assertNonNegativeNumber(input.localTaxRate, 'localTaxRate');
    if ((input.localTaxRate as number) > MAX_LOCAL_TAX_RATE) {
      throw new ValidationError(`localTaxRate must be at most ${MAX_LOCAL_TAX_RATE} percent`);
    }
  }
}

function validateIrelandFields(input: Record<string, unknown>): void {
  assertBoolean(input.medicalCard, 'medicalCard');
  assertBoolean(input.aged70OrOver, 'aged70OrOver');
  assertBoolean(input.reducedUsc, 'reducedUsc');
  assertNonNegativeNumber(input.bonus, 'bonus');
  assertNonNegativeNumber(input.taxableBenefits, 'taxableBenefits');
  assertNonNegativeNumber(input.otherIncome, 'otherIncome');
  assertNonNegativeNumber(input.pensionContributions, 'pensionContributions');
  assertNonNegativeNumber(input.spouseIncome, 'spouseIncome');
  assertNonNegativeNumber(input.medicalExpenses, 'medicalExpenses');
  assertNonNegativeNumber(input.rentPaid, 'rentPaid');

  if (
    input.filingStatus !== undefined &&
    !VALID_IRELAND_FILING_STATUSES.includes(input.filingStatus as string)
  ) {
    throw new ValidationError(
      `filingStatus must be one of: ${VALID_IRELAND_FILING_STATUSES.join(', ')}`,
    );
  }
  if (
    input.pensionAgeBand !== undefined &&
    !VALID_IRELAND_PENSION_AGE_BANDS.includes(input.pensionAgeBand as string)
  ) {
    throw new ValidationError(
      `pensionAgeBand must be one of: ${VALID_IRELAND_PENSION_AGE_BANDS.join(', ')}`,
    );
  }

  const shares = input.shares as Record<string, unknown> | undefined;
  if (shares !== undefined) {
    if (typeof shares !== 'object' || shares === null || Array.isArray(shares)) {
      throw new ValidationError('shares must be an object');
    }
    assertNonNegativeNumber(shares.rsuVestedValue, 'shares.rsuVestedValue');
    assertNonNegativeNumber(shares.shareSaleProceeds, 'shares.shareSaleProceeds');
    assertNonNegativeNumber(shares.shareSaleCost, 'shares.shareSaleCost');
    assertNonNegativeNumber(shares.capitalLossesForward, 'shares.capitalLossesForward');
  }
}

function assertBoolean(value: unknown, field: string): void {
  if (value === undefined) return;
  if (typeof value !== 'boolean') {
    throw new ValidationError(`${field} must be a boolean`);
  }
}

function assertObject(value: unknown, field: string): Record<string, unknown> | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new ValidationError(`${field} must be an object`);
  }
  return value as Record<string, unknown>;
}

function validateNetherlandsFields(input: Record<string, unknown>): void {
  assertNonNegativeNumber(input.holidayAllowance, 'holidayAllowance');
  assertNonNegativeNumber(input.bonus, 'bonus');
  assertNonNegativeNumber(input.taxableBenefits, 'taxableBenefits');
  assertNonNegativeNumber(input.otherIncome, 'otherIncome');
  assertNonNegativeNumber(input.pensionContributions, 'pensionContributions');
  assertNonNegativeNumber(input.box2Income, 'box2Income');
  assertNonNegativeNumber(input.otherDeductions, 'otherDeductions');
  assertBoolean(input.thirtyPercentRuling, 'thirtyPercentRuling');
  assertBoolean(input.fiscalPartner, 'fiscalPartner');

  const home = assertObject(input.home, 'home');
  if (home !== undefined) {
    assertNonNegativeNumber(home.wozValue, 'home.wozValue');
    assertNonNegativeNumber(home.mortgageInterest, 'home.mortgageInterest');
  }

  const box3 = assertObject(input.box3, 'box3');
  if (box3 !== undefined) {
    assertNonNegativeNumber(box3.savings, 'box3.savings');
    assertNonNegativeNumber(box3.investments, 'box3.investments');
    assertNonNegativeNumber(box3.debts, 'box3.debts');
  }
}

export interface AdvanceTaxRequestBody {
  totalTaxLiability: number;
  taxAlreadyPaid: number;
  assessmentYear: AssessmentYear;
  isPresumptive: boolean;
}

export function validateAdvanceTaxInput(body: unknown): AdvanceTaxRequestBody {
  if (typeof body !== 'object' || body === null) {
    throw new ValidationError('Request body must be an object');
  }
  const input = body as Record<string, unknown>;

  const validAssessmentYears = listAssessmentYears();
  const assessmentYear = input.assessmentYear as AssessmentYear;
  if (!validAssessmentYears.includes(assessmentYear)) {
    throw new ValidationError(`assessmentYear must be one of: ${validAssessmentYears.join(', ')}`);
  }
  if (!isNonNegativeNumber(input.totalTaxLiability)) {
    throw new ValidationError('totalTaxLiability must be a non-negative number');
  }
  assertNonNegativeNumber(input.taxAlreadyPaid, 'taxAlreadyPaid');
  assertBoolean(input.isPresumptive, 'isPresumptive');

  return {
    totalTaxLiability: input.totalTaxLiability,
    taxAlreadyPaid: (input.taxAlreadyPaid as number) ?? 0,
    assessmentYear,
    isPresumptive: input.isPresumptive === true,
  };
}

const VALID_ITR_BOOLEAN_FIELDS = [
  'hasSalaryIncome',
  'hasSingleHouseProperty',
  'hasMultipleHouseProperties',
  'hasCapitalGains',
  'hasBusinessOrProfessionIncome',
  'hasBusinessLossesToCarryForward',
  'isPresumptiveTaxationScheme',
  'hasForeignAssetsOrIncome',
  'isCompanyDirector',
  'hasUnlistedEquityShares',
  'isResidentIndividual',
  'isHuf',
  'hasLossesToCarryForward',
] as const;

export function validateItrRecommenderInput(body: unknown): ItrRecommenderInput {
  if (typeof body !== 'object' || body === null) {
    throw new ValidationError('Request body must be an object');
  }
  const input = body as Record<string, unknown>;

  for (const field of VALID_ITR_BOOLEAN_FIELDS) {
    if (input[field] !== undefined && typeof input[field] !== 'boolean') {
      throw new ValidationError(`${field} must be a boolean`);
    }
  }
  assertNonNegativeNumber(input.totalIncome, 'totalIncome');

  return input as unknown as ItrRecommenderInput;
}

const PAN_PATTERN = /^[A-Z]{5}\d{4}[A-Z]$/;
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** Validates the shape and that the date round-trips, rejecting values like 1990-02-31. */
function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE_PATTERN.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

function optionalString(value: unknown, field: string, maxLength = 120): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string' || value.length > maxLength) {
    throw new ValidationError(`${field} must be a string of at most ${maxLength} characters`);
  }
  return value;
}

/**
 * Validates the personal details needed to generate an ITR JSON for e-filing. These are supplied
 * per request and never persisted with the saved calculation.
 */
export function validateItrTaxpayerDetails(body: unknown): ItrTaxpayerDetails {
  if (typeof body !== 'object' || body === null) {
    throw new ValidationError('taxpayer must be an object');
  }
  const details = body as Record<string, unknown>;

  const pan = typeof details.pan === 'string' ? details.pan.toUpperCase() : '';
  if (!PAN_PATTERN.test(pan)) {
    throw new ValidationError('taxpayer.pan must be a valid PAN, e.g. ABCDE1234F');
  }
  const lastName = optionalString(details.lastName, 'taxpayer.lastName');
  if (!lastName) {
    throw new ValidationError('taxpayer.lastName is required');
  }
  const dateOfBirth = optionalString(details.dateOfBirth, 'taxpayer.dateOfBirth', 10);
  if (!dateOfBirth || !isValidIsoDate(dateOfBirth)) {
    throw new ValidationError('taxpayer.dateOfBirth must be a valid date in YYYY-MM-DD form');
  }

  const address = details.address;
  if (address !== undefined && (typeof address !== 'object' || address === null)) {
    throw new ValidationError('taxpayer.address must be an object');
  }
  const bankAccount = details.bankAccount as Record<string, unknown> | undefined;
  if (bankAccount !== undefined && (typeof bankAccount !== 'object' || bankAccount === null)) {
    throw new ValidationError('taxpayer.bankAccount must be an object');
  }

  return {
    pan,
    firstName: optionalString(details.firstName, 'taxpayer.firstName'),
    middleName: optionalString(details.middleName, 'taxpayer.middleName'),
    lastName,
    dateOfBirth,
    email: optionalString(details.email, 'taxpayer.email', 254),
    mobile: optionalString(details.mobile, 'taxpayer.mobile', 15),
    place: optionalString(details.place, 'taxpayer.place'),
    address: address as ItrTaxpayerDetails['address'],
    bankAccount: bankAccount
      ? {
          ifsc: optionalString(bankAccount.ifsc, 'taxpayer.bankAccount.ifsc', 11) ?? '',
          accountNumber:
            optionalString(bankAccount.accountNumber, 'taxpayer.bankAccount.accountNumber', 20) ??
            '',
          bankName: optionalString(bankAccount.bankName, 'taxpayer.bankAccount.bankName'),
        }
      : undefined,
  };
}

function optionalNonNegativeNumber(value: unknown, field: string): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new ValidationError(`${field} must be a non-negative number`);
  }
  return value;
}

/**
 * Validates the optional per-category breakdown of tax already paid (TDS, TCS, advance tax,
 * self-assessment tax), required by the ITR JSON generator when tax has already been paid.
 */
export function validateTaxesPaidBreakdown(body: unknown): TaxesPaidBreakdown | undefined {
  if (body === undefined || body === null) return undefined;
  if (typeof body !== 'object' || Array.isArray(body)) {
    throw new ValidationError('taxesPaidBreakdown must be an object');
  }
  const details = body as Record<string, unknown>;
  return {
    tds: optionalNonNegativeNumber(details.tds, 'taxesPaidBreakdown.tds'),
    tcs: optionalNonNegativeNumber(details.tcs, 'taxesPaidBreakdown.tcs'),
    advanceTax: optionalNonNegativeNumber(details.advanceTax, 'taxesPaidBreakdown.advanceTax'),
    selfAssessmentTax: optionalNonNegativeNumber(
      details.selfAssessmentTax,
      'taxesPaidBreakdown.selfAssessmentTax',
    ),
  };
}
