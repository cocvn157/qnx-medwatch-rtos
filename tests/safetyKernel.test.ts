import { describe, expect, it } from 'vitest';
import {
  computeCrc16Ccitt,
  DEFAULT_CLOCK_CONFIG,
  evaluateVoter2of2,
  exportAuditReportJson,
  exportAuditReportMarkdown,
  formatCrc16,
  QNX_PULSE_CODES,
  runSafetyKernel,
  serializeFrameBytes,
  type SensorFrameInput,
} from '../shared/safetyKernel';

function makeFrame(
  tick: number,
  overrides: Partial<SensorFrameInput> = {}
): SensorFrameInput {
  return {
    tick,
    timestampUs: tick * 10_000,
    jitterUs: 45,
    channelAAdcMlHr: 120.0,
    channelBEncoderMlHr: 120.2,
    actuatorTargetMlHr: 120.0,
    loggerCpuStarvationUs: 0,
    crcCorrupted: false,
    pulseCode: QNX_PULSE_CODES.TIMER_TICK,
    ...overrides,
  };
}

describe('CRC-16/CCITT-FALSE & Frame Serialization', () => {
  it('matches standard CRC-16/CCITT-FALSE test vector for "123456789"', () => {
    const bytes = Array.from('123456789').map((c) => c.charCodeAt(0));
    expect(computeCrc16Ccitt(bytes)).toBe(0x29b1);
    expect(formatCrc16(0x29b1)).toBe('0x29B1');
  });

  it('produces deterministic 8-byte serialized frames', () => {
    const f = makeFrame(12, { jitterUs: 180, channelAAdcMlHr: 120.5, channelBEncoderMlHr: 120.4 });
    const b1 = serializeFrameBytes(f);
    const b2 = serializeFrameBytes(f);
    expect(b1).toHaveLength(8);
    expect(b1).toEqual(b2);
  });

  it('detects single-bit frame modification via CRC-16', () => {
    const b1 = serializeFrameBytes(makeFrame(1));
    const b2 = [...b1];
    b2[3] ^= 0x01;
    expect(computeCrc16Ccitt(b1)).not.toBe(computeCrc16Ccitt(b2));
  });

  it('formats CRC values with 4 uppercase hex digits', () => {
    expect(formatCrc16(0x00ab)).toBe('0x00AB');
    expect(formatCrc16(0xffff)).toBe('0xFFFF');
  });
});

describe('Dual-Channel 2-of-2 Voter', () => {
  it('agrees when delta is within 3.5% tolerance', () => {
    const res = evaluateVoter2of2(100, 97, 3.5);
    expect(res.agreed).toBe(true);
    expect(res.deltaPct).toBe(3);
    expect(res.votedValue).toBe(98.5);
  });

  it('disagrees when delta exceeds 3.5% tolerance', () => {
    const res = evaluateVoter2of2(100, 95, 3.5);
    expect(res.agreed).toBe(false);
    expect(res.deltaPct).toBe(5);
  });

  it('handles zero-flow baseline safely without NaN', () => {
    const res = evaluateVoter2of2(0, 0, 3.5);
    expect(res.agreed).toBe(true);
    expect(res.deltaPct).toBe(0);
    expect(res.votedValue).toBe(0);
  });

  it('detects symmetric divergence in either channel direction', () => {
    const aHigh = evaluateVoter2of2(120, 100, 3.5);
    const bHigh = evaluateVoter2of2(100, 120, 3.5);
    expect(aHigh.agreed).toBe(false);
    expect(bHigh.agreed).toBe(false);
    expect(aHigh.deltaPct).toBe(bHigh.deltaPct);
  });
});

