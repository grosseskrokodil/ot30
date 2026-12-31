const OT30_SERVICE = '0000fff0-0000-1000-8000-00805f9b34fb';
const OT30_MEASUREMENT = '0000fff1-0000-1000-8000-00805f9b34fb';
const OT30_CHANNELS = {
  FFF1: OT30_MEASUREMENT,
  FFF2: '0000fff2-0000-1000-8000-00805f9b34fb',
  FFF4: '0000fff4-0000-1000-8000-00805f9b34fb',
};
const CLOCK_SERVICE = '00001805-0000-1000-8000-00805f9b34fb';
const CLOCK_CHARACTERISTIC = '00002a2b-0000-1000-8000-00805f9b34fb';
const BLE_LOG_LIMIT = 4000;
const CLOCK_WARNING_SECONDS = 120;
const CLOCK_VERIFY_SECONDS = 15;
const STORAGE_KEY = 'ot30-basal-v6';
const LEGACY_KEYS = ['ot30-basal-v5', 'ot30-basal-v4', 'ot30-basal-v3', 'ot30-basal-v2', 'ot30-basal-v1'];
const DAY_MS = 86400000;
const SYNC_IDLE_MS = 1200;

const DEFAULT_SETTINGS = {
  yMin: 35.5,
  yMax: 37.5,
  visibleDays: 14,
  pointSize: 7,
  theme: 'sage',
  colors: {
    pointBorder: '#4f7550',
    pointNeutral: '#ffffff',
    creamy: '#f3e8a7',
    elastic: '#e8c93c',
  },
  forecast: {
    recentWeight: 65,
    historyDepth: 8,
    outlierDamping: 70,
    currentCycle: 40,
    temperatureInfluence: 50,
    temperatureSensitivity: 50,
    mucusInfluence: 25,
    windowDays: 5,
    requireHistory: false,
  },
  quality: {
    timeDeviationMinutes: 60,
    ignoreDisturbedTemps: true,
  },
  lastBackup: null,
  paletteAdjusted: false,
};

const THEME_PRESETS = {
  sage:       { name:'Salbei',     primary:'#a8c3a0', dark:'#4f7550', bg:'#f4f8f3', soft:'#e7f0e4', text:'#263528', muted:'#6f7d70', line:'#dde6dc', pointBorder:'#4f7550', pointNeutral:'#ffffff', creamy:'#f3e8a7', elastic:'#e8c93c' },
  lavender:   { name:'Lavendel',   primary:'#c5b5e3', dark:'#7963a7', bg:'#f8f5fb', soft:'#eee8f8', text:'#322d3b', muted:'#77707e', line:'#e7e0ed', pointBorder:'#7963a7', pointNeutral:'#ffffff', creamy:'#f4e8ae', elastic:'#e6c63a' },
  terracotta: { name:'Terracotta', primary:'#d99a7c', dark:'#9b5e46', bg:'#fcf6f2', soft:'#f6e5dc', text:'#3b2d27', muted:'#806f67', line:'#eadfd8', pointBorder:'#9b5e46', pointNeutral:'#fffdfc', creamy:'#f3e5b0', elastic:'#e0b834' },
  dustyRose:  { name:'Altrosa',    primary:'#d9a9b5', dark:'#9c6676', bg:'#fcf6f8', soft:'#f4e5e9', text:'#3b2e33', muted:'#806f75', line:'#eadfe3', pointBorder:'#9c6676', pointNeutral:'#ffffff', creamy:'#f3e6a6', elastic:'#e4be35' },
  sand:       { name:'Sand',       primary:'#d8c3a5', dark:'#8c7358', bg:'#fbf8f2', soft:'#f1e8da', text:'#3a332b', muted:'#7d756b', line:'#e8e1d7', pointBorder:'#8c7358', pointNeutral:'#fffefd', creamy:'#f5e8b5', elastic:'#d6b331' },
  apricot:    { name:'Apricot',    primary:'#e7b28f', dark:'#a66b50', bg:'#fcf7f2', soft:'#f8e9de', text:'#3e3029', muted:'#837168', line:'#eadfd8', pointBorder:'#a66b50', pointNeutral:'#fffdfb', creamy:'#f5e6ac', elastic:'#dfbb33' },
  toscana:    { name:'Toscana',    primary:'#c98b62', dark:'#87533c', bg:'#fbf5ef', soft:'#f2e2d5', text:'#392c25', muted:'#796a61', line:'#e7ddd4', pointBorder:'#87533c', pointNeutral:'#fffdfb', creamy:'#f1df9d', elastic:'#d9b12e' },
  oliva:      { name:'Oliva',      primary:'#a9ad78', dark:'#676b43', bg:'#f7f7f0', soft:'#e9ead8', text:'#343629', muted:'#747667', line:'#e1e2d5', pointBorder:'#676b43', pointNeutral:'#fffffc', creamy:'#f1e4a3', elastic:'#d8bb31' },
};

const state = {
  measurements: [],
  cycleStarts: [],
  cycleStartAuthorityRanges: [],
  dayData: {},
  settings: structuredCloneSafe(DEFAULT_SETTINGS),
  calendarMonth: new Date(new Date().getFullYear(), new Date().getMonth(), 1),
  device: null,
  characteristic: null,
  bleChannels: {},
  bleConnectionId: 0,
  bleLog: [],
  bleLogDropped: 0,
  bleLogSequence: 0,
  bleClock: null,
  bleClockCharacteristic: null,
  bleClockSyncing: false,
  bleClockSyncResult: null,
  bleStatusRead: null,
  bleReadChannel: null,
  bleRestarting: false,
  bleSelecting: false,
  bleConnectionError: null,
  blePhase: 'nicht verbunden',
  bleOptionalBlocked: false,
  bleBaseOnly: false,
  lastSync: null,
  syncStats: newSyncStats(),
  syncQueue: [],
  syncTimer: null,
  syncNewConnection: true,
  syncStorageError: false,
  syncRenderPending: false,
  syncReceiving: false,
  attachPromise: null,
  reconnectTimer: null,
  chartStartDate: null,
  chartDaySpacing: 28,
  chartFirstRender: true,
  returnToDayDate: null,
};

const el = id => document.getElementById(id);

function structuredCloneSafe(value) {
  return JSON.parse(JSON.stringify(value));
}

function mergeSettings(saved={}) {
  return {
    ...structuredCloneSafe(DEFAULT_SETTINGS),
    ...saved,
    colors: { ...DEFAULT_SETTINGS.colors, ...(saved.colors || {}) },
    forecast: { ...DEFAULT_SETTINGS.forecast, ...(saved.forecast || {}) },
  };
}

function loadState() {
  try {
    let saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (!saved) {
      for (const key of LEGACY_KEYS) {
        const legacy = JSON.parse(localStorage.getItem(key) || 'null');
        if (legacy) { saved = legacy; break; }
      }
    }
    saved = saved || {};
    state.measurements = Array.isArray(saved.measurements)
      ? saved.measurements.map(normalizeMeasurement).filter(m => isDateKey(m.date) && Number.isFinite(m.temperature))
      : [];
    state.cycleStarts = Array.isArray(saved.cycleStarts) ? saved.cycleStarts.filter(isDateKey) : [];
    state.cycleStartAuthorityRanges = normalizeCycleStartAuthorityRanges(saved.cycleStartAuthorityRanges || []);
    state.dayData = normalizeDayData(saved.dayData || {});
    state.settings = mergeSettings(saved.settings || {});
    state.lastSync = saved.lastSync || null;
    if (!state.cycleStartAuthorityRanges.length) inferLegacyImportAuthority(saved);

    // V2-Migration: Zervixschleim war an der Temperaturmessung gespeichert.
    for (const m of state.measurements) {
      if (m.mucus && !state.dayData[m.date]?.mucus) {
        state.dayData[m.date] = { ...(state.dayData[m.date] || {}), mucus: m.mucus };
      }
    }

    state.measurements.sort((a,b) => measurementDate(a) - measurementDate(b));
    applyTheme();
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
    const mucus = ['creamy','elastic'].includes(value?.mucus) ? value.mucus : null;
    if (bleeding || mucus) out[date] = { ...(bleeding ? { bleeding } : {}), ...(mucus ? { mucus } : {}) };
  }
  return out;
}

