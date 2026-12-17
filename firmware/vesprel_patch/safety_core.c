// Vesprel Patch safety core. Keep in step with shared/rules.js.
#include "safety_core.h"

static lp_decision_t lp_off(lp_reason_t reason) {
  lp_decision_t d = { false, false, true, reason };
  return d;
}

lp_decision_t lp_evaluate(const lp_inputs_t *in, lp_latch_t *latch) {
  bool sensor_fault = !in->skin_ok || !in->element_ok ||
                      in->skin_c100 < LP_SKIN_MIN_PLAUSIBLE || in->skin_c100 > LP_SKIN_MAX_PLAUSIBLE ||
                      in->element_c100 < LP_ELEMENT_MIN_PLAUSIBLE || in->element_c100 > LP_ELEMENT_MAX_PLAUSIBLE;
  if (sensor_fault) return lp_off(LP_SENSOR_FAULT);

  if (in->skin_c100 >= LP_SKIN_CUTOFF_C100) latch->skin = true;
  if (in->element_c100 >= LP_ELEMENT_CUTOFF_C100) latch->element = true;

  if (!in->link) return lp_off(LP_LINK_LOST);
  if (in->charging) return lp_off(LP_CHARGING);
  if (in->battery_pct <= LP_LOW_BATTERY_PCT) return lp_off(LP_LOW_BATTERY);
  if (in->elapsed_s >= in->limit_s) return lp_off(LP_TIME_LIMIT);

  lp_decision_t d;
  d.heat_allowed = in->heat_level > 0 && !latch->skin && !latch->element;
  d.tens_allowed = in->tens_level > 0 && in->contact;
  d.stop = false;
  if (latch->skin) d.reason = LP_SKIN_OVERTEMP;
  else if (latch->element) d.reason = LP_ELEMENT_OVERTEMP;
  else if (in->tens_level > 0 && !in->contact) d.reason = LP_NO_CONTACT;
  else d.reason = LP_OK;
  return d;
}

lp_command_t lp_clamp_command(uint8_t heat, uint8_t mode, uint8_t level, uint16_t minutes) {
  lp_command_t c = { false, heat, mode, level, minutes, false };
  if (c.heat > LP_MAX_HEAT) { c.heat = LP_MAX_HEAT; c.clamped = true; }
  if (c.mode > LP_MAX_MODE) { c.mode = 0; c.level = 0; c.clamped = true; }
  if (c.level > LP_MAX_TENS) { c.level = LP_MAX_TENS; c.clamped = true; }
  if (c.mode == 0 && c.level != 0) { c.level = 0; c.clamped = true; }
  if (c.level == 0 && c.mode != 0) { c.mode = 0; c.clamped = true; }
  if (c.minutes > LP_MAX_MINUTES) { c.minutes = LP_MAX_MINUTES; c.clamped = true; }
  if (c.heat == 3 && c.minutes > LP_MAX_MINUTES_LEVEL3) { c.minutes = LP_MAX_MINUTES_LEVEL3; c.clamped = true; }
  c.valid = c.minutes >= 1 && (c.heat > 0 || c.mode > 0);
  return c;
}
