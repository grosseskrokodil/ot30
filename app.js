const OT30_SERVICE = '0000fff0-0000-1000-8000-00805f9b34fb';
const OT30_MEASUREMENT = '0000fff1-0000-1000-8000-00805f9b34fb';
const STORAGE_KEY = 'ot30-basal-v2';
const LEGACY_STORAGE_KEY = 'ot30-basal-v1';
const DAY_MS = 86400000;

const state = {
  measurements: [],
  cycleStarts: [],
  dayData: {},
  settings: { yMin: 35.5, yMax: 37.5 },
  calendarMonth: new Date(new Date().getFullYear(), new Date().getMonth(), 1),
  device: null,
  characteristic: null,
  lastSync: null,
  syncStats: { received: 0, added: 0, duplicate: 0 },
  reconnectTimer: null,
  chartStartDate: null,
  chartDaySpacing: 32,
  chartFirstRender: true,
};

const el = id => document.getElementById(id);

function loadState() {
  try {
    let saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (!saved) {
      const legacy = JSON.parse(localStorage.getItem(LEGACY_STORAGE_KEY) || 'null');
      if (legacy) {
        saved = { ...legacy, version: 2, dayData: {} };
      }
    }
    saved = saved || {};
    state.measurements = Array.isArray(saved.measurements) ? saved.measurements.map(normalizeMeasurement) : [];
    state.cycleStarts = Array.isArray(saved.cycleStarts) ? saved.cycleStarts.filter(isDateKey) : [];
    state.dayData = saved.dayData && typeof saved.dayData === 'object' ? normalizeDayData(saved.dayData) : {};
    state.settings = { ...state.settings, ...(saved.settings || {}) };
    state.lastSync = saved.lastSync || null;
    state.measurements.sort((a,b) => measurementDate(a) - measurementDate(b));
    persist();
  } catch (e) {
    console.warn('Lokale Daten konnten nicht geladen werden', e);
  }
}

function normalizeDayData(dayData) {
  const out = {};
  for (const [date, value] of Object.entries(dayData || {})) {
    if (!isDateKey(date)) continue;
    const bleeding = ['light','medium','heavy'].includes(value?.bleeding) ? value.bleeding : null;
    if (bleeding) out[date] = { bleeding };
  }
  return out;
}

function persist() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({
    version: 2,
    measurements: state.measurements,
    cycleStarts: state.cycleStarts,
    dayData: state.dayData,
    settings: state.settings,
    lastSync: state.lastSync,
  }));
}

function isDateKey(value) { return /^\d{4}-\d{2}-\d{2}$/.test(value || ''); }

function localDateKey(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseLocalDate(dateStr, timeStr='00:00:00') {
  const [y,m,d] = dateStr.split('-').map(Number);
  const [hh=0,mm=0,ss=0] = String(timeStr || '00:00:00').split(':').map(Number);
  return new Date(y, m-1, d, hh, mm, ss);
}

function addDays(dateStr, days) {
  const d = parseLocalDate(dateStr);
  d.setDate(d.getDate() + days);
  return localDateKey(d);
}

function diffDays(a, b) {
  const da = parseLocalDate(a);
  const db = parseLocalDate(b);
  return Math.round((Date.UTC(db.getFullYear(), db.getMonth(), db.getDate()) - Date.UTC(da.getFullYear(), da.getMonth(), da.getDate())) / DAY_MS);
}

function dateMax(...values) { return values.filter(Boolean).sort().at(-1) || null; }
function dateMin(...values) { return values.filter(Boolean).sort()[0] || null; }
function measurementDate(m) { return parseLocalDate(m.date, m.time); }

function formatDate(dateStr, opts={ day:'2-digit', month:'2-digit', year:'numeric' }) {
  return parseLocalDate(dateStr).toLocaleDateString('de-DE', opts);
}

function formatMonth(date) {
  return date.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });
}

function formatShortDate(dateStr) {
  return parseLocalDate(dateStr).toLocaleDateString('de-DE', { day:'numeric', month:'short' });
}

function tempLabel(v) { return `${Number(v).toFixed(2).replace('.', ',')} °C`; }

function bleedingLabel(value) {
  return ({ light:'Leicht', medium:'Mittel', heavy:'Stark' })[value] || 'Keine';
}

function mucusLabel(value) {
  return ({ creamy:'Cremig', elastic:'Elastisch' })[value] || 'Keine Angabe';
}

function isBleeding(dateStr) { return Boolean(state.dayData[dateStr]?.bleeding); }

function bleedingCycleStarts() {
  return Object.keys(state.dayData)
    .filter(d => isBleeding(d) && !isBleeding(addDays(d, -1)))
    .sort();
}

function effectiveCycleStarts() {
  return [...new Set([...state.cycleStarts.filter(isDateKey), ...bleedingCycleStarts()])].sort();
}

function cycleDayFor(dateStr) {
  const starts = effectiveCycleStarts();
  let chosen = null;
  for (const s of starts) if (s <= dateStr) chosen = s;
  if (!chosen) return null;
  return diffDays(chosen, dateStr) + 1;
}

function makeId(m) {
  return `${m.date}T${m.time}|${Number(m.temperature).toFixed(2)}`;
}

