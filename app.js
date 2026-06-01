/* ════════════════════════════════════════
   HydrologiQ – app.js (complete)
   ════════════════════════════════════════ */

// ── State ─────────────────────────────────
const state = {
  waterLevel: 80, pumpOn: false,
  elapsedTime: 0, simDuration: 60,
  simRunning: false, simInterval: null,
  history: [80], lastStatus: null,
  capacity: 1000, minLevel: 50, maxLevel: 100,
  alertDismissed: false,
};

// ── EmailJS ────────────────────────────────
const emailConfig = { serviceId:'', templateId:'', publicKey:'', recipient:'', initialized:false };
const notifCooldowns = {};
const notifSentThisRun = {};
const COOLDOWN_MS = 2 * 60 * 1000; // 2 min cooldown

// ── DOM ────────────────────────────────────
const $ = id => document.getElementById(id);
const waterFill    = $('waterFill');
const levelDisplay = $('levelDisplay');
const levelBarFill = $('levelBarFill');
const statusBadge  = $('statusBadge');
const badgeIcon    = $('badgeIcon');
const badgeText    = $('badgeText');
const alertBanner  = $('alertBanner');
const alertText    = $('alertText');
const alertIconEl  = $('alertIcon');
const emptyOverlay = $('emptyOverlay');
const pumpStatus   = $('pumpStatus');
const pumpIconEl   = $('pumpIcon');
const volumeVal    = $('volumeVal');
const volumeSub    = $('volumeSub');
const rateVal      = $('rateVal');
const etaVal       = $('etaVal');
const etaSub       = $('etaSub');
const simBtn       = $('simBtn');
const simBarFill   = $('simBarFill');
const simTimeLabel = $('simTimeLabel');
const logList      = $('logList');
const levelSlider  = $('levelSlider');
const sliderVal    = $('sliderVal');
const statMax      = $('statMax');
const statMin      = $('statMin');
const statAvg      = $('statAvg');
const canvas       = $('historyChart');
const ctx          = canvas.getContext('2d');

/* ════════════════════════════════════════
   SPLASH SCREEN
   ════════════════════════════════════════ */
const splashMessages = [
  'Initializing system...',
  'Connecting sensors...',
  'Loading dashboard...',
  'Calibrating water levels...',
  'System ready!',
];
let msgIdx = 0;
const splashStatusEl = $('splashStatus');
const splashInterval = setInterval(() => {
  if (msgIdx < splashMessages.length) splashStatusEl.textContent = splashMessages[msgIdx++];
}, 580);

window.addEventListener('DOMContentLoaded', () => {
  loadTheme();
  setTimeout(() => {
    clearInterval(splashInterval);
    const splash = $('splash');
    const app    = $('app');
    splash.classList.add('splash-fade-out');
    setTimeout(() => {
      splash.style.display = 'none';
      app.style.display    = 'block';
      loadEmailConfig();
      updateUI(state.waterLevel, state.pumpOn, -3);
      drawChart();
      addLog('🟢 System initialized. Monitoring active.', 'info');
    }, 600);
  }, 3000);
});

/* ════════════════════════════════════════
   ADMIN PANEL
   ════════════════════════════════════════ */
function openAdmin() {
  $('adminOverlay').classList.add('open');
  syncThemeButtons();
}
function closeAdmin() {
  $('adminOverlay').classList.remove('open');
}
function closeAdminIfOutside(e) {
  if (e.target === $('adminOverlay')) closeAdmin();
}
function switchTab(name, btn) {
  // Hide all tab contents
  document.querySelectorAll('.admin-tab-content').forEach(el => el.classList.add('hidden'));
  document.querySelectorAll('.admin-tab').forEach(el => el.classList.remove('active'));
  // Show selected
  $('tab-' + name).classList.remove('hidden');
  btn.classList.add('active');
}

/* ════════════════════════════════════════
   THEME
   ════════════════════════════════════════ */
function loadTheme() {
  const saved = localStorage.getItem('hydrologiq_theme') || 'dark';
  applyTheme(saved);
}
function toggleTheme() {
  const current = document.documentElement.getAttribute('data-theme');
  setTheme(current === 'dark' ? 'light' : 'dark');
}
function setTheme(theme) {
  applyTheme(theme);
  localStorage.setItem('hydrologiq_theme', theme);
  closeAdmin();
  showToast(`Switched to ${theme} mode`);
  setTimeout(drawChart, 100);
}
function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  const isDark = theme === 'dark';
  $('themeIcon').textContent  = isDark ? '☀' : '🌙';
  $('themeLabel').textContent = isDark ? 'LIGHT' : 'DARK';
  syncThemeButtons();
}
function syncThemeButtons() {
  const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
  const btnD = $('btnDark'), btnL = $('btnLight');
  if (btnD && btnL) {
    btnD.classList.toggle('active',  isDark);
    btnL.classList.toggle('active', !isDark);
  }
}

