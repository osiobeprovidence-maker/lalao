export type ServiceCategoryConfig = {
  enabled: boolean;
  label: string;
  fee: number;
  markupPercent: number;
  minAmount: number;
  maxAmount: number;
  supportedProviders: ReadonlyArray<string | { id: string; name: string; code: string }>;
};

export type CustomerServiceSettings = Record<
  'airtime' | 'data' | 'electricity' | 'cable' | 'betting' | 'smile' | 'spectranet' | 'waec' | 'jamb',
  ServiceCategoryConfig
>;

export const DEFAULT_SERVICE_SETTINGS: CustomerServiceSettings = {
  airtime: {
    enabled: true,
    label: 'Airtime Top-up',
    fee: 0,
    markupPercent: 0,
    minAmount: 50,
    maxAmount: 50000,
    supportedProviders: ['MTN', 'Airtel', 'Glo', '9mobile'],
  },
  data: {
    enabled: true,
    label: 'Mobile Data Bundles',
    fee: 0,
    markupPercent: 0,
    minAmount: 100,
    maxAmount: 100000,
    supportedProviders: ['MTN', 'Airtel', 'Glo', '9mobile'],
  },
  electricity: {
    enabled: true,
    label: 'Electricity Bills',
    fee: 100,
    markupPercent: 0,
    minAmount: 500,
    maxAmount: 200000,
    supportedProviders: [
      { id: '01', name: 'Eko Electric (EKEDC)', code: 'EKO_ELECTRIC' },
      { id: '02', name: 'Ikeja Electric (IKEDC)', code: 'IKEJA_ELECTRIC' },
      { id: '03', name: 'Abuja Electric (AEDC)', code: 'ABUJA_ELECTRIC' },
      { id: '04', name: 'Kano Electric (KEDCO)', code: 'KANO_ELECTRIC' },
      { id: '05', name: 'Port Harcourt Electric (PHED)', code: 'PORTHARCOURT_ELECTRIC' },
      { id: '06', name: 'Jos Electric (JED)', code: 'JOS_ELECTRIC' },
      { id: '07', name: 'Kaduna Electric (KAEDCO)', code: 'KADUNA_ELECTRIC' },
      { id: '08', name: 'Enugu Electric (EEDC)', code: 'ENUGU_ELECTRIC' },
      { id: '09', name: 'Benin Electric (BEDC)', code: 'BENIN_ELECTRIC' },
    ],
  },
  cable: {
    enabled: true,
    label: 'Cable TV Subscriptions',
    fee: 100,
    markupPercent: 0,
    minAmount: 1000,
    maxAmount: 100000,
    supportedProviders: [
      { id: 'dstv', name: 'DStv', code: 'DStv' },
      { id: 'gotv', name: 'GOtv', code: 'GOtv' },
      { id: 'startimes', name: 'StarTimes', code: 'StarTimes' },
    ],
  },
  betting: {
    enabled: true,
    label: 'Betting Wallet Funding',
    fee: 50,
    markupPercent: 0,
    minAmount: 100,
    maxAmount: 100000,
    supportedProviders: [
      { id: 'prd-sporty-bet', name: 'SportyBet', code: 'prd-sporty-bet' },
      { id: 'product-bet-king', name: 'BetKing', code: 'product-bet-king' },
      { id: 'product-1x-bet', name: '1xBet', code: 'product-1x-bet' },
      { id: 'product-nairabet', name: 'NairaBet', code: 'product-nairabet' },
      { id: 'product-bang-bet', name: 'BangBet', code: 'product-bang-bet' },
      { id: 'product-bet-way', name: 'BetWay', code: 'product-bet-way' },
      { id: 'product-merry-bet', name: 'MerryBet', code: 'product-merry-bet' },
      { id: 'product-naija-bet', name: 'NaijaBet', code: 'product-naija-bet' },
      { id: 'product-bet-land', name: 'BetLand', code: 'product-bet-land' },
    ],
  },
  smile: {
    enabled: true,
    label: 'Smile Internet',
    fee: 0,
    markupPercent: 0,
    minAmount: 500,
    maxAmount: 100000,
    supportedProviders: [{ id: 'smile-direct', name: 'Smile Direct', code: 'smile-direct' }],
  },
  spectranet: {
    enabled: true,
    label: 'Spectranet 4G LTE',
    fee: 0,
    markupPercent: 0,
    minAmount: 1000,
    maxAmount: 100000,
    supportedProviders: [{ id: 'spectranet', name: 'Spectranet', code: 'spectranet' }],
  },
  waec: {
    enabled: true,
    label: 'WAEC Examination',
    fee: 0,
    markupPercent: 0,
    minAmount: 3500,
    maxAmount: 50000,
    supportedProviders: [{ id: 'waec', name: 'West African Examinations Council', code: 'waec' }],
  },
  jamb: {
    enabled: true,
    label: 'JAMB e-PIN',
    fee: 0,
    markupPercent: 0,
    minAmount: 4700,
    maxAmount: 50000,
    supportedProviders: [{ id: 'jamb', name: 'Joint Admissions and Matriculation Board', code: 'jamb' }],
  },
};

