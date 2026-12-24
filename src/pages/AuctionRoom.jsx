// Modified from the upstream project by saiprasad00700.
import React, { useEffect, useState, useMemo, useRef } from 'react';
import { toPng } from 'html-to-image';
import { TEAM_SLOGANS } from '../data/slogans';
import confetti from 'canvas-confetti';
import { useParams, useNavigate } from 'react-router-dom';
import { useAuction } from '../contexts/AuctionContext';
import { useAuth } from '../contexts/AuthContext';
import { IPL_PLAYERS } from '../data/players';
import { IPL_PLAYERS as MINI_AUCTION_PLAYERS } from '../data/miniAuction2027Catalogue';
import {
   Wallet,
   History,
   Star,
   AlertCircle,
   Timer,
   ChevronRight,
   TrendingUp,
   Share2,
   Copy,
   MessageSquare,
   Settings as SettingsIcon,
   Home,
   Pause,
   XCircle,
   Rocket,
   Users,
   LayoutGrid,
   Heart,
   Wifi,
   List,
   Download,
   Gavel,
   X,
   CheckCircle2,
   PlayCircle,
   Filter,
   Search,
   ChevronDown,
   Play,
   ShieldAlert,
   Trophy,
   Clock,
   LogOut,
   Eye
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

import { TEAMS } from '../data/teams';
import TextChat from '../components/TextChat';
import VoiceChat from '../components/VoiceChat';
import PageLoader from '../components/PageLoader';
import ConfirmDialog from '../components/ConfirmDialog';
import { ref, update, onValue, set, serverTimestamp as serverTimestampRtdb } from 'firebase/database';
import { rtdb } from '../lib/firebase';
import { DEFAULT_BID_TIMER_SECONDS, MEGA_OVERSEAS_LIMIT, getNextBidAmount } from '../lib/auctionRules';

const AuctionRoom = () => {
   const { id } = useParams();
   const navigate = useNavigate();
   const {
      currentAuction,
      team,
      roomTeams,
      loading,
      placeBid,
      joinAuction,
      joinRoomDb,
      endPlayerAuction,
      recoverPlayerTransition,
      decideRetention,
      submitRetentionCounterBid,
      pauseAuction,
      resumeAuction,
      endAuction,
      submitPlayingXI,
      finalizeWinnerAnalysis,
      retryWinnerAnalysis,
      sendMessage,
      messages,
      updateRoomSettings,
      kickPlayer,
      getSyncedTime
   } = useAuction();
   const { user, logout } = useAuth();
   // Mini mode must resolve player IDs against the same expanded catalogue as settlement.
   const auctionPlayers = currentAuction?.auctionType === 'mini' ? MINI_AUCTION_PLAYERS : IPL_PLAYERS;
   const [timeLeft, setTimeLeft] = useState(15);
   const [error, setError] = useState('');
   const [copied, setCopied] = useState(false);
   const [showPlayersOverlay, setShowPlayersOverlay] = useState(false);
   const [activeOverlayTab, setActiveOverlayTab] = useState('upcoming');
   const [searchQuery, setSearchQuery] = useState('');
   const [selectedTeamId, setSelectedTeamId] = useState(null);
   const [mobileTab, setMobileTab] = useState('arena'); // arena, squad, activity
   const [showSettings, setShowSettings] = useState(false);
   const [summaryTab, setSummaryTab] = useState('squads'); // squads, leaderboard
   const [showParticipantsOverlay, setShowParticipantsOverlay] = useState(false);
   const [showEndConfirm, setShowEndConfirm] = useState(false);
   const [pauseRequests, setPauseRequests] = useState({});
   const [dismissedPauseRequests, setDismissedPauseRequests] = useState({});
   const [lastPauseRequestAt, setLastPauseRequestAt] = useState(0);
   const [pauseRequestClock, setPauseRequestClock] = useState(Date.now());
   const [isEnding, setIsEnding] = useState(false);
   const [selectedXIIds, setSelectedXIIds] = useState(Array(11).fill(''));
   const [activeXISlot, setActiveXISlot] = useState(0);
   const [selectedImpactChasingId, setSelectedImpactChasingId] = useState('');
   const [selectedImpactDefendingId, setSelectedImpactDefendingId] = useState('');
   const [isSubmittingXI, setIsSubmittingXI] = useState(false);
   const [xiSubmitError, setXiSubmitError] = useState('');
   const [xiSubmitSuccess, setXiSubmitSuccess] = useState(false);
   const [feedbackRating, setFeedbackRating] = useState(0);
   const [feedbackComment, setFeedbackComment] = useState('');
   const [showFeedbackPopup, setShowFeedbackPopup] = useState(false);
   const [feedbackBusy, setFeedbackBusy] = useState(false);
   const [feedbackError, setFeedbackError] = useState('');
   const feedbackTimerRef = useRef(null);
   const feedbackRatingRef = useRef(0);
   const feedbackCommentRef = useRef('');
   feedbackRatingRef.current = feedbackRating;
   feedbackCommentRef.current = feedbackComment;
   const feedbackActivityAtRef = useRef(0);
   const feedbackDismissedKey = user?.uid ? `ssauction-feedback-dismissed:${id}:${user.uid}` : null;
   // Once a user successfully submits feedback, never show the review popup to that account again on this browser.
   const feedbackSubmittedKey = user?.uid ? `ssauction-feedback-submitted:${user.uid}` : null;
   const [isRetryingAnalysis, setIsRetryingAnalysis] = useState(false);
   const [sidebarTab, setSidebarTab] = useState('activity'); // activity or chat
   const [unreadChatCount, setUnreadChatCount] = useState(0);
   const chatNotificationSeenIdsRef = useRef(new Set());
   const chatNotificationMountedAtRef = useRef(Date.now());

   // Count incoming text messages while the chat panel is closed. Existing messages
   // from before this page opened are treated as already seen.
   useEffect(() => {
      const incomingMessages = messages.filter((message) =>
         (message.type === 'text' || !message.type)
         && message.userId !== user?.uid
         && message.userId !== 'system'
      );
      let newIncomingCount = 0;
      incomingMessages.forEach((message) => {
         const messageId = message.id;
         if (!messageId || chatNotificationSeenIdsRef.current.has(messageId)) return;
         chatNotificationSeenIdsRef.current.add(messageId);
         const timestamp = typeof message.timestamp === 'number'
            ? message.timestamp
            : (message.timestamp?.toDate ? message.timestamp.toDate().getTime() : 0);
         if (timestamp >= chatNotificationMountedAtRef.current && sidebarTab !== 'chat') {
            newIncomingCount += 1;
         }
      });
      if (newIncomingCount > 0) setUnreadChatCount((count) => count + newIncomingCount);
   }, [messages, user?.uid, sidebarTab]);

   useEffect(() => {
      if (sidebarTab === 'chat') {
         setUnreadChatCount(0);
         messages.forEach((message) => {
            if (message.id) chatNotificationSeenIdsRef.current.add(message.id);
         });
      }
   }, [sidebarTab, messages]);
   useEffect(() => {
      if (!id || !user?.uid || currentAuction?.hostId !== user.uid) {
         setPauseRequests({});
         return undefined;
      }
      const requestsRef = ref(rtdb, `auctions/${id}/pauseRequests`);
      return onValue(requestsRef, (snapshot) => setPauseRequests(snapshot.val() || {}), (err) => console.warn('[AuctionRoom] Pause request listener failed:', err?.message || err));
   }, [id, user?.uid, currentAuction?.hostId]);

   

   const audioRef = useRef(null);
   const celebrationAudioRef = useRef(null);
   const [newTimerValue, setNewTimerValue] = useState(currentAuction?.settings?.bidTimer || DEFAULT_BID_TIMER_SECONDS);
   const [optimisticState, setOptimisticState] = useState(null);
   const [joiningTeam, setJoiningTeam] = useState(null);
   const [banError, setBanError] = useState(null);
   const [isBiddingInFlight, setIsBiddingInFlight] = useState(false);
   const [retentionDecisionPendingFor, setRetentionDecisionPendingFor] = useState(null);
   const [locallyDismissedRetentionOffer, setLocallyDismissedRetentionOffer] = useState(null);
   const [retentionCounterBid, setRetentionCounterBid] = useState('');
   const [spectateMode, setSpectateMode] = useState(() => {
      const params = new URLSearchParams(window.location.search);
      return params.get('spectate') === 'true';
   });

   // Meaningful interactions (typing, tapping controls, scrolling, etc.) refresh
   // the room's inactivity heartbeat. Throttle writes to at most one per 10 seconds.
   const lastInteractionHeartbeatRef = useRef(0);
   useEffect(() => {
      if (!id || !user?.uid) return undefined;
      const markRoomActivity = () => {
         const now = Date.now();
         if (now - lastInteractionHeartbeatRef.current < 10000) return;
         lastInteractionHeartbeatRef.current = now;
         void update(ref(rtdb, `auctions/${id}/room`), { lastActivityAt: now }).catch((err) => {
            console.warn('[AuctionRoom] Could not update room activity:', err?.message || err);
         });
      };
      const events = ['pointerdown', 'keydown', 'touchstart', 'scroll', 'input'];
      events.forEach((eventName) => window.addEventListener(eventName, markRoomActivity, { passive: true }));
      return () => events.forEach((eventName) => window.removeEventListener(eventName, markRoomActivity));
   }, [id, user?.uid]);

   // Clear optimistic bid snapshots when RTDB catches up OR advances to a different lot.
   // A new player commonly resets currentBid to zero, so comparing bid amounts alone
   // can leave the previous lot's optimistic snapshot shadowing the new player.
   useEffect(() => {
      const authoritativeLive = currentAuction?.currentAuction;
      if (!optimisticState || !authoritativeLive) return;
      const playerChanged = String(authoritativeLive.playerId ?? '') !== String(optimisticState.playerId ?? '');
      const bidCaughtUp = Number(authoritativeLive.currentBid || 0) >= Number(optimisticState.currentBid || 0)
         && String(authoritativeLive.highBidderId || '') === String(optimisticState.highBidderId || '');
      if (playerChanged || bidCaughtUp || ['sold', 'unsold', 'processing_sale'].includes(authoritativeLive.status)) {
         setOptimisticState(null);
      }
   }, [currentAuction?.currentAuction?.playerId, currentAuction?.currentAuction?.currentBid, currentAuction?.currentAuction?.highBidderId, currentAuction?.currentAuction?.status, optimisticState]);

   // RTM stages are authoritative shared state. Never let a stale optimistic bid snapshot
   // shadow a live processing_sale transition (especially after the original franchise clicks YES).
   const liveAuctionState = currentAuction?.currentAuction;
   const displayAuctionState = liveAuctionState?.status === 'processing_sale'
      ? liveAuctionState
      : (optimisticState || liveAuctionState);
   const isMiniAuctionRoom = (currentAuction?.auctionType || 'mega') === 'mini';

useEffect(() => {
      if (!displayAuctionState?.isPaused && displayAuctionState?.status !== 'paused') return undefined;
      const timer = window.setInterval(() => setPauseRequestClock(Date.now()), 250);
      return () => window.clearInterval(timer);
   }, [displayAuctionState?.isPaused, displayAuctionState?.status]);
      const retentionOffer = displayAuctionState?.retentionOffer;
   // Block host pause during sold/unsold announcements, lot settlement, and every RTM stage.
   const pauseTemporarilyBlocked = ['sold', 'unsold', 'processing_sale'].includes(displayAuctionState?.status);

   // Show a settlement announcement only once per player/status in this room view.
   // Keep seen keys even if a stale or competing client briefly changes the status
   // away from sold/unsold and then back again for the same lot.
   const [settlementCardVisible, setSettlementCardVisible] = useState(false);
   const settlementAnnouncementKeysRef = useRef(new Set());
   useEffect(() => {
      const status = displayAuctionState?.status;
      if (status !== 'sold' && status !== 'unsold') {
         setSettlementCardVisible(false);
         return undefined;
      }

      const announcementKey = `${displayAuctionState?.playerId || 'unknown'}:${status}`;
      if (settlementAnnouncementKeysRef.current.has(announcementKey)) {
         setSettlementCardVisible(false);
         return undefined;
      }

      settlementAnnouncementKeysRef.current.add(announcementKey);
      setSettlementCardVisible(true);
      const timeoutId = window.setTimeout(() => {
         setSettlementCardVisible(false);
      }, 5000);

      return () => window.clearTimeout(timeoutId);
   }, [displayAuctionState?.status, displayAuctionState?.playerId]);

   // RTM pending state is local, but offers are shared and change stages.
   // Clear a completed action's stale lock so later offers remain interactive.
   useEffect(() => {
      if (!retentionDecisionPendingFor) return;
      const currentExpiry = displayAuctionState?.status === 'processing_sale'
         && retentionOffer?.status === 'pending'
         ? String(retentionOffer.expiresAt)
         : null;
      if (currentExpiry !== retentionDecisionPendingFor) setRetentionDecisionPendingFor(null);
   }, [retentionDecisionPendingFor, displayAuctionState?.status, retentionOffer?.status, retentionOffer?.expiresAt]);

   const [, setRetentionClockTick] = useState(0);
   useEffect(() => {
      if (displayAuctionState?.status !== 'processing_sale' || retentionOffer?.status !== 'pending') return;
      const timer = setInterval(() => setRetentionClockTick((n) => n + 1), 200);
      return () => clearInterval(timer);
   }, [displayAuctionState?.status, retentionOffer?.status, retentionOffer?.expiresAt]);

   // Any connected manager can recover a pending retention sale if its coordinator tab closes.
   useEffect(() => {
      if (displayAuctionState?.status !== 'processing_sale' || retentionOffer?.status !== 'pending') return;
      const timer = setInterval(() => {
         if (getSyncedTime() >= Number(retentionOffer.expiresAt) + 1500) {
            clearInterval(timer);
            endPlayerAuction(id).catch(() => {});
         }
      }, 250);
      return () => clearInterval(timer);
   }, [displayAuctionState?.status, retentionOffer?.status, retentionOffer?.expiresAt, endPlayerAuction, getSyncedTime, id]);

   // Recover a stalled sold/unsold transition from any connected client.
   useEffect(() => {
      if (!id || !['sold', 'unsold'].includes(displayAuctionState?.status)) return;
      const timer = setInterval(() => {
         void recoverPlayerTransition(id).catch((err) => {
            console.error('[Auction] Transition recovery failed:', err);
         });
      }, 1000);
      return () => clearInterval(timer);
   }, [id, displayAuctionState?.status, displayAuctionState?.playerId, displayAuctionState?.transitionDeadline, recoverPlayerTransition]);

   useEffect(() => {
      if (currentAuction?.status !== 'awaiting_xi' || !currentAuction?.xiSubmissionDeadline) return;
      const usesSquadBalanceAnalysis = !['mega', 'mini'].includes(currentAuction.auctionType || 'mega');
      const tick = () => {
         const allParticipatingTeams = roomTeams.filter((t) => t?.teamId && t.teamId !== 'NONE');
         const isMegaAuction = (currentAuction.auctionType || 'mega') === 'mega';
         const participatingTeams = allParticipatingTeams.filter((t) =>
            !t.disqualified && (!isMegaAuction || (Array.isArray(t.squad) ? t.squad.length : 0) >= 18)
         );
         const noEligibleMegaFranchises = isMegaAuction
            && allParticipatingTeams.length > 0
            && participatingTeams.length === 0;
         const allSubmitted = participatingTeams.length >= 2 && participatingTeams.every((t) =>
            t.playingXI?.startingXI?.length === 11 && Boolean(t.playingXI?.impactPlayer)
         );
         const roomPlayers = Array.isArray(currentAuction.players) ? currentAuction.players : Object.values(currentAuction.players || {});
         const botIds = new Set(roomPlayers.filter((player) => player?.isBot || /^(bot[_-]|auctionbot[_-])/i.test(String(player?.id || ''))).map((player) => player.id));
         const botNeedsAutoXI = !usesSquadBalanceAnalysis && participatingTeams.some((entry) => {
            const userId = String(entry.userId || '');
            const isBot = botIds.has(userId) || /^(bot[_-]|auctionbot[_-])/i.test(userId);
            return isBot && !(entry.playingXI?.startingXI?.length === 11 && Boolean(entry.playingXI?.impactPlayer));
         });
         if (usesSquadBalanceAnalysis || noEligibleMegaFranchises || botNeedsAutoXI || getSyncedTime() >= Number(currentAuction.xiSubmissionDeadline) || allSubmitted) {
            finalizeWinnerAnalysis(id).catch((err) => console.error('Could not start winner analysis:', err));
         }
      };
      tick();
      const timer = setInterval(tick, 1000);
      return () => clearInterval(timer);
   }, [currentAuction?.status, currentAuction?.auctionType, currentAuction?.xiSubmissionDeadline, roomTeams, finalizeWinnerAnalysis, getSyncedTime, id]);

   const mySquadPlayers = useMemo(() => (team?.squad || []).map((item) => {
      const playerId = typeof item === 'string' ? item : item?.id;
      const player = auctionPlayers.find((p) => p.id === playerId);
      return player ? { ...player, bid: typeof item === 'object' ? item.bid : 0 } : null;
   }).filter(Boolean), [team?.squad, auctionPlayers]);

   const savedPlayingXI = team?.playingXI;
   const hasSubmittedPlayingXI = Boolean(savedPlayingXI?.submittedAt
      && savedPlayingXI?.startingXI?.length === 11 && (savedPlayingXI?.impactPlayerChasing || savedPlayingXI?.impactPlayer) && (savedPlayingXI?.impactPlayerDefending || savedPlayingXI?.impactPlayer));
   const currentRoomPlayer = (Array.isArray(currentAuction?.players) ? currentAuction.players : Object.values(currentAuction?.players || {}))
      .find((player) => player?.id === user?.uid);
   const isCurrentUserBot = /^(bot[_-]|auctionbot[_-])/i.test(String(user?.uid || '')) || Boolean(currentRoomPlayer?.isBot);
   const feedbackPhaseOpen = ['awaiting_xi', 'analyzing', 'analysis_failed'].includes(currentAuction?.status)
      && currentAuction?.winnerAnalysisStatus !== 'completed'
      && !currentAuction?.winnerRankings;
   const feedbackStorageDismissed = Boolean(
      (feedbackDismissedKey && window.localStorage.getItem(feedbackDismissedKey) === '1')
      || (feedbackSubmittedKey && window.localStorage.getItem(feedbackSubmittedKey) === '1')
   );

   const closeFeedbackPopup = (remember = true) => {
      if (feedbackTimerRef.current) window.clearTimeout(feedbackTimerRef.current);
      setShowFeedbackPopup(false);
      if (remember && feedbackDismissedKey) window.localStorage.setItem(feedbackDismissedKey, '1');
   };

   const submitGameFeedback = async (automatic = false) => {
      if (feedbackBusy || !user || !id) return;
      if (feedbackTimerRef.current) window.clearTimeout(feedbackTimerRef.current);
      feedbackTimerRef.current = null;
      setFeedbackBusy(true);
      setFeedbackError('');
      try {
         const token = await user.getIdToken();
         const response = await fetch('/api/auction-feedback', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({
               roomId: id,
               rating: feedbackRatingRef.current || null,
               comment: feedbackCommentRef.current.trim()
            })
         });
         const result = await response.json().catch(() => ({}));
         if (!response.ok) throw new Error(result.error || 'Could not submit feedback. Please try again.');
         if (feedbackSubmittedKey) window.localStorage.setItem(feedbackSubmittedKey, '1');
         closeFeedbackPopup(true);
      } catch (err) {
         setFeedbackError(err?.message || 'Could not submit feedback.');
         if (automatic) {
            feedbackActivityAtRef.current = Date.now();
            feedbackTimerRef.current = window.setTimeout(() => {
               if (feedbackRatingRef.current > 0 || feedbackCommentRef.current.trim()) void submitGameFeedback(true);
               else closeFeedbackPopup(true);
            }, 20000);
         }
      } finally {
         setFeedbackBusy(false);
      }
   };

   const resetFeedbackInactivityTimer = () => {
      if (!showFeedbackPopup) return;
      feedbackActivityAtRef.current = Date.now();
      if (feedbackTimerRef.current) window.clearTimeout(feedbackTimerRef.current);
      feedbackTimerRef.current = window.setTimeout(() => {
         if (feedbackRatingRef.current > 0 || feedbackCommentRef.current.trim()) {
            void submitGameFeedback(true);
         } else {
            closeFeedbackPopup(true);
         }
      }, 20000);
   };

   useEffect(() => {
      const shouldShow = !isCurrentUserBot && hasSubmittedPlayingXI && feedbackPhaseOpen && !feedbackStorageDismissed;
      if (!shouldShow) {
         setShowFeedbackPopup(false);
         if (feedbackTimerRef.current) window.clearTimeout(feedbackTimerRef.current);
         return undefined;
      }
      setShowFeedbackPopup(true);
      if (!feedbackTimerRef.current) {
         feedbackTimerRef.current = window.setTimeout(() => {
            if (feedbackRatingRef.current > 0 || feedbackCommentRef.current.trim()) void submitGameFeedback(true);
            else closeFeedbackPopup(true);
         }, 20000);
      }
      return () => {
         if (feedbackTimerRef.current) window.clearTimeout(feedbackTimerRef.current);
         feedbackTimerRef.current = null;
      };
   }, [isCurrentUserBot, hasSubmittedPlayingXI, feedbackPhaseOpen, feedbackStorageDismissed, id, user?.uid]);

   useEffect(() => () => {
      if (feedbackTimerRef.current) window.clearTimeout(feedbackTimerRef.current);
   }, []);
   const xiAlreadySubmitted = xiSubmitSuccess || Boolean(
      savedPlayingXI?.startingXI?.length === 11 && (savedPlayingXI?.impactPlayerChasing || savedPlayingXI?.impactPlayer) && (savedPlayingXI?.impactPlayerDefending || savedPlayingXI?.impactPlayer)
   );

   // Restore a previously submitted XI after a refresh/rejoin.
   useEffect(() => {
      if (!savedPlayingXI?.submittedAt) return;
      setSelectedXIIds((savedPlayingXI.startingXI || []).map((player) => typeof player === 'string' ? player : player?.id).filter(Boolean).concat(Array(Math.max(0, 11 - (savedPlayingXI.startingXI || []).length)).fill('')).slice(0, 11));
      const chasing = savedPlayingXI.impactPlayerChasing || savedPlayingXI.impactPlayer;
      const defending = savedPlayingXI.impactPlayerDefending || savedPlayingXI.impactPlayer;
      setSelectedImpactChasingId(typeof chasing === 'string' ? chasing : chasing?.id || '');
      setSelectedImpactDefendingId(typeof defending === 'string' ? defending : defending?.id || '');
      setXiSubmitSuccess(true);
   }, [savedPlayingXI?.submittedAt]);

   const submitXI = async () => {
      setXiSubmitError('');
      setIsSubmittingXI(true);
      try {
         const startingXI = selectedXIIds.map((playerId) => mySquadPlayers.find((p) => p.id === playerId)).filter(Boolean);
         const impactPlayerChasing = mySquadPlayers.find((p) => p.id === selectedImpactChasingId);
         const impactPlayerDefending = mySquadPlayers.find((p) => p.id === selectedImpactDefendingId);
         await submitPlayingXI(id, startingXI, impactPlayerChasing, impactPlayerDefending);
         setXiSubmitSuccess(true);
      } catch (err) {
         setXiSubmitError(err?.message || 'Could not submit your Playing XI.');
      } finally {
         setIsSubmittingXI(false);
      }
   };

   const retryAnalysis = async () => {
      setIsRetryingAnalysis(true);
      try {
         await retryWinnerAnalysis(id);
      } catch (err) {
         setError(err?.message || 'Could not retry AI analysis.');
         setTimeout(() => setError(''), 5000);
      } finally {
         setIsRetryingAnalysis(false);
      }
   };

   // Real-time team ratings calculated entirely in browser memory (0 DB / infra cost)
   const liveTeamRatings = useMemo(() => {
      const playerMap = new Map(IPL_PLAYERS.map(p => [p.id, p]));
      const ratingMap = {};

      TEAMS.forEach(team => {
         const teamDoc = roomTeams.find(doc => doc.teamId === team.id);
         const squad = teamDoc?.squad || [];

         let totalRating = 0;
         let ratedPlayersCount = 0;

         squad.forEach(member => {
            const pid = typeof member === 'string' ? member : member.id;
            const pInfo = playerMap.get(pid);
            if (pInfo?.rating) {
               totalRating += pInfo.rating;
               ratedPlayersCount += 1;
            }
         });

         const avgRating = ratedPlayersCount > 0 ? (totalRating / ratedPlayersCount).toFixed(1) : null;

         ratingMap[team.id] = {
            totalRating,
            avgRating,
            playerCount: squad.length
         };
      });

      // Sorted ranking descending by avgRating, then totalRating, then team name
      const rankedTeams = [...TEAMS].sort((a, b) => {
         const rA = ratingMap[a.id]?.avgRating ? parseFloat(ratingMap[a.id].avgRating) : 0;
         const rB = ratingMap[b.id]?.avgRating ? parseFloat(ratingMap[b.id].avgRating) : 0;
         if (rB !== rA) return rB - rA;

         const tA = ratingMap[a.id]?.totalRating || 0;
         const tB = ratingMap[b.id]?.totalRating || 0;
         if (tB !== tA) return tB - tA;

         return a.name.localeCompare(b.name);
      });

      return { ratingMap, rankedTeams };
   }, [roomTeams, IPL_PLAYERS]);


   // Audio unlocker for mobile devices
   useEffect(() => {
      if (!celebrationAudioRef.current) {
         celebrationAudioRef.current = new Audio();
      }
      const unlockAudio = () => {
         if (celebrationAudioRef.current) {
            celebrationAudioRef.current.src = "data:audio/mp3;base64,//NExAAAAANIAAAAAExBTUUzLjEwMKqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq";
            celebrationAudioRef.current.play().then(() => {
               celebrationAudioRef.current.pause();
               celebrationAudioRef.current.currentTime = 0;
            }).catch(() => { });
         }
      };

      window.addEventListener('click', unlockAudio, { once: true });
      window.addEventListener('touchstart', unlockAudio, { once: true });

      return () => {
         window.removeEventListener('click', unlockAudio);
         window.removeEventListener('touchstart', unlockAudio);
      };
   }, []);


   // Sync completion status
   useEffect(() => {
      if (currentAuction?.status === 'completed') {
         navigate(`/summary/${id}`, { replace: true });
      }
   }, [currentAuction?.status, id, navigate]);

   // Redirect unauthenticated visitors after the component has mounted.
   // Calling navigate() during render triggers React Router's warning.
   useEffect(() => {
      if (!user && !loading) {
         navigate(`/lobby/${id}`, { replace: true });
      }
   }, [user, loading, id, navigate]);

   const TEAM_SONGS = {
      'csk': '/CSK.mp3',
      'mi': '/MI.mp3',
      'rcb': '/RCB.mp3',
      'kkr': '/KKR.mp3',
      'dc': '/DC.mp3',
      'pbks': '/PBKS.mp3',
      'rr': '/RR.mp3',
      'srh': '/SRH.mp3',
      'lsg': '/LSG.mp3',
      'gt': '/GT.mp3',
   };

   useEffect(() => {
      if (user) setSelectedTeamId(user.uid);
   }, [user]);


   const currentPlayer = useMemo(() => {
      const activeId = displayAuctionState?.playerId;
      if (activeId == null) return null;
      const id = String(activeId);
      // Resolve transient live-state references by stable ID across both catalogues.
      return auctionPlayers.find((p) => p && String(p.id) === id)
         || IPL_PLAYERS.find((p) => p && String(p.id) === id)
         || MINI_AUCTION_PLAYERS.find((p) => p && String(p.id) === id)
         || null;
   }, [auctionPlayers, displayAuctionState?.playerId]);

   const [isTtsEnabled, setIsTtsEnabled] = useState(true);
   const [ttsSpeed, setTtsSpeed] = useState(1.15); // configurable pace
   const [ttsPitch, setTtsPitch] = useState(0.95); // configurable pitch
   const [availableVoices, setAvailableVoices] = useState([]);
   const [selectedVoiceName, setSelectedVoiceName] = useState('');

   const lastSpokenPlayerIdRef = useRef(null);
   const lastSpokenBidRef = useRef(0);
   const lastSpokenStatusRef = useRef(null);

   // Indian currency speech formatter
   const formatPriceForSpeech = (amount) => {
      if (amount === 0) return "zero crores";
      if (amount < 1) {
         const lakhs = Math.round(amount * 100);
         return `${lakhs} lakh${lakhs !== 1 ? 's' : ''}`;
      } else {
         const crores = Math.floor(amount);
         const lakhs = Math.round((amount - crores) * 100);
         if (lakhs === 0) {
            return `${crores} crore${crores !== 1 ? 's' : ''}`;
         }
         return `${crores} crore${crores !== 1 ? 's' : ''} ${lakhs} lakh${lakhs !== 1 ? 's' : ''}`;
      }
   };

   // Curated list of high-quality, natural-sounding English voice patterns
   const getVoiceLabel = (name) => {
      const cleanName = name.toLowerCase();
      if (cleanName.includes("neerja")) return "Neerja (Authentic Indian Female)";
      if (cleanName.includes("rishi")) return "Rishi (Authentic Indian Male)";
      if (cleanName.includes("daniel")) return "Daniel (Classic UK Auctioneer)";
      if (cleanName.includes("david")) return "David (Professional Deep Male)";
      if (cleanName.includes("samantha")) return "Samantha (Natural US Female)";
      if (cleanName.includes("google us")) return "Google US English (Clear)";
      if (cleanName.includes("google uk male")) return "Google UK Male (Sleek)";
      if (cleanName.includes("google uk female")) return "Google UK Female (Refined)";

      return name.replace("Microsoft", "").replace("Google", "").replace("Desktop", "").replace("Natural", "").trim();
   };

   // Fetch browser English voices (curated list of 3-5 real-sounding voices)
   useEffect(() => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
         const updateVoices = () => {
            const voices = window.speechSynthesis.getVoices();

            const targetPatterns = [
               "Google US English",
               "Google UK English Male",
               "Google UK English Female",
               "Microsoft David",
               "Neerja",
               "Daniel",
               "Samantha",
               "Rishi"
            ];

            let filtered = voices.filter(v =>
               v.lang.startsWith('en') &&
               targetPatterns.some(pattern => v.name.toLowerCase().includes(pattern.toLowerCase()))
            );

            // Deduplicate by display label, preferring "Online" or "Natural" high-quality voice versions
            const uniqueMap = new Map();
            filtered.forEach(v => {
               const label = getVoiceLabel(v.name);
               const cleanName = v.name.toLowerCase();
               if (!uniqueMap.has(label) || cleanName.includes("online") || cleanName.includes("natural")) {
                  uniqueMap.set(label, v);
               }
            });
            filtered = Array.from(uniqueMap.values());

            if (filtered.length === 0) {
               filtered = voices.filter(v => v.lang.startsWith('en')).slice(0, 5);
            } else {
               filtered = filtered.slice(0, 5);
            }

            setAvailableVoices(filtered);

            // Set default selected voice
            if (!selectedVoiceName && filtered.length > 0) {
               const defaultVoice = filtered.find(v =>
                  v.name.includes("Neerja") ||
                  v.name.includes("Daniel") ||
                  v.name.includes("Rishi") ||
                  v.name.includes("David") ||
                  v.name.includes("Google US")
               ) || filtered[0];

               if (defaultVoice) {
                  setSelectedVoiceName(defaultVoice.name);
               }
            }
         };

         updateVoices();
         if (window.speechSynthesis.onvoiceschanged !== undefined) {
            window.speechSynthesis.onvoiceschanged = updateVoices;
         }
      }
   }, [selectedVoiceName]);

   // Core Text-to-Speech call
   const speak = (text) => {
      if (!isTtsEnabled) return;
      if ('speechSynthesis' in window) {
         window.speechSynthesis.cancel(); // cancel any active or queued speech immediately
         const utterance = new SpeechSynthesisUtterance(text);
         const voices = window.speechSynthesis.getVoices();

         const chosenVoice = voices.find(v => v.name === selectedVoiceName) || voices.find(v => v.lang.startsWith('en')) || voices[0];
         if (chosenVoice) {
            utterance.voice = chosenVoice;
         }
         utterance.rate = ttsSpeed;
         utterance.pitch = ttsPitch;
         window.speechSynthesis.speak(utterance);
      }
   };

   // TTS Live Auctioneer Sync Hook
   useEffect(() => {
      if (currentAuction?.status !== 'active' || !displayAuctionState) return;

      const playerId = displayAuctionState.playerId;
      const currentBid = displayAuctionState.currentBid || 0;
      const status = displayAuctionState.status;
      const highBidderTeamId = displayAuctionState.highBidderTeamId;

      if (status === 'bidding') {
         // 1. A new player is up for bidding
         if (lastSpokenPlayerIdRef.current !== playerId) {
            lastSpokenPlayerIdRef.current = playerId;
            lastSpokenBidRef.current = 0;
            lastSpokenStatusRef.current = 'bidding';

            const pName = currentPlayer?.name || "Player";
            const pRole = currentPlayer?.role || "";
            const baseValStr = formatPriceForSpeech(currentPlayer?.basePrice || 0);
            speak(`Now up for auction: ${pName}, a ${pRole}. Starting with a base price of ${baseValStr}. Do I see a bid?`);
         }
         // 2. A new bid is placed
         else if (currentBid > lastSpokenBidRef.current) {
            lastSpokenBidRef.current = currentBid;
            const teamName = TEAMS.find(t => t.id === highBidderTeamId)?.id || highBidderTeamId || "a franchise";
            const bidValStr = formatPriceForSpeech(currentBid);

            const bidPhrases = [
               `We have ${bidValStr} from ${teamName}!`,
               `Bid is ${bidValStr} with ${teamName}!`,
               `${teamName} bids ${bidValStr}!`,
               `${bidValStr} is bid by ${teamName}!`
            ];
            const chosenPhrase = bidPhrases[Math.floor(Math.random() * bidPhrases.length)];
            speak(chosenPhrase);
         }
      } else if (status === 'sold' && lastSpokenStatusRef.current !== 'sold') {
         lastSpokenStatusRef.current = 'sold';
         const teamName = TEAMS.find(t => t.id === highBidderTeamId)?.id || highBidderTeamId || "a franchise";
         const bidValStr = formatPriceForSpeech(currentBid);
         speak(`Sold! ${currentPlayer?.name || "Player"} goes to ${teamName} for ${bidValStr}!`);
      } else if (status === 'unsold' && lastSpokenStatusRef.current !== 'unsold') {
         lastSpokenStatusRef.current = 'unsold';
         speak(`${currentPlayer?.name || "Player"} is unsold.`);
      }
   }, [displayAuctionState?.playerId, displayAuctionState?.currentBid, displayAuctionState?.status, currentAuction?.status, isTtsEnabled, currentPlayer]);

   // Cancel all TTS speech when room is unmounted (cleanup)
   useEffect(() => {
      return () => {
         if ('speechSynthesis' in window) {
            window.speechSynthesis.cancel();
         }
      };
   }, []);

   const isAdmin = currentAuction?.hostId === user?.uid;
   const currentBid = displayAuctionState?.currentBid || 0;
   const nextBidAmount = getNextBidAmount(currentBid, currentPlayer?.basePrice || 0, currentPlayer?.set);
   const playerCategories = useMemo(() => {
      // Always categorize against the catalogue used by this auction mode.
      const pool = auctionPlayers;
      const soldIds = new Set();
      const soldWithBids = {};
      roomTeams.forEach(t => {
         (t.squad || []).forEach(entry => {
            const playerId = typeof entry === 'string' ? entry : entry?.id;
            if (!playerId) return;
            soldIds.add(playerId);
            soldWithBids[playerId] = { bid: typeof entry === 'object' ? entry.bid : 0, teamId: t.teamId };
         });
      });
      // RTDB live state can become sold before squad listeners finish syncing.
      if (displayAuctionState?.status === 'sold' && displayAuctionState?.playerId) {
         soldIds.add(displayAuctionState.playerId);
         soldWithBids[displayAuctionState.playerId] = {
            bid: displayAuctionState.currentBid || 0,
            teamId: displayAuctionState.highBidderTeamId || ''
         };
      }

      // playerOrder is stored as IPL_PLAYERS indices. Resolve each index to a stable
      // player ID, then into this room's catalogue (mini may have a different order).
      const playerOrder = currentAuction?.playerOrder || Array.from({ length: IPL_PLAYERS.length }, (_, i) => i);
      const orderedPlayerIds = playerOrder.map((idx) => IPL_PLAYERS[idx]?.id).filter(Boolean);
      const currentPlayerId = String(displayAuctionState?.playerId ?? '');
      const currentPlayerIndexInOrder = orderedPlayerIds.findIndex((playerId) => String(playerId) === currentPlayerId);

      const upcoming = [];
      const sold = [];
      const unsold = [];

      playerOrder.forEach((idx, i) => {
         const orderedPlayerId = IPL_PLAYERS[idx]?.id;
         const p = orderedPlayerId == null
            ? null
            : pool.find((candidate) => candidate && String(candidate.id) === String(orderedPlayerId));
         if (!p) return;
         if (soldIds.has(p.id)) {
            sold.push({ ...p, ...soldWithBids[p.id] });
         } else if (i < currentPlayerIndexInOrder) {
            unsold.push(p);
         } else {
            upcoming.push(p);
         }
      });

      return { upcoming, sold, unsold };
   }, [currentAuction?.playerOrder, currentAuction?.auctionType, displayAuctionState?.playerId, roomTeams, auctionPlayers]);

   const filteredPlayers = useMemo(() => {
      let players = [];
      if (activeOverlayTab === 'upcoming') players = playerCategories.upcoming;
      else if (activeOverlayTab === 'sold') players = playerCategories.sold;
      else if (activeOverlayTab === 'unsold') players = playerCategories.unsold;
      else if (activeOverlayTab === 'leaderboard') {
         players = [...playerCategories.sold].sort((a, b) => b.bid - a.bid);
      }

      return players.filter((p) => p && typeof p.name === 'string' && typeof p.role === 'string')
         .filter((p) =>
            p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
            p.role.toLowerCase().includes(searchQuery.toLowerCase()) ||
            (p.set || '').toLowerCase().includes(searchQuery.toLowerCase())
         );
   }, [activeOverlayTab, playerCategories, searchQuery]);

   const groupedUpcomingPlayers = useMemo(() => {
      if (activeOverlayTab !== 'upcoming') return null;
      const groups = {};
      filteredPlayers.forEach(p => {
         const setName = p.set || 'General Pool';
         if (!groups[setName]) groups[setName] = [];
         groups[setName].push(p);
      });
      return groups;
   }, [activeOverlayTab, filteredPlayers]);

   useEffect(() => {
      if (!id || !user?.uid) return;
      const unsub = joinAuction(id, user.uid);

      const autoJoin = async () => {
         try {
            await joinRoomDb(id, user.uid, { name: user.displayName || 'Manager' });
         } catch (e) {
            // Auto-join failed
            if (e.message.includes("kicked")) {
               setBanError(e.message);
            }
         }
      };
      autoJoin();

      return () => unsub();
   }, [id, user?.uid, user?.displayName, joinAuction, joinRoomDb]);

   useEffect(() => {
      if (currentAuction && user) {
         const isUserBanned = currentAuction.bannedPlayers?.includes(user.uid);
         if (isUserBanned) {
            setBanError("You have been kicked from this room and cannot rejoin.");
         }
      }
   }, [currentAuction, user]);

   const audioCtxRef = useRef(null);
   const playBeep = (freq = 440, duration = 0.1) => {
      try {
         if (!audioCtxRef.current) {
            audioCtxRef.current = new (window.AudioContext || window.webkitAudioContext)();
         }
         const audioCtx = audioCtxRef.current;
         if (audioCtx.state === 'suspended') {
            audioCtx.resume();
         }
         const oscillator = audioCtx.createOscillator();
         const gainNode = audioCtx.createGain();

         oscillator.type = 'sine';
         oscillator.frequency.setValueAtTime(freq, audioCtx.currentTime);
         gainNode.gain.setValueAtTime(0.1, audioCtx.currentTime);
         gainNode.gain.exponentialRampToValueAtTime(0.01, audioCtx.currentTime + duration);

         oscillator.connect(gainNode);
         gainNode.connect(audioCtx.destination);

         oscillator.start();
         oscillator.stop(audioCtx.currentTime + duration);
      } catch (e) {
         // Audio context blocked or not supported
      }
   };


   const lastHandledSoundStatusRef = useRef(null);

   useEffect(() => {
      const status = displayAuctionState?.status;
      let rafId;

      if (status === 'sold') {
         const currentKey = `sold_${displayAuctionState?.highBidderTeamId}_${displayAuctionState?.currentBid}`;
         if (lastHandledSoundStatusRef.current !== currentKey) {
            lastHandledSoundStatusRef.current = currentKey;

            const teamId = displayAuctionState?.highBidderTeamId;
            const colorMap = {
               'MI': ['#004BA0', '#FFFFFF', '#0080FF'],
               'CSK': ['#FFFF00', '#0000FF', '#FDB913'],
               'RCB': ['#EC1C24', '#2c30a7ff', '#FFD700'],
               'KKR': ['#3A225D', '#B38B2D', '#D1AB3E'],
               'DC': ['#000080', '#FF0000', '#0000CD'],
               'PBKS': ['#ED1B24', '#FFFFFF', '#D71921'],
               'RR': ['#EA1A85', '#004B8D', '#254AA5'],
               'SRH': ['#FF8228', '#000000', '#F26522'],
               'GT': ['#1B2133', '#C1AA77', '#0B132B'],
               'LSG': ['#0057E7', '#D11D55', '#01153E']
            };
            const colors = teamId && colorMap[teamId] ? colorMap[teamId] : ['#FFD700', '#FFA500', '#FF4500'];

            const end = Date.now() + 3 * 1000;
            const frame = () => {
               confetti({
                  particleCount: 2,
                  angle: 60,
                  spread: 55,
                  origin: { x: 0, y: 0.6 },
                  colors: colors,
                  scalar: 1.2,
                  ticks: 200
               });
               confetti({
                  particleCount: 2,
                  angle: 120,
                  spread: 55,
                  origin: { x: 1, y: 0.6 },
                  colors: colors,
                  scalar: 1.2,
                  ticks: 200
               });

               if (Date.now() < end) {
                  rafId = requestAnimationFrame(frame);
               }
            };
            frame();

            if (teamId && TEAM_SONGS[teamId.toLowerCase()]) {
               const audio = celebrationAudioRef.current || new Audio();
               try {
                  audio.pause();
                  audio.src = TEAM_SONGS[teamId.toLowerCase()];
                  audio.volume = 0.5;
                  audio.play().catch(() => { });
               } catch (e) { }
            }
         }
      } else if (status === 'unsold') {
         const currentKey = `unsold_${displayAuctionState?.playerId}`;
         if (lastHandledSoundStatusRef.current !== currentKey) {
            lastHandledSoundStatusRef.current = currentKey;

            const unsoldAudios = ['/unsold1.mpeg'];
            const randomAudio = unsoldAudios[Math.floor(Math.random() * unsoldAudios.length)];
            const audio = celebrationAudioRef.current;

            if (audio) {
               try {
                  audio.pause();
                  audio.src = randomAudio;
                  audio.volume = 0.7;
                  const playPromise = audio.play();
                  if (playPromise !== undefined) {
                     playPromise.catch(() => {
                        // Mobile fallback Audio object
                        const fallbackAudio = new Audio(randomAudio);
                        fallbackAudio.volume = 0.7;
                        fallbackAudio.play().catch(() => { });
                     });
                  }
               } catch (e) { }
            }
         }
      } else {
         lastHandledSoundStatusRef.current = null;
         const audio = celebrationAudioRef.current;
         if (audio) {
            audio.pause();
            audio.currentTime = 0;
         }
      }

      return () => {
         if (rafId) cancelAnimationFrame(rafId);
      };
   }, [displayAuctionState?.status, displayAuctionState?.highBidderTeamId, displayAuctionState?.playerId, displayAuctionState?.currentBid]);



   const lastBeepedSecRef = useRef(-1);
   const endTriggeredRef = useRef(false);

   // Reset the end-trigger lock ONLY when a genuinely new player comes up for auction.
   // Bug Fix 3: Previously this also reset on timerEndsAt changes, which happens on every bid
   // (including optimistic UI updates). That re-armed the trigger mid-countdown and could cause
   // endPlayerAuction to fire twice in quick succession under aggressive bidding.
   useEffect(() => {
      endTriggeredRef.current = false;
   }, [displayAuctionState?.playerId]);

   useEffect(() => {
      if (currentAuction?.status !== 'active' || !displayAuctionState?.timerEndsAt || displayAuctionState?.status !== 'bidding') {
         return;
      }

      // Reset beep tracking when timer resets (new bid / new player)
      lastBeepedSecRef.current = -1;

      const interval = setInterval(() => {
         const rawTimerEndsAt = displayAuctionState.timerEndsAt;
         const rawMs = rawTimerEndsAt - getSyncedTime();
         const diff = Math.max(0, Math.ceil(rawMs / 1000));

         if (diff <= 5 && diff > 0 && diff !== lastBeepedSecRef.current) {
            lastBeepedSecRef.current = diff;
            playBeep(diff === 1 ? 880 : 440, 0.1);
         }

         setTimeLeft(diff);
         if (diff === 0) {
            // Primary trigger: Admin/Host triggers end immediately when timer expires
            // Fallback trigger: Non-host client triggers end if timer has expired by >1.5s (host tab closed/lagged)
            const shouldTrigger = (isAdmin || rawMs < -1500) && displayAuctionState.status === 'bidding' && !endTriggeredRef.current;
            if (shouldTrigger) {
               endTriggeredRef.current = true;
               // Keep the countdown watchdog alive. If settlement cannot run (for
               // example while RTDB time sync is reconnecting), re-arm it and retry
               // instead of leaving every client stuck at 0 seconds permanently.
               setTimeout(async () => {
                  try {
                     await endPlayerAuction(id);
                  } catch (err) {
                     console.error('[Auction] Failed to end expired player auction:', err);
                  } finally {
                     if (displayAuctionState.status === 'bidding'
                        && displayAuctionState.timerEndsAt === rawTimerEndsAt) {
                        endTriggeredRef.current = false;
                     }
                  }
               }, 300);
            }
         }
      }, 200);

      return () => clearInterval(interval);
   }, [displayAuctionState?.timerEndsAt, displayAuctionState?.status, currentAuction?.status, isAdmin, id, endPlayerAuction, getSyncedTime]);

   const handleBid = async (requestedBidAmount) => {
       if (isBiddingInFlight) return;
       if (displayAuctionState?.highBidderId === user?.uid) return;
       const isQuickBid = requestedBidAmount != null;
       const bidAmount = isQuickBid ? Math.max(nextBidAmount, requestedBidAmount) : nextBidAmount;
       // Budget Guard
      if ((team?.budgetRemaining || 0) < bidAmount) {
         setError('Insufficient Budget');
         playBeep(220, 0.3);
         setTimeout(() => setError(''), 3000);
         return;
      }

      // Squad Size Guard
      const squadLimit = currentAuction?.squadLimit || 25;
      if ((team?.squad?.length || 0) >= squadLimit) {
         setError(`Squad Full (Max ${squadLimit} Players)`);
         playBeep(220, 0.3);
         setTimeout(() => setError(''), 3000);
         return;
      }

      // Overseas Limit Check
      const isOverseas = currentPlayer?.country !== 'IND';
      const overseasLimit = currentAuction?.overseasLimit || MEGA_OVERSEAS_LIMIT;
      if (isOverseas) {
         const overseasCount = team?.squad?.filter(s => {
            const pid = typeof s === 'string' ? s : s.id;
            const p = IPL_PLAYERS.find(pl => pl.id === pid);
            return p?.country !== 'IND';
         }).length || 0;

         if (overseasCount >= overseasLimit) {
            setError(`Overseas squad limit reached (Max ${overseasLimit} players)`);
            playBeep(220, 0.3); // Low error beep
            setTimeout(() => setError(''), 3000);
            return;
         }
      }

      playBeep(660, 0.1);
      setError('');
      setIsBiddingInFlight(true);

      setOptimisticState({
         ...displayAuctionState,
         currentBid: bidAmount,
         highBidderId: user?.uid,
         highBidderName: user?.displayName || 'Manager',
         highBidderTeamId: team?.teamId,
         timerEndsAt: getSyncedTime() + (currentAuction?.settings?.bidTimer || DEFAULT_BID_TIMER_SECONDS) * 1000
      });

      try {
         await placeBid(isQuickBid ? bidAmount : undefined);
      } catch (err) {
         setOptimisticState(null);
         setError(err.message);
         setTimeout(() => setError(''), 3000);
      } finally {
         setIsBiddingInFlight(false);
      }
   };

   const handleRequestResume = async () => {
      if (!id || !user?.uid || isAdmin) return;
      const now = Date.now();
      if (now - lastPauseRequestAt < 5000) return;
      try {
         await set(ref(rtdb, `auctions/${id}/pauseRequests/${user.uid}`), { userId: user.uid, userName: user.displayName || 'A room member', sentAt: serverTimestampRtdb() });
         setLastPauseRequestAt(now);
      } catch (err) {
         setError(err?.message || 'Could not send resume request. Please try again.');
         window.setTimeout(() => setError(''), 3000);
      }
   };

   const copyRoomId = () => {
      navigator.clipboard.writeText(id);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
   };

   if (currentAuction?.status === 'completed') return null;

   if (banError) {
      return (
         <div className="min-h-screen bg-[#050914] flex items-center justify-center p-6 font-primary text-white">
            <motion.div
               initial={{ opacity: 0, scale: 0.9 }}
               animate={{ opacity: 1, scale: 1 }}
               className="max-w-md w-full bg-white/5 border border-white/10 p-12 rounded-[3.5rem] text-center backdrop-blur-3xl relative overflow-hidden"
            >
               <div className="absolute top-0 right-0 p-8 w-32 h-32 bg-red-500/10 rounded-full -mr-16 -mt-16 blur-3xl" />
               <div className="absolute bottom-0 left-0 p-8 w-32 h-32 bg-red-500/10 rounded-full -ml-16 -mb-16 blur-3xl" />

               <div className="w-24 h-24 bg-red-500/10 border border-red-500/20 rounded-[2.5rem] flex items-center justify-center mx-auto mb-10 shadow-2xl shadow-red-500/20 relative group">
                  <ShieldAlert size={48} className="text-red-500 group-hover:scale-110 transition-transform duration-500" />
               </div>

               <h1 className="text-4xl font-black mb-4 uppercase tracking-tighter text-red-500">BANNED FROM ROOM</h1>
               <p className="text-gray-400 font-bold text-sm leading-relaxed uppercase tracking-widest mb-10 opacity-70">
                  {banError}
               </p>

               <button
                  onClick={() => navigate('/')}
                  className="w-full py-6 bg-white text-black font-black uppercase tracking-widest rounded-[2rem] hover:bg-gray-100 transition-all active:scale-95 flex items-center justify-center gap-3"
               >
                  <Home size={20} />
                  BACK TO HOME
               </button>
            </motion.div>
         </div>
      );
   }

   if (!user && !loading) {
      return <PageLoader />;
   }

   if (loading) {
      return (
         <PageLoader />
      );
   }

   // Manual team selection for late joiners

   const handleQuickJoin = async (selectedTeam) => {
      if (joiningTeam) return;
      setJoiningTeam(selectedTeam.id);
      try {
         await joinRoomDb(id, user.uid, {
            name: user.displayName || 'Manager',
            team: selectedTeam.id
         });
      } catch (err) {
         // Join failed
         setJoiningTeam(null);
      }
   };

   // Team Selection Guard — show team picker or "room full" error (unless in Spectate Mode)
   if (!spectateMode && !team && !loading && user) {
      const takenTeamIds = new Set(roomTeams.map(t => t.teamId));
      (currentAuction?.players || []).forEach(p => { if (p.team) takenTeamIds.add(p.team); });
      const availableTeams = TEAMS.filter(t => !takenTeamIds.has(t.id));

      return (
         <div className="h-screen-safe bg-[#050914] text-white flex flex-col items-center justify-center p-8 text-center relative overflow-hidden">
            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[600px] bg-emerald-400/10 blur-[120px] rounded-full" />
            <div className="relative z-10 flex flex-col items-center w-full max-w-2xl">
               {availableTeams.length > 0 ? (
                  <>
                     <div className="w-20 h-20 bg-emerald-500/10 border border-emerald-500/20 rounded-3xl flex items-center justify-center text-emerald-500 mb-6 shadow-2xl">
                        <Gavel size={40} strokeWidth={2.5} />
                     </div>
                     <h2 className="text-3xl md:text-4xl font-black tracking-tighter uppercase mb-2">Claim Your Franchise</h2>
                     <p className="text-gray-400 text-sm font-medium leading-relaxed mb-8">The auction is live! Pick a team to jump straight in.</p>

                     <div className="grid grid-cols-5 gap-3 md:gap-4 w-full max-w-xl">
                        {TEAMS.map((t) => {
                           const isTaken = takenTeamIds.has(t.id);
                           const isJoining = joiningTeam === t.id;

                           return (
                              <button
                                 key={t.id}
                                 onClick={() => !isTaken && handleQuickJoin(t)}
                                 disabled={isTaken || !!joiningTeam}
                                 className={`relative group flex flex-col items-center justify-center p-3 md:p-4 rounded-2xl transition-all duration-300 border cursor-pointer ${isJoining
                                    ? 'border-emerald-400 bg-emerald-400/10 shadow-[0_0_25px_rgba(250,204,21,0.2)] scale-105'
                                    : isTaken
                                       ? 'border-white/5 opacity-25 grayscale cursor-not-allowed'
                                       : 'border-white/10 hover:border-emerald-500/30 hover:bg-white/5 hover:scale-105 active:scale-95'
                                    }`}
                              >
                                 <div className={`w-12 h-12 md:w-14 md:h-14 rounded-2xl bg-white/5 border border-white/10 p-1.5 flex items-center justify-center ${isJoining ? 'animate-pulse' : ''}`}>
                                    <img src={t.logo} alt={`${t.name} Logo`} className="w-full h-full object-contain" />
                                 </div>
                                 <span className={`text-[9px] md:text-[10px] font-black uppercase tracking-tight ${isJoining ? 'text-emerald-400' : isTaken ? 'text-gray-600' : 'text-gray-400 group-hover:text-white'}`}>
                                    {isJoining ? 'Joining...' : isTaken ? 'Taken' : t.id}
                                 </span>
                              </button>
                           );
                        })}
                     </div>

                     <div className="flex flex-col sm:flex-row items-center justify-center gap-3 sm:gap-4 mt-8 w-full">
                        <button
                           onClick={() => setSpectateMode(true)}
                           className="w-full sm:w-auto px-5 py-3 bg-blue-500/10 hover:bg-blue-500/20 border border-blue-500/30 text-blue-400 font-black text-xs uppercase tracking-widest rounded-xl transition-all cursor-pointer flex items-center justify-center gap-2 active:scale-95"
                        >
                           <Eye size={16} /> Spectate Room
                        </button>
                        <button
                           onClick={() => navigate('/')}
                           className="w-full sm:w-auto px-5 py-3 text-[10px] text-gray-500 hover:text-white font-bold uppercase tracking-widest cursor-pointer text-center"
                        >
                           Home
                        </button>
                     </div>
                  </>
               ) : (
                  <>
                     <div className="w-20 h-20 md:w-24 md:h-24 bg-red-500/20 border border-red-500/30 rounded-3xl flex items-center justify-center text-red-500 mb-6 md:mb-8 shadow-2xl">
                        <ShieldAlert size={40} strokeWidth={2.5} className="md:w-12 md:h-12" />
                     </div>
                     <h2 className="text-3xl sm:text-4xl md:text-5xl font-black tracking-tighter uppercase mb-3 md:mb-4">Room Full</h2>
                     <p className="text-gray-400 text-sm sm:text-base md:text-lg font-medium mb-8 md:mb-10 leading-relaxed max-w-md">
                        All 10 IPL franchises have been claimed. You can spectate the live auction stream!
                     </p>
                     <div className="flex flex-col sm:flex-row items-center justify-center gap-3 sm:gap-4 w-full">
                        <button
                           onClick={() => setSpectateMode(true)}
                           className="w-full sm:w-auto px-6 py-3.5 sm:px-8 sm:py-4 bg-gradient-to-r from-blue-600 to-indigo-600 text-white font-black text-xs sm:text-sm rounded-xl sm:rounded-2xl hover:scale-105 transition-all active:scale-95 uppercase tracking-widest cursor-pointer flex items-center justify-center gap-2 shadow-lg shadow-blue-500/20"
                        >
                           <Eye size={18} /> Spectate Live Auction
                        </button>
                        <button
                           onClick={() => navigate('/')}
                           className="w-full sm:w-auto px-6 py-3.5 sm:px-8 sm:py-4 bg-white/5 border border-white/10 text-gray-400 font-black text-xs sm:text-sm rounded-xl sm:rounded-2xl hover:bg-white/10 transition-all active:scale-95 uppercase tracking-widest cursor-pointer text-center"
                        >
                           Home
                        </button>
                     </div>
                  </>
               )}
            </div>
         </div>
      );
   }

   return (
      <div className="h-screen-safe relative bg-[radial-gradient(ellipse_at_top,_rgba(16,185,129,0.12),_transparent_45%),linear-gradient(145deg,#071521_0%,#050914_48%,#02040a_100%)] text-white font-sans flex flex-col items-center overflow-hidden">



      <header className="w-full h-14 bg-[#050914]/85 backdrop-blur-xl border-b border-emerald-300/15 shadow-[0_8px_32px_rgba(0,0,0,0.25)] flex flex-row items-center justify-between px-2.5 sm:px-4 md:px-6 z-50 gap-2 shrink-0">
            <div className="flex items-center gap-1.5 sm:gap-4 shrink-0">
               <div className="flex items-center gap-1">
                  <span className="text-gray-500 text-[8px] sm:text-[10px] font-black uppercase tracking-widest hidden xs:inline">ID:</span>
                  <span className="text-white font-mono font-bold tracking-widest text-[10px] sm:text-sm">{id}</span>
                  {spectateMode && (
                     <div className="flex items-center gap-1 px-2 py-0.5 bg-blue-500/10 border border-blue-500/20 rounded-full text-blue-400 font-black text-[8px] sm:text-[9px] uppercase tracking-widest ml-1 shrink-0">
                        <Eye size={10} />
                        <span>SPECTATING</span>
                     </div>
                  )}
               </div>
               <div className="flex items-center gap-1.5 bg-white/5 border border-white/10 px-1.5 py-0.5 rounded-full" title="Active Team Managers">
                  <div className="w-1.5 h-1.5 bg-green-500 rounded-full animate-pulse shrink-0" />
                  <span className="text-[9px] font-black text-gray-300">
                     {currentAuction?.players?.filter(p => p.team).length || 0}/10
                  </span>
               </div>
               <div className="flex items-center border-l border-white/10 pl-1.5 sm:pl-3">
                  <button onClick={copyRoomId} className="p-1 sm:p-1.5 bg-white/5 text-gray-400 rounded-lg hover:bg-white/10 transition-colors cursor-pointer" title="Copy Room ID">
                     {copied ? <CheckCircle2 size={13} className="text-green-500" /> : <Copy size={13} />}
                  </button>
               </div>
            </div>

            {(currentAuction?.auctionType || 'mega') === 'mega' && (
               <div className="hidden sm:flex flex-1 min-w-0 justify-center px-3 pointer-events-none">
               <div className="flex items-center gap-2 rounded-full border border-amber-400/25 bg-amber-400/[0.07] px-3 py-1 text-center">
                  <AlertCircle size={12} className="text-amber-300 shrink-0" />
                  <span className="text-[9px] md:text-[10px] font-black uppercase tracking-wide text-amber-100 whitespace-nowrap">
                     Every team must buy at least 18 players — fewer than 18 means automatic disqualification.
                  </span>
               </div>
            </div>
            )}

            <div className="flex items-center gap-1 sm:gap-3 shrink-0">
               {isAdmin && (
                  <div className="flex items-center gap-1 sm:gap-2">
                     {(displayAuctionState?.status === 'paused' || displayAuctionState?.isPaused) ? (
                        <button
                           onClick={() => resumeAuction(id)}
                           className="p-1 sm:px-2.5 sm:py-1.5 bg-white/5 border border-white/10 rounded-lg text-gray-300 text-[10px] font-black uppercase tracking-widest hover:bg-white/10 hover:text-white transition-all cursor-pointer flex items-center gap-1"
                           title="Resume Auction"
                        >
                           <PlayCircle size={13} /> <span className="hidden md:inline">Resume</span>
                        </button>
                     ) : (
                        <button
                           onClick={() => pauseAuction(id)}
                           disabled={pauseTemporarilyBlocked}
                           className={`p-1 sm:px-2.5 sm:py-1.5 bg-white/5 border border-white/10 rounded-lg text-[10px] font-black uppercase tracking-widest transition-all flex items-center gap-1 ${pauseTemporarilyBlocked ? 'text-gray-600 opacity-40 cursor-not-allowed' : 'text-gray-300 hover:bg-white/10 hover:text-white cursor-pointer'}`}
                           title={pauseTemporarilyBlocked ? 'Pause unavailable during player announcements and RTM transactions' : 'Pause Auction'}
                        >
                           <Pause size={13} /> <span className="hidden md:inline">Pause</span>
                        </button>
                     )}
                     <button
                        onClick={() => setShowEndConfirm(true)}
                        className="p-1 sm:px-2.5 sm:py-1.5 bg-white/5 border border-white/10 rounded-lg text-gray-300 text-[10px] font-black uppercase tracking-widest hover:bg-red-500/20 hover:text-red-400 hover:border-red-500/20 transition-all cursor-pointer flex items-center gap-1"
                        title="End Auction"
                     >
                        <XCircle size={13} /> <span className="hidden md:inline">End</span>
                     </button>
                     <button
                        onClick={() => setShowParticipantsOverlay(true)}
                        className="p-1 sm:px-2.5 sm:py-1.5 bg-white/5 border border-white/10 rounded-lg text-gray-300 text-[10px] font-black uppercase tracking-widest hover:bg-white/10 hover:text-white transition-all cursor-pointer flex items-center gap-1"
                        title="Active Participants"
                     >
                        <Users size={13} /> <span className="hidden md:inline">Participants</span>
                     </button>
                  </div>
               )}
               <div className="flex items-center gap-1 border-l border-white/10 pl-1.5 sm:pl-3">
                  <button
                     onClick={() => setShowSettings(!showSettings)}
                     className={`p-1 sm:p-1.5 rounded-lg border transition-all cursor-pointer ${showSettings ? 'bg-white/10 border-white/20 text-white shadow-sm' : 'bg-white/5 border-white/10 text-gray-400 hover:bg-white/10'}`}
                     title="Local & Room Settings"
                  >
                     <SettingsIcon size={14} />
                  </button>
                  <button onClick={() => navigate('/')} className="p-1 sm:p-1.5 hover:bg-white/5 rounded-lg text-gray-400 hover:text-white transition-colors cursor-pointer" title="Back to Home"><Home size={14} /></button>
               </div>
            </div>
         </header>

         <div className="w-full flex flex-col md:flex-row flex-1 min-h-0 overflow-hidden relative">
            <aside className={`${mobileTab === 'squad' ? 'flex' : 'hidden'} md:flex w-full md:w-80 bg-[#07111d]/80 backdrop-blur-xl border-r border-emerald-300/10 flex-col h-full max-h-[calc(100dvh-7.5rem)] md:max-h-[calc(100dvh-3.5rem)] overflow-hidden`}>
               <div className="h-14 border-b border-emerald-300/10 bg-white/[0.025] flex items-center px-6 shrink-0">
                  <span className="text-[10px] font-black text-gray-500 uppercase tracking-widest leading-none">Auction Teams</span>
               </div>

               <div className="flex-1 overflow-y-auto p-4 custom-scrollbar touch-pan-y min-h-0">
                  {(liveTeamRatings?.rankedTeams || TEAMS).map((t, idx) => {
                     const teamDoc = roomTeams.find(doc => doc.teamId === t.id);
                     const manager = currentAuction?.players?.find(p => p.id === teamDoc?.userId);
                     const isMyTeam = manager?.id === user?.uid;
                     const isSelected = selectedTeamId === (manager?.id || t.id);
                     const ratingInfo = liveTeamRatings?.ratingMap[t.id];

                     return (
                        <div key={idx} className="border-b border-white/5 last:border-b-0 py-1">
                           <button
                              onClick={() => setSelectedTeamId(isSelected ? null : (manager?.id || t.id))}
                              className={`w-full text-left py-3 px-2 rounded-xl transition-all flex items-center justify-between group cursor-pointer ${isSelected ? 'bg-emerald-300/[0.07] border border-emerald-300/10' : 'hover:bg-white/[0.02]'}`}
                           >
                              <div className="flex items-center gap-2.5">
                                 <span className="w-4 text-[10px] font-black text-gray-500 text-center shrink-0">{idx + 1}</span>
                                 <div className="w-[50px] h-[50px] rounded-lg bg-white/5 p-0.5 flex items-center justify-center shrink-0">
                                    <img src={t.logo} alt={`${t.id} ${t.name} Logo`} className="w-full h-full object-contain" />
                                 </div>
                                 <div className="overflow-hidden min-w-0">
                                    <div className="flex items-center min-w-0">
                                       <h5 className="text-xs font-black text-white leading-tight tracking-wide truncate">{t.id}</h5>
                                    </div>
                                    <div className="flex items-center gap-1.5 mt-0.5">
                                       {manager ? (
                                          <>
                                             <div className={`w-1.5 h-1.5 rounded-full ${manager.isOnline ? 'bg-green-500 shadow-[0_0_6px_rgba(34,197,94,0.4)] animate-pulse' : 'bg-gray-600'}`} />
                                             <span className="text-[9px] font-semibold text-gray-400 truncate max-w-[110px]">
                                                {(() => {
                                                   const botDisplayNames = {
                                                      CSK: 'kaasi ji',
                                                      RCB: 'honesty malya',
                                                      RR: '10th class kids',
                                                      GT: 'Nehra ji',
                                                      PBKS: 'angel queen preety',
                                                      SRH: 'kayva queen',
                                                      MI: 'mbani ji',
                                                      LSG: 'joenka uncle',
                                                      DC: 'panter saab',
                                                      KKR: 'shah rukh ji'
                                                   };
                                                   const isBotManager = Boolean(manager.isBot) || /bot/i.test(String(manager.name || '')) || /^(bot[_-]|auctionbot[_-])/i.test(String(manager.id || ''));
                                                   return isBotManager ? (botDisplayNames[t.id] || manager.name) : manager.name;
                                                })()} {isMyTeam ? '(You)' : ''}
                                             </span>
                                          </>
                                       ) : (
                                          <span className="text-[8px] font-bold text-gray-500 uppercase tracking-wider">
                                             Available
                                          </span>
                                       )}
                                    </div>
                                 </div>
                              </div>
                              <div className="flex items-center gap-4">
                                 <div className="text-right">
                                    <span className="text-[10px] font-bold block leading-none text-gray-200">
                                       ₹{(teamDoc?.budgetRemaining || (currentAuction?.settings?.budget || 120.0)).toFixed(1)} Cr
                                    </span>
                                    <span className="text-[9px] font-bold text-gray-400 uppercase tracking-widest mt-1 block">{teamDoc?.squad?.length || 0}/{currentAuction?.squadLimit || 25} players</span>
                                    {!isMiniAuctionRoom && <span className="text-[9px] font-bold text-amber-300 uppercase tracking-wider mt-1 block">RTM: {teamDoc?.retentionCardsRemaining ?? 2}/2</span>}
                                 </div>
                                 <ChevronDown size={12} className={`text-gray-500 transition-transform duration-300 ${isSelected ? 'rotate-180' : ''}`} />
                              </div>
                           </button>

                           <AnimatePresence>
                              {isSelected && (
                                 <motion.div
                                    initial={{ height: 0, opacity: 0 }}
                                    animate={{ height: 'auto', opacity: 1 }}
                                    exit={{ height: 0, opacity: 0 }}
                                    className="overflow-hidden px-3 pb-3"
                                 >
                                    <div className="space-y-3 pt-2 pl-1">
                                       {/* Header Stats */}
                                       <div className="flex items-center justify-between text-[9px] font-bold text-gray-500 uppercase tracking-wider border-b border-white/5 pb-2">
                                          <span>Spent: <span className="text-emerald-500">₹{((currentAuction?.settings?.budget || 120) - (teamDoc?.budgetRemaining || (currentAuction?.settings?.budget || 120))).toFixed(2)} Cr</span></span>
                                          
                                          <span>Overseas: <span className="text-white">{(teamDoc?.squad?.filter(s => {
                                             const pid = typeof s === 'string' ? s : s.id;
                                             return IPL_PLAYERS.find(pl => pl.id === pid)?.country !== 'IND';
                                          }).length || 0)}/{currentAuction?.overseasLimit || MEGA_OVERSEAS_LIMIT}</span></span>
                                       </div>

                                       {teamDoc?.squad?.length > 0 ? (
                                          <div className="space-y-3">
                                             {['Batsman', 'Wicket-Keeper', 'All-Rounder', 'Bowler'].map(role => {
                                                const squadWithDisplayData = teamDoc.squad.map(s => {
                                                   const pid = typeof s === 'string' ? s : s.id;
                                                   const bidVal = typeof s === 'string' ? null : s.bid;
                                                   const rtmUsed = typeof s === 'object' && Boolean(s.rtmUsed);
                                                   const retained = typeof s === 'object' && Boolean(s.retained);
                                                   const pInfo = IPL_PLAYERS.find(pl => pl.id === pid);
                                                   return { ...pInfo, bidVal, rtmUsed, retained };
                                                });

                                                const playersInRole = squadWithDisplayData.filter(p => p?.role === role);

                                                if (playersInRole.length === 0) return null;

                                                return (
                                                   <div key={role} className="space-y-1.5">
                                                      <div className="flex items-center justify-between border-b border-white/5 pb-1">
                                                         <span className="text-[8px] font-bold text-gray-500 uppercase tracking-widest">{role}</span>
                                                         <span className="text-[9px] font-bold text-gray-400">{playersInRole.length}</span>
                                                      </div>

                                                      <div className="space-y-1">
                                                         {playersInRole.map((p, sidx) => (
                                                            <div key={sidx} className="py-1 flex items-center justify-between group hover:bg-white/[0.01] rounded-lg px-1 transition-all">
                                                               <div className="flex items-center gap-2">
                                                                  <img src={p?.image} alt={p?.name || 'Player'} className="w-5 h-5 object-contain rounded bg-white/5" />
                                                                  <div className="overflow-hidden">
                                                                     <div className="flex items-center gap-1 min-w-0">
                                                                        <h5 className="text-[10px] font-semibold text-gray-200 truncate max-w-[80px]">{p?.name}</h5>
                                                                        {p?.retained && <span className="shrink-0 rounded px-1 py-0.5 text-[7px] font-black uppercase tracking-wide text-emerald-300 bg-emerald-300/10 border border-emerald-300/25">RETAINED</span>}
                                                                        {!isMiniAuctionRoom && p?.rtmUsed && <span className="shrink-0 rounded px-1 py-0.5 text-[7px] font-black uppercase tracking-wide text-amber-300 bg-amber-300/10 border border-amber-300/25">Used RTM</span>}
                                                                     </div>
                                                                  </div>
                                                               </div>
                                                               {p?.retained ? <span className="text-[8px] font-black uppercase tracking-wide text-emerald-300">Retained</span> : <span className="text-[9px] font-bold text-emerald-500">₹{p?.bidVal ? p.bidVal.toFixed(2) : (p?.basePrice || 0).toFixed(2)} Cr</span>}
                                                            </div>
                                                         ))}
                                                      </div>
                                                   </div>
                                                );
                                             })}
                                          </div>
                                       ) : (
                                          <div className="py-3 text-center opacity-30">
                                             <p className="text-[9px] font-medium text-gray-500 uppercase tracking-wider">No players joined yet</p>
                                          </div>
                                       )}
                                    </div>
                                 </motion.div>
                              )}
                           </AnimatePresence>
                        </div>
                     );
                  })}
               </div>
            </aside>

            <div className={`${mobileTab === 'arena' ? 'flex' : 'hidden'} md:flex flex-col flex-1 h-full overflow-hidden`}>
               {/* Center Fixed Header */}
               <div className="min-h-12 border-b border-white/5 bg-white/[0.01] flex items-center px-2.5 sm:px-6 md:px-8 w-full shrink-0 py-2 md:py-0 overflow-x-auto no-scrollbar">
                  <div className="w-full max-w-4xl mx-auto flex items-center justify-between gap-1.5 sm:gap-3 md:gap-4 min-w-0">
                     <div className="flex items-center gap-1.5 sm:gap-3 md:gap-4 min-w-0 flex-1">
                        <div className="px-2 sm:px-2.5 py-0.5 bg-emerald-500/10 border border-emerald-500/20 rounded-full shrink-0 flex items-center">
                           <span className="text-[7.5px] sm:text-[9px] font-extrabold text-emerald-400/90 uppercase tracking-widest whitespace-nowrap">{currentPlayer?.set}</span>
                        </div>
                        <div className="w-px h-3.5 sm:h-4 bg-white/10 shrink-0" />
                        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
                           <span className="text-[7.5px] sm:text-[9px] font-bold text-gray-400 uppercase tracking-wider whitespace-nowrap">Base:</span>
                           <span className="text-[11px] sm:text-sm md:text-base font-black text-white whitespace-nowrap">₹{currentPlayer?.basePrice?.toFixed(2)} Cr</span>
                        </div>
                     </div>

                  </div>
               </div>

               {/* Center Scrollable Main Body */}
               <main className="relative flex-1 overflow-y-auto p-4 md:p-8 flex flex-col items-center custom-scrollbar">
                  {(displayAuctionState?.isPaused || displayAuctionState?.status === 'paused') && (
                     <div className="absolute inset-0 z-[40] bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
                        <div className="w-full max-w-md rounded-3xl border border-amber-400/30 bg-[#0b1420] shadow-2xl p-6 sm:p-8 text-center">
                           <div className="mx-auto mb-4 h-16 w-16 rounded-2xl bg-amber-400/10 border border-amber-400/20 flex items-center justify-center text-amber-300"><Pause size={30} /></div>
                           <h2 className="text-2xl sm:text-3xl font-black uppercase tracking-wider text-amber-300">Auction Paused</h2>
                           <p className="mt-3 text-sm text-gray-300">The room creator has paused the auction. Please wait until the auction resumes.</p>
                           <button onClick={() => { setActiveOverlayTab('upcoming'); setShowPlayersOverlay(true); }} className="mt-5 w-full rounded-xl border border-emerald-400/30 bg-emerald-400/10 hover:bg-emerald-400/20 text-emerald-300 font-black uppercase tracking-widest py-3 transition-colors"><List size={16} className="inline mr-2" /> Browse Upcoming Players</button>
                           {isAdmin ? (
                              <div className="mt-6 space-y-3">
                                 <p className="text-xs font-bold uppercase tracking-widest text-gray-400">Resume requests from members</p>
                                 {Object.entries(pauseRequests).filter(([uid, request]) => dismissedPauseRequests[uid] !== (request?.sentAt || true)).length ? (
                                    <div className="max-h-48 overflow-y-auto space-y-2">
                                       {Object.entries(pauseRequests).filter(([uid, request]) => dismissedPauseRequests[uid] !== (request?.sentAt || true)).map(([uid, request]) => (
                                          <div key={uid} className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-left flex items-center justify-between gap-3">
                                             <span className="text-sm font-semibold text-white">{request?.userName || 'A room member'} is asking to resume</span>
                                             <button onClick={() => setDismissedPauseRequests((prev) => ({ ...prev, [uid]: request?.sentAt || true }))} className="text-xs font-black uppercase tracking-wider text-amber-300 hover:text-white">Got it</button>
                                          </div>
                                       ))}
                                    </div>
                                 ) : <p className="text-xs text-gray-500">No new requests yet.</p>}
                                 <button onClick={() => resumeAuction(id)} className="w-full mt-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-black uppercase tracking-widest py-3 flex items-center justify-center gap-2"><PlayCircle size={17} /> Resume Auction</button>
                              </div>
                           ) : (
                              <div className="mt-6">
                                 <button onClick={handleRequestResume} disabled={pauseRequestClock - lastPauseRequestAt < 5000} className="w-full rounded-xl bg-amber-400 hover:bg-amber-300 disabled:bg-white/10 disabled:text-gray-500 text-black font-black uppercase tracking-widest py-3 transition-colors">
                                    {pauseRequestClock - lastPauseRequestAt < 5000 ? `Request sent • ${Math.ceil((5000 - (pauseRequestClock - lastPauseRequestAt)) / 1000)}s` : 'Ask creator to resume'}
                                 </button>
                                 <p className="mt-3 text-[11px] text-gray-500">You can send another request once every 5 seconds.</p>
                              </div>
                           )}
                        </div>
                     </div>
                  )}
                  <div className="w-full max-w-4xl flex flex-col gap-4 md:gap-6">
                     <AnimatePresence mode="wait">
                        {(displayAuctionState?.status === 'sold' || displayAuctionState?.status === 'unsold') && settlementCardVisible ? (() => {
                            const isSold = displayAuctionState.status === 'sold';
                            const buyerTeam = isSold ? TEAMS.find(t => t.id === displayAuctionState.highBidderTeamId) : null;
                            const slogan = isSold ? (TEAM_SLOGANS[buyerTeam?.id] || { slogan: 'IPL 2026!', hashtag: '#IPL' }) : null;

                            return (
                               <motion.div
                                  key="celebration"
                                  initial={{ opacity: 0, scale: 0.95, y: 15 }}
                                  animate={{ opacity: 1, scale: 1, y: 0 }}
                                  exit={{ opacity: 0, scale: 1.05 }}
                                  className="w-full max-w-sm sm:max-w-md mx-auto"
                               >
                                  <div className="relative w-full rounded-[2rem] overflow-hidden bg-[#0A0A0B] border border-white/15 shadow-[0_24px_70px_rgba(0,0,0,0.8)]">
                                     {/* Franchise Ambient Glow Background */}
                                     <div className={`absolute inset-0 opacity-25 bg-gradient-to-br ${isSold && buyerTeam ? buyerTeam.color.replace('bg-', 'from-') : 'from-red-600'} to-black`} />
                                     <div className="absolute inset-0 bg-[radial-gradient(rgba(255,255,255,0.15)_1px,transparent_1px)] [background-size:12px_12px] opacity-20 pointer-events-none" />

                                     <div className="relative p-5 sm:p-6 flex flex-col justify-between gap-4 z-10">
                                        {/* Top Bar: Team Logo & Status info */}
                                        <div className="flex justify-between items-start">
                                           {isSold && buyerTeam ? (
                                              <div className="w-12 h-12 sm:w-14 sm:h-14 bg-white/10 backdrop-blur-md rounded-2xl p-2 border border-white/15 shadow-lg">
                                                 <img src={buyerTeam.logo} alt={`${buyerTeam.name} Logo`} className="w-full h-full object-contain" />
                                              </div>
                                           ) : (
                                              <div className="w-12 h-12 sm:w-14 sm:h-14 bg-red-500/10 backdrop-blur-md rounded-2xl p-2 border border-red-500/20 flex items-center justify-center">
                                                 <span className="text-xl">🏏</span>
                                              </div>
                                           )}

                                           <div className="text-right uppercase tracking-[0.15em] sm:tracking-[0.2em]">
                                              <span className="text-[7.5px] sm:text-[8.5px] font-black text-emerald-500 block">IPL Auction 2026</span>
                                              {isSold ? (
                                                 <>
                                                    <span className="text-[9px] sm:text-[10px] font-bold text-white/50 leading-none block">Sold to</span>
                                                    <span className="text-xs sm:text-sm font-black text-white block mt-0.5">{buyerTeam?.id || displayAuctionState.highBidderName}</span>
                                                 </>
                                              ) : (
                                                 <span className="text-xs sm:text-sm font-black text-red-400 block mt-0.5">Unsold</span>
                                              )}
                                           </div>
                                        </div>

                                        {/* Center: Player Portrait with Team Glow */}
                                        <div className="flex flex-col justify-center items-center py-1 sm:py-2">
                                           <div className="relative w-32 h-32 sm:w-40 sm:h-40 group">
                                              <div className={`absolute inset-0 rounded-full blur-3xl opacity-40 ${isSold && buyerTeam ? buyerTeam.color : 'bg-red-500'}`} />
                                              <img
                                                 src={currentPlayer?.image}
                                                 className="relative w-full h-full object-contain z-10 drop-shadow-[0_10px_30px_rgba(0,0,0,0.7)]"
                                                 alt={currentPlayer?.name || 'Player'}
                                                 onError={(e) => {
                                                    e.target.onerror = null;
                                                    e.target.src = 'https://api.dicebear.com/7.x/initials/svg?seed=' + encodeURIComponent(currentPlayer?.name || 'Player');
                                                 }}
                                              />
                                           </div>
                                           <div className="text-center mt-3">
                                              <h2 className="text-xl sm:text-2xl font-black uppercase tracking-tight text-white leading-tight">
                                                 {currentPlayer?.name}
                                              </h2>
                                              <p className="text-[9.5px] sm:text-[10.5px] font-bold text-gray-400 uppercase tracking-[0.2em] sm:tracking-[0.25em] mt-0.5">
                                                 {currentPlayer?.role} • {currentPlayer?.country}
                                              </p>
                                           </div>
                                        </div>

                                        {/* Bottom Bar: Slogan & Price Badge */}
                                        <div className="space-y-2.5">
                                           {isSold && slogan && (
                                              <div className="text-center">
                                                 <p className="text-xs sm:text-sm font-black italic uppercase tracking-wider text-emerald-400 drop-shadow-md">
                                                    #{slogan.slogan}
                                                 </p>
                                              </div>
                                           )}

                                           <div className={`backdrop-blur-md border p-3 rounded-2xl text-center ${isSold ? 'bg-white/5 border-white/10' : 'bg-red-500/10 border-red-500/20'}`}>
                                              {isSold ? (
                                                 <p className="text-xl sm:text-2xl font-black text-white">
                                                    ₹{(displayAuctionState.currentBid || 0).toFixed(2)} Cr
                                                 </p>
                                              ) : (
                                                 <p className="text-base sm:text-lg font-black text-red-400 uppercase tracking-widest">
                                                    UNSOLD
                                                 </p>
                                              )}
                                           </div>
                                        </div>
                                     </div>
                                  </div>
                               </motion.div>
                            );
                         })() : (['sold', 'unsold'].includes(displayAuctionState?.status) ? (
                           <motion.div
                              key="settlement-pending"
                              initial={{ opacity: 0 }}
                              animate={{ opacity: 1 }}
                              className="w-full max-w-md mx-auto rounded-2xl border border-white/10 bg-white/5 p-8 text-center"
                           >
                              <div className="mx-auto mb-3 h-8 w-8 animate-spin rounded-full border-2 border-white/20 border-t-emerald-400" />
                              <p className="text-sm font-black uppercase tracking-widest text-white">Moving to next player…</p>
                              <p className="mt-2 text-xs text-gray-400">The announcement has closed. The auction is syncing the next lot.</p>
                           </motion.div>
                        ) : !currentPlayer ? (
                           <motion.div
                              key="player-sync"
                              initial={{ opacity: 0 }}
                              animate={{ opacity: 1 }}
                              className="w-full max-w-md mx-auto rounded-2xl border border-amber-400/20 bg-amber-400/[0.04] p-8 text-center"
                           >
                              <div className="mx-auto mb-3 h-8 w-8 animate-spin rounded-full border-2 border-white/20 border-t-amber-300" />
                              <p className="text-sm font-black uppercase tracking-widest text-amber-200">Syncing player details…</p>
                              <p className="mt-2 text-xs text-gray-400">The auction is still running. Waiting for the current player record to arrive.</p>
                           </motion.div>
                        ) : (
                           <motion.div key="player-card" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="w-full flex-col gap-4 md:gap-6 flex">
                              <div className="bg-[radial-gradient(ellipse_at_top_right,_rgba(16,185,129,0.12),_transparent_42%),linear-gradient(155deg,#101f2b_0%,#09111d_55%,#060a12_100%)] border border-emerald-300/15 rounded-[2rem] overflow-hidden shadow-[0_24px_80px_rgba(0,0,0,0.55)] relative min-h-[400px] ring-1 ring-white/[0.03]">
                                 <div className="absolute top-0 inset-x-0 h-1 bg-white/5">
                                    <motion.div initial={{ width: "100%" }} animate={{ width: `${(timeLeft / (currentAuction?.settings?.bidTimer || DEFAULT_BID_TIMER_SECONDS)) * 100}%` }} className={`h-full transition-colors duration-1000 ${timeLeft < 5 ? 'bg-red-500 shadow-[0_0_15px_rgba(239,68,68,0.5)]' : 'bg-green-500 shadow-[0_0_15px_rgba(34,197,94,0.5)]'}`} />
                                 </div>
                                 <div className="p-4 sm:p-6 md:p-10 flex flex-col md:flex-row items-center gap-4 sm:gap-6 md:gap-10">
                                    <div className="w-32 h-32 sm:w-40 sm:h-40 md:w-60 md:h-80 bg-[radial-gradient(ellipse_at_top,_rgba(52,211,153,0.22),_transparent_70%),linear-gradient(180deg,rgba(255,255,255,0.08),rgba(255,255,255,0.015))] rounded-2xl md:rounded-[2rem] overflow-hidden border border-emerald-200/25 relative z-10 shadow-[0_16px_48px_rgba(16,185,129,0.10)] group hover:scale-[1.02] transition-transform duration-500 shrink-0">
                                       <img src={currentPlayer?.image || '/images/player-placeholder.svg'} alt={currentPlayer?.name || 'Player'} decoding="async" className="w-full h-full object-cover" />
                                    </div>
                                    <div className="flex-1 flex flex-col gap-4 md:gap-6 w-full text-center md:text-left">
                                       <div>
                                          <div className="flex flex-wrap items-center justify-center md:justify-start gap-2 mb-2 md:mb-4">
                                             <span className="bg-blue-500/10 border border-blue-500/20 text-blue-400 text-[8px] md:text-[9px] font-black px-2.5 py-1 rounded-full uppercase tracking-widest">{currentPlayer?.role || 'Player'}</span>
                                             <span className="bg-purple-500/10 border border-purple-500/20 text-purple-400 text-[8px] md:text-[9px] font-black px-2.5 py-1 rounded-full uppercase tracking-widest">{currentPlayer?.type || 'Unknown'}</span>
                                          </div>
                                          <h2 className="text-2xl sm:text-3xl md:text-4xl lg:text-5xl font-black tracking-tight text-white leading-none">{currentPlayer?.name || 'Player'}</h2>
                                       </div>
                                       {/* Dynamic Role-aware stats grid */}
                                        {(() => {
                                           const s = currentPlayer?.stats || {};
                                           const entries = Object.entries(s).slice(0, 4); // display up to 4 stats
                                           const colsCount = Math.max(2, Math.min(entries.length, 4));
                                           const colClass = {
                                              2: 'lg:grid-cols-2',
                                              3: 'lg:grid-cols-3',
                                              4: 'lg:grid-cols-4',
                                              5: 'lg:grid-cols-5'
                                           }[colsCount] || 'lg:grid-cols-4';
                                           
                                           return (
                                              <div className={`grid grid-cols-2 ${colClass} gap-2 sm:gap-3 bg-white/[0.02] p-2.5 sm:p-3 md:p-4 rounded-2xl border border-white/[0.04] backdrop-blur-md`}>
                                                 {entries.map(([key, value], index) => {
                                                    const labelMap = {
                                                       matches: 'Matches', runs: 'Runs', wickets: 'Wickets',
                                                       econ: 'Economy', sr: 'Strike Rate', avg: 'Average',
                                                       hs: 'Highest Score', bb: 'Best Bowling'
                                                    };
                                                    const colorMap = {
                                                       wickets: 'text-green-400', runs: 'text-emerald-500', 
                                                       econ: 'text-cyan-400', avg: 'text-emerald-300',
                                                       sr: 'text-purple-400', matches: 'text-gray-100',
                                                       hs: 'text-pink-400', bb: 'text-emerald-400'
                                                    };
                                                    const label = labelMap[key] || key;
                                                    const colorClass = colorMap[key] || 'text-gray-100';
                                                    
                                                    return (
                                                       <div key={key} className={`text-center ${index > 0 ? 'border-white/5' : ''} ${index % 2 !== 0 ? 'border-l' : ''} ${index > 0 ? 'lg:border-l' : ''}`}>
                                                          <span className="block text-[8px] font-black text-gray-500 uppercase tracking-widest mb-1">{label}</span>
                                                          <span className={`text-lg sm:text-xl font-bold ${colorClass}`}>{value}</span>
                                                       </div>
                                                    );
                                                 })}
                                              </div>
                                           );
                                        })()}
                                       <div className="flex items-center justify-between gap-3 mt-2 md:mt-4">
                                          <div className="text-left">
                                             <span className="text-[9px] md:text-[10px] font-black text-emerald-200/70 uppercase tracking-[0.18em] block mb-1.5">Current Bid</span>
                                             <div className="flex items-center gap-2 sm:gap-3">
                                                <span className="text-2xl sm:text-3xl md:text-4xl font-extrabold text-white leading-none tracking-tight">₹{(displayAuctionState?.currentBid || 0).toFixed(2)} Cr</span>
                                                {displayAuctionState?.highBidderTeamId && (
                                                   <div className="flex flex-col items-center gap-0.5 bg-white/5 border border-white/10 px-2 py-1 rounded-xl">
                                                      <div className="flex items-center gap-1.5">
                                                         <div className="w-5 h-5 sm:w-6 sm:h-6 rounded-lg bg-white/5 border border-white/10 p-0.5 flex items-center justify-center">
                                                            <img src={TEAMS.find(t => t.id === displayAuctionState.highBidderTeamId)?.logo} alt="High Bidder Team Logo" className="w-full h-full object-contain" />
                                                         </div>
                                                         <span className="text-[8px] sm:text-[9px] md:text-[10px] font-bold text-gray-300 uppercase tracking-widest">{displayAuctionState.highBidderTeamId}</span>
                                                      </div>
                                                      <span className="max-w-[130px] truncate text-[10px] sm:text-[11px] font-bold normal-case text-gray-200">
                                                         {(() => {
                                                            const bidderId = displayAuctionState?.highBidderId;
                                                            const players = Array.isArray(currentAuction?.players) ? currentAuction.players : Object.values(currentAuction?.players || {});
                                                            const bidder = players.find(p => p?.id === bidderId);
                                                            const botNames = { CSK: 'kaasi ji', RCB: 'honesty malya', RR: '10th class kids', GT: 'Nehra ji', PBKS: 'angel queen preety', SRH: 'kayva queen', MI: 'mbani ji', LSG: 'joenka uncle', DC: 'panter saab', KKR: 'shah rukh ji' };
                                                            const isBot = Boolean(bidder?.isBot) || /bot/i.test(String(bidder?.name || '')) || /^(bot[_-]|auctionbot[_-])/i.test(String(bidderId || ''));
                                                            return isBot ? botNames[displayAuctionState.highBidderTeamId] : (displayAuctionState?.highBidderName || bidder?.name || '');
                                                         })()}
                                                      </span>
                                                   </div>
                                                )}
                                             </div>
                                          </div>
                                          <div className={`w-12 h-12 sm:w-14 sm:h-14 md:w-16 md:h-16 rounded-full flex flex-col items-center justify-center transition-all duration-300 border-2 ${timeLeft < 5
                                             ? 'border-red-500 bg-red-500/10 text-red-500 shadow-[0_0_15px_rgba(239,68,68,0.2)]'
                                             : 'border-green-500/30 bg-green-500/5 text-emerald-300 shadow-[0_0_15px_rgba(16,185,129,0.15)]'
                                             }`}>
                                             <span className="text-base sm:text-lg md:text-xl font-black leading-none">{timeLeft}</span>
                                             <span className="text-[6px] md:text-[7px] font-bold tracking-widest uppercase mt-0.5">Sec</span>
                                          </div>
                                       </div>
                                    </div>
                                 </div>
                                 <div className="bg-[#040a12]/75 backdrop-blur-xl border-t border-emerald-300/10 p-3 sm:p-4 md:p-6 flex flex-col gap-3">
                                    {/* Franchise Quick Stats Bar right above Bid button (Mobile view only) */}
                                    {team && (() => {
                                       const osCount = (team.squad || []).filter(s => {
                                          const pid = typeof s === 'string' ? s : s.id;
                                          return IPL_PLAYERS.find(pl => pl.id === pid)?.country !== 'IND';
                                       }).length;
                                       const totalBudget = currentAuction?.settings?.budget || 120;

                                       return (
                                          <div className="flex md:hidden flex-wrap items-center justify-between gap-x-3 gap-y-2 bg-[#07111d]/90 border border-emerald-300/15 px-3 sm:px-4 py-2.5 rounded-xl text-[10px] sm:text-xs font-bold text-gray-300 shadow-inner shadow-emerald-300/[0.03]">
                                             <div className="flex items-center gap-1" title="Squad Count">
                                                <span className="text-gray-500 uppercase font-black text-[8px] sm:text-[10px]">Squad:</span>
                                                <span className="text-emerald-300 font-extrabold">{team.squad?.length || 0}/{currentAuction?.squadLimit || 25}</span>
                                             </div>
                                             <div className="w-px h-3 bg-white/10" />
                                             <div className="flex items-center gap-1" title="Overseas Players">
                                                <span className="text-gray-500 uppercase font-black text-[8px] sm:text-[10px]">OS:</span>
                                                <span className="text-sky-300 font-extrabold">{osCount}/{currentAuction?.overseasLimit || MEGA_OVERSEAS_LIMIT}</span>
                                             </div>
                                             <div className="w-px h-3 bg-white/10" />
                                             <div className="flex items-center gap-1" title="Purse Left out of Total Budget">
                                                <span className="text-gray-500 uppercase font-black text-[8px] sm:text-[10px]">Purse:</span>
                                                <span className="text-emerald-300 font-extrabold">₹{(team.budgetRemaining || 0).toFixed(1)}/{totalBudget}Cr</span>
                                             </div>
                                             <div className="w-px h-3 bg-white/10 hidden xs:block" />
                                             <div className="items-center gap-1 hidden xs:flex" title="Total Spent">
                                                <span className="text-gray-500 uppercase font-black text-[8px] sm:text-[10px]">Spent:</span>
                                                <span className="text-emerald-400 font-extrabold">₹{(team.spent || 0).toFixed(1)}Cr</span>
                                             </div>
                                          </div>
                                       );
                                    })()}

                                    <div className="flex flex-wrap justify-end gap-1.5 sm:gap-2 mb-2">
                                       {[1, 1.5, 2].map((increment) => {
                                          const bidBaseline = (displayAuctionState?.currentBid || 0) > 0 ? displayAuctionState.currentBid : nextBidAmount;
                                           const quickBidAmount = Math.round((bidBaseline + increment) * 100) / 100;
                                          const quickBidDisabled = spectateMode || !team || timeLeft === 0 || displayAuctionState?.status !== 'bidding' || displayAuctionState?.highBidderId === user?.uid || isBiddingInFlight || (team?.budgetRemaining || 0) < quickBidAmount;
                                          return (
                                             <button
                                                key={increment}
                                                onClick={() => handleBid(quickBidAmount)}
                                                disabled={quickBidDisabled}
                                                title={`Increase by ₹${increment} Cr — bid ₹${quickBidAmount.toFixed(2)} Cr`}
                                                className="px-3 py-1.5 rounded-full border border-emerald-400/25 bg-emerald-400/[0.06] text-emerald-300 hover:bg-emerald-400/15 hover:border-emerald-300/50 disabled:opacity-40 disabled:cursor-not-allowed transition-all text-[10px] sm:text-xs font-black whitespace-nowrap"
                                             >
                                                +{increment} Cr <span className="text-emerald-100/60 ml-1">({quickBidAmount.toFixed(2)})</span>
                                             </button>
                                          );
                                       })}
                                    </div>
                                    <div className="flex gap-3 md:gap-4">
                                       <button
                                          onClick={() => handleBid()}
                                          disabled={spectateMode || !team || timeLeft === 0 || displayAuctionState?.status !== 'bidding' || displayAuctionState?.highBidderId === user?.uid}
                                          className={`flex-1 min-h-14 sm:min-h-16 md:min-h-[4.5rem] px-3 font-black text-sm sm:text-base md:text-xl rounded-2xl border border-white/10 flex items-center justify-center gap-3 transition-all active:scale-[0.98] disabled:opacity-50 disabled:grayscale cursor-pointer ${spectateMode
                                             ? 'bg-blue-500/10 text-blue-400 border border-blue-500/20'
                                             : displayAuctionState?.highBidderId === user?.uid
                                                ? 'bg-white/5 text-green-500 border border-green-500/20 shadow-inner'
                                                : 'bg-gradient-to-r from-green-500 to-emerald-600 hover:from-green-400 hover:to-emerald-500 text-[#050914] shadow-[0_4px_20px_rgba(34,197,94,0.2)] hover:shadow-[0_8px_30px_rgba(34,197,94,0.3)]'
                                             }`}
                                       >
                                          {spectateMode ? (
                                             <span className="flex items-center gap-2 text-xs md:text-sm font-black uppercase tracking-widest text-blue-400">
                                                <Eye size={18} /> Spectator View (Read Only)
                                             </span>
                                          ) : (displayAuctionState?.status === 'paused' || displayAuctionState?.isPaused) ? 'PAUSED' : displayAuctionState?.highBidderId === user?.uid ? "LEADING BIDDER" : `PLACE BID: ₹${nextBidAmount.toFixed(2)} Cr`}
                                       </button>
                                       <button onClick={() => setShowPlayersOverlay(true)} className="w-12 h-12 sm:w-14 sm:h-14 md:w-18 md:h-18 bg-slate-900/65 border border-white/10 rounded-2xl flex items-center justify-center text-gray-400 hover:bg-white/10 hover:text-white transition-all"><List size={20} /></button>
                                    </div>
                                 </div>
                              </div>
                           </motion.div>
                        ))}
                     </AnimatePresence>
                  </div>
               </main>
            </div>

            <aside className={`${mobileTab === 'activity' ? 'flex' : 'hidden'} md:flex w-full md:w-96 bg-[#07111d]/80 backdrop-blur-xl border-l border-emerald-300/10 flex-col h-full md:max-h-[calc(100dvh-3.5rem)]`}>
               {/* Premium Tabs Header */}
               <div className="h-14 bg-white/[0.025] border-b border-emerald-300/10 flex items-center shrink-0 w-full">
                  <button
                     onClick={() => setSidebarTab('activity')}
                     className={`h-full flex-1 flex items-center justify-center gap-2 transition-all cursor-pointer ${sidebarTab === 'activity'
                        ? 'bg-emerald-300/[0.08] text-emerald-100 border-b-2 border-emerald-300 font-black'
                        : 'text-gray-500 hover:text-gray-400 hover:bg-white/[0.01] border-b-2 border-transparent font-bold'
                        }`}
                  >
                     <History size={14} />
                     <span className="text-[10px] uppercase tracking-widest">Live Activity</span>
                  </button>
                  <button
                     onClick={() => setSidebarTab('chat')}
                     className={`h-full flex-1 flex items-center justify-center gap-2 transition-all cursor-pointer ${unreadChatCount > 0
                        ? 'bg-red-500/[0.12] text-red-200 border-b-2 border-red-400 font-black shadow-[inset_0_-1px_18px_rgba(239,68,68,0.08)]'
                        : sidebarTab === 'chat'
                           ? 'bg-emerald-300/[0.08] text-emerald-100 border-b-2 border-emerald-300 font-black'
                           : 'text-gray-500 hover:text-gray-400 hover:bg-white/[0.01] border-b-2 border-transparent font-bold'
                        }`}
                  >
                     <MessageSquare size={14} />
                     <span className="text-[10px] uppercase tracking-widest">Voice Chat</span>
                     {unreadChatCount > 0 && (
                        <span className="ml-1 inline-flex min-w-[17px] h-[17px] items-center justify-center rounded-full border border-red-300/30 bg-red-500/20 px-1 text-[9px] font-black tabular-nums text-red-200 shadow-[0_0_12px_rgba(239,68,68,0.12)]">
                           {unreadChatCount > 99 ? '99+' : unreadChatCount}
                        </span>
                     )}
                  </button>
               </div>

               {/* Tab Panels */}
               <div className="flex-1 min-h-0 flex flex-col relative">
                  <AnimatePresence mode="wait">
                     {sidebarTab === 'activity' ? (
                        <motion.div
                           key="activity"
                           initial={{ opacity: 0, y: 10 }}
                           animate={{ opacity: 1, y: 0 }}
                           exit={{ opacity: 0, y: -10 }}
                           className="flex-1 flex flex-col min-h-0 h-full"
                        >
                           <div className="flex-1 overflow-y-auto p-3 sm:p-4 custom-scrollbar h-full relative">
                              {/* Timeline line */}
                              <div className="absolute left-6 sm:left-10 top-6 bottom-6 w-[1px] bg-white/5 pointer-events-none" />

                              <div className="space-y-3 sm:space-y-4 relative">
                                 {[...messages.filter(m => m.type === 'log' || m.type === 'sold_card').filter(m => !m.text.includes('New bid:'))].reverse().map((msg, index) => {
                                    const isSold = msg.type === 'sold_card';

                                    // Relative timestamp
                                    let timeAgo = '';
                                    if (msg.timestamp) {
                                       const tsValue = typeof msg.timestamp === 'number' ? msg.timestamp : (msg.timestamp?.toDate ? msg.timestamp.toDate().getTime() : Date.now());

                                       // Prevent negative time due to clock drift
                                       let diffMs = Date.now() - tsValue;
                                       if (diffMs < 0) diffMs = 0;

                                       const diffSec = Math.floor(diffMs / 1000);
                                       if (diffSec < 60) timeAgo = `${diffSec}s ago`;
                                       else if (diffSec < 3600) timeAgo = `${Math.floor(diffSec / 60)}m ago`;
                                       else timeAgo = `${Math.floor(diffSec / 3600)}h ago`;
                                    }

                                    if (isSold) {
                                       return (
                                          <motion.div
                                             key={`log-${msg.id || index}`}
                                             initial={index === 0 ? { opacity: 0, y: -10 } : false}
                                             animate={{ opacity: 1, y: 0 }}
                                             className="py-1 sm:py-2"
                                          >
                                             <SoldCard msg={msg} players={auctionPlayers} />
                                          </motion.div>
                                       );
                                    }

                                    const text = msg.text || '';
                                    let displayText = text;
                                    if (text.includes('PAUSED')) {
                                       displayText = 'Auction paused by Admin';
                                    } else if (text.includes('RESUMED')) {
                                       displayText = 'Auction resumed by Admin';
                                    } else if (text.endsWith('UNSOLD')) {
                                       const pName = text.replace('UNSOLD', '').trim();
                                       displayText = `${pName} went unsold`;
                                    } else if (text.includes('started')) {
                                       displayText = 'Auction started';
                                    }

                                    return (
                                       <motion.div
                                          key={`log-${msg.id || index}`}
                                          initial={index === 0 ? { opacity: 0, y: -10 } : false}
                                          animate={{ opacity: 1, y: 0 }}
                                          className="flex gap-2.5 sm:gap-4 items-start py-1 px-2 sm:px-3 hover:bg-white/[0.01] rounded-xl transition-all relative group"
                                       >
                                          {/* Timeline tiny dot node */}
                                          <div className="relative z-10 flex items-center justify-center w-5 h-5 sm:w-6 sm:h-6 shrink-0">
                                             <div className="w-1.5 h-1.5 rounded-full bg-white/20 group-hover:bg-white/40 transition-colors" />
                                          </div>

                                          {/* Minimal Text content */}
                                          <div className="flex-1 min-w-0">
                                             <p className="text-[10px] sm:text-[11px] md:text-[12px] font-medium leading-relaxed text-gray-300">
                                                {displayText}
                                             </p>
                                             {timeAgo && <span className="text-[8px] font-bold text-gray-600 uppercase tracking-widest mt-0.5 block">{timeAgo}</span>}
                                          </div>
                                       </motion.div>
                                    );
                                 })}
                              </div>

                              {messages.filter(m => m.type === 'log' || m.type === 'sold_card').filter(m => !m.text.includes('New bid:')).length === 0 && (
                                 <div className="h-full flex flex-col items-center justify-center py-10 opacity-30">
                                    <History size={24} className="text-gray-700 mb-2" />
                                    <p className="text-[10px] font-black text-gray-600 uppercase tracking-widest">No activity yet</p>
                                 </div>
                              )}
                           </div>
                        </motion.div>
                     ) : (
                        <motion.div
                           key="chat"
                           initial={{ opacity: 0, y: 10 }}
                           animate={{ opacity: 1, y: 0 }}
                           exit={{ opacity: 0, y: -10 }}
                           className="flex-1 flex flex-col min-h-0 h-full p-2"
                        >
                           <div className="shrink-0">
                              <VoiceChat roomId={id} />
                           </div>
                           <TextChat roomId={id} />
                        </motion.div>
                     )}
                  </AnimatePresence>
               </div>
            </aside>
         </div>

         <div className="w-full shrink-0 bg-black/95 backdrop-blur-2xl border-t border-white/10 flex md:hidden z-50 pb-[max(0.75rem,env(safe-area-inset-bottom))] relative">
            <div className="flex w-full h-14 items-center justify-around px-4">
               <button onClick={() => setMobileTab('squad')} className={`flex flex-col items-center justify-center w-16 gap-0.5 transition-all duration-300 ${mobileTab === 'squad' ? 'text-blue-500 translate-y-0' : 'text-gray-500 hover:text-gray-400 translate-y-0.5'}`}>
                  <div className={`p-1 rounded-lg transition-colors duration-300 ${mobileTab === 'squad' ? 'bg-blue-500/10' : 'bg-transparent'}`}>
                     <Users size={16} strokeWidth={mobileTab === 'squad' ? 2.5 : 2} />
                  </div>
                  <span className={`text-[7px] font-black uppercase tracking-widest ${mobileTab === 'squad' ? 'opacity-100' : 'opacity-70'}`}>Squads</span>
               </button>

               <button onClick={() => setMobileTab('arena')} className="flex flex-col items-center justify-center w-20 relative -mt-3 group z-10 transition-transform active:scale-95">
                  <div className={`p-2.5 rounded-xl transition-all duration-500 border relative overflow-hidden ${mobileTab === 'arena' ? 'bg-emerald-500 text-black border-emerald-400 shadow-[0_6px_15px_rgba(16,185,129,0.4)] scale-105' : 'bg-[#0d1a2b] border-white/10 text-gray-400 shadow-lg'}`}>
                     {mobileTab === 'arena' && <div className="absolute inset-0 bg-white/20 blur-md pointer-events-none" />}
                     <Gavel size={18} strokeWidth={2.5} className="relative z-10" />
                  </div>
                  <span className={`text-[8px] font-black uppercase tracking-[0.2em] transition-all mt-1 ${mobileTab === 'arena' ? 'text-emerald-500' : 'text-gray-500'}`}>Arena</span>
               </button>

               <button
                  onClick={() => {
                     setSidebarTab('chat');
                     setMobileTab('activity');
                  }}
                  className={`flex flex-col items-center justify-center min-w-[4.5rem] gap-0.5 transition-all duration-300 ${
                     unreadChatCount > 0
                        ? 'text-red-400'
                        : mobileTab === 'activity' && sidebarTab === 'chat'
                           ? 'text-green-500'
                           : 'text-gray-500 hover:text-gray-400'
                  }`}
               >
                  <div className={`p-1 rounded-lg transition-colors duration-300 ${
                     unreadChatCount > 0
                        ? 'bg-red-500/10'
                        : mobileTab === 'activity' && sidebarTab === 'chat'
                           ? 'bg-green-500/10'
                           : 'bg-transparent'
                  }`}>
                     <MessageSquare size={16} strokeWidth={unreadChatCount > 0 || (mobileTab === 'activity' && sidebarTab === 'chat') ? 2.5 : 2} />
                  </div>
                  <span className="flex items-center gap-1 text-[7px] font-black uppercase tracking-widest whitespace-nowrap">
                     <span className={unreadChatCount > 0 ? 'text-red-400 opacity-100' : mobileTab === 'activity' && sidebarTab === 'chat' ? 'opacity-100' : 'opacity-70'}>Voice Chat</span>
                     {unreadChatCount > 0 && (
                        <span className="inline-flex min-w-[14px] h-[14px] items-center justify-center rounded-full bg-red-500 px-1 text-[8px] font-black leading-none text-white">
                           {unreadChatCount > 99 ? '99+' : unreadChatCount}
                        </span>
                     )}
                  </span>
               </button>
            </div>
         </div>

         <AnimatePresence>
            {showPlayersOverlay && (
               <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[100] bg-black/95 backdrop-blur-2xl p-4 md:p-8 flex flex-col items-center">
                  <div className="w-full max-w-7xl flex flex-col gap-6 h-full">
                     <div className="flex items-center justify-between">
                        <div className="flex items-center gap-4">
                           <div><h2 className="text-xl md:text-2xl font-black uppercase tracking-tight">Mega Auction Roster</h2><p className="text-[10px] font-bold text-gray-500 uppercase tracking-widest leading-none">Complete Player Inventory</p></div>
                        </div>
                        <button onClick={() => setShowPlayersOverlay(false)} className="w-10 h-10 bg-white/5 rounded-xl flex items-center justify-center text-gray-400 hover:bg-red-500 hover:text-white transition-all"><X size={20} /></button>
                     </div>
                     <div className="flex items-center gap-2 overflow-x-auto pb-2 border-b border-white/5 no-scrollbar snap-x snap-mandatory shrink-0">
                        {['upcoming', 'sold', 'unsold', 'leaderboard'].map(tab => (
                           <button
                              key={tab}
                              onClick={() => setActiveOverlayTab(tab)}
                              className={`px-4 sm:px-6 py-2.5 sm:py-3 rounded-full transition-all uppercase text-xs sm:text-sm font-black whitespace-nowrap snap-start cursor-pointer border ${activeOverlayTab === tab
                                 ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40 shadow-[0_0_15px_rgba(16,185,129,0.15)]'
                                 : 'bg-white/5 text-gray-400 border-transparent hover:text-white hover:bg-white/10'
                                 }`}
                           >
                              {tab}
                           </button>
                        ))}
                     </div>
                     <div className="flex-1 overflow-y-auto custom-scrollbar pr-1 sm:pr-2 pb-12">
                        {filteredPlayers.length === 0 ? (
                           <div className="flex flex-col items-center justify-center py-20 text-center border border-dashed border-white/10 rounded-3xl bg-white/[0.02]">
                              <div className="w-16 h-16 bg-slate-900/65 border border-white/10 rounded-2xl flex items-center justify-center text-gray-400 mb-4 shadow-xl">
                                 <Users size={32} className="opacity-50" />
                              </div>
                              <h4 className="text-base font-black uppercase tracking-wider text-gray-300 mb-1">
                                 No {activeOverlayTab} players found
                              </h4>
                              <p className="text-xs text-gray-500 font-medium max-w-sm">
                                 {activeOverlayTab === 'unsold' && "No players have gone unsold in this auction yet."}
                                 {activeOverlayTab === 'sold' && "No players have been bought by any team yet."}
                                 {activeOverlayTab === 'leaderboard' && "Top sold players will appear here once bidding starts."}
                                 {activeOverlayTab === 'upcoming' && "No upcoming players remaining in the inventory."}
                              </p>
                           </div>
                        ) : activeOverlayTab === 'upcoming' ? (
                           <div className="space-y-8 sm:space-y-12">
                              {Object.entries(groupedUpcomingPlayers || {}).map(([setName, players]) => (
                                 <div key={setName} className="space-y-4 sm:space-y-6">
                                    <div className="flex items-center gap-4 sm:gap-6">
                                       <div className="h-px flex-1 bg-gradient-to-r from-transparent via-emerald-500/20 to-transparent" />
                                       <h3 className="text-xs sm:text-sm font-black text-emerald-500 uppercase tracking-[0.2em] sm:tracking-[0.3em] bg-emerald-500/5 px-4 sm:px-6 py-1.5 sm:py-2 rounded-full border border-emerald-500/10 whitespace-nowrap">
                                          {setName}
                                       </h3>
                                       <div className="h-px flex-1 bg-gradient-to-r from-transparent via-emerald-500/20 to-transparent" />
                                    </div>
                                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-2.5 sm:gap-3 md:gap-4">
                                       {players.map(p => (
                                          <div key={p.id} className="bg-white/5 border border-white/5 p-2.5 sm:p-3 rounded-2xl hover:bg-white/10 transition-all group flex flex-col justify-between">
                                             <div>
                                                <div className="w-14 h-14 sm:w-16 sm:h-16 md:w-20 md:h-20 bg-white/10 rounded-xl sm:rounded-2xl overflow-hidden mb-2 sm:mb-3 border border-white/10 group-hover:scale-105 transition-transform mx-auto">
                                                   <img src={p.image} className="w-full h-full object-contain" alt={p.name} />
                                                </div>
                                                <div className="text-center">
                                                   <h5 className="text-[11px] sm:text-xs font-black truncate mb-0.5 leading-tight">{p.name}</h5>
                                                   <div className="flex items-center justify-center gap-1.5 mb-2">
                                                      <span className="text-[8px] font-bold text-gray-400 uppercase bg-white/5 px-1.5 py-0.5 rounded">{p.role}</span>
                                                   </div>
                                                </div>
                                             </div>
                                             <div className="bg-black/40 px-2 py-1 rounded-lg border border-white/5 text-center">
                                                <span className="text-[9px] sm:text-[10px] font-black text-emerald-500">
                                                   ₹{p.basePrice.toFixed(2)} Cr
                                                </span>
                                             </div>
                                          </div>
                                       ))}
                                    </div>
                                 </div>
                              ))}
                           </div>
                        ) : (
                           <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-2.5 sm:gap-3 md:gap-4">
                              {filteredPlayers.map(p => (
                                 <div key={p.id} className="bg-white/5 border border-white/5 p-2.5 sm:p-3 rounded-2xl hover:bg-white/10 transition-all group flex flex-col justify-between">
                                    <div>
                                       <div className="w-14 h-14 sm:w-16 sm:h-16 md:w-20 md:h-20 bg-white/10 rounded-xl sm:rounded-2xl overflow-hidden mb-2 sm:mb-3 border border-white/10 group-hover:scale-105 transition-transform mx-auto">
                                          <img src={p.image} className="w-full h-full object-contain" alt={p.name} />
                                       </div>
                                       <div className="text-center">
                                          <h5 className="text-[11px] sm:text-xs font-black truncate mb-0.5 leading-tight">{p.name}</h5>
                                          <div className="flex items-center justify-center gap-1.5 mb-2">
                                             <span className="text-[8px] font-bold text-gray-400 uppercase bg-white/5 px-1.5 py-0.5 rounded">{p.role}</span>
                                          </div>
                                       </div>
                                    </div>
                                    <div className="bg-black/40 px-2 py-1 rounded-lg border border-white/5 text-center">
                                       <span className="text-[9px] sm:text-[10px] font-black text-emerald-500">
                                          ₹{(activeOverlayTab === 'sold' || activeOverlayTab === 'leaderboard' ? p.bid : p.basePrice).toFixed(2)} Cr
                                       </span>
                                    </div>
                                 </div>
                              ))}
                           </div>
                        )}
                     </div>
                  </div>
               </motion.div>
            )}
         </AnimatePresence>

         <AnimatePresence>
            {!isMiniAuctionRoom && displayAuctionState?.status === 'processing_sale' && displayAuctionState?.retentionOffer?.status === 'pending' && retentionDecisionPendingFor !== String(displayAuctionState?.retentionOffer?.expiresAt) && locallyDismissedRetentionOffer !== String(displayAuctionState?.retentionOffer?.expiresAt) && (() => {
               const offer = displayAuctionState.retentionOffer;
               const eligible = offer.eligibleUserId === user?.uid;
               const myFranchiseId = team?.teamId || roomTeams?.find((t) => t.userId === user?.uid)?.teamId;
               const counterBidder = offer.buyerId === user?.uid || (myFranchiseId && myFranchiseId === offer.buyerTeamId);
               const player = IPL_PLAYERS.find((p) => p.id === offer.playerId);
               const secondsLeft = Math.max(0, Math.ceil((Number(offer.expiresAt) - getSyncedTime()) / 1000));
               return (
                  <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[160] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
                     <motion.div initial={{ scale: 0.94, y: 12 }} animate={{ scale: 1, y: 0 }} className="w-full max-w-md bg-[#11131a] border border-emerald-500/30 rounded-3xl p-6 shadow-2xl">
                        <div className="text-[10px] font-black tracking-[0.2em] uppercase text-emerald-400 mb-2">{offer.phase === 'initial_decision' ? (eligible ? 'RTM decision required' : 'RTM decision pending') : offer.phase === 'counter_bid' ? (counterBidder ? 'Submit counter-price' : 'Waiting for counter-price') : offer.phase === 'match_decision' ? (eligible ? 'Match counter-price' : 'Counter-price submitted') : 'RTM in progress'}</div>
                        <div className="flex items-center gap-4 mb-5">
                           <img src={player?.image} alt={player?.name || 'Player'} className="w-20 h-20 object-contain rounded-2xl bg-white/5 border border-white/10" />
                           <div>
                              <h2 className="text-xl font-black text-white">{player?.name || 'Player'}</h2>
                              <p className="text-sm text-gray-400">Winning bid: <span className="text-emerald-400 font-black">₹{Number(offer.bid).toFixed(2)} Cr</span></p>
                              <p className="text-xs text-gray-500 mt-1">Original franchise: {offer.originalFranchiseId}</p>
                           </div>
                        </div>
                        {offer.phase === 'initial_decision' ? (
                           eligible ? (
                              <>
                                 <p className="text-sm text-gray-300 mb-4">Do you want to use your RTM card? If you choose YES, {offer.buyerTeamId || offer.buyerName} gets one chance to raise the price. You then decide whether to match their new price. Time left: <span className="font-black text-emerald-400">{secondsLeft}s</span>.</p>
                                 <div className="grid grid-cols-2 gap-3">
                                    <button onClick={async () => {
                                       setRetentionDecisionPendingFor(String(offer.expiresAt));
                                       try {
                                          await decideRetention(id, 'accept');
                                          setRetentionDecisionPendingFor(null);
                                          setError('');
                                       } catch (e) {
                                          console.error('RTM choice failed:', e);
                                          setError(e?.message || 'RTM choice failed. Please try again before the timer expires.');
                                          setRetentionDecisionPendingFor(null);
                                       }
                                    }} disabled={Boolean(retentionDecisionPendingFor)} className="rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-black text-xs uppercase tracking-wider py-3 disabled:opacity-60">YES — Use RTM</button>
                                    <button onClick={async () => {
                                       setRetentionDecisionPendingFor(String(offer.expiresAt));
                                       try {
                                          await decideRetention(id, 'decline');
                                          setError('');
                                       } catch (e) {
                                          console.error('RTM decline failed:', e);
                                          setError(e?.message || 'RTM decline failed. Please try again before the timer expires.');
                                       } finally {
                                          setRetentionDecisionPendingFor(null);
                                       }
                                    }} disabled={Boolean(retentionDecisionPendingFor)} className="rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-white font-black text-xs uppercase tracking-wider py-3 disabled:opacity-60">NO — Decline</button>
                                 </div>
                              </>
                           ) : (
                              <p className="text-sm text-gray-300">Waiting for {offer.originalFranchiseId} to decide whether to use RTM. Current winning bid is on hold. Time left: {secondsLeft}s.</p>
                           )
                        ) : offer.phase === 'counter_bid' ? (
                           counterBidder ? (
                              <>
                                 <p className="text-sm text-gray-300 mb-3">The original franchise chose YES to RTM. Enter a counter-price strictly greater than ₹{Number(offer.bid).toFixed(2)} Cr. You have up to 15 seconds; submitting early immediately sends the new price to the original franchise. If they do not match, you win at your counter-price. Time left: <span className="font-black text-emerald-400">{secondsLeft}s</span>.</p>
                                 <form className="space-y-3" onSubmit={async (e) => {
                                    e.preventDefault();
                                    const enteredCounterBid = Number(retentionCounterBid);
                                    const minimumCounterBid = Number(offer.bid) + 0.01;
                                    if (!Number.isFinite(enteredCounterBid) || enteredCounterBid < minimumCounterBid) {
                                       setError(`Counter-price must be at least ₹${minimumCounterBid.toFixed(2)} Cr because the current winning bid is ₹${Number(offer.bid).toFixed(2)} Cr.`);
                                       return;
                                    }
                                    setError('');
                                    setRetentionDecisionPendingFor(String(offer.expiresAt));
                                    try {
                                       await submitRetentionCounterBid(id, enteredCounterBid);
                                       setRetentionCounterBid('');
                                       setRetentionDecisionPendingFor(null);
                                    } catch (err) {
                                       console.error('RTM counter-bid failed:', err);
                                       setError(err.message || 'Could not submit counter-bid.');
                                       setRetentionDecisionPendingFor(null);
                                    }
                                 }}>
                                    <input type="number" min={(Number(offer.bid) + 0.01).toFixed(2)} step="0.01" value={retentionCounterBid} onChange={(e) => setRetentionCounterBid(e.target.value)} placeholder="Enter new price in Cr" className="w-full rounded-xl bg-black/40 border border-white/10 px-4 py-3 text-white" required />
                                    <button type="submit" disabled={!retentionCounterBid || Boolean(retentionDecisionPendingFor)} className="w-full rounded-xl bg-emerald-400 hover:bg-emerald-300 text-white font-black text-xs uppercase tracking-wider py-3 disabled:opacity-60">{retentionDecisionPendingFor ? 'Submitting…' : 'Submit higher price'}</button>
                                 </form>
                              </>
                           ) : (
                              <p className="text-sm text-gray-300">RTM has been exercised. Waiting for {offer.buyerTeamId || offer.buyerName} to submit a higher price. If they do not respond in time, the original franchise gets the player at ₹{Number(offer.bid).toFixed(2)} Cr. Time left: {secondsLeft}s.</p>
                           )
                        ) : offer.phase === 'match_decision' ? (
                           eligible ? (
                              <>
                                 <p className="text-sm text-gray-300 mb-4">{offer.buyerTeamId || offer.buyerName} raised the price to <span className="font-black text-emerald-400">₹{Number(offer.counterBid).toFixed(2)} Cr</span>. Do you want to use your RTM card to match this price? You have up to 10 seconds. Choosing YES or NO immediately advances the auction. Time left: <span className="font-black text-emerald-400">{secondsLeft}s</span>.</p>
                                 <div className="grid grid-cols-2 gap-3">
                                    <button onClick={async () => {
                                       setRetentionDecisionPendingFor(String(offer.expiresAt));
                                       try { await decideRetention(id, 'match'); }
                                       catch (e) { console.error('RTM match failed:', e); setError(e?.message || 'RTM match failed.'); }
                                       finally { setRetentionDecisionPendingFor(null); }
                                    }} disabled={Boolean(retentionDecisionPendingFor)} className="rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-black text-xs uppercase tracking-wider py-3 disabled:opacity-60">YES — Match ₹{Number(offer.counterBid).toFixed(2)} Cr</button>
                                    <button onClick={async () => {
                                       setRetentionDecisionPendingFor(String(offer.expiresAt));
                                       try { await decideRetention(id, 'decline_counter'); }
                                       catch (e) { console.error('RTM final decline failed:', e); setError(e?.message || 'RTM final decline failed.'); }
                                       finally { setRetentionDecisionPendingFor(null); }
                                    }} disabled={Boolean(retentionDecisionPendingFor)} className="rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-white font-black text-xs uppercase tracking-wider py-3 disabled:opacity-60">NO — Let them have him</button>
                                 </div>
                              </>
                           ) : (
                              <p className="text-sm text-gray-300">The price has been raised to ₹{Number(offer.counterBid).toFixed(2)} Cr. Waiting for the original franchise to match or decline. If they decline or time out, {offer.buyerTeamId || offer.buyerName} wins at this price. Time left: {secondsLeft}s.</p>
                           )
                        ) : <p className="text-sm text-gray-300">RTM decision in progress…</p>}
                     </motion.div>
                  </motion.div>
               );
            })()}
         </AnimatePresence>

         <AnimatePresence>
            {error && (
               <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="fixed bottom-20 md:bottom-12 bg-red-500/20 border border-red-500/50 p-4 md:p-6 rounded-3xl flex items-center gap-4 text-red-500 font-black z-[110]">
                  <AlertCircle size={16} /><span className="text-xs md:text-base">{error}</span>
               </motion.div>
            )}
         </AnimatePresence>

         <AnimatePresence>
            {showSettings && (
               <motion.div initial={{ opacity: 0, scale: 0.95, y: -10 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.95, y: -10 }} className="fixed top-16 right-3 sm:right-6 z-[100] bg-[#0c0d12]/95 border border-white/10 p-5 sm:p-6 rounded-3xl shadow-[0_20px_60px_rgba(0,0,0,0.8)] w-80 sm:w-96 backdrop-blur-2xl">
                  <div className="flex items-center justify-between pb-4 mb-4 border-b border-white/10">
                     <div className="flex items-center gap-2.5">

                        <div>
                           <h3 className="text-xs font-black text-white uppercase tracking-wider">Room & Voice Settings</h3>
                           <p className="text-[9px] font-bold text-gray-500 uppercase tracking-widest leading-none">Customize Experience</p>
                        </div>
                     </div>
                     <button onClick={() => setShowSettings(false)} className="w-8 h-8 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center text-gray-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"><X size={15} /></button>
                  </div>

                  <div className="space-y-4 max-h-[75vh] overflow-y-auto pr-1 custom-scrollbar">
                     {/* Host Settings Section */}
                     {isAdmin && (
                        <div className="bg-gradient-to-b from-blue-500/5 to-transparent border border-blue-500/20 p-4 rounded-2xl relative overflow-hidden">
                           <div className="flex items-center justify-between mb-3">
                              <div className="flex items-center gap-1.5">
                                 <span className="text-[9px] font-black text-blue-400 uppercase tracking-widest">Bid Timer (Host)</span>
                              </div>
                              <span className="text-xs font-black text-blue-400 bg-blue-500/10 px-2 py-0.5 rounded-full border border-blue-500/20">{newTimerValue} Seconds</span>
                           </div>
                           <input type="range" min="3" max="15" value={newTimerValue} onChange={(e) => setNewTimerValue(parseInt(e.target.value))} className="w-full accent-blue-500 bg-white/10 h-1.5 rounded-lg cursor-pointer" />
                           <button onClick={async () => { await updateRoomSettings(id, { ...currentAuction.settings, bidTimer: newTimerValue }); }} className="w-full bg-blue-600 hover:bg-blue-500 text-white py-2 rounded-xl font-black text-[9px] uppercase tracking-widest transition-all mt-3 shadow-lg shadow-blue-500/20 active:scale-95 cursor-pointer">
                              Apply Timer Settings
                           </button>
                        </div>
                     )}

                     {/* Voice Auctioneer Settings Section */}
                     <div className="bg-white/[0.02] border border-white/10 p-4 rounded-2xl space-y-4">
                        <div className="flex items-center justify-between pb-3 border-b border-white/5">
                           <div className="flex items-center gap-2">

                              <span className="text-[10px] font-black text-emerald-400 uppercase tracking-wider">Voice Auctioneer</span>
                           </div>

                           {/* Toggle Switch */}
                           <button
                              onClick={() => {
                                 const newTtsVal = !isTtsEnabled;
                                 setIsTtsEnabled(newTtsVal);
                                 if (!newTtsVal) {
                                    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
                                 } else {
                                    speak("Voice Auctioneer enabled.");
                                 }
                              }}
                              className={`w-11 h-6 flex items-center rounded-full p-1 transition-colors duration-300 cursor-pointer ${isTtsEnabled ? 'bg-emerald-500' : 'bg-white/10'}`}
                           >
                              <motion.div
                                 layout
                                 transition={{ type: 'spring', stiffness: 500, damping: 30 }}
                                 className={`w-4 h-4 rounded-full bg-black shadow-md ${isTtsEnabled ? 'ml-5' : 'ml-0'}`}
                              />
                           </button>
                        </div>

                        {/* Speed Slider */}
                        <div className={isTtsEnabled ? 'opacity-100' : 'opacity-40 pointer-events-none'}>
                           <div className="flex justify-between items-center mb-1.5">
                              <label className="text-[8px] font-bold text-gray-400 uppercase tracking-widest">Speaking Speed</label>
                              <span className="text-[10px] font-black text-emerald-400">{ttsSpeed.toFixed(2)}x</span>
                           </div>
                           <input type="range" min="0.70" max="1.80" step="0.05" value={ttsSpeed} onChange={(e) => setTtsSpeed(parseFloat(e.target.value))} className="w-full accent-emerald-500 bg-white/10 h-1.5 rounded-lg cursor-pointer" />
                        </div>

                        {/* Pitch Slider */}
                        <div className={isTtsEnabled ? 'opacity-100' : 'opacity-40 pointer-events-none'}>
                           <div className="flex justify-between items-center mb-1.5">
                              <label className="text-[8px] font-bold text-gray-400 uppercase tracking-widest">Voice Pitch</label>
                              <span className="text-[10px] font-black text-emerald-400">{ttsPitch.toFixed(2)}</span>
                           </div>
                           <input type="range" min="0.60" max="1.40" step="0.05" value={ttsPitch} onChange={(e) => setTtsPitch(parseFloat(e.target.value))} className="w-full accent-emerald-500 bg-white/10 h-1.5 rounded-lg cursor-pointer" />
                        </div>

                        {/* Voice Selector */}
                        {availableVoices.length > 0 && (
                           <div className={isTtsEnabled ? 'opacity-100' : 'opacity-40 pointer-events-none'}>
                              <label className="block text-[8px] font-bold text-gray-400 uppercase tracking-widest mb-1.5">Select Voice</label>
                              <select
                                 value={selectedVoiceName}
                                 onChange={(e) => {
                                    const newVoiceName = e.target.value;
                                    setSelectedVoiceName(newVoiceName);
                                    setTimeout(() => {
                                       if ('speechSynthesis' in window) {
                                          window.speechSynthesis.cancel();
                                          const previewUtterance = new SpeechSynthesisUtterance("Voice selected.");
                                          const voices = window.speechSynthesis.getVoices();
                                          const vMatch = voices.find(v => v.name === newVoiceName);
                                          if (vMatch) previewUtterance.voice = vMatch;
                                          previewUtterance.rate = ttsSpeed;
                                          previewUtterance.pitch = ttsPitch;
                                          window.speechSynthesis.speak(previewUtterance);
                                       }
                                    }, 100);
                                 }}
                                 className="w-full bg-black/60 border border-white/10 rounded-xl px-3 py-2 text-[10px] text-gray-200 font-bold focus:outline-none focus:border-emerald-500/50 transition-colors cursor-pointer"
                              >
                                 {availableVoices.map(v => (
                                    <option key={v.name} value={v.name} className="bg-[#0c0d12] text-white">
                                       {getVoiceLabel(v.name)}
                                    </option>
                                 ))}
                              </select>
                           </div>
                        )}
                     </div>
                  </div>
               </motion.div>
            )}
         </AnimatePresence>

         <AnimatePresence>
            {showParticipantsOverlay && (
               <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[100] bg-black/95 backdrop-blur-2xl p-4 md:p-8 flex flex-col items-center overflow-y-auto">
                  <div className="w-full max-w-2xl flex flex-col gap-6 my-auto max-h-[90vh]">
                     <div className="flex items-center justify-between shrink-0">
                        <div className="flex items-center gap-4">
                           <div><h2 className="text-xl md:text-2xl font-black uppercase tracking-tight">Active Participants</h2><p className="text-[10px] font-bold text-gray-500 uppercase tracking-widest leading-none">Manage Room Connectivity</p></div>
                        </div>
                        <button onClick={() => setShowParticipantsOverlay(false)} className="w-10 h-10 bg-white/5 rounded-xl flex items-center justify-center text-gray-400 hover:bg-red-500 transition-all cursor-pointer"><X size={20} /></button>
                     </div>
                     <div className="space-y-3 overflow-y-auto pr-1 custom-scrollbar max-h-[calc(90vh-100px)] touch-pan-y">
                        {(currentAuction.players || []).map((player) => (
                           <div key={player.id} className="bg-white/5 border border-white/5 p-4 rounded-3xl flex items-center justify-between group">
                              <div className="flex items-center gap-4">
                                 <div className={`w-12 h-12 rounded-2xl bg-white/5 border border-white/10 p-1.5 flex items-center justify-center`}>
                                    <img src={TEAMS.find(t => t.id === player.team)?.logo} alt="Player Team Logo" className="w-full h-full object-contain" />
                                 </div>
                                 <div><h5 className="text-sm font-black uppercase flex items-center gap-2">{player.name}{player.isHost && <span className="px-1.5 py-0.5 bg-emerald-500/20 text-emerald-500 text-[8px] rounded-md">HOST</span>}</h5><p className="text-[10px] font-bold text-gray-500 uppercase">{player.teamName}</p></div>
                              </div>
                              {!player.isHost && (
                                 <button onClick={async () => { if (window.confirm(`Are you sure you want to kick ${player.name}?`)) { await kickPlayer(id, player); } }} className="px-4 py-2 bg-red-500/10 hover:bg-red-500 text-red-500 hover:text-white rounded-xl text-[10px] font-black uppercase tracking-widest transition-all opacity-0 group-hover:opacity-100 cursor-pointer">Kick Player</button>
                              )}
                           </div>
                        ))}
                     </div>
                  </div>
               </motion.div>
            )}
         </AnimatePresence>

         {currentAuction?.status === 'awaiting_xi' && ['mega', 'mini'].includes(currentAuction?.auctionType || 'mega') && (
            <div className="fixed inset-0 z-[100] bg-black/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-6">
               <div className="w-full max-w-4xl max-h-[94vh] overflow-y-auto bg-[#0b1422] border border-white/10 rounded-3xl p-4 sm:p-7 shadow-2xl">
                  <p className="text-emerald-300 text-[10px] font-black uppercase tracking-[0.25em]">Auction complete</p>
                  <h2 className="text-2xl sm:text-3xl font-black uppercase mt-1">Submit Playing XI</h2>
                  <p className="text-sm text-gray-400 mt-2 mb-4">Select players in the exact order you want Gemini to evaluate. Choose a slot first, then assign a player from your squad.</p>
                  {team?.disqualified && <div className="mb-4 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-red-200"><p className="font-black uppercase text-sm">Franchise disqualified</p><p className="text-xs mt-1">{team.disqualificationReason || 'Your franchise bought fewer than the required 18 players.'} You cannot submit a Playing XI or qualify for the rankings.</p></div>}
                  {xiAlreadySubmitted ? (
                     <div className="mb-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-emerald-300">
                        <p className="font-bold flex items-center gap-2"><CheckCircle2 size={18} /> Waiting for other franchises to submit</p>
                        <p className="text-xs mt-1 text-emerald-200/80">Your ordered 11 starters and both Impact Player choices are saved. Analysis starts when all franchises submit, or when the 30-minute deadline expires.</p>
                        {(() => {
                           const participatingTeams = roomTeams.filter((t) => t?.teamId && t.teamId !== 'NONE' && !t.disqualified);
                           const missingTeams = participatingTeams.filter((t) => !(t.playingXI?.startingXI?.length === 11 && (t.playingXI?.impactPlayerChasing || t.playingXI?.impactPlayer) && (t.playingXI?.impactPlayerDefending || t.playingXI?.impactPlayer)));
                           return <div className="mt-3 border-t border-emerald-500/20 pt-3"><p className="text-[10px] font-black uppercase tracking-wider text-emerald-200/80 mb-2">{missingTeams.length ? `Not submitted yet (${missingTeams.length})` : 'All franchises submitted'}</p>{missingTeams.length ? <div className="flex flex-wrap gap-2">{missingTeams.map((t) => <span key={t.id || t.teamId} className="rounded-full border border-white/10 bg-black/20 px-3 py-1 text-xs text-white">{t.teamName || t.teamId}</span>)}</div> : <p className="text-xs text-emerald-200">All submitted. Starting AI analysis…</p>}</div>;
                        })()}
                     </div>
                  ) : <p className="text-xs text-gray-400 mb-3">Selected: {selectedXIIds.filter(Boolean).length}/11 · Impact choices: {Number(Boolean(selectedImpactChasingId)) + Number(Boolean(selectedImpactDefendingId))}/2 · Unique overseas: {mySquadPlayers.filter((p) => [...selectedXIIds, selectedImpactChasingId, selectedImpactDefendingId].includes(p.id)).filter((p) => p.country && p.country !== 'IND').length}/4 · Deadline: 5 minutes</p>}
                  <div className="space-y-5 mb-5">
                     {[
                        { label: 'Openers', slots: [0, 1, 2], accent: 'emerald' },
                        { label: 'Middle Order Batters', slots: [3, 4, 5, 6], accent: 'emerald' },
                        { label: 'Finishers / Bowlers', slots: [7, 8, 9, 10], accent: 'emerald' }
                     ].map((group) => (
                        <section key={group.label}>
                           <h3 className="text-xs sm:text-sm font-black uppercase tracking-widest text-emerald-300 mb-3 text-center">{group.label}</h3>
                           <div className="flex flex-nowrap justify-center gap-3 sm:gap-4 overflow-x-auto pb-1">
                              {group.slots.map((slot) => {
                                 const player = mySquadPlayers.find((p) => p.id === selectedXIIds[slot]);
                                 const active = activeXISlot === slot;
                                 return (
                                    <div key={slot} className="w-20 shrink-0 flex flex-col items-center">
                                       <div className="text-[10px] font-black tracking-wider text-gray-500 mb-1.5">SLOT {slot + 1}</div>
                                       <button
                                          type="button"
                                          aria-label={player ? `Slot ${slot + 1}: ${player.name}. Tap to change player` : `Choose player for slot ${slot + 1}`}
                                          disabled={team?.disqualified || xiAlreadySubmitted || isSubmittingXI}
                                          onClick={() => setActiveXISlot(slot)}
                                          className={`relative block w-20 h-20 shrink-0 overflow-hidden rounded-full border-2 transition-all ${active ? 'border-emerald-300 ring-2 ring-emerald-300/20' : 'border-white/25 hover:border-emerald-300/60'} ${player ? 'bg-[#111a27]' : 'bg-white/[0.025]'}`}
                                       >
                                          {player?.image ? (
                                             <img src={player.image} alt={player.name} className="w-full h-full object-cover rounded-full" />
                                          ) : (
                                             <span className="absolute inset-0 rounded-full border border-dashed border-white/30" />
                                          )}
                                          {active && <span className="absolute inset-x-0 bottom-0 h-1 bg-emerald-300" />}
                                       </button>
                                    </div>
                                 );
                              })}
                           </div>
                        </section>
                     ))}
                     <section>
                        <h3 className="text-xs sm:text-sm font-black uppercase tracking-widest text-blue-300 mb-3 text-center">Impact Players</h3>
                        <div className="flex flex-nowrap justify-center gap-3 sm:gap-4 overflow-x-auto pb-1">
                           {[
                              { label: 'Impact Player (Chasing)', value: selectedImpactChasingId, key: 'chasing' },
                              { label: 'Impact Player (Defending)', value: selectedImpactDefendingId, key: 'defending' }
                           ].map((slot) => {
                              const player = mySquadPlayers.find((p) => p.id === slot.value);
                              const active = activeXISlot === slot.label;
                              return (
                                 <div key={slot.key} className="w-20 shrink-0 flex flex-col items-center">
                                    <div className="text-[10px] sm:text-xs font-black uppercase tracking-wider text-blue-200 mb-1.5">{slot.label}</div>
                                    <button
                                       type="button"
                                       aria-label={player ? `${slot.label}: ${player.name}. Tap to change player` : `Choose ${slot.label}`}
                                       disabled={team?.disqualified || xiAlreadySubmitted || isSubmittingXI}
                                       onClick={() => setActiveXISlot(slot.label)}
                                       className={`relative block w-20 h-20 shrink-0 overflow-hidden rounded-full border-2 transition-all ${active ? 'border-blue-300 ring-2 ring-blue-300/20' : 'border-white/25 hover:border-blue-300/60'} ${player ? 'bg-[#111a27]' : 'bg-white/[0.025]'}`}
                                    >
                                       {player?.image ? (
                                          <img src={player.image} alt={player.name} className="w-full h-full object-cover rounded-full" />
                                       ) : (
                                          <span className="absolute inset-0 rounded-full border border-dashed border-white/30" />
                                       )}
                                       {active && <span className="absolute inset-x-0 bottom-0 h-1 bg-blue-300" />}
                                    </button>
                                 </div>
                              );
                           })}
                        </div>
                     </section>
                  </div>
                  <div className="rounded-2xl border border-white/10 p-3 sm:p-4">
                     <p className="text-[10px] font-black uppercase tracking-widest text-gray-400 mb-3">Your squad — assign to selected slot</p>
                     <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {mySquadPlayers.map((player) => {
                           const starterSlots = selectedXIIds.map((id, index) => id === player.id ? index : -1).filter((index) => index >= 0);
                           const usedAsStarter = starterSlots.length > 0;
                           const isChasing = selectedImpactChasingId === player.id;
                           const isDefending = selectedImpactDefendingId === player.id;
                           const assignToSlot = () => {
                              if (typeof activeXISlot === 'number') {
                                 setSelectedXIIds((prev) => {
                                    const next = [...prev];
                                    const existingIndex = next.indexOf(player.id);
                                    if (existingIndex >= 0 && existingIndex !== activeXISlot) next[existingIndex] = '';
                                    next[activeXISlot] = player.id;
                                    return next;
                                 });
                              } else if (activeXISlot === 'Impact Player (Chasing)') {
                                 setSelectedImpactChasingId(player.id);
                              } else if (activeXISlot === 'Impact Player (Defending)') {
                                 setSelectedImpactDefendingId(player.id);
                              }
                           };
                           const disableForStarter = typeof activeXISlot === 'number' && usedAsStarter && !starterSlots.includes(activeXISlot);
                           const disableImpactInXI = typeof activeXISlot === 'number' && (isChasing || isDefending);
                           const disableImpactForStarter = typeof activeXISlot !== 'number' && usedAsStarter;
                           return (
                              <div key={player.id} className={`flex items-center gap-2 p-2 rounded-xl border ${usedAsStarter || isChasing || isDefending ? 'border-emerald-300/30 bg-emerald-400/[0.07]' : 'border-white/10 bg-white/[0.02]'}`}>
                                 <img src={player.image} alt="" className="w-9 h-9 rounded-lg object-cover bg-white/5" />
                                 <div className="min-w-0 flex-1">
                                    <p className="text-xs font-bold truncate">{player.name}</p>
                                    <p className="text-[10px] text-gray-500 uppercase">{player.role}{isChasing ? ' · CHASING IMPACT' : ''}{isDefending ? ' · DEFENDING IMPACT' : ''}</p>
                                 </div>
                                 <button type="button" disabled={team?.disqualified || xiAlreadySubmitted || isSubmittingXI || disableForStarter || disableImpactInXI || disableImpactForStarter} onClick={assignToSlot} className="px-3 py-2 rounded-lg text-[9px] font-black uppercase bg-emerald-400 text-[#04110d] disabled:opacity-30">
                                    {typeof activeXISlot === 'number' ? (selectedXIIds[activeXISlot] === player.id ? 'Assigned ✓' : 'Assign') : 'Select'}
                                 </button>
                              </div>
                           );
                        })}
                     </div>
                     {mySquadPlayers.length === 0 && <p className="text-sm text-amber-300 mt-4">No squad players are available. The system will attempt automatic selection at the deadline.</p>}
                  </div>
                  {xiSubmitError && <p className="text-sm text-red-400 mt-4">{xiSubmitError}</p>}
                  <div className="flex flex-col sm:flex-row items-center justify-between gap-3 mt-5"><p className="text-[11px] text-gray-500">Missing submissions are automatically selected from each franchise squad. The same player may fill both Impact Player slots, but cannot appear in the starting XI.</p><button type="button" onClick={submitXI} disabled={team?.disqualified || xiAlreadySubmitted || isSubmittingXI || selectedXIIds.filter(Boolean).length !== 11 || !selectedImpactChasingId || !selectedImpactDefendingId || selectedXIIds.includes(selectedImpactChasingId) || selectedXIIds.includes(selectedImpactDefendingId)} className="w-full sm:w-auto px-6 py-3 rounded-xl bg-emerald-400 text-white text-xs font-black uppercase tracking-widest disabled:opacity-40">{isSubmittingXI ? 'Submitting…' : xiAlreadySubmitted ? 'Playing XI Submitted ✓' : 'Submit Playing XI'}</button></div>
               </div>
            </div>
         )}
         {currentAuction?.status === 'analyzing' && <div className="fixed inset-0 z-[100] bg-black/80 backdrop-blur-md flex items-center justify-center p-6 text-center"><div className="max-w-md bg-[#0b1422] border border-white/10 rounded-3xl p-8"><div className="w-12 h-12 border-4 border-emerald-400/20 border-t-emerald-400 rounded-full animate-spin mx-auto mb-5" /><h2 className="text-2xl font-black uppercase">Analyzing squads</h2><p className="text-sm text-gray-400 mt-3">Gemini is evaluating every franchise's squad balance, strengths, and weaknesses. Rankings will appear for everyone when ready.</p></div></div>}
         {currentAuction?.status === 'analysis_failed' && <div className="fixed inset-0 z-[100] bg-black/80 backdrop-blur-md flex items-center justify-center p-6 text-center"><div className="max-w-md bg-[#0b1422] border border-white/10 rounded-3xl p-8"><h2 className="text-2xl font-black uppercase text-red-400">AI analysis failed</h2><p className="text-sm text-gray-400 mt-3">{currentAuction.winnerAnalysisError || 'AI analysis failed.'}</p><p className="text-xs text-gray-500 mt-2">If this mentions API key permissions, quota, or model access, fix the Gemini settings in Render before retrying.</p><button type="button" onClick={retryAnalysis} disabled={isRetryingAnalysis} className="mt-5 w-full px-5 py-3 rounded-xl bg-emerald-400 text-white text-xs font-black uppercase tracking-widest disabled:opacity-50">{isRetryingAnalysis ? 'Retrying analysis…' : 'Retry AI Analysis'}</button></div></div>}

         {showFeedbackPopup && (
            <div className="fixed inset-0 z-[180] flex items-center justify-center bg-black/80 backdrop-blur-md p-4"
               onPointerDown={resetFeedbackInactivityTimer} onKeyDown={resetFeedbackInactivityTimer}>
               <motion.div initial={{ opacity: 0, scale: 0.94, y: 18 }} animate={{ opacity: 1, scale: 1, y: 0 }}
                  className="relative w-full max-w-md rounded-3xl border border-emerald-400/25 bg-[#0b1422] p-6 shadow-2xl sm:p-8">
                  <button type="button" aria-label="Close feedback" onClick={() => closeFeedbackPopup(true)}
                     className="absolute right-4 top-4 rounded-full p-2 text-gray-400 transition hover:bg-white/10 hover:text-white">
                     <X size={20} />
                  </button>
                  <div className="mb-5 text-center">
                     <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-400/10 text-emerald-300">
                        <Star size={24} />
                     </div>
                     <h2 className="text-xl font-black uppercase tracking-wide text-white">Rate This Auction</h2>
                     <p className="mt-2 text-sm text-gray-400">How was your SS AUCTION experience?</p>
                  </div>
                  <div className="mb-5 flex justify-center gap-2" role="radiogroup" aria-label="Rate this game out of five stars">
                     {[1, 2, 3, 4, 5].map((star) => (
                        <button key={star} type="button" role="radio" aria-checked={feedbackRating === star}
                           aria-label={`${star} out of 5 stars`}
                           onClick={() => { setFeedbackRating(star); resetFeedbackInactivityTimer(); }}
                           className="rounded-lg p-1 transition hover:scale-110 focus:outline-none focus:ring-2 focus:ring-emerald-400">
                           <Star size={32} className={feedbackRating >= star ? 'fill-amber-400 text-amber-400' : 'text-gray-600'} />
                        </button>
                     ))}
                  </div>
                  <label htmlFor="auction-feedback-comment" className="mb-2 block text-xs font-bold uppercase tracking-wider text-gray-300">
                     Suggestions or updates (optional)
                  </label>
                  <textarea id="auction-feedback-comment" value={feedbackComment}
                     onChange={(event) => { setFeedbackComment(event.target.value.slice(0, 2000)); resetFeedbackInactivityTimer(); }}
                     onFocus={resetFeedbackInactivityTimer}
                     placeholder="Tell us what you liked or what you'd like us to improve..."
                     rows={4} maxLength={2000}
                     className="w-full resize-none rounded-xl border border-white/10 bg-black/30 p-3 text-sm text-white outline-none placeholder:text-gray-500 focus:border-emerald-400/60" />
                  {feedbackError && <p className="mt-2 text-xs text-red-300">{feedbackError}</p>}
                  <button type="button" disabled={feedbackBusy} onClick={() => submitGameFeedback(false)}
                     className="mt-5 w-full rounded-xl bg-emerald-400 px-5 py-3 text-xs font-black uppercase tracking-widest text-[#07111d] transition hover:bg-emerald-300 disabled:cursor-wait disabled:opacity-60">
                     {feedbackBusy ? 'Submitting...' : 'Submit Feedback'}
                  </button>
                  <p className="mt-3 text-center text-[10px] text-gray-500">Optional feedback · Closes after 20 seconds of inactivity</p>
               </motion.div>
            </div>
         )}

         <ConfirmDialog
            isOpen={showEndConfirm}
            title="End This Auction?"
            description="This finalizes every squad, saves the results to history, and closes the live room for all participants. This action cannot be undone."
            detail={`Room ${id}`}
            confirmLabel="End Auction"
            cancelLabel="Cancel"
            loading={isEnding}
            onConfirm={async () => {
               setIsEnding(true);
               try {
                  await endAuction(id);
                  setShowEndConfirm(false);
               } catch {
                  setError('Failed to end the auction. Please try again.');
                  setTimeout(() => setError(''), 3000);
               } finally {
                  setIsEnding(false);
               }
            }}
            onCancel={() => !isEnding && setShowEndConfirm(false)}
         />
      </div>
   );
};

