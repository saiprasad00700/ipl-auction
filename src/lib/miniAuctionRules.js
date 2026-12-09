// MINI AUCTION-only rules. Kept separate so existing Mega, Classic and Sprint modes
// retain their current limits and behavior.
export const MINI_AUCTION_TYPE = 'mini';
export const MINI_AUCTION_OVERSEAS_LIMIT = 8;
export const MINI_AUCTION_SQUAD_LIMIT = 25;

// The retention roster and retention prices must be sourced from the verified
// 2026 IPL retention list and configured per franchise; never infer salaries.
export const MINI_AUCTION_RETAINED = Object.freeze({
  MI: [], CSK: [], RCB: [], KKR: [], SRH: [], RR: [], LSG: [], DC: [], GT: [], PBKS: []
});

export const MINI_AUCTION_EXCLUDED_NAMES = new Set([
  'mahendra singh dhoni',
  'ms dhoni'
]);

export function isMiniAuction(auctionType) {
  return auctionType === MINI_AUCTION_TYPE;
}

export function isMiniAuctionExcludedPlayer(player) {
  return MINI_AUCTION_EXCLUDED_NAMES.has(String(player?.name || '').trim().toLowerCase())
    || player?.retired === true
    || player?.miniAuctionEligible === false;
}

export function countOverseasPlayers(squad, playerById) {
  return (Array.isArray(squad) ? squad : []).reduce((count, entry) => {
    const id = typeof entry === 'string' ? entry : entry?.id;
    const player = playerById(id);
    return count + (player && (player.country === 'OS' || player.type === 'Overseas') ? 1 : 0);
  }, 0);
}

export function canAddMiniAuctionPlayer({ squad, player, playerById, limit = MINI_AUCTION_OVERSEAS_LIMIT, squadLimit = MINI_AUCTION_SQUAD_LIMIT }) {
  const roster = Array.isArray(squad) ? squad : [];
  if (!player || isMiniAuctionExcludedPlayer(player)) return { allowed: false, reason: 'Player is excluded or ineligible.' };
  if (roster.length >= squadLimit) return { allowed: false, reason: `Squad limit reached (${squadLimit}).` };
  const playerId = String(player.id ?? '');
  if (playerId && roster.some((entry) => String(typeof entry === 'string' ? entry : entry?.id ?? '') === playerId)) return { allowed: false, reason: 'Player is already in this squad.' };
  if ((player.country === 'OS' || player.type === 'Overseas') && countOverseasPlayers(roster, playerById) >= limit) {
    return { allowed: false, reason: `Overseas player limit reached (${limit}).` };
  }
  return { allowed: true, reason: null };
}

/**
 * Return catalogue indexes eligible for the Mini Auction player pool.
 * Retained-name aliases are explicit (never fuzzy) to avoid excluding or
 * retaining the wrong player when the source roster and catalogue spellings differ.
 */
export function getMiniAuctionEligiblePlayerIndices(players, retainedByFranchise = {}) {
  const normalize = (name) => String(name || '').normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/gi, '')
    .toLowerCase();
  const retainedNames = new Set(
    Object.values(retainedByFranchise).flat().map(normalize)
  );
  const aliases = {
    auqibdar: 'auqibnabi',
    lungisaningidi: 'lungingidi',
    gurnoorsinghbrar: 'gurnoorbrar',
    mohammadsiraj: 'mohammedsiraj',
    mohdarshadkhan: 'arshadkhan',
    rsaikishore: 'saikishore',
    digveshrathi: 'digveshsinghrathi',
    mitchellmarsh: 'mitchmarsh',
    mitchellsantner: 'mitchsantner',
    rajangadbawa: 'rajbawa',
    harnoorpannu: 'harnoorsingh',
    vyshakvijaykumar: 'vijaykumarvyshak',
    yashrajpunja: 'yashpunja',
    smaranravichandran: 'ravichandransmaran',
    tnatarajan: 'thangarasunatarajan',
    syedkhaleelahmed: 'khaleelahmed',
    mohammedshami: 'mdshami'
  };
  Object.entries(aliases).forEach(([retainedName, catalogueName]) => {
    if (retainedNames.has(retainedName)) retainedNames.add(catalogueName);
  });
  const excluded = new Set(['msdhoni', 'mahendrasinghdhoni']);
  return (Array.isArray(players) ? players : [])
    .map((player, index) => ({ player, index }))
    .filter(({ player }) => {
      const name = normalize(player?.name);
      return player?.miniAuctionEligible === true\n        && !retainedNames.has(name)
        && !excluded.has(name)
        && player?.retired !== true
        && player?.miniAuctionEligible !== false;
    })
    .map(({ index }) => index);
}
