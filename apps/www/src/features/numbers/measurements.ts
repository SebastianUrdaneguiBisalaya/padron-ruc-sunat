// Measured results: see the tables in the benchmarks directory of the repository.

export type StageId = "download" | "verify" | "load" | "index";
export type FileId = "zip" | "database";

export const stages: readonly { id: StageId; seconds: number; color: string }[] = [
  { id: "download", seconds: 26.8, color: "bg-step-1" },
  { id: "verify", seconds: 5.6, color: "bg-ink" },
  { id: "load", seconds: 45.9, color: "bg-step-4" },
  { id: "index", seconds: 43.2, color: "bg-step-3" },
];

/** Each square is 10 MB. */
export const files: readonly { id: FileId; size: string; squares: number; color: string }[] = [
  { id: "zip", size: "397 MB", squares: 40, color: "bg-step-3" },
  { id: "database", size: "2.12 GB", squares: 212, color: "bg-step-4" },
];

/** The colour of each second of the sync. */
export function secondColors(): string[] {
  const total = stages.reduce((sum, { seconds }) => sum + seconds, 0);
  return Array.from({ length: Math.ceil(total) }, (_, second) => {
    let end = 0;
    const stage = stages.find(({ seconds }) => {
      end += seconds;
      return end > second + 0.25;
    });
    return stage?.color ?? "bg-step-3";
  });
}
