import { Pricing } from '../../../types';
import {
  calculateAddOnsUsageLimitsExtensionsMatrix,
  calculateAddOnsUsageLimitsMatrix,
  getAddOnPrices,
  isScalableAddOn,
} from '../../../main/models/pricing2yaml/addon';
import { calculatePlanUsageLimitsMatrix, getPlanPrices } from '../../../main/models/pricing2yaml/plan';
import { getUsageLimitNames } from '../../../main/models/pricing2yaml/usage-limit';
import { UNLIMITED_ADD_ON_QUANTITY } from '../../../main/utils/pricing-validators';
import { OptimizationFilters, OptimizationObjective } from '../../types';
import { DZNKeywords } from '.';
import { generateChunk, generateChunkBlock } from './string-utils';

function toCents(price: number): number {
  return Number((price * 100).toFixed(0));
}

export function generateOptimalSubscriptionDZN(
  pricing: Pricing,
  filters: OptimizationFilters,
  objective: OptimizationObjective
) {
  const { minPrice = 0, maxPrice = Infinity, maxSubscriptionSize = Infinity } = filters;
  if (!Number.isFinite(minPrice) || minPrice < 0 || !(maxPrice >= minPrice)) {
    throw new Error('Price filters must be non-negative and maxPrice must be at least minPrice.');
  }
  if (!(maxSubscriptionSize > 0)) {
    throw new Error('maxSubscriptionSize must be greater than zero.');
  }

  const addOns = pricing.addOns ?? {};
  const usageLimits = pricing.usageLimits ?? {};
  const extensions = calculateAddOnsUsageLimitsExtensionsMatrix(usageLimits, addOns);
  const replacements = calculateAddOnsUsageLimitsMatrix(usageLimits, addOns);
  const requirements = Array.isArray(filters.usageLimits)
    ? filters.usageLimits : [filters.usageLimits ?? {}];
  const requestedUsage = getUsageLimitNames(usageLimits).map(name =>
    requirements.reduce((minimum, entry) => {
      if (!Object.prototype.hasOwnProperty.call(entry, name)) return minimum;
      const value = entry[name];
      if (!Number.isFinite(value)) {
        throw new Error(`Usage limit filter values must be finite numbers. Received: ${value} for ${name}.`);
      }
      return Math.max(minimum, value);
    }, 0)
  );
  const unitPrices = getAddOnPrices(addOns).map(toCents);
  const planPrices = getPlanPrices(pricing.plans).map(toCents);
  const planQuotas = calculatePlanUsageLimitsMatrix(usageLimits, pricing.plans ?? {});
  const minimumPlanPrice = planPrices.length ? Math.min(...planPrices) : 0;
  const minimumCost = toCents(minPrice);
  const maximumCost = maxPrice === Infinity ? Infinity : toCents(maxPrice);
  const remainingBudget = maximumCost - minimumPlanPrice;
  const remainingSlots = Math.floor(maxSubscriptionSize) - Number(planPrices.length > 0);

  const bounds = Object.values(addOns).map((addOn, index) => {
    const { minQuantity = 1, maxQuantity = Infinity, quantityStep = 1 } =
      isScalableAddOn(addOn) ? addOn.subscriptionConstraints ?? {} : { maxQuantity: 1 };
    if (!Number.isSafeInteger(minQuantity) || minQuantity < 0
      || !Number.isSafeInteger(quantityStep) || quantityStep < 1
      || (maxQuantity !== Infinity && (!Number.isSafeInteger(maxQuantity) || maxQuantity < minQuantity))) {
      throw new Error(`Invalid subscription quantities for add-on ${addOn.name}.`);
    }
    const contractMax = maxQuantity === UNLIMITED_ADD_ON_QUANTITY ? Infinity : maxQuantity;
    const budgetMax = unitPrices[index] > 0 ? Math.floor(remainingBudget / unitPrices[index]) : Infinity;
    return {
      min: minQuantity,
      max: Math.max(0, Math.min(contractMax, budgetMax, remainingSlots)),
      step: quantityStep,
    };
  });

  const minimumQuota = requestedUsage.map((_, usage) =>
    Math.min(0, ...planQuotas.map(row => row[usage]), ...replacements.map(row => row[usage]))
      + bounds.reduce((total, { max }, index) => {
        if (extensions[index][usage] >= 0) return total;
        if (max === Infinity) {
          throw new Error('Set maxPrice or maxSubscriptionSize to optimize an unlimited add-on that reduces a quota.');
        }
        return total + extensions[index][usage] * max;
      }, 0)
  );

  const unboundedCostAddOns = bounds.map(({ max }, index) =>
    objective === 'maximize' && max === Infinity && unitPrices[index] > 0
  );
  const quantityMax = bounds.map(({ min, max, step }, index) => {
    const positivePrice = unitPrices[index] > 0;
    if (max !== Infinity && (extensions[index]?.some(value => value < 0)
      || (objective === 'maximize' && positivePrice))) {
      return max;
    }

    // Beyond this quantity, further units cannot help meet any of the lower bounds.
    const demand = requestedUsage.reduce((needed, threshold, usage) => {
      const extension = extensions[index][usage];
      return extension > 0 ? Math.max(needed, (threshold - minimumQuota[usage]) / extension) : needed;
    }, Math.max(1, min));
    const priceDemand = positivePrice ? (minimumCost - minimumPlanPrice) / unitPrices[index] : 0;
    return Math.min(max, Math.ceil(Math.max(demand, priceDemand) / step) * step);
  });

  const chunks = [
    { left: DZNKeywords.AddOnQuantityMin, value: bounds.map(({ min }) => min) },
    { left: DZNKeywords.AddOnQuantityMax, value: quantityMax },
    { left: DZNKeywords.AddOnQuantityStep, value: bounds.map(({ step }) => step) },
    { left: DZNKeywords.PlanPricesInCents, value: planPrices },
    { left: DZNKeywords.AddOnPricesInCents, value: unitPrices },
    { left: DZNKeywords.MinPriceInCents, value: minimumCost },
    { left: DZNKeywords.MaxPriceInCents, value: maximumCost === Infinity ? -1 : maximumCost },
    { left: DZNKeywords.MaxSubscriptionSize, value: remainingSlots === Infinity ? -1 : Math.floor(maxSubscriptionSize) },
    { left: DZNKeywords.RequestedFeatures, value: Object.values(pricing.features).map(
      ({ name }) => Number(filters.features?.includes(name) ?? false)
    ) },
    { left: DZNKeywords.RequestedUsageLimits, value: requestedUsage },
  ];

  return {
    filtersDzn: generateChunkBlock(chunks.map(({ left, value }) => ({ left, value: JSON.stringify(value) }))),
    unboundedDzn: unboundedCostAddOns.some(Boolean) ? generateChunk({
      left: DZNKeywords.UnboundedCostAddOns,
      value: JSON.stringify(unboundedCostAddOns),
    }) : undefined,
  };
}
