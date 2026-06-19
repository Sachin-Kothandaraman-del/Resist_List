// ResistList front-end. Vanilla ES modules, no build step.

const $ = (sel) => document.querySelector(sel);
const money = (n) => '$' + Number(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const api = {
  async get(path) {
    const r = await fetch(path);
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.statusText);
    return r.json();
  },
  async post(path, body) {
    const r = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {}),
    });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.statusText);
    return r.json();
  },
  async del(path) {
    const r = await fetch(path, { method: 'DELETE' });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.statusText);
    return r.json();
  },
};

// ---- App state ----
let CATALOG = [];
let CATEGORIES = [];
let state = null;
let user = null;
let activeCat = 'all';
let authMode = 'login';
const cart = new Map();

// ---------- Boot ----------
async function boot() {
  const [cat, me] = await Promise.all([api.get('/api/catalog'), api.get('/api/auth/me')]);
  CATALOG = cat.catalog;
  CATEGORIES = cat.categories;
  wireAuth();
  wireApp();
  if (me.user) enterApp(me.state);
  else showAuthGate();
}

// ---------- Auth ----------
function showAuthGate() {
  document.body.classList.remove('signed-in');
  $('#authGate').style.display = 'flex';
}

function setAuthMode(mode) {
  authMode = mode;
  document.querySelectorAll('.auth-tab').forEach((t) => t.classList.toggle('is-active', t.dataset.auth === mode));
  $('#authSubmit').textContent = mode === 'login' ? 'Log in' : 'Create account';
  $('#authPass').setAttribute('autocomplete', mode === 'login' ? 'current-password' : 'new-password');
  $('#authError').textContent = '';
}

function wireAuth() {
  document.querySelectorAll('[data-auth]').forEach((el) =>
    el.addEventListener('click', (e) => {
      if (el.tagName === 'A') e.preventDefault();
      setAuthMode(el.dataset.auth);
    })
  );
  $('#authForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const username = $('#authUser').value.trim();
    const password = $('#authPass').value;
    const btn = $('#authSubmit');
    btn.disabled = true;
    $('#authError').textContent = '';
    try {
      const resp = await api.post(`/api/auth/${authMode}`, { username, password });
      enterApp(resp.state);
    } catch (err) {
      $('#authError').textContent = err.message;
    } finally {
      btn.disabled = false;
    }
  });
}

function enterApp(s) {
  state = s;
  user = s.user;
  document.body.classList.add('signed-in');
  $('#authGate').style.display = 'none';
  $('#whoName').textContent = user.username;
  renderChips();
  renderGrid();
  renderAll();
  ensureTicker();
  if (!user.onboarded) openModal('#onboardOverlay');
}

// ---------- Life-hours reframing ----------
function hoursLabel(amount) {
  const w = user && user.hourlyWage;
  if (!w || w <= 0 || !amount) return '';
  const h = amount / w;
  return h < 1 ? `≈ ${Math.max(1, Math.round(h * 60))} min of work` : `≈ ${h.toFixed(1)} hrs of work`;
}

function renderAll() {
  renderStats();
  renderLevel();
  renderGoalStrip();
  renderCart();
  renderProgress();
  renderTemptations();
  renderAchievements();
  renderHistory();
}

// ---------- Stats + level ----------
function renderStats() {
  $('#stats').innerHTML = `
    <div class="pill savings"><span class="label">Banked</span><span class="value">${money(state.savings)}</span></div>
    <div class="pill points"><span class="label">Points</span><span class="value">${state.points.toLocaleString()}</span></div>
    <div class="pill streak"><span class="label">Streak</span><span class="value">${state.streak}🔥</span></div>`;
}

