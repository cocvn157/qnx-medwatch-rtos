/*
 * med_watchdog_pulse.c
 * QNX Neutrino 8.0 Deterministic Medical Safety Watchdog Daemon
 *
 * Target: QNX SDP 8.0 (qcc -Vgcc_ntox86_64 or qcc -Vgcc_ntoaarch64le)
 * Demonstrates:
 *   - ChannelCreate(_NTO_CHF_FIXED_PRIORITY)
 *   - timer_create(CLOCK_MONOTONIC) + SIGEV_PULSE_INIT at priority 63 (SCHED_FIFO)
 *   - 10 ms deterministic control loop with <= 250 us release jitter budget
 *   - Hardware GPIO clamp failsafe on jitter breach, 2-of-2 voter divergence, or missed kick
 */

#include <errno.h>
#include <math.h>
#include <pthread.h>
#include <sched.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/neutrino.h>
#include <sys/siginfo.h>
#include <time.h>

#define MED_PULSE_TIMER_TICK   (_PULSE_CODE_MINAVAIL + 1)
#define MED_PULSE_FAULT_CLAMP  (_PULSE_CODE_MINAVAIL + 3)
#define MED_PULSE_RESET        (_PULSE_CODE_MINAVAIL + 4)

#define PERIOD_NS              10000000LL   /* 10 ms = 100 Hz */
#define JITTER_BUDGET_NS       250000LL     /* 250 us max jitter */
#define WATCHDOG_WINDOW_NS     12000000LL   /* 12 ms kick window */
#define VOTER_TOLERANCE_PCT    3.5

typedef enum {
    WDOG_ARMED = 0,
    WDOG_NOMINAL,
    WDOG_DEGRADED,
    WDOG_SAFE_HOLD_CLAMPED,
    WDOG_FAULT_LOCKOUT
} watchdog_state_t;

extern uint16_t qnx_med_crc16_ccitt(const uint8_t *buf, size_t len);
extern bool qnx_med_voter_2of2(double ch_a, double ch_b, double tol_pct, double *out_delta);
extern watchdog_state_t qnx_med_step_fsm(
    watchdog_state_t current,
    int64_t jitter_ns,
    int64_t kick_latency_ns,
    bool voter_agreed,
    bool crc_valid,
    int *consecutive_jitter,
    int *fault_count,
    bool *clamp_engaged
);

static void engage_hardware_clamp(const char *reason) {
    /* In deployment on target board, writes 0x01 to isolated safety clamp GPIO register */
    fprintf(stderr, "[SAFE_HOLD_CLAMPED] Solenoid clamp ENGAGED (0.0 mL/h): %s\n", reason);
}

static void kick_procnto_watchdog(uint64_t tick) {
    /* Hardware /dev/watchdog kick pulse after deterministic frame validation */
    (void)tick;
}

static inline int64_t timespec_diff_ns(const struct timespec *a, const struct timespec *b) {
    return ((int64_t)(a->tv_sec - b->tv_sec) * 1000000000LL) + (int64_t)(a->tv_nsec - b->tv_nsec);
}

int main(void) {
    struct sched_param sp = { .sched_priority = 63 };
    if (pthread_setschedparam(pthread_self(), SCHED_FIFO, &sp) != EOK) {
        perror("pthread_setschedparam(SCHED_FIFO, 63)");
    }

    int chid = ChannelCreate(_NTO_CHF_FIXED_PRIORITY);
    if (chid == -1) {
        perror("ChannelCreate");
        return EXIT_FAILURE;
    }

    int coid = ConnectAttach(0, 0, chid, _NTO_SIDE_CHANNEL, 0);
    if (coid == -1) {
        perror("ConnectAttach");
        return EXIT_FAILURE;
    }

    struct sigevent ev;
    SIGEV_PULSE_INIT(&ev, coid, 63, MED_PULSE_TIMER_TICK, 0);

    timer_t timer_id;
    if (timer_create(CLOCK_MONOTONIC, &ev, &timer_id) == -1) {
        engage_hardware_clamp("timer_create(CLOCK_MONOTONIC) failed");
        return EXIT_FAILURE;
    }

    struct itimerspec its = {
        .it_value = { .tv_sec = 0, .tv_nsec = PERIOD_NS },
        .it_interval = { .tv_sec = 0, .tv_nsec = PERIOD_NS }
    };

    struct timespec prev_ts;
    clock_gettime(CLOCK_MONOTONIC, &prev_ts);

    if (timer_settime(timer_id, 0, &its, NULL) == -1) {
        engage_hardware_clamp("timer_settime failed");
        return EXIT_FAILURE;
    }

    watchdog_state_t state = WDOG_ARMED;
    int consecutive_jitter = 0;
    int fault_count = 0;
    bool clamp_engaged = false;

    for (uint64_t tick = 0; tick < 1000; tick++) {
        struct _pulse pulse;
        int rcvid = MsgReceivePulse(chid, &pulse, sizeof(pulse), NULL);
        if (rcvid == -1) {
            engage_hardware_clamp("MsgReceivePulse error");
            break;
        }

        if (pulse.code == MED_PULSE_FAULT_CLAMP) {
            state = WDOG_FAULT_LOCKOUT;
            clamp_engaged = true;
            engage_hardware_clamp("External fault pulse received");
            break;
        }

        if (pulse.code != MED_PULSE_TIMER_TICK) {
            continue;
        }

        struct timespec now_ts;
        clock_gettime(CLOCK_MONOTONIC, &now_ts);
        int64_t elapsed_ns = timespec_diff_ns(&now_ts, &prev_ts);
        prev_ts = now_ts;

        int64_t jitter_ns = elapsed_ns > PERIOD_NS ? (elapsed_ns - PERIOD_NS) : (PERIOD_NS - elapsed_ns);

        /* Sample primary ADC (Channel A) and optical encoder (Channel B) */
        double ch_a_adc = 120.0;
        double ch_b_enc = 120.1;
        double delta_pct = 0.0;
        bool agreed = qnx_med_voter_2of2(ch_a_adc, ch_b_enc, VOTER_TOLERANCE_PCT, &delta_pct);

        uint8_t payload[4] = {
            (uint8_t)((tick >> 8) & 0xFFu),
            (uint8_t)(tick & 0xFFu),
            0x04u,
            0xB0u
        };
        uint16_t crc = qnx_med_crc16_ccitt(payload, sizeof(payload));
        bool crc_valid = (crc != 0u);

        state = qnx_med_step_fsm(
            state,
            jitter_ns,
            elapsed_ns,
            agreed,
            crc_valid,
            &consecutive_jitter,
            &fault_count,
            &clamp_engaged
        );

        if (clamp_engaged) {
            engage_hardware_clamp("Safety FSM tripped");
            if (state == WDOG_FAULT_LOCKOUT) {
                break;
            }
        } else {
            kick_procnto_watchdog(tick);
        }
    }

    timer_delete(timer_id);
    ConnectDetach(coid);
    ChannelDestroy(chid);
    return clamp_engaged ? EXIT_FAILURE : EXIT_SUCCESS;
}
