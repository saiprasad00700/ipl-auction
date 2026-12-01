import React from 'react';
import { Link } from 'react-router-dom';
import PublicInfoLayout from '../components/PublicInfoLayout';

const items = [
  ['How do I start playing?', 'Choose Google sign-in or guest access, then create a room or join an existing room. Follow the room lobby instructions to select a franchise.'],
  ['Can I play alone or add bots?', 'Yes. You can add AI franchise bots to fill available teams, so you can run an auction even when friends are not available.'],
  ['How does bidding work?', 'Players are offered one at a time. Valid bids raise the current price, and the highest bidder when the timer expires wins the player. If nobody bids, the player is marked unsold. Bid increments depend on player set and base price; see the Game Guide for the current increment rules.'],
  ['What happens when an auction ends?', 'MEGA mode has a Playing XI submission stage for qualified teams, followed by AI-assisted rankings. SPRINT 11 and SPRINT 5 compare the purchased squads directly.'],
  ['How do I join a room with a code?', 'Open the Join option, enter the room code shared by the host, and submit it. If the room is unavailable or already completed, you may need a different room code.'],
  ['What are the three auction modes?', 'MEGA uses a ₹120 crore purse, a 25-player squad limit and a maximum of 8 overseas players in the full squad (maximum 4 in the submitted Playing XI). SPRINT 11 uses ₹90 crore, an 11-player squad limit and a 4-player overseas limit. SPRINT 5 uses ₹60 crore, a 5-player squad limit and a 2-player overseas limit.'],
  ['Do SPRINT 11 and SPRINT 5 require Playing XI submission?', 'No. These modes analyse the complete purchased squad. Playing XI submission and the MEGA minimum-squad qualification rule apply only to MEGA mode.'],
  ['Is SS AUCTION free?', 'Yes. SS AUCTION is free to use. The auction purse and bids are virtual values; users do not deposit or wager real money. Optional developer support is voluntary and is not required to play.'],
  ['Can I play with friends?', 'Yes. Create an auction room and share its room code so other participants can join.'],
  ['Which modes are available?', 'The project includes MEGA, SPRINT 11 (11-player) and SPRINT 5 (5-player) auction formats. Check the Game Guide for the current rules and limits.'],
  ['Does every mode use Playing XI submission?', 'No. Playing XI submission and the MEGA qualification rules apply to MEGA mode. SPRINT 11 and SPRINT 5 analysis compares the purchased squad.'],
  ['How are MEGA rankings calculated?', 'The system uses available recent IPL player-match statistics as its primary evidence and may use recent international performance as a fallback when a player has too few recent IPL appearances. The AI compares team composition and the submitted XI to produce unique ranks.'],
  ['Can AI rankings be wrong?', 'Yes. Statistics may be incomplete and AI-generated assessments can contain errors. Rankings are game results, not guaranteed predictions or official cricket judgements.'],
  ['Does voice chat record conversations?', 'Voice chat is transmitted through Agora RTC. SS AUCTION does not intentionally record voice conversations. Other participants may independently record or capture audio using their own devices or software.'],
  ['Is SS AUCTION an official IPL platform?', 'No. SS AUCTION is an independent fan-made simulation and is not affiliated with, endorsed by or sponsored by the BCCI, IPL or any franchise.'],
  ['How can I report a problem or rights concern?', 'Email ssauctionforall@gmail.com with a description of the issue and any relevant page or asset details.']
];

const FAQPage = () => (
  <PublicInfoLayout title="Frequently Asked Questions" description="Answers to common questions about rooms, auction modes, AI rankings, voice chat and the SS AUCTION platform.">
    {items.map(([question, answer], index) => (
      <section key={question} className="border-b border-white/10 pb-6">
        <h2 className="text-lg font-semibold text-white mb-2">{index + 1}. {question}</h2>
        <p>{answer}</p>
      </section>
    ))}
    <p>For detailed auction rules, visit the <Link to="/guide" className="text-emerald-300 hover:underline">Game Guide</Link>. For data handling, read the <Link to="/privacy" className="text-emerald-300 hover:underline">Privacy Policy</Link>.</p>
  </PublicInfoLayout>
);

export default FAQPage;
