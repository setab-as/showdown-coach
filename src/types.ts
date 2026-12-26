export type Side = 'p1' | 'p2';
export interface Mon {
  species: string;
  types: string[];     // current types, after Tera
  hp: number;          // 0 to 100
  shown: string[];     // ids of moves used so far this game
}
export interface PlayedAction {
  kind: 'move' | 'switch' | 'none';   // 'none': knocked out or prevented before acting
  id: string;                         // move id, or species switched to; '' for 'none'
  tera: boolean;
}
export interface GameTurn {
  turn: number;
  own: Mon; opposing: Mon;            // active when the turn started
  bench: Mon[];                       // the player's other Pokémon that can still fight
  ownHazards: string[]; opposingHazards: string[];   // hazard move ids on each side
  played: PlayedAction; reply: PlayedAction;
  fainted: string | null;             // the player's first Pokémon to faint this turn
  faintedTo: string | null;           // id of the attack that did it, null if it was not an attack
  immune: boolean;                    // the player's attack did nothing to `opposing`
}
export interface TeamMember { species: string; types: string[]; moves: string[]; teraType: string | null }
export interface LuckCount { crits: number; misses: number; lostTurns: number }
export interface Game {
  id: string; opponent: string; side: Side; result: 'win' | 'loss' | 'tie';
  teamKnown: boolean;
  team: TeamMember[];                 // from the pasted team, else moves shown in the game and no Tera type
  turns: GameTurn[];
  luck: { against: LuckCount; inFavour: LuckCount };
}
export type HabitId = 'stayed-in' | 'bad-switch-in' | 'over-switched' | 'tera-held'
  | 'skipped-hazards' | 'skipped-removal' | 'bad-setup' | 'hit-immunity';
export type Fix = { kind: 'switch' | 'stay' | 'other' | 'not-setup' | 'tera' } | { kind: 'move'; moveIds: string[] };
export interface HabitTurn {
  habit: HabitId; turn: number;
  pokemon: string;                    // the player's Pokémon it is about; for switches, the one sent in
  versus: string;
  knockedOut: boolean;                // `pokemon` fainted this turn
  fix: Fix;
}
export interface PricedTurn extends HabitTurn {
  playedLabel: string;                // what the player did, in words
  fixLabel: string | null;            // the action it was compared with; null when not priced
  cost: number | null;                // points, against the opponent's real reply
  costExpected: number | null;        // points, against the replies the engine expected
}
export interface PricedGame {
  id: string; opponent: string; result: Game['result']; teamKnown: boolean;
  turns: PricedTurn[];
  notRebuilt: number[];               // turns the engine could not set up, so they have no price
  luck: Game['luck'];
  pricedWith: string;                 // engine version and settings
}
