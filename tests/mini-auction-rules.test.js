import test from 'node:test';
import assert from 'node:assert/strict';
import { IPL_PLAYERS } from '../src/data/miniAuction2027Catalogue.js';
import { IPL_2026_RETAINED_BY_FRANCHISE, IPL_2026_RETAINED_PURSE_LEFT_CRORE } from '../src/data/miniAuction2026Retentions.js';
import { getMiniAuctionEligiblePlayerIndices, countOverseasPlayers, canAddMiniAuctionPlayer } from '../src/lib/miniAuctionRules.js';

const normalize = (name) => String(name || '').normalize('NFKD')
  .replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/gi, '').toLowerCase();
const eligible = new Set(getMiniAuctionEligiblePlayerIndices(IPL_PLAYERS, IPL_2026_RETAINED_BY_FRANCHISE));
const eligibleNames = new Set(IPL_PLAYERS.filter((_, index) => eligible.has(index)).map((player) => normalize(player.name)));

test('Mini Auction excludes retained players across all franchises, including known catalogue spelling variants', () => {
  const aliases = {
    auqibdar: 'auqibnabi', lungisaningidi: 'lungingidi', gurnoorsinghbrar: 'gurnoorbrar',
    mohammadsiraj: 'mohammedsiraj', mohdarshadkhan: 'arshadkhan', rsaikishore: 'saikishore',
    digveshrathi: 'digveshsinghrathi', mitchellmarsh: 'mitchmarsh', mitchellsantner: 'mitchsantner',
    rajangadbawa: 'rajbawa', harnoorpannu: 'harnoorsingh', vyshakvijaykumar: 'vijaykumarvyshak',
    yashrajpunja: 'yashpunja', smaranravichandran: 'ravichandransmaran', tnatarajan: 'thangarasunatarajan',
    syedkhaleelahmed: 'khaleelahmed', mohammedshami: 'mdshami'
  };
  const retained = Object.values(IPL_2026_RETAINED_BY_FRANCHISE).flat();
  assert.equal(retained.length, 184);
  for (const name of retained) {
    const key = normalize(name);
    const canonical = aliases[key] || key;
    assert.equal(eligibleNames.has(canonical), false, `retained player leaked into pool: ${name}`);
  }
});

test('Mini Auction excludes MS Dhoni aliases and explicitly ineligible/retired catalogue entries', () => {
  const sample = [
    { id: 'dhoni', name: 'MS Dhoni' },
    { id: 'dhoni-full', name: 'Mahendra Singh Dhoni' },
    { id: 'retired', name: 'Retired Player', retired: true },
    { id: 'flagged', name: 'Flagged Player', miniAuctionEligible: false },
    { id: 'eligible', name: 'Eligible Player', miniAuctionEligible: true }
  ];
  assert.deepEqual(getMiniAuctionEligiblePlayerIndices(sample, {}), [4]);
});

test('Mini Auction overseas quota is eight and blocks the ninth overseas player', () => {
  const roster = Array.from({ length: 8 }, (_, i) => ({ id: `os-${i}` }));
  const byId = (id) => ({ type: id.startsWith('os-') ? 'Overseas' : 'Indian', country: id.startsWith('os-') ? 'AUS' : 'IND' });
  assert.equal(countOverseasPlayers(roster, byId), 8);
  assert.deepEqual(canAddMiniAuctionPlayer({ squad: roster, player: { country: 'AUS', type: 'Overseas' }, playerById: byId }), {
    allowed: false, reason: 'Overseas player limit reached (8).'
  });
  assert.equal(canAddMiniAuctionPlayer({ squad: roster, player: { country: 'IND', type: 'Indian' }, playerById: byId }).allowed, true);
});


test('Mini Auction enforces 25-player squad cap including retained players', () => {
  const roster = Array.from({ length: 25 }, (_, i) => ({ id: `p-${i}` }));
  const byId = () => ({ country: 'IND' });
  assert.deepEqual(canAddMiniAuctionPlayer({ squad: roster, player: { id: 'new', country: 'IND' }, playerById: byId }), {
    allowed: false, reason: 'Squad limit reached (25).'
  });
});

test('Mini Auction rejects duplicate player IDs within a franchise', () => {
  const roster = [{ id: 'already', retained: true }];
  assert.deepEqual(canAddMiniAuctionPlayer({ squad: roster, player: { id: 'already', country: 'IND' }, playerById: () => ({ country: 'IND' }) }), {
    allowed: false, reason: 'Player is already in this squad.'
  });
});


test('Mini Auction purse baseline matches official 2027 IPL available-purse figures', () => {
  assert.deepEqual(IPL_2026_RETAINED_PURSE_LEFT_CRORE, {
    CSK: 28.05, DC: 39.50, GT: 8.75, KKR: 41.65, LSG: 47.45,
    MI: 30.25, PBKS: 18.60, RCB: 14.15, RR: 27.05, SRH: 40.15
  });
});


test('Mini Auction retained baseline covers exactly the ten IPL franchises with matching purse keys', () => {
  const franchises = ['CSK', 'DC', 'GT', 'KKR', 'LSG', 'MI', 'PBKS', 'RR', 'RCB', 'SRH'];
  assert.deepEqual(Object.keys(IPL_2026_RETAINED_BY_FRANCHISE).sort(), [...franchises].sort());
  assert.deepEqual(Object.keys(IPL_2026_RETAINED_PURSE_LEFT_CRORE).sort(), [...franchises].sort());
  for (const franchise of franchises) {
    const names = IPL_2026_RETAINED_BY_FRANCHISE[franchise];
    assert.ok(names.length > 0, `missing retained roster for ${franchise}`);
    assert.equal(new Set(names.map(normalize)).size, names.length, `duplicate retained name in ${franchise}`);
    assert.ok(Number.isFinite(IPL_2026_RETAINED_PURSE_LEFT_CRORE[franchise]));
  }
});
