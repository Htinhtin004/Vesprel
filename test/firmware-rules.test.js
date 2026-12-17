import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { evaluate, clampCommand } from '../shared/rules.js';

const lines = readFileSync(new URL('../firmware/test/safety_vectors.txt', import.meta.url), 'utf8').split('\n').filter((l) => /^[EC] /.test(l));

test('safety vectors exist for both rule types', () => {
  assert.ok(lines.filter((l) => l[0] === 'E').length >= 20);
  assert.ok(lines.filter((l) => l[0] === 'C').length >= 8);
});

for (const line of lines) {
  test(`vector: ${line}`, () => {
    const [lhs, rhs] = line.slice(2).split('|').map((s) => s.trim().split(/\s+/).map(Number));
    if (line[0] === 'E') {
      const [skin, element, skinOk, elementOk, contact, link, charging, battery, elapsed, limit, heat, tens, latchSkin, latchElement] = lhs;
      const d = evaluate({ skin, element, skinOk: !!skinOk, elementOk: !!elementOk, contact: !!contact, link: !!link, charging: !!charging, battery, elapsed, limit, heat, tens, latchSkin: !!latchSkin, latchElement: !!latchElement });
      assert.deepEqual([+d.heatAllowed, +d.tensAllowed, +d.stop, d.reason, +d.latchSkin, +d.latchElement], rhs);
    } else {
      const [heat, mode, level, minutes] = lhs;
      const c = clampCommand({ heat, mode, level, minutes });
      assert.deepEqual([+c.valid, c.heat, c.mode, c.level, c.minutes, +c.clamped], rhs);
    }
  });
}
