export interface CodelabModule {
  id: string;
  stepNumber: number;
  title: string;
  durationMin: number;
  qnxApiFocus: string;
  objective: string;
  explanation: string;
  cSnippet: string;
  verificationNote: string;
  checkQuestion: {
    prompt: string;
    options: string[];
    correctIndex: number;
    rationale: string;
  };
}

export const QNX_MED_CODELAB: CodelabModule[] = [
  {
    id: 'codelab-1-monotonic-pulse',
    stepNumber: 1,
    title: 'Deterministic 10 ms Tick with CLOCK_MONOTONIC & SIGEV_PULSE',
    durationMin: 6,
    qnxApiFocus: 'timer_create(), timer_settime(), SIGEV_PULSE_INIT()',
    objective:
      'Replace non-deterministic sleep loops with a QNX Neutrino kernel timer emitting fixed-priority pulses every 10 ms.',
    explanation:
      'Medical infusion pumps and surgical actuators cannot rely on CLOCK_REALTIME or usleep(), which drift under NTP adjustments and scheduler load. Binding timer_create(CLOCK_MONOTONIC) to SIGEV_PULSE_INIT delivers a lightweight 16-byte pulse directly into the watchdog channel queue at priority 63.',
    cSnippet: `struct sigevent ev;
SIGEV_PULSE_INIT(&ev, coid, 63, MED_PULSE_TIMER_TICK, 0);

timer_t timer_id;
if (timer_create(CLOCK_MONOTONIC, &ev, &timer_id) == -1) {
    engage_hardware_clamp(CLAMP_REASON_TIMER_INIT_FAIL);
    return EXIT_FAILURE;
}

struct itimerspec its = {
    .it_value    = { .tv_sec = 0, .tv_nsec = 10000000L }, // 10 ms
    .it_interval = { .tv_sec = 0, .tv_nsec = 10000000L }
};
timer_settime(timer_id, 0, &its, NULL);`,
    verificationNote:
      'Select "Timer Jitter Overrun" in the Studio and inspect the Jitter Strip: ticks exceeding 250 us transition ARMED/NOMINAL -> DEGRADED -> SAFE_HOLD_CLAMPED.',
    checkQuestion: {
      prompt: 'Why must a medical safety watchdog use CLOCK_MONOTONIC instead of CLOCK_REALTIME?',
      options: [
        'CLOCK_MONOTONIC is immune to wall-clock NTP jumps and backward time steps',
        'CLOCK_REALTIME cannot fire signals or pulses in QNX Neutrino',
        'CLOCK_MONOTONIC automatically disables hardware interrupts on all cores',
      ],
      correctIndex: 0,
      rationale:
        'NTP or RTC adjustments on CLOCK_REALTIME can skip or delay timer expiration, whereas CLOCK_MONOTONIC advances steadily from boot.',
    },
  },
  {
    id: 'codelab-2-dual-voter',
    stepNumber: 2,
    title: 'Dual-Channel 2-of-2 Sensor Voting (ADC vs Optical Encoder)',
    durationMin: 7,
    qnxApiFocus: '2-of-2 Redundant Voting, Occlusion & Drift Guard',
    objective:
      'Cross-verify primary ADC pressure/flow against an independent optical encoder and clamp output when divergence exceeds 3.5%.',
    explanation:
      'Single-sensor control loops can silently over-infuse if a catheter kinks or an ADC rail sticks. QnxMedWatch samples Channel A (16-bit pressure ADC) and Channel B (quadrature optical drip/shaft encoder) inside every 10 ms pulse frame and asserts the solenoid clamp on the first 2-of-2 disagreement.',
    cSnippet: `bool voter_evaluate_2of2(double ch_a_adc, double ch_b_enc, double tol_pct, double *out_delta) {
    double denom = fmax(fabs(ch_a_adc), fabs(ch_b_enc));
    if (denom < 0.001) denom = 0.001;
    double delta_pct = (fabs(ch_a_adc - ch_b_enc) / denom) * 100.0;
    *out_delta = delta_pct;
    return delta_pct <= tol_pct;
}`,
    verificationNote:
      'Click "Diverge Sensor B" in the Studio fault-injection bar to force a 28% split and watch the 2-of-2 Voter Diagram immediately assert SAFE_HOLD_CLAMPED.',
    checkQuestion: {
      prompt: 'What happens immediately when Channel A and Channel B diverge beyond the 3.5% tolerance?',
      options: [
        'The actuator averages both values and continues infusion',
        'The FSM transitions to SAFE_HOLD_CLAMPED and zeros actuator flow to 0.0 mL/h',
        'Channel B is permanently ignored until reboot',
      ],
      correctIndex: 1,
      rationale:
        'A 2-of-2 safety voter requires agreement from both independent channels; disagreement drives the failsafe clamp to 0.0 mL/h.',
    },
  },
  {
    id: 'codelab-3-crc16-fsm',
    stepNumber: 3,
    title: 'CRC-16 Frame Integrity & Watchdog Kick State Machine',
    durationMin: 6,
    qnxApiFocus: 'MsgReceivePulse(), CRC-16/CCITT (0x1021), Lockout Latch',
    objective:
      'Protect IPC sensor frames with CRC-16/CCITT-FALSE and enforce one-way FAULT_LOCKOUT latching on repeated corruption.',
    explanation:
      'Corrupted sensor payloads over SPI/UART or IPC bridges must never reach the PID controller. Every pulse payload carries a CRC-16/CCITT checksum (0x1021). Repeated mismatches latch FAULT_LOCKOUT so transient glitches cannot auto-resume an unverified actuator.',
    cSnippet: `uint16_t crc16_ccitt(const uint8_t *buf, size_t len) {
    uint16_t crc = 0xFFFFu;
    for (size_t i = 0; i < len; i++) {
        crc ^= (uint16_t)buf[i] << 8;
        for (int b = 0; b < 8; b++) {
            crc = (crc & 0x8000u) ? ((crc << 1) ^ 0x1021u) : (crc << 1);
        }
    }
    return crc;
}`,
    verificationNote:
      'Inspect the State Transition Ledger after injecting 3 corrupted frames: SAFE_HOLD_CLAMPED escalates cleanly to FAULT_LOCKOUT.',
    checkQuestion: {
      prompt: 'Why does FAULT_LOCKOUT require an explicit clinician reset pulse rather than auto-clearing?',
      options: [
        'To prevent intermittent hardware faults from cycling infusion flow on and off',
        'Because QNX Neutrino forbids resetting variables inside a thread',
        'To reduce CPU usage of the CRC-16 function',
      ],
      correctIndex: 0,
      rationale:
        'Auto-clearing a critical safety fault risks unsafe oscillation; IEC 62304/60601 failsafes latch until human/diagnostic clearance.',
    },
  },
  {
    id: 'codelab-4-procnto-starvation',
    stepNumber: 4,
    title: 'Isolating Watchdog Starvation with Fixed Priorities',
    durationMin: 6,
    qnxApiFocus: 'ChannelCreate(_NTO_CHF_FIXED_PRIORITY), SCHED_FIFO, Watchdog Window',
    objective:
      'Detect and mitigate priority inversion or unbounded logger starvation before the 12 ms hardware watchdog window expires.',
    explanation:
      'If a background telemetry logger holds a non-priority-inheriting resource or starves CPU budget, the watchdog kick misses its 12,000 us window. Using _NTO_CHF_FIXED_PRIORITY and lock-free ring buffers keeps the safety loop deterministic, while the hardware watchdog clamps output if starvation still occurs.',
    cSnippet: `int chid = ChannelCreate(_NTO_CHF_FIXED_PRIORITY);
struct sched_param sp = { .sched_priority = 63 };
pthread_setschedparam(pthread_self(), SCHED_FIFO, &sp);

// Non-blocking ring buffer handoff prevents logger stalls from blocking priority 63`,
    verificationNote:
      'Run the "Watchdog Starvation" scenario to verify kick latency rising past 12,000 us triggers IEC-62304-H4 clamp mitigation.',
    checkQuestion: {
      prompt: 'Which QNX channel flag prevents low-priority client messages from lowering the server thread priority?',
      options: [
        '_NTO_CHF_FIXED_PRIORITY',
        '_NTO_CHF_DISCONNECT',
        '_NTO_CHF_ASYNC_NONBLOCK',
      ],
      correctIndex: 0,
      rationale:
        '_NTO_CHF_FIXED_PRIORITY keeps the safety server running at its assigned real-time priority regardless of client thread priority.',
    },
  },
  {
    id: 'codelab-5-iec62304-audit',
    stepNumber: 5,
    title: 'IEC 62304 Class C Hazard Traceability & Audit Export',
    durationMin: 5,
    qnxApiFocus: 'IEC 62304 Class C Proofs, Black-Box Ledger Export',
    objective:
      'Verify every fault class maps to a deterministic hazard ID (H1-H5) and export a reproducible Markdown/JSON audit bundle.',
    explanation:
      'IEC 62304 Class C medical software requires traceable hazard controls from requirements down to runtime evidence. QnxMedWatch ties each fault trigger directly to IEC-62304-H1..H5 and exports both human-readable Markdown audit tables and structured JSON telemetry logs.',
    cSnippet: `typedef enum {
    HAZARD_H1_JITTER_OVERRUN = 1,
    HAZARD_H2_VOTER_DIVERGE  = 2,
    HAZARD_H3_CRC_MISMATCH   = 3,
    HAZARD_H4_WDOG_STARVED   = 4,
    HAZARD_H5_CLAMP_LATCHED  = 5
} iec62304_hazard_t;`,
    verificationNote:
      'Use "Export Audit (.md)" or "Export Telemetry (.json)" in the header toolbar to inspect the generated IEC 62304 evidence bundle.',
    checkQuestion: {
      prompt: 'In QnxMedWatch, what actuator setpoint is enforced whenever any IEC 62304 Class C critical fault trips?',
      options: [
        '50% reduced maintenance flow',
        '0.0 mL/h with hardware clamp latched',
        'Last known nominal setpoint for 60 seconds',
      ],
      correctIndex: 1,
      rationale:
        'Safe-hold clamp immediately drives actuator flow to 0.0 mL/h and latches the physical clamp.',
    },
  },
];
