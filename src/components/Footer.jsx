import React from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';

const Footer = () => {
  const currentYear = new Date().getFullYear();
  const { user } = useAuth();
  const isAdmin = user && user.email && user.email.trim().toLowerCase() === import.meta.env.VITE_ADMIN_EMAIL?.trim().toLowerCase();

  return (
    <footer className="mt-16 sm:mt-32 w-full mx-auto border-t border-white/10 z-10 relative flex flex-col font-mono">
      <div className="w-full flex flex-col lg:flex-row text-[10px] sm:text-xs font-semibold uppercase tracking-widest text-gray-400">
        <div className="flex-1 px-4 sm:px-6 py-6 lg:py-4 flex items-center justify-center lg:justify-start border-b lg:border-b-0 border-white/10 text-center lg:text-left leading-relaxed">
          <span>© {currentYear} SS AUCTION. DEVELOPED &amp; CUSTOMIZED BY NUKALA SAIPRASAD.</span>
        </div>

        <div className="grid grid-cols-2 lg:flex lg:flex-row lg:flex-nowrap border-l-0 lg:border-l border-white/10 justify-center w-full lg:w-auto">
          <Link to="/about" className="px-2 sm:px-6 py-4 hover:text-white hover:bg-white/5 transition-colors border-b lg:border-b-0 border-r border-white/10 flex items-center justify-center whitespace-nowrap">About</Link>
          <Link to="/updates" className="px-2 sm:px-6 py-4 hover:text-white hover:bg-white/5 transition-colors border-b lg:border-b-0 border-r border-white/10 flex items-center justify-center whitespace-nowrap">Updates</Link>
          <Link to="/strategy" className="px-2 sm:px-6 py-4 hover:text-white hover:bg-white/5 transition-colors border-b lg:border-b-0 border-r border-white/10 flex items-center justify-center whitespace-nowrap">Strategy</Link>
          <Link to="/glossary" className="px-2 sm:px-6 py-4 hover:text-white hover:bg-white/5 transition-colors border-b lg:border-b-0 border-r border-white/10 flex items-center justify-center whitespace-nowrap">Glossary</Link>\n          <Link to="/how-to-play" className="px-2 sm:px-6 py-4 hover:text-white hover:bg-white/5 transition-colors border-b lg:border-b-0 border-r border-white/10 flex items-center justify-center whitespace-nowrap">How to Play</Link>\n          <Link to="/fair-play" className="px-2 sm:px-6 py-4 hover:text-white hover:bg-white/5 transition-colors border-b lg:border-b-0 border-r border-white/10 flex items-center justify-center whitespace-nowrap">Fair Play</Link>
          <Link to="/contact" className="px-2 sm:px-6 py-4 hover:text-white hover:bg-white/5 transition-colors border-b lg:border-b-0 border-r border-white/10 flex items-center justify-center whitespace-nowrap">Contact</Link>
          <Link to="/guide" className="px-2 sm:px-6 py-4 hover:text-white hover:bg-white/5 transition-colors border-b lg:border-b-0 border-r border-white/10 flex items-center justify-center whitespace-nowrap">
            Game Guide
          </Link>
          <Link to="/ai-analysis" className="px-2 sm:px-6 py-4 hover:text-white hover:bg-white/5 transition-colors border-b lg:border-b-0 border-r border-white/10 flex items-center justify-center whitespace-nowrap">AI Analysis</Link>
          <Link to="/cricket-stats" className="px-2 sm:px-6 py-4 hover:text-white hover:bg-white/5 transition-colors border-b lg:border-b-0 border-r border-white/10 flex items-center justify-center whitespace-nowrap">Cricket Stats</Link>
          <Link to="/faq" className="px-2 sm:px-6 py-4 hover:text-white hover:bg-white/5 transition-colors border-b lg:border-b-0 border-r border-white/10 flex items-center justify-center whitespace-nowrap">FAQ</Link>
          <Link to="/privacy" className="px-2 sm:px-6 py-4 hover:text-white hover:bg-white/5 transition-colors border-b lg:border-b-0 lg:border-r border-white/10 flex items-center justify-center whitespace-nowrap">
            Privacy Policy
          </Link>
          <Link to="/terms" className={`px-2 sm:px-6 py-4 hover:text-white hover:bg-white/5 transition-colors flex items-center justify-center whitespace-nowrap border-white/10 ${isAdmin ? 'border-r' : 'col-span-2'}`}>
            Terms & Conditions
          </Link>
          <button type="button" onClick={() => { localStorage.setItem('ssauction_privacy_choices_open', '1'); window.dispatchEvent(new Event('ssauction-open-privacy-choices')) }} className="px-2 sm:px-6 py-4 hover:text-white hover:bg-white/5 transition-colors flex items-center justify-center whitespace-nowrap border-white/10 col-span-2 lg:col-span-1">Privacy Choices</button>
          {isAdmin && (
            <Link to="/admin" className="px-2 sm:px-6 py-4 hover:text-white hover:bg-white/5 transition-colors flex items-center justify-center whitespace-nowrap border-white/10">
              Admin Dashboard
            </Link>
          )}
        </div>
      </div>
      <div className="px-4 sm:px-6 py-4 text-center text-[10px] sm:text-xs text-gray-500 leading-relaxed border-t border-white/10">
        SS AUCTION is an independent fan-made cricket auction simulation and is not affiliated with or endorsed by the IPL, BCCI, or any cricket franchise. All auction budgets and bids are virtual game values.
      </div>
    </footer>
  );
};

export default Footer;