function persist() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({
    version: 6,
    measurements: state.measurements,
    cycleStarts: state.cycleStarts,
    cycleStartAuthorityRanges: state.cycleStartAuthorityRanges,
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
  const [y,m,d] = String(dateStr).split('-').map(Number);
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

function normalizeCycleStartAuthorityRanges(ranges) {
  const clean=(Array.isArray(ranges)?ranges:[])
    .map(r=>({start:r?.start,end:r?.end,source:String(r?.source||'Import').slice(0,60)}))
    .filter(r=>isDateKey(r.start)&&isDateKey(r.end)&&r.start<=r.end)
    .sort((a,b)=>a.start.localeCompare(b.start)||a.end.localeCompare(b.end));
  const merged=[];
  for (const r of clean) {
    const last=merged.at(-1);
    if (last && r.start<=addDays(last.end,1)) {
      if (r.end>last.end) last.end=r.end;
      if (!last.source.includes(r.source)) last.source=`${last.source} / ${r.source}`.slice(0,60);
    } else merged.push({...r});
  }
  return merged;
}

function isInCycleStartAuthorityRange(dateStr) {
  return state.cycleStartAuthorityRanges.some(r=>dateStr>=r.start && dateStr<=r.end);
}

function addCycleStartAuthorityRange(start,end,source='Import') {
  if (!isDateKey(start)||!isDateKey(end)||start>end) return;
  state.cycleStartAuthorityRanges=normalizeCycleStartAuthorityRanges([
    ...state.cycleStartAuthorityRanges,
    {start,end,source}
  ]);
}

function inferLegacyImportAuthority(saved={}) {
  // V5 did not persist which imported date ranges had explicit cycle starts.
  // Migrate conservatively only when a sizeable set of non-manual/non-OT30 measurements
  // and at least three explicit starts overlap.
  if (Array.isArray(saved.cycleStartAuthorityRanges) && saved.cycleStartAuthorityRanges.length) return;
  const imported=state.measurements.filter(m=>!['manual','OT30'].includes(String(m.source||'')));
  if (imported.length<10) return;
  const dates=imported.map(m=>m.date).filter(isDateKey).sort();
  if (!dates.length) return;
  const importedStart=dates[0], importedEnd=dates.at(-1);
  const explicit=state.cycleStarts.filter(d=>d>=importedStart&&d<=importedEnd).sort();
  if (explicit.length<3) return;
  const preceding=state.cycleStarts.filter(d=>d<=importedStart).sort().at(-1);
  const rangeStart=preceding||explicit[0];
  state.cycleStartAuthorityRanges=normalizeCycleStartAuthorityRanges([{start:rangeStart,end:dateMax(importedEnd,explicit.at(-1)),source:'V5-Import'}]);
}

function dateMax(...values) { return values.filter(Boolean).sort().at(-1) || null; }
function measurementDate(m) { return parseLocalDate(m.date, m.time); }
function clamp(v,min,max) { return Math.max(min,Math.min(max,v)); }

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
function bleedingLabel(value) { return ({ light:'Leicht', medium:'Mittel', heavy:'Stark' })[value] || 'Keine'; }
function mucusLabel(value) { return ({ creamy:'Cremig', elastic:'Elastisch' })[value] || 'Keine Angabe'; }
function mucusForDate(dateStr) { return state.dayData[dateStr]?.mucus || null; }
function isBleeding(dateStr) { return Boolean(state.dayData[dateStr]?.bleeding); }

function bleedingCycleStarts() {
  return Object.keys(state.dayData)
    .filter(d => isBleeding(d) && !isBleeding(addDays(d, -1)))
    .sort();
}

function effectiveCycleStarts() {
  const explicit=state.cycleStarts.filter(isDateKey);
  const derived=bleedingCycleStarts().filter(d=>!isInCycleStartAuthorityRange(d));
  return [...new Set([...explicit,...derived])].sort();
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
  if (!isDateKey(m.date) || !Number.isFinite(m.temperature)) return false;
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

function firstMeasurementForDate(dateStr) {
  return measurementsForDate(dateStr)[0] || null;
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
  const month = bytes[7], day = bytes[8], hour = bytes[9], minute = bytes[10], second = bytes[11], type = bytes[12];
  const date = `${year}-${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')}`;
  const time = `${String(hour).padStart(2,'0')}:${String(minute).padStart(2,'0')}:${String(second).padStart(2,'0')}`;
  return { flags, temperature, date, time, type, raw: Array.from(bytes).map(b => b.toString(16).padStart(2,'0').toUpperCase()).join('-') };
}

function newSyncStats() {
  return {
    connectionId: null, received: 0, added: 0, duplicate: 0, errors: 0,
    other: 0, latest: null, lastError: '', lastPacketLength: null,
    channels: Object.fromEntries(Object.keys(OT30_CHANNELS).map(key=>[key,{received:0,measurements:0,errors:0,other:0,added:0,duplicate:0,latest:null}])),
  };
}

// Check the observed OT30 temperature/timestamp format before accepting a measurement.
function validateOt30Measurement(m) {
  const [y, month, day] = m.date.split('-').map(Number);
  const [h, min, sec] = m.time.split(':').map(Number);
  const d = new Date(Date.UTC(y, month - 1, day));
  if (!isDateKey(m.date) || y < 1900 || d.getUTCFullYear() !== y ||
      d.getUTCMonth() + 1 !== month || d.getUTCDate() !== day ||
      h > 23 || min > 59 || sec > 59 || !Number.isFinite(m.temperature)) {
    throw new Error('Ungültiger Messwert oder Zeitstempel');
  }
}

// A diagnostic session is only held in memory; no cycle data or settings are
// included in the exported log. Keep logs across reconnects, with a clear limit.
function bleLog(event, details={}) {
  const entry = {seq: ++state.bleLogSequence, at: new Date().toISOString(), connection:state.bleConnectionId, event, ...details};
  if (state.bleLog.length >= BLE_LOG_LIMIT) {
    state.bleLog.splice(0, 100);
    state.bleLogDropped += 100;
  }
  state.bleLog.push(entry);
  return entry;
}

function bleError(error) {
  return `${error?.name || 'Error'}: ${error?.message || String(error)}`;
}

function copyBleValue(value) {
  if (value && value.buffer && Number.isInteger(value.byteLength)) {
    return Uint8Array.from(new Uint8Array(value.buffer, value.byteOffset || 0, value.byteLength));
  }
  if (value instanceof ArrayBuffer) return Uint8Array.from(new Uint8Array(value));
  throw new Error('Datenpaket fehlt oder hat ein unbekanntes Format');
}

function bleHex(bytes) {
  return Array.from(bytes,b=>b.toString(16).padStart(2,'0').toUpperCase()).join('-');
}

// Precisely the single-record format confirmed in earlier OT30 captures.
// The extra channels can also carry control packets. Do not treat them as
// temperatures just because the payload happens to be 13 bytes long.
function looksLikeOt30Measurement(bytes) {
  return bytes.length === 13 && bytes[0] === 0x06 && bytes[4] === 0xfe && bytes[12] === 0x06;
}

function newerBleMeasurement(previous, decoded) {
  return !previous || decoded.date+'T'+decoded.time > previous.date+'T'+previous.time ? decoded : previous;
}

// Snapshot the bytes immediately (BLE bridges can reuse a DataView).
// No storage access or chart rebuild takes place inside the reception loop.
function onMeasurement(event, channel='FFF1') {
  if (state.syncNewConnection && !state.syncQueue.length) {
    state.syncStats = newSyncStats();
    state.syncStats.connectionId = state.bleConnectionId;
    state.syncNewConnection = false;
  }
  const stats = state.syncStats;
  const perChannel = stats.channels[channel];
  if (!perChannel) return;
  stats.received++;
  perChannel.received++;
  let bytes = null;
  let classification = 'unbekannt';
  let decoded = null;
  let problem = '';
  try {
    bytes = copyBleValue(event.target?.value ?? event.value);
    stats.lastPacketLength = bytes.length;
    if (looksLikeOt30Measurement(bytes)) {
      decoded = decodeOt30Packet(new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength));
      validateOt30Measurement(decoded);
      // The manufacturer's measuring range is 32.00–43.99 °C.
      // Compare integer hundredths to avoid binary rounding at the bounds.
      const hundredths = Math.round(decoded.temperature*100);
      if (hundredths < 3200 || hundredths > 4399) throw new Error('Temperatur außerhalb des OT30-Messbereichs');
      decoded.channel = channel;
      state.syncQueue.push(decoded);
      perChannel.measurements++;
      perChannel.latest = newerBleMeasurement(perChannel.latest, decoded);
      stats.latest = newerBleMeasurement(stats.latest, decoded);
      classification = 'messwert';
    } else if (channel === 'FFF1') {
      // FFF1 previously transmitted only the verified 13-byte measurement format.
      // Preserve unrecognized frames in the log instead of guessing/truncating.
      throw new Error(`Nicht bestätigtes FFF1-Datenformat (${bytes.length} Byte)`);
    } else {
      stats.other++;
      perChannel.other++;
      classification = 'status-oder-unbekannt';
    }
  } catch (e) {
    stats.errors++;
    perChannel.errors++;
    problem = String(e.message || e);
    stats.lastError = channel+': '+problem;
    classification = 'fehlerhaft';
    decoded = null;
    console.warn('OT30 Paket konnte nicht sicher dekodiert werden', e);
  }
  bleLog('paket',{channel,uuid:OT30_CHANNELS[channel],length:bytes?.length ?? null,
    hex:bytes ? bleHex(bytes) : null, classification, duringRead:state.bleReadChannel===channel,
    ...(decoded?{measurement:{date:decoded.date,time:decoded.time,temperature:decoded.temperature}}:{}),
    ...(problem?{error:problem}:{})});
  if (!state.syncReceiving) {
    state.syncReceiving = true;
    setSyncText();
  }
  clearTimeout(state.syncTimer);
  state.syncTimer = setTimeout(flushSyncQueue, SYNC_IDLE_MS);
}

// One write and at most one full render per burst. Existing entries are never
// overwritten by BLE (including manually assigned disturbance flags).
function flushSyncQueue(render = true) {
  clearTimeout(state.syncTimer);
  state.syncTimer = null;
  state.syncReceiving = false;
  if (!state.syncQueue.length) {
    if (render) setSyncText();
    return true;
  }
  const stats = state.syncStats;
  const previous = state.measurements;
  const previousLastSync = state.lastSync;
  const known = new Set(previous.map(makeId));
  const additions = [];
  let duplicates = 0;
  const channelChanges = Object.fromEntries(Object.keys(OT30_CHANNELS).map(key=>[key,{added:0,duplicate:0}]));
  for (const decoded of state.syncQueue) {
    const m = normalizeMeasurement({date:decoded.date,time:decoded.time,temperature:decoded.temperature,source:'OT30'});
    const key = makeId(m);
    const changes = channelChanges[decoded.channel || 'FFF1'];
    if (known.has(key)) { duplicates++; changes.duplicate++; continue; }
    known.add(key);
    additions.push(m); changes.added++;
  }
  if (additions.length) state.measurements = previous.concat(additions).sort((a,b)=>measurementDate(a)-measurementDate(b));
  state.lastSync = new Date().toISOString();
  try {
    persist();
  } catch (e) {
    // localStorage writes are atomic; do not report data as saved if the write failed.
    state.measurements = previous;
    state.lastSync = previousLastSync;
    state.syncStorageError = true;
    bleLog('speicher-fehler',{pending:state.syncQueue.length,error:bleError(e)});
    console.error('OT30 Messwerte konnten nicht gespeichert werden', e);
    if (render) setSyncText();
    return false;
  }
  state.syncQueue = [];
  state.syncStorageError = false;
  stats.added += additions.length;
  stats.duplicate += duplicates;
  for (const [channel, changes] of Object.entries(channelChanges)) {
    stats.channels[channel].added += changes.added;
    stats.channels[channel].duplicate += changes.duplicate;
  }
  bleLog('gespeichert',{added:additions.length,duplicate:duplicates,channels:channelChanges});
  state.syncRenderPending = true;
  if (render) renderAfterSync();
  return true;
}

function renderAfterSync() {
  if (state.syncRenderPending) {
    try {
      renderAll();
      state.syncRenderPending = false;
    } catch (e) {
      console.error('OT30 gespeichert, Anzeige konnte nicht aktualisiert werden', e);
    }
  }
  setSyncText();
}

function setConnection(status, text) {
  const pill = el('connectionPill');
  pill.classList.remove('status-offline','status-connecting','status-online');
  pill.classList.add(status === 'online' ? 'status-online' : status === 'connecting' ? 'status-connecting' : 'status-offline');
  el('connectionText').textContent = text;
}

// Receive/diagnostic access remains read/subscribe only. The only explicit
// write action in V6.4 is the standard Current Time characteristic (2A2B).
function detachBleChannels() {
  for (const entry of Object.values(state.bleChannels)) {
    if (entry.characteristic && entry.listener) {
      entry.characteristic.removeEventListener('characteristicvaluechanged',entry.listener);
    }
    entry.characteristic = null;
    entry.listener = null;
    if (entry.status === 'aktiv' || entry.status === 'anmelden') entry.status = 'getrennt';
  }
  state.characteristic = null;
  state.bleClockCharacteristic = null;
}

function channelState(channel) {
  return state.bleChannels[channel] || {status:'nicht verbunden',error:''};
}

function ensureBleConnection(device, connectionId) {
  if (state.device !== device || state.bleConnectionId !== connectionId || !device.gatt.connected) {
    throw new Error('Bluetooth-Verbindung während des Vorgangs getrennt');
  }
}

// Optional reads/discovery must not prevent reception indefinitely on Bluefy.
// Web Bluetooth has no cancellation for a pending GATT operation; report a
// timeout explicitly rather than treating it as proof that a channel is absent.
async function bleOptional(operation, label, timeout=4500) {
  let timer;
  try {
    return await Promise.race([
      Promise.resolve().then(operation),
      new Promise((_,reject)=>{timer=setTimeout(()=>{
        const e=new Error(label+' – Zeitüberschreitung');
        e.name='TimeoutError';
        reject(e);
      },timeout);}),
    ]);
  } finally { clearTimeout(timer); }
}

async function attachDevice(device) {
  if (!device || state.bleClockSyncing) return;
  if (state.attachPromise) return state.attachPromise;
  if (state.device === device && device.gatt.connected && state.characteristic) return;
  if (!flushSyncQueue()) throw new Error('Empfangene Messwerte noch nicht gespeichert');
  const task = attachDeviceOnce(device);
  state.attachPromise = task;
  setSyncText();
  try { return await task; }
  finally {
    if (state.attachPromise === task) state.attachPromise = null;
    setSyncText();
  }
}

function setBlePhase(phase, details={}) {
  state.blePhase=phase;
  bleLog('verbindung-schritt',{step:phase,...details});
  setSyncText();
}

function bleDelay(ms) { return new Promise(resolve=>setTimeout(resolve,ms)); }

async function connectOriginalGatt(device,connectionId) {
  // Same GATT call as V6.1. Retry just the connection once after a quick error;
  // never overlap pending native connect operations.
  for(let attempt=1;attempt<=2;attempt++) {
    setBlePhase('GATT verbinden',{attempt});
    try {
      const wasConnected=Boolean(device.gatt.connected);
      const server=wasConnected?device.gatt:await device.gatt.connect();
      bleLog('gatt-verbunden',{attempt,wasConnected,connected:device.gatt.connected});
      return server;
    } catch(e) {
      bleLog('gatt-verbindungsfehler',{attempt,error:bleError(e),code:e?.code??null});
      if(attempt===2 || state.device!==device || state.bleConnectionId!==connectionId) throw e;
      setBlePhase('GATT erneut versuchen',{attempt:2});
      await bleDelay(750);
    }
  }
}

function registerBleListener(channel,ch,connectionId) {
  const entry=state.bleChannels[channel];
  if (!ch) throw new Error('Schnittstelle nicht verfügbar');
  const listener=event=>{
    if(state.bleConnectionId!==connectionId || state.bleChannels[channel]!==entry || entry.characteristic!==ch) return;
    onMeasurement(event,channel);
  };
  entry.characteristic=ch;
  entry.listener=listener;
  ch.addEventListener('characteristicvaluechanged',listener);
  entry.status='gefunden';
  bleLog('kanal-gefunden',{channel,uuid:OT30_CHANNELS[channel]});
  return entry;
}

async function attachDeviceOnce(device) {
  clearTimeout(state.reconnectTimer);
  detachBleChannels();
  if(state.device && state.device!==device) state.device.removeEventListener?.('gattserverdisconnected',onDisconnected);
  state.device=device;
  device.removeEventListener?.('gattserverdisconnected',onDisconnected);
  device.addEventListener('gattserverdisconnected',onDisconnected);
  const connectionId=++state.bleConnectionId;
  state.bleChannels=Object.fromEntries(Object.keys(OT30_CHANNELS).map(channel=>[channel,{
    status:channel==='FFF1'?'suche':'wartet auf FFF1',characteristic:null,listener:null,error:''
  }]));
  state.bleClock=null;
  state.bleClockCharacteristic=null;
  state.bleClockSyncResult=null;
  state.bleStatusRead=null;
  state.bleReadChannel=null;
  state.bleConnectionError=null;
  state.bleOptionalBlocked=false;
  state.syncNewConnection=true;
  setConnection('connecting','Verbinde…');
  el('syncMessage').textContent='Stelle zuerst die ursprüngliche OT30-Verbindung her (FFF1).';
  bleLog('verbindung-start',{mode:'v6.1-basisverbindung',basicTest:state.bleBaseOnly});
  let server,service;

  // Stage 1: the original, previously working sequence, with no optional
  // service discovery or extra subscriptions ahead of FFF1.
  try {
    server=await connectOriginalGatt(device,connectionId);
    setBlePhase('FFF0 suchen');
    service=await server.getPrimaryService(OT30_SERVICE);
    bleLog('dienst-gefunden',{uuid:OT30_SERVICE});
    setBlePhase('FFF1 suchen');
    const ch=await service.getCharacteristic(OT30_MEASUREMENT);
    const entry=registerBleListener('FFF1',ch,connectionId);
    state.characteristic=ch; // listen before startNotifications can emit
    entry.status='anmelden';
    setBlePhase('FFF1 anmelden');
    bleLog('anmelden-start',{channel:'FFF1'});
    await ch.startNotifications();
    ensureBleConnection(device,connectionId);
    if(state.characteristic!==ch) throw new Error('FFF1 wurde während der Anmeldung getrennt');
    entry.status='aktiv';
    bleLog('kanal-aktiv',{channel:'FFF1'});
    setBlePhase('FFF1 bereit');
    setConnection('online','OT30 verbunden');
    el('connectButton').textContent='OT30 verbunden';
    el('syncMessage').textContent='FFF1 aktiv. Zusatzkanäle werden jetzt separat geprüft. Warte nach Möglichkeit auf „Empfang bereit“.';
    bleLog('basis-empfang-bereit',{active:['FFF1']});
    setSyncText();
  } catch(e) {
    const step=state.blePhase;
    state.bleConnectionError={step,error:bleError(e)};
    bleLog('verbindung-fehler',{step,error:bleError(e),code:e?.code??null});
    detachBleChannels();
    state.bleChannels.FFF1.status='fehlgeschlagen';
    state.bleChannels.FFF1.error=bleError(e);
    for(const channel of ['FFF2','FFF4']) state.bleChannels[channel].status='nicht geprüft';
    state.blePhase='Basisverbindung fehlgeschlagen';
    flushSyncQueue();
    setConnection('offline','Nicht verbunden');
    el('connectButton').textContent='OT30 verbinden';
    el('syncMessage').textContent='Verbindung bei „'+step+'“ fehlgeschlagen. Thermometer einschalten und OT30 erneut auswählen.';
    setSyncText();
    throw e;
  }

  // A controlled V6.1-only comparison: same reception and protocol export,
  // but no access at all to the additional channels or services.
  if(state.bleBaseOnly) {
    for(const channel of ['FFF2','FFF4']) state.bleChannels[channel].status='deaktiviert (Basistest)';
    setBlePhase('Empfang bereit · nur FFF1');
    el('syncMessage').textContent='Basistest aktiv: nur FFF1. Drücke am OT30 die Taste für Speicher/Upload. Das Protokoll erfasst weiterhin alle empfangenen Pakete.';
    bleLog('empfang-bereit',{active:['FFF1'],mode:'basis-test'});
    setSyncText();
    return;
  }

  // Stage 2: best-effort, read-only diagnostics. Errors here must NEVER
  // invalidate a working FFF1 listener or mark its data as lost.
  try {
    await activateExtraDiagnostics(server,service,device,connectionId);
  } catch(e) {
    bleLog('zusatzdiagnose-fehler',{step:state.blePhase,error:bleError(e)});
    if(e?.name==='TimeoutError') state.bleOptionalBlocked=true;
    if(state.bleConnectionId===connectionId) {
      for(const channel of ['FFF2','FFF4']) {
        const entry=state.bleChannels[channel];
        if(entry.status==='wartet auf FFF1'||entry.status==='suche') {
          entry.status='nicht geprüft';
          entry.error='Zusatzdiagnose unterbrochen';
        }
      }
      if(!state.bleClock) state.bleClock={error:'Zusatzdiagnose unterbrochen: '+bleError(e)};
    }
  }
  if(state.device===device && state.bleConnectionId===connectionId && !device.gatt.connected && state.characteristic) {
    onDisconnected({target:device});
  }
  if(state.device===device && state.bleConnectionId===connectionId && device.gatt.connected && state.characteristic) {
    const allActive=['FFF1','FFF2','FFF4'].every(channel=>state.bleChannels[channel].status==='aktiv');
    setBlePhase('Empfang bereit');
    setConnection('online','OT30 verbunden');
    el('syncMessage').textContent=allActive
      ? 'Empfang bereit: alle drei Kanäle aktiv. Drücke am OT30 die Taste für Speicher/Upload.'
      : 'Empfang bereit: FFF1 aktiv. Einige Zusatzfunktionen sind nicht verfügbar (siehe Diagnose). Drücke am OT30 die Taste für Speicher/Upload.';
    bleLog('empfang-bereit',{active:Object.keys(state.bleChannels).filter(k=>state.bleChannels[k].status==='aktiv')});
  }
  setSyncText();
}

async function activateExtraDiagnostics(server,service,device,connectionId) {
  // If FFF1 immediately starts its history dump, wait for the quiet period
  // before additional GATT reads/subscriptions to avoid disturbing it.
  const start=Date.now();
  if(state.syncReceiving) bleLog('zusatzdiagnose-wartet-auf-empfang');
  while(state.syncReceiving && Date.now()-start<5000) {
    await bleDelay(100);
    ensureBleConnection(device,connectionId);
  }
  if(state.syncReceiving) throw new Error('Laufende Übertragung – Zusatzdiagnose übersprungen');
  for(const channel of ['FFF2','FFF4']) {
    ensureBleConnection(device,connectionId);
    const entry=state.bleChannels[channel];
    let operation='finden';
    try {
      entry.status='suche';
      setBlePhase(channel+' suchen');
      const ch=await bleOptional(()=>service.getCharacteristic(OT30_CHANNELS[channel]),channel+' suchen');
      ensureBleConnection(device,connectionId);
      registerBleListener(channel,ch,connectionId);
      operation='anmelden';
      entry.status='anmelden';
      setBlePhase(channel+' anmelden');
      bleLog('anmelden-start',{channel});
      await bleOptional(()=>ch.startNotifications(),channel+' anmelden');
      ensureBleConnection(device,connectionId);
      entry.status='aktiv';
      bleLog('kanal-aktiv',{channel});
    } catch(e) {
      ensureBleConnection(device,connectionId);
      entry.status=operation==='finden'?'nicht verfügbar':'nicht bestätigt';
      entry.error=bleError(e);
      bleLog('kanal-fehler',{channel,operation,error:entry.error});
      // A timeout cannot cancel the outstanding native operation. Don't send
      // more optional requests on this connection in that case.
      if(e?.name==='TimeoutError') throw e;
    }
  }
  await readOt30Diagnostics(server,device,connectionId);
}

function decodeDeviceClock(bytes, phoneTime=new Date()) {
  // Bluetooth Current Time: Date Time (7), day of week, fractions256, reason.
  if (bytes.length !== 10) throw new Error(`Unerwartete Uhren-Paketlänge: ${bytes.length}`);
  const year=bytes[0]|bytes[1]<<8, month=bytes[2], day=bytes[3], h=bytes[4], m=bytes[5], sec=bytes[6];
  const pad=v=>String(v).padStart(2,'0');
  const civil=Date.UTC(year,month-1,day,h,m,sec);
  const d=new Date(civil);
  if (year<1900 || d.getUTCFullYear()!==year || d.getUTCMonth()+1!==month || d.getUTCDate()!==day || h>23 || m>59 || sec>59) throw new Error('Geräteuhr liefert ein ungültiges oder nicht gesetztes Datum');
  const phoneCivil=Date.UTC(phoneTime.getFullYear(),phoneTime.getMonth(),phoneTime.getDate(),phoneTime.getHours(),phoneTime.getMinutes(),phoneTime.getSeconds());
  return {
    deviceDate:`${year}-${pad(month)}-${pad(day)}`,deviceTime:`${pad(h)}:${pad(m)}:${pad(sec)}`,
    phoneDate:localDateKey(phoneTime),phoneTime:`${pad(phoneTime.getHours())}:${pad(phoneTime.getMinutes())}:${pad(phoneTime.getSeconds())}`,
    differenceSeconds: Math.round((civil-phoneCivil)/1000),
    readAt:phoneTime.toISOString(),
  };
}

async function readOt30Diagnostics(server,device,connectionId) {
  const ch=state.bleChannels.FFF4?.characteristic;
  if(ch) {
    try {
      setBlePhase('FFF4 lesen');
      state.bleReadChannel='FFF4';
      const value=await bleOptional(()=>ch.readValue(),'FFF4 lesen',3000);
      ensureBleConnection(device,connectionId);
      const bytes=copyBleValue(value);
      state.bleStatusRead={hex:bleHex(bytes),length:bytes.length};
      bleLog('gelesen',{channel:'FFF4',uuid:OT30_CHANNELS.FFF4,...state.bleStatusRead});
    } catch(e) {
      ensureBleConnection(device,connectionId);
      state.bleStatusRead={error:bleError(e)};
      bleLog('lese-fehler',{channel:'FFF4',error:state.bleStatusRead.error});
      if(e?.name==='TimeoutError') throw e;
    } finally { if(state.bleConnectionId===connectionId) state.bleReadChannel=null; }
  }
  await readDeviceClock(server,device,connectionId);
}

function encodeDeviceClock(phoneTime=new Date()) {
  // Standard CTS, local civil time (not UTC), Monday=1, Sunday=7.
  const year=phoneTime.getFullYear();
  if (!Number.isFinite(phoneTime.getTime()) || year<1900 || year>9999) throw new Error('Ungültige iPhone-Uhr');
  return Uint8Array.of(year&255,year>>8,phoneTime.getMonth()+1,phoneTime.getDate(),
    phoneTime.getHours(),phoneTime.getMinutes(),phoneTime.getSeconds(),
    phoneTime.getDay()||7,Math.floor(phoneTime.getMilliseconds()*256/1000),
    0x01); // manual adjustment triggered by the user
}

function clockWriteMethod(clock) {
  if(!clock || clock.properties?.write===false) return null;
  if(typeof clock.writeValueWithResponse==='function') return 'writeValueWithResponse';
  // Bluefy and older Web Bluetooth implementations expose the legacy method.
  if(typeof clock.writeValue==='function') return 'writeValue';
  return null;
}

async function readCurrentClock(clock,device,connectionId) {
  const value=await bleOptional(()=>clock.readValue(),'Uhr lesen',3000);
  ensureBleConnection(device,connectionId);
  const bytes=copyBleValue(value);
  const raw=bleHex(bytes);
  bleLog('gelesen',{channel:'2A2B',uuid:CLOCK_CHARACTERISTIC,length:bytes.length,hex:raw});
  if(bytes.length===10) state.bleClockCharacteristic=clock;
  // A 10-byte packet with an unset/invalid date can still be corrected.
  try {
    state.bleClock={...decodeDeviceClock(bytes),hex:raw};
    bleLog('uhr-vergleich',{...state.bleClock});
    return state.bleClock;
  } catch(e) {
    state.bleClock={error:bleError(e),hex:raw};
    bleLog('lese-fehler',{channel:'2A2B',error:state.bleClock.error});
    throw e;
  }
}

async function readDeviceClock(server,device,connectionId) {
  if(state.bleOptionalBlocked) {
    state.bleClock={error:'Optionale Anfrage blockiert. Bitte erneut synchronisieren.'};
    setSyncText(); return;
  }
  state.bleClockCharacteristic=null;
  try {
    setBlePhase('Geräteuhr suchen');
    const service=await bleOptional(()=>server.getPrimaryService(CLOCK_SERVICE),'Uhr suchen',3000);
    ensureBleConnection(device,connectionId);
    setBlePhase('2A2B suchen');
    const clock=await bleOptional(()=>service.getCharacteristic(CLOCK_CHARACTERISTIC),'Uhr finden',3000);
    ensureBleConnection(device,connectionId);
    setBlePhase('2A2B lesen');
    await readCurrentClock(clock,device,connectionId);
  } catch(e) {
    ensureBleConnection(device,connectionId);
    if(!state.bleClockCharacteristic) state.bleClock={error:bleError(e)};
    bleLog('lese-fehler',{channel:'2A2B',error:bleError(e)});
    if(e?.name==='TimeoutError') state.bleOptionalBlocked=true;
  }
  setSyncText();
}

async function synchronizeDeviceClock() {
  const device=state.device, connectionId=state.bleConnectionId;
  const clock=state.bleClockCharacteristic;
  const method=clockWriteMethod(clock);
  if(state.bleClockSyncing||state.bleRestarting||state.bleSelecting||state.attachPromise) return;
  if(!device?.gatt.connected||!state.characteristic||state.bleBaseOnly||state.bleOptionalBlocked||!method||state.bleClockSyncResult?.success===false) return;
  if(state.syncReceiving) return toast('Bitte warte, bis die Messwertübertragung abgeschlossen ist.');
  if(!flushSyncQueue()) return toast('Bitte zuerst die empfangenen Messwerte speichern.');
  state.bleClockSyncing=true;
  state.bleClockSyncResult=null;
  setSyncText();
  let attempted=false, acknowledged=false;
  try {
    ensureBleConnection(device,connectionId);
    const target=new Date();
    const bytes=encodeDeviceClock(target);
    bleLog('uhr-schreiben-start',{channel:'2A2B',uuid:CLOCK_CHARACTERISTIC,method,
      previous:state.bleClock, target:target.toISOString(),hex:bleHex(bytes)});
    setBlePhase('Geräteuhr einstellen');
    attempted=true;
    await bleOptional(()=>clock[method](bytes),'Uhr schreiben',5000);
    ensureBleConnection(device,connectionId);
    acknowledged=true;
    bleLog('uhr-schreiben-bestätigt',{channel:'2A2B',method});
    await bleDelay(250);
    ensureBleConnection(device,connectionId);
    setBlePhase('Geräteuhr erneut lesen');
    const result=await readCurrentClock(clock,device,connectionId);
    if(Math.abs(result.differenceSeconds)>CLOCK_VERIFY_SECONDS) {
      throw new Error('Geräteuhr weicht nach dem Schreiben noch vom iPhone ab');
    }
    state.bleClockSyncResult={success:true,at:new Date().toISOString(),differenceSeconds:result.differenceSeconds};
    bleLog('uhr-synchronisiert',{...state.bleClockSyncResult});
  } catch(e) {
    const sameConnection=state.device===device&&state.bleConnectionId===connectionId;
    if(sameConnection) {
      if(e?.name==='TimeoutError') state.bleOptionalBlocked=true;
      state.bleClockSyncResult={success:false,attempted,acknowledged,error:bleError(e)};
      // A write can be applied even if the acknowledgement/readback is lost.
      // Never repeat automatically or announce success without a verified read.
      bleLog('uhr-synchronisierung-fehler',{...state.bleClockSyncResult});
    }
  } finally {
    state.bleClockSyncing=false;
    if(state.device===device&&state.bleConnectionId===connectionId&&device.gatt.connected&&state.characteristic) {
      setBlePhase('Empfang bereit');
    } else if(state.device===device&&!device.gatt.connected) {
      // A disconnect during an outstanding write may have deferred reconnect.
      clearTimeout(state.reconnectTimer);
      state.reconnectTimer=setTimeout(()=>{if(state.device===device&&!state.bleRestarting&&!state.bleSelecting) attachDevice(device).catch(()=>{});},2500);
    }
    setSyncText();
  }
}

function sameBleDevice(a,b) { return Boolean(a&&b&&(a===b||(a.id&&b.id&&a.id===b.id))); }

async function connectOt30(manual=true,includeClock=false) {
  if(!navigator.bluetooth) {
    setConnection('offline','Bluetooth nicht verfügbar');
    el('syncMessage').textContent='Dieser Browser unterstützt Web Bluetooth nicht. Öffne die Seite auf dem iPhone in Bluefy.';
    return;
  }
  if(state.bleSelecting||state.bleRestarting||state.attachPromise||state.bleClockSyncing) return;
  state.bleSelecting=true;
  // Preserve the original pairing request exactly for normal connections.
  // Request the extra service only after an explicit separate user action.
  const services=includeClock?[OT30_SERVICE,CLOCK_SERVICE]:[OT30_SERVICE];
  if(!state.characteristic) state.bleConnectionError=null;
  let step='Geräteauswahl';
  try {
    let device=null;
    if(!manual) {
      if(!navigator.bluetooth.getDevices) {
        bleLog('automatische-auswahl-nicht-verfügbar'); return;
      }
      step='Bekannte Geräte suchen';
      bleLog('auswahl-start',{mode:'bekanntes-gerät'});
      const known=await navigator.bluetooth.getDevices();
      device=known.find(d=>(d.name||'').toUpperCase().includes('OT30'))||(known.length===1?known[0]:null);
      if(!device) { bleLog('kein-bekanntes-ot30'); return; }
    } else {
      bleLog('auswahl-start',{mode:includeClock?'optionale-uhr-freigeben':'v6.1-standard',optionalServices:services});
      // Must be invoked directly in the button gesture; no delays before it.
      device=await navigator.bluetooth.requestDevice({filters:[{namePrefix:'OT30'}],optionalServices:services});
    }
    if(!device) return;
    bleLog('auswahl-erfolgreich',{mode:includeClock?'uhr':'basis',name:device.name||'(ohne Namen)'});
    if(sameBleDevice(state.device,device)&&state.device.gatt.connected&&state.characteristic) {
      if(includeClock) {
        step='Geräteuhr lesen';
        await readDeviceClock(state.device.gatt,state.device,state.bleConnectionId);
        setBlePhase('Empfang bereit');
      } else {
        bleLog('basisverbindung-bereits-aktiv');
      }
    } else if(includeClock&&state.characteristic&&state.device?.gatt.connected) {
      toast('Bitte dasselbe OT30 auswählen. Die bestehende Verbindung bleibt unverändert.');
      bleLog('uhr-auswahl-anderes-gerät');
    } else {
      step='Basisverbindung';
      await attachDevice(device);
    }
  } catch(e) {
    bleLog('auswahl-oder-verbindungsfehler',{step:state.bleConnectionError?.step||step,error:bleError(e),code:e?.code??null});
    console.warn('Bluetooth-Verbindung fehlgeschlagen',e);
    if(!state.characteristic) {
      if(!state.bleConnectionError) state.bleConnectionError={step,error:bleError(e)};
      setConnection('offline','Nicht verbunden');
      el('connectButton').textContent='OT30 verbinden';
      el('syncMessage').textContent='Verbindung bei „'+state.bleConnectionError.step+'“ fehlgeschlagen. Bitte OT30 einschalten und erneut auswählen.';
      if(manual) toast('Verbindung nicht hergestellt. Bitte OT30 erneut auswählen.');
    } else if(includeClock) {
      // A declined or failed extra permission must not affect data reception.
      state.bleClock={error:bleError(e)};
      toast('Uhrzugriff nicht hergestellt. FFF1 bleibt aktiv.');
    }
  } finally {
    state.bleSelecting=false;
    setSyncText();
  }
}

async function restartOt30Sync() {
  if (!navigator.bluetooth || state.bleRestarting || state.bleSelecting || state.attachPromise || state.bleClockSyncing) return;
  if (!flushSyncQueue()) return toast('Bitte zuerst die empfangenen Messwerte speichern.');
  const device=state.device;
  if (!device) return connectOt30(true);
  state.bleRestarting=true;
  clearTimeout(state.reconnectTimer);
  bleLog('erneut-synchronisieren');
  setConnection('connecting','Verbinde erneut…');
  setSyncText();
  try {
    detachBleChannels();
    if (device.gatt.connected) {
      // Reconnect only the Bluetooth link; do not remove bonding, reset the
      // thermometer, write its memory, or alter any local app data.
      device.gatt.disconnect();
      await new Promise(resolve=>setTimeout(resolve,300));
    }
    await attachDevice(device);
  } catch (e) {
    bleLog('erneut-synchronisieren-fehler',{error:bleError(e)});
    setConnection('offline','Nicht verbunden');
    el('connectButton').textContent='OT30 verbinden';
    el('syncMessage').textContent='Bitte schalte das OT30 ein und tippe erneut auf „Erneut synchronisieren“ oder „OT30 verbinden“.';
  } finally {
    state.bleRestarting=false;
    setSyncText();
  }
}

async function toggleBasicSyncMode() {
  if(state.bleSelecting||state.bleRestarting||state.attachPromise||state.bleClockSyncing) return;
  if(!flushSyncQueue()) return toast('Bitte zuerst die empfangenen Messwerte speichern.');
  state.bleBaseOnly=!state.bleBaseOnly;
  bleLog('diagnose-modus',{mode:state.bleBaseOnly?'nur-FFF1':'erweitert'});
  setSyncText();
  await restartOt30Sync();
}

function onDisconnected(event) {
  if (event?.target && event.target!==state.device) return;
  if (state.device?.gatt.connected) return; // stale delayed event from a manual reconnect
  detachBleChannels();
  bleLog('verbindung-getrennt',{step:state.blePhase});
  state.blePhase='getrennt';
  flushSyncQueue();
  if (state.bleRestarting || !state.device) return;
  setConnection('offline','Verbindung getrennt');
  el('connectButton').textContent='OT30 verbinden';
  el('syncMessage').textContent='OT30 getrennt. Die App versucht die Verbindung automatisch wiederherzustellen.';
  clearTimeout(state.reconnectTimer);
  state.reconnectTimer=setTimeout(async()=>{
    try { if(state.device && !state.bleRestarting) await attachDevice(state.device); } catch (_) {}
  },2500);
  setSyncText();
}

function clockDiagnosticText(clock) {
  if (!clock) return 'Noch nicht gelesen';
  if (clock.error) return 'Nicht lesbar: '+clock.error+' · ggf. Uhrzugriff freigeben';
  const diff=clock.differenceSeconds;
  const abs=Math.abs(diff), days=Math.floor(abs/86400), h=Math.floor(abs%86400/3600), m=Math.floor(abs%3600/60), sec=abs%60;
  const delta=[days?days+' Tage':'',h?h+' h':'',m?m+' min':'',sec?sec+' s':''].filter(Boolean).join(' ');
  return `${formatDate(clock.deviceDate)} · ${clock.deviceTime} · iPhone beim Lesen: ${formatDate(clock.phoneDate)} · ${clock.phoneTime} · ${abs<5?'Uhren stimmen ungefähr überein':delta+(diff>0?' vor der iPhone-Uhr':' hinter der iPhone-Uhr')}`;
}

function buildBluetoothLog() {
  const channels=Object.fromEntries(Object.keys(OT30_CHANNELS).map(key=>{
    const v=channelState(key);
    return [key,{uuid:OT30_CHANNELS[key],status:v.status,error:v.error||null,...state.syncStats.channels[key]}];
  }));
  return {
    format:'ot30-ble-diagnostic-v1',appVersion:'6.4',exportedAt:new Date().toISOString(),
    connection:state.bleConnectionId,phase:state.blePhase,diagnosticMode:state.bleBaseOnly?'nur-FFF1':'erweitert',connectionError:state.bleConnectionError,optionalBlocked:state.bleOptionalBlocked,statistics:state.syncStats,channels,
    clock:state.bleClock,clockSynchronization:state.bleClockSyncResult,fff4Read:state.bleStatusRead,
    pendingMeasurements:state.syncQueue.length,storageError:state.syncStorageError,
    droppedOldLogEntries:state.bleLogDropped,events:state.bleLog.slice(),
  };
}

async function exportBluetoothLog() {
  const filename=`ot30-bluetooth-v6.4-${localDateKey(new Date())}.json`;
  const content=JSON.stringify(buildBluetoothLog(),null,2);
  try {
    if (navigator.share && typeof File==='function') {
      const file=new File([content],filename,{type:'application/json'});
      if (!navigator.canShare || navigator.canShare({files:[file]})) {
        await navigator.share({files:[file],title:'OT30 Bluetooth-Diagnose'});
        return;
      }
    }
    download(filename,content,'application/json');
  } catch (e) {
    if (e?.name==='AbortError') return;
    download(filename,content,'application/json');
  }
}

function renderClockPanel(busy) {
  const panel=el('clockPanel'), message=el('clockPanelMessage'), button=el('syncSetClock');
  if(!panel||!message||!button) return;
  const connected=Boolean(state.device?.gatt.connected&&state.characteristic);
  const clock=state.bleClock, result=state.bleClockSyncResult;
  const visible=!state.bleBaseOnly&&(connected||state.bleClockSyncing||Boolean(result&&!result.success));
  panel.classList.toggle('hidden',!visible);
  if(!visible) return;
  const writable=Boolean(clockWriteMethod(state.bleClockCharacteristic));
  let warning=false, description='';
  if(state.bleClockSyncing) {
    description='Datum und Uhrzeit werden eingestellt und anschließend zurückgelesen…';
  } else if(result&&!result.success) {
    warning=true;
    description='Uhrkorrektur nicht bestätigt. '+result.error+'. Bitte erneut verbinden und Uhr prüfen, bevor du es nochmals versuchst.';
  } else if(result?.success&&connected) {
    description='Thermometeruhr synchronisiert und erfolgreich überprüft. Schalte das OT30 aus und wieder ein, um zu prüfen, ob die Uhrzeit erhalten bleibt.';
  } else if(!clock&&!busy) {
    warning=true;
    description='Geräteuhr noch nicht geprüft. Bitte erneut synchronisieren.';
  } else if(!clock) {
    description='Geräteuhr wird geprüft…';
  } else if(clock.error) {
    warning=true;
    description=state.bleClockCharacteristic
      ? 'Das Thermometer liefert kein gültiges Datum. Stelle die Geräteuhr auf die iPhone-Uhr ein.'
      : 'Geräteuhr konnte nicht geprüft werden. Prüfe den Uhrzugriff in der Bluetooth-Diagnose oder verbinde das OT30 erneut.';
  } else if(Math.abs(clock.differenceSeconds)>CLOCK_WARNING_SECONDS) {
    warning=true;
    description='Achtung: Datum oder Zeit des OT30 stimmt nicht mit dem iPhone überein ('+formatDate(clock.deviceDate)+' · '+clock.deviceTime+'). Neue Messungen können dadurch falsch datiert sein.';
  } else {
    description='Geräteuhr geprüft: '+formatDate(clock.deviceDate)+' · '+clock.deviceTime+' (beim Lesen).';
  }
  if(connected&&!busy&&state.bleClockCharacteristic&&!writable) description+=' Dieser Browser stellt keinen unterstützten Schreibzugriff bereit.';
  if(state.bleOptionalBlocked&&!state.bleClockSyncing) description+=' Bitte zuerst neu verbinden.';
  message.textContent=description;
  panel.classList.toggle('clock-warning',warning);
  button.classList.toggle('hidden',!(connected&&writable));
  button.disabled=busy||!connected||state.syncReceiving||state.bleOptionalBlocked||state.syncStorageError||Boolean(result&&!result.success);
  button.textContent=state.bleClockSyncing?'Uhr wird synchronisiert…':'Thermometeruhr synchronisieren';
}

function setSyncText() {
  const stats = state.syncStats;
  if (state.syncReceiving) el('syncSummary').textContent = 'Empfang läuft…';
  else if (stats.received>0) el('syncSummary').textContent = `${stats.received} empfangen · ${stats.added} neu · ${stats.duplicate} bereits vorhanden`;
  else if (state.lastSync) el('syncSummary').textContent = `Letzte Synchronisation ${new Date(state.lastSync).toLocaleString('de-DE')}`;
  else el('syncSummary').textContent = 'Noch keine Synchronisation';
  if (!el('syncDiagnostics')) return;
  el('syncReceived').textContent=stats.received;
  el('syncAdded').textContent=stats.added;
  el('syncDuplicates').textContent=stats.duplicate;
  el('syncErrors').textContent=stats.errors;
  el('syncNewest').textContent=stats.latest ? `${formatDate(stats.latest.date)} · ${stats.latest.time} · ${tempLabel(stats.latest.temperature)} (${stats.latest.channel||'FFF1'})` : '–';
  el('syncPacketInfo').textContent=stats.lastPacketLength===null?'':`Letztes Paket: ${stats.lastPacketLength} Byte · ${stats.other} Status-/unbekannte Pakete${stats.lastError?' · Letzter Fehler: '+stats.lastError:''}`;
  el('syncRetrySave').classList.toggle('hidden',!state.syncStorageError);
  const status=el('syncDiagnosticStatus');
  status.classList.toggle('sync-error',state.syncStorageError||stats.errors>0||Boolean(state.bleConnectionError));
  if (state.syncStorageError) status.textContent=`Speichern fehlgeschlagen: ${state.syncQueue.length} gültige Pakete warten. Bitte nicht neu laden, sondern Speichern erneut versuchen.`;
  else if (state.bleConnectionError && !state.characteristic) status.textContent='Verbindung fehlgeschlagen bei '+state.bleConnectionError.step+': '+state.bleConnectionError.error;
  else if (state.syncReceiving) status.textContent='Daten werden empfangen und gesammelt…';
  else if (state.syncRenderPending) status.textContent='Messwerte gespeichert. Anzeige wird aktualisiert.';
  else if (state.syncNewConnection && state.characteristic) status.textContent=stats.received?'Warte auf Daten der neuen Verbindung. Paketanzahlen zeigen den letzten Empfang.':'Verbunden – noch kein Datenpaket empfangen. Drücke am OT30 auf Upload.';
  else if (!stats.received) status.textContent='Noch kein Datenpaket seit dem Öffnen empfangen.';
  else if (stats.errors) status.textContent='Empfang beendet · Paketfehler erkannt.';
  else if (stats.added) status.textContent='Neue Messwerte gespeichert.';
  else if (stats.duplicate) status.textContent='Empfang beendet · alle erkannten Messwerte bereits vorhanden.';
  else status.textContent='Empfang beendet · nur Status- oder unbekannte Pakete.';
  for (const channel of Object.keys(OT30_CHANNELS)) {
    const entry=channelState(channel), counts=stats.channels[channel];
    const st=el('syncStatus'+channel), ct=el('syncCount'+channel);
    if (st) {
      st.textContent=entry.status+(entry.error?' · '+entry.error:'');
      st.classList.toggle('is-active',entry.status==='aktiv');
    }
    if (ct) ct.textContent=`${counts.received} Pakete · ${counts.measurements} Messwerte · ${counts.other} andere${counts.errors?' · '+counts.errors+' Fehler':''}`;
  }
  if(el('syncClockStatus')) el('syncClockStatus').textContent=clockDiagnosticText(state.bleClock);
  if(el('syncFff4Read')) el('syncFff4Read').textContent=state.bleStatusRead ? (state.bleStatusRead.error ? 'Nicht lesbar: '+state.bleStatusRead.error : (state.bleStatusRead.hex||'(leer)')) : 'Noch nicht gelesen';
  if(el('syncLogCount')) el('syncLogCount').textContent=`${state.bleLog.length} Protokolleinträge seit Öffnen${state.bleLogDropped?' · '+state.bleLogDropped+' ältere verworfen':''}`;
  const busy=Boolean(state.bleRestarting||state.bleSelecting||state.attachPromise||state.bleClockSyncing);
  renderClockPanel(busy);
  if(el('syncRestart')) el('syncRestart').disabled=busy;
  if(el('syncClockPermission')) {
    el('syncClockPermission').disabled=busy||!state.characteristic||state.bleOptionalBlocked||state.bleBaseOnly;
    el('syncClockPermission').classList.toggle('hidden',state.bleBaseOnly||Boolean(state.bleClockCharacteristic));
  }
  if(el('syncBasicTest')) {
    el('syncBasicTest').disabled=busy;
    el('syncBasicTest').textContent=state.bleBaseOnly?'Zusatzkanäle wieder aktivieren':'Nur FFF1 testen';
  }
  if(el('syncConnectionStep')) el('syncConnectionStep').textContent=state.blePhase;
}

function renderLatest() {
  const latest = state.measurements.slice().sort((a,b) => measurementDate(b) - measurementDate(a))[0];
  if (!latest) {
    el('latestTemperature').textContent = '–';
    el('latestMeta').textContent = 'Noch keine Messung gespeichert';
    el('cycleBadge').textContent = 'ZT –';
    return;
  }
  el('latestTemperature').textContent = tempLabel(latest.temperature);
  const mucus = mucusForDate(latest.date) ? ` · ${mucusLabel(mucusForDate(latest.date))}` : '';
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
  const recentCutoff = addDays(today, -500);
  const recentMeasurements = state.measurements.filter(m => m.date >= recentCutoff);
  const dayDates = Object.keys(state.dayData).filter(d => d >= recentCutoff);
  let start = null;
  if (starts.length) start = starts[0];
  else if (recentMeasurements.length) start = recentMeasurements.map(m => m.date).sort()[0];
  else if (dayDates.length) start = dayDates.sort()[0];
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
    option.value = value; option.textContent = formatMonth(cursor); select.appendChild(option);
    cursor = new Date(cursor.getFullYear(), cursor.getMonth()+1, 1);
  }
  const todayMonth = localDateKey(new Date()).slice(0,7);
  select.value = [...select.options].some(o => o.value === current) ? current : ([...select.options].some(o=>o.value===todayMonth) ? todayMonth : select.options[select.options.length-1]?.value || '');
}

function chartColors() {
  return {
    border: state.settings.colors.pointBorder,
    neutral: state.settings.colors.pointNeutral,
    creamy: state.settings.colors.creamy,
    elastic: state.settings.colors.elastic,
    curve: state.settings.colors.pointBorder,
  };
}

function renderContinuousChart() {
  const svg = el('temperatureChart');
  svg.innerHTML = '';
  const data = state.measurements.slice().sort((a,b)=>measurementDate(a)-measurementDate(b));
  const { start, end } = chartRange();
  state.chartStartDate = start;
  renderMonthJump(start, end);
  el('chartRangeLabel').textContent = `${String(state.settings.yMin).replace('.',',')}–${String(state.settings.yMax).replace('.',',')} °C`;

  const mucusOnlyDates = Object.keys(state.dayData).filter(d => state.dayData[d]?.mucus && measurementsForDate(d).length === 0 && d >= start && d <= end);
  const dataInRange = data.filter(m => m.date >= start && m.date <= end);
  el('chartEmpty').classList.toggle('hidden', dataInRange.length > 0 || mucusOnlyDates.length > 0);

  const H=360,L=48,R=24,T=20,PLOT_BOTTOM=285,MARKER_Y=316,LABEL_Y=345;
  const viewport = Math.max(320, el('chartScroll').clientWidth || window.innerWidth - 32);
  const visibleDays = clamp(Number(state.settings.visibleDays) || 14, 7, 40);
  const daySpacing = clamp((viewport - L - R) / visibleDays, 12, 58);
  state.chartDaySpacing = daySpacing;
  const totalDays=Math.max(1,diffDays(start,end)+1);
  const W=Math.max(viewport, L+R+totalDays*daySpacing);
  const yMin=Number(state.settings.yMin), yMax=Number(state.settings.yMax);
  const colors=chartColors();
  const xForDate = (dateStr, time='00:00:00') => {
    const [hh=0,mm=0,ss=0] = String(time).split(':').map(Number);
    const fraction=(hh*3600+mm*60+ss)/86400;
    return L + (diffDays(start,dateStr)+fraction)*daySpacing;
  };
  const yFor = temp => T + (yMax-temp)/(yMax-yMin)*(PLOT_BOTTOM-T);

  svg.setAttribute('width', W); svg.setAttribute('height', H); svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  el('chartCanvas').style.width = `${W}px`;

  for (let i=0;i<=4;i++) {
    const val = yMin + (yMax-yMin)*i/4;
    const y = yFor(val);
    svg.appendChild(svgEl('line',{x1:L,y1:y,x2:W-R,y2:y,stroke:'#dfe5df','stroke-width':'1'}));
    const txt=svgEl('text',{x:L-9,y:y+4,'text-anchor':'end',fill:'#788078','font-size':'12'}); txt.textContent=val.toFixed(1).replace('.',','); svg.appendChild(txt);
  }

  const starts = new Set(effectiveCycleStarts());
  for (let i=0;i<totalDays;i++) {
    const date=addDays(start,i); const x=xForDate(date); const bleeding=state.dayData[date]?.bleeding;
    if (bleeding) {
      const fill=bleeding==='heavy'?'#ee9cac':bleeding==='medium'?'#f8cbd5':'#fde8ec';
      svg.appendChild(svgEl('rect',{x:x-daySpacing/2,y:T,width:daySpacing,height:PLOT_BOTTOM-T,fill,opacity:'0.72'}));
    }
    if (starts.has(date)) svg.appendChild(svgEl('line',{x1:x-daySpacing/2,y1:T,x2:x-daySpacing/2,y2:PLOT_BOTTOM,stroke:themeValue('dark'),'stroke-width':'2','stroke-dasharray':'4 5',opacity:'.45'}));
    const zt=cycleDayFor(date);
    if (zt) {
      const txt=svgEl('text',{x,y:LABEL_Y,'text-anchor':'middle',fill:zt===1?themeValue('dark'):'#7a817b','font-size':zt===1?'11':'10','font-weight':zt===1?'800':'500'});
      txt.textContent=String(zt); svg.appendChild(txt);
    }
  }

  // Zervixschleim ohne Temperatur: eigene Markerzeile.
  svg.appendChild(svgEl('line',{x1:L,y1:MARKER_Y,x2:W-R,y2:MARKER_Y,stroke:'#e0e4e0','stroke-width':'1'}));
  mucusOnlyDates.forEach(date=>{
    const mucus=mucusForDate(date);
    const fill=mucus==='elastic'?colors.elastic:colors.creamy;
    const c=svgEl('circle',{cx:xForDate(date,'12:00:00'),cy:MARKER_Y,r:String(Math.max(4,Number(state.settings.pointSize)-1)),fill,stroke:'#aeb6b0','stroke-width':'2','data-mucus-date':date,tabindex:'0'});
    const info={m:{date,time:'',temperature:null},x:xForDate(date,'12:00:00'),y:MARKER_Y,mucusOnly:true};
    c.addEventListener('click',()=>showChartTooltip(info,W,H));
    c.addEventListener('touchstart',()=>showChartTooltip(info,W,H),{passive:true});
    svg.appendChild(c);
  });

  if (dataInRange.length) {
    const points=dataInRange.map(m=>({m,x:xForDate(m.date,m.time),y:yFor(m.temperature)}));
    const path=svgEl('path',{fill:'none',stroke:colors.curve,'stroke-width':'4','stroke-linecap':'round','stroke-linejoin':'round'});
    const pathData=points.map((p,i)=>{
      const previous=i>0?points[i-1]:null;
      const consecutive=previous && diffDays(previous.m.date,p.m.date)===1;
      return `${consecutive?'L':'M'} ${p.x} ${p.y}`;
    }).join(' ');
    path.setAttribute('d',pathData); svg.appendChild(path);

    points.forEach(p=>{
      const mucus=mucusForDate(p.m.date);
      const fill=mucus==='creamy'?colors.creamy:mucus==='elastic'?colors.elastic:colors.neutral;
      const c=svgEl('circle',{cx:p.x,cy:p.y,r:String(state.settings.pointSize),fill,stroke:colors.border,'stroke-width':'4','data-id':p.m.id,tabindex:'0'});
      c.addEventListener('click',()=>showChartTooltip(p,W,H));
      c.addEventListener('touchstart',()=>showChartTooltip(p,W,H),{passive:true});
      svg.appendChild(c);
      if (measurementIsDisturbed(p.m)) {
        const flag=svgEl('text',{x:p.x+Number(state.settings.pointSize)+3,y:p.y-Number(state.settings.pointSize)-2,fill:'#815237','font-size':'13','font-weight':'900','text-anchor':'middle','pointer-events':'none'});
        flag.textContent='!'; svg.appendChild(flag);
      }
    });
  }

  if (state.chartFirstRender) {
    state.chartFirstRender=false;
    requestAnimationFrame(()=>{ const scroller=el('chartScroll'); scroller.scrollLeft=Math.max(0,scroller.scrollWidth-scroller.clientWidth); });
  }
}

function showChartTooltip(p,W,H) {
  const tip=el('chartTooltip');
  const chartRect=el('chartCanvas').getBoundingClientRect();
  const svgRect=el('temperatureChart').getBoundingClientRect();
  const x=svgRect.left-chartRect.left + (p.x/W)*svgRect.width;
  const y=svgRect.top-chartRect.top + (p.y/H)*svgRect.height;
  const zt=cycleDayFor(p.m.date);
  const mucus=mucusForDate(p.m.date);
  const bleeding=state.dayData[p.m.date]?.bleeding?`<br>Blutung: ${bleedingLabel(state.dayData[p.m.date].bleeding)}`:'';
  if (p.mucusOnly) tip.innerHTML=`<strong>${mucusLabel(mucus)}</strong><br>${zt?`ZT ${zt} · `:''}${formatDate(p.m.date)}<br>Keine Temperaturmessung${bleeding}`;
  else {
    const disturbance=measurementIsDisturbed(p.m)?`<br><strong>! Störfaktor:</strong> ${escapeHtml(disturbanceText(p.m))}`:'';
    tip.innerHTML=`<strong>${tempLabel(p.m.temperature)}</strong><br>${zt?`ZT ${zt} · `:''}${formatDate(p.m.date)} · ${p.m.time.slice(0,5)}${mucus?` · ${mucusLabel(mucus)}`:''}${bleeding}${disturbance}`;
  }
  tip.style.left=`${x}px`; tip.style.top=`${y}px`; tip.classList.remove('hidden');
  clearTimeout(tip._timer); tip._timer=setTimeout(()=>tip.classList.add('hidden'),3500);
}

function median(values) {
  if (!values.length) return null;
  const a=values.slice().sort((x,y)=>x-y), mid=Math.floor(a.length/2);
  return a.length%2?a[mid]:(a[mid-1]+a[mid])/2;
}

function cycleTemperatureSeries(start,end) {
  const byDate=new Map();
  state.measurements
    .filter(m=>m.date>=start && (!end || m.date<end))
    .sort((a,b)=>measurementDate(a)-measurementDate(b))
    .forEach(m=>{ if (!byDate.has(m.date)) byDate.set(m.date,m.temperature); });
  return [...byDate.entries()].map(([date,temp])=>({date,temp})).sort((a,b)=>a.date.localeCompare(b.date));
}

function detectTemperatureRise(start,end=null) {
  const series=cycleTemperatureSeries(start,end);
  if (series.length<9) return null;
  const sensitivity=Number(state.settings.forecast.temperatureSensitivity)/100;
  const threshold=0.30-(0.18*sensitivity);
  for (let i=6;i<=series.length-3;i++) {
    const prev=series.slice(i-6,i).map(x=>x.temp);
    const next=series.slice(i,i+3).map(x=>x.temp);
    if (next.every(v=>v-median(prev)>=threshold)) return series[i].date;
  }
  return null;
}

function historicalTemperatureDelay(starts) {
  const delays=[];
  for (let i=0;i<starts.length-1;i++) {
    const rise=detectTemperatureRise(starts[i],starts[i+1]);
    if (!rise) continue;
    const d=diffDays(rise,starts[i+1]);
    if (d>=7 && d<=20) delays.push(d);
  }
  return median(delays);
}

function lastElasticBetween(start,end=null) {
  const dates=Object.keys(state.dayData)
    .filter(d=>d>=start && (!end || d<end) && state.dayData[d]?.mucus==='elastic')
    .sort();
  return dates.at(-1)||null;
}

function historicalMucusDelay(starts) {
  const delays=[];
  for (let i=0;i<starts.length-1;i++) {
    const d=lastElasticBetween(starts[i],starts[i+1]);
    if (!d) continue;
    const delay=diffDays(d,starts[i+1]);
    if (delay>=5 && delay<=25) delays.push(delay);
  }
  return median(delays);
}

function prediction() {
  const starts=effectiveCycleStarts();
  if (!starts.length) return null;
  const latest=starts.at(-1);
  const cfg=state.settings.forecast;
  const lengths=[];
  for (let i=1;i<starts.length;i++) {
    const len=diffDays(starts[i-1],starts[i]);
    if (len>=18 && len<=60) lengths.push(len);
  }
  if (cfg.requireHistory && lengths.length<2) return { insufficient:true, needed:3, have:starts.length };

  let centerLength=28;
  let basisParts=[];
  const recent=lengths.slice(-Number(cfg.historyDepth));
  if (recent.length) {
    const med=median(recent);
    const deviations=recent.map(v=>Math.abs(v-med));
    const mad=median(deviations) || 1;
    const clipRadius=Math.max(2,2.5*mad);
    const damp=Number(cfg.outlierDamping)/100;
    const recentStrength=Number(cfg.recentWeight)/100;
    let weightedSum=0,weightSum=0;
    recent.forEach((value,index)=>{
      const clipped=clamp(value,med-clipRadius,med+clipRadius);
      const adjusted=value*(1-damp)+clipped*damp;
      const age=recent.length-1-index;
      const weight=Math.exp(-age*0.35*recentStrength);
      weightedSum+=adjusted*weight; weightSum+=weight;
    });
    centerLength=weightedSum/weightSum;
    basisParts.push(`${recent.length} Zykluslängen`);
  } else basisParts.push('vorläufiger 28-Tage-Basiswert');

  const candidates=[{offset:centerLength,weight:1}];
  const currentDay=diffDays(latest,localDateKey(new Date()))+1;
  if (currentDay>=centerLength-2) {
    candidates.push({offset:Math.max(centerLength,currentDay),weight:Number(cfg.currentCycle)/100});
    if (Number(cfg.currentCycle)>0) basisParts.push('aktueller Zyklus');
  }

  const tempDelay=historicalTemperatureDelay(starts);
  const currentRise=detectTemperatureRise(latest,null);
  if (tempDelay && currentRise && Number(cfg.temperatureInfluence)>0) {
    candidates.push({offset:diffDays(latest,currentRise)+tempDelay,weight:Number(cfg.temperatureInfluence)/100});
    basisParts.push('Temperaturverlauf');
  }

  const mucusDelay=historicalMucusDelay(starts);
  const currentElastic=lastElasticBetween(latest,null);
  if (mucusDelay && currentElastic && Number(cfg.mucusInfluence)>0) {
    candidates.push({offset:diffDays(latest,currentElastic)+mucusDelay,weight:Number(cfg.mucusInfluence)/100});
    basisParts.push('Zervixschleim');
  }

  const weightSum=candidates.reduce((s,c)=>s+c.weight,0) || 1;
  centerLength=candidates.reduce((s,c)=>s+c.offset*c.weight,0)/weightSum;
  const calculatedLikely=addDays(latest,Math.round(centerLength));
  const today=localDateKey(new Date());
  const likely=calculatedLikely<today ? today : calculatedLikely;
  const totalWindow=Number(cfg.windowDays)||5;
  const half=Math.floor(totalWindow/2);
  return {
    latestStart:latest,
    likely,
    start:addDays(likely,-half),
    end:addDays(likely,totalWindow-half-1),
    centerLength,
    basis:`Basis: ${[...new Set(basisParts)].join(' · ')}`,
  };
}

function renderCalendar() {
  const month=state.calendarMonth;
  el('calendarMonthLabel').textContent=formatMonth(month);
  const grid=el('calendarGrid'); grid.innerHTML='';
  const first=new Date(month.getFullYear(),month.getMonth(),1);
  const days=new Date(month.getFullYear(),month.getMonth()+1,0).getDate();
  const mondayOffset=(first.getDay()+6)%7;
  const today=localDateKey(new Date());
  const pred=prediction();
  for (let i=0;i<mondayOffset;i++) { const filler=document.createElement('div'); filler.className='calendar-day empty'; grid.appendChild(filler); }

  for (let day=1;day<=days;day++) {
    const date=localDateKey(new Date(month.getFullYear(),month.getMonth(),day));
    const button=document.createElement('button'); button.type='button'; button.className='calendar-day';
    if (date===today) button.classList.add('today');
    if (date>today) button.classList.add('future');
    const bleeding=state.dayData[date]?.bleeding;
    if (bleeding) button.classList.add(`bleeding-${bleeding}`);
    else if (pred && !pred.insufficient && date>=pred.start && date<=pred.end) button.classList.add(date===pred.likely?'predicted-likely':'predicted');
    const hasMeasurement=measurementsForDate(date).length>0;
    button.innerHTML=`<span class="day-number">${day}</span><span class="measurement-state ${hasMeasurement?'present':'missing'}"></span>`;
    button.addEventListener('click',()=>openDayDialog(date)); grid.appendChild(button);
  }

  const summary=el('predictionSummary');
  if (!pred) summary.textContent='Noch keine Periodenprognose: Lege zuerst einen Zyklusstart oder einen ersten Blutungstag fest.';
  else if (pred.insufficient) summary.textContent=`Prognose ausgeblendet: Für die gewählte Einstellung werden mindestens ${pred.needed} Zyklusstarts benötigt. Aktuell vorhanden: ${pred.have}.`;
  else summary.innerHTML=`<strong>Nächste Periode:</strong> ${formatShortDate(pred.start)}–${formatShortDate(pred.end)} · wahrscheinlichster Tag <strong>${formatShortDate(pred.likely)}</strong><br><span class="muted">${pred.basis}</span>`;
}

function renderHistory() {
  const list=el('measurementList'); list.innerHTML='';
  const sorted=state.measurements.slice().sort((a,b)=>measurementDate(b)-measurementDate(a));
  el('historyEmpty').classList.toggle('hidden', sorted.length>0);
  sorted.forEach(m => {
    const row=document.createElement('div'); row.className='measurement-row';
    const zt=cycleDayFor(m.date); const mucus=mucusForDate(m.date);
    const mucusPill=mucus?`<span class="mucus-pill ${mucus}">${mucusLabel(mucus)}</span>`:'';
    row.innerHTML=`<div class="measurement-main"><strong>${tempLabel(m.temperature)}</strong><small>${formatDate(m.date)} · ${m.time.slice(0,5)} Uhr${zt?` · ZT ${zt}`:''}${m.source==='OT30'?' · OT30':''}</small>${mucusPill}</div><div class="measurement-actions"><button data-edit="${m.id}" aria-label="Bearbeiten">✎</button><button data-delete="${m.id}" aria-label="Löschen">×</button></div>`;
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
    row.innerHTML=`<span>${formatDate(s)}</span><button data-cycle-delete="${s}" aria-label="Zyklusstart löschen">Löschen</button>`; list.appendChild(row);
  });
  list.querySelectorAll('[data-cycle-delete]').forEach(b=>b.addEventListener('click',()=>{
    state.cycleStarts=state.cycleStarts.filter(x=>x!==b.dataset.cycleDelete); persist(); renderAll();
  }));
}

function currentMonthMeasurements() {
  const now=new Date();
  return state.measurements.filter(m=>{ const d=measurementDate(m); return d.getFullYear()===now.getFullYear() && d.getMonth()===now.getMonth(); });
}

function renderStats() {
  const latest=state.measurements.slice().sort((a,b)=>measurementDate(b)-measurementDate(a))[0];
  el('statMonth').textContent=currentMonthMeasurements().length;
  el('statTotal').textContent=state.measurements.length;
  el('statCycle').textContent=cycleDayFor(localDateKey(new Date())) || (latest ? cycleDayFor(latest.date) || '–' : '–');
}

function themeValue(key) {
  if (state.settings.theme==='custom') {
    const root=getComputedStyle(document.documentElement);
    if (key==='dark') return root.getPropertyValue('--primary-dark').trim() || '#4f7550';
  }
  return (THEME_PRESETS[state.settings.theme] || THEME_PRESETS.sage)[key] || THEME_PRESETS.sage[key];
}

function hexToRgb(hex) {
  const clean=String(hex).replace('#','');
  if (!/^[0-9a-f]{6}$/i.test(clean)) return {r:168,g:195,b:160};
  return {r:parseInt(clean.slice(0,2),16),g:parseInt(clean.slice(2,4),16),b:parseInt(clean.slice(4,6),16)};
}
function rgbToHex({r,g,b}) { return '#'+[r,g,b].map(v=>clamp(Math.round(v),0,255).toString(16).padStart(2,'0')).join(''); }
function mixHex(a,b,t) {
  const A=hexToRgb(a),B=hexToRgb(b);
  return rgbToHex({r:A.r+(B.r-A.r)*t,g:A.g+(B.g-A.g)*t,b:A.b+(B.b-A.b)*t});
}

function applyTheme() {
  const root=document.documentElement;
  let theme=THEME_PRESETS[state.settings.theme] || THEME_PRESETS.sage;
  if (state.settings.theme==='custom' && state.settings.customAccent) {
    const primary=state.settings.customAccent;
    theme={...THEME_PRESETS.sage,primary,dark:mixHex(primary,'#1f2a22',0.45),soft:mixHex(primary,'#ffffff',0.72),bg:mixHex(primary,'#ffffff',0.90),line:mixHex(primary,'#ffffff',0.78)};
  }
  root.style.setProperty('--bg',theme.bg);
  root.style.setProperty('--surface-2',theme.soft);
  root.style.setProperty('--primary',theme.primary);
  root.style.setProperty('--primary-dark',theme.dark);
  root.style.setProperty('--primary-soft',theme.soft);
  root.style.setProperty('--text',theme.text);
  root.style.setProperty('--muted',theme.muted);
  root.style.setProperty('--line',theme.line);
  root.style.setProperty('--point-border',state.settings.colors.pointBorder);
  root.style.setProperty('--point-neutral',state.settings.colors.pointNeutral);
  root.style.setProperty('--creamy',state.settings.colors.creamy);
  root.style.setProperty('--elastic',state.settings.colors.elastic);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content',theme.primary);
}

function applyPreset(key) {
  const p=THEME_PRESETS[key]; if (!p) return;
  state.settings.theme=key;
  state.settings.paletteAdjusted=false;
  state.settings.colors={pointBorder:p.pointBorder,pointNeutral:p.pointNeutral,creamy:p.creamy,elastic:p.elastic};
  persist(); applyTheme(); renderAll(); toast(`${p.name} aktiviert.`);
}

function renderThemePresets() {
  const box=el('themePresets'); box.innerHTML='';
  Object.entries(THEME_PRESETS).forEach(([key,p])=>{
    const b=document.createElement('button'); b.type='button'; b.className=`theme-preset ${state.settings.theme===key?'active':''}`;
    b.innerHTML=`<i class="theme-swatch" style="--swatch-main:${p.primary};--swatch-dark:${p.dark}"></i><span>${p.name}</span>`;
    b.addEventListener('click',()=>applyPreset(key)); box.appendChild(b);
  });
  const baseName=state.settings.theme==='custom'?'Eigene Farbe':(THEME_PRESETS[state.settings.theme]?.name||'Salbei');
  el('themeStatus').textContent=state.settings.paletteAdjusted && state.settings.theme!=='custom' ? `${baseName} · angepasst` : baseName;
}

function positionDefaultMarkers() {
  document.querySelectorAll('.range-with-default').forEach(wrap=>{
    const input=wrap.querySelector('input[type="range"]'); if (!input) return;
    const min=Number(input.min),max=Number(input.max),def=Number(input.dataset.default);
    const pct=((def-min)/(max-min))*100;
    wrap.style.setProperty('--default-left',`${pct}%`);
  });
}

function drawSettingsPreview() {
  const svg=el('settingsPreview'); if (!svg) return;
  svg.innerHTML='';
  const colors=chartColors();
  const W=320,H=92,L=8,R=8,T=8,B=12;
  const visible=Number(state.settings.visibleDays);
  const sample=[36.42,36.38,36.31,36.36,36.29,36.33,36.35,36.32,36.45,36.62,36.69,36.66,36.72,36.70,36.67,36.73,36.68,36.71,36.65,36.69,36.64,36.70,36.67,36.68,36.65,36.63,36.67,36.61,36.66,36.62,36.64,36.60,36.63,36.59,36.61,36.58,36.60,36.57,36.59,36.56];
  const shown=sample.slice(0,Math.min(sample.length,visible));
  const x=(i)=>L+i*((W-L-R)/Math.max(1,shown.length-1));
  const y=(v)=>T+(37.1-v)/(37.1-36.1)*(H-T-B);
  svg.appendChild(svgEl('rect',{x:0,y:0,width:Math.max(22,(W/visible)*3),height:H-B,fill:'#f8cbd5',opacity:'.65'}));
  for(let i=0;i<4;i++){ const yy=T+i*((H-T-B)/3); svg.appendChild(svgEl('line',{x1:L,y1:yy,x2:W-R,y2:yy,stroke:'#dfe5df','stroke-width':'1'})); }
  const path=svgEl('path',{fill:'none',stroke:colors.curve,'stroke-width':'3','stroke-linecap':'round','stroke-linejoin':'round'});
  path.setAttribute('d',shown.map((v,i)=>`${i?'L':'M'} ${x(i)} ${y(v)}`).join(' ')); svg.appendChild(path);
  shown.forEach((v,i)=>{
    const type=i===4?'creamy':i===9?'elastic':null;
    const fill=type==='creamy'?colors.creamy:type==='elastic'?colors.elastic:colors.neutral;
    svg.appendChild(svgEl('circle',{cx:x(i),cy:y(v),r:String(Math.max(2.5,Number(state.settings.pointSize)*0.58)),fill,stroke:colors.border,'stroke-width':'2.5'}));
  });
}

function renderForecastControls() {
  const f=state.settings.forecast;
  const map=[
    ['forecastRecentWeight','recentWeight',v=>`${v} %`],
    ['forecastHistoryDepth','historyDepth',v=>`${v} Zyklen`],
    ['forecastOutlierDamping','outlierDamping',v=>`${v} %`],
    ['forecastCurrentCycle','currentCycle',v=>`${v} %`],
    ['forecastTemperatureInfluence','temperatureInfluence',v=>`${v} %`],
    ['forecastTemperatureSensitivity','temperatureSensitivity',v=>`${v} %`],
    ['forecastMucusInfluence','mucusInfluence',v=>`${v} %`],
    ['forecastWindowDays','windowDays',v=>`${v} Tage`],
  ];
  map.forEach(([id,key,fmt])=>{
    el(id).value=f[key]; el(`${id}Value`).textContent=fmt(f[key]);
  });
  el('forecastRequireHistory').checked=Boolean(f.requireHistory);
}

function renderAppInfo() {
  const mucusDays=Object.values(state.dayData).filter(v=>v?.mucus).length;
  const bleedingDays=Object.values(state.dayData).filter(v=>v?.bleeding).length;
  el('infoMeasurements').textContent=state.measurements.length;
  el('infoMucusDays').textContent=mucusDays;
  el('infoBleedingDays').textContent=bleedingDays;
  el('infoCycles').textContent=effectiveCycleStarts().length;
  const bytes=new Blob([localStorage.getItem(STORAGE_KEY)||'']).size;
  el('infoStorage').textContent=bytes<1024?`${bytes} B`:`${(bytes/1024).toFixed(1).replace('.',',')} KB`;
  el('infoLastSync').textContent=state.lastSync?new Date(state.lastSync).toLocaleString('de-DE'):'–';
  el('infoLastBackup').textContent=state.settings.lastBackup?new Date(state.settings.lastBackup).toLocaleString('de-DE'):'–';
}

function renderSettings() {
  el('yMinInput').value=state.settings.yMin;
  el('yMaxInput').value=state.settings.yMax;
  el('visibleDays').value=state.settings.visibleDays;
  el('visibleDaysValue').textContent=`${state.settings.visibleDays} Tage`;
  el('pointSize').value=state.settings.pointSize;
  el('pointSizeValue').textContent=`${state.settings.pointSize} px`;
  el('pointBorderColor').value=state.settings.colors.pointBorder;
  el('pointNeutralColor').value=state.settings.colors.pointNeutral;
  el('pointCreamyColor').value=state.settings.colors.creamy;
  el('pointElasticColor').value=state.settings.colors.elastic;
  el('customAccent').value=state.settings.customAccent || (THEME_PRESETS[state.settings.theme]?.primary || '#a8c3a0');
  renderThemePresets(); renderForecastControls(); positionDefaultMarkers(); drawSettingsPreview(); renderAppInfo();
}

function renderAll() {
  applyTheme(); renderLatest(); renderContinuousChart(); renderCalendar(); renderHistory(); renderCycles(); renderStats(); renderSettings(); setSyncText();
}

function toast(message) {
  const t=el('toast'); t.textContent=message; t.classList.remove('hidden');
  clearTimeout(t._timer); t._timer=setTimeout(()=>t.classList.add('hidden'),2800);
}

function openMeasurementDialog(id=null, presetDate=null, returnToDay=false) {
  const dlg=el('measurementDialog');
  const m=id ? state.measurements.find(x=>x.id===id) : null;
  const date=m?.date||presetDate||localDateKey(new Date());
  state.returnToDayDate=returnToDay?date:null;
  el('measurementDialogTitle').textContent=m?'Messung bearbeiten':'Eintrag hinzufügen';
  el('measurementId').value=m?.id||'';
  const now=new Date();
  el('measurementDate').value=date;
  el('measurementTime').value=(m?.time||now.toTimeString().slice(0,8));
  el('measurementTemperature').value=m?.temperature??'';
  el('measurementMucus').value=mucusForDate(date)||'';
  dlg.showModal();
}

function openDayDialog(dateStr) {
  const dlg=el('dayDialog');
  el('dayDate').value=dateStr;
  el('dayDialogTitle').textContent=formatDate(dateStr,{weekday:'long',day:'2-digit',month:'2-digit',year:'numeric'});
  el('dayBleeding').value=state.dayData[dateStr]?.bleeding||'';
  el('dayMucus').value=state.dayData[dateStr]?.mucus||'';
  const items=measurementsForDate(dateStr); const container=el('dayMeasurements'); container.innerHTML='';
  el('dayNoMeasurement').classList.toggle('hidden',items.length>0);
  items.forEach(m=>{
    const row=document.createElement('div'); row.className='day-measurement-row';
    row.innerHTML=`<div><strong>${tempLabel(m.temperature)}</strong><small>${m.time.slice(0,5)} Uhr${m.source==='OT30'?' · OT30':''}</small></div><button type="button" data-day-edit="${m.id}" aria-label="Temperatur bearbeiten">✎</button>`;
    container.appendChild(row);
  });
  container.querySelectorAll('[data-day-edit]').forEach(b=>b.addEventListener('click',()=>{
    saveDayDialog({silent:true});
    dlg.close();
    openMeasurementDialog(b.dataset.dayEdit,dateStr,true);
  }));
  dlg.showModal();
}

function setDayData(date,{bleeding=null,mucus=null}) {
  const next={};
  if (['light','medium','heavy'].includes(bleeding)) next.bleeding=bleeding;
  if (['creamy','elastic'].includes(mucus)) next.mucus=mucus;
  if (Object.keys(next).length) state.dayData[date]=next; else delete state.dayData[date];
}

function saveDayDialog({silent=false}={}) {
  const date=el('dayDate').value;
  setDayData(date,{bleeding:el('dayBleeding').value||null,mucus:el('dayMucus').value||null});
  persist(); renderAll(); if (!silent) toast('Tag gespeichert.'); return true;
}

function closeMeasurementDialog() {
  const returnDate=state.returnToDayDate;
  state.returnToDayDate=null;
  el('measurementDialog').close();
  if (returnDate) setTimeout(()=>openDayDialog(returnDate),80);
}

function closeDayDialog() { el('dayDialog').close(); }

function deleteMeasurement(id) {
  const m=state.measurements.find(x=>x.id===id); if (!m) return;
  if (!confirm(`${tempLabel(m.temperature)} vom ${formatDate(m.date)} wirklich löschen?`)) return;
  state.measurements=state.measurements.filter(x=>x.id!==id); persist(); renderAll();
}

function saveManualMeasurement() {
  const id=el('measurementId').value;
  const date=el('measurementDate').value;
  const timeRaw=el('measurementTime').value;
  const tempRaw=String(el('measurementTemperature').value||'').trim();
  const mucus=el('measurementMucus').value||null;
  if (!isDateKey(date)) { toast('Bitte ein Datum wählen.'); return false; }
  if (!tempRaw && !mucus) { toast('Bitte Temperatur oder Zervixschleim eintragen.'); return false; }

  // Zervixschleim ist Tagesinformation und kann ohne Temperatur existieren.
  const existingDay=state.dayData[date]||{};
  setDayData(date,{bleeding:existingDay.bleeding||null,mucus});

  if (id && !tempRaw) {
    // Temperatur bewusst entfernt: Tagesinformation bleibt erhalten.
    state.measurements=state.measurements.filter(x=>x.id!==id);
  } else if (tempRaw) {
    const temp=Number(tempRaw.replace(',','.'));
    if (!Number.isFinite(temp)) { toast('Bitte eine gültige Temperatur eingeben.'); return false; }
    const time=(timeRaw||'00:00:00');
    const m=normalizeMeasurement({
      id:id||undefined,date,time,temperature:temp,
      source:id ? (state.measurements.find(x=>x.id===id)?.source||'manual') : 'manual'
    });
    if (id) {
      const idx=state.measurements.findIndex(x=>x.id===id); if (idx>=0) state.measurements[idx]=m;
    } else if (!upsertMeasurement(m)) { toast('Diese Messung ist bereits vorhanden.'); return false; }
  }

  state.measurements.sort((a,b)=>measurementDate(a)-measurementDate(b)); persist(); renderAll(); return true;
}

function addCycleStart(dateStr) {
  if (!dateStr) return;
  if (!state.cycleStarts.includes(dateStr)) state.cycleStarts.push(dateStr);
  state.cycleStarts.sort(); persist(); renderAll(); toast('Zyklusstart gespeichert.');
}

function download(filename, content, type) {
  const blob=new Blob([content],{type}); const url=URL.createObjectURL(blob); const a=document.createElement('a');
  a.href=url; a.download=filename; document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(url),1000);
}

