import type {
  AgeCategory,
  AssessmentYear,
  CityType,
  EsopShareGainSource,
  ForeignAssetEntry,
  ForeignIncomeEntry,
  HousePropertyType,
  LossEntry,
  PresumptiveScheme,
  ResidencyStatus,
  TaxCalculationInput,
  TaxpayerType,
} from '@tax-break/tax-engine';

export interface FormState {
  assessmentYear: AssessmentYear;
  ageCategory: AgeCategory;
  taxpayerType: TaxpayerType;
  residency: ResidencyStatus;
  salary: {
    basic: number;
    hraReceived: number;
    rentPaid: number;
    cityType: CityType;
    lta: number;
    specialAllowance: number;
    perquisites: number;
    profitsInLieu: number;
  };
  houseProperty: {
    type: HousePropertyType;
    homeLoanInterest: number;
    annualRentReceived: number;
    municipalTaxesPaid: number;
  };
  otherIncome: {
    savingsInterest: number;
    otherInterest: number;
    dividendIncome: number;
    otherIncome: number;
  };
  deductions: {
    section80C: number;
    section80D: {
      selfAndFamilyPremium: number;
      parentsPremium: number;
      selfSenior: boolean;
      parentsSenior: boolean;
    };
    section80CCD1B: number;
    section80E: number;
    section80G: number;
  };
  capitalGains: {
    equitySTCG: number;
    equityLTCG: number;
    otherSTCG: number;
    otherLTCG: number;
    shortTermLoss: number;
    longTermLoss: number;
  };
  /** Import provenance is kept with the editable draft, but is not part of the tax-engine input. */
  capitalGainsLosses: {
    manual: { shortTerm: number; longTerm: number };
    imported: {
      equity: { shortTerm: number; longTerm: number };
      other: { shortTerm: number; longTerm: number };
    };
  };
  business: {
    scheme: PresumptiveScheme;
    digitalReceipts: number;
    cashReceipts: number;
    regularProfitOrLoss: number;
    fnoProfitOrLoss: number;
    intradayProfitOrLoss: number;
    hasTradingActivity?: boolean;
  };
  vda: {
    gains: number;
    losses: number;
    saleConsideration: number;
    tdsDeducted: number;
  };
  esopRsu: {
    perquisiteValue: number;
    gainSource?: EsopShareGainSource;
    shortTermGain: number;
    longTermGain: number;
  };
  foreignIncome: ForeignIncomeEntry[];
  foreignAssets: ForeignAssetEntry[];
  broughtForwardLosses: LossEntry[];
  taxAlreadyPaid: number;
}

export const initialFormState: FormState = {
  assessmentYear: 'FY2026-27',
  ageCategory: 'below60',
  taxpayerType: 'individual',
  residency: 'resident',
  salary: {
    basic: 0,
    hraReceived: 0,
    rentPaid: 0,
    cityType: 'metro',
    lta: 0,
    specialAllowance: 0,
    perquisites: 0,
    profitsInLieu: 0,
  },
  houseProperty: {
    type: 'self-occupied',
    homeLoanInterest: 0,
    annualRentReceived: 0,
    municipalTaxesPaid: 0,
  },
  otherIncome: {
    savingsInterest: 0,
    otherInterest: 0,
    dividendIncome: 0,
    otherIncome: 0,
  },
  deductions: {
    section80C: 0,
    section80D: {
      selfAndFamilyPremium: 0,
      parentsPremium: 0,
      selfSenior: false,
      parentsSenior: false,
    },
    section80CCD1B: 0,
    section80E: 0,
    section80G: 0,
  },
  capitalGains: {
    equitySTCG: 0,
    equityLTCG: 0,
    otherSTCG: 0,
    otherLTCG: 0,
    shortTermLoss: 0,
    longTermLoss: 0,
  },
  capitalGainsLosses: {
    manual: { shortTerm: 0, longTerm: 0 },
    imported: {
      equity: { shortTerm: 0, longTerm: 0 },
      other: { shortTerm: 0, longTerm: 0 },
    },
  },
  business: {
    scheme: '44AD',
    digitalReceipts: 0,
    cashReceipts: 0,
    regularProfitOrLoss: 0,
    fnoProfitOrLoss: 0,
    intradayProfitOrLoss: 0,
  },
  vda: {
    gains: 0,
    losses: 0,
    saleConsideration: 0,
    tdsDeducted: 0,
  },
  esopRsu: {
    perquisiteValue: 0,
    shortTermGain: 0,
    longTermGain: 0,
  },
  foreignIncome: [],
  foreignAssets: [],
  broughtForwardLosses: [],
  taxAlreadyPaid: 0,
};

export function hasUnclassifiedEsopShares(esopRsu: FormState['esopRsu']): boolean {
  return (
    esopRsu.gainSource === undefined &&
    (esopRsu.perquisiteValue > 0 || esopRsu.shortTermGain > 0 || esopRsu.longTermGain > 0)
  );
}

export function toTaxCalculationInput(form: FormState): TaxCalculationInput {
  const { scheme, digitalReceipts, cashReceipts, ...otherBusiness } = form.business;
  return {
    assessmentYear: form.assessmentYear,
    ageCategory: form.ageCategory,
    taxpayerType: form.taxpayerType,
    residency: form.residency,
    salary: form.salary,
    houseProperty: form.houseProperty,
    otherIncome: form.otherIncome,
    deductions: form.deductions,
    capitalGains: form.capitalGains,
    businessIncome: {
      ...otherBusiness,
      ...(digitalReceipts + cashReceipts > 0
        ? { presumptive: { scheme, digitalReceipts, cashReceipts } }
        : {}),
    },
    vda: form.vda,
    esopRsu: form.esopRsu,
    // Rows added but left blank are dropped.
    foreignIncome: form.foreignIncome.filter((entry) => entry.amount > 0),
    foreignAssets: form.foreignAssets.filter(
      (entry) =>
        entry.country.trim() !== '' ||
        entry.description.trim() !== '' ||
        (entry.peakValue ?? 0) > 0 ||
        (entry.closingValue ?? 0) > 0,
    ),
    broughtForwardLosses: form.broughtForwardLosses.filter((entry) => entry.amount > 0),
    taxAlreadyPaid: form.taxAlreadyPaid,
  };
}
