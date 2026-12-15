import { PricingOperation, PricingService, retrievePricingFromText } from '../../src/server/server';

function pricingYaml(maxQuantity = '6') {
  return `
saasName: Quota Example
syntaxVersion: '3.0'
version: '1'
createdAt: 2026-01-01
currency: EUR
features:
  members:
    type: DOMAIN
    valueType: BOOLEAN
    defaultValue: true
  audit:
    type: DOMAIN
    valueType: BOOLEAN
    defaultValue: false
  premiumReports:
    type: DOMAIN
    valueType: BOOLEAN
    defaultValue: false
usageLimits:
  seats:
    type: NON_RENEWABLE
    valueType: NUMERIC
    defaultValue: 5
    linkedFeatures: [members]
plans:
  BASIC:
    price: 10
    features: null
  PREMIUM:
    price: 50
    features:
      premiumReports:
        value: true
    usageLimits:
      seats:
        value: 40
addOns:
  auditLogs:
    price: 3
    availableFor: [BASIC]
    features:
      audit:
        value: true
  seatsPack:
    price: 4
    availableFor: [BASIC]
    dependsOn: [auditLogs]
    usageLimitsExtensions:
      seats:
        value: 5
    subscriptionConstraints:
      minQuantity: 2
      maxQuantity: ${maxQuantity}
      quantityStep: 2
`;
}

function service(maxQuantity?: string) {
  return new PricingService(retrievePricingFromText(pricingYaml(maxQuantity)));
}

test('optimization selects the cheapest quantity that meets the requested quota', async () => {
  const pricing = service();
  const filters = { usageLimits: { seats: 20 } };
  const result = await pricing.getOptimalSubscription(filters);
  expect(result).toEqual({
    subscription: {
      plan: 'BASIC',
      addOns: ['auditLogs', 'seatsPack'],
      addOnQuantities: { auditLogs: 1, seatsPack: 4 },
      features: ['members', 'audit'],
      usageLimits: [{ seats: 25 }],
    },
    cost: 29,
  });
  const raw = await pricing.runPricingOperation(PricingOperation.CHEAPEST_FILTER, filters);
  expect(raw.solution?.output.json).toMatchObject({ addon_quantities: [1, 4], subscription_cost: 29 });
});

test('the minimum, maximum and step apply to the purchased quantity', async () => {
  const pricing = service();
  const result = await pricing.getOptimalSubscription({ usageLimits: { seats: 7 } });
  expect(result.subscription.addOnQuantities).toEqual({ auditLogs: 1, seatsPack: 2 });

  const quota = { usageLimits: { seats: 30 }, features: ['audit'] };
  await expect(pricing.getOptimalSubscription({ ...quota, maxPrice: 36 })).rejects.toThrow('No solution');
  await expect(pricing.getOptimalSubscription({ ...quota, maxSubscriptionSize: 7 })).rejects.toThrow('No solution');
  const capped = await pricing.getOptimalSubscription({ usageLimits: { seats: 36 } });
  expect(capped.subscription).toMatchObject({ plan: 'PREMIUM', addOnQuantities: {} });
});

test('maximization distinguishes an unlimited cost from a feasible finite maximum', async () => {
  const pricing = service('.inf');
  await expect(pricing.getOptimalSubscription({}, 'maximize')).rejects.toThrow('unbounded');
  const capped = await pricing.getOptimalSubscription({ features: ['audit'], maxPrice: 44 }, 'maximize');
  expect(capped).toMatchObject({ subscription: { addOnQuantities: { auditLogs: 1, seatsPack: 6 } }, cost: 37 });

  const premium = await pricing.getOptimalSubscription({ features: ['premiumReports'] }, 'maximize');
  expect(premium).toMatchObject({ subscription: { plan: 'PREMIUM', addOnQuantities: {} }, cost: 50 });
});

test('enumeration and analytics keep the binary configuration space', async () => {
  const pricing = service('.inf');
  const configurations = await pricing.getConfigurationSpace();
  expect(configurations).toHaveLength(4);
  expect(configurations.filter(item => item.selectedAddons.includes('seatsPack'))).toHaveLength(1);
  await expect(pricing.getAnalytics()).resolves.toMatchObject({
    configurationSpaceSize: 4,
    minSubscriptionPrice: 10,
    maxSubscriptionPrice: 50,
  });
});

test('unlimited add-ons can be minimized for a fractional quota without a budget', async () => {
  const pricing = service('.inf');
  const result = await pricing.getOptimalSubscription({ usageLimits: { seats: 51.5 } });
  expect(result).toMatchObject({
    subscription: { addOnQuantities: { auditLogs: 1, seatsPack: 10 }, usageLimits: [{ seats: 55 }] },
    cost: 53,
  });
});