function exportBackup() {
  state.settings.lastBackup=new Date().toISOString(); persist(); renderAppInfo();
  const payload={version:6,exportedAt:new Date().toISOString(),measurements:state.measurements,cycleStarts:state.cycleStarts,cycleStartAuthorityRanges:state.cycleStartAuthorityRanges,dayData:state.dayData,settings:state.settings,lastSync:state.lastSync};
  download(`ot30-backup-v6-${localDateKey(new Date())}.json`,JSON.stringify(payload,null,2),'application/json');
}

function csvCell(v) { return String(v??'').replaceAll(';',',').replaceAll('\n',' '); }

function exportCsv() {
  if (!flushSyncQueue()) return toast('Bitte zuerst die empfangenen Messwerte speichern.');
  const rows=['Datum;Uhrzeit;Temperatur_C;Zyklustag;Zervixschleim;Blutung;Zyklusstart;Quelle'];
  const dates=[...new Set([...state.measurements.map(m=>m.date),...Object.keys(state.dayData),...state.cycleStarts])].sort();
  for (const date of dates) {
    const measurements=measurementsForDate(date);
    const mucus=mucusLabel(mucusForDate(date));
    const bleeding=bleedingLabel(state.dayData[date]?.bleeding);
    const isManualStart=state.cycleStarts.includes(date)?'ja':'';
    if (measurements.length) {
      measurements.forEach(m=>rows.push([date,m.time,Number(m.temperature).toFixed(2).replace('.',','),cycleDayFor(date)||'',mucusForDate(date)?mucus:'',state.dayData[date]?.bleeding?bleeding:'',isManualStart,m.source||''].map(csvCell).join(';')));
    } else {
      rows.push([date,'','',cycleDayFor(date)||'',mucusForDate(date)?mucus:'',state.dayData[date]?.bleeding?bleeding:'',isManualStart,''].map(csvCell).join(';'));
    }
  }
  download(`ot30-daten-v6-${localDateKey(new Date())}.csv`,'\ufeff'+rows.join('\n'),'text/csv;charset=utf-8');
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
    for (const m of state.measurements) if (m.mucus && !state.dayData[m.date]?.mucus) state.dayData[m.date]={...(state.dayData[m.date]||{}),mucus:m.mucus};
    state.settings=mergeSettings(payload.settings||{}); state.lastSync=payload.lastSync||state.lastSync;
    persist(); renderAll(); toast('Backup importiert.'); return;
  }

  const lines=text.replace(/^\ufeff/,'').trim().split(/\r?\n/);
  if (lines.length<2) throw new Error('CSV enthält keine Daten');
  const sep=lines[0].includes(';')?';':',';
  const headers=lines[0].split(sep).map(h=>h.trim().toLowerCase());
  const col=name=>headers.indexOf(name);
  const dateIdx=col('datum')>=0?col('datum'):0, timeIdx=col('uhrzeit')>=0?col('uhrzeit'):1, tempIdx=col('temperatur_c')>=0?col('temperatur_c'):2;
  const mucusIdx=col('zervixschleim'), bleedingIdx=col('blutung'), cycleIdx=col('zyklusstart'), sourceIdx=col('quelle');
  let added=0;
  for (const line of lines.slice(1)) {
    if (!line.trim()) continue;
    const cols=line.split(sep); const date=(cols[dateIdx]||'').trim(); if (!isDateKey(date)) continue;
    const bleeding=bleedingIdx>=0?normalizeBleedingImport(cols[bleedingIdx]):null;
    const mucus=mucusIdx>=0?normalizeMucusImport(cols[mucusIdx]):null;
    if (bleeding || mucus) setDayData(date,{bleeding,mucus});
    if (cycleIdx>=0 && /^(ja|yes|1|true)$/i.test((cols[cycleIdx]||'').trim()) && !state.cycleStarts.includes(date)) state.cycleStarts.push(date);
    const tempRaw=tempIdx>=0?(cols[tempIdx]||'').trim():''; const temp=Number(String(tempRaw).replace(',','.'));
    if (tempRaw && Number.isFinite(temp)) {
      const time=(timeIdx>=0?(cols[timeIdx]||'00:00:00'):'00:00:00').trim()||'00:00:00';
      const source=sourceIdx>=0?(cols[sourceIdx]||'import').trim()||'import':'import';
      if (upsertMeasurement({date,time,temperature:temp,source})) added++;
    }
  }
  state.cycleStarts.sort(); persist(); renderAll(); toast(`${added} Temperaturmessungen importiert.`);
}

