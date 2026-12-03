import {
  type ActuatorMode,
  type SensorFrameInput,
  QNX_PULSE_CODES,
} from './safetyKernel';

export type FaultInjectionType =
  | 'none'
  | 'jitter_400us'
  | 'diverge_sensor_b'
  | 'starve_watchdog'
  | 'corrupt_crc';

export interface ClinicalScenario {
  id: string;
  title: string;
  shortLabel: string;
  actuatorMode: ActuatorMode;
  summary: string;
  qnxMechanism: string;
  targetMlHr: number;
  frames: SensorFrameInput[];
}

function buildBaselineFrames(
  count: number,
  targetMlHr: number,
  mutator?: (tick: number, base: SensorFrameInput) => SensorFrameInput
): SensorFrameInput[] {
  const frames: SensorFrameInput[] = [];
  for (let tick = 0; tick < count; tick++) {
    // Deterministic clinical micro-ripple without Math.random
    const wave = Math.sin(tick * 0.45) * 0.35;
    const jitterUs = 32 + ((tick * 17) % 48);
    const channelA = Number((targetMlHr + wave).toFixed(2));
    const channelB = Number((targetMlHr + wave * 0.92 + ((tick % 3) - 1) * 0.08).toFixed(2));
    const base: SensorFrameInput = {
      tick,
      timestampUs: tick * 10_000,
      jitterUs,
      channelAAdcMlHr: channelA,
      channelBEncoderMlHr: channelB,
      actuatorTargetMlHr: targetMlHr,
      loggerCpuStarvationUs: 0,
      crcCorrupted: false,
      pulseCode: QNX_PULSE_CODES.TIMER_TICK,
    };
    frames.push(mutator ? mutator(tick, base) : base);
  }
  return frames;
}

export const CLINICAL_SCENARIOS: ClinicalScenario[] = [
  {
    id: 'nominal-icu-infusion',
    title: 'Nominal ICU Infusion & Pulse Loop',
    shortLabel: 'Nominal ICU Loop',
    actuatorMode: 'INFUSION_PUMP',
    summary:
      'Steady 100 Hz CLOCK_MONOTONIC pulse delivery at 120.0 mL/h norepinephrine infusion with 2-of-2 ADC + optical encoder agreement inside 0.4%.',
    qnxMechanism: 'timer_create(CLOCK_MONOTONIC) + SIGEV_PULSE + SCHED_FIFO priority 63',
    targetMlHr: 120.0,
    frames: buildBaselineFrames(32, 120.0),
  },
  {
    id: 'timer-jitter-overrun',
    title: 'Timer Jitter Overrun & Miss-Deadline Clamp',
    shortLabel: 'Jitter Overrun',
    actuatorMode: 'SURGICAL_ARM_TORQUE',
    summary:
      'Unmasked IRQ storm introduces a 295 us warning at tick 14 followed by 410 us deadline breach at tick 15, engaging hardware clamp inside 10 ms.',
    qnxMechanism: 'SIGEV_PULSE release jitter threshold (> 250 us) -> SAFE_HOLD_CLAMPED',
    targetMlHr: 85.0,
    frames: buildBaselineFrames(32, 85.0, (tick, base) => {
      if (tick === 14) {
        return { ...base, jitterUs: 295 };
      }
      if (tick >= 15 && tick <= 18) {
        return { ...base, jitterUs: 410 + (tick - 15) * 18 };
      }
      return base;
    }),
  },
  {
    id: 'sensor-voter-divergence',
    title: 'Sensor A/B Voter Divergence (Occlusion)',
    shortLabel: 'Voter Divergence',
    actuatorMode: 'INFUSION_PUMP',
    summary:
      'Downstream catheter occlusion causes Channel A pressure/ADC to climb while Channel B optical flow drops, triggering 2-of-2 disagreement > 3.5%.',
    qnxMechanism: '2-of-2 redundant sensor voter -> solenoid clamp + FAULT_LOCKOUT',
    targetMlHr: 140.0,
    frames: buildBaselineFrames(32, 140.0, (tick, base) => {
      if (tick >= 12) {
        const drift = Math.min(28, (tick - 11) * 5.2);
        return {
          ...base,
          channelAAdcMlHr: Number((base.channelAAdcMlHr + drift * 0.6).toFixed(2)),
          channelBEncoderMlHr: Number(Math.max(10, base.channelBEncoderMlHr - drift).toFixed(2)),
        };
      }
      return base;
    }),
  },
  {
    id: 'watchdog-starvation',
    title: 'Watchdog Starvation by Unbounded Logger Thread',
    shortLabel: 'Watchdog Starvation',
    actuatorMode: 'VENTILATOR_VALVE',
    summary:
      'Low-priority telemetry logger blocks shared bus without priority inheritance, delaying watchdog kick to 22.4 ms (> 12 ms window) and tripping procnto failsafe.',
    qnxMechanism: 'procnto watchdog kick window (> 12,000 us) -> hardware valve clamp',
    targetMlHr: 420.0,
    frames: buildBaselineFrames(32, 420.0, (tick, base) => {
      if (tick >= 10 && tick <= 14) {
        return {
          ...base,
          jitterUs: 190 + (tick - 10) * 15,
          loggerCpuStarvationUs: 4_800 + (tick - 10) * 2_600,
        };
      }
      if (tick >= 15) {
        return {
          ...base,
          loggerCpuStarvationUs: 11_400,
        };
      }
      return base;
    }),
  },
];

export function getScenarioById(id: string): ClinicalScenario {
  return CLINICAL_SCENARIOS.find((s) => s.id === id) ?? CLINICAL_SCENARIOS[0];
}

export function applyFaultInjection(
  frames: SensorFrameInput[],
  injection: FaultInjectionType,
  injectAtTick = 16
): SensorFrameInput[] {
  if (injection === 'none') return frames;

  return frames.map((frame) => {
    if (frame.tick < injectAtTick) return frame;

    switch (injection) {
      case 'jitter_400us':
        return {
          ...frame,
          jitterUs: frame.tick === injectAtTick ? 405 : Math.max(frame.jitterUs, 420),
        };
      case 'diverge_sensor_b':
        return {
          ...frame,
          channelBEncoderMlHr: Number((frame.channelAAdcMlHr * 0.72).toFixed(2)),
        };
      case 'starve_watchdog':
        return {
          ...frame,
          loggerCpuStarvationUs: Math.max(frame.loggerCpuStarvationUs ?? 0, 12_500),
        };
      case 'corrupt_crc':
        return {
          ...frame,
          crcCorrupted: frame.tick >= injectAtTick && frame.tick <= injectAtTick + 3,
        };
      default:
        return frame;
    }
  });
}
