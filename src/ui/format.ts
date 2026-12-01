import type { Journey } from '@/types';

export function formatRouteCardSentence(journey: Journey): string {
  const transferPart =
    journey.transfers === 1 ? '1 transfer' : `${journey.transfers} transfers`;
  const statusPart = journey.requiresAssistance
    ? 'requires assistance'
    : journey.unverified
      ? 'elevator status unverified'
      : 'all elevators in service';
  const notePart =
    journey.notes.length > 0 ? `. ${journey.notes.map((n) => n.text).join(' ')}` : '';
  return `${journey.totalMinutes} minutes, ${transferPart}, ${statusPart}${notePart}`;
}
