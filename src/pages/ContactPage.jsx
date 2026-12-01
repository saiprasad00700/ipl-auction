import React from 'react';
import PublicInfoLayout from '../components/PublicInfoLayout';

const ContactPage = () => (
  <PublicInfoLayout
    title="Contact SS AUCTION"
    description="Contact the SS AUCTION team for support, feedback, bug reports, or general questions about the independent cricket auction simulation."
    updated="December 1, 2026"
  >
    <section>
      <h2 className="text-xl font-semibold text-white mb-3">Get in touch</h2>
      <p>
        We welcome feedback, questions, suggestions, and reports about problems you encounter while using SS AUCTION.
        If you need help with a room, auction feature, account access, or website issue, contact us by email.
      </p>
      <div className="mt-5 rounded-xl border border-white/10 bg-white/[0.03] p-5">
        <h3 className="text-lg font-semibold text-white mb-2">Email support</h3>
        <a
          href="mailto:ssauctionforall@gmail.com?subject=SS%20AUCTION%20Support%20Request"
          className="text-emerald-300 hover:text-emerald-200 underline underline-offset-4 break-all focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-emerald-300"
        >
          ssauctionforall@gmail.com
        </a>
        <p className="mt-3 text-gray-400">
          Please include a short description of your issue. For bug reports, mention the page or feature where it happened
          and include screenshots when helpful. Do not email passwords, payment card details, or other sensitive information.
        </p>
      </div>
    </section>

    <section>
      <h2 className="text-xl font-semibold text-white mb-3">What can you contact us about?</h2>
      <ul className="list-disc pl-5 space-y-2">
        <li>Technical problems or bug reports</li>
        <li>Feedback and feature suggestions</li>
        <li>Questions about auction modes, rules, or gameplay</li>
        <li>Privacy-related questions</li>
        <li>General inquiries</li>
      </ul>
    </section>

    <section>
      <h2 className="text-xl font-semibold text-white mb-3">Independent fan-made project</h2>
      <p>
        SS AUCTION is an independent fan-made cricket auction simulation. It is not affiliated with, endorsed by,
        or associated with the IPL, BCCI, or any cricket franchise. All auction budgets, player prices, and bids
        are virtual game values and are not real money.
      </p>
    </section>
  </PublicInfoLayout>
);

export default ContactPage;