const SERVICE_KEYS = Object.keys(DEFAULT_SERVICE_SETTINGS) as Array<keyof CustomerServiceSettings>;

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
}

function sanitizeSupportedProviders(
  raw: unknown,
  fallback: ServiceCategoryConfig['supportedProviders'],
): ServiceCategoryConfig['supportedProviders'] {
  if (!Array.isArray(raw)) return fallback;
  const sanitized: Array<string | { id: string; name: string; code: string }> = [];
  for (const entry of raw) {
    if (typeof entry === 'string') {
      sanitized.push(entry);
      continue;
    }
    if (
      isPlainObject(entry) &&
      typeof entry.id === 'string' &&
      typeof entry.name === 'string' &&
      typeof entry.code === 'string'
    ) {
      sanitized.push({
        id: entry.id,
        name: entry.name,
        code: entry.code,
      });
    }
  }
  return sanitized as ServiceCategoryConfig['supportedProviders'];
}

/**
 * Safely extract and merge customer-safe service settings from either:
 * - wrapped admin format `{ services: { airtime: ..., ... }, ... }`
 * - legacy flat format `{ airtime: ..., ... }`
 * Never returns admin credentials or non-service keys.
 */
export function extractCustomerServiceSettings(rawValue: unknown): CustomerServiceSettings | null {
  let parsed: unknown = rawValue;
  if (typeof rawValue === 'string') {
    if (!rawValue.trim()) return null;
    try {
      parsed = JSON.parse(rawValue);
    } catch {
      return null;
    }
  }
  if (!isPlainObject(parsed)) return null;

  const candidate = isPlainObject(parsed.services) ? parsed.services : parsed;
  const hasAnyKnownCategory = SERVICE_KEYS.some((key) => isPlainObject(candidate[key]));
  if (!hasAnyKnownCategory) return null;

  const merged = {} as CustomerServiceSettings;
  for (const key of SERVICE_KEYS) {
    const def = DEFAULT_SERVICE_SETTINGS[key];
    const override = isPlainObject(candidate[key]) ? candidate[key] : null;
    merged[key] = override
      ? {
          enabled: typeof override.enabled === 'boolean' ? override.enabled : def.enabled,
          label: typeof override.label === 'string' && override.label.trim() ? override.label : def.label,
          fee: typeof override.fee === 'number' && Number.isFinite(override.fee) ? override.fee : def.fee,
          markupPercent:
            typeof override.markupPercent === 'number' && Number.isFinite(override.markupPercent)
              ? override.markupPercent
              : def.markupPercent,
          minAmount:
            typeof override.minAmount === 'number' && Number.isFinite(override.minAmount)
              ? override.minAmount
              : def.minAmount,
          maxAmount:
            typeof override.maxAmount === 'number' && Number.isFinite(override.maxAmount)
              ? override.maxAmount
              : def.maxAmount,
          supportedProviders: sanitizeSupportedProviders(override.supportedProviders, def.supportedProviders),
        }
      : { ...def };
  }
  return merged;
}

export async function loadCustomerServiceSettings(admin: any): Promise<CustomerServiceSettings> {
  const keys = ['bill_payment_settings', 'bill_payment_services'];
  for (const key of keys) {
    try {
      const { data, error } = await admin
        .from('platformSettings')
        .select('value')
        .eq('key', key)
        .maybeSingle();
      if (error || !data) continue;
      const extracted = extractCustomerServiceSettings((data as { value?: unknown }).value);
      if (extracted) return extracted;
    } catch {
      // Fall through safely to next key or defaults
    }
  }
  return { ...DEFAULT_SERVICE_SETTINGS };
}