function navTo(view) {
  document.querySelectorAll('.view').forEach(v=>v.classList.toggle('active',v.id===`view-${view}`));
  document.querySelectorAll('.nav-item').forEach(b=>b.classList.toggle('active',b.dataset.view===view));
  el('pageTitle').textContent=document.querySelector(`#view-${view}`).dataset.title;
  if (view==='calendar') { const now=new Date(); state.calendarMonth=new Date(now.getFullYear(),now.getMonth(),1); renderCalendar(); }
  if (view==='settings') renderSettings();
  window.scrollTo({top:0,behavior:'smooth'});
}

function jumpChartToMonth(value) {
  if (!value || !state.chartStartDate) return;
  const [y,m]=value.split('-').map(Number); const target=`${y}-${String(m).padStart(2,'0')}-01`;
  const offsetDays=Math.max(0,diffDays(state.chartStartDate,target));
  el('chartScroll').scrollTo({left:Math.max(0,offsetDays*state.chartDaySpacing-24),behavior:'smooth'});
}

function updateDisplaySetting(id,key,formatter) {
  const input=el(id); const value=Number(input.value); state.settings[key]=value;
  el(`${id}Value`).textContent=formatter(value); persist(); renderContinuousChart(); drawSettingsPreview();
}

function updateColorSetting(inputId,key) {
  state.settings.colors[key]=el(inputId).value;
  state.settings.paletteAdjusted=true;
  persist(); applyTheme(); renderContinuousChart(); drawSettingsPreview(); renderThemePresets();
}

