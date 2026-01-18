// Barber Turnos (VIP) - single-file app logic

// ===== PWA / SW =====
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

// ===== HAPTIC + CLICK ULTRA SUTIL (iPhone-friendly) =====
let audioCtx = null;

function ensureAudio(){
  if (audioCtx) return true;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return false;
  audioCtx = new Ctx();
  return true;
}

async function unlockAudio(){
  if (!ensureAudio()) return;
  try{
    if (audioCtx.state === 'suspended') await audioCtx.resume();
  }catch(_){ }
}

function iosClick(type = 'soft'){
  if (!ensureAudio()) return;
  if (audioCtx.state === 'suspended'){
    audioCtx.resume?.().catch(()=>{});
  }

  const t0 = audioCtx.currentTime;
  const dur = (type === 'delete') ? 0.030 : 0.018;
  const freq = (type === 'delete') ? 170 : 240;
  const gainPeak = (type === 'delete') ? 0.045 : 0.028; // very low

  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();

  osc.type = 'triangle';
  osc.frequency.setValueAtTime(freq, t0);
  osc.frequency.exponentialRampToValueAtTime(freq * 0.82, t0 + dur);

  gain.gain.setValueAtTime(0.00001, t0);
  gain.gain.exponentialRampToValueAtTime(gainPeak, t0 + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.00001, t0 + dur);

  osc.connect(gain);
  gain.connect(audioCtx.destination);

  osc.start(t0);
  osc.stop(t0 + dur + 0.01);
}

function haptic(pattern){
  try{ if (navigator.vibrate) navigator.vibrate(pattern); }catch(_){ }
}

function feedback(kind = 'soft'){
  if (kind === 'delete'){
    haptic([18,30,18]);
    iosClick('delete');
    return;
  }
  if (kind === 'warn'){
    haptic([10,20,10]);
    iosClick('soft');
    return;
  }
  haptic([8]);
  iosClick('soft');
}

window.addEventListener('touchstart', unlockAudio, { once: true, passive: true });
window.addEventListener('click', unlockAudio, { once: true });

// ===== RING (ARO CENTRAL) =====
const ringBtn = document.getElementById('ringBtn');
const ringProgress = document.getElementById('ringProgress');
const ringCap = document.getElementById('ringCap');
const ringState = document.getElementById('ringState');
const ringTime = document.getElementById('ringTime');
const ringEnd = document.getElementById('ringEnd');
const ringMeta = document.getElementById('ringMeta');

const R = 78;
const C = 2 * Math.PI * R;
ringProgress.style.strokeDasharray = `${C}`;
ringProgress.style.strokeDashoffset = `${C}`;

let running = false;
let baseMs = 0;
let startTs = 0;
let rafId = null;
let lastMode = 'normal';
let warnedOvertime = false;

let currentService = null;   // {serviceKey, speed, durationMin, startedAtTs}
let nextReady = null;        // {serviceKey, speed, durationMin}
let dayLog = [];             // basic day log (MVP)

function pad2(n){ return String(n).padStart(2, '0'); }

function fmtMMSS(ms){
  const s = Math.max(0, Math.floor(ms/1000));
  const m = Math.floor(s/60);
  const r = s % 60;
  return `${pad2(m)}:${pad2(r)}`;
}

