export * from './types';
export {
  getConfig,
  getLatestAssessmentYear,
  listAssessmentYears,
  assessmentYearConfigs,
} from './config';
export { calculateHraExemption } from './calculators/hra';
export { calculateHouseProperty } from './calculators/houseProperty';
export { calculateDeductions } from './calculators/deductions';
export { calculateSlabTax } from './calculators/slabTax';
export { calculateRebate87A } from './calculators/rebate';
export { calculateSurcharge } from './calculators/surcharge';
export { calculateTaxForRegime } from './calculators/regime';
export { compareRegimes } from './calculators/compare';
export { calculateInternationalTax } from './calculators/international';
export {
  compareCountryTaxes,
  COMPARISON_CURRENCIES,
  COUNTRY_CURRENCIES,
  INDICATIVE_EXCHANGE_RATES,
} from './calculators/countryComparison';
export { calculateIrelandTax } from './calculators/ireland';
export { calculateNetherlandsTax } from './calculators/netherlands';
export { calculateUkTax } from './calculators/uk';
export { calculateUsTax } from './calculators/us';
export { calculateSingaporeTax } from './calculators/singapore';
export { calculateUsStateTax, listUsStates, US_STATE_TAX_CONFIGS } from './calculators/usState';
export type { UsStateTaxConfig, UsStateTaxResult } from './calculators/usState';
export { calculateUsLocalTax, listUsLocalities, US_LOCAL_TAX_CONFIGS } from './calculators/usLocal';
export type { UsLocalTaxBase, UsLocalTaxConfig } from './calculators/usLocal';
export { calculateCapitalGains, CAPITAL_GAINS_RATES } from './calculators/capitalGains';
export { calculateAdvanceTax } from './calculators/advanceTax';
export { calculateBusinessIncome, presumptiveLimit } from './calculators/business';
export { calculateVda, vdaRegimeApplies } from './calculators/vda';
export { applyLossSetOff, LOSS_CARRY_FORWARD_YEARS } from './calculators/lossSetOff';
export { buildItrRecommenderInput, recommendItrForm } from './calculators/itrRecommender';
export { parseForm26AS } from './parsers/form26as';
export type { Form26ASSummary, Form26ASSectionTotal } from './parsers/form26as';
export { parseAis, AisParseError } from './parsers/ais';
export type { AisCategory, AisRecord, AisSummary } from './parsers/ais';
export { parseForm16Text, Form16ParseError } from './parsers/form16';
export type { Form16Summary } from './parsers/form16';
export { reconcile } from './checks/reconciliation';
export type {
  ReconciliationField,
  ReconciliationMismatch,
  ReconciliationSource,
  ReconciliationSources,
} from './checks/reconciliation';
export { runPreFilingChecks } from './checks/preFiling';
export type { PreFilingIssue } from './checks/preFiling';
export {
  calculateMarginalRates,
  estimatePensionSaving,
  planContributions,
} from './calculators/whatIf';
export type { ContributionOption, ContributionPlan, MarginalRatePoint } from './calculators/whatIf';
export { generateAdvanceTaxCalendar } from './generators/advanceTaxCalendar';
export {
  CapitalGainsStatementError,
  listCapitalGainsFormats,
  parseCapitalGainsStatement,
  registerCapitalGainsFormat,
  toCapitalGainsInput,
} from './parsers/capitalGainsStatement';
export type {
  CapitalGainsColumnPattern,
  CapitalGainsFormatDefinition,
  CapitalGainsStatementSummary,
  CapitalGainsStatementFormat,
  CapitalGainsTrade,
  CapitalGainsTerm,
  CapitalGainsAssetClass,
  IndiaCapitalGainsTotals,
  UsCapitalGainsTotals,
} from './parsers/capitalGainsStatement';
export { generateItrJson, itrAssessmentYear, ItrJsonError } from './generators/itrJson';
export type {
  GenerateItrJsonOptions,
  ItrTaxpayerDetails,
  TaxesPaidBreakdown,
} from './generators/itrJson';
