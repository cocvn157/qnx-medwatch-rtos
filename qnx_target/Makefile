# QNX SDP 8.0 Makefile for QnxMedWatch Target Safety Daemon
# Build on a QNX SDP 8.0 host (with qnx800-env.sh sourced):
#   make ARCH=x86_64
#   make ARCH=aarch64le

ARCH ?= x86_64
CC := qcc -Vgcc_nto$(ARCH)
CFLAGS := -Wall -Wextra -Werror -O2 -std=c11 -D_QNX_SOURCE
LDFLAGS := -lm

TARGET := med_watchdog_pulse
SRCS := med_watchdog_pulse.c voter_safety_fsm.c

.PHONY: all clean

all: $(TARGET)

$(TARGET): $(SRCS)
	$(CC) $(CFLAGS) -o $@ $(SRCS) $(LDFLAGS)

clean:
	rm -f $(TARGET) *.o
