/**
 * Import Cricsheet IPL JSON into cricket_player_match_stats.
 * Usage: CRICSHEET_DIR=/path/to/extracted/ipl_json node scripts/importCricsheetPlayerStats.js
 * Optional: CRICSHEET_PLAYER_ALIASES=/path/to/player-aliases.json
 * Alias file maps Cricsheet player display names to exact SS AUCTION player IDs,
 * e.g. { "AB de Villiers": "p_...", "A.B. de Villiers": "p_..." }.
 */
import fs from "node:fs";
import path from "node:path";
import { isCompletedMaidenOver } from "./cricsheetStatsUtils.js";
import { IPL_PLAYERS } from "../src/data/players.js";

const dir = process.env.CRICSHEET_DIR;
const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || "").replace(/\/$/, "");
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!dir || !url || !key) throw new Error("Set CRICSHEET_DIR, SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.");
const aliasesPath = process.env.CRICSHEET_PLAYER_ALIASES;
const aliases = aliasesPath ? JSON.parse(fs.readFileSync(aliasesPath, "utf8")) : {};
const normalize = (s) => String(s || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
const catalogue = new Map(IPL_PLAYERS.map(p => [normalize(p.name), p]));
const aliasIds = new Map(Object.entries(aliases).map(([name,id]) => [normalize(name), id]));
const byId = new Map(IPL_PLAYERS.map(p => [p.id,p]));
const playerId = (name) => {
  const explicit = aliasIds.get(normalize(name));
  if (explicit && byId.has(explicit)) return explicit;
  return catalogue.get(normalize(name))?.id || null;
};
const sum = (o,k) => Number(o?.[k] || 0);
const dismissedKindsExcluded = new Set(["run out", "retired hurt", "retired out", "obstructing the field"]);
if (!fs.statSync(dir).isDirectory()) throw new Error("CRICSHEET_DIR must point to the extracted directory of match JSON files.");
const files = fs.readdirSync(dir).filter(f => f.endsWith(".json"));
if (!files.length) throw new Error("No .json match files found in CRICSHEET_DIR.");
const records = new Map();
let unmatched = new Set();
for (const file of files) {
  let match;
  try { match = JSON.parse(fs.readFileSync(path.join(dir,file),"utf8")); } catch { continue; }
  const info = match.info || {};
  if (!info.season || !info.teams || !Array.isArray(match.innings)) continue;
  const matchId = path.basename(file, ".json");
  const season = Number(info.season);
  const people = info.registry?.people || {};
  const idFor = name => playerId(name) || playerId(Object.entries(people).find(([n])=>n===name)?.[0]);
  const perMatch = new Map();
  const get = name => {
    const id = idFor(name);
    if (!id) { if (name) unmatched.add(name); return null; }
    if (!perMatch.has(id)) perMatch.set(id,{player_id:id,player_name:byId.get(id).name,season,match_id:matchId,match_name:`${info.teams?.join(" vs ") || "IPL match"} (${info.dates?.[0] || season})`,batting_innings:[],bowling_innings:[]});
    return perMatch.get(id);
  };
  for (const inning of match.innings) {
    const batting = new Map();
    for (const over of inning.overs || []) {
      const overBowlerRuns = new Map();
      const overBowlerLegalBalls = new Map();
      for (const delivery of over.deliveries || []) {
        const batter=delivery.batter, bowler=delivery.bowler;
        if (batter) {
          const p=get(batter);
          if (p) {
            let b=batting.get(batter);
            if (!b) { b={runs:0,balls:0,fours:0,sixes:0,dismissal:null}; batting.set(batter,b); }
            b.runs += sum(delivery.runs, "batter");
            if (!delivery.extras?.wides && !delivery.extras?.noballs) b.balls++;
            if (delivery.runs?.batter===4) b.fours++;
            if (delivery.runs?.batter===6) b.sixes++;
            
          }
        }
        if (bowler) {
          const p=get(bowler);
          if (p) {
            p._bowl=p._bowl||{balls:0,runs:0,wickets:0,maidens:0};
            const ex=delivery.extras||{};
            const chargedRuns = sum(delivery.runs,"total") - sum(ex,"byes") - sum(ex,"legbyes") - sum(ex,"penalty");
            p._bowl.runs += chargedRuns;
            overBowlerRuns.set(bowler, (overBowlerRuns.get(bowler) || 0) + chargedRuns);
            if (!ex.wides && !ex.noballs) {
              p._bowl.balls++;
              overBowlerLegalBalls.set(bowler, (overBowlerLegalBalls.get(bowler) || 0) + 1);
            }
            for (const w of delivery.wickets||[]) if (!dismissedKindsExcluded.has(String(w.kind).toLowerCase())) p._bowl.wickets++;
          }
        }
        for (const w of delivery.wickets||[]) {
          const p=get(w.player_out);
          if (p) { const b=batting.get(w.player_out); if (b) b.dismissal=w.kind || "out"; }
        }
      }
      for (const [name, conceded] of overBowlerRuns) {
        if (isCompletedMaidenOver(conceded, overBowlerLegalBalls.get(name) || 0)) {
          const p=get(name); if (p?._bowl) p._bowl.maidens++;
        }
      }
    }
    for (const [name,b] of batting) {
      const p=get(name); if(p) { p.batting_innings.push({...b,balls_faced:b.balls}); delete p._bat; }
    }
    for (const p of perMatch.values()) if(p._bowl) {
      p.bowling_innings.push({balls_bowled:p._bowl.balls,runs_conceded:p._bowl.runs,wickets:p._bowl.wickets,maidens:p._bowl.maidens});
      delete p._bowl;
    }
  }
  for (const row of perMatch.values()) records.set(row.player_id+"|"+row.match_id,row);
}
const rows=[...records.values()];
for(let i=0;i<rows.length;i+=100){
 const res=await fetch(url+"/rest/v1/cricket_player_match_stats?on_conflict=player_id,match_id",{method:"POST",headers:{apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json",Prefer:"resolution=merge-duplicates,return=minimal"},body:JSON.stringify(rows.slice(i,i+100))});
 if(!res.ok) throw new Error("Supabase import failed "+res.status+": "+(await res.text()).slice(0,500));
}
console.log(JSON.stringify({matches:files.length,upsertedPlayerMatchRows:rows.length,unmatchedCricsheetNames:[...unmatched].sort()},null,2));
