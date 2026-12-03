import React from 'react';
import { Activity, ShieldAlert, ShieldCheck } from 'lucide-react';
import type { KernelSimulationReport, TelemetrySample, WatchdogState } from '../../shared/safetyKernel';

interface SafetyMonitorVisualProps {
  report: KernelSimulationReport;
  selectedTick: number;
  onSelectTick: (tick: number) => void;
}

const STATE_STYLES: Record<
  WatchdogState,
  { bg: string; border: string; text: string; dot: string; label: string }
> = {
  ARMED: {
    bg: 'bg-[#EBF0F5]',
    border: 'border-[#0F172A]/15',
    text: 'text-[#475569]',
    dot: 'bg-[#64748B]',
    label: 'Armed',
  },
  NOMINAL: {
    bg: 'bg-[#059669]/10',
    border: 'border-[#059669]/30',
    text: 'text-[#047857]',
    dot: 'bg-[#059669]',
    label: 'Nominal (100 Hz)',
  },
  DEGRADED: {
    bg: 'bg-[#D97706]/10',
    border: 'border-[#D97706]/30',
    text: 'text-[#B45309]',
    dot: 'bg-[#D97706]',
    label: 'Degraded Advisory',
  },
  SAFE_HOLD_CLAMPED: {
    bg: 'bg-[#DC2626]/10',
    border: 'border-[#DC2626]/30',
    text: 'text-[#B91C1C]',
    dot: 'bg-[#DC2626]',
    label: 'Safe Hold Clamped',
  },
  FAULT_LOCKOUT: {
    bg: 'bg-[#DC2626]/15',
    border: 'border-[#DC2626]/40',
    text: 'text-[#991B1B]',
    dot: 'bg-[#DC2626]',
    label: 'Fault Lockout',
  },
};

export function WatchdogStatePill({ state }: { state: WatchdogState }) {
  const style = STATE_STYLES[state];
  return (
    <span
      className={`inline-flex items-center gap-2 px-2.5 py-1 rounded-[8px] border text-[12px] font-medium tabular-nums ${style.bg} ${style.border} ${style.text}`}
    >
      <span className={`w-2 h-2 rounded-full ${style.dot}`} />
      {style.label}
    </span>
  );
}