/* ════════════════════════════════════════
   CLOCK
   ════════════════════════════════════════ */
function updateClock() {
  const n = new Date();
  $('liveClock').textContent =
    `${String(n.getHours()).padStart(2,'0')}:${String(n.getMinutes()).padStart(2,'0')}:${String(n.getSeconds()).padStart(2,'0')}`;
}
setInterval(updateClock, 1000);
updateClock();

/* ════════════════════════════════════════
   STATUS HELPERS
   ════════════════════════════════════════ */
function getStatusInfo(level) {
  if (level <= 0)   return {key:'empty',     label:'TANK EMPTY', icon:'⛔', cls:'s-danger',  alertCls:'alert-danger',  color:'var(--red)',   wave:'rgba(180,30,30,0.7)',  water:'linear-gradient(180deg,rgba(180,30,30,0.6),rgba(100,0,0,0.5))'};
  if (level <= 20)  return {key:'near-empty',label:'NEAR EMPTY', icon:'⚠',  cls:'s-danger',  alertCls:'alert-warning', color:'var(--amber)', wave:'rgba(200,120,0,0.75)', water:'linear-gradient(180deg,rgba(200,120,0,0.6),rgba(150,60,0,0.5))'};
  if (level <= 40)  return {key:'low',        label:'LOW',        icon:'↓',  cls:'s-warning', alertCls:'alert-warning', color:'var(--amber)', wave:'rgba(200,150,0,0.7)',  water:'linear-gradient(180deg,rgba(200,150,0,0.55),rgba(130,80,0,0.5))'};
  if (level >= 100) return {key:'full',        label:'FULL',       icon:'✓',  cls:'s-full',   alertCls:'alert-success', color:'var(--green)', wave:'rgba(0,200,120,0.75)', water:'linear-gradient(180deg,rgba(0,200,120,0.6),rgba(0,80,80,0.5))'};
  if (level >= 90)  return {key:'near-full',  label:'NEAR FULL',  icon:'↑',  cls:'s-normal',  alertCls:'alert-info',   color:'var(--aqua)',  wave:'rgba(0,200,200,0.75)', water:'linear-gradient(180deg,rgba(0,180,200,0.65),rgba(0,60,120,0.5))'};
  return                   {key:'normal',     label:'NORMAL',     icon:'≈',  cls:'s-normal',  alertCls:'alert-info',   color:'var(--aqua2)', wave:'rgba(0,130,180,0.75)', water:'linear-gradient(180deg,rgba(0,150,204,0.6),rgba(0,71,255,0.5))'};
}

/* ════════════════════════════════════════
   MAIN UI UPDATER
   ════════════════════════════════════════ */
