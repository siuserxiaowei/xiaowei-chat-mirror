(() => {
  'use strict';

  const SESSION_KEY = 'mirror_00_session_pass';
  const CHECKS_KEY = 'mirror_00_protocol_checks';

  const state = {
    data: null,
    safeMode: false,
    activeFace: 'public',
    rhythmMode: 'all',
    selectedHour: 15,
    activeRadarIdx: 0,
    activeTriggerId: 'handover',
    openBlindspots: new Set(['inbox', 'cashflow']),
    checks: loadChecks()
  };

  function loadChecks() {
    try {
      return JSON.parse(localStorage.getItem(CHECKS_KEY) || '{}');
    } catch {
      return {};
    }
  }

  function saveChecks() {
    try {
      localStorage.setItem(CHECKS_KEY, JSON.stringify(state.checks));
    } catch {
      // ignore storage error
    }
  }

  function b64ToBytes(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  async function decryptDossier(passphrase) {
    const env = window.__MIRROR_PAYLOAD__;
    if (!env || !env.ciphertext) {
      throw new Error('加密载荷缺失');
    }
    const enc = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      enc.encode(passphrase),
      'PBKDF2',
      false,
      ['deriveKey']
    );
    const aesKey = await crypto.subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt: b64ToBytes(env.salt),
        iterations: env.iterations,
        hash: 'SHA-256'
      },
      keyMaterial,
      { name: 'AES-GCM', length: 256 },
      false,
      ['decrypt']
    );
    const plainBuf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: b64ToBytes(env.iv) },
      aesKey,
      b64ToBytes(env.ciphertext)
    );
    return JSON.parse(new TextDecoder().decode(plainBuf));
  }

  function pick(obj, rawKey = 'raw', safeKey = 'safe') {
    if (!obj) return '';
    return state.safeMode ? (obj[safeKey] ?? obj[rawKey] ?? '') : (obj[rawKey] ?? '');
  }

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 2200);
  }

  /* ================= RENDERERS ================= */
  function renderHeroAndLead() {
    const m = state.data.meta;
    document.getElementById('brand-codename').textContent = m.codename;
    document.getElementById('hero-tagline').textContent = m.tagline;
    document.getElementById('hero-title').textContent = m.title;
    document.getElementById('hero-subtitle').textContent = m.subtitle;

    document.getElementById('kpi-strip').innerHTML = m.kpis.map(k => `
      <div class="kpi-item">
        <div class="kpi-val">${esc(k.value)}</div>
        <div class="kpi-label">${esc(k.label)}</div>
        <div class="kpi-sub">${esc(k.sub)}</div>
      </div>
    `).join('');

    document.getElementById('core-quote-text').textContent = pick(m.coreQuote);
    document.getElementById('core-quote-source').textContent = `— ${m.coreQuote.source}`;
    document.getElementById('backstory-text').textContent = pick(m.backstory);
  }

  function renderFaces() {
    const faces = state.data.faces;
    const tabsEl = document.getElementById('face-tabs');
    tabsEl.innerHTML = faces.map(f => `
      <button
        type="button"
        class="face-tab ${f.id === state.activeFace ? 'is-active' : ''}"
        role="tab"
        aria-selected="${f.id === state.activeFace}"
        data-face="${f.id}"
        data-accent="${f.accent}"
      >
        <span class="tab-title">${esc(f.tab)}</span>
        <span class="tab-sub">${esc(f.badge)}</span>
      </button>
    `).join('');

    tabsEl.querySelectorAll('.face-tab').forEach(btn => {
      btn.addEventListener('click', () => {
        state.activeFace = btn.dataset.face;
        renderFaces();
      });
    });

    const cur = faces.find(f => f.id === state.activeFace) || faces[0];
    const badgeEl = document.getElementById('face-badge');
    badgeEl.textContent = cur.badge;
    badgeEl.dataset.accent = cur.accent;

    document.getElementById('face-headline').textContent = cur.headline;
    document.getElementById('face-summary').textContent = cur.summary;

    document.getElementById('face-metrics').innerHTML = cur.metrics.map(mt => `
      <div>
        <div class="metric-row-head">
          <span>${esc(mt.label)}</span>
          <strong>${esc(mt.display)}</strong>
        </div>
        <div class="metric-track">
          <div class="metric-fill ${cur.accent}" style="width:${Math.min(100, Math.max(4, mt.value))}%"></div>
        </div>
        <div class="metric-note">${esc(mt.note)}</div>
      </div>
    `).join('');

    document.getElementById('face-catchphrases').innerHTML = cur.catchphrases.map(cp => `
      <span class="cp-pill">${esc(cp.word)} <b>${esc(cp.count)}</b></span>
    `).join('');

    document.getElementById('face-quotes').innerHTML = cur.quotes.map(q => `
      <div class="quote-card">
        <span class="quote-ctx">${esc(q.context)}</span>
        <p class="quote-body">${esc(pick(q))}</p>
      </div>
    `).join('');

    document.getElementById('contrast-grid').innerHTML = state.data.contrastRows.map(r => `
      <div class="contrast-item">
        <span class="contrast-ratio">${esc(r.ratio)}</span>
        <div class="contrast-dim">${esc(r.dim)}</div>
        <div class="contrast-vals">${esc(r.wechat)}<br/>vs ${esc(r.ai)}</div>
      </div>
    `).join('');
  }

  function renderRhythm() {
    const chartView = document.getElementById('rhythm-chart-view');
    const peaksView = document.getElementById('rhythm-peaks-view');

    document.querySelectorAll('#rhythm-filters .seg-btn').forEach(btn => {
      btn.classList.toggle('is-active', btn.dataset.mode === state.rhythmMode);
    });

    if (state.rhythmMode === 'peaks') {
      chartView.hidden = true;
      peaksView.hidden = false;
      document.getElementById('peaks-grid').innerHTML = state.data.rhythm.peakDays.map(d => `
        <div class="peak-card">
          <div class="peak-date">${esc(d.date)}</div>
          <div class="peak-nums">
            <strong>${d.convs}</strong><span>并发会话</span>
            <strong>${d.prompts}</strong><span>条指令</span>
          </div>
          <span class="peak-tag">${esc(d.tag)}</span>
        </div>
      `).join('');
      return;
    }

    chartView.hidden = false;
    peaksView.hidden = true;

    const hours = state.data.rhythm.hourly;
    const maxVal = Math.max(...hours.map(x => x.total));
    const W = 680;
    const H = 250;
    const padL = 32;
    const padR = 12;
    const padT = 22;
    const padB = 34;
    const chartW = W - padL - padR;
    const chartH = H - padT - padB;
    const step = chartW / 24;
    const barW = step * 0.68;

    const gridYs = [0, 200, 400, 600].map(v => {
      const y = padT + chartH - (v / maxVal) * chartH;
      return `
        <line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="rgba(20,20,19,0.08)" stroke-dasharray="3 3" />
        <text x="${padL - 6}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="10" fill="#848077" font-family="SF Mono, monospace">${v}</text>
      `;
    }).join('');

    const nightBgW = step * 5;
    const nightBg = `<rect x="${padL}" y="${padT}" width="${nightBgW.toFixed(1)}" height="${chartH}" fill="rgba(194, 59, 40, 0.05)" rx="4" />`;

    const bars = hours.map((item, idx) => {
      const x = padL + idx * step + (step - barW) / 2;
      const bh = Math.max(3, (item.total / maxVal) * chartH);
      const y = padT + chartH - bh;
      const isSel = item.h === state.selectedHour;
      const isNight = item.h <= 4;
      const dimmed = state.rhythmMode === 'night' && !isNight;

      let fill = '#b9b5ab';
      if (isNight) fill = '#c23b28';
      else if (item.zone === 'peak') fill = '#1b4d5c';
      if (isSel) fill = '#141413';

      const showLabel = idx % 2 === 0 || isSel;
      const hh = String(item.h).padStart(2, '0');
      return `
        <g class="bar-group" data-hour="${item.h}" tabindex="0" role="button" aria-label="${hh}点 ${item.total}条指令">
          <rect
            class="bar-rect"
            x="${x.toFixed(1)}"
            y="${y.toFixed(1)}"
            width="${barW.toFixed(1)}"
            height="${bh.toFixed(1)}"
            rx="3"
            fill="${fill}"
            opacity="${dimmed ? 0.18 : 1}"
          />
          ${isSel ? `<text x="${(x + barW / 2).toFixed(1)}" y="${Math.max(12, y - 6).toFixed(1)}" text-anchor="middle" font-size="10.5" font-weight="700" fill="#141413" font-family="SF Mono, monospace">${item.total}</text>` : ''}
          ${showLabel ? `<text x="${(x + barW / 2).toFixed(1)}" y="${H - 12}" text-anchor="middle" font-size="10" fill="${isSel ? '#141413' : '#848077'}" font-weight="${isSel ? '700' : '400'}" font-family="SF Mono, monospace">${hh}</text>` : ''}
        </g>
      `;
    }).join('');

    const wrap = document.getElementById('hourly-chart');
    wrap.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="24小时指令分布">${nightBg}${gridYs}${bars}</svg>`;

    wrap.querySelectorAll('.bar-group').forEach(g => {
      const select = () => {
        state.selectedHour = Number(g.dataset.hour);
        renderRhythm();
      };
      g.addEventListener('click', select);
      g.addEventListener('mouseenter', select);
      g.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          select();
        }
      });
    });

    const cur = hours[state.selectedHour] || hours[15];
    const hh = String(cur.h).padStart(2, '0');
    document.getElementById('insp-hour').textContent = `${hh}:00 — ${hh}:59（北京时间）`;
    document.getElementById('insp-total').textContent = cur.total;
    document.getElementById('insp-note').textContent = cur.note;

    const parts = [
      { label: 'Antigravity', val: cur.agy, tone: 'teal' },
      { label: 'Codex', val: cur.codex, tone: 'amber' },
      { label: 'Claude Code', val: cur.claude, tone: 'crimson' }
    ];
    document.getElementById('insp-bars').innerHTML = parts.map(p => {
      const pct = cur.total ? (p.val / cur.total) * 100 : 0;
      return `
        <div>
          <div class="metric-row-head">
            <span>${p.label}</span>
            <strong>${p.val} 条 (${pct.toFixed(0)}%)</strong>
          </div>
          <div class="metric-track">
            <div class="metric-fill ${p.tone}" style="width:${pct.toFixed(1)}%"></div>
          </div>
        </div>
      `;
    }).join('');
  }

  function renderRadar() {
    const items = state.data.radar;
    const N = items.length;
    const cx = 230;
    const cy = 170;
    const R = 104;

    const pointAt = (idx, ratio) => {
      const angle = (Math.PI * 2 * idx) / N - Math.PI / 2;
      return [cx + Math.cos(angle) * R * ratio, cy + Math.sin(angle) * R * ratio];
    };

    const rings = [0.25, 0.5, 0.75, 1].map(r => {
      const pts = items.map((_, i) => pointAt(i, r).map(n => n.toFixed(1)).join(',')).join(' ');
      return `<polygon points="${pts}" fill="none" stroke="rgba(20,20,19,0.10)" stroke-width="1" />`;
    }).join('');

    const spokes = items.map((_, i) => {
      const [x, y] = pointAt(i, 1);
      return `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="rgba(20,20,19,0.08)" />`;
    }).join('');

    const dataPts = items.map((it, i) => pointAt(i, it.score / 100).map(n => n.toFixed(1)).join(',')).join(' ');

    const nodes = items.map((it, i) => {
      const [x, y] = pointAt(i, it.score / 100);
      const [lx, ly] = pointAt(i, 1.24);
      const isLow = it.score < 50;
      const isSel = i === state.activeRadarIdx;
      const fill = isLow ? '#c23b28' : '#1b4d5c';
      let anchor = 'middle';
      if (lx < cx - 18) anchor = 'end';
      else if (lx > cx + 18) anchor = 'start';

      return `
        <g class="radar-node" data-idx="${i}" style="cursor:pointer" tabindex="0" role="button" aria-label="${esc(it.axis)} ${it.score}分">
          <circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${isSel ? 7 : 5}" fill="${fill}" stroke="#fff" stroke-width="2" />
          <text x="${lx.toFixed(1)}" y="${(ly + 4).toFixed(1)}" text-anchor="${anchor}" font-size="12" font-weight="${isSel ? '700' : '500'}" fill="${isSel ? '#141413' : '#58554e'}">${esc(it.axis)}</text>
        </g>
      `;
    }).join('');

    const wrap = document.getElementById('radar-chart');
    wrap.innerHTML = `
      <svg viewBox="0 0 460 340" role="img" aria-label="八维能力剪刀差雷达图">
        ${rings}
        ${spokes}
        <polygon points="${dataPts}" fill="rgba(27, 77, 92, 0.14)" stroke="#1b4d5c" stroke-width="2" />
        ${nodes}
      </svg>
    `;

    wrap.querySelectorAll('.radar-node').forEach(node => {
      const sel = () => {
        state.activeRadarIdx = Number(node.dataset.idx);
        renderRadar();
      };
      node.addEventListener('click', sel);
      node.addEventListener('mouseenter', sel);
    });

    const cur = items[state.activeRadarIdx] || items[0];
    document.getElementById('radar-detail').innerHTML = `
      <div class="radar-detail-head">
        <span>${esc(cur.axis)}</span>
        <span style="color:${cur.score < 50 ? 'var(--crimson)' : 'var(--teal)'}">${cur.score} / 100</span>
      </div>
      <div>${esc(cur.note)}</div>
    `;
  }

  function renderTriggers() {
    const list = state.data.triggers;
    const tabsEl = document.getElementById('trigger-tabs');
    tabsEl.innerHTML = list.map(t => `
      <button
        type="button"
        class="trigger-tab ${t.id === state.activeTriggerId ? 'is-active' : ''}"
        role="tab"
        aria-selected="${t.id === state.activeTriggerId}"
        data-tid="${t.id}"
      >
        <span>${esc(t.title)}</span>
        <small>${esc(t.intensity)}</small>
      </button>
    `).join('');

    tabsEl.querySelectorAll('.trigger-tab').forEach(btn => {
      btn.addEventListener('click', () => {
        state.activeTriggerId = btn.dataset.tid;
        renderTriggers();
      });
    });

    const cur = list.find(t => t.id === state.activeTriggerId) || list[0];
    const quoteText = state.safeMode ? cur.quoteSafe : cur.quoteRaw;
    document.getElementById('trigger-panel').innerHTML = `
      <span class="sub-label">真实触发原话切片</span>
      <blockquote class="trigger-quote">${esc(quoteText)}</blockquote>
      <p class="trigger-decode">${esc(cur.decode)}</p>
    `;
  }

  function renderBlindspots() {
    const list = state.data.blindspots;
    const container = document.getElementById('blindspot-list');
    container.innerHTML = list.map(b => {
      const isOpen = state.openBlindspots.has(b.id);
      const evText = state.safeMode ? b.evidenceSafe : b.evidenceRaw;
      return `
        <article class="bs-card ${isOpen ? 'is-open' : ''}">
          <button type="button" class="bs-trigger" data-bs="${b.id}" aria-expanded="${isOpen}">
            <span class="bs-index">${esc(b.index)}</span>
            <div class="bs-title-wrap">
              <h3>${esc(b.title)}</h3>
              <p>${esc(b.verdict)}</p>
            </div>
            <span class="bs-stat">${esc(b.statHighlight)}</span>
            <span class="bs-chevron" aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
            </span>
          </button>
          <div class="bs-body" ${isOpen ? '' : 'hidden'}>
            <div class="bs-meters">
              <div>
                <div class="metric-row-head">
                  <span>${esc(b.meterLeft.label)}</span>
                  <strong>${b.meterLeft.pct}%</strong>
                </div>
                <div class="metric-track">
                  <div class="metric-fill ${b.meterLeft.tone}" style="width:${b.meterLeft.pct}%"></div>
                </div>
              </div>
              <div>
                <div class="metric-row-head">
                  <span>${esc(b.meterRight.label)}</span>
                  <strong>${b.meterRight.pct}%</strong>
                </div>
                <div class="metric-track">
                  <div class="metric-fill ${b.meterRight.tone}" style="width:${b.meterRight.pct}%"></div>
                </div>
              </div>
            </div>
            <p class="bs-evidence"><strong>实证切片：</strong>${esc(evText)}</p>
            <p class="bs-cost"><strong>长期代价：</strong>${esc(b.cost)}</p>
          </div>
        </article>
      `;
    }).join('');

    container.querySelectorAll('.bs-trigger').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.bs;
        if (state.openBlindspots.has(id)) state.openBlindspots.delete(id);
        else state.openBlindspots.add(id);
        renderBlindspots();
      });
    });
  }

  function renderProtocols() {
    const list = state.data.protocols;
    let totalChecks = 0;
    let doneChecks = 0;

    document.getElementById('protocol-grid').innerHTML = list.map(p => {
      const checksHtml = p.checks.map((text, idx) => {
        const key = `${p.id}_${idx}`;
        totalChecks++;
        const checked = !!state.checks[key];
        if (checked) doneChecks++;
        return `
          <label class="check-item ${checked ? 'is-done' : ''}">
            <input type="checkbox" data-check="${key}" ${checked ? 'checked' : ''} />
            <span>${esc(text)}</span>
          </label>
        `;
      }).join('');

      return `
        <div class="protocol-card">
          <span class="eyebrow">${esc(p.tag)}</span>
          <h3>${esc(p.title)}</h3>
          <p>${esc(p.desc)}</p>
          <div class="check-list">${checksHtml}</div>
        </div>
      `;
    }).join('');

    document.getElementById('protocol-progress').innerHTML =
      `<span class="progress-ring-text">已勾选 <strong>${doneChecks} / ${totalChecks}</strong> 项收口动作</span>`;

    document.querySelectorAll('#protocol-grid input[type="checkbox"]').forEach(cb => {
      cb.addEventListener('change', () => {
        state.checks[cb.dataset.check] = cb.checked;
        saveChecks();
        renderProtocols();
      });
    });
  }

  function renderSafeModeUI() {
    const btn = document.getElementById('safe-mode-btn');
    const lbl = document.getElementById('safe-mode-label');
    const banner = document.getElementById('safe-banner');
    btn.setAttribute('aria-pressed', String(state.safeMode));
    lbl.textContent = state.safeMode ? '晒图脱敏中' : '完整原味';
    banner.hidden = !state.safeMode;
  }

  function renderAll() {
    renderSafeModeUI();
    renderHeroAndLead();
    renderFaces();
    renderRhythm();
    renderRadar();
    renderTriggers();
    renderBlindspots();
    renderProtocols();
  }

  function enterApp(data) {
    state.data = data;
    document.getElementById('lock-screen').hidden = true;
    document.getElementById('app-shell').hidden = false;
    renderAll();
  }

  function lockApp() {
    sessionStorage.removeItem(SESSION_KEY);
    state.data = null;
    document.getElementById('app-shell').hidden = true;
    document.getElementById('lock-screen').hidden = false;
    const input = document.getElementById('passphrase-input');
    input.value = '';
    input.focus();
    showToast('已重新锁定档案');
  }

  /* ================= EVENTS & BOOT ================= */
  document.getElementById('toggle-visibility').addEventListener('click', () => {
    const inp = document.getElementById('passphrase-input');
    inp.type = inp.type === 'password' ? 'text' : 'password';
    inp.focus();
  });

  document.getElementById('unlock-form').addEventListener('submit', async e => {
    e.preventDefault();
    const inp = document.getElementById('passphrase-input');
    const errEl = document.getElementById('unlock-error');
    const btnText = document.getElementById('unlock-btn-text');
    const card = document.getElementById('lock-card');
    const pass = inp.value.trim();
    if (!pass) return;

    errEl.textContent = '';
    btnText.textContent = '正在端侧解密…';
    try {
      const data = await decryptDossier(pass);
      sessionStorage.setItem(SESSION_KEY, pass);
      enterApp(data);
    } catch {
      errEl.textContent = '口令不正确，AES-GCM 校验未通过。';
      card.classList.remove('shake');
      void card.offsetWidth;
      card.classList.add('shake');
      inp.select();
    } finally {
      btnText.textContent = '解密并进入档案';
    }
  });

  document.getElementById('safe-mode-btn').addEventListener('click', () => {
    state.safeMode = !state.safeMode;
    renderAll();
    showToast(state.safeMode ? '已切换至晒图保护模式' : '已恢复完整原味模式');
  });

  document.getElementById('exit-safe-btn').addEventListener('click', () => {
    state.safeMode = false;
    renderAll();
    showToast('已恢复完整原味模式');
  });

  document.getElementById('lock-now-btn').addEventListener('click', lockApp);

  document.querySelectorAll('#rhythm-filters .seg-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      state.rhythmMode = btn.dataset.mode;
      if (state.rhythmMode === 'night' && state.selectedHour > 4) {
        state.selectedHour = 0;
      }
      renderRhythm();
    });
  });

  document.getElementById('toggle-all-bs').addEventListener('click', () => {
    if (!state.data) return;
    if (state.openBlindspots.size === state.data.blindspots.length) {
      state.openBlindspots.clear();
    } else {
      state.data.blindspots.forEach(b => state.openBlindspots.add(b.id));
    }
    renderBlindspots();
  });

  document.getElementById('copy-summary-btn').addEventListener('click', async () => {
    const text = state.data?.meta?.shareSummary || '';
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      showToast('已复制脱敏版金句，可直接发朋友圈或备忘录');
    } catch {
      showToast('复制失败，请手动选中复制');
    }
  });

  document.getElementById('reset-checks-btn').addEventListener('click', () => {
    state.checks = {};
    saveChecks();
    renderProtocols();
    showToast('已重置所有勾选记录');
  });

  // Auto-unlock within same browser tab session
  (async function boot() {
    const saved = sessionStorage.getItem(SESSION_KEY);
    if (saved) {
      try {
        const data = await decryptDossier(saved);
        enterApp(data);
      } catch {
        sessionStorage.removeItem(SESSION_KEY);
      }
    }
  })();
})();
