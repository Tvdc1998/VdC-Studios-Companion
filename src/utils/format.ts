/** Run time of a video or track as "42 min" or "1 h 05 min". Jellyfin sends 100 ns ticks. */
export function formatRuntime(ticks: number | null | undefined): string | null {
  if (!ticks || ticks <= 0) return null;
  const totalMinutes = Math.round(ticks / 600_000_000);
  if (totalMinutes < 1) return '< 1 min';
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes} min`;
  if (minutes === 0) return `${hours} h`;
  return `${hours} h ${String(minutes).padStart(2, '0')} min`;
}

/** Exact length of a track as "3:12" (or "1:02:03" for long tracks). */
export function formatTrackTime(ticks: number | null | undefined): string | null {
  if (!ticks || ticks <= 0) return null;
  const totalSeconds = Math.round(ticks / 10_000_000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

/** Sum of run times, for example for all tracks of an album. */
export function totalRuntime(ticksList: Array<number | null | undefined>): number | null {
  let sum = 0;
  for (const ticks of ticksList) {
    if (typeof ticks === 'number' && ticks > 0) sum += ticks;
  }
  return sum > 0 ? sum : null;
}
