(() => {
  'use strict';

  const APP_VERSION = '2.5.2';
  const FAV_KEY = 'mofu-fav-maids-v1';
  const THEME_KEY = 'mofu-theme-v1';
  const BINGO_PREFIX = 'mofu-bingo-v1-';
  const TW_OFFSET_MS = 8 * 3600000;
  const weekdays = ['日', '一', '二', '三', '四', '五', '六'];
  const weekdaysJp = ['日', '月', '火', '水', '木', '金', '土'];
  const pad = n => String(n).padStart(2, '0');

  // [lightBg, lightBorder, darkBg, darkBorder, darkInk]
  const EVENT_PALETTE = {
    '粉色': ['#f7dce6', '#ca8fa8', '#462b36', '#a96b85', '#fbdbe7'],
    '奶茶': ['#f4e0d0', '#ba9077', '#433229', '#a57c64', '#f4dfd0'],
    '紫色': ['#e9dff5', '#aa92c7', '#372e47', '#8e75ad', '#eae0f7'],
    '黃色': ['#fff0c5', '#d3ae65', '#453a24', '#b08f4c', '#fae9be'],
    '綠色': ['#e2efdb', '#96b08a', '#2c3b29', '#77946b', '#deedd8'],
    '藍色': ['#dcecf7', '#88afc9', '#273845', '#6c93ad', '#d9ebf7']
  };

  const BUILTIN_RULES = [
    { scope: '平日', start: '', end: '', code: '早', begin: 840, finish: 1080, order: 10 },
    { scope: '平日', start: '', end: '', code: '晚', begin: 1080, finish: 1320, order: 30 },
    { scope: '假日', start: '', end: '', code: '早', begin: 720, finish: 960, order: 10 },
    { scope: '假日', start: '', end: '', code: '中', begin: 960, finish: 1200, order: 20 },
    { scope: '假日', start: '', end: '', code: '晚', begin: 1200, finish: 1440, order: 30 }
  ];

  // --- 台灣時區（UTC+8）日期時間工具 ---
  function getTaiwanNowParts(nowMs = Date.now()) {
    const tw = new Date(nowMs + TW_OFFSET_MS);
    const y = tw.getUTCFullYear();
    const m = tw.getUTCMonth();
    const d = tw.getUTCDate();
    return {
      year: y,
      month: m,
      day: d,
      dateStr: `${y}-${pad(m + 1)}-${pad(d)}`,
      monthKey: `${y}-${pad(m + 1)}`
    };
  }

  function getTaiwanDateStr(offsetDays = 0, nowMs = Date.now()) {
    const tw = new Date(nowMs + TW_OFFSET_MS + offsetDays * 86400000);
    return `${tw.getUTCFullYear()}-${pad(tw.getUTCMonth() + 1)}-${pad(tw.getUTCDate())}`;
  }

  function taiwanMinutesToEpochMs(dateStr, minutesFromMidnight) {
    const [y, m, d] = dateStr.split('-').map(Number);
    return Date.UTC(y, m - 1, d, 0, minutesFromMidnight) - TW_OFFSET_MS;
  }

  function formatDate(d) {
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  function parseDate(s) {
    const [y, m, d] = String(s).split('-').map(Number);
    return new Date(y, m - 1, d, 12);
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    }[c]));
  }

  function isWeekend(d) { return d.getDay() === 0 || d.getDay() === 6; }
  function isClosed(d) { return d.getDay() === 3; }
  function isHolidayMode(d, holidaysArr = data.holidays) { return isWeekend(d) || holidaysArr.includes(formatDate(d)); }
  function hasSpecialSchedule(d) {
    if (isClosed(d)) return false;
    const day = formatDate(d);
    const source = shiftRules === null ? BUILTIN_RULES : shiftRules;
    return source.some(r => r.scope === '特殊班制' && day >= r.start && day <= r.end);
  }
  function calendarDayType(d, holidaysArr = data.holidays) {
    if (isClosed(d)) return '公休';
    if (hasSpecialSchedule(d)) return '特殊班制';
    if (isWeekend(d)) return '週末';
    if (holidaysArr.includes(formatDate(d))) return '假日';
    return '平日';
  }

  function normalizeEventDate(value) {
    const v = String(value || '').trim().replace(/年|[./]/g, '-').replace(/月/g, '-').replace(/日/g, '');
    const m = /^(20\d\d)-(\d{1,2})-(\d{1,2})$/.exec(v);
    if (!m) return null;
    const y = Number(m[1]), mm = Number(m[2]), dd = Number(m[3]);
    const d = new Date(y, mm - 1, dd, 12);
    if (d.getFullYear() !== y || d.getMonth() !== mm - 1 || d.getDate() !== dd) return null;
    return formatDate(d);
  }

  function isTextKaomoji(icon) {
    const s = String(icon || '').trim();
    if (!s) return false;
    const stripped = s.replace(/[\uFE0E\uFE0F\u200D]/g, '');
    return [...stripped].length > 2 || /[()（）｀´ｴω＼／^_ˊˋ]/.test(stripped);
  }

  // --- 狀態 ---
  const initialTw = getTaiwanNowParts();
  let year = initialTw.year;
  let month = initialTw.month;
  let selected = initialTw.dateStr;
  let lastRenderedTodayStr = initialTw.dateStr;
  let selectedMaid = null;
  let currentTab = 'calendar';
  let syncSequence = 0;
  let homeSyncSequence = 0;
  let loadedMonth = '';
  let isLoadingSheet = false;
  let lastFocusSync = 0;
  let data = { maids: [], shifts: [], holidays: [] };
  let homeData = null;
  let homeDataMonth = '';
  let homeDataStatus = 'idle'; // 'idle' | 'loading' | 'loaded' | 'empty' | 'error'
  let events = [];
  let eventRequestCounter = 0;
  let shiftRules = null;
  let shiftRulesPromise = null;
  let maidProfiles = new Map();
  let maidProfileExactLower = new Map();
  let maidProfileCleanedMap = new Map();
  let maidProfilesPromise = null;

  let onlyFavs = false;
  let shiftFilter = 'ALL';
  let maidSort = 'shifts'; // 'shifts' = 依本月出勤, 'name' = 依名字
  let maidQuery = '';
  let onlyActiveMaids = false;
  let favMaids = loadFavMaids();
  let bingoMustFavs = new Set([...favMaids].slice(0, 9));
  let initialDeepLinkHandled = false;
  let pendingDeepLink = parseDeepLink();

  // --- 主題切換 ---
  function initTheme() {
    const current = document.documentElement.getAttribute('data-theme');
    if (current === 'dark' || current === 'light') {
      applyTheme(current);
      return;
    }
    let saved = null;
    try { saved = localStorage.getItem(THEME_KEY); } catch (e) {}
    const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    applyTheme(saved === 'dark' || saved === 'light' ? saved : (prefersDark ? 'dark' : 'light'));
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    const btn = document.getElementById('themeToggle');
    if (btn) btn.textContent = theme === 'dark' ? '☀️ 淺色' : '🌙 深色';
  }

  function toggleTheme() {
    const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem(THEME_KEY, next); } catch (e) {}
    applyTheme(next);
  }

  // --- 分享連結解析 ---
  function parseDeepLink() {
    const params = new URLSearchParams(location.search);
    const maid = (params.get('maid') || '').trim();
    const date = (params.get('date') || '').trim();
    if (/^20\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(date) && normalizeEventDate(date) === date) {
      const d = parseDate(date);
      year = d.getFullYear();
      month = d.getMonth();
      selected = date;
      return { type: 'date', value: date };
    }
    if (maid) return { type: 'maid', value: maid };
    return null;
  }

  async function copyShareLink(type, value, btnEl) {
    const url = new URL(location.href);
    url.search = '';
    url.searchParams.set(type, value);
    try {
      await navigator.clipboard.writeText(url.toString());
      if (btnEl) {
        const orig = btnEl.textContent;
        btnEl.textContent = '✓ 已複製連結';
        setTimeout(() => { btnEl.textContent = orig; }, 1600);
      }
    } catch (e) {
      prompt('複製下方分享連結：', url.toString());
    }
  }

  // --- 收藏女僕 ---
  function loadFavMaids() {
    try {
      const arr = JSON.parse(localStorage.getItem(FAV_KEY));
      if (Array.isArray(arr)) return new Set(arr.map(String));
    } catch (e) {}
    return new Set();
  }

  function saveFavMaids() {
    try { localStorage.setItem(FAV_KEY, JSON.stringify([...favMaids])); } catch (e) {}
  }

  function isFav(name) { return favMaids.has(name); }

  function toggleFav(name) {
    if (!name) return;
    if (favMaids.has(name)) {
      favMaids.delete(name);
      bingoMustFavs.delete(name);
    } else {
      favMaids.add(name);
      if (bingoMustFavs.size < 9 && !isMaidHidden(name)) bingoMustFavs.add(name);
    }
    if (!favMaids.size) onlyFavs = false;
    saveFavMaids();
    render();
  }

  function toggleFavFilter() { onlyFavs = !onlyFavs; render(); }
  function setShiftFilter(code) { shiftFilter = code; render(); }
  function setMaidSort(mode) { maidSort = mode; renderMaidCards(); }
  function toggleOnlyActiveMaids() { onlyActiveMaids = !onlyActiveMaids; renderMaidCards(); }

  // --- 班別規則 ---
  function padClock(minutes) { return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`; }

  function formatShiftTime(rule) {
    if (rule.finish <= 1440) return `${padClock(rule.begin)}–${padClock(rule.finish)}`;
    return `${padClock(rule.begin)}–翌日 ${padClock(rule.finish - 1440)}（${padClock(rule.finish)}）`;
  }

  function sortShiftRules(list) {
    const allHaveOrder = list.every(r => r.order !== null && r.order !== undefined);
    return [...list].sort((a, b) => {
      if (allHaveOrder && a.order !== b.order) return a.order - b.order;
      return a.begin - b.begin || a.finish - b.finish || a.code.localeCompare(b.code, 'zh-Hant');
    });
  }

  function getShiftRuleEntries(d, holidaysArr = data.holidays) {
    if (isClosed(d)) return [];
    const day = formatDate(d);
    const source = shiftRules === null ? BUILTIN_RULES : shiftRules;
    const special = source.filter(r => r.scope === '特殊班制' && day >= r.start && day <= r.end);
    const dated = source.filter(r => r.scope === '指定日期' && day >= r.start && day <= r.end);
    const byCode = new Map();
    if (special.length) {
      for (const r of dated) byCode.set(r.code, r);
      for (const r of special) byCode.set(r.code, r);
    } else {
      const base = isHolidayMode(d, holidaysArr) ? '假日' : '平日';
      for (const r of source.filter(x => x.scope === base || x.scope === '每日')) byCode.set(r.code, r);
      for (const r of dated) byCode.set(r.code, r);
    }
    return sortShiftRules([...byCode.values()]);
  }

  function getShiftDefs(d, shiftsArr = data.shifts, holidaysArr = data.holidays) {
    const defs = getShiftRuleEntries(d, holidaysArr).map(r => [r.code, formatShiftTime(r)]);
    const day = formatDate(d);
    if (!isClosed(d)) {
      for (const rec of shiftsArr) {
        if (rec.date === day && !defs.some(([code]) => code === rec.shift)) defs.push([rec.shift, '時間待確認']);
      }
    }
    return defs;
  }

  function shiftRank(date, code) {
    const rank = getShiftRuleEntries(parseDate(date)).findIndex(x => x.code === code);
    return rank < 0 ? 999 : rank;
  }

  // --- 女僕檔案與名字正規化 (/api/maids) ---
  function stripDecorativeChars(str) {
    return String(str || '')
      .normalize('NFKC')
      .replace(/[\s\p{P}\p{S}\p{Cf}\uFE0E\uFE0F\u200D]/gu, '')
      .toLowerCase();
  }

  function rebuildMaidProfileIndex() {
    maidProfileExactLower = new Map();
    maidProfileCleanedMap = new Map();
    for (const name of maidProfiles.keys()) {
      const lower = name.toLowerCase();
      if (!maidProfileExactLower.has(lower)) maidProfileExactLower.set(lower, name);
      const cleaned = stripDecorativeChars(name);
      if (!cleaned) continue;
      if (!maidProfileCleanedMap.has(cleaned)) {
        maidProfileCleanedMap.set(cleaned, name);
      } else if (maidProfileCleanedMap.get(cleaned) !== name) {
        maidProfileCleanedMap.set(cleaned, null);
      }
    }
  }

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

  function normalizeSearchText(str) {
    return String(str || '')
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[瀬歳亜凛暦歴]/g, c => CHAR_VARIANT_MAP[c] || c)
      .replace(/[\s\u3000]+/g, '');
  }

  function getMaidSearchTerms(name) {
    const profile = maidProfiles.get(name);
    const rawTerms = [name];
    if (profile?.animal) rawTerms.push(profile.animal);
    if (profile?.ig) rawTerms.push(profile.ig);
    if (Array.isArray(profile?.aliases)) rawTerms.push(...profile.aliases);
    for (const rec of data.shifts) {
      if (rec.maid === name && rec.rawMaid && rec.rawMaid !== name) rawTerms.push(rec.rawMaid);
    }
    const normalized = new Set();
    for (const t of rawTerms) {
      const nt = normalizeSearchText(t);
      if (nt) normalized.add(nt);
    }
    for (const group of MAID_ALIAS_GROUPS) {
      const normGroup = group.map(normalizeSearchText).filter(Boolean);
      const hit = normGroup.some(alias => [...normalized].some(term => term.includes(alias) || alias.includes(term)));
      if (hit) {
        for (const alias of normGroup) normalized.add(alias);
      }
    }
    return [...normalized];
  }

  function normalizeIgHandle(raw) {
    const v = String(raw || '').trim();
    if (!v) return '';
    const urlMatch = v.match(/instagram\.com\/([A-Za-z0-9._]{1,30})/i);
    if (urlMatch) return urlMatch[1];
    const atMatch = v.match(/@([A-Za-z0-9._]{1,30})/);
    if (atMatch) return atMatch[1];
    const handle = v.replace(/^@+/, '').trim();
    return /^[A-Za-z0-9._]{1,30}$/.test(handle) ? handle : '';
  }

  function normalizeMaidName(raw) {
    const text = String(raw || '').trim();
    if (!text || !maidProfiles.size) return text;
    if (maidProfiles.has(text)) return text;
    const lowerHit = maidProfileExactLower.get(text.toLowerCase());
    if (lowerHit) return lowerHit;
    const cleaned = stripDecorativeChars(text);
    if (cleaned) {
      const cleanedHit = maidProfileCleanedMap.get(cleaned);
      if (cleanedHit) return cleanedHit;
    }
    return text;
  }

  function migrateFavMaidsNormalization() {
    let changed = false;
    const nextFavs = new Set();
    for (const name of favMaids) {
      const norm = normalizeMaidName(name);
      if (norm !== name) changed = true;
      nextFavs.add(norm);
    }
    if (changed) {
      favMaids = nextFavs;
      const nextMust = new Set();
      for (const name of bingoMustFavs) {
        const norm = normalizeMaidName(name);
        if (favMaids.has(norm) && !isMaidHidden(norm) && nextMust.size < 9) nextMust.add(norm);
      }
      bingoMustFavs = nextMust;
      saveFavMaids();
    }
  }

  function reapplyMaidNormalization(dataset) {
    if (!dataset || !Array.isArray(dataset.shifts)) return;
    const seen = new Map();
    const deduped = [];
    for (const rec of dataset.shifts) {
      const raw = rec.rawMaid ?? rec.maid;
      const norm = normalizeMaidName(raw);
      const key = [rec.date, norm, rec.shift].join('|');
      const note = String(rec.note || '').trim();
      if (seen.has(key)) {
        const existing = seen.get(key);
        if (note && !existing.note) existing.note = note;
        else if (note && existing.note && !existing.note.split('／').includes(note)) {
          existing.note = `${existing.note}／${note}`;
        }
        continue;
      }
      const next = { ...rec, rawMaid: raw, maid: norm, note };
      seen.set(key, next);
      deduped.push(next);
    }
    dataset.shifts = deduped;
    dataset.maids = [...new Set(deduped.map(x => x.maid))];
  }

  function parseMaidProfilesCsv(raw) {
    const rows = parseCsv(raw);
    const map = new Map();
    if (!rows.length) return map;
    const headers = rows[0].map(x => String(x || '').replace(/[\s\uFEFF\u00a0]/g, '').toLowerCase());
    const col = names => headers.findIndex(h => names.includes(h));
    const cName = col(['女僕', '女仆', '女僕名稱', '姓名', '名字', 'maid', 'name']);
    const cAlias = col(['別名', '别名', '暱稱', '昵称', '其他名稱', 'alias', 'aliases', 'nickname']);
    const cAnimal = col(['獸設', '动物', '動物', '動物設定', 'animal', 'species']);
    const cIcon = col(['圖示', '图示', '表情', 'emoji', 'icon']);
    const cIg = col(['ig', 'instagram', '社群', '帳號', '账号']);
    const cStatus = col(['狀態', '状态', 'status']);
    if (cName < 0) return map;
    for (let i = 1; i < rows.length; i++) {
      const r = rows[i];
      const name = String(r[cName] || '').trim();
      if (!name) continue;
      const status = cStatus >= 0 ? String(r[cStatus] || '').trim().toLowerCase() : '';
      const hidden = ['畢業', '已畢業', '隐藏', '隱藏', 'hidden', 'inactive', 'graduated'].includes(status);
      const aliasRaw = cAlias >= 0 ? String(r[cAlias] || '').trim() : '';
      const aliases = aliasRaw ? aliasRaw.split(/[、,，/|｜\s]+/).map(s => s.trim()).filter(Boolean) : [];
      map.set(name, {
        name,
        aliases,
        animal: cAnimal >= 0 ? String(r[cAnimal] || '').trim() : '',
        icon: cIcon >= 0 ? String(r[cIcon] || '').trim() : '',
        ig: cIg >= 0 ? normalizeIgHandle(r[cIg]) : '',
        hidden
      });
    }
    return map;
  }

  async function syncMaidProfiles(force = false) {
    if (!force && maidProfilesPromise) return maidProfilesPromise;
    const endpoint = force ? '/api/maids?fresh=' + Date.now() : '/api/maids';
    maidProfilesPromise = (async () => {
      const res = await fetch(endpoint, { cache: force ? 'no-store' : 'default' });
      if (res.status === 204) {
        maidProfiles = new Map();
        rebuildMaidProfileIndex();
        return;
      }
      if (!res.ok) throw Error(`HTTP ${res.status}`);
      maidProfiles = parseMaidProfilesCsv(await res.text());
      rebuildMaidProfileIndex();
      migrateFavMaidsNormalization();
      reapplyMaidNormalization(data);
      if (homeData && homeData !== data) reapplyMaidNormalization(homeData);
      render();
    })().catch(err => {
      console.warn('女僕檔案讀取失敗（不影響班表顯示）：', err);
    }).finally(() => {
      maidProfilesPromise = null;
    });
    return maidProfilesPromise;
  }

  function getMaidIcon(name) {
    const p = maidProfiles.get(name);
    if (p && p.icon) return p.icon;
    return isFav(name) ? '♥' : '♡';
  }

  function isMaidHidden(name) {
    return !!maidProfiles.get(name)?.hidden;
  }

  // --- .ics 與 Google 日曆匯出（含開班前 1 小時提醒、跳班拆分） ---
  function icsEscape(str) {
    return String(str || '').replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
  }

  function asciiSlugHash(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(36);
  }

  function toIcsUtc(dateStr, minutesFromMidnight) {
    const utc = new Date(taiwanMinutesToEpochMs(dateStr, minutesFromMidnight));
    return `${utc.getUTCFullYear()}${pad(utc.getUTCMonth() + 1)}${pad(utc.getUTCDate())}T${pad(utc.getUTCHours())}${pad(utc.getUTCMinutes())}00Z`;
  }

  function nextDateYmd(dateStr) {
    const d = parseDate(dateStr);
    d.setDate(d.getDate() + 1);
    return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
  }

  function foldIcsLine(line) {
    const encoder = new TextEncoder();
    if (encoder.encode(line).length <= 75) return line;
    const chunks = [];
    let current = '';
    let currentBytes = 0;
    const limit = () => (chunks.length === 0 ? 75 : 74);
    for (const ch of line) {
      const chBytes = encoder.encode(ch).length;
      if (currentBytes + chBytes > limit() && current) {
        chunks.push(current);
        current = ch;
        currentBytes = chBytes;
      } else {
        current += ch;
        currentBytes += chBytes;
      }
    }
    if (current) chunks.push(current);
    return chunks.join('\r\n ');
  }

  function buildIcs(vevents) {
    const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      `PRODID:-//MOFU Maid Cafe//Schedule v${APP_VERSION}//ZH`,
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH'
    ];
    for (const ev of vevents) {
      lines.push('BEGIN:VEVENT');
      lines.push(`UID:${ev.uid}@mofu-schedule`);
      lines.push(`DTSTAMP:${stamp}`);
      if (ev.allDay) {
        lines.push(`DTSTART;VALUE=DATE:${ev.date.replace(/-/g, '')}`);
        lines.push(`DTEND;VALUE=DATE:${nextDateYmd(ev.date)}`);
      } else {
        lines.push(`DTSTART:${toIcsUtc(ev.date, ev.begin)}`);
        lines.push(`DTEND:${toIcsUtc(ev.date, ev.finish)}`);
        lines.push('BEGIN:VALARM');
        lines.push('TRIGGER:-PT60M');
        lines.push('ACTION:DISPLAY');
        lines.push(`DESCRIPTION:${icsEscape(ev.summary)} 即將於 1 小時後開始`);
        lines.push('END:VALARM');
      }
      lines.push(`SUMMARY:${icsEscape(ev.summary)}`);
      if (ev.description) lines.push(`DESCRIPTION:${icsEscape(ev.description)}`);
      lines.push('LOCATION:沫芙 MOFU 女僕咖啡廳');
      lines.push('END:VEVENT');
    }
    lines.push('END:VCALENDAR');
    return lines.map(foldIcsLine).join('\r\n') + '\r\n';
  }

  function downloadIcs(filename, vevents) {
    if (!vevents.length) return;
    const blob = new Blob([buildIcs(vevents)], { type: 'text/calendar;charset=utf-8' });
    const objectUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = objectUrl;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 5000);
  }

  function googleCalendarUrl(ev) {
    const dates = ev.allDay
      ? `${ev.date.replace(/-/g, '')}/${nextDateYmd(ev.date)}`
      : `${toIcsUtc(ev.date, ev.begin)}/${toIcsUtc(ev.date, ev.finish)}`;
    const u = new URL('https://calendar.google.com/calendar/render');
    u.searchParams.set('action', 'TEMPLATE');
    u.searchParams.set('text', ev.summary);
    u.searchParams.set('dates', dates);
    u.searchParams.set('details', ev.description || '');
    u.searchParams.set('location', '沫芙 MOFU 女僕咖啡廳');
    return u.toString();
  }

  function makeMaidDayEvents(maid, date, shiftCodes) {
    const rules = getShiftRuleEntries(parseDate(date));
    const unique = [...new Set(shiftCodes)].sort((a, b) => shiftRank(date, a) - shiftRank(date, b));
    const matched = unique
      .map(code => rules.find(r => r.code === code))
      .filter(Boolean)
      .sort((a, b) => a.begin - b.begin || a.finish - b.finish);
    const unmatched = unique.filter(code => !rules.some(r => r.code === code));
    const dayEvs = eventsOn(date);
    const evDesc = dayEvs.length ? '\n\n當日活動：\n' + dayEvs.map(e => `• ${e.name}`).join('\n') : '';
    const shiftNotes = [...new Set(
      data.shifts
        .filter(x => x.maid === maid && x.date === date && unique.includes(x.shift) && x.note)
        .map(x => x.note)
    )];
    const noteDesc = shiftNotes.length ? `\n備註：${shiftNotes.join('、')}` : '';
    const maidHash = asciiSlugHash(maid);
    const vevents = [];

    const blocks = [];
    for (const rule of matched) {
      const prev = blocks[blocks.length - 1];
      if (prev && rule.begin <= prev.finish) {
        prev.finish = Math.max(prev.finish, rule.finish);
        prev.rules.push(rule);
      } else {
        blocks.push({ begin: rule.begin, finish: rule.finish, rules: [rule] });
      }
    }

    blocks.forEach((block, idx) => {
      const codes = block.rules.map(r => r.code);
      const timeDesc = block.rules.map(r => `${r.code}班 ${formatShiftTime(r)}`).join('\n');
      vevents.push({
        uid: `${date}-${maidHash}-${idx}`,
        date,
        allDay: false,
        begin: block.begin,
        finish: block.finish,
        label: codes.join('+'),
        summary: `🎀 MOFU｜${maid}（${codes.join('+')}班）`,
        description: `女僕：${maid}\n班別：\n${timeDesc}${noteDesc}${evDesc}`
      });
    });

    if (unmatched.length) {
      const timeDesc = unmatched.map(code => `${code}班 時間待確認`).join('\n');
      vevents.push({
        uid: `${date}-${maidHash}-tbd`,
        date,
        allDay: true,
        label: unmatched.join('+'),
        summary: `🎀 MOFU｜${maid}（${unmatched.join('+')}班）`,
        description: `女僕：${maid}\n班別：\n${timeDesc}${noteDesc}${evDesc}`
      });
    }

    return vevents;
  }

  function makeDaySummaryEvent(dateStr) {
    const d = parseDate(dateStr);
    const defs = getShiftDefs(d);
    const shifts = getShifts(dateStr);
    const dayEvs = eventsOn(dateStr);
    const lines = [];
    if (dayEvs.length) {
      lines.push('【當日活動】');
      for (const e of dayEvs) lines.push(`• ${e.name}${e.note ? '：' + e.note : ''}`);
      lines.push('');
    }
    lines.push('【出勤名單】');
    for (const [key, time] of defs) {
      const names = shifts.filter(x => x.shift === key).map(x => x.note ? `${x.maid}（${x.note}）` : x.maid);
      lines.push(`${key}班 (${time})：${names.length ? names.join('、') : '尚未公布'}`);
    }
    const rules = getShiftRuleEntries(d);
    return rules.length
      ? { uid: `day-${dateStr}`, date: dateStr, allDay: false, begin: Math.min(...rules.map(r => r.begin)), finish: Math.max(...rules.map(r => r.finish)), summary: `🎀 MOFU 沫芙出勤表（${dateName(dateStr)}）`, description: lines.join('\n') }
      : { uid: `day-${dateStr}`, date: dateStr, allDay: true, summary: `🎀 MOFU 沫芙出勤表（${dateName(dateStr)}）`, description: lines.join('\n') };
  }

  function exportSingleShiftIcs(maid, dateStr) {
    const codes = data.shifts.filter(x => x.maid === maid && x.date === dateStr).map(x => x.shift);
    if (!codes.length) return;
    downloadIcs(`MOFU_${maid}_${dateStr}.ics`, makeMaidDayEvents(maid, dateStr, codes));
  }

  function exportMaidMonthIcs(maid) {
    const rows = data.shifts
      .filter(x => x.maid === maid && parseDate(x.date).getFullYear() === year && parseDate(x.date).getMonth() === month)
      .sort((a, b) => a.date.localeCompare(b.date));
    const grouped = new Map();
    for (const rec of rows) {
      if (!grouped.has(rec.date)) grouped.set(rec.date, []);
      grouped.get(rec.date).push(rec.shift);
    }
    const vevents = [...grouped].flatMap(([date, codes]) => makeMaidDayEvents(maid, date, codes));
    downloadIcs(`MOFU_${maid}_${year}-${pad(month + 1)}.ics`, vevents);
  }

  function exportDayIcs(dateStr) {
    if (isClosed(parseDate(dateStr))) return;
    downloadIcs(`MOFU_班表_${dateStr}.ics`, [makeDaySummaryEvent(dateStr)]);
  }

  function renderShiftRuleNote() {
    const el = document.getElementById('shiftRuleNote');
    if (!el) return;
    const source = shiftRules === null ? BUILTIN_RULES : shiftRules;
    const summarize = scope => sortShiftRules(source.filter(r => r.scope === scope || r.scope === '每日'))
      .map(r => `${r.code}班 ${formatShiftTime(r)}`)
      .join('、');
    const weekdayText = summarize('平日');
    const holidayText = summarize('假日');
    el.innerHTML = `${weekdayText ? `平日：${escapeHtml(weekdayText)}<br>` : ''}${holidayText ? `假日：${escapeHtml(holidayText)}<br>` : ''}每週三固定公休。`;
  }

  function parseShiftRulesCsv(raw) {
    const rows = parseCsv(raw);
    if (!rows.length) throw Error('班別規則分頁為空');
    const headers = rows[0].map(x => String(x || '').replace(/[\s\uFEFF\u00a0]/g, '').toLowerCase());
    const find = names => headers.findIndex(h => names.includes(h));
    const pos = {
      scope: find(['適用範圍', '適用類型', '類型', 'scope']),
      start: find(['開始日期', '起始日期', 'start']),
      end: find(['結束日期', '截止日期', 'end']),
      code: find(['班別', '班次', '代碼', 'shift']),
      begin: find(['開始時間', '上班時間', 'starttime']),
      finish: find(['結束時間', '下班時間', 'endtime']),
      order: find(['排序', '順序', 'order'])
    };
    if (['scope', 'code', 'begin', 'finish'].some(k => pos[k] < 0)) {
      throw Error('班別規則須含「適用範圍、班別、開始時間、結束時間」');
    }
    const parseTime = (v, row) => {
      const m = /^(\d{1,2}):(\d{2})$/.exec(String(v || '').trim());
      if (!m) throw Error(`班別規則第 ${row} 行時間需用 HH:MM`);
      const hh = +m[1], mm = +m[2];
      if (hh > 47 || mm > 59) throw Error(`班別規則第 ${row} 行時間超出範圍`);
      return hh * 60 + mm;
    };
    const parsed = [], unique = new Set();
    for (let i = 1; i < rows.length; i++) {
      const r = rows[i], get = k => pos[k] < 0 ? '' : String(r[pos[k]] || '').trim();
      if (!r.some(v => String(v || '').trim())) continue;
      let scope = get('scope');
      if (scope === '指定日期(取代)' || scope === '指定日期（取代）') scope = '特殊班制';
      const code = get('code'), startRaw = get('start'), endRaw = get('end');
      if (!['平日', '假日', '每日', '指定日期', '特殊班制'].includes(scope)) throw Error(`班別規則第 ${i + 1} 行適用範圍錯誤`);
      if (!code || code.length > 16 || /[+＋,]/.test(code)) throw Error(`班別規則第 ${i + 1} 行班別代碼錯誤`);
      const needsDates = scope === '指定日期' || scope === '特殊班制';
      const start = needsDates ? normalizeEventDate(startRaw) : '';
      const end = needsDates ? normalizeEventDate(endRaw || startRaw) : '';
      if (needsDates && (!start || !end || end < start)) throw Error(`班別規則第 ${i + 1} 行日期錯誤`);
      const begin = parseTime(get('begin'), i + 1), finish = parseTime(get('finish'), i + 1);
      if (finish <= begin) throw Error(`班別規則第 ${i + 1} 行結束時間必須晚於開始時間`);
      const orderText = get('order'), order = orderText ? Number(orderText) : null;
      if (order !== null && !Number.isFinite(order)) throw Error(`班別規則第 ${i + 1} 行排序需為數字`);
      const key = [scope, start, end, code].join('|');
      if (unique.has(key)) throw Error(`班別規則第 ${i + 1} 行重複定義：${code}`);
      unique.add(key);
      parsed.push({ scope, start, end, code, begin, finish, order });
    }
    if (!parsed.length) throw Error('班別規則沒有有效資料');
    return parsed;
  }

  async function syncShiftRules(force = false) {
    if (!force && shiftRulesPromise) return shiftRulesPromise;
    const endpoint = force ? '/api/shifts?fresh=' + Date.now() : '/api/shifts';
    shiftRulesPromise = (async () => {
      const response = await fetch(endpoint, { cache: force ? 'no-store' : 'default' });
      if (response.status === 204) { shiftRules = null; renderShiftRuleNote(); return; }
      if (!response.ok) throw Error(`HTTP ${response.status}：${(await response.text()).slice(0, 200)}`);
      shiftRules = parseShiftRulesCsv(await response.text());
      render();
    })().finally(() => { shiftRulesPromise = null; });
    return shiftRulesPromise;
  }

  function getShifts(dateStr, shiftsArr = data.shifts) { return shiftsArr.filter(x => x.date === dateStr); }
  function dateName(dateStr) { const d = parseDate(dateStr); return `${d.getMonth() + 1}月${d.getDate()}日（週${weekdays[d.getDay()]}）`; }

  function setTab(tab) {
    closeAllModals();
    currentTab = ['calendar', 'maids', 'bingo'].includes(tab) ? tab : 'calendar';
    render();
  }

  function moveMonth(offset) {
    closeAllModals();
    const d = new Date(year, month + offset, 1);
    year = d.getFullYear();
    month = d.getMonth();
    selected = formatDate(new Date(year, month, 1));
    shiftFilter = 'ALL';
    render();
    syncSheet();
  }

  function goToday() {
    closeAllModals();
    const twNow = getTaiwanNowParts();
    year = twNow.year;
    month = twNow.month;
    selected = twNow.dateStr;
    shiftFilter = 'ALL';
    render();
    syncSheet();
  }

  function chooseDate(dateStr) {
    if (!normalizeEventDate(dateStr)) return;
    const d = parseDate(dateStr);
    const oldMonth = `${year}-${pad(month + 1)}`;
    const nextMonth = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
    year = d.getFullYear();
    month = d.getMonth();
    selected = dateStr;
    if (oldMonth !== nextMonth) {
      isLoadingSheet = true;
      render();
      openModal('dateModal');
      syncSheet();
    } else {
      render();
      openModal('dateModal');
    }
  }

  function selectMaid(name) {
    selectedMaid = name;
    render();
    openModal('maidModal');
  }

  function openCountdownMaid(name, targetMonthKey) {
    const activeKey = `${year}-${pad(month + 1)}`;
    if (targetMonthKey && targetMonthKey !== activeKey) {
      const [y, m] = targetMonthKey.split('-').map(Number);
      year = y;
      month = m - 1;
      shiftFilter = 'ALL';
      if (homeData && homeDataMonth === targetMonthKey) {
        data = homeData;
        loadedMonth = targetMonthKey;
        isLoadingSheet = false;
      } else {
        syncSheet();
      }
    }
    selectMaid(name);
  }

  function openModal(id) {
    closeAllModals();
    const dialog = document.getElementById(id);
    if (dialog && !dialog.open) dialog.showModal();
  }

  function closeModal(id) {
    const dialog = document.getElementById(id);
    if (dialog?.open) dialog.close();
  }

  function closeAllModals() {
    closeModal('dateModal');
    closeModal('maidModal');
    closeModal('cardModal');
    closeModal('widgetModal');
  }

  let widgetScriptTemplate = null;
  let widgetPlatform = /android/i.test(navigator.userAgent || '') ? 'android' : 'ios';
  let widgetTheme = 'auto';

  function setWidgetStatus(msg) {
    const el = document.getElementById('widgetActionStatus');
    if (el) el.textContent = msg;
  }

  function setAndroidWidgetStatus(msg) {
    const el = document.getElementById('widgetAndroidStatus');
    if (el) el.textContent = msg;
  }

  function setWidgetPlatform(platform) {
    widgetPlatform = platform === 'android' ? 'android' : 'ios';
    const tabIos = document.getElementById('widgetTabIos');
    const tabAnd = document.getElementById('widgetTabAndroid');
    const panelIos = document.getElementById('widgetPanelIos');
    const panelAnd = document.getElementById('widgetPanelAndroid');
    const isAnd = widgetPlatform === 'android';
    if (tabIos) {
      tabIos.classList.toggle('active', !isAnd);
      tabIos.setAttribute('aria-selected', String(!isAnd));
    }
    if (tabAnd) {
      tabAnd.classList.toggle('active', isAnd);
      tabAnd.setAttribute('aria-selected', String(isAnd));
    }
    if (panelIos) panelIos.classList.toggle('hidden', isAnd);
    if (panelAnd) panelAnd.classList.toggle('hidden', !isAnd);
    if (isAnd) updateAndroidWidgetUrl();
  }

  function setWidgetTheme(theme) {
    widgetTheme = ['light', 'dark'].includes(theme) ? theme : 'auto';
    document.querySelectorAll('#widgetPanelAndroid [data-wtheme]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.wtheme === widgetTheme);
    });
    updateAndroidWidgetUrl();
  }

  function buildAndroidWidgetUrl() {
    const origin = location.origin && location.origin !== 'null'
      ? location.origin
      : 'https://mofumaidcafe-unimade.com';
    const url = new URL('/widget', origin);
    const favs = parseWidgetFavInput();
    if (favs.length) url.searchParams.set('fav', favs.join(','));
    if (widgetTheme === 'light' || widgetTheme === 'dark') {
      url.searchParams.set('theme', widgetTheme);
    }
    return url.toString();
  }

  function updateAndroidWidgetUrl() {
    const fullUrl = buildAndroidWidgetUrl();
    const input = document.getElementById('widgetAndroidUrl');
    if (input) input.value = fullUrl;
    const preview = document.getElementById('widgetPreviewLink');
    if (preview) preview.href = fullUrl;
  }

  async function copyAndroidWidgetUrl(btnEl) {
    const fullUrl = buildAndroidWidgetUrl();
    try {
      await navigator.clipboard.writeText(fullUrl);
      if (btnEl) {
        const orig = btnEl.textContent;
        btnEl.textContent = '✓ 已複製網址';
        setTimeout(() => { btnEl.textContent = orig; }, 1800);
      }
      setAndroidWidgetStatus('已複製小工具網址，請到桌面小工具 App 貼上即可。');
    } catch (err) {
      const input = document.getElementById('widgetAndroidUrl');
      if (input) {
        input.focus();
        input.select();
      }
      setAndroidWidgetStatus('請長按上方網址框手動複製。');
    }
  }

  function openWidgetModal() {
    const input = document.getElementById('widgetFavInput');
    if (input) {
      input.value = [...favMaids].filter(name => !isMaidHidden(name)).join(',');
    }
    setWidgetStatus('');
    setAndroidWidgetStatus('');
    setWidgetTheme(widgetTheme);
    setWidgetPlatform(widgetPlatform);
    updateAndroidWidgetUrl();
    openModal('widgetModal');
  }

  function parseWidgetFavInput() {
    const input = document.getElementById('widgetFavInput');
    const raw = input ? String(input.value || '').trim() : '';
    if (!raw) return [];
    const seen = new Set();
    const out = [];
    for (const part of raw.split(/[、,，\n/|｜]+/)) {
      const name = normalizeMaidName(part.trim());
      if (name && !seen.has(name)) {
        seen.add(name);
        out.push(name);
      }
    }
    return out;
  }

  async function buildCustomizedWidgetScript() {
    if (!widgetScriptTemplate) {
      const res = await fetch(`/mofu-widget.js?v=${APP_VERSION}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      widgetScriptTemplate = await res.text();
    }
    const favs = parseWidgetFavInput();
    return widgetScriptTemplate.replace(
      'const DEFAULT_FAVS = [];',
      `const DEFAULT_FAVS = ${JSON.stringify(favs)};`
    );
  }

  async function downloadScriptableBundle() {
    setWidgetStatus('正在準備 .scriptable 檔案…');
    try {
      const scriptWithHeader = await buildCustomizedWidgetScript();
      const scriptBody = scriptWithHeader.replace(
        /^\/\/ Variables used by Scriptable\.\n\/\/ These must be at the very top of the file\. Do not edit\.\n\/\/ icon-color:[^\n]*\n/,
        ''
      );
      const bundle = {
        always_run_in_app: false,
        icon: { color: 'brown', glyph: 'calendar-alt' },
        name: 'MOFU 今日班表',
        script: scriptBody,
        share_sheet_inputs: []
      };
      const blob = new Blob([JSON.stringify(bundle, null, 2) + '\n'], { type: 'application/octet-stream' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'MOFU-Widget.scriptable';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      const favs = parseWidgetFavInput();
      setWidgetStatus(
        favs.length
          ? `已下載 MOFU-Widget.scriptable（已內建追蹤：${favs.join('、')}）`
          : '已下載 MOFU-Widget.scriptable，在「檔案」或 Safari 下載項目點開即可匯入 Scriptable'
      );
    } catch (err) {
      setWidgetStatus('下載失敗，請改點「原始檔案」或「複製腳本程式碼」');
    }
  }

  async function copyScriptableCode(btnEl) {
    setWidgetStatus('正在準備腳本程式碼…');
    try {
      const code = await buildCustomizedWidgetScript();
      await navigator.clipboard.writeText(code);
      if (btnEl) {
        const orig = btnEl.textContent;
        btnEl.textContent = '✓ 已複製程式碼';
        setTimeout(() => { btnEl.textContent = orig; }, 1800);
      }
      const favs = parseWidgetFavInput();
      setWidgetStatus(
        favs.length
          ? `已複製程式碼（已內建追蹤：${favs.join('、')}），請到 Scriptable 點右上角 + 貼上`
          : '已複製程式碼，請開啟 Scriptable 點右上角 + 建立新腳本並貼上'
      );
    } catch (err) {
      setWidgetStatus('無法自動複製，請改點「下載 .scriptable 檔」或「原始檔案」');
    }
  }

  function openCardGenerator(maid) {
    if (!maid || !globalThis.MofuCardGenerator) return;
    const profile = maidProfiles.get(maid);
    const rows = data.shifts
      .filter(x => x.maid === maid && parseDate(x.date).getFullYear() === year && parseDate(x.date).getMonth() === month)
      .sort((a, b) => a.date.localeCompare(b.date) || shiftRank(a.date, a.shift) - shiftRank(b.date, b.shift));

    const grouped = new Map();
    for (const rec of rows) {
      if (!grouped.has(rec.date)) grouped.set(rec.date, []);
      grouped.get(rec.date).push(rec.shift);
    }

    const formatCompactClock = mins => padClock(mins >= 1440 && mins > 1440 ? mins - 1440 : mins);

    const shiftsByDate = [...grouped].map(([date, shiftNames]) => {
      const d = parseDate(date);
      const defs = getShiftDefs(d);
      const rules = getShiftRuleEntries(d);
      const unique = [...new Set(shiftNames)].sort((a, b) => shiftRank(date, a) - shiftRank(date, b));
      const times = unique.map(code => defs.find(y => y[0] === code)?.[1] || '時間待確認');

      // 合併相鄰時段為精簡區間（例：14:00~22:00、20:00~24:00、22:00~01:00）
      const matchedRules = unique
        .map(code => rules.find(r => r.code === code))
        .filter(Boolean)
        .sort((a, b) => a.begin - b.begin || a.finish - b.finish);
      const blocks = [];
      for (const r of matchedRules) {
        const prev = blocks[blocks.length - 1];
        if (prev && r.begin <= prev.finish) {
          prev.finish = Math.max(prev.finish, r.finish);
        } else {
          blocks.push({ begin: r.begin, finish: r.finish });
        }
      }
      const compactTimeText = blocks.length
        ? blocks.map(b => `${padClock(b.begin)}~${formatCompactClock(b.finish)}`).join(' / ')
        : times.join('、');

      return {
        date,
        dayNum: d.getDate(),
        dow: d.getDay(),
        weekday: weekdays[d.getDay()],
        weekdayJp: weekdaysJp[d.getDay()],
        shiftCodes: unique,
        shiftLabel: unique.join('+'),
        timesText: times.join('、'),
        compactTimeText,
        events: eventsOn(date).map(e => ({ name: e.name, color: e.color }))
      };
    });

    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const allDaysInMonth = [];
    for (let dayNum = 1; dayNum <= daysInMonth; dayNum++) {
      const d = new Date(year, month, dayNum, 12);
      const dateStr = formatDate(d);
      const closed = isClosed(d);
      const codes = closed
        ? []
        : [...new Set(grouped.get(dateStr) || [])].sort((a, b) => shiftRank(dateStr, a) - shiftRank(dateStr, b));
      allDaysInMonth.push({
        date: dateStr,
        dayNum,
        dow: d.getDay(),
        weekday: weekdays[d.getDay()],
        weekdayJp: weekdaysJp[d.getDay()],
        closed,
        isHoliday: isHolidayMode(d),
        shiftCodes: codes,
        events: eventsOn(dateStr).map(e => ({ name: e.name, color: e.color }))
      });
    }

    const source = shiftRules === null ? BUILTIN_RULES : shiftRules;
    const summarize = scope => source
      .filter(r => r.scope === scope || r.scope === '每日')
      .sort((a, b) => a.order - b.order || a.begin - b.begin)
      .map(r => `${r.code}${formatShiftTime(r)}`)
      .join(' ');
    const ruleSummary = [];
    const wd = summarize('平日');
    const hd = summarize('假日');
    if (wd) ruleSummary.push(`平日：${wd}`);
    if (hd) ruleSummary.push(`假日：${hd}`);

    const shareUrl = `https://mofumaidcafe-unimade.com/?maid=${encodeURIComponent(maid)}`;
    closeAllModals();
    globalThis.MofuCardGenerator.open({
      maid,
      year,
      month,
      todayStr: getTaiwanDateStr(0),
      icon: getMaidIcon(maid),
      animal: profile?.animal || '',
      ig: profile?.ig || '',
      shiftsByDate,
      allDaysInMonth,
      ruleSummary,
      shareUrl
    });
  }

  function eventPaletteStyle(colorName, prefix = '--ev') {
    const pal = EVENT_PALETTE[colorName] || EVENT_PALETTE['粉色'];
    return `${prefix}-bg:${pal[0]};${prefix}-border:${pal[1]};${prefix}-bg-dark:${pal[2]};${prefix}-border-dark:${pal[3]};${prefix}-ink-dark:${pal[4]}`;
  }

  function render() {
    ['calendar', 'maids', 'bingo'].forEach(tab => {
      const pageEl = document.getElementById(tab + 'Page');
      const tabBtn = document.getElementById('tab' + tab[0].toUpperCase() + tab.slice(1));
      const isCurrent = currentTab === tab;
      if (pageEl) pageEl.classList.toggle('hidden', !isCurrent);
      if (tabBtn) {
        tabBtn.classList.toggle('active', isCurrent);
        tabBtn.setAttribute('aria-selected', String(isCurrent));
      }
    });
    const monthLabel = document.getElementById('monthLabel');
    if (monthLabel) monthLabel.textContent = `${year} 年 ${month + 1} 月`;
    renderCountdown();
    renderQuickTodayTomorrow();
    renderMonthEventsStrip();
    renderFilterBar();
    renderCalendar();
    renderDayDetail();
    renderMaidCards();
    renderBingo();
    renderShiftRuleNote();
  }

  // --- 推活倒數（統一使用台灣時間 UTC+8） ---
  function renderCountdown() {
    const box = document.getElementById('countdownBox');
    if (!box) return;
    const todayStr = getTaiwanDateStr(0);
    const currentMonthKey = todayStr.slice(0, 7);
    if (!favMaids.size || !homeData || homeDataMonth !== currentMonthKey) {
      box.innerHTML = '';
      return;
    }
    const nowMs = Date.now();
    const upcoming = [];
    for (const rec of homeData.shifts) {
      if (!isFav(rec.maid) || rec.date < todayStr) continue;
      const d = parseDate(rec.date);
      if (isClosed(d)) continue;
      const rules = getShiftRuleEntries(d, homeData.holidays);
      const r = rules.find(x => x.code === rec.shift);
      const beginMin = r ? r.begin : 720;
      const finishMin = r ? r.finish : 1440;
      const startMs = taiwanMinutesToEpochMs(rec.date, beginMin);
      const endMs = taiwanMinutesToEpochMs(rec.date, finishMin);
      if (endMs > nowMs) upcoming.push({ rec, startMs, endMs, timeStr: r ? formatShiftTime(r) : '' });
    }
    if (!upcoming.length) {
      box.innerHTML = `<div class="countdown-banner"><span>★ 本月尚無已收藏女僕的後續排班</span><button type="button" class="small" data-action="set-tab" data-tab="maids">管理收藏</button></div>`;
      return;
    }
    upcoming.sort((a, b) => a.startMs - b.startMs);
    const next = upcoming[0];
    const icon = getMaidIcon(next.rec.maid);
    let msg = '';
    if (nowMs >= next.startMs && nowMs <= next.endMs) {
      msg = `<strong>${escapeHtml(icon)} ${escapeHtml(next.rec.maid)} 現在正在店裡！</strong>（${escapeHtml(next.rec.shift)}班 ${escapeHtml(next.timeStr)}）`;
    } else {
      const diffMs = next.startMs - nowMs;
      const totalMin = Math.ceil(diffMs / 60000);
      const days = Math.floor(totalMin / 1440);
      const hrs = Math.floor((totalMin % 1440) / 60);
      const mins = totalMin % 60;
      const parts = [];
      if (days) parts.push(`${days} 天`);
      if (hrs) parts.push(`${hrs} 小時`);
      if (!days && mins) parts.push(`${mins} 分鐘`);
      msg = `距離下次見到 <strong>${escapeHtml(icon)} ${escapeHtml(next.rec.maid)}</strong> 還有 <strong>${parts.join(' ') || '不到 1 分鐘'}</strong>（${dateName(next.rec.date)} ${escapeHtml(next.rec.shift)}班）`;
    }
    box.innerHTML = `<div class="countdown-banner"><span>${msg}</span><button type="button" class="small" data-action="open-countdown-maid" data-maid="${escapeHtml(next.rec.maid)}" data-month="${escapeHtml(homeDataMonth)}">查看班表</button></div>`;
  }

  // --- 今日 / 明日出勤快捷 ---
  function renderQuickTodayTomorrow() {
    const box = document.getElementById('quickTodayBox');
    if (!box) return;
    const todayStr = getTaiwanDateStr(0);
    const tomorrowStr = getTaiwanDateStr(1);
    const currentMonthKey = todayStr.slice(0, 7);
    const todayObj = parseDate(todayStr);
    const tomorrowObj = parseDate(tomorrowStr);
    const src = (homeDataMonth === currentMonthKey && homeData)
      ? homeData
      : (loadedMonth === currentMonthKey && !isLoadingSheet ? data : null);

    const buildCard = (label, dObj, dStr) => {
      const closed = isClosed(dObj);
      const evs = eventsOn(dStr);
      let body = '';
      if (closed) {
        body = evs.length
          ? '<div class="muted hint">☁ 週三固定公休（活動週期間）</div>'
          : '<div class="muted hint">☁ 週三固定公休</div>';
      } else if (!dStr.startsWith(currentMonthKey)) {
        body = '<div class="muted hint">跨月日期，點此切換查看</div>';
      } else if (homeDataMonth === currentMonthKey && homeDataStatus === 'empty') {
        body = '<div class="muted hint">本月尚未公布班表</div>';
      } else if (homeDataMonth === currentMonthKey && homeDataStatus === 'error') {
        body = '<div class="muted hint">當月班表讀取失敗</div>';
      } else if (!src) {
        body = '<div class="muted hint">↻ 正在讀取班表…</div>';
      } else {
        const defs = getShiftDefs(dObj, src.shifts, src.holidays);
        const shifts = getShifts(dStr, src.shifts);
        if (!shifts.length) {
          body = '<div class="muted hint">尚無已登錄班表</div>';
        } else {
          body = defs.map(([code]) => {
            const recs = shifts.filter(x => x.shift === code)
              .sort((a, b) => (isFav(b.maid) ? 1 : 0) - (isFav(a.maid) ? 1 : 0));
            if (!recs.length) return '';
            const chips = recs.map(r => `<span class="tag ${isFav(r.maid) ? 'fav' : ''}">${isFav(r.maid) ? '★ ' : ''}${escapeHtml(r.maid)}${r.note ? `<span class="chip-note">· ${escapeHtml(r.note)}</span>` : ''}</span>`).join('');
            return `<div class="quick-shift-line"><span class="quick-shift-code">${escapeHtml(code)}班</span><div class="mini-tags">${chips}</div></div>`;
          }).filter(Boolean).join('');
        }
      }
      const evLine = evs.length
        ? `<div class="mini-tags">${evs.map(e => `<span class="event-label" style="${eventPaletteStyle(e.color)}">✦ ${escapeHtml(e.name)}</span>`).join('')}</div>`
        : '';
      return `
        <button type="button" class="quick-card" data-action="choose-date" data-date="${escapeHtml(dStr)}">
          <div class="quick-head">
            <strong>${label} · ${dateName(dStr)}</strong>
            <span class="date-pill">${calendarDayType(dObj, src ? src.holidays : [])}</span>
          </div>
          ${evLine}
          ${body}
        </button>
      `;
    };
    box.innerHTML = buildCard('🐾 今日出勤', todayObj, todayStr) + buildCard('✨ 明日出勤', tomorrowObj, tomorrowStr);
  }

  // --- 本月活動快覽列 ---
  function renderMonthEventsStrip() {
    const el = document.getElementById('monthEventsStrip');
    if (!el) return;
    const mStart = `${year}-${pad(month + 1)}-01`;
    const mEnd = `${year}-${pad(month + 1)}-${pad(new Date(year, month + 1, 0).getDate())}`;
    const list = events.filter(e => e.start <= mEnd && e.end >= mStart);
    if (!list.length) { el.innerHTML = ''; return; }
    el.innerHTML = list.map(e => {
      const jumpDate = e.start < mStart ? mStart : e.start;
      const range = e.start === e.end ? e.start.slice(5) : `${e.start.slice(5)}～${e.end.slice(5)}`;
      return `<button type="button" class="event-pill-btn" style="${eventPaletteStyle(e.color)}" data-action="choose-date" data-date="${escapeHtml(jumpDate)}">🎀 ${escapeHtml(e.name)}（${range}）</button>`;
    }).join('');
  }

  // --- 班別與收藏篩選列 ---
  function renderFilterBar() {
    const bar = document.getElementById('filterBar');
    if (!bar) return;
    const codes = new Set(['早', '中', '晚']);
    for (const s of data.shifts) codes.add(s.shift);
    const sortedCodes = [...codes].sort((a, b) => {
      const order = { '早': 1, '中': 2, '晚': 3 };
      return (order[a] || 99) - (order[b] || 99) || a.localeCompare(b, 'zh-Hant');
    });
    const btns = [
      `<button type="button" class="small ${shiftFilter === 'ALL' ? 'active' : ''}" data-action="set-shift-filter" data-shift="ALL">全部班別</button>`,
      ...sortedCodes.map(c => `<button type="button" class="small ${shiftFilter === c ? 'active' : ''}" data-action="set-shift-filter" data-shift="${escapeHtml(c)}">${escapeHtml(c)}班</button>`)
    ];
    if (favMaids.size) {
      btns.push(`<button type="button" class="small ${onlyFavs ? 'fav-active' : ''}" data-action="toggle-fav-filter">${onlyFavs ? `★ 只看收藏（${favMaids.size}）` : `☆ 只看收藏（${favMaids.size}）`}</button>`);
    }
    bar.innerHTML = btns.join('');
  }

  function eventsOn(date) { return events.filter(e => e.start <= date && date <= e.end); }

  function parseEventCsv(raw) {
    const rows = parseCsv(raw);
    if (!rows.length) return [];
    const names = rows[0].map(x => String(x || '').replace(/[\s\uFEFF\u00a0]/g, '').toLowerCase());
    const col = aliases => names.findIndex(n => aliases.includes(n));
    const title = col(['活動名稱', '活動', '名稱', 'title']);
    const start = col(['開始日期', '開始', '起始日期', 'start']);
    const end = col(['結束日期', '結束', '截止日期', 'end']);
    const color = col(['顏色', '標記顏色', 'color']);
    const note = col(['備註', '內容', '說明', 'note']);
    if (title < 0 || start < 0) throw Error('活動分頁需含「活動名稱」與「開始日期」');
    const output = [];
    for (let i = 1; i < rows.length; i++) {
      const r = rows[i];
      const name = String(r[title] || '').trim();
      if (!name) continue;
      const a = normalizeEventDate(r[start]);
      const b = normalizeEventDate(end >= 0 && String(r[end] || '').trim() ? r[end] : r[start]);
      if (!a || !b || b < a) throw Error(`活動分頁第 ${i + 1} 行日期無效`);
      const theme = String(color >= 0 ? r[color] || '' : '').trim();
      output.push({ name, start: a, end: b, color: EVENT_PALETTE[theme] ? theme : '粉色', note: String(note >= 0 ? r[note] || '' : '').trim() });
    }
    return output;
  }

  function updateEventStatus(message) {
    const el = document.getElementById('eventStatus');
    if (el) el.textContent = message;
  }

  async function syncEvents(force = false) {
    const id = ++eventRequestCounter;
    updateEventStatus('活動同步中…');
    try {
      const res = await fetch(force ? '/api/events?fresh=' + Date.now() : '/api/events', { cache: force ? 'no-store' : 'default' });
      if (id !== eventRequestCounter) return;
      if (res.status === 204) { events = []; updateEventStatus('活動未啟用'); render(); return; }
      if (!res.ok) throw Error(`HTTP ${res.status}`);
      const parsed = parseEventCsv(await res.text());
      if (id !== eventRequestCounter) return;
      events = parsed;
      const offlineSuffix = res.headers.get('X-MOFU-Offline-Cache') === '1' ? '（離線）' : '';
      updateEventStatus((parsed.length ? `活動 ${parsed.length} 筆` : '尚無活動') + offlineSuffix);
      render();
    } catch (err) {
      if (id !== eventRequestCounter) return;
      updateEventStatus('活動讀取失敗');
    }
  }

  function renderDayEvents() {
    const target = document.getElementById('dayEvents');
    const items = eventsOn(selected);
    target.innerHTML = items.length
      ? `<section class="event-section"><h3>✦ 當日活動</h3>${items.map(e => `<div class="event-entry" style="--entry-accent:${EVENT_PALETTE[e.color][1]}"><strong>🎀 ${escapeHtml(e.name)}</strong><small>${e.start === e.end ? e.start : `${e.start} ～ ${e.end}`}</small>${e.note ? `<p>${escapeHtml(e.note)}</p>` : ''}</div>`).join('')}</section>`
      : '';
  }

  function renderCalendar() {
    const first = new Date(year, month, 1);
    const startOffset = first.getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const totalCells = Math.ceil((startOffset + daysInMonth) / 7) * 7;
    const cells = [];
    for (let i = 0; i < totalCells; i++) {
      const d = new Date(year, month, 1 + i - startOffset);
      const s = formatDate(d);
      const isOutMonth = d.getMonth() !== month;
      const allShifts = getShifts(s);
      const filteredShifts = shiftFilter === 'ALL' ? allShifts : allShifts.filter(x => x.shift === shiftFilter);
      const dayEvents = eventsOn(s);
      let names = [...new Set(filteredShifts.map(x => x.maid))];
      if (onlyFavs) names = names.filter(n => isFav(n));
      names.sort((a, b) => (isFav(b) ? 1 : 0) - (isFav(a) ? 1 : 0));
      let tags = '';
      if (isClosed(d)) {
        tags = dayEvents.length
          ? '<span class="tag neutral">固定公休（活動週）</span>'
          : '<span class="tag neutral">固定公休</span>';
      } else if (isOutMonth) {
        tags = '<span class="tag neutral">點此看該月</span>';
      } else if (names.length) {
        tags = names.slice(0, 3).map((n, idx) => {
          const fav = isFav(n);
          return `<span class="tag ${fav ? 'fav' : (idx % 2 ? 'alt' : '')}">${fav ? '★ ' : ''}${escapeHtml(n)}</span>`;
        }).join('');
        if (names.length > 3) tags += `<span class="tag neutral">＋${names.length - 3} 位</span>`;
      } else {
        const emptyLabel = allShifts.length ? (onlyFavs ? '無收藏出勤' : `無${shiftFilter}班`) : '尚無班表';
        tags = `<span class="tag neutral">${escapeHtml(emptyLabel)}</span>`;
      }
      const pillText = isOutMonth
        ? (isClosed(d) ? '公休' : (isWeekend(d) ? '週末' : `${d.getMonth() + 1}月`))
        : calendarDayType(d);
      cells.push(`
        <button type="button" class="day ${dayEvents.length ? 'has-event' : ''} ${isOutMonth ? 'out' : ''} ${isClosed(d) ? 'closed' : ''} ${s === selected ? 'selected' : ''}" style="${dayEvents.length ? eventPaletteStyle(dayEvents[0].color, '--event') : ''}" data-action="choose-date" data-date="${escapeHtml(s)}">
          <div class="daynum">${d.getDate()}</div>
          <div class="date-pill">${escapeHtml(pillText)}</div>
          ${dayEvents.slice(0, 2).map(e => `<span class="event-label" title="${escapeHtml(e.name)}">✦ ${escapeHtml(e.name)}</span>`).join('')}
          ${dayEvents.length > 2 ? `<span class="event-label">另有 ${dayEvents.length - 2} 項活動</span>` : ''}
          <div class="mini-tags">${tags}</div>
        </button>
      `);
    }
    document.getElementById('calendar').innerHTML = cells.join('');
  }

  function renderDayDetail() {
    const d = parseDate(selected);
    const defs = getShiftDefs(d);
    const shifts = getShifts(selected);
    renderDayEvents();
    document.getElementById('dateTitle').textContent = `${dateName(selected)} · 出勤名單`;
    document.getElementById('dateType').textContent = isClosed(d)
      ? '週三固定公休'
      : (hasSpecialSchedule(d) ? '特殊班制' : (isHolidayMode(d) ? '假日班制' : '平日班制'));

    const actions = document.getElementById('dayModalActions');
    const btns = [`<button type="button" class="small" data-action="copy-share-link" data-share-type="date" data-share-value="${escapeHtml(selected)}">🔗 複製分享連結</button>`];
    if (!isClosed(d) && !isLoadingSheet && (shifts.length || eventsOn(selected).length)) {
      const gcal = googleCalendarUrl(makeDaySummaryEvent(selected));
      btns.push(`<button type="button" class="small" data-action="export-day-ics" data-date="${escapeHtml(selected)}">📅 下載 .ics</button>`);
      btns.push(`<a class="btn-link small" href="${escapeHtml(gcal)}" target="_blank" rel="noopener noreferrer">🗓️ Google 日曆</a>`);
    }
    actions.innerHTML = btns.join('');

    if (isClosed(d)) {
      document.getElementById('dayDetail').innerHTML = '<div class="empty">☁ 今天是固定公休日，女僕們也要好好休息 ♡</div>';
      return;
    }
    if (isLoadingSheet) {
      document.getElementById('dayDetail').innerHTML = '<div class="empty">↻ 正在讀取當月班表…</div>';
      return;
    }
    document.getElementById('dayDetail').innerHTML = defs.map(([key, time]) => {
      const recs = shifts.filter(x => x.shift === key)
        .sort((a, b) => (isFav(b.maid) ? 1 : 0) - (isFav(a.maid) ? 1 : 0));
      return `
        <div class="shift-row">
          <div class="clock">${escapeHtml(key)}班<span>${escapeHtml(time)}</span></div>
          <div class="chips">${recs.length ? recs.map(r => `<span class="chip ${isFav(r.maid) ? 'fav' : ''}">${isFav(r.maid) ? '★ ' : ''}${escapeHtml(r.maid)}${r.note ? `<span class="chip-note">· ${escapeHtml(r.note)}</span>` : ''}</span>`).join('') : '<span class="muted hint">尚未公布</span>'}</div>
        </div>
      `;
    }).join('');
  }

  function getMaidMonthDays(name) {
    return new Set(
      data.shifts
        .filter(x => x.maid === name && parseDate(x.date).getFullYear() === year && parseDate(x.date).getMonth() === month)
        .map(x => x.date)
    ).size;
  }

  function getRosterMaids() {
    const set = new Set();
    for (const [name, p] of maidProfiles) {
      if (!p.hidden) set.add(name);
    }
    for (const name of data.maids) {
      if (!isMaidHidden(name)) set.add(name);
    }
    return [...set].sort((a, b) => {
      const favDiff = (isFav(b) ? 1 : 0) - (isFav(a) ? 1 : 0);
      if (favDiff) return favDiff;
      if (maidSort === 'shifts') {
        const dayDiff = getMaidMonthDays(b) - getMaidMonthDays(a);
        if (dayDiff) return dayDiff;
      }
      return a.localeCompare(b, 'zh-Hant');
    });
  }

  function renderMaidCards() {
    const sortBar = document.getElementById('maidSortBar');
    if (sortBar) {
      sortBar.innerHTML = `
        <button type="button" class="small ${maidSort === 'shifts' ? 'active' : ''}" data-action="set-maid-sort" data-sort="shifts">📅 依本月出勤</button>
        <button type="button" class="small ${maidSort === 'name' ? 'active' : ''}" data-action="set-maid-sort" data-sort="name">🔤 依名字排序</button>
        <button type="button" class="small ${onlyActiveMaids ? 'active' : ''}" data-action="toggle-only-active">${onlyActiveMaids ? '✓ 只看本月有班' : '只看本月有班'}</button>
      `;
    }

    const cards = document.getElementById('maidCards');
    const allRoster = getRosterMaids();
    const q = normalizeSearchText(maidQuery);
    const roster = allRoster.filter(n => {
      if (onlyActiveMaids && getMaidMonthDays(n) === 0) return false;
      if (!q) return true;
      return getMaidSearchTerms(n).some(term => term.includes(q));
    });

    if (!allRoster.length) {
      cards.innerHTML = `<div class="empty">${isLoadingSheet ? '↻ 正在讀取女僕名單…' : '本月尚未公布班表。'}</div>`;
    } else if (!roster.length) {
      cards.innerHTML = '<div class="empty">找不到符合條件的女僕，請試試其他關鍵字或關閉「只看本月有班」。</div>';
    } else {
      cards.innerHTML = roster.map(n => {
        const fav = isFav(n);
        const profile = maidProfiles.get(n);
        const icon = getMaidIcon(n);
        const count = getMaidMonthDays(n);
        return `
          <article class="maid-card ${fav ? 'is-fav' : ''}">
            <button type="button" class="maid-card-main" data-action="select-maid" data-maid="${escapeHtml(n)}">
              <strong>${escapeHtml(icon)} ${escapeHtml(n)}</strong>
              ${profile?.animal ? `<span class="maid-sub">${escapeHtml(profile.animal)}</span>` : ''}
              <span class="maid-sub">本月 ${count} 個出勤日</span>
            </button>
            <button type="button" class="fav-btn ${fav ? 'on' : ''}" data-action="toggle-fav" data-maid="${escapeHtml(n)}" aria-label="${fav ? '取消收藏' : '收藏'} ${escapeHtml(n)}" aria-pressed="${fav}" title="${fav ? '取消收藏' : '收藏'}">${fav ? '★' : '☆'}</button>
          </article>
        `;
      }).join('');
    }

    const profile = selectedMaid ? maidProfiles.get(selectedMaid) : null;
    document.getElementById('maidTitle').textContent = selectedMaid ? `${getMaidIcon(selectedMaid)} ${selectedMaid} · ${month + 1}月出勤` : '女僕出勤';

    const profileBar = document.getElementById('maidProfileBar');
    const pItems = [];
    if (profile?.animal) pItems.push(`<span class="chip">🐾 ${escapeHtml(profile.animal)}</span>`);
    if (profile?.ig) {
      pItems.push(`<a class="btn-link small" href="https://www.instagram.com/${encodeURIComponent(profile.ig)}/" target="_blank" rel="noopener noreferrer">📷 IG @${escapeHtml(profile.ig)}</a>`);
    }
    profileBar.innerHTML = pItems.join('');

    const detail = document.getElementById('maidDetail');
    const actions = document.getElementById('maidModalActions');
    const rows = data.shifts
      .filter(x => x.maid === selectedMaid && parseDate(x.date).getFullYear() === year && parseDate(x.date).getMonth() === month)
      .sort((a, b) => a.date.localeCompare(b.date) || shiftRank(a.date, a.shift) - shiftRank(b.date, b.shift));

    if (selectedMaid) {
      const fav = isFav(selectedMaid);
      actions.innerHTML = `
        <button type="button" class="small active" data-action="open-card-generator" data-maid="${escapeHtml(selectedMaid)}">產生班表卡</button>
        <button type="button" class="small ${fav ? 'fav-active' : ''}" data-action="toggle-fav" data-maid="${escapeHtml(selectedMaid)}">${fav ? '★ 已收藏' : '☆ 加入收藏'}</button>
        <button type="button" class="small" data-action="copy-share-link" data-share-type="maid" data-share-value="${escapeHtml(selectedMaid)}">🔗 複製分享連結</button>
        ${rows.length ? `<button type="button" class="small" data-action="export-maid-month-ics" data-maid="${escapeHtml(selectedMaid)}">📅 匯出本月全部 (.ics)</button>` : ''}
      `;
    } else {
      actions.innerHTML = '';
    }

    const grouped = new Map();
    const notesByDate = new Map();
    for (const rec of rows) {
      if (!grouped.has(rec.date)) grouped.set(rec.date, []);
      grouped.get(rec.date).push(rec.shift);
      if (rec.note) {
        if (!notesByDate.has(rec.date)) notesByDate.set(rec.date, []);
        if (!notesByDate.get(rec.date).includes(rec.note)) notesByDate.get(rec.date).push(rec.note);
      }
    }
    detail.innerHTML = rows.length
      ? [...grouped].map(([date, shiftNames]) => {
          const defs = getShiftDefs(parseDate(date));
          const unique = [...new Set(shiftNames)].sort((a, b) => shiftRank(date, a) - shiftRank(date, b));
          const times = unique.map(n => defs.find(y => y[0] === n)?.[1] || '請確認時段');
          const dayNotes = notesByDate.get(date) || [];
          const noteHtml = dayNotes.length ? `<span class="chip-note">· ${escapeHtml(dayNotes.join('、'))}</span>` : '';
          const dayBlocks = makeMaidDayEvents(selectedMaid, date, unique);
          const gcalLinks = dayBlocks.length <= 1
            ? dayBlocks.map(ev => `<a class="btn-link small" href="${escapeHtml(googleCalendarUrl(ev))}" target="_blank" rel="noopener noreferrer" title="加入 Google 日曆" aria-label="將 ${escapeHtml(selectedMaid)} ${escapeHtml(dateName(date))} 加入 Google 日曆">🗓️</a>`).join('')
            : dayBlocks.map(ev => `<a class="btn-link small" href="${escapeHtml(googleCalendarUrl(ev))}" target="_blank" rel="noopener noreferrer" title="加入 Google 日曆（${escapeHtml(ev.label)}班）" aria-label="將 ${escapeHtml(selectedMaid)} ${escapeHtml(dateName(date))} ${escapeHtml(ev.label)}班 加入 Google 日曆">🗓️ ${escapeHtml(ev.label)}</a>`).join('');
          return `
            <div class="personday">
              <strong>${dateName(date)}</strong>
              <div class="inline-actions">
                <span class="chip">${escapeHtml(unique.join('+'))}班 · ${escapeHtml(times.join('、'))}${noteHtml}</span>
                <button type="button" class="small" data-action="export-single-shift-ics" data-maid="${escapeHtml(selectedMaid)}" data-date="${escapeHtml(date)}" title="下載 .ics（含 1 小時前提醒）" aria-label="下載 ${escapeHtml(selectedMaid)} ${escapeHtml(dateName(date))} 行事曆檔案">📅</button>
                ${gcalLinks}
                <button type="button" class="small" data-action="jump-to-date" data-date="${escapeHtml(date)}">查看</button>
              </div>
            </div>
          `;
        }).join('')
      : '<div class="empty">目前月份沒有已登錄的出勤資料</div>';
  }

  // --- 本月班表賓果 (3×3) ---
  function bingoStorageKey() { return `${BINGO_PREFIX}${year}-${pad(month + 1)}`; }

  function loadBingoState() {
    try {
      const raw = JSON.parse(localStorage.getItem(bingoStorageKey()));
      if (raw && Array.isArray(raw.cells) && raw.cells.length === 9 && Array.isArray(raw.hits)) return raw;
    } catch (e) {}
    return null;
  }

  function saveBingoState(state) {
    try { localStorage.setItem(bingoStorageKey(), JSON.stringify(state)); } catch (e) {}
  }

  function shuffle(arr) {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function toggleBingoMustFav(name) {
    if (!name || isMaidHidden(name)) return;
    if (bingoMustFavs.has(name)) {
      bingoMustFavs.delete(name);
    } else if (bingoMustFavs.size < 9) {
      bingoMustFavs.add(name);
    }
    renderBingo();
  }

  function getActiveFavSnapshot() {
    return [...favMaids].filter(n => !isMaidHidden(n)).sort();
  }

  function generateBingoBoard() {
    const must = [...bingoMustFavs].filter(n => favMaids.has(n) && !isMaidHidden(n)).slice(0, 9);
    const pool = shuffle(data.maids.filter(n => !must.includes(n) && !isMaidHidden(n)));
    const cells = [...must];
    for (const n of pool) {
      if (cells.length >= 9) break;
      cells.push(n);
    }
    while (cells.length < 9) cells.push('FREE');
    const finalCells = shuffle(cells);
    const hits = finalCells.map(c => c === 'FREE');
    saveBingoState({ cells: finalCells, hits, favSnapshot: getActiveFavSnapshot() });
    renderBingo();
  }

  function toggleBingoCell(idx) {
    const state = loadBingoState();
    if (!state || idx < 0 || idx >= state.hits.length) return;
    state.hits[idx] = !state.hits[idx];
    saveBingoState(state);
    renderBingo();
  }

  function renderBingo() {
    if (currentTab !== 'bingo') return;
    const setupEl = document.getElementById('bingoSetup');
    const statusEl = document.getElementById('bingoStatus');
    const gridEl = document.getElementById('bingoGrid');
    if (!setupEl || !gridEl) return;

    const favList = [...favMaids].filter(n => !isMaidHidden(n));
    for (const n of [...bingoMustFavs]) {
      if (!favMaids.has(n) || isMaidHidden(n)) bingoMustFavs.delete(n);
    }

    const pickHtml = favList.length
      ? `<div class="muted hint">勾選必定放入賓果卡的收藏女僕（上限 9 位，已選 <strong>${bingoMustFavs.size} / 9</strong>）：</div>
         <div class="bingo-fav-picks">${favList.map(n => {
           const checked = bingoMustFavs.has(n);
           const disabled = !checked && bingoMustFavs.size >= 9;
           return `<label class="pick-pill ${checked ? 'checked' : ''} ${disabled ? 'disabled' : ''}">
             <input type="checkbox" ${checked ? 'checked' : ''} ${disabled ? 'disabled' : ''} data-action="toggle-bingo-must" data-maid="${escapeHtml(n)}">
             ${escapeHtml(getMaidIcon(n))} ${escapeHtml(n)}
           </label>`;
         }).join('')}</div>`
      : '<div class="muted hint bingo-hint-spacer">尚未收藏女僕；可先至「女僕查班」點 ★ 收藏，或直接用本月出勤女僕隨機產生。</div>';

    const state = loadBingoState();
    if (!state && data.maids.length) {
      generateBingoBoard();
      return;
    }

    let changeNoticeHtml = '';
    if (state) {
      const currentFavs = getActiveFavSnapshot();
      let favChanged = false;
      if (Array.isArray(state.favSnapshot)) {
        const prevFavs = [...state.favSnapshot].filter(n => !isMaidHidden(n)).sort();
        favChanged =
          currentFavs.length !== prevFavs.length ||
          currentFavs.some((n, i) => n !== prevFavs[i]);
      } else {
        favChanged = currentFavs.some(n => !state.cells.includes(n));
      }
      if (favChanged) {
        changeNoticeHtml = `
          <div class="bingo-notice" role="status">
            <span>💡 收藏已變更，重新產生？（重新產生會清除目前打卡進度）</span>
            <button type="button" class="small active" data-action="generate-bingo">🎲 重新產生</button>
          </div>
        `;
      }
    }

    setupEl.innerHTML = `
      ${changeNoticeHtml}
      ${pickHtml}
      <div class="inline-actions">
        <button type="button" class="small active" data-action="generate-bingo">🎲 重新產生 ${month + 1} 月賓果卡</button>
      </div>
    `;

    if (!state) {
      statusEl.innerHTML = '';
      gridEl.innerHTML = '<div class="empty bingo-empty-cell">等待本月班表載入後即可產生賓果卡。</div>';
      return;
    }

    const linesDef = [
      [0, 1, 2], [3, 4, 5], [6, 7, 8],
      [0, 3, 6], [1, 4, 7], [2, 5, 8],
      [0, 4, 8], [2, 4, 6]
    ];
    const winningCells = new Set();
    let lineCount = 0;
    for (const line of linesDef) {
      if (line.every(i => state.hits[i])) {
        lineCount++;
        line.forEach(i => winningCells.add(i));
      }
    }
    const hitCount = state.hits.filter(Boolean).length;
    statusEl.innerHTML = `
      <span>${year} 年 ${month + 1} 月進度：已打卡 ${hitCount} / 9 格</span>
      <span class="bingo-status-accent">${lineCount ? `🎉 恭喜完成 ${lineCount} 條連線！` : '點格子打勾紀錄本月見過的女僕'}</span>
    `;
    gridEl.innerHTML = state.cells.map((name, idx) => {
      const hit = state.hits[idx];
      const inLine = winningCells.has(idx);
      const icon = name === 'FREE' ? '🎀' : getMaidIcon(name);
      const kaomojiCls = isTextKaomoji(icon) ? 'is-kaomoji' : '';
      return `
        <button type="button" class="bingo-cell ${hit ? 'hit' : ''} ${inLine ? 'in-line' : ''}" data-action="toggle-bingo-cell" data-idx="${idx}">
          <span class="b-stamp">🐾</span>
          <span class="b-icon ${kaomojiCls}">${escapeHtml(icon)}</span>
          <span>${escapeHtml(name)}</span>
        </button>
      `;
    }).join('');
  }

  // --- 狀態與同步 ---
  function showStatus(message, type = 'info') {
    const pub = document.getElementById('publicSyncState');
    const trouble = document.getElementById('syncTroubleshoot');
    const detail = document.getElementById('syncErrorDetail');
    if (pub) {
      pub.textContent =
        type === 'ok' ? '✓ ' + message :
        type === 'warn' ? '⚠ ' + message :
        type === 'error' ? '⚠ 班表同步異常' :
        type === 'info' ? '↻ ' + message : '';
    }
    if (trouble) trouble.hidden = type !== 'error';
    if (detail && type === 'error') detail.textContent = message.replace(/^無法同步：/, '');
  }

  function applyInitialDeepLink() {
    if (initialDeepLinkHandled || !pendingDeepLink) return;
    initialDeepLinkHandled = true;
    if (pendingDeepLink.type === 'date') {
      selected = pendingDeepLink.value;
      render();
      openModal('dateModal');
    } else if (pendingDeepLink.type === 'maid') {
      selectedMaid = normalizeMaidName(pendingDeepLink.value);
      currentTab = 'maids';
      render();
      openModal('maidModal');
    }
  }

  async function fetchMonthSheet(monthKey, force = false) {
    const url = '/api/sheet?month=' + encodeURIComponent(monthKey) + (force ? '&fresh=' + Date.now() : '');
    const response = await fetch(url, { cache: force ? 'no-store' : 'default' });
    if (response.status === 204 || response.status === 404) {
      return { status: 204, offline: false, data: { maids: [], shifts: [], holidays: [] } };
    }
    if (!response.ok) throw Error(`HTTP ${response.status}：${(await response.text()).slice(0, 300)}`);
    const txt = await response.text();
    if (/<html|<!doctype/i.test(txt.slice(0, 200))) throw Error('收到 HTML，而不是 CSV。請確認分頁已發布');
    const imported = parseCsvData(txt);
    imported.shifts = imported.shifts.filter(x => x.date.startsWith(monthKey));
    imported.holidays = imported.holidays.filter(x => x.startsWith(monthKey));
    imported.maids = [...new Set(imported.shifts.map(x => x.maid))];
    return {
      status: 200,
      offline: response.headers.get('X-MOFU-Offline-Cache') === '1',
      data: imported
    };
  }

  async function syncHomeData(force = false) {
    const currentMonthKey = getTaiwanNowParts().monthKey;
    if (!force && homeDataMonth === currentMonthKey && (homeDataStatus === 'loaded' || homeDataStatus === 'empty' || homeDataStatus === 'loading')) {
      return;
    }
    if (location.protocol === 'file:') return;
    const seq = ++homeSyncSequence;
    homeDataMonth = currentMonthKey;
    homeDataStatus = 'loading';
    try {
      const result = await fetchMonthSheet(currentMonthKey, force);
      if (seq !== homeSyncSequence) return;
      homeData = result.data;
      homeDataMonth = currentMonthKey;
      homeDataStatus = result.status === 204 ? 'empty' : 'loaded';
      renderCountdown();
      renderQuickTodayTomorrow();
    } catch (err) {
      if (seq !== homeSyncSequence) return;
      homeData = null;
      homeDataMonth = currentMonthKey;
      homeDataStatus = 'error';
      renderCountdown();
      renderQuickTodayTomorrow();
    }
  }

  async function syncSheet(force = false) {
    const key = `${year}-${pad(month + 1)}`;
    const currentMonthKey = getTaiwanNowParts().monthKey;
    const seq = ++syncSequence;
    if (location.protocol === 'file:') {
      showStatus('本機檔案不能連線：請在 Cloudflare Workers 上測試 /api/sheet?month=' + key, 'error');
      return;
    }
    if (loadedMonth !== key) {
      data = { maids: [], shifts: [], holidays: [] };
      isLoadingSheet = true;
      render();
    }
    showStatus(`正在讀取 ${key} 班表…`, 'info');
    try {
      await Promise.allSettled([syncShiftRules(force), syncMaidProfiles(force)]);
      if (seq !== syncSequence) return;
      const result = await fetchMonthSheet(key, force);
      if (seq !== syncSequence) return;
      if (result.status === 204) {
        data = result.data;
        if (key === currentMonthKey) {
          homeData = result.data;
          homeDataMonth = currentMonthKey;
          homeDataStatus = 'empty';
        } else if (force || homeDataMonth !== currentMonthKey) {
          syncHomeData(force);
        }
        loadedMonth = key;
        isLoadingSheet = false;
        setOfflineBanner(false);
        render();
        showStatus(`${key} 尚未公布班表`, 'info');
        applyInitialDeepLink();
        return;
      }
      const imported = result.data;
      let missing = findMissingRules(imported);
      if (missing.length) {
        try { await syncShiftRules(true); } catch (err) {}
        if (seq !== syncSequence) return;
        missing = findMissingRules(imported);
      }
      data = imported;
      if (key === currentMonthKey) {
        homeData = imported;
        homeDataMonth = currentMonthKey;
        homeDataStatus = 'loaded';
      } else if (force || homeDataMonth !== currentMonthKey) {
        syncHomeData(force);
      }
      loadedMonth = key;
      isLoadingSheet = false;
      setOfflineBanner(result.offline);
      render();
      const timeStr = new Date().toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Taipei' });
      const offlineNote = result.offline ? '（離線快取）' : '';
      const baseMsg = `${key} 班表 · ${data.maids.length} 位女僕 / ${data.shifts.length} 班次 · 更新於 ${timeStr}${offlineNote}`;
      showStatus(missing.length ? baseMsg + '（部分特殊班次時間待確認：' + missing.join('、') + '）' : baseMsg, missing.length ? 'warn' : 'ok');
      applyInitialDeepLink();
    } catch (err) {
      if (seq !== syncSequence) return;
      isLoadingSheet = false;
      if (loadedMonth !== key) data = { maids: [], shifts: [], holidays: [] };
      if (key === currentMonthKey) {
        homeDataMonth = currentMonthKey;
        homeDataStatus = 'error';
      }
      render();
      showStatus('無法同步：' + key + ' ' + err.message, 'error');
    }
  }

  function refreshAll() {
    syncSheet(true);
    syncEvents(true);
  }

  // --- CSV 解析 ---
  function parseCsv(text) {
    text = text.replace(/^\uFEFF/, '');
    let rows = [], row = [], cell = '', quoted = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quoted) {
        if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
        else if (c === '"') quoted = false;
        else cell += c;
      } else if (c === '"') {
        if (cell !== '') throw Error('CSV 引號格式錯誤');
        quoted = true;
      } else if (c === ',') {
        row.push(cell);
        cell = '';
      } else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(cell);
        cell = '';
        if (row.some(v => v.trim() !== '')) rows.push(row);
        row = [];
      } else {
        cell += c;
      }
    }
    if (quoted) throw Error('CSV 引號未結束');
    if (cell !== '' || row.length) {
      row.push(cell);
      if (row.some(v => v.trim() !== '')) rows.push(row);
    }
    return rows;
  }

  function parseCsvData(content) {
    const rows = parseCsv(content);
    if (!rows.length) throw Error('CSV 為空白檔案');
    const headers = rows[0].map(s => String(s || '').replace(/^\uFEFF/, '').replace(/[\s\u00a0\u3000]/g, '').replace(/[：:]/g, '').trim());
    const aliases = {
      date: ['日期', '出勤日期', '上班日期', '排班日期', 'date'],
      maid: ['女僕', '女仆', '女僕名稱', '女僕名字', '姓名', '名字', 'maid', 'name'],
      shift: ['班別', '班次', '時段', '出勤班別', '上班班別', 'shift'],
      holiday: ['假日班制', '假日', '是否假日', '是否假日班制', '假日班', 'holiday'],
      note: ['備註', '备注', '說明', '说明', 'note', 'notes']
    };
    const matchColumn = arr => headers.findIndex(h => arr.some(alias => h.toLowerCase() === alias.toLowerCase()));
    const columns = Object.fromEntries(Object.entries(aliases).map(([name, arr]) => [name, matchColumn(arr)]));
    if (columns.date < 0 || columns.maid < 0 || columns.shift < 0) {
      throw Error('CSV 必須含「日期、女僕、班別」三個欄位');
    }
    const used = [columns.date, columns.maid, columns.shift, columns.holiday, columns.note].filter(n => n >= 0);
    if (new Set(used).size !== used.length) throw Error('CSV 表頭對應到重複欄位');
    const output = { maids: [], shifts: [], holidays: [] }, seen = new Set(), holidayFlags = new Map();

    function normalizeSheetDate(input) {
      const raw = String(input ?? '').trim().replace(/\u00a0/g, ' ');
      if (!raw) return '';
      let match, y, m, day;
      match = raw.match(/^(\d{4})\s*(?:[-/.]|年)\s*(\d{1,2})\s*(?:[-/.]|月)\s*(\d{1,2})\s*(?:日)?$/);
      if (match) { [, y, m, day] = match; }
      else {
        match = raw.match(/^(\d{1,2})\s*\/\s*(\d{1,2})\s*\/\s*(\d{4})$/);
        if (match) { m = match[1]; day = match[2]; y = match[3]; }
        else return null;
      }
      const yy = Number(y), mm = Number(m), dd = Number(day);
      if (yy < 1900 || yy > 2100 || mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
      const d = new Date(yy, mm - 1, dd, 12);
      if (d.getFullYear() !== yy || d.getMonth() !== mm - 1 || d.getDate() !== dd) return null;
      return `${yy}-${pad(mm)}-${pad(dd)}`;
    }

    for (let i = 1; i < rows.length; i++) {
      const r = rows[i];
      const rawDate = String(r[columns.date] ?? '').trim();
      const rawMaid = String(r[columns.maid] ?? '').trim();
      const maid = normalizeMaidName(rawMaid);
      const shift = String(r[columns.shift] ?? '').trim();
      const holiday = columns.holiday >= 0 ? String(r[columns.holiday] ?? '').trim() : '';
      const note = columns.note >= 0 ? String(r[columns.note] ?? '').trim() : '';
      if (!rawDate && !rawMaid && !shift && !holiday && !note) continue;
      const date = normalizeSheetDate(rawDate);
      if (rawDate && date === null) throw Error(`第 ${i + 1} 行日期「${rawDate}」無法辨識`);
      if (maid && !output.maids.includes(maid)) output.maids.push(maid);
      if (holiday && !['是', '否'].includes(holiday)) throw Error(`第 ${i + 1} 行「假日班制」只能填是或否`);
      if (holiday && !date) throw Error(`第 ${i + 1} 行缺少日期`);
      if (date) {
        if (isClosed(parseDate(date)) && (maid && shift || holiday === '是')) throw Error(`第 ${i + 1} 行週三固定公休`);
        if (holiday) {
          if (holidayFlags.has(date) && holidayFlags.get(date) !== holiday) throw Error(`第 ${i + 1} 行假日設定矛盾`);
          holidayFlags.set(date, holiday);
        }
      }
      if (shift) {
        if (!date || !maid) throw Error(`第 ${i + 1} 行排班缺少日期或女僕`);
        const parts = shift.replace(/\s/g, '').split(/[+＋]/);
        if (parts.some(x => !x) || !parts.length || new Set(parts).size !== parts.length) throw Error(`第 ${i + 1} 行班別格式錯誤`);
        if (isClosed(parseDate(date))) throw Error(`第 ${i + 1} 行週三禁止排班`);
        for (const part of parts) {
          const key = [date, maid, part].join('|');
          if (seen.has(key)) throw Error(`第 ${i + 1} 行有重複班次：${maid} ${part}班`);
          seen.add(key);
          output.shifts.push({ date, maid, rawMaid, shift: part, note });
        }
      } else if (date && maid) {
        throw Error(`第 ${i + 1} 行有日期和女僕，但沒有填班別`);
      }
      if (!maid && !date) throw Error(`第 ${i + 1} 行格式不完整`);
    }
    for (const [date, flag] of holidayFlags) {
      if (flag === '是' && ![0, 3, 6].includes(parseDate(date).getDay())) output.holidays.push(date);
    }
    return output;
  }

  function findMissingRules(roster) {
    const missing = new Set();
    for (const rec of roster.shifts) {
      const d = parseDate(rec.date);
      if (isClosed(d)) continue;
      const matching = getShiftRuleEntries(d, roster.holidays);
      if (!matching.some(r => r.code === rec.shift)) missing.add(`${rec.date} ${rec.shift}`);
    }
    return [...missing];
  }

  // --- 事件委派（零 inline onclick） ---
  document.addEventListener('click', event => {
    const target = event.target.closest('[data-action]');
    if (!target) return;
    const action = target.dataset.action;
    if (action === 'toggle-bingo-must') return;

    switch (action) {
      case 'toggle-theme':
        toggleTheme();
        break;
      case 'set-tab':
        setTab(target.dataset.tab);
        break;
      case 'move-month':
        moveMonth(Number(target.dataset.offset || 0));
        break;
      case 'go-today':
        goToday();
        break;
      case 'refresh-all':
        refreshAll();
        break;
      case 'choose-date':
        chooseDate(target.dataset.date);
        break;
      case 'jump-to-date':
        closeAllModals();
        setTab('calendar');
        chooseDate(target.dataset.date);
        break;
      case 'set-shift-filter':
        setShiftFilter(target.dataset.shift || 'ALL');
        break;
      case 'toggle-fav-filter':
        toggleFavFilter();
        break;
      case 'set-maid-sort':
        setMaidSort(target.dataset.sort || 'shifts');
        break;
      case 'toggle-only-active':
        toggleOnlyActiveMaids();
        break;
      case 'toggle-fav':
        event.stopPropagation();
        toggleFav(target.dataset.maid);
        break;
      case 'select-maid':
        selectMaid(target.dataset.maid);
        break;
      case 'open-card-generator':
        openCardGenerator(target.dataset.maid);
        break;
      case 'open-widget-modal':
        openWidgetModal();
        break;
      case 'set-widget-platform':
        setWidgetPlatform(target.dataset.platform);
        break;
      case 'set-widget-theme':
        setWidgetTheme(target.dataset.wtheme);
        break;
      case 'copy-android-widget-url':
        copyAndroidWidgetUrl(target);
        break;
      case 'download-scriptable':
        downloadScriptableBundle();
        break;
      case 'copy-scriptable':
        copyScriptableCode(target);
        break;
      case 'apply-sw-update':
        applySwUpdate();
        break;
      case 'open-countdown-maid':
        openCountdownMaid(target.dataset.maid, target.dataset.month);
        break;
      case 'close-modal':
        closeModal(target.dataset.modal);
        break;
      case 'copy-share-link':
        copyShareLink(target.dataset.shareType, target.dataset.shareValue, target);
        break;
      case 'export-day-ics':
        exportDayIcs(target.dataset.date);
        break;
      case 'export-maid-month-ics':
        exportMaidMonthIcs(target.dataset.maid);
        break;
      case 'export-single-shift-ics':
        exportSingleShiftIcs(target.dataset.maid, target.dataset.date);
        break;
      case 'generate-bingo':
        generateBingoBoard();
        break;
      case 'toggle-bingo-cell':
        toggleBingoCell(Number(target.dataset.idx));
        break;
    }
  });

  document.addEventListener('change', event => {
    const target = event.target.closest('[data-action="toggle-bingo-must"]');
    if (!target) return;
    toggleBingoMustFav(target.dataset.maid);
  });

  const searchInput = document.getElementById('maidSearchInput');
  if (searchInput) {
    searchInput.addEventListener('input', event => {
      maidQuery = event.target.value;
      renderMaidCards();
    });
  }

  const widgetFavInputEl = document.getElementById('widgetFavInput');
  if (widgetFavInputEl) {
    widgetFavInputEl.addEventListener('input', () => {
      updateAndroidWidgetUrl();
    });
  }

  ['dateModal', 'maidModal', 'widgetModal'].forEach(id => {
    const dialog = document.getElementById(id);
    if (dialog) {
      dialog.addEventListener('click', event => {
        if (event.target === dialog) dialog.close();
      });
    }
  });

  window.addEventListener('focus', () => {
    const now = Date.now();
    if (now - lastFocusSync < 30 * 1000) return;
    lastFocusSync = now;
    syncSheet();
    syncEvents();
  });

  setInterval(() => {
    syncSheet();
    syncEvents();
  }, 5 * 60 * 1000);

  setInterval(() => {
    const currentToday = getTaiwanDateStr(0);
    if (currentToday !== lastRenderedTodayStr) {
      const oldMonthKey = lastRenderedTodayStr.slice(0, 7);
      lastRenderedTodayStr = currentToday;
      if (currentToday.slice(0, 7) !== oldMonthKey) {
        homeData = null;
        homeDataMonth = '';
        homeDataStatus = 'idle';
        syncHomeData(false);
      }
      render();
    } else {
      renderCountdown();
    }
  }, 60 * 1000);

  // --- 階段 C：PWA Service Worker、離線提示與新版更新提示 ---
  let pendingSwRegistration = null;

  function setOfflineBanner(show) {
    const banner = document.getElementById('offlineBanner');
    if (banner) banner.hidden = !show;
  }

  window.addEventListener('offline', () => setOfflineBanner(true));
  window.addEventListener('online', () => {
    refreshAll();
  });

  function showSwUpdateBanner(reg) {
    if (!reg || !reg.waiting) return;
    pendingSwRegistration = reg;
    const banner = document.getElementById('swUpdateBanner');
    if (banner) banner.hidden = false;
  }

  function hideSwUpdateBanner() {
    const banner = document.getElementById('swUpdateBanner');
    if (banner) banner.hidden = true;
  }

  let userTriggeredSwReload = false;

  function applySwUpdate() {
    hideSwUpdateBanner();
    userTriggeredSwReload = true;
    if (pendingSwRegistration && pendingSwRegistration.waiting) {
      pendingSwRegistration.waiting.postMessage({ type: 'SKIP_WAITING' });
      // 保底：若瀏覽器未觸發 controllerchange（例如已在其他分頁接管），仍確保重新整理
      setTimeout(() => {
        location.reload();
      }, 1500);
    } else {
      location.reload();
    }
  }

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    let reloadingForSw = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!userTriggeredSwReload || reloadingForSw) return;
      reloadingForSw = true;
      location.reload();
    });

    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').then(reg => {
        if (reg.waiting && navigator.serviceWorker.controller) {
          showSwUpdateBanner(reg);
        } else {
          hideSwUpdateBanner();
        }
        reg.addEventListener('updatefound', () => {
          const installing = reg.installing;
          if (!installing) return;
          installing.addEventListener('statechange', () => {
            if (installing.state === 'installed' && navigator.serviceWorker.controller) {
              showSwUpdateBanner(reg);
            }
          });
        });
      }).catch(() => {});
    });
  }

  initTheme();
  render();
  syncSheet();
  syncEvents();
})();
