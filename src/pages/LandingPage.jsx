// Modified from the upstream project by saiprasad00700.
import React, { useState, useEffect, useMemo } from "react";
import { useNavigate, Link } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { useAuction } from "../contexts/AuctionContext";
import { auth, rtdb, server2Rtdb, ensureServer2Auth, server3Rtdb, ensureServer3Auth } from "../lib/firebase";
import { supabase } from "../lib/supabase";
import { ref, remove, get, goOnline } from "firebase/database";
import { IPL_PLAYERS } from "../data/players";
import { TEAMS } from "../data/teams";
import {
  Zap,
  Loader2,
  Users,
  Trophy,
  ChevronRight,
  ChevronDown,
  Check,
  Star,
  Wifi,
  History,
  Trash2,
  RefreshCw,
  Clock,
} from "lucide-react";
import BuyMeACoffee from "../components/BuyMeACoffee";
import ConfirmDialog from "../components/ConfirmDialog";
import AuctionActivityFeed from "../components/AuctionActivityFeed";
import Footer from "../components/Footer";
import useDocumentTitle from "../hooks/useDocumentTitle";

const LandingPage = () => {
  useDocumentTitle(
    "SS AUCTION | Free Online Cricket Auction Simulator",
    "Play SS AUCTION, a free independent cricket auction simulator. Create a room, invite friends, choose MEGA, SPRINT 11 or SPRINT 5, bid with virtual credits and build a cricket squad.",
  );
  const [selectedTeam, setSelectedTeam] = useState("MI");
  const [activeTab, setActiveTab] = useState("new");
  const [auctionType, setAuctionType] = useState("mega"); 
  const [isPublicRoom, setIsPublicRoom] = useState(true);
  const [roomCode, setRoomCode] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [completedRoomCode, setCompletedRoomCode] = useState("");
  const [selectedServer, setSelectedServer] = useState("1");
  const [serverCapacityPrompt, setServerCapacityPrompt] = useState("");

  // Public Lobbies state
  const [publicRooms, setPublicRooms] = useState([]);
  const [lobbiesLoading, setLobbiesLoading] = useState(false);

  // Read only the minimal public directory; private auction state stays under /auctions.
  const fetchPublicLobbies = async () => {
    setLobbiesLoading(true);
    try {
      const serverIds = [selectedServer];
      const directories = await Promise.all(serverIds.map(async (serverId) => {
        const database = serverId === "3" ? await ensureServer3Auth() : serverId === "2" ? await ensureServer2Auth() : rtdb;
        goOnline(database);
        const snapshot = await get(ref(database, "publicRooms"));
        return { serverId, database, directory: snapshot.exists() ? snapshot.val() : {} };
      }));
      // Validate each public directory entry against the actual auction node.
      // This prevents completed/stale entries from being displayed or joined.
      const rooms = (await Promise.all(directories.flatMap(({ serverId, database, directory }) =>
        Object.values(directory).map(async (room) => {
          if (!room || typeof room.roomId !== "string" || typeof room.hostName !== "string" ||
              !["waiting", "active"].includes(room.status) ||
              !["mega", "sprint11", "sprint5", "mini"].includes(room.auctionType)) return null;
          try {
            const auctionSnapshot = await get(ref(database, `auctions/${room.roomId}/room`));
            if (!auctionSnapshot.exists()) return null;
            const auction = auctionSnapshot.val() || {};
            const auctionStatus = String(auction.status || "").toLowerCase();
            const liveStatus = String(auction.liveStatus || "").toLowerCase();
            if (auctionStatus === "completed" || liveStatus === "completed" ||
                auction.winnerAnalysisStatus === "completed" || auction.completedAt) return null;
            return {
              roomId: room.roomId, hostName: room.hostName,
              status: room.status, auctionType: room.auctionType,
              serverId, players: 0
            };
          } catch (validationError) {
            console.warn("Could not validate public room:", room.roomId, validationError);
            return null;
          }
        })
      ))).filter(Boolean);
      setPublicRooms(rooms);
    } catch (err) {
      console.error("Could not load public auction rooms:", err);
      setPublicRooms([]);
    } finally {
      setLobbiesLoading(false);
    }
  };
  useEffect(() => {
    fetchPublicLobbies();
    const refreshId = setInterval(fetchPublicLobbies, 15000);
    return () => clearInterval(refreshId);
  }, [selectedServer]);

  const [searchQuery, setSearchQuery] = useState("");
  const [filterMode, setFilterMode] = useState("all");

  // History state
  const [historyData, setHistoryData] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyRefreshKey, setHistoryRefreshKey] = useState(0);
  const [expandedSession, setExpandedSession] = useState(null);
  const [sessionToDelete, setSessionToDelete] = useState(null);

  const [isGuestMode, setIsGuestMode] = useState(false);
  const [guestName, setGuestName] = useState("");

  const { user, loginWithGoogle, loginAsGuest, logout } = useAuth();
  const { createRoom, joinRoomDb } = useAuction();
  const navigate = useNavigate();

  // Check for URL errors (e.g., from being kicked)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("error") === "kicked") {
      setError(
        "ACCESS DENIED: You have been removed from that hub by the host.",
      );
      // Clean up URL
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  }, []);


  // Load this user's room history from Firebase; Supabase history tables are optional.
  useEffect(() => {
    if (activeTab !== "history" || !user?.uid) return;
    let cancelled = false;

    const fetchHistory = async () => {
      setHistoryLoading(true);
      try {
        goOnline(rtdb);
        const snapshot = await get(ref(rtdb, `userAuctionHistory/${user.uid}`));
        const allEntries = snapshot.exists() ? Object.values(snapshot.val() || {}) : [];
        const entries = allEntries.filter((entry) => String(entry?.serverId || String(entry?.roomId || "").charAt(0)) === selectedServer);
        if (entries.some((entry) => String(entry?.serverId || String(entry?.roomId || "").charAt(0)) === "2")) await ensureServer2Auth();
        if (entries.some((entry) => String(entry?.serverId || String(entry?.roomId || "").charAt(0)) === "3")) await ensureServer3Auth();
        const sessions = await Promise.all(entries.map(async (entry) => {
          if (!entry?.roomId) return null;
          let teamData = null;
          let roomData = null;
          try {
            const entryServerId = String(entry.serverId || String(entry.roomId).charAt(0));
            const historyDatabase = entryServerId === "3" ? server3Rtdb : entryServerId === "2" ? server2Rtdb : rtdb;
            const [teamSnap, roomSnap] = await Promise.all([
              get(ref(historyDatabase, `auctions/${entry.roomId}/teams/${entry.roomId}_${user.uid}`)),
              get(ref(historyDatabase, `auctions/${entry.roomId}/room`))
            ]);
            teamData = teamSnap.exists() ? teamSnap.val() : null;
            roomData = roomSnap.exists() ? roomSnap.val() : null;
          } catch {
            // Retain the saved entry even if its room has already been removed.
          }

          const squadSource = Array.isArray(teamData?.squad) ? teamData.squad : (Array.isArray(entry.squad) ? entry.squad : []);
          const squad = squadSource.map((s) => {
            const pid = typeof s === "string" ? s : s?.id;
            const playerInfo = IPL_PLAYERS.find((p) => p.id === pid);
            return {
              id: pid,
              name: playerInfo?.name || (typeof s === "object" ? s?.name : null) || pid || "Player",
              role: playerInfo?.role || "Player",
              image: playerInfo?.image || "",
              country: playerInfo?.country || "IND",
              bid: (typeof s === "object" ? s?.bid : 0) || playerInfo?.basePrice || 0,
            };
          });
          const budgetRemaining = teamData?.budgetRemaining ?? entry.budgetRemaining ?? 120;
          const spent = Number(teamData?.spent ?? entry.spent ?? 0);
          const createdAt = Number(entry.createdAt || entry.joinedAt || 0);

          return {
            id: entry.roomId,
            roomId: entry.roomId,
            teamId: teamData?.teamId || entry.teamId || "",
            teamName: teamData?.teamName || entry.teamName || "Manager",
            mode: roomData?.auctionType || entry.mode || "mega",
            status: roomData?.status || entry.status || "waiting",
            budgetRemaining,
            spent,
            squad,
            date: createdAt ? new Date(createdAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "Saved session",
          };
        }));
        if (!cancelled) {
          setHistoryData(sessions.filter(Boolean).sort((a, b) => {
            const aa = entries.find((e) => e.roomId === a.roomId);
            const bb = entries.find((e) => e.roomId === b.roomId);
            return Number(bb?.createdAt || bb?.joinedAt || 0) - Number(aa?.createdAt || aa?.joinedAt || 0);
          }));
        }
      } catch (error) {
        console.error("Could not load user auction history:", error);
        if (!cancelled) setHistoryData([]);
      } finally {
        if (!cancelled) setHistoryLoading(false);
      }
    };

    fetchHistory();
    return () => { cancelled = true; };
  }, [activeTab, user?.uid, historyRefreshKey, selectedServer]);

  // Filtered public rooms
  const filteredPublicRooms = useMemo(() => {
    return publicRooms.filter((room) => {
      const matchesSearch =
        room.roomId.toLowerCase().includes(searchQuery.toLowerCase()) ||
        room.hostName.toLowerCase().includes(searchQuery.toLowerCase());
      const matchesMode =
        filterMode === "all" || room.auctionType === filterMode;
      return matchesSearch && matchesMode;
    });
  }, [publicRooms, searchQuery, filterMode]);

  // Confirm + delete an individual session from Supabase history & public list
  const handleDeleteHistory = async () => {
    const session = sessionToDelete;
    if (!session) return;

    const roomId = session.roomId;
    const teamDocId = session.id;

    // Optimistically update the UI immediately so no refresh is needed
    setHistoryData((prev) => prev.filter((item) => item.id !== teamDocId));
    // History is private to this user; deleting it must not hide a public room for everyone.
    if (expandedSession === teamDocId) setExpandedSession(null);
    setSessionToDelete(null);

    try {
      if (!user?.uid) throw new Error("Please sign in to manage your history.");
      // Delete only the current user's history entry, never the shared room itself.
      await remove(ref(rtdb, `userAuctionHistory/${user.uid}/${roomId}`));
    } catch {
      setHistoryData((prev) =>
        prev.some((item) => item.id === teamDocId) ? prev : [session, ...prev],
      );
      setError("Could not delete this history entry. Please try again.");
      setTimeout(() => setError(""), 3000);
    }
  };

  const handleGoogleSignIn = async () => {
    try {
      await loginWithGoogle();
    } catch {
      setError("Sign-in failed. Please try again.");
      setTimeout(() => setError(""), 3000);
    }
  };

  const handleGuestSignIn = async (e) => {
    e.preventDefault();
    if (!guestName.trim()) {
      setError("Please enter a name");
      return;
    }
    setIsSubmitting(true);
    try {
      await loginAsGuest(guestName.trim());
      setIsSubmitting(false);
    } catch {
      setError("Guest login failed. Ensure Anonymous Auth is enabled.");
      setTimeout(() => setError(""), 3000);
      setIsSubmitting(false);
    }
  };

  const handleFormSubmit = async (e) => {
    e.preventDefault();
    if (!user) return;

    setIsSubmitting(true);
    try {
      const displayName = user.displayName || "Manager";

      if (activeTab === "new") {
        const roomSuffix = Math.random().toString(36).substring(2, 7).toUpperCase();
        const idToken = await user.getIdToken();
        const allocationResponse = await fetch("/api/server-capacity", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${idToken}` },
          body: JSON.stringify({ mode: "allocate", serverId: selectedServer, roomSuffix, auctionType })
        });
        const allocation = await allocationResponse.json().catch(() => ({}));
        if (!allocationResponse.ok || !allocation.roomId) throw new Error(allocation.error || "Could not allocate an auction server. Please try again.");
        const newRoomId = allocation.roomId;
        await createRoom(
          newRoomId,
          user.uid,
          { name: displayName, team: selectedTeam },
          auctionType,
          isPublicRoom,
        );
        navigate(`/lobby/${newRoomId}`);
      } else if (activeTab === "join") {
        if (!roomCode) {
          setIsSubmitting(false);
          return;
        }
        const code = roomCode.toUpperCase();
        await joinRoomDb(code, user.uid, { name: displayName, team: "" });
        navigate(`/lobby/${code}`);
      }
    } catch (error) {
      const message = error?.message || "Failed to create/join room. Please try again.";
      if (message.startsWith("ROOM_COMPLETED:")) {
        setCompletedRoomCode(message.split(":")[1] || roomCode.toUpperCase());
      } else {
        const normalized = message.toLowerCase();
        const capacityFailure = /quota|storage.{0,20}(full|limit|exceed)|limit.{0,20}exceed|resource[_ -]?exhausted|too many (connections|requests)|maximum.{0,20}connections|database.{0,20}unavailable/.test(normalized);
        if (activeTab === "new" && capacityFailure) {
          setServerCapacityPrompt(selectedServer === "1" ? "2" : "1");
          setError("");
        } else {
          setError(message);
          setTimeout(() => setError(""), 5000);
        }
      }
      setIsSubmitting(false);
    }
  };

  // ─── Not Signed In: Show Google / Guest Login ───
  if (!user) {
    return (
      <main className="relative min-h-screen bg-[#050914] flex flex-col items-center justify-start pt-6 sm:pt-10 px-4 sm:px-6 font-sans text-white overflow-x-hidden">
        <BuyMeACoffee />

        <div className="absolute inset-0 overflow-hidden pointer-events-none">
          <div className="absolute -top-[10%] -left-[10%] w-[40%] h-[40%] bg-emerald-800/20  md:bg-emerald-700/20 blur-[120px] rounded-full" />
          <div className="absolute -bottom-[10%] -right-[10%] w-[40%] h-[40%] bg-blue-600/10 blur-[120px] rounded-full" />
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full h-full bg-[url('https://res.cloudinary.com/drl6ky9as/image/upload/v1792012081/texture_os1ukf.jpg')] opacity-[0.25]" />
        </div>

        <div className="text-center mb-6 sm:mb-8 z-10 relative w-full max-w-5xl px-2 sm:px-4 mt-8 sm:mt-10">
          <div className="ssauction-brand-motion inline-flex items-center rounded-2xl border border-emerald-300/30 bg-slate-950/55 px-5 py-2.5 mb-4 text-base sm:text-xl font-black tracking-[0.28em] text-transparent bg-clip-text bg-gradient-to-r from-white via-emerald-200 to-cyan-300 shadow-[0_0_28px_rgba(16,185,129,0.18)]"><span className="ssauction-brand-shine">SS AUCTION</span></div>
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-300/25 bg-emerald-300/[0.08] px-4 py-2 mb-5 text-[9px] sm:text-[10px] font-black uppercase tracking-[0.24em] text-emerald-200"><span className="h-2 w-2 rounded-full bg-emerald-300 shadow-[0_0_14px_rgba(110,231,183,0.8)]" /> Your auction. Your strategy. Your champions.</div>
          <h1 className="m-0">
            <span className="block text-3xl sm:text-5xl md:text-6xl lg:text-[76px] font-pixel leading-[1.08] text-balance bg-clip-text text-transparent bg-gradient-to-b from-white via-white to-slate-400">
              FREE ONLINE CRICKET AUCTION
            </span>
            <span className="block text-4xl sm:text-6xl md:text-7xl lg:text-[92px] font-pixel leading-[1.08] uppercase text-balance mt-1 bg-clip-text text-transparent bg-gradient-to-r from-emerald-300 via-emerald-400 to-cyan-300 drop-shadow-[0_8px_35px_rgba(16,185,129,0.22)]">
              SIMULATOR
            </span>
          </h1>

          <p className="text-sm sm:text-base text-slate-300 font-medium max-w-2xl mx-auto mt-5 leading-relaxed px-1">
            Create a cricket auction room, invite friends and compete in live
            multiplayer bidding. Choose a franchise, manage a virtual purse,
            build your T20 squad and review AI-assisted team analysis.
          </p>

          {/* Three-step visual story */}
          <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1.5 sm:gap-x-6 mt-5 px-2 text-[9px] sm:text-[10px] font-black tracking-wider sm:tracking-widest text-gray-400 uppercase select-none">
            <span className="hover:text-emerald-400/80 transition-colors">
              ① Create Room
            </span>
            <span className="text-gray-800">➔</span>
            <span className="hover:text-emerald-400/80 transition-colors">
              ② Invite Friends
            </span>
            <span className="text-gray-800">➔</span>
            <span className="hover:text-emerald-400/80 transition-colors">
              ③ Start Bidding
            </span>
          </div>
        </div>

        {/* Subtle gradient line / Faded Divider */}
        <div className="relative z-10 grid grid-cols-1 sm:grid-cols-3 gap-3 w-full max-w-5xl mb-7 sm:mb-9">
          <div className="flex items-center gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.035] px-4 py-3.5 backdrop-blur"><div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-emerald-400/20 bg-emerald-400/10 text-emerald-300"><Users size={18} /></div><div><p className="text-xs font-black uppercase tracking-wide text-white">Live multiplayer</p><p className="mt-1 text-[10px] text-slate-400">Build squads with friends</p></div></div>
          <div className="flex items-center gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.035] px-4 py-3.5 backdrop-blur"><div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-cyan-400/20 bg-cyan-400/10 text-cyan-300"><Zap size={18} /></div><div><p className="text-xs font-black uppercase tracking-wide text-white">Tactical bidding</p><p className="mt-1 text-[10px] text-slate-400">Every crore matters</p></div></div>
          <div className="flex items-center gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.035] px-4 py-3.5 backdrop-blur"><div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-violet-400/20 bg-violet-400/10 text-violet-300"><Trophy size={18} /></div><div><p className="text-xs font-black uppercase tracking-wide text-white">Your franchise</p><p className="mt-1 text-[10px] text-slate-400">Make championship choices</p></div></div>
        </div>

        <div className="w-full max-w-7xl bg-gradient-to-br from-white/[0.07] via-white/[0.025] to-emerald-400/[0.035] border border-white/[0.11] rounded-[1.75rem] sm:rounded-[2.5rem] p-2 sm:p-3 shadow-[0_30px_100px_rgba(0,0,0,0.5)] z-10 relative mt-1 backdrop-blur-xl">
          {/* Emerald ambient glow behind the auction dashboard */}
          <div className="absolute inset-0 bg-gradient-to-b from-[#10b981]/[0.02] via-[#10b981]/[0.01] to-transparent rounded-[2.5rem] blur-xl pointer-events-none -z-10" />
          <div className="absolute -inset-2 bg-gradient-to-r from-[#10b981]/5 to-[#0088ff]/2 rounded-[2.5rem] blur-3xl opacity-40 pointer-events-none -z-10" />
          <div className="bg-[#080f1d]/95 rounded-[1.35rem] sm:rounded-[2rem] border border-white/[0.07] grid grid-cols-1 lg:grid-cols-12 gap-0 items-stretch divide-y lg:divide-y-0 lg:divide-x divide-white/[0.07] overflow-hidden">
            {/* Left Side: Live Activity Feed */}
            <div className="lg:col-span-5 w-full flex flex-col p-5 sm:p-7 md:p-8 relative bg-gradient-to-b from-white/[0.025] to-transparent">
              <AuctionActivityFeed activeCount={publicRooms.length} selectedServer={selectedServer} onSelectServer={setSelectedServer} />
            </div>

            {/* Right Side: Welcome Login Form */}
            <div className="lg:col-span-7 w-full p-5 sm:p-8 md:p-10 flex flex-col items-center justify-center bg-[#0a1221]/70">
              <h2 className="text-xl font-black uppercase tracking-tight mb-1">
                {isGuestMode ? "Guest Access" : "Welcome, Manager"}
              </h2>
              <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-8">
                {isGuestMode
                  ? "Enter a name to join"
                  : "Sign in to enter the auction hub"}
              </p>

              {!isGuestMode ? (
                <div className="w-full space-y-4">
                  <button
                    onClick={handleGoogleSignIn}
                    className="w-full h-12 sm:h-14 relative overflow-hidden group/submit rounded-xl shadow-[0_10px_30px_rgba(16,185,129,0.18)] cursor-pointer transition-all active:scale-[0.98]"
                  >
                    <div className="absolute inset-0 bg-gradient-to-r from-[#10b981] to-[#34d399] transition-transform duration-500 group-hover/submit:scale-105" />
                    <div className="relative flex items-center justify-center gap-2.5 sm:gap-3 text-white font-black uppercase tracking-[0.12em] sm:tracking-[0.2em] text-xs sm:text-sm">
                      <svg
                        viewBox="0 0 24 24"
                        width="16"
                        height="16"
                        className="fill-white sm:w-[18px] sm:h-[18px]"
                      >
                        <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" />
                        <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                        <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
                        <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
                      </svg>
                      <span>Continue with Google</span>
                    </div>
                  </button>

                  <div className="relative py-2 flex items-center justify-center">
                    <div className="absolute inset-0 flex items-center">
                      <div className="w-full border-t border-white/5" />
                    </div>
                    <span className="relative bg-[#0b1220] px-4 text-[9px] font-black text-gray-400 uppercase tracking-widest italic">
                      Wait, I'm a guest
                    </span>
                  </div>

                  <button
                    onClick={() => setIsGuestMode(true)}
                    className="w-full h-14 bg-white/5 border border-white/10 rounded-xl flex items-center justify-center gap-3 text-gray-400 hover:text-white hover:bg-white/10 hover:border-white/20 transition-all font-black uppercase tracking-[0.2rem] text-xs cursor-pointer active:scale-[0.98]"
                  >
                    <Users size={18} /> Join as Guest
                  </button>
                </div>
              ) : (
                <form onSubmit={handleGuestSignIn} className="w-full space-y-4">
                  <div className="space-y-2">
                    <label className="block text-[9px] font-black text-gray-400 uppercase tracking-widest ml-1">
                      Your Manager Name
                    </label>
                    <input
                      type="text"
                      value={guestName}
                      onChange={(e) => setGuestName(e.target.value)}
                      placeholder="e.g. MS Dhoni"
                      className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-4 text-white font-black uppercase text-sm tracking-widest placeholder:text-gray-800 focus:outline-none focus:border-emerald-400/50 transition-all"
                      autoFocus
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="w-full h-14 relative overflow-hidden group/submit rounded-xl shadow-[0_10px_30px_rgba(16,185,129,0.18)] cursor-pointer transition-all active:scale-[0.98]"
                  >
                    <div className="absolute inset-0 bg-gradient-to-r from-[#10b981] to-[#34d399] transition-transform duration-500 group-hover/submit:scale-105" />
                    <div className="relative flex items-center justify-center gap-3 text-white font-black uppercase tracking-[0.2em] text-sm">
                      {isSubmitting ? (
                        <Loader2 size={18} className="animate-spin" />
                      ) : (
                        <span>Start Auction Hub</span>
                      )}
                      {!isSubmitting && (
                        <ChevronRight
                          size={18}
                          className="group-hover/submit:translate-x-1 transition-transform"
                        />
                      )}
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsGuestMode(false)}
                    className="w-full text-[9px] font-black text-gray-400 hover:text-white uppercase tracking-[0.3em] transition-colors mt-2"
                  >
                    ← Back to Google Login
                  </button>
                </form>
              )}

              {error && (
                <p className="mt-4 text-xs text-red-500 font-bold">{error}</p>
              )}
            </div>
          </div>
        </div>

        <section className="z-10 relative w-full max-w-5xl mt-10 mb-4 rounded-2xl border border-white/10 bg-white/[0.025] p-5 sm:p-8 text-left">
          <h2 className="text-xl sm:text-2xl font-black text-white mb-3">About SS AUCTION</h2>
          <p className="text-sm leading-relaxed text-slate-300">SS AUCTION is a free, fan-made cricket auction simulator where players can host rooms, invite friends, compete in live bidding and compare squads using AI-assisted analysis. All budgets and bids are virtual and have no real-world monetary value.</p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-5">
            <div className="rounded-xl border border-white/10 p-4"><h3 className="font-bold text-white mb-1">MEGA</h3><p className="text-xs text-slate-400">Build a full squad and submit a Playing XI for analysis.</p></div>
            <div className="rounded-xl border border-white/10 p-4"><h3 className="font-bold text-white mb-1">SPRINT 11</h3><p className="text-xs text-slate-400">Create a compact 11-player squad and analyse the complete squad.</p></div>
            <div className="rounded-xl border border-white/10 p-4"><h3 className="font-bold text-white mb-1">SPRINT 5</h3><p className="text-xs text-slate-400">A short 5-player format for quick squad-building challenges.</p></div>
          </div>
          <div className="mt-7 border-t border-white/10 pt-6">
            <h3 className="text-lg sm:text-xl font-black text-white mb-2">How SS AUCTION Works</h3>
            <p className="text-sm text-slate-400 mb-4">Follow these simple steps to host or join a cricket auction with friends.</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {[
                { title: "Create a Room", text: "Create an auction room and choose MEGA, SPRINT 11 or SPRINT 5." },
                { title: "Invite Friends", text: "Share your room code or join a room using a code from your friends." },
                { title: "Choose Franchises", text: "Participants select their available franchise before the auction begins." },
                { title: "Bid Live", text: "Compete in real-time bidding using your virtual auction purse." },
                { title: "Build Your Squad", text: "Manage your budget, squad size and mode-specific player restrictions." },
                { title: "Review Team Analysis", text: "Review AI-assisted team analysis. MEGA mode also includes Playing XI selection." },
              ].map((step, index) => (
                <div key={step.title} className="rounded-xl border border-white/10 bg-slate-950/40 p-4">
                  <div className="flex items-center gap-2 mb-2">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-400/10 border border-emerald-300/20 text-emerald-300 text-xs font-black">{index + 1}</span>
                    <h4 className="font-bold text-white text-sm">{step.title}</h4>
                  </div>
                  <p className="text-xs leading-relaxed text-slate-400">{step.text}</p>
                </div>
              ))}
            </div>
          </div>
          <p className="text-xs leading-relaxed text-slate-400 mt-5">SS AUCTION is not affiliated with, endorsed by or sponsored by the BCCI, IPL or any franchise. Team and player names are used for the fan-made simulation; trademarks belong to their respective owners.</p>
          <div className="flex flex-wrap gap-4 mt-5 text-sm font-semibold"><a href="/guide" className="text-emerald-300 hover:underline">Read the Game Guide</a><a href="/faq" className="text-emerald-300 hover:underline">Frequently Asked Questions</a><a href="/about" className="text-emerald-300 hover:underline">About the project</a></div>
        </section>

        <section className="z-10 relative w-full max-w-5xl mt-5 mb-4 rounded-2xl border border-white/10 bg-slate-950/45 p-5 sm:p-8 text-left">
          <h2 className="text-xl sm:text-2xl font-black text-white mb-3">A free cricket auction game to play with friends</h2>
          <p className="text-sm leading-relaxed text-slate-300">
            SS AUCTION is an independent online cricket auction simulator for fans who enjoy the planning and excitement of building a team. Create a room for your group or join with a room code. Each participant chooses an available franchise and takes part in a shared auction, where every purchase affects the remaining virtual budget and squad options.
          </p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-6">
            <article className="rounded-xl border border-white/10 bg-white/[0.025] p-4">
              <h3 className="font-bold text-white mb-2">Play together in real time</h3>
              <p className="text-xs leading-relaxed text-slate-400">Host a room, invite your friends and follow the same auction as participants bid and build their squads.</p>
            </article>
            <article className="rounded-xl border border-white/10 bg-white/[0.025] p-4">
              <h3 className="font-bold text-white mb-2">Plan your virtual budget</h3>
              <p className="text-xs leading-relaxed text-slate-400">Compare player roles, keep track of your remaining purse and make choices within the squad limits of your selected mode.</p>
            </article>
            <article className="rounded-xl border border-white/10 bg-white/[0.025] p-4">
              <h3 className="font-bold text-white mb-2">Review your team</h3>
              <p className="text-xs leading-relaxed text-slate-400">Explore the site's AI-assisted squad analysis and learn how the game's MEGA mode handles Playing XI selection and team rankings.</p>
            </article>
          </div>
          <div className="mt-7 border-t border-white/10 pt-6">
            <h2 className="text-lg sm:text-xl font-black text-white mb-3">Learn more about cricket auctions</h2>
            <p className="text-sm leading-relaxed text-slate-300 mb-4">New to virtual squad building? Explore these free guides and reference pages before your next room.</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
              <Link to="/strategy" className="rounded-lg border border-white/10 p-3 text-emerald-300 hover:bg-white/5">Cricket auction strategy guide <span className="block text-xs text-slate-500 mt-1">Purse planning, squad balance and bidding discipline</span></Link>
              <Link to="/guide" className="rounded-lg border border-white/10 p-3 text-emerald-300 hover:bg-white/5">Game rules and rulebook <span className="block text-xs text-slate-500 mt-1">Auction modes, squad limits and RTM rules</span></Link>
              <Link to="/ai-analysis" className="rounded-lg border border-white/10 p-3 text-emerald-300 hover:bg-white/5">How AI team analysis works <span className="block text-xs text-slate-500 mt-1">Understand the analysis process and ranking inputs</span></Link>
              <Link to="/glossary" className="rounded-lg border border-white/10 p-3 text-emerald-300 hover:bg-white/5">Cricket auction glossary <span className="block text-xs text-slate-500 mt-1">Learn common auction and cricket terms</span></Link>
              <Link to="/cricket-stats" className="rounded-lg border border-white/10 p-3 text-emerald-300 hover:bg-white/5">Cricket statistics reference <span className="block text-xs text-slate-500 mt-1">Explore the player statistics used by the project</span></Link>
              <Link to="/fair-play" className="rounded-lg border border-white/10 p-3 text-emerald-300 hover:bg-white/5">Fair play and community standards <span className="block text-xs text-slate-500 mt-1">Read the expectations for respectful play</span></Link>
            </div>
          </div>
          <div className="mt-7 border-t border-white/10 pt-6">
            <h2 className="text-lg sm:text-xl font-black text-white mb-3">Frequently asked questions</h2>
            <div className="space-y-3">
              <details className="rounded-lg border border-white/10 p-4">
                <summary className="cursor-pointer font-semibold text-white">Is SS AUCTION free to play?</summary>
                <p className="mt-2 text-sm leading-relaxed text-slate-400">Yes. SS AUCTION is presented as a free fan-made cricket auction simulation. All auction budgets and bids are virtual game values.</p>
              </details>
              <details className="rounded-lg border border-white/10 p-4">
                <summary className="cursor-pointer font-semibold text-white">Can I play a cricket auction with my friends?</summary>
                <p className="mt-2 text-sm leading-relaxed text-slate-400">Yes. Create a room and share its room code, or join a room using a code from its host. Participants can then choose an available franchise.</p>
              </details>
              <details className="rounded-lg border border-white/10 p-4">
                <summary className="cursor-pointer font-semibold text-white">What auction formats are available?</summary>
                <p className="mt-2 text-sm leading-relaxed text-slate-400">The game currently offers MEGA, SPRINT 11 and SPRINT 5 formats. Each format has its own virtual purse and squad limits.</p>
              </details>
              <details className="rounded-lg border border-white/10 p-4">
                <summary className="cursor-pointer font-semibold text-white">Does SS AUCTION use real money?</summary>
                <p className="mt-2 text-sm leading-relaxed text-slate-400">No. Bids, purses and player purchases are part of the game simulation. They have no real-world monetary value and are not real-money wagers.</p>
              </details>
              <details className="rounded-lg border border-white/10 p-4">
                <summary className="cursor-pointer font-semibold text-white">Is SS AUCTION an official IPL or BCCI product?</summary>
                <p className="mt-2 text-sm leading-relaxed text-slate-400">No. It is an independent fan-made project and is not affiliated with, endorsed by or sponsored by the BCCI, IPL or any franchise.</p>
              </details>
            </div>
          </div>
          <p className="mt-6 text-xs leading-relaxed text-slate-500">For project details, updates, privacy information or support, visit the <Link to="/about" className="text-emerald-300 hover:underline">About</Link>, <Link to="/updates" className="text-emerald-300 hover:underline">Updates</Link>, <Link to="/privacy" className="text-emerald-300 hover:underline">Privacy Policy</Link>, <Link to="/terms" className="text-emerald-300 hover:underline">Terms</Link> and <Link to="/contact" className="text-emerald-300 hover:underline">Contact</Link> pages.</p>
        </section>
        <Footer />
      </main>
    );
  }

  // ─── Signed In: Show Create / Join / History ───
  return (
    <main className="relative min-h-screen bg-[#050914] flex flex-col items-center justify-start pt-8 sm:pt-12 px-4 sm:px-6 font-sans text-white overflow-x-hidden">
      <BuyMeACoffee />

      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <div className="absolute -top-[10%] -left-[10%] w-[40%] h-[40%] bg-emerald-800/20  md:bg-emerald-700/20 blur-[120px] rounded-full" />
        <div className="absolute -bottom-[10%] -right-[10%] w-[40%] h-[40%] bg-blue-600/10 blur-[120px] rounded-full" />
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-full h-full bg-[url('https://res.cloudinary.com/drl6ky9as/image/upload/v1792012081/texture_os1ukf.jpg')] opacity-[0.25]" />
      </div>

      {/* Hero */}
      <div className="text-center mb-5 sm:mb-7 z-10 relative w-full max-w-5xl px-2 sm:px-4 mt-6 sm:mt-8">
        <div className="ssauction-brand-motion inline-flex items-center rounded-2xl border border-emerald-300/30 bg-slate-950/55 px-5 py-2.5 mb-4 text-base sm:text-xl font-black tracking-[0.28em] text-transparent bg-clip-text bg-gradient-to-r from-white via-emerald-200 to-cyan-300 shadow-[0_0_28px_rgba(16,185,129,0.18)]"><span className="ssauction-brand-shine">SS AUCTION</span></div>
        <h1 className="sr-only">
          IPL Auction Simulator & Game - Live IPL Mega Auction 2026
        </h1>
        <div className="inline-flex items-center gap-2 rounded-full border border-emerald-400/25 bg-emerald-400/[0.08] px-3.5 py-2 mb-5 text-[9px] sm:text-[10px] font-black uppercase tracking-[0.22em] text-emerald-300">
          <span className="relative flex h-2 w-2"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" /><span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" /></span>
          The ultimate multiplayer auction arena
        </div>
        <div className="text-3xl sm:text-5xl md:text-6xl lg:text-[76px] font-pixel leading-[1.08] text-balance bg-clip-text text-transparent bg-gradient-to-b from-white via-white to-slate-400">
          BUILD YOUR
        </div>
        <div className="text-4xl sm:text-6xl md:text-7xl lg:text-[92px] font-pixel leading-[1.08] uppercase text-balance mt-1 bg-clip-text text-transparent bg-gradient-to-r from-emerald-300 via-emerald-400 to-cyan-300 drop-shadow-[0_8px_35px_rgba(16,185,129,0.18)]">
          DREAM SQUAD
        </div>

        <p className="text-sm sm:text-base text-slate-400 font-medium max-w-2xl mx-auto mt-5 leading-relaxed px-1">
          The ultimate multiplayer IPL auction simulator and game. Host live IPL
          mega auctions with friends in real-time, choose your favorite
          franchise, bid strategically, and build a championship T20 squad.
        </p>

        {/* Three-step visual story */}
        <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1.5 sm:gap-x-6 mt-5 px-2 text-[9px] sm:text-[10px] font-black tracking-wider sm:tracking-widest text-gray-400 uppercase select-none">
          <span className="hover:text-emerald-400/80 transition-colors">
            ① Create Room
          </span>
          <span className="text-gray-800">➔</span>
          <span className="hover:text-emerald-400/80 transition-colors">
            ② Invite Friends
          </span>
          <span className="text-gray-800">➔</span>
          <span className="hover:text-emerald-400/80 transition-colors">
            ③ Start Bidding
          </span>
        </div>
      </div>

      {/* Feature strip */}
      <div className="relative z-10 grid grid-cols-1 sm:grid-cols-3 gap-3 w-full max-w-5xl mb-8">
        <div className="flex items-center gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.035] px-4 py-3.5 backdrop-blur transition-all hover:border-emerald-400/25 hover:bg-emerald-400/[0.04]">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-emerald-400/20 bg-emerald-400/10 text-emerald-300"><Users size={18} /></div><div><p className="text-xs font-black uppercase tracking-wide text-white">Play together</p><p className="mt-1 text-[10px] text-slate-500">Real-time multiplayer rooms</p></div>
        </div>
        <div className="flex items-center gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.035] px-4 py-3.5 backdrop-blur transition-all hover:border-cyan-400/25 hover:bg-cyan-400/[0.04]">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-cyan-400/20 bg-cyan-400/10 text-cyan-300"><Zap size={18} /></div><div><p className="text-xs font-black uppercase tracking-wide text-white">Every bid counts</p><p className="mt-1 text-[10px] text-slate-500">Tactical purse management</p></div>
        </div>
        <div className="flex items-center gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.035] px-4 py-3.5 backdrop-blur transition-all hover:border-violet-400/25 hover:bg-violet-400/[0.04]">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-violet-400/20 bg-violet-400/10 text-violet-300"><Trophy size={18} /></div><div><p className="text-xs font-black uppercase tracking-wide text-white">Build champions</p><p className="mt-1 text-[10px] text-slate-500">Create your winning squad</p></div>
        </div>
      </div>
      <div className="w-full max-w-7xl bg-gradient-to-br from-white/[0.07] via-white/[0.025] to-emerald-400/[0.035] border border-white/[0.11] rounded-[1.75rem] sm:rounded-[2.5rem] p-2 sm:p-3 shadow-[0_30px_100px_rgba(0,0,0,0.45)] z-10 relative mt-1 backdrop-blur-xl">
        {/* Emerald ambient glow behind the auction dashboard */}
        <div className="absolute inset-0 bg-gradient-to-b from-[#10b981]/[0.02] via-[#10b981]/[0.01] to-transparent rounded-[2.5rem] blur-xl pointer-events-none -z-10" />
        <div className="absolute -inset-2 bg-gradient-to-r from-[#10b981]/5 to-[#0088ff]/2 rounded-[2.5rem] blur-3xl opacity-40 pointer-events-none -z-10" />
        <div className="bg-[#080f1d]/95 rounded-[1.35rem] sm:rounded-[2rem] border border-white/[0.07] grid grid-cols-1 lg:grid-cols-12 gap-0 items-stretch divide-y lg:divide-y-0 lg:divide-x divide-white/[0.07] overflow-hidden">
          {/* Left Side: Live signings */}
          <div className="lg:col-span-5 w-full flex flex-col p-5 sm:p-7 md:p-8 relative bg-gradient-to-b from-white/[0.025] to-transparent">
            <AuctionActivityFeed activeCount={publicRooms.length} selectedServer={selectedServer} onSelectServer={setSelectedServer} />
          </div>

          {/* Right Side: Create/Join/History form */}
          <div className="lg:col-span-7 w-full p-4 sm:p-6 md:p-8 flex flex-col bg-[#0a1221]/70">
            {/* Flat Tab Bar Navigation: Create / Join / History */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between border-b border-white/5 mb-5 sm:mb-8 gap-3 sm:gap-4">
              <div className="flex flex-wrap items-center gap-y-2">
                <button
                  type="button"
                  onClick={() => setActiveTab("new")}
                  className={`pb-3 px-4 sm:pb-3.5 sm:px-6 font-black text-[10px] sm:text-[11px] uppercase tracking-wider transition-all duration-200 border-b-2 relative ${
                    activeTab === "new"
                      ? "border-[#10b981] text-[#10b981]"
                      : "border-transparent text-gray-400 hover:text-gray-300"
                  }`}
                >
                  Create
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("join")}
                  className={`pb-3 px-4 sm:pb-3.5 sm:px-6 font-black text-[10px] sm:text-[11px] uppercase tracking-wider transition-all duration-200 border-b-2 relative flex items-center gap-1.5 ${
                    activeTab === "join"
                      ? "border-[#10b981] text-[#10b981]"
                      : "border-transparent text-gray-400 hover:text-gray-300"
                  }`}
                >
                  <span>Join</span>
                  {publicRooms.length > 0 && (
                    <span className="bg-[#10b981]/20 text-[#10b981] text-[9px] px-1.5 py-0.2 rounded-full font-extrabold ml-0.5">
                      {publicRooms.length}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("history")}
                  className={`pb-3 px-4 sm:pb-3.5 sm:px-6 font-black text-[10px] sm:text-[11px] uppercase tracking-wider transition-all duration-200 border-b-2 relative ${
                    activeTab === "history"
                      ? "border-[#10b981] text-[#10b981]"
                      : "border-transparent text-gray-400 hover:text-gray-300"
                  }`}
                >
                  History
                </button>

                <div className="flex basis-full sm:basis-auto w-full sm:w-auto flex-col justify-center gap-1.5 px-4 py-2 sm:px-2 sm:py-0 sm:self-center sm:ml-2 sm:pl-3 sm:border-l sm:border-white/10 rounded-xl sm:rounded-none border border-white/10 sm:border-0 bg-white/[0.025] sm:bg-transparent">
                  <span className="text-[8px] sm:text-[9px] font-black uppercase tracking-widest text-gray-400 whitespace-nowrap">
                    Auction Server
                  </span>
                  <div className="grid w-full grid-cols-2 sm:inline-flex sm:w-auto items-center rounded-lg border border-white/10 bg-black/30 p-1" role="group" aria-label="Select auction server">
                    {[{ id: "1", label: "SERVER 1" }, { id: "2", label: "SERVER 2" }, { id: "3", label: "SERVER 3" }].map(({ id, label }) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setSelectedServer(id)}
                        aria-pressed={selectedServer === id}
                        className={`min-h-10 sm:min-h-0 rounded-md px-3 py-2 sm:px-2.5 sm:py-1.5 text-[10px] sm:text-[9px] font-black uppercase tracking-wide transition-all whitespace-nowrap ${selectedServer === id
                          ? "border border-white/20 bg-white/10 text-white shadow-inner"
                          : "border border-transparent text-gray-400 hover:text-white hover:bg-white/5"}`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* User Profile and Logout */}
              <div className="flex items-center gap-2 sm:gap-3 pb-3 px-4 sm:pb-3.5 sm:px-0 self-start sm:self-auto">
                {user.photoURL && (
                  <img
                    src={user.photoURL}
                    alt={user.displayName}
                    className="w-6 h-6 rounded-full border border-white/20"
                  />
                )}
                <span className="text-[10px] font-black text-gray-300 uppercase tracking-widest">
                  {user.displayName}
                </span>
                <button
                  onClick={logout}
                  className="px-2.5 py-1 bg-white/5 hover:bg-red-500/20 border border-white/10 hover:border-red-500/30 rounded-lg text-[9px] font-black text-gray-400 hover:text-red-400 uppercase tracking-widest transition-all cursor-pointer"
                >
                  Logout
                </button>
              </div>
            </div>

            {/* Mode selector moved directly beneath Create / Join / History row */}
            <div className="mb-5 sm:mb-8">
                <div>
                  <div className="mb-2.5 sm:mb-4 ml-1">
                    <h2 className="text-[11px] sm:text-[13px] font-black uppercase text-gray-400 tracking-wider">
                      Mode
                    </h2>
                  </div>

                  <div className="flex flex-row gap-2 sm:gap-3">
                    <button
                      type="button"
                      onClick={() => setAuctionType("mega")}
                      className={`flex-1 p-2 sm:p-4 rounded-xl sm:rounded-2xl transition-all duration-200 text-left relative overflow-hidden group/mode ${
                        auctionType === "mega"
                          ? "bg-emerald-400/[0.09] border border-emerald-300/35 scale-[1.02] shadow-[0_4px_24px_rgba(16,185,129,0.12)]"
                          : "bg-[#0d1a2b] border border-white/[0.06] hover:border-white/15 hover:bg-white/[0.04]"
                      }`}
                    >
                      {auctionType === "mega" && (
                        <div className="absolute top-2 right-2 sm:top-3.5 sm:right-3.5 text-white">
                          <Check
                            size={10}
                            className="sm:w-3 sm:h-3"
                            strokeWidth={3}
                          />
                        </div>
                      )}
                      <div className="flex items-center gap-1 sm:gap-2 mb-1 sm:mb-1.5">
                        <Trophy
                          size={12}
                          className={
                            auctionType === "mega"
                              ? "text-white sm:w-3.5 sm:h-3.5"
                              : "text-gray-400 sm:w-3.5 sm:h-3.5"
                          }
                        />
                        <span
                          className={`text-[8px] sm:text-[10px] font-black uppercase tracking-tight ${auctionType === "mega" ? "text-white" : "text-gray-400"}`}
                        >
                          Mega
                        </span>
                      </div>
                      <div className="space-y-0.5 text-[7px] sm:text-[8px] font-bold text-gray-400 uppercase tracking-wide">
                        <div>25 Players</div>
                        <div>₹120 Cr Budget</div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setAuctionType("sprint11")}
                      className={`flex-1 p-2 sm:p-4 rounded-xl sm:rounded-2xl transition-all duration-200 text-left relative overflow-hidden group/mode ${
                        auctionType === "sprint11"
                          ? "bg-emerald-400/[0.09] border border-emerald-300/35 scale-[1.02] shadow-[0_4px_24px_rgba(16,185,129,0.12)]"
                          : "bg-[#0d1a2b] border border-white/[0.06] hover:border-white/15 hover:bg-white/[0.04]"
                      }`}
                    >
                      {auctionType === "sprint11" && (
                        <div className="absolute top-2 right-2 sm:top-3.5 sm:right-3.5 text-white">
                          <Check
                            size={10}
                            className="sm:w-3 sm:h-3"
                            strokeWidth={3}
                          />
                        </div>
                      )}
                      <div className="flex items-center gap-1 sm:gap-2 mb-1 sm:mb-1.5">
                        <Star
                          size={12}
                          className={
                            auctionType === "sprint11"
                              ? "text-white sm:w-3.5 sm:h-3.5"
                              : "text-gray-400 sm:w-3.5 sm:h-3.5"
                          }
                        />
                        <span
                          className={`text-[8px] sm:text-[10px] font-black uppercase tracking-tight ${auctionType === "sprint11" ? "text-white" : "text-gray-400"}`}
                        >
                          Classic
                        </span>
                      </div>
                      <div className="space-y-0.5 text-[7px] sm:text-[8px] font-bold text-gray-400 uppercase tracking-wide">
                        <div>11 Players</div>
                        <div>₹90 Cr Budget</div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setAuctionType("sprint5")}
                      className={`flex-1 p-2 sm:p-4 rounded-xl sm:rounded-2xl transition-all duration-200 text-left relative overflow-hidden group/mode ${
                        auctionType === "sprint5"
                          ? "bg-emerald-400/[0.09] border border-emerald-300/35 scale-[1.02] shadow-[0_4px_24px_rgba(16,185,129,0.12)]"
                          : "bg-[#0d1a2b] border border-white/[0.06] hover:border-white/15 hover:bg-white/[0.04]"
                      }`}
                    >
                      {auctionType === "sprint5" && (
                        <div className="absolute top-2 right-2 sm:top-3.5 sm:right-3.5 text-white">
                          <Check
                            size={10}
                            className="sm:w-3 sm:h-3"
                            strokeWidth={3}
                          />
                        </div>
                      )}
                      <div className="flex items-center gap-1 sm:gap-2 mb-1 sm:mb-1.5">
                        <Zap
                          size={12}
                          className={
                            auctionType === "sprint5"
                              ? "text-white sm:w-3.5 sm:h-3.5"
                              : "text-gray-400 sm:w-3.5 sm:h-3.5"
                          }
                          fill={
                            auctionType === "sprint5" ? "currentColor" : "none"
                          }
                        />
                        <span
                          className={`text-[8px] sm:text-[10px] font-black uppercase tracking-tight ${auctionType === "sprint5" ? "text-white" : "text-gray-400"}`}
                        >
                          Sprint
                        </span>
                      </div>
                      <div className="space-y-0.5 text-[7px] sm:text-[8px] font-bold text-gray-400 uppercase tracking-wide">
                        <div>5 Players</div>
                        <div>₹60 Cr Budget</div>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setAuctionType("mini")}
                      className={`flex-1 p-2 sm:p-4 rounded-xl sm:rounded-2xl transition-all duration-200 text-left relative overflow-hidden group/mode ${auctionType === "mini" ? "bg-emerald-400/[0.09] border border-emerald-300/35 scale-[1.02]" : "bg-[#0d1a2b] border border-white/[0.06] hover:border-white/15 hover:bg-white/[0.04]"}`}
                    >
                      {auctionType === "mini" && <div className="absolute top-2 right-2 text-white"><Check size={10} strokeWidth={3} /></div>}
                      <div className="flex items-center gap-1 sm:gap-2 mb-1"><Trophy size={12} className="text-amber-300" /><span className="text-[8px] sm:text-[10px] font-black uppercase tracking-tight">Mini</span></div>
                      <div className="space-y-0.5 text-[7px] sm:text-[8px] font-bold text-gray-400 uppercase tracking-wide"><div>2027 retention baseline</div><div>₹130 Cr cap · retained salary deducted</div></div>
                    </button>
                  </div>
                </div>

            </div>

            {/* ─── CREATE TAB ─── */}
            {activeTab === "new" && (
              <form
                key="create-tab"
                onSubmit={handleFormSubmit}
                className="space-y-4 sm:space-y-6"
              >
                <div>
                  <div className="mb-2.5 sm:mb-4 ml-1">
                    <h2 className="text-[11px] sm:text-[13px] font-black uppercase text-gray-400 tracking-wider">
                      Franchise
                    </h2>
                    <p className="text-[9px] sm:text-[11px] text-gray-400 font-bold uppercase tracking-wider mt-0.5">
                      Choose the team you'll manage.
                    </p>
                  </div>

                  <div className="grid grid-cols-5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2 sm:gap-3">
                    {TEAMS.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setSelectedTeam(t.id)}
                        aria-label={`Select ${t.name}`}
                        className={`relative group/team flex flex-col items-center justify-center p-1.5 sm:p-3 rounded-xl sm:rounded-2xl transition-all duration-200 hover:-translate-y-0.5 ${
                          selectedTeam === t.id
                            ? "bg-emerald-400/[0.09] border border-emerald-300/35 scale-[1.02] shadow-[0_4px_24px_rgba(16,185,129,0.12)]"
                            : "bg-[#0d1a2b] border border-white/[0.06] hover:border-white/15 hover:bg-white/[0.04]"
                        }`}
                      >
                        {selectedTeam === t.id && (
                          <div className="absolute top-1.5 right-1.5 sm:top-2.5 sm:right-2.5 text-white">
                            <Check
                              size={10}
                              className="sm:w-3 sm:h-3"
                              strokeWidth={3}
                            />
                          </div>
                        )}
                        <div
                          className={`w-8 h-8 sm:w-12 sm:h-12 rounded-lg sm:rounded-2xl bg-white/5 p-1 sm:p-1.5 flex items-center justify-center mb-1 sm:mb-2 transition-transform duration-200 ${selectedTeam === t.id ? "scale-105" : "group-hover/team:scale-105"}`}
                        >
                          <img
                            src={t.logo}
                            alt={`${t.name} Logo`}
                            className="w-full h-full object-contain filter"
                          />
                        </div>
                        <span
                          className={`text-[10px] sm:text-xs md:text-[13px] font-black uppercase text-center tracking-wide truncate w-full ${selectedTeam === t.id ? "text-white" : "text-gray-300"}`}
                        >
                          {t.id}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="rounded-2xl border border-white/10 bg-white/[0.025] p-3 sm:p-4">
                  <div className="mb-3 ml-1">
                    <h2 className="text-[11px] sm:text-[13px] font-black uppercase text-gray-300 tracking-wider">
                      Room visibility
                    </h2>
                    <p className="text-[9px] sm:text-[11px] text-gray-500 font-bold mt-1">
                      Choose who can discover your auction.
                    </p>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setIsPublicRoom(true)}
                      aria-pressed={isPublicRoom}
                      className={`rounded-xl border p-3 text-left transition-all ${isPublicRoom
                        ? "border-emerald-300/40 bg-emerald-400/10"
                        : "border-white/10 bg-[#0d1a2b] hover:border-white/20"}`}
                    >
                      <span className={`block text-[10px] sm:text-xs font-black uppercase ${isPublicRoom ? "text-emerald-300" : "text-gray-300"}`}>🌐 Public</span>
                      <span className="block mt-1 text-[9px] sm:text-[10px] text-gray-500">Listed for everyone to discover.</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsPublicRoom(false)}
                      aria-pressed={!isPublicRoom}
                      className={`rounded-xl border p-3 text-left transition-all ${!isPublicRoom
                        ? "border-amber-300/40 bg-amber-400/10"
                        : "border-white/10 bg-[#0d1a2b] hover:border-white/20"}`}
                    >
                      <span className={`block text-[10px] sm:text-xs font-black uppercase ${!isPublicRoom ? "text-amber-300" : "text-gray-300"}`}>🔒 Private</span>
                      <span className="block mt-1 text-[9px] sm:text-[10px] text-gray-500">Hidden from discovery; join by room code.</span>
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-center gap-2 rounded-xl border border-cyan-400/20 bg-cyan-400/[0.06] px-3 py-2.5 text-center">
                  <Wifi size={13} className="shrink-0 text-cyan-300" />
                  <p className="text-[8px] sm:text-[9px] font-black uppercase tracking-wider text-cyan-200">
                    SELECT SERVER · If one server is full, switch to the other server
                  </p>
                </div>

                <div className="pt-1 sm:pt-2">
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="w-full h-10 sm:h-12 relative overflow-hidden group/submit rounded-xl shadow-[0_10px_30px_rgba(16,185,129,0.18)] disabled:opacity-50 cursor-pointer transition-all active:scale-[0.98]"
                  >
                    <div className="absolute inset-0 bg-gradient-to-r from-[#10b981] to-[#34d399] transition-transform duration-500 group-hover/submit:scale-105" />
                    <div className="relative flex items-center justify-center gap-2 text-white font-black uppercase tracking-[0.16em] sm:tracking-[0.2em] text-[10px] sm:text-xs">
                      {isSubmitting ? (
                        <Loader2 size={18} className="animate-spin" />
                      ) : (
                        <>
                          <span>Start Auction</span>
                          <ChevronRight
                            size={16}
                            className="group-hover/submit:translate-x-1 transition-transform"
                          />
                        </>
                      )}
                    </div>
                  </button>
                </div>
              </form>
            )}

            {/* ─── JOIN TAB ─── */}
            {activeTab === "join" && (
              <div key="join-tab" className="space-y-4 sm:space-y-6">
                <form
                  onSubmit={handleFormSubmit}
                  className="space-y-3 sm:space-y-4"
                >
                  <div className="relative group">
                    <label className="block text-[8px] sm:text-[9px] font-black text-gray-400 uppercase tracking-[0.18em] sm:tracking-[0.2em] mb-1.5 sm:mb-2 ml-1">
                      Access Token / Room Code
                    </label>
                    <input
                      type="text"
                      value={roomCode}
                      onChange={(e) => setRoomCode(e.target.value)}
                      className="w-full bg-[#111] border border-white/10 rounded-xl px-3 sm:px-4 py-2.5 sm:py-3.5 focus:outline-none focus:border-emerald-400/50 transition-all text-white font-black uppercase tracking-[0.35em] sm:tracking-[0.5em] text-center text-sm sm:text-lg placeholder:tracking-normal placeholder:text-[10px] sm:placeholder:text-xs placeholder:text-gray-400"
                      placeholder="Enter Room Code"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={isSubmitting || !roomCode.trim()}
                    className="w-full h-10 sm:h-12 relative overflow-hidden group/submit rounded-xl shadow-[0_10px_30px_rgba(16,185,129,0.18)] disabled:opacity-50 cursor-pointer"
                  >
                    <div className="absolute inset-0 bg-gradient-to-r from-[#10b981] to-[#34d399] transition-transform duration-500 group-hover/submit:scale-105" />
                    <div className="relative flex items-center justify-center gap-2 sm:gap-3 text-white font-black uppercase tracking-[0.16em] sm:tracking-[0.2em] text-[10px] sm:text-xs">
                      {isSubmitting ? (
                        <Loader2 size={18} className="animate-spin" />
                      ) : (
                        <>
                          <span>Join by Code</span>
                          <ChevronRight
                            size={16}
                            className="group-hover/submit:translate-x-1 transition-transform"
                          />
                        </>
                      )}
                    </div>
                  </button>
                </form>

                <section className="mt-5 border-t border-white/10 pt-4 space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <h3 className="text-[11px] font-black uppercase tracking-widest text-gray-200">Public auction rooms</h3>
                      <p className="mt-1 text-[9px] text-gray-500">Private rooms are not listed here.</p>
                    </div>
                    <button type="button" onClick={fetchPublicLobbies} disabled={lobbiesLoading} className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-3 py-2 text-[9px] font-black uppercase text-emerald-300 disabled:opacity-50">
                      <RefreshCw size={12} className={lobbiesLoading ? "animate-spin" : ""}/> Refresh
                    </button>
                  </div>
                  <input type="search" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder="Search room code or host" className="w-full rounded-xl border border-white/10 bg-black/20 px-3 py-2.5 text-xs text-white placeholder:text-gray-500 focus:outline-none focus:border-emerald-400/40"/>
                  <div className="space-y-2 max-h-64 overflow-y-auto">
                    {lobbiesLoading && publicRooms.length === 0 ? (
                      <p className="py-4 text-center text-[10px] text-gray-500">Loading public rooms…</p>
                    ) : filteredPublicRooms.length === 0 ? (
                      <p className="py-4 text-center text-[10px] text-gray-500">No public rooms available. Create one or join using a room code.</p>
                    ) : filteredPublicRooms.map((room) => (
                      <div key={room.roomId} className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.025] p-3">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[10px] font-black text-white">{room.hostName}'s Room</p>
                          <p className="mt-1 text-[9px] text-gray-400"><span className={room.status === "active" ? "text-emerald-300" : "text-blue-300"}>{room.status === "active" ? "LIVE" : "WAITING"}</span>{" · "}{room.auctionType === "mini" ? "Mini Auction" : room.auctionType === "sprint11" ? "Classic" : room.auctionType === "sprint5" ? "Sprint" : "Mega"}</p>
                          <div className="mt-1.5 flex flex-wrap items-center gap-2">
                            <span className="font-mono text-[9px] tracking-widest text-emerald-300">{room.roomId}</span>
                            <span className={`rounded-md border px-1.5 py-0.5 text-[7px] font-black tracking-wider ${room.serverId === "2" ? "border-cyan-400/30 bg-cyan-400/10 text-cyan-200" : "border-emerald-400/25 bg-emerald-400/10 text-emerald-200"}`}>
                              SERVER {room.serverId}
                            </span>
                          </div>
                        </div>
                        <button type="button" onClick={() => setRoomCode(room.roomId)} className="rounded-lg bg-emerald-400 px-3 py-2 text-[9px] font-black uppercase text-black">Use code</button>
                      </div>
                    ))}
                  </div>
                </section>

              </div>
            )}

            {/* ─── HISTORY TAB ─── */}
            {activeTab === "history" && (
              <div key="history-tab" className="space-y-3 sm:space-y-4">
                <div className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.025] px-3 py-3 sm:px-4">
                  <div className="min-w-0">
                    <h2 className="text-[10px] sm:text-xs font-black uppercase tracking-widest text-white">Your auction history</h2>
                    <p className="mt-1 text-[8px] sm:text-[9px] text-gray-500">Rooms you created or joined · {historyData.length} saved</p>
                  </div>
                  <button type="button" onClick={() => setHistoryRefreshKey((value) => value + 1)} disabled={historyLoading} className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-emerald-400/20 bg-emerald-400/5 px-3 py-2 text-[8px] sm:text-[9px] font-black uppercase tracking-wider text-emerald-300 transition-colors hover:bg-emerald-400/10 disabled:opacity-50" aria-label="Refresh auction history">
                    <RefreshCw size={12} className={historyLoading ? "animate-spin" : ""} /> Refresh
                  </button>
                </div>
                {historyLoading ? (
                  <div className="flex flex-col items-center justify-center py-10 sm:py-16">
                    <Loader2
                      size={26}
                      className="text-blue-500 animate-spin mb-3 sm:mb-4 sm:w-8 sm:h-8"
                    />
                    <p className="text-[9px] sm:text-[10px] font-black text-gray-400 uppercase tracking-widest mt-2 sm:mt-4">
                      Syncing Database...
                    </p>
                  </div>
                ) : historyData.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-10 sm:py-16 text-center">
                    <div className="w-12 h-12 sm:w-16 sm:h-16 bg-white/5 border border-dashed border-white/10 rounded-xl sm:rounded-2xl flex items-center justify-center mb-3 sm:mb-4">
                      <History
                        size={22}
                        className="text-gray-400 sm:w-7 sm:h-7"
                      />
                    </div>
                    <h2 className="text-xs sm:text-sm font-black text-gray-400 uppercase tracking-widest mb-1">
                      No Auctions Yet
                    </h2>
                    <p className="text-[9px] sm:text-[10px] text-gray-400 font-bold uppercase tracking-widest">
                      Create or join a room to start bidding!
                    </p>
                  </div>
                ) : (
                  <>
                    {/* Session List */}
                    <div className="space-y-2 sm:space-y-3 max-h-[330px] sm:max-h-[400px] overflow-y-auto custom-scrollbar pr-0.5 sm:pr-1">
                      {historyData.map((session) => {
                        const teamMeta = TEAMS.find(
                          (t) => t.id === session.teamId,
                        );
                        const isExpanded = expandedSession === session.id;
                        const isCompleted = session.status === "completed";
                        const isActive = session.status === "active";
                        const overseasCount = session.squad.filter(
                          (p) => p?.country !== "IND",
                        ).length;

                        return (
                          <div key={session.id} className="space-y-1">
                            {/* Outer row: div acts as the expand toggle — avoids nested <button> HTML violation */}
                            <div
                              role="button"
                              tabIndex={0}
                              onClick={() =>
                                setExpandedSession(
                                  isExpanded ? null : session.id,
                                )
                              }
                              onKeyDown={(e) =>
                                (e.key === "Enter" || e.key === " ") &&
                                setExpandedSession(
                                  isExpanded ? null : session.id,
                                )
                              }
                              className={`w-full text-left p-2.5 sm:p-4 rounded-xl sm:rounded-2xl border transition-all flex items-center justify-between group cursor-pointer ${
                                isExpanded
                                  ? "bg-white/10 border-white/20 shadow-lg"
                                  : "bg-white/[0.03] border-white/5 hover:bg-white/5"
                              }`}
                            >
                              <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
                                <div className="w-8 h-8 sm:w-12 sm:h-12 rounded-lg sm:rounded-2xl bg-white/5 border border-white/10 p-1 sm:p-1.5 flex items-center justify-center shrink-0">
                                  <img
                                    src={teamMeta?.logo}
                                    alt={`${teamMeta?.name || "Team"} Logo`}
                                    className="w-full h-full object-contain"
                                  />
                                </div>
                                <div className="min-w-0 flex-1">
                                  <h3 className="text-[11px] sm:text-sm font-black uppercase tracking-tight truncate">
                                    {teamMeta?.name || session.teamName}
                                  </h3>
                                  <div className="flex flex-wrap items-center gap-1 sm:gap-1.5 mt-0.5">
                                    <span className="text-[7px] sm:text-[8px] font-bold text-gray-400 uppercase tracking-wider shrink-0">
                                      Room: {session.roomId}
                                    </span>
                                    <span className="text-[7px] sm:text-[8px] text-gray-500 shrink-0">{session.date}</span>
                                    <span className="text-[7px] sm:text-[8px] font-black uppercase px-1.5 py-0.5 rounded shrink-0 bg-gray-500/10 text-gray-400">
                                      {session.mode}
                                    </span>
                                    <span
                                      className={`text-[7px] font-black uppercase px-1.5 py-0.5 rounded shrink-0 ${
                                        session.status === "completed"
                                          ? "bg-green-500/10 text-green-500"
                                          : session.status === "active"
                                            ? "bg-yellow-500/10 text-yellow-500"
                                            : "bg-gray-500/10 text-gray-400"
                                      }`}
                                    >
                                      {session.status}
                                    </span>
                                  </div>
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5 sm:gap-4 shrink-0 ml-1.5 sm:ml-2">
                                <div className="text-right">
                                  <span className="text-[9px] sm:text-xs font-black italic text-yellow-500 block">
                                    ₹{session.spent.toFixed(1)} Cr
                                  </span>
                                  <span className="block text-[7px] sm:text-[8px] font-bold text-gray-400">
                                    {session.squad.length} players
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation(); // Prevent accordion toggle
                                    setSessionToDelete(session);
                                  }}
                                  title="Delete History"
                                  aria-label="Delete history"
                                  className="p-1 sm:p-1.5 rounded-lg text-gray-400 hover:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer"
                                >
                                  <Trash2
                                    size={12}
                                    className="sm:w-[13px] sm:h-[13px]"
                                  />
                                </button>
                                <ChevronDown
                                  size={12}
                                  className={`text-gray-400 transition-transform duration-300 sm:w-3.5 sm:h-3.5 ${isExpanded ? "rotate-180" : ""}`}
                                />
                              </div>
                            </div>

                            {/* Expanded Squad */}
                            {isExpanded && (
                              <div className="overflow-hidden">
                                <div className="bg-[#0b1727] border border-white/10 rounded-xl sm:rounded-2xl p-2.5 sm:p-4 space-y-2 sm:space-y-3 mt-1">
                                  {isCompleted ? (
                                    <>
                                      {/* Quick Stats */}
                                      <div className="flex flex-wrap items-center justify-between gap-1 sm:gap-3 text-[7px] sm:text-[9px] font-black uppercase tracking-tight px-1.5 py-1 bg-white/[0.02] rounded-lg sm:rounded-xl border border-white/5">
                                        <span className="text-gray-400">
                                          Budget Left:{" "}
                                          <span className="text-green-400">
                                            ₹{session.budgetRemaining?.toFixed(1)}{" "}
                                            Cr
                                          </span>
                                        </span>
                                        <span className="text-gray-400">
                                          Overseas:{" "}
                                          <span className="text-purple-400">
                                            {overseasCount}/8
                                          </span>
                                        </span>
                                        <span className="text-gray-400">
                                          Squad:{" "}
                                          <span className="text-white">
                                            {session.squad.length}/25
                                          </span>
                                        </span>
                                      </div>

                                      {/* Players by Role */}
                                      {[
                                        "Batsman",
                                        "Wicket-Keeper",
                                        "All-Rounder",
                                        "Bowler",
                                      ].map((role) => {
                                        const rolePlayers = session.squad.filter(
                                          (p) => p?.role === role,
                                        );
                                        if (rolePlayers.length === 0) return null;

                                        return (
                                          <div key={role}>
                                            <div className="flex items-center gap-2 px-1 mb-1">
                                              <span className="text-[7px] sm:text-[8px] font-black text-blue-500 uppercase tracking-widest">
                                                {role}s
                                              </span>
                                              <div className="flex-1 h-px bg-white/5" />
                                              <span className="text-[8px] font-black text-gray-400">
                                                {rolePlayers.length}
                                              </span>
                                            </div>
                                            <div className="space-y-1">
                                              {rolePlayers.map((p, idx) => (
                                                <div
                                                  key={idx}
                                                  className="flex items-center justify-between bg-white/[0.03] hover:bg-white/5 transition-all p-1.5 sm:p-2.5 rounded-lg sm:rounded-xl"
                                                >
                                                  <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1 pr-2">
                                                    <img
                                                      src={p?.image}
                                                      alt={p?.name}
                                                      className="w-5 h-5 sm:w-7 sm:h-7 object-contain rounded-md bg-white/5 shrink-0"
                                                    />
                                                    <div className="min-w-0 flex-1">
                                                      <h4 className="text-[9px] sm:text-[11px] font-black leading-tight truncate">
                                                        {p?.name}
                                                      </h4>
                                                      <div className="flex items-center gap-1.5">
                                                        <span className="text-[7px] font-bold text-gray-400 uppercase">
                                                          {p?.type}
                                                        </span>
                                                        {p?.country !== "IND" && (
                                                          <Wifi
                                                            size={8}
                                                            className="text-purple-400 rotate-90 shrink-0"
                                                          />
                                                        )}
                                                      </div>
                                                    </div>
                                                  </div>
                                                  <span className="text-[8px] sm:text-[10px] font-black italic text-yellow-500 shrink-0">
                                                    ₹{(p?.bid || 0).toFixed(2)} Cr
                                                  </span>
                                                </div>
                                              ))}
                                            </div>
                                          </div>
                                        );
                                      })}

                                      {session.squad.length === 0 && (
                                        <p className="text-center text-[9px] sm:text-[10px] text-gray-400 font-bold py-3 sm:py-4 uppercase">
                                          No players acquired in this session
                                        </p>
                                      )}

                                      <button
                                        onClick={() =>
                                          navigate(`/summary/${session.roomId}`)
                                        }
                                        className="w-full mt-1.5 sm:mt-2 py-2 sm:py-3 bg-blue-600/10 border border-blue-500/20 rounded-xl text-blue-500 text-[8px] sm:text-[10px] font-black uppercase tracking-widest hover:bg-blue-600/20 transition-all cursor-pointer flex items-center justify-center gap-2"
                                      >
                                        <Trophy size={12} /> View Full Summary
                                      </button>
                                    </>
                                  ) : isActive ? (
                                    <>
                                      {/* Live auction info */}
                                      <div className="flex items-start gap-2.5 px-2.5 py-2.5 bg-yellow-500/[0.06] border border-yellow-500/15 rounded-xl">
                                        <div className="min-w-0">
                                          <p className="text-[8px] sm:text-[9px] font-black uppercase tracking-widest text-yellow-400">
                                            Auction In Progress
                                          </p>
                                          <p className="text-[8px] sm:text-[9px] text-gray-500 font-medium mt-0.5">
                                            Bidding is live right now — jump back in to keep building your squad.
                                          </p>
                                        </div>
                                      </div>

                                      <button
                                        onClick={() =>
                                          navigate(`/lobby/${session.roomId}`)
                                        }
                                        className="w-full mt-1.5 sm:mt-2 py-2 sm:py-3 bg-emerald-400/10 border border-emerald-400/20 rounded-xl text-emerald-400 text-[8px] sm:text-[10px] font-black uppercase tracking-widest hover:bg-emerald-400/20 transition-all cursor-pointer flex items-center justify-center gap-2"
                                      >
                                        <Zap size={12} /> Resume Auction
                                      </button>
                                    </>
                                  ) : (
                                    <>
                                      {/* Waiting room info */}
                                      <div className="flex items-start gap-2.5 px-2.5 py-2.5 bg-white/[0.02] border border-white/10 rounded-xl">
                                        <Clock
                                          size={14}
                                          className="text-gray-400 mt-0.5 shrink-0"
                                        />
                                        <div className="min-w-0">
                                          <p className="text-[8px] sm:text-[9px] font-black uppercase tracking-widest text-gray-300">
                                            Auction Not Started
                                          </p>
                                          <p className="text-[8px] sm:text-[9px] text-gray-500 font-medium mt-0.5">
                                            This room is still waiting in the lobby for the host to start bidding.
                                          </p>
                                        </div>
                                      </div>

                                      <button
                                        onClick={() =>
                                          navigate(`/lobby/${session.roomId}`)
                                        }
                                        className="w-full mt-1.5 sm:mt-2 py-2 sm:py-3 bg-emerald-400/10 border border-emerald-400/20 rounded-xl text-emerald-400 text-[8px] sm:text-[10px] font-black uppercase tracking-widest hover:bg-emerald-400/20 transition-all cursor-pointer flex items-center justify-center gap-2"
                                      >
                                        <Zap size={12} /> Resume / Join Auction
                                      </button>
                                    </>
                                  )}
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
            )}

            {error && (
              <p className="mt-4 text-xs text-red-500 font-bold text-center">
                {error}
              </p>
            )}
          </div>
        </div>
      </div>

      {serverCapacityPrompt && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/75 backdrop-blur-sm px-4" role="alertdialog" aria-modal="true" aria-labelledby="server-capacity-title">
          <div className="w-full max-w-sm rounded-2xl border border-amber-400/25 bg-[#101522] p-6 text-center shadow-2xl">
            <div className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-full bg-amber-400/10 text-amber-300">
              <Wifi size={22} />
            </div>
            <h2 id="server-capacity-title" className="text-base font-black uppercase tracking-wide text-white">Server unavailable</h2>
            <p className="mt-3 text-sm leading-relaxed text-gray-300">
              Selected server could not create this room. Please try again or choose another server.
            </p>
            <button
              type="button"
              onClick={() => {
                setSelectedServer(serverCapacityPrompt);
                setServerCapacityPrompt("");
              }}
              className="mt-5 w-full rounded-xl bg-emerald-400 px-4 py-3 text-xs font-black uppercase tracking-widest text-[#04120f] hover:bg-emerald-300"
            >
              Switch to Server {serverCapacityPrompt}
            </button>
            <button
              type="button"
              onClick={() => setServerCapacityPrompt("")}
              className="mt-2 w-full rounded-xl border border-white/10 px-4 py-3 text-xs font-black uppercase tracking-widest text-gray-300 hover:bg-white/5"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {completedRoomCode && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 backdrop-blur-sm px-4" role="alertdialog" aria-modal="true" aria-labelledby="completed-room-title">
          <div className="w-full max-w-sm rounded-2xl border border-red-400/25 bg-[#101522] p-6 text-center shadow-2xl">
            <div className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-full bg-red-400/10 text-red-300">
              <Clock size={22} />
            </div>
            <h2 id="completed-room-title" className="text-base font-black uppercase tracking-wide text-white">Room Completed</h2>
            <p className="mt-3 text-sm leading-relaxed text-gray-300">
              This <span className="font-black text-emerald-300">{completedRoomCode}</span> is completed.
            </p>
            <button
              type="button"
              onClick={() => setCompletedRoomCode("")}
              className="mt-5 w-full rounded-xl bg-emerald-400 px-4 py-3 text-xs font-black uppercase tracking-widest text-[#04120f] hover:bg-emerald-300"
            >
              OK
            </button>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={!!sessionToDelete}
        title="Delete History Entry?"
        description="This removes this room from your personal history only. It will not delete the auction room or affect other players."
        detail={sessionToDelete ? `Room ${sessionToDelete.roomId}` : ""}
        confirmLabel="Delete"
        cancelLabel="Cancel"
        onConfirm={handleDeleteHistory}
        onCancel={() => setSessionToDelete(null)}
      />

      <Footer />
    </main>
  );
};

export default LandingPage;