function renderLevel() {
  const lv = state.level;
  const pct = Math.round(lv.progress * 100);
  const sub = lv.next
    ? `${lv.pointsToNext.toLocaleString()} pts to <b>${lv.next.emoji} ${lv.next.name}</b>`
    : 'Max level reached. You magnificent monk.';
  $('#levelband').innerHTML = `
    <div class="level-card">
      <div class="level-emoji">${lv.emoji}</div>
      <div class="level-meta">
        <div class="name">Level ${lv.index + 1} · ${lv.name}</div>
        <div class="sub">${sub}</div>
        <div class="progress"><span style="width:${pct}%"></span></div>
      </div>
    </div>`;
}

// ---------- Store ----------
function renderChips() {
  const chips = [{ id: 'all', label: 'Everything', emoji: '🛒' }, ...CATEGORIES];
  $('#catChips').innerHTML = chips
    .map((c) => `<button class="chip ${c.id === activeCat ? 'is-active' : ''}" data-cat="${c.id}">${c.emoji} ${c.label}</button>`)
    .join('');
}

function renderGrid() {
  const items = activeCat === 'all' ? CATALOG : CATALOG.filter((p) => p.category === activeCat);
  $('#grid').innerHTML = items
    .map((p) => {
      const hrs = hoursLabel(p.price);
      return `
      <div class="card">
        <div class="thumb">${p.emoji}</div>
        <div class="name">${p.name}</div>
        <div class="tag">${p.tagline}</div>
        <div class="row">
          <div><span class="price">${money(p.price)}</span>${hrs ? `<div class="hours">${hrs}</div>` : ''}</div>
          <button class="add-btn" data-add="${p.id}">Add</button>
        </div>
      </div>`;
    })
    .join('');
}

// ---------- Cart ----------
function cartTotal() {
  let t = 0;
  for (const [id, qty] of cart) {
    const p = CATALOG.find((x) => x.id === id);
    if (p) t += p.price * qty;
  }
  return Math.round(t * 100) / 100;
}
function cartCount() {
  let n = 0;
  for (const qty of cart.values()) n += qty;
  return n;
}
function addToCart(id) {
  cart.set(id, (cart.get(id) || 0) + 1);
  renderCart();
  const p = CATALOG.find((x) => x.id === id);
  toast(`Added ${p.emoji} ${p.name}`);
}
function setQty(id, qty) {
  if (qty <= 0) cart.delete(id);
  else cart.set(id, qty);
  renderCart();
}

function renderCart() {
  $('#cartCount').textContent = cartCount();
  const body = $('#cartItems');
  if (cart.size === 0) {
    body.innerHTML = `<div class="cart-empty">Your cart is empty.<br/>Go add some temptations. 😈</div>`;
  } else {
    body.innerHTML = [...cart.entries()]
      .map(([id, qty]) => {
        const p = CATALOG.find((x) => x.id === id);
        return `
        <div class="cart-row">
          <div class="em">${p.emoji}</div>
          <div class="info"><div class="n">${p.name}</div><div class="p">${money(p.price)} each</div></div>
          <div class="qty"><button data-dec="${id}">−</button><span>${qty}</span><button data-inc="${id}">+</button></div>
        </div>`;
      })
      .join('');
  }
  const total = cartTotal();
  $('#cartTotal').textContent = money(total);
  $('#cartHours').textContent = hoursLabel(total);
  $('#resistBtn').disabled = cart.size === 0;
}

function openCart() {
  $('#drawer').classList.add('open');
  $('#overlay').classList.add('show');
}
function closeCart() {
  $('#drawer').classList.remove('open');
  $('#overlay').classList.remove('show');
}

// ---------- Resist ----------
async function resist() {
  const items = [...cart.entries()].map(([id, qty]) => ({ id, qty }));
  if (!items.length) return;
  const btn = $('#resistBtn');
  btn.disabled = true;
  try {
    const result = await api.post('/api/resist', { items });
    state = result.state;
    user = state.user;
    cart.clear();
    renderAll();
    closeCart();
    showSuccess(result);
    fireConfetti();
  } catch (e) {
    toast('⚠️ ' + e.message);
    btn.disabled = false;
  }
}