export const SafetyMonitorVisual: React.FC<SafetyMonitorVisualProps> = ({
  report,
  selectedTick,
  onSelectTick,
}) => {
  const samples = report.samples;
  const activeSample: TelemetrySample | undefined =
    samples.find((s) => s.tick === selectedTick) ?? samples[samples.length - 1];

  const chartW = 760;
  const waveH = 156;
  const jitterH = 104;
  const padL = 48;
  const padR = 16;
  const padT = 16;
  const padB = 24;
  const plotW = chartW - padL - padR;

  const allFlows = samples.flatMap((s) => [
    s.channelAAdcMlHr,
    s.channelBEncoderMlHr,
    s.flowOutputMlHr,
  ]);
  const maxFlow = Math.max(150, ...allFlows) * 1.1;
  const minFlow = 0;

  const xForIndex = (idx: number) => {
    if (samples.length <= 1) return padL;
    return padL + (idx / (samples.length - 1)) * plotW;
  };

  const yForFlow = (val: number) => {
    const norm = (val - minFlow) / (maxFlow - minFlow || 1);
    return padT + (1 - norm) * (waveH - padT - padB);
  };

  const pathFor = (getter: (s: TelemetrySample) => number) =>
    samples
      .map((s, idx) => `${idx === 0 ? 'M' : 'L'} ${xForIndex(idx).toFixed(1)} ${yForFlow(getter(s)).toFixed(1)}`)
      .join(' ');

  const firstClampSample = samples.find((s) => s.clampEngaged);
  const firstClampIdx = firstClampSample
    ? samples.findIndex((s) => s.tick === firstClampSample.tick)
    : -1;

  const maxJitterScale = Math.max(report.clockConfig.jitterBudgetUs * 1.8, report.maxJitterUs * 1.12, 300);
  const budgetY =
    12 + (1 - report.clockConfig.jitterBudgetUs / maxJitterScale) * (jitterH - 32);

  const selectedIdx = activeSample
    ? samples.findIndex((s) => s.tick === activeSample.tick)
    : -1;

  const actuatorUnit =
    report.actuatorMode === 'SURGICAL_ARM_TORQUE'
      ? 'mN·m'
      : report.actuatorMode === 'VENTILATOR_VALVE'
        ? 'mL/s'
        : 'mL/h';

  return (
    <section className="bg-white border border-[#0F172A]/10 rounded-[14px] p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-[#0284C7]" strokeWidth={1.5} />
            <h2 className="text-[16px] leading-6 font-semibold text-[#0F172A]">
              Closed-loop waveform, timer jitter strip, and 2-of-2 safety voter
            </h2>
          </div>
          <p className="text-[13px] text-[#475569] mt-0.5">
            {report.scenarioTitle} · 32 ticks (320 ms) · Click any tick to inspect frame CRC-16 and voter delta
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-[12px] text-[#475569]">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-[#0284C7] inline-block" />
            Channel A ADC
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-[#059669] inline-block" />
            Channel B Optical
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-[#0F172A] inline-block opacity-60" />
            Clamped Output
          </span>
        </div>
      </div>

      {/* Waveform + Jitter Strip */}
      <div className="bg-[#F7F9FB] border border-[#0F172A]/8 rounded-[10px] p-3">
        <svg
          viewBox={`0 0 ${chartW} ${waveH}`}
          className="w-full h-auto block"
          role="img"
          aria-label="Dual channel sensor and clamped output waveform"
        >
          {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
            const val = minFlow + frac * (maxFlow - minFlow);
            const y = yForFlow(val);
            return (
              <g key={frac}>
                <line
                  x1={padL}
                  y1={y}
                  x2={chartW - padR}
                  y2={y}
                  stroke="rgba(15, 23, 42, 0.07)"
                  strokeDasharray="3 3"
                />
                <text
                  x={padL - 8}
                  y={y + 3}
                  textAnchor="end"
                  fontSize="10"
                  fill="#64748B"
                  fontFamily="IBM Plex Mono, monospace"
                >
                  {Math.round(val)}
                </text>
              </g>
            );
          })}

          {firstClampIdx >= 0 && (
            <g>
              <rect
                x={xForIndex(firstClampIdx)}
                y={padT}
                width={Math.max(2, chartW - padR - xForIndex(firstClampIdx))}
                height={waveH - padT - padB}
                fill="rgba(220, 38, 38, 0.06)"
              />
              <line
                x1={xForIndex(firstClampIdx)}
                y1={padT}
                x2={xForIndex(firstClampIdx)}
                y2={waveH - padB}
                stroke="#DC2626"
                strokeWidth="1.25"
                strokeDasharray="4 3"
              />
              <text
                x={Math.min(chartW - 110, xForIndex(firstClampIdx) + 6)}
                y={padT + 12}
                fontSize="10"
                fontWeight="500"
                fill="#B91C1C"
                fontFamily="IBM Plex Mono, monospace"
              >
                CLAMP TRIP T+{firstClampSample?.tick}
              </text>
            </g>
          )}

          {selectedIdx >= 0 && (
            <line
              x1={xForIndex(selectedIdx)}
              y1={padT}
              x2={xForIndex(selectedIdx)}
              y2={waveH - padB}
              stroke="#0284C7"
              strokeWidth="1"
              strokeOpacity="0.45"
            />
          )}

          <path
            d={pathFor((s) => s.channelBEncoderMlHr)}
            fill="none"
            stroke="#059669"
            strokeWidth="1.75"
            strokeLinejoin="round"
          />
          <path
            d={pathFor((s) => s.channelAAdcMlHr)}
            fill="none"
            stroke="#0284C7"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <path
            d={pathFor((s) => s.flowOutputMlHr)}
            fill="none"
            stroke="#0F172A"
            strokeOpacity="0.65"
            strokeWidth="1.5"
            strokeDasharray="4 2"
          />

          {samples.map((s, idx) => {
            const cx = xForIndex(idx);
            const cy = yForFlow(s.channelAAdcMlHr);
            const isSelected = activeSample?.tick === s.tick;
            return (
              <g
                key={s.tick}
                className="cursor-pointer"
                onClick={() => onSelectTick(s.tick)}
              >
                <rect
                  x={cx - 10}
                  y={padT}
                  width={20}
                  height={waveH - padT - padB}
                  fill="transparent"
                />
                {isSelected && (
                  <circle
                    cx={cx}
                    cy={cy}
                    r={4.5}
                    fill="#FFFFFF"
                    stroke="#0284C7"
                    strokeWidth="2"
                  />
                )}
              </g>
            );
          })}

          <text
            x={padL}
            y={waveH - 6}
            fontSize="10"
            fill="#64748B"
            fontFamily="IBM Plex Mono, monospace"
          >
            0 ms
          </text>
          <text
            x={padL + plotW / 2}
            y={waveH - 6}
            textAnchor="middle"
            fontSize="10"
            fill="#64748B"
            fontFamily="IBM Plex Mono, monospace"
          >
            160 ms (Tick 16)
          </text>
          <text
            x={chartW - padR}
            y={waveH - 6}
            textAnchor="end"
            fontSize="10"
            fill="#64748B"
            fontFamily="IBM Plex Mono, monospace"
          >
            310 ms ({actuatorUnit})
          </text>
        </svg>

        {/* Timer Jitter Strip */}
        <div className="border-t border-[#0F172A]/8 mt-2 pt-2">
          <div className="flex items-center justify-between text-[11px] text-[#64748B] px-1 mb-1">
            <span className="font-mono">CLOCK_MONOTONIC + SIGEV_PULSE release jitter (us)</span>
            <span className="font-mono tabular-nums">
              Budget threshold: {report.clockConfig.jitterBudgetUs} us
            </span>
          </div>
          <svg
            viewBox={`0 0 ${chartW} ${jitterH}`}
            className="w-full h-auto block"
            role="img"
            aria-label="Timer release jitter per tick"
          >
            <line
              x1={padL}
              y1={budgetY}
              x2={chartW - padR}
              y2={budgetY}
              stroke="#DC2626"
              strokeWidth="1"
              strokeDasharray="4 3"
            />
            <text
              x={padL - 8}
              y={budgetY + 3}
              textAnchor="end"
              fontSize="10"
              fill="#B91C1C"
              fontFamily="IBM Plex Mono, monospace"
            >
              {report.clockConfig.jitterBudgetUs}
            </text>

            {samples.map((s, idx) => {
              const cx = xForIndex(idx);
              const barW = Math.max(8, plotW / Math.max(1, samples.length) - 5);
              const barHeight = Math.max(
                2,
                (s.jitterUs / maxJitterScale) * (jitterH - 32)
              );
              const y = jitterH - 20 - barHeight;
              const overBudget = s.jitterUs > report.clockConfig.jitterBudgetUs;
              const isSelected = activeSample?.tick === s.tick;
              return (
                <g
                  key={s.tick}
                  className="cursor-pointer"
                  onClick={() => onSelectTick(s.tick)}
                >
                  <rect
                    x={cx - barW / 2}
                    y={y}
                    width={barW}
                    height={barHeight}
                    rx={2}
                    fill={overBudget ? '#DC2626' : isSelected ? '#0369A1' : '#0284C7'}
                    fillOpacity={overBudget ? 0.9 : isSelected ? 1 : 0.72}
                  />
                  {isSelected && (
                    <rect
                      x={cx - barW / 2 - 2}
                      y={8}
                      width={barW + 4}
                      height={jitterH - 26}
                      rx={3}
                      fill="none"
                      stroke="#0F172A"
                      strokeOpacity="0.25"
                      strokeWidth="1"
                    />
                  )}
                </g>
              );
            })}
          </svg>
        </div>
      </div>

      {/* 2-of-2 Safety Voter & Selected Tick Architecture Strip */}
      {activeSample && (
        <div className="mt-4 grid grid-cols-1 md:grid-cols-5 gap-2.5">
          <div className="bg-[#EBF0F5] rounded-[10px] p-3 border border-[#0F172A]/8">
            <div className="text-[11px] text-[#475569] font-medium">
              Channel A (Primary ADC)
            </div>
            <div className="text-[16px] font-semibold font-mono tabular-nums text-[#0F172A] mt-1">
              {activeSample.channelAAdcMlHr.toFixed(1)} {actuatorUnit}
            </div>
            <div className="text-[11px] font-mono text-[#64748B] mt-0.5 tabular-nums">
              Tick {activeSample.tick} · {activeSample.timestampMs.toFixed(1)} ms
            </div>
          </div>

          <div className="bg-[#EBF0F5] rounded-[10px] p-3 border border-[#0F172A]/8">
            <div className="text-[11px] text-[#475569] font-medium">
              Channel B (Optical Encoder)
            </div>
            <div className="text-[16px] font-semibold font-mono tabular-nums text-[#0F172A] mt-1">
              {activeSample.channelBEncoderMlHr.toFixed(1)} {actuatorUnit}
            </div>
            <div className="text-[11px] font-mono text-[#64748B] mt-0.5 tabular-nums">
              Delta: {activeSample.voterDeltaPct.toFixed(2)}% (max {report.clockConfig.voterTolerancePct}%)
            </div>
          </div>

          <div
            className={`rounded-[10px] p-3 border ${
              activeSample.crcValid && activeSample.voterAgreed
                ? 'bg-[#EBF0F5] border-[#0F172A]/8'
                : 'bg-[#DC2626]/8 border-[#DC2626]/30'
            }`}
          >
            <div className="text-[11px] text-[#475569] font-medium">
              2-of-2 Voter & CRC-16
            </div>
            <div className="text-[15px] font-semibold font-mono tabular-nums text-[#0F172A] mt-1">
              {activeSample.voterAgreed ? 'AGREED' : 'DIVERGED'} · {activeSample.crc16Hex}
            </div>
            <div className="text-[11px] font-mono text-[#64748B] mt-0.5">
              CRC {activeSample.crcValid ? 'valid' : 'CORRUPTED'} · Jitter {activeSample.jitterUs} us
            </div>
          </div>

          <div
            className={`rounded-[10px] p-3 border ${
              activeSample.watchdogMissed
                ? 'bg-[#DC2626]/8 border-[#DC2626]/30'
                : 'bg-[#EBF0F5] border-[#0F172A]/8'
            }`}
          >
            <div className="text-[11px] text-[#475569] font-medium">
              procnto Watchdog Kick
            </div>
            <div className="text-[15px] font-semibold font-mono tabular-nums text-[#0F172A] mt-1">
              {(activeSample.watchdogKickLatencyUs / 1000).toFixed(2)} ms
            </div>
            <div className="text-[11px] font-mono text-[#64748B] mt-0.5 tabular-nums">
              Window {(report.clockConfig.watchdogWindowUs / 1000).toFixed(1)} ms ({activeSample.watchdogMissed ? 'MISSED' : 'ON TIME'})
            </div>
          </div>

          <div
            className={`rounded-[10px] p-3 border ${
              activeSample.clampEngaged
                ? 'bg-[#DC2626]/10 border-[#DC2626]/35'
                : 'bg-[#059669]/10 border-[#059669]/30'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-[#0F172A]">
                Hardware Clamp Output
              </span>
              {activeSample.clampEngaged ? (
                <ShieldAlert className="w-4 h-4 text-[#DC2626]" strokeWidth={1.5} />
              ) : (
                <ShieldCheck className="w-4 h-4 text-[#059669]" strokeWidth={1.5} />
              )}
            </div>
            <div className="text-[16px] font-semibold font-mono tabular-nums text-[#0F172A] mt-1">
              {activeSample.flowOutputMlHr.toFixed(1)} {actuatorUnit}
            </div>
            <div className="text-[11px] font-mono text-[#475569] mt-0.5 truncate">
              {activeSample.state}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
