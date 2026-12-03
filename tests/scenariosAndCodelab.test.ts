import { describe, expect, it } from 'vitest';
import { QNX_MED_CODELAB } from '../shared/codelab';
import { runSafetyKernel } from '../shared/safetyKernel';
import {
  applyFaultInjection,
  CLINICAL_SCENARIOS,
  getScenarioById,
} from '../shared/scenarios';

describe('Clinical Scenarios & Fault Injection Sandbox', () => {
  it('defines 4 distinct clinical scenarios with 32 ticks each', () => {
    expect(CLINICAL_SCENARIOS).toHaveLength(4);
    for (const scenario of CLINICAL_SCENARIOS) {
      expect(scenario.frames).toHaveLength(32);
      expect(scenario.id.length).toBeGreaterThan(0);
      expect(scenario.qnxMechanism.length).toBeGreaterThan(0);
    }
  });

  it('verifies Nominal ICU Infusion stays NOMINAL with 0 clamp trips', () => {
    const s = getScenarioById('nominal-icu-infusion');
    const r = runSafetyKernel(s.id, s.title, s.frames, {}, s.actuatorMode);
    expect(r.finalState).toBe('NOMINAL');
    expect(r.clampEngaged).toBe(false);
    expect(r.voterDisagreements).toBe(0);
    expect(r.crcErrors).toBe(0);
    expect(r.missedKicks).toBe(0);
    expect(r.maxJitterUs).toBeLessThanOrEqual(250);
    expect(r.hazards.every((h) => h.status === 'PASS')).toBe(true);
  });

  it('verifies Timer Jitter Overrun clamps cleanly on deadline breach', () => {
    const s = getScenarioById('timer-jitter-overrun');
    const r = runSafetyKernel(s.id, s.title, s.frames, {}, s.actuatorMode);
    expect(r.maxJitterUs).toBeGreaterThan(400);
    expect(r.clampEngaged).toBe(true);
    expect(['SAFE_HOLD_CLAMPED', 'FAULT_LOCKOUT']).toContain(r.finalState);
    expect(r.transitions.some((t) => t.to === 'DEGRADED')).toBe(true);
    expect(r.transitions.some((t) => t.to === 'SAFE_HOLD_CLAMPED')).toBe(true);
  });

  it('verifies Sensor A/B Voter Divergence catches occlusion and locks out', () => {
    const s = getScenarioById('sensor-voter-divergence');
    const r = runSafetyKernel(s.id, s.title, s.frames, {}, s.actuatorMode);
    expect(r.voterDisagreements).toBeGreaterThan(0);
    expect(r.clampEngaged).toBe(true);
    expect(r.finalState).toBe('FAULT_LOCKOUT');
  });

  it('verifies Watchdog Starvation trips procnto clamp when kick > 12ms', () => {
    const s = getScenarioById('watchdog-starvation');
    const r = runSafetyKernel(s.id, s.title, s.frames, {}, s.actuatorMode);
    expect(r.missedKicks).toBeGreaterThan(0);
    expect(r.clampEngaged).toBe(true);
    expect(r.finalState).toBe('FAULT_LOCKOUT');
  });

  it('applies jitter_400us fault injection onto Nominal scenario', () => {
    const s = getScenarioById('nominal-icu-infusion');
    const injected = applyFaultInjection(s.frames, 'jitter_400us', 16);
    const r = runSafetyKernel(s.id, s.title, injected, {}, s.actuatorMode);
    expect(r.maxJitterUs).toBeGreaterThanOrEqual(405);
    expect(r.clampEngaged).toBe(true);
  });

  it('applies diverge_sensor_b fault injection onto Nominal scenario', () => {
    const s = getScenarioById('nominal-icu-infusion');
    const injected = applyFaultInjection(s.frames, 'diverge_sensor_b', 16);
    const r = runSafetyKernel(s.id, s.title, injected, {}, s.actuatorMode);
    expect(r.voterDisagreements).toBeGreaterThan(0);
    expect(r.clampEngaged).toBe(true);
  });

  it('applies starve_watchdog fault injection onto Nominal scenario', () => {
    const s = getScenarioById('nominal-icu-infusion');
    const injected = applyFaultInjection(s.frames, 'starve_watchdog', 16);
    const r = runSafetyKernel(s.id, s.title, injected, {}, s.actuatorMode);
    expect(r.missedKicks).toBeGreaterThan(0);
    expect(r.clampEngaged).toBe(true);
  });

  it('applies corrupt_crc fault injection onto Nominal scenario', () => {
    const s = getScenarioById('nominal-icu-infusion');
    const injected = applyFaultInjection(s.frames, 'corrupt_crc', 16);
    const r = runSafetyKernel(s.id, s.title, injected, {}, s.actuatorMode);
    expect(r.crcErrors).toBe(4);
    expect(r.finalState).toBe('FAULT_LOCKOUT');
  });

  it('falls back to first scenario for unknown ID', () => {
    const fallback = getScenarioById('non-existent-id');
    expect(fallback.id).toBe('nominal-icu-infusion');
  });
});

describe('QNX Medical RTOS Codelab (5 Modules)', () => {
  it('provides exactly 5 sequential codelab modules', () => {
    expect(QNX_MED_CODELAB).toHaveLength(5);
    expect(QNX_MED_CODELAB.map((m) => m.stepNumber)).toEqual([1, 2, 3, 4, 5]);
  });

  it('every codelab module has non-empty C snippet, verification note, and valid quiz index', () => {
    for (const mod of QNX_MED_CODELAB) {
      expect(mod.cSnippet.trim().length).toBeGreaterThan(20);
      expect(mod.verificationNote.trim().length).toBeGreaterThan(10);
      expect(mod.checkQuestion.options.length).toBeGreaterThanOrEqual(3);
      expect(mod.checkQuestion.correctIndex).toBeGreaterThanOrEqual(0);
      expect(mod.checkQuestion.correctIndex).toBeLessThan(mod.checkQuestion.options.length);
    }
  });
});
