// Modified from the upstream project by saiprasad00700.
import React, { lazy, Suspense } from 'react'
import { BrowserRouter as Router, Routes, Route } from 'react-router-dom'
import { AuthProvider } from './contexts/AuthContext'
import { AuctionProvider } from './contexts/AuctionContext'
import { QuotaProvider } from './contexts/QuotaContext'
import { ConnectionAlertProvider } from './contexts/ConnectionAlertContext'
import ScrollToTop from './components/ScrollToTop'
import InsightsTracker from './components/InsightsTracker'
import CookieConsent from './components/CookieConsent'
import LandingPage from './pages/LandingPage'
import './index.css'

// ── Lazy-loaded routes (split out of the initial bundle) ──────────────────────
const CinematicPreview = lazy(() => import('./pages/CinematicPreview'))
const AuctionRoom     = lazy(() => import('./pages/AuctionRoom'))
const AuctionSummary  = lazy(() => import('./pages/AuctionSummary'))
const Lobby           = lazy(() => import('./pages/Lobby'))
const GameGuide       = lazy(() => import('./pages/GameGuide'))
const AboutPage       = lazy(() => import('./pages/AboutPage'))
const UpdatesPage     = lazy(() => import('./pages/UpdatesPage'))
const StrategyPage    = lazy(() => import('./pages/StrategyPage'))
const GlossaryPage    = lazy(() => import('./pages/GlossaryPage'))
const RoomTutorialPage = lazy(() => import('./pages/RoomTutorialPage'))
const FairPlayPage = lazy(() => import('./pages/FairPlayPage'))
const ContactPage      = lazy(() => import('./pages/ContactPage'))
const AIAnalysisPage  = lazy(() => import('./pages/AIAnalysisPage'))
const CricketStatsPage = lazy(() => import('./pages/CricketStatsPage'))
const FAQPage         = lazy(() => import('./pages/FAQPage'))
const PrivacyPolicy   = lazy(() => import('./pages/PrivacyPolicy'))
const TermsConditions = lazy(() => import('./pages/TermsConditions'))
const AdminPanel      = lazy(() => import('./pages/AdminPanel'))
const InsightsDashboard = lazy(() => import('./pages/InsightsDashboard'))
const GuardianDashboard = lazy(() => import('./pages/GuardianDashboard'))
const NotFound        = lazy(() => import('./pages/NotFound'))

// ── Lazy-loaded heavy modals (defer until after first paint) ──────────────────
const QuotaExceededModal   = lazy(() => import('./components/QuotaExceededModal'))
const ConnectionAlertModal = lazy(() => import('./components/ConnectionAlertModal'))
const FeedbackModal        = lazy(() => import('./components/FeedbackModal'))

// ── Minimal inline fallback — no extra bundle cost ───────────────────────────
const PageFallback = () => (
  <div className="min-h-screen bg-[#050914] flex items-center justify-center px-5">
    <div className="w-full max-w-xs text-center">
      <style>{`
        @keyframes ss-auction-loader-spin { to { transform: rotate(360deg); } }
        @keyframes ss-auction-loader-pulse { 0%,100% { opacity:.45; transform:scale(.96); } 50% { opacity:1; transform:scale(1.04); } }
        @keyframes ss-auction-loader-bar { 0% { width:12%; } 55% { width:72%; } 100% { width:94%; } }
      `}</style>
      <div className="relative mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl border border-amber-300/20 bg-amber-300/5">
        <span className="text-3xl" style={{ animation: 'ss-auction-loader-pulse 1.8s ease-in-out infinite' }}>🏏</span>
        <span className="absolute -inset-1 rounded-2xl border border-amber-300/20" style={{ animation: 'ss-auction-loader-spin 5s linear infinite' }} />
      </div>
      <div className="font-pixel text-xl tracking-wider text-white">SS <span className="text-amber-300">AUCTION</span></div>
      <p className="mt-2 text-sm text-slate-400">Preparing your page…</p>
      <div className="mx-auto mt-5 h-1 w-full overflow-hidden rounded-full bg-white/10">
        <div className="h-full rounded-full bg-gradient-to-r from-amber-300 to-emerald-300" style={{ animation: 'ss-auction-loader-bar 2.2s ease-out infinite alternate' }} />
      </div>
    </div>
  </div>
)