function showSuccess({ reward, reflection }) {
  const hrs = hoursLabel(reward.total);
  const goalLine = reward.goal
    ? `<div class="goal-progress-line">🎯 ${money(reward.goal.saved)} <span class="muted">/ ${money(reward.goal.target)}</span> toward <b>${reward.goal.name}</b>${reward.goal.justAchieved ? ' — reached! 🎉' : ''}</div>`
    : '';
  const unlocks = reward.newlyUnlocked.length
    ? `<div class="unlocks">${reward.newlyUnlocked
        .map((a) => `<div class="unlock"><span class="em">${a.emoji}</span><div><b>${a.name}</b> unlocked<br/><span style="color:var(--muted)">${a.description}</span></div></div>`)
        .join('')}</div>`
    : '';
  $('#modal').innerHTML = `
    <div class="check">✅</div>
    <h2>Order resisted!</h2>
    <div class="big-save">+${money(reward.total)}</div>
    <div class="save-label">banked instead of spent${hrs ? ` · ${hrs}` : ''}</div>
    <div class="reward-row">
      <div class="reward-chip">+<b>${reward.pointsEarned}</b> points</div>
      <div class="reward-chip">🔥 <b>${reward.streak}</b>-day streak</div>
    </div>
    ${goalLine}
    <div class="reflection">“${reflection}”</div>
    ${unlocks}
    <button class="done-btn" id="doneBtn">Feels good 💚</button>`;
  openModal('#modalOverlay');
  $('#doneBtn').addEventListener('click', () => closeModal('#modalOverlay'));
}

// ---------- Goals ----------
function renderGoalStrip() {
  const el = $('#goalStrip');
  const g = state.activeGoal;
  if (!g) {
    el.innerHTML = '';
    el.style.display = 'none';
    return;
  }
  el.style.display = '';
  const pct = Math.round(g.pct * 100);
  el.innerHTML = `
    <div class="goal-strip-card">
      <div class="gs-top">
        <span class="gs-name">🎯 ${g.name}</span>
        <span class="gs-amt">${money(g.saved)} <span class="muted">/ ${money(g.target)}</span></span>
      </div>
      <div class="progress"><span style="width:${pct}%"></span></div>
      <div class="gs-sub">${g.remaining > 0 ? `${money(g.remaining)} to go · ${pct}%` : 'Reached! 🎉'}</div>
    </div>`;
}

function renderProgress() {
  renderGoals();
  renderInsightStats();
  renderSavingsChart();
  renderCategoryChart();
}

function renderGoals() {
  const list = $('#goalsList');
  if (!state.goals.length) {
    list.innerHTML = `<div class="empty-mini">No goals yet. What are you resisting <em>for</em>? Add one above.</div>`;
    return;
  }
  list.innerHTML = state.goals
    .map((g) => {
      const pct = Math.round(g.pct * 100);
      const done = !!g.achievedAt;
      return `
      <div class="goal-card ${done ? 'done' : ''} ${g.active ? 'active' : ''}">
        <div class="goal-head">
          <div class="goal-title">${g.name}
            ${g.active ? '<span class="badge">active</span>' : ''}
            ${done ? '<span class="badge gold">reached 🎉</span>' : ''}</div>
          <div class="goal-amt">${money(g.saved)} <span class="muted">/ ${money(g.target)}</span></div>
        </div>
        <div class="progress big"><span style="width:${pct}%"></span></div>
        <div class="goal-foot">
          <span class="muted">${done ? 'Completed' : g.remaining > 0 ? `${money(g.remaining)} to go (${pct}%)` : 'Ready'}</span>
          <span class="goal-actions">
            ${!g.active && !done ? `<button class="link-btn" data-goal-activate="${g.id}">make active</button>` : ''}
            <button class="link-btn danger" data-goal-delete="${g.id}">delete</button>
          </span>
        </div>
      </div>`;
    })
    .join('');
}

