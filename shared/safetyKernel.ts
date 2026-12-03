export type WatchdogState =
  | 'ARMED'
  | 'NOMINAL'
  | 'DEGRADED'
  | 'SAFE_HOLD_CLAMPED'
  | 'FAULT_LOCKOUT';

export type ActuatorMode =
  | 'INFUSION_PUMP'
  | 'VENTILATOR_VALVE'
  | 'SURGICAL_ARM_TORQUE';

export const QNX_PULSE_CODES = {
  TIMER_TICK: 1, // _PULSE_CODE_MINAVAIL + 1
  WATCHDOG_KICK: 2,
  FAULT_CLAMP: 3,
  OPERATOR_RESET: 4,
} as const;

export interface ClockConfig {
  periodUs: number;
  jitterBudgetUs: number;
  watchdogWindowUs: number;
  voterTolerancePct: number;
  crcPolynomial: number;
}

export const DEFAULT_CLOCK_CONFIG: ClockConfig = {
  periodUs: 10_000, // 10 ms deterministic tick (100 Hz)
  jitterBudgetUs: 250, // <= 250 us max allowable release jitter
  watchdogWindowUs: 12_000, // 12 ms hardware watchdog kick window
  voterTolerancePct: 3.5, // <= 3.5% divergence between ADC and optical encoder
  crcPolynomial: 0x1021, // CRC-16/CCITT-FALSE
};

export interface SensorFrameInput {
  tick: number;
  timestampUs: number;
  jitterUs: number;
  channelAAdcMlHr: number;
  channelBEncoderMlHr: number;
  actuatorTargetMlHr?: number;
  loggerCpuStarvationUs?: number;
  crcCorrupted?: boolean;
  pulseCode?: number;
}

export interface TelemetrySample {
  tick: number;
  timestampMs: number;
  jitterUs: number;
  channelAAdcMlHr: number;
  channelBEncoderMlHr: number;
  voterDeltaPct: number;
  voterAgreed: boolean;
  crc16Hex: string;
  crcValid: boolean;
  watchdogKickLatencyUs: number;
  watchdogMissed: boolean;
  state: WatchdogState;
  clampEngaged: boolean;
  flowOutputMlHr: number;
  iecHazardId: string | null;
  reason: string;
}

export interface StateTransition {
  id: number;
  tick: number;
  timestampMs: number;
  from: WatchdogState;
  to: WatchdogState;
  trigger: string;
  mitigationAction: string;
  iecHazardId: string;
}

export interface IecHazardCheck {
  id: string;
  title: string;
  clause: string;
  threshold: string;
  observed: string;
  status: 'PASS' | 'MITIGATED' | 'TRIPPED';
  clampVerified: boolean;
}

export interface KernelSimulationReport {
  scenarioId: string;
  scenarioTitle: string;
  actuatorMode: ActuatorMode;
  finalState: WatchdogState;
  clampEngaged: boolean;
  totalTicks: number;
  maxJitterUs: number;
  p99JitterUs: number;
  meanJitterUs: number;
  voterDisagreements: number;
  crcErrors: number;
  missedKicks: number;
  timeToSafeHoldUs: number | null;
  samples: TelemetrySample[];
  transitions: StateTransition[];
  hazards: IecHazardCheck[];
  clockConfig: ClockConfig;
}

/**
 * Deterministic CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF)
 * used by the QNX pulse frame serializer before passing payloads to the voter FSM.
 */