function updateForecastSetting(id,key,formatter) {
  const value=Number(el(id).value); state.settings.forecast[key]=value; el(`${id}Value`).textContent=formatter(value);
  persist(); renderCalendar();
}

function resetForecastSettings() {
  state.settings.forecast=structuredCloneSafe(DEFAULT_SETTINGS.forecast); persist(); renderAll(); toast('Prognose-Einstellungen auf Standard zurückgesetzt.');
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

  // V3: Cancel/X sind echte Buttons und werden niemals durch Formularvalidierung blockiert.
  el('measurementClose').addEventListener('click',closeMeasurementDialog);
  el('measurementCancel').addEventListener('click',closeMeasurementDialog);
  el('dayClose').addEventListener('click',closeDayDialog);
  el('dayCancel').addEventListener('click',closeDayDialog);
  el('measurementDialog').addEventListener('cancel',e=>{ e.preventDefault(); closeMeasurementDialog(); });
  el('dayDialog').addEventListener('cancel',e=>{ e.preventDefault(); closeDayDialog(); });

  el('measurementForm').addEventListener('submit',e=>{
    e.preventDefault();
    if (saveManualMeasurement()) closeMeasurementDialog();
  });
  el('dayForm').addEventListener('submit',e=>{ e.preventDefault(); if (saveDayDialog()) closeDayDialog(); });
  el('addDayMeasurement').addEventListener('click',()=>{
    const date=el('dayDate').value;
    saveDayDialog({silent:true});
    el('dayDialog').close();
    openMeasurementDialog(null,date,true);
  });

  el('addCycleStart').addEventListener('click',()=>addCycleStart(el('cycleStartInput').value));
  el('saveRange').addEventListener('click',()=>{
    const min=Number(el('yMinInput').value),max=Number(el('yMaxInput').value);
    if (!Number.isFinite(min)||!Number.isFinite(max)||min>=max) return toast('Bitte einen gültigen Temperaturbereich eingeben.');
    state.settings.yMin=min; state.settings.yMax=max; persist(); renderAll(); toast('Diagrammbereich gespeichert.');
  });

  el('visibleDays').addEventListener('input',()=>updateDisplaySetting('visibleDays','visibleDays',v=>`${v} Tage`));
  el('pointSize').addEventListener('input',()=>updateDisplaySetting('pointSize','pointSize',v=>`${v} px`));
  el('pointBorderColor').addEventListener('input',()=>updateColorSetting('pointBorderColor','pointBorder'));
  el('pointNeutralColor').addEventListener('input',()=>updateColorSetting('pointNeutralColor','pointNeutral'));
  el('pointCreamyColor').addEventListener('input',()=>updateColorSetting('pointCreamyColor','creamy'));
  el('pointElasticColor').addEventListener('input',()=>updateColorSetting('pointElasticColor','elastic'));
  el('customAccent').addEventListener('input',()=>{
    state.settings.theme='custom'; state.settings.paletteAdjusted=false; state.settings.customAccent=el('customAccent').value; persist(); applyTheme(); renderAll();
  });

  [
    ['forecastRecentWeight','recentWeight',v=>`${v} %`],
    ['forecastHistoryDepth','historyDepth',v=>`${v} Zyklen`],
    ['forecastOutlierDamping','outlierDamping',v=>`${v} %`],
    ['forecastCurrentCycle','currentCycle',v=>`${v} %`],
    ['forecastTemperatureInfluence','temperatureInfluence',v=>`${v} %`],
    ['forecastTemperatureSensitivity','temperatureSensitivity',v=>`${v} %`],
    ['forecastMucusInfluence','mucusInfluence',v=>`${v} %`],
    ['forecastWindowDays','windowDays',v=>`${v} Tage`],
  ].forEach(([id,key,fmt])=>el(id).addEventListener('input',()=>updateForecastSetting(id,key,fmt)));
  el('forecastRequireHistory').addEventListener('change',()=>{ state.settings.forecast.requireHistory=el('forecastRequireHistory').checked; persist(); renderCalendar(); });
  el('resetForecast').addEventListener('click',resetForecastSettings);

  el('exportBackup').addEventListener('click',exportBackup);
  el('exportCsv').addEventListener('click',exportCsv);
  el('importFile').addEventListener('change',async e=>{ try { if (e.target.files[0]) await importFile(e.target.files[0]); } catch(err){ console.error(err); toast('Import fehlgeschlagen.'); } e.target.value=''; });
  el('forgetDevice').addEventListener('click',()=>{ state.device=null; if (state.reconnectTimer) clearTimeout(state.reconnectTimer); toast('Lokale Geräteauswahl gelöscht. Browser-Berechtigungen können weiterhin bestehen.'); });
  document.addEventListener('visibilitychange',()=>{ if (document.visibilityState==='visible' && state.device && !state.device.gatt.connected) attachDevice(state.device).catch(()=>{}); });
  window.addEventListener('resize',()=>{ clearTimeout(state._resizeTimer); state._resizeTimer=setTimeout(()=>{ renderContinuousChart(); drawSettingsPreview(); },120); });
}