const SoldCard = ({ msg, players = IPL_PLAYERS }) => {
   const cardRef = useRef(null);
   const player = players.find(p => p.id === msg.metadata.playerId);
   const playerName = msg.metadata.playerName || player?.name;
   const playerImage = msg.metadata.playerImage || player?.image;
   const playerRole = msg.metadata.playerRole || player?.role;
   const playerCountry = msg.metadata.playerCountry || player?.country;
   const team = TEAMS.find(t => t.id === msg.metadata.teamId);
   const slogan = TEAM_SLOGANS[msg.metadata.teamId] || { slogan: 'IPL 2025!', hashtag: '#IPL' };

   const handleSave = async () => {
      if (cardRef.current === null) return;
      try {
         const dataUrl = await toPng(cardRef.current, {
            cacheBust: false,
            pixelRatio: 2,
            skipFonts: true,
            imagePlaceholder: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='
         });
         const link = document.createElement('a');
         link.download = `${playerName || 'Player'}_Sold.png`;
         link.href = dataUrl;
         link.click();
      } catch (err) {
         console.error('Error saving image:', err);
      }
   };

   return (
      <div className="space-y-2 mb-4 sm:mb-6">
         <div ref={cardRef} className="relative w-full min-h-[400px] max-h-[480px] h-auto aspect-[4/5] rounded-2xl sm:rounded-[2rem] overflow-hidden bg-[#0A0A0B] border border-white/10 shadow-2xl">
            <div className={`absolute inset-0 opacity-20 bg-gradient-to-br ${team?.color.replace('bg-', 'from-')} to-black`} />
            <div className="absolute inset-0 bg-[radial-gradient(rgba(255,255,255,0.15)_1px,transparent_1px)] [background-size:12px_12px] opacity-20" />

            <div className="relative h-full flex flex-col p-4 sm:p-6 z-10 justify-between">
               <div className="flex justify-between items-start mb-2 sm:mb-4">
                  <div className="w-10 h-10 sm:w-12 sm:h-12 bg-white/10 backdrop-blur-md rounded-xl sm:rounded-2xl p-1.5 sm:p-2 border border-white/10">
                     <img src={team?.logo} alt={`${team?.name || 'Franchise'} Logo`} className="w-full h-full object-contain " />
                  </div>
                  <div className="text-right uppercase tracking-[0.15em] sm:tracking-[0.2em]">
                     <p className="text-[7px] sm:text-[8px] font-black text-blue-500 mb-0.5">IPL Auction</p>
                     <p className="text-[9px] sm:text-[10px] font-bold text-white/50 leading-none">Sold to</p>
                     <p className="text-[11px] sm:text-[12px] font-black text-white">{team?.id || msg.metadata.buyerName}</p>
                  </div>
               </div>

               <div className="flex-1 flex flex-col justify-center items-center py-2 sm:py-4">
                  <div className="relative w-28 h-28 sm:w-40 sm:h-40 group">
                     <div className={`absolute inset-0 rounded-full blur-3xl opacity-30 ${team?.color}`} />
                     <img
                        src={playerImage}
                        className="relative w-full h-full object-contain z-10 drop-shadow-[0_0_20px_rgba(0,0,0,0.5)]"
                        alt={playerName || 'Sold Player'}
                        onError={(e) => {
                           e.target.onerror = null;
                           e.target.src = 'https://api.dicebear.com/7.x/initials/svg?seed=' + encodeURIComponent(playerName || 'Player');
                        }}
                     />
                  </div>
                  <div className="text-center mt-2 sm:mt-4">
                     <h2 className="text-xl sm:text-2xl font-black uppercase tracking-tight text-white leading-tight">{playerName}</h2>
                     <p className="text-[9px] sm:text-[10px] font-bold text-gray-400 uppercase tracking-[0.2em] sm:tracking-[0.3em]">{playerRole} • {playerCountry}</p>
                  </div>
               </div>

               <div className="space-y-3 sm:space-y-4">
                  <div className="text-center">
                     <p className="text-sm sm:text-[16px] font-black italic uppercase tracking-wider text-emerald-500 drop-shadow-lg">#{slogan.slogan}</p>

                  </div>

                  <div className="bg-white/5 backdrop-blur-md border border-white/10 p-3 sm:p-4 rounded-2xl sm:rounded-3xl text-center">

                     <p className="text-xl sm:text-2xl font-black text-white">₹{msg.metadata.bid.toFixed(2)} Cr</p>
                  </div>
               </div>
            </div>
         </div>
         <button onClick={handleSave} className="w-full flex items-center justify-center gap-2 bg-white/5 hover:bg-white/10 py-3 rounded-2xl text-[10px] font-black uppercase tracking-widest transition-all border border-white/5 hover:border-white/10 text-gray-400 hover:text-white">
            <Download size={14} /> Save Player Card
         </button>
      </div>
   );
};

export default AuctionRoom;