function App() {
  return (
    <Router>
      <ScrollToTop />
      <InsightsTracker />
      <QuotaProvider>
        <ConnectionAlertProvider>
          <AuthProvider>
            <AuctionProvider>
              <div className="min-h-screen bg-ipl-dark text-white">
                {/* Modals are not needed on first paint — lazy load them */}
                <CookieConsent />
                <Suspense fallback={null}>
                  <ConnectionAlertModal />
                  <QuotaExceededModal />
                  <FeedbackModal />
                </Suspense>

                <Routes>
                  {/* LandingPage is eagerly loaded — it IS the first paint */}
                  <Route path="/" element={<LandingPage />} />

                  {/* All other routes are code-split into separate chunks */}
                  <Route path="/cinematic-preview" element={
                    <Suspense fallback={<PageFallback />}><CinematicPreview /></Suspense>
                  } />
                  <Route path="/admin/guardian" element={
                    <Suspense fallback={<PageFallback />}><GuardianDashboard /></Suspense>
                  } />
                  <Route path="/admin/insights" element={
                    <Suspense fallback={<PageFallback />}><InsightsDashboard /></Suspense>
                  } />
                  <Route path="/admin" element={
                    <Suspense fallback={<PageFallback />}><AdminPanel /></Suspense>
                  } />
                  <Route path="/admin/:tab" element={
                    <Suspense fallback={<PageFallback />}><AdminPanel /></Suspense>
                  } />
                  <Route path="/contact" element={
                    <Suspense fallback={<PageFallback />}><ContactPage /></Suspense>
                  } />
                  <Route path="/fair-play" element={
                    <Suspense fallback={<PageFallback />}><FairPlayPage /></Suspense>
                  } />
                  <Route path="/about" element={
                    <Suspense fallback={<PageFallback />}><AboutPage /></Suspense>
                  } />
                  <Route path="/updates" element={
                    <Suspense fallback={<PageFallback />}><UpdatesPage /></Suspense>
                  } />
                  <Route path="/strategy" element={
                    <Suspense fallback={<PageFallback />}><StrategyPage /></Suspense>
                  } />
                  <Route path="/glossary" element={
                    <Suspense fallback={<PageFallback />}><GlossaryPage /></Suspense>
                  } />
                  <Route path="/ai-analysis" element={
                    <Suspense fallback={<PageFallback />}><AIAnalysisPage /></Suspense>
                  } />
                  <Route path="/cricket-stats" element={
                    <Suspense fallback={<PageFallback />}><CricketStatsPage /></Suspense>
                  } />
                  <Route path="/faq" element={
                    <Suspense fallback={<PageFallback />}><FAQPage /></Suspense>
                  } />
                  <Route path="/guide" element={
                    <Suspense fallback={<PageFallback />}><GameGuide /></Suspense>
                  } />
                  <Route path="/privacy" element={
                    <Suspense fallback={<PageFallback />}><PrivacyPolicy /></Suspense>
                  } />
                  <Route path="/terms" element={
                    <Suspense fallback={<PageFallback />}><TermsConditions /></Suspense>
                  } />
                  <Route path="/lobby/:id" element={
                    <Suspense fallback={<PageFallback />}><Lobby /></Suspense>
                  } />
                  <Route path="/auction/:id" element={
                    <Suspense fallback={<PageFallback />}><AuctionRoom /></Suspense>
                  } />
                  <Route path="/summary/:id" element={
                    <Suspense fallback={<PageFallback />}><AuctionSummary /></Suspense>
                  } />
                  <Route path="*" element={
                    <Suspense fallback={<PageFallback />}><NotFound /></Suspense>
                  } />
                </Routes>
              </div>
            </AuctionProvider>
          </AuthProvider>
        </ConnectionAlertProvider>
      </QuotaProvider>
    </Router>
  )
}

export default App