function fmtHHMM(ts){
  const d = new Date(ts);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function setMode(mode){ ringBtn.dataset.mode = mode; }

function setProgress(p01){
  const offset = C * (1 - p01);
  ringProgress.style.strokeDashoffset = `${offset}`;

  const angle = (Math.PI * 2) * p01 - Math.PI/2;
  const cx = 100 + Math.cos(angle) * R;
  const cy = 100 + Math.sin(angle) * R;
  ringCap.setAttribute('cx', cx.toFixed(2));
  ringCap.setAttribute('cy', cy.toFixed(2));
  ringCap.style.opacity = running ? '0.9' : '0';
}

function tick(){
  const now = Date.now();
  const elapsed = now - startTs;

  if (elapsed <= baseMs){
    setMode('normal');
    if (lastMode !== 'normal'){
      lastMode = 'normal';
      warnedOvertime = false;
    }

    ringState.textContent = 'FINALIZAR';
    ringTime.textContent = fmtMMSS(baseMs - elapsed);

    const endTs = startTs + baseMs;
    ringEnd.textContent = `Termina ${fmtHHMM(endTs)}`;
    ringEnd.style.opacity = '1';

    ringMeta.textContent = currentService ? `En proceso: ${serviceLabel(currentService.serviceKey)}` : 'En proceso';

    setProgress(elapsed / baseMs);
  } else {
    setMode('overtime');
    if (lastMode !== 'overtime'){
      lastMode = 'overtime';
      if (!warnedOvertime){
        feedback('warn');
        warnedOvertime = true;
      }
    }

    ringState.textContent = 'FINALIZAR';
    ringTime.textContent = `+${fmtMMSS(elapsed - baseMs)}`;
    ringEnd.textContent = 'Fuera de horario';
    ringEnd.style.opacity = '0.75';
    ringMeta.textContent = currentService ? `Demora: ${serviceLabel(currentService.serviceKey)}` : 'Demora';

    const over = elapsed - baseMs;
    const cycle = (over % baseMs) / baseMs;
    setProgress(cycle);
  }

  rafId = requestAnimationFrame(tick);
}

function startTimer(durationMs){
  // feedback here is enough; keep it consistent
  feedback('open');

  running = true;
  baseMs = durationMs;
  startTs = Date.now();
  lastMode = 'normal';
  warnedOvertime = false;

  setMode('normal');
  ringCap.style.opacity = '0.9';

  cancelAnimationFrame(rafId);
  rafId = requestAnimationFrame(tick);
}

function stopTimer(){
  feedback('soft');

  running = false;
  cancelAnimationFrame(rafId);
  rafId = null;

  setMode('normal');
  ringState.textContent = 'INICIAR';
  ringTime.textContent = '--:--';
  ringEnd.textContent = 'Termina --:--';

  if (nextReady){
    ringMeta.textContent = `Siguiente: ${serviceLabel(nextReady.serviceKey)}`;
    ringEnd.textContent = 'Listo para iniciar';
  } else {
    ringMeta.textContent = 'Libre';
  }

  setProgress(0);
  ringCap.style.opacity = '0';
}

// ===== SERVICES / RULES =====
const SERVICE_BASE_MIN = {
  cut: 30,
  cutBeard: 45,
  cutBeardSeal: 60,
  color: 170,
  perm: 160,
  cutSeal: 30 // base cut, seal adds by speed
};

const SEAL_DELTA_MIN = { fast: 15, normal: 20, slow: 25 };

function speedDeltaMin(serviceKey, speed){
  if (speed === 'normal') return 0;
  if (speed === 'fast') return -10;

  const base = (serviceKey === 'cutSeal')
    ? SERVICE_BASE_MIN.cut + SEAL_DELTA_MIN.normal
    : SERVICE_BASE_MIN[serviceKey];

  return (base > 60) ? 15 : 10;
}

function calcDurationMin(serviceKey, speed){
  if (serviceKey === 'cutSeal'){
    return SERVICE_BASE_MIN.cut + SEAL_DELTA_MIN[speed];
  }
  const base = SERVICE_BASE_MIN[serviceKey];
  return Math.max(5, base + speedDeltaMin(serviceKey, speed));
}

function serviceLabel(key){
  return {
    cut: 'Corte',
    cutBeard: 'Corte + Barba',
    cutSeal: 'Corte + Sellado',
    cutBeardSeal: 'Corte + Barba + Sellado',
    color: 'Color',
    perm: 'Permanente'
  }[key] || key;
}

function speedLabel(s){
  return s === 'fast' ? 'Rápido' : (s === 'slow' ? 'Lento' : 'Normal');
}

function fmtClockHHMM(ts){ return fmtHHMM(ts); }

// Limits + threshold
const LIMITS = [
  { label: '13:00', hour: 13, min: 0 },
  { label: '22:00', hour: 22, min: 0 }
];
const YELLOW_THRESHOLD_MIN = 10;

function getActiveLimit(nowTs){
  const d = new Date(nowTs);
  const minutesNow = d.getHours()*60 + d.getMinutes();
  const limit = (minutesNow < 13*60) ? LIMITS[0] : LIMITS[1];
  const limitTs = new Date(d);
  limitTs.setHours(limit.hour, limit.min, 0, 0);
  return { limit, limitTs: limitTs.getTime() };
}

function classifyByLimit(endTs){
  const { limitTs } = getActiveLimit(Date.now());
  if (endTs > limitTs) return { color: 'red' };
  if (limitTs - endTs <= YELLOW_THRESHOLD_MIN*60000) return { color: 'yellow' };
  return { color: 'ok' };
}

// ===== QUEUE =====
const queueList = document.getElementById('queueList');
let queue = []; // {serviceKey, speed, durationMin, startTs, endTs, status}

function buildPlanForNewItem(nowTs, serviceKey, speed, durationMin){
  if (!running){
    const startNew = nowTs;
    return { startTs: startNew, endTs: startNew + durationMin*60000, becomesCurrent: true };
  }

  const currentEstimatedEnd = startTs + baseMs;
  const lastEnd = queue.length ? queue[queue.length - 1].endTs : currentEstimatedEnd;
  const startNew = lastEnd;
  return { startTs: startNew, endTs: startNew + durationMin*60000, becomesCurrent: false };
}

function rebuildQueuePlans(){
  const now = Date.now();
  let cursor = running ? (startTs + baseMs) : now;

  queue = queue.map((it) => {
    const s = cursor;
    const e = s + it.durationMin*60000;
    cursor = e;
    const cls = classifyByLimit(e);
    return { ...it, startTs: s, endTs: e, status: cls.color };
  });
}

function waitMinutes(startTs_){
  const w = Math.ceil((startTs_ - Date.now())/60000);
  return Math.max(0, w);
}

function getLastPlannedEndTs(){
  const now = Date.now();
  const baseEnd = running ? (startTs + baseMs) : now;
  if (queue.length) return queue[queue.length - 1].endTs;
  return baseEnd;
}

const addClientBtn = document.getElementById('addClientBtn');
function updateAddButtonState(){
  const lastEndTs = getLastPlannedEndTs();
  const cls = classifyByLimit(lastEndTs);
  addClientBtn.dataset.state = cls.color === 'ok' ? 'ok' : cls.color;
}

function serviceIconSvg(key){
  const common = `width="20" height="20" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" class="svc-ic"`;
  const icons = {
    cut: `
      <svg ${common}>
        <path d="M4.5 6.5l6 6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
        <path d="M10.5 12.5l-6 6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
        <path d="M13.2 5.8l5 5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
        <path d="M19 4.9l-2.1 2.1" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
        <path d="M12.9 11l-2.1 2.1" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
      </svg>
    `,
    cutBeard: `
      <svg ${common}>
        <path d="M12 3c3 0 5 2 5 5v2c0 4-2.2 7-5 7s-5-3-5-7V8c0-3 2-5 5-5Z" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>
        <path d="M8.5 11.5c1.2 1 2.4 1.5 3.5 1.5s2.3-.5 3.5-1.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
        <path d="M9 20h6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
      </svg>
    `,
    cutSeal: `
      <svg ${common}>
        <path d="M7 7l10 10" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
        <path d="M17 7L7 17" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
        <path d="M12 20c3-1 4-3 4-5 0-1.6-1-3.2-2.4-4.6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
      </svg>
    `,
    cutBeardSeal: `
      <svg ${common}>
        <path d="M12 3c3 0 5 2 5 5v2c0 4-2.2 7-5 7s-5-3-5-7V8c0-3 2-5 5-5Z" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>
        <path d="M18.5 18.5c-1.1 2-3 3.1-6.5 3.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
        <path d="M19 10.5c.6 1.2.6 2.3 0 3.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
      </svg>
    `,
    color: `
      <svg ${common}>
        <path d="M12 3c3.5 2.2 6 5.3 6 8.2 0 3.2-2.7 5.8-6 5.8s-6-2.6-6-5.8C6 8.3 8.5 5.2 12 3Z" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>
        <path d="M9 21h6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
      </svg>
    `,
    perm: `
      <svg ${common}>
        <path d="M8 8c2-2 6-2 8 0s2 6 0 8-6 2-8 0" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
        <path d="M9 15c1.2 1.2 4.8 1.2 6 0" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
      </svg>
    `
  };
  return icons[key] || `<svg ${common}><path d="M12 12h.01" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>`;
}

function renderQueue(){
  queueList.innerHTML = '';

  queue.forEach((it, idx) => {
    const wrap = document.createElement('div');
    wrap.className = 'swipe-item' + (idx === 0 ? ' is-next' : '');
    wrap.dataset.idx = String(idx);

    const border = it.status === 'red'
      ? 'rgba(255,43,74,0.34)'
      : it.status === 'yellow'
      ? 'rgba(255,220,80,0.28)'
      : 'rgba(127,231,255,0.20)';

    const wait = waitMinutes(it.startTs);

    wrap.innerHTML = `
      <div class="swipe-delete">
        <button class="delete-btn" type="button" data-del="${idx}" aria-label="Eliminar">Eliminar</button>
      </div>

      <div class="swipe-content" style="border-color:${border}">
        <div class="q-left">
          <div class="avatar">${serviceIconSvg(it.serviceKey)}</div>
          <div class="q-main">
            <div class="q-title">
              ${idx === 0 ? `<span class="next-badge">PRÓXIMO</span>` : ``}
              ${serviceLabel(it.serviceKey)}
            </div>
            <div class="q-badges">
              <span class="badge">${speedLabel(it.speed)} · ${it.durationMin}m</span>
              <span class="badge">Espera: ${wait}m</span>
            </div>
          </div>
        </div>
        <div class="q-right">
          <div class="q-wait">${wait}m</div>
          <div class="q-times">
            Inicio ${fmtClockHHMM(it.startTs)}<br/>
            Fin ${fmtClockHHMM(it.endTs)}
          </div>
          <div class="chev">›</div>
        </div>
      </div>
    `;

    queueList.appendChild(wrap);
  });

  updateAddButtonState();
}

function closeOpenSwipe(){
  const open = document.querySelector('.swipe-item.is-open');
  if (open) open.classList.remove('is-open');
}

// ===== FINALIZE / START FROM QUEUE (manual) =====
function finalizeCurrent(){
  const endTs = Date.now();

  if (currentService){
    const realMin = Math.max(1, Math.round((endTs - currentService.startedAtTs)/60000));
    dayLog.push({
      serviceKey: currentService.serviceKey,
      speed: currentService.speed,
      startTs: currentService.startedAtTs,
      endTs,
      estimatedMin: currentService.durationMin,
      realMin
    });
  }

  currentService = null;
  stopTimer();

  // rebuild queue based on actual finish (now)
  rebuildQueuePlans();

  if (queue.length){
    nextReady = {
      serviceKey: queue[0].serviceKey,
      speed: queue[0].speed,
      durationMin: queue[0].durationMin
    };
    ringMeta.textContent = `Siguiente: ${serviceLabel(nextReady.serviceKey)}`;
    ringEnd.textContent = 'Listo para iniciar';
  } else {
    nextReady = null;
    ringMeta.textContent = 'Libre';
    ringEnd.textContent = 'Termina --:--';
  }

  renderQueue();
  updateAddButtonState();
}

function startFromQueueHead(){
  if (!queue.length || !nextReady) return;

  const item = queue.shift();

  currentService = {
    serviceKey: item.serviceKey,
    speed: item.speed,
    durationMin: item.durationMin,
    startedAtTs: Date.now()
  };

  nextReady = null;
  startTimer(item.durationMin*60000);

  rebuildQueuePlans();
  renderQueue();
  updateAddButtonState();
}

// ===== MODAL =====
const clientModal = document.getElementById('clientModal');
const modalCloseBtn = document.getElementById('modalCloseBtn');
const modalSubtitle = document.getElementById('modalSubtitle');
const stepSpeed = document.getElementById('stepSpeed');
const stepService = document.getElementById('stepService');
const chipSpeed = document.getElementById('chipSpeed');
const chipHint = document.getElementById('chipHint');
const limitAlert = document.getElementById('limitAlert');
const alertMsg = document.getElementById('alertMsg');
const alertCancel = document.getElementById('alertCancel');
const alertOk = document.getElementById('alertOk');

let selectedSpeed = null;
let pendingSelection = null;

function openModal(){
  feedback('open');
  clientModal.classList.add('is-open');
  clientModal.setAttribute('aria-hidden','false');
  resetModal();
}

function closeModal(){
  feedback('soft');
  clientModal.classList.remove('is-open');
  clientModal.setAttribute('aria-hidden','true');
}

function resetModal(){
  selectedSpeed = null;
  pendingSelection = null;
  limitAlert.classList.add('is-hidden');

  modalSubtitle.textContent = 'Elegí velocidad';
  stepSpeed.classList.remove('is-hidden');
  stepService.classList.add('is-hidden');

  clientModal.querySelectorAll('.bubble').forEach(b => b.classList.remove('is-selected'));

  chipSpeed.textContent = 'Velocidad: —';
  chipHint.textContent = 'Elegí un servicio';
}

addClientBtn.addEventListener('click', openModal);
modalCloseBtn.addEventListener('click', closeModal);

clientModal.addEventListener('click', (e) => {
  const close = e.target?.dataset?.close === 'true';
  if (close) closeModal();
});

// Speed step
stepSpeed.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-speed]');
  if (!btn) return;

  feedback('select');
  selectedSpeed = btn.dataset.speed;

  stepSpeed.querySelectorAll('[data-speed]').forEach(b => b.classList.remove('is-selected'));
  btn.classList.add('is-selected');

  modalSubtitle.textContent = 'Elegí servicio';
  chipSpeed.textContent = `Velocidad: ${selectedSpeed === 'fast' ? 'Rápido' : selectedSpeed === 'slow' ? 'Lento' : 'Normal'}`;

  stepSpeed.classList.add('is-hidden');
  stepService.classList.remove('is-hidden');
});

