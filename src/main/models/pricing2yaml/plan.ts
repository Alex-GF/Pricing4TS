import { calculateOverriddenRow, calculateOverriddenValue } from '../../../server/utils/dzn-exporter/number-utils';
import { Feature } from './feature';
import { UsageLimit } from './usage-limit';

export interface Plan {
  name: string;
  description?: string;
  price: number | string;
  unit: string;
  private: boolean;
  features: { [key: string]: Feature };
  usageLimits?: { [key: string]: UsageLimit };
}

export interface ContainerPlans{
  [key: string]: Plan;
}

export function getPlanNames(plans?: Record<string, Plan>): string[] {
  if (!plans) {
    return [];
  }

  return Object.values(plans).map(plan => plan.name);
}

export function getPlanPrices(plans?: Record<string, Plan>): number[] {
  const prices: number[] = [];
  if (!plans) {
    return prices;
  }

  const planKeys = Object.keys(plans);
  
  for (let i = 0; i < planKeys.length; i++) {
    const price = plans[planKeys[i]].price;
    if (typeof price === 'number') {
      prices.push(price);
    } else if (typeof price === 'string') {
      prices.push(10 * (prices[i - 1] ?? 10));
    }
  }

  return prices;
}

export function calculatePlanFeaturesMatrix(plans: Record<string, Plan>): number[][] {
  const matrix = [];
  for (let plan in plans) {
    const planFeatures = plans[plan].features;
    // MiniZinc's feature matrix represents availability, including legacy numeric features.
    const row = Object.values(planFeatures).map(feature => {
      const value = calculateOverriddenValue(feature);
      return feature.valueType === 'NUMERIC' ? Number(value !== 0) : value;
    });
    matrix.push(row);
  }
  return matrix;
}

export function calculatePlanUsageLimitsMatrix(
  usageLimits: Record<string, UsageLimit>,
  plans: Record<string, Plan>
): number[][] {
  const matrix: number[][] = [];

  if (Object.keys(usageLimits).length === 0) {
    return matrix;
  }

  for (let plan in plans) {
    const usageLimits = plans[plan].usageLimits;
    if (!usageLimits) {
      continue;
    }
    const row: number[] = calculateOverriddenRow(usageLimits);
    matrix.push(row);
  }
  return matrix;
}
