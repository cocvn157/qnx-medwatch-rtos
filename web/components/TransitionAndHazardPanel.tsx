import React, { useState } from 'react';
import { CheckCircle2, FileText, ListChecks, ShieldAlert } from 'lucide-react';
import type { KernelSimulationReport } from '../../shared/safetyKernel';

interface TransitionAndHazardPanelProps {
  report: KernelSimulationReport;
  selectedTick: number;
  onSelectTick: (tick: number) => void;
}

export const TransitionAndHazardPanel: React.FC<TransitionAndHazardPanelProps> = ({
  report,
  selectedTick,
  onSelectTick,
}) => {
  const [ledgerTab, setLedgerTab] = useState<'transitions' | 'frames'>('transitions');

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
      {/* Wide Left Block: Fail-Safe State Transition Ledger / Tick Inspector */}
      <section className="xl:col-span-7 bg-white border border-[#0F172A]/10 rounded-[14px] p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2">
            <FileText className="w-4 h-4 text-[#0284C7]" strokeWidth={1.5} />
            <h2 className="text-[16px] leading-6 font-semibold text-[#0F172A]">
              Fail-safe state transition ledger
            </h2>
          </div>

          <div className="inline-flex bg-[#EBF0F5] p-1 rounded-[8px] border border-[#0F172A]/8">
            <button
              type="button"
              onClick={() => setLedgerTab('transitions')}
              className={`px-3 py-1 rounded-[6px] text-[12px] font-medium clinical-transition cursor-pointer ${
                ledgerTab === 'transitions'
                  ? 'bg-white text-[#0F172A] shadow-xs'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              Transitions ({report.transitions.length})
            </button>
            <button
              type="button"
              onClick={() => setLedgerTab('frames')}
              className={`px-3 py-1 rounded-[6px] text-[12px] font-medium clinical-transition cursor-pointer ${
                ledgerTab === 'frames'
                  ? 'bg-white text-[#0F172A] shadow-xs'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              Pulse frames ({report.samples.length})
            </button>
          </div>
        </div>

        {ledgerTab === 'transitions' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#0F172A]/10 text-[12px] font-medium text-[#475569]">
                  <th className="py-2 pr-3">Tick</th>
                  <th className="py-2 pr-3">Transition</th>
                  <th className="py-2 pr-3">Trigger</th>
                  <th className="py-2 pr-3">Mitigation</th>
                  <th className="py-2 text-right">Hazard</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#0F172A]/8 text-[13px]">
                {report.transitions.map((t) => {
                  const isFault =
                    t.to === 'SAFE_HOLD_CLAMPED' || t.to === 'FAULT_LOCKOUT';
                  const isActive = t.tick === selectedTick;
                  return (
                    <tr
                      key={t.id}
                      onClick={() => onSelectTick(t.tick)}
                      className={`cursor-pointer clinical-transition ${
                        isActive
                          ? 'bg-[#0284C7]/8'
                          : 'hover:bg-[#F7F9FB]'
                      }`}
                    >
                      <td className="py-2.5 pr-3 font-mono tabular-nums text-[#0F172A] whitespace-nowrap">
                        T+{t.tick} ({t.timestampMs.toFixed(0)}ms)
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-[12px] whitespace-nowrap">
                        <span className="text-[#475569]">{t.from}</span>
                        <span className="mx-1.5 text-[#64748B]">→</span>
                        <span
                          className={
                            isFault
                              ? 'text-[#B91C1C] font-medium'
                              : t.to === 'DEGRADED'
                                ? 'text-[#B45309] font-medium'
                                : 'text-[#047857] font-medium'
                          }
                        >
                          {t.to}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 text-[#0F172A]">{t.trigger}</td>
                      <td className="py-2.5 pr-3 text-[#475569]">{t.mitigationAction}</td>
                      <td className="py-2.5 text-right font-mono text-[12px] text-[#0369A1] whitespace-nowrap">
                        {t.iecHazardId}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="max-h-[300px] overflow-y-auto overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 bg-white">
                <tr className="border-b border-[#0F172A]/10 text-[12px] font-medium text-[#475569]">
                  <th className="py-2 pr-3">Tick</th>
                  <th className="py-2 pr-3">Jitter</th>
                  <th className="py-2 pr-3">Delta</th>
                  <th className="py-2 pr-3">CRC-16</th>
                  <th className="py-2 pr-3">Kick</th>
                  <th className="py-2 pr-3">State</th>
                  <th className="py-2 text-right">Output</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#0F172A]/8 text-[12px] font-mono tabular-nums">
                {report.samples.map((s) => {
                  const isActive = s.tick === selectedTick;
                  return (
                    <tr
                      key={s.tick}
                      onClick={() => onSelectTick(s.tick)}
                      className={`cursor-pointer clinical-transition ${
                        isActive ? 'bg-[#0284C7]/8' : 'hover:bg-[#F7F9FB]'
                      }`}
                    >
                      <td className="py-2 pr-3 text-[#0F172A]">T+{s.tick}</td>
                      <td
                        className={`py-2 pr-3 ${
                          s.jitterUs > report.clockConfig.jitterBudgetUs
                            ? 'text-[#B91C1C] font-medium'
                            : 'text-[#475569]'
                        }`}
                      >
                        {s.jitterUs} us
                      </td>
                      <td
                        className={`py-2 pr-3 ${
                          !s.voterAgreed ? 'text-[#B91C1C] font-medium' : 'text-[#475569]'
                        }`}
                      >
                        {s.voterDeltaPct.toFixed(2)}%
                      </td>
                      <td
                        className={`py-2 pr-3 ${
                          !s.crcValid ? 'text-[#B91C1C] font-medium' : 'text-[#475569]'
                        }`}
                      >
                        {s.crc16Hex}
                      </td>
                      <td
                        className={`py-2 pr-3 ${
                          s.watchdogMissed ? 'text-[#B91C1C] font-medium' : 'text-[#475569]'
                        }`}
                      >
                        {(s.watchdogKickLatencyUs / 1000).toFixed(2)} ms
                      </td>
                      <td className="py-2 pr-3 text-[#0F172A]">{s.state}</td>
                      <td className="py-2 text-right text-[#0F172A]">
                        {s.flowOutputMlHr.toFixed(1)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Narrow Right Block: IEC 62304 Hazard Proof Table */}
      <section className="xl:col-span-5 bg-white border border-[#0F172A]/10 rounded-[14px] p-5">
        <div className="flex items-center gap-2 mb-4">
          <ListChecks className="w-4 h-4 text-[#0284C7]" strokeWidth={1.5} />
          <h2 className="text-[16px] leading-6 font-semibold text-[#0F172A]">
            IEC 62304 hazard proof matrix
          </h2>
        </div>

        <div className="space-y-2.5">
          {report.hazards.map((hazard) => {
            const isMitigated = hazard.status === 'MITIGATED';
            const isPass = hazard.status === 'PASS';
            return (
              <div
                key={hazard.id}
                className="bg-[#F7F9FB] border border-[#0F172A]/8 rounded-[10px] p-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    {isPass ? (
                      <CheckCircle2
                        className="w-4 h-4 text-[#059669] shrink-0"
                        strokeWidth={1.5}
                      />
                    ) : (
                      <ShieldAlert
                        className="w-4 h-4 text-[#0284C7] shrink-0"
                        strokeWidth={1.5}
                      />
                    )}
                    <span className="text-[13px] font-medium text-[#0F172A] truncate">
                      {hazard.title}
                    </span>
                  </div>

                  <span
                    className={`px-2 py-0.5 rounded-[6px] text-[11px] font-mono font-medium shrink-0 ${
                      isPass
                        ? 'bg-[#059669]/12 text-[#047857]'
                        : isMitigated
                          ? 'bg-[#0284C7]/12 text-[#0369A1]'
                          : 'bg-[#DC2626]/12 text-[#B91C1C]'
                    }`}
                  >
                    {hazard.status}
                  </span>
                </div>

                <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[12px] text-[#475569] font-mono tabular-nums">
                  <span>
                    {hazard.id} · {hazard.threshold}
                  </span>
                  <span className="text-[#0F172A]">{hazard.observed}</span>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