function updateUI(level, pumpOn, rate) {
  const pct  = Math.max(0, Math.min(100, level));
  const info = getStatusInfo(pct);

  // Tank fill
  waterFill.style.height = `${pct}%`;
  waterFill.querySelector('.water-body').style.background = info.water;
  waterFill.querySelector('.wave1').style.background = info.wave;
  waterFill.querySelector('.wave2').style.background = info.wave;
  emptyOverlay.style.display = pct <= 0 ? 'flex' : 'none';

  // Readout
  levelDisplay.innerHTML   = `${Math.round(pct)}<span>%</span>`;
  levelDisplay.style.color = info.color;
  levelBarFill.style.width = `${pct}%`;
  levelBarFill.style.background = info.color;

  // Badge
  statusBadge.className  = `status-badge ${info.cls}`;
  badgeIcon.textContent  = info.icon;
  badgeText.textContent  = info.label;

  // Volume
  const vol = Math.round((pct / 100) * state.capacity);
  volumeVal.textContent = `${vol.toLocaleString()} L`;
  volumeSub.textContent = `of ${state.capacity.toLocaleString()} L capacity`;

  // Pump
  const pumpCard = $('card-pump');
  if (pumpOn) {
    pumpStatus.textContent = 'ON';
    pumpStatus.style.color = 'var(--green)';
    pumpIconEl.textContent = '⚡';
    pumpCard.style.borderColor = 'rgba(0,255,136,0.3)';
    pumpStatus.classList.add('pump-active');
  } else {
    pumpStatus.textContent = 'OFF';
    pumpStatus.style.color = 'var(--text-dim)';
    pumpIconEl.textContent = '○';
    pumpCard.style.borderColor = '';
    pumpStatus.classList.remove('pump-active');
  }

  // Rate & ETA
  rateVal.textContent = rate > 0 ? `+${rate}%/s` : `${rate}%/s`;
  rateVal.style.color = rate > 0 ? 'var(--green)' : (rate < 0 ? 'var(--red)' : 'var(--text-dim)');
  if (pumpOn && rate > 0) {
    etaVal.textContent = `~${Math.ceil((state.maxLevel - pct) / rate)}s`;
    etaSub.textContent = 'Until full';
  } else if (!pumpOn && rate < 0) {
    const steps = (pct - state.minLevel) / Math.abs(rate);
    etaVal.textContent = steps > 0 ? `~${Math.ceil(steps)}s` : '--';
    etaSub.textContent = 'Until pump triggers';
  } else {
    etaVal.textContent = '--';
    etaSub.textContent = 'Stable';
  }

  // Alert + notification
  if (info.key !== state.lastStatus) {
    state.lastStatus = info.key;
    state.alertDismissed = false;
    showAlert(info);
    triggerNotification(info.key, pct);
  }

  // Slider sync
  levelSlider.value = Math.round(pct);
  sliderVal.textContent = `${Math.round(pct)}%`;
  levelSlider.style.setProperty('--slider-pct', `${pct}%`);

  // Stats
  const h = state.history;
  if (h.length) {
    statMax.textContent = `${Math.max(...h)}%`;
    statMin.textContent = `${Math.min(...h)}%`;
    statAvg.textContent = `${Math.round(h.reduce((a,b)=>a+b,0)/h.length)}%`;
  }
}

/* ════════════════════════════════════════
   ALERT BANNER
   ════════════════════════════════════════ */
function showAlert(info) {
  if (state.alertDismissed) return;
  const msgs = {
    'empty':      '⛔ CRITICAL: Tank is completely empty! Take action immediately.',
    'near-empty': '⚠  WARNING: Water level is below 20%. Refill soon.',
    'low':        '↓  NOTICE: Water level is low. Pump is now active.',
    'near-full':  '↑  NOTICE: Tank is nearly full. Pump will stop soon.',
    'full':       '✅ Tank is fully filled. Pump switched off.',
    'normal':     '≈  Water level is within normal operating range.',
  };
  alertBanner.className     = `alert-banner ${info.alertCls}`;
  alertBanner.style.display = 'flex';
  alertIconEl.textContent   = info.icon;
  alertText.textContent     = msgs[info.key] || 'Status updated.';
}
function dismissAlert() {
  alertBanner.style.display = 'none';
  state.alertDismissed = true;
}

/* ════════════════════════════════════════
   SIMULATION (mirrors Arduino logic)
   ════════════════════════════════════════ */
function simulationStep() {
  if (state.elapsedTime >= state.simDuration) { stopSimulation(true); return; }

  let prev = state.waterLevel, rate = 0;

  if (state.waterLevel <= state.minLevel) {
    state.pumpOn = true; state.waterLevel += 5; rate = 5;
    addLog('⚠ Water LOW! Level: ' + prev + '% → Pump ON', 'warning');
    // Directly fire near-empty / empty alerts at pump trigger point
    if (prev <= 0)  triggerNotification('empty',      prev);
    if (prev <= 20) triggerNotification('near-empty', prev);
  } else if (state.waterLevel >= state.maxLevel) {
    state.pumpOn = false; state.waterLevel -= 3; rate = -3;
    addLog('✓ Water FULL. Level: ' + prev + '% → Pump OFF', 'success');
    // Directly fire full alert the moment tank hits max
    triggerNotification('full', prev);
  } else {
    if (state.pumpOn) { state.waterLevel += 5; rate = 5; }
    else              { state.waterLevel -= 3; rate = -3; }
    // Fire near-full alert when approaching max
    if (state.waterLevel >= 90) triggerNotification('near-full', state.waterLevel);
    addLog('≈ Level: ' + Math.round(state.waterLevel) + '%', 'info');
  }

  state.waterLevel = Math.max(0, Math.min(100, state.waterLevel));
  state.history.push(Math.round(state.waterLevel));
  state.elapsedTime++;

  const pct = (state.elapsedTime / state.simDuration) * 100;
  simBarFill.style.width   = `${pct}%`;
  simTimeLabel.textContent = `${state.elapsedTime} / ${state.simDuration}s`;

  updateUI(state.waterLevel, state.pumpOn, rate);
  drawChart();
}

