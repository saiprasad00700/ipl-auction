import React from 'react';
import { Link } from 'react-router-dom';
import PublicInfoLayout from '../components/PublicInfoLayout';

const terms = [
  ['Auction purse', 'The virtual budget available to a franchise for buying players during an auction. The purse is a game value and is not real money.'],
  ['Base price', 'The starting price shown for a player before bidding begins.'],
  ['Bid increment', 'The amount by which a valid bid raises the current price. SS AUCTION displays bid options according to the player set and base-price rules.'],
  ['Franchise', 'A team slot selected by a participant in an auction room. Each franchise has its own virtual purse and squad.'],
  ['Squad', 'The collection of players bought by a franchise during the auction. Mode-specific limits apply.'],
  ['Overseas player', 'A player classified as overseas for the game’s squad and lineup rules. Each auction mode has its own overseas-player limit.'],
  ['RTM (Retention To Match)', 'A time-limited card used in MEGA mode, when eligible, to match a player price under the game’s RTM procedure. Each franchise starts with two cards.'],
  ['Playing XI', 'The eleven starting players selected from a franchise’s eligible squad in MEGA mode for the team-analysis stage.'],
  ['Impact Player', 'An additional eligible selection in MEGA mode’s lineup process. The analysis considers the eleven starting players plus the selected Impact Player.'],
  ['AI-assisted ranking', 'A game result produced by the team-analysis feature using available player statistics and team-composition information. It is not an official prediction or guarantee of real-world results.'],
  ['Sold', 'A player awarded to the franchise that holds the highest valid bid when the auction timer ends, subject to the auction’s rules.'],
  ['Unsold', 'A player for whom no valid bid is recorded during the auction opportunity.'],
  ['Room code', 'A code shared by a room host so invited participants can find and join the same auction room.'],
  ['MEGA mode', 'The larger squad-building format with a ₹120 crore virtual purse, a 25-player maximum squad, an 18-player qualification minimum, and mode-specific overseas and Playing XI rules.'],
  ['SPRINT 11', 'A format with a ₹90 crore virtual purse and an 11-player squad limit. Analysis compares the purchased squad without a separate Playing XI submission stage.'],
  ['SPRINT 5', 'A short format with a ₹60 crore virtual purse and a 5-player squad limit. Analysis compares the purchased squad without a separate Playing XI submission stage.'],
];

const GlossaryPage = () => (
  <PublicInfoLayout title="Cricket Auction Glossary" updated="December 2, 2026" description="A plain-English glossary of common cricket auction and SS AUCTION terms, from virtual purse and bid increments to RTM, Playing XI and AI-assisted rankings.">
    <section>
      <h2 className="text-xl font-semibold text-white mb-3">Why this glossary helps</h2>
      <p>New participants may encounter auction terms that are unfamiliar. This glossary explains the terms used in SS AUCTION in simple language. The <Link to="/guide" className="text-emerald-300 hover:underline">Rulebook</Link> remains the source for detailed rules and limits.</p>
    </section>
    {terms.map(([term, meaning]) => (
      <section key={term} className="border-b border-white/10 pb-5">
        <h2 className="text-lg font-semibold text-white mb-2">{term}</h2>
        <p>{meaning}</p>
      </section>
    ))}
    <section className="rounded-xl border border-white/10 bg-white/[0.02] p-5">
      <h2 className="text-xl font-semibold text-white mb-3">Explore more</h2>
      <ul className="list-disc pl-5 space-y-2">
        <li><Link to="/guide" className="text-emerald-300 hover:underline">Read the complete Rulebook</Link></li>
        <li><Link to="/strategy" className="text-emerald-300 hover:underline">Learn auction strategy</Link></li>
        <li><Link to="/faq" className="text-emerald-300 hover:underline">Browse frequently asked questions</Link></li>
        <li><Link to="/ai-analysis" className="text-emerald-300 hover:underline">Understand AI-assisted team analysis</Link></li>
      </ul>
    </section>
  </PublicInfoLayout>
);

export default GlossaryPage;