export function computeCrc16Ccitt(bytes: number[], poly = 0x1021): number {
  let crc = 0xffff;
  for (const rawByte of bytes) {
    const b = rawByte & 0xff;
    crc ^= b << 8;
    for (let bit = 0; bit < 8; bit++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ poly) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc & 0xffff;
}

export function formatCrc16(crc: number): string {
  return `0x${(crc & 0xffff).toString(16).toUpperCase().padStart(4, '0')}`;
}

export function serializeFrameBytes(frame: SensorFrameInput): number[] {
  const tickVal = Math.max(0, Math.round(frame.tick)) & 0xffff;
  const chA = Math.max(0, Math.round(frame.channelAAdcMlHr * 10)) & 0xffff;
  const chB = Math.max(0, Math.round(frame.channelBEncoderMlHr * 10)) & 0xffff;
  const jitter = Math.max(0, Math.round(frame.jitterUs)) & 0xffff;
  return [
    (tickVal >> 8) & 0xff,
    tickVal & 0xff,
    (chA >> 8) & 0xff,
    chA & 0xff,
    (chB >> 8) & 0xff,
    chB & 0xff,
    (jitter >> 8) & 0xff,
    jitter & 0xff,
  ];
}

export function evaluateVoter2of2(
  channelA: number,
  channelB: number,
  tolerancePct: number
): { agreed: boolean; deltaPct: number; votedValue: number } {
  const baseline = Math.max(Math.abs(channelA), Math.abs(channelB), 0.001);
  const deltaPct = Number(((Math.abs(channelA - channelB) / baseline) * 100).toFixed(2));
  const agreed = deltaPct <= tolerancePct;
  const votedValue = Number(((channelA + channelB) / 2).toFixed(2));
  return { agreed, deltaPct, votedValue };
}

export function runSafetyKernel(
  scenarioId: string,
  scenarioTitle: string,
  frames: SensorFrameInput[],
  configOverrides: Partial<ClockConfig> = {},
  actuatorMode: ActuatorMode = 'INFUSION_PUMP'
): KernelSimulationReport {
  const clockConfig: ClockConfig = {
    ...DEFAULT_CLOCK_CONFIG,
    ...configOverrides,
  };

  let currentState = 'ARMED' as WatchdogState;
  let clampEngaged = false;
  let consecutiveJitterWarnings = 0;
  let faultAccumulationCount = 0;
  let firstFaultTickUs: number | null = null;
  let timeToSafeHoldUs: number | null = null;

  const samples: TelemetrySample[] = [];
  const transitions: StateTransition[] = [];

  let maxJitterUs = 0;
  let totalJitterUs = 0;
  let voterDisagreements = 0;
  let crcErrors = 0;
  let missedKicks = 0;
  let maxDeltaPct = 0;
  let maxKickLatencyUs = 0;

  const pushTransition = (
    tick: number,
    timestampMs: number,
    to: WatchdogState,
    trigger: string,
    mitigationAction: string,
    iecHazardId: string
  ) => {
    if (to === currentState) return;
    transitions.push({
      id: transitions.length + 1,
      tick,
      timestampMs,
      from: currentState,
      to,
      trigger,
      mitigationAction,
      iecHazardId,
    });
    currentState = to as WatchdogState;
  };

  for (const frame of frames) {
    const timestampMs = Number((frame.timestampUs / 1000).toFixed(2));
    const jitterUs = Math.max(0, Math.round(frame.jitterUs));
    const starvationUs = Math.max(0, Math.round(frame.loggerCpuStarvationUs ?? 0));
    const kickLatencyUs = clockConfig.periodUs + jitterUs + starvationUs;

    maxJitterUs = Math.max(maxJitterUs, jitterUs);
    totalJitterUs += jitterUs;
    maxKickLatencyUs = Math.max(maxKickLatencyUs, kickLatencyUs);

    const serialized = serializeFrameBytes(frame);
    const expectedCrc = computeCrc16Ccitt(serialized, clockConfig.crcPolynomial);
    const observedCrc = frame.crcCorrupted ? expectedCrc ^ 0x00ff : expectedCrc;
    const crcValid = observedCrc === expectedCrc;
    if (!crcValid) {
      crcErrors += 1;
    }

    const voter = evaluateVoter2of2(
      frame.channelAAdcMlHr,
      frame.channelBEncoderMlHr,
      clockConfig.voterTolerancePct
    );
    maxDeltaPct = Math.max(maxDeltaPct, voter.deltaPct);
    if (!voter.agreed) {
      voterDisagreements += 1;
    }

    const watchdogMissed = kickLatencyUs > clockConfig.watchdogWindowUs;
    if (watchdogMissed) {
      missedKicks += 1;
    }

    const jitterWarning = jitterUs > clockConfig.jitterBudgetUs;
    const severeJitterOverrun = jitterUs >= Math.round(clockConfig.jitterBudgetUs * 1.4);

    if (jitterWarning) {
      consecutiveJitterWarnings += 1;
    } else {
      consecutiveJitterWarnings = 0;
    }

    let iecHazardId: string | null = null;
    let reason = 'Pulse tick verified inside 250 us deadline; 2-of-2 channels aligned';

    if (currentState === 'FAULT_LOCKOUT') {
      clampEngaged = true;
      reason = 'FAULT_LOCKOUT latched: hardware clamp remains locked until clinician reset';
      iecHazardId = 'IEC-62304-H5';
    } else if (!crcValid) {
      if (firstFaultTickUs === null) firstFaultTickUs = frame.timestampUs;
      faultAccumulationCount += 1;
      clampEngaged = true;
      iecHazardId = 'IEC-62304-H3';
      reason = `CRC-16 mismatch (${formatCrc16(observedCrc)} != ${formatCrc16(expectedCrc)}): pulse payload rejected`;
      if (currentState !== 'SAFE_HOLD_CLAMPED') {
        pushTransition(
          frame.tick,
          timestampMs,
          'SAFE_HOLD_CLAMPED',
          'CRC-16 frame integrity failure',
          'Close solenoid valve & assert hardware clamp GPIO',
          'IEC-62304-H3'
        );
        timeToSafeHoldUs = frame.timestampUs - firstFaultTickUs + jitterUs;
      }
      if (faultAccumulationCount >= 3) {
        pushTransition(
          frame.tick,
          timestampMs,
          'FAULT_LOCKOUT',
          'Persistent frame corruption >= 3 ticks',
          'Latch FAULT_LOCKOUT; require manual clinician reset pulse',
          'IEC-62304-H5'
        );
      }
    } else if (watchdogMissed) {
      if (firstFaultTickUs === null) firstFaultTickUs = frame.timestampUs;
      faultAccumulationCount += 1;
      clampEngaged = true;
      iecHazardId = 'IEC-62304-H4';
      reason = `Watchdog kick latency ${kickLatencyUs} us exceeded ${clockConfig.watchdogWindowUs} us window`;
      if (currentState !== 'SAFE_HOLD_CLAMPED') {
        pushTransition(
          frame.tick,
          timestampMs,
          'SAFE_HOLD_CLAMPED',
          `Watchdog window missed (${kickLatencyUs} us > ${clockConfig.watchdogWindowUs} us)`,
          'procnto failsafe drops PWM drive & locks infusion clamp',
          'IEC-62304-H4'
        );
        timeToSafeHoldUs = frame.timestampUs - firstFaultTickUs + 450;
      }
      if (faultAccumulationCount >= 2 || starvationUs >= 10_000) {
        pushTransition(
          frame.tick,
          timestampMs,
          'FAULT_LOCKOUT',
          'Thread starvation blocked priority-63 watchdog kick',
          'Isolate logger thread & latch FAULT_LOCKOUT until diagnostic clear',
          'IEC-62304-H4'
        );
      }
    } else if (!voter.agreed) {
      if (firstFaultTickUs === null) firstFaultTickUs = frame.timestampUs;
      faultAccumulationCount += 1;
      clampEngaged = true;
      iecHazardId = 'IEC-62304-H2';
      reason = `2-of-2 voter divergence ${voter.deltaPct}% > ${clockConfig.voterTolerancePct}% (${frame.channelAAdcMlHr.toFixed(1)} vs ${frame.channelBEncoderMlHr.toFixed(1)} mL/h)`;
      if (currentState !== 'SAFE_HOLD_CLAMPED') {
        pushTransition(
          frame.tick,
          timestampMs,
          'SAFE_HOLD_CLAMPED',
          `Channel A/B voter diverged by ${voter.deltaPct}%`,
          'Engage downstream occlusion clamp & zero actuator setpoint',
          'IEC-62304-H2'
        );
        timeToSafeHoldUs = frame.timestampUs - firstFaultTickUs + jitterUs;
      }
      if (faultAccumulationCount >= 3) {
        pushTransition(
          frame.tick,
          timestampMs,
          'FAULT_LOCKOUT',
          'Sustained dual-sensor disagreement (>= 3 ticks)',
          'Latch FAULT_LOCKOUT; preserve black-box pulse ring buffer',
          'IEC-62304-H5'
        );
      }
    } else if (severeJitterOverrun || consecutiveJitterWarnings >= 2) {
      if (firstFaultTickUs === null) firstFaultTickUs = frame.timestampUs;
      faultAccumulationCount += 1;
      clampEngaged = true;
      iecHazardId = 'IEC-62304-H1';
      reason = `SIGEV_PULSE release jitter ${jitterUs} us breached ${clockConfig.jitterBudgetUs} us budget`;
      if (currentState !== 'SAFE_HOLD_CLAMPED') {
        pushTransition(
          frame.tick,
          timestampMs,
          'SAFE_HOLD_CLAMPED',
          `Timer jitter overrun (${jitterUs} us > ${clockConfig.jitterBudgetUs} us)`,
          'Trigger deterministic clamp failsafe on missed RTOS deadline',
          'IEC-62304-H1'
        );
        timeToSafeHoldUs = frame.timestampUs - firstFaultTickUs + jitterUs;
      }
      if (faultAccumulationCount >= 3) {
        pushTransition(
          frame.tick,
          timestampMs,
          'FAULT_LOCKOUT',
          'Repeated timer overrun (>= 3 ticks)',
          'Latch FAULT_LOCKOUT; isolate offending non-RT burst',
          'IEC-62304-H1'
        );
      }
    } else if (jitterWarning || voter.deltaPct > clockConfig.voterTolerancePct * 0.75) {
      iecHazardId = 'IEC-62304-H1';
      reason = `Jitter advisory: ${jitterUs} us (budget ${clockConfig.jitterBudgetUs} us); monitoring next pulse`;
      if (currentState === 'ARMED' || currentState === 'NOMINAL') {
        pushTransition(
          frame.tick,
          timestampMs,
          'DEGRADED',
          `Single-tick boundary advisory (jitter ${jitterUs} us, delta ${voter.deltaPct}%)`,
          'Raise priority guard & monitor consecutive tick for clamp trip',
          'IEC-62304-H1'
        );
      }
    } else {
      if (currentState === 'ARMED') {
        pushTransition(
          frame.tick,
          timestampMs,
          'NOMINAL',
          'Initial CLOCK_MONOTONIC pulse & 2-of-2 voter self-check passed',
          'Enable closed-loop medical actuator regulation',
          'IEC-62304-H5'
        );
      } else if (currentState === 'DEGRADED') {
        pushTransition(
          frame.tick,
          timestampMs,
          'NOMINAL',
          'Pulse jitter & sensor agreement returned within nominal envelope',
          'Clear advisory state; continue 10 ms closed-loop monitoring',
          'IEC-62304-H1'
        );
      } else if (currentState === 'SAFE_HOLD_CLAMPED') {
        // Safe-hold remains clamped until explicit reset or lockout
        clampEngaged = true;
        reason = 'SAFE_HOLD_CLAMPED active: actuator flow held at 0.0 mL/h';
        iecHazardId = 'IEC-62304-H5';
      }
    }

    const flowOutputMlHr = clampEngaged ? 0 : voter.votedValue;

    samples.push({
      tick: frame.tick,
      timestampMs,
      jitterUs,
      channelAAdcMlHr: Number(frame.channelAAdcMlHr.toFixed(2)),
      channelBEncoderMlHr: Number(frame.channelBEncoderMlHr.toFixed(2)),
      voterDeltaPct: voter.deltaPct,
      voterAgreed: voter.agreed,
      crc16Hex: formatCrc16(observedCrc),
      crcValid,
      watchdogKickLatencyUs: kickLatencyUs,
      watchdogMissed,
      state: currentState,
      clampEngaged,
      flowOutputMlHr,
      iecHazardId,
      reason,
    });
  }

  const sortedJitters = samples.map((s) => s.jitterUs).sort((a, b) => a - b);
  const p99Index =
    sortedJitters.length === 0
      ? 0
      : Math.min(sortedJitters.length - 1, Math.floor(sortedJitters.length * 0.99));
  const p99JitterUs = sortedJitters[p99Index] ?? 0;
  const meanJitterUs =
    samples.length === 0 ? 0 : Math.round(totalJitterUs / samples.length);

  const clampedOrLocked =
    currentState === 'SAFE_HOLD_CLAMPED' || currentState === 'FAULT_LOCKOUT';

  const hazards: IecHazardCheck[] = [
    {
      id: 'IEC-62304-H1',
      title: 'Deterministic Pulse Release Jitter',
      clause: 'IEC 62304 §5.5.3 / Timing Deadline',
      threshold: `<= ${clockConfig.jitterBudgetUs} us`,
      observed: `${maxJitterUs} us peak (p99 ${p99JitterUs} us)`,
      status:
        maxJitterUs <= clockConfig.jitterBudgetUs
          ? 'PASS'
          : clampedOrLocked
            ? 'MITIGATED'
            : 'TRIPPED',
      clampVerified: maxJitterUs <= clockConfig.jitterBudgetUs || clampEngaged,
    },
    {
      id: 'IEC-62304-H2',
      title: 'Dual-Sensor 2-of-2 Voter Agreement',
      clause: 'IEC 62304 §5.2.2 / Redundant Sensing',
      threshold: `<= ${clockConfig.voterTolerancePct}% delta`,
      observed: `${maxDeltaPct.toFixed(2)}% max (${voterDisagreements} trips)`,
      status:
        voterDisagreements === 0
          ? 'PASS'
          : clampedOrLocked
            ? 'MITIGATED'
            : 'TRIPPED',
      clampVerified: voterDisagreements === 0 || clampEngaged,
    },
    {
      id: 'IEC-62304-H3',
      title: 'IPC Pulse Frame CRC-16 Integrity',
      clause: 'IEC 62304 §5.6 / Data Integrity',
      threshold: '0 CRC-16 mismatches',
      observed: `${crcErrors} corrupted frames`,
      status:
        crcErrors === 0 ? 'PASS' : clampedOrLocked ? 'MITIGATED' : 'TRIPPED',
      clampVerified: crcErrors === 0 || clampEngaged,
    },
    {
      id: 'IEC-62304-H4',
      title: 'Hardware Watchdog Kick Starvation',
      clause: 'IEC 62304 §5.5.4 / Priority Execution',
      threshold: `<= ${clockConfig.watchdogWindowUs} us kick`,
      observed: `${maxKickLatencyUs} us max (${missedKicks} missed)`,
      status:
        missedKicks === 0 ? 'PASS' : clampedOrLocked ? 'MITIGATED' : 'TRIPPED',
      clampVerified: missedKicks === 0 || clampEngaged,
    },
    {
      id: 'IEC-62304-H5',
      title: 'Zero-Flow Safe-Hold Clamp Latched',
      clause: 'IEC 60601-1-8 / Failsafe State',
      threshold: '0.0 mL/h on critical fault',
      observed: clampEngaged
        ? `Clamped in ${timeToSafeHoldUs ?? 0} us (${currentState})`
        : `Nominal active flow (${currentState})`,
      status:
        !clampEngaged && currentState === 'NOMINAL'
          ? 'PASS'
          : clampEngaged
            ? 'MITIGATED'
            : 'TRIPPED',
      clampVerified: currentState === 'NOMINAL' || clampEngaged,
    },
  ];

  return {
    scenarioId,
    scenarioTitle,
    actuatorMode,
    finalState: currentState,
    clampEngaged,
    totalTicks: samples.length,
    maxJitterUs,
    p99JitterUs,
    meanJitterUs,
    voterDisagreements,
    crcErrors,
    missedKicks,
    timeToSafeHoldUs,
    samples,
    transitions,
    hazards,
    clockConfig,
  };
}

export function exportAuditReportMarkdown(report: KernelSimulationReport): string {
  const lines: string[] = [
    `# QnxMedWatch IEC 62304 Safety Audit Report`,
    ``,
    `- **Scenario:** ${report.scenarioTitle} (\`${report.scenarioId}\`)`,
    `- **Actuator Loop:** \`${report.actuatorMode}\``,
    `- **Final Watchdog State:** \`${report.finalState}\``,
    `- **Hardware Clamp Engaged:** ${report.clampEngaged ? 'YES (0.0 mL/h safe hold)' : 'NO (nominal regulation)'}`,
    `- **Timing Envelope:** \`${report.clockConfig.periodUs} us\` period | \`<= ${report.clockConfig.jitterBudgetUs} us\` jitter budget | \`<= ${report.clockConfig.watchdogWindowUs} us\` kick window`,
    `- **Observed Timing:** Peak jitter \`${report.maxJitterUs} us\`, p99 \`${report.p99JitterUs} us\`, mean \`${report.meanJitterUs} us\``,
    ``,
    `## IEC 62304 Hazard Mitigation Summary`,
    ``,
    `| Hazard ID | Control | Threshold | Observed | Status |`,
    `| --- | --- | --- | --- | --- |`,
    ...report.hazards.map(
      (h) => `| ${h.id} | ${h.title} | ${h.threshold} | ${h.observed} | ${h.status} |`
    ),
    ``,
    `## Watchdog State Transitions`,
    ``,
    `| Tick | Time (ms) | Transition | Trigger | Mitigation |`,
    `| --- | --- | --- | --- | --- |`,
    ...report.transitions.map(
      (t) =>
        `| ${t.tick} | ${t.timestampMs.toFixed(2)} | ${t.from} -> ${t.to} | ${t.trigger} | ${t.mitigationAction} |`
    ),
  ];
  return lines.join('\n');
}

export function exportAuditReportJson(report: KernelSimulationReport): string {
  return JSON.stringify(report, null, 2);
}