test('a custom price is reported as unknown, even when it is the first plan', async () => {
  const yaml = pricingYaml().replace('price: 10', 'price: Contact sales');
  const pricing = new PricingService(retrievePricingFromText(yaml));
  const result = await pricing.getOptimalSubscription({ features: ['audit'] });
  expect(result).toMatchObject({ subscription: { plan: 'BASIC', addOnQuantities: { auditLogs: 1 } }, cost: null });
});

const replacementPricing = `
saasName: Quota Replacement
syntaxVersion: '3.0'
version: '1'
createdAt: 2026-01-01
currency: EUR
features:
  members:
    type: DOMAIN
    valueType: BOOLEAN
    defaultValue: true
usageLimits:
  seats:
    type: NON_RENEWABLE
    valueType: NUMERIC
    defaultValue: 100
    linkedFeatures: [members]
plans:
  BASIC:
    price: 10
    features: null
addOns:
  highQuota:
    price: 5
    usageLimits:
      seats:
        value: 500
  lowQuota:
    price: 4
    usageLimits:
      seats:
        value: 300
  zeroQuota:
    price: 1
    usageLimits:
      seats:
        value: 0
  seatsPack:
    price: 2
    usageLimitsExtensions:
      seats:
        value: 50
`;

test('a selected override replaces the plan quota before per-unit extensions are applied', async () => {
  const service = new PricingService(retrievePricingFromText(replacementPricing));
  const replacement = await service.getOptimalSubscription({ usageLimits: { seats: 500 } });
  expect(replacement.subscription.usageLimits).toEqual([{ seats: 500 }]);
  const extended = await service.getOptimalSubscription({ usageLimits: { seats: 590 } });
  expect(extended).toMatchObject({
    subscription: { addOnQuantities: { highQuota: 1, seatsPack: 2 }, usageLimits: [{ seats: 600 }] },
    cost: 19,
  });
});

test('binary enumeration distinguishes zero from no override and takes the highest selected override', async () => {
  const service = new PricingService(retrievePricingFromText(replacementPricing));
  const { allSolutions } = await service.runPricingOperation(PricingOperation.CONFIGURATION_SPACE);
  expect(allSolutions).toHaveLength(16);
  const quotas = new Map(allSolutions?.map(solution =>
    [solution.selected_addons.join(''), solution.subscription_usage_limits[0]]
  ));
  expect(quotas.get('0000')).toBe(100);
  expect(Math.abs(quotas.get('0010') ?? NaN)).toBe(0);
  expect(quotas.get('0011')).toBe(50);
  expect(quotas.get('1101')).toBe(550);
});

const legacyRetention = `saasName: Legacy retention
syntaxVersion: '3.1'
version: '1.0'
createdAt: '2026-12-14'
currency: EUR
features:
  dataRetentionMonths:
    type: INFORMATION
    valueType: NUMERIC
    defaultValue: 3
plans:
  BASE:
    price: 0
    unit: organization/month
    features: null
  PRO:
    price: 49
    unit: organization/month
    features:
      dataRetentionMonths: {value: 24}`;

test('analytics keeps plans distinct when a numeric feature is their only difference', async () => {
  const pricing = retrievePricingFromText(legacyRetention);
  const service = new PricingService(pricing);
  await expect(service.getAnalytics()).resolves.toMatchObject({
    configurationSpaceSize: 2, minSubscriptionPrice: 0, maxSubscriptionPrice: 49,
  });
  await expect(service.getOptimalSubscription({ features: ['dataRetentionMonths'] }))
    .resolves.toMatchObject({ subscription: { plan: 'BASE' }, cost: 0 });
  expect(pricing.features.dataRetentionMonths.defaultValue).toBe(3);
  expect(pricing.plans?.PRO.features.dataRetentionMonths.value).toBe(24);
});

test('numeric differences distinguish otherwise identical add-ons', async () => {
  const pricing = retrievePricingFromText(legacyRetention + '\n' + `addOns:
  RETENTION_A:
    price: 10
    availableFor: [PRO]
    features:
      dataRetentionMonths: {value: 36}
  RETENTION_B:
    price: 10
    availableFor: [PRO]
    features:
      dataRetentionMonths: {value: 48}`);
  const service = new PricingService(pricing);
  await expect(service.getAnalytics()).resolves.toMatchObject({ configurationSpaceSize: 5 });
});
