import { IPL_PLAYERS as LEGACY_PLAYERS } from './players';
import { MINI_AUCTION_2027_PLAYERS } from './miniAuction2027Pool';

const norm = (name) => String(name || '').normalize('NFKD').replace(/[\\u0300-\\u036f]/g, '').replace(/[^a-z0-9]/gi, '').toLowerCase();
const legacyByName = new Map(LEGACY_PLAYERS.map((p) => [norm(p.name), p]));
const rosterNames = new Set(MINI_AUCTION_2027_PLAYERS.map((p) => norm(p.name)));

// Keep original catalogue indices stable for older modes; explicitly mark their
// Mini eligibility. Append roster-only entrants with deterministic IDs.
const legacy = LEGACY_PLAYERS.map((p) => {
  const official = MINI_AUCTION_2027_PLAYERS.find((r) => norm(r.name) === norm(p.name));
  return { ...p, miniAuctionEligible: !!official, ...(official ? { basePrice: official.basePrice, set: official.set, miniAuctionSetCode: official.setCode, miniAuctionSetNumber: official.setNumber, role: official.role } : {}) };
});
const additions = MINI_AUCTION_2027_PLAYERS.filter((r) => !legacyByName.has(norm(r.name))).map((r) => ({
  id: 'mini2027_' + norm(r.name), name: r.name, role: r.role, type: 'Unknown', country: 'UNK',
  basePrice: r.basePrice, set: r.set, miniAuctionSetCode: r.setCode, miniAuctionSetNumber: r.setNumber,
  miniAuctionEligible: true, miniAuctionOnly: true,
  image: '', stats: { matches: 0, runs: 0, wickets: 0, avg: 0, sr: 0, econ: 0 }
}));
export const IPL_PLAYERS = [...legacy, ...additions];
export const MINI_AUCTION_2027_CATALOGUE_COUNT = MINI_AUCTION_2027_PLAYERS.length;
