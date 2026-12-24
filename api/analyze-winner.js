/* Modified from the upstream project by saiprasad00700. */
/**
 * Server-side AI ranking endpoint for IPL auction rooms.
 *
 * Deploy this endpoint on a platform that supports the /api serverless convention
 * (for example Vercel). Configure GEMINI_API_KEY as a server-side environment
 * variable. Never expose this key through Vite/VITE_* variables.
 */
const json = (statusCode, body) => ({
  statusCode,
  headers: {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  },
  body: JSON.stringify(body),
});

const getText = (value) => (typeof value === "string" ? value.trim() : "");

import { recordGuardianError } from './guardian.js';

export default async function handler(req, res) {
  // Render's HTTP proxy has a finite response-header deadline. Keep the full
  // analysis inside a bounded window and return JSON before the proxy times out.
  const requestDeadline = Date.now() + 25_000;
  const remainingRequestMs = () => Math.max(0, requestDeadline - Date.now());
  // Supports both Vercel's Node request/response shape and API-gateway style.
  const method = req.method || req.httpMethod;
  if (method !== "POST") {
    const result = json(405, { error: "Method not allowed" });
    if (res?.status) return res.status(405).json({ error: "Method not allowed" });
    return result;
  }

  const body = req.body && typeof req.body === "object"
    ? req.body
    : (() => { try { return JSON.parse(req.body || "{}"); } catch { return {}; } })();

  const roomId = getText(body.roomId);
  const franchises = Array.isArray(body.franchises) ? body.franchises : [];
  const auctionType = getText(body.auctionType) || "mega";
  const usesSquadBalanceAnalysis = ["sprint5", "sprint11", "mini"].includes(auctionType);
  const minimumFranchises = usesSquadBalanceAnalysis ? 1 : 2;
  if (!roomId || franchises.length < minimumFranchises || franchises.length > 20) {
    const error = { error: `Provide a roomId and between ${minimumFranchises} and 20 franchises.` };
    if (res?.status) return res.status(400).json(error);
    return json(400, error);
  }

  // Bound payload size and normalize untrusted client data before sending to AI.
  const normalized = franchises.map((team, index) => ({
    franchiseId: getText(team?.franchiseId) || `franchise-${index + 1}`,
    franchiseName: getText(team?.franchiseName) || `Franchise ${index + 1}`,
    submittedXI: Array.isArray(team?.submittedXI) ? team.submittedXI.slice(0, 13) : [],
    impactPlayerChasing: team?.impactPlayerChasing && typeof team.impactPlayerChasing === 'object' ? team.impactPlayerChasing : null,
    impactPlayerDefending: team?.impactPlayerDefending && typeof team.impactPlayerDefending === 'object' ? team.impactPlayerDefending : null,
    fullSquad: Array.isArray(team?.fullSquad) ? team.fullSquad.slice(0, 35) : [],
    autoSelected: Boolean(team?.autoSelected),
    selectionType: team?.autoSelected === true || team?.selectionType === 'automatic' ? 'automatic' : 'manual',
  }));
  if (JSON.stringify(normalized).length > 180_000) {
    const error = { error: "Analysis payload is too large." };
    if (res?.status) return res.status(413).json(error);
    return json(413, error);
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    const error = { error: "AI analysis is not configured. Set GEMINI_API_KEY on the server." };
    if (res?.status) return res.status(503).json(error);
    return json(503, error);
  }


  // Load verified recent IPL match records from the server-only Supabase table.
  // Player IDs in the auction catalogue (p_...) are the same IDs used by the
  // approved mapping import; never match these records by display name.
  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !supabaseServiceKey) {
    throw new Error("Recent IPL statistics are not configured. Check Supabase server environment variables.");
  }

  const playerById = new Map();
  for (const team of normalized) {
    for (const player of [...team.submittedXI, ...team.fullSquad]) {
      const id = getText(player?.id);
      if (id && /^p_[a-zA-Z0-9_-]+$/.test(id)) playerById.set(id, getText(player?.name) || id);
    }
  }
  const recentStatsByPlayer = new Map();
  let statsRowsLoaded = 0;
  if (playerById.size) {
    const base = supabaseUrl.replace(/\/$/, "") + "/rest/v1/cricket_player_match_stats";
    const ids = [...playerById.keys()];
    const pageSize = 500;
    for (let offset = 0; ; offset += pageSize) {
      const url = new URL(base);
      url.searchParams.set("select", "player_id,player_name,season,batting_innings,bowling_innings");
      url.searchParams.set("player_id", "in.(" + ids.join(",") + ")");
      url.searchParams.set("season", "gte.2024");
      url.searchParams.set("order", "season.asc,player_id.asc");
      url.searchParams.set("limit", String(pageSize));
      url.searchParams.set("offset", String(offset));
      const statsResponse = await fetch(url, {
        headers: { apikey: supabaseServiceKey, Authorization: "Bearer " + supabaseServiceKey },
        signal: AbortSignal.timeout(Math.max(1_000, Math.min(8_000, remainingRequestMs())))
      });
      if (!statsResponse.ok) {
        const detail = (await statsResponse.text()).slice(0, 400);
        console.error("[AI stats] Supabase lookup failed", statsResponse.status, detail);
        throw new Error("Could not load recent IPL player statistics from Supabase (HTTP " + statsResponse.status + ").");
      }
      const rows = await statsResponse.json();
      if (!Array.isArray(rows)) throw new Error("Supabase returned an invalid recent IPL statistics response.");
      statsRowsLoaded += rows.length;
      for (const row of rows) {
        const id = getText(row.player_id);
        const season = String(row.season);
        if (!playerById.has(id) || !["2024", "2025", "2026"].includes(season)) continue;
        if (!recentStatsByPlayer.has(id)) recentStatsByPlayer.set(id, new Map());
        const seasons = recentStatsByPlayer.get(id);
        if (!seasons.has(season)) seasons.set(season, {
          season: Number(season), matches: 0, battingInnings: [], bowlingInnings: []
        });
        const summary = seasons.get(season);
        summary.matches += 1;
        const asArray = (value) => {
          if (Array.isArray(value)) return value;
          if (value && typeof value === "object") return [value];
          return [];
        };
        summary.battingInnings.push(...asArray(row.batting_innings));
        summary.bowlingInnings.push(...asArray(row.bowling_innings));
      }
      if (rows.length < pageSize) break;
    }
  }

  if (statsRowsLoaded === 0 || recentStatsByPlayer.size === 0) {
    // Statistics coverage may be temporarily unavailable or player mappings may
    // be incomplete. Do not block the entire post-auction analysis: the prompt
    // explicitly instructs the model to mark IPL data as unavailable and use
    // cautious fallback evidence without inventing exact statistics.
    console.warn("[AI stats] No recent IPL records matched this auction. Continuing with clearly marked missing-stat coverage.", {
      auctionPlayers: playerById.size,
      matchedPlayers: recentStatsByPlayer.size,
      matchRecords: statsRowsLoaded
    });
  } else {
    console.log("[AI stats] Loaded recent IPL records", {
    matchRecords: statsRowsLoaded,
    matchedPlayers: recentStatsByPlayer.size,
    auctionPlayers: playerById.size
    });
  }

  // Attach season-by-season evidence to both the selected XI and full squad.
  // Raw innings objects are retained so the model can use source field names
  // without us inventing or miscalculating cricket metrics.
  const sum = (items, key) => items.reduce((total, item) => {
    const value = Number(item?.[key]);
    return Number.isFinite(value) ? total + value : total;
  }, 0);
  const average = (numerator, denominator) => denominator > 0
    ? Number((numerator / denominator).toFixed(2)) : null;
  const summarizeSeason = (season) => {
    const bat = season.battingInnings;
    const bowl = season.bowlingInnings;
    const runs = sum(bat, "runs");
    const balls = sum(bat, "balls_faced") + sum(bat, "balls");
    const fours = sum(bat, "fours");
    const sixes = sum(bat, "sixes");
    const dismissals = bat.filter((inning) => {
      if (typeof inning?.dismissed === "boolean") return inning.dismissed;
      const dismissal = getText(inning?.dismissal_kind ?? inning?.dismissal).toLowerCase();
      return Boolean(dismissal && !dismissal.includes("not out"));
    }).length;
    const wickets = sum(bowl, "wickets");
    const conceded = sum(bowl, "runs_conceded");
    const bowlingBalls = sum(bowl, "balls_bowled") + sum(bowl, "overs_balls");
    return {
      season: season.season,
      matches: season.matches,
      batting: {
        innings: bat.length, runs, balls, fours, sixes, dismissals,
        average: average(runs, dismissals),
        strikeRate: average(runs * 100, balls)
      },
      bowling: {
        innings: bowl.length, balls: bowlingBalls,
        overs: average(bowlingBalls, 6),
        runsConceded: conceded, wickets,
        maidens: sum(bowl, "maidens"),
        economy: average(conceded * 6, bowlingBalls),
        average: average(conceded, wickets),
        strikeRate: average(bowlingBalls, wickets)
      }
    };
  };
  const attachRecentStats = (player) => {
    if (!player || typeof player !== "object") return player;
    const seasons = recentStatsByPlayer.get(getText(player.id));
    const seasonRows = seasons
      ? [...seasons.values()].sort((a, b) => a.season - b.season).map(summarizeSeason)
      : [];
    if (!seasonRows.length) return {
      ...player,
      recentIplStats: { status: "no_mapped_recent_ipl_records" },
      recentPerformanceEvidence: { status: "unavailable", confidence: "none", score: null, battingScore: null, bowlingScore: null, matches: 0, explanation: "No mapped IPL match records in 2024–2026." }
    };
    const matches = seasonRows.reduce((n, row) => n + row.matches, 0);
    const batting = seasonRows.reduce((a, row) => ({ innings:a.innings+row.batting.innings, runs:a.runs+row.batting.runs, balls:a.balls+row.batting.balls, dismissals:a.dismissals+row.batting.dismissals }), {innings:0,runs:0,balls:0,dismissals:0});
    const bowling = seasonRows.reduce((a, row) => ({ innings:a.innings+row.bowling.innings, balls:a.balls+row.bowling.balls, runsConceded:a.runsConceded+row.bowling.runsConceded, wickets:a.wickets+row.bowling.wickets }), {innings:0,balls:0,runsConceded:0,wickets:0});
    const batAverage = batting.dismissals > 0 ? batting.runs / batting.dismissals : null;
    const batSR = batting.balls > 0 ? batting.runs * 100 / batting.balls : null;
    const economy = bowling.balls > 0 ? bowling.runsConceded * 6 / bowling.balls : null;
    const bowlAverage = bowling.wickets > 0 ? bowling.runsConceded / bowling.wickets : null;
    // Bounded transparent heuristic, not an official IPL rating.
    const battingScore = batting.innings > 0 ? Math.round(Math.max(0,Math.min(100,35+Math.min(25,batting.runs/12)+(batSR==null?0:Math.max(-15,Math.min(20,(batSR-125)*.4)))+(batAverage==null?0:Math.max(-10,Math.min(20,(batAverage-22)*.55)))))) : null;
    const bowlingScore = bowling.innings > 0 ? Math.round(Math.max(0,Math.min(100,45+Math.min(25,bowling.wickets*4)+(economy==null?0:Math.max(-20,Math.min(20,(8.5-economy)*5)))+(bowlAverage==null?0:Math.max(-10,Math.min(10,(30-bowlAverage)*.3)))))) : null;
    const components = [battingScore,bowlingScore].filter(Number.isFinite);
    return {
      ...player, recentIplStats: seasonRows,
      recentPerformanceEvidence: {
        status:"available", confidence:matches>=15?"high":matches>=5?"medium":"low", matches,
        battingScore, bowlingScore, score:components.length?Math.round(components.reduce((a,b)=>a+b,0)/components.length):null,
        metrics:{ battingInnings:batting.innings,runs:batting.runs,ballsFaced:batting.balls,battingAverage:batAverage==null?null:Number(batAverage.toFixed(2)),strikeRate:batSR==null?null:Number(batSR.toFixed(2)),bowlingInnings:bowling.innings,wickets:bowling.wickets,runsConceded:bowling.runsConceded,economy:economy==null?null:Number(economy.toFixed(2)),bowlingAverage:bowlAverage==null?null:Number(bowlAverage.toFixed(2)) },
        explanation:"Bounded score from mapped 2024–2026 IPL aggregates; component scores require innings evidence. Confidence uses player-match appearances."
      }
    };
  };
  for (const team of normalized) {
    team.submittedXI = team.submittedXI.map(attachRecentStats);
    team.fullSquad = team.fullSquad.map(attachRecentStats);
  }
  if (JSON.stringify(normalized).length > 850_000) {
    throw new Error("Recent IPL statistics made the analysis payload too large. Reduce the squad payload and retry.");
  }

  const prompt = usesSquadBalanceAnalysis
    ? `You are an expert IPL/T20 analyst and franchise squad strategist. This is a ${auctionType === "mini" ? "Mini Auction (2026 retained-core + auction additions)" : auctionType === "sprint5" ? "Sprint (5-player)" : "Classic (11-player)"} auction. Rank every franchise from 1 (strongest) to N (weakest), with one unique integer rank per franchise and no ties.

MODE RULES:
- Evaluate each franchise's COMPLETE purchased squad. Do not expect a submitted Playing XI or Impact Player; neither is used in Classic or Sprint.
- There is NO minimum squad-size requirement. Never disqualify, exclude, or penalize a franchise simply because it bought fewer players.
- Assess each squad as it stands. Compare wicketkeeping, batting roles, finishing, batting depth, all-rounders, pace, spin, death bowling, role flexibility, overseas/Indian balance, and depth relative to this format.
- Sprint has a compact 5-player squad cap: prioritize versatility and coverage across the small squad. Classic has an 11-player squad cap: assess balance across the full 11-player squad. Mini Auction uses the 25-player franchise format and a historical IPL-2026 retention baseline; consider the supplied retained core plus auction purchases, and do not treat historical retention as proof of current availability.\n- For Mini Auction only, use your learned cricket knowledge to contextualize players whose recent IPL/T20I data is sparse (including veterans and players returning from breaks). Weigh the most recent credible form in domestic T20, franchise leagues, other formats, fitness/availability, role and age-related decline or resilience. Do not automatically reject a player for age or inactivity, but clearly distinguish evidence from uncertainty; never invent a recent score, injury, registration or eligibility status.
- Use the attached recentIplStats data for each player as the primary IPL evidence. It contains player-match records grouped by IPL season (2024, 2025, 2026), with per-season batting and bowling totals and rates calculated from the stored innings. Treat matches as player-match appearances; use the supplied runs, balls, boundaries, wickets, runs conceded, average, strike rate, and economy exactly as supplied. If a player has no_mapped_recent_ipl_records, treat recent IPL database coverage as unavailable for that player. Recent international T20/ODI evidence is a fallback only when recent IPL evidence is too limited. Never invent statistics or claim live research. Unknown data must remain uncertain.
- Ignore artificial catalogue ratings. Use recentPerformanceEvidence as a quantitative anchor, account for confidence and matches, and treat null components as unavailable—not zero. Do not allow unsupported reputation to override mapped evidence.
- For EVERY franchise, provide numeric categoryScores from 0 to 100 for batting, bowling, balance, depth, and recentForm. Calculate overall score as a weighted composite: batting 25%, bowling 25%, balance 20%, depth 15%, recentForm 15%. Use the same rubric for all teams; category scores must reflect supplied evidence, not reputation. Set evidenceConfidence to high only when recent IPL coverage is strong across the core squad, medium for mixed coverage, and low when important players lack mapped evidence. Keep overall scores consistent with rank (higher-ranked teams must not have lower overall scores). Explain why it earned its exact rank compared with the other teams. Include specific strengths, weaknesses/gaps, and the decisive reason it ranks above/below the nearest team.
- Return every franchise exactly once, with unique ranks 1..N.

Return ONLY valid JSON:
{"rankings":[{"franchiseId":"...","rank":1,"score":87,"categoryScores":{"batting":88,"bowling":82,"balance":85,"depth":79,"recentForm":84},"evidenceConfidence":"medium","summary":"Specific comparison-based explanation including strengths, weaknesses and decisive reason.","strengths":["..."],"risks":["..."]}]}

Auction room: ${roomId}
Franchises:
${JSON.stringify(normalized)}`
    : `You are an expert IPL/T20 analyst, cricket statistician, and franchise team strategist. Rank every franchise in this auction from 1 (strongest) to N (weakest), with exactly one unique integer rank per franchise and no ties.

PERFORMANCE EVIDENCE — IPL FIRST, LAST THREE YEARS ONLY (ESSENTIAL):
- Base each player's performance assessment primarily and strictly on IPL matches from the most recent three IPL seasons/years available. Do not use older IPL seasons, lifetime career totals, or general reputation to inflate or reduce a player's assessment.
- Use recent IPL performance as the default evidence for EVERY player, including international players. Do NOT combine IPL and international performances automatically.
- INTERNATIONAL PERFORMANCE IS A FALLBACK ONLY: if a player has too few IPL appearances in that three-year window to make a reasonably reliable assessment (use fewer than 5 IPL matches as the practical threshold), then use recent international performance as supporting/alternative evidence. Prefer recent T20Is first, then relevant recent ODI performances; use Tests only cautiously for skills that translate to T20 cricket. If the player has no meaningful recent IPL or international evidence, acknowledge uncertainty rather than inventing performance.
- For players with at least 5 IPL matches in the window, assess their recent IPL output and role-specific impact; do not let international performances override that IPL evidence. International data may be mentioned only as context, not as the basis of the rating.
- Judge recent IPL consistency, role-specific contribution, batting/bowling effectiveness, fielding where known, and performance under pressure where reliable evidence is available. Do not invent exact runs, wickets, averages, strike rates, economy rates, match counts, injuries, or results. Missing data is unknown, not zero.
- Use the attached recentIplStats data for each player as the primary evidence. It contains one record per player per match, grouped by IPL season (2024, 2025, 2026), with per-season totals and derived batting/bowling rates calculated from the stored innings. Matches are player-match appearances; batting/bowling innings are counted separately. Use the supplied runs, balls, fours, sixes, dismissals, wickets, runs conceded, bowling balls, average, strike rate, and economy exactly as supplied. Do not invent missing values or treat them as zero. If recentIplStats says no_mapped_recent_ipl_records, say recent IPL database coverage is unavailable for that player and use the existing international fallback rule only when justified. The attached database data, not general model memory, is the source of exact IPL figures.

PLAYER EVIDENCE ANCHOR: recentPerformanceEvidence is a server-calculated bounded heuristic from 2024–2026 IPL aggregates, not an official rating. Low confidence is under 5 player-match appearances, medium 5–14, high 15+. Use it as a quantitative anchor; role fit/team construction remain separate. Null components mean unavailable. Never invent statistics.\n\nRANKING METHOD — FOLLOW THIS ORDER:
1. Assess each franchise's submitted starting XI (11 starters) in the exact supplied array order. The array's first 11 players are batting slots 1–11; the battingOrder field and array position are intentional. NEVER rearrange, sort, substitute, or reinterpret the order.
   - If selectionType is "manual" (autoSelected is false), the manager chose the exact order. Respect that order exactly and assess the suitability of each selected player for the actual slot they were assigned. A manager may place any player in any slot, including a bowler at No. 1 or an opener at No. 6. Do not assume the first three players are natural openers or that the later slots contain finishers/bowlers. Explain any role/order mismatch as a tactical strength or risk, but do not correct it.
   - If selectionType is "automatic" (autoSelected is true), SS AUCTION generated the order using the manager-confirmed batting-position classifications. Expect slots 1–3 to be openers (or suitable top-order alternatives if the squad lacks enough openers), slots 4–7 to be middle-order/all-round options, and slots 8–11 to be finishers and bowling options. Evaluate whether the automatic order is balanced, but still do not rearrange it.
   - Apply these rules separately to every franchise; a single analysis may contain both manually ordered and automatically selected XIs.
2. The two entries after the 11 starters are separate Impact Player options: impactScenario set to 'chasing' is Impact Player (Chasing), and impactScenario set to 'defending' is Impact Player (Defending). They may be the same player. Evaluate both as situational options, but do not count them as starting XI batting-order slots. The separate impactPlayerChasing and impactPlayerDefending fields repeat these choices for clarity.
3. Evaluate role fit and balance: opening pair skill/compatibility, top-order stability, middle-order strength, batting depth, finishers, wicketkeeping, pace, spin, death bowling, all-round options, and bowling coverage. There is NO mandatory minimum number of all-rounders and NO mandatory minimum of five bowling options. Do not reject or invalidate an XI for lacking either. Instead, assess any shortage of genuine bowling options or all-rounders as a squad-balance weakness and reflect its impact in the franchise's comparative rank. A team with fewer bowling options may rank lower than a similarly strong team with better bowling coverage, but judge the actual player quality and role flexibility rather than applying an automatic fixed penalty. Do not automatically prefer a player merely because they are labelled an all-rounder; evaluate their actual batting and bowling value.
4. Compare the starting XIs directly. Give the main weight to the quality, recent form, role coverage, and balance of the 11 ordered starters plus the two situational Impact options. Explain meaningful advantages and weaknesses.
5. ONLY when two or more starting XIs are equally strong or almost equally strong, compare their backup players and then the overall squad. Assess backup quality by role, bench depth, replacements for weaknesses, injury/rotation cover, and whether the squad can maintain balance if a starter underperforms. Use the full squad as a tie-breaker, not as a reason to overlook a clearly stronger starting XI.
6. Produce a unique, defensible ranking for every franchise. Do not force artificial differences based on reputation when the teams are genuinely close; use the backup/squad tie-break process and explain the decisive factor. Do not invent player statistics.

SCORING AND EVIDENCE CONFIDENCE:
- Return categoryScores (0–100) for batting, bowling, balance, depth, recentForm, using a consistent comparative rubric.
- Calculate overall score with the exact weighted composite: batting 25%, bowling 25%, balance 20%, depth 15%, recentForm 15%. The server will recompute this composite and derive final ranks.
- evidenceConfidence: high only when mapped recent IPL evidence covers the core squad well; medium for mixed coverage; low when important players have missing/limited evidence. Do not equate confidence with team quality.
- Overall scores must be consistent with rank: a higher-ranked franchise cannot have a lower overall score.

EXPLANATION REQUIRED FOR EVERY FRANCHISE:
- Give a concise, franchise-specific overview explaining why it received that exact rank relative to the other teams.
- Include its main strengths, main weaknesses/risks, and the most important reason it ranks above the next team or below the team immediately above it.
- Mention whether its rank was primarily determined by its starting XI/Impact Player or, if the XIs were close, by backup quality and overall squad depth.
- Be specific to the players and roles in the supplied squad. Avoid generic praise, repetitive summaries, and unsupported statistical claims.

Return ONLY valid JSON in this exact shape:
{"rankings":[{"franchiseId":"...","rank":1,"score":87,"categoryScores":{"batting":88,"bowling":82,"balance":85,"depth":79,"recentForm":84},"evidenceConfidence":"medium","summary":"Concise explanation of why this team earned this rank, including its key strength, weakness, and decisive comparison.","strengths":["..."],"risks":["..."]}]}
Every input franchiseId must appear exactly once. Ranks must be a permutation of 1..N with no ties. Keep summaries concise but meaningful; strengths and risks must be specific to the supplied franchise squad.

Auction room: ${roomId}
Franchises:
${JSON.stringify(normalized)}`;

  try {
    // Gemini can temporarily return 503 during demand spikes. Retry transient failures,
    // then fall back to a widely supported Flash model instead of failing immediately.
    // Use the current stable Gemini Flash model. Do not fall back to retired Gemini 2.5 Flash.
    // Keep a lower-demand Flash-Lite fallback so a temporary 503 on the primary
    // model does not make the entire auction ranking fail.
    const models = ["gemini-3.8-flash", "gemini-3.5-flash-lite", "gemini-3.5-flash"];
    let response = null;
    let activeModel = models[0];
    let lastDetail = "";
    for (const model of models) {
      activeModel = model;
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          response = await fetch(
            "https://generativelanguage.googleapis.com/v1beta/models/" + model + ":generateContent?key=" + encodeURIComponent(apiKey),
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              signal: AbortSignal.timeout(Math.max(1_000, Math.min(10_000, remainingRequestMs()))),
              body: JSON.stringify({
                contents: [{ role: "user", parts: [{ text: prompt }] }],
                generationConfig: {
                  responseMimeType: "application/json",
                  // Structured output reduces missing IDs, duplicate ranks, and malformed JSON.
                  responseSchema: {
                    type: "OBJECT",
                    properties: {
                      rankings: {
                        type: "ARRAY",
                        items: {
                          type: "OBJECT",
                          properties: {
                            franchiseId: { type: "STRING" },
                            rank: { type: "INTEGER" },
                            score: { type: "NUMBER" },
                            categoryScores: {
                              type: "OBJECT", properties: {
                                batting: { type: "NUMBER" }, bowling: { type: "NUMBER" }, balance: { type: "NUMBER" }, depth: { type: "NUMBER" }, recentForm: { type: "NUMBER" }
                              }, required: ["batting", "bowling", "balance", "depth", "recentForm"]
                            },
                            evidenceConfidence: { type: "STRING", enum: ["high", "medium", "low"] },
                            summary: { type: "STRING" },
                            strengths: { type: "ARRAY", items: { type: "STRING" } },
                            risks: { type: "ARRAY", items: { type: "STRING" } },
                          },
                          required: ["franchiseId", "rank", "score", "categoryScores", "evidenceConfidence", "summary", "strengths", "risks"],
                        },
                      },
                    },
                    required: ["rankings"],
                  },
                  temperature: 0.1,
                  maxOutputTokens: 12000,
                },
              }),
            },
          );
        } catch (error) {
          lastDetail = getText(error?.message) || String(error);
          console.warn("[Gemini] Request attempt failed before an HTTP response", {
            model, attempt: attempt + 1, detail: lastDetail.slice(0, 500),
            remainingMs: remainingRequestMs()
          });
          response = null;
          if (attempt < 1 && remainingRequestMs() > 2_000) {
            await new Promise((resolve) => setTimeout(resolve, 350 * (attempt + 1)));
            continue;
          }
          break;
        }
        if (response.ok) break;
        lastDetail = await response.text();
        if (![429, 500, 502, 503, 504].includes(response.status)) break;
        if (attempt < 1 && remainingRequestMs() > 2_000) {
          await new Promise((resolve) => setTimeout(resolve, 350 * (attempt + 1)));
          continue;
        }
      }
      if (response?.ok) break;
      if (remainingRequestMs() < 2_000) break;
      if (response && ![429, 500, 502, 503, 504, 404].includes(response.status)) break;
    }
    if (!response) {
      console.error("[Gemini] All model attempts failed without an HTTP response", {
        model: activeModel,
        detail: lastDetail.slice(0, 800),
        remainingMs: remainingRequestMs()
      });
      throw new Error("Gemini is temporarily unavailable. Please retry the analysis in a moment.");
    }

    if (!response.ok) {
      // The response body was already consumed in the retry loop; reuse its saved text.
      const detail = lastDetail;
      console.error("Gemini ranking request failed", response.status, detail.slice(0, 1000));
      let providerMessage = "";
      try {
        providerMessage = getText(JSON.parse(detail)?.error?.message).slice(0, 300);
      } catch {
        providerMessage = "";
      }
      let message;
      if (response.status === 401 || response.status === 403) {
        message = `Gemini rejected the server API key or its permissions (HTTP ${response.status}). Check GEMINI_API_KEY and Generative Language API access in Render/Google AI Studio.`;
      } else if (response.status === 429) {
        message = "Gemini quota or rate limit reached (HTTP 429). Check the API quota/billing and retry after it resets.";
      } else if (response.status === 404) {
        message = "The configured Gemini model/API endpoint was not found (HTTP 404). Check model availability for this API key.";
      } else if (response.status === 400) {
        message = `Gemini rejected the analysis request (HTTP 400)${providerMessage ? `: ${providerMessage}` : "."}`;
      } else {
        message = `Gemini analysis request failed (HTTP ${response.status})${providerMessage ? `: ${providerMessage}` : ". Check the server logs and API configuration."}`;
      }
      const error = { error: message };
      if (res?.status) return res.status(502).json(error);
      return json(502, error);
    }

    const data = await response.json();
    const text = data?.candidates?.[0]?.content?.parts?.map((part) => part.text || "").join("") || "";
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new Error("AI returned invalid JSON");
    }

    const expectedIds = normalized.map((team) => team.franchiseId);
    const validateRankings = (items) => {
      const rows = Array.isArray(items) ? items : [];
      const validIds = rows.length === expectedIds.length &&
        new Set(rows.map((item) => item.franchiseId)).size === expectedIds.length &&
        expectedIds.every((id) => rows.some((item) => item.franchiseId === id));
      const validRanks = rows.every((item) =>
        Number.isInteger(item.rank) && item.rank >= 1 && item.rank <= expectedIds.length
      ) && new Set(rows.map((item) => item.rank)).size === expectedIds.length;
      const validScores = rows.every((item) => Number.isFinite(Number(item.score)) && Number(item.score) >= 0 && Number(item.score) <= 100 &&
        item.categoryScores && ["batting", "bowling", "balance", "depth", "recentForm"].every((key) => Number.isFinite(Number(item.categoryScores[key])) && Number(item.categoryScores[key]) >= 0 && Number(item.categoryScores[key]) <= 100) &&
        ["high", "medium", "low"].includes(item.evidenceConfidence));
      const scoreOrderConsistent = rows.slice().sort((a,b)=>a.rank-b.rank).every((item,index,ordered)=> index===0 || Number(ordered[index-1].score) >= Number(item.score));
      return { rows, valid: validIds && validRanks && validScores && scoreOrderConsistent };
    };

    let validation = validateRankings(parsed.rankings);
    let received = validation.rows;

    // Gemini sometimes omits one franchise even with a JSON response schema.
    // Ask the same model to repair the complete ranking once, explicitly listing
    // every required franchise ID. Never invent a missing team's rank locally.
    if (!validation.valid) {
      const missingIds = expectedIds.filter((id) => !received.some((item) => item?.franchiseId === id));
      console.warn("Gemini omitted or mis-ranked franchises; requesting one complete correction", {
        expectedFranchiseIds: expectedIds,
        receivedFranchiseIds: received.map((item) => getText(item?.franchiseId)),
        missingFranchiseIds: missingIds,
      });

      const correctionPrompt = `${prompt}

CORRECTION REQUIRED: Your previous answer was incomplete or invalid. Return a COMPLETE replacement JSON object, not a partial patch.
You must include every franchise exactly once. Required franchise IDs, copied exactly:
${JSON.stringify(expectedIds)}
The previous response omitted or incorrectly ranked these IDs:
${JSON.stringify(missingIds)}
There must be exactly ${expectedIds.length} ranking objects and ranks must be the unique integers 1 through ${expectedIds.length}. Re-evaluate all franchises using the supplied squad data. Do not omit SRH or any other franchise. Return only the required JSON object.`;

      if (remainingRequestMs() < 5_000) {
        throw new Error("Analysis took too long to validate. Please retry; the server stopped before its request deadline.");
      }
      const correctionResponse = await fetch(
        "https://generativelanguage.googleapis.com/v1beta/models/" + activeModel + ":generateContent?key=" + encodeURIComponent(apiKey),
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: AbortSignal.timeout(Math.max(1_000, Math.min(5_000, remainingRequestMs()))),
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: correctionPrompt }] }],
            generationConfig: {
              responseMimeType: "application/json",
              responseSchema: {
                type: "OBJECT",
                properties: {
                  rankings: {
                    type: "ARRAY",
                    items: {
                      type: "OBJECT",
                      properties: {
                        franchiseId: { type: "STRING" },
                        rank: { type: "INTEGER" },
                        score: { type: "NUMBER" },
                            categoryScores: {
                              type: "OBJECT", properties: {
                                batting: { type: "NUMBER" }, bowling: { type: "NUMBER" }, balance: { type: "NUMBER" }, depth: { type: "NUMBER" }, recentForm: { type: "NUMBER" }
                              }, required: ["batting", "bowling", "balance", "depth", "recentForm"]
                            },
                            evidenceConfidence: { type: "STRING", enum: ["high", "medium", "low"] },
                        summary: { type: "STRING" },
                        strengths: { type: "ARRAY", items: { type: "STRING" } },
                        risks: { type: "ARRAY", items: { type: "STRING" } },
                      },
                      required: ["franchiseId", "rank", "score", "categoryScores", "evidenceConfidence", "summary", "strengths", "risks"],
                    },
                  },
                },
                required: ["rankings"],
              },
              temperature: 0.1,
              maxOutputTokens: 12000,
            },
          }),
        },
      );

      if (correctionResponse.ok) {
        const correctionData = await correctionResponse.json();
        const correctionText = correctionData?.candidates?.[0]?.content?.parts?.map((part) => part.text || "").join("") || "";
        try {
          const corrected = JSON.parse(correctionText);
          validation = validateRankings(corrected.rankings);
          received = validation.rows;
        } catch {
          console.error("Gemini correction response was not valid JSON");
        }
      } else {
        const correctionDetail = await correctionResponse.text();
        console.error("Gemini ranking correction request failed", correctionResponse.status, correctionDetail.slice(0, 800));
      }
    }

    if (!validation.valid) {
      console.error("Gemini ranking validation failed after correction attempt", {
        expectedFranchiseIds: expectedIds,
        receivedFranchiseIds: received.map((item) => getText(item?.franchiseId)),
        expectedCount: expectedIds.length,
        receivedCount: received.length,
        receivedRanks: received.map((item) => item?.rank),
      });
      throw new Error("AI response failed ranking validation after automatic correction");
    }

    // Treat model-provided ranks/scores as suggestions, not authoritative math.
    // Recompute the weighted composite from the returned category scores and
    // assign final ranks server-side so the UI cannot display contradictory
    // ranks or scores when Gemini rounds inconsistently.
    const scoreWeights = { batting: 0.25, bowling: 0.25, balance: 0.20, depth: 0.15, recentForm: 0.15 };
    const rankings = received
      .map((item) => {
        const categoryScores = Object.fromEntries(
          Object.keys(scoreWeights).map((key) => [
            key,
            Math.max(0, Math.min(100, Number(item.categoryScores[key])))
          ])
        );
        const composite = Object.keys(scoreWeights).reduce(
          (total, key) => total + categoryScores[key] * scoreWeights[key], 0
        );
        return {
          franchiseId: item.franchiseId,
          rank: item.rank, // used only as deterministic tie-breaker
          score: Number(composite.toFixed(2)),
          categoryScores,
          evidenceConfidence: item.evidenceConfidence,
          summary: getText(item.summary).slice(0, 1200),
          strengths: Array.isArray(item.strengths) ? item.strengths.slice(0, 6).map(getText).filter(Boolean) : [],
          risks: Array.isArray(item.risks) ? item.risks.slice(0, 6).map(getText).filter(Boolean) : [],
        };
      })
      .sort((a, b) => b.score - a.score || a.rank - b.rank || a.franchiseId.localeCompare(b.franchiseId))
      .map((item, index) => ({ ...item, rank: index + 1 }));

    const result = { roomId, rankings, model: activeModel, scoring: { batting: 0.25, bowling: 0.25, balance: 0.20, depth: 0.15, recentForm: 0.15 } };
    if (res?.status) return res.status(200).json(result);
    return json(200, result);
  } catch (error) {
    const rawMessage = getText(error?.message);
    try { await recordGuardianError({ operation: 'ai_analysis', severity: 'high', message: rawMessage || 'AI analysis failed', roomId, source: 'server', fingerprint: 'ai-analysis-failed' }); }
    catch (guardianError) { console.warn('[Guardian] Could not record AI analysis failure:', guardianError?.message || guardianError); }
    console.error("Winner analysis error", error?.stack || rawMessage || error);

    // Return a safe, actionable diagnostic instead of hiding every failure behind
    // the same message. Never include the API key or request URL in the response.
    let message = "AI analysis failed while processing the model response. Please retry.";
    if (rawMessage === "AI returned invalid JSON") {
      message = "Gemini responded, but its answer was not valid JSON. Retry the analysis.";
    } else if (rawMessage === "AI response failed ranking validation") {
      message = "Gemini responded, but the rankings were incomplete or invalid. Retry the analysis.";
    } else if (/timed out|timeout|deadline|AbortError/i.test(rawMessage)) {
      message = "AI analysis took too long to respond. Please retry; the server stopped the request safely before its timeout.";
    } else if (/fetch failed|network|socket|ECONN|ETIMEDOUT|ENOTFOUND/i.test(rawMessage)) {
      message = "The server could not connect to Gemini. Check Render server logs and outbound API connectivity.";
    } else if (rawMessage) {
      message = `AI analysis processing error: ${rawMessage.slice(0, 240)}`;
    }
    const result = { error: message };
    const status = /timed out|timeout|deadline|AbortError/i.test(rawMessage) ? 504 : 502;
    if (res?.status) return res.status(status).json(result);
    return json(status, result);
  }
}