function renderInsightStats() {
  const s = state;
  const avg = s.totalOrders ? s.savings / s.totalOrders : 0;
  const now = new Date();
  const monthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const monthTotal = s.history.filter((o) => o.date.slice(0, 7) === monthKey).reduce((a, o) => a + o.total, 0);
  const cards = [
    ['Total banked', money(s.savings)],
    ['Resists', s.totalOrders],
    ['Items dodged', s.totalItems],
    ['Best streak', `${s.bestStreak} 🔥`],
    ['Avg / resist', money(avg)],
  ];
  if (s.user.monthlyBudget) cards.push(['Resisted this month', `${money(monthTotal)} / ${money(s.user.monthlyBudget)}`]);
  $('#insightStats').innerHTML = cards
    .map(([l, v]) => `<div class="stat-card"><div class="sc-label">${l}</div><div class="sc-value">${v}</div></div>`)
    .join('');
}

function renderSavingsChart() {
  const el = $('#chartSavings');
  const orders = [...state.history].sort((a, b) => new Date(a.date) - new Date(b.date));
  if (!orders.length) {
    el.innerHTML = `<div class="empty-mini">Resist something to start the chart.</div>`;
    return;
  }
  let cum = 0;
  const pts = orders.map((o) => {
    cum += o.total;
    return { t: new Date(o.date).getTime(), v: cum };
  });
  const W = 600, H = 170, P = 10;
  const minT = pts[0].t;
  const maxT = pts[pts.length - 1].t === minT ? minT + 1 : pts[pts.length - 1].t;
  const maxV = cum || 1;
  const x = (t) => P + ((t - minT) / (maxT - minT)) * (W - 2 * P);
  const y = (v) => H - P - (v / maxV) * (H - 2 * P);
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ');
  const area = `M${x(pts[0].t).toFixed(1)},${(H - P).toFixed(1)} ${pts
    .map((p) => `L${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`)
    .join(' ')} L${x(pts[pts.length - 1].t).toFixed(1)},${(H - P).toFixed(1)} Z`;
  el.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" class="svg-chart">
      <defs><linearGradient id="gSav" x1="0" x2="0" y1="0" y2="1">
        <stop offset="0" stop-color="#10b981" stop-opacity="0.45"/>
        <stop offset="1" stop-color="#10b981" stop-opacity="0"/></linearGradient></defs>
      <path d="${area}" fill="url(#gSav)"/>
      <path d="${line}" fill="none" stroke="#34d399" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>
    </svg>
    <div class="chart-foot"><span>${new Date(minT).toLocaleDateString()}</span><span>${money(maxV)} banked</span></div>`;
}

function renderCategoryChart() {
  const el = $('#chartCategories');
  const entries = Object.entries(state.categorySavings).filter(([, v]) => v > 0);
  if (!entries.length) {
    el.innerHTML = `<div class="empty-mini">No category data yet.</div>`;
    return;
  }
  const labelFor = (id) => {
    if (id === 'real') return { emoji: '🧲', label: 'Real-life' };
    const c = CATEGORIES.find((x) => x.id === id);
    return c ? { emoji: c.emoji, label: c.label } : { emoji: '🛒', label: id };
  };
  entries.sort((a, b) => b[1] - a[1]);
  const max = Math.max(...entries.map(([, v]) => v));
  el.innerHTML = entries
    .map(([id, v]) => {
      const m = labelFor(id);
      const pct = Math.round((v / max) * 100);
      return `<div class="bar-row"><span class="bar-label">${m.emoji} ${m.label}</span><div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div><span class="bar-val">${money(v)}</span></div>`;
    })
    .join('');
}

// ---------- Temptations (real-world cooling-off) ----------
function renderTemptations() {
  const list = $('#temptList');
  if (!state.temptations.length) {
    list.innerHTML = `<div class="empty-mini">Nothing cooling off. Add a real temptation above and let the timer do the work.</div>`;
    return;
  }
  list.innerHTML = state.temptations
    .map((t) => {
      const cooling = t.status === 'cooling';
      const badge =
        t.status === 'resisted'
          ? '<span class="badge green">resisted 💚</span>'
          : t.status === 'bought'
          ? '<span class="badge red">bought</span>'
          : t.ready
          ? '<span class="badge green">ready to decide</span>'
          : '<span class="badge">cooling…</span>';
      const hrs = hoursLabel(t.price);
      return `
      <div class="temptation ${t.status} ${t.ready ? 'ready' : ''}" data-status="${t.status}" data-unlock="${t.unlockAt}">
        <div class="t-main">
          <div class="t-name">🧲 ${t.name} ${badge}</div>
          <div class="t-price">${money(t.price)}${hrs ? ` · ${hrs}` : ''}</div>
          ${t.url ? `<a class="t-url" href="${t.url}" target="_blank" rel="noopener">view link ↗</a>` : ''}
        </div>
        ${
          cooling
            ? `<div class="t-side">
                 <div class="cd">${t.ready ? 'Ready to decide' : fmtDuration(t.msLeft)}</div>
                 <div class="t-actions">
                   <button class="btn-mini green" data-tresist="${t.id}" ${t.ready ? '' : 'disabled'}>Resisted it 💚</button>
                   <button class="btn-mini ghost" data-tbought="${t.id}">I bought it</button>
                 </div>
                 <button class="link-btn" data-tcancel="${t.id}">remove</button>
               </div>`
            : `<div class="t-side"><div class="t-resolved muted">${t.status === 'resisted' ? 'Banked' : 'Logged'} ${
                t.resolvedAt ? new Date(t.resolvedAt).toLocaleDateString() : ''
              }</div></div>`
        }
      </div>`;
    })
    .join('');
}

let tickerOn = false;
function ensureTicker() {
  if (tickerOn) return;
  tickerOn = true;
  setInterval(tickCountdowns, 1000);
}
function tickCountdowns() {
  document.querySelectorAll('.temptation[data-status="cooling"]').forEach((el) => {
    const left = Date.parse(el.dataset.unlock) - Date.now();
    const cd = el.querySelector('.cd');
    const rb = el.querySelector('[data-tresist]');
    if (left <= 0) {
      el.classList.add('ready');
      if (cd) cd.textContent = 'Ready to decide';
      if (rb) rb.disabled = false;
    } else if (cd) {
      cd.textContent = fmtDuration(left);
    }
  });
}
function fmtDuration(ms) {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  return h > 0 ? `${h}h ${m}m ${ss}s` : m > 0 ? `${m}m ${ss}s` : `${ss}s`;
}

// ---------- Achievements ----------
function renderAchievements() {
  $('#achGrid').innerHTML = state.achievements
    .map(
      (a) => `
    <div class="ach ${a.unlocked ? 'unlocked' : ''}">
      <div class="em">${a.unlocked ? a.emoji : '🔒'}</div>
      <div>
        <div class="name">${a.name}</div>
        <div class="desc">${a.description}</div>
        ${a.unlocked ? `<div class="when">Unlocked ${new Date(a.unlockedAt).toLocaleDateString()}</div>` : ''}
      </div>
    </div>`
    )
    .join('');
}

// ---------- History ----------
function renderHistory() {
  const list = $('#historyList');
  if (!state.history.length) {
    list.innerHTML = `<div class="cart-empty">No resisted orders yet.<br/>Your willpower journey starts with one cart.</div>`;
    return;
  }
  list.innerHTML = state.history
    .map(
      (o) => `
    <div class="order">
      <div class="top">
        <span class="id">${o.id}${o.kind === 'real' ? ' · real' : ''}</span>
        <span class="saved">+${money(o.total)} banked</span>
      </div>
      <div class="items">${o.items.map((i) => `<span class="it">${i.emoji} ${i.name}${i.qty > 1 ? ` ×${i.qty}` : ''}</span>`).join('')}</div>
      <div class="meta"><span>🗓️ ${new Date(o.date).toLocaleString()}</span><span>⭐ +${o.pointsEarned} pts</span></div>
    </div>`
    )
    .join('');
}

// ---------- Tabs ----------
function switchTab(name) {
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('is-active', t.dataset.tab === name));
  document.querySelectorAll('.panel').forEach((p) => p.classList.toggle('is-active', p.id === `panel-${name}`));
}

// ---------- Modals ----------
function openModal(sel) {
  const o = $(sel);
  o.classList.add('show');
  const m = o.querySelector('.modal');
  if (m) m.classList.add('show');
}
function closeModal(sel) {
  const o = $(sel);
  o.classList.remove('show');
  const m = o.querySelector('.modal');
  if (m) m.classList.remove('show');
}

// ---------- Settings ----------
function openSettings() {
  $('#setBudget').value = user.monthlyBudget ?? '';
  $('#setWage').value = user.hourlyWage ?? '';
  $('#delConfirm').hidden = true;
  $('#delPass').value = '';
  openModal('#settingsOverlay');
}
async function saveSettings(budgetEl, wageEl, overlay) {
  const resp = await api.post('/api/settings', { monthlyBudget: $(budgetEl).value, hourlyWage: $(wageEl).value });
  state = resp;
  user = state.user;
  closeModal(overlay);
  renderGrid();
  renderCart();
  toast('Saved 💾');
}

// ---------- Toast ----------
function toast(msg) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  $('#toasts').appendChild(el);
  setTimeout(() => el.remove(), 1900);
}

// ---------- Confetti ----------
function fireConfetti() {
  const canvas = $('#confetti');
  const ctx = canvas.getContext('2d');
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  const colors = ['#34d399', '#a78bfa', '#f472b6', '#fbbf24', '#60a5fa'];
  const pieces = Array.from({ length: 140 }, () => ({
    x: canvas.width / 2 + (Math.random() - 0.5) * 200,
    y: canvas.height / 2 - 40,
    vx: (Math.random() - 0.5) * 11,
    vy: Math.random() * -13 - 4,
    size: Math.random() * 7 + 4,
    color: colors[(Math.random() * colors.length) | 0],
    rot: Math.random() * Math.PI,
    vr: (Math.random() - 0.5) * 0.3,
  }));
  let frame = 0;
  (function tick() {
    frame++;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (const p of pieces) {
      p.vy += 0.42;
      p.x += p.vx;
      p.y += p.vy;
      p.rot += p.vr;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.6);
      ctx.restore();
    }
    if (frame < 160) requestAnimationFrame(tick);
    else ctx.clearRect(0, 0, canvas.width, canvas.height);
  })();
}

// ---------- App wiring ----------
function wireApp() {
  $('#grid').addEventListener('click', (e) => {
    const add = e.target.closest('[data-add]');
    if (add) addToCart(add.dataset.add);
  });
  $('#catChips').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-cat]');
    if (!chip) return;
    activeCat = chip.dataset.cat;
    renderChips();
    renderGrid();
  });
  $('#cartItems').addEventListener('click', (e) => {
    const inc = e.target.closest('[data-inc]');
    const dec = e.target.closest('[data-dec]');
    if (inc) setQty(inc.dataset.inc, (cart.get(inc.dataset.inc) || 0) + 1);
    if (dec) setQty(dec.dataset.dec, (cart.get(dec.dataset.dec) || 0) - 1);
  });

  $('#cartBtn').addEventListener('click', openCart);
  $('#closeCart').addEventListener('click', closeCart);
  $('#overlay').addEventListener('click', closeCart);
  $('#resistBtn').addEventListener('click', resist);
  $('#modalOverlay').addEventListener('click', (e) => { if (e.target.id === 'modalOverlay') closeModal('#modalOverlay'); });

  $('#tabs').addEventListener('click', (e) => {
    const tab = e.target.closest('.tab');
    if (tab) switchTab(tab.dataset.tab);
  });

  // Account
  $('#settingsBtn').addEventListener('click', openSettings);
  $('#settingsClose').addEventListener('click', () => closeModal('#settingsOverlay'));
  $('#setSave').addEventListener('click', () => saveSettings('#setBudget', '#setWage', '#settingsOverlay'));
  $('#logoutBtn').addEventListener('click', async () => {
    await api.post('/api/auth/logout');
    location.reload();
  });

  // Delete account
  $('#delAccToggle').addEventListener('click', () => {
    $('#delConfirm').hidden = !$('#delConfirm').hidden;
  });
  $('#delAccGo').addEventListener('click', async () => {
    const password = $('#delPass').value;
    if (!password) {
      toast('Enter your password to confirm.');
      return;
    }
    if (!confirm('Permanently delete your account and all its data? This cannot be undone.')) return;
    try {
      await api.post('/api/account/delete', { password });
      location.reload();
    } catch (err) {
      toast('⚠️ ' + err.message);
    }
  });

  // Goals
  $('#goalForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('#goalName').value.trim();
    const target = $('#goalTarget').value;
    if (!name || !target) return;
    try {
      state = await api.post('/api/goals', { name, target });
      user = state.user;
      $('#goalName').value = '';
      $('#goalTarget').value = '';
      renderAll();
      toast('Goal added 🎯');
    } catch (err) {
      toast('⚠️ ' + err.message);
    }
  });
  $('#goalsList').addEventListener('click', async (e) => {
    const act = e.target.closest('[data-goal-activate]');
    const del = e.target.closest('[data-goal-delete]');
    try {
      if (act) {
        state = await api.post(`/api/goals/${act.dataset.goalActivate}/activate`);
        user = state.user;
        renderAll();
      }
      if (del) {
        if (!confirm('Delete this goal?')) return;
        state = await api.del(`/api/goals/${del.dataset.goalDelete}`);
        user = state.user;
        renderAll();
      }
    } catch (err) {
      toast('⚠️ ' + err.message);
    }
  });

  // Temptations
  $('#temptForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = {
      name: $('#temptName').value.trim(),
      price: $('#temptPrice').value,
      url: $('#temptUrl').value.trim(),
      duration: $('#temptDuration').value,
    };
    if (!body.name || !body.price) return;
    try {
      state = await api.post('/api/temptations', body);
      user = state.user;
      $('#temptName').value = '';
      $('#temptPrice').value = '';
      $('#temptUrl').value = '';
      renderAll();
      toast('Cooling off started ⏳');
    } catch (err) {
      toast('⚠️ ' + err.message);
    }
  });
  $('#temptList').addEventListener('click', async (e) => {
    const r = e.target.closest('[data-tresist]');
    const b = e.target.closest('[data-tbought]');
    const c = e.target.closest('[data-tcancel]');
    try {
      if (r) {
        const res = await api.post(`/api/temptations/${r.dataset.tresist}/resist`);
        state = res.state;
        user = state.user;
        renderAll();
        showSuccess(res);
        fireConfetti();
      }
      if (b) {
        state = await api.post(`/api/temptations/${b.dataset.tbought}/bought`);
        user = state.user;
        renderAll();
        toast('Logged honestly. No judgment. 🤝');
      }
      if (c) {
        state = await api.del(`/api/temptations/${c.dataset.tcancel}`);
        user = state.user;
        renderAll();
      }
    } catch (err) {
      toast('⚠️ ' + err.message);
    }
  });

  // Onboarding
  $('#obSave').addEventListener('click', () => saveSettings('#obBudget', '#obWage', '#onboardOverlay'));
  $('#obSkip').addEventListener('click', async () => {
    await api.post('/api/settings', {});
    state = await api.get('/api/state');
    user = state.user;
    closeModal('#onboardOverlay');
  });

  // Reset
  $('#resetBtn').addEventListener('click', async () => {
    if (!confirm('Reset all savings, points, streak and history? This cannot be undone.')) return;
    state = await api.post('/api/reset');
    user = state.user;
    renderAll();
    toast('Progress reset.');
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeModal('#modalOverlay');
      closeModal('#settingsOverlay');
      closeCart();
    }
  });
}

boot().catch((e) => {
  document.body.innerHTML = `<div style="padding:40px;color:#f87171;font-family:sans-serif">Failed to load: ${e.message}</div>`;
});
