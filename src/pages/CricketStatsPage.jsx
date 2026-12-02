import React from 'react';
import { Link } from 'react-router-dom';
import PublicInfoLayout from '../components/PublicInfoLayout';

const CricketStatsPage = () => (
  <PublicInfoLayout
    title="Cricket Statistics and Data"
    description="Sources, coverage and limitations of the player-performance information used by SS AUCTION's AI-assisted team analysis."
    updated="December 2, 2026"
  >
    <section>
      <h2 className="text-xl font-semibold text-white mb-3">What the statistics are used for</h2>
      <p>SS AUCTION maintains a player-match statistics dataset to support its AI-assisted auction analysis. The server looks up records by the player identifiers used in the auction catalogue, groups available records by season and derives season-level batting and bowling summaries.</p>
    </section>

    <section>
      <h2 className="text-xl font-semibold text-white mb-3">Data source and attribution</h2>
      <p>The underlying IPL match and ball-by-ball statistics originate from <a href="https://cricsheet.org/" target="_blank" rel="noopener noreferrer" className="text-emerald-300 hover:underline">Cricsheet</a>. For transparency, we link to the <a href="https://github.com/aadi-jn/indian-premier-league" target="_blank" rel="noopener noreferrer" className="text-emerald-300 hover:underline">IPL Analytics Data repository</a> as a publicly available reference dataset. Its documentation describes a pipeline from Cricsheet and provides match-level, season-level and career-level batting and bowling statistics. We have not yet independently confirmed that this repository's exact published snapshot is the same file currently loaded by SS AUCTION's production analysis pipeline.</p>
      <p className="mt-3">The linked reference repository lists a snapshot dated July 13, 2026, covering historical IPL data from 2008 to 2026. SS AUCTION's current statistics page documents mapped recent-performance records for the 2024, 2025 and 2026 seasons. The linked reference snapshot is static, not a live score feed.</p>
      <p className="mt-3">Cricsheet data is provided under the <a href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noopener noreferrer" className="text-emerald-300 hover:underline">Open Data Commons Open Database License (ODbL) v1.0</a>. Attribution: “IPL data from Cricsheet, licensed under the ODbL.” The dataset repository's <a href="https://github.com/aadi-jn/indian-premier-league/blob/main/DATA_LICENSE.md" target="_blank" rel="noopener noreferrer" className="text-emerald-300 hover:underline">data licence and attribution notes</a> explain the applicable share-alike terms for redistribution of databases.</p>
    </section>

    <section>
      <h2 className="text-xl font-semibold text-white mb-3">Recent IPL seasons</h2>
      <p>The current analysis data pipeline loads mapped IPL player-match records for the 2024, 2025 and 2026 seasons. Available batting fields include runs, balls faced, fours, sixes and dismissals. Available bowling fields include wickets, runs conceded, balls bowled and maidens. Derived measures include batting average, strike rate, bowling average, overs and economy.</p>
      <p className="mt-3">Not every player necessarily has complete records for every season or every statistic. A missing record means the database does not currently have a mapped recent IPL record for that player; it should not be interpreted as zero performance.</p>
    </section>

    <section>
      <h2 className="text-xl font-semibold text-white mb-3">How missing recent IPL data is handled</h2>
      <p>For MEGA mode, recent IPL performance is the primary evidence. When a player has fewer than five IPL appearances in the available three-season window, recent international T20 or relevant ODI performance may be considered as a fallback. If reliable evidence is unavailable, the analysis is expected to acknowledge uncertainty rather than invent statistics.</p>
    </section>

    <section>
      <h2 className="text-xl font-semibold text-white mb-3">Data limitations</h2>
      <p>The dataset is intended for a game feature, not as a live official score service or a complete statistical archive. Coverage, player-name mappings and derived calculations may contain gaps or errors. Users should verify important cricket statistics against authoritative sources. SS AUCTION is independent and is not affiliated with or endorsed by the IPL, BCCI or Cricsheet.</p>
      <p className="mt-3">See <Link to="/ai-analysis" className="text-emerald-300 hover:underline">How AI Team Analysis Works</Link> for the ranking process, or the <Link to="/privacy" className="text-emerald-300 hover:underline">Privacy Policy</Link> for information about data use.</p>
    </section>
  </PublicInfoLayout>
);

export default CricketStatsPage;