// Service step
stepService.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-service]');
  if (!btn || !selectedSpeed) return;

  feedback('select');

  const serviceKey = btn.dataset.service;
  stepService.querySelectorAll('[data-service]').forEach(b => b.classList.remove('is-selected'));
  btn.classList.add('is-selected');

  const durationMin = calcDurationMin(serviceKey, selectedSpeed);
  chipHint.textContent = `Tiempo: ${durationMin} min`;

  const now = Date.now();
  const plan = buildPlanForNewItem(now, serviceKey, selectedSpeed, durationMin);
  const cls = classifyByLimit(plan.endTs);

  if (cls.color === 'red'){
    feedback('warn');
    pendingSelection = { serviceKey, speed: selectedSpeed, durationMin, plan, cls };
    const { limitTs } = getActiveLimit(now);
    alertMsg.textContent = `Terminarías ${fmtClockHHMM(plan.endTs)} (límite ${fmtClockHHMM(limitTs)}).`;
    limitAlert.classList.remove('is-hidden');
    return;
  }

  applyNewItem({ serviceKey, speed: selectedSpeed, durationMin, plan, cls });
  closeModal();
});

alertCancel.addEventListener('click', () => {
  feedback('soft');
  pendingSelection = null;
  limitAlert.classList.add('is-hidden');
});

