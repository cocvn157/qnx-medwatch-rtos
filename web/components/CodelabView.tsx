import React, { useState } from 'react';
import { ArrowRight, BookOpen, CheckCircle2, Code2, Play } from 'lucide-react';
import { QNX_MED_CODELAB, type CodelabModule } from '../../shared/codelab';

interface CodelabViewProps {
  onTryScenario: (scenarioId: string) => void;
}

const MODULE_TO_SCENARIO: Record<string, string> = {
  'codelab-1-monotonic-pulse': 'timer-jitter-overrun',
  'codelab-2-dual-voter': 'sensor-voter-divergence',
  'codelab-3-crc16-fsm': 'sensor-voter-divergence',
  'codelab-4-procnto-starvation': 'watchdog-starvation',
  'codelab-5-iec62304-audit': 'nominal-icu-infusion',
};

export const CodelabView: React.FC<CodelabViewProps> = ({ onTryScenario }) => {
  const [activeIndex, setActiveIndex] = useState(0);
  const [selectedAnswers, setSelectedAnswers] = useState<Record<string, number>>({});
  const [verifiedIds, setVerifiedIds] = useState<Record<string, boolean>>({});

  const current: CodelabModule = QNX_MED_CODELAB[activeIndex];
  const chosenOption = selectedAnswers[current.id];
  const completedCount = Object.values(verifiedIds).filter(Boolean).length;

  const handleChooseOption = (optionIndex: number) => {
    setSelectedAnswers((prev) => ({ ...prev, [current.id]: optionIndex }));
    if (optionIndex === current.checkQuestion.correctIndex) {
      setVerifiedIds((prev) => ({ ...prev, [current.id]: true }));
    }
  };

  return (
    <div className="space-y-4">
      {/* Codelab Header Banner */}
      <div className="bg-white border border-[#0F172A]/10 rounded-[14px] p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-[#0284C7]" strokeWidth={1.5} />
            <h1 className="text-[18px] leading-6 font-semibold text-[#0F172A]">
              QNX Medical RTOS Safety Codelab
            </h1>
          </div>
          <p className="text-[13px] text-[#475569] mt-1">
            Five hands-on modules covering CLOCK_MONOTONIC pulses, 2-of-2 redundant voting, CRC-16 frames, and IEC 62304 Class C failsafes
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div className="text-right">
            <div className="text-[12px] text-[#475569]">Verification progress</div>
            <div className="text-[15px] font-semibold font-mono tabular-nums text-[#0F172A]">
              {completedCount} / {QNX_MED_CODELAB.length} modules
            </div>
          </div>
          <div className="w-28 h-2 bg-[#EBF0F5] rounded-full overflow-hidden border border-[#0F172A]/8">
            <div
              className="h-full bg-[#059669] clinical-transition"
              style={{ width: `${(completedCount / QNX_MED_CODELAB.length) * 100}%` }}
            />
          </div>
        </div>
      </div>

      {/* Main Split: Left Module Rail + Right Module Content */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <aside className="lg:col-span-4 bg-white border border-[#0F172A]/10 rounded-[14px] p-3 space-y-1">
          {QNX_MED_CODELAB.map((mod, idx) => {
            const active = idx === activeIndex;
            const done = Boolean(verifiedIds[mod.id]);
            return (
              <button
                key={mod.id}
                type="button"
                onClick={() => setActiveIndex(idx)}
                className={`w-full text-left px-3 py-2.5 rounded-[10px] border clinical-transition cursor-pointer flex items-start gap-2.5 ${
                  active
                    ? 'bg-[#EBF0F5] border-[#0284C7]/40 text-[#0F172A]'
                    : 'bg-transparent border-transparent text-[#475569] hover:bg-[#F7F9FB]'
                }`}
              >
                <span
                  className={`mt-0.5 w-5 h-5 rounded-full text-[11px] font-mono tabular-nums flex items-center justify-center shrink-0 ${
                    done
                      ? 'bg-[#059669] text-white'
                      : active
                        ? 'bg-[#0284C7] text-white'
                        : 'bg-[#EBF0F5] text-[#475569]'
                  }`}
                >
                  {done ? '✓' : mod.stepNumber}
                </span>
                <div className="min-w-0">
                  <div className="text-[13px] font-medium text-[#0F172A] leading-5">
                    {mod.title}
                  </div>
                  <div className="text-[11px] font-mono text-[#64748B] mt-0.5 tabular-nums">
                    {mod.durationMin} min · {mod.qnxApiFocus}
                  </div>
                </div>
              </button>
            );
          })}
        </aside>

        <section className="lg:col-span-8 bg-white border border-[#0F172A]/10 rounded-[14px] p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="text-[12px] font-mono text-[#0369A1]">
                Module {current.stepNumber} of {QNX_MED_CODELAB.length} · {current.qnxApiFocus}
              </div>
              <h2 className="text-[18px] leading-6 font-semibold text-[#0F172A] mt-1">
                {current.title}
              </h2>
            </div>

            <button
              type="button"
              onClick={() => onTryScenario(MODULE_TO_SCENARIO[current.id] ?? 'nominal-icu-infusion')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] bg-[#0369A1] text-white text-[12px] font-medium hover:bg-[#0284C7] clinical-transition cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" strokeWidth={1.75} />
              Open matching drill in Studio
            </button>
          </div>

          <div className="bg-[#F7F9FB] border border-[#0F172A]/8 rounded-[10px] p-3.5">
            <div className="text-[12px] font-medium text-[#0F172A]">Objective</div>
            <p className="text-[13px] text-[#475569] mt-1">{current.objective}</p>
            <p className="text-[13px] text-[#0F172A] mt-2 leading-5">{current.explanation}</p>
          </div>

          <div>
            <div className="flex items-center gap-1.5 text-[12px] font-medium text-[#475569] mb-1.5">
              <Code2 className="w-4 h-4 text-[#0284C7]" strokeWidth={1.5} />
              <span>QNX Neutrino 8.0 C Reference Snippet</span>
            </div>
            <pre className="bg-[#EBF0F5] border border-[#0F172A]/10 rounded-[10px] p-3.5 text-[12px] leading-5 font-mono text-[#0F172A] overflow-x-auto">
              <code>{current.cSnippet}</code>
            </pre>
          </div>

          <div className="bg-[#0284C7]/6 border border-[#0284C7]/20 rounded-[10px] p-3 text-[13px] text-[#0F172A]">
            <span className="font-medium text-[#0369A1]">Lab verification: </span>
            {current.verificationNote}
          </div>

          {/* Interactive Comprehension Check */}
          <div className="border-t border-[#0F172A]/10 pt-4">
            <div className="text-[13px] font-semibold text-[#0F172A] mb-2">
              Safety checkpoint: {current.checkQuestion.prompt}
            </div>
            <div className="space-y-2">
              {current.checkQuestion.options.map((opt, optIdx) => {
                const isSelected = chosenOption === optIdx;
                const isCorrect = optIdx === current.checkQuestion.correctIndex;
                return (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => handleChooseOption(optIdx)}
                    className={`w-full text-left px-3.5 py-2.5 rounded-[8px] border text-[13px] clinical-transition cursor-pointer flex items-center justify-between gap-2 ${
                      isSelected && isCorrect
                        ? 'bg-[#059669]/10 border-[#059669]/40 text-[#0F172A]'
                        : isSelected && !isCorrect
                          ? 'bg-[#DC2626]/10 border-[#DC2626]/40 text-[#991B1B]'
                          : 'bg-[#F7F9FB] border-[#0F172A]/10 text-[#0F172A] hover:bg-[#EBF0F5]'
                    }`}
                  >
                    <span>{opt}</span>
                    {isSelected && isCorrect && (
                      <CheckCircle2 className="w-4 h-4 text-[#059669] shrink-0" strokeWidth={1.75} />
                    )}
                  </button>
                );
              })}
            </div>

            {chosenOption !== undefined && (
              <div
                className={`mt-2.5 text-[12px] p-2.5 rounded-[8px] ${
                  chosenOption === current.checkQuestion.correctIndex
                    ? 'bg-[#059669]/10 text-[#047857]'
                    : 'bg-[#DC2626]/10 text-[#991B1B]'
                }`}
              >
                {chosenOption === current.checkQuestion.correctIndex
                  ? `Verified: ${current.checkQuestion.rationale}`
                  : 'Not quite — review the QNX RTOS mechanism above and try another option.'}
              </div>
            )}
          </div>

          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              disabled={activeIndex === 0}
              onClick={() => setActiveIndex((i) => Math.max(0, i - 1))}
              className="px-3 py-1.5 rounded-[8px] border border-[#0F172A]/12 text-[12px] font-medium text-[#475569] disabled:opacity-40 hover:bg-[#F7F9FB] clinical-transition cursor-pointer"
            >
              Previous module
            </button>

            <button
              type="button"
              disabled={activeIndex === QNX_MED_CODELAB.length - 1}
              onClick={() =>
                setActiveIndex((i) => Math.min(QNX_MED_CODELAB.length - 1, i + 1))
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] bg-[#0F172A] text-white text-[12px] font-medium disabled:opacity-40 hover:bg-[#1E293B] clinical-transition cursor-pointer"
            >
              <span>Next module</span>
              <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.5} />
            </button>
          </div>
        </section>
      </div>
    </div>
  );
};
