const OT30_SERVICE = '0000fff0-0000-1000-8000-00805f9b34fb';
const OT30_MEASUREMENT = '0000fff1-0000-1000-8000-00805f9b34fb';
const STORAGE_KEY = 'ot30-basal-v1';

const state = {
  measurements: [],
  cycleStarts: [],
  settings: { yMin: 35.5, yMax: 37.5 },
  selectedMonth: new Date(new Date().getFullYear(), new Date().getMonth(), 1),
  device: null,
  characteristic: null,
  lastSync: null,
  syncStats: { received: 0, added: 0, duplicate: 0 },
  reconnectTimer: null,
};

const el = id => document.getElementById(id);

function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    state.measurements = Array.isArray(saved.measurements) ? saved.measurements : [];
    state.cycleStarts = Array.isArray(saved.cycleStarts) ? saved.cycleStarts : [];
    state.settings = { ...state.settings, ...(saved.settings || {}) };
    state.lastSync = saved.lastSync || null;
  } catch (e) {
    console.warn('Lokale Daten konnten nicht geladen werden', e);
  }
}

function persist() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({
    measurements: state.measurements,
    cycleStarts: state.cycleStarts,
    settings: state.settings,
    lastSync: state.lastSync,
  }));
}

function localDateKey(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseLocalDate(dateStr, timeStr='00:00:00') {
  const [y,m,d] = dateStr.split('-').map(Number);
  const [hh=0,mm=0,ss=0] = timeStr.split(':').map(Number);
  return new Date(y, m-1, d, hh, mm, ss);
}

function measurementDate(m) { return parseLocalDate(m.date, m.time); }

function formatDate(dateStr, opts={ day:'2-digit', month:'2-digit', year:'numeric' }) {
  return parseLocalDate(dateStr).toLocaleDateString('de-DE', opts);
}

function formatMonth(date) {
  return date.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });
}

function tempLabel(v) { return `${Number(v).toFixed(2).replace('.', ',')} °C`; }

function cycleDayFor(dateStr) {
  const starts = state.cycleStarts.slice().sort();
  let chosen = null;
  for (const s of starts) if (s <= dateStr) chosen = s;
  if (!chosen) return null;
  const dayMs = 86400000;
  const start = parseLocalDate(chosen);
  const current = parseLocalDate(dateStr);
  return Math.floor((Date.UTC(current.getFullYear(), current.getMonth(), current.getDate()) - Date.UTC(start.getFullYear(), start.getMonth(), start.getDate())) / dayMs) + 1;
}

function makeId(m) {
  return `${m.date}T${m.time}|${Number(m.temperature).toFixed(2)}`;
}

