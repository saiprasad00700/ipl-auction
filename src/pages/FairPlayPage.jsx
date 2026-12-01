import React from 'react';
import { Link } from 'react-router-dom';
import PublicInfoLayout from '../components/PublicInfoLayout';

const FairPlayPage = () => (
  <PublicInfoLayout title="Fair Play & Community Guidelines" updated="December 2, 2026" description="Simple community guidelines for respectful, fair and enjoyable multiplayer cricket auctions on SS AUCTION.">
    <section>
      <h2 className="text-xl font-semibold text-white">Play competitively, treat people respectfully</h2>
      <p>SS AUCTION is designed for friends and cricket fans to enjoy a virtual auction together. Competitive bidding is part of the game, but players should keep the experience respectful and fun for everyone in the room.</p>
    </section>
    <section>
      <h2 className="text-xl font-semibold text-white">1. Respect other participants</h2>
      <ul className="list-disc pl-5 space-y-2">
        <li>Do not harass, threaten, bully or target another participant.</li>
        <li>Avoid discriminatory, hateful or abusive language.</li>
        <li>Respect other players' decisions and personal boundaries.</li>
        <li>If a disagreement occurs, pause and resolve it calmly with the host.</li>
      </ul>
    </section>
    <section>
      <h2 className="text-xl font-semibold text-white">2. Keep bidding fair</h2>
      <ul className="list-disc pl-5 space-y-2">
        <li>Use the bidding controls provided by the game.</li>
        <li>Do not attempt to exploit bugs, manipulate room state or disrupt another participant's connection.</li>
        <li>Follow the selected mode's purse, squad, overseas-player and RTM limits.</li>
        <li>Do not mislead other participants about the game's rules or auction state.</li>
      </ul>
      <p>For the actual game rules, see the <Link to="/guide" className="text-emerald-300 hover:underline">Game Guide</Link>.</p>
    </section>
    <section>
      <h2 className="text-xl font-semibold text-white">3. Use rooms responsibly</h2>
      <ul className="list-disc pl-5 space-y-2">
        <li>Create rooms for a group that intends to play.</li>
        <li>Share private room codes only with invited participants.</li>
        <li>Do not spam room listings, chat or invitations.</li>
        <li>If you are hosting, explain the format and basic rules before starting.</li>
      </ul>
    </section>
    <section>
      <h2 className="text-xl font-semibold text-white">4. Voice and privacy</h2>
      <p>Use voice chat only when you are comfortable. Be considerate of background noise and avoid sharing personal, financial, login or other sensitive information in rooms. SS AUCTION does not intend to record voice conversations; review the <Link to="/privacy" className="text-emerald-300 hover:underline">Privacy Policy</Link> for the site's privacy information.</p>
    </section>
    <section>
      <h2 className="text-xl font-semibold text-white">5. Virtual game values only</h2>
      <p>All auction purses and bids are virtual game values. SS AUCTION is an entertainment simulation; it does not offer real-money wagering, betting or cash prizes through the auction gameplay.</p>
    </section>
    <section>
      <h2 className="text-xl font-semibold text-white">6. Report problems</h2>
      <p>If you encounter abusive behavior, a suspected exploit, a technical issue or a rules concern, contact support through the <Link to="/contact" className="text-emerald-300 hover:underline">Contact page</Link>. Include a brief description and, if relevant, the room code. Do not include passwords, payment details or sensitive personal information.</p>
    </section>
    <section className="border border-white/10 rounded-lg p-5 bg-white/[0.02]">
      <h2 className="text-xl font-semibold text-white">Help keep auctions enjoyable</h2>
      <p>Be competitive, be fair and remember that everyone is here to enjoy cricket and the auction experience. These guidelines complement the site's <Link to="/terms" className="text-emerald-300 hover:underline">Terms & Conditions</Link>.</p>
    </section>
  </PublicInfoLayout>
);

export default FairPlayPage;
