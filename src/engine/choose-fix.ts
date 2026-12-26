import { isBoostingMove } from '../habits.ts';
import type { Fix, Mon } from '../types.ts';

/** The engine writes a choice as `switch 3`, `move earthquake`, or `move uturn terastallize > switch 3`. */
interface Action {
  move: string | null;
  bringsIn: string | null;   // the switch it makes or ends in, such as `switch 3`
  tera: boolean;
}

function read(choice: string): Action {
  const [action, followUp] = choice.split(' > ') as [string, string?];
  const [kind, id, ...extras] = action.split(' ');
  return {
    move: kind === 'move' ? id! : null,
    bringsIn: kind === 'switch' ? action : followUp ?? null,
    tera: extras.includes('terastallize'),
  };
}

function fits(action: Action, fix: Fix, played: Action | null, user: Mon): boolean {
  const { move, bringsIn, tera } = action;
  if (fix.kind === 'tera') {
    return tera && (!played || (move === played.move && (bringsIn === null || bringsIn === played.bringsIn)));
  }
  if (tera) return false;
  switch (fix.kind) {
    case 'switch': return move === null;
    case 'stay': return move !== null;
    case 'move': return move !== null && fix.moveIds.includes(move);
    case 'not-setup': return move === null || !isBoostingMove(move, user);
    case 'other': return !played || (played.move ? move !== played.move : bringsIn !== played.bringsIn);
  }
}

/** The options that would have been the fix. `played` is what the player did, null when that is not known. */
export function fittingOptions<T extends { choice: string }>(
  options: T[], fix: Fix, played: string | null, user: Mon,
): T[] {
  const done = played === null ? null : read(played);
  return options.filter(option => fits(read(option.choice), fix, done, user));
}

/** The option with the highest `ev`, the engine's value of it for the side that chooses. */
export function bestOf<T extends { ev: number }>(options: T[]): T | null {
  return options.reduce<T | null>((best, option) => (best && best.ev >= option.ev ? best : option), null);
}
