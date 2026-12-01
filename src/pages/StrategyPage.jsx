import React from 'react';
import { Link } from 'react-router-dom';
import PublicInfoLayout from '../components/PublicInfoLayout';

const StrategyPage = () => (
  <PublicInfoLayout title="Auction Strategy Guide" updated="December 2, 2026" description="Practical, mode-by-mode tips for planning a virtual cricket auction in SS AUCTION. Learn purse planning, squad balance, bidding discipline and RTM decisions.">
    <section>
      <h2 className="text-xl font-semibold text-white">Start with a plan, not a bidding rush</h2>
      <p>In a virtual cricket auction, a team can look exciting after buying a few star players but still lack enough players, roles or budget to finish its squad. Decide what your team needs before the auction begins, and keep checking that plan as players are sold.</p>
    </section>
    <section>
      <h2 className="text-xl font-semibold text-white">1. Understand the mode you selected</h2>
      <ul className="list-disc pl-5 space-y-2">
        <li><strong className="text-white">MEGA:</strong> You have a ₹120 crore virtual purse, a 25-player squad limit and must buy at least 18 players to qualify for rankings. The full squad can include up to 8 overseas players; the submitted Playing XI can include up to 4.</li>
        <li><strong className="text-white">SPRINT 11:</strong> You have ₹90 crore to build an 11-player squad, with up to 4 overseas players.</li>
        <li><strong className="text-white">SPRINT 5:</strong> You have ₹60 crore to build a 5-player squad, with up to 2 overseas players.</li>
      </ul>
      <p>Read the <Link to="/guide" className="text-emerald-300 hover:underline">official game rulebook</Link> before playing if you need the complete limits and auction procedures.</p>
    </section>
    <section>
      <h2 className="text-xl font-semibold text-white">2. Divide your purse into priorities</h2>
      <p>Before the auction, write down the roles you want and assign rough budget ranges. Keep some money reserved for players you still need. A simple planning table can be useful:</p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[480px] border border-white/10 text-sm">
          <thead><tr className="bg-white/5 text-white"><th className="text-left p-3">Priority</th><th className="text-left p-3">Plan</th><th className="text-left p-3">Reason</th></tr></thead>
          <tbody>
            <tr className="border-t border-white/10"><td className="p-3">Core players</td><td className="p-3">Set a maximum bid beforehand</td><td className="p-3">Avoid spending the purse on one bidding battle</td></tr>
            <tr className="border-t border-white/10"><td className="p-3">Required roles</td><td className="p-3">Reserve money for missing roles</td><td className="p-3">Keep the squad balanced</td></tr>
            <tr className="border-t border-white/10"><td className="p-3">Depth / backups</td><td className="p-3">Keep a realistic remaining budget</td><td className="p-3">Avoid getting stuck with an incomplete squad</td></tr>
          </tbody>
        </table>
      </div>
      <p>These are planning suggestions, not an official spending formula. Adjust your budget as the auction progresses and as players become unavailable.</p>
    </section>
    <section>
      <h2 className="text-xl font-semibold text-white">3. Build role balance</h2>
      <p>Think beyond player names. Depending on the format, you may need batting depth, wicketkeeping, bowling options, pace, spin and players who contribute in more than one role. In MEGA mode, remember the rulebook requirements for the submitted XI: at least two all-rounders, five bowlers in total and no more than four overseas players.</p>
      <p>In SPRINT modes, you have fewer squad slots, so consider how each purchase contributes to more than one team need. Avoid buying several players who perform essentially the same role unless that is part of your plan.</p>
    </section>
    <section>
      <h2 className="text-xl font-semibold text-white">4. Use bidding discipline</h2>
      <ul className="list-disc pl-5 space-y-2">
        <li>Choose a maximum price for a target player before bidding.</li>
        <li>Do not keep bidding only because another franchise has challenged you.</li>
        <li>Compare the price of a player with the remaining roles and squad slots you still need.</li>
        <li>If you lose a target, move to your next option instead of trying to recover the loss immediately.</li>
        <li>Check your available purse and squad limits before every decision.</li>
      </ul>
      <p>The goal is to complete a useful squad, not to win every individual bidding contest.</p>
    </section>
    <section>
      <h2 className="text-xl font-semibold text-white">5. Think carefully before using an RTM card</h2>
      <p>MEGA franchises receive two RTM cards. An RTM opportunity is time-limited and depends on player eligibility. Consider whether the player fills an important role, whether the price still fits your budget and how many RTM cards remain. Do not use a card simply because the player is familiar or popular.</p>
      <p>For exact RTM steps and timers, consult the <Link to="/guide" className="text-emerald-300 hover:underline">Rulebook</Link>.</p>
    </section>
    <section>
      <h2 className="text-xl font-semibold text-white">6. MEGA mode: plan the Playing XI early</h2>
      <p>Do not wait until the auction ends to think about your final XI. As you buy players, keep track of possible batting order, bowling coverage, all-rounders and overseas-player eligibility. You may also select an Impact Player under the game's rules. A strong squad on paper still needs a valid XI submission.</p>
      <p>If you do not submit an XI before the deadline, the system makes an automatic selection from eligible players. Reviewing your squad before the auction ends can help you make a more informed final choice.</p>
    </section>
    <section>
      <h2 className="text-xl font-semibold text-white">7. Common mistakes to avoid</h2>
      <ul className="list-disc pl-5 space-y-2">
        <li>Spending too much on the first few players.</li>
        <li>Forgetting minimum squad requirements in MEGA mode.</li>
        <li>Ignoring overseas-player limits.</li>
        <li>Buying players without considering role coverage.</li>
        <li>Using RTM cards without checking the budget and remaining opportunities.</li>
        <li>Confusing the virtual auction budget with real money. SS AUCTION uses virtual values; no real-money wagering is involved.</li>
      </ul>
    </section>
    <section>
      <h2 className="text-xl font-semibold text-white">A quick pre-auction checklist</h2>
      <ol className="list-decimal pl-5 space-y-2">
        <li>Read the mode's purse, squad size and overseas-player limits.</li>
        <li>List the roles you want to fill.</li>
        <li>Set maximum bids for priority targets.</li>
        <li>Keep a budget reserve for missing roles and squad completion.</li>
        <li>Track purchases and remaining slots during the auction.</li>
        <li>In MEGA mode, plan a valid Playing XI and remember the RTM cards.</li>
      </ol>
    </section>
    <section className="border border-white/10 rounded-lg p-5 bg-white/[0.02]">
      <h2 className="text-xl font-semibold text-white">Explore SS AUCTION</h2>
      <p>Ready to try these ideas? Visit the <Link to="/" className="text-emerald-300 hover:underline">home page</Link> to create or join a room. For full rules, use the <Link to="/guide" className="text-emerald-300 hover:underline">Rulebook</Link>; for AI ranking details, see <Link to="/ai-analysis" className="text-emerald-300 hover:underline">AI Analysis</Link>; and for common questions, visit the <Link to="/faq" className="text-emerald-300 hover:underline">FAQ</Link>.</p>
    </section>
  </PublicInfoLayout>
);

export default StrategyPage;
