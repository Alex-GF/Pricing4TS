include "../validation/subscription-constraints.mzn";
include "./requirements.mzn";

array[ADDONS] of int: addon_quantity_min;
array[ADDONS] of int: addon_quantity_max;
array[ADDONS] of int: addon_quantity_step;
array[PLANS] of int: plans_prices_cent;
array[ADDONS] of int: addons_prices_cent;
int: min_price_cents;
int: max_price_cents;
int: max_subscription_size;

array[ADDONS] of var 0..max([0] ++ addon_quantity_max): addon_quantities :: output_array([ADDONS]);

constraint forall(a in ADDONS)(
  addon_quantities[a] <= addon_quantity_max[a] /\
  selected_addons[a] = bool2int(addon_quantities[a] > 0) /\
  (selected_addons[a] = 1 -> addon_quantities[a] >= addon_quantity_min[a]) /\
  addon_quantities[a] mod addon_quantity_step[a] = 0
);

var int: subscription_cost_cents;
var float: subscription_cost;
constraint subscription_cost_cents = (if num_plans > 0 then plans_prices_cent[selected_plan] else 0 endif)
  + sum(a in ADDONS)(addon_quantities[a] * addons_prices_cent[a]);
constraint subscription_cost = int2float(subscription_cost_cents) / 100.0;

constraint subscription_cost_cents >= min_price_cents;
constraint if max_price_cents >= 0 then subscription_cost_cents <= max_price_cents endif;
constraint if max_subscription_size >= 0 then
  bool2int(num_plans > 0) + sum(addon_quantities) <= max_subscription_size
endif;