function toggleSimulation() { state.simRunning ? pauseSimulation() : startSimulation(); }

function startSimulation() {
  if (state.elapsedTime >= state.simDuration) resetSimulation();
  state.simRunning  = true;
  simBtn.textContent = '⏸ PAUSE'; simBtn.classList.add('running');
  state.simInterval = setInterval(simulationStep, 1000);
  addLog('▶ Simulation started', 'info');
  showToast('Simulation running…');
}
function pauseSimulation() {
  state.simRunning = false; clearInterval(state.simInterval);
  simBtn.textContent = '▶ RESUME'; simBtn.classList.remove('running');
  addLog('⏸ Simulation paused', 'info');
}
function stopSimulation(complete = false) {
  state.simRunning = false; clearInterval(state.simInterval);
  simBtn.textContent = '▶ START SIMULATION'; simBtn.classList.remove('running');
  if (complete) { addLog('✅ Simulation complete!', 'success'); showToast('Simulation complete!'); }
}
function resetSimulation() {
  stopSimulation();
  state.waterLevel  = 80; state.pumpOn      = false;
  state.elapsedTime = 0;  state.history     = [80];
  state.lastStatus  = null; state.alertDismissed = false;
  Object.keys(notifSentThisRun).forEach(k => delete notifSentThisRun[k]);
  simBarFill.style.width   = '0%';
  simTimeLabel.textContent = `0 / ${state.simDuration}s`;
  simBtn.textContent       = '▶ START SIMULATION';
  alertBanner.style.display = 'none';
  updateUI(80, false, -3); drawChart();
  addLog('↺ System reset to 80%', 'info');
  showToast('Reset complete');
}

/* ════════════════════════════════════════
   SLIDER
   ════════════════════════════════════════ */
levelSlider.addEventListener('input', () => {
  if (state.simRunning) { pauseSimulation(); showToast('Simulation paused — manual override'); }
  const v = parseInt(levelSlider.value);
  state.waterLevel = v;
  sliderVal.textContent = `${v}%`;
  levelSlider.style.setProperty('--slider-pct', `${v}%`);
  updateUI(v, state.pumpOn, state.pumpOn ? 5 : -3);
  state.history.push(v); drawChart();
});

/* ════════════════════════════════════════
   TANK CONFIG (from admin panel)
   ════════════════════════════════════════ */
function savetankConfig() {
  state.capacity    = parseInt($('tankCapacity').value)    || 1000;
  state.minLevel    = parseInt($('minLevel').value)        || 50;
  state.maxLevel    = parseInt($('maxLevel').value)        || 100;
  state.simDuration = parseInt($('simDurationInput').value)|| 60;
  simTimeLabel.textContent = `${state.elapsedTime} / ${state.simDuration}s`;
  updateUI(state.waterLevel, state.pumpOn, 0);
  const s = $('tankConfigStatus');
  s.textContent = '✅ Tank config saved!'; s.className = 'notif-status success';
  setTimeout(() => { s.textContent = ''; }, 3000);
  showToast('Tank config saved');
}

/* ════════════════════════════════════════
   LOG
   ════════════════════════════════════════ */
function addLog(msg, type = 'info') {
  const now = new Date();
  const ts  = `${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}:${String(now.getSeconds()).padStart(2,'0')}`;
  const el  = document.createElement('div');
  el.className = `log-entry log-${type} log-new`;
  el.innerHTML = `<span class="log-time">${ts}</span><span class="log-msg">${msg}</span>`;
  logList.prepend(el);
  while (logList.children.length > 100) logList.lastElementChild.remove();
}
function clearLog() {
  logList.innerHTML = '';
  addLog('🗑 Log cleared', 'info');
}

/* ════════════════════════════════════════
   EXPORT LOG
   ════════════════════════════════════════ */
