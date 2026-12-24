// Modified from the upstream project by saiprasad00700.
import React, { createContext, useContext, useState, useCallback, useEffect } from 'react';
import { db, getServerTime, isServerTimeSynced, rtdb, server2Rtdb, ensureServer2Auth, server3Rtdb, ensureServer3Auth } from '../lib/firebase';
import { supabase } from '../lib/supabase';
import { trackAnalyticsEvent } from '../lib/insights';
import { reportGuardianError } from '../lib/guardian';
import { IPL_PLAYERS } from '../data/miniAuction2027Catalogue';
import { IPL_2026_RETAINED_BY_FRANCHISE, IPL_2026_RETAINED_PURSE_LEFT_CRORE, normalizePlayerName } from '../data/miniAuction2026Retentions';
import { getMiniAuctionEligiblePlayerIndices } from '../lib/miniAuctionRules';
import { evaluateBotBid } from '../lib/botEngine';
import { 
  ref, 
  set, 
  get, 
  remove,
  update as updateRtdb, 
  onValue, 
  onDisconnect,
  runTransaction as runTransactionRtdb,
  push,
  serverTimestamp as serverTimestampRtdb,
  query as queryRtdb,
  limitToLast,
  goOnline,
  goOffline
} from 'firebase/database';
import { 
  doc, 
  onSnapshot, 
  updateDoc, 
  getDoc,
  getDocs,
  setDoc,
  addDoc,
  arrayUnion,
  arrayRemove,
  collection,
  runTransaction,
  deleteDoc,
  query,
  where,
  orderBy,
  serverTimestamp,
  increment,
  writeBatch
} from 'firebase/firestore';
import { useAuth } from './AuthContext';
import { useQuota } from './QuotaContext';
import { useConnectionAlert } from './ConnectionAlertContext';
import { shouldReportConnectionTrouble } from '../lib/connectionAlerts';
import { DEFAULT_BID_TIMER_SECONDS, MEGA_OVERSEAS_LIMIT, getNextBidAmount, squadContainsPlayer } from '../lib/auctionRules';
import { autoSelectBestXI, PLAYING_XI_DEADLINE_MS, validatePlayingXIOptions, RETENTION_DECISION_MS, RETENTION_CARDS_PER_FRANCHISE, canUseRetentionCard } from '../lib/auctionWinnerRules';


const getMiniAuctionRetainedSquad = (teamId) => {
  const names = IPL_2026_RETAINED_BY_FRANCHISE[teamId] || [];
  const matched = names.map((name) => {
    const normalized = normalizePlayerName(name);
    let player = IPL_PLAYERS.find((p) => normalizePlayerName(p.name) === normalized);
    // Known source spelling variants; deliberately avoid fuzzy matching to prevent
    // assigning the wrong cricketer to a franchise.
    const aliases = {
      "syedkhaleelahmed": "khaleelahmed",
      "mohammadsiraj": "mohammedsiraj",
      "rajangadbawa": "rajbawa",
      "harnoorpannu": "harnoorsingh",
      "mohammedshami": "mdshami",
      "auqibdar": "auqibnabi",
      "lungisaningidi": "lungingidi",
      "gurnoorsinghbrar": "gurnoorbrar",
      "mohdarshadkhan": "arshadkhan",
      "rsaikishore": "saikishore",
      "digveshrathi": "digveshsinghrathi",
      "mitchellmarsh": "mitchmarsh",
      "mitchellsantner": "mitchsantner",
      "vyshakvijaykumar": "vijaykumarvyshak",
      "yashrajpunja": "yashpunja",
      "tnatarajan": "thangarasunatarajan",
      "smaranravichandran": "ravichandransmaran"
    };
    if (!player && aliases[normalized]) player = IPL_PLAYERS.find((p) => normalizePlayerName(p.name) === aliases[normalized]);
    return player ? { id: player.id, bid: 0, retained: true } : null;
  }).filter(Boolean);
  return matched;
};

// Canonical retained-roster + purse seed used by every Mini Auction team creation
// and franchise-switch path. Fail closed when even one retained player cannot map.
const getMiniAuctionTeamSeed = (teamId) => {
  const retainedNames = IPL_2026_RETAINED_BY_FRANCHISE[teamId] || [];
  const squad = getMiniAuctionRetainedSquad(teamId);
  const purseLeft = IPL_2026_RETAINED_PURSE_LEFT_CRORE[teamId];
  if (!teamId || !retainedNames.length || squad.length !== retainedNames.length || !Number.isFinite(purseLeft) || purseLeft < 0 || purseLeft > 130) {
    throw new Error(`Mini Auction retained roster/purse mapping is incomplete for ${teamId || 'unknown franchise'} (${squad.length}/${retainedNames.length} mapped).`);
  }
  return { budgetRemaining: purseLeft, spent: 130 - purseLeft, squad, retentionCardsRemaining: 0 };
};

const TEAMS = [
  { id: 'MI', name: 'Mumbai Indians', color: 'bg-blue-600' },
  { id: 'CSK', name: 'Chennai Super Kings', color: 'bg-yellow-400 text-black' },
  { id: 'RCB', name: 'Royal Challengers Bengaluru', color: 'bg-red-600' },
  { id: 'KKR', name: 'Kolkata Knight Riders', color: 'bg-purple-800' },
  { id: 'DC', name: 'Delhi Capitals', color: 'bg-blue-500' },
  { id: 'PBKS', name: 'Punjab Kings', color: 'bg-red-500' },
  { id: 'RR', name: 'Rajasthan Royals', color: 'bg-pink-600' },
  { id: 'SRH', name: 'Sunrisers Hyderabad', color: 'bg-orange-500' },
  { id: 'GT', name: 'Gujarat Titans', color: 'bg-slate-700' },
  { id: 'LSG', name: 'Lucknow Super Giants', color: 'bg-pink-800' },
];

// Room-to-database routing. New room codes beginning with 2 are allocated to Server 2.
const ROOM_SERVER_KEY_PREFIX = 'ssauction:room-server:';
const roomServerMap = new Map();
const rememberRoomServer = (roomId, serverId) => {
  roomServerMap.set(String(roomId), String(serverId));
  try { if (typeof window !== 'undefined') window.localStorage.setItem(ROOM_SERVER_KEY_PREFIX + roomId, String(serverId)); } catch (e) {}
};
const getRoomServerId = (roomId) => {
  const key = String(roomId || '');
  if (roomServerMap.has(key)) return roomServerMap.get(key);
  try {
    const saved = typeof window !== 'undefined' ? window.localStorage.getItem(ROOM_SERVER_KEY_PREFIX + key) : null;
    if (saved === '1' || saved === '2' || saved === '3') { roomServerMap.set(key, saved); return saved; }
  } catch (e) {}
  return key.startsWith('3') ? '3' : key.startsWith('2') ? '2' : '1';
};
const getRoomDatabase = (roomId) => {
  const serverId = getRoomServerId(roomId);
  return serverId === '3' ? server3Rtdb : serverId === '2' ? server2Rtdb : rtdb;
};

const AuctionContext = createContext();

export const useAuction = () => useContext(AuctionContext);

const shuffleArray = (array) => {
  const shuffled = [...array];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
};

