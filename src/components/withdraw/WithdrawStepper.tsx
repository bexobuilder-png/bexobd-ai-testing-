import { Check } from 'lucide-react';

interface WithdrawStepperProps {
  currentStage: 1 | 2 | 3;
}

const STAGES = [
  { id: 1, label: 'মাধ্যম নির্বাচন' },
  { id: 2, label: 'পরিমাণ নির্বাচন' },
  { id: 3, label: 'যাচাই করুন' }
] as const;

export default function WithdrawStepper({ currentStage }: WithdrawStepperProps) {
  return (
    <div className="px-4 py-3 bg-zinc-50 dark:bg-zinc-900/60 border-b border-zinc-200 dark:border-zinc-800">
      <div className="flex items-center justify-between max-w-md mx-auto">
        {STAGES.map((stage, idx) => {
          const isCompleted = currentStage > stage.id;
          const isActive = currentStage === stage.id;
          return (
            <div key={stage.id} className="flex items-center flex-1 last:flex-none">
              <div className="flex flex-col items-center gap-1 min-w-[74px]">
                <span
                  className={`w-7 h-7 rounded-[8px] text-xs font-bold flex items-center justify-center transition-colors tabular-nums ${
                    isCompleted
                      ? 'bg-[#c2410c] text-white'
                      : isActive
                      ? 'bg-[#c2410c] text-white ring-4 ring-[#c2410c]/15'
                      : 'bg-zinc-200 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300'
                  }`}
                >
                  {isCompleted ? <Check className="w-3.5 h-3.5" strokeWidth={2} /> : stage.id}
                </span>
                <span
                  className={`text-[11px] font-bold text-center whitespace-nowrap ${
                    isCompleted || isActive
                      ? 'text-[#c2410c] dark:text-orange-400'
                      : 'text-zinc-500 dark:text-zinc-400'
                  }`}
                >
                  {stage.label}
                </span>
              </div>
              {idx < STAGES.length - 1 && (
                <div
                  className={`flex-1 h-0.5 mx-1.5 -mt-4 rounded-sm transition-colors ${
                    currentStage > stage.id
                      ? 'bg-[#c2410c]'
                      : 'bg-zinc-200 dark:bg-zinc-800'
                  }`}
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
