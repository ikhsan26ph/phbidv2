import { test, expect } from '@playwright/test';
import { REHEARSAL_SCENARIOS } from '../../src/scenarios/rehearsal-catalog';
import { IMPLEMENTATIONS } from '../../src/scenarios/rehearsal-impl';

test('catalog contains exactly the 29 scenarios of the guide, numbered 1..29', () => {
  expect(REHEARSAL_SCENARIOS).toHaveLength(29);
  expect(REHEARSAL_SCENARIOS.map((s) => s.docNo)).toEqual(Array.from({ length: 29 }, (_, i) => i + 1));
  expect(new Set(REHEARSAL_SCENARIOS.map((s) => s.id)).size).toBe(29);
  for (const s of REHEARSAL_SCENARIOS) expect(s.id).toBe(`RH-${String(s.docNo).padStart(2, '0')}`);
});

test('every scenario has the mandatory fields', () => {
  for (const s of REHEARSAL_SCENARIOS) {
    expect(s.name, s.id).toBeTruthy();
    expect(s.module, s.id).toBeTruthy();
    expect(s.steps, s.id).toBeTruthy();
    expect(s.expectedResult, s.id).toBeTruthy();
    expect(s.roles.length, s.id).toBeGreaterThan(0);
    expect(s.layers.length, s.id).toBeGreaterThan(0);
    expect(s.readOnlyNotes, s.id).toBeTruthy();
  }
});

test('mutating scenarios are separated and marked not feasible under read-only', () => {
  const mutating = REHEARSAL_SCENARIOS.filter((s) => s.readOnly === 'REQUIRES_MUTATION').map((s) => s.docNo);
  expect(mutating).toEqual([3, 4, 10, 17, 18, 19, 20, 26, 29]);
  for (const s of REHEARSAL_SCENARIOS.filter((x) => x.readOnly === 'REQUIRES_MUTATION')) {
    expect(s.automationFeasibility, s.id).toBe('NOT_FEASIBLE_READ_ONLY');
  }
});

test('implemented flag matches the registered implementations and never covers mutating/conditional scenarios', () => {
  const flagged = REHEARSAL_SCENARIOS.filter((s) => s.implemented).map((s) => s.id).sort();
  expect(flagged).toEqual(Object.keys(IMPLEMENTATIONS).sort());
  for (const s of REHEARSAL_SCENARIOS.filter((x) => x.implemented)) expect(s.readOnly, s.id).toBe('READ_ONLY');
});
