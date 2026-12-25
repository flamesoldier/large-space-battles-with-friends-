// Vassals (owner, 25 Dec 2026: "an option that's like conquering but so the other players can still have fun"). One player
// asks another to become their vassal, or offers to become theirs; the other has to accept. The vassal can never undo it: it
// ends when the lord is knocked out (every vassal of theirs is free) or declares war on them (that one is). A vassal is allied with their lord and has the lord's relations with everyone else; they can't change
// them, can't send pirates against the lord or the lord's allies, can't send credits to the lord's enemies, and every world they
// take goes to the lord (their old ones won back too). His answers: vassals share the lord's win; a lord who becomes a vassal
// brings their vassals along to the new lord (so nobody is ever a vassal's vassal).
//
// Data: world.vassals = { [vassal id]: { lord, t } }; world.vassalAsks = [{ from, to, t, serve? }]: `from` asks `to` to be their
// vassal, or with serve: true offers to be `to`'s vassal.
// The relations themselves are written into world.relations (followLords in world.js), so everything else just reads those.
// The actions (askVassal, acceptVassal, declineVassal) are in world.js with the rest of diplomacy.

/** The player `pid` is a vassal of, or null. */
export const lordOf = (world, pid) => world.vassals?.[pid]?.lord ?? null;
/** Who decides `pid`'s diplomacy: their lord, or themselves. */
export const headOf = (world, pid) => lordOf(world, pid) ?? pid;
/** The ids of `pid`'s vassals. */
export const vassalsOf = (world, pid) => Object.keys(world.vassals || {}).map(Number).filter((v) => world.vassals[v].lord === pid);
/** Vassal offers, either way round, waiting for `pid` to answer. */
export const vassalAsksFor = (world, pid) => (world.vassalAsks || []).filter((a) => a.to === pid);
export const vassalAsk = (world, from, to) => (world.vassalAsks || []).find((a) => a.from === from && a.to === to) || null;
