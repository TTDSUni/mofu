// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: brown; icon-glyph: calendar-alt;
/*
 * 沫芙 MOFU｜iOS Scriptable 桌面小工具 (v2.5.2)
 * 資料來源：https://mofumaidcafe-unimade.com/ 公開班表 API（零維護、自動同步）
 *
 * 使用方式：
 * 1. 加入 Scriptable 小工具（支援小 / 中 / 大尺寸與鎖定畫面矩形小工具）
 * 2. 長按小工具 → 編輯小工具 → Script 選「MOFU 今日班表」
 * 3. 可選：在 Parameter 填入收藏女僕名字（多位用逗號隔開，例如：要,光蕗）
 *    填入後今日有班會以 ★ 標示置頂，沒班時自動顯示下次出勤倒數。
 */

const SITE_URL = 'https://mofumaidcafe-unimade.com';
const DEFAULT_FAVS = [];
const CACHE_FILENAME = 'mofu-scriptable-cache-v1.json';
const TW_OFFSET_MS = 8 * 3600000;
const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];

const BUILTIN_RULES = [
  { scope: '平日', start: '', end: '', code: '早', begin: 840, finish: 1080, order: 10 },
  { scope: '平日', start: '', end: '', code: '晚', begin: 1080, finish: 1320, order: 30 },
  { scope: '假日', start: '', end: '', code: '早', begin: 720, finish: 960, order: 10 },
  { scope: '假日', start: '', end: '', code: '中', begin: 960, finish: 1200, order: 20 },
  { scope: '假日', start: '', end: '', code: '晚', begin: 1200, finish: 1440, order: 30 }
];

const MAID_ALIAS_GROUPS = [
  ['蔻菈', '寇拉', 'koala'],
  ['凛亜', '凜亞', '凛亞', '凜亜'],
  ['凜奈', '凛奈'],
  ['桃瀨', '桃瀬'],
  ['千歲', '千歳'],
  ['暦', '曆', '歷'],
  ['水瀬ぷる', '水瀨ぷる', 'puru', 'ぷる']
];

const CHAR_VARIANT_MAP = {
  '瀬': '瀨', '歳': '歲', '亜': '亞', '凛': '凜', '暦': '曆', '歴': '曆'
};

// --- 台灣時區（UTC+8）日期工具 ---
function pad(n) {
  return String(n).padStart(2, '0');
}

function getTaiwanDateParts(offsetDays, nowMs) {
  const base = typeof nowMs === 'number' ? nowMs : Date.now();
  const tw = new Date(base + TW_OFFSET_MS + (offsetDays || 0) * 86400000);
  const year = tw.getUTCFullYear();
  const month = tw.getUTCMonth() + 1;
  const day = tw.getUTCDate();
  const dow = tw.getUTCDay();
  const hh = tw.getUTCHours();
  const mm = tw.getUTCMinutes();
  return {
    year,
    month,
    day,
    dow,
    dateStr: `${year}-${pad(month)}-${pad(day)}`,
    monthKey: `${year}-${pad(month)}`,
    shortDate: `${month}/${day}`,
    weekday: WEEKDAYS[dow],
    clockStr: `${pad(hh)}:${pad(mm)}`
  };
}