alertOk.addEventListener('click', () => {
  if (!pendingSelection) return;
  feedback('open');
  applyNewItem(pendingSelection);
  pendingSelection = null;
  closeModal();
});

function applyNewItem(sel){
  const { serviceKey, speed, durationMin, plan } = sel;

  if (plan.becomesCurrent){
    currentService = { serviceKey, speed, durationMin, startedAtTs: Date.now() };
    nextReady = null;
    startTimer(durationMin*60000);
    updateAddButtonState();
    return;
  }

  queue.push({
    serviceKey,
    speed,
    durationMin,
    startTs: plan.startTs,
    endTs: plan.endTs,
    status: classifyByLimit(plan.endTs).color
  });

  rebuildQueuePlans();
  renderQueue();
  updateAddButtonState();
}

// ===== RING CLICK BEHAVIOR (manual next) =====
ringBtn.addEventListener('click', () => {
  if (running){
    feedback('soft');
    finalizeCurrent();
    return;
  }

  if (nextReady){
    feedback('open');
    startFromQueueHead();
    return;
  }

  openModal();
});

// ===== SWIPE TO DELETE (iOS-style) =====
let swipeStartX = 0;
let swipeCurrentX = 0;
let swipeDragging = false;

document.addEventListener('click', (e) => {
  const inside = e.target.closest('.swipe-item');
  if (!inside) closeOpenSwipe();
});

