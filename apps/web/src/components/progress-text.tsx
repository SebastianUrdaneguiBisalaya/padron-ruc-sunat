import { Progress, ProgressLabel, ProgressValue } from "@peru-ruc-lookup/ui/components/progress";

interface ProgressTextProps {
  label: string;
  /** From 0 to 100. */
  value: number;
}

/** What an operation has done, with its bar and percentage. It is the content of a toast. */
export function ProgressText({ label, value }: ProgressTextProps) {
  return (
    <Progress value={Math.floor(value)} className="w-56 gap-2">
      <ProgressLabel className="max-w-44 truncate">{label}</ProgressLabel>
      <ProgressValue />
    </Progress>
  );
}
