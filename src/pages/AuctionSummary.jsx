// Modified from the upstream project by saiprasad00700.
import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useAuction } from '../contexts/AuctionContext';
import { useAuth } from '../contexts/AuthContext';
import { IPL_PLAYERS } from '../data/players';
import { TEAMS } from '../data/teams';
import { toPng } from 'html-to-image';
import { db, rtdb, server2Rtdb, server3Rtdb, ensureServer2Auth, ensureServer3Auth } from '../lib/firebase';
import { doc, getDoc, collection, query, where, getDocs } from 'firebase/firestore';
import { ref, get } from 'firebase/database';
import {
  Trophy,
  Users,
  Home,
  ChevronDown,
  Share2,
  CheckCircle2,
  Wifi,
  History,
  LayoutGrid,
  Zap,
  Download,
  Loader2
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

const AuctionSummary = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const { currentAuction, roomTeams, loading, joinAuction } = useAuction();
  const { user } = useAuth();
  
  const [activeTab, setActiveTab] = useState('squads');
  const [expandedTeam, setExpandedTeam] = useState(null);
  const [expandedFranchiseXI, setExpandedFranchiseXI] = useState(null);
  const [sharingTeamId, setSharingTeamId] = useState(null);
  const [copiedTeamId, setCopiedTeamId] = useState(null);
  const [squadViewMode, setSquadViewMode] = useState('grid');

  const [dbAuction, setDbAuction] = useState(null);
  const [dbTeams, setDbTeams] = useState([]);
  const [rtdbTeams, setRtdbTeams] = useState([]);
  const [summaryLoading, setSummaryLoading] = useState(true);

  const teamCardRefs = React.useRef({});

  const handleShareSquadImage = async (team, squad, manager) => {
    const cardEl = teamCardRefs.current[team.id];
    if (!cardEl) return;

    setSharingTeamId(team.id);

    try {
      // Generate crisp 2x PNG Blob & Data URL from element
      const dataUrl = await toPng(cardEl, {
        cacheBust: false,
        pixelRatio: 2,
        skipFonts: true,
        imagePlaceholder: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='
      });

      const response = await fetch(dataUrl);
      const blob = await response.blob();
      const fileName = `${team.name.replace(/\s+/g, '_')}_Squad.png`;
      const file = new File([blob], fileName, { type: 'image/png' });

      // If Web Share API supports file sharing (Mobile browsers, Chrome Android, Safari iOS)
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: `${team.name} Squad — IPL Mega Auction`,
          text: `Check out our IPL Mega Auction squad for ${team.name}! Managed by ${manager?.name || 'N/A'}.`,
          files: [file]
        });
        setSharingTeamId(null);
        return;
      }

      // Download fallback for desktop browsers
      const link = document.createElement('a');
      link.download = fileName;
      link.href = dataUrl;
      link.click();

      setCopiedTeamId(team.id);
      setTimeout(() => setCopiedTeamId(null), 3000);
    } catch (e) {
      console.error('Error generating squad image:', e);
    } finally {
      setSharingTeamId(null);
    }
  };


  useEffect(() => {
    if (id && user?.uid) {
      const unsub = joinAuction(id, user.uid);
      return () => unsub();
    }
  }, [id, user?.uid, joinAuction]);

  useEffect(() => {
    if (!id) return;
    let isMounted = true;

    const fetchSummaryFromPersistentStore = async () => {
      // The live room and squads are already streamed from Firebase RTDB by
      // AuctionContext. Do not issue duplicate Supabase REST reads on the
      // summary page; a bad/expired Supabase project key otherwise produces
      // 401 errors even when the authoritative RTDB data is available.
      if (currentAuction?.id === id) {
        setSummaryLoading(false);
        return;
      }

      // Wait for the RTDB room/team listeners before using the legacy
      // Firestore fallback. This prevents a race with the live room load.
      if (loading) {
        setSummaryLoading(true);
        return;
      }

      setSummaryLoading(true);
      try {
        const roomDoc = await getDoc(doc(db, 'auctions', id));
        if (roomDoc.exists() && isMounted) {
          setDbAuction({ id: roomDoc.id, ...roomDoc.data() });

          const tq = query(collection(db, 'teams'), where('auctionId', '==', id));
          const tSnap = await getDocs(tq);
          if (!tSnap.empty && isMounted) {
            setDbTeams(tSnap.docs.map(d => ({ id: d.id, ...d.data() })));
          }
        }
      } catch (err) {
        console.error('[AuctionSummary] Failed to load legacy Firestore fallback:', err);
      } finally {
        if (isMounted) setSummaryLoading(false);
      }
    };

    fetchSummaryFromPersistentStore();

    return () => { isMounted = false; };
  }, [id, currentAuction?.id, loading]);

  // Read the room's authoritative RTDB team records directly as a summary-page
  // fallback. This avoids showing an empty franchise list if the context's
  // live teams listener has not populated before the completed summary renders.
  useEffect(() => {
    if (!id || !user?.uid) return;
    let cancelled = false;
    const loadRoomTeams = async () => {
      try {
        const prefix = String(id).charAt(0);
        const roomDatabase = prefix === '3'
          ? await ensureServer3Auth()
          : prefix === '2'
            ? await ensureServer2Auth()
            : rtdb;
        const snapshot = await get(ref(roomDatabase, `auctions/${id}/teams`));
        if (cancelled) return;
        if (!snapshot.exists()) {
          setRtdbTeams([]);
          return;
        }
        const teamsValue = snapshot.val();
        const teams = Object.entries(teamsValue || {})
          .filter(([, value]) => value && typeof value === 'object')
          .map(([key, value]) => ({
            id: value.id || key,
            ...value,
            userId: value.userId || key.slice(`${id}_`.length)
          }));
        setRtdbTeams(teams);
        console.info(`[AuctionSummary] Loaded ${teams.length} franchise records from RTDB for room ${id}`);
      } catch (error) {
        console.error('[AuctionSummary] Failed to load RTDB franchise records:', error);
      }
    };
    loadRoomTeams();
    return () => { cancelled = true; };
  }, [id, user?.uid]);

  const activeAuction = currentAuction || dbAuction;
  const winnerRankings = activeAuction?.winnerRankings || activeAuction?.settings?.winnerRankings || [];
  const winnerAnalysisStatus = activeAuction?.winnerAnalysisStatus || activeAuction?.settings?.winnerAnalysisStatus;
  // A non-empty live roomTeams array is not necessarily usable: some listeners
  // can briefly contain incomplete/stale records without franchise IDs. Build
  // the summary from valid franchise records across all available sources,
  // preferring live context data while allowing RTDB/Firestore fallbacks to fill
  // missing fields or franchises.
  const activeTeams = useMemo(() => {
    const sources = [roomTeams, rtdbTeams, dbTeams]
      .filter(Array.isArray)
      .map((source) => source.filter((teamDoc) => teamDoc?.teamId && teamDoc.teamId !== 'NONE'));
    const merged = new Map();
    sources.forEach((source) => {
      source.forEach((teamDoc) => {
        const key = String(teamDoc.teamId);
        const existing = merged.get(key) || {};
        // Higher-priority sources (roomTeams first) retain their values.
        merged.set(key, { ...teamDoc, ...existing });
      });
    });
    return Array.from(merged.values());
  }, [roomTeams, rtdbTeams, dbTeams]);

  // Derived Data
  const allSoldPlayers = useMemo(() => {
    return activeTeams.flatMap(rt => 
      (rt.squad || []).map(s => {
        const pid = typeof s === 'string' ? s : s.id;
        const bidVal = typeof s === 'string' ? 0 : s.bid;
        const teamInfo = TEAMS.find(t => t.id === rt.teamId);
        const pInfo = IPL_PLAYERS.find(p => p.id === pid);
        return { 
          ...pInfo, 
          bidVal, 
          teamName: teamInfo?.name, 
          teamId: rt.teamId, 
          teamColor: teamInfo?.color,
          teamTextColor: teamInfo?.textColor
        };
      }).filter(p => p && p.id)
    ).sort((a, b) => b.bidVal - a.bidVal);
  }, [activeTeams]);

  const topPlayers = allSoldPlayers.slice(0, 5);

  if ((loading && !activeAuction) || (!activeAuction && summaryLoading)) {
    return (
      <div className="h-screen-safe bg-[#050914] text-white flex flex-col items-center justify-center p-8 text-center">
        <div className="w-20 h-20 border-4 border-emerald-400/20 border-t-emerald-400 rounded-full animate-spin mb-8" />
        <h2 className="text-2xl font-black italic tracking-widest uppercase animate-pulse text-gray-400">Loading Summary...</h2>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#050914] text-white font-sans overflow-x-hidden selection:bg-emerald-400 selection:text-[#04110d]">
      
      {/* Premium Background Elements */}
      <div className="fixed inset-0 overflow-hidden pointer-events-none z-0">
        <div className="absolute -top-[10%] -left-[10%] w-[50%] h-[50%] bg-emerald-500/20 blur-[150px] rounded-full" />
        <div className="absolute -bottom-[10%] -right-[10%] w-[50%] h-[50%] bg-blue-600/10 blur-[150px] rounded-full" />
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full h-full bg-[radial-gradient(rgba(255,255,255,0.12)_1px,transparent_1px)] [background-size:12px_12px] opacity-20" />
      </div>

      <div className="relative z-10 w-full max-w-7xl mx-auto px-3 sm:px-4 py-6 sm:py-8 md:py-12">
        
        {/* Header Section */}
        <motion.header 
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          className="mb-6 sm:mb-10 space-y-3 sm:space-y-4"
        >
          {/* Top Bar with Badges + Menu Button */}
          <div className="flex items-center justify-between gap-2 flex-wrap sm:flex-nowrap">
            <div className="flex items-center gap-2 flex-wrap">
              
              <div className="flex items-center gap-1.5 bg-white/5 border border-white/10 px-2.5 py-1 rounded-full shrink-0">
                <span className="text-gray-500 text-[9px] font-black uppercase tracking-widest leading-none">ID:</span>
                <span className="text-emerald-400 font-extrabold tracking-widest text-xs">{id}</span>
              </div>
            </div>

            <button 
              onClick={() => navigate('/')}
              className="px-4 sm:px-7 py-2 sm:py-3 bg-white/5 border border-white/10 rounded-xl sm:rounded-2xl hover:bg-white text-gray-300 hover:text-black font-black uppercase text-[10px] sm:text-xs tracking-wider transition-all flex items-center gap-1.5 sm:gap-2.5 active:scale-95 touch-manipulation shrink-0 ml-auto"
            >
              <Home size={14} className="sm:w-4 sm:h-4" /> Menu
            </button>
          </div>

          {/* Title */}
          <div className="text-center md:text-left pt-1">
            <div className="inline-flex items-center gap-2 rounded-full border border-emerald-300/20 bg-emerald-300/[0.06] px-3 py-1.5 mb-4">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-300 shadow-[0_0_12px_rgba(110,231,183,0.8)]" />
              <span className="text-[9px] sm:text-[10px] font-black uppercase tracking-[0.24em] text-emerald-200">Final results · squad review</span>
            </div>
            <h1 className="text-3xl sm:text-5xl lg:text-7xl font-black tracking-tighter uppercase leading-none drop-shadow-2xl">
              Auction <span className="text-transparent bg-clip-text bg-gradient-to-r from-[#10b981] to-[#34d399]">Complete</span>
            </h1>
            <p className="mt-3 max-w-2xl text-sm sm:text-base text-slate-400 leading-relaxed md:mx-0 mx-auto">
              Every signing tells a story. Review the squads, biggest buys, and final team rankings from your auction.
            </p>
          </div>
        </motion.header>

        {/* Tab Navigation */}
        <div className="mb-6 sm:mb-12">
          <div className="bg-white/5 backdrop-blur-3xl p-1 sm:p-1.5 rounded-2xl sm:rounded-[2rem] border border-white/10 grid grid-cols-2 sm:flex sm:justify-center gap-1 sm:gap-2 max-w-full sm:max-w-max mx-auto">
            {[
              { id: 'squads', label: 'Squads', fullLabel: 'Team Squads', icon: Users },
              { id: 'leaderboard', label: 'Top 5', fullLabel: 'Top Expensive', icon: Trophy },
              { id: 'ai-rankings', label: 'AI Rank', fullLabel: 'AI Team Rankings', icon: Trophy },
              { id: 'franchise-xi', label: 'Franchise XI', fullLabel: "Franchise 11's", icon: LayoutGrid },
            ].map(tab => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`px-2 sm:px-6 md:px-10 py-2.5 sm:py-3.5 md:py-4 rounded-xl sm:rounded-[1.5rem] font-black uppercase text-[9px] sm:text-[10px] tracking-tight sm:tracking-[0.2em] transition-all flex items-center justify-center gap-1.5 sm:gap-3 touch-manipulation w-full sm:w-auto ${
                  activeTab === tab.id 
                    ? 'bg-[#10b981] text-white shadow-2xl' 
                    : 'text-gray-400 hover:text-white hover:bg-white/5'
                }`}
              >
                <tab.icon size={14} className="shrink-0 sm:w-4 sm:h-4" />
                <span className="sm:hidden">{tab.label}</span>
                <span className="hidden sm:inline">{tab.fullLabel}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Content Section */}
        <AnimatePresence mode="wait">
          {activeTab === 'franchise-xi' ? (
            <motion.section
              key="franchise-xi"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              className="max-w-5xl mx-auto space-y-3 sm:space-y-4"
            >
              <div className="mb-6">
                <h2 className="text-2xl sm:text-3xl font-black uppercase tracking-tighter">Franchise Playing XI's</h2>
                <p className="text-[10px] font-bold text-gray-500 uppercase tracking-[0.2em] mt-2">Select a franchise to view its Starting XI and Impact Player</p>
              </div>
              {activeTeams.filter((teamDoc) => teamDoc?.teamId && teamDoc.teamId !== 'NONE').length ? (
                activeTeams.filter((teamDoc) => teamDoc?.teamId && teamDoc.teamId !== 'NONE').map((teamDoc) => {
                  const teamInfo = TEAMS.find((teamItem) => teamItem.id === teamDoc.teamId);
                  const savedXI = teamDoc.playingXI || {};
                  const starters = Array.isArray(savedXI.startingXI) ? savedXI.startingXI : [];
                  const chasingEntry = savedXI.impactPlayerChasing || savedXI.impactPlayer;
                  const defendingEntry = savedXI.impactPlayerDefending || savedXI.impactPlayer;
                  const isExpanded = expandedFranchiseXI === teamDoc.teamId;
                  const resolveXIPlayer = (entry) => {
                    const playerId = typeof entry === 'string' ? entry : entry?.id;
                    return (playerId ? IPL_PLAYERS.find((player) => player.id === playerId) : null) || (typeof entry === 'object' ? entry : null);
                  };
                  const startingPlayers = starters.map(resolveXIPlayer).filter(Boolean);
                  const chasingImpactPlayer = resolveXIPlayer(chasingEntry);
                  const defendingImpactPlayer = resolveXIPlayer(defendingEntry);
                  const hasSavedXI = startingPlayers.length === 11 && Boolean(chasingImpactPlayer) && Boolean(defendingImpactPlayer);
                  return (
                    <div key={teamDoc.id || teamDoc.teamId} className="bg-white/[0.03] border border-white/10 rounded-2xl overflow-hidden">
                      <button
                        type="button"
                        onClick={() => setExpandedFranchiseXI(isExpanded ? null : teamDoc.teamId)}
                        aria-expanded={isExpanded}
                        className="w-full flex items-center justify-between gap-3 p-4 sm:p-5 text-left hover:bg-white/[0.04] transition-colors"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          {teamInfo?.logo && <img src={teamInfo.logo} alt="" className="w-11 h-11 object-contain shrink-0" />}
                          <div className="min-w-0">
                            <h3 className="font-black uppercase truncate">{teamDoc.teamId || teamInfo?.id}</h3>
                            <p className="text-[10px] text-gray-500 uppercase tracking-wider">{teamDoc.disqualified ? 'Disqualified' : 'View Playing XI'}</p>
                          </div>
                        </div>
                        <div className="flex items-center gap-3 shrink-0">
                          {savedXI.autoSelected && (
                            <span className="rounded-full border border-amber-300/30 bg-amber-300/10 px-2.5 py-1 text-[8px] sm:text-[9px] font-black uppercase tracking-wider text-amber-200">
                              Automatically selected
                            </span>
                          )}
                          <ChevronDown size={18} className={`text-gray-400 transition-transform ${isExpanded ? 'rotate-180' : ''}`} />
                        </div>
                      </button>
                      <AnimatePresence initial={false}>
                        {isExpanded && (
                          <motion.div
                            initial={{ height: 0, opacity: 0 }}
                            animate={{ height: 'auto', opacity: 1 }}
                            exit={{ height: 0, opacity: 0 }}
                            className="overflow-hidden"
                          >
                            <div className="border-t border-white/10 p-4 sm:p-5">
                              {hasSavedXI ? (
                                <>
                                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                                    {startingPlayers.map((player, index) => (
                                      <div key={player.id || index} className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.035] p-3">
                                        <span className="w-6 h-6 shrink-0 rounded-lg bg-emerald-400/10 text-emerald-300 flex items-center justify-center text-[10px] font-black">{index + 1}</span>
                                        {player.image && <img src={player.image} alt="" className="w-10 h-10 rounded-lg object-cover bg-white/5" />}
                                        <div className="min-w-0">
                                          <p className="text-sm font-bold truncate">{player.name || 'Player'}</p>
                                          <p className="text-[9px] text-gray-500 uppercase">{player.role || 'Player'}</p>
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                  <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
                                    {[
                                      { label: 'Impact Player (Chasing)', player: chasingImpactPlayer },
                                      { label: 'Impact Player (Defending)', player: defendingImpactPlayer }
                                    ].map((impact) => (
                                      <div key={impact.label} className="rounded-xl border border-blue-400/25 bg-blue-400/[0.07] p-3 flex items-center gap-3">
                                        {impact.player.image && <img src={impact.player.image} alt="" className="w-10 h-10 rounded-lg object-cover bg-white/5" />}
                                        <div>
                                          <p className="text-[9px] font-black uppercase tracking-wider text-blue-300">{impact.label}</p>
                                          <p className="text-sm font-bold">{impact.player.name || 'Player'}</p>
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                </>
                              ) : (
                                <p className="text-sm text-gray-400">Playing XI has not been saved for this franchise.</p>
                              )}
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  );
                })
              ) : (
                <div className="bg-white/[0.03] border border-white/10 rounded-2xl p-6 text-sm text-gray-400">
                  No participating franchises were found for this auction room.
                </div>
              )}
            </motion.section>
          ) : activeTab === 'leaderboard' ? (
            <motion.section
              key="leaderboard"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 1.05 }}
              className="max-w-4xl mx-auto space-y-4 sm:space-y-6"
            >
              <div className="flex items-center gap-4 sm:gap-6 mb-6 sm:mb-10">
               
                <div>
                  <h2 className="text-2xl sm:text-3xl font-black uppercase tracking-tighter">Leaderboard</h2>
                  <p className="text-[9px] sm:text-[10px] font-bold text-gray-500 uppercase tracking-[0.2em] sm:tracking-[0.3em]">The Most Expensive Signings</p>
                </div>
              </div>

              <div className="space-y-3 sm:space-y-4">
                {topPlayers.map((player, idx) => (
                  <motion.div
                    initial={{ opacity: 0, x: -30 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: idx * 0.08 }}
                    key={player.id}
                    className="group relative bg-white/[0.03] border border-emerald-300/10 p-3.5 sm:p-6 rounded-2xl sm:rounded-[2rem] transition-all bg-[#08111d]/65 hover:bg-[#0c1a28] hover:border-emerald-300/25 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4 sm:gap-6"
                  >
                    <div className="flex items-center gap-3 sm:gap-8">
                      <span className="text-2xl sm:text-5xl font-black text-white/10 group-hover:text-emerald-400/20 transition-colors shrink-0">#{idx + 1}</span>
                      <div className="w-12 h-12 sm:w-20 sm:h-20 bg-black/40 border border-white/10 rounded-xl sm:rounded-2xl overflow-hidden group-hover:scale-105 transition-transform duration-500 p-1 sm:p-2 shrink-0">
                        <img 
                          src={player.image} 
                          alt={player.name}
                          decoding="async"
                          loading="lazy"
                          onError={(e) => {
                            e.target.onerror = null;
                            e.target.src = 'https://api.dicebear.com/7.x/initials/svg?seed=' + encodeURIComponent(player.name || 'Player');
                          }}
                          className="w-full h-full object-cover filter drop-shadow-2xl" 
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 mb-0.5 sm:mb-1">
                          <h3 className="text-base sm:text-2xl font-black uppercase tracking-tight italic leading-none truncate">{player.name}</h3>
                          {player.country !== 'IND' && <Wifi size={12} className="text-purple-400 rotate-90 shrink-0" />}
                        </div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <div className={`px-1.5 py-0.5 rounded text-[7px] sm:text-[8px] font-black uppercase shrink-0 ${player.teamColor} ${player.teamTextColor}`}>
                            {player.teamId}
                          </div>
                          <p className="text-[8px] sm:text-[10px] font-black text-gray-500 uppercase tracking-widest truncate">
                            {player.role} • {player.teamName}
                          </p>
                        </div>
                      </div>
                    </div>
                    <div className="text-left sm:text-right border-t sm:border-t-0 pt-2 sm:pt-0 border-white/5 flex sm:block items-center justify-between">
                      <p className="text-[9px] font-black text-gray-500 uppercase tracking-widest sm:hidden">Winning Bid</p>
                      <div className="text-2xl sm:text-4xl font-black text-emerald-300 tracking-tighter">
                        ₹{player.bidVal.toFixed(2)}<span className="text-xs ml-1 font-bold not-italic text-gray-500">Cr</span>
                      </div>
                    </div>
                  </motion.div>
                ))}
              </div>
            </motion.section>
          ) : activeTab === 'ai-rankings' ? (
            <motion.section key="ai-rankings" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="max-w-4xl mx-auto space-y-4">
              <div className="mb-6">
                <h2 className="text-2xl sm:text-3xl font-black uppercase tracking-tighter">AI Franchise Rankings</h2>
                <p className="text-[10px] font-bold text-gray-500 uppercase tracking-[0.2em] mt-2">Playing XI + Impact Player, with full-squad depth as a tiebreaker</p>
              </div>
              {Array.isArray(winnerRankings) && winnerRankings.length ? (
                [...winnerRankings].sort((a, b) => a.rank - b.rank).map((entry) => {
                  const teamInfo = TEAMS.find((t) => t.id === entry.franchiseId);
                  return <div key={entry.franchiseId} className="bg-white/[0.03] border border-white/10 rounded-2xl p-4 sm:p-6">
                    <div className="flex items-start gap-4">
                      <div className={`w-12 h-12 shrink-0 rounded-xl border flex items-center justify-center text-[10px] sm:text-xs font-black text-center ${entry.disqualified ? 'bg-red-500/10 border-red-500/30 text-red-300' : 'bg-emerald-400/10 border-emerald-400/20 text-emerald-300'}`}>{entry.disqualified ? 'DQ' : `#${entry.rank}`}</div>
                      <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="font-black uppercase">{teamInfo?.name || entry.franchiseId}</h3>
                          {entry.disqualified ? <span className="text-xs font-black text-red-300">DISQUALIFIED</span> : entry.score != null && Number.isFinite(Number(entry.score)) && <span className="text-xs font-black text-emerald-200">{entry.score}/100</span>}
                        </div>
                        <p className="text-sm text-gray-300 mt-2">{entry.summary || 'AI squad assessment'}</p>
                        {entry.evidenceConfidence && (
                          <div className="mt-3 flex flex-wrap items-center gap-2">
                            <span className="text-[9px] font-black uppercase tracking-wider text-gray-500">Evidence confidence</span>
                            <span className={`rounded-full border px-2.5 py-1 text-[9px] font-black uppercase tracking-wider ${
                              entry.evidenceConfidence === 'high' ? 'border-emerald-300/30 bg-emerald-300/10 text-emerald-200' :
                              entry.evidenceConfidence === 'medium' ? 'border-amber-300/30 bg-amber-300/10 text-amber-200' :
                              'border-rose-300/30 bg-rose-300/10 text-rose-200'
                            }`}>{entry.evidenceConfidence}</span>
                          </div>
                        )}
                        {entry.categoryScores && (
                          <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
                            {[
                              ['Batting', entry.categoryScores.batting],
                              ['Bowling', entry.categoryScores.bowling],
                              ['Balance', entry.categoryScores.balance],
                              ['Depth', entry.categoryScores.depth],
                              ['Recent form', entry.categoryScores.recentForm]
                            ].filter(([, value]) => Number.isFinite(Number(value))).map(([label, value]) => (
                              <div key={label}>
                                <div className="flex justify-between text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-1">
                                  <span>{label}</span><span>{Number(value)}/100</span>
                                </div>
                                <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                                  <div className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-cyan-300" style={{ width: `${Math.max(0, Math.min(100, Number(value)))}%` }} />
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                        {entry.strengths?.length > 0 && <p className="text-xs text-emerald-300 mt-3"><strong>Strengths:</strong> {entry.strengths.join(' · ')}</p>}
                        {entry.risks?.length > 0 && <p className="text-xs text-amber-300 mt-2"><strong>Risks:</strong> {entry.risks.join(' · ')}</p>}
                      </div>
                    </div>
                  </div>;
                })
              ) : (
                <div className="bg-white/[0.03] border border-white/10 rounded-2xl p-6 text-sm text-gray-400">
                  {winnerAnalysisStatus === 'analyzing' ? 'AI analysis is in progress. Rankings will appear here when ready.' : winnerAnalysisStatus === 'failed' ? 'AI analysis failed. The host should check the server configuration.' : 'No AI rankings are saved for this auction yet.'}
                </div>
              )}
            </motion.section>
          ) : (
            <motion.section
              key="squads"
              initial={{ opacity: 0, y: 30 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -30 }}
              className="max-w-5xl mx-auto space-y-3 sm:space-y-4"
            >
              {TEAMS.map((t, idx) => {
                const teamDoc = activeTeams.find(doc => doc.teamId === t.id);
                const manager = activeAuction?.players?.find(p => p.team === t.id);
                const isExpanded = expandedTeam === t.id;
                
                const squad = (teamDoc?.squad || []).map(s => {
                  const pid = typeof s === 'string' ? s : s.id;
                  const bid = typeof s === 'string' ? 0 : s.bid;
                  return { ...IPL_PLAYERS.find(p => p.id === pid), bid };
                });

                if (squad.length === 0) return null;

                const osCount = squad.filter(p => p.country !== 'IND').length;
                const totalBudget = activeAuction?.settings?.budget || 120;
                const totalSpent = totalBudget - (teamDoc?.budgetRemaining || totalBudget);

                return (
                  <div key={t.id} className="group flex flex-col gap-2">
                    {/* Team Accordion Toggle */}
                    <button
                      onClick={() => setExpandedTeam(isExpanded ? null : t.id)}
                      className={`w-full flex flex-col sm:flex-row items-stretch sm:items-center justify-between p-4 sm:p-6 rounded-2xl sm:rounded-[2.5rem] bg-[#08111d] border transition-all duration-300 relative overflow-hidden group active:scale-[0.99] touch-manipulation gap-4 ${
                        isExpanded ? 'border-emerald-400/50 bg-white/5 shadow-2xl' : 'border-white/5 hover:border-white/10'
                      }`}
                    >
                      {/* Massive Background Logo */}
                      <div className="absolute -right-8 -bottom-8 w-40 sm:w-64 h-40 sm:h-64 opacity-[0.03] group-hover:opacity-[0.05] transition-opacity pointer-events-none grayscale">
                         <img src={t.logo} alt={`${t.name} Watermark Logo`} decoding="async" loading="lazy" className="w-full h-full object-contain" />
                      </div>

                      <div className="flex items-center gap-3 sm:gap-6 relative z-10">
                        <div className="w-12 h-12 sm:w-16 sm:h-16 rounded-xl sm:rounded-2xl bg-white/5 border border-white/10 p-1.5 sm:p-2 flex items-center justify-center shadow-2xl shrink-0">
                           <img src={t.logo} alt={`${t.name} Logo`} decoding="async" loading="lazy" className="w-full h-full object-contain" />
                        </div>
                        <div className="text-left min-w-0">
                          <h3 className="text-lg sm:text-2xl font-black uppercase tracking-tighter group-hover:text-emerald-400 transition-colors truncate">{t.name}</h3>
                          <p className="text-[9px] sm:text-[10px] font-black text-gray-500 uppercase tracking-[0.2em] sm:tracking-[0.4em] leading-none mt-1 truncate">Managed by {manager?.name || 'N/A'}</p>
                        </div>
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-3 sm:gap-8 relative z-10 border-t sm:border-t-0 pt-3 sm:pt-0 border-white/5">
                        {/* Summary Stats */}
                        <div className="flex items-center gap-4 sm:gap-6 md:gap-12 text-left sm:text-right sm:border-r border-white/5 sm:pr-6 md:pr-12">
                          <div className="shrink-0">
                            <span className="block text-[7px] sm:text-[8px] font-black text-blue-500 uppercase tracking-widest mb-0.5">Players</span>
                            <span className="text-xs sm:text-lg font-black">{squad.length}</span>
                          </div>
                          <div className="shrink-0">
                            <span className="block text-[7px] sm:text-[8px] font-black text-purple-500 uppercase tracking-widest mb-0.5">Overseas</span>
                            <span className="text-xs sm:text-lg font-black">{osCount}</span>
                          </div>
                          <div className="shrink-0">
                            <span className="block text-[7px] sm:text-[8px] font-black text-emerald-400 uppercase tracking-widest mb-0.5">Spent</span>
                            <span className="text-xs sm:text-lg font-black">₹{totalSpent.toFixed(1)}Cr</span>
                          </div>
                        </div>

                        <div className={`w-9 h-9 sm:w-12 sm:h-12 rounded-xl sm:rounded-2xl bg-white/5 flex items-center justify-center transition-transform duration-300 shrink-0 ${isExpanded ? 'rotate-180 bg-emerald-500 text-white' : 'text-gray-500'}`}>
                          <ChevronDown size={20} />
                        </div>
                      </div>
                    </button>

                    {/* Squad Content */}
                    <AnimatePresence>
                      {isExpanded && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: 'auto', opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          className="overflow-hidden px-2 sm:px-4 md:px-8 mb-4"
                        >
                          <div 
                             ref={el => teamCardRefs.current[t.id] = el}
                             className="bg-[#07111d] border-x border-b border-white/10 rounded-b-2xl sm:rounded-b-[3rem] p-4 sm:p-8 space-y-6 sm:space-y-12 relative overflow-hidden"
                          >
                             {/* Watermark Logo for Exported Image */}
                             <div className="absolute right-4 top-4 w-32 h-32 opacity-5 pointer-events-none grayscale">
                                <img src={t.logo} alt={`${t.name} Logo Watermark`} className="w-full h-full object-contain" />
                             </div>

                             {/* View Mode Toggle */}
                             <div className="flex justify-end relative z-10 mb-4 sm:mb-8">
                               <div className="bg-white/5 border border-white/10 p-1 rounded-xl flex items-center gap-1">
                                 <button 
                                   onClick={() => setSquadViewMode('grid')} 
                                   className={`px-3 sm:px-4 py-1.5 rounded-lg text-[9px] sm:text-[10px] font-black uppercase tracking-[0.2em] transition-all ${squadViewMode === 'grid' ? 'bg-emerald-300 text-[#04120f] shadow-lg shadow-emerald-300/20' : 'text-gray-400 hover:text-white'}`}
                                 >
                                   List
                                 </button>
                                 <button 
                                   onClick={() => setSquadViewMode('card')} 
                                   className={`px-3 sm:px-4 py-1.5 rounded-lg text-[9px] sm:text-[10px] font-black uppercase tracking-[0.2em] transition-all ${squadViewMode === 'card' ? 'bg-emerald-300 text-[#04120f] shadow-lg shadow-emerald-300/20' : 'text-gray-400 hover:text-white'}`}
                                 >
                                   Cards
                                 </button>
                               </div>
                             </div>

                             {['Batsman', 'Wicket-Keeper', 'All-Rounder', 'Bowler'].map(role => {
                              const rolePlayers = squad.filter(p => p.role === role);
                              if (rolePlayers.length === 0) return null;

                              return (
                                <div key={role} className="space-y-3 sm:space-y-6 relative z-10">
                                  <div className="flex items-center gap-3 sm:gap-4">
                                    <h4 className="text-[9px] sm:text-[10px] font-black text-emerald-400 uppercase tracking-[0.2em] sm:tracking-[0.4em]">{role}s</h4>
                                    <div className="flex-1 h-px bg-emerald-400/20" />
                                    <span className="text-[9px] sm:text-[10px] font-black text-gray-600">{rolePlayers.length} Members</span>
                                  </div>
                                  
                                  <div className={`grid ${squadViewMode === 'card' ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-2 gap-4 sm:gap-6' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 sm:gap-4'}`}>
                                    {rolePlayers.map((p, pidx) => (
                                      <motion.div 
                                        initial={{ opacity: 0, y: 10 }}
                                        animate={{ opacity: 1, y: 0 }}
                                        transition={{ delay: pidx * 0.04 }}
                                        key={p.id} 
                                        className={squadViewMode === 'card' 
                                          ? "bg-gradient-to-br from-[#1a1b26] to-[#08111f] border border-white/10 p-4 sm:p-6 rounded-[2rem] flex flex-col justify-between group/p relative overflow-hidden transition-all hover:border-emerald-400/30 hover:shadow-2xl hover:shadow-emerald-400/10"
                                          : "bg-white/5 border border-white/10 p-2.5 sm:p-4 rounded-2xl sm:rounded-3xl flex items-center justify-between group/p hover:bg-white/10 transition-all"
                                        }
                                      >
                                        {squadViewMode === 'card' ? (
                                           <>
                                             <div className="absolute top-0 right-0 w-32 h-32 bg-emerald-400/10 blur-3xl rounded-full pointer-events-none opacity-0 group-hover/p:opacity-100 transition-opacity" />
                                             <div className="flex items-start justify-between relative z-10 mb-4">
                                                <div className="flex items-center gap-4 min-w-0">
                                                  <div className="w-16 h-16 sm:w-20 sm:h-20 bg-black/40 border border-white/10 rounded-2xl p-1 shrink-0 overflow-hidden">
                                                    <img 
                                                      src={p.image} 
                                                      alt={p.name}
                                                      decoding="async"
                                                      loading="lazy"
                                                      onError={(e) => {
                                                        e.target.onerror = null;
                                                        e.target.src = 'https://api.dicebear.com/7.x/initials/svg?seed=' + encodeURIComponent(p.name || 'Player');
                                                      }}
                                                      className="w-full h-full object-cover" 
                                                    />
                                                  </div>
                                                  <div className="min-w-0">
                                                    <h5 className="text-sm sm:text-lg font-black uppercase tracking-tight truncate">{p.name}</h5>
                                                    <div className="flex items-center gap-2 mt-1">
                                                      <span className="text-[9px] sm:text-[10px] font-black text-gray-400 uppercase tracking-widest">{p.type}</span>
                                                      {p.country !== 'IND' && <Wifi size={12} className="text-purple-400 rotate-90 shrink-0" />}
                                                    </div>
                                                  </div>
                                                </div>
                                             </div>
                                             <div className="relative z-10 pt-4 border-t border-white/5 flex items-center justify-between">
                                                <div className="text-[10px] font-black text-gray-500 uppercase tracking-widest">Acquired For</div>
                                                <div className="text-base sm:text-lg font-black text-green-500">₹{p.bid.toFixed(2)}Cr</div>
                                             </div>
                                           </>
                                        ) : (
                                           <>
                                             <div className="flex items-center gap-3 min-w-0">
                                               <div className="w-10 h-10 sm:w-12 sm:h-12 bg-black/40 border border-white/10 rounded-xl p-1 shrink-0 overflow-hidden">
                                                 <img 
                                                   src={p.image} 
                                                   alt={p.name}
                                                   decoding="async"
                                                   loading="lazy"
                                                   onError={(e) => {
                                                     e.target.onerror = null;
                                                     e.target.src = 'https://api.dicebear.com/7.x/initials/svg?seed=' + encodeURIComponent(p.name || 'Player');
                                                   }}
                                                   className="w-full h-full object-cover" 
                                                 />
                                               </div>
                                               <div className="overflow-hidden min-w-0">
                                                 <h5 className="text-[11px] sm:text-[12px] font-black uppercase tracking-tight truncate">{p.name}</h5>
                                                 <div className="flex items-center gap-1.5">
                                                   <span className="text-[8px] font-black text-gray-500 uppercase tracking-widest">{p.type}</span>
                                                   {p.country !== 'IND' && <Wifi size={10} className="text-purple-400 rotate-90 shrink-0" />}
                                                 </div>
                                               </div>
                                             </div>
                                             <div className="text-right shrink-0">
                                               <div className="text-[13px] sm:text-[14px] font-black text-green-500">₹{p.bid.toFixed(2)}Cr</div>
                                             </div>
                                           </>
                                        )}
                                      </motion.div>
                                    ))}
                                  </div>
                                </div>
                              );
                            })}

                            {/* Summary Footer for Team */}
                            <div className="pt-4 sm:pt-8 border-t border-white/5 flex flex-col md:flex-row items-center justify-between gap-4 opacity-70 hover:opacity-100 transition-opacity relative z-10">
                               <div className="flex items-center gap-3">
                                  <LayoutGrid size={14} className="text-gray-600" />
                                  <p className="text-[8px] sm:text-[9px] font-black text-gray-600 uppercase tracking-[0.3em] sm:tracking-[0.5em]">Composition Verified by Arena Engine</p>
                               </div>
                               <div className="flex gap-4">
                                  <button 
                                     onClick={() => handleShareSquadImage(t, squad, manager)}
                                     disabled={sharingTeamId === t.id}
                                     className="flex items-center gap-2 text-[9px] font-black uppercase text-gray-400 hover:text-emerald-400 transition-colors touch-manipulation cursor-pointer active:scale-95 disabled:opacity-50"
                                  >
                                     {sharingTeamId === t.id ? (
                                       <span className="text-emerald-300 flex items-center gap-1.5"><Loader2 size={12} className="animate-spin" /> Generating Poster...</span>
                                     ) : copiedTeamId === t.id ? (
                                       <span className="text-green-500 flex items-center gap-1.5"><CheckCircle2 size={12} /> Image Downloaded!</span>
                                     ) : (
                                       <><Share2 size={12} /> Share Squad Image</>
                                     )}
                                  </button>
                               </div>
                            </div>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                );
              })}
            </motion.section>
          )}
        </AnimatePresence>

    

      </div>
    </div>
  );
};

export default AuctionSummary;
