# QnxMedWatch — QNX Neutrino Clinical Safety Watchdog & Telemetry Studio

**QnxMedWatch** is a **Category 1 (Robotics & Medical)** safety loop verification studio and QNX Neutrino 8.0 reference watchdog for closed-loop medical infusion pumps, ICU ventilators, and surgical actuators.

- **Live Telemetry Studio:** https://cocvn157.github.io/qnx-medwatch-rtos/
- **Interactive QNX Safety Codelab:** https://cocvn157.github.io/qnx-medwatch-rtos/#codelab
- **Demo Video (H.264 720p):** https://cdn.jsdelivr.net/gh/cocvn157/qnx-medwatch-rtos@media/qnx-medwatch-demo.mp4

## Architecture

1. **Deterministic Safety Kernel (`shared/safetyKernel.ts`, `shared/scenarios.ts`, `shared/codelab.ts`):**
   - Simulates a 100 Hz (`10 ms` period, `<= 250 us` jitter budget) QNX `timer_create(CLOCK_MONOTONIC)` + `SIGEV_PULSE` deterministic tick loop.
   - Performs dual-channel **2-of-2 voting** between primary pressure/flow ADC (`Channel A`) and an independent optical encoder (`Channel B`) with configurable divergence tolerance (`3.5%` default).
   - Validates every serialized IPC pulse payload with **CRC-16/CCITT-FALSE (`0x1021`)**.
   - Runs a deterministic failsafe state machine (`ARMED -> NOMINAL -> DEGRADED -> SAFE_HOLD_CLAMPED -> FAULT_LOCKOUT`) with hardware clamp engagement (`0.0 mL/h` output) and IEC 62304 Class C hazard traceability (`IEC-62304-H1` through `IEC-62304-H5`).
2. **QNX SDP 8.0 Target C Reference Daemon (`qnx_target/`):**
   - `qnx_target/med_watchdog_pulse.c`: Idiomatic QNX Neutrino 8.0 C daemon using `<sys/neutrino.h>`, `ChannelCreate(_NTO_CHF_FIXED_PRIORITY)`, `SIGEV_PULSE_INIT` at `SCHED_FIFO` priority 63, `timer_create(CLOCK_MONOTONIC)`, `MsgReceivePulse`, and `procnto` watchdog kick timing.
   - `qnx_target/voter_safety_fsm.c` & `qnx_target/Makefile`: Dual-sensor 2-of-2 voter, CRC-16/CCITT implementation, and FSM matching the TypeScript verification kernel (`qcc -Vgcc_ntox86_64` / `qcc -Vgcc_ntoaarch64le`).
   - *Honest Scope Note:* The browser Telemetry Studio and Vitest suite execute the deterministic TypeScript safety kernel model; compiling `qnx_target/` into native QNX binaries requires a QNX SDP 8.0 toolchain (`qnx800-env.sh`).
3. **Clinical Telemetry Studio & Codelab (`web/`):**
   - Clinical Precision Light interface featuring live SVG infusion/actuator waveforms, timer release jitter bars, a 2-of-2 hardware voter pipeline view, live fault injection (`Inject 400us Jitter`, `Diverge Sensor B`, `Starve Watchdog`, `Corrupt CRC-16`), fail-safe transition ledger, IEC 62304 proof matrix, Markdown/JSON audit export, and a 5-module interactive QNX Medical RTOS Safety Codelab (`#codelab`).

## Local Development & Verification

```bash
npm install
npx tsc --noEmit
npx vitest run
npm run build
```

## License

MIT License — Copyright (c) 2026 Luu Quoc Trung (`@cocvn157`). See [LICENSE](./LICENSE).
