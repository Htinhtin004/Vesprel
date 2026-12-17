// Check 1 of 2: the server-side safety gate. Runs before any START command is
// issued. Check 2 is the patch firmware (shared/rules.js / safety_core.c),
// which clamps time and intensity and owns the temperature cut-offs whatever
// it receives.
//
// Contraindications follow standard TENS and heat-therapy labelling
// (e.g. FDA guidance for OTC TENS devices; NHS/NICE patient information):
//  - TENS must not be used with a pacemaker or other implanted electronic device
//  - TENS on the abdomen is avoided in (possible) pregnancy
//  - TENS with epilepsy only with a doctor's clearance
//  - Heat needs normal skin sensation (risk of low-temperature burns)

import { PROGRAMME_BY_ID } from './relieflearn.js';
import { encodeStart, toHex } from './protocol.js';

export const HEALTH_QUESTIONS = Object.freeze([
  { id: 'pacemaker', label: 'I have a pacemaker, defibrillator or other implanted electronic device', blocks: 'tens' },
  { id: 'pregnancyPossible', label: 'I am or might be pregnant', blocks: 'tens' },
  { id: 'epilepsy', label: 'I have epilepsy', blocks: 'tens', unless: 'epilepsyCleared' },
  { id: 'epilepsyCleared', label: 'A doctor has cleared me to use TENS', dependsOn: 'epilepsy' },
  { id: 'reducedSensation', label: 'I have reduced feeling in the skin of my belly or back (e.g. diabetic neuropathy)', limits: 'heat' },
  { id: 'skinIrritation', label: 'The skin where I wear the patch is broken, sunburnt or irritated today', blocks: 'all' },
]);

/**
 * @param {object} profile  { health: {...}, sleepMode: boolean }
 * @param {string} programmeId
 * @param {object} [opts] { minutes?: number, tensLevel?: number }
 * @returns {{allowed:boolean, programme:object|null, command:object|null, hex:string|null, blocked:string[], warnings:string[], adjusted:string[]}}
 */
export function checkTherapy(profile, programmeId, opts = {}) {
  const h = profile?.health ?? {};
  const base = PROGRAMME_BY_ID[programmeId];
  const blocked = [], warnings = [], adjusted = [];
  if (!base) return { allowed: false, programme: null, command: null, hex: null, blocked: ['Unknown programme'], warnings, adjusted };

  let heat = base.heat, mode = base.mode, level = base.level, minutes = base.minutes;
  if (Number.isInteger(opts.tensLevel) && mode > 0) level = Math.max(1, Math.min(10, opts.tensLevel));
  if (Number.isInteger(opts.minutes)) minutes = Math.max(5, Math.min(60, opts.minutes));

  if (profile?.sleepMode) blocked.push('Sleep mode is on. Vesprel never runs therapy while you sleep.');
  if (h.skinIrritation) blocked.push('Skin at the patch site is broken or irritated. Let it heal or use the other placement.');

  const tensReasons = [];
  if (h.pacemaker) tensReasons.push('an implanted electronic device');
  if (h.pregnancyPossible) tensReasons.push('possible pregnancy');
  if (h.epilepsy && !h.epilepsyCleared) tensReasons.push('epilepsy without a doctor’s clearance');
  if (mode > 0 && tensReasons.length) {
    if (heat > 0) {
      mode = 0; level = 0;
      adjusted.push(`TENS removed because of ${tensReasons.join(' and ')}. Heat only.`);
    } else blocked.push(`TENS is not allowed with ${tensReasons.join(' and ')}.`);
  }
  if (h.reducedSensation && heat > 1) {
    heat = 1;
    adjusted.push('Heat limited to 38 °C because of reduced skin sensation.');
    warnings.push('Check your skin every 10 minutes; you may not feel heat building up.');
  }
  if (heat === 3 && minutes > 20) { minutes = 20; adjusted.push('Deep Heat is limited to 20 minutes.'); }
  if (heat > 0) warnings.push('Do not sleep or lie on the patch while heat is on.');

  if (blocked.length) return { allowed: false, programme: base, command: null, hex: null, blocked, warnings, adjusted };
  const command = { heat, mode, level, minutes };
  return { allowed: true, programme: base, command, hex: toHex(encodeStart(command)), blocked, warnings, adjusted };
}

/** Programme ids that can run at least partly for this profile. */
export function allowedProgrammes(profile, ids) {
  return ids.filter((id) => {
    const r = checkTherapy(profile, id);
    // a programme whose TENS was stripped is treated as a different (heat-only) programme → exclude
    return r.allowed && !r.adjusted.some((a) => a.startsWith('TENS removed'));
  });
}