export const AuctionProvider = ({ children }) => {
  const { user } = useAuth();
  const { handleFirebaseError } = useQuota();
  const { reportConnectionTrouble, clearConnectionAlert } = useConnectionAlert();
  const [currentAuction, setCurrentAuction] = useState(null);
  const [team, setTeam] = useState(null);
  const [roomTeams, setRoomTeams] = useState([]);
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(false);
  const endingPlayerRef = React.useRef(false);


  // Server-authoritative time using Firebase RTDB offset.
  // getServerTime() returns Date.now() + serverOffset, synced across all clients.
  const getSyncedTime = useCallback(() => {
    const database = currentAuction?.id ? getRoomDatabase(currentAuction.id) : rtdb;
    return getServerTime(database);
  }, [currentAuction?.id]);

  // RTM actions can be clicked immediately after a room reconnects. Wait briefly
  // for Firebase's server-time metadata instead of rejecting the user's click
  // during the short connection/sync window.
  const ensureServerTimeSync = useCallback(async () => {
    const database = currentAuction?.id ? getRoomDatabase(currentAuction.id) : rtdb;
    if (isServerTimeSynced(database)) return;
    try { goOnline(database); } catch (e) {}
    await new Promise((resolve) => {
      let attempts = 0;
      const retry = setInterval(() => {
        attempts += 1;
        if (isServerTimeSynced(database) || attempts >= 50) {
          clearInterval(retry);
          resolve();
        }
      }, 100);
    });
    if (!isServerTimeSynced(database)) {
      throw new Error('Auction server time is still connecting. Please try again in a moment.');
    }
  }, [currentAuction?.id]);

  // Create a new room in DB (RTDB + Supabase index, zero Firestore load)
  const createRoom = useCallback(async (roomId, userId, playerDetails, auctionType = 'mega', isPublic = true) => {
    const roomServerId = String(roomId).startsWith('3') ? '3' : String(roomId).startsWith('2') ? '2' : '1';
    if (roomServerId === '3') await ensureServer3Auth();
    else if (roomServerId === '2') await ensureServer2Auth();
    rememberRoomServer(roomId, roomServerId);
    const roomDatabase = getRoomDatabase(roomId);
    // Explicitly connect RTDB WebSocket for room creation
    try { goOnline(roomDatabase); } catch (e) {}

    const teamDetails = TEAMS.find(t => t.id === playerDetails.team);
    
    // Mode-specific configurations
    const isSprint5 = auctionType === 'sprint5';
    const isSprint11 = auctionType === 'sprint11';
    const isMiniAuction = auctionType === 'mini';
    
    const budget = isSprint5 ? 60.0 : isSprint11 ? 90.0 : isMiniAuction ? 130.0 : 120.0;
    const squadLimit = isSprint5 ? 5 : isSprint11 ? 11 : 25;
    const overseasLimit = isMiniAuction ? 8 : isSprint5 ? 2 : isSprint11 ? 4 : MEGA_OVERSEAS_LIMIT;
    // Fail closed rather than silently creating a franchise with missing retained players.
    // The source list is official IPL 2027 retention data; every listed name must map
    // to one canonical catalogue player before the room is created.
    const miniRetainedSquad = isMiniAuction ? getMiniAuctionRetainedSquad(playerDetails.team) : [];
    if (isMiniAuction) {
      const expectedRetainedCount = (IPL_2026_RETAINED_BY_FRANCHISE[playerDetails.team] || []).length;
      if (!playerDetails.team || expectedRetainedCount === 0 || miniRetainedSquad.length !== expectedRetainedCount) {
        throw new Error(`Mini Auction retention data is incomplete for ${playerDetails.team || 'this franchise'} (${miniRetainedSquad.length}/${expectedRetainedCount} matched). Room creation stopped to protect roster and purse integrity.`);
      }
      const purseLeft = IPL_2026_RETAINED_PURSE_LEFT_CRORE[playerDetails.team];
      if (!Number.isFinite(purseLeft) || purseLeft < 0 || purseLeft > budget) {
        throw new Error(`Invalid official Mini Auction purse baseline for ${playerDetails.team}.`);
      }
    }

    // Claim the room atomically first. A duplicate code must never overwrite an existing auction.
    const rtdbRoomRef = ref(roomDatabase, `auctions/${roomId}/room`);
    const initialRoomData = {
      hostId: userId, hostName: playerDetails.name, status: 'waiting', auctionType,
      isPublic: !!isPublic, lastActivityAt: Date.now(), squadLimit, overseasLimit,
      players: [{ id: userId, name: playerDetails.name, team: playerDetails.team,
        teamName: teamDetails?.name || 'Unknown', isHost: true }],
      bannedPlayers: [], settings: { bidTimer: DEFAULT_BID_TIMER_SECONDS, budget }
    };
    const roomClaim = await runTransactionRtdb(rtdbRoomRef, (currentRoom) => {
      if (currentRoom) return;
      return initialRoomData;
    });
    if (!roomClaim.committed) throw new Error('This room code is already in use. Please create a new room.');

    const liveRef = ref(roomDatabase, `auctions/${roomId}/live`);
    const hostPresenceRef = ref(roomDatabase, `auctions/${roomId}/presence/${userId}`);
    const publicRoomRef = ref(roomDatabase, `publicRooms/${roomId}`);
    const rtdbTeamRef = ref(roomDatabase, `auctions/${roomId}/teams/${roomId}_${userId}`);
    try {
      await set(liveRef, { status: 'waiting' });
      await set(hostPresenceRef, { online: true, lastSeen: serverTimestampRtdb() });
      if (isPublic) await set(publicRoomRef, { roomId, hostId: userId, hostName: playerDetails.name || 'Auction host', status: 'waiting', auctionType, createdAt: Date.now() });
      if (playerDetails.team) {
        const miniSeed = isMiniAuction ? getMiniAuctionTeamSeed(playerDetails.team) : null;
        await set(rtdbTeamRef, {
          auctionId: roomId, userId, teamId: playerDetails.team, teamName: teamDetails?.name || 'Unknown',
          budgetRemaining: miniSeed ? miniSeed.budgetRemaining : budget,
          spent: miniSeed ? miniSeed.spent : 0,
          squad: miniSeed ? miniSeed.squad : [], retentionCardsRemaining: miniSeed ? 0 : 2
        });
      }
    } catch (creationError) {
      await Promise.allSettled([remove(rtdbRoomRef), remove(liveRef), remove(hostPresenceRef), remove(rtdbTeamRef), remove(publicRoomRef)]);
      throw new Error(`Room creation failed and the partial room was cleaned up: ${creationError?.message || creationError}`);
    }
    if (user && user.uid === userId) void trackAnalyticsEvent('room_created', roomId);

    // The room, host presence, public listing, and initial team were already written
    // atomically/with cleanup above. Avoid repeating these writes and declarations.

    // Record history without blocking room creation if rules are not deployed yet.
    try {
      await set(ref(rtdb, `userAuctionHistory/${userId}/${roomId}`), {
        roomId, userId, serverId: roomServerId, hostId: userId,
        hostName: playerDetails.name || 'Manager',
        teamId: playerDetails.team || '',
        teamName: teamDetails?.name || 'Unknown',
        mode: auctionType, status: 'waiting', createdAt: Date.now(),
        spent: isMiniAuction && Number.isFinite(IPL_2026_RETAINED_PURSE_LEFT_CRORE[playerDetails.team]) ? budget - IPL_2026_RETAINED_PURSE_LEFT_CRORE[playerDetails.team] : 0, budgetRemaining: isMiniAuction && Number.isFinite(IPL_2026_RETAINED_PURSE_LEFT_CRORE[playerDetails.team]) ? IPL_2026_RETAINED_PURSE_LEFT_CRORE[playerDetails.team] : budget, squad: miniRetainedSquad
      });
    } catch (historyError) {
      console.warn('Could not save room history entry:', historyError?.message || historyError);
    }
    // Keep a compact participant index so completed history can expire without
    // scanning every user's entire history tree.
    try { await set(ref(rtdb, `completedRoomHistory/${roomId}/users/${userId}`), true); }
    catch (indexError) { console.warn('Could not index room history participant:', indexError?.message || indexError); }

    // Write to Supabase (primary database index, 0 Firestore cost)
    try {
      if (supabase) {
        await supabase.from('auctions').upsert({
          id: roomId,
          host_id: userId,
          host_name: playerDetails.name,
          host_online: true,
          is_public: !!isPublic,
          status: 'waiting',
          auction_type: auctionType,
          squad_limit: squadLimit,
          overseas_limit: overseasLimit,
          players: [{
            id: userId,
            name: playerDetails.name,
            team: playerDetails.team,
            teamName: teamDetails?.name || 'Unknown',
            isHost: true
          }],
          settings: { bidTimer: DEFAULT_BID_TIMER_SECONDS, budget }
        });

        if (playerDetails.team) {
          await supabase.from('teams').upsert({
            id: `${roomId}_${userId}`,
            auction_id: roomId,
            user_id: userId,
            team_id: playerDetails.team,
            team_name: teamDetails?.name || 'Unknown',
            ...(isMiniAuction ? (() => { const seed = getMiniAuctionTeamSeed(playerDetails.team); return { budget_remaining: seed.budgetRemaining, spent: seed.spent, squad: seed.squad }; })() : { budget_remaining: budget, spent: 0, squad: [] })
          });
        }
      }
    } catch (sErr) {
      // Non-blocking Supabase fallback
    }
  }, []);
  
  // Helper to flush complete room & teams data from RTDB to Supabase in single batch call
  const flushAuctionToFirestore = useCallback(async (roomId) => {
    try {
      const roomSnap = await get(ref(getRoomDatabase(roomId), `auctions/${roomId}/room`));
      const teamsSnap = await get(ref(getRoomDatabase(roomId), `auctions/${roomId}/teams`));

      if (!roomSnap.exists()) return;

      const roomData = roomSnap.val();
      const teamsData = teamsSnap.exists() ? teamsSnap.val() : {};

      // Flush to Supabase (0 Firestore cost)
      if (supabase) {
        await supabase.from('auctions').upsert({
          id: roomId,
          host_id: roomData.hostId || '',
          host_name: roomData.hostName || 'Manager',
          is_public: roomData.isPublic !== false,
          status: roomData.status || 'waiting',
          auction_type: roomData.auctionType || 'mega',
          players: roomData.players || [],
          settings: {
            ...(roomData.settings || {}),
            ...(roomData.winnerRankings ? {
              winnerRankings: roomData.winnerRankings,
              winnerAnalysisStatus: roomData.winnerAnalysisStatus || 'completed',
              winnerAnalysisModel: roomData.winnerAnalysisModel || 'AI',
              winnerAnalysisCompletedAt: roomData.winnerAnalysisCompletedAt || null
            } : {})
          },
          banned_players: roomData.bannedPlayers || [],
          ...(roomData.playerOrder ? { player_order: roomData.playerOrder } : {})
        });

        const supabaseTeams = Object.entries(teamsData).map(([docId, teamVal]) => ({
          id: docId,
          auction_id: roomId,
          user_id: teamVal.userId,
          team_id: teamVal.teamId || '',
          team_name: teamVal.teamName || 'Unknown',
          budget_remaining: teamVal.budgetRemaining ?? 120.0,
          spent: teamVal.spent ?? 0,
          squad: teamVal.squad || []
        }));

        if (supabaseTeams.length > 0) {
          await supabase.from('teams').upsert(supabaseTeams);
        }
      }
    } catch (err) {
      // Graceful error handling
    }
  }, []);

  const startAuction = useCallback(async (roomId) => {
    // Record the host's start request immediately, even before auction setup runs.
    const rtdbRoomRef = ref(getRoomDatabase(roomId), `auctions/${roomId}/room`);
    await updateRtdb(rtdbRoomRef, { lastActivityAt: Date.now() });
    // Fetch room data to determine auction type
    const roomSnap = await get(rtdbRoomRef);
    const roomData = roomSnap.exists() ? roomSnap.val() : {};
    const roster = Array.isArray(roomData.players)
      ? roomData.players
      : Object.values(roomData.players || {});
    const uniqueParticipants = new Map();
    roster.forEach((player) => {
      const participantId = String(player?.id || player?.userId || '').trim();
      if (participantId) uniqueParticipants.set(participantId, player);
    });
    if (uniqueParticipants.size < 2) {
      const error = new Error('Invite at least 1 friend or add a bot to start the auction.');
      error.code = 'MINIMUM_MEMBERS_REQUIRED';
      throw error;
    }

    // Every participant (including the host and bots) must claim a franchise
    // before the host can start. Validate against the fresh RTDB roster so a
    // stale lobby screen cannot bypass this requirement.
    const participantsWithoutFranchise = [...uniqueParticipants.values()]
      .filter((player) => !String(player?.team || '').trim())
      .map((player) => String(player?.name || player?.displayName || 'A participant').trim());
    if (participantsWithoutFranchise.length > 0) {
      const names = participantsWithoutFranchise.length === 1
        ? participantsWithoutFranchise[0]
        : participantsWithoutFranchise.length === 2
          ? participantsWithoutFranchise.join(' and ')
          : `${participantsWithoutFranchise.slice(0, -1).join(', ')} and ${participantsWithoutFranchise.at(-1)}`;
      const error = new Error(`${names} ${participantsWithoutFranchise.length === 1 ? "hasn't" : "haven't"} selected a franchise yet.`);
      error.code = 'FRANCHISE_SELECTION_REQUIRED';
      error.missingParticipants = participantsWithoutFranchise;
      throw error;
    }

    const auctionType = roomData.auctionType || 'mega';

    // Calculate target players
    let targetPlayers = IPL_PLAYERS.length;
    const miniEligibleIndices = getMiniAuctionEligiblePlayerIndices(IPL_PLAYERS, IPL_2026_RETAINED_BY_FRANCHISE);
    if (auctionType === 'mini') targetPlayers = miniEligibleIndices.length;
    else if (auctionType === 'sprint11') targetPlayers = 150;
    else if (auctionType === 'sprint5') targetPlayers = 75;

    // 1. Identify Marquee vs Non-Marquee players
    const marqueeIndices = [];
    const nonMarqueeIndicesByRole = {};
    
    IPL_PLAYERS.forEach((p, i) => {
      if (auctionType === 'mini' && !miniEligibleIndices.includes(i)) return;
      if (p.set.includes('Marquee')) {
        marqueeIndices.push(i);
      } else {
        if (!nonMarqueeIndicesByRole[p.role]) nonMarqueeIndicesByRole[p.role] = [];
        nonMarqueeIndicesByRole[p.role].push(i);
      }
    });

    // Always keep all Marquee players
    const selectedPlayersByRole = new Set(marqueeIndices);

    // Calculate fraction based on target players for NON-MARQUEE only
    const nonMarqueeTarget = Math.max(0, targetPlayers - marqueeIndices.length);
    const nonMarqueeTotal = (auctionType === 'mini' ? miniEligibleIndices.length : IPL_PLAYERS.length) - marqueeIndices.length;
    const fraction = nonMarqueeTotal > 0 ? (nonMarqueeTarget / nonMarqueeTotal) : 1;

    // 2. Select NON-MARQUEE players proportionally by ROLE
    Object.keys(nonMarqueeIndicesByRole).forEach(roleName => {
      const roleIndices = nonMarqueeIndicesByRole[roleName];
      const shuffledRole = shuffleArray(roleIndices);
      
      const limit = auctionType === 'mega' || auctionType === 'mini'
        ? shuffledRole.length
        : Math.max(1, Math.ceil(shuffledRole.length * fraction));
        
      shuffledRole.slice(0, limit).forEach(idx => selectedPlayersByRole.add(idx));
    });

    // 2. Build the final auction order maintaining the realistic SET order (Marquee -> Set 1 -> etc.)
    const sets = [...new Set(IPL_PLAYERS.map(p => p.set))];
    // Build each mode's lot order from its own eligible index set. Mini uses
    // every non-retained eligible player; other modes keep the role-balanced sample.
    const auctionPoolIndices = auctionType === 'mini'
      ? miniEligibleIndices
      : [...selectedPlayersByRole];
    let randomizedIndices = [];
    sets.forEach(setName => {
      // Only include players from this set who were selected in the role balancing phase
      const setIndices = IPL_PLAYERS
        .map((p, i) => (p.set === setName && auctionPoolIndices.includes(i)) ? i : -1)
        .filter(i => i !== -1);
        
      randomizedIndices = [...randomizedIndices, ...shuffleArray(setIndices)];
    });

    const playerOrderRef = ref(getRoomDatabase(roomId), `auctions/${roomId}/playerOrder`);
    
    // Store playerOrder in room node (matching RTDB rules) and attempt subnode update
    await updateRtdb(rtdbRoomRef, {
      status: 'active',
      playerOrder: randomizedIndices,
      lastActivityAt: Date.now()
    });
    try {
      const publicRoomSnap = await get(ref(getRoomDatabase(roomId), `publicRooms/${roomId}`));
      if (publicRoomSnap.exists()) await updateRtdb(ref(getRoomDatabase(roomId), `publicRooms/${roomId}`), { status: 'active' });
    } catch (directoryError) { console.warn('Public room status sync failed:', directoryError); }

    if (supabase) {
      try {
        await supabase.from('auctions').update({ status: 'active' }).eq('id', roomId);
      } catch (sErr) {}
    }

    try {
      await set(playerOrderRef, randomizedIndices);
    } catch (e) {
      // Graceful fallback if RTDB sub-path rule is pending deploy
    }

    const liveRef = ref(getRoomDatabase(roomId), `auctions/${roomId}/live`);
    await set(liveRef, {
      playerId: IPL_PLAYERS[randomizedIndices[0]].id,
      currentBid: 0,
      highBidderId: '',
      highBidderName: 'No Bids',
      timerEndsAt: getSyncedTime() + DEFAULT_BID_TIMER_SECONDS * 1000,
      status: 'bidding'
    });
    
    // Add to messages collection for chronological sorting
    const msgRef = ref(getRoomDatabase(roomId), `auctions/${roomId}/messages`);
    await push(msgRef, {
      userId: 'system',
      userName: 'System',
      text: `Auction has started!`,
      type: 'log',
      timestamp: serverTimestampRtdb()
    });
    void trackAnalyticsEvent('auction_start', roomId);

  }, [getSyncedTime]);

  const endPlayerAuction = useCallback(async (roomId) => {
    // A single missed sync check must not permanently stall the lot at 0 seconds.
    // Reconnect RTDB and briefly wait for its server-time offset before giving up.
    if (!isServerTimeSynced(getRoomDatabase(roomId))) {
      try { goOnline(getRoomDatabase(roomId)); } catch (e) {}
      await new Promise((resolve) => {
        let attempts = 0;
        const retry = setInterval(() => {
          attempts += 1;
          if (isServerTimeSynced(currentAuction?.id ? getRoomDatabase(currentAuction.id) : rtdb) || attempts >= 50) {
            clearInterval(retry);
            resolve();
          }
        }, 100);
      });
      if (!isServerTimeSynced(currentAuction?.id ? getRoomDatabase(currentAuction.id) : rtdb)) return;
    }
    // Prevent duplicate calls from the timer interval
    if (endingPlayerRef.current) return;
    endingPlayerRef.current = true;

    try {
      const liveRef = ref(getRoomDatabase(roomId), `auctions/${roomId}/live`);

      // Avoid treating an active RTM decision window as a failed settlement.
      // The timer can call this handler repeatedly while RTM is waiting; aborting
      // a transaction on every tick produced a flood of false errors and retries.
      const initialLiveSnap = await get(liveRef);
      const initialLive = initialLiveSnap.exists() ? initialLiveSnap.val() : null;
      if (!initialLive) return;
      // A host pause freezes both bidding and any in-progress RTM stage.
      // Do not let timer-driven clients attempt settlement while paused.
      if (initialLive.isPaused || initialLive.status === 'paused') return;
      if (initialLive.status === 'sold' || initialLive.status === 'unsold') return;
      if (initialLive.status === 'processing_sale') {
        const offer = initialLive.retentionOffer;
        if (offer?.status === 'pending' && getSyncedTime() < Number(offer.expiresAt) + 1500) {
          return;
        }
      }

      // Read the room and franchise roster before claiming the expired lot.
      const preRoomSnap = await get(ref(getRoomDatabase(roomId), `auctions/${roomId}/room`));
      const preRoomData = preRoomSnap.exists() ? preRoomSnap.val() : {};
      const preTeamsSnap = await get(ref(getRoomDatabase(roomId), `auctions/${roomId}/teams`));
      const preTeamsData = preTeamsSnap.exists() ? preTeamsSnap.val() : {};
      const { getPlayerOriginalFranchise } = await import('../data/playerOriginalFranchises');

      // Claim the lot atomically. If an eligible original franchise manager is present,
      // pause settlement for the five-second retention decision before charging anyone.
      const txResult = await runTransactionRtdb(liveRef, (currentData) => {
        if (!currentData || currentData.isPaused || currentData.status === 'paused') return;
        const now = getSyncedTime();

        // Recovery path: if the client that opened a retention offer disconnected,
        // any connected client can settle it after its deadline.
        if (currentData.status === 'processing_sale') {
          const offer = currentData.retentionOffer;
          if (!offer || offer.status !== 'pending') return;
          // Another client may still be inside the current RTM decision window.
          // Do not abort the transaction just because this timer tick arrived early.
          if (now < Number(offer.expiresAt) + 1500) return;
          if (offer.phase === 'counter_bid' && offer.rtmUsed) {
            // Original franchise exercised RTM but the winning bidder did not raise in time.
            currentData.highBidderId = offer.eligibleUserId;
            currentData.highBidderName = offer.eligibleTeamName;
            currentData.highBidderTeamId = offer.originalFranchiseId;
            currentData.currentBid = Number(offer.bid || currentData.currentBid || 0);
            offer.status = 'accepted';
          } else if (offer.phase === 'match_decision' && offer.counterBid != null) {
            if (offer.decision === 'match' && Number(offer.decidedAt) <= Number(offer.expiresAt)) {
              currentData.highBidderId = offer.eligibleUserId;
              currentData.highBidderName = offer.eligibleTeamName;
              currentData.highBidderTeamId = offer.originalFranchiseId;
              currentData.currentBid = Number(offer.counterBid);
              offer.status = 'accepted';
            } else {
              currentData.highBidderId = offer.buyerId;
              currentData.highBidderName = offer.buyerName;
              currentData.highBidderTeamId = offer.buyerTeamId;
              currentData.currentBid = Number(offer.counterBid);
              offer.status = 'declined';
            }
          } else {
            // No RTM, or the initial decision expired: the original winning bid stands.
            offer.status = offer.decision === 'decline' ? 'declined' : 'expired';
          }
          currentData.status = currentData.highBidderId ? 'sold' : 'unsold';
          currentData.transitionDeadline = now + (currentData.status === 'sold' ? 5000 : 2000) + 2500;
          return currentData;
        }

        if (currentData.status !== 'bidding') return;
        if (currentData.timerEndsAt && now < currentData.timerEndsAt) return;

        const isSold = !!currentData.highBidderId;
        let retentionOffer = null;
        if (isSold && preRoomData.auctionType !== 'mini') {
          const originalFranchiseId = getPlayerOriginalFranchise(currentData.playerId);
          const buyerFranchiseId = currentData.highBidderTeamId;
          const eligiblePlayer = (preRoomData.players || []).find((p) =>
            p.team === originalFranchiseId && p.id !== currentData.highBidderId
          );
          const eligibleTeamEntry = Object.entries(preTeamsData).find(([, t]) =>
            t.userId === eligiblePlayer?.id && t.teamId === originalFranchiseId
          );
          const eligibleTeamData = eligibleTeamEntry?.[1] || {};
          const cardsRemaining = Number.isFinite(Number(eligibleTeamData.retentionCardsRemaining))
            ? Number(eligibleTeamData.retentionCardsRemaining)
            : RETENTION_CARDS_PER_FRANCHISE;
          const purseRemaining = Number(eligibleTeamData.budgetRemaining ?? preRoomData.settings?.budget ?? 120);
          const squadLimit = Number(preRoomData.squadLimit || 25);
          const eligibleSquadCount = Array.isArray(eligibleTeamData.squad) ? eligibleTeamData.squad.length : 0;
          const hasSquadSpaceForRtm = eligibleSquadCount < squadLimit;
          const auctionPlayer = IPL_PLAYERS.find((player) => player.id === currentData.playerId);
          const isOverseasPlayer = Boolean(auctionPlayer && auctionPlayer.country !== 'IND');
          const overseasLimit = preRoomData.auctionType === 'mini' ? 8
            : preRoomData.auctionType === 'sprint5' ? 2
            : preRoomData.auctionType === 'sprint11' ? 4 : MEGA_OVERSEAS_LIMIT;
          const existingOverseasCount = (Array.isArray(eligibleTeamData.squad) ? eligibleTeamData.squad : [])
            .reduce((count, squadItem) => {
              const squadPlayerId = typeof squadItem === 'string' ? squadItem : squadItem?.id;
              const squadPlayer = IPL_PLAYERS.find((player) => player.id === squadPlayerId);
              return count + (squadPlayer && squadPlayer.country !== 'IND' ? 1 : 0);
            }, 0);
          // RTM must never bypass the franchise overseas-player limit. If the
          // original franchise is already at its cap, skip the RTM offer entirely
          // and let the current highest bidder win the player.
          const eligibleForOverseasRtm = !isOverseasPlayer || existingOverseasCount < overseasLimit;
          if (originalFranchiseId && originalFranchiseId !== buyerFranchiseId && eligiblePlayer
            && hasSquadSpaceForRtm
            && eligibleForOverseasRtm
            && canUseRetentionCard({
              originalFranchiseId,
              eligibleFranchiseId: eligibleTeamData.teamId,
              cardsRemaining,
              purseRemaining,
              winningBid: Number(currentData.currentBid || 0)
            })) {
            retentionOffer = {
              playerId: currentData.playerId,
              originalFranchiseId,
              eligibleUserId: eligiblePlayer.id,
              eligibleTeamName: eligiblePlayer.teamName || originalFranchiseId,
              buyerId: currentData.highBidderId,
              buyerTeamId: buyerFranchiseId,
              buyerName: currentData.highBidderName,
              bid: Number(currentData.currentBid || 0),
              counterBid: null,
              phase: 'initial_decision',
              rtmUsed: false,
              expiresAt: now + RETENTION_DECISION_MS,
              status: 'pending',
              decision: null
            };
          }
        }
        currentData.status = retentionOffer ? 'processing_sale' : (isSold ? 'sold' : 'unsold');
        // Shared deadline lets another connected client recover if the coordinator tab closes.
        if (!retentionOffer) currentData.transitionDeadline = now + (isSold ? 5000 : 2000) + 2500;
        else delete currentData.transitionDeadline;
        if (retentionOffer) currentData.retentionOffer = retentionOffer;
        return currentData;
      });

      if (!txResult.committed) {
        const latestState = txResult.snapshot?.val();
        const latestOffer = latestState?.retentionOffer;
        const genuinelyExpired = latestState?.status === 'bidding'
          ? (!latestState.timerEndsAt || getSyncedTime() >= Number(latestState.timerEndsAt))
          : latestState?.status === 'processing_sale'
            && latestOffer?.status === 'pending'
            && getSyncedTime() >= Number(latestOffer.expiresAt) + 1500;
        if (!genuinelyExpired) {
          endingPlayerRef.current = false;
          return;
        }
        console.error('[Auction] Settlement transaction was not committed.', {
          roomId,
          liveState: txResult.snapshot?.val() || null,
          serverTimeSynced: isServerTimeSynced(currentAuction?.id ? getRoomDatabase(currentAuction.id) : rtdb),
          serverTime: getSyncedTime()
        });
        endingPlayerRef.current = false;
        // A competing client or a clock boundary can make an otherwise valid
        // settlement transaction return uncommitted. Retry from fresh RTDB state
        // instead of leaving the lot stuck at 0 seconds.
        if (txResult.snapshot?.val()?.status === 'bidding'
          || txResult.snapshot?.val()?.status === 'processing_sale') {
          setTimeout(() => { void endPlayerAuction(roomId); }, 500);
        }
        return;
      }

      let auctionState = txResult.snapshot.val();
      if (auctionState.status === 'processing_sale' && auctionState.retentionOffer?.status === 'pending') {
        // Follow all three RTM stages. Each stage has its own expiry, so refresh
        // the timeout whenever the offer advances instead of settling on the first YES.
        await new Promise((resolve) => {
          let finished = false;
          let unsubscribe = () => {};
          let pollId;
          const finish = () => {
            if (finished) return;
            finished = true;
            unsubscribe();
            if (pollId) clearInterval(pollId);
            resolve();
          };
          const check = (latest) => {
            // Keep the coordinator waiting while the host has frozen this RTM stage.
            if (latest?.isPaused || latest?.status === 'paused') return;
            const offer = latest?.retentionOffer;
            if (latest?.status !== 'processing_sale' || !offer || offer.status !== 'pending') {
              finish();
              return;
            }
            if ((offer.phase === 'initial_decision' && offer.decision === 'decline')
              || (offer.phase === 'match_decision' && offer.decision)) {
              finish();
              return;
            }
            if (getSyncedTime() >= Number(offer.expiresAt) + 1500) finish();
          };
          pollId = setInterval(async () => {
            try {
              const snap = await get(liveRef);
              check(snap.val());
            } catch (error) {
              console.error('Retention stage check failed.', error);
            }
          }, 250);
          unsubscribe = onValue(liveRef, (snapshot) => check(snapshot.val()), (error) => {
            console.error('Retention decision listener failed.', error);
          });
        });

        // A decision is accepted only if it was made by the eligible manager before expiry.
        const settleTx = await runTransactionRtdb(liveRef, (currentData) => {
          if (!currentData || currentData.status !== 'processing_sale' || currentData.isPaused) return;
          const offer = currentData.retentionOffer;
          if (!offer || offer.status !== 'pending') return;
          const now = getSyncedTime();
          const initialDeclined = offer.phase === 'initial_decision'
            && offer.decision === 'decline'
            && Number(offer.decidedAt) <= Number(offer.expiresAt);
          const matchDecisionMade = offer.phase === 'match_decision'
            && ['match', 'decline_counter'].includes(offer.decision)
            && Number(offer.decidedAt) <= Number(offer.expiresAt);
          if (!initialDeclined && !matchDecisionMade && now < Number(offer.expiresAt) + 1500) return;
          if (offer.phase === 'counter_bid' && offer.rtmUsed) {
            currentData.highBidderId = offer.eligibleUserId;
            currentData.highBidderName = offer.eligibleTeamName;
            currentData.highBidderTeamId = offer.originalFranchiseId;
            currentData.currentBid = Number(offer.bid || currentData.currentBid || 0);
            offer.status = 'accepted';
          } else if (offer.phase === 'match_decision' && offer.counterBid != null) {
            if (offer.decision === 'match' && Number(offer.decidedAt) <= Number(offer.expiresAt)) {
              currentData.highBidderId = offer.eligibleUserId;
              currentData.highBidderName = offer.eligibleTeamName;
              currentData.highBidderTeamId = offer.originalFranchiseId;
              currentData.currentBid = Number(offer.counterBid);
              offer.status = 'accepted';
            } else {
              currentData.highBidderId = offer.buyerId;
              currentData.highBidderName = offer.buyerName;
              currentData.highBidderTeamId = offer.buyerTeamId;
              currentData.currentBid = Number(offer.counterBid);
              offer.status = 'declined';
            }
          } else {
            offer.status = offer.decision === 'decline' ? 'declined' : 'expired';
          }
          currentData.status = currentData.highBidderId ? 'sold' : 'unsold';
          currentData.transitionDeadline = now + (currentData.status === 'sold' ? 5000 : 2000) + 2500;
          return currentData;
        });
        if (!settleTx.committed) {
          const failedState = settleTx.snapshot?.val() || null;
          const failedOffer = failedState?.retentionOffer || null;
          console.error('[Auction] RTM settlement transaction was not committed.', {
            roomId,
            liveStatus: failedState?.status ?? null,
            offerPhase: failedOffer?.phase ?? null,
            offerStatus: failedOffer?.status ?? null,
            offerDecision: failedOffer?.decision ?? null,
            offerExpiresAt: failedOffer?.expiresAt ?? null,
            offerDecidedAt: failedOffer?.decidedAt ?? null,
            hasCounterBid: failedOffer?.counterBid != null,
            serverTimeSynced: isServerTimeSynced(currentAuction?.id ? getRoomDatabase(currentAuction.id) : rtdb),
            serverTime: getSyncedTime(),
            liveState: failedState
          });
          endingPlayerRef.current = false;
          // Keep recovering if the lot is still awaiting RTM settlement. Another
          // connected client may have raced this transaction or its clock may
          // have reached the expiry boundary slightly later.
          if (failedState?.status === 'processing_sale' && failedOffer?.status === 'pending' && !failedState?.isPaused) {
            setTimeout(() => { void endPlayerAuction(roomId); }, 500);
          }
          return;
        }
        auctionState = settleTx.snapshot.val();
        if (auctionState.retentionOffer?.status === 'accepted') {
          await push(ref(getRoomDatabase(roomId), `auctions/${roomId}/messages`), {
            userId: 'system', userName: 'System',
            text: `${IPL_PLAYERS.find(p => p.id === auctionState.playerId)?.name || 'Player'} goes to ${auctionState.highBidderName} through RTM for ₹${Number(auctionState.currentBid).toFixed(2)} Cr.`,
            type: 'retention_accepted',
            metadata: { playerId: auctionState.playerId, teamId: auctionState.highBidderTeamId, bid: auctionState.currentBid },
            timestamp: serverTimestampRtdb()
          });
        } else if (auctionState.retentionOffer?.status === 'declined' || auctionState.retentionOffer?.status === 'expired') {
          await push(ref(getRoomDatabase(roomId), `auctions/${roomId}/messages`), {
            userId: 'system', userName: 'System',
            text: `RTM not matched. ${IPL_PLAYERS.find(p => p.id === auctionState.playerId)?.name || 'Player'} goes to ${auctionState.highBidderName} for ₹${Number(auctionState.currentBid).toFixed(2)} Cr.`,
            type: 'log', timestamp: serverTimestampRtdb()
          });
        }
      }
      // Deduct a card only when the original franchise actually retained the player:
      // either it matched the counter-price, or the counter-bidder timed out after RTM.
      // Explicitly exclude a declined counter-price even if stale settlement state says accepted.
      const settledOffer = auctionState.retentionOffer;
      const successfullyRetainedPlayer = settledOffer?.status === 'accepted'
        && auctionState.highBidderTeamId === settledOffer.originalFranchiseId
        && (settledOffer.decision === 'match'
          || (settledOffer.phase === 'counter_bid' && settledOffer.decision === 'accept'));
      // Retention-card deduction is applied inside the same team transaction as
      // the squad entry below, so duplicate settlement cannot consume a second card.

      const isSold = auctionState.status === 'sold';
      const player = IPL_PLAYERS.find(p => p.id === auctionState.playerId);
      const teamDetails = TEAMS.find(t => t.id === auctionState.highBidderTeamId);

      const playerNameStr = player?.name || 'Player';
      const logText = `${playerNameStr} ${isSold ? `SOLD to ${teamDetails?.name || auctionState.highBidderName} for \u20b9${auctionState.currentBid} Cr` : 'UNSOLD'}`;

      let teamDocId = null;
      let newTeamData = null;
      let teamSaleApplied = false;

      // Fetch room data once for budget defaults and player ordering.
      const rtdbRoomSnap = await get(ref(getRoomDatabase(roomId), `auctions/${roomId}/room`));
      const roomData = rtdbRoomSnap.exists() ? rtdbRoomSnap.val() : {};

      if (isSold) {
        teamDocId = `${roomId}_${auctionState.highBidderId}`;
        const teamRef = ref(getRoomDatabase(roomId), `auctions/${roomId}/teams/${teamDocId}`);
        const defaultBudget = roomData.settings?.budget || 120.0;

        // A transaction makes the squad append and budget deduction atomic. If
        // multiple browsers settle the same lot, only the first can apply it.
        const teamTx = await runTransactionRtdb(teamRef, (current) => {
          const tData = current || {};
          const squad = Array.isArray(tData.squad) ? tData.squad : [];
          if (squadContainsPlayer(squad, auctionState.playerId)) return;
          const purse = Number(tData.budgetRemaining ?? defaultBudget);
          const salePrice = Number(auctionState.currentBid);
          const squadLimit = Number(roomData.squadLimit || 25);
          const overseasLimit = roomData.auctionType === 'mini' ? 8 : Number(roomData.overseasLimit || MEGA_OVERSEAS_LIMIT);
          const playerInfo = IPL_PLAYERS.find((p) => p.id === auctionState.playerId);
          if (roomData.auctionType === 'mini') {
            const playerIndex = IPL_PLAYERS.findIndex((p) => p.id === auctionState.playerId);
            const eligibleMiniIndices = getMiniAuctionEligiblePlayerIndices(IPL_PLAYERS, IPL_2026_RETAINED_BY_FRANCHISE);
            if (playerIndex < 0 || !eligibleMiniIndices.includes(playerIndex) || !playerInfo) return;
          }
          const overseasCount = squad.reduce((count, entry) => {
            const info = IPL_PLAYERS.find((p) => p.id === (typeof entry === 'string' ? entry : entry?.id));
            return count + (info && info.country !== 'IND' ? 1 : 0);
          }, 0);
          const isNewOverseas = Boolean(playerInfo && playerInfo.country !== 'IND');
          // Settlement is authoritative: stale client checks cannot bypass purse,
          // roster-size, or overseas constraints.
          if (!Number.isFinite(purse) || !Number.isFinite(salePrice) || salePrice < 0 || purse + 1e-9 < salePrice
            || squad.length >= squadLimit || (isNewOverseas && overseasCount >= overseasLimit)) return;
          return {
            ...tData,
            auctionId: roomId,
            userId: auctionState.highBidderId,
            teamId: auctionState.highBidderTeamId || tData.teamId || '',
            teamName: teamDetails?.name || auctionState.highBidderName || tData.teamName || 'Unknown',
            budgetRemaining: Math.max(0, Number(tData.budgetRemaining ?? defaultBudget) - Number(auctionState.currentBid)),
            spent: Number(tData.spent || 0) + Number(auctionState.currentBid),
            retentionCardsRemaining: successfullyRetainedPlayer
              ? Math.max(0, Number(tData.retentionCardsRemaining ?? RETENTION_CARDS_PER_FRANCHISE) - 1)
              : Number(tData.retentionCardsRemaining ?? RETENTION_CARDS_PER_FRANCHISE),
            squad: [...squad, { id: auctionState.playerId, bid: auctionState.currentBid, rtmUsed: successfullyRetainedPlayer }]
          };
        });

        const finalTeamData = teamTx.snapshot?.exists() ? teamTx.snapshot.val() : null;
        teamSaleApplied = Boolean(teamTx.committed);
        newTeamData = finalTeamData;
        if (!teamSaleApplied && !squadContainsPlayer(finalTeamData?.squad, auctionState.playerId)) {
          const rejectionTime = getSyncedTime();
          await runTransactionRtdb(liveRef, (current) => {
            if (!current || current.playerId !== auctionState.playerId || current.status !== 'sold'
              || current.highBidderId !== auctionState.highBidderId) return;
            current.status = 'unsold';
            current.highBidderId = '';
            current.highBidderName = 'No Bids';
            current.highBidderTeamId = '';
            current.currentBid = 0;
            current.transitionDeadline = rejectionTime + 4500;
            current.settlementRejected = 'insufficient_or_invalid_purse';
            return current;
          });
          endingPlayerRef.current = false;
          return;
        }

        // Reconcile room-level counters from the committed team record, not by
        // incrementing a stale room snapshot. This also repairs the counters if a
        // previous client committed the squad transaction but disconnected before
        // updating room.players.
        if (finalTeamData) {
          const playersRef = ref(getRoomDatabase(roomId), `auctions/${roomId}/room/players`);
          const playersTx = await runTransactionRtdb(playersRef, (currentPlayers) => {
            if (!Array.isArray(currentPlayers)) return;
            return currentPlayers.map((p) => p.id === auctionState.highBidderId
              ? {
                  ...p,
                  spent: Number(finalTeamData.spent || 0),
                  squadCount: Array.isArray(finalTeamData.squad) ? finalTeamData.squad.length : 0
                }
              : p);
          });
          if (!playersTx.committed) {
            throw new Error('Could not synchronize team totals to the room roster.');
          }
        }
      }

      // Do not advance the lot until required state writes have completed. A failed
      // write throws into the recovery path instead of being silently swallowed.
      const syncPromises = [];
      // A concurrent/recovery client that finds the player already in the squad
      // must not emit a second sale message.
      if (!isSold || teamSaleApplied) syncPromises.push(push(ref(getRoomDatabase(roomId), `auctions/${roomId}/messages`), {
        userId: 'system',
        userName: 'System',
        text: logText,
        type: isSold ? 'sold_card' : 'log',
        metadata: isSold ? {
          playerId: auctionState.playerId,
          playerName: player?.name || playerNameStr,
          playerImage: player?.image || '',
          playerRole: player?.role || '',
          playerCountry: player?.country || '',
          teamId: auctionState.highBidderTeamId,
          bid: auctionState.currentBid,
          buyerId: auctionState.highBidderId,
          buyerName: auctionState.highBidderName
        } : null,
        timestamp: serverTimestampRtdb()
      }));
      await Promise.all(syncPromises);

      const waitTime = isSold ? 5000 : 2000;

      // Player order from the single room snapshot already fetched above
      let playerOrder = roomData.playerOrder;
      if (!playerOrder) {
        const orderSnap = await get(ref(getRoomDatabase(roomId), `auctions/${roomId}/playerOrder`));
        if (orderSnap.exists()) playerOrder = orderSnap.val();
      }

      // ── Bug Fix 2: Always release endingPlayerRef via finally inside the timeout callback ──
      // Previously, component unmount before timeout fired left the ref stuck at true forever.
      const advanceToNextPlayer = async () => {
        try {
          if (roomData.status !== 'active') return;

          const settings = roomData.settings;
          const currentPlayerId = auctionState.playerId;
          const order = playerOrder || Array.from({ length: IPL_PLAYERS.length }, (_, i) => i);
          const currentPlayerIndexInOrder = order.findIndex(idx => IPL_PLAYERS[idx] && IPL_PLAYERS[idx].id === currentPlayerId);
          const nextIndexInOrder = currentPlayerIndexInOrder !== -1 ? order[currentPlayerIndexInOrder + 1] : order[0];

          if (nextIndexInOrder !== undefined && IPL_PLAYERS[nextIndexInOrder]) {
            const nextPlayer = IPL_PLAYERS[nextIndexInOrder];
            // Guard the local timeout with the same settled-lot identity as the
            // recovery path. If another client already advanced it, do not reset
            // the next player's timer or overwrite newer live state.
            await runTransactionRtdb(liveRef, (current) => {
              if (!current || current.playerId !== currentPlayerId
                || !['sold', 'unsold'].includes(current.status)) return;
              return {
                playerId: nextPlayer.id,
                currentBid: 0,
                highBidderId: '',
                highBidderName: 'No Bids',
                timerEndsAt: getSyncedTime() + (settings?.bidTimer || DEFAULT_BID_TIMER_SECONDS) * 1000,
                status: 'bidding'
              };
            });
          } else {
            // Natural end of bidding must enter the same shared XI phase as host-triggered end.
            const endedAt = getSyncedTime();
            const roomSnapshot = await get(ref(getRoomDatabase(roomId), `auctions/${roomId}/room`));
            const auctionType = roomSnapshot.val()?.auctionType || 'mega';
            const usesSquadBalanceAnalysis = auctionType !== 'mega';
            await updateRtdb(ref(getRoomDatabase(roomId), `auctions/${roomId}/room`), {
              status: 'awaiting_xi',
              xiSubmissionStartedAt: endedAt,
              xiSubmissionDeadline: usesSquadBalanceAnalysis ? endedAt : endedAt + PLAYING_XI_DEADLINE_MS,
              winnerAnalysisStatus: 'collecting'
            });
            await push(ref(getRoomDatabase(roomId), `auctions/${roomId}/messages`), {
              userId: 'system', userName: 'System',
              text: usesSquadBalanceAnalysis
                ? 'Bidding has ended. AI is now analyzing every franchise squad for overall team balance.'
                : 'Bidding has ended. Submit your Playing XI (11 ordered starters + chasing and defending Impact Player choices) within 5 minutes.',
              type: 'log', timestamp: serverTimestampRtdb()
            });
          }
        } finally {
          // Always release the lock — even if any async step above throws or component unmounts
          endingPlayerRef.current = false;
        }
      };

      setTimeout(advanceToNextPlayer, waitTime);
    } catch (err) {
      // Log the real failure instead of silently swallowing the auction settlement error.
      console.error('[Auction] endPlayerAuction failed:', err);
      endingPlayerRef.current = false;
    }
  }, [getSyncedTime, flushAuctionToFirestore]);

  // Recover an overdue sold/unsold transition from shared RTDB state. The
  // transaction checks the player, status and deadline again, so only one client
  // can advance a given settled lot.
  const recoverPlayerTransition = useCallback(async (roomId) => {
    if (!isServerTimeSynced(currentAuction?.id ? getRoomDatabase(currentAuction.id) : rtdb)) return;
    const liveRef = ref(getRoomDatabase(roomId), `auctions/${roomId}/live`);
    const liveSnap = await get(liveRef);
    const live = liveSnap.exists() ? liveSnap.val() : null;
    if (!live || !['sold', 'unsold'].includes(live.status)) return;
    if (!Number.isFinite(Number(live.transitionDeadline)) || getSyncedTime() < Number(live.transitionDeadline)) return;

    const roomSnap = await get(ref(getRoomDatabase(roomId), `auctions/${roomId}/room`));
    if (!roomSnap.exists()) return;
    const roomData = roomSnap.val();
    if (roomData.status !== 'active') return;

    // Repair the sale's durable side effects before advancing the live lot.
    // This covers a coordinator disconnect after live.status became "sold" but
    // before the team squad/budget or room roster counters finished syncing.
    if (live.status === 'sold' && live.highBidderId && live.playerId) {
      const { getPlayerOriginalFranchise } = await import('../data/playerOriginalFranchises');
      const teamDetails = TEAMS.find((t) => t.id === live.highBidderTeamId);
      const teamRef = ref(getRoomDatabase(roomId), `auctions/${roomId}/teams/${roomId}_${live.highBidderId}`);
      const defaultBudget = Number(roomData.settings?.budget ?? 120);
      const offer = live.retentionOffer;
      const successfullyRetainedPlayer = offer?.status === 'accepted'
        && live.highBidderTeamId === offer.originalFranchiseId
        && (offer.decision === 'match'
          || (offer.phase === 'counter_bid' && offer.decision === 'accept'));

      const teamTx = await runTransactionRtdb(teamRef, (current) => {
        const team = current || {};
        const squad = Array.isArray(team.squad) ? team.squad : [];
        // A player in the squad means another client already applied the charge.
        if (squadContainsPlayer(squad, live.playerId)) return;
        const purse = Number(team.budgetRemaining ?? defaultBudget);
        const salePrice = Number(live.currentBid || 0);
        const squadLimit = Number(roomData.squadLimit || 25);
        const overseasLimit = roomData.auctionType === 'mini' ? 8 : Number(roomData.overseasLimit || MEGA_OVERSEAS_LIMIT);
        const playerInfo = IPL_PLAYERS.find((p) => p.id === live.playerId);
        if (roomData.auctionType === 'mini') {
          const playerIndex = IPL_PLAYERS.findIndex((p) => p.id === live.playerId);
          const eligibleMiniIndices = getMiniAuctionEligiblePlayerIndices(IPL_PLAYERS, IPL_2026_RETAINED_BY_FRANCHISE);
          if (playerIndex < 0 || !eligibleMiniIndices.includes(playerIndex) || !playerInfo) return;
        }
        const overseasCount = squad.reduce((count, entry) => {
          const info = IPL_PLAYERS.find((p) => p.id === (typeof entry === 'string' ? entry : entry?.id));
          return count + (info && info.country !== 'IND' ? 1 : 0);
        }, 0);
        const isNewOverseas = Boolean(playerInfo && playerInfo.country !== 'IND');
        if (!Number.isFinite(purse) || !Number.isFinite(salePrice) || salePrice < 0 || purse + 1e-9 < salePrice
          || squad.length >= squadLimit || (isNewOverseas && overseasCount >= overseasLimit)) return;
        return {
          ...team,
          auctionId: roomId,
          userId: live.highBidderId,
          teamId: live.highBidderTeamId || team.teamId || getPlayerOriginalFranchise(live.playerId) || '',
          teamName: teamDetails?.name || live.highBidderName || team.teamName || 'Unknown',
          budgetRemaining: Math.max(0, Number(team.budgetRemaining ?? defaultBudget) - Number(live.currentBid || 0)),
          spent: Number(team.spent || 0) + Number(live.currentBid || 0),
          retentionCardsRemaining: successfullyRetainedPlayer
            ? Math.max(0, Number(team.retentionCardsRemaining ?? RETENTION_CARDS_PER_FRANCHISE) - 1)
            : Number(team.retentionCardsRemaining ?? RETENTION_CARDS_PER_FRANCHISE),
          squad: [...squad, { id: live.playerId, bid: Number(live.currentBid || 0), rtmUsed: successfullyRetainedPlayer }]
        };
      });
      const finalTeam = teamTx.snapshot?.exists() ? teamTx.snapshot.val() : null;
      if (!teamTx.committed && !squadContainsPlayer(finalTeam?.squad, live.playerId)) {
        await runTransactionRtdb(liveRef, (current) => {
          if (!current || current.playerId !== live.playerId || current.status !== 'sold'
            || current.highBidderId !== live.highBidderId) return;
          current.status = 'unsold';
          current.highBidderId = '';
          current.highBidderName = 'No Bids';
          current.highBidderTeamId = '';
          current.currentBid = 0;
          current.transitionDeadline = getSyncedTime() + 4500;
          current.settlementRejected = 'insufficient_or_invalid_purse';
          return current;
        });
        return;
      }
      if (!finalTeam) throw new Error('Sale recovery could not find or create the winning team record.');

      const playersRef = ref(getRoomDatabase(roomId), `auctions/${roomId}/room/players`);
      const playersTx = await runTransactionRtdb(playersRef, (currentPlayers) => {
        if (!Array.isArray(currentPlayers)) return;
        return currentPlayers.map((p) => p.id === live.highBidderId
          ? {
              ...p,
              spent: Number(finalTeam.spent || 0),
              squadCount: Array.isArray(finalTeam.squad) ? finalTeam.squad.length : 0
            }
          : p);
      });
      if (!playersTx.committed) {
        throw new Error('Sale recovery could not synchronize the room roster totals.');
      }
    }

    let playerOrder = roomData.playerOrder;
    if (!playerOrder) {
      const orderSnap = await get(ref(getRoomDatabase(roomId), `auctions/${roomId}/playerOrder`));
      if (orderSnap.exists()) playerOrder = orderSnap.val();
    }
    const order = playerOrder || Array.from({ length: IPL_PLAYERS.length }, (_, i) => i);
    const currentIndex = order.findIndex((idx) => IPL_PLAYERS[idx]?.id === live.playerId);
    const nextIndex = currentIndex >= 0 ? order[currentIndex + 1] : order[0];

    if (nextIndex === undefined || !IPL_PLAYERS[nextIndex]) {
      const claim = await runTransactionRtdb(liveRef, (current) => {
        if (!current || current.playerId !== live.playerId || !['sold', 'unsold'].includes(current.status)) return;
        if (Number(current.transitionDeadline) > getSyncedTime()) return;
        current.status = 'awaiting_xi';
        current.transitionDeadline = null;
        return current;
      });
      if (!claim.committed) return;
      const now = getSyncedTime();
      const roomSnapshot = await get(ref(getRoomDatabase(roomId), `auctions/${roomId}/room`));
      const auctionType = roomSnapshot.val()?.auctionType || 'mega';
      const usesSquadBalanceAnalysis = auctionType !== 'mega';
      await updateRtdb(ref(getRoomDatabase(roomId), `auctions/${roomId}/room`), {
        status: 'awaiting_xi',
        xiSubmissionStartedAt: now,
        xiSubmissionDeadline: usesSquadBalanceAnalysis ? now : now + PLAYING_XI_DEADLINE_MS,
        winnerAnalysisStatus: 'collecting'
      });
      await push(ref(getRoomDatabase(roomId), `auctions/${roomId}/messages`), {
        userId: 'system', userName: 'System',
        text: usesSquadBalanceAnalysis
          ? 'Bidding has ended. AI is now analyzing every franchise squad for overall team balance.'
          : 'Bidding has ended. Submit your ordered Playing XI and choose Impact Players for chasing and defending within 5 minutes.',
        type: 'log', timestamp: serverTimestampRtdb()
      });
      return;
    }

    await runTransactionRtdb(liveRef, (current) => {
      if (!current || current.playerId !== live.playerId || !['sold', 'unsold'].includes(current.status)) return;
      if (Number(current.transitionDeadline) > getSyncedTime()) return;
      return {
        playerId: IPL_PLAYERS[nextIndex].id,
        currentBid: 0,
        highBidderId: '',
        highBidderName: 'No Bids',
        timerEndsAt: getSyncedTime() + (roomData.settings?.bidTimer || DEFAULT_BID_TIMER_SECONDS) * 1000,
        status: 'bidding'
      };
    });
  }, [getSyncedTime]);

  // Distributed settlement recovery: every active room client periodically
  // checks the shared live lot. RTDB transactions in recoverPlayerTransition
  // arbitrate advancement, so recovery is not dependent on the original host tab.
  useEffect(() => {
    const roomId = currentAuction?.id;
    if (!roomId || currentAuction?.status !== 'active') return;
    let running = false;
    const recover = async () => {
      if (running) return;
      running = true;
      try {
        await recoverPlayerTransition(roomId);
      } catch (error) {
        console.error('[Auction] Scheduled settlement recovery failed:', error);
      } finally {
        running = false;
      }
    };
    void recover();
    const recoveryTimer = setInterval(() => { void recover(); }, 1500);
    return () => clearInterval(recoveryTimer);
  }, [currentAuction?.id, currentAuction?.status, recoverPlayerTransition]);

  const joinRoomDb = useCallback(async (roomId, userId, playerDetails) => {
    // Room codes are allocated with their first digit identifying the Firebase server.
    // Route directly to the assigned server; only probe the other server as a fallback.
    const preferredServerId = String(roomId || '').startsWith('3') ? '3' : String(roomId || '').startsWith('2') ? '2' : '1';
    const getDatabaseById = async (serverId) => serverId === '3' ? await ensureServer3Auth() : serverId === '2' ? await ensureServer2Auth() : rtdb;
    let roomDatabase = await getDatabaseById(preferredServerId);
    rememberRoomServer(roomId, preferredServerId);
    try { goOnline(roomDatabase); } catch (e) {}
    const teamDetails = TEAMS.find(t => t.id === playerDetails.team);
    let rtdbRoomSnap = await get(ref(roomDatabase, `auctions/${roomId}/room`));
    let data = null;
    if (!rtdbRoomSnap.exists()) {
      for (const alternateServerId of ['1', '2', '3'].filter((id) => id !== preferredServerId)) {
        const alternateDatabase = await getDatabaseById(alternateServerId);
        try { goOnline(alternateDatabase); } catch (e) {}
        const alternateSnap = await get(ref(alternateDatabase, `auctions/${roomId}/room`));
        if (alternateSnap.exists()) {
          roomDatabase = alternateDatabase;
          rtdbRoomSnap = alternateSnap;
          rememberRoomServer(roomId, alternateServerId);
          break;
        }
      }
    }
    if (rtdbRoomSnap.exists()) {
      data = rtdbRoomSnap.val();
    } else {
      let supabaseFound = false;
      if (supabase) {
        try {
          const { data: sData } = await supabase.from('auctions').select('*').eq('id', roomId).maybeSingle();
          if (sData) {
            data = {
              id: sData.id, hostId: sData.host_id, hostName: sData.host_name,
              status: sData.status, auctionType: sData.auction_type || 'mega',
              isPublic: sData.is_public !== false, squadLimit: sData.squad_limit || 25,
              overseasLimit: sData.overseas_limit || MEGA_OVERSEAS_LIMIT,
              players: sData.players || [], bannedPlayers: sData.banned_players || [],
              settings: sData.settings || { bidTimer: DEFAULT_BID_TIMER_SECONDS, budget: 120 }
            };
            supabaseFound = true;
          }
        } catch (sErr) {}
      }
      if (!supabaseFound) {
        const roomSnap = await getDoc(doc(db, 'auctions', roomId));
        if (!roomSnap.exists()) throw new Error("Room not found!");
        data = roomSnap.data();
      }
    }

    if (data.bannedPlayers && data.bannedPlayers.includes(userId)) {
      throw new Error("You have been kicked from this room and cannot rejoin.");
    }

    if (data.status === 'completed' || data.winnerAnalysisStatus === 'completed' || Array.isArray(data.winnerRankings)) {
      throw new Error(`ROOM_COMPLETED:${roomId}`);
    }

    const existingPlayers = Array.isArray(data.players)
      ? data.players
      : Object.values(data.players || {});
    const playerExists = existingPlayers.find(p => p && (p.id === userId || p.userId === userId));

    const updatedPlayer = {
      id: userId,
      name: playerDetails.name || (playerExists ? playerExists.name : 'Manager'),
      team: playerDetails.team || (playerExists ? playerExists.team : ''),
      teamName: teamDetails?.name || (playerExists ? playerExists.teamName : 'Unknown'),
      isHost: playerExists ? !!playerExists.isHost : false
    };

    // CRITICAL SYNC FIX: concurrent joins must never replace the entire roster
    // using a stale snapshot. Transactionally merge the participant into the
    // latest server roster, normalize legacy object-shaped data, and dedupe IDs.
    const playersRef = ref(roomDatabase, `auctions/${roomId}/room/players`);
    const joinRosterTx = await runTransactionRtdb(playersRef, (currentRoster) => {
      const roster = Array.isArray(currentRoster)
        ? currentRoster.filter(Boolean)
        : Object.values(currentRoster || {}).filter(Boolean);
      const existingIndex = roster.findIndex(p => p && (p.id === userId || p.userId === userId));
      if (updatedPlayer.team) {
        const conflictingOwner = roster.find(p => p && p.team === updatedPlayer.team
          && p.id !== userId && p.userId !== userId && !p.isBot);
        if (conflictingOwner) return;
      }
      if (existingIndex >= 0) {
        roster[existingIndex] = {
          ...roster[existingIndex],
          ...updatedPlayer,
          // Keep a host flag that was already established by room creation.
          isHost: !!roster[existingIndex].isHost
        };
      } else {
        roster.push(updatedPlayer);
      }
      const seen = new Set();
      return roster.filter(p => {
        const id = String(p?.id || p?.userId || '');
        if (!id || seen.has(id)) return false;
        seen.add(id);
        return true;
      });
    });
    if (!joinRosterTx.committed) {
      throw new Error('Could not safely sync your join to the room. Please retry.');
    }
    await set(ref(roomDatabase, `auctions/${roomId}/displayNames/${userId}`), String(updatedPlayer.name || 'Manager').trim().slice(0, 32));

    // Save history independently of the activity heartbeat. A heartbeat/rules
    // failure must never prevent a successfully joined room from being recorded.
    try {
      const historyRef = ref(rtdb, `userAuctionHistory/${userId}/${roomId}`);
      const previousHistory = await get(historyRef);
      const previousEntry = previousHistory.exists() ? previousHistory.val() : {};
      await set(historyRef, {
        roomId, userId, serverId: getRoomServerId(roomId), hostId: data.hostId || '',
        hostName: data.hostName || 'Auction host',
        teamId: playerDetails.team || playerExists?.team || '',
        teamName: teamDetails?.name || playerExists?.teamName || 'Unknown',
        mode: data.auctionType || 'mega', status: data.status || 'waiting',
        createdAt: Number(previousEntry.createdAt || previousEntry.joinedAt || Date.now()),
        spent: Number(previousEntry.spent || 0),
        budgetRemaining: previousEntry.budgetRemaining ?? data.settings?.budget ?? 120,
        squad: Array.isArray(previousEntry.squad) ? previousEntry.squad : []
      });
    } catch (historyError) {
      console.error('Could not save room history entry:', historyError?.message || historyError);
    }
    try { await set(ref(rtdb, `completedRoomHistory/${roomId}/users/${userId}`), true); }
    catch (indexError) { console.warn('Could not index room history participant:', indexError?.message || indexError); }

    // Joining or staying online is presence, not meaningful auction activity.
    // Do NOT reset the 10-minute inactivity timer when a player joins.

    // Sync updated player count/list to Supabase so Public Lobbies show live player counts
    /*
    try {
      if (supabase) {
        await supabase.from('auctions').update({ players: updatedPlayers }).eq('id', roomId);
      }
    } catch (sErr) {
      // Non-blocking sync error
    }
    */

    // Create/Update team in RTDB if team is provided
    if (playerDetails.team) {
      const rtdbTeamSnap = await get(ref(roomDatabase, `auctions/${roomId}/teams/${roomId}_${userId}`));
      if (!rtdbTeamSnap.exists()) {
        const isMiniAuction = data.auctionType === 'mini';
        const miniSeed = isMiniAuction ? getMiniAuctionTeamSeed(playerDetails.team) : null;
        const teamDataToSet = {
          auctionId: roomId,
          userId: userId,
          teamId: playerDetails.team,
          teamName: teamDetails?.name || 'Unknown',
          budgetRemaining: miniSeed ? miniSeed.budgetRemaining : (data.settings?.budget || 120.0),
          spent: miniSeed ? miniSeed.spent : 0,
          squad: miniSeed ? miniSeed.squad : [],
          retentionCardsRemaining: isMiniAuction ? 0 : 2
        };
        await updateRtdb(ref(roomDatabase, `auctions/${roomId}/teams/${roomId}_${userId}`), teamDataToSet);
      } else {
        const tData = rtdbTeamSnap.val();
        if (tData.teamId !== playerDetails.team) {
          const miniSeed = data.auctionType === 'mini' ? getMiniAuctionTeamSeed(playerDetails.team) : null;
          await updateRtdb(ref(roomDatabase, `auctions/${roomId}/teams/${roomId}_${userId}`), {
            teamId: playerDetails.team,
            teamName: teamDetails?.name || 'Unknown',
            ...(miniSeed || {})
          });
        }
      }
    }
    if (user && user.uid === userId) void trackAnalyticsEvent('room_join', roomId);
  }, [user]);

  // Kick a player from the room
  const updatePlayerName = useCallback(async (roomId, userId, displayName) => {
    const cleanName = String(displayName || '').trim().replace(/\s+/g, ' ').slice(0, 32);
    if (!cleanName) throw new Error('Enter a valid name (1–32 characters).');
    const database = getRoomDatabase(roomId);
    const roomSnap = await get(ref(database, `auctions/${roomId}/room`));
    if (!roomSnap.exists() || roomSnap.val()?.status !== 'waiting') throw new Error('Your name can only be changed before the auction starts.');
    await set(ref(database, `auctions/${roomId}/displayNames/${userId}`), cleanName);
    return cleanName;
  }, []);

  const kickPlayer = useCallback(async (roomId, playerObj) => {
    try {
      const rtdbRoomSnap = await get(ref(getRoomDatabase(roomId), `auctions/${roomId}/room`));
      if (!rtdbRoomSnap.exists()) return;
      const data = rtdbRoomSnap.val();

      // 1. Filter out the player and add to banned list
      const updatedPlayers = (data.players || []).filter(p => p.id !== playerObj.id);
      const updatedBanned = [...(data.bannedPlayers || []), playerObj.id];

      // 2. Update RTDB
      await updateRtdb(ref(getRoomDatabase(roomId), `auctions/${roomId}/room`), {
        players: updatedPlayers,
        bannedPlayers: updatedBanned,
        lastActivityAt: Date.now()
      });

      // Sync player removal to Supabase
      /*
      try {
        if (supabase) {
          await supabase.from('auctions').update({ players: updatedPlayers, banned_players: updatedBanned }).eq('id', roomId);
        }
      } catch (sErr) {}
      */

      // 3. Delete team in RTDB
      await set(ref(getRoomDatabase(roomId), `auctions/${roomId}/teams/${roomId}_${playerObj.id}`), null);

      // 4. Add to messages collection
      const msgRef = ref(getRoomDatabase(roomId), `auctions/${roomId}/messages`);
      await push(msgRef, {
        userId: 'system',
        userName: 'System',
        text: `${playerObj.name} has been removed from the session.`,
        type: 'log',
        timestamp: serverTimestampRtdb()
      });
    } catch (err) {
      // Error kicking player
    }
  }, []);

  // Listen to current auction state live
  const joinAuction = useCallback((auctionId, userId) => {
    if (!userId) return () => {};
    
    // Connect to the Firebase project assigned to this room. Server 2/3 require
    // a custom-token sign-in before RTDB listeners can authenticate; delaying
    // goOnline until that token is ready prevents listeners from racing an
    // unauthenticated socket on room entry.
    const roomServerId = getRoomServerId(auctionId);
    const roomDatabase = getRoomDatabase(auctionId);
    setLoading(true);
    let joinCancelled = false;
    const roomAuthReady = roomServerId === '3'
      ? ensureServer3Auth()
      : roomServerId === '2'
        ? ensureServer2Auth()
        : Promise.resolve(roomDatabase);
    roomAuthReady.then(() => {
      if (joinCancelled) return;
      try { goOnline(roomDatabase); } catch (e) {}
    }).catch((authError) => {
      if (joinCancelled) return;
      console.error('[Auction] Room server authentication failed:', authError?.message || authError);
      setLoading(false);
      handleFirebaseError(authError);
    });
    let auctionLoaded = false;
    let teamsLoaded = false;
    let messagesLoaded = false;
    // Flips when the RTDB socket is genuinely usable. A database that refused
    // the connection (most often the free plan's 100-session ceiling) never
    // gets here, which is what makes it the discriminator the watchdog needs.
    let socketConnected = false;

    const checkLoaded = () => {
      if (auctionLoaded && teamsLoaded && messagesLoaded) {
        setLoading(false);
      }
    };

    // ─── Connection watchdog ───
    // When a connection is refused the listeners below never fire at all: no
    // snapshot, no error callback, no kill reason. That is why this screen used
    // to load forever, and why the old 5s "timeout" here never helped — it read
    // `loading` from the render in which this callback was created, so it always
    // saw the initial `false`. Reporting "we cannot reach the database" is safe
    // here because a healthy socket connects in well under one tick.
    const watchdog = setInterval(() => {
      if (!shouldReportConnectionTrouble({ socketConnected, auctionLoaded })) return;
      reportConnectionTrouble();
    }, 5000);

    // ─── Real Presence Logic ───
    // Track online status in RTDB
    const myPresenceRef = ref(roomDatabase, `auctions/${auctionId}/presence/${userId}`);
    const connectedRef = ref(roomDatabase, '.info/connected');
    
    // ── Bug Fix: Declare shared state vars BEFORE any onValue subscriptions that reference them ──
    // Previously currentRoomData was declared at line 658 but referenced inside the onValue(connectedRef)
    // callback above at line 648. JavaScript 'let' is in the TDZ until its declaration line runs,
    // so if the callback fired before that point it threw: "Cannot access before initialization".
    let currentRoomData = null;
    let currentRtdbData = null;
    let currentPresences = {};
    let currentDisplayNames = {};
    const seededDisplayNameIds = new Set();
    let unsubConnected = null;
    let unsubPresence = null;
    let unsubDisplayNames = null;
    let unsubAuction = null;
    let unsubLive = null;
    let unsubTeams = null;
    let unsubMessages = null;
    let completedCleanupStarted = false;

    // Once final rankings are saved, keep the already-loaded results on screen
    // but stop room subscriptions so idle completed rooms do not keep streaming.
    const stopCompletedRoomListeners = () => {
      if (completedCleanupStarted) return;
      completedCleanupStarted = true;
      Promise.resolve().then(async () => {
        unsubConnected?.();
        unsubPresence?.();
        unsubLive?.();
        unsubTeams?.();
        unsubMessages?.();
        unsubAuction?.();
        clearInterval(watchdog);
        try {
          await set(myPresenceRef, { online: false, lastSeen: serverTimestampRtdb() });
        } catch (presenceError) {
          console.warn('Could not clear completed-room presence:', presenceError?.message || presenceError);
        }
        try { goOffline(roomDatabase); } catch (e) {}
      });
    };

    // Set presence status on connect/disconnect
    unsubConnected = onValue(connectedRef, async (snap) => {
      socketConnected = snap.val() === true;
      if (snap.val() === true) {
        // Reaching the server means any "cannot connect" notice is stale now.
        clearConnectionAlert();

        // We're connected (or reconnected)! Do something and set onDisconnect
        set(myPresenceRef, { 
          online: true, 
          lastSeen: serverTimestampRtdb() 
        });
        
        // When I disconnect, update this to offline
        onDisconnect(myPresenceRef).set({ 
          online: false, 
          lastSeen: serverTimestampRtdb() 
        });

      }
    });

    // ─── host_online (Supabase directory) ← RTDB presence mirror ───
    // The public directory reads a plain `host_online` boolean from Supabase, but
    // the RTDB is the source of truth for presence (its server-side onDisconnect
    // flips a member to offline even on a hard crash / closed tab). To keep
    // Supabase in sync WITHOUT a heartbeat, we mirror the derived value to
    // Supabase only when it actually changes, and only from a single elected
    // client (the online member with the lowest uid) so N members never cause
    // N writes per transition.
    let lastHostOnlineSynced = null; // last value we pushed (null = unknown)
    const syncHostOnline = (next) => {
      if (!supabase || next === lastHostOnlineSynced) return;
      lastHostOnlineSynced = next; // optimistic: parallel presence ticks won't double-write
      supabase
        .from('auctions')
        .update({ host_online: next })
        .eq('id', auctionId)
        .then(() => {})
        .catch(() => { lastHostOnlineSynced = null; }); // allow a later retry
    };


    const checkAndSet = () => {
      if (currentRoomData) {
        // The host seeds legacy participants' names once. Rules permit this only
        // for missing entries; after creation, only that UID can edit its name.
        if (currentRoomData.status === 'waiting' && currentRoomData.hostId === userId) {
          const roster = Array.isArray(currentRoomData.players) ? currentRoomData.players : Object.values(currentRoomData.players || {});
          roster.filter(Boolean).forEach((participant) => {
            const participantId = String(participant.id || participant.userId || '');
            if (!participantId || currentDisplayNames[participantId] || seededDisplayNameIds.has(participantId)) return;
            seededDisplayNameIds.add(participantId);
            const legacyName = String(participant.name || 'Manager').trim().slice(0, 32) || 'Manager';
            set(ref(roomDatabase, `auctions/${auctionId}/displayNames/${participantId}`), legacyName)
              .catch(() => seededDisplayNameIds.delete(participantId));
          });
        }
        // Map presence data to players array
        const playersWithPresence = (currentRoomData.players || []).map(p => ({
          ...p,
          name: currentDisplayNames[p.id] || p.name,
          teamName: TEAMS.find((franchise) => franchise.id === p.team)?.name || p.teamName,
          isOnline: !!currentPresences[p.id]?.online,
          lastSeen: currentPresences[p.id]?.lastSeen || null
        }));

        // Mirror the host's real presence to Supabase on transitions only.
        // Elect one reporter = the online member with the lowest uid, so exactly
        // one client writes per transition. Peers/spectators can be the reporter
        // too, which is what lets an abrupt host disconnect be reflected (the
        // RTDB onDisconnect flips presence server-side even if the host crashes).
        if (Object.keys(currentPresences).length > 0) {
          const reporterId = Object.keys(currentPresences)
            .filter((uid) => currentPresences[uid]?.online)
            .sort()[0];
          if (reporterId === userId) {
            syncHostOnline(!!currentPresences[currentRoomData.hostId]?.online);
          }
        }

        const roomAuctionType = currentRoomData.auctionType || 'mega';
        const effectiveOverseasLimit = roomAuctionType === 'mini' ? 8
          : roomAuctionType === 'sprint5' ? 2
          : roomAuctionType === 'sprint11' ? 4 : MEGA_OVERSEAS_LIMIT;
        setCurrentAuction({ 
          id: auctionId, 
          ...currentRoomData,
          // Apply the current mode quota to existing rooms as well as newly created rooms.
          overseasLimit: effectiveOverseasLimit,
          players: playersWithPresence,
          displayNames: currentDisplayNames,
          currentAuction: currentRtdbData || currentRoomData.currentAuction
        });
      }
    };

    // Per-user display names are isolated by UID-level database rules.
    const displayNamesRef = ref(roomDatabase, `auctions/${auctionId}/displayNames`);
    unsubDisplayNames = onValue(displayNamesRef, (snap) => {
      currentDisplayNames = snap.val() || {};
      checkAndSet();
    }, (error) => console.warn('[Auction] Display-name listener failed:', error?.message || error));

    // Presence listener (all users' presence)
    const presenceRef = ref(roomDatabase, `auctions/${auctionId}/presence`);
    unsubPresence = onValue(presenceRef, (snap) => {
      currentPresences = snap.val() || {};
      checkAndSet();
    });

    let didFallbackFetch = false;
    let didTeamsFallback = false;

    unsubAuction = onValue(ref(roomDatabase, `auctions/${auctionId}/room`), async (snapshot) => {
      if (snapshot.exists()) {
        const data = snapshot.val();
        
        // PROACTIVE BAN CHECK: Kick user if they are banned
        if (data.bannedPlayers && data.bannedPlayers.includes(userId)) {
           window.location.href = '/?error=kicked';
           return;
        }

        auctionLoaded = true;
        if (!data.playerOrder) {
          get(ref(roomDatabase, `auctions/${auctionId}/playerOrder`)).then(oSnap => {
            if (oSnap.exists()) data.playerOrder = oSnap.val();
            currentRoomData = data;
            checkAndSet();
          }).catch(() => {});
        }
        currentRoomData = data;
        checkAndSet();
        checkLoaded();
        if (data.status === 'completed') stopCompletedRoomListeners();
      } else if (!didFallbackFetch) {
        didFallbackFetch = true;
        // Wait 500ms grace period before hitting persistent store fallback
        setTimeout(async () => {
          if (auctionLoaded) return;
          try {
            let data = null;
            if (supabase) {
              const { data: sData } = await supabase.from('auctions').select('*').eq('id', auctionId).maybeSingle();
              if (sData) {
                data = {
                  id: sData.id,
                  hostId: sData.host_id,
                  hostName: sData.host_name,
                  status: sData.status,
                  auctionType: sData.auction_type || 'mega',
                  squadLimit: sData.squad_limit || 25,
                  overseasLimit: sData.overseas_limit || MEGA_OVERSEAS_LIMIT,
                  players: sData.players || [],
                  bannedPlayers: sData.banned_players || [],
                  settings: sData.settings || { bidTimer: DEFAULT_BID_TIMER_SECONDS, budget: 120 }
                };
              }
            }

            if (!data) {
              const fsDoc = await getDoc(doc(db, 'auctions', auctionId));
              if (fsDoc.exists()) data = fsDoc.data();
            }

            if (data) {
              if (data.bannedPlayers && data.bannedPlayers.includes(userId)) {
                 window.location.href = '/?error=kicked';
                 return;
              }
              auctionLoaded = true;
              currentRoomData = data;
              checkAndSet();
              checkLoaded();
              await updateRtdb(ref(roomDatabase, `auctions/${auctionId}/room`), data);
            } else {
              // Room not found in any store
              setLoading(false);
            }
          } catch(e) { handleFirebaseError(e); }
        }, 500);
      }
    }, (error) => {
      setLoading(false);
      handleFirebaseError(error);
    });

    unsubLive = onValue(ref(roomDatabase, `auctions/${auctionId}/live`), (snapshot) => {
      currentRtdbData = snapshot.val();
      checkAndSet();
    }, (error) => {
      handleFirebaseError(error);
    });


    unsubTeams = onValue(ref(roomDatabase, `auctions/${auctionId}/teams`), async (snapshot) => {
      if (snapshot.exists()) {
        teamsLoaded = true;
        const teamsObj = snapshot.val();
        const teamsArr = Object.values(teamsObj).map(t => ({ id: `${auctionId}_${t.userId}`, ...t }));
        setRoomTeams(teamsArr);
        
        if (userId) {
          const myTeam = teamsArr.find(t => t.id === `${auctionId}_${userId}`);
          if (myTeam) setTeam(myTeam);
          else setTeam(null);
        }
        checkLoaded();
      } else if (!didTeamsFallback) {
        didTeamsFallback = true;
        setTimeout(async () => {
          if (teamsLoaded) return;
          try {
            let teamsArr = [];
            if (supabase) {
              const { data: sTeams } = await supabase.from('teams').select('*').eq('auction_id', auctionId);
              if (sTeams && sTeams.length > 0) {
                teamsArr = sTeams.map(t => ({
                  id: t.id,
                  auctionId: t.auction_id,
                  userId: t.user_id,
                  teamId: t.team_id,
                  teamName: t.team_name,
                  budgetRemaining: t.budget_remaining ?? 120,
                  spent: t.spent || 0,
                  squad: t.squad || []
                }));
              }
            }

            if (teamsArr.length === 0) {
              const tq = query(collection(db, 'teams'), where('auctionId', '==', auctionId));
              const tSnap = await getDocs(tq);
              if (!tSnap.empty) {
                teamsArr = tSnap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
              }
            }

            teamsLoaded = true;
            setRoomTeams(teamsArr);

            if (userId) {
              const myTeam = teamsArr.find(t => t.id === `${auctionId}_${userId}` || t.userId === userId);
              if (myTeam) setTeam(myTeam);
              else setTeam(null);
            }
            checkLoaded();

            if (teamsArr.length > 0) {
              const teamsToSync = {};
              teamsArr.forEach(t => {
                teamsToSync[t.id] = t;
              });
              await updateRtdb(ref(roomDatabase, `auctions/${auctionId}/teams`), teamsToSync);
            }
          } catch(e) { handleFirebaseError(e); }
        }, 500);
      }
    }, (error) => {
      setLoading(false);
      handleFirebaseError(error);
    });

    // Keep the complete room chat history available while this room exists.
    // Do not cap this subscription with limitToLast(), which hides older messages
    // as new messages arrive.
    const msgQuery = ref(roomDatabase, `auctions/${auctionId}/messages`);
    unsubMessages = onValue(msgQuery, (snapshot) => {
      messagesLoaded = true;
      if (snapshot.exists()) {
        const msgs = [];
        snapshot.forEach(child => {
          msgs.push({ id: child.key, ...child.val() });
        });
        setMessages(msgs);
      } else {
        setMessages([]);
      }
      checkLoaded();
    }, (error) => {
      setLoading(false);
      handleFirebaseError(error);
    });

    return () => {
      joinCancelled = true;
      clearInterval(watchdog);
      unsubConnected();
      unsubPresence();
      if (unsubDisplayNames) unsubDisplayNames();
      unsubAuction();
      unsubLive();
      unsubTeams();
      unsubMessages();
      // Set offline on component unmount
      set(myPresenceRef, { online: false, lastSeen: serverTimestampRtdb() });

      // Mark the room offline in the directory when the HOST leaves. This is the
      // only writer for the "lone host leaves / no peers left to mirror" case;
      // otherwise the peer-elected presence mirror handles offline transitions.
      if (currentRoomData && currentRoomData.hostId === userId) {
        syncHostOnline(false);
      }

      setCurrentAuction(null);
      setTeam(null);
      setRoomTeams([]);
      setMessages([]);

      // Immediately close RTDB connection when leaving auction room/lobby to free up connection quota
      try { goOffline(roomDatabase); } catch (e) {}
    };
  }, [user]);

const markMessageSeen = useCallback(async (roomId, messageId, userId, seenBy) => {
    if (!user || !roomId || !messageId || !userId || user.uid !== userId) return;
    const serverId = getRoomServerId(roomId);
    if (serverId === '2') await ensureServer2Auth();
    else if (serverId === '3') await ensureServer3Auth();
    const roomDatabase = getRoomDatabase(roomId);
    await set(ref(roomDatabase, `auctions/${roomId}/messages/${messageId}/seenBy/${userId}`), seenBy);
  }, [user]);

    const sendMessage = useCallback(async (roomId, text, type = 'text') => {
    if (!user || !roomId) return;
    // Bot identities are auction placeholders, never real chat participants.
    if (/^(bot[_-]|auctionbot[_-])/i.test(user.uid)) {
      throw new Error('Bots are not allowed to send chat messages.');
    }
    const roomPlayer = currentAuction?.id === roomId
      ? (currentAuction.players || []).find((player) => player.id === user.uid)
      : null;
    if (roomPlayer?.isBot) {
      throw new Error('Bots are not allowed to send chat messages.');
    }
    const msgRef = ref(getRoomDatabase(roomId), `auctions/${roomId}/messages`);
    await push(msgRef, {
      userId: user.uid,
      userName: user.displayName || 'Manager',
      teamId: roomPlayer?.team || null,
      isSpectator: !roomPlayer?.team,
      text,
      type,
      timestamp: serverTimestampRtdb()
    });
    // Members may write the dedicated heartbeat child, not the host-only /room parent.
    await set(ref(getRoomDatabase(roomId), `auctions/${roomId}/room/lastActivityAt`), Date.now());
    if (type === 'text') void trackAnalyticsEvent('chat_message', roomId);
  }, [user, currentAuction]);

  const placeBid = useCallback(async (amount) => {
    if (!currentAuction) throw new Error("Auction not found!");
    if (!user) throw new Error("Please log in to bid!");
    if (!team) throw new Error("You must select a team in the lobby to participate!");
    if (currentAuction.bannedPlayers && currentAuction.bannedPlayers.includes(user.uid)) {
      throw new Error("You have been removed from this auction and cannot bid.");
    }
    if (currentAuction.currentAuction?.status !== 'bidding') throw new Error("Auction is not accepting bids right now.");
    // Raising your own current bid is allowed for quick-bid buttons.

    // Squad limit check
    const squadLimit = currentAuction.squadLimit || 25;
    if (team.squad && team.squad.length >= squadLimit) {
      throw new Error(`You have reached the squad limit of ${squadLimit} players!`);
    }

    // Overseas limit check
    const player = IPL_PLAYERS.find(p => p.id === currentAuction.currentAuction?.playerId);
    const isOverseas = player && player.country !== 'IND';
    const overseasLimit = currentAuction.auctionType === 'mini' ? 8 : (currentAuction.overseasLimit || MEGA_OVERSEAS_LIMIT);
    if (isOverseas && team.squad) {
      const currentOverseasCount = team.squad.reduce((count, s) => {
        const pInfo = IPL_PLAYERS.find(p => p.id === (typeof s === 'string' ? s : s.id));
        return pInfo && pInfo.country !== 'IND' ? count + 1 : count;
      }, 0);
      if (currentOverseasCount >= overseasLimit) {
        throw new Error(`You have reached the overseas quota of ${overseasLimit} players for this mode!`);
      }
    }

    // Validate the requested final bid amount (quick bids may exceed the normal increment).
    const cBidSnapshot = currentAuction.currentAuction?.currentBid || 0;
    const normalNextBid = getNextBidAmount(cBidSnapshot, player?.basePrice || 0, player?.set);
    const requestedAmount = Number(amount ?? normalNextBid);
    if (!Number.isFinite(requestedAmount) || requestedAmount < normalNextBid) {
      throw new Error('Bid amount is below the minimum next bid.');
    }
    const myBudget = Number(team.budgetRemaining || 0);
    if (myBudget < requestedAmount) {
      throw new Error('Insufficient budget to place this bid.');
    }

    const liveRef = ref(getRoomDatabase(currentAuction.id), `auctions/${currentAuction.id}/live`);
    let txResult;
    try {
      txResult = await runTransactionRtdb(liveRef, (currentData) => {
        if (!currentData) return currentData;
        if (currentData.status !== 'bidding') return; // normal abort
        // Allow the current high bidder to raise their own bid via quick-bid.

        const now = getSyncedTime();
        // Server-side guard: Reject late bids if timer has already expired
        if (currentData.timerEndsAt && now >= currentData.timerEndsAt) {
          return; // normal abort
        }

        const cBid = currentData.currentBid || 0;
        const minAmount = getNextBidAmount(cBid, IPL_PLAYERS.find(p => p.id === currentData.playerId)?.basePrice || 0, IPL_PLAYERS.find(p => p.id === currentData.playerId)?.set);
        const nAmount = amount == null ? minAmount : requestedAmount;
        if (nAmount < minAmount) return; // another bid changed the baseline; require a fresh click

        // Guard: Abort retried transaction if updated bid exceeds user's budget
        if (nAmount > myBudget) return;

        currentData.currentBid = nAmount;
        currentData.highBidderId = user.uid;
        currentData.highBidderName = user.displayName || 'Manager';
        currentData.highBidderTeamId = team.teamId;
        currentData.timerEndsAt = now + (currentAuction.settings?.bidTimer || DEFAULT_BID_TIMER_SECONDS) * 1000;
        currentData.lastActivityAt = now;

        return currentData;
      });
    } catch (error) {
      const errorCode = error?.code || 'unknown';
      const errorMessage = error?.message || String(error);
      reportGuardianError({
        operation: 'bidding',
        severity: 'critical',
        message: `Firebase bid transaction failed [${errorCode}]: ${errorMessage}`,
        roomId: currentAuction.id,
        fingerprint: `bid-transaction-error:${errorCode}`
      });
      throw error;
    }

    if (!txResult.committed) {
      // Firebase uses committed=false for intentional aborts as well as
      // transactions that do not write. These are normal bid-race/validation
      // outcomes and must not be reported as critical infrastructure errors.
      throw new Error("Bid failed: Another manager placed a higher bid or timer expired.");
    }
    void trackAnalyticsEvent('bid', currentAuction.id);
  }, [currentAuction, user, team, getSyncedTime]);

  const decideRetention = useCallback(async (roomId, decision) => {
    if (!user?.uid || !['accept', 'decline', 'match', 'decline_counter'].includes(decision)) {
      throw new Error('Invalid RTM decision.');
    }

    // Do not wait for the sync-readiness flag after the RTM countdown has begun.
    // That wait can consume the entire short initial decision window. The RTDB
    // transaction is the authority; use the cached server-adjusted clock and
    // record the phase transition atomically.
    const database = getRoomDatabase(roomId);
    const roomSnapshot = await get(ref(database, `auctions/${roomId}/room`));
    if (roomSnapshot.exists() && roomSnapshot.val()?.auctionType === 'mini') throw new Error('RTM is disabled in Mini Auction.');
    const liveRef = ref(database, `auctions/${roomId}/live`);
    // Capture when the manager actually clicked. A slow network must not turn an on-time
    // choice into a rejection merely because the transaction reaches Firebase near expiry.
    const decisionStartedAt = getSyncedTime();
    const result = await runTransactionRtdb(liveRef, (currentData) => {
      if (!currentData || currentData.status !== 'processing_sale') return;
      const offer = currentData.retentionOffer;
      if (!offer || offer.status !== 'pending') return;
      const expiresAt = Number(offer.expiresAt);
      // Allow a small network/UI scheduling grace for a click made at the countdown
      // boundary. Store the decision at the deadline so settlement treats it as on-time.
      if (decisionStartedAt > expiresAt + 1500) return;
      const now = Math.min(decisionStartedAt, expiresAt);
      const isInitialDecision = offer.phase === 'initial_decision';
      const isMatchDecision = offer.phase === 'match_decision';
      if (isInitialDecision) {
        if (offer.eligibleUserId !== user.uid || !['accept', 'decline'].includes(decision)) return;
        if (decision === 'accept') {
          // Persist the affirmative choice as well as advancing the phase, so
          // every client can distinguish an exercised RTM from an unanswered offer.
          offer.rtmUsed = true;
          offer.phase = 'counter_bid';
          offer.decision = 'accept';
          offer.decidedBy = user.uid;
          offer.decidedAt = now;
          offer.expiresAt = now + 15000;
        } else {
          offer.decision = 'decline';
          offer.decidedBy = user.uid;
          offer.decidedAt = now;
        }
      } else if (isMatchDecision) {
        if (offer.eligibleUserId !== user.uid || !['match', 'decline_counter'].includes(decision)) return;
        offer.decision = decision;
        offer.decidedBy = user.uid;
        offer.decidedAt = now;
      } else {
        return;
      }
      return currentData;
    });

    if (!result.committed) {
      const latest = result.snapshot?.val();
      const offer = latest?.retentionOffer;
      reportGuardianError({ operation: 'rtm', severity: 'critical', message: 'RTM decision transaction was not committed', roomId, fingerprint: 'rtm-decision-not-committed' });
      console.error('[RTM] Decision transaction not committed', {
        roomId, decision, uid: user.uid, status: latest?.status,
        phase: offer?.phase, offerStatus: offer?.status,
        eligibleUserId: offer?.eligibleUserId, expiresAt: offer?.expiresAt,
        serverTime: getSyncedTime()
      });
      throw new Error('Your RTM decision was not saved. Please try again immediately if the offer is still open.');
    }
  }, [user, getSyncedTime]);

  const submitRetentionCounterBid = useCallback(async (roomId, amount) => {
    if (!user?.uid || !Number.isFinite(Number(amount))) throw new Error('Enter a valid counter-bid amount.');
    // Do not spend the short RTM counter-bid window waiting for the server-time
    // readiness flag. As with decideRetention, the RTDB transaction remains
    // authoritative; use the cached server-adjusted clock for the expiry check.
    const liveRef = ref(getRoomDatabase(roomId), `auctions/${roomId}/live`);
    // These reads are independent. Run them together so a short RTM window is
    // not consumed by two sequential network round trips before the transaction.
    const [roomSnap, teamSnap] = await Promise.all([
      get(ref(getRoomDatabase(roomId), `auctions/${roomId}/room`)),
      get(ref(getRoomDatabase(roomId), `auctions/${roomId}/teams/${roomId}_${user.uid}`))
    ]);
    const roomData = roomSnap.exists() ? roomSnap.val() : {};
    if (roomData.auctionType === 'mini') throw new Error('RTM is disabled in Mini Auction.');
    const teamData = teamSnap.exists() ? teamSnap.val() : {};
    const counterBid = Number(Number(amount).toFixed(2));
    const result = await runTransactionRtdb(liveRef, (currentData) => {
      if (!currentData || currentData.status !== 'processing_sale') return;
      const offer = currentData.retentionOffer;
      if (!offer || offer.status !== 'pending' || offer.phase !== 'counter_bid' || offer.buyerId !== user.uid) return;
      if (getSyncedTime() > Number(offer.expiresAt)) return;
      if (counterBid <= Number(offer.bid)) return;
      if (counterBid > Number(teamData.budgetRemaining ?? roomData.settings?.budget ?? 120)) return;
      if (counterBid > Number(teamData.budgetRemaining ?? roomData.settings?.budget ?? 120) + Number(teamData.spent || 0)) return;
      offer.counterBid = counterBid;
      offer.phase = 'match_decision';
      offer.decision = null;
      // The original franchise gets 10 seconds to match or decline the counter-bid.
      offer.expiresAt = getSyncedTime() + 10000;
      currentData.currentBid = counterBid;
      return currentData;
    });
    if (!result.committed) {
      throw new Error('Counter-bid must be higher than the current price and within your remaining budget.');
    }
  }, [user, getSyncedTime]);

  const updatePlayerTeam = useCallback(async (roomId, userId, newTeamId) => {
    const rtdbRoomSnap = await get(ref(getRoomDatabase(roomId), `auctions/${roomId}/room`));
    if (!rtdbRoomSnap.exists()) return;
    
    const data = rtdbRoomSnap.val();
    const teamDetails = TEAMS.find(t => t.id === newTeamId);
    const botUserId = `bot_${newTeamId}`;
    const playersRef = ref(getRoomDatabase(roomId), `auctions/${roomId}/room/players`);

    // CRITICAL SYNC FIX: team selection also uses a transaction so simultaneous
    // selections cannot overwrite joins or claim the same franchise.
    const teamRosterTx = await runTransactionRtdb(playersRef, (currentRoster) => {
      const roster = Array.isArray(currentRoster)
        ? currentRoster.filter(Boolean)
        : Object.values(currentRoster || {}).filter(Boolean);
      const playerIndex = roster.findIndex(p => p && (p.id === userId || p.userId === userId));
      const existingUser = playerIndex >= 0 ? roster[playerIndex] : null;
      const teamOwner = roster.find(p => p && p.team === newTeamId
        && (p.id !== userId && p.userId !== userId)
        && !(p.isBot && (p.id === botUserId || p.team === newTeamId)));
      if (teamOwner) return;

      // Human players may replace the bot occupying the selected franchise.
      const rosterWithoutBot = roster.filter(p =>
        !(p && p.isBot && (p.team === newTeamId || p.id === botUserId))
      );
      const updatedUser = {
        ...(existingUser || {}),
        id: userId,
        name: existingUser?.name || user?.displayName || user?.email || 'Manager',
        team: newTeamId,
        teamName: teamDetails?.name || 'Unknown',
        isHost: !!existingUser?.isHost
      };
      const updatedRoster = rosterWithoutBot.filter(p => !(p && (p.id === userId || p.userId === userId)));
      updatedRoster.push(updatedUser);
      const seen = new Set();
      return updatedRoster.filter(p => {
        const participantId = String(p?.id || p?.userId || '');
        if (!participantId || seen.has(participantId)) return false;
        seen.add(participantId);
        return true;
      });
    });
    if (!teamRosterTx.committed) {
      throw new Error(`The ${newTeamId} franchise was selected by another participant. Please choose another team.`);
    }

    // Write only to the child paths explicitly permitted for room members.
    await set(ref(getRoomDatabase(roomId), `auctions/${roomId}/room/lastActivityAt`), Date.now());

    /*
    try {
      if (supabase) {
        await supabase.from('auctions').update({ players: updatedPlayers }).eq('id', roomId);
      }
    } catch (sErr) {}
    */

    // Remove the replaced bot's franchise data, then update/create the human team.
    await set(ref(getRoomDatabase(roomId), `auctions/${roomId}/teams/${roomId}_${botUserId}`), null);
    // Update RTDB team node (0 Firestore cost in lobby!)
    const rtdbTeamSnap = await get(ref(getRoomDatabase(roomId), `auctions/${roomId}/teams/${roomId}_${userId}`));
    const isMiniAuction = data.auctionType === 'mini';
    const miniTeamState = isMiniAuction ? getMiniAuctionTeamSeed(newTeamId) : null;
    if (rtdbTeamSnap.exists()) {
      await updateRtdb(ref(getRoomDatabase(roomId), `auctions/${roomId}/teams/${roomId}_${userId}`), {
        teamId: newTeamId,
        teamName: teamDetails?.name || 'Unknown',
        ...(miniTeamState || {})
      });
    } else {
      const teamDataToSet = {
        auctionId: roomId,
        userId: userId,
        teamId: newTeamId,
        teamName: teamDetails?.name || 'Unknown',
        budgetRemaining: miniTeamState ? miniTeamState.budgetRemaining : (data.settings?.budget || 120.0),
        spent: miniTeamState ? miniTeamState.spent : 0,
        squad: miniTeamState ? miniTeamState.squad : [],
        retentionCardsRemaining: isMiniAuction ? 0 : 2
      };
      await updateRtdb(ref(getRoomDatabase(roomId), `auctions/${roomId}/teams/${roomId}_${userId}`), teamDataToSet);
    }
  }, [user]);
  
  const updateRoomSettings = useCallback(async (roomId, settings) => {
    await updateRtdb(ref(getRoomDatabase(roomId), `auctions/${roomId}/room`), { settings, lastActivityAt: Date.now() });
  }, []);

  const pauseAuction = useCallback(async (roomId) => {
    if (!user || !currentAuction || currentAuction.hostId !== user.uid) return;

    const liveRef = ref(getRoomDatabase(roomId), `auctions/${roomId}/live`);
    const msgRef = ref(getRoomDatabase(roomId), `auctions/${roomId}/messages`);
    const now = getSyncedTime();

    // Keep processing_sale intact during RTM. Changing its status to "paused"
    // is rejected by the RTDB lifecycle validation while an RTM offer is pending.
    // A separate pause flag freezes the RTM timers without losing the decision.
    await runTransactionRtdb(liveRef, (live) => {
      if (!live || live.isPaused || ['sold', 'unsold'].includes(live.status)) return;
      live.isPaused = true;
      live.pausedAt = now;
      live.pausedFromStatus = live.status;
      if (live.status === 'bidding') {
        live.pausedTimerRemainingMs = Math.max(0, Number(live.timerEndsAt || now) - now);
        live.status = 'paused';
      }
      return live;
    });

    await push(msgRef, {
      userId: 'system',
      userName: 'System',
      text: `Auction PAUSED by Admin`,
      type: 'log',
      timestamp: serverTimestampRtdb()
    });
  }, [user, currentAuction, getSyncedTime]);

  const resumeAuction = useCallback(async (roomId) => {
    if (!user || !currentAuction || currentAuction.hostId !== user.uid) return;

    const liveRef = ref(getRoomDatabase(roomId), `auctions/${roomId}/live`);
    const msgRef = ref(getRoomDatabase(roomId), `auctions/${roomId}/messages`);
    const now = getSyncedTime();

    await runTransactionRtdb(liveRef, (live) => {
      if (!live || !live.isPaused) return;
      const pausedDuration = Math.max(0, now - Number(live.pausedAt || now));

      if (live.status === 'paused') {
        live.status = live.pausedFromStatus || 'bidding';
        live.timerEndsAt = now + Math.max(0, Number(live.pausedTimerRemainingMs || 0));
      } else if (live.status === 'processing_sale' && live.retentionOffer?.status === 'pending') {
        // Freeze the current RTM phase countdown for the entire pause duration.
        live.retentionOffer.expiresAt = Number(live.retentionOffer.expiresAt || now) + pausedDuration;
      }

      delete live.isPaused;
      delete live.pausedAt;
      delete live.pausedFromStatus;
      delete live.pausedTimerRemainingMs;
      return live;
    });

    await remove(ref(getRoomDatabase(roomId), `auctions/${roomId}/pauseRequests`));
    await push(msgRef, {
      userId: 'system',
      userName: 'System',
      text: `Auction RESUMED by Admin`,
      type: 'log',
      timestamp: serverTimestampRtdb()
    });
  }, [getSyncedTime, user, currentAuction]);

  // End the bidding phase and open the shared three-minute Playing XI window.
  const endAuction = useCallback(async (roomId) => {
    if (!user || !currentAuction || currentAuction.hostId !== user.uid) return;
    const roomRef = ref(getRoomDatabase(roomId), `auctions/${roomId}/room`);
    const roomSnap = await get(roomRef);
    if (!roomSnap.exists()) throw new Error('Auction room not found');
    const roomData = roomSnap.val();
    if (roomData.hostId !== user.uid) throw new Error('Only the host can end the auction');
    if (roomData.status === 'awaiting_xi' || roomData.status === 'analyzing' || roomData.status === 'completed') return;
    // Only MEGA requires a submitted Playing XI and keeps its 18-player minimum.
    // Classic and every Sprint variant are ranked from the complete squad.
    const isMegaAuction = (roomData.auctionType || 'mega') === 'mega';
    const requiresPlayingXI = ['mega', 'mini'].includes(roomData.auctionType || 'mega');
    const usesSquadBalanceAnalysis = !requiresPlayingXI;
    const disqualifiedNames = [];
    const teamsRef = ref(getRoomDatabase(roomId), `auctions/${roomId}/teams`);
    const teamsSnap = await get(teamsRef);
    const teamsData = teamsSnap.val() || {};
    const teamUpdates = {};
    Object.entries(teamsData).forEach(([teamKey, teamData]) => {
      if (!teamData?.teamId || teamData.teamId === 'NONE') return;
      const squadCount = Array.isArray(teamData.squad) ? teamData.squad.length : 0;
      const disqualified = isMegaAuction && squadCount < 18;
      teamUpdates[`${teamKey}/disqualified`] = disqualified;
      teamUpdates[`${teamKey}/disqualificationReason`] = disqualified
        ? `Only ${squadCount} players bought; at least 18 are required.`
        : null;
      teamUpdates[`${teamKey}/squadCountAtEnd`] = squadCount;
      if (disqualified) disqualifiedNames.push(`${teamData.teamName || teamData.teamId} (${squadCount}/18)`);
    });
    if (Object.keys(teamUpdates).length) await updateRtdb(teamsRef, teamUpdates);

    const endedAt = getSyncedTime();
    const deadline = usesSquadBalanceAnalysis ? endedAt : endedAt + PLAYING_XI_DEADLINE_MS;
    await updateRtdb(roomRef, {
      status: 'awaiting_xi',
      xiSubmissionStartedAt: endedAt,
      xiSubmissionDeadline: deadline,
      winnerAnalysisStatus: 'collecting',
      minimumSquadSize: isMegaAuction ? 18 : null
    });
    const ruleMessage = isMegaAuction
      ? ` Minimum squad size is 18; franchises below 18 are disqualified. ${disqualifiedNames.length ? `Disqualified: ${disqualifiedNames.join(', ')}.` : 'All franchises met the minimum squad size.'}`
      : '';
    await push(ref(getRoomDatabase(roomId), `auctions/${roomId}/messages`), {
      userId: 'system', userName: 'System',
      text: usesSquadBalanceAnalysis
        ? 'Auction ended. AI is now analyzing every franchise squad for overall team balance.'
        : `Auction ended. Submit your ordered Playing XI and choose Impact Players for chasing and defending within 5 minutes.${ruleMessage}`,
      type: 'log', timestamp: serverTimestampRtdb()
    });
  }, [user, currentAuction, getSyncedTime]);

  const submitPlayingXI = useCallback(async (roomId, startingXI, impactPlayerChasing, impactPlayerDefending = impactPlayerChasing) => {
    if (!user) throw new Error('Sign in to submit your Playing XI');
    const roomSnap = await get(ref(getRoomDatabase(roomId), `auctions/${roomId}/room`));
    if (!roomSnap.exists()) throw new Error('Auction room not found');
    const roomData = roomSnap.val();
    if (roomData.status !== 'awaiting_xi') throw new Error('Playing XI submissions are closed');
    if (getSyncedTime() > Number(roomData.xiSubmissionDeadline || 0)) throw new Error('Submission deadline has passed');
    const teamSnap = await get(ref(getRoomDatabase(roomId), `auctions/${roomId}/teams/${roomId}_${user.uid}`));
    if (!teamSnap.exists()) throw new Error('Your franchise squad was not found');
    const teamData = teamSnap.val();
    if (/^(bot[_-]|auctionbot[_-])/i.test(user.uid) || (roomData.players || []).some((player) => player?.id === user.uid && player.isBot)) {
      throw new Error('Bots cannot submit a Playing XI. The site selects their best eligible XI automatically.');
    }
    if (teamData.disqualified) {
      throw new Error(teamData.disqualificationReason || 'Your franchise is disqualified because it bought fewer than 18 players');
    }
    if (!validatePlayingXIOptions(startingXI, impactPlayerChasing, impactPlayerDefending, teamData.squad || [], IPL_PLAYERS)) {
      const uniqueSelected = [...new Map([...(startingXI || []), impactPlayerChasing, impactPlayerDefending].filter(Boolean).map((item) => {
        const id = typeof item === 'string' ? item : item?.id;
        return [id, item];
      })).values()];
      const overseasCount = uniqueSelected.filter((item) => {
        const playerId = typeof item === 'string' ? item : item?.id;
        const player = IPL_PLAYERS.find((candidate) => candidate.id === playerId);
        return player && player.country !== 'IND';
      }).length;
      if (overseasCount > 4) {
        throw new Error('Your 11 starters and both Impact Player choices can include a maximum of 4 unique overseas players combined.');
      }
      throw new Error('Choose 11 different starters in order and select an Impact Player for both chasing and defending from your squad. The two Impact slots may use the same player.');
    }
    await updateRtdb(ref(getRoomDatabase(roomId), `auctions/${roomId}/teams/${roomId}_${user.uid}`), {
      playingXI: {
        startingXI,
        impactPlayerChasing,
        impactPlayerDefending,
        impactPlayer: impactPlayerChasing,
        submittedAt: getSyncedTime(),
        autoSelected: false
      }
    });
    await push(ref(getRoomDatabase(roomId), `auctions/${roomId}/messages`), {
      userId: 'system', userName: 'System',
      text: `${teamData.teamName || teamData.teamId} submitted its Playing XI.`,
      type: 'log', timestamp: serverTimestampRtdb()
    });
  }, [user, getSyncedTime]);

  // One client claims the analysis phase transactionally after the deadline.
  // All other clients observe the same persisted result through the room listener.
  const finalizeWinnerAnalysis = useCallback(async (roomId) => {
    const roomRef = ref(getRoomDatabase(roomId), `auctions/${roomId}/room`);
    const roomSnap = await get(roomRef);
    if (!roomSnap.exists()) return;
    const roomData = roomSnap.val();

    // Winner analysis updates the complete room document. Firebase rules reserve
    // writes to that node for the host, so guests must observe the result rather
    // than attempting the room-level transaction themselves.
    if (!user || roomData.hostId !== user.uid) return;
    if (roomData.status !== 'awaiting_xi') return;

    // Classic and Sprint analyze the full squad; MEGA and MINI require submitted Playing XI.
    const isMegaAuction = (roomData.auctionType || 'mega') === 'mega';
    const requiresPlayingXI = ['mega', 'mini'].includes(roomData.auctionType || 'mega');
    const usesSquadBalanceAnalysis = !requiresPlayingXI;
    const readinessRef = ref(getRoomDatabase(roomId), `auctions/${roomId}/teams`);
    const readinessSnap = await get(readinessRef);
    const readinessData = readinessSnap.val() || {};
    const allParticipatingTeams = Object.entries(readinessData)
      .filter(([, t]) => t?.teamId && t.teamId !== 'NONE');
    // Enforce the 18-player minimum only in MEGA, including auctions that
    // reach this phase through the natural end-of-bidding path.
    if (isMegaAuction) {
      const disqualificationUpdates = {};
      for (const [teamKey, team] of allParticipatingTeams) {
        const squadCount = Array.isArray(team.squad) ? team.squad.length : 0;
        const disqualified = squadCount < 18;
        team.disqualified = disqualified;
        team.disqualificationReason = disqualified
          ? `You need to buy minimum 18 players, but you bought only ${squadCount} players. So you are disqualified.`
          : null;
        disqualificationUpdates[`${teamKey}/disqualified`] = disqualified;
        disqualificationUpdates[`${teamKey}/disqualificationReason`] = team.disqualificationReason;
        disqualificationUpdates[`${teamKey}/squadCountAtEnd`] = squadCount;
      }
      if (Object.keys(disqualificationUpdates).length) {
        await updateRtdb(readinessRef, disqualificationUpdates);
      }
    }
    const readinessTeams = allParticipatingTeams
      .map(([, team]) => team)
      .filter((team) => !team.disqualified);
    const noEligibleMegaFranchises = isMegaAuction
      && allParticipatingTeams.length > 0
      && readinessTeams.length === 0;

    // Bots never submit a Playing XI. For Mega auctions, the host selects and
    // persists their best eligible XI from the squad using the site's selector.
    if (!usesSquadBalanceAnalysis) {
      const roomPlayers = Array.isArray(roomData.players) ? roomData.players : Object.values(roomData.players || {});
      const botIds = new Set(roomPlayers.filter((player) => player?.isBot || /^(bot[_-]|auctionbot[_-])/i.test(String(player?.id || ''))).map((player) => player.id));
      for (const [teamKey, botTeam] of Object.entries(readinessData)) {
        if (!botTeam?.teamId || botTeam.teamId === 'NONE' || botTeam.disqualified) continue;
        const botUserId = String(botTeam.userId || '').trim();
        if (!botIds.has(botUserId) && !/^(bot[_-]|auctionbot[_-])/i.test(botUserId)) continue;
        const saved = botTeam.playingXI;
        const alreadyValid = saved?.startingXI?.length === 11 && Boolean(saved?.impactPlayerChasing || saved?.impactPlayer) && Boolean(saved?.impactPlayerDefending || saved?.impactPlayer)
          && validatePlayingXIOptions(saved.startingXI, saved.impactPlayerChasing || saved.impactPlayer, saved.impactPlayerDefending || saved.impactPlayer, botTeam.squad || [], IPL_PLAYERS);
        if (alreadyValid) continue;
        const selection = autoSelectBestXI(botTeam.squad || [], IPL_PLAYERS);
        if (!selection.startingXI?.length || !selection.impactPlayerChasing || !selection.impactPlayerDefending
          || !validatePlayingXIOptions(selection.startingXI, selection.impactPlayerChasing, selection.impactPlayerDefending, botTeam.squad || [], IPL_PLAYERS)) {
          throw new Error(`Could not automatically select an eligible Playing XI for bot franchise ${botTeam.teamName || botTeam.teamId}.`);
        }
        await updateRtdb(ref(getRoomDatabase(roomId), `auctions/${roomId}/teams/${teamKey}`), {
          playingXI: {
            startingXI: selection.startingXI,
            impactPlayer: selection.impactPlayerChasing,
            impactPlayerChasing: selection.impactPlayerChasing,
            impactPlayerDefending: selection.impactPlayerDefending,
            autoSelected: true,
            selectionStatus: 'bot_auto_selected',
            submittedAt: getSyncedTime(),
            autoSelectedAt: getSyncedTime()
          }
        });
        botTeam.playingXI = { ...selection, autoSelected: true, selectionStatus: 'bot_auto_selected', submittedAt: getSyncedTime() };
      }
    }

    const allSubmitted = noEligibleMegaFranchises || (readinessTeams.length >= 2 && readinessTeams.every((t) =>
      t.playingXI?.startingXI?.length === 11 && Boolean(t.playingXI?.impactPlayerChasing || t.playingXI?.impactPlayer) && Boolean(t.playingXI?.impactPlayerDefending || t.playingXI?.impactPlayer)
    ));
    const deadlinePassed = getSyncedTime() >= Number(roomData.xiSubmissionDeadline || 0);
    if (!usesSquadBalanceAnalysis && !deadlinePassed && !allSubmitted) return;

    const claim = await runTransactionRtdb(roomRef, (current) => {
      if (!current || current.status !== 'awaiting_xi') return;
      const stillBeforeDeadline = getSyncedTime() < Number(current.xiSubmissionDeadline || 0);
      if (!usesSquadBalanceAnalysis && stillBeforeDeadline && !allSubmitted) return;
      return { ...current, status: 'analyzing', winnerAnalysisStatus: 'analyzing' };
    });
    if (!claim.committed) return;

    try {
      const teamsSnap = await get(ref(getRoomDatabase(roomId), `auctions/${roomId}/teams`));
      const teamsData = teamsSnap.val() || {};
      const allFranchises = Object.values(teamsData).filter((t) => t?.teamId && t.teamId !== 'NONE');
      const franchises = allFranchises.filter((t) => !t.disqualified);
      const disqualifiedFranchises = allFranchises.filter((t) => t.disqualified);
      const payload = [];
      const toFullPlayer = (item) => {
        const id = typeof item === 'string' ? item : item?.id;
        const catalog = IPL_PLAYERS.find((p) => p.id === id) || {};
        return { ...catalog, ...((typeof item === 'object' && item) || {}), id };
      };
      for (const [teamKey, t] of Object.entries(teamsData)) {
        if (!t?.teamId || t.teamId === 'NONE' || t.disqualified) continue;
        const squad = Array.isArray(t.squad) ? t.squad : [];
        const fullSquad = squad.map(toFullPlayer);
        if (usesSquadBalanceAnalysis) {
          payload.push({
            franchiseId: t.teamId,
            franchiseName: t.teamName || t.teamId,
            submittedXI: [],
            fullSquad,
            autoSelected: false
          });
          continue;
        }
        const savedXI = t.playingXI;
        const savedChasing = savedXI?.impactPlayerChasing || savedXI?.impactPlayer;
        const savedDefending = savedXI?.impactPlayerDefending || savedXI?.impactPlayer;
        const savedIsValid = savedXI?.startingXI?.length === 11
          && Boolean(savedChasing) && Boolean(savedDefending)
          && validatePlayingXIOptions(savedXI.startingXI, savedChasing, savedDefending, squad, IPL_PLAYERS);
        const selection = savedIsValid
          ? savedXI
          : autoSelectBestXI(squad, IPL_PLAYERS);
        const selectedChasing = selection.impactPlayerChasing || selection.impactPlayer;
        const selectedDefending = selection.impactPlayerDefending || selection.impactPlayer;
        if (!selection.startingXI?.length || !selectedChasing || !selectedDefending
          || !validatePlayingXIOptions(selection.startingXI, selectedChasing, selectedDefending, squad, IPL_PLAYERS)) {
          throw new Error(`Could not automatically select an eligible Playing XI for ${t.teamName || t.teamId}. Please check that the franchise squad has enough eligible players.`);
        }

        const autoSelected = !savedIsValid || Boolean(savedXI.autoSelected);

        // Persist the fallback selection so it survives refreshes/rejoins and
        // the result shown to the franchise matches the XI sent to Gemini.
        if (!savedIsValid) {
          await updateRtdb(ref(getRoomDatabase(roomId), `auctions/${roomId}/teams/${teamKey}`), {
            playingXI: {
              startingXI: selection.startingXI.map(toFullPlayer),
              impactPlayer: toFullPlayer(selectedChasing),
              impactPlayerChasing: toFullPlayer(selectedChasing),
              impactPlayerDefending: toFullPlayer(selectedDefending),
              autoSelected: true,
              selectionStatus: 'auto_selected',
              submittedAt: getSyncedTime(),
              autoSelectedAt: getSyncedTime()
            }
          });
        }

        payload.push({
          franchiseId: t.teamId,
          franchiseName: t.teamName || t.teamId,
          submittedXI: [
            ...selection.startingXI.map((player, index) => ({ ...toFullPlayer(player), battingOrder: index + 1 })),
            { ...toFullPlayer(selectedChasing), isImpactPlayer: true, impactScenario: 'chasing' },
            { ...toFullPlayer(selectedDefending), isImpactPlayer: true, impactScenario: 'defending' }
          ],
          impactPlayerChasing: toFullPlayer(selectedChasing),
          impactPlayerDefending: toFullPlayer(selectedDefending),
          fullSquad,
          autoSelected,
          selectionType: autoSelected ? 'automatic' : 'manual'
        });
      }
      let eligibleRankings = [];
      let analysisModel = 'Eligibility Rules';
      if (payload.length >= 2 || (usesSquadBalanceAnalysis && payload.length === 1)) {
        if (!user) throw new Error('Please sign in before running AI winner analysis.');
        const idToken = await user.getIdToken();
        const response = await fetch('/api/analyze-winner', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`
          },
          body: JSON.stringify({ roomId, auctionType: roomData.auctionType || 'mega', franchises: payload })
        });
        // Render/proxy failures can return an HTML error page instead of JSON.
        // Parse defensively so users see the real HTTP failure, not "Unexpected token <".
        const responseText = await response.text();
        let result = {};
        try {
          result = responseText ? JSON.parse(responseText) : {};
        } catch {
          const isHtml = /<!doctype html|<html/i.test(responseText);
          throw new Error(
            isHtml
              ? `AI analysis service returned an HTML error page (HTTP ${response.status}). Please retry in a moment; if it repeats, contact support with this status code.`
              : `AI analysis service returned an unreadable response (HTTP ${response.status}). Please retry.`
          );
        }
        if (!response.ok) throw new Error(result.error || `AI analysis failed (HTTP ${response.status})`);
        eligibleRankings = result.rankings || [];
        analysisModel = result.model || 'AI';
      } else if (payload.length === 1) {
        eligibleRankings = [{
          franchiseId: payload[0].franchiseId,
          rank: 1,
          score: null,
          summary: usesSquadBalanceAnalysis
            ? 'This is the only participating franchise. Its overall squad balance is recorded as the sole ranking.'
            : 'This is the only franchise that met the 18-player minimum and is therefore the sole eligible franchise.',
          strengths: [],
          risks: []
        }];
      }

      const disqualifiedRankings = disqualifiedFranchises.map((franchise, index) => {
        const squadCount = Array.isArray(franchise.squad) ? franchise.squad.length : 0;
        const reason = franchise.disqualificationReason || `You need to buy minimum 18 players, but you bought only ${squadCount} players. So you are disqualified.`;
        return {
          franchiseId: franchise.teamId,
          rank: eligibleRankings.length + index + 1,
          score: null,
          disqualified: true,
          summary: `DISQUALIFIED: ${reason}`,
          strengths: [],
          risks: [reason]
        };
      });
      const rankings = [...eligibleRankings, ...disqualifiedRankings].sort((a, b) => a.rank - b.rank);
      const completedAt = getSyncedTime();
      await updateRtdb(roomRef, {
        status: 'completed',
        completedAt,
        winnerAnalysisStatus: 'completed',
        winnerRankings: rankings,
        winnerAnalysisModel: analysisModel,
        winnerAnalysisCompletedAt: completedAt
      });
      // Start the 48-hour history retention clock only after final rankings are saved.
      try {
        await set(ref(getRoomDatabase(roomId), `completedRoomHistory/${roomId}/completedAt`), completedAt);
      } catch (historyIndexError) {
        console.warn('Could not schedule completed history expiry:', historyIndexError?.message || historyIndexError);
      }
      void trackAnalyticsEvent('auction_completed', roomId);
      // Mark the public directory entry completed before removing it. The lobby
      // filters out completed entries, so a temporary RTDB delete failure cannot
      // leave a finished auction available to new users.
      const publicRoomRef = ref(getRoomDatabase(roomId), `publicRooms/${roomId}`);
      try {
        await updateRtdb(publicRoomRef, {
          status: 'completed',
          completedAt: getSyncedTime()
        });
      } catch (directoryUpdateError) {
        console.warn('Could not mark public room completed:', directoryUpdateError);
      }
      try {
        await remove(publicRoomRef);
      } catch (directoryError) {
        console.warn('Public room cleanup failed; completed status remains as a fallback:', directoryError);
      }
      await push(ref(getRoomDatabase(roomId), `auctions/${roomId}/messages`), {
        userId: 'system', userName: 'System',
        text: usesSquadBalanceAnalysis
          ? 'Classic/Sprint AI squad-balance rankings are ready. Open Auction Summary to view the rankings and reasons.'
          : disqualifiedFranchises.length
            ? `Auction rankings are ready. ${disqualifiedFranchises.length} franchise(s) disqualified for buying fewer than 18 players. Open Auction Summary to view the results.`
            : 'AI franchise rankings are ready. Open Auction Summary to view the results.',
        type: 'log', timestamp: serverTimestampRtdb()
      });
      await flushAuctionToFirestore(roomId);
    } catch (error) {
      await updateRtdb(roomRef, { status: 'analysis_failed', winnerAnalysisStatus: 'failed', winnerAnalysisError: String(error?.message || 'AI analysis failed') });
      throw error;
    }
  }, [user, getSyncedTime, flushAuctionToFirestore]);

  // Only the host can retry because the retry transaction updates the complete
  // room document and Firebase rules intentionally reserve that write for host.
  const retryWinnerAnalysis = useCallback(async (roomId) => {
    if (!user) return;
    const roomRef = ref(getRoomDatabase(roomId), `auctions/${roomId}/room`);
    const roomSnap = await get(roomRef);
    if (!roomSnap.exists() || roomSnap.val()?.hostId !== user.uid) return;
    const retryClaim = await runTransactionRtdb(roomRef, (current) => {
      if (!current || current.status !== 'analysis_failed') return;
      return {
        ...current,
        status: 'awaiting_xi',
        winnerAnalysisStatus: 'collecting',
        winnerAnalysisError: null
      };
    });
    if (!retryClaim.committed) return;
    await finalizeWinnerAnalysis(roomId);
  }, [user, finalizeWinnerAnalysis]);



  // ─── Bot Management & Bidding Engine ───

  const placeBotBid = useCallback(async (roomId, botUserId, botTeamId, botName, timerSeconds = DEFAULT_BID_TIMER_SECONDS, maxValuation = Infinity, botBudget = Infinity) => {
    if (!roomId) return;
    const liveRef = ref(getRoomDatabase(roomId), `auctions/${roomId}/live`);

    await runTransactionRtdb(liveRef, (currentData) => {
      if (!currentData) return currentData;
      if (currentData.status !== 'bidding') return; // abort
      if (currentData.highBidderId === botUserId) return; // abort

      const now = getSyncedTime();
      // Reject if timer has already expired server-side
      if (currentData.timerEndsAt && now >= currentData.timerEndsAt) return;
      
      const cBid = currentData.currentBid || 0;
      const nAmount = getNextBidAmount(cBid, IPL_PLAYERS.find(p => p.id === currentData.playerId)?.basePrice || 0, IPL_PLAYERS.find(p => p.id === currentData.playerId)?.set);

      // Guard: Abort retried transaction if updated bid exceeds bot's max valuation or remaining budget
      if (nAmount > maxValuation || nAmount > botBudget) return;

      currentData.currentBid = nAmount;
      currentData.highBidderId = botUserId;
      currentData.highBidderName = botName;
      currentData.highBidderTeamId = botTeamId;
      // Use the room's configured timer, NOT a hardcoded 10 seconds
      currentData.timerEndsAt = now + (timerSeconds * 1000);
      
      return currentData;
    });
  }, [getSyncedTime]);

  const addBotTeam = useCallback(async (roomId, teamId) => {
    const database = getRoomDatabase(roomId);
    const roomRef = ref(database, `auctions/${roomId}/room`);
    const teamDetails = TEAMS.find(t => t.id === teamId);
    if (!teamDetails) return;

    const botUserId = `bot_${teamId}`;
    const botPlayer = {
      id: botUserId,
      name: `${teamDetails.name} Bot`,
      team: teamId,
      teamName: teamDetails.name,
      isHost: false,
      isBot: true
    };

    // Atomically merge this bot into the latest roster. A simultaneous friend
    // join or team selection cannot be erased by this operation.
    const botRosterTx = await runTransactionRtdb(ref(database, `auctions/${roomId}/room/players`), (currentRoster) => {
      const roster = Array.isArray(currentRoster)
        ? currentRoster.filter(Boolean)
        : Object.values(currentRoster || {}).filter(Boolean);
      if (roster.some(p => p && (p.id === botUserId || p.team === teamId))) return;
      return [...roster, botPlayer];
    });
    if (!botRosterTx.committed) {
      throw new Error(`The ${teamId} franchise is already occupied. Refresh the room and try another team.`);
    }

    const roomSnap = await get(roomRef);
    if (!roomSnap.exists()) return;
    const latest = roomSnap.val();
    const latestRoster = Array.isArray(latest.players) ? latest.players : Object.values(latest.players || {});
    if (!latestRoster.some(p => p && p.id === botUserId && p.isBot)) return;

    const isMiniAuction = latest.auctionType === 'mini';
    const miniSeed = isMiniAuction ? getMiniAuctionTeamSeed(teamId) : null;
    const teamDataToSet = {
      auctionId: roomId,
      userId: botUserId,
      teamId,
      teamName: teamDetails.name,
      budgetRemaining: miniSeed ? miniSeed.budgetRemaining : (latest.settings?.budget || 120.0),
      spent: miniSeed ? miniSeed.spent : 0,
      squad: miniSeed ? miniSeed.squad : [],
      retentionCardsRemaining: miniSeed ? 0 : 2
    };
    await set(ref(database, `auctions/${roomId}/teams/${roomId}_${botUserId}`), teamDataToSet);
    await set(ref(database, `auctions/${roomId}/room/lastActivityAt`), Date.now());
  }, []);

  const removeBotTeam = useCallback(async (roomId, botUserId) => {
    const database = getRoomDatabase(roomId);
    const rosterRef = ref(database, `auctions/${roomId}/room/players`);
    const removeTx = await runTransactionRtdb(rosterRef, (currentRoster) => {
      const roster = Array.isArray(currentRoster)
        ? currentRoster.filter(Boolean)
        : Object.values(currentRoster || {}).filter(Boolean);
      if (!roster.some(p => p && p.id === botUserId && p.isBot)) return;
      return roster.filter(p => !(p && p.id === botUserId && p.isBot));
    });
    // Delete the bot's keyed team node even if it was already absent from the roster.
    await set(ref(database, `auctions/${roomId}/teams/${roomId}_${botUserId}`), null);
    if (!removeTx.committed) return;
    await set(ref(database, `auctions/${roomId}/room/lastActivityAt`), Date.now());
  }, []);

  const fillEmptyTeamsWithBots = useCallback(async (roomId) => {
    const database = getRoomDatabase(roomId);
    const roomRef = ref(database, `auctions/${roomId}/room`);
    const playersRef = ref(database, `auctions/${roomId}/room/players`);
    const roomSnap = await get(roomRef);
    if (!roomSnap.exists()) return;
    const roomData = roomSnap.val();

    // Build bots from the transaction's latest roster, not a stale read.
    const fillTx = await runTransactionRtdb(playersRef, (currentRoster) => {
      const roster = Array.isArray(currentRoster)
        ? currentRoster.filter(Boolean)
        : Object.values(currentRoster || {}).filter(Boolean);
      const takenTeamIds = new Set(roster.map(p => p && p.team).filter(Boolean));
      const updated = [...roster];
      TEAMS.forEach(t => {
        if (!takenTeamIds.has(t.id)) {
          updated.push({
            id: `bot_${t.id}`,
            name: `${t.name} Bot`,
            team: t.id,
            teamName: t.name,
            isHost: false,
            isBot: true
          });
        }
      });
      return updated;
    });
    if (!fillTx.committed) return;

    // Re-read the committed roster and create team nodes only for bots still
    // present. This reduces stale bot-team records after human replacements.
    const latestRoomSnap = await get(roomRef);
    if (!latestRoomSnap.exists()) return;
    const latestRoom = latestRoomSnap.val();
    const latestRoster = Array.isArray(latestRoom.players) ? latestRoom.players : Object.values(latestRoom.players || {});
    const currentBots = latestRoster.filter(p => p && p.isBot && String(p.id || '').startsWith('bot_'));
    const teamsToSet = {};
    currentBots.forEach(bot => {
      const teamDetails = TEAMS.find(t => t.id === bot.team);
      if (!teamDetails) return;
      teamsToSet[`${roomId}_${bot.id}`] = {
        auctionId: roomId,
        userId: bot.id,
        teamId: bot.team,
        teamName: teamDetails.name,
        ...(latestRoom.auctionType === 'mini' ? getMiniAuctionTeamSeed(bot.team) : {
          budgetRemaining: latestRoom.settings?.budget || roomData.settings?.budget || 120.0,
          spent: 0, squad: [], retentionCardsRemaining: 2
        })
      };
    });
    if (Object.keys(teamsToSet).length) {
      await updateRtdb(ref(database, `auctions/${roomId}/teams`), teamsToSet);
    }
    await set(ref(database, `auctions/${roomId}/room/lastActivityAt`), Date.now());
  }, []);

  // Guard ref: track the last timer cycle (timerEndsAt) that a bot bid was queued for.
  // Prevents multiple bot bids from being scheduled when currentAuction re-renders
  // multiple times during the same countdown cycle.
  const lastBotBidCycleRef = React.useRef(null);

  // One host client coordinates bot RTM decisions, just like bot bidding.
  // Bots try to use both retention cards on eligible Set 1 and Set 2 players.
  const lastBotRtmActionRef = React.useRef(null);

  useEffect(() => {
    if (!currentAuction || currentAuction.auctionType === 'mini' || !user || currentAuction.hostId !== user.uid) return;
    const live = currentAuction.currentAuction;
    const offer = live?.retentionOffer;
    if (live?.status !== 'processing_sale' || offer?.status !== 'pending') return;

    const phase = offer.phase;
    const botId = phase === 'counter_bid' ? offer.buyerId : offer.eligibleUserId;
    if (!String(botId || '').startsWith('bot_')) return;

    const actionKey = `${currentAuction.id}:${phase}:${offer.expiresAt}:${botId}:${offer.counterBid ?? ''}`;
    if (lastBotRtmActionRef.current === actionKey) return;
    lastBotRtmActionRef.current = actionKey;

    // Small reaction delay makes bot decisions feel natural. The transaction
    // rechecks the live offer, so a stale timer cannot override a human decision.
    setTimeout(async () => {
      const roomId = currentAuction.id;
      const liveRef = ref(getRoomDatabase(roomId), `auctions/${roomId}/live`);
      const roomData = currentAuction;
      const player = IPL_PLAYERS.find((p) => p.id === offer.playerId);
      const botTeam = roomTeams.find((t) => t.userId === botId || t.id === `${roomId}_${botId}`);
      if (!player || !botTeam) {
        lastBotRtmActionRef.current = null;
        return;
      }

      const squad = Array.isArray(botTeam.squad) ? botTeam.squad : [];
      const budget = Number(botTeam.budgetRemaining ?? roomData.settings?.budget ?? 120);
      const squadLimit = Number(roomData.squadLimit || 25);
      const overseasLimit = roomData.auctionType === 'sprint5' ? 2
        : roomData.auctionType === 'sprint11' ? 4 : MEGA_OVERSEAS_LIMIT;
      const slotsLeft = squadLimit - squad.length;
      const isOverseas = player.country && player.country !== 'IND';
      const overseasCount = squad.reduce((count, item) => {
        const id = typeof item === 'string' ? item : item?.id;
        const info = IPL_PLAYERS.find((p) => p.id === id);
        return count + (info && info.country !== 'IND' ? 1 : 0);
      }, 0);
      const roleCount = squad.reduce((count, item) => {
        const id = typeof item === 'string' ? item : item?.id;
        const info = IPL_PLAYERS.find((p) => p.id === id);
        return count + (info?.role === player.role ? 1 : 0);
      }, 0);
      const maxPerRole = squadLimit <= 5 ? 3 : squadLimit <= 11 ? 5 : 9;
      const canAddPlayer = slotsLeft > 0 && (!isOverseas || overseasCount < overseasLimit)
        && (roleCount < maxPerRole || slotsLeft <= 1);
      const isRtmPrioritySet = ['Marquee Set 1', 'Set 1', 'Set 2'].includes(String(player.set || '').trim());
      const cardsRemaining = Number.isFinite(Number(botTeam.retentionCardsRemaining))
        ? Number(botTeam.retentionCardsRemaining)
        : 2;

      try {
        if (phase === 'initial_decision' && offer.eligibleUserId === botId) {
          const shouldUseRtm = isRtmPrioritySet && cardsRemaining > 0 && canAddPlayer
            && budget >= Number(offer.bid || 0);
          await runTransactionRtdb(liveRef, (current) => {
            const currentOffer = current?.retentionOffer;
            if (!current || current.status !== 'processing_sale' || !currentOffer
              || currentOffer.status !== 'pending' || currentOffer.phase !== 'initial_decision'
              || currentOffer.eligibleUserId !== botId || currentOffer.decision != null
              || getSyncedTime() > Number(currentOffer.expiresAt)) return;
            currentOffer.decision = shouldUseRtm ? 'accept' : 'decline';
            currentOffer.decidedBy = user.uid;
            currentOffer.decidedAt = Math.min(getSyncedTime(), Number(currentOffer.expiresAt));
            if (shouldUseRtm) {
              currentOffer.rtmUsed = true;
              currentOffer.phase = 'counter_bid';
              currentOffer.expiresAt = getSyncedTime() + 15000;
            }
            return current;
          });
        } else if (phase === 'counter_bid' && offer.buyerId === botId) {
          // Keep bot RTM counter-prices strictly below ₹25 Cr while
          // still requiring the counter to exceed the current bid.
          const minCounter = Math.max(5, Math.ceil((Number(offer.bid || 0) + 0.25) * 4) / 4);
          const maxCounter = Math.min(24.75, budget);
          if (canAddPlayer && maxCounter >= minCounter) {
            const steps = Math.floor((maxCounter - minCounter) * 4 + 0.0001);
            const counterBid = Number((minCounter + Math.floor(Math.random() * (steps + 1)) / 4).toFixed(2));
            await runTransactionRtdb(liveRef, (current) => {
              const currentOffer = current?.retentionOffer;
              if (!current || current.status !== 'processing_sale' || !currentOffer
                || currentOffer.status !== 'pending' || currentOffer.phase !== 'counter_bid'
                || currentOffer.buyerId !== botId || currentOffer.decision !== 'accept'
                || getSyncedTime() > Number(currentOffer.expiresAt)
                || counterBid <= Number(currentOffer.bid)
                || counterBid >= 25
                || counterBid > Number(botTeam.budgetRemaining ?? roomData.settings?.budget ?? 120)) return;
              currentOffer.counterBid = counterBid;
              currentOffer.phase = 'match_decision';
              currentOffer.decision = null;
              currentOffer.expiresAt = getSyncedTime() + 10000;
              current.currentBid = counterBid;
              return current;
            });
          }
        } else if (phase === 'match_decision' && offer.eligibleUserId === botId
          && offer.counterBid != null) {
          const counterBid = Number(offer.counterBid);
          const slotsAfter = Math.max(0, slotsLeft - 1);
          const leavesEnoughPurse = slotsLeft <= 1 || (budget - counterBid) / slotsAfter >= 0.30;
          const shouldMatch = isRtmPrioritySet && cardsRemaining > 0 && canAddPlayer
            && budget >= counterBid && leavesEnoughPurse;
          await runTransactionRtdb(liveRef, (current) => {
            const currentOffer = current?.retentionOffer;
            if (!current || current.status !== 'processing_sale' || !currentOffer
              || currentOffer.status !== 'pending' || currentOffer.phase !== 'match_decision'
              || currentOffer.eligibleUserId !== botId || currentOffer.decision != null
              || Number(currentOffer.counterBid) !== counterBid
              || getSyncedTime() > Number(currentOffer.expiresAt)) return;
            currentOffer.decision = shouldMatch ? 'match' : 'decline_counter';
            currentOffer.decidedBy = user.uid;
            currentOffer.decidedAt = Math.min(getSyncedTime(), Number(currentOffer.expiresAt));
            return current;
          });
        }
      } catch (error) {
        console.warn('[Bot RTM] Automated decision failed:', error);
        lastBotRtmActionRef.current = null;
      }
    }, 350 + Math.random() * 650);
  }, [currentAuction, user, roomTeams, getSyncedTime]);

  // Host Bidding Bot Loop Effect
  useEffect(() => {
    if (!currentAuction || !user || currentAuction.hostId !== user.uid) return;
    if (currentAuction.currentAuction?.status !== 'bidding') return;

    const botPlayers = (currentAuction.players || []).filter(p => p.isBot || p.id.startsWith('bot_'));
    if (botPlayers.length === 0) return;

    const live = currentAuction.currentAuction;
    if (!live || live.status !== 'bidding') return;

    const player = IPL_PLAYERS.find(p => p.id === live.playerId);
    if (!player) return;

    // ─── Deduplicate: skip if we already queued a bot bid for this exact timer cycle ───
    // A timer cycle is identified by the timerEndsAt value.
    // When a bid is placed (human or bot), timerEndsAt changes → new cycle → new bid allowed.
    const cycleKey = `${live.playerId}_${live.timerEndsAt}`;
    if (lastBotBidCycleRef.current === cycleKey) return;
    lastBotBidCycleRef.current = cycleKey;

    const now = getSyncedTime();
    const timerSec = currentAuction.settings?.bidTimer || DEFAULT_BID_TIMER_SECONDS;
    const timerMs = timerSec * 1000;
    const remainingMs = Math.max(0, (live.timerEndsAt || 0) - now);
    const cBid = live.currentBid || 0;

    // If timer has already expired, don't schedule anything
    if (remainingMs <= 0) return;

    // ─── Timer-Adaptive & Mixed Pacing Engine ───
    // Dynamically scales to host's configured timer (5s, 10s, 15s, 20s)
    let delayMs = 400;
    const randMode = Math.random();

    if (cBid < 3.0) {
      // Early Price Stage: 70% rapid impulse, 30% mid-timer hesitation
      if (randMode < 0.70) {
        delayMs = Math.min(900, timerMs * (0.05 + Math.random() * 0.10));
      } else {
        delayMs = timerMs * (0.25 + Math.random() * 0.25);
      }
    } else {
      // High Price / Intense Stage: Mixed blend (Impulse vs Mid-Timer vs Clutch Sniping)
      if (randMode < 0.35) {
        // Instant Impulse Reaction
        delayMs = Math.min(1000, timerMs * (0.08 + Math.random() * 0.12));
      } else if (randMode < 0.70) {
        // Mid-Timer Re-evaluation
        delayMs = timerMs * (0.30 + Math.random() * 0.25);
      } else {
        // Late Clutch Sniping (final 15–30% of countdown)
        const targetRemainMs = timerMs * (0.15 + Math.random() * 0.15);
        delayMs = remainingMs > targetRemainMs
          ? remainingMs - targetRemainMs
          : 300 + Math.random() * 400;
      }
    }

    // Bound delay safely: minimum 300ms, maximum (remainingMs - 300ms)
    delayMs = Math.max(300, Math.min(delayMs, Math.max(300, remainingMs - 300)));

    const initialBudget = currentAuction.settings?.budget || 120.0;

    const timer = setTimeout(async () => {
      // Pick a suitable bot team that is not the current high bidder
      const eligibleBots = shuffleArray(botPlayers.filter(p => p.id !== live.highBidderId));
      for (const botP of eligibleBots) {
        const botTeam = roomTeams.find(t => t.userId === botP.id);
        if (!botTeam) continue;

        const bidDecision = evaluateBotBid({
          player,
          currentBid: live.currentBid || 0,
          highBidderId: live.highBidderId,
          botTeam,
          squadLimit: currentAuction.squadLimit || 25,
          overseasLimit: currentAuction.overseasLimit || MEGA_OVERSEAS_LIMIT,
          initialBudget,
        });

        if (bidDecision && bidDecision.shouldBid) {
          try {
            // Pass room timer setting, maxValuation, and budgetRemaining to enforce bounds on retries
            await placeBotBid(
              currentAuction.id,
              botP.id,
              botP.team,
              botP.name,
              timerSec,
              bidDecision.maxValuation,
              botTeam.budgetRemaining ?? initialBudget
            );
          } catch (e) {
            // Graceful bot bid fail
          }
          break; // 1 bid per delay tick
        }
      }
    }, delayMs);

    return () => clearTimeout(timer);
  }, [currentAuction, user, roomTeams, placeBotBid, getSyncedTime]);

  const value = {
    currentAuction,
    team,
    roomTeams,
    loading,
    createRoom,
    joinRoomDb,
    kickPlayer,
    joinAuction,
    placeBid,
    updatePlayerTeam,
    updatePlayerName,
    updateRoomSettings,
    startAuction,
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
    markMessageSeen,
    messages,
    addBotTeam,
    removeBotTeam,
    fillEmptyTeamsWithBots,
    getSyncedTime
  };

  return (
    <AuctionContext.Provider value={value}>
      {children}
    </AuctionContext.Provider>
  );
};