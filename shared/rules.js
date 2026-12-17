// The patch's own safety rules. This file is a line-for-line mirror of
// firmware/vesprel_patch/safety_core.c. Both are run against the same test
// vectors (firmware/test/safety_vectors.txt): `npm test` runs the JS side and
// `npm run test:firmware` compiles and runs the C side with gcc.
//
// Temperatures are integers in hundredths of a degree (3900 = 39.00 °C), the
// way the firmware stores them.

export const LIMITS = Object.freeze({
  SKIN_CUTOFF: 4200,       // 42.00 °C skin → heat off (latched)
  ELEMENT_CUTOFF: 5000,    // 50.00 °C heater element → heat off (latched)
  FUSE: 4500,              // 45 °C thermal fuse on the skin side of the stack (hardware, simulator only)
  SKIN_MIN_PLAUSIBLE: 1500,
  SKIN_MAX_PLAUSIBLE: 6000,
  ELEMENT_MIN_PLAUSIBLE: 0,
  ELEMENT_MAX_PLAUSIBLE: 12000,
  MAX_MINUTES: 60,
  MAX_MINUTES_LEVEL3: 20,
  MAX_HEAT: 3,
  MAX_MODE: 2,
  MAX_TENS: 10,
  LOW_BATTERY_PCT: 5,
});

export const REASON = Object.freeze({
  OK: 0, SENSOR_FAULT: 1, LINK_LOST: 2, CHARGING: 3, LOW_BATTERY: 4, TIME_LIMIT: 5,
  SKIN_OVERTEMP: 6, ELEMENT_OVERTEMP: 7, NO_CONTACT: 8,
});

export const REASON_TEXT = Object.freeze({
  0: 'Running normally',
  1: 'A temperature sensor is missing or reading impossible values. Everything is off.',
  2: 'Bluetooth link lost. Everything is off.',
  3: 'The patch is charging. Therapy is blocked while charging.',
  4: 'Battery at 5 %. Everything is off.',
  5: 'Session time limit reached.',
  6: 'Skin reached 42 °C. Heat is off for the rest of this session.',
  7: 'Heater element reached 50 °C. Heat is off for the rest of this session.',
  8: 'TENS paused: the pads are not touching the skin.',
});

/** Clamp a START command to the firmware's limits. */
export function clampCommand({ heat, mode, level, minutes }) {
  let h = heat, m = mode, l = level, min = minutes, clamped = false;
  if (h > LIMITS.MAX_HEAT) { h = LIMITS.MAX_HEAT; clamped = true; }
  if (m > LIMITS.MAX_MODE) { m = 0; l = 0; clamped = true; }
  if (l > LIMITS.MAX_TENS) { l = LIMITS.MAX_TENS; clamped = true; }
  if (m === 0 && l !== 0) { l = 0; clamped = true; }
  if (l === 0 && m !== 0) { m = 0; clamped = true; }
  if (min > LIMITS.MAX_MINUTES) { min = LIMITS.MAX_MINUTES; clamped = true; }
  if (h === 3 && min > LIMITS.MAX_MINUTES_LEVEL3) { min = LIMITS.MAX_MINUTES_LEVEL3; clamped = true; }
  const valid = min >= 1 && (h > 0 || m > 0);
  return { valid, heat: h, mode: m, level: l, minutes: min, clamped };
}

/**
 * Evaluate the rules for one control tick.
 * @param {object} i  { skin, element, skinOk, elementOk, contact, link, charging, battery,
 *                      elapsed, limit, heat, tens, latchSkin, latchElement }
 * @returns {{heatAllowed:boolean, tensAllowed:boolean, stop:boolean, reason:number, latchSkin:boolean, latchElement:boolean}}
 */
export function evaluate(i) {
  let latchSkin = !!i.latchSkin, latchElement = !!i.latchElement;
  const sensorFault = !i.skinOk || !i.elementOk
    || i.skin < LIMITS.SKIN_MIN_PLAUSIBLE || i.skin > LIMITS.SKIN_MAX_PLAUSIBLE
    || i.element < LIMITS.ELEMENT_MIN_PLAUSIBLE || i.element > LIMITS.ELEMENT_MAX_PLAUSIBLE;
  const off = (reason) => ({ heatAllowed: false, tensAllowed: false, stop: true, reason, latchSkin, latchElement });
  if (sensorFault) return off(REASON.SENSOR_FAULT);
  if (i.skin >= LIMITS.SKIN_CUTOFF) latchSkin = true;
  if (i.element >= LIMITS.ELEMENT_CUTOFF) latchElement = true;
  if (!i.link) return off(REASON.LINK_LOST);
  if (i.charging) return off(REASON.CHARGING);
  if (i.battery <= LIMITS.LOW_BATTERY_PCT) return off(REASON.LOW_BATTERY);
  if (i.elapsed >= i.limit) return off(REASON.TIME_LIMIT);
  const heatAllowed = i.heat > 0 && !latchSkin && !latchElement;
  const tensAllowed = i.tens > 0 && !!i.contact;
  let reason = REASON.OK;
  if (latchSkin) reason = REASON.SKIN_OVERTEMP;
  else if (latchElement) reason = REASON.ELEMENT_OVERTEMP;
  else if (i.tens > 0 && !i.contact) reason = REASON.NO_CONTACT;
  return { heatAllowed, tensAllowed, stop: false, reason, latchSkin, latchElement };
}
