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
