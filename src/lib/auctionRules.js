// Shared auction settings and price calculation. All prices are in crore INR.
export const DEFAULT_BID_TIMER_SECONDS = 15;
export const MEGA_OVERSEAS_LIMIT = 8;
export const BID_INCREMENT_CRORE = 0.5;
export const MARQUEE_BID_INCREMENT_CRORE = 0.25;
export const SET_1_BID_INCREMENT_CRORE = 0.25;
export const SET_2_BID_INCREMENT_CRORE = 0.15;
export const LOW_BASE_PRICE_BID_INCREMENT_CRORE = 0.15;

// Legacy room data may store squad entries as bare player IDs; current records use objects.
export function squadContainsPlayer(squad, playerId) {
  if (!Array.isArray(squad) || playerId == null) return false;
  const targetId = String(playerId);
  return squad.some((entry) => {
    const entryId = typeof entry === 'string' || typeof entry === 'number' ? entry : entry?.id;
    return entryId != null && String(entryId) === targetId;
  });
}

export function getNextBidAmount(currentBid, basePrice = 0, playerSet = '') {
  const bid = Number(currentBid) || 0;
  if (bid <= 0) return Number(Number(basePrice || 0).toFixed(2));

  const setName = String(playerSet || '');
  let increment = BID_INCREMENT_CRORE;

  // Players with a base price below ₹1 crore use a ₹15 lakh minimum increment.
  if (Number(basePrice) > 0 && Number(basePrice) < 1) {
    increment = LOW_BASE_PRICE_BID_INCREMENT_CRORE;
  }

  // Marquee players keep the existing ₹25 lakh increment.
  if (Number(basePrice) >= 1 && (/\bMarquee\b/i.test(setName) || /\bSet\s*1\b/i.test(setName))) {
    increment = SET_1_BID_INCREMENT_CRORE;
  } else if (Number(basePrice) >= 1 && /\bSet\s*2\b/i.test(setName)) {
    increment = SET_2_BID_INCREMENT_CRORE;
  }

  return Number((bid + increment).toFixed(2));
}