function normalizeMeasurement(m) {
  const time = (m.time || '00:00:00').length === 5 ? `${m.time}:00` : m.time;
  return {
    id: m.id || `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    date: m.date,
    time,
    temperature: Number(m.temperature),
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
  el('syncMessage').textContent = 'Verbunden. Drücke jetzt am OT30 die Taste für den Speicher/Upload – eintreffende Messwerte werden automatisch übernommen.';
  el('connectButton').textContent = 'OT30 verbunden';
  setSyncText();
}

async function connectOt30(manual=true) {
  if (!navigator.bluetooth) {
    setConnection('offline','Bluetooth nicht verfügbar');
    el('syncMessage').textContent = 'Dieser Browser unterstützt Web Bluetooth nicht. Öffne die Seite in einem Web-Bluetooth-fähigen iPhone-Browser wie Bluefy.';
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
  el('latestMeta').textContent = `${formatDate(latest.date)} · ${latest.time.slice(0,5)} Uhr`;
  const zt = cycleDayFor(latest.date);
  el('cycleBadge').textContent = zt ? `ZT ${zt}` : 'ZT –';
}

function monthMeasurements() {
  const y = state.selectedMonth.getFullYear();
  const m = state.selectedMonth.getMonth();
  return state.measurements.filter(x => {
    const d = measurementDate(x);
    return d.getFullYear() === y && d.getMonth() === m;
  }).sort((a,b) => measurementDate(a) - measurementDate(b));
}

function svgEl(name, attrs={}) {
  const n = document.createElementNS('http://www.w3.org/2000/svg', name);
  for (const [k,v] of Object.entries(attrs)) n.setAttribute(k, v);
  return n;
}

function renderChart() {
  const svg = el('temperatureChart');
  svg.innerHTML = '';
  const data = monthMeasurements();
  el('monthLabel').textContent = formatMonth(state.selectedMonth);
  el('chartRangeLabel').textContent = `${String(state.settings.yMin).replace('.',',')}–${String(state.settings.yMax).replace('.',',')} °C`;
  el('chartEmpty').classList.toggle('hidden', data.length > 0);
  if (!data.length) return;

  const W=720,H=360,L=54,R=18,T=20,B=44;
  const yMin=Number(state.settings.yMin), yMax=Number(state.settings.yMax);
  const daysInMonth = new Date(state.selectedMonth.getFullYear(), state.selectedMonth.getMonth()+1, 0).getDate();
  const xFor = day => L + (day-1)/(daysInMonth-1)*(W-L-R);
  const yFor = temp => T + (yMax-temp)/(yMax-yMin)*(H-T-B);

  for (let i=0;i<=4;i++) {
    const val = yMin + (yMax-yMin)*i/4;
    const y = yFor(val);
    svg.appendChild(svgEl('line',{x1:L,y1:y,x2:W-R,y2:y,stroke:'#dfeae2','stroke-width':'1'}));
    const txt=svgEl('text',{x:L-10,y:y+4,'text-anchor':'end',fill:'#789083','font-size':'18'}); txt.textContent=val.toFixed(1).replace('.',','); svg.appendChild(txt);
  }
  for (let day of [1,8,15,22,29]) {
    if (day > daysInMonth) continue;
    const x=xFor(day);
    const txt=svgEl('text',{x,y:H-14,'text-anchor':'middle',fill:'#789083','font-size':'18'}); txt.textContent=day; svg.appendChild(txt);
  }

  const points = data.map(m => {
    const d = measurementDate(m);
    const dayFloat = d.getDate() + (d.getHours()*3600+d.getMinutes()*60+d.getSeconds())/86400;
    return { m, x:xFor(dayFloat), y:yFor(m.temperature) };
  });
  const path = svgEl('path',{fill:'none',stroke:'#4d9e64','stroke-width':'5','stroke-linecap':'round','stroke-linejoin':'round'});
  path.setAttribute('d', points.map((p,i)=>`${i?'L':'M'} ${p.x} ${p.y}`).join(' '));
  svg.appendChild(path);

  points.forEach(p => {
    const c=svgEl('circle',{cx:p.x,cy:p.y,r:'8',fill:'#ffffff',stroke:'#3e8f57','stroke-width':'5','data-id':p.m.id,tabindex:'0'});
    c.addEventListener('click', () => showChartTooltip(p));
    c.addEventListener('touchstart', () => showChartTooltip(p), {passive:true});
    svg.appendChild(c);
  });
}

function showChartTooltip(p) {
  const tip=el('chartTooltip');
  const wrap=tip.parentElement.getBoundingClientRect();
  const svgRect=el('temperatureChart').getBoundingClientRect();
  const x=svgRect.left-wrap.left + (p.x/720)*svgRect.width;
  const y=svgRect.top-wrap.top + (p.y/360)*svgRect.height;
  const zt=cycleDayFor(p.m.date);
  tip.innerHTML=`<strong>${tempLabel(p.m.temperature)}</strong><br>${formatDate(p.m.date,{day:'2-digit',month:'2-digit'})} · ${p.m.time.slice(0,5)}${zt?` · ZT ${zt}`:''}`;
  tip.style.left=`${x}px`; tip.style.top=`${y}px`; tip.classList.remove('hidden');
  clearTimeout(tip._timer); tip._timer=setTimeout(()=>tip.classList.add('hidden'),3500);
}

function renderHistory() {
  const list=el('measurementList'); list.innerHTML='';
  const sorted=state.measurements.slice().sort((a,b)=>measurementDate(b)-measurementDate(a));
  el('historyEmpty').classList.toggle('hidden', sorted.length>0);
  sorted.forEach(m => {
    const row=document.createElement('div'); row.className='measurement-row';
    const zt=cycleDayFor(m.date);
    row.innerHTML=`<div class="measurement-main"><strong>${tempLabel(m.temperature)}</strong><small>${formatDate(m.date)} · ${m.time.slice(0,5)} Uhr${zt?` · ZT ${zt}`:''}${m.source==='OT30'?' · OT30':''}</small></div><div class="measurement-actions"><button data-edit="${m.id}" aria-label="Bearbeiten">✎</button><button data-delete="${m.id}" aria-label="Löschen">×</button></div>`;
    list.appendChild(row);
  });
  list.querySelectorAll('[data-edit]').forEach(b=>b.addEventListener('click',()=>openMeasurementDialog(b.dataset.edit)));
  list.querySelectorAll('[data-delete]').forEach(b=>b.addEventListener('click',()=>deleteMeasurement(b.dataset.delete)));
}

function renderCycles() {
  const list=el('cycleStartList'); list.innerHTML='';
  const starts=state.cycleStarts.slice().sort().reverse();
  if (!starts.length) { list.innerHTML='<div class="hint">Noch kein Zyklusstart gespeichert.</div>'; return; }
  starts.forEach(s=>{
    const row=document.createElement('div'); row.className='cycle-row';
    row.innerHTML=`<span>${formatDate(s)}</span><button data-cycle-delete="${s}" aria-label="Zyklusstart löschen">Löschen</button>`;
    list.appendChild(row);
  });
  list.querySelectorAll('[data-cycle-delete]').forEach(b=>b.addEventListener('click',()=>{
    state.cycleStarts=state.cycleStarts.filter(x=>x!==b.dataset.cycleDelete); persist(); renderAll();
  }));
}

function renderStats() {
  const month=monthMeasurements();
  const latest=state.measurements.slice().sort((a,b)=>measurementDate(b)-measurementDate(a))[0];
  el('statMonth').textContent=month.length;
  el('statTotal').textContent=state.measurements.length;
  el('statCycle').textContent=latest ? (cycleDayFor(latest.date) || '–') : '–';
}

function renderSettings() {
  el('yMinInput').value=state.settings.yMin;
  el('yMaxInput').value=state.settings.yMax;
}

function renderAll() {
  renderLatest(); renderChart(); renderHistory(); renderCycles(); renderStats(); renderSettings(); setSyncText();
}

function toast(message) {
  const t=el('toast'); t.textContent=message; t.classList.remove('hidden');
  clearTimeout(t._timer); t._timer=setTimeout(()=>t.classList.add('hidden'),2600);
}

function openMeasurementDialog(id=null) {
  const dlg=el('measurementDialog');
  const m=id ? state.measurements.find(x=>x.id===id) : null;
  el('measurementDialogTitle').textContent=m?'Messung bearbeiten':'Messung hinzufügen';
  el('measurementId').value=m?.id||'';
  const now=new Date();
  el('measurementDate').value=m?.date||localDateKey(now);
  el('measurementTime').value=(m?.time||now.toTimeString().slice(0,8));
  el('measurementTemperature').value=m?.temperature||'';
  dlg.showModal();
}

function deleteMeasurement(id) {
  const m=state.measurements.find(x=>x.id===id); if (!m) return;
  if (!confirm(`${tempLabel(m.temperature)} vom ${formatDate(m.date)} wirklich löschen?`)) return;
  state.measurements=state.measurements.filter(x=>x.id!==id); persist(); renderAll();
}

function saveManualMeasurement() {
  const id=el('measurementId').value;
  const m=normalizeMeasurement({ id:id||undefined, date:el('measurementDate').value, time:el('measurementTime').value, temperature:el('measurementTemperature').value, source:'manual' });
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
  const payload={version:1,exportedAt:new Date().toISOString(),measurements:state.measurements,cycleStarts:state.cycleStarts,settings:state.settings};
  download(`ot30-backup-${localDateKey(new Date())}.json`,JSON.stringify(payload,null,2),'application/json');
}

function exportCsv() {
  const rows=['Datum;Uhrzeit;Temperatur_C;Zyklustag;Quelle'];
  state.measurements.slice().sort((a,b)=>measurementDate(a)-measurementDate(b)).forEach(m=>{
    rows.push([m.date,m.time,Number(m.temperature).toFixed(2).replace('.',','),cycleDayFor(m.date)||'',m.source||''].join(';'));
  });
  download(`ot30-messwerte-${localDateKey(new Date())}.csv`,'\ufeff'+rows.join('\n'),'text/csv;charset=utf-8');
}

async function importFile(file) {
  const text=await file.text();
  if (file.name.toLowerCase().endsWith('.json')) {
    const payload=JSON.parse(text);
    if (!Array.isArray(payload.measurements)) throw new Error('Kein gültiges OT30-Backup');
    state.measurements=payload.measurements.map(normalizeMeasurement);
    state.cycleStarts=Array.isArray(payload.cycleStarts)?payload.cycleStarts:[];
    state.settings={...state.settings,...(payload.settings||{})};
    persist(); renderAll(); toast('Backup importiert.'); return;
  }
  const lines=text.replace(/^\ufeff/,'').trim().split(/\r?\n/);
  if (lines.length<2) throw new Error('CSV enthält keine Daten');
  const sep=lines[0].includes(';')?';':',';
  let added=0;
  for (const line of lines.slice(1)) {
    const cols=line.split(sep); if (cols.length<3) continue;
    const date=cols[0].trim(); const time=(cols[1]||'00:00:00').trim(); const temp=Number(String(cols[2]).replace(',','.'));
    if (/^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(temp)) if (upsertMeasurement({date,time,temperature:temp,source:'import'})) added++;
  }
  persist(); renderAll(); toast(`${added} Messungen importiert.`);
}

function navTo(view) {
  document.querySelectorAll('.view').forEach(v=>v.classList.toggle('active',v.id===`view-${view}`));
  document.querySelectorAll('.nav-item').forEach(b=>b.classList.toggle('active',b.dataset.view===view));
  el('pageTitle').textContent=document.querySelector(`#view-${view}`).dataset.title;
  window.scrollTo({top:0,behavior:'smooth'});
}

function wireUi() {
  document.querySelectorAll('.nav-item').forEach(b=>b.addEventListener('click',()=>navTo(b.dataset.view)));
  el('connectButton').addEventListener('click',()=>connectOt30(true));
  el('connectionPill').addEventListener('click',()=>connectOt30(true));
  el('prevMonth').addEventListener('click',()=>{ state.selectedMonth=new Date(state.selectedMonth.getFullYear(),state.selectedMonth.getMonth()-1,1); renderAll(); });
  el('nextMonth').addEventListener('click',()=>{ state.selectedMonth=new Date(state.selectedMonth.getFullYear(),state.selectedMonth.getMonth()+1,1); renderAll(); });
  el('addMeasurement').addEventListener('click',()=>openMeasurementDialog());
  el('measurementForm').addEventListener('submit',e=>{ if (e.submitter?.value==='cancel') return; e.preventDefault(); saveManualMeasurement(); el('measurementDialog').close(); });
  el('cycleStartQuick').addEventListener('click',()=>{ const latest=state.measurements.slice().sort((a,b)=>measurementDate(b)-measurementDate(a))[0]; addCycleStart(latest?.date||localDateKey(new Date())); });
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