function normalizeMeasurement(m) {
  const timeRaw = m.time || '00:00:00';
  const time = timeRaw.length === 5 ? `${timeRaw}:00` : timeRaw;
  const mucus = ['creamy','elastic'].includes(m.mucus) ? m.mucus : null;
  return {
    id: m.id || `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    date: m.date,
    time,
    temperature: Number(m.temperature),
    mucus,
    source: m.source || 'manual',
  };
}

function upsertMeasurement(m) {
  m = normalizeMeasurement(m);
  const key = makeId(m);
  const existing = state.measurements.find(x => makeId(x) === key);
  if (existing) return false;
  state.measurements.push(m);
  state.measurements.sort((a,b) => measurementDate(a) - measurementDate(b));
  persist();
  return true;
}

function measurementsForDate(dateStr) {
  return state.measurements.filter(m => m.date === dateStr).sort((a,b) => measurementDate(a)-measurementDate(b));
}

function signed24(a,b,c) {
  let n = a | (b << 8) | (c << 16);
  if (n & 0x800000) n |= 0xff000000;
  return n;
}

function signed8(n) { return n > 127 ? n - 256 : n; }

function decodeOt30Packet(dataView) {
  const bytes = new Uint8Array(dataView.buffer, dataView.byteOffset, dataView.byteLength);
  if (bytes.length < 13) throw new Error(`Unerwartete Paketlänge: ${bytes.length}`);
  const flags = bytes[0];
  const mantissa = signed24(bytes[1], bytes[2], bytes[3]);
  const exponent = signed8(bytes[4]);
  const temperature = mantissa * Math.pow(10, exponent);
  const year = bytes[5] | (bytes[6] << 8);
  const month = bytes[7];
  const day = bytes[8];
  const hour = bytes[9];
  const minute = bytes[10];
  const second = bytes[11];
  const type = bytes[12];
  const date = `${year}-${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')}`;
  const time = `${String(hour).padStart(2,'0')}:${String(minute).padStart(2,'0')}:${String(second).padStart(2,'0')}`;
  return { flags, temperature, date, time, type, raw: Array.from(bytes).map(b => b.toString(16).padStart(2,'0').toUpperCase()).join('-') };
}

function onMeasurement(event) {
  state.syncStats.received++;
  try {
    const decoded = decodeOt30Packet(event.target.value);
    const added = upsertMeasurement({
      date: decoded.date,
      time: decoded.time,
      temperature: decoded.temperature,
      source: 'OT30',
      mucus: null,
    });
    if (added) state.syncStats.added++; else state.syncStats.duplicate++;
    state.lastSync = new Date().toISOString();
    persist();
    renderAll();
    setSyncText();
  } catch (e) {
    console.error('OT30 Paket konnte nicht dekodiert werden', e);
    toast('Ein OT30-Paket konnte nicht gelesen werden.');
  }
}

function setConnection(status, text) {
  const pill = el('connectionPill');
  pill.classList.remove('status-offline','status-connecting','status-online');
  pill.classList.add(status === 'online' ? 'status-online' : status === 'connecting' ? 'status-connecting' : 'status-offline');
  el('connectionText').textContent = text;
}

async function attachDevice(device) {
  if (!device) return;
  state.device = device;
  device.addEventListener('gattserverdisconnected', onDisconnected);
  setConnection('connecting','Verbinde…');
  const server = device.gatt.connected ? device.gatt : await device.gatt.connect();
  const service = await server.getPrimaryService(OT30_SERVICE);
  const characteristic = await service.getCharacteristic(OT30_MEASUREMENT);
  characteristic.removeEventListener('characteristicvaluechanged', onMeasurement);
  characteristic.addEventListener('characteristicvaluechanged', onMeasurement);
  await characteristic.startNotifications();
  state.characteristic = characteristic;
  state.syncStats = { received: 0, added: 0, duplicate: 0 };
  setConnection('online','OT30 verbunden');
  el('syncMessage').textContent = 'Verbunden. Drücke am OT30 die Taste für Speicher/Upload – eintreffende Messwerte werden automatisch übernommen.';
  el('connectButton').textContent = 'OT30 verbunden';
  setSyncText();
}

async function connectOt30(manual=true) {
  if (!navigator.bluetooth) {
    setConnection('offline','Bluetooth nicht verfügbar');
    el('syncMessage').textContent = 'Dieser Browser unterstützt Web Bluetooth nicht. Öffne die Seite auf dem iPhone in Bluefy oder einem anderen Web-Bluetooth-Browser.';
    return;
  }
  try {
    let device = null;
    if (!manual && navigator.bluetooth.getDevices) {
      const known = await navigator.bluetooth.getDevices();
      device = known.find(d => (d.name || '').toUpperCase().includes('OT30')) || known[0] || null;
      if (!device) return;
    }
    if (!device) {
      device = await navigator.bluetooth.requestDevice({
        filters: [{ namePrefix: 'OT30' }],
        optionalServices: [OT30_SERVICE],
      });
    }
    await attachDevice(device);
  } catch (e) {
    console.warn('Bluetooth-Verbindung fehlgeschlagen', e);
    setConnection('offline','Nicht verbunden');
    el('connectButton').textContent = 'OT30 verbinden';
    if (manual) toast('Verbindung nicht hergestellt. Bitte OT30 einschalten und erneut versuchen.');
  }
}

function onDisconnected() {
  state.characteristic = null;
  setConnection('offline','Verbindung getrennt');
  el('connectButton').textContent = 'OT30 verbinden';
  el('syncMessage').textContent = 'OT30 getrennt. Die App versucht die Verbindung automatisch wiederherzustellen.';
  clearTimeout(state.reconnectTimer);
  state.reconnectTimer = setTimeout(async () => {
    try { if (state.device) await attachDevice(state.device); } catch (_) {}
  }, 2500);
}

function setSyncText() {
  if (state.syncStats.received > 0) {
    el('syncSummary').textContent = `${state.syncStats.received} empfangen · ${state.syncStats.added} neu · ${state.syncStats.duplicate} bereits vorhanden`;
  } else if (state.lastSync) {
    el('syncSummary').textContent = `Letzte Synchronisation ${new Date(state.lastSync).toLocaleString('de-DE')}`;
  } else {
    el('syncSummary').textContent = 'Noch keine Synchronisation';
  }
}

function renderLatest() {
  const sorted = state.measurements.slice().sort((a,b) => measurementDate(b) - measurementDate(a));
  const latest = sorted[0];
  if (!latest) {
    el('latestTemperature').textContent = '–';
    el('latestMeta').textContent = 'Noch keine Messung gespeichert';
    el('cycleBadge').textContent = 'ZT –';
    return;
  }
  el('latestTemperature').textContent = tempLabel(latest.temperature);
  const mucus = latest.mucus ? ` · ${mucusLabel(latest.mucus)}` : '';
  el('latestMeta').textContent = `${formatDate(latest.date)} · ${latest.time.slice(0,5)} Uhr${mucus}`;
  const zt = cycleDayFor(latest.date);
  el('cycleBadge').textContent = zt ? `ZT ${zt}` : 'ZT –';
}

function svgEl(name, attrs={}) {
  const n = document.createElementNS('http://www.w3.org/2000/svg', name);
  for (const [k,v] of Object.entries(attrs)) n.setAttribute(k, v);
  return n;
}

function chartRange() {
  const today = localDateKey(new Date());
  const starts = effectiveCycleStarts();
  const recentCutoff = addDays(today, -400);
  const recentMeasurements = state.measurements.filter(m => m.date >= recentCutoff);
  let start = null;

  if (starts.length) start = starts[0];
  else if (recentMeasurements.length) start = recentMeasurements.map(m => m.date).sort()[0];
  else if (state.measurements.length) start = state.measurements.map(m => m.date).sort().at(-1);
  else start = addDays(today, -30);

  const latestMeasurement = state.measurements.map(m => m.date).sort().at(-1) || null;
  const latestDayData = Object.keys(state.dayData).sort().at(-1) || null;
  let end = dateMax(today, latestMeasurement, latestDayData);
  if (diffDays(start, end) < 30) end = addDays(start, 30);
  return { start, end };
}

function renderMonthJump(start, end) {
  const select = el('chartMonthJump');
  const current = select.value;
  select.innerHTML = '';
  let cursor = new Date(parseLocalDate(start).getFullYear(), parseLocalDate(start).getMonth(), 1);
  const endMonth = new Date(parseLocalDate(end).getFullYear(), parseLocalDate(end).getMonth(), 1);
  while (cursor <= endMonth) {
    const value = `${cursor.getFullYear()}-${String(cursor.getMonth()+1).padStart(2,'0')}`;
    const option = document.createElement('option');
    option.value = value;
    option.textContent = formatMonth(cursor);
    select.appendChild(option);
    cursor = new Date(cursor.getFullYear(), cursor.getMonth()+1, 1);
  }
  const todayMonth = localDateKey(new Date()).slice(0,7);
  select.value = [...select.options].some(o => o.value === current) ? current : ([...select.options].some(o=>o.value===todayMonth) ? todayMonth : select.options[select.options.length-1]?.value || '');
}

function renderContinuousChart() {
  const svg = el('temperatureChart');
  svg.innerHTML = '';
  const data = state.measurements.slice().sort((a,b)=>measurementDate(a)-measurementDate(b));
  const { start, end } = chartRange();
  state.chartStartDate = start;
  renderMonthJump(start, end);
  el('chartRangeLabel').textContent = `${String(state.settings.yMin).replace('.',',')}–${String(state.settings.yMax).replace('.',',')} °C`;

  const dataInRange = data.filter(m => m.date >= start && m.date <= end);
  el('chartEmpty').classList.toggle('hidden', dataInRange.length > 0);

  const H=330,L=48,R=24,T=20,B=43;
  const daySpacing=state.chartDaySpacing;
  const totalDays=Math.max(1,diffDays(start,end)+1);
  const W=Math.max(720, L+R+totalDays*daySpacing);
  const yMin=Number(state.settings.yMin), yMax=Number(state.settings.yMax);
  const xForDate = (dateStr, time='00:00:00') => {
    const [hh=0,mm=0,ss=0] = String(time).split(':').map(Number);
    const fraction=(hh*3600+mm*60+ss)/86400;
    return L + (diffDays(start,dateStr)+fraction)*daySpacing;
  };
  const yFor = temp => T + (yMax-temp)/(yMax-yMin)*(H-T-B);

  svg.setAttribute('width', W);
  svg.setAttribute('height', H);
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  el('chartCanvas').style.width = `${W}px`;

  for (let i=0;i<=4;i++) {
    const val = yMin + (yMax-yMin)*i/4;
    const y = yFor(val);
    svg.appendChild(svgEl('line',{x1:L,y1:y,x2:W-R,y2:y,stroke:'#dfeae2','stroke-width':'1'}));
    const txt=svgEl('text',{x:L-9,y:y+4,'text-anchor':'end',fill:'#789083','font-size':'12'}); txt.textContent=val.toFixed(1).replace('.',','); svg.appendChild(txt);
  }

  const starts = new Set(effectiveCycleStarts());
  for (let i=0;i<totalDays;i++) {
    const date=addDays(start,i);
    const x=xForDate(date);
    const bleeding=state.dayData[date]?.bleeding;
    if (bleeding) {
      const fill=bleeding==='heavy'?'#ee9cac':bleeding==='medium'?'#f8cbd5':'#fde8ec';
      svg.appendChild(svgEl('rect',{x:x-daySpacing/2,y:T,width:daySpacing,height:H-T-B,fill,opacity:'0.72'}));
    }
    if (starts.has(date)) {
      svg.appendChild(svgEl('line',{x1:x-daySpacing/2,y1:T,x2:x-daySpacing/2,y2:H-B,stroke:'#9dc9a8','stroke-width':'2','stroke-dasharray':'4 5'}));
    }
    const zt=cycleDayFor(date);
    if (zt) {
      const txt=svgEl('text',{x,y:H-14,'text-anchor':'middle',fill:zt===1?'#2f7d49':'#789083','font-size':zt===1?'11':'10','font-weight':zt===1?'800':'500'});
      txt.textContent=String(zt);
      svg.appendChild(txt);
    }
  }

  if (!dataInRange.length) return;

  const points=dataInRange.map(m=>({m,x:xForDate(m.date,m.time),y:yFor(m.temperature)}));
  const path=svgEl('path',{fill:'none',stroke:'#4d9e64','stroke-width':'4','stroke-linecap':'round','stroke-linejoin':'round'});
  path.setAttribute('d',points.map((p,i)=>`${i?'L':'M'} ${p.x} ${p.y}`).join(' '));
  svg.appendChild(path);

  points.forEach(p=>{
    const fill=p.m.mucus==='creamy'?'#fff2b6':p.m.mucus==='elastic'?'#f2c94c':'#ffffff';
    const c=svgEl('circle',{cx:p.x,cy:p.y,r:'7',fill,stroke:'#3e8f57','stroke-width':'4','data-id':p.m.id,tabindex:'0'});
    c.addEventListener('click',()=>showChartTooltip(p,W,H));
    c.addEventListener('touchstart',()=>showChartTooltip(p,W,H),{passive:true});
    svg.appendChild(c);
  });

  if (state.chartFirstRender) {
    state.chartFirstRender=false;
    requestAnimationFrame(()=>{
      const scroller=el('chartScroll');
      scroller.scrollLeft=Math.max(0,scroller.scrollWidth-scroller.clientWidth);
    });
  }
}

function showChartTooltip(p,W,H) {
  const tip=el('chartTooltip');
  const chartRect=el('chartCanvas').getBoundingClientRect();
  const svgRect=el('temperatureChart').getBoundingClientRect();
  const x=svgRect.left-chartRect.left + (p.x/W)*svgRect.width;
  const y=svgRect.top-chartRect.top + (p.y/H)*svgRect.height;
  const zt=cycleDayFor(p.m.date);
  const mucus=p.m.mucus?` · ${mucusLabel(p.m.mucus)}`:'';
  const bleeding=state.dayData[p.m.date]?.bleeding?`<br>Blutung: ${bleedingLabel(state.dayData[p.m.date].bleeding)}`:'';
  tip.innerHTML=`<strong>${tempLabel(p.m.temperature)}</strong><br>${zt?`ZT ${zt} · `:''}${formatDate(p.m.date,{day:'2-digit',month:'2-digit',year:'numeric'})} · ${p.m.time.slice(0,5)}${mucus}${bleeding}`;
  tip.style.left=`${x}px`; tip.style.top=`${y}px`; tip.classList.remove('hidden');
  clearTimeout(tip._timer); tip._timer=setTimeout(()=>tip.classList.add('hidden'),3500);
}

function median(values) {
  if (!values.length) return null;
  const a=values.slice().sort((x,y)=>x-y);
  const mid=Math.floor(a.length/2);
  return a.length%2?a[mid]:(a[mid-1]+a[mid])/2;
}

function prediction() {
  const starts=effectiveCycleStarts();
  if (!starts.length) return null;
  const latest=starts.at(-1);
  const lengths=[];
  for (let i=1;i<starts.length;i++) {
    const len=diffDays(starts[i-1],starts[i]);
    if (len>=18 && len<=60) lengths.push(len);
  }

  let centerLength=28;
  let halfWindow=4;
  let basis='Vorläufige Schätzung mit breitem Fenster';

  if (lengths.length) {
    const recent=lengths.slice(-12);
    const med=median(recent);
    const deviations=recent.map(v=>Math.abs(v-med));
    const mad=median(deviations) || 1;
    const clipRadius=Math.max(2,2.5*mad);
    let weightedSum=0,weightSum=0;
    recent.forEach((value,index)=>{
      const clipped=Math.max(med-clipRadius,Math.min(med+clipRadius,value));
      const age=recent.length-1-index;
      const weight=Math.pow(0.86,age);
      weightedSum+=clipped*weight;
      weightSum+=weight;
    });
    centerLength=weightedSum/weightSum;
    let variance=0;
    recent.forEach((value,index)=>{
      const clipped=Math.max(med-clipRadius,Math.min(med+clipRadius,value));
      const age=recent.length-1-index;
      const weight=Math.pow(0.86,age);
      variance+=weight*Math.pow(clipped-centerLength,2);
    });
    const sd=Math.sqrt(variance/weightSum);
    if (recent.length===1) halfWindow=3;
    else if (recent.length<4) halfWindow=Math.max(2,Math.min(4,Math.ceil(sd*1.4)));
    else halfWindow=Math.max(2,Math.min(4,Math.ceil(sd*1.25)));
    basis=`Aus ${recent.length+1} persönlichen Zyklusstarts berechnet`;
  }

  const likely=addDays(latest,Math.round(centerLength));
  return {
    latestStart:latest,
    likely,
    start:addDays(likely,-halfWindow),
    end:addDays(likely,halfWindow),
    centerLength,
    halfWindow,
    basis,
  };
}

function renderCalendar() {
  const month=state.calendarMonth;
  el('calendarMonthLabel').textContent=formatMonth(month);
  const grid=el('calendarGrid');
  grid.innerHTML='';
  const first=new Date(month.getFullYear(),month.getMonth(),1);
  const days=new Date(month.getFullYear(),month.getMonth()+1,0).getDate();
  const mondayOffset=(first.getDay()+6)%7;
  const today=localDateKey(new Date());
  const pred=prediction();

  for (let i=0;i<mondayOffset;i++) {
    const filler=document.createElement('div'); filler.className='calendar-day empty'; grid.appendChild(filler);
  }

  for (let day=1;day<=days;day++) {
    const date=localDateKey(new Date(month.getFullYear(),month.getMonth(),day));
    const button=document.createElement('button');
    button.type='button';
    button.className='calendar-day';
    if (date===today) button.classList.add('today');
    if (date>today) button.classList.add('future');

    const bleeding=state.dayData[date]?.bleeding;
    if (bleeding) button.classList.add(`bleeding-${bleeding}`);
    else if (pred && date>=pred.start && date<=pred.end) {
      button.classList.add(date===pred.likely?'predicted-likely':'predicted');
    }

    const hasMeasurement=measurementsForDate(date).length>0;
    button.innerHTML=`<span class="day-number">${day}</span><span class="measurement-state ${hasMeasurement?'present':'missing'}"></span>`;
    button.addEventListener('click',()=>openDayDialog(date));
    grid.appendChild(button);
  }

  const summary=el('predictionSummary');
  if (!pred) {
    summary.textContent='Noch keine Periodenprognose: Lege zuerst einen Zyklusstart oder einen ersten Blutungstag fest.';
  } else {
    summary.innerHTML=`<strong>Nächste Periode:</strong> ${formatShortDate(pred.start)}–${formatShortDate(pred.end)} · wahrscheinlichster Tag <strong>${formatShortDate(pred.likely)}</strong><br><span class="muted">${pred.basis}</span>`;
  }
}

function renderHistory() {
  const list=el('measurementList'); list.innerHTML='';
  const sorted=state.measurements.slice().sort((a,b)=>measurementDate(b)-measurementDate(a));
  el('historyEmpty').classList.toggle('hidden', sorted.length>0);
  sorted.forEach(m => {
    const row=document.createElement('div'); row.className='measurement-row';
    const zt=cycleDayFor(m.date);
    const mucus=m.mucus?`<span class="mucus-pill ${m.mucus}">${mucusLabel(m.mucus)}</span>`:'';
    row.innerHTML=`<div class="measurement-main"><strong>${tempLabel(m.temperature)}</strong><small>${formatDate(m.date)} · ${m.time.slice(0,5)} Uhr${zt?` · ZT ${zt}`:''}${m.source==='OT30'?' · OT30':''}</small>${mucus}</div><div class="measurement-actions"><button data-edit="${m.id}" aria-label="Bearbeiten">✎</button><button data-delete="${m.id}" aria-label="Löschen">×</button></div>`;
    list.appendChild(row);
  });
  list.querySelectorAll('[data-edit]').forEach(b=>b.addEventListener('click',()=>openMeasurementDialog(b.dataset.edit)));
  list.querySelectorAll('[data-delete]').forEach(b=>b.addEventListener('click',()=>deleteMeasurement(b.dataset.delete)));
}

function renderCycles() {
  const list=el('cycleStartList'); list.innerHTML='';
  const starts=state.cycleStarts.slice().sort().reverse();
  if (!starts.length) { list.innerHTML='<div class="hint">Keine zusätzlichen manuellen Zyklusstarts gespeichert.</div>'; return; }
  starts.forEach(s=>{
    const row=document.createElement('div'); row.className='cycle-row';
    row.innerHTML=`<span>${formatDate(s)}</span><button data-cycle-delete="${s}" aria-label="Zyklusstart löschen">Löschen</button>`;
    list.appendChild(row);
  });
  list.querySelectorAll('[data-cycle-delete]').forEach(b=>b.addEventListener('click',()=>{
    state.cycleStarts=state.cycleStarts.filter(x=>x!==b.dataset.cycleDelete); persist(); renderAll();
  }));
}

function currentMonthMeasurements() {
  const now=new Date();
  return state.measurements.filter(m=>{
    const d=measurementDate(m);
    return d.getFullYear()===now.getFullYear() && d.getMonth()===now.getMonth();
  });
}

function renderStats() {
  const latest=state.measurements.slice().sort((a,b)=>measurementDate(b)-measurementDate(a))[0];
  el('statMonth').textContent=currentMonthMeasurements().length;
  el('statTotal').textContent=state.measurements.length;
  el('statCycle').textContent=cycleDayFor(localDateKey(new Date())) || (latest ? cycleDayFor(latest.date) || '–' : '–');
}

function renderSettings() {
  el('yMinInput').value=state.settings.yMin;
  el('yMaxInput').value=state.settings.yMax;
}

function renderAll() {
  renderLatest();
  renderContinuousChart();
  renderCalendar();
  renderHistory();
  renderCycles();
  renderStats();
  renderSettings();
  setSyncText();
}

function toast(message) {
  const t=el('toast'); t.textContent=message; t.classList.remove('hidden');
  clearTimeout(t._timer); t._timer=setTimeout(()=>t.classList.add('hidden'),2800);
}

function openMeasurementDialog(id=null, presetDate=null) {
  const dlg=el('measurementDialog');
  const m=id ? state.measurements.find(x=>x.id===id) : null;
  el('measurementDialogTitle').textContent=m?'Messung bearbeiten':'Messung hinzufügen';
  el('measurementId').value=m?.id||'';
  const now=new Date();
  el('measurementDate').value=m?.date||presetDate||localDateKey(now);
  el('measurementTime').value=(m?.time||now.toTimeString().slice(0,8));
  el('measurementTemperature').value=m?.temperature??'';
  el('measurementMucus').value=m?.mucus||'';
  dlg.showModal();
}

function openDayDialog(dateStr) {
  const dlg=el('dayDialog');
  el('dayDate').value=dateStr;
  el('dayDialogTitle').textContent=formatDate(dateStr,{weekday:'long',day:'2-digit',month:'2-digit',year:'numeric'});
  el('dayBleeding').value=state.dayData[dateStr]?.bleeding||'';
  const items=measurementsForDate(dateStr);
  const container=el('dayMeasurements');
  container.innerHTML='';
  el('dayNoMeasurement').classList.toggle('hidden',items.length>0);
  items.forEach(m=>{
    const row=document.createElement('div'); row.className='day-measurement-row';
    row.innerHTML=`<div><strong>${tempLabel(m.temperature)}</strong><small>${m.time.slice(0,5)} Uhr</small></div><select data-day-mucus="${m.id}" aria-label="Zervixschleim für ${m.time.slice(0,5)}"><option value="">Keine Angabe</option><option value="creamy">Cremig</option><option value="elastic">Elastisch</option></select>`;
    row.querySelector('select').value=m.mucus||'';
    container.appendChild(row);
  });
  dlg.showModal();
}

function saveDayDialog() {
  const date=el('dayDate').value;
  const bleeding=el('dayBleeding').value;
  if (bleeding) state.dayData[date]={ bleeding };
  else delete state.dayData[date];

  document.querySelectorAll('[data-day-mucus]').forEach(select=>{
    const m=state.measurements.find(x=>x.id===select.dataset.dayMucus);
    if (m) m.mucus=['creamy','elastic'].includes(select.value)?select.value:null;
  });
  persist();
  renderAll();
  toast('Tag gespeichert.');
}

function deleteMeasurement(id) {
  const m=state.measurements.find(x=>x.id===id); if (!m) return;
  if (!confirm(`${tempLabel(m.temperature)} vom ${formatDate(m.date)} wirklich löschen?`)) return;
  state.measurements=state.measurements.filter(x=>x.id!==id); persist(); renderAll();
}

function saveManualMeasurement() {
  const id=el('measurementId').value;
  const m=normalizeMeasurement({
    id:id||undefined,
    date:el('measurementDate').value,
    time:el('measurementTime').value,
    temperature:el('measurementTemperature').value,
    mucus:el('measurementMucus').value||null,
    source:id ? (state.measurements.find(x=>x.id===id)?.source||'manual') : 'manual'
  });
  if (!m.date || !m.time || !Number.isFinite(m.temperature)) return;
  if (id) {
    const idx=state.measurements.findIndex(x=>x.id===id); if (idx>=0) state.measurements[idx]=m;
  } else {
    if (!upsertMeasurement(m)) { toast('Diese Messung ist bereits vorhanden.'); return; }
  }
  state.measurements.sort((a,b)=>measurementDate(a)-measurementDate(b)); persist(); renderAll();
}

function addCycleStart(dateStr) {
  if (!dateStr) return;
  if (!state.cycleStarts.includes(dateStr)) state.cycleStarts.push(dateStr);
  state.cycleStarts.sort(); persist(); renderAll(); toast('Zyklusstart gespeichert.');
}

function download(filename, content, type) {
  const blob=new Blob([content],{type});
  const url=URL.createObjectURL(blob); const a=document.createElement('a'); a.href=url; a.download=filename; document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(url),1000);
}

function exportBackup() {
  const payload={version:2,exportedAt:new Date().toISOString(),measurements:state.measurements,cycleStarts:state.cycleStarts,dayData:state.dayData,settings:state.settings};
  download(`ot30-backup-v2-${localDateKey(new Date())}.json`,JSON.stringify(payload,null,2),'application/json');
}

function exportCsv() {
  const rows=['Datum;Uhrzeit;Temperatur_C;Zyklustag;Zervixschleim;Blutung;Zyklusstart;Quelle'];
  const dates=[...new Set([...state.measurements.map(m=>m.date),...Object.keys(state.dayData),...state.cycleStarts])].sort();
  for (const date of dates) {
    const measurements=measurementsForDate(date);
    const bleeding=bleedingLabel(state.dayData[date]?.bleeding);
    const isManualStart=state.cycleStarts.includes(date)?'ja':'';
    if (measurements.length) {
      measurements.forEach(m=>rows.push([
        date,m.time,Number(m.temperature).toFixed(2).replace('.',','),cycleDayFor(date)||'',mucusLabel(m.mucus),
        state.dayData[date]?.bleeding?bleeding:'',isManualStart,m.source||''
      ].join(';')));
    } else {
      rows.push([date,'','','','',state.dayData[date]?.bleeding?bleeding:'',isManualStart,''].join(';'));
    }
  }
  download(`ot30-daten-v2-${localDateKey(new Date())}.csv`,'\ufeff'+rows.join('\n'),'text/csv;charset=utf-8');
}

function normalizeMucusImport(value) {
  const v=String(value||'').trim().toLowerCase();
  if (['cremig','creamy'].includes(v)) return 'creamy';
  if (['elastisch','elastic'].includes(v)) return 'elastic';
  return null;
}

function normalizeBleedingImport(value) {
  const v=String(value||'').trim().toLowerCase();
  if (['leicht','light'].includes(v)) return 'light';
  if (['mittel','medium'].includes(v)) return 'medium';
  if (['stark','heavy'].includes(v)) return 'heavy';
  return null;
}

async function importFile(file) {
  const text=await file.text();
  if (file.name.toLowerCase().endsWith('.json')) {
    const payload=JSON.parse(text);
    if (!Array.isArray(payload.measurements)) throw new Error('Kein gültiges OT30-Backup');
    state.measurements=payload.measurements.map(normalizeMeasurement).filter(m=>isDateKey(m.date)&&Number.isFinite(m.temperature));
    state.cycleStarts=Array.isArray(payload.cycleStarts)?payload.cycleStarts.filter(isDateKey):[];
    state.dayData=normalizeDayData(payload.dayData||{});
    state.settings={...state.settings,...(payload.settings||{})};
    persist(); renderAll(); toast('Backup importiert.'); return;
  }

  const lines=text.replace(/^\ufeff/,'').trim().split(/\r?\n/);
  if (lines.length<2) throw new Error('CSV enthält keine Daten');
  const sep=lines[0].includes(';')?';':',';
  const headers=lines[0].split(sep).map(h=>h.trim().toLowerCase());
  const col = name => headers.indexOf(name);
  const dateIdx=col('datum')>=0?col('datum'):0;
  const timeIdx=col('uhrzeit')>=0?col('uhrzeit'):1;
  const tempIdx=col('temperatur_c')>=0?col('temperatur_c'):2;
  const mucusIdx=col('zervixschleim');
  const bleedingIdx=col('blutung');
  const cycleIdx=col('zyklusstart');
  const sourceIdx=col('quelle');
  let added=0;

  for (const line of lines.slice(1)) {
    if (!line.trim()) continue;
    const cols=line.split(sep);
    const date=(cols[dateIdx]||'').trim();
    if (!isDateKey(date)) continue;

    const bleeding=bleedingIdx>=0?normalizeBleedingImport(cols[bleedingIdx]):null;
    if (bleeding) state.dayData[date]={bleeding};
    if (cycleIdx>=0 && /^(ja|yes|1|true)$/i.test((cols[cycleIdx]||'').trim()) && !state.cycleStarts.includes(date)) state.cycleStarts.push(date);

    const tempRaw=tempIdx>=0?(cols[tempIdx]||'').trim():'';
    const temp=Number(String(tempRaw).replace(',','.'));
    if (tempRaw && Number.isFinite(temp)) {
      const time=(timeIdx>=0?(cols[timeIdx]||'00:00:00'):'00:00:00').trim()||'00:00:00';
      const mucus=mucusIdx>=0?normalizeMucusImport(cols[mucusIdx]):null;
      const source=sourceIdx>=0?(cols[sourceIdx]||'import').trim()||'import':'import';
      if (upsertMeasurement({date,time,temperature:temp,mucus,source})) added++;
    }
  }
  state.cycleStarts.sort(); persist(); renderAll(); toast(`${added} Messungen importiert.`);
}

function navTo(view) {
  document.querySelectorAll('.view').forEach(v=>v.classList.toggle('active',v.id===`view-${view}`));
  document.querySelectorAll('.nav-item').forEach(b=>b.classList.toggle('active',b.dataset.view===view));
  el('pageTitle').textContent=document.querySelector(`#view-${view}`).dataset.title;
  if (view==='calendar') {
    const now=new Date(); state.calendarMonth=new Date(now.getFullYear(),now.getMonth(),1); renderCalendar();
  }
  window.scrollTo({top:0,behavior:'smooth'});
}

function jumpChartToMonth(value) {
  if (!value || !state.chartStartDate) return;
  const [y,m]=value.split('-').map(Number);
  const target=`${y}-${String(m).padStart(2,'0')}-01`;
  const offsetDays=Math.max(0,diffDays(state.chartStartDate,target));
  el('chartScroll').scrollTo({left:Math.max(0,offsetDays*state.chartDaySpacing-24),behavior:'smooth'});
}

function wireUi() {
  document.querySelectorAll('.nav-item').forEach(b=>b.addEventListener('click',()=>navTo(b.dataset.view)));
  el('connectButton').addEventListener('click',()=>connectOt30(true));
  el('connectionPill').addEventListener('click',()=>connectOt30(true));
  el('openTodayButton').addEventListener('click',()=>openDayDialog(localDateKey(new Date())));
  el('chartMonthJump').addEventListener('change',e=>jumpChartToMonth(e.target.value));
  el('calendarPrevMonth').addEventListener('click',()=>{ state.calendarMonth=new Date(state.calendarMonth.getFullYear(),state.calendarMonth.getMonth()-1,1); renderCalendar(); });
  el('calendarNextMonth').addEventListener('click',()=>{ state.calendarMonth=new Date(state.calendarMonth.getFullYear(),state.calendarMonth.getMonth()+1,1); renderCalendar(); });
  el('addMeasurement').addEventListener('click',()=>openMeasurementDialog());
  el('measurementForm').addEventListener('submit',e=>{ if (e.submitter?.value==='cancel') return; e.preventDefault(); saveManualMeasurement(); el('measurementDialog').close(); });
  el('dayForm').addEventListener('submit',e=>{ if (e.submitter?.value==='cancel') return; e.preventDefault(); saveDayDialog(); el('dayDialog').close(); });
  el('addDayMeasurement').addEventListener('click',()=>{ const date=el('dayDate').value; el('dayDialog').close(); openMeasurementDialog(null,date); });
  el('addCycleStart').addEventListener('click',()=>addCycleStart(el('cycleStartInput').value));
  el('saveRange').addEventListener('click',()=>{ const min=Number(el('yMinInput').value),max=Number(el('yMaxInput').value); if (!Number.isFinite(min)||!Number.isFinite(max)||min>=max) return toast('Bitte einen gültigen Temperaturbereich eingeben.'); state.settings.yMin=min;state.settings.yMax=max;persist();renderAll();toast('Diagrammbereich gespeichert.'); });
  el('exportBackup').addEventListener('click',exportBackup);
  el('exportCsv').addEventListener('click',exportCsv);
  el('importFile').addEventListener('change',async e=>{ try { if (e.target.files[0]) await importFile(e.target.files[0]); } catch(err){ console.error(err); toast('Import fehlgeschlagen.'); } e.target.value=''; });
  el('forgetDevice').addEventListener('click',()=>{ state.device=null; if (state.reconnectTimer) clearTimeout(state.reconnectTimer); toast('Lokale Geräteauswahl gelöscht. Browser-Berechtigungen können weiterhin bestehen.'); });
  document.addEventListener('visibilitychange',()=>{ if (document.visibilityState==='visible' && state.device && !state.device.gatt.connected) attachDevice(state.device).catch(()=>{}); });
}

async function init() {
  loadState(); wireUi(); renderAll();
  el('cycleStartInput').value=localDateKey(new Date());
  if ('serviceWorker' in navigator && location.protocol==='https:') navigator.serviceWorker.register('./sw.js').catch(()=>{});
  if (!navigator.bluetooth) {
    setConnection('offline','Web Bluetooth fehlt');
    el('syncMessage').textContent='Öffne diese Seite auf dem iPhone in einem Browser mit Web-Bluetooth-Unterstützung (z. B. Bluefy).';
    return;
  }
  setConnection('connecting','Suche OT30…');
  await connectOt30(false);
  if (!state.device) {
    setConnection('offline','Nicht verbunden');
    el('syncMessage').textContent='Noch keine Gerätefreigabe. Tippe einmal auf „OT30 verbinden“. Danach versucht die App beim nächsten Öffnen automatisch wiederzuverbinden.';
  }
}

init();
