export function completionAvailability({
  editable,
  recording,
  realCount,
  remainingSets,
}: {
  editable: boolean;
  recording: boolean;
  realCount: number;
  remainingSets: number;
}) {
  const button = editable && recording && realCount > 0;
  return { button, pill: button && remainingSets > 0, sticky: button && remainingSets === 0 };
}
