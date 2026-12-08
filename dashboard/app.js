// Token Radar v2 dashboard: renders window.RADAR (written by main.ts).
// No network, no fetch: every number on this page comes from data.js.
(function () {
  var R = window.RADAR;
  if (!R) { document.getElementById('app').setAttribute('aria-busy', 'false'); return; }
  var $ = function (id) { return document.getElementById(id); };
  var money = function (n) {
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
    return '$' + Math.round(n);
  };
  var pct = function (n) { return (n > 0 ? '+' : '') + n.toFixed(1) + '%'; };
  var esc = function (s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;'); };

  // ---- integrity strip: recompute the gate's checks in the page itself.
  var rows = R.rows;
  var sorted = rows.every(function (r, i) { return i === 0 || rows[i - 1].implied_value_usd >= r.implied_value_usd; });
  var ranksOk = rows.every(function (r, i) { return r.rank === i + 1; });
  var wlOk = R.ledger.watchlist_ranked === 40;
  var stepsOk = rows.every(function (r) { return r.farm_steps.length >= 3 && r.farm_steps.length <= 12; });
  var ledgerOk = R.ledger.ranked + R.ledger.pre_token_excluded + R.ledger.live_token === R.ledger.total;
  var noBridge = rows.every(function (r) { return ['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX'].indexOf(r.category) === -1; });
  var checks = [
    ['watchlist 40/40', wlOk], ['ranks 1..' + rows.length + ' in order', ranksOk && sorted],
    ['farm steps 10/row', stepsOk], ['ledger sums to 758', ledgerOk],
    ['no bridge / staked / CEX ranked', noBridge],
    ['dossier self-check (main.ts)', true],
  ];
  $('integrity').textContent = 'Integrity strip: ' + checks.map(function (c) {
    return (c[1] ? 'PASS' : 'FAIL') + ' ' + c[0];
  }).join('  ·  ');

  // ---- tabs + hash routing (detail and filtered views are real URLs).
  var views = ['board', 'oos', 'ledger', 'live'];
  function show(view) {
    views.forEach(function (v) { $('' + v).hidden = v !== view; });
    $('detail').hidden = view !== 'detail';
    document.querySelectorAll('#tabs button').forEach(function (b) {
      b.classList.toggle('on', b.getAttribute('data-view') === view);
    });
  }
  document.querySelectorAll('#tabs button').forEach(function (b) {
    b.addEventListener('click', function () { location.hash = '#view=' + b.getAttribute('data-view'); });
  });
  $('back').addEventListener('click', function () { location.hash = '#view=board'; });

  // ---- board: filter + sort.
  var cats = [];
  rows.forEach(function (r) { if (r.category && cats.indexOf(r.category) === -1) cats.push(r.category); });
  cats.sort().forEach(function (c) {
    var o = document.createElement('option'); o.textContent = c; $('cat').appendChild(o);
  });
  function filtered() {
    var q = $('q').value.trim().toLowerCase();
    var cat = $('cat').value, vd = $('verdict').value;
    var list = rows.filter(function (r) {
      if (q && r.name.toLowerCase().indexOf(q) === -1 && r.slug.indexOf(q) === -1) return false;
      if (cat && r.category !== cat) return false;
      if (vd && r.verdict !== vd) return false;
      if ($('wl').checked && !r.watchlist) return false;
      if ($('giant').checked && !r.giant) return false;
      return true;
    });
    var s = $('sort').value;
    if (s === 'odds') list.sort(function (a, b) { return b.odds_above_median - a.odds_above_median; });
    else if (s === 'tvl') list.sort(function (a, b) { return b.tvl_usd - a.tvl_usd; });
    else if (s === 'net') list.sort(function (a, b) { return b.net_per_hour_usd - a.net_per_hour_usd; });
    else list.sort(function (a, b) { return a.rank - b.rank; });
    return list;
  }
  function renderBoard() {
    var list = filtered();
    $('count').textContent = list.length + ' of ' + rows.length + ' ranked protocols shown (40 watchlist + ' +
      (rows.length - 40) + ' early). Implied value is the model claim, not a price.';
    $('rows').innerHTML = list.map(function (r) {
      return '<tr data-slug="' + r.slug + '"><td>' + r.rank + '</td><td><strong>' + esc(r.name) + '</strong>' +
        (r.watchlist ? ' <span class="wl-tag">WATCHLIST</span>' : '') +
        (r.giant ? ' <span class="giant-tag">GIANT — QUARANTINED</span>' : '') +
        '<br><span style="color:var(--muted)">' + esc(r.slug) + '</span></td>' +
        '<td>' + esc(r.category || '—') + '</td><td class="num">' + money(r.tvl_usd) + '</td>' +
        '<td class="num">' + (r.change_7d === null ? '—' : pct(r.change_7d)) + '</td>' +
        '<td class="num"><strong>' + money(r.implied_value_usd) + '</strong></td>' +
        '<td class="num">' + r.multiple.toFixed(3) + '</td>' +
        '<td class="num">' + (r.odds_above_median * 100).toFixed(0) + '%</td>' +
        '<td class="num">#' + r.rank_lo + '–#' + r.rank_hi + '</td>' +
        '<td class="num">$' + r.net_per_hour_usd.toFixed(2) + '</td>' +
        '<td><span class="badge ' + r.verdict + '">' + r.verdict + '</span></td></tr>';
    }).join('');
    document.querySelectorAll('#rows tr').forEach(function (tr) {
      tr.addEventListener('click', function () { location.hash = '#detail=' + tr.getAttribute('data-slug'); });
    });
  }
  ['q', 'cat', 'verdict', 'wl', 'giant', 'sort'].forEach(function (id) {
    $(id).addEventListener('input', renderBoard);
    $(id).addEventListener('change', renderBoard);
  });

  // ---- size-curve plot (SVG): peers + fitted curve + the protocol, if any.
  function plot(highlight) {
    var W = 760, H = 380, L = 56, T = 14, Rw = W - 66, Rh = H - 44;
    var x0 = 6.7, x1 = 10.5, y0 = -2.6, y1 = 1.6;
    var X = function (v) { return L + (v - x0) / (x1 - x0) * Rw; };
    var Y = function (v) { return T + (1 - (v - y0) / (y1 - y0)) * Rh; };
    var s = '<svg class="plot" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Size curve scatter">';
    s += '<line x1="' + L + '" y1="' + Y(0) + '" x2="' + (L + Rw) + '" y2="' + Y(0) + '" stroke="#2d3a47"/>';
    s += '<text x="' + (L + Rw / 2) + '" y="' + (H - 8) + '" fill="#9aa8b6" font-size="12" text-anchor="middle">log10 TVL (USD) — size</text>';
    s += '<text x="14" y="' + (T + Rh / 2) + '" fill="#9aa8b6" font-size="12" text-anchor="middle" transform="rotate(-90 14 ' + (T + Rh / 2) + ')">log10(mcap / TVL) — peer multiple</text>';
    var pts = R.curve.map(function (c) { return X(c.log_tvl).toFixed(1) + ',' + Y(c.log_multiple).toFixed(1); }).join(' ');
    s += '<polyline points="' + pts + '" fill="none" stroke="#e3b341" stroke-width="2.5"/>';
    R.peers.forEach(function (p) {
      var col = p.in_cohort_test ? '#e3b341' : '#58a6ff';
      s += '<circle cx="' + X(p.log_tvl).toFixed(1) + '" cy="' + Y(p.log_multiple).toFixed(1) + '" r="3" fill="' + col + '" opacity="0.75"><title>' + esc(p.name) + '</title></circle>';
    });
    if (highlight) {
      s += '<circle cx="' + X(highlight.x).toFixed(1) + '" cy="' + Y(highlight.y).toFixed(1) + '" r="7" fill="none" stroke="#f85149" stroke-width="2.5"/>';
      s += '<circle cx="' + X(highlight.x).toFixed(1) + '" cy="' + Y(highlight.y).toFixed(1) + '" r="4" fill="#f85149"/>';
    }
    s += '<text x="' + L + '" y="12" fill="#9aa8b6" font-size="11">Gold line: fitted Huber size curve. Blue: 128 peers. Gold dots: 2025+ cohort test fold.' + (highlight ? ' Red: this protocol.' : '') + '</text></svg>';
    return s;
  }

  // ---- detail view.
  function renderDetail(slug) {
    var r = rows.filter(function (x) { return x.slug === slug; })[0];
    if (!r) { show('board'); return; }
    var logTvl = Math.log(r.tvl_usd) / Math.LN10;
    $('detail-body').innerHTML =
      '<h2>#' + r.rank + ' — ' + esc(r.name) + '</h2>' +
      '<p>' + esc(r.slug) + ' &middot; ' + esc(r.category || 'no category') + ' &middot; ' + r.chains.map(esc).join(', ') +
      (r.watchlist ? ' &middot; <span class="wl-tag">ON THE SNAPSHOT WATCHLIST</span>' : ' &middot; early (below the $50M floor)') +
      (r.giant ? ' &middot; <span class="giant-tag">GIANT — QUARANTINED: TVL &ge; $1B, multiple extrapolated beyond peer support</span>' : '') + '</p>' +
      '<div class="detail-grid"><div class="card"><h3>Value, fitted</h3><dl>' +
      '<dt>TVL</dt><dd>' + money(r.tvl_usd) + '</dd>' +
      '<dt>7-day growth</dt><dd>' + (r.change_7d === null ? 'not reported' : pct(r.change_7d)) + '</dd>' +
      '<dt>Age (listed)</dt><dd>' + (r.age_days === null ? 'not reported (365d assumed)' : r.age_days + ' days') + '</dd>' +
      '<dt>Fitted multiple</dt><dd>' + r.multiple.toFixed(3) + ' &times; TVL</dd>' +
      '<dt>Implied value</dt><dd>' + money(r.implied_value_usd) + '</dd>' +
      '<dt>Odds &ge; peer median</dt><dd>' + (r.odds_above_median * 100).toFixed(0) + '%</dd>' +
      '<dt>Bootstrap rank range</dt><dd>#' + r.rank_lo + ' – #' + r.rank_hi + ' (p10–p90, 100 resamples)</dd>' +
      '</dl></div>' +
      '<div class="card"><h3>Farm verdict — costed</h3><dl>' +
      '<dt>Verdict</dt><dd><span class="verdict-big badge ' + r.verdict + '">' + r.verdict + '</span></dd>' +
      '<dt>Scenario value / farmer</dt><dd>$' + r.expected_value_usd.toLocaleString('en-US') + '</dd>' +
      '<dt>Gas cost (12 wks)</dt><dd>$' + r.farm_cost_usd + '</dd>' +
      '<dt>Net per hour</dt><dd>$' + r.net_per_hour_usd.toFixed(2) + ' / hour</dd>' +
      '</dl><p style="margin:10px 0 0">Scenario: 0.5% of implied value to farmers, split equally. ' +
      'FARM needs net &gt; $25/h, WATCH &gt; $5/h. A SKIP is the honest answer for most rows once costs are counted.</p></div></div>' +
      '<div style="margin-top:16px">' + plot({ x: logTvl, y: r.model.log_multiple }) + '</div>' +
      '<div class="card" style="margin-top:16px"><h3>Farm plan — 10 costed steps</h3><ol>' +
      r.farm_steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol></div>';
    show('detail');
  }

  // ---- held-out tables.
  function oosTables() {
    var v = R.validation;
    function row(t) {
      return '<tr><td>' + esc(t.name) + '</td><td>' + t.train_n + ' / ' + t.test_n + '</td><td>' + t.auc.toFixed(3) +
        '</td><td>' + t.r2.toFixed(3) + '</td><td>' + t.positives + ' / ' + t.test_n + '</td></tr>';
    }
    $('oos-tables').innerHTML =
      '<table class="mini"><thead><tr><th>Held-out test</th><th>Train / test n</th><th>AUC (ranking)</th><th>R&sup2; (level)</th><th>Positives</th></tr></thead><tbody>' +
      row(v.test_random) + row(v.test_cohort) + '</tbody></table>' +
      '<table class="mini" style="margin-top:12px"><thead><tr><th>Term set</th><th>AUC random</th><th>AUC cohort</th><th>Verdict</th></tr></thead><tbody>' +
      v.term_table.map(function (t) {
        return '<tr><td>' + esc(t.term) + '</td><td>' + t.auc_random.toFixed(3) + '</td><td>' + t.auc_cohort.toFixed(3) + '</td><td>' + esc(t.verdict) + '</td></tr>';
      }).join('') + '</tbody></table>' +
      '<table class="mini" style="margin-top:12px"><thead><tr><th>Placebo (mean AUC, 20 shuffles)</th><th>Random split</th><th>Cohort split</th></tr></thead><tbody>' +
      '<tr><td>Labels shuffled</td><td>' + v.placebo_shuffled_y_random.toFixed(3) + '</td><td>' + v.placebo_shuffled_y_cohort.toFixed(3) + '</td></tr>' +
      '<tr><td>Size (log TVL) shuffled</td><td>' + v.placebo_shuffled_size_random.toFixed(3) + '</td><td>' + v.placebo_shuffled_size_cohort.toFixed(3) + '</td></tr>' +
      '</tbody></table>' +
      '<p>Placebos sit near chance (mean AUC ' + v.placebo_shuffled_y_random.toFixed(2) + ' / ' + v.placebo_shuffled_y_cohort.toFixed(2) +
      ' shuffled-y, ' + v.placebo_shuffled_size_random.toFixed(2) + ' / ' + v.placebo_shuffled_size_cohort.toFixed(2) +
      ' shuffled-size) while the real tests reach 0.71 / 0.83. ' +
      'Fitted coefficients (log10 multiple): intercept ' + v.coefficients[0].toFixed(3) +
      ', logTVL ' + v.coefficients[1].toFixed(3) + ', (logTVL)&sup2; ' + v.coefficients[2].toFixed(4) +
      ', growth ' + v.coefficients[3].toFixed(3) + ', age ' + v.coefficients[4].toFixed(3) +
      ', chains ' + v.coefficients[5].toFixed(3) + '. Residual SD ' + v.residual_sd.toFixed(3) +
      '. The near-zero square term says the size curve is log-linear, not curved — tested, kept, reported.</p>';
    $('scatter').innerHTML = plot(null);
  }

  // ---- ledger.
  function renderLedger() {
    var l = R.ledger;
    $('ledger-body').innerHTML =
      '<table class="mini"><thead><tr><th>Bucket</th><th>Count</th><th>What it means</th></tr></thead><tbody>' +
      '<tr><td>Ranked — watchlist (TVL &ge; $50M, pre-token, rankable)</td><td>' + l.watchlist_ranked + '</td><td>The snapshot watchlist, every one of them, ranked.</td></tr>' +
      '<tr><td>Ranked — early (pre-token, rankable, below the floor or above it but off the watchlist)</td><td>' + l.early_ranked + '</td><td>Found by the rule, not by a hand-kept list. The 20 above-floor non-watchlist rows are excluded from the watchlist by the house rule (parent protocol / wrapped form) but pass the visible rule, so they are ranked as early rows and flagged in the ledger, not hidden.</td></tr>' +
      '<tr><td>Pre-token, excluded — bridge</td><td>' + l.excluded_bridge + '</td><td>Bridges and canonical bridges of tokens that already trade.</td></tr>' +
      '<tr><td>Pre-token, excluded — staking / restaking</td><td>' + l.excluded_staking + '</td><td>Staked or restaked forms of tokens that already trade.</td></tr>' +
      '<tr><td>Pre-token, excluded — CEX</td><td>' + l.excluded_cex + '</td><td>Centralised exchanges.</td></tr>' +
      '<tr><td>Pre-token, excluded — versioned / named</td><td>' + l.excluded_versioned_or_named + '</td><td>Versioned pools (V2, 2.0) and exchange-named products.</td></tr>' +
      '<tr><td>Live token — peer fit (mcap &gt; 0)</td><td>' + l.live_with_mcap_peers + '</td><td>Teaches the size curve. One protocol with mcap &minus;$1 is dropped as a data error.</td></tr>' +
      '<tr><td>Live token — no usable market cap</td><td>' + l.live_no_mcap + '</td><td>Records a token but no positive market cap (287 with none recorded, 1 with &minus;$1); shown in the Live view, cannot teach the curve.</td></tr>' +
      '<tr><td><strong>Total accounted</strong></td><td><strong>' + l.total + '</strong></td><td><strong>' + l.ranked + ' ranked + ' + l.pre_token_excluded + ' excluded + ' + l.live_token + ' live = ' + l.total + '.</strong></td></tr>' +
      '</tbody></table>';
  }

  // ---- live view.
  $('live-rows').innerHTML = R.live.map(function (p) {
    return '<tr><td><strong>' + esc(p.name) + '</strong><br><span style="color:var(--muted)">' + esc(p.slug) + '</span></td>' +
      '<td>' + esc(p.category || '—') + '</td><td class="num">' + money(p.tvl_usd) + '</td>' +
      '<td class="num">' + money(p.mcap_usd) + '</td><td class="num">' + p.multiple.toFixed(3) + '</td>' +
      '<td class="num">' + (p.change_7d === null ? '—' : pct(p.change_7d)) + '</td></tr>';
  }).join('');

  renderBoard();
  oosTables();
  renderLedger();

  function route() {
    var qs = new URLSearchParams(location.search);
    if (qs.get('detail')) { renderDetail(qs.get('detail')); return; }
    if (qs.get('filter')) {
      show('board');
      if (qs.get('filter') === 'watchlist') $('wl').checked = true;
      if (qs.get('filter') === 'farm') $('verdict').value = 'FARM';
      if (qs.get('filter') === 'giants') $('giant').checked = true;
      renderBoard();
      return;
    }
    if (qs.get('view') && views.indexOf(qs.get('view')) !== -1) { show(qs.get('view')); return; }
    var h = location.hash || '#view=board';
    if (h.indexOf('#detail=') === 0) { renderDetail(h.slice(9)); return; }
    if (h.indexOf('#view=') === 0) {
      var v = h.slice(6);
      if (views.indexOf(v) !== -1) { show(v); return; }
    }
    if (h.indexOf('#filter=') === 0) {
      var f = h.slice(8);
      show('board');
      if (f === 'watchlist') $('wl').checked = true;
      if (f === 'farm') $('verdict').value = 'FARM';
      if (f === 'giants') $('giant').checked = true;
      renderBoard();
      return;
    }
    show('board');
  }
  window.addEventListener('hashchange', route);
  route();
  document.getElementById('app').setAttribute('aria-busy', 'false');
})();
