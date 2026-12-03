import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BookOpen,
  Download,
  FileJson,
  RotateCcw,
  ShieldAlert,
  SlidersHorizontal,
  Zap,
} from 'lucide-react';
import {
  DEFAULT_CLOCK_CONFIG,
  exportAuditReportJson,
  exportAuditReportMarkdown,
  runSafetyKernel,
} from '../shared/safetyKernel';
import {
  applyFaultInjection,
  CLINICAL_SCENARIOS,
  getScenarioById,
  type FaultInjectionType,
} from '../shared/scenarios';
import { CodelabView } from './components/CodelabView';
import { SafetyMonitorVisual, WatchdogStatePill } from './components/SafetyMonitorVisual';
import { TransitionAndHazardPanel } from './components/TransitionAndHazardPanel';

type ActiveView = 'studio' | 'codelab';

function triggerDownload(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function App() {
  const [activeView, setActiveView] = useState<ActiveView>(() =>
    typeof window !== 'undefined' && window.location.hash === '#codelab' ? 'codelab' : 'studio'
  );
  const [scenarioId, setScenarioId] = useState<string>(CLINICAL_SCENARIOS[0].id);
  const [faultInjection, setFaultInjection] = useState<FaultInjectionType>('none');
  const [jitterBudgetUs, setJitterBudgetUs] = useState<number>(
    DEFAULT_CLOCK_CONFIG.jitterBudgetUs
  );
  const [voterTolerancePct, setVoterTolerancePct] = useState<number>(
    DEFAULT_CLOCK_CONFIG.voterTolerancePct
  );
  const [watchdogWindowMs, setWatchdogWindowMs] = useState<number>(
    DEFAULT_CLOCK_CONFIG.watchdogWindowUs / 1000
  );
  const [selectedTick, setSelectedTick] = useState<number>(15);

  useEffect(() => {
    const syncHash = () => {
      setActiveView(window.location.hash === '#codelab' ? 'codelab' : 'studio');
    };
    window.addEventListener('hashchange', syncHash);
    return () => window.removeEventListener('hashchange', syncHash);
  }, []);

  const switchView = (next: ActiveView) => {
    setActiveView(next);
    if (typeof window !== 'undefined') {
      window.history.replaceState(
        null,
        '',
        next === 'codelab' ? '#codelab' : window.location.pathname + window.location.search
      );
    }
  };

  const scenario = useMemo(() => getScenarioById(scenarioId), [scenarioId]);

  const report = useMemo(() => {
    const frames = applyFaultInjection(scenario.frames, faultInjection, 16);
    return runSafetyKernel(
      scenario.id,
      scenario.title,
      frames,
      {
        jitterBudgetUs,
        voterTolerancePct,
        watchdogWindowUs: Math.round(watchdogWindowMs * 1000),
      },
      scenario.actuatorMode
    );
  }, [scenario, faultInjection, jitterBudgetUs, voterTolerancePct, watchdogWindowMs]);

  useEffect(() => {
    const firstClamp = report.samples.find((s) => s.clampEngaged);
    setSelectedTick(firstClamp ? firstClamp.tick : 15);
  }, [scenarioId, faultInjection, report.samples]);

  const handleSelectScenario = (id: string) => {
    setScenarioId(id);
    setFaultInjection('none');
  };

  const handleResetAll = () => {
    setFaultInjection('none');
    setJitterBudgetUs(DEFAULT_CLOCK_CONFIG.jitterBudgetUs);
    setVoterTolerancePct(DEFAULT_CLOCK_CONFIG.voterTolerancePct);
    setWatchdogWindowMs(DEFAULT_CLOCK_CONFIG.watchdogWindowUs / 1000);
  };

  const maxDeltaPct = useMemo(
    () => Math.max(0, ...report.samples.map((s) => s.voterDeltaPct)),
    [report.samples]
  );

  const maxKickMs = useMemo(
    () =>
      Math.max(0, ...report.samples.map((s) => s.watchdogKickLatencyUs)) / 1000,
    [report.samples]
  );

  const activeFlowUnit =
    report.actuatorMode === 'SURGICAL_ARM_TORQUE'
      ? 'mN·m'
      : report.actuatorMode === 'VENTILATOR_VALVE'
        ? 'mL/s'
        : 'mL/h';

  const latestFlow =
    report.samples[report.samples.length - 1]?.flowOutputMlHr ?? 0;

  return (
    <div className="min-h-screen bg-[#F7F9FB] text-[#0F172A]">
      {/* Quiet Top Instrument Header */}
      <header className="bg-white border-b border-[#0F172A]/10 sticky top-0 z-20">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-6 min-w-0">
            <div className="flex items-center gap-2.5 shrink-0">
              <svg
                width="24"
                height="24"
                viewBox="0 0 32 32"
                aria-hidden="true"
                className="shrink-0"
              >
                <rect
                  width="32"
                  height="32"
                  rx="6"
                  fill="#F7F9FB"
                  stroke="#0F172A"
                  strokeOpacity="0.14"
                  strokeWidth="1.5"
                />
                <path
                  d="M5 17h5l3-7 4 12 3-5h7"
                  fill="none"
                  stroke="#0284C7"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <circle cx="25" cy="8" r="2.4" fill="#059669" />
              </svg>
              <span className="text-[15px] font-semibold tracking-tight text-[#0F172A]">
                QnxMedWatch
              </span>
              <span className="hidden sm:inline-block text-[12px] font-mono text-[#64748B] border-l border-[#0F172A]/12 pl-2.5">
                QNX Neutrino 8.0 · IEC 62304
              </span>
            </div>

            <nav className="flex items-center gap-1" aria-label="Primary sections">
              <button
                type="button"
                onClick={() => switchView('studio')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] text-[13px] font-medium clinical-transition cursor-pointer ${
                  activeView === 'studio'
                    ? 'bg-[#EBF0F5] text-[#0F172A]'
                    : 'text-[#475569] hover:text-[#0F172A] hover:bg-[#F7F9FB]'
                }`}
              >
                <Activity className="w-4 h-4 text-[#0284C7]" strokeWidth={1.5} />
                <span>Telemetry Studio</span>
              </button>
              <button
                type="button"
                onClick={() => switchView('codelab')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] text-[13px] font-medium clinical-transition cursor-pointer ${
                  activeView === 'codelab'
                    ? 'bg-[#EBF0F5] text-[#0F172A]'
                    : 'text-[#475569] hover:text-[#0F172A] hover:bg-[#F7F9FB]'
                }`}
              >
                <BookOpen className="w-4 h-4 text-[#0284C7]" strokeWidth={1.5} />
                <span>QNX Safety Codelab</span>
              </button>
            </nav>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <WatchdogStatePill state={report.finalState} />
            <button
              type="button"
              onClick={() =>
                triggerDownload(
                  `qnx-medwatch-${report.scenarioId}.md`,
                  exportAuditReportMarkdown(report),
                  'text/markdown'
                )
              }
              className="hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] border border-[#0F172A]/12 bg-white text-[12px] font-medium text-[#0F172A] hover:bg-[#F7F9FB] clinical-transition cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[#475569]" strokeWidth={1.5} />
              <span>Audit (.md)</span>
            </button>
            <button
              type="button"
              onClick={() =>
                triggerDownload(
                  `qnx-medwatch-${report.scenarioId}.json`,
                  exportAuditReportJson(report),
                  'application/json'
                )
              }
              className="hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] bg-[#0369A1] text-white text-[12px] font-medium hover:bg-[#0284C7] clinical-transition cursor-pointer"
            >
              <FileJson className="w-3.5 h-3.5" strokeWidth={1.5} />
              <span>Export JSON</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-[1440px] mx-auto px-4 sm:px-6 py-5">
        {activeView === 'codelab' ? (
          <CodelabView
            onTryScenario={(targetScenarioId) => {
              handleSelectScenario(targetScenarioId);
              switchView('studio');
            }}
          />
        ) : (
          <div className="flex flex-col lg:flex-row gap-5 items-start">
            {/* Left Instrument Sidebar (272px on desktop) */}
            <aside className="w-full lg:w-[272px] shrink-0 space-y-4">
              {/* Clinical Fault Drills */}
              <div className="bg-white border border-[#0F172A]/10 rounded-[14px] p-4">
                <h1 className="text-[14px] font-semibold text-[#0F172A] mb-2">
                  Clinical safety drills
                </h1>
                <div className="space-y-1.5">
                  {CLINICAL_SCENARIOS.map((item) => {
                    const active = item.id === scenarioId;
                    const isNominal = item.id === 'nominal-icu-infusion';
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleSelectScenario(item.id)}
                        className={`w-full text-left px-3 py-2 rounded-[8px] border clinical-transition cursor-pointer ${
                          active
                            ? 'bg-[#EBF0F5] border-[#0284C7]/45 text-[#0F172A]'
                            : 'bg-transparent border-transparent text-[#475569] hover:bg-[#F7F9FB]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[13px] font-medium text-[#0F172A]">
                            {item.shortLabel}
                          </span>
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${
                              isNominal ? 'bg-[#059669]' : 'bg-[#DC2626]'
                            }`}
                          />
                        </div>
                        <div className="text-[11px] font-mono text-[#64748B] mt-0.5 truncate">
                          {item.actuatorMode}
                        </div>
                      </button>
                    );
                  })}
                </div>
                <p className="text-[12px] text-[#475569] mt-3 pt-3 border-t border-[#0F172A]/8 leading-4">
                  {scenario.summary}
                </p>
              </div>

              {/* Live Fault Injection Controls */}
              <div className="bg-white border border-[#0F172A]/10 rounded-[14px] p-4">
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-1.5">
                    <Zap className="w-4 h-4 text-[#0284C7]" strokeWidth={1.5} />
                    <h2 className="text-[14px] font-semibold text-[#0F172A]">
                      Fault injection
                    </h2>
                  </div>
                  {(faultInjection !== 'none' || report.clampEngaged) && (
                    <button
                      type="button"
                      onClick={handleResetAll}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[#0369A1] hover:underline cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" strokeWidth={1.5} />
                      Reset Safe Clamp
                    </button>
                  )}
                </div>

                <div className="space-y-1.5">
                  {[
                    {
                      id: 'jitter_400us' as FaultInjectionType,
                      label: 'Inject 400us Jitter',
                      desc: 'Breach CLOCK_MONOTONIC budget at T+16',
                    },
                    {
                      id: 'diverge_sensor_b' as FaultInjectionType,
                      label: 'Diverge Sensor B',
                      desc: 'Split optical encoder -28% vs ADC',
                    },
                    {
                      id: 'starve_watchdog' as FaultInjectionType,
                      label: 'Starve Watchdog',
                      desc: 'Stall procnto kick +12.5 ms',
                    },
                    {
                      id: 'corrupt_crc' as FaultInjectionType,
                      label: 'Corrupt CRC-16',
                      desc: 'Bit-flip pulse frames T+16..19',
                    },
                  ].map((btn) => {
                    const active = faultInjection === btn.id;
                    return (
                      <button
                        key={btn.id}
                        type="button"
                        onClick={() =>
                          setFaultInjection(active ? 'none' : btn.id)
                        }
                        className={`w-full text-left px-3 py-2 rounded-[8px] border clinical-transition cursor-pointer ${
                          active
                            ? 'bg-[#DC2626]/10 border-[#DC2626]/40 text-[#991B1B]'
                            : 'bg-[#F7F9FB] border-[#0F172A]/8 text-[#0F172A] hover:bg-[#EBF0F5]'
                        }`}
                      >
                        <div className="text-[12px] font-medium">{btn.label}</div>
                        <div className="text-[11px] text-[#64748B]">{btn.desc}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Pulse & Voter Threshold Sandbox */}
              <div className="bg-white border border-[#0F172A]/10 rounded-[14px] p-4 space-y-3">
                <div className="flex items-center gap-1.5">
                  <SlidersHorizontal
                    className="w-4 h-4 text-[#0284C7]"
                    strokeWidth={1.5}
                  />
                  <h2 className="text-[14px] font-semibold text-[#0F172A]">
                    Kernel safety limits
                  </h2>
                </div>

                <div>
                  <div className="flex justify-between text-[12px] mb-1">
                    <span className="text-[#475569]">Jitter budget</span>
                    <span className="font-mono tabular-nums text-[#0F172A]">
                      {jitterBudgetUs} us
                    </span>
                  </div>
                  <input
                    type="range"
                    min={100}
                    max={450}
                    step={25}
                    value={jitterBudgetUs}
                    onChange={(e) => setJitterBudgetUs(Number(e.target.value))}
                    aria-label="Jitter budget microseconds"
                    className="w-full accent-[#0284C7] cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-[12px] mb-1">
                    <span className="text-[#475569]">2-of-2 voter tolerance</span>
                    <span className="font-mono tabular-nums text-[#0F172A]">
                      {voterTolerancePct.toFixed(1)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1.0}
                    max={8.0}
                    step={0.5}
                    value={voterTolerancePct}
                    onChange={(e) => setVoterTolerancePct(Number(e.target.value))}
                    aria-label="Voter tolerance percentage"
                    className="w-full accent-[#0284C7] cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-[12px] mb-1">
                    <span className="text-[#475569]">Watchdog window</span>
                    <span className="font-mono tabular-nums text-[#0F172A]">
                      {watchdogWindowMs.toFixed(1)} ms
                    </span>
                  </div>
                  <input
                    type="range"
                    min={10.5}
                    max={20.0}
                    step={0.5}
                    value={watchdogWindowMs}
                    onChange={(e) => setWatchdogWindowMs(Number(e.target.value))}
                    aria-label="Watchdog window milliseconds"
                    className="w-full accent-[#0284C7] cursor-pointer"
                  />
                </div>
              </div>
            </aside>

            {/* Right Main Telemetry Column */}
            <div className="flex-1 min-w-0 space-y-4">
              {/* 4 Pure Stat Cards (no mini sparklines) */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="bg-white border border-[#0F172A]/10 rounded-[12px] p-4">
                  <div className="text-[12px] text-[#475569]">Peak pulse jitter</div>
                  <div
                    className={`text-[22px] leading-7 font-semibold font-mono tabular-nums mt-1 ${
                      report.maxJitterUs > report.clockConfig.jitterBudgetUs
                        ? 'text-[#DC2626]'
                        : 'text-[#0F172A]'
                    }`}
                  >
                    {report.maxJitterUs} us
                  </div>
                  <div className="text-[12px] text-[#64748B] font-mono tabular-nums mt-1">
                    p99 {report.p99JitterUs} us vs {report.clockConfig.jitterBudgetUs} us limit
                  </div>
                </div>

                <div className="bg-white border border-[#0F172A]/10 rounded-[12px] p-4">
                  <div className="text-[12px] text-[#475569]">2-of-2 voter divergence</div>
                  <div
                    className={`text-[22px] leading-7 font-semibold font-mono tabular-nums mt-1 ${
                      report.voterDisagreements > 0
                        ? 'text-[#DC2626]'
                        : 'text-[#0F172A]'
                    }`}
                  >
                    {maxDeltaPct.toFixed(2)}%
                  </div>
                  <div className="text-[12px] text-[#64748B] font-mono tabular-nums mt-1">
                    {report.voterDisagreements} trips vs {report.clockConfig.voterTolerancePct.toFixed(1)}% limit
                  </div>
                </div>

                <div className="bg-white border border-[#0F172A]/10 rounded-[12px] p-4">
                  <div className="text-[12px] text-[#475569]">Max watchdog kick</div>
                  <div
                    className={`text-[22px] leading-7 font-semibold font-mono tabular-nums mt-1 ${
                      report.missedKicks > 0 ? 'text-[#DC2626]' : 'text-[#0F172A]'
                    }`}
                  >
                    {maxKickMs.toFixed(2)} ms
                  </div>
                  <div className="text-[12px] text-[#64748B] font-mono tabular-nums mt-1">
                    {report.missedKicks} missed vs {(report.clockConfig.watchdogWindowUs / 1000).toFixed(1)} ms window
                  </div>
                </div>

                <div className="bg-white border border-[#0F172A]/10 rounded-[12px] p-4">
                  <div className="text-[12px] text-[#475569]">Actuator clamp output</div>
                  <div
                    className={`text-[22px] leading-7 font-semibold font-mono tabular-nums mt-1 ${
                      report.clampEngaged ? 'text-[#DC2626]' : 'text-[#059669]'
                    }`}
                  >
                    {latestFlow.toFixed(1)} {activeFlowUnit}
                  </div>
                  <div className="text-[12px] text-[#64748B] font-mono tabular-nums mt-1">
                    {report.clampEngaged
                      ? `Clamped in ${report.timeToSafeHoldUs ?? 0} us`
                      : 'Closed-loop active'}
                  </div>
                </div>
              </div>

              {/* Clamp Alert Strip when engaged */}
              {report.clampEngaged && (
                <div className="bg-[#DC2626]/8 border border-[#DC2626]/30 rounded-[12px] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <ShieldAlert
                      className="w-4 h-4 text-[#DC2626] shrink-0"
                      strokeWidth={1.75}
                    />
                    <span className="text-[13px] font-medium text-[#991B1B]">
                      Hardware safety clamp engaged ({report.finalState}): actuator flow locked to 0.0 {activeFlowUnit}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleResetAll}
                    className="px-3 py-1 rounded-[8px] bg-white border border-[#DC2626]/30 text-[12px] font-medium text-[#991B1B] hover:bg-[#FEF2F2] clinical-transition cursor-pointer"
                  >
                    Reset Safe Clamp
                  </button>
                </div>
              )}

              {/* Focal Point 1: Live Waveform + Jitter Strip + 2-of-2 Voter Pipeline */}
              <SafetyMonitorVisual
                report={report}
                selectedTick={selectedTick}
                onSelectTick={setSelectedTick}
              />

              {/* Focal Point 2: Transition Ledger + IEC 62304 Hazard Proof Table */}
              <TransitionAndHazardPanel
                report={report}
                selectedTick={selectedTick}
                onSelectTick={setSelectedTick}
              />
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
