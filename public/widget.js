/* MOFU Dedicated Minimal Widget Page (/widget)
 * Zero-maintenance Android Web Widget & embeddable today/tomorrow shift display.
 * Reads public /api/sheet, /api/shifts, /api/events, /api/maids with local offline cache.
 */
(() => {
  'use strict';

  const FAV_KEY = 'mofu-fav-maids-v1';
  const CACHE_KEY = 'mofu-widget-cache-v1';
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

  const pad = n => String(n).padStart(2, '0');

  function getTaiwanDateParts(offsetDays = 0, nowMs = Date.now()) {
    const tw = new Date(nowMs + TW_OFFSET_MS + offsetDays * 86400000);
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

  function parseCsv(text) {
    const src = String(text || '').replace(/^\uFEFF/, '');
    const rows = [];
    let row = [];
    let cell = '';
    let quoted = false;
    for (let i = 0; i < src.length; i++) {
      const c = src[i];
      if (quoted) {
        if (c === '"' && src[i + 1] === '"') { cell += '"'; i++; }
        else if (c === '"') quoted = false;
        else cell += c;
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
      if (!future.length) return { maid, found: false };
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

  function getWidgetParams() {
    const params = new URLSearchParams(location.search);
    const theme = (params.get('theme') || '').toLowerCase();
    const favParam = (params.get('fav') || '').trim();
    const showTomorrow = params.get('tomorrow') === '1';
    return { theme, favParam, showTomorrow };
  }

  function applyWidgetTheme(theme) {
    const root = document.documentElement;
    if (theme === 'dark' || theme === 'light') {
      root.setAttribute('data-theme', theme);
    } else {
      root.removeAttribute('data-theme');
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      const dark = theme === 'dark' || (theme !== 'light' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
      metaTheme.setAttribute('content', dark ? '#1c1817' : '#faf5ee');
    }
  }

  function resolveFavs(favParam, aliasMap) {
    let rawList = [];
    if (favParam) {
      rawList = favParam.split(/[、,，\n/|｜]+/).map(s => s.trim()).filter(Boolean);
    } else {
      try {
        const saved = JSON.parse(localStorage.getItem(FAV_KEY));
        if (Array.isArray(saved)) rawList = saved.map(String);
      } catch (e) {}
    }
    const out = [];
    for (const name of rawList) {
      const canon = canonicalMaidName(name, aliasMap);
      if (canon && !out.includes(canon)) out.push(canon);
    }
    return out;
  }

  function readCache() {
    try {
      return JSON.parse(localStorage.getItem(CACHE_KEY));
    } catch (e) {
      return null;
    }
  }

  function writeCache(payload) {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify(payload));
    } catch (e) {}
  }

  async function fetchCsv(url, force) {
    const target = force ? `${url}${url.includes('?') ? '&' : '?'}fresh=${Date.now()}` : url;
    const res = await fetch(target, { cache: force ? 'no-store' : 'default' });
    return { status: res.status, text: res.status === 200 ? await res.text() : '' };
  }

  async function loadData(force = false) {
    const todayParts = getTaiwanDateParts(0);
    const tomorrowParts = getTaiwanDateParts(1);
    const curMonth = todayParts.monthKey;
    const nextMonth = getNextMonthKey(curMonth);
    const needNext = tomorrowParts.monthKey !== curMonth || todayParts.day >= 25;

    try {
      const [sheetRes, shiftsRes, eventsRes, maidsRes, nextRes] = await Promise.all([
        fetchCsv(`/api/sheet?month=${curMonth}`, force),
        fetchCsv('/api/shifts', force),
        fetchCsv('/api/events', force),
        fetchCsv('/api/maids', force),
        needNext
          ? fetchCsv(`/api/sheet?month=${nextMonth}`, force).catch(() => ({ status: 0, text: '' }))
          : Promise.resolve({ status: 0, text: '' })
      ]);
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

  function renderShiftRows(container, summary, published, favSet) {
    container.textContent = '';
    if (!published) {
      const el = document.createElement('div');
      el.className = 'w-empty';
      el.textContent = '本月班表尚未公布';
      container.appendChild(el);
      return;
    }
    if (summary.closed) {
      const el = document.createElement('div');
      el.className = 'w-closed';
      el.textContent = '今日週三公休';
      container.appendChild(el);
      return;
    }
    if (!summary.rows.length || summary.totalCount === 0) {
      const el = document.createElement('div');
      el.className = 'w-empty';
      el.textContent = '尚無出勤資料';
      container.appendChild(el);
      return;
    }

    for (const row of summary.rows) {
      const rowEl = document.createElement('div');
      rowEl.className = 'w-row';

      const badge = document.createElement('span');
      badge.className = 'w-shift-badge';
      badge.textContent = row.time ? `${row.code} ${row.time}` : `${row.code}班`;
      rowEl.appendChild(badge);

      const namesEl = document.createElement('div');
      namesEl.className = 'w-names';
      if (!row.maids.length) {
        namesEl.textContent = '尚無排班';
      } else {
        row.maids.forEach((name, idx) => {
          if (idx > 0) namesEl.appendChild(document.createTextNode('、'));
          const note = row.notes && row.notes[idx] ? `（${row.notes[idx]}）` : '';
          if (favSet.has(name)) {
            const strong = document.createElement('span');
            strong.className = 'w-fav-name';
            strong.textContent = `★${name}${note}`;
            namesEl.appendChild(strong);
          } else {
            namesEl.appendChild(document.createTextNode(`${name}${note}`));
          }
        });
      }
      rowEl.appendChild(namesEl);
      container.appendChild(rowEl);
    }
  }

  function formatFavSummary(st) {
    if (!st.found) return `★ ${st.maid}：近期尚無班次`;
    if (st.isToday) return `★ ${st.maid}：今日 ${st.shiftLabel}班${st.timeText ? ' ' + st.timeText : ''}`;
    const dayTag = st.daysAway === 1 ? '明天' : `${st.daysAway}天後`;
    return `★ ${st.maid}：${dayTag} ${st.shortDate}(${st.weekday}) ${st.shiftLabel}班`;
  }

  function renderWidget(payload, fromCache) {
    const { favParam, showTomorrow } = getWidgetParams();
    const todayParts = getTaiwanDateParts(0);
    const tomorrowParts = getTaiwanDateParts(1);
    const aliasMap = parseMaidsCsv(payload.maidsCsv);
    const rules = parseShiftRulesCsv(payload.shiftsCsv);
    const events = parseEventsCsv(payload.eventsCsv);
    const favList = resolveFavs(favParam, aliasMap);
    const favSet = new Set(favList);

    const curData = payload.sheetStatus === 200
      ? parseSheetCsv(payload.sheetCsv, aliasMap)
      : { shifts: [], holidays: [] };
    const nextData = payload.nextSheetStatus === 200
      ? parseSheetCsv(payload.nextSheetCsv, aliasMap)
      : { shifts: [], holidays: [] };

    const merged = {
      shifts: [...curData.shifts, ...nextData.shifts],
      holidays: [...new Set([...curData.holidays, ...nextData.holidays])]
    };

    const todayPublished = payload.monthKey === todayParts.monthKey
      ? payload.sheetStatus === 200
      : (payload.nextMonthKey === todayParts.monthKey && payload.nextSheetStatus === 200);
    const tomorrowPublished = payload.monthKey === tomorrowParts.monthKey
      ? payload.sheetStatus === 200
      : (payload.nextMonthKey === tomorrowParts.monthKey && payload.nextSheetStatus === 200);

    const today = getDaySummary(todayParts.dateStr, merged, rules, events, favList);
    const tomorrow = getDaySummary(tomorrowParts.dateStr, merged, rules, events, favList);
    const favStatuses = getFavStatuses(favList, todayParts.dateStr, merged, rules);

    const dateBadge = document.getElementById('wDateBadge');
    if (dateBadge) {
      dateBadge.textContent = `${today.shortDate} (${today.weekday}) ${today.dayType}`;
      dateBadge.classList.toggle('is-special', today.isHol || today.closed);
    }

    const eventsEl = document.getElementById('wEvents');
    if (eventsEl) {
      eventsEl.textContent = '';
      if (today.events.length) {
        for (const ev of today.events) {
          const pill = document.createElement('span');
          pill.className = 'w-event-pill';
          pill.textContent = ev.name;
          eventsEl.appendChild(pill);
        }
        eventsEl.hidden = false;
      } else {
        eventsEl.hidden = true;
      }
    }

    const todayBody = document.getElementById('wTodayBody');
    if (todayBody) renderShiftRows(todayBody, today, todayPublished, favSet);

    const tomorrowBox = document.getElementById('wTomorrowBox');
    const tomorrowDate = document.getElementById('wTomorrowDate');
    const tomorrowBody = document.getElementById('wTomorrowBody');
    const shouldShowTomorrow = today.closed || showTomorrow || window.innerHeight >= 310;
    if (tomorrowBox && tomorrowDate && tomorrowBody) {
      if (shouldShowTomorrow) {
        tomorrowDate.textContent = `${tomorrow.shortDate} (${tomorrow.weekday}) ${tomorrow.dayType}`;
        renderShiftRows(tomorrowBody, tomorrow, tomorrowPublished, favSet);
        tomorrowBox.hidden = false;
      } else {
        tomorrowBox.hidden = true;
      }
    }

    const favBar = document.getElementById('wFavBar');
    if (favBar) {
      favBar.textContent = '';
      for (const st of favStatuses.slice(0, 3)) {
        const a = document.createElement('a');
        a.className = 'w-fav-link';
        a.href = `/?maid=${encodeURIComponent(st.maid)}`;
        a.target = '_top';
        a.textContent = formatFavSummary(st);
        favBar.appendChild(a);
      }
    }

    const meta = document.getElementById('wMeta');
    if (meta) {
      meta.textContent = fromCache ? `快取 · ${todayParts.clockStr}` : `${todayParts.clockStr} 更新`;
    }
  }

  let lastRenderedPayload = null;
  let lastFromCache = false;

  async function refresh(force = false) {
    const meta = document.getElementById('wMeta');
    if (meta && force) meta.textContent = '更新中…';
    try {
      const { payload, fromCache } = await loadData(force);
      lastRenderedPayload = payload;
      lastFromCache = fromCache;
      renderWidget(payload, fromCache);
    } catch (err) {
      const todayBody = document.getElementById('wTodayBody');
      if (todayBody) {
        todayBody.textContent = '';
        const el = document.createElement('div');
        el.className = 'w-empty';
        el.textContent = '暫時無法讀取班表，請稍後再試。';
        todayBody.appendChild(el);
      }
      if (meta) meta.textContent = '連線失敗';
    }
  }

  const { theme } = getWidgetParams();
  applyWidgetTheme(theme);

  const refreshBtn = document.getElementById('wRefreshBtn');
  if (refreshBtn) refreshBtn.addEventListener('click', () => refresh(true));

  window.addEventListener('resize', () => {
    if (lastRenderedPayload) renderWidget(lastRenderedPayload, lastFromCache);
  });

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refresh(false);
  });

  setInterval(() => refresh(false), 15 * 60 * 1000);
  refresh(false);
})();
