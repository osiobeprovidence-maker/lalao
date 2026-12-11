import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SERVICE_SETTINGS,
  extractCustomerServiceSettings,
  loadCustomerServiceSettings,
} from '../../supabase/functions/_shared/customerServiceSettings.ts';

function createMockAdmin(rows: Record<string, string | null>, errorKeys: Set<string> = new Set()) {
  return {
    from(table: string) {
      assert.equal(table, 'platformSettings');
      return {
        select(column: string) {
          assert.equal(column, 'value');
          return {
            eq(field: string, key: string) {
              assert.equal(field, 'key');
              return {
                async maybeSingle() {
                  if (errorKeys.has(key)) {
                    return { data: null, error: { message: `Simulated error for ${key}` } };
                  }
                  const val = rows[key];
                  if (val === undefined) {
                    return { data: null, error: null };
                  }
                  return { data: { value: val }, error: null };
                },
              };
            },
          };
        },
      };
    },
  };
}

test('canonical bill_payment_settings returns flat customer settings and strips admin secrets', async () => {
  const canonicalPayload = JSON.stringify({
    apiKey: 'ck_live_secret_do_not_leak',
    userId: 'ck_user_123',
    services: {
      airtime: {
        enabled: false,
        fee: 25,
        minAmount: 100,
      },
      data: {
        fee: 15,
      },
      unknownSecretSection: {
        token: 'should-be-stripped',
      },
    },
  });

  const admin = createMockAdmin({
    bill_payment_settings: canonicalPayload,
    bill_payment_services: JSON.stringify({ airtime: { fee: 999 } }),
  });

  const result = await loadCustomerServiceSettings(admin);

  assert.equal(result.airtime.enabled, false);
  assert.equal(result.airtime.fee, 25);
  assert.equal(result.airtime.minAmount, 100);
  assert.equal(result.airtime.maxAmount, DEFAULT_SERVICE_SETTINGS.airtime.maxAmount);
  assert.deepEqual(result.airtime.supportedProviders, DEFAULT_SERVICE_SETTINGS.airtime.supportedProviders);

  assert.equal(result.data.fee, 15);
  assert.equal(result.data.enabled, DEFAULT_SERVICE_SETTINGS.data.enabled);

  // Unspecified categories preserved from defaults
  assert.deepEqual(result.electricity, DEFAULT_SERVICE_SETTINGS.electricity);
  assert.deepEqual(result.cable, DEFAULT_SERVICE_SETTINGS.cable);
  assert.deepEqual(result.betting, DEFAULT_SERVICE_SETTINGS.betting);
  assert.deepEqual(result.smile, DEFAULT_SERVICE_SETTINGS.smile);
  assert.deepEqual(result.spectranet, DEFAULT_SERVICE_SETTINGS.spectranet);
  assert.deepEqual(result.waec, DEFAULT_SERVICE_SETTINGS.waec);
  assert.deepEqual(result.jamb, DEFAULT_SERVICE_SETTINGS.jamb);

  // No admin credentials or unknown keys leaked
  assert.equal('apiKey' in result, false);
  assert.equal('userId' in result, false);
  assert.equal('services' in result, false);
  assert.equal('unknownSecretSection' in result, false);
});

test('falls back to legacy bill_payment_services when bill_payment_settings is absent', async () => {
  const legacyPayload = JSON.stringify({
    electricity: {
      enabled: true,
      fee: 150,
    },
    cable: {
      fee: 75,
    },
  });

  const admin = createMockAdmin({
    bill_payment_services: legacyPayload,
  });

  const result = await loadCustomerServiceSettings(admin);

  assert.equal(result.electricity.fee, 150);
  assert.equal(result.electricity.label, DEFAULT_SERVICE_SETTINGS.electricity.label);
  assert.equal(result.cable.fee, 75);
  assert.deepEqual(result.airtime, DEFAULT_SERVICE_SETTINGS.airtime);
  assert.deepEqual(result.jamb, DEFAULT_SERVICE_SETTINGS.jamb);
});

test('falls back to legacy bill_payment_services when bill_payment_settings is malformed JSON', async () => {
  const admin = createMockAdmin({
    bill_payment_settings: '{not valid json',
    bill_payment_services: JSON.stringify({
      waec: { fee: 250 },
    }),
  });

  const result = await loadCustomerServiceSettings(admin);

  assert.equal(result.waec.fee, 250);
  assert.equal(result.waec.enabled, DEFAULT_SERVICE_SETTINGS.waec.enabled);
  assert.deepEqual(result.airtime, DEFAULT_SERVICE_SETTINGS.airtime);
});

test('returns DEFAULT_SERVICE_SETTINGS when both records are missing, malformed, or query errors occur', async () => {
  const missingAdmin = createMockAdmin({});
  assert.deepEqual(await loadCustomerServiceSettings(missingAdmin), DEFAULT_SERVICE_SETTINGS);

  const malformedAdmin = createMockAdmin({
    bill_payment_settings: 'not-json',
    bill_payment_services: '[]',
  });
  assert.deepEqual(await loadCustomerServiceSettings(malformedAdmin), DEFAULT_SERVICE_SETTINGS);

  const errorAdmin = createMockAdmin({}, new Set(['bill_payment_settings', 'bill_payment_services']));
  assert.deepEqual(await loadCustomerServiceSettings(errorAdmin), DEFAULT_SERVICE_SETTINGS);
});

test('extractCustomerServiceSettings returns null for non-object or empty inputs and merges partial categories cleanly', () => {
  assert.equal(extractCustomerServiceSettings(null), null);
  assert.equal(extractCustomerServiceSettings(''), null);
  assert.equal(extractCustomerServiceSettings('123'), null);
  assert.equal(extractCustomerServiceSettings(JSON.stringify({ apiKey: 'secret-only' })), null);

  const merged = extractCustomerServiceSettings(
    JSON.stringify({
      betting: { enabled: false },
    }),
  );
  assert.ok(merged);
  assert.equal(merged.betting.enabled, false);
  assert.equal(merged.betting.fee, DEFAULT_SERVICE_SETTINGS.betting.fee);
  assert.deepEqual(merged.betting.supportedProviders, DEFAULT_SERVICE_SETTINGS.betting.supportedProviders);
  assert.deepEqual(merged.smile, DEFAULT_SERVICE_SETTINGS.smile);
});

test('sanitizes supportedProviders to drop credentials, unknown properties, and invalid entries', () => {
  const result = extractCustomerServiceSettings(
    JSON.stringify({
      services: {
        airtime: {
          supportedProviders: [
            'MTN',
            { id: 'glo', name: 'Glo', code: '02', apiKey: 'secret-key', token: 'bearer-tok', extra: true },
            { id: 'invalid-missing-code', name: 'Broken' },
            { id: 123, name: 'BadId', code: '03' },
            null,
            42,
          ],
        },
        data: {
          supportedProviders: 'not-an-array',
        },
      },
    }),
  );

  assert.ok(result);
  assert.deepEqual(result.airtime.supportedProviders, [
    'MTN',
    { id: 'glo', name: 'Glo', code: '02' },
  ]);
  const serialized = JSON.stringify(result);
  assert.equal(serialized.includes('apiKey'), false);
  assert.equal(serialized.includes('secret-key'), false);
  assert.equal(serialized.includes('token'), false);
  assert.equal(serialized.includes('bearer-tok'), false);
  assert.equal(serialized.includes('extra'), false);

  // Non-array supportedProviders falls back to default list
  assert.deepEqual(result.data.supportedProviders, DEFAULT_SERVICE_SETTINGS.data.supportedProviders);
});
