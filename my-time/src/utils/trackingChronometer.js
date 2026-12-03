import { formatTrackingMinutes } from './taskSessionHistory';

export const formatChronometerDuration = (milliseconds) => {
  const totalSeconds = Math.floor((Number.isFinite(milliseconds) ? Math.max(0, milliseconds) : 0) / 1000);
  if (totalSeconds >= 3600) return formatTrackingMinutes(totalSeconds / 60);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
};
