// Modified from the upstream project by saiprasad00700.
import React, { lazy, Suspense } from 'react'
import { BrowserRouter as Router, Routes, Route } from 'react-router-dom'
import { AuthProvider } from './contexts/AuthContext'
import { AuctionProvider } from './contexts/AuctionContext'
import { QuotaProvider } from './contexts/QuotaContext'
import { ConnectionAlertProvider } from './contexts/ConnectionAlertContext'
import ScrollToTop from './components/ScrollToTop'
import InsightsTracker from './components/InsightsTracker'
import LandingPage from './pages/LandingPage'
import './index.css'

// ── Lazy-loaded routes (split out of the initial bundle) ──────────────────────
const CinematicPreview = lazy(() => import('./pages/CinematicPreview'))
const AuctionRoom     = lazy(() => import('./pages/AuctionRoom'))
const AuctionSummary  = lazy(() => import('./pages/AuctionSummary'))
const Lobby           = lazy(() => import('./pages/Lobby'))
const GameGuide       = lazy(() => import('./pages/GameGuide'))
const AboutPage       = lazy(() => import('./pages/AboutPage'))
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
const CookieConsent        = lazy(() => import('./components/CookieConsent'))

// ── Minimal inline fallback — no extra bundle cost ───────────────────────────
const PageFallback = () => (
  <div className="min-h-screen bg-[#050914] flex items-center justify-center">
    <div className="w-8 h-8 border-2 border-emerald-300/30 border-t-emerald-300 rounded-full animate-spin" />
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
                <Suspense fallback={null}>
                  <ConnectionAlertModal />
                  <QuotaExceededModal />
                  <FeedbackModal />
                  <CookieConsent />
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
                  <Route path="/about" element={
                    <Suspense fallback={<PageFallback />}><AboutPage /></Suspense>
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