function getNextMonthKey(monthKey) {
  const [y, m] = monthKey.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${pad(m + 1)}`;
}

function getDowFromDateStr(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12)).getUTCDay();
}

function diffDays(fromDateStr, toDateStr) {
  const [fy, fm, fd] = fromDateStr.split('-').map(Number);
  const [ty, tm, td] = toDateStr.split('-').map(Number);
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86400000);
}

function padClock(minutes) {
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}

function formatShiftTime(rule) {
  if (!rule) return '';
  if (rule.finish <= 1440) return `${padClock(rule.begin)}–${padClock(rule.finish)}`;
  return `${padClock(rule.begin)}–${padClock(rule.finish - 1440)}`;
}

function normalizeDateStr(raw) {
  const s = String(raw || '').trim().replace(/\u00a0/g, ' ');
  if (!s) return null;
  let y, m, d;
  let match = s.match(/^(\d{4})\s*(?:[-/.]|年)\s*(\d{1,2})\s*(?:[-/.]|月)\s*(\d{1,2})\s*(?:日)?$/);
  if (match) {
    y = Number(match[1]); m = Number(match[2]); d = Number(match[3]);
  } else {
    match = s.match(/^(\d{1,2})\s*\/\s*(\d{1,2})\s*\/\s*(\d{4})$/);
    if (!match) return null;
    m = Number(match[1]); d = Number(match[2]); y = Number(match[3]);
  }
  const dt = new Date(Date.UTC(y, m - 1, d, 12));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

// --- CSV 解析（與網站 app.js 一致） ---
function parseCsv(text) {
  const src = String(text || '').replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') {
        quoted = false;
      } else {
        cell += c;
      }
    } else if (c === '"') {
      quoted = true;
    } else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      cell = '';
      if (row.some(v => v.trim() !== '')) rows.push(row);
      row = [];
    } else {
      cell += c;
    }
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    if (row.some(v => v.trim() !== '')) rows.push(row);
  }
  return rows;
}

function normalizeNameKey(str) {
  return String(str || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[瀬歳亜凛暦歴]/g, c => CHAR_VARIANT_MAP[c] || c)
    .replace(/[\s\u3000\uFE0E\uFE0F\u200D]/g, '');
}

function parseMaidsCsv(raw) {
  const rows = parseCsv(raw);
  const aliasMap = new Map();
  if (!rows.length) return aliasMap;
  const heads = rows[0].map(x => String(x || '').replace(/[\s\uFEFF\u00a0]/g, '').toLowerCase());
  const col = list => heads.findIndex(h => list.includes(h));
  const cName = col(['女僕', '女仆', '女僕名稱', '姓名', '名字', 'maid', 'name']);
  const cAlias = col(['別名', '别名', '暱稱', '昵称', '其他名稱', 'alias', 'aliases', 'nickname']);
  if (cName < 0) return aliasMap;
  for (let i = 1; i < rows.length; i++) {
    const name = String(rows[i][cName] || '').trim();
    if (!name) continue;
    const key = normalizeNameKey(name);
    if (key) aliasMap.set(key, name);
    if (cAlias >= 0) {
      const rawAlias = String(rows[i][cAlias] || '').trim();
      if (rawAlias) {
        for (const a of rawAlias.split(/[、,，/|｜\s]+/)) {
          const ak = normalizeNameKey(a);
          if (ak && !aliasMap.has(ak)) aliasMap.set(ak, name);
        }
      }
    }
  }
  return aliasMap;
}

function canonicalMaidName(rawName, aliasMap) {
  const text = String(rawName || '').trim();
  if (!text) return '';
  const key = normalizeNameKey(text);
  if (aliasMap && aliasMap.has(key)) return aliasMap.get(key);
  for (const group of MAID_ALIAS_GROUPS) {
    const normGroup = group.map(normalizeNameKey);
    if (normGroup.includes(key)) {
      if (aliasMap) {
        for (const nk of normGroup) {
          if (aliasMap.has(nk)) return aliasMap.get(nk);
        }
      }
      return group[0];
    }
  }
  return text;
}

function parseShiftRulesCsv(raw) {
  const rows = parseCsv(raw);
  if (!rows.length) return null;
  const heads = rows[0].map(x => String(x || '').replace(/[\s\uFEFF\u00a0]/g, '').toLowerCase());
  const find = names => heads.findIndex(h => names.includes(h));
  const pos = {
    scope: find(['適用範圍', '適用類型', '類型', 'scope']),
    start: find(['開始日期', '起始日期', 'start']),
    end: find(['結束日期', '截止日期', 'end']),
    code: find(['班別', '班次', '代碼', 'shift']),
    begin: find(['開始時間', '上班時間', 'starttime']),
    finish: find(['結束時間', '下班時間', 'endtime']),
    order: find(['排序', '順序', 'order'])
  };
  if (pos.scope < 0 || pos.code < 0 || pos.begin < 0 || pos.finish < 0) return null;
  const parseTime = v => {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(v || '').trim());
    if (!m) return null;
    const hh = Number(m[1]), mm = Number(m[2]);
    if (hh > 47 || mm > 59) return null;
    return hh * 60 + mm;
  };
  const out = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const get = k => pos[k] < 0 ? '' : String(r[pos[k]] || '').trim();
    let scope = get('scope');
    if (scope === '指定日期(取代)' || scope === '指定日期（取代）') scope = '特殊班制';
    const code = get('code');
    const begin = parseTime(get('begin'));
    const finish = parseTime(get('finish'));
    if (!['平日', '假日', '每日', '指定日期', '特殊班制'].includes(scope) || !code || begin === null || finish === null || finish <= begin) continue;
    const needsDates = scope === '指定日期' || scope === '特殊班制';
    const start = needsDates ? normalizeDateStr(get('start')) || '' : '';
    const end = needsDates ? normalizeDateStr(get('end') || get('start')) || '' : '';
    if (needsDates && (!start || !end || end < start)) continue;
    const orderRaw = get('order');
    const order = orderRaw && Number.isFinite(Number(orderRaw)) ? Number(orderRaw) : null;
    out.push({ scope, start, end, code, begin, finish, order });
  }
  return out.length ? out : null;
}

function parseSheetCsv(raw, aliasMap) {
  const rows = parseCsv(raw);
  if (!rows.length) return { shifts: [], holidays: [] };
  const heads = rows[0].map(s => String(s || '').replace(/^\uFEFF/, '').replace(/[\s\u00a0\u3000]/g, '').replace(/[：:]/g, '').toLowerCase());
  const col = list => heads.findIndex(h => list.includes(h));
  const cDate = col(['日期', '出勤日期', '上班日期', '排班日期', 'date']);
  const cMaid = col(['女僕', '女仆', '女僕名稱', '女僕名字', '姓名', '名字', 'maid', 'name']);
  const cShift = col(['班別', '班次', '時段', '出勤班別', '上班班別', 'shift']);
  const cHol = col(['假日班制', '假日', '是否假日', '是否假日班制', '假日班', 'holiday']);
  const cNote = col(['備註', '备注', '說明', '说明', 'note', 'notes']);
  if (cDate < 0 || cMaid < 0 || cShift < 0) return { shifts: [], holidays: [] };

  const shifts = [];
  const seen = new Set();
  const holidaySet = new Set();

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const date = normalizeDateStr(r[cDate]);
    const maid = canonicalMaidName(r[cMaid], aliasMap);
    const shiftRaw = String(r[cShift] || '').trim();
    const holRaw = cHol >= 0 ? String(r[cHol] || '').trim() : '';
    const note = cNote >= 0 ? String(r[cNote] || '').trim() : '';
    if (!date) continue;
    if (holRaw === '是' && ![0, 3, 6].includes(getDowFromDateStr(date))) {
      holidaySet.add(date);
    }
    if (!maid || !shiftRaw) continue;
    if (getDowFromDateStr(date) === 3) continue;
    const parts = shiftRaw.replace(/\s/g, '').split(/[+＋]/).filter(Boolean);
    for (const part of parts) {
      const key = `${date}|${maid}|${part}`;
      if (seen.has(key)) continue;
      seen.add(key);
      shifts.push({ date, maid, shift: part, note });
    }
  }
  return { shifts, holidays: [...holidaySet] };
}

function parseEventsCsv(raw) {
  const rows = parseCsv(raw);
  if (!rows.length) return [];
  const heads = rows[0].map(x => String(x || '').replace(/[\s\uFEFF\u00a0]/g, '').toLowerCase());
  const col = list => heads.findIndex(h => list.includes(h));
  const cTitle = col(['活動名稱', '活動', '名稱', 'title']);
  const cStart = col(['開始日期', '開始', '起始日期', 'start']);
  const cEnd = col(['結束日期', '結束', '截止日期', 'end']);
  if (cTitle < 0 || cStart < 0) return [];
  const out = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const name = String(r[cTitle] || '').trim();
    const start = normalizeDateStr(r[cStart]);
    const end = normalizeDateStr(cEnd >= 0 && String(r[cEnd] || '').trim() ? r[cEnd] : r[cStart]);
    if (!name || !start || !end || end < start) continue;
    out.push({ name, start, end });
  }
  return out;
}

// --- 班表查詢邏輯 ---
function sortShiftRules(list) {
  const allHaveOrder = list.every(r => r.order !== null && r.order !== undefined);
  return [...list].sort((a, b) => {
    if (allHaveOrder && a.order !== b.order) return a.order - b.order;
    return a.begin - b.begin || a.finish - b.finish || a.code.localeCompare(b.code, 'zh-Hant');
  });
}

function hasSpecialRuleForDate(dateStr, rules) {
  if (getDowFromDateStr(dateStr) === 3) return false;
  const source = rules && rules.length ? rules : BUILTIN_RULES;
  return source.some(r => r.scope === '特殊班制' && dateStr >= r.start && dateStr <= r.end);
}

function getRuleEntriesForDate(dateStr, holidays, rules) {
  const dow = getDowFromDateStr(dateStr);
  if (dow === 3) return [];
  const source = rules && rules.length ? rules : BUILTIN_RULES;
  const special = source.filter(r => r.scope === '特殊班制' && dateStr >= r.start && dateStr <= r.end);
  const dated = source.filter(r => r.scope === '指定日期' && dateStr >= r.start && dateStr <= r.end);
  const byCode = new Map();
  if (special.length) {
    for (const r of dated) byCode.set(r.code, r);
    for (const r of special) byCode.set(r.code, r);
  } else {
    const isHol = dow === 0 || dow === 6 || holidays.includes(dateStr);
    const base = isHol ? '假日' : '平日';
    for (const r of source.filter(x => x.scope === base || x.scope === '每日')) byCode.set(r.code, r);
    for (const r of dated) byCode.set(r.code, r);
  }
  return sortShiftRules([...byCode.values()]);
}

function getDaySummary(dateStr, dataset, rules, events, favList) {
  const dow = getDowFromDateStr(dateStr);
  const closed = dow === 3;
  const isSpecial = !closed && hasSpecialRuleForDate(dateStr, rules);
  const isHol = !closed && (isSpecial || dow === 0 || dow === 6 || dataset.holidays.includes(dateStr));
  const dayType = closed ? '公休' : (isSpecial ? '特殊班制' : (dow === 0 || dow === 6 ? '週末' : (isHol ? '假日' : '平日')));
  const dayEvents = events.filter(e => dateStr >= e.start && dateStr <= e.end);
  const dayShifts = dataset.shifts.filter(s => s.date === dateStr);
  const ruleEntries = getRuleEntriesForDate(dateStr, dataset.holidays, rules);

  const favSet = new Set(favList);
  const rows = [];
  const seenCodes = new Set();

  for (const r of ruleEntries) {
    seenCodes.add(r.code);
    const recs = dayShifts.filter(s => s.shift === r.code)
      .sort((a, b) => (favSet.has(b.maid) ? 1 : 0) - (favSet.has(a.maid) ? 1 : 0));
    rows.push({
      code: r.code,
      time: formatShiftTime(r),
      maids: recs.map(s => s.maid),
      notes: recs.map(s => s.note || '')
    });
  }
  for (const s of dayShifts) {
    if (!seenCodes.has(s.shift)) {
      seenCodes.add(s.shift);
      const recs = dayShifts.filter(x => x.shift === s.shift)
        .sort((a, b) => (favSet.has(b.maid) ? 1 : 0) - (favSet.has(a.maid) ? 1 : 0));
      rows.push({
        code: s.shift,
        time: '',
        maids: recs.map(x => x.maid),
        notes: recs.map(x => x.note || '')
      });
    }
  }

  return {
    dateStr,
    shortDate: `${Number(dateStr.slice(5, 7))}/${Number(dateStr.slice(8, 10))}`,
    weekday: WEEKDAYS[dow],
    closed,
    isHol,
    dayType,
    events: dayEvents,
    rows,
    totalCount: new Set(dayShifts.map(s => s.maid)).size
  };
}

function getFavStatuses(favList, todayStr, dataset, rules) {
  return favList.map(maid => {
    const future = dataset.shifts
      .filter(s => s.maid === maid && s.date >= todayStr)
      .sort((a, b) => a.date.localeCompare(b.date));
    if (!future.length) {
      return { maid, found: false };
    }
    const nextDate = future[0].date;
    const ruleEntries = getRuleEntriesForDate(nextDate, dataset.holidays, rules);
    const codes = [...new Set(future.filter(s => s.date === nextDate).map(s => s.shift))];
    codes.sort((a, b) => {
      const ia = ruleEntries.findIndex(r => r.code === a);
      const ib = ruleEntries.findIndex(r => r.code === b);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });
    const daysAway = diffDays(todayStr, nextDate);
    const dow = getDowFromDateStr(nextDate);
    const shortDate = `${Number(nextDate.slice(5, 7))}/${Number(nextDate.slice(8, 10))}`;
    return {
      maid,
      found: true,
      isToday: daysAway === 0,
      daysAway,
      dateStr: nextDate,
      shortDate,
      weekday: WEEKDAYS[dow],
      shiftLabel: codes.join('+'),
      timeText: codes.length === 1 ? formatShiftTime(ruleEntries.find(r => r.code === codes[0])) : ''
    };
  });
}

function parseFavInput(paramText, defaultFavs, aliasMap) {
  const raw = String(paramText || '').trim();
  const list = raw
    ? raw.split(/[、,，\n/|｜]+/).map(s => s.trim()).filter(Boolean)
    : (Array.isArray(defaultFavs) ? defaultFavs : []);
  const dedup = [];
  for (const name of list) {
    const canon = canonicalMaidName(name, aliasMap);
    if (canon && !dedup.includes(canon)) dedup.push(canon);
  }
  return dedup;
}

// --- 網路讀取與本機快取（Scriptable 環境） ---
async function fetchTextWithStatus(url) {
  const req = new Request(url);
  req.timeoutInterval = 10;
  const text = await req.loadString();
  const status = req.response ? req.response.statusCode : 0;
  return { status, text: status === 200 ? text : '' };
}

function readCache() {
  try {
    const fm = FileManager.local();
    const p = fm.joinPath(fm.cacheDirectory(), CACHE_FILENAME);
    if (!fm.fileExists(p)) return null;
    return JSON.parse(fm.readString(p));
  } catch (e) {
    return null;
  }
}

function writeCache(payload) {
  try {
    const fm = FileManager.local();
    const p = fm.joinPath(fm.cacheDirectory(), CACHE_FILENAME);
    fm.writeString(p, JSON.stringify(payload));
  } catch (e) {}
}

async function loadLiveData(todayParts, tomorrowParts) {
  const curMonth = todayParts.monthKey;
  const nextMonth = getNextMonthKey(curMonth);
  const needNextMonth = tomorrowParts.monthKey !== curMonth || todayParts.day >= 25;

  try {
    const tasks = [
      fetchTextWithStatus(`${SITE_URL}/api/sheet?month=${curMonth}`),
      fetchTextWithStatus(`${SITE_URL}/api/shifts`),
      fetchTextWithStatus(`${SITE_URL}/api/events`),
      fetchTextWithStatus(`${SITE_URL}/api/maids`),
      needNextMonth
        ? fetchTextWithStatus(`${SITE_URL}/api/sheet?month=${nextMonth}`).catch(() => ({ status: 0, text: '' }))
        : Promise.resolve({ status: 0, text: '' })
    ];
    const [sheetRes, shiftsRes, eventsRes, maidsRes, nextRes] = await Promise.all(tasks);
    if (sheetRes.status !== 200 && sheetRes.status !== 204) {
      throw new Error(`HTTP ${sheetRes.status}`);
    }
    const payload = {
      fetchedAt: Date.now(),
      monthKey: curMonth,
      sheetStatus: sheetRes.status,
      sheetCsv: sheetRes.text,
      shiftsCsv: shiftsRes.status === 200 ? shiftsRes.text : '',
      eventsCsv: eventsRes.status === 200 ? eventsRes.text : '',
      maidsCsv: maidsRes.status === 200 ? maidsRes.text : '',
      nextMonthKey: nextMonth,
      nextSheetStatus: nextRes.status,
      nextSheetCsv: nextRes.status === 200 ? nextRes.text : ''
    };
    writeCache(payload);
    return { payload, fromCache: false };
  } catch (err) {
    const cached = readCache();
    if (cached) return { payload: cached, fromCache: true };
    throw err;
  }
}

function buildViewModel(payload, rawParam, nowMs) {
  const todayParts = getTaiwanDateParts(0, nowMs);
  const tomorrowParts = getTaiwanDateParts(1, nowMs);
  const aliasMap = parseMaidsCsv(payload.maidsCsv);
  const rules = parseShiftRulesCsv(payload.shiftsCsv);
  const events = parseEventsCsv(payload.eventsCsv);
  const favList = parseFavInput(rawParam, DEFAULT_FAVS, aliasMap);

  const curData = payload.sheetStatus === 200
    ? parseSheetCsv(payload.sheetCsv, aliasMap)
    : { shifts: [], holidays: [] };
  const nextData = payload.nextSheetStatus === 200
    ? parseSheetCsv(payload.nextSheetCsv, aliasMap)
    : { shifts: [], holidays: [] };

  const mergedDataset = {
    shifts: [...curData.shifts, ...nextData.shifts],
    holidays: [...new Set([...curData.holidays, ...nextData.holidays])]
  };

  const todayPublished = payload.monthKey === todayParts.monthKey
    ? payload.sheetStatus === 200
    : (payload.nextMonthKey === todayParts.monthKey && payload.nextSheetStatus === 200);

  const tomorrowPublished = payload.monthKey === tomorrowParts.monthKey
    ? payload.sheetStatus === 200
    : (payload.nextMonthKey === tomorrowParts.monthKey && payload.nextSheetStatus === 200);

  return {
    todayParts,
    tomorrowParts,
    todayPublished,
    tomorrowPublished,
    today: getDaySummary(todayParts.dateStr, mergedDataset, rules, events, favList),
    tomorrow: getDaySummary(tomorrowParts.dateStr, mergedDataset, rules, events, favList),
    favList,
    favStatuses: getFavStatuses(favList, todayParts.dateStr, mergedDataset, rules)
  };
}

// --- 小工具 UI 繪製 ---
function getPalette() {
  return {
    bg: Color.dynamic(new Color('#FAF5EE'), new Color('#1C1817')),
    card: Color.dynamic(new Color('#F1E7DB'), new Color('#292321')),
    ink: Color.dynamic(new Color('#3B2F2A'), new Color('#F3ECE6')),
    soft: Color.dynamic(new Color('#7E6B60'), new Color('#B5A59B')),
    accent: Color.dynamic(new Color('#A87467'), new Color('#DDA497')),
    highlight: Color.dynamic(new Color('#B4566B'), new Color('#F2A4B5')),
    divider: Color.dynamic(new Color('#E5D8CA'), new Color('#362E2B'))
  };
}

function formatMaidList(maids, favSet, maxNames, notes) {
  if (!maids.length) return '尚無排班';
  const shown = maxNames && maids.length > maxNames ? maids.slice(0, maxNames) : maids;
  const text = shown.map((m, i) => {
    const n = notes && notes[i] ? `(${notes[i]})` : '';
    return (favSet.has(m) ? `★${m}` : m) + n;
  }).join('、');
  return maxNames && maids.length > maxNames ? `${text} +${maids.length - maxNames}` : text;
}

function formatFavLine(st) {
  if (!st.found) return `★ ${st.maid}：近期尚無班次`;
  if (st.isToday) return `★ ${st.maid}：今日 ${st.shiftLabel}班${st.timeText ? ' ' + st.timeText : ''}`;
  const dayTag = st.daysAway === 1 ? '明天' : `${st.daysAway}天後`;
  return `★ ${st.maid}：${dayTag} ${st.shortDate}(${st.weekday}) ${st.shiftLabel}班`;
}

function addShiftRows(parent, summary, published, favSet, C, opts) {
  const compact = opts.compact;
  const showTime = opts.showTime;
  const maxNames = opts.maxNames || 0;

  if (!published) {
    const t = parent.addText('本月班表尚未公布');
    t.font = Font.systemFont(compact ? 12 : 13);
    t.textColor = C.soft;
    return;
  }
  if (summary.closed) {
    const t = parent.addText('週三固定公休');
    t.font = Font.semiboldSystemFont(compact ? 13 : 14);
    t.textColor = C.accent;
    return;
  }
  if (!summary.rows.length || summary.totalCount === 0) {
    const t = parent.addText('今日尚無出勤資料');
    t.font = Font.systemFont(compact ? 12 : 13);
    t.textColor = C.soft;
    return;
  }

  for (let i = 0; i < summary.rows.length; i++) {
    const row = summary.rows[i];
    if (i > 0) parent.addSpacer(compact ? 4 : 5);
    const box = parent.addStack();
    box.layoutHorizontally();
    box.topAlignContent();
    box.spacing = compact ? 5 : 8;

    const badgeStack = box.addStack();
    badgeStack.backgroundColor = C.card;
    badgeStack.cornerRadius = 5;
    badgeStack.setPadding(2, 5, 2, 5);
    const codeText = badgeStack.addText(showTime && row.time ? `${row.code} ${row.time}` : row.code);
    codeText.font = Font.semiboldSystemFont(compact ? 10 : 11);
    codeText.textColor = C.accent;
    codeText.lineLimit = 1;

    const hasFav = row.maids.some(m => favSet.has(m));
    const namesText = box.addText(formatMaidList(row.maids, favSet, maxNames, row.notes));
    namesText.font = Font.systemFont(compact ? 11 : 12);
    namesText.textColor = hasFav ? C.highlight : C.ink;
    namesText.lineLimit = compact ? 2 : 2;
    namesText.minimumScaleFactor = 0.85;
  }
}

function buildLockScreenWidget(vm) {
  const w = new ListWidget();
  w.url = SITE_URL;
  const favSet = new Set(vm.favList);

  const head = w.addText(`MOFU ${vm.today.shortDate}(${vm.today.weekday})${vm.today.closed ? ' 公休' : ''}`);
  head.font = Font.boldSystemFont(12);
  head.lineLimit = 1;

  if (!vm.todayPublished) {
    const t = w.addText('本月班表尚未公布');
    t.font = Font.systemFont(11);
    return w;
  }

  const todayFav = vm.favStatuses.find(s => s.isToday);
  if (todayFav) {
    const f = w.addText(formatFavLine(todayFav));
    f.font = Font.semiboldSystemFont(11);
    f.lineLimit = 1;
  }

  if (vm.today.closed) {
    const tm = vm.tomorrow;
    const t = w.addText(vm.tomorrowPublished ? `明日 ${tm.shortDate}(${tm.weekday}) ${tm.totalCount}人出勤` : '明日班表尚未公布');
    t.font = Font.systemFont(11);
    t.lineLimit = 1;
  } else {
    const maxLines = todayFav ? 1 : 2;
    for (const r of vm.today.rows.slice(0, maxLines)) {
      const line = w.addText(`${r.code}：${formatMaidList(r.maids, favSet, 4, r.notes)}`);
      line.font = Font.systemFont(11);
      line.lineLimit = 1;
    }
  }
  return w;
}

function buildHomeWidget(vm, family, fromCache) {
  const C = getPalette();
  const favSet = new Set(vm.favList);
  const isSmall = family === 'small';
  const isLarge = family === 'large' || family === 'extraLarge';

  const w = new ListWidget();
  w.backgroundColor = C.bg;
  w.setPadding(isSmall ? 12 : 14, isSmall ? 12 : 15, isSmall ? 11 : 13, isSmall ? 12 : 15);
  w.url = SITE_URL;

  const nextTwMidnightMs = Date.UTC(
    vm.todayParts.year,
    vm.todayParts.month - 1,
    vm.todayParts.day + 1,
    0,
    1
  ) - TW_OFFSET_MS;
  const refreshMs = Math.min(Date.now() + 30 * 60 * 1000, Math.max(Date.now() + 5 * 60 * 1000, nextTwMidnightMs));
  w.refreshAfterDate = new Date(refreshMs);

  // Header
  const header = w.addStack();
  header.layoutHorizontally();
  header.centerAlignContent();

  const brand = header.addText(isSmall ? 'MOFU' : 'MOFU 今日班表');
  brand.font = Font.boldSystemFont(isSmall ? 13 : 14);
  brand.textColor = C.accent;

  header.addSpacer();

  const dateLabel = header.addText(
    isSmall
      ? `${vm.today.shortDate} ${vm.today.weekday}`
      : `${vm.today.shortDate} (${vm.today.weekday}) ${vm.today.dayType}`
  );
  dateLabel.font = Font.mediumSystemFont(isSmall ? 11 : 12);
  dateLabel.textColor = vm.today.isHol || vm.today.closed ? C.highlight : C.soft;

  // Today's event line (if any)
  if (vm.today.events.length) {
    w.addSpacer(4);
    const evNames = vm.today.events.map(e => e.name).join(' · ');
    const ev = w.addText(evNames);
    ev.font = Font.semiboldSystemFont(isSmall ? 10 : 11);
    ev.textColor = C.highlight;
    ev.lineLimit = 1;
  }

  w.addSpacer(isSmall ? 6 : 8);

  // Today body
  if (vm.today.closed && !isLarge) {
    const closedLine = w.addText('今日週三公休');
    closedLine.font = Font.semiboldSystemFont(isSmall ? 13 : 14);
    closedLine.textColor = C.accent;
    w.addSpacer(6);
    const tmHead = w.addText(`明日 ${vm.tomorrow.shortDate} (${vm.tomorrow.weekday}) ${vm.tomorrow.dayType}`);
    tmHead.font = Font.semiboldSystemFont(11);
    tmHead.textColor = C.soft;
    w.addSpacer(4);
    addShiftRows(w, vm.tomorrow, vm.tomorrowPublished, favSet, C, {
      compact: isSmall,
      showTime: !isSmall,
      maxNames: isSmall ? 4 : 8
    });
  } else {
    addShiftRows(w, vm.today, vm.todayPublished, favSet, C, {
      compact: isSmall,
      showTime: !isSmall,
      maxNames: isSmall ? 4 : 0
    });
  }

  // Large widget: Tomorrow + Favorites section
  if (isLarge) {
    w.addSpacer(10);
    const div1 = w.addStack();
    div1.layoutHorizontally();
    div1.backgroundColor = C.divider;
    div1.size = new Size(0, 1);
    div1.addSpacer();
    w.addSpacer(8);

    const tmHeader = w.addStack();
    tmHeader.layoutHorizontally();
    tmHeader.centerAlignContent();
    const tmTitle = tmHeader.addText('明日預告');
    tmTitle.font = Font.boldSystemFont(12);
    tmTitle.textColor = C.accent;
    tmHeader.addSpacer();
    const tmDate = tmHeader.addText(`${vm.tomorrow.shortDate} (${vm.tomorrow.weekday}) ${vm.tomorrow.dayType}`);
    tmDate.font = Font.mediumSystemFont(11);
    tmDate.textColor = C.soft;
    w.addSpacer(5);

    addShiftRows(w, vm.tomorrow, vm.tomorrowPublished, favSet, C, {
      compact: false,
      showTime: true,
      maxNames: 0
    });

    if (vm.favStatuses.length) {
      w.addSpacer(10);
      const div2 = w.addStack();
      div2.layoutHorizontally();
      div2.backgroundColor = C.divider;
      div2.size = new Size(0, 1);
      div2.addSpacer();
      w.addSpacer(7);

      const favTitle = w.addText('主推追蹤');
      favTitle.font = Font.boldSystemFont(11);
      favTitle.textColor = C.highlight;
      w.addSpacer(3);

      for (const st of vm.favStatuses.slice(0, 3)) {
        const row = w.addStack();
        row.url = `${SITE_URL}/?maid=${encodeURIComponent(st.maid)}`;
        const line = row.addText(formatFavLine(st));
        line.font = Font.mediumSystemFont(11);
        line.textColor = st.isToday ? C.highlight : C.ink;
        line.lineLimit = 1;
        w.addSpacer(2);
      }
    }
  }

  w.addSpacer();

  // Footer: Favorite highlight (for Small/Medium) + sync timestamp
  const footer = w.addStack();
  footer.layoutHorizontally();
  footer.centerAlignContent();

  if (!isLarge && vm.favStatuses.length) {
    const primaryFav = vm.favStatuses.find(s => s.isToday) || vm.favStatuses.find(s => s.found) || vm.favStatuses[0];
    const favLink = footer.addStack();
    favLink.url = `${SITE_URL}/?maid=${encodeURIComponent(primaryFav.maid)}`;
    const favTxt = favLink.addText(
      isSmall
        ? (primaryFav.found
            ? (primaryFav.isToday ? `★${primaryFav.maid} 今日${primaryFav.shiftLabel}` : `★${primaryFav.maid} ${primaryFav.shortDate}${primaryFav.shiftLabel}`)
            : `★${primaryFav.maid} 無班`)
        : formatFavLine(primaryFav)
    );
    favTxt.font = Font.semiboldSystemFont(10);
    favTxt.textColor = C.highlight;
    favTxt.lineLimit = 1;
    footer.addSpacer(6);
  } else if (!isSmall) {
    const siteTag = footer.addText('沫芙班表手帳');
    siteTag.font = Font.systemFont(10);
    siteTag.textColor = C.soft;
    footer.addSpacer();
  }

  if (!isSmall) {
    if (!isLarge && vm.favStatuses.length) footer.addSpacer();
    const meta = footer.addText(fromCache ? `快取 · ${vm.todayParts.clockStr}` : `${vm.todayParts.clockStr} 更新`);
    meta.font = Font.systemFont(10);
    meta.textColor = C.soft;
  } else if (!vm.favStatuses.length) {
    footer.addSpacer();
    const meta = footer.addText(fromCache ? '離線快取' : vm.todayParts.clockStr);
    meta.font = Font.systemFont(10);
    meta.textColor = C.soft;
  }

  return w;
}

function buildErrorWidget(errMsg) {
  const C = getPalette();
  const w = new ListWidget();
  w.backgroundColor = C.bg;
  w.setPadding(14, 14, 14, 14);
  w.url = SITE_URL;
  const title = w.addText('MOFU 今日班表');
  title.font = Font.boldSystemFont(13);
  title.textColor = C.accent;
  w.addSpacer(6);
  const body = w.addText('暫時無法讀取班表，請稍後再試或點此開啟網頁。');
  body.font = Font.systemFont(12);
  body.textColor = C.ink;
  w.addSpacer(4);
  const detail = w.addText(String(errMsg || ''));
  detail.font = Font.systemFont(10);
  detail.textColor = C.soft;
  detail.lineLimit = 2;
  return w;
}

async function main() {
  const family = config.widgetFamily || 'medium';
  const todayParts = getTaiwanDateParts(0);
  const tomorrowParts = getTaiwanDateParts(1);
  let widget;
  try {
    const { payload, fromCache } = await loadLiveData(todayParts, tomorrowParts);
    const vm = buildViewModel(payload, args.widgetParameter, Date.now());
    widget = family === 'accessoryRectangular'
      ? buildLockScreenWidget(vm)
      : buildHomeWidget(vm, family, fromCache);
  } catch (err) {
    widget = buildErrorWidget(err && err.message ? err.message : err);
  }

  if (config.runsInWidget) {
    Script.setWidget(widget);
  } else {
    await widget.presentMedium();
  }
  Script.complete();
}

// Scriptable 執行環境一定有 Script 與 ListWidget；不能只用 module.exports 判斷
if (typeof Script !== 'undefined' && typeof ListWidget !== 'undefined') {
  await main();
}
