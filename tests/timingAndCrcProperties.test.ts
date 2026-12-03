import { describe, expect, it } from 'vitest';
import {
  computeCrc16Ccitt,
  exportAuditReportJson,
  exportAuditReportMarkdown,
  QNX_PULSE_CODES,
  runSafetyKernel,
  serializeFrameBytes,
  type SensorFrameInput,
} from '../shared/safetyKernel';
import { CLINICAL_SCENARIOS } from '../shared/scenarios';

function frame(tick: number, overrides: Partial<SensorFrameInput> = {}): SensorFrameInput {
  return {
    tick,
    timestampUs: tick * 10_000,
    jitterUs: 40,
    channelAAdcMlHr: 100.0,
    channelBEncoderMlHr: 100.0,
    actuatorTargetMlHr: 100.0,
    pulseCode: QNX_PULSE_CODES.TIMER_TICK,
    ...overrides,
  };
}

describe('Boundary & Property Verification for QnxMedWatch Safety Kernel', () => {
  it('handles empty frames list gracefully without throwing', () => {
    const r = runSafetyKernel('empty', 'Empty', []);
    expect(r.totalTicks).toBe(0);
    expect(r.finalState).toBe('ARMED');
    expect(r.clampEngaged).toBe(false);
    expect(r.meanJitterUs).toBe(0);
    expect(r.p99JitterUs).toBe(0);
  });

  it('treats exact 250 us jitter as within budget (NOMINAL)', () => {
    const r = runSafetyKernel('exact-250', 'Exact 250', [
      frame(0, { jitterUs: 250 }),
      frame(1, { jitterUs: 250 }),
    ]);
    expect(r.finalState).toBe('NOMINAL');
    expect(r.clampEngaged).toBe(false);
  });

  it('treats 251 us jitter as DEGRADED advisory on first tick', () => {
    const r = runSafetyKernel('warn-251', 'Warn 251', [
      frame(0, { jitterUs: 40 }),
      frame(1, { jitterUs: 251 }),
    ]);
    expect(r.finalState).toBe('DEGRADED');
    expect(r.clampEngaged).toBe(false);
  });

  it('treats exact 350 us jitter (1.4x of 250 us) as immediate severe overrun clamp', () => {
    const r = runSafetyKernel('severe-350', 'Severe 350', [
      frame(0, { jitterUs: 40 }),
      frame(1, { jitterUs: 350 }),
    ]);
    expect(r.finalState).toBe('SAFE_HOLD_CLAMPED');
    expect(r.clampEngaged).toBe(true);
  });

  it('does not recover from SAFE_HOLD_CLAMPED automatically even when subsequent ticks look clean', () => {
    const r = runSafetyKernel('sticky-clamp', 'Sticky Clamp', [
      frame(0, { jitterUs: 40 }),
      frame(1, { jitterUs: 400 }),
      frame(2, { jitterUs: 20 }),
      frame(3, { jitterUs: 20 }),
    ]);
    expect(r.finalState).toBe('SAFE_HOLD_CLAMPED');
    expect(r.clampEngaged).toBe(true);
    expect(r.samples[2].flowOutputMlHr).toBe(0);
    expect(r.samples[3].flowOutputMlHr).toBe(0);
  });

  it('keeps FAULT_LOCKOUT latched across any subsequent valid frames', () => {
    const r = runSafetyKernel('sticky-lockout', 'Sticky Lockout', [
      frame(0),
      frame(1, { loggerCpuStarvationUs: 12_000 }),
      frame(2, { loggerCpuStarvationUs: 0 }),
      frame(3, { loggerCpuStarvationUs: 0 }),
    ]);
    expect(r.finalState).toBe('FAULT_LOCKOUT');
    expect(r.samples[2].state).toBe('FAULT_LOCKOUT');
    expect(r.samples[3].state).toBe('FAULT_LOCKOUT');
  });

  it('triggers voter advisory DEGRADED when delta exceeds 75% of tolerance (2.63%..3.5%)', () => {
    const r = runSafetyKernel('voter-warn', 'Voter Warn', [
      frame(0),
      frame(1, { channelAAdcMlHr: 100.0, channelBEncoderMlHr: 97.0 }), // 3.0% > 2.625%
    ]);
    expect(r.finalState).toBe('DEGRADED');
    expect(r.clampEngaged).toBe(false);
  });

  it('supports tighter 1.0% voterTolerancePct override', () => {
    const r = runSafetyKernel(
      'tight-voter',
      'Tight Voter',
      [frame(0), frame(1, { channelAAdcMlHr: 100.0, channelBEncoderMlHr: 98.5 })],
      { voterTolerancePct: 1.0 }
    );
    expect(r.voterDisagreements).toBe(1);
    expect(r.clampEngaged).toBe(true);
  });

  it('produces unique CRC-16 values for distinct sequential ticks', () => {
    const c0 = computeCrc16Ccitt(serializeFrameBytes(frame(0)));
    const c1 = computeCrc16Ccitt(serializeFrameBytes(frame(1)));
    const c2 = computeCrc16Ccitt(serializeFrameBytes(frame(2)));
    expect(new Set([c0, c1, c2]).size).toBe(3);
  });

  it('verifies all 5 IEC-62304 hazard IDs are emitted in every report', () => {
    for (const s of CLINICAL_SCENARIOS) {
      const r = runSafetyKernel(s.id, s.title, s.frames, {}, s.actuatorMode);
      expect(r.hazards.map((h) => h.id)).toEqual([
        'IEC-62304-H1',
        'IEC-62304-H2',
        'IEC-62304-H3',
        'IEC-62304-H4',
        'IEC-62304-H5',
      ]);
      expect(r.hazards.every((h) => h.clampVerified)).toBe(true);
    }
  });

  it('generates valid Markdown and JSON exports for every clinical scenario', () => {
    for (const s of CLINICAL_SCENARIOS) {
      const r = runSafetyKernel(s.id, s.title, s.frames, {}, s.actuatorMode);
      const md = exportAuditReportMarkdown(r);
      const json = exportAuditReportJson(r);
      expect(md).toContain(s.title);
      expect(JSON.parse(json).finalState).toBe(r.finalState);
    }
  });

  it('tracks transition timestamps monotonically in milliseconds', () => {
    const s = CLINICAL_SCENARIOS[1]; // timer-jitter-overrun
    const r = runSafetyKernel(s.id, s.title, s.frames, {}, s.actuatorMode);
    for (let i = 1; i < r.transitions.length; i++) {
      expect(r.transitions[i].timestampMs).toBeGreaterThanOrEqual(
        r.transitions[i - 1].timestampMs
      );
    }
  });
});