/* --------------------------- V4-V6 additions --------------------------- */

const DISTURBANCE_LABELS = {
  alcohol: 'Alkohol',
  late: 'Später gemessen',
  poor_sleep: 'Schlechter / kurzer Schlaf',
  night_awake: 'Nachts wach gewesen',
  illness: 'Krankheit / Fieber',
  unusual: 'Ungewöhnliche Messbedingungen',
  other: 'Sonstiges',
};

function escapeHtml(value) {
  return String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
}

function mergeSettings(saved={}) {
  return {
    ...structuredCloneSafe(DEFAULT_SETTINGS),
    ...saved,
    colors: { ...DEFAULT_SETTINGS.colors, ...(saved.colors || {}) },
    forecast: { ...DEFAULT_SETTINGS.forecast, ...(saved.forecast || {}) },
    quality: { ...DEFAULT_SETTINGS.quality, ...(saved.quality || {}) },
  };
}

function normalizeMeasurement(m) {
  const timeRaw = m.time || '00:00:00';
  const time = timeRaw.length === 5 ? `${timeRaw}:00` : timeRaw;
  const mucus = ['creamy','elastic'].includes(m.mucus) ? m.mucus : null;
  const disturbances = Array.isArray(m.disturbances)
    ? [...new Set(m.disturbances.filter(x => DISTURBANCE_LABELS[x]))]
    : [];
  return {
    id: m.id || `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    date: m.date,
    time,
    temperature: Number(m.temperature),
    mucus,
    disturbances,
    disturbanceNote: String(m.disturbanceNote || '').slice(0,160),
    source: m.source || 'manual',
  };
}

function persist() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({
    version: 6,
    measurements: state.measurements,
    cycleStarts: state.cycleStarts,
    cycleStartAuthorityRanges: state.cycleStartAuthorityRanges,
    dayData: state.dayData,
    settings: state.settings,
    lastSync: state.lastSync,
  }));
}

function measurementIsDisturbed(m) {
  return Boolean(m && Array.isArray(m.disturbances) && m.disturbances.length);
}

function disturbanceText(m) {
  if (!measurementIsDisturbed(m)) return '';
  const labels=m.disturbances.map(x=>DISTURBANCE_LABELS[x]).filter(Boolean);
  const note=String(m.disturbanceNote||'').trim();
  return `${labels.join(', ')}${note?` · ${note}`:''}`;
}

function cycleTemperatureSeries(start,end) {
  const byDate=new Map();
  state.measurements
    .filter(m=>m.date>=start && (!end || m.date<end))
    .filter(m=>!state.settings.quality.ignoreDisturbedTemps || !measurementIsDisturbed(m))
    .sort((a,b)=>measurementDate(a)-measurementDate(b))
    .forEach(m=>{ if (!byDate.has(m.date)) byDate.set(m.date,m.temperature); });
  return [...byDate.entries()].map(([date,temp])=>({date,temp})).sort((a,b)=>a.date.localeCompare(b.date));
}

function renderLatest() {
  const latest = state.measurements.slice().sort((a,b) => measurementDate(b) - measurementDate(a))[0];
  if (!latest) {
    el('latestTemperature').textContent = '–';
    el('latestMeta').textContent = 'Noch keine Messung gespeichert';
    el('cycleBadge').textContent = 'ZT –';
    if (el('latestTimeHint')) el('latestTimeHint').classList.add('hidden');
    return;
  }
  el('latestTemperature').textContent = tempLabel(latest.temperature);
  const mucus = mucusForDate(latest.date) ? ` · ${mucusLabel(mucusForDate(latest.date))}` : '';
  const disturbed=measurementIsDisturbed(latest)?' · ! Störfaktor':'';
  el('latestMeta').textContent = `${formatDate(latest.date)} · ${latest.time.slice(0,5)} Uhr${mucus}${disturbed}`;
  const zt = cycleDayFor(latest.date);
  el('cycleBadge').textContent = zt ? `ZT ${zt}` : 'ZT –';
  const hint=el('latestTimeHint');
  if (hint) {
    const info=measurementTimeDeviation(latest.id,latest.time);
    if (info?.isUnusual) {
      const mins=Math.abs(Math.round(info.delta)), hrs=Math.floor(mins/60),rest=mins%60;
      const duration=hrs?`${hrs} h${rest?` ${rest} min`:''}`:`${rest} min`;
      hint.textContent=`Messzeit-Hinweis: ${duration} ${info.delta>0?'später':'früher'} als üblich. Nicht automatisch als Störfaktor markiert.`;
      hint.classList.remove('hidden');
    } else { hint.classList.add('hidden'); hint.textContent=''; }
  }
}

function renderHistory() {
  const list=el('measurementList'); list.innerHTML='';
  const sorted=state.measurements.slice().sort((a,b)=>measurementDate(b)-measurementDate(a));
  el('historyEmpty').classList.toggle('hidden', sorted.length>0);
  sorted.forEach(m => {
    const row=document.createElement('div'); row.className='measurement-row';
    const zt=cycleDayFor(m.date); const mucus=mucusForDate(m.date);
    const mucusPill=mucus?`<span class="mucus-pill ${mucus}">${mucusLabel(mucus)}</span>`:'';
    const disturbance=measurementIsDisturbed(m)?`<span class="disturbance-badge" title="${disturbanceText(m).replaceAll('"','&quot;')}">! Störfaktor</span>`:'';
    row.innerHTML=`<div class="measurement-main"><strong>${tempLabel(m.temperature)}</strong><small>${formatDate(m.date)} · ${m.time.slice(0,5)} Uhr${zt?` · ZT ${zt}`:''}${m.source==='OT30'?' · OT30':''}</small>${mucusPill}${disturbance}</div><div class="measurement-actions"><button data-edit="${m.id}" aria-label="Bearbeiten">✎</button><button data-delete="${m.id}" aria-label="Löschen">×</button></div>`;
    list.appendChild(row);
  });
  list.querySelectorAll('[data-edit]').forEach(b=>b.addEventListener('click',()=>openMeasurementDialog(b.dataset.edit)));
  list.querySelectorAll('[data-delete]').forEach(b=>b.addEventListener('click',()=>deleteMeasurement(b.dataset.delete)));
}

function minutesFromTime(time) {
  const [h=0,m=0]=String(time||'').split(':').map(Number);
  if (!Number.isFinite(h)||!Number.isFinite(m)) return null;
  return h*60+m;
}

function formatMinutesAsTime(minutes) {
  minutes=((Math.round(minutes)%1440)+1440)%1440;
  return `${String(Math.floor(minutes/60)).padStart(2,'0')}:${String(minutes%60).padStart(2,'0')}`;
}

function typicalMeasurementMinutes(excludeId=null) {
  const values=state.measurements
    .filter(m=>m.id!==excludeId && !measurementIsDisturbed(m) && m.time && !m.time.startsWith('00:00'))
    .sort((a,b)=>measurementDate(b)-measurementDate(a))
    .slice(0,30)
    .map(m=>minutesFromTime(m.time))
    .filter(Number.isFinite);
  if (values.length<5) return null;
  return median(values);
}

function measurementTimeDeviation(excludeId=null,time=null) {
  const typical=typicalMeasurementMinutes(excludeId);
  const current=minutesFromTime(time);
  if (typical===null || current===null) return null;
  let delta=current-typical;
  if (delta>720) delta-=1440;
  if (delta<-720) delta+=1440;
  const threshold=Number(state.settings.quality.timeDeviationMinutes)||60;
  return {typical,current,delta,threshold,isUnusual:Math.abs(delta)>=threshold};
}

function updateMeasurementTimeHint() {
  const box=el('measurementTimeHint'); if (!box) return;
  const info=measurementTimeDeviation(el('measurementId').value||null,el('measurementTime').value);
  if (!info || !info.isUnusual) { box.classList.add('hidden'); box.textContent=''; return; }
  const mins=Math.abs(Math.round(info.delta));
  const hrs=Math.floor(mins/60), rest=mins%60;
  const duration=hrs?`${hrs} h${rest?` ${rest} min`:''}`:`${rest} min`;
  const direction=info.delta>0?'später':'früher';
  box.textContent=`Hinweis: Diese Messzeit liegt ${duration} ${direction} als für dich üblich (typisch etwa ${formatMinutesAsTime(info.typical)} Uhr). Die Messung wird dadurch nicht automatisch als Störfaktor markiert.`;
  box.classList.remove('hidden');
}

function openMeasurementDialog(id=null, presetDate=null, returnToDay=false) {
  const dlg=el('measurementDialog');
  const m=id ? state.measurements.find(x=>x.id===id) : null;
  const date=m?.date||presetDate||localDateKey(new Date());
  state.returnToDayDate=returnToDay?date:null;
  el('measurementDialogTitle').textContent=m?'Messung bearbeiten':'Eintrag hinzufügen';
  el('measurementId').value=m?.id||'';
  const now=new Date();
  el('measurementDate').value=date;
  el('measurementTime').value=(m?.time||now.toTimeString().slice(0,8));
  el('measurementTemperature').value=m?.temperature??'';
  el('measurementMucus').value=mucusForDate(date)||'';
  document.querySelectorAll('input[name="disturbance"]').forEach(cb=>{ cb.checked=Boolean(m?.disturbances?.includes(cb.value)); });
  el('measurementDisturbanceNote').value=m?.disturbanceNote||'';
  updateMeasurementTimeHint();
  dlg.showModal();
}

function openDayDialog(dateStr) {
  const dlg=el('dayDialog');
  el('dayDate').value=dateStr;
  el('dayDialogTitle').textContent=formatDate(dateStr,{weekday:'long',day:'2-digit',month:'2-digit',year:'numeric'});
  el('dayBleeding').value=state.dayData[dateStr]?.bleeding||'';
  el('dayMucus').value=state.dayData[dateStr]?.mucus||'';
  const items=measurementsForDate(dateStr); const container=el('dayMeasurements'); container.innerHTML='';
  el('dayNoMeasurement').classList.toggle('hidden',items.length>0);
  items.forEach(m=>{
    const row=document.createElement('div'); row.className='day-measurement-row';
    const flag=measurementIsDisturbed(m)?' · ! Störfaktor':'';
    row.innerHTML=`<div><strong>${tempLabel(m.temperature)}</strong><small>${m.time.slice(0,5)} Uhr${m.source==='OT30'?' · OT30':''}${flag}</small></div><button type="button" data-day-edit="${m.id}" aria-label="Temperatur bearbeiten">✎</button>`;
    container.appendChild(row);
  });
  container.querySelectorAll('[data-day-edit]').forEach(b=>b.addEventListener('click',()=>{
    saveDayDialog({silent:true});
    dlg.close();
    openMeasurementDialog(b.dataset.dayEdit,dateStr,true);
  }));
  dlg.showModal();
}

function saveManualMeasurement() {
  const id=el('measurementId').value;
  const date=el('measurementDate').value;
  const timeRaw=el('measurementTime').value;
  const tempRaw=String(el('measurementTemperature').value||'').trim();
  const mucus=el('measurementMucus').value||null;
  const disturbances=[...document.querySelectorAll('input[name="disturbance"]:checked')].map(x=>x.value);
  const disturbanceNote=el('measurementDisturbanceNote').value.trim();
  if (!isDateKey(date)) { toast('Bitte ein Datum wählen.'); return false; }
  if (!tempRaw && !mucus) { toast('Bitte Temperatur oder Zervixschleim eintragen.'); return false; }

  const existingDay=state.dayData[date]||{};
  setDayData(date,{bleeding:existingDay.bleeding||null,mucus});

  if (id && !tempRaw) {
    state.measurements=state.measurements.filter(x=>x.id!==id);
  } else if (tempRaw) {
    const temp=Number(tempRaw.replace(',','.'));
    if (!Number.isFinite(temp)) { toast('Bitte eine gültige Temperatur eingeben.'); return false; }
    const time=(timeRaw||'00:00:00');
    const m=normalizeMeasurement({
      id:id||undefined,date,time,temperature:temp,disturbances,disturbanceNote,
      source:id ? (state.measurements.find(x=>x.id===id)?.source||'manual') : 'manual'
    });
    if (id) {
      const idx=state.measurements.findIndex(x=>x.id===id); if (idx>=0) state.measurements[idx]=m;
    } else if (!upsertMeasurement(m)) { toast('Diese Messung ist bereits vorhanden.'); return false; }
  }

  state.measurements.sort((a,b)=>measurementDate(a)-measurementDate(b)); persist(); renderAll(); return true;
}

function completedCycles() {
  const starts=effectiveCycleStarts();
  const out=[];
  for (let i=0;i<starts.length-1;i++) {
    const length=diffDays(starts[i],starts[i+1]);
    if (length<=0 || length>120) continue;
    out.push({start:starts[i],end:starts[i+1],length,index:i+1});
  }
  return out;
}

function cycleStats(cycles) {
  const lengths=cycles.map(c=>c.length);
  if (!lengths.length) return null;
  const avg=lengths.reduce((a,b)=>a+b,0)/lengths.length;
  const med=median(lengths);
  const madMean=lengths.reduce((sum,v)=>sum+Math.abs(v-avg),0)/lengths.length;
  const variation=madMean<=1.5?'gering':madMean<=3?'mittel':'hoch';
  return {count:lengths.length,avg,median:med,min:Math.min(...lengths),max:Math.max(...lengths),deviation:madMean,variation};
}

function formatOneDecimal(v) { return Number(v).toFixed(1).replace('.',','); }

function renderCycleLengthCard() {
  const cycles=completedCycles();
  const scale=el('cycleLengthScale'), empty=el('cycleLengthEmpty');
  if (cycles.length<6) {
    scale.classList.add('hidden'); empty.classList.remove('hidden');
    empty.textContent=`Noch nicht genügend abgeschlossene Zyklen für den 6-Zyklen-Durchschnitt (${cycles.length}/6).`;
    return;
  }
  const recent=cycles.slice(-6);
  const avg=recent.reduce((s,c)=>s+c.length,0)/6;
  let minDay=Math.max(1,Math.floor(avg)-4), maxDay=minDay+8;
  if (avg>maxDay-.2) { maxDay=Math.ceil(avg)+4; minDay=maxDay-8; }
  const days=[]; for(let d=minDay;d<=maxDay;d++) days.push(d);
  const squares=el('cycleLengthSquares'),labels=el('cycleLengthLabels'); squares.innerHTML=''; labels.innerHTML='';
  days.forEach(d=>{ const sq=document.createElement('span'); sq.title=`${d} Tage`; squares.appendChild(sq); const lab=document.createElement('span'); lab.textContent=d; labels.appendChild(lab); });
  scale.style.setProperty('--square-count',String(days.length));
  const position=((avg-minDay+.5)/days.length)*100;
  scale.style.setProperty('--pointer-left',`${clamp(position,2,98)}%`);
  el('cycleLengthAverage').textContent=`${formatOneDecimal(avg)} Tage`;
  empty.classList.add('hidden'); scale.classList.remove('hidden');
}

function latestCompletedCycleSummary() {
  const cycles=completedCycles(); if (!cycles.length) return null;
  const c=cycles.at(-1);
  const temps=state.measurements.filter(m=>m.date>=c.start && m.date<c.end);
  const clean=temps.filter(m=>!measurementIsDisturbed(m));
  const mucusDays=Object.keys(state.dayData).filter(d=>d>=c.start && d<c.end && state.dayData[d]?.mucus).length;
  const rise=detectTemperatureRise(c.start,c.end);
  return {...c,tempCount:temps.length,cleanCount:clean.length,mucusDays,rise};
}

function renderCycleSummary() {
  const card=el('cycleSummaryCard'),box=el('cycleSummaryContent');
  const s=latestCompletedCycleSummary();
  if (!s) { card.classList.add('hidden'); box.innerHTML=''; return; }
  const riseText=s.rise?`Erkannt ab ZT ${diffDays(s.start,s.rise)+1}`:'Nicht sicher erkannt';
  box.innerHTML=`
    <div class="cycle-summary-item"><span>Zykluslänge</span><strong>${s.length} Tage</strong></div>
    <div class="cycle-summary-item"><span>Temperaturmessungen</span><strong>${s.tempCount}</strong></div>
    <div class="cycle-summary-item"><span>Störungsfreie Messungen</span><strong>${s.cleanCount}</strong></div>
    <div class="cycle-summary-item"><span>Tage mit Zervixschleim</span><strong>${s.mucusDays}</strong></div>
    <div class="cycle-summary-item wide"><span>Temperaturanstieg</span><strong>${riseText}</strong></div>`;
  card.classList.remove('hidden');
}

