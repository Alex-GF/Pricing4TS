include "./subscription-constraints.mzn";

array[ADDONS] of var int: addon_quantities = selected_addons;

constraint forall(u in USAGE_LIMITS)(
  subscription_usage_limits[u] <= unlimited /\ usage_limits_included_in_selected_addons[u] <= unlimited
);
