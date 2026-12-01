import React from 'react';
import { Link } from 'react-router-dom';
import PublicInfoLayout from '../components/PublicInfoLayout';

const RoomTutorialPage = () => (
  <PublicInfoLayout title="How to Create or Join an Auction Room" updated="December 2, 2026" description="A step-by-step beginner guide to creating a cricket auction room, inviting friends, joining with a room code and getting ready to bid in SS AUCTION.">
    <section>
      <h2 className="text-xl font-semibold text-white">What you need</h2>
      <p>SS AUCTION is a browser-based, fan-made cricket auction simulation. You can play with friends in a multiplayer room. You need an internet connection and a sign-in option supported on the site. Auction budgets and bids are virtual game values.</p>
    </section>
    <section>
      <h2 className="text-xl font-semibold text-white">1. Open the website and sign in</h2>
      <p>Open the <Link to="/" className="text-emerald-300 hover:underline">SS AUCTION home page</Link>. Sign in using one of the options shown, such as Google sign-in or guest mode. If you use guest mode, enter the display name requested by the page.</p>
    </section>
    <section>
      <h2 className="text-xl font-semibold text-white">2. Create a room</h2>
      <ol className="list-decimal pl-5 space-y-2">
        <li>Choose the option to create a new room.</li>
        <li>Select the auction format: MEGA, SPRINT 11 or SPRINT 5.</li>
        <li>Choose your franchise/team when prompted.</li>
        <li>Set whether the room is public or private, if that option is available in the create-room controls.</li>
        <li>Submit the form to create the room and enter its lobby.</li>
      </ol>
      <p>Read the <Link to="/guide" className="text-emerald-300 hover:underline">Game Guide</Link> first if you are unsure about each format's purse, squad size or player limits.</p>
    </section>
    <section>
      <h2 className="text-xl font-semibold text-white">3. Invite friends</h2>
      <p>Once you are in the lobby, share the room code with friends so they can join. If your room is public, it may also appear in the public-room list. Only share a private room code with people you intend to invite.</p>
    </section>
    <section>
      <h2 className="text-xl font-semibold text-white">4. Join a room</h2>
      <ol className="list-decimal pl-5 space-y-2">
        <li>Sign in on the home page.</li>
        <li>Choose the join-room option.</li>
        <li>Enter the room code provided by the host, or select a public room if the list is available.</li>
        <li>Submit to enter the lobby.</li>
      </ol>
      <p>Check the code carefully. If the room is completed or no longer available, you may need a new room from the host.</p>
    </section>
    <section>
      <h2 className="text-xl font-semibold text-white">5. Before bidding starts</h2>
      <p>Confirm that everyone has joined, selected a franchise where required, and understands the selected auction mode. The host can proceed when the room is ready and the game's start requirements are met. Review the rules before the first player comes up for bidding.</p>
    </section>
    <section>
      <h2 className="text-xl font-semibold text-white">6. During the auction</h2>
      <ul className="list-disc pl-5 space-y-2">
        <li>Track your remaining virtual purse and squad slots.</li>
        <li>Use the bid controls shown in the room and watch the current bid and timer.</li>
        <li>Plan for the player roles your squad still needs.</li>
        <li>Use RTM cards only when eligible and when the room's rules allow it.</li>
        <li>For MEGA mode, keep the final Playing XI requirements in mind.</li>
      </ul>
      <p>Our <Link to="/strategy" className="text-emerald-300 hover:underline">Auction Strategy Guide</Link> offers planning tips. The <Link to="/glossary" className="text-emerald-300 hover:underline">Cricket Auction Glossary</Link> explains common terms.</p>
    </section>
    <section>
      <h2 className="text-xl font-semibold text-white">Troubleshooting</h2>
      <ul className="list-disc pl-5 space-y-2">
        <li><strong className="text-white">Room code not working:</strong> confirm the code with the host and check that the room is still active.</li>
        <li><strong className="text-white">Room is not appearing publicly:</strong> the host may have created a private room, or the room may no longer be available.</li>
        <li><strong className="text-white">Connection problem:</strong> check your internet connection and try refreshing once. If the issue continues, contact support with the room code and a description of the problem—do not send passwords or sensitive information.</li>
        <li><strong className="text-white">Need rules clarification:</strong> review the <Link to="/guide" className="text-emerald-300 hover:underline">Game Guide</Link> and <Link to="/faq" className="text-emerald-300 hover:underline">FAQ</Link>.</li>
      </ul>
    </section>
    <section className="border border-white/10 rounded-lg p-5 bg-white/[0.02]">
      <h2 className="text-xl font-semibold text-white">Ready to play?</h2>
      <p>Return to the <Link to="/" className="text-emerald-300 hover:underline">home page</Link> to create a room or join an existing one. SS AUCTION is an independent fan-made simulation and is not affiliated with or endorsed by the IPL, BCCI or any cricket franchise.</p>
    </section>
  </PublicInfoLayout>
);

export default RoomTutorialPage;