function statsHtml(stats) {
  if (!stats) return '<span>Keine Daten</span><strong>–</strong>';
  return `
    <span>Durchschnitt</span><strong>${formatOneDecimal(stats.avg)} Tage</strong>
    <span>Median</span><strong>${String(stats.median).replace('.',',')} Tage</strong>
    <span>Kürzester</span><strong>${stats.min} Tage</strong>
    <span>Längster</span><strong>${stats.max} Tage</strong>
    <span>Typische Abweichung</span><strong>±${formatOneDecimal(stats.deviation)} Tage</strong>
    <span>Schwankung</span><strong>${stats.variation}</strong>`;
}

function monthsBetweenDates(a,b) {
  const da=parseLocalDate(a), db=parseLocalDate(b);
  return (db.getFullYear()-da.getFullYear())*12 + db.getMonth()-da.getMonth() + (db.getDate()-da.getDate())/30.44;
}

function renderCycleTrendChart() {
  const cycles=completedCycles(); const svg=el('cycleTrendChart'); const scroller=el('cycleTrendScroll');
  svg.innerHTML='';
  const viewport=Math.max(300,scroller.clientWidth||320),H=250,L=42,R=18,T=18,B=42;
  if (!cycles.length) {
    svg.setAttribute('width',viewport); svg.setAttribute('height',H);
    const txt=svgEl('text',{x:viewport/2,y:H/2,'text-anchor':'middle',fill:themeValue('muted')||'#777','font-size':'13'}); txt.textContent='Noch keine abgeschlossenen Zyklen.'; svg.appendChild(txt); return;
  }
  const latestEnd=cycles.at(-1).end;
  const firstEnd=cycles[0].end;
  const earliestWindow=addDays(latestEnd,-Math.round(18*30.44));
  const chartStart=firstEnd<earliestWindow?firstEnd:earliestWindow;
  const totalMonths=Math.max(18,monthsBetweenDates(chartStart,latestEnd)+1);
  const pxPerMonth=(viewport-L-R)/18;
  const W=Math.max(viewport,L+R+totalMonths*pxPerMonth);
  const x=date=>L+monthsBetweenDates(chartStart,date)*pxPerMonth;
  const lengths=cycles.map(c=>c.length), rawMin=Math.min(...lengths),rawMax=Math.max(...lengths);
  const yMin=Math.max(1,Math.floor(rawMin-2)),yMax=Math.ceil(rawMax+2);
  const y=v=>T+(yMax-v)/(Math.max(1,yMax-yMin))*(H-T-B);
  svg.setAttribute('width',W); svg.setAttribute('height',H); svg.setAttribute('viewBox',`0 0 ${W} ${H}`);
  for(let i=0;i<=4;i++){
    const val=yMin+(yMax-yMin)*i/4,yy=y(val);
    svg.appendChild(svgEl('line',{x1:L,y1:yy,x2:W-R,y2:yy,stroke:'#dfe5df','stroke-width':'1'}));
    const t=svgEl('text',{x:L-7,y:yy+4,'text-anchor':'end',fill:'#788078','font-size':'10'}); t.textContent=String(Math.round(val)); svg.appendChild(t);
  }
  let cursor=new Date(parseLocalDate(chartStart).getFullYear(),parseLocalDate(chartStart).getMonth(),1);
  const endDate=parseLocalDate(latestEnd);
  while(cursor<=endDate){
    const key=localDateKey(cursor),xx=x(key);
    const t=svgEl('text',{x:xx,y:H-13,'text-anchor':'middle',fill:'#7a817b','font-size':'10'});
    t.textContent=cursor.toLocaleDateString('de-DE',{month:'short',year:cursor.getMonth()===0?'2-digit':undefined}); svg.appendChild(t);
    cursor=new Date(cursor.getFullYear(),cursor.getMonth()+3,1);
  }
  const pts=cycles.map(c=>({c,x:x(c.end),y:y(c.length)}));
  const path=svgEl('path',{fill:'none',stroke:themeValue('dark'),'stroke-width':'3','stroke-linecap':'round','stroke-linejoin':'round'});
  path.setAttribute('d',pts.map((p,i)=>`${i?'L':'M'} ${p.x} ${p.y}`).join(' ')); svg.appendChild(path);
  pts.forEach(p=>{
    const dot=svgEl('circle',{cx:p.x,cy:p.y,r:'5',fill:'white',stroke:themeValue('dark'),'stroke-width':'3'}); svg.appendChild(dot);
    const title=svgEl('title'); title.textContent=`${p.c.length} Tage · abgeschlossen ${formatDate(p.c.end)}`; dot.appendChild(title);
  });
  requestAnimationFrame(()=>{ scroller.scrollLeft=Math.max(0,scroller.scrollWidth-scroller.clientWidth); });
}

function openCycleLengthDialog() {
  const cycles=completedCycles(); const recent=cycles.slice(-6);
  const allStats=cycleStats(cycles), recentStats=cycles.length>=6?cycleStats(recent):null;
  el('cycleDetailRecentAverage').textContent=recentStats?`${formatOneDecimal(recentStats.avg)} Tage`:'Noch keine 6 Zyklen';
  el('cycleDetailAllAverage').textContent=allStats?`${formatOneDecimal(allStats.avg)} Tage`:'–';
  el('cycleRecentStats').innerHTML=statsHtml(recentStats);
  el('cycleAllStats').innerHTML=statsHtml(allStats);
  el('cycleLengthDialog').showModal();
  requestAnimationFrame(renderCycleTrendChart);
}

function backupAgeDays() {
  if (!state.settings.lastBackup) return null;
  const t=new Date(state.settings.lastBackup); if (Number.isNaN(t.getTime())) return null;
  return Math.max(0,Math.floor((Date.now()-t.getTime())/DAY_MS));
}

function renderBackupStatus() {
  const card=el('backupStatusCard'),text=el('backupStatusText'),detail=el('backupStatusDetail'),icon=el('backupStatusIcon'),button=el('backupNowHome');
  const age=backupAgeDays();
  card.classList.remove('backup-fresh','backup-warning','backup-due');
  if (age===null) {
    card.classList.add('backup-due'); text.textContent='Noch kein Backup'; detail.textContent='Erstelle ein vollständiges Backup und sichere es in iCloud Drive.'; icon.textContent='!'; button.classList.remove('hidden'); return;
  }
  text.textContent=age===0?'Backup heute ✓':`Backup vor ${age} ${age===1?'Tag':'Tagen'} ${age<21?'✓':''}`;
  if (age>=30) {
    card.classList.add('backup-due'); detail.textContent='Dein Monatsbackup ist fällig. Sichere jetzt eine neue Datei in iCloud Drive.'; icon.textContent='!'; button.classList.remove('hidden');
  } else if (age>=21) {
    card.classList.add('backup-warning'); detail.textContent='Das nächste Monatsbackup wird bald fällig.'; icon.textContent='•'; button.classList.remove('hidden');
  } else {
    card.classList.add('backup-fresh'); detail.textContent='Dein vollständiges App-Backup ist aktuell.'; icon.textContent='✓'; button.classList.add('hidden');
  }
}

function fullStatePayload(exportedAt=new Date().toISOString()) {
  return {backupVersion:1,version:6,appVersion:'6.4',exportedAt,measurements:state.measurements,cycleStarts:state.cycleStarts,cycleStartAuthorityRanges:state.cycleStartAuthorityRanges,dayData:state.dayData,settings:state.settings,lastSync:state.lastSync};
}

async function exportBackup() {
  if (!flushSyncQueue()) return toast('Bitte zuerst die empfangenen Messwerte speichern.');
  const exportedAt=new Date().toISOString();
  const payload=fullStatePayload(exportedAt);
  payload.settings={...structuredCloneSafe(state.settings),lastBackup:exportedAt};
  const content=JSON.stringify(payload,null,2);
  const filename=`ot30-backup-v6-${localDateKey(new Date())}.json`;
  const blob=new Blob([content],{type:'application/json'});
  let completed=false;
  try {
    const file=new File([blob],filename,{type:'application/json'});
    if (navigator.share && (!navigator.canShare || navigator.canShare({files:[file]}))) {
      await navigator.share({files:[file],title:'OT30 Vollbackup',text:'In „Dateien“ sichern und iCloud Drive auswählen.'});
      completed=true;
    } else {
      download(filename,content,'application/json'); completed=true;
      toast('Backup erstellt. Bitte die Datei in iCloud Drive sichern.');
    }
  } catch (e) {
    if (e?.name==='AbortError') return;
    download(filename,content,'application/json'); completed=true;
    toast('Backup erstellt. Bitte die Datei in iCloud Drive sichern.');
  }
  if (completed) {
    state.settings.lastBackup=exportedAt; persist(); renderBackupStatus(); renderAppInfo();
  }
}

function renderAppInfo() {
  const mucusDays=Object.values(state.dayData).filter(v=>v?.mucus).length;
  const bleedingDays=Object.values(state.dayData).filter(v=>v?.bleeding).length;
  el('infoMeasurements').textContent=state.measurements.length;
  if (el('infoDisturbed')) el('infoDisturbed').textContent=state.measurements.filter(measurementIsDisturbed).length;
  el('infoMucusDays').textContent=mucusDays;
  el('infoBleedingDays').textContent=bleedingDays;
  el('infoCycles').textContent=effectiveCycleStarts().length;
  const bytes=new Blob([localStorage.getItem(STORAGE_KEY)||'']).size;
  el('infoStorage').textContent=bytes<1024?`${bytes} B`:`${(bytes/1024).toFixed(1).replace('.',',')} KB`;
  el('infoLastSync').textContent=state.lastSync?new Date(state.lastSync).toLocaleString('de-DE'):'–';
  el('infoLastBackup').textContent=state.settings.lastBackup?new Date(state.settings.lastBackup).toLocaleString('de-DE'):'–';
}

function renderSettings() {
  el('yMinInput').value=state.settings.yMin;
  el('yMaxInput').value=state.settings.yMax;
  el('visibleDays').value=state.settings.visibleDays;
  el('visibleDaysValue').textContent=`${state.settings.visibleDays} Tage`;
  el('pointSize').value=state.settings.pointSize;
  el('pointSizeValue').textContent=`${state.settings.pointSize} px`;
  el('pointBorderColor').value=state.settings.colors.pointBorder;
  el('pointNeutralColor').value=state.settings.colors.pointNeutral;
  el('pointCreamyColor').value=state.settings.colors.creamy;
  el('pointElasticColor').value=state.settings.colors.elastic;
  el('customAccent').value=state.settings.customAccent || (THEME_PRESETS[state.settings.theme]?.primary || '#a8c3a0');
  el('timeDeviationMinutes').value=state.settings.quality.timeDeviationMinutes;
  el('timeDeviationMinutesValue').textContent=`${state.settings.quality.timeDeviationMinutes} min`;
  el('ignoreDisturbedTemps').checked=Boolean(state.settings.quality.ignoreDisturbedTemps);
  renderThemePresets(); renderForecastControls(); positionDefaultMarkers(); drawSettingsPreview(); renderAppInfo();
}

function renderSafetyCopyButton() {
  const b=el('restoreSafetyCopy'); if(!b) return;
  b.classList.toggle('hidden',!localStorage.getItem('ot30-basal-v6-pre-restore'));
}

function renderAll() {
  applyTheme(); renderLatest(); renderContinuousChart(); renderCalendar(); renderHistory(); renderCycles(); renderStats(); renderSettings(); renderBackupStatus(); renderCycleLengthCard(); renderCycleSummary(); renderSafetyCopyButton(); setSyncText();
}

function exportCsv() {
  if (!flushSyncQueue()) return toast('Bitte zuerst die empfangenen Messwerte speichern.');
  const rows=['Datum;Uhrzeit;Temperatur_C;Zyklustag;Zervixschleim;Blutung;Zyklusstart;Stoerfaktoren;Stoerfaktor_Notiz;Quelle'];
  const dates=[...new Set([...state.measurements.map(m=>m.date),...Object.keys(state.dayData),...state.cycleStarts])].sort();
  for (const date of dates) {
    const measurements=measurementsForDate(date);
    const mucus=mucusLabel(mucusForDate(date));
    const bleeding=bleedingLabel(state.dayData[date]?.bleeding);
    const isManualStart=state.cycleStarts.includes(date)?'ja':'';
    if (measurements.length) {
      measurements.forEach(m=>rows.push([date,m.time,Number(m.temperature).toFixed(2).replace('.',','),cycleDayFor(date)||'',mucusForDate(date)?mucus:'',state.dayData[date]?.bleeding?bleeding:'',isManualStart,(m.disturbances||[]).map(x=>DISTURBANCE_LABELS[x]||x).join('|'),m.disturbanceNote||'',m.source||''].map(csvCell).join(';')));
    } else {
      rows.push([date,'','',cycleDayFor(date)||'',mucusForDate(date)?mucus:'',state.dayData[date]?.bleeding?bleeding:'',isManualStart,'','',''].map(csvCell).join(';'));
    }
  }
  download(`ot30-daten-v6-${localDateKey(new Date())}.csv`,'\ufeff'+rows.join('\n'),'text/csv;charset=utf-8');
}

function normalizeHeader(v) {
  return String(v||'').trim().toLowerCase().replaceAll('ä','ae').replaceAll('ö','oe').replaceAll('ü','ue').replaceAll('ß','ss').replace(/[^a-z0-9]+/g,'_').replace(/^_|_$/g,'');
}

function parseDelimited(text,sep) {
  const rows=[]; let row=[],cell='',quoted=false;
  for(let i=0;i<text.length;i++){
    const ch=text[i];
    if(ch==='"') { if(quoted && text[i+1]==='"'){ cell+='"'; i++; } else quoted=!quoted; }
    else if(ch===sep && !quoted){ row.push(cell); cell=''; }
    else if((ch==='\n' || ch==='\r') && !quoted){ if(ch==='\r' && text[i+1]==='\n') i++; row.push(cell); if(row.some(x=>x!=='')) rows.push(row); row=[]; cell=''; }
    else cell+=ch;
  }
  row.push(cell); if(row.some(x=>x!=='')) rows.push(row); return rows;
}

