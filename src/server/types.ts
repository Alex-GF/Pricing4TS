export type { FeatureStatus, ExtendedFeatureStatus } from './utils/pricing-evaluator';
export type { PricingAnalytics, AnalyticsOptions } from './services/pricing.service';

export interface CspSolution {
  selected_plan: number;
  selected_addons: number[];
  addon_quantities?: number[];
  subscription_features: number[];
  subscription_usage_limits: number[];
  subscription_cost: number;
  subscription_cost_cents?: number;
  features_included_in_selected_addons: number[];
  usage_limits_included_in_selected_addons: number[];
}

export interface OptimizationFilters {
  features?: string[];
  usageLimits?: Record<string, number> | Record<string, number>[];
  minPrice?: number;
  maxPrice?: number;
  maxSubscriptionSize?: number;
}

export type OptimizationObjective = 'minimize' | 'maximize';

export interface OptimalSubscription {
  subscription: {
    plan?: string;
    addOns: string[];
    addOnQuantities: Record<string, number>;
    features: string[];
    usageLimits: Record<string, number>[];
  };
  cost: number | null;
}
