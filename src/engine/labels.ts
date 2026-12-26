import type { PlayedTurn } from '@fulllifegames/eval-engine';
import type { Side } from '../types.ts';

const TERA = 'Tera + ';

/** An option in plain words, from the engine's label: `Shadow Ball`, `→ Kingambit`, `Tera + U-turn → Iron Moth`. */
export function optionLabel(label: string, teraType: string | null): string {
  const words = label.replace(TERA, '').replace(/^→ /, 'switch to ').replace(' → ', ' to ');
  return label.startsWith(TERA) ? `${words} with Tera ${teraType ?? ''}`.trimEnd() : words;
}

/** What the player did, in the same words. */
export function playedLabel(played: PlayedTurn, side: Side, teraType: string | null): string {
  const action = played[side];
  if (!action) return played.prevented?.[side] === 'faint' ? 'knocked out before moving' : 'could not move';
  if (action.kind === 'switch') return optionLabel(`→ ${action.species ?? action.name}`, null);
  const target = action.pivotTarget ? ` → ${action.pivotTarget}` : '';
  return optionLabel(`${action.tera ? TERA : ''}${action.name}${target}`, teraType);
}