function normalizeImportedDate(value) {
  const v=String(value||'').trim();
  if (isDateKey(v)) return v;
  let m=v.match(/^(\d{1,2})[.\/-](\d{1,2})[.\/-](\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2,'0')}-${m[1].padStart(2,'0')}`;
  const d=new Date(v); return Number.isNaN(d.getTime())?null:localDateKey(d);
}

function normalizeImportedTime(value) {
  const v=String(value||'').trim(); if(!v) return '00:00:00';
  const m=v.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?/); if(!m) return '00:00:00';
  return `${m[1].padStart(2,'0')}:${m[2]}:${(m[3]||'00').padStart(2,'0')}`;
}

function parseDisturbancesImport(value) {
  const v=String(value||'').toLowerCase(); const out=[];
  for(const [key,label] of Object.entries(DISTURBANCE_LABELS)){
    if(v.includes(label.toLowerCase()) || v.split(/[|,]/).map(x=>x.trim()).includes(key)) out.push(key);
  }
  return [...new Set(out)];
}

function pickColumn(headers,aliases) {
  const normalized=headers.map(normalizeHeader);
  for(const a of aliases){ const idx=normalized.indexOf(normalizeHeader(a)); if(idx>=0) return idx; }
  return -1;
}

function parseCsvImport(text,fileName='') {
  const clean=text.replace(/^\ufeff/,'');
  const firstLine=clean.split(/\r?\n/,1)[0]||'';
  const sep=(firstLine.match(/;/g)||[]).length >= (firstLine.match(/,/g)||[]).length ? ';' : ',';
  const rows=parseDelimited(clean,sep); if(rows.length<2) throw new Error('CSV enthält keine Daten');
  const headers=rows[0];
  const dateIdx=pickColumn(headers,['Datum','Date','Messdatum','Start Date','startDate']);
  const timeIdx=pickColumn(headers,['Uhrzeit','Time','Zeit','Start Time']);
  const tempIdx=pickColumn(headers,['Temperatur_C','Temperatur','Temperature','Temperature_C','Basaltemperatur','Basal Temperature']);
  const mucusIdx=pickColumn(headers,['Zervixschleim','Mucus','Cervical Mucus']);
  const bleedingIdx=pickColumn(headers,['Blutung','Bleeding','Menstrual Flow','Periode']);
  const cycleIdx=pickColumn(headers,['Zyklusstart','Cycle Start']);
  const sourceIdx=pickColumn(headers,['Quelle','Source']);
  const disturbanceIdx=pickColumn(headers,['Stoerfaktoren','Störfaktoren','Disturbances']);
  const noteIdx=pickColumn(headers,['Stoerfaktor_Notiz','Störfaktor Notiz','Disturbance Note']);
  if(dateIdx<0) throw new Error('CSV: Datumsspalte nicht erkannt');
  const sourceDefault=/trackle/i.test(fileName)?'Trackle':'Import';
  const items=[]; const rowDates=[];
  for(const cols of rows.slice(1)){
    const date=normalizeImportedDate(cols[dateIdx]); if(!date) continue;
    rowDates.push(date);
    const mucus=mucusIdx>=0?normalizeMucusImport(cols[mucusIdx]):null;
    const bleeding=bleedingIdx>=0?normalizeBleedingImport(cols[bleedingIdx]):null;
    if(mucus) items.push({kind:'mucus',date,value:mucus});
    if(bleeding) items.push({kind:'bleeding',date,value:bleeding});
    if(cycleIdx>=0 && /^(ja|yes|1|true|x)$/i.test(String(cols[cycleIdx]||'').trim())) items.push({kind:'cycleStart',date});
    if(tempIdx>=0){
      const raw=String(cols[tempIdx]||'').trim(); const temp=Number(raw.replace(',','.'));
      if(raw && Number.isFinite(temp)) items.push({kind:'temperature',date,time:normalizeImportedTime(timeIdx>=0?cols[timeIdx]:''),temperature:temp,source:(sourceIdx>=0?String(cols[sourceIdx]||'').trim():'')||sourceDefault,disturbances:disturbanceIdx>=0?parseDisturbancesImport(cols[disturbanceIdx]):[],disturbanceNote:noteIdx>=0?String(cols[noteIdx]||'').trim():''});
    }
  }
  const deduped=dedupeImportItems(items);
  if(rowDates.length){ rowDates.sort(); deduped.importRange={start:rowDates[0],end:rowDates.at(-1)}; }
  return deduped;
}

function parseAppleHealthDate(value) {
  let v=String(value||'').trim();
  v=v.replace(' ','T').replace(/ ([+-]\d{2})(\d{2})$/,'$1:$2');
  const d=new Date(v); return Number.isNaN(d.getTime())?null:d;
}

function parseAppleHealthImport(text) {
  const doc=new DOMParser().parseFromString(text,'application/xml');
  if(doc.querySelector('parsererror')) throw new Error('Apple-Health-XML konnte nicht gelesen werden');
  const items=[];
  doc.querySelectorAll('Record').forEach(r=>{
    const type=r.getAttribute('type')||'', value=r.getAttribute('value')||'';
    const d=parseAppleHealthDate(r.getAttribute('startDate')||r.getAttribute('creationDate')); if(!d) return;
    const date=localDateKey(d),time=`${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}:${String(d.getSeconds()).padStart(2,'0')}`;
    if(/BodyTemperature/i.test(type)){
      let temp=Number(String(value).replace(',','.')); const unit=(r.getAttribute('unit')||'').toLowerCase();
      if(/degf|°f|fahrenheit/.test(unit)) temp=(temp-32)*5/9;
      if(Number.isFinite(temp)) items.push({kind:'temperature',date,time,temperature:temp,source:'Apple Health',disturbances:[],disturbanceNote:''});
    } else if(/MenstrualFlow/i.test(type)){
      const lower=value.toLowerCase(); const b=lower.includes('heavy')?'heavy':lower.includes('medium')?'medium':lower.includes('light')?'light':null;
      if(b) items.push({kind:'bleeding',date,value:b});
    } else if(/CervicalMucusQuality/i.test(type)){
      const lower=value.toLowerCase(); const m=lower.includes('creamy')?'creamy':lower.includes('eggwhite')?'elastic':null;
      if(m) items.push({kind:'mucus',date,value:m});
    }
  });
  return dedupeImportItems(items);
}

function importItemSignature(item) {
  if(item.kind==='temperature') return `${item.kind}|${item.date}|${item.time}|${Number(item.temperature).toFixed(3)}`;
  return `${item.kind}|${item.date}|${item.value||''}`;
}

function dedupeImportItems(items) {
  const seen=new Set(); return items.filter(i=>{ const k=importItemSignature(i); if(seen.has(k)) return false; seen.add(k); return true; });
}

function describeImportValue(item) {
  if(item.kind==='temperature') return `${tempLabel(item.temperature)} · ${item.time.slice(0,5)} Uhr`;
  if(item.kind==='mucus') return mucusLabel(item.value);
  if(item.kind==='bleeding') return bleedingLabel(item.value);
  if(item.kind==='cycleStart') return 'Zyklusstart';
  return '';
}

function classifyImportItems(items) {
  const result={newItems:[],duplicates:[],conflicts:[]};
  items.forEach(item=>{
    if(item.kind==='temperature'){
      const sameTime=state.measurements.filter(m=>m.date===item.date && m.time===item.time);
      if(sameTime.some(m=>Math.abs(Number(m.temperature)-Number(item.temperature))<0.005)) result.duplicates.push(item);
      else if(sameTime.length) result.conflicts.push({item,existing:describeImportValue(sameTime[0]),imported:describeImportValue(item)});
      else result.newItems.push(item);
    } else if(item.kind==='mucus' || item.kind==='bleeding'){
      const existing=state.dayData[item.date]?.[item.kind];
      if(existing===item.value) result.duplicates.push(item);
      else if(existing) result.conflicts.push({item,existing:item.kind==='mucus'?mucusLabel(existing):bleedingLabel(existing),imported:describeImportValue(item)});
      else result.newItems.push(item);
    } else if(item.kind==='cycleStart'){
      if(state.cycleStarts.includes(item.date)) result.duplicates.push(item); else result.newItems.push(item);
    }
  });
  return result;
}

function importDateRange(items) {
  if(items?.importRange?.start && items?.importRange?.end) return items.importRange;
  const dates=items.map(i=>i.date).filter(isDateKey).sort();
  return dates.length?{start:dates[0],end:dates.at(-1)}:null;
}

function analyzeImportCycles(items) {
  const explicit=[...new Set(items.filter(i=>i.kind==='cycleStart').map(i=>i.date).filter(isDateKey))].sort();
  let starts=explicit;
  if(!starts.length){
    const bleeding=new Set(items.filter(i=>i.kind==='bleeding').map(i=>i.date).filter(isDateKey));
    starts=[...bleeding].filter(d=>!bleeding.has(addDays(d,-1))).sort();
  }
  const lengths=[];
  for(let i=0;i<starts.length-1;i++){
    const length=diffDays(starts[i],starts[i+1]);
    if(length>0) lengths.push({start:starts[i],next:starts[i+1],length});
  }
  return {starts,explicitCount:explicit.length,short:lengths.filter(x=>x.length<10)};
}

function showImportPreview(items,sourceName) {
  const classified=classifyImportItems(items);
  const cycleInfo=analyzeImportCycles(items);
  const range=importDateRange(items);
  state.pendingImport={...classified,sourceName,allItems:items,cycleInfo,importRange:range};
  el('importPreviewSummary').innerHTML=`
    <div><strong>${classified.newItems.length}</strong><span>neue Daten</span></div>
    <div><strong>${classified.duplicates.length}</strong><span>bereits vorhanden</span></div>
    <div><strong>${classified.conflicts.length}</strong><span>Konflikte</span></div>
    <div><strong>${cycleInfo.starts.length}</strong><span>Zyklusstarts</span></div>`;
  const warning=el('importCycleWarnings');
  if(cycleInfo.short.length){
    const examples=cycleInfo.short.slice(0,4).map(x=>`${formatDate(x.start)} → ${x.length} Tage`).join('<br>');
    warning.innerHTML=`<strong>Struktur prüfen:</strong> ${cycleInfo.short.length} Zyklusabstand${cycleInfo.short.length===1?'':'e'} unter 10 Tagen erkannt.${examples?`<br><small>${examples}${cycleInfo.short.length>4?'<br>…':''}</small>`:''}`;
    warning.classList.remove('hidden');
  } else {
    warning.classList.add('hidden'); warning.innerHTML='';
  }
  const section=el('importConflictSection'),list=el('importConflictList'); list.innerHTML='';
  section.classList.toggle('hidden',classified.conflicts.length===0);
  classified.conflicts.forEach((c,i)=>{
    const row=document.createElement('div'); row.className='import-conflict';
    row.innerHTML=`<strong>${formatDate(c.item.date)} · ${c.item.kind==='temperature'?'Temperatur':c.item.kind==='mucus'?'Zervixschleim':c.item.kind==='bleeding'?'Blutung':'Zyklusstart'}</strong><small>Vorhanden: ${c.existing}<br>Import: ${c.imported}</small><select data-conflict-choice="${i}"><option value="existing">Vorhandene Version behalten</option><option value="import">Import-Version verwenden</option></select>`;
    list.appendChild(row);
  });
  el('importPreviewDialog').showModal();
}

function applyImportItem(item,replaceConflict=false) {
  if(item.kind==='temperature'){
    if(replaceConflict) state.measurements=state.measurements.filter(m=>!(m.date===item.date && m.time===item.time));
    state.measurements.push(normalizeMeasurement(item));
  } else if(item.kind==='mucus' || item.kind==='bleeding') {
    const current=state.dayData[item.date]||{};
    const next={...current,[item.kind]:item.value};
    setDayData(item.date,{bleeding:next.bleeding||null,mucus:next.mucus||null});
  } else if(item.kind==='cycleStart' && !state.cycleStarts.includes(item.date)) state.cycleStarts.push(item.date);
}

function applyPendingImport() {
  if (!flushSyncQueue()) return toast('Bitte zuerst die empfangenen Messwerte speichern.');
  const p=state.pendingImport; if(!p) return;
  p.newItems.forEach(i=>applyImportItem(i,false));
  el('importConflictList').querySelectorAll('[data-conflict-choice]').forEach(sel=>{
    if(sel.value==='import') applyImportItem(p.conflicts[Number(sel.dataset.conflictChoice)].item,true);
  });
  if(p.cycleInfo?.explicitCount>0 && p.importRange) addCycleStartAuthorityRange(p.importRange.start,p.importRange.end,p.sourceName||'Import');
  state.measurements.sort((a,b)=>measurementDate(a)-measurementDate(b)); state.cycleStarts.sort(); persist(); renderAll();
  const importedCount=p.newItems.length+[...el('importConflictList').querySelectorAll('[data-conflict-choice]')].filter(x=>x.value==='import').length;
  state.pendingImport=null; el('importPreviewDialog').close(); toast(`${importedCount} Daten übernommen.`);
}

function showRestorePreview(payload) {
  if(!Array.isArray(payload.measurements)) throw new Error('Kein gültiges OT30-Backup');
  state.pendingRestore=payload;
  const settings=mergeSettings(payload.settings||{});
  const disturbed=payload.measurements.map(normalizeMeasurement).filter(measurementIsDisturbed).length;
  const mucus=Object.values(normalizeDayData(payload.dayData||{})).filter(v=>v.mucus).length;
  const bleeding=Object.values(normalizeDayData(payload.dayData||{})).filter(v=>v.bleeding).length;
  el('restorePreviewContent').innerHTML=`
    <div class="restore-preview-row"><span>Backup erstellt</span><strong>${payload.exportedAt?new Date(payload.exportedAt).toLocaleString('de-DE'):'unbekannt'}</strong></div>
    <div class="restore-preview-row"><span>Backup-/App-Version</span><strong>${payload.backupVersion||'älter'} / ${payload.appVersion||payload.version||'–'}</strong></div>
    <div class="restore-preview-row"><span>Temperaturmessungen</span><strong>${payload.measurements.length}</strong></div>
    <div class="restore-preview-row"><span>davon mit Störfaktor</span><strong>${disturbed}</strong></div>
    <div class="restore-preview-row"><span>Tage mit Zervixschleim</span><strong>${mucus}</strong></div>
    <div class="restore-preview-row"><span>Blutungstage</span><strong>${bleeding}</strong></div>
    <div class="restore-preview-row"><span>Anzeige & Prognose</span><strong>${payload.settings?'enthalten':'Standardwerte'}</strong></div>`;
  el('restorePreviewDialog').showModal();
}

function applyPendingRestore() {
  if (!flushSyncQueue()) return toast('Bitte zuerst die empfangenen Messwerte speichern.');
  const payload=state.pendingRestore; if(!payload) return;
  try { localStorage.setItem('ot30-basal-v6-pre-restore',JSON.stringify(fullStatePayload())); } catch(_) {}
  state.measurements=payload.measurements.map(normalizeMeasurement).filter(m=>isDateKey(m.date)&&Number.isFinite(m.temperature));
  state.cycleStarts=Array.isArray(payload.cycleStarts)?payload.cycleStarts.filter(isDateKey):[];
  state.cycleStartAuthorityRanges=normalizeCycleStartAuthorityRanges(payload.cycleStartAuthorityRanges||[]);
  state.dayData=normalizeDayData(payload.dayData||{});
  for(const m of state.measurements) if(m.mucus && !state.dayData[m.date]?.mucus) state.dayData[m.date]={...(state.dayData[m.date]||{}),mucus:m.mucus};
  state.settings=mergeSettings(payload.settings||{});
  if(!state.settings.lastBackup && payload.exportedAt) state.settings.lastBackup=payload.exportedAt;
  state.lastSync=payload.lastSync||null;
  if(!state.cycleStartAuthorityRanges.length) inferLegacyImportAuthority(payload);
  state.measurements.sort((a,b)=>measurementDate(a)-measurementDate(b)); state.cycleStarts.sort();
  persist(); state.pendingRestore=null; el('restorePreviewDialog').close(); renderAll(); toast('Backup vollständig wiederhergestellt.');
}

async function importFile(file) {
  const text=await file.text(); const lower=file.name.toLowerCase();
  if(lower.endsWith('.json')) { showRestorePreview(JSON.parse(text)); return; }
  const items=lower.endsWith('.xml') ? parseAppleHealthImport(text) : parseCsvImport(text,file.name);
  if(!items.length) throw new Error('Keine unterstützten Daten im Import gefunden');
  showImportPreview(items,lower.endsWith('.xml')?'Apple Health':(/trackle/i.test(file.name)?'Trackle':'CSV'));
}

function updateQualitySetting(id,key,formatter) {
  const value=Number(el(id).value); state.settings.quality[key]=value; el(`${id}Value`).textContent=formatter(value); persist(); updateMeasurementTimeHint();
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

  el('measurementClose').addEventListener('click',closeMeasurementDialog);
  el('measurementCancel').addEventListener('click',closeMeasurementDialog);
  el('dayClose').addEventListener('click',closeDayDialog);
  el('dayCancel').addEventListener('click',closeDayDialog);
  el('measurementDialog').addEventListener('cancel',e=>{ e.preventDefault(); closeMeasurementDialog(); });
  el('dayDialog').addEventListener('cancel',e=>{ e.preventDefault(); closeDayDialog(); });

  el('measurementForm').addEventListener('submit',e=>{ e.preventDefault(); if(saveManualMeasurement()) closeMeasurementDialog(); });
  el('dayForm').addEventListener('submit',e=>{ e.preventDefault(); if(saveDayDialog()) closeDayDialog(); });
  el('addDayMeasurement').addEventListener('click',()=>{ const date=el('dayDate').value; saveDayDialog({silent:true}); el('dayDialog').close(); openMeasurementDialog(null,date,true); });
  el('measurementTime').addEventListener('input',updateMeasurementTimeHint);
  el('measurementTime').addEventListener('change',updateMeasurementTimeHint);

  el('addCycleStart').addEventListener('click',()=>addCycleStart(el('cycleStartInput').value));
  el('saveRange').addEventListener('click',()=>{
    const min=Number(el('yMinInput').value),max=Number(el('yMaxInput').value);
    if(!Number.isFinite(min)||!Number.isFinite(max)||min>=max) return toast('Bitte einen gültigen Temperaturbereich eingeben.');
    state.settings.yMin=min; state.settings.yMax=max; persist(); renderAll(); toast('Diagrammbereich gespeichert.');
  });
  el('visibleDays').addEventListener('input',()=>updateDisplaySetting('visibleDays','visibleDays',v=>`${v} Tage`));
  el('pointSize').addEventListener('input',()=>updateDisplaySetting('pointSize','pointSize',v=>`${v} px`));
  el('pointBorderColor').addEventListener('input',()=>updateColorSetting('pointBorderColor','pointBorder'));
  el('pointNeutralColor').addEventListener('input',()=>updateColorSetting('pointNeutralColor','pointNeutral'));
  el('pointCreamyColor').addEventListener('input',()=>updateColorSetting('pointCreamyColor','creamy'));
  el('pointElasticColor').addEventListener('input',()=>updateColorSetting('pointElasticColor','elastic'));
  el('customAccent').addEventListener('input',()=>{ state.settings.theme='custom'; state.settings.paletteAdjusted=false; state.settings.customAccent=el('customAccent').value; persist(); applyTheme(); renderAll(); });

  el('timeDeviationMinutes').addEventListener('input',()=>updateQualitySetting('timeDeviationMinutes','timeDeviationMinutes',v=>`${v} min`));
  el('ignoreDisturbedTemps').addEventListener('change',()=>{ state.settings.quality.ignoreDisturbedTemps=el('ignoreDisturbedTemps').checked; persist(); renderAll(); });

  [
    ['forecastRecentWeight','recentWeight',v=>`${v} %`],['forecastHistoryDepth','historyDepth',v=>`${v} Zyklen`],['forecastOutlierDamping','outlierDamping',v=>`${v} %`],['forecastCurrentCycle','currentCycle',v=>`${v} %`],['forecastTemperatureInfluence','temperatureInfluence',v=>`${v} %`],['forecastTemperatureSensitivity','temperatureSensitivity',v=>`${v} %`],['forecastMucusInfluence','mucusInfluence',v=>`${v} %`],['forecastWindowDays','windowDays',v=>`${v} Tage`],
  ].forEach(([id,key,fmt])=>el(id).addEventListener('input',()=>updateForecastSetting(id,key,fmt)));
  el('forecastRequireHistory').addEventListener('change',()=>{ state.settings.forecast.requireHistory=el('forecastRequireHistory').checked; persist(); renderCalendar(); });
  el('resetForecast').addEventListener('click',resetForecastSettings);

  el('exportBackup').addEventListener('click',exportBackup);
  el('backupNowHome').addEventListener('click',exportBackup);
  el('exportCsv').addEventListener('click',exportCsv);
  el('importFile').addEventListener('change',async e=>{ try { if(e.target.files[0]) await importFile(e.target.files[0]); } catch(err){ console.error(err); toast(`Import fehlgeschlagen: ${err.message||'unbekannter Fehler'}`); } e.target.value=''; });
  el('restoreSafetyCopy').addEventListener('click',()=>{
    try { const raw=localStorage.getItem('ot30-basal-v6-pre-restore'); if(raw) showRestorePreview(JSON.parse(raw)); } catch(e) { toast('Lokale Sicherheitskopie konnte nicht gelesen werden.'); }
  });

  const cycleCard=el('cycleLengthCard');
  cycleCard.addEventListener('click',openCycleLengthDialog);
  cycleCard.addEventListener('keydown',e=>{ if(e.key==='Enter'||e.key===' '){ e.preventDefault(); openCycleLengthDialog(); } });
  el('cycleLengthClose').addEventListener('click',()=>el('cycleLengthDialog').close());
  el('cycleLengthDialog').addEventListener('cancel',e=>{e.preventDefault();el('cycleLengthDialog').close();});

  const closeImport=()=>{state.pendingImport=null;el('importPreviewDialog').close();};
  el('importPreviewClose').addEventListener('click',closeImport); el('importPreviewCancel').addEventListener('click',closeImport);
  el('importPreviewDialog').addEventListener('cancel',e=>{e.preventDefault();closeImport();});
  el('keepAllExisting').addEventListener('click',()=>el('importConflictList').querySelectorAll('[data-conflict-choice]').forEach(x=>x.value='existing'));
  el('useAllImported').addEventListener('click',()=>el('importConflictList').querySelectorAll('[data-conflict-choice]').forEach(x=>x.value='import'));
  el('applyImport').addEventListener('click',applyPendingImport);

  const closeRestore=()=>{state.pendingRestore=null;el('restorePreviewDialog').close();};
  el('restorePreviewClose').addEventListener('click',closeRestore); el('restorePreviewCancel').addEventListener('click',closeRestore);
  el('restorePreviewDialog').addEventListener('cancel',e=>{e.preventDefault();closeRestore();});
  el('applyRestore').addEventListener('click',applyPendingRestore);

  el('forgetDevice').addEventListener('click',()=>{
    if (state.attachPromise || state.bleRestarting || state.bleSelecting || state.bleClockSyncing) return toast('Bitte warten, bis der Bluetooth-Vorgang abgeschlossen ist.');
    if (!flushSyncQueue()) return toast('Bitte zuerst die empfangenen Messwerte speichern.');
    const device = state.device;
    if(state.reconnectTimer) clearTimeout(state.reconnectTimer);
    detachBleChannels(); state.device=null; state.bleConnectionError=null; state.blePhase='nicht verbunden';
    if(device) {
      device.removeEventListener?.('gattserverdisconnected',onDisconnected);
      if(device.gatt.connected) device.gatt.disconnect();
    }
    setConnection('offline','Nicht verbunden'); el('connectButton').textContent='OT30 verbinden';
    el('syncMessage').textContent='Tippe auf „OT30 verbinden“, um das Gerät erneut auszuwählen.';
    toast('Lokale Geräteauswahl gelöscht. Browser-Berechtigungen können weiterhin bestehen.');
    setSyncText();
  });
  el('syncRetrySave')?.addEventListener('click',()=>flushSyncQueue());
  el('syncRestart')?.addEventListener('click',restartOt30Sync);
  el('syncExportLog')?.addEventListener('click',exportBluetoothLog);
  el('syncClockPermission')?.addEventListener('click',()=>connectOt30(true,true));
  el('syncBasicTest')?.addEventListener('click',toggleBasicSyncMode);
  el('syncSetClock')?.addEventListener('click',synchronizeDeviceClock);
  window.addEventListener('pagehide',()=>flushSyncQueue(false));
  document.addEventListener('visibilitychange',()=>{
    if(document.visibilityState==='hidden') flushSyncQueue(false);
    else if(document.visibilityState==='visible'){
      if (state.syncStorageError) flushSyncQueue();
      renderAfterSync(); renderBackupStatus();
      if(state.device && !state.device.gatt.connected && !state.bleRestarting && !state.bleSelecting) attachDevice(state.device).catch(()=>{});
    }
  });
  window.addEventListener('resize',()=>{ clearTimeout(state._resizeTimer); state._resizeTimer=setTimeout(()=>{ renderContinuousChart(); drawSettingsPreview(); if(el('cycleLengthDialog').open) renderCycleTrendChart(); },120); });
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
