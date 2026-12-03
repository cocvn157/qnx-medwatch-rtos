# Devpost Submission — QnxMedWatch (`qnx-medwatch-rtos`)

## Project Overview
- **Project Name:** QnxMedWatch
- **Category:** Category 1 — Robotics & Medical (QNX Global Hackathon)
- **Author:** Luu Quoc Trung (`@cocvn157`)
- **Repository:** https://github.com/cocvn157/qnx-medwatch-rtos
- **Live Demo:** https://cocvn157.github.io/qnx-medwatch-rtos/
- **Interactive Codelab:** https://cocvn157.github.io/qnx-medwatch-rtos/#codelab
- **Demo Video:** https://cdn.jsdelivr.net/gh/cocvn157/qnx-medwatch-rtos@media/qnx-medwatch-demo.mp4

## Inspiration
Closed-loop medical devices (ICU syringe pumps, mechanical ventilators, and surgical robotic arms) cannot tolerate unverified timing jitter, silent single-sensor drift, or low-priority thread starvation. On QNX Neutrino RTOS, teams build deterministic safety loops using `CLOCK_MONOTONIC` timers, `SIGEV_PULSE`, fixed-priority channels, and hardware watchdogs—but reviewing how every fault class maps to IEC 62304 Class C hazard mitigation often requires hardware-in-the-loop benches before engineers even test failure modes.

## What It Does
1. **Deterministic Safety Loop Simulation & Fault Injection:** Models a 100 Hz (`10 ms` tick, `<= 250 us` jitter budget) QNX `SIGEV_PULSE` watchdog loop with 4 clinical drills (`Nominal ICU Loop`, `Jitter Overrun`, `Voter Divergence`, `Watchdog Starvation`) and live fault injection (`Inject 400us Jitter`, `Diverge Sensor B`, `Starve Watchdog`, `Corrupt CRC-16`).
2. **Dual-Sensor 2-of-2 Voting & CRC-16 Integrity:** Cross-verifies Channel A Primary ADC against Channel B Optical Encoder (`<= 3.5%` tolerance) and validates every 8-byte serialized frame using CRC-16/CCITT-FALSE (`0x1021`).
3. **Fail-Safe State Machine & IEC 62304 Audit Trail:** Drives `ARMED -> NOMINAL -> DEGRADED -> SAFE_HOLD_CLAMPED -> FAULT_LOCKOUT`, locks actuator flow to `0.0 mL/h` on critical trips, verifies `IEC-62304-H1`..`H5`, and exports reproducible `.md` / `.json` safety audit reports.
4. **QNX SDP 8.0 Target C Reference (`qnx_target/`):** Provides clean C11 source (`med_watchdog_pulse.c`, `voter_safety_fsm.c`, `Makefile`) targeting `qcc` on QNX SDP 8.0.
5. **5-Module Interactive QNX Medical RTOS Codelab (`#codelab`):** Teaches QNX `timer_create(CLOCK_MONOTONIC)`, 2-of-2 voting, CRC-16 pulse framing, `_NTO_CHF_FIXED_PRIORITY` starvation prevention, and IEC 62304 Class C traceability.

## Verification Status (Honest Scope)
- **TypeScript & Unit Tests:** Verified locally via `tsc --noEmit` and `vitest run` (`43` passing unit tests across kernel math, FSM transitions, scenarios, fault injection, and codelab checks).
- **Production Web Build & Browser QA:** Verified with `vite build` and headless Chrome inspection (`0` console errors, `0` page errors, `0` broken images, desktop + mobile layout checked).
- **QNX Target C Compilation:** `qnx_target/` targets QNX SDP 8.0 (`qcc`) and is provided as reference target source; native `qcc` binary build requires a QNX SDP 8.0 host environment.
