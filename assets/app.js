/* Energiedashboard — router, charts, theming.
 * Data wordt ingebakken in index.html als <script type="application/json" id="data">.
 */
(function () {
  'use strict';

  // ── Bootstrap ───────────────────────────────────────────────────────────────
  const ONLINE_API_ROOT =
    'https://vzzuujrqmgancqkjfbxi.supabase.co/functions/v1/ebys';
  let DATA;
  let onlineAuthorization = sessionStorage.getItem('ebys-authorization') || '';

  function isOnlineWebApp() {
    return location.hostname === 'energie.ebys.nl'
      || location.hostname === 'sybe86-ctrl.github.io'
      || (
        location.hostname.endsWith('.supabase.co')
        && !location.pathname.includes('/functions/v1/')
      );
  }

  function dashboardApiUrl() {
    if (isOnlineWebApp()) return ONLINE_API_ROOT + '/api/dashboard';
    const marker = '/functions/v1/';
    const index = location.pathname.indexOf(marker);
    if (index === -1) return '/api/dashboard';
    const functionRoot = location.pathname
      .slice(0, index + marker.length)
      + location.pathname.slice(index + marker.length).split('/')[0];
    return functionRoot + '/api/dashboard';
  }

  function protectedDocumentUrl(sourcePath) {
    if (isOnlineWebApp()) {
      const filename = String(sourcePath).split(/[\\/]/).pop();
      return ONLINE_API_ROOT + '/documents/' + encodeURIComponent(filename);
    }
    const marker = '/functions/v1/';
    const index = location.pathname.indexOf(marker);
    if (index === -1) return '../' + encodeURI(sourcePath);
    const functionRoot = location.pathname
      .slice(0, index + marker.length)
      + location.pathname.slice(index + marker.length).split('/')[0];
    const filename = String(sourcePath).split(/[\\/]/).pop();
    return functionRoot + '/documents/' + encodeURIComponent(filename);
  }

  function askForOnlineLogin() {
    const username = window.prompt('EBYS gebruikersnaam', 'ebys');
    if (username === null) return false;
    const password = window.prompt('EBYS wachtwoord');
    if (password === null) return false;
    onlineAuthorization = 'Basic ' + btoa(username + ':' + password);
    sessionStorage.setItem('ebys-authorization', onlineAuthorization);
    return true;
  }

  async function fetchDashboardData() {
    const headers = { Accept: 'application/json' };
    if (isOnlineWebApp() && onlineAuthorization) {
      headers.Authorization = onlineAuthorization;
    }
    return fetch(dashboardApiUrl(), {
      headers,
      cache: 'no-store',
    });
  }

  async function loadDashboardData() {
    try {
      if (isOnlineWebApp() && !onlineAuthorization && !askForOnlineLogin()) {
        throw new Error('EBYS-login geannuleerd');
      }
      let response = await fetchDashboardData();
      if (response.status === 401 && isOnlineWebApp() && askForOnlineLogin()) {
        response = await fetchDashboardData();
      }
      if (response.ok) return await response.json();
      if (response.status === 401 && isOnlineWebApp()) {
        sessionStorage.removeItem('ebys-authorization');
        throw new Error('Ongeldige EBYS-inloggegevens');
      }
    } catch (error) {
      console.info('Dashboard-API niet beschikbaar; gebruik lokale data.', error);
    }

    const dataEl = document.getElementById('data');
    if (!dataEl) throw new Error('Geen API-data en geen lokale dashboarddata');
    return JSON.parse(dataEl.textContent);
  }

  // ── Theme ───────────────────────────────────────────────────────────────────
  const THEME_KEY = 'edb-theme';
  function applyTheme(theme) {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem(THEME_KEY, theme);
    scheduleRenderAll();
  }
  function initTheme() {
    const saved = localStorage.getItem(THEME_KEY) || 'dark';
    document.documentElement.dataset.theme = saved;
    document.getElementById('theme-toggle')?.addEventListener('click', () =>
      applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark')
    );
  }

  // ── Routing ─────────────────────────────────────────────────────────────────
  const ROUTE_KEY = 'edb-page';
  function showPage(id) {
    if (!document.getElementById(id)) {
      id = 'page-overzicht';
      localStorage.setItem(ROUTE_KEY, id);
    }
    document.querySelectorAll('.page').forEach(p => p.classList.toggle('active', p.id === id));
    document.querySelectorAll('.nav-item').forEach(n => n.classList.toggle('active', n.dataset.page === id));
    localStorage.setItem(ROUTE_KEY, id);
    scheduleRenderAll();
  }
  function initRouter() {
    document.querySelectorAll('.nav-item').forEach(n => n.addEventListener('click', () => showPage(n.dataset.page)));
    const saved = localStorage.getItem(ROUTE_KEY);
    showPage(saved && document.getElementById(saved) ? saved : 'page-overzicht');
  }

  // ── ECharts ─────────────────────────────────────────────────────────────────
  const _charts = new Map();
  function getChart(id) {
    if (!_charts.has(id)) {
      const el = document.getElementById(id);
      if (!el) return null;
      _charts.set(id, echarts.init(el, null, { renderer: 'canvas' }));
    }
    return _charts.get(id);
  }

  function css(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }
  function C() {
    return {
      stroom: css('--c-stroom'), stroomSoft: css('--c-stroom-soft'),
      terug: css('--c-terug'),   terugSoft: css('--c-terug-soft'),
      gas: css('--c-gas'),       gasSoft: css('--c-gas-soft'),
      kosten: css('--c-kosten'), kostenSoft: css('--c-kosten-soft'),
      fg0: css('--fg-0'), fg1: css('--fg-1'), fg2: css('--fg-2'),
      border: css('--border'),   bg1: css('--bg-1'), bg2: css('--bg-2'),
    };
  }

  let _renderTimer = null;
  function scheduleRenderAll() {
    if (_renderTimer) clearTimeout(_renderTimer);
    _renderTimer = setTimeout(() => {
      try {
        renderOverzicht();
        renderJaarOpJaar();
        renderKostenPage();
        renderWeerPage();
        renderLogboekPage();
        // Alleen zichtbare charts resizen (anders blijft het renderer-proces hangen
        // op canvases van inactieve pagina's — kost CPU én blokkeert screenshots).
        _charts.forEach((c, id) => {
          const el = document.getElementById(id);
          if (el && el.offsetParent !== null) c.resize();
        });
      } catch (err) {
        console.error('Renderfout energiedashboard', err);
        const page = document.getElementById('page-overzicht');
        if (page) page.classList.add('active');
      }
    }, 30);
  }

  // ── Formatters ───────────────────────────────────────────────────────────────
  function nl(n, dec = 0) {
    if (n == null || isNaN(n)) return '–';
    return n.toLocaleString('nl-NL', { minimumFractionDigits: dec, maximumFractionDigits: dec });
  }
  function nlEur(n) {
    if (n == null || isNaN(n)) return '–';
    return '€ ' + n.toLocaleString('nl-NL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function set(id, v) { const el = document.getElementById(id); if (el) el.textContent = v; }
  function setHTML(id, v) { const el = document.getElementById(id); if (el) el.innerHTML = v; }

  // ── Overzicht ────────────────────────────────────────────────────────────────
  function renderOverzicht() {
    const o = DATA.overzicht;
    if (!o) return;
    const c = C();

    // Periode-label
    set('overzicht-periode', o.periode_label);
    set('mv-huidig-jaar', o.maand_vergelijk?.jaar);
    set('mv-vorig-jaar',  o.maand_vergelijk?.vorig_jaar);

    // KPI's
    renderKpi('kpi-stroom', o.stroom, 'kWh', false, c.stroom, c.stroomSoft);
    renderKpi('kpi-terug', o.teruglevering, 'kWh', true, c.terug, c.terugSoft);
    renderKpi('kpi-gas', o.gas, 'm³', false, c.gas, c.gasSoft, 1);
    renderKosten('kpi-kosten', o.kosten, c.kosten, c.kostenSoft);

    // 4 losse mini-line charts: huidig solid + vorig dashed grijs + lopende maand transparant
    const dag = o.dag_van_maand;
    const dagen = o.dagen_in_maand;
    drawMaandLine('chart-mv-stroom',  o.maand_vergelijk?.huidig?.stroom,        o.maand_vergelijk?.vorig?.stroom,        c.stroom, 'kWh',  c, dag, dagen);
    drawMaandLine('chart-mv-terug',   o.maand_vergelijk?.huidig?.teruglevering, o.maand_vergelijk?.vorig?.teruglevering, c.terug,  'kWh',  c, dag, dagen);
    drawMaandLine('chart-mv-gas',     o.maand_vergelijk?.huidig?.gas,           o.maand_vergelijk?.vorig?.gas,           c.gas,    'm³',   c, dag, dagen, 1);
    drawMaandLine('chart-mv-kosten',  o.kosten?.spark?.huidig_jaar,             o.kosten?.spark?.vorig_jaar,             c.kosten, '€',    c, dag, dagen, 0, true);
  }

  // ── Maand-vergelijkingschart per type — schoon, geen overlapping bars ────────
  function drawMaandLine(id, huidig, vorig, kleur, eenheid, c, dagVanMaand, dagenInMaand, decimals = 0, isEuro = false) {
    const chart = getChart(id);
    if (!chart) return;
    const labels = ['jan','feb','mrt','apr','mei','jun','jul','aug','sep','okt','nov','dec'];
    huidig = huidig ?? [];
    vorig  = vorig  ?? [];

    // Bepaal welke index de lopende maand is — dat is de laatste niet-null in huidig
    let lopendeIdx = -1;
    for (let i = huidig.length - 1; i >= 0; i--) {
      if (huidig[i] != null) { lopendeIdx = i; break; }
    }
    const lopendIsPrognose = dagVanMaand && dagenInMaand && dagVanMaand < dagenInMaand;

    // Splitsing: solid tot vóór lopende maand, transparant op lopende-maand-punt
    const huidigSolid    = huidig.map((v, i) => (lopendIsPrognose && i === lopendeIdx) ? null : v);
    const huidigPrognose = huidig.map((v, i) => (lopendIsPrognose && (i === lopendeIdx || i === lopendeIdx - 1)) ? v : null);

    const fmt = (v) => v == null ? '–' : (isEuro ? '€ ' + nl(v, 2) : nl(v, decimals) + ' ' + eenheid);

    chart.setOption({
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'axis', backgroundColor: c.bg1, borderColor: c.border,
        textStyle: { color: c.fg0, fontSize: 12 },
        formatter: params => {
          const maand = params[0]?.axisValue;
          const idx = labels.indexOf(maand);
          const isLopend = lopendIsPrognose && idx === lopendeIdx;
          const huidigVal = huidig[idx];
          const vorigVal  = vorig[idx];
          const tag = isLopend ? ' <span style="color:var(--fg-2);font-size:10px">(prognose)</span>' : '';
          return `<b>${maand}</b>${tag}<br>
            <span style="color:${kleur}">●</span> dit jaar: <b>${fmt(huidigVal)}</b><br>
            <span style="color:${c.fg2}">●</span> vorig jaar: <b>${fmt(vorigVal)}</b>`;
        },
      },
      grid: { left: 44, right: 12, top: 12, bottom: 24 },
      xAxis: { type: 'category', data: labels,
               axisLine: { lineStyle: { color: c.border } },
               axisTick: { show: false },
               axisLabel: { color: c.fg2, fontSize: 11 } },
      yAxis: { type: 'value',
               axisLine: { show: false }, axisTick: { show: false },
               splitLine: { lineStyle: { color: c.border, type: 'dashed' } },
               axisLabel: { color: c.fg2, fontSize: 11,
                            formatter: v => isEuro ? '€' + v : nl(v, 0) } },
      series: [
        // Vorig jaar — dunne grijze gestippelde referentielijn (geen area, geen markers)
        { name: 'vorig', type: 'line', data: vorig,
          smooth: true, symbol: 'none', connectNulls: true,
          lineStyle: { color: c.fg2, width: 1, type: 'dashed', opacity: 0.6 },
          z: 1 },
        // Huidig jaar — afgesloten maanden: vol, kleurig
        { name: 'huidig', type: 'line', data: huidigSolid,
          smooth: true, symbol: 'circle', symbolSize: 6,
          connectNulls: false,
          lineStyle: { color: kleur, width: 2.5 },
          itemStyle: { color: kleur },
          areaStyle: { color: { type: 'linear', x: 0, y: 0, x2: 0, y2: 1,
            colorStops: [{ offset: 0, color: kleur + '33' }, { offset: 1, color: kleur + '00' }] } },
          z: 3 },
        // Lopende maand — transparant/dashed segment vanaf vorige maand naar prognose
        { name: 'prognose', type: 'line', data: huidigPrognose,
          smooth: true, symbol: 'circle', symbolSize: 8,
          connectNulls: false,
          lineStyle: { color: kleur, width: 2, type: 'dashed', opacity: 0.5 },
          itemStyle: { color: kleur, opacity: 0.5,
                       borderColor: kleur, borderWidth: 2 },
          z: 2 },
      ],
      animationDuration: 400,
    });
  }

  function renderKpi(cardId, kpi, eenheid, hoogIsGoed, kleur, kleurSoft, decimals = 0) {
    const card = document.getElementById(cardId);
    if (!card || !kpi) return;
    const c = C();
    const lopend = kpi.dag_van_maand && kpi.dag_van_maand < kpi.dagen_in_maand;

    // Hoofdgetal: prognose voor lopende maand, anders gewoon de waarde
    const hoofdgetal = kpi.prognose ?? kpi.waarde_tot_nu;
    card.querySelector('.kpi-value').textContent = nl(hoofdgetal, decimals);
    card.querySelector('.kpi-unit').textContent = eenheid;

    // Sub-tekst: alleen labelen WAT het is, geen halve-maand getal
    const sub = card.querySelector('.kpi-sub');
    if (sub) {
      sub.textContent = lopend ? 'verwacht voor deze maand' : 'eindstand';
    }

    // Delta-pijltjes verwijderd (misleidend door seizoenseffect)
    const deltaEl = card.querySelector('.kpi-delta');
    if (deltaEl) {
      // Toon alleen vergelijking als de lopende maand klaar is, óf voor afgesloten maanden
      if (!lopend && kpi.vorig_jaar_volledig != null) {
        const diff = hoofdgetal - kpi.vorig_jaar_volledig;
        const sign = diff > 0 ? '+' : '';
        deltaEl.textContent = `${sign}${nl(diff, decimals)} ${eenheid} t.o.v. zelfde maand vorig jaar`;
        deltaEl.className = 'kpi-delta neutral';
      } else {
        deltaEl.textContent = '';
        deltaEl.className = 'kpi-delta';
      }
    }

    drawSpark(`spark-${cardId}`, kpi.spark, kleur, c, lopend);
  }

  function renderKosten(cardId, kpi, kleur, kleurSoft) {
    const card = document.getElementById(cardId);
    if (!card || !kpi) return;
    const c = C();
    const lopend = kpi.dag_van_maand && kpi.dag_van_maand < kpi.dagen_in_maand;

    card.querySelector('.kpi-value').textContent = nlEur(kpi.prognose);
    card.querySelector('.kpi-unit').textContent = '';

    const sub = card.querySelector('.kpi-sub');
    if (sub) sub.textContent = lopend ? 'verwacht voor deze maand' : 'eindstand';

    const deltaEl = card.querySelector('.kpi-delta');
    if (deltaEl) {
      if (!lopend && kpi.vorig_jaar_volledig != null) {
        const diff = kpi.prognose - kpi.vorig_jaar_volledig;
        const sign = diff > 0 ? '+' : '';
        deltaEl.textContent = `${sign}${nlEur(diff)} t.o.v. zelfde maand vorig jaar`;
        deltaEl.className = 'kpi-delta neutral';
      } else {
        deltaEl.textContent = '';
        deltaEl.className = 'kpi-delta';
      }
    }

    drawSpark(`spark-${cardId}`, kpi.spark, kleur, c, lopend);
  }

  function drawSpark(id, sparkData, kleur, c, lopend = false) {
    const chart = getChart(id);
    if (!chart || !sparkData) return;

    const huidig = sparkData.huidig_jaar ?? [];
    const vorig  = sparkData.vorig_jaar  ?? [];
    const labels = sparkData.labels ?? [];

    // Splits huidig in solid (afgesloten) en transparant (lopende maand prognose)
    let lopendeIdx = -1;
    for (let i = huidig.length - 1; i >= 0; i--) {
      if (huidig[i] != null) { lopendeIdx = i; break; }
    }
    const huidigSolid    = huidig.map((v, i) => (lopend && i === lopendeIdx) ? null : v);
    const huidigPrognose = huidig.map((v, i) => (lopend && (i === lopendeIdx || i === lopendeIdx - 1)) ? v : null);

    chart.setOption({
      backgroundColor: 'transparent',
      grid: { left: 0, right: 0, top: 4, bottom: 0 },
      xAxis: { type: 'category', show: false, data: labels },
      yAxis: { type: 'value', show: false },
      series: [
        { type: 'line', data: vorig, smooth: true, symbol: 'none',
          connectNulls: true,
          lineStyle: { color: c.fg2, width: 1, type: 'dashed', opacity: 0.5 }, z: 1 },
        { type: 'line', data: huidigSolid, smooth: true, symbol: 'none',
          connectNulls: false,
          lineStyle: { color: kleur, width: 2 },
          areaStyle: { color: { type: 'linear', x: 0, y: 0, x2: 0, y2: 1,
            colorStops: [{ offset: 0, color: kleur + '55' }, { offset: 1, color: kleur + '00' }] } }, z: 3 },
        { type: 'line', data: huidigPrognose, smooth: true, symbol: 'none',
          connectNulls: false,
          lineStyle: { color: kleur, width: 1.5, type: 'dashed', opacity: 0.55 }, z: 2 },
      ],
      animationDuration: 300,
    });
  }

  // ── Jaar-op-jaar (Coolblue-stijl) ────────────────────────────────────────────
  let _jojEenheid = 'energie'; // 'energie' | 'kosten'

  function renderJaarOpJaar() {
    const joj = DATA.jaaropjaar;
    if (!joj || !document.getElementById('page-jaaropjaar')?.classList.contains('active')) return;

    // Bind toggle-knoppen één keer
    const toggle = document.querySelector('.joj-eenheid-toggle');
    if (toggle && !toggle.dataset.bound) {
      toggle.dataset.bound = '1';
      toggle.querySelectorAll('button').forEach(btn => {
        btn.addEventListener('click', () => {
          toggle.querySelectorAll('button').forEach(b => b.classList.remove('toggle-active'));
          btn.classList.add('toggle-active');
          _jojEenheid = btn.dataset.eenheid;
          _renderJojBlokken();
          set('joj-eenheid-uitleg', _jojEenheid === 'kosten'
            ? 'Werkelijke kosten o.b.v. jaarrekeningen Pure Energie + Coolblue-tarieven.'
            : 'Werkelijk verbruik per jaar — vergelijkbaar tussen jaren met saldering.');
        });
      });
    }

    _renderJojBlokken();
  }

  function _renderJojBlokken() {
    const joj = DATA.jaaropjaar;
    const km  = DATA.kosten_maanden ?? [];
    const container = document.getElementById('joj-blokken-container');
    if (!container) return;
    container.innerHTML = '';

    // Aggregeer per jaar
    const perJaar = {};
    joj.jaren.forEach(j => {
      const serie = joj.series[j];
      const stroom = (serie.stroom        || []).reduce((a,v) => a + (v ?? 0), 0);
      const terug  = (serie.teruglevering || []).reduce((a,v) => a + (v ?? 0), 0);
      const gas    = (serie.gas           || []).reduce((a,v) => a + (v ?? 0), 0);
      perJaar[j] = { stroom, terug, gas, kosten_stroom: 0, kosten_terug: 0, kosten_gas: 0, kosten_vast: 0 };
    });
    km.forEach(m => {
      const j = String(m.jaar);
      if (!perJaar[j]) return;
      perJaar[j].kosten_stroom += m.kosten_stroom_eur ?? 0;
      perJaar[j].kosten_terug  += m.kosten_teruglevering_eur ?? 0;
      perJaar[j].kosten_gas    += m.kosten_gas_eur ?? 0;
      perJaar[j].kosten_vast   += (m.vaste_kosten_stroom_eur ?? 0) + (m.vaste_kosten_gas_eur ?? 0);
    });

    const c = C();
    const huidigJaar = new Date().getFullYear();
    const jaren = joj.jaren.slice().reverse(); // recent eerst

    // Bepaal globale maximum voor consistente bar-hoogte
    let max = 0;
    jaren.forEach(j => {
      const d = perJaar[j];
      if (_jojEenheid === 'energie') {
        max = Math.max(max, d.stroom, d.gas, Math.abs(d.terug));
      } else {
        const stroomTot = d.kosten_stroom + d.kosten_vast * 0.5;
        const gasTot    = d.kosten_gas    + d.kosten_vast * 0.5;
        max = Math.max(max, stroomTot, gasTot, Math.abs(d.kosten_terug));
      }
    });

    jaren.forEach(j => {
      const d = perJaar[j];
      const isLopend = parseInt(j) === huidigJaar;
      const blok = document.createElement('div');
      blok.className = 'joj-jaar-blok' + (isLopend ? ' lopend' : '');

      let stroomVal, gasVal, terugVal, totaalLabel;
      if (_jojEenheid === 'energie') {
        stroomVal = { val: d.stroom, label: nl(d.stroom, 0) + ' kWh',  kleur: c.stroom, naam: 'Stroom van net' };
        gasVal    = { val: d.gas,    label: nl(d.gas, 0)    + ' m³',   kleur: c.gas,    naam: 'Gas' };
        terugVal  = { val: -d.terug, label: '−' + nl(d.terug, 0) + ' kWh', kleur: c.terug, naam: 'Teruglevering' };
        const netto = d.stroom - d.terug;
        totaalLabel = `Netto stroom: <b>${nl(netto, 0)} kWh</b> · Gas: <b>${nl(d.gas, 0)} m³</b>`;
      } else {
        const stroomTotaal = d.kosten_stroom + d.kosten_vast * 0.5;
        const gasTotaal    = d.kosten_gas + d.kosten_vast * 0.5;
        const totaal = d.kosten_stroom + d.kosten_terug + d.kosten_gas + d.kosten_vast;
        stroomVal = { val: stroomTotaal, label: '€ ' + nl(stroomTotaal, 0), kleur: c.stroom, naam: 'Stroom + vast' };
        gasVal    = { val: gasTotaal,    label: '€ ' + nl(gasTotaal, 0),    kleur: c.gas,    naam: 'Gas + vast' };
        terugVal  = { val: d.kosten_terug, label: '€ ' + nl(d.kosten_terug, 0), kleur: c.terug, naam: 'Teruglevering' };
        totaalLabel = `Totaal: <b>€ ${nl(totaal, 0)}</b>`;
      }

      const bar = (item) => {
        const negatief = item.val < 0;
        const hoogte = max > 0 ? Math.min(100, Math.abs(item.val) / max * 100) : 0;
        return `
          <div class="joj-bar-col">
            <div class="joj-bar-waarde${negatief ? ' negatief' : ''}">${item.label}</div>
            <div class="joj-bar${negatief ? ' negatief' : ''}"
                 style="background: linear-gradient(180deg, ${item.kleur}, ${item.kleur}99);
                        height: ${hoogte}%; min-height: 4px;"></div>
            <div class="joj-bar-label">
              <span class="joj-bar-dot" style="background:${item.kleur}"></span>${item.naam}
            </div>
          </div>`;
      };

      blok.innerHTML = `
        <h3 class="joj-jaar-titel">${j}</h3>
        <p class="joj-jaar-totaal">${totaalLabel}</p>
        <div class="joj-bars">
          ${bar(gasVal)}
          ${bar(stroomVal)}
          ${bar(terugVal)}
        </div>`;

      container.appendChild(blok);
    });
  }

  // ── Kosten & prognose ────────────────────────────────────────────────────────
  let _kostenJaar = null;

  function renderKostenPage() {
    if (!document.getElementById('page-kosten')?.classList.contains('active')) return;
    const kpj = DATA.kosten_per_jaar ?? [];
    if (kpj.length === 0) return;

    // Saldering-banner
    const dagen = DATA.meta?.saldering_dagen ?? 0;
    const banner = document.getElementById('saldering-banner');
    if (banner) {
      banner.style.display = dagen > 0 ? 'block' : 'none';
      const el = document.getElementById('saldering-dagen');
      if (el) el.textContent = dagen;
    }

    _buildKostenJaarKnoppen(kpj);

    if (_kostenJaar == null) {
      const afgesloten = kpj.filter(d => !d.is_lopend);
      _kostenJaar = (afgesloten[afgesloten.length - 1] ?? kpj[kpj.length - 1]).jaar;
    }

    _buildKostenJaarDetail(kpj);
    _buildKostenTabelPerJaar(kpj);
  }

  function _buildKostenJaarKnoppen(kpj) {
    const cont = document.getElementById('kosten-jaar-knoppen');
    if (!cont || cont.children.length > 0) return;
    kpj.forEach(d => {
      const btn = document.createElement('button');
      btn.className = 'btn';
      btn.dataset.jaar = d.jaar;
      btn.textContent = d.jaar + (d.is_lopend ? ' •' : '');
      btn.title = d.is_lopend ? 'lopend jaar' : '';
      btn.addEventListener('click', () => {
        _kostenJaar = d.jaar;
        cont.querySelectorAll('button').forEach(b => b.classList.remove('toggle-active'));
        btn.classList.add('toggle-active');
        _buildKostenJaarDetail(DATA.kosten_per_jaar);
      });
      cont.appendChild(btn);
    });
  }

  function _buildKostenJaarDetail(kpj) {
    const detail = document.getElementById('kosten-jaar-detail');
    if (!detail) return;
    const d = kpj.find(x => x.jaar === _kostenJaar) ?? kpj[kpj.length - 1];
    if (!d) return;

    const cont = document.getElementById('kosten-jaar-knoppen');
    if (cont) {
      cont.querySelectorAll('button').forEach(b =>
        b.classList.toggle('toggle-active', parseInt(b.dataset.jaar) === d.jaar));
    }

    const c = C();
    const posten = [
      { naam: 'Vastrecht',       sub: 'levering + netbeheer + EB-vermindering',
        eur: d.kosten_vastrecht_eur,        kleur: '#a78bfa' },
      { naam: 'Levering stroom', sub: nl(d.stroom_kwh, 0) + ' kWh',
        eur: d.kosten_levering_stroom_eur,  kleur: c.stroom },
      { naam: 'Teruglevering',   sub: nl(d.teruglevering_kwh, 0) + ' kWh',
        eur: d.kosten_teruglevering_eur,    kleur: c.terug },
      { naam: 'Gas',             sub: nl(d.gas_m3, 0) + ' m³',
        eur: d.kosten_levering_gas_eur,     kleur: c.gas },
    ];
    // 5e post: btw-tijdelijke-verlaging / prijsplafond / tariefwijzigingen
    if (Math.abs(d.kosten_verrekening_eur ?? 0) > 1) {
      posten.push({
        naam: 'Verrekening',
        sub: 'btw / prijsplafond / wijziging',
        eur: d.kosten_verrekening_eur,
        kleur: '#94a3b8',
      });
    }
    const max = Math.max(10, ...posten.map(p => Math.abs(p.eur)));

    const methodeBadge = d.methode === 'factuur'   ? '<span class="badge badge-factuur">Factuur Pure Energie</span>'
                       : d.methode === 'coolblue'  ? '<span class="badge badge-coolblue">Coolblue contract</span>'
                       : d.methode === 'gemengd'   ? '<span class="badge badge-factuur">Factuur + Coolblue</span>'
                                                   : '<span class="badge badge-schatting">All-in schatting</span>';

    const factuurLink = d.factuur_pdf
      ? `<a class="kosten-factuurlink" href="${protectedDocumentUrl(d.factuur_pdf)}" target="_blank" rel="noopener">
           Factuur ${d.factuur_nr} (${d.factuur_periode}) openen</a>`
      : '';

    const verklaring = d.verklaring
      ? `<div class="kosten-verklaring"><b>Toelichting ${d.jaar}:</b> ${d.verklaring}</div>`
      : '';

    const postBar = (p) => {
      const negatief = p.eur < 0;
      const hoogte = Math.min(100, Math.abs(p.eur) / max * 100);
      const teken = negatief ? '−' : '';
      return `
        <div class="kosten-post">
          <div class="kosten-post-bedrag${negatief ? ' negatief' : ''}">${teken}${nlEur(Math.abs(p.eur))}</div>
          <div class="kosten-post-bar${negatief ? ' negatief' : ''}"
               style="background:linear-gradient(${negatief ? '0' : '180'}deg, ${p.kleur}, ${p.kleur}99);
                      height:${hoogte}%"></div>
          <div class="kosten-post-label">${p.naam}</div>
          <div class="kosten-post-sublabel">${p.sub}</div>
        </div>`;
    };

    detail.innerHTML = `
      <div class="kosten-jaar-header">
        <div>
          <h2 class="kosten-jaar-jaartal">${d.jaar}${d.is_lopend ? ' <span style="font-size:14px;color:var(--fg-2);font-weight:500">(lopend)</span>' : ''}</h2>
          <p style="margin:6px 0 0 0;font-size:13px">${methodeBadge}</p>
        </div>
        <div class="kosten-jaar-totaal">${nlEur(d.totaal_eur)}</div>
      </div>
      <div class="kosten-posten">
        ${posten.map(postBar).join('')}
      </div>
      ${verklaring}
      ${factuurLink}
    `;
  }

  function _buildKostenTabelPerJaar(kpj) {
    const tbody = document.getElementById('kosten-jaar-tbody');
    if (!tbody) return;
    tbody.innerHTML = '';

    const methodeBadge = (m) => m === 'factuur' ? '<span class="badge badge-factuur">Factuur</span>'
      : m === 'coolblue' ? '<span class="badge badge-coolblue">Coolblue</span>'
      : m === 'gemengd' ? '<span class="badge badge-factuur">Mix</span>'
      : '<span class="badge badge-schatting">Schatting</span>';

    kpj.forEach(d => {
      const tr = document.createElement('tr');
      const klikbaar = !!d.factuur_pdf;
      if (klikbaar) tr.classList.add('heeft-factuur');
      tr.innerHTML = `
        <td class="jaar-label">${d.jaar}${d.is_lopend ? ' <span style="font-size:11px;color:var(--fg-2)">(lopend)</span>' : ''}</td>
        <td class="num">${nl(d.stroom_kwh, 0)}</td>
        <td class="num" style="color:var(--c-terug)">${nl(d.teruglevering_kwh, 0)}</td>
        <td class="num">${nl(d.gas_m3, 0)}</td>
        <td class="num" style="font-weight:600">${nlEur(d.totaal_eur)}</td>
        <td>${methodeBadge(d.methode)}${klikbaar ? '<span class="pdf-icon">📄</span>' : ''}</td>`;
      if (klikbaar) {
        tr.addEventListener('click', () =>
          window.open(protectedDocumentUrl(d.factuur_pdf), '_blank'));
      }
      tbody.appendChild(tr);
    });
  }

  function round2(v) { return Math.round((v ?? 0) * 100) / 100; }

  // ── Weer-gecorrigeerd ────────────────────────────────────────────────────────
  function renderWeerPage() {
    if (!document.getElementById('page-weer')?.classList.contains('active')) return;
    const wc = DATA.weercorrectie;
    if (!wc || !wc.beschikbaar) {
      const el = document.getElementById('weer-model-info');
      if (el) el.textContent = 'Weerdata niet beschikbaar — run parse_knmi.py';
      return;
    }
    const c = C();

    // Model-info banner
    const info = document.getElementById('weer-model-info');
    if (info) {
      const m = wc.modellen;
      info.innerHTML = `
        <b>Regressiemodellen</b> (OLS, ${wc.n_maanden_fit} volledige maanden):<br>
        <span style="color:var(--c-gas)">⬛ Gas:</span> ${m.gas.formule} &ensp; R²=<b>${m.gas.r2}</b><br>
        <span style="color:var(--c-stroom)">⬛ Stroom:</span> ${m.stroom.formule} &ensp; R²(HDD18)=<b>${m.stroom.r2_hdd18}</b><br>
        <span style="color:var(--c-terug)">⬛ Terug:</span> ${m.terug.formule} &ensp; R²=<b>${m.terug.r2}</b>`;
    }

    // Jaaroverzicht-tabel
    _buildWeerTabel(wc);

    // Scatterplots
    _buildScatterGasHDD(wc, c);
    _buildScatterTerugQ(wc, c);

    // Bar-chart genormaliseerd gas per jaar
    _buildGasGenormBar(wc, c);
  }

  function _buildWeerTabel(wc) {
    const tbody = document.getElementById('weer-jaar-tbody');
    if (!tbody || tbody.children.length > 0) return;

    // Groepeer per jaar
    const perJaar = {};
    wc.maanden.forEach(m => {
      if (!perJaar[m.jaar]) perJaar[m.jaar] = {
        hdd: 0, gas_w: 0, gas_n: 0, st_w: 0, st_n: 0, n: 0,
      };
      const d = perJaar[m.jaar];
      d.hdd   += m.hdd18;
      d.gas_w += m.gas_werkelijk;
      d.gas_n += m.gas_genormaliseerd;
      d.st_w  += m.stroom_werkelijk;
      d.st_n  += m.stroom_genormaliseerd;
      d.n++;
    });

    Object.keys(perJaar).sort().forEach(jaar => {
      const d = perJaar[jaar];
      const dGas   = d.gas_w - d.gas_n;
      const dStroom = d.st_w - d.st_n;
      const pctGas = d.gas_n > 0 ? 100 * dGas / d.gas_n : 0;
      const pctSt  = d.st_n > 0 ? 100 * dStroom / d.st_n : 0;
      const fmtDelta = (v, pct) => {
        const sign = v >= 0 ? '+' : '';
        const color = v > 5 ? 'var(--c-gas)' : v < -5 ? 'var(--c-terug)' : 'var(--fg-2)';
        return `<span style="color:${color}">${sign}${nl(v, 0)} (${sign}${nl(pct, 1)}%)</span>`;
      };
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td class="jaar-label">${jaar}${d.n < 12 ? ' *' : ''}</td>
        <td class="num">${nl(d.hdd, 0)}</td>
        <td class="num">${nl(d.gas_w, 0)}</td>
        <td class="num">${nl(d.gas_n, 0)}</td>
        <td class="num">${fmtDelta(dGas, pctGas)}</td>
        <td class="num">${nl(d.st_w, 0)}</td>
        <td class="num">${nl(d.st_n, 0)}</td>
        <td class="num">${fmtDelta(dStroom, pctSt)}</td>`;
      tbody.appendChild(tr);
    });
    const note = document.createElement('tr');
    note.innerHTML = `<td colspan="8" style="color:var(--fg-2);font-size:11px;padding:6px 12px">* Onvolledig jaar (deels buiten dataset)</td>`;
    tbody.appendChild(note);
  }

  function _buildScatterGasHDD(wc, c) {
    const chart = getChart('chart-gas-hdd');
    if (!chart) return;

    const punten = wc.maanden.map(m => [m.hdd18, m.gas_werkelijk, m.jaar, m.maand]);

    // Regressielijn: y = a + b*x voor x in [0, max_hdd]
    const mod = wc.modellen.gas;
    const maxHDD = Math.max(...punten.map(p => p[0]));
    const lijn = [[0, mod.alpha], [maxHDD, mod.alpha + mod.beta_hdd18 * maxHDD]];

    chart.setOption({
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'item', backgroundColor: c.bg1, borderColor: c.border,
        textStyle: { color: c.fg0, fontSize: 11 },
        formatter: p => {
          if (p.seriesName === 'Regressie') return '';
          const [hdd, gas, jaar, maand] = p.data;
          const mnd = ['jan','feb','mrt','apr','mei','jun','jul','aug','sep','okt','nov','dec'][maand-1];
          return `${mnd} ${jaar}<br>HDD18: <b>${hdd}</b><br>Gas: <b>${nl(gas, 1)} m³</b>`;
        },
      },
      grid: { left: 60, right: 16, top: 16, bottom: 48 },
      xAxis: { type: 'value', name: 'HDD18 (graaddagen)', nameLocation: 'middle', nameGap: 32,
               nameTextStyle: { color: c.fg2 }, axisLabel: { color: c.fg2 },
               splitLine: { lineStyle: { color: c.border } } },
      yAxis: { type: 'value', name: 'm³ gas', nameTextStyle: { color: c.fg2 },
               axisLabel: { color: c.fg2 }, splitLine: { lineStyle: { color: c.border } } },
      series: [
        { name: 'Maanden', type: 'scatter', data: punten,
          symbolSize: 6, itemStyle: { color: c.gas, opacity: 0.7 } },
        { name: 'Regressie', type: 'line', data: lijn,
          symbol: 'none', lineStyle: { color: c.gas, width: 2, type: 'dashed' },
          label: { show: false } },
      ],
      animationDuration: 400,
    });
  }

  function _buildScatterTerugQ(wc, c) {
    const chart = getChart('chart-terug-q');
    if (!chart) return;

    const punten = wc.maanden.map(m => [m.q_sum, m.terug_werkelijk, m.jaar, m.maand]);
    const mod = wc.modellen.terug;
    const maxQ = Math.max(...punten.map(p => p[0]));
    const lijn = [[0, Math.max(0, mod.alpha)], [maxQ, Math.max(0, mod.alpha + mod.gamma_q * maxQ)]];

    chart.setOption({
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'item', backgroundColor: c.bg1, borderColor: c.border,
        textStyle: { color: c.fg0, fontSize: 11 },
        formatter: p => {
          if (p.seriesName === 'Regressie') return '';
          const [q, terug, jaar, maand] = p.data;
          const mnd = ['jan','feb','mrt','apr','mei','jun','jul','aug','sep','okt','nov','dec'][maand-1];
          return `${mnd} ${jaar}<br>Q: <b>${nl(q, 0)} J/cm²</b><br>Teruglevering: <b>${nl(terug, 1)} kWh</b>`;
        },
      },
      grid: { left: 60, right: 16, top: 16, bottom: 48 },
      xAxis: { type: 'value', name: 'Q (J/cm²)', nameLocation: 'middle', nameGap: 32,
               nameTextStyle: { color: c.fg2 }, axisLabel: { color: c.fg2 },
               splitLine: { lineStyle: { color: c.border } } },
      yAxis: { type: 'value', name: 'Teruglevering (kWh)', nameTextStyle: { color: c.fg2 },
               axisLabel: { color: c.fg2 }, splitLine: { lineStyle: { color: c.border } } },
      series: [
        { name: 'Maanden', type: 'scatter', data: punten,
          symbolSize: 6, itemStyle: { color: c.terug, opacity: 0.7 } },
        { name: 'Regressie', type: 'line', data: lijn,
          symbol: 'none', lineStyle: { color: c.terug, width: 2, type: 'dashed' } },
      ],
      animationDuration: 400,
    });
  }

  function _buildGasGenormBar(wc, c) {
    const chart = getChart('chart-gas-genorm');
    if (!chart) return;

    // Per jaar: werkelijk en genormaliseerd
    const perJaar = {};
    wc.maanden.forEach(m => {
      if (!perJaar[m.jaar]) perJaar[m.jaar] = { w: 0, n: 0 };
      perJaar[m.jaar].w += m.gas_werkelijk;
      perJaar[m.jaar].n += m.gas_genormaliseerd;
    });
    const jaren = Object.keys(perJaar).sort();
    const werkelijk    = jaren.map(j => round2(perJaar[j].w));
    const genormaliseerd = jaren.map(j => round2(perJaar[j].n));

    chart.setOption({
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'axis', backgroundColor: c.bg1, borderColor: c.border,
        textStyle: { color: c.fg0 },
        formatter: params => {
          const jaar = params[0].axisValue;
          return params.map(p =>
            `<span style="color:${p.color}">■</span> ${p.seriesName}: <b>${nl(p.value, 0)} m³</b>`
          ).join('<br>') + `<br><i style="font-size:10px;color:var(--fg-2)">Δ: ${nl(perJaar[jaar].w - perJaar[jaar].n, 0)} m³</i>`;
        },
      },
      legend: { data: ['Werkelijk', 'Genormaliseerd'], textStyle: { color: c.fg1 }, top: 0 },
      grid: { left: 60, right: 16, top: 36, bottom: 36 },
      xAxis: { type: 'category', data: jaren,
               axisLabel: { color: c.fg2 }, axisLine: { lineStyle: { color: c.border } } },
      yAxis: { type: 'value', name: 'm³', nameTextStyle: { color: c.fg2 },
               axisLabel: { color: c.fg2 }, splitLine: { lineStyle: { color: c.border } } },
      series: [
        { name: 'Werkelijk', type: 'bar', data: werkelijk,
          itemStyle: { color: c.gas, borderRadius: [3, 3, 0, 0] }, barGap: '10%' },
        { name: 'Genormaliseerd', type: 'bar', data: genormaliseerd,
          itemStyle: { color: c.gas + '55', borderRadius: [3, 3, 0, 0],
                       borderColor: c.gas, borderWidth: 1 } },
      ],
      animationDuration: 400,
    });
  }

  // ── Logboek ──────────────────────────────────────────────────────────────────
  function renderLogboekPage() {
    if (!document.getElementById('page-logboek')?.classList.contains('active')) return;
    const items = DATA.logboek ?? [];
    const c = C();

    // Leeg-melding
    const leegEl = document.getElementById('logboek-leeg');
    if (leegEl) leegEl.style.display = items.length === 0 ? 'block' : 'none';

    // Tabel
    const tbody = document.getElementById('logboek-tbody');
    if (tbody && tbody.children.length === 0) {
      if (items.length === 0) {
        const tr = document.createElement('tr');
        tr.innerHTML = '<td colspan="4" style="color:var(--fg-2);text-align:center">Nog geen items</td>';
        tbody.appendChild(tr);
      } else {
        items.forEach(it => {
          const tr = document.createElement('tr');
          const tot = it.datum_tot ? `<span style="color:var(--fg-2)">${it.datum_tot}</span>` : '–';
          const dot = `<span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${it.kleur};margin-right:6px"></span>`;
          tr.innerHTML = `
            <td>${it.datum_van}</td>
            <td>${tot}</td>
            <td>${dot}<b>${it.label}</b></td>
            <td style="color:var(--fg-1)">${it.tekst}</td>`;
          tbody.appendChild(tr);
        });
      }
    }

    // Tijdlijn (eenvoudige scatter/gantt via ECharts)
    _buildLogboekTijdlijn(items, c);
  }

  function _buildLogboekTijdlijn(items, c) {
    const chart = getChart('chart-logboek-tijdlijn');
    if (!chart || items.length === 0) return;

    // Bouw categorie-as op basis van unieke labels
    const labels = [...new Set(items.map(it => it.label))];

    // Converteer items naar scatter-punten of custom-bars
    const dataPunten = items.map(it => ({
      name: it.label,
      value: [it.datum_van, labels.indexOf(it.label), it.datum_tot ?? it.datum_van, it.tekst],
      itemStyle: { color: it.kleur, opacity: 0.85 },
    }));

    // Bouw series als rangeData (x = datum_van, x2 = datum_tot)
    const seriesData = items.map(it => ({
      name: it.label,
      value: [labels.indexOf(it.label), it.datum_van, it.datum_tot ?? it.datum_van, it.tekst],
      itemStyle: { color: it.kleur },
    }));

    chart.setOption({
      backgroundColor: 'transparent',
      tooltip: {
        formatter: p => {
          const [, van, tot, tekst] = p.value;
          const totStr = tot !== van ? ` t/m ${tot}` : '';
          return `<b>${p.name}</b><br>${van}${totStr}<br>${tekst}`;
        },
        backgroundColor: c.bg1, borderColor: c.border,
        textStyle: { color: c.fg0, fontSize: 12 },
      },
      grid: { left: 80, right: 16, top: 8, bottom: 36 },
      xAxis: {
        type: 'time',
        axisLabel: { color: c.fg2, fontSize: 11 },
        splitLine: { lineStyle: { color: c.border } },
      },
      yAxis: {
        type: 'category', data: labels,
        axisLabel: { color: c.fg1, fontSize: 12, fontWeight: 600 },
        axisLine: { show: false }, axisTick: { show: false },
      },
      series: [{
        type: 'custom',
        renderItem(params, api) {
          const catIdx = api.value(0);
          const start  = api.coord([api.value(1), catIdx]);
          const end    = api.coord([api.value(2), catIdx]);
          const height = api.size([0, 1])[1] * 0.5;
          const barW   = Math.max(end[0] - start[0], 8);
          return {
            type: 'rect',
            shape: { x: start[0], y: start[1] - height / 2, width: barW, height },
            style: api.style({ stroke: null }),
          };
        },
        encode: { x: [1, 2], y: 0, tooltip: [0, 1, 2, 3] },
        data: seriesData,
      }],
      animationDuration: 300,
    });
  }

  // ── Update-knop ─────────────────────────────────────────────────────────────
  function initUpdateBtn() {
    const btn = document.getElementById('btn-update');
    if (!btn) return;
    const isLocal = ['localhost', '127.0.0.1', ''].includes(location.hostname);
    if (!isLocal) {
      btn.hidden = true;
      return;
    }
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      btn.textContent = '↻ Bezig…';
      try {
        const r = await fetch('/api/admin/update', { method: 'POST' });
        if (r.ok) {
          btn.textContent = '✓ Bijgewerkt — herladen…';
          setTimeout(() => location.reload(), 1200);
        } else {
          btn.textContent = '⚠ Server-fout';
          btn.disabled = false;
        }
      } catch {
        btn.textContent = '⚠ Server niet actief — start start_dashboard.bat';
        btn.disabled = false;
        setTimeout(() => { btn.textContent = '↻ Update'; btn.disabled = false; }, 4000);
      }
    });
  }

  // ── Init ─────────────────────────────────────────────────────────────────────
  window.addEventListener('resize', () => _charts.forEach(c => c.resize()));

  document.addEventListener('DOMContentLoaded', async () => {
    try {
      DATA = await loadDashboardData();
      initTheme();
      initRouter();
      initUpdateBtn();
      set('build-time', 'Gebouwd: ' + (DATA.meta?.gebouwd_op || '?'));
      set('schema-versie', `schema v${DATA.schema_version ?? '?'}`);
    } catch (error) {
      console.error('Dashboard kon niet starten', error);
      document.body.innerHTML =
        '<main style="max-width:720px;margin:10vh auto;padding:24px;font-family:sans-serif">' +
        '<h1>Dashboarddata niet beschikbaar</h1>' +
        '<p>Controleer de server, databaseverbinding en de laatste import.</p></main>';
    }
  });
})();
