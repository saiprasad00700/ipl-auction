// MINI AUCTION-only rules. Kept separate so existing Mega, Classic and Sprint modes
// retain their current limits and behavior.
export const MINI_AUCTION_TYPE = 'mini';
export const MINI_AUCTION_OVERSEAS_LIMIT = 8;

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
    return count + (player && player.country !== 'IND' ? 1 : 0);
  }, 0);
}

export function canAddMiniAuctionPlayer({ squad, player, playerById, limit = MINI_AUCTION_OVERSEAS_LIMIT }) {
  if (!player || isMiniAuctionExcludedPlayer(player)) return { allowed: false, reason: 'Player is excluded or ineligible.' };
  if (player.country !== 'IND' && countOverseasPlayers(squad, playerById) >= limit) {
    return { allowed: false, reason: `Overseas player limit reached (${limit}).` };
  }
  return { allowed: true, reason: null };
}