function exportLog() {
  const entries = Array.from(logList.querySelectorAll('.log-entry'));
  const lines   = entries.map(e => {
    const t = e.querySelector('.log-time')?.textContent || '';
    const m = e.querySelector('.log-msg')?.textContent  || '';
    return `[${t}] ${m}`;
  });
  const blob = new Blob([lines.join('\n')], { type: 'text/plain' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href = url; a.download = `HydrologiQ_log_${Date.now()}.txt`;
  a.click(); URL.revokeObjectURL(url);
  showToast('Log exported!');
}

/* ════════════════════════════════════════
   CLEAR ALL DATA
   ════════════════════════════════════════ */
function clearAllData() {
  if (!confirm('Clear all saved data and reset the dashboard?')) return;
  localStorage.clear();
  resetSimulation();
  showToast('All data cleared');
  addLog('🗑 All stored data cleared', 'warning');
}

/* ════════════════════════════════════════
   TOAST
   ════════════════════════════════════════ */
let toastTimer;
function showToast(msg) {
  const t = $('toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2500);
}

/* ════════════════════════════════════════
   HISTORY CHART
   ════════════════════════════════════════ */
function drawChart() {
  const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
  const w = canvas.width, h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  const data = state.history.slice(-60);
  if (data.length < 2) return;

  // Grid lines
  ctx.strokeStyle = isDark ? 'rgba(0,212,255,0.06)' : 'rgba(0,100,180,0.08)';
  ctx.lineWidth   = 1;
  [25,50,75].forEach(pct => {
    const y = h - (pct/100)*h;
    ctx.beginPath(); ctx.moveTo(0,y); ctx.lineTo(w,y); ctx.stroke();
  });

  // Danger zone
  ctx.fillStyle = isDark ? 'rgba(255,59,59,0.04)' : 'rgba(200,34,0,0.04)';
  ctx.fillRect(0, h-(20/100)*h, w, (20/100)*h);

  // Gradient fill
  const grad = ctx.createLinearGradient(0,0,0,h);
  if (isDark) { grad.addColorStop(0,'rgba(0,212,255,0.35)'); grad.addColorStop(1,'rgba(0,71,255,0)'); }
  else        { grad.addColorStop(0,'rgba(0,100,180,0.25)'); grad.addColorStop(1,'rgba(0,100,180,0)'); }

  ctx.beginPath();
  data.forEach((v,i) => {
    const x=(i/(data.length-1))*w, y=h-(v/100)*h;
    i===0 ? ctx.moveTo(x,y) : ctx.lineTo(x,y);
  });
  ctx.lineTo(w,h); ctx.lineTo(0,h); ctx.closePath();
  ctx.fillStyle = grad; ctx.fill();

  // Line
  ctx.beginPath();
  data.forEach((v,i) => {
    const x=(i/(data.length-1))*w, y=h-(v/100)*h;
    i===0 ? ctx.moveTo(x,y) : ctx.lineTo(x,y);
  });
  ctx.strokeStyle = isDark ? 'rgba(0,212,255,0.85)' : 'rgba(0,100,180,0.9)';
  ctx.lineWidth=1.8; ctx.lineJoin='round'; ctx.stroke();

  // Current dot
  const last = data[data.length-1];
  const dotColor = isDark ? '#00d4ff' : '#0077bb';
  ctx.beginPath(); ctx.arc(w-2, h-(last/100)*h, 4, 0, Math.PI*2);
  ctx.fillStyle=dotColor; ctx.shadowColor=dotColor; ctx.shadowBlur=8; ctx.fill(); ctx.shadowBlur=0;
}

/* ════════════════════════════════════════
   EMAIL NOTIFICATIONS
   ════════════════════════════════════════ */
function saveEmailConfig() {
  emailConfig.recipient  = $('recipientEmail').value.trim();
  emailConfig.serviceId  = $('ejsServiceId').value.trim();
  emailConfig.templateId = $('ejsTemplateId').value.trim();
  emailConfig.publicKey  = $('ejsPublicKey').value.trim();

  if (!emailConfig.recipient || !emailConfig.serviceId || !emailConfig.templateId || !emailConfig.publicKey) {
    setNotifStatus('⚠ Please fill in all fields', 'error'); return;
  }
  emailjs.init(emailConfig.publicKey);
  emailConfig.initialized = true;
  localStorage.setItem('hydrologiq_email_config', JSON.stringify({
    recipient: emailConfig.recipient, serviceId: emailConfig.serviceId,
    templateId: emailConfig.templateId, publicKey: emailConfig.publicKey,
  }));
  setNotifStatus('✅ Configuration saved!', 'success');
  addLog('📧 Email notifications configured', 'success');
  showToast('Email config saved!');
}

function loadEmailConfig() {
  const saved = localStorage.getItem('hydrologiq_email_config');
  if (!saved) return;
  try {
    const cfg = JSON.parse(saved);
    emailConfig.recipient  = cfg.recipient  || '';
    emailConfig.serviceId  = cfg.serviceId  || '';
    emailConfig.templateId = cfg.templateId || '';
    emailConfig.publicKey  = cfg.publicKey  || '';
    $('recipientEmail').value = emailConfig.recipient;
    $('ejsServiceId').value   = emailConfig.serviceId;
    $('ejsTemplateId').value  = emailConfig.templateId;
    $('ejsPublicKey').value   = emailConfig.publicKey;
    if (emailConfig.publicKey) {
      emailjs.init(emailConfig.publicKey);
      emailConfig.initialized = true;
      setNotifStatus('✅ Config loaded from storage', 'success');
      setTimeout(() => setNotifStatus('', ''), 3000);
    }
  } catch(e) { console.warn('Email config error:', e); }
}

function sendTestEmail() {
  if (!emailConfig.initialized || !emailConfig.recipient) {
    setNotifStatus('⚠ Save your config first!', 'error'); return;
  }
  setNotifStatus('⏳ Sending test email…', 'sending');
  sendEmail('🧪 TEST ALERT', state.waterLevel, 'This is a test notification from HydrologiQ.')
    .then(() => {
      setNotifStatus('✅ Test email sent! Check your inbox.', 'success');
      addLog('📧 Test email sent successfully', 'success');
    })
    .catch(err => {
      setNotifStatus(`❌ Failed: ${err.text || err}`, 'error');
      addLog(`❌ Email failed: ${err.text || err}`, 'danger');
    });
}

function sendEmail(alertType, level, message) {
  const vol = Math.round((level / 100) * state.capacity);
  return emailjs.send(emailConfig.serviceId, emailConfig.templateId, {
    to_email:    emailConfig.recipient,
    alert_type:  alertType,
    water_level: `${Math.round(level)}%`,
    volume:      `${vol} L`,
    time:        new Date().toLocaleString(),
    message,
  });
}

function triggerNotification(statusKey, level) {
  if (!emailConfig.initialized || !emailConfig.recipient) return;

  // Only fire for the 4 alertable states
  const toggleMap = {
    'empty':      $('notifEmpty'),
    'near-empty': $('notifNearEmpty'),
    'full':       $('notifFull'),
    'near-full':  $('notifNearFull'),
  };
  const toggle = toggleMap[statusKey];
  if (!toggle || !toggle.checked) return;

  // Per-run dedup: only send each alert once per simulation run
  if (notifSentThisRun[statusKey]) return;

  // Global cooldown safety (2 min)
  const now = Date.now();
  if (notifCooldowns[statusKey] && (now - notifCooldowns[statusKey]) < COOLDOWN_MS) return;

  const labels = {
    'empty':      '🚨 TANK EMPTY',
    'near-empty': '⚠️ NEAR EMPTY',
    'full':       '✅ TANK FULL',
    'near-full':  '💧 NEAR FULL',
  };
  const msgs = {
    'empty':      '🚨 CRITICAL: Your tank is completely empty! Immediate action needed.',
    'near-empty': '⚠️ Water level has dropped below 20%. Please refill soon.',
    'full':       '✅ Your tank is now fully filled. Pump has switched off.',
    'near-full':  '💧 Your tank is nearly full (>=90%). Pump will stop soon.',
  };

  // Mark sent immediately to prevent duplicate triggers
  notifSentThisRun[statusKey] = true;
  notifCooldowns[statusKey]   = now;

  addLog(`📧 Sending alert: ${labels[statusKey]}`, 'info');
  setNotifStatus('⏳ Sending alert...', 'sending');

  sendEmail(labels[statusKey], level, msgs[statusKey])
    .then(() => {
      setNotifStatus('✅ Alert sent: ' + labels[statusKey], 'success');
      addLog('📧 Email sent: ' + labels[statusKey], 'success');
      setTimeout(() => setNotifStatus('', ''), 4000);
    })
    .catch(err => {
      // Allow retry on failure
      notifSentThisRun[statusKey] = false;
      setNotifStatus('❌ Email failed: ' + (err.text || err), 'error');
      addLog('❌ Email failed: ' + (err.text || err), 'danger');
    });
}

function setNotifStatus(msg, type) {
  const el = $('notifStatus');
  if (el) { el.textContent = msg; el.className = `notif-status ${type}`; }
}