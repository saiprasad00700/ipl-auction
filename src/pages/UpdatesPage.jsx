import React from 'react';
import PublicInfoLayout from '../components/PublicInfoLayout';

const updates = [
  {
    date: 'December 2026',
    title: 'Public website quality and discoverability',
    items: [
      'Improved page-specific search and social sharing metadata.',
      'Standardized SS AUCTION branding across page titles and footer.',
      'Refreshed public-page sitemap update dates.',
      'Improved the loading screen for pages that load on demand.'
    ]
  },
  {
    date: 'November 2026',
    title: 'Auction stability and room management',
    items: [
      'Continued improvements to room activity handling and temporary-room cleanup.',
      'Improved server routing and availability checks for auction room creation.',
      'Worked on clearer error handling for connection and startup issues.'
    ]
  },
  {
    date: 'Earlier development',
    title: 'Core multiplayer auction features',
    items: [
      'Added multiple auction formats: MEGA, SPRINT 11 and SPRINT 5.',
      'Added private rooms, room codes and public lobby discovery.',
      'Added virtual purse and squad management, retention options and auction history.',
      'Added Playing XI submission and AI-assisted team analysis for supported modes.'
    ]
  }
];

const UpdatesPage = () => (
  <PublicInfoLayout
    title="SS AUCTION Updates"
    description="A public development log of improvements, features and maintenance work on SS AUCTION, the independent multiplayer cricket auction simulation."
    updated="December 2, 2026"
  >
    <section>
      <h2 className="text-xl font-semibold text-white mb-3">Why this page exists</h2>
      <p>SS AUCTION is an actively maintained independent project. This page records major user-facing features and website improvements so visitors can see what has changed over time. Entries summarize work and do not promise that every change is error-free or available on every device.</p>
    </section>
    {updates.map((update) => (
      <section key={update.date} className="rounded-2xl border border-white/10 bg-white/[0.025] p-5 sm:p-6">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-emerald-300 mb-2">{update.date}</p>
        <h2 className="text-xl font-semibold text-white mb-4">{update.title}</h2>
        <ul className="list-disc pl-5 space-y-2">
          {update.items.map((item) => <li key={item}>{item}</li>)}
        </ul>
      </section>
    ))}
    <section>
      <h2 className="text-xl font-semibold text-white mb-3">Report an issue or suggest an improvement</h2>
      <p>If you encounter a bug, accessibility problem, inaccurate information or have a feature suggestion, please use the <a href="mailto:ssauctionforall@gmail.com" className="text-emerald-300 hover:underline">support email</a>. Please include the page or feature and a brief description. Avoid sending passwords, private account information or sensitive data.</p>
    </section>
  </PublicInfoLayout>
);

export default UpdatesPage;