describe('QNX Medical Watchdog State Machine', () => {
  it('transitions ARMED -> NOMINAL on clean first tick', () => {
    const frames = [makeFrame(0), makeFrame(1), makeFrame(2)];
    const report = runSafetyKernel('clean', 'Clean Run', frames);
    expect(report.finalState).toBe('NOMINAL');
    expect(report.clampEngaged).toBe(false);
    expect(report.transitions).toHaveLength(1);
    expect(report.transitions[0].from).toBe('ARMED');
    expect(report.transitions[0].to).toBe('NOMINAL');
  });

  it('enters DEGRADED on a single mild jitter advisory and recovers to NOMINAL', () => {
    const frames = [
      makeFrame(0, { jitterUs: 50 }),
      makeFrame(1, { jitterUs: 270 }), // > 250 us, < 350 us severe
      makeFrame(2, { jitterUs: 60 }),
    ];
    const report = runSafetyKernel('recover', 'Recoverable Advisory', frames);
    expect(report.finalState).toBe('NOMINAL');
    expect(report.clampEngaged).toBe(false);
    expect(report.transitions.map((t) => t.to)).toEqual(['NOMINAL', 'DEGRADED', 'NOMINAL']);
  });

  it('clamps immediately to SAFE_HOLD_CLAMPED on two consecutive jitter warnings', () => {
    const frames = [
      makeFrame(0, { jitterUs: 50 }),
      makeFrame(1, { jitterUs: 270 }),
      makeFrame(2, { jitterUs: 280 }),
      makeFrame(3, { jitterUs: 40 }),
    ];
    const report = runSafetyKernel('consec-jitter', 'Consecutive Jitter', frames);
    expect(report.finalState).toBe('SAFE_HOLD_CLAMPED');
    expect(report.clampEngaged).toBe(true);
    expect(report.samples[2].flowOutputMlHr).toBe(0);
    expect(report.samples[3].flowOutputMlHr).toBe(0);
  });

  it('clamps immediately on single severe jitter overrun >= 350 us', () => {
    const frames = [makeFrame(0, { jitterUs: 40 }), makeFrame(1, { jitterUs: 400 })];
    const report = runSafetyKernel('severe-jitter', 'Severe Jitter', frames);
    expect(report.finalState).toBe('SAFE_HOLD_CLAMPED');
    expect(report.clampEngaged).toBe(true);
    expect(report.maxJitterUs).toBe(400);
    expect(report.timeToSafeHoldUs).toBe(400);
  });

  it('escalates from SAFE_HOLD_CLAMPED to FAULT_LOCKOUT after 3 critical fault ticks', () => {
    const frames = [
      makeFrame(0),
      makeFrame(1, { crcCorrupted: true }),
      makeFrame(2, { crcCorrupted: true }),
      makeFrame(3, { crcCorrupted: true }),
      makeFrame(4),
    ];
    const report = runSafetyKernel('crc-lockout', 'CRC Lockout', frames);
    expect(report.crcErrors).toBe(3);
    expect(report.finalState).toBe('FAULT_LOCKOUT');
    expect(report.clampEngaged).toBe(true);
    expect(report.samples[4].state).toBe('FAULT_LOCKOUT');
    expect(report.samples[4].flowOutputMlHr).toBe(0);
  });

  it('clamps on 2-of-2 voter divergence and records IEC-62304-H2', () => {
    const frames = [
      makeFrame(0),
      makeFrame(1, { channelAAdcMlHr: 120, channelBEncoderMlHr: 92 }),
    ];
    const report = runSafetyKernel('voter-trip', 'Voter Trip', frames);
    expect(report.voterDisagreements).toBe(1);
    expect(report.clampEngaged).toBe(true);
    expect(report.samples[1].iecHazardId).toBe('IEC-62304-H2');
    const h2 = report.hazards.find((h) => h.id === 'IEC-62304-H2');
    expect(h2?.status).toBe('MITIGATED');
    expect(h2?.clampVerified).toBe(true);
  });

  it('clamps and latches FAULT_LOCKOUT on severe watchdog starvation', () => {
    const frames = [
      makeFrame(0),
      makeFrame(1, { loggerCpuStarvationUs: 12_500 }),
    ];
    const report = runSafetyKernel('wdog-starve', 'Watchdog Starve', frames);
    expect(report.missedKicks).toBe(1);
    expect(report.finalState).toBe('FAULT_LOCKOUT');
    expect(report.clampEngaged).toBe(true);
    const h4 = report.hazards.find((h) => h.id === 'IEC-62304-H4');
    expect(h4?.status).toBe('MITIGATED');
  });

  it('computes accurate jitter statistics (max, p99, mean)', () => {
    const frames = Array.from({ length: 10 }, (_, idx) =>
      makeFrame(idx, { jitterUs: (idx + 1) * 20 })
    );
    const report = runSafetyKernel('stats', 'Stats', frames);
    expect(report.maxJitterUs).toBe(200);
    expect(report.meanJitterUs).toBe(110);
    expect(report.p99JitterUs).toBe(200);
    expect(report.totalTicks).toBe(10);
  });

  it('respects custom ClockConfig overrides', () => {
    const frames = [makeFrame(0, { jitterUs: 180 }), makeFrame(1, { jitterUs: 180 })];
    const report = runSafetyKernel('strict-budget', 'Strict Budget', frames, {
      jitterBudgetUs: 100,
    });
    expect(report.clockConfig.jitterBudgetUs).toBe(100);
    expect(report.clampEngaged).toBe(true);
    expect(report.finalState).toBe('SAFE_HOLD_CLAMPED');
  });

  it('defaults to DEFAULT_CLOCK_CONFIG when overrides omitted', () => {
    const report = runSafetyKernel('defaults', 'Defaults', [makeFrame(0)]);
    expect(report.clockConfig).toEqual(DEFAULT_CLOCK_CONFIG);
  });

  it('exports Markdown and JSON audit reports containing all hazard rows', () => {
    const report = runSafetyKernel('export', 'Export Test', [makeFrame(0), makeFrame(1)]);
    const md = exportAuditReportMarkdown(report);
    const json = exportAuditReportJson(report);
    expect(md).toContain('# QnxMedWatch IEC 62304 Safety Audit Report');
    expect(md).toContain('IEC-62304-H1');
    expect(md).toContain('IEC-62304-H5');
    const parsed = JSON.parse(json);
    expect(parsed.scenarioId).toBe('export');
    expect(parsed.hazards).toHaveLength(5);
  });
});