queueList.addEventListener('touchstart', (e) => {
  const item = e.target.closest('.swipe-item');
  if (!item) return;

  const open = document.querySelector('.swipe-item.is-open');
  if (open && open !== item) open.classList.remove('is-open');

  swipeDragging = true;
  swipeStartX = e.touches[0].clientX;
  swipeCurrentX = swipeStartX;

  const content = item.querySelector('.swipe-content');
  if (content) content.style.transition = 'none';
}, { passive: true });

queueList.addEventListener('touchmove', (e) => {
  if (!swipeDragging) return;
  const item = e.target.closest('.swipe-item');
  if (!item) return;

  swipeCurrentX = e.touches[0].clientX;
  const dx = swipeCurrentX - swipeStartX;

  const max = -110;
  const clamped = Math.max(max, Math.min(0, dx));

  const content = item.querySelector('.swipe-content');
  if (content) content.style.transform = `translateX(${clamped}px)`;
}, { passive: true });

queueList.addEventListener('touchend', (e) => {
  if (!swipeDragging) return;
  swipeDragging = false;

  const item = e.target.closest('.swipe-item');
  if (!item) return;

  const content = item.querySelector('.swipe-content');
  if (!content) return;

  content.style.transition = 'transform .18s ease';

  const dx = swipeCurrentX - swipeStartX;
  if (dx < -50){
    feedback('open');
    item.classList.add('is-open');
    content.style.transform = 'translateX(-110px)';
  } else {
    item.classList.remove('is-open');
    content.style.transform = 'translateX(0px)';
  }
});

queueList.addEventListener('click', (e) => {
  const del = e.target.closest('[data-del]');
  if (!del) return;

  const idx = Number(del.dataset.del);
  if (Number.isNaN(idx)) return;

  const itemEl = del.closest('.swipe-item');
  if (!itemEl) return;

  feedback('delete');
  itemEl.classList.add('is-removing');

  setTimeout(() => {
    queue.splice(idx, 1);
    rebuildQueuePlans();
    closeOpenSwipe();
    renderQueue();
    updateAddButtonState();
  }, 180);
});

queueList.addEventListener('click', (e) => {
  const item = e.target.closest('.swipe-item');
  if (!item) return;
  if (item.classList.contains('is-open') && !e.target.closest('[data-del]')){
    closeOpenSwipe();
  }
});

// ===== INIT =====
function init(){
  // initial UI state
  setMode('normal');
  ringState.textContent = 'INICIAR';
  ringTime.textContent = '--:--';
  ringEnd.textContent = 'Termina --:--';
  ringMeta.textContent = 'Libre';
  setProgress(0);
  ringCap.style.opacity = '0';
  updateAddButtonState();
}

init();
