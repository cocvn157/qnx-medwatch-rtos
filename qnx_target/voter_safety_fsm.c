/*
 * voter_safety_fsm.c
 * Dual-Channel 2-of-2 Voter, CRC-16/CCITT Integrity, and Medical Watchdog FSM
 * Target: QNX SDP 8.0 (C11)
 */

#include <math.h>
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#define JITTER_BUDGET_NS    250000LL
#define WATCHDOG_WINDOW_NS  12000000LL

typedef enum {
    WDOG_ARMED = 0,
    WDOG_NOMINAL,
    WDOG_DEGRADED,
    WDOG_SAFE_HOLD_CLAMPED,
    WDOG_FAULT_LOCKOUT
} watchdog_state_t;

uint16_t qnx_med_crc16_ccitt(const uint8_t *buf, size_t len) {
    uint16_t crc = 0xFFFFu;
    for (size_t i = 0; i < len; i++) {
        crc ^= (uint16_t)buf[i] << 8;
        for (int b = 0; b < 8; b++) {
            if ((crc & 0x8000u) != 0u) {
                crc = (uint16_t)((crc << 1) ^ 0x1021u);
            } else {
                crc = (uint16_t)(crc << 1);
            }
        }
    }
    return crc;
}

bool qnx_med_voter_2of2(double ch_a, double ch_b, double tol_pct, double *out_delta) {
    double denom = fmax(fabs(ch_a), fabs(ch_b));
    if (denom < 0.001) {
        denom = 0.001;
    }
    double delta_pct = (fabs(ch_a - ch_b) / denom) * 100.0;
    if (out_delta != NULL) {
        *out_delta = delta_pct;
    }
    return delta_pct <= tol_pct;
}

watchdog_state_t qnx_med_step_fsm(
    watchdog_state_t current,
    int64_t jitter_ns,
    int64_t kick_latency_ns,
    bool voter_agreed,
    bool crc_valid,
    int *consecutive_jitter,
    int *fault_count,
    bool *clamp_engaged
) {
    if (current == WDOG_FAULT_LOCKOUT) {
        *clamp_engaged = true;
        return WDOG_FAULT_LOCKOUT;
    }

    bool jitter_warn = jitter_ns > JITTER_BUDGET_NS;
    bool jitter_severe = jitter_ns >= (JITTER_BUDGET_NS * 14LL) / 10LL;
    bool wdog_missed = kick_latency_ns > WATCHDOG_WINDOW_NS;

    if (jitter_warn) {
        (*consecutive_jitter)++;
    } else {
        *consecutive_jitter = 0;
    }

    if (!crc_valid || wdog_missed || !voter_agreed || jitter_severe || (*consecutive_jitter >= 2)) {
        (*fault_count)++;
        *clamp_engaged = true;
        if (*fault_count >= 3 || (wdog_missed && *fault_count >= 2)) {
            return WDOG_FAULT_LOCKOUT;
        }
        return WDOG_SAFE_HOLD_CLAMPED;
    }

    if (jitter_warn) {
        return (current == WDOG_ARMED || current == WDOG_NOMINAL) ? WDOG_DEGRADED : current;
    }

    if (current == WDOG_ARMED || current == WDOG_DEGRADED) {
        return WDOG_NOMINAL;
    }

    return current;
}
