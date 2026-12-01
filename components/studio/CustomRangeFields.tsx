'use client';

interface CustomRangeFieldsProps {
  customStart: string;
  customEnd: string;
  minStartDate?: string;
  maxDate?: string;
  hasLiveIssue: boolean;
  noteText: string;
  startLabel: string;
  endLabel: string;
  warningText: string;
  disabled: boolean;
  onStartChange: (value: string) => void;
  onEndChange: (value: string) => void;
}

export function CustomRangeFields({
  customStart,
  customEnd,
  minStartDate,
  maxDate,
  hasLiveIssue,
  noteText,
  startLabel,
  endLabel,
  warningText,
  disabled,
  onStartChange,
  onEndChange,
}: CustomRangeFieldsProps) {
  return (
    <div className="space-y-3 rounded-lg border border-line bg-field p-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="min-w-0">
          <label htmlFor="custom-start" className="block text-[11px] text-muted">
            {startLabel}
          </label>
          <input
            id="custom-start"
            type="date"
            value={customStart}
            onChange={(event) => onStartChange(event.target.value)}
            min={minStartDate}
            max={maxDate}
            aria-invalid={hasLiveIssue ? true : undefined}
            aria-describedby="custom-note"
            className="mt-1.5 w-full min-w-0 appearance-none rounded-md border border-line-strong bg-surface px-3 py-2 font-mono text-base text-fg focus:border-accent sm:text-xs"
            disabled={disabled}
          />
        </div>
        <div className="min-w-0">
          <label htmlFor="custom-end" className="block text-[11px] text-muted">
            {endLabel}
          </label>
          <input
            id="custom-end"
            type="date"
            value={customEnd}
            onChange={(event) => onEndChange(event.target.value)}
            min={customStart || undefined}
            max={maxDate}
            aria-invalid={hasLiveIssue ? true : undefined}
            aria-describedby="custom-note"
            className="mt-1.5 w-full min-w-0 appearance-none rounded-md border border-line-strong bg-surface px-3 py-2 font-mono text-base text-fg focus:border-accent sm:text-xs"
            disabled={disabled}
          />
        </div>
      </div>

      <div className="flex flex-col gap-1.5 text-[11px]">
        <p
          id="custom-note"
          className={`font-mono ${hasLiveIssue ? 'text-accent' : 'text-muted'}`}
        >
          {noteText}
        </p>
        <div className="flex items-start gap-2 rounded-md border border-warn-line bg-warn-bg px-3 py-2 text-fg">
          <span className="mt-px font-mono text-[11px] font-bold text-accent">!</span>
          <span className="text-[11px] leading-relaxed">{warningText}</span>
        </div>
      </div>
    </div>
  );
}
