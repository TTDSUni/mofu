/* MOFU Personal Schedule Card & Fan Oshi Card Canvas Generator
 * Photo-first minimal IG story defaults, monthly & weekly schedules,
 * local-only photo processing (EXIF-aware, zero uploads), 4 system font stacks, pure-JS QR code.
 */
(() => {
  'use strict';

  const PREFS_KEY = 'mofu-card-prefs-v1';
  const PREFS_SCHEMA = 2;

  const DEFAULT_PREFS = {
    schemaVersion: PREFS_SCHEMA,
    cardMode: 'maid',       // 'maid' | 'fan'
    scope: 'week',          // 'week' | 'month'
    size: 'story',          // 'story' (1080x1920) | 'square' (1080x1080)
    layout: 'minimal',      // 'minimal' | 'list' | 'calendar'
    weekdayStyle: 'jp',     // 'jp' (日月火水木金土) | 'zh' (日一二)
    bgType: 'upload',       // 'upload' | 'solid' | 'preset'
    bgPreset: 'milk-tea',   // 'milk-tea' | 'strawberry' | 'lavender' | 'night-cocoa' | 'sakura' | 'christmas' | 'halloween'
    solidColor: '#1c1918',
    photoFit: 'cover',      // 'cover' | 'contain'
    photoZoom: 100,         // 100..250
    photoX: 50,             // 0..100
    photoY: 50,             // 0..100
    hadCustomPhoto: false,
    panelOpacity: 0,        // 0..80
    textColorMode: 'light', // 'light' | 'dark' | 'custom'
    textColor: '#fffdf9',
    textGlow: true,
    fontStyle: 'serif',     // 'serif' | 'rounded' | 'hand' | 'sans'
    titleSize: 'm',         // 's' | 'm' | 'l'
    bodySize: 'm',          // 's' | 'm' | 'l'
    showHeader: false,
    showTimes: true,
    showAnimal: false,
    showIg: false,
    showEvents: false,
    showBrand: false,
    showQr: false
  };

  const FONT_STACKS = {
    serif: '"Noto Serif TC", "Songti TC", "PMingLiU", "Noto Serif CJK TC", Georgia, serif',
    rounded: '"Hiragino Maru Gothic ProN", "Yuanti TC", "SF Pro Rounded", "Arial Rounded MT Bold", "Noto Sans TC", sans-serif',
    hand: '"Kaiti TC", "DFKai-SB", "BiauKai", "STKaiti", "Apple Chancery", "Noto Serif TC", cursive, serif',
    sans: '"Noto Sans TC", "PingFang TC", "Microsoft JhengHei", "Roboto", system-ui, sans-serif'
  };

  const TITLE_SCALES = { s: 0.88, m: 1.0, l: 1.14 };
  const BODY_SCALES = { s: 0.88, m: 1.0, l: 1.12 };
  const VALID_PRESETS = new Set(['milk-tea', 'strawberry', 'lavender', 'night-cocoa', 'sakura', 'christmas', 'halloween']);
  const DARK_PRESETS = new Set(['night-cocoa', 'halloween']);

  let prefs = loadPrefs();
  let currentCtx = null;
  let monthWeeks = [];
  let selectedWeekIdx = 0;
  let uploadedBitmap = null;
  let uploadedFilename = '';
  let renderTimer = null;
  let isBound = false;
  let dragState = null;

  function loadPrefs() {
    try {
      const raw = JSON.parse(localStorage.getItem(PREFS_KEY));
      if (raw && typeof raw === 'object') {
        // 舊版（v2.2.x 無 schemaVersion）切換為新的自選照片＋極簡預設，保留尺寸與字體偏好
        if (raw.schemaVersion !== PREFS_SCHEMA) {
          return {
            ...DEFAULT_PREFS,
            size: ['story', 'square'].includes(raw.size) ? raw.size : DEFAULT_PREFS.size,
            fontStyle: FONT_STACKS[raw.fontStyle] ? raw.fontStyle : DEFAULT_PREFS.fontStyle,
            hadCustomPhoto: raw.bgType === 'upload'
          };
        }
        const merged = { ...DEFAULT_PREFS, ...raw, schemaVersion: PREFS_SCHEMA };
        merged.panelOpacity = Math.max(0, Math.min(80, Number(merged.panelOpacity) || 0));
        merged.photoZoom = Math.max(100, Math.min(250, Number(merged.photoZoom) || 100));
        merged.photoX = Math.max(0, Math.min(100, Number(merged.photoX) || 50));
        merged.photoY = Math.max(0, Math.min(100, Number(merged.photoY) || 50));
        if (!VALID_PRESETS.has(merged.bgPreset)) merged.bgPreset = 'milk-tea';
        if (!FONT_STACKS[merged.fontStyle]) merged.fontStyle = 'serif';
        if (!TITLE_SCALES[merged.titleSize]) merged.titleSize = 'm';
        if (!BODY_SCALES[merged.bodySize]) merged.bodySize = 'm';
        if (!['month', 'week'].includes(merged.scope)) merged.scope = 'week';
        if (!['minimal', 'list', 'calendar'].includes(merged.layout)) merged.layout = 'minimal';
        if (!['zh', 'jp'].includes(merged.weekdayStyle)) merged.weekdayStyle = 'jp';
        return merged;
      }
    } catch (e) {}
    return { ...DEFAULT_PREFS };
  }

  function savePrefs() {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify({ ...prefs, schemaVersion: PREFS_SCHEMA }));
    } catch (e) {}
  }

  function resetPrefs() {
    prefs = { ...DEFAULT_PREFS };
    clearUploadedPhoto();
    try { localStorage.removeItem(PREFS_KEY); } catch (e) {}
    syncControlsFromPrefs();
    scheduleRender(true);
  }

  function clearUploadedPhoto() {
    if (uploadedBitmap && typeof uploadedBitmap.close === 'function') {
      try { uploadedBitmap.close(); } catch (e) {}
    }
    uploadedBitmap = null;
    uploadedFilename = '';
    const input = document.getElementById('cardPhotoInput');
    if (input) input.value = '';
  }

  function hexToRgb(hex) {
    const clean = String(hex || '#fffdf9').replace('#', '').trim();
    if (/^[0-9a-f]{3}$/i.test(clean)) {
      return [
        parseInt(clean[0] + clean[0], 16),
        parseInt(clean[1] + clean[1], 16),
        parseInt(clean[2] + clean[2], 16)
      ];
    }
    if (/^[0-9a-f]{6}$/i.test(clean)) {
      return [
        parseInt(clean.slice(0, 2), 16),
        parseInt(clean.slice(2, 4), 16),
        parseInt(clean.slice(4, 6), 16)
      ];
    }
    return [255, 253, 249];
  }

  function isLightColor(hex) {
    const [r, g, b] = hexToRgb(hex);
    return (0.299 * r + 0.587 * g + 0.114 * b) > 150;
  }

  function getActiveTextColor() {
    if (prefs.textColorMode === 'light') return '#fffdf9';
    if (prefs.textColorMode === 'dark') return '#4b3329';
    return /^#[0-9a-f]{6}$/i.test(prefs.textColor) ? prefs.textColor : '#fffdf9';
  }

  function buildMonthWeeks(ctx) {
    const weeks = [];
    let bucket = [];
    for (const day of ctx.allDaysInMonth) {
      if (day.dow === 0 && bucket.length) {
        weeks.push(bucket);
        bucket = [];
      }
      bucket.push(day);
    }
    if (bucket.length) weeks.push(bucket);

    const shiftMap = new Map(ctx.shiftsByDate.map(s => [s.date, s]));
    return weeks.map((days, index) => {
      const first = days[0];
      const last = days[days.length - 1];
      const m = ctx.month + 1;
      const shifts = days.map(d => shiftMap.get(d.date)).filter(Boolean);
      const label = first.dayNum === last.dayNum
        ? `${m}/${first.dayNum}`
        : `${m}/${first.dayNum}–${m}/${last.dayNum}`;
      return {
        index,
        label,
        startDate: first.date,
        endDate: last.date,
        days,
        shifts
      };
    });
  }

  function pickInitialWeekIndex(weeks, todayStr) {
    if (!weeks.length) return 0;
    const todayWeek = weeks.findIndex(w => todayStr >= w.startDate && todayStr <= w.endDate);
    if (todayWeek >= 0 && weeks[todayWeek].shifts.length > 0) return todayWeek;
    if (todayWeek >= 0) {
      const nextWithShifts = weeks.findIndex((w, i) => i >= todayWeek && w.shifts.length > 0);
      if (nextWithShifts >= 0) return nextWithShifts;
      return todayWeek;
    }
    const firstWithShifts = weeks.findIndex(w => w.shifts.length > 0);
    return firstWithShifts >= 0 ? firstWithShifts : 0;
  }

  function getActiveWeek() {
    if (!monthWeeks.length) return null;
    const idx = Math.max(0, Math.min(monthWeeks.length - 1, selectedWeekIdx));
    return monthWeeks[idx];
  }

  function getActiveItems() {
    if (!currentCtx) return [];
    if (prefs.scope === 'week') {
      const wk = getActiveWeek();
      return wk ? wk.shifts : [];
    }
    return currentCtx.shiftsByDate;
  }

  function getActiveDays() {
    if (!currentCtx) return [];
    if (prefs.scope === 'week') {
      const wk = getActiveWeek();
      return wk ? wk.days : [];
    }
    return currentCtx.allDaysInMonth;
  }

  function getWeekdayText(item) {
    return prefs.weekdayStyle === 'jp' ? (item.weekdayJp || item.weekday) : item.weekday;
  }

  function roundRectPath(ctx, x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }

  function drawSakuraPetal(ctx, x, y, size, angle, alpha) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.fillStyle = `rgba(232, 148, 178, ${alpha})`;
    for (let i = 0; i < 5; i++) {
      ctx.rotate((Math.PI * 2) / 5);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.bezierCurveTo(-size * 0.45, -size * 0.5, -size * 0.35, -size, 0, -size * 0.85);
      ctx.bezierCurveTo(size * 0.35, -size, size * 0.45, -size * 0.5, 0, 0);
      ctx.fill();
    }
    ctx.fillStyle = `rgba(255, 224, 150, ${alpha})`;
    ctx.beginPath();
    ctx.arc(0, 0, size * 0.16, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawSnowflake(ctx, x, y, r, alpha) {
    ctx.save();
    ctx.translate(x, y);
    ctx.strokeStyle = `rgba(255, 255, 255, ${alpha})`;
    ctx.lineWidth = Math.max(1.5, r * 0.12);
    ctx.lineCap = 'round';
    for (let i = 0; i < 6; i++) {
      ctx.rotate(Math.PI / 3);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -r);
      ctx.moveTo(0, -r * 0.6);
      ctx.lineTo(-r * 0.25, -r * 0.8);
      ctx.moveTo(0, -r * 0.6);
      ctx.lineTo(r * 0.25, -r * 0.8);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawSparkle(ctx, x, y, r, color) {
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.quadraticCurveTo(0, 0, r, 0);
    ctx.quadraticCurveTo(0, 0, 0, r);
    ctx.quadraticCurveTo(0, 0, -r, 0);
    ctx.quadraticCurveTo(0, 0, 0, -r);
    ctx.fill();
    ctx.restore();
  }

  function drawPresetBackground(ctx, W, H, preset) {
    const grad = ctx.createLinearGradient(0, 0, W * 0.35, H);
    if (preset === 'milk-tea') {
      grad.addColorStop(0, '#fcf8f1');
      grad.addColorStop(0.55, '#f6ecdf');
      grad.addColorStop(1, '#ead8c5');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = 'rgba(183, 143, 130, 0.38)';
      ctx.lineWidth = 4;
      roundRectPath(ctx, 28, 28, W - 56, H - 56, 36);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(183, 143, 130, 0.22)';
      ctx.lineWidth = 2;
      roundRectPath(ctx, 42, 42, W - 84, H - 84, 28);
      ctx.stroke();
    } else if (preset === 'strawberry') {
      grad.addColorStop(0, '#fff5f8');
      grad.addColorStop(0.5, '#fce1ec');
      grad.addColorStop(1, '#f3c6d8');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
      for (let y = 40; y < H; y += 90) {
        for (let x = ((y / 90) % 2) * 45; x < W; x += 90) {
          ctx.beginPath();
          ctx.arc(x, y, 14, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } else if (preset === 'lavender') {
      grad.addColorStop(0, '#f7f2fc');
      grad.addColorStop(0.55, '#e9def8');
      grad.addColorStop(1, '#d9c8ef');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = 'rgba(155, 130, 196, 0.16)';
      ctx.lineWidth = 2;
      const step = 76;
      for (let i = -H; i < W + H; i += step) {
        ctx.beginPath();
        ctx.moveTo(i, 0);
        ctx.lineTo(i + H, H);
        ctx.moveTo(i, H);
        ctx.lineTo(i + H, 0);
        ctx.stroke();
      }
    } else if (preset === 'night-cocoa') {
      grad.addColorStop(0, '#33241f');
      grad.addColorStop(0.5, '#251a16');
      grad.addColorStop(1, '#18110e');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);
      const stars = [
        [110, 110, 18], [W - 120, 130, 14], [150, H - 140, 14],
        [W - 110, H - 110, 20], [W * 0.5, 68, 12], [W * 0.82, H * 0.32, 11],
        [W * 0.16, H * 0.62, 12], [W * 0.85, H * 0.72, 13]
      ];
      for (const [sx, sy, sr] of stars) {
        drawSparkle(ctx, sx, sy, sr, 'rgba(232, 197, 152, 0.45)');
      }
    } else if (preset === 'sakura') {
      grad.addColorStop(0, '#fff7f9');
      grad.addColorStop(0.55, '#fde4ee');
      grad.addColorStop(1, '#f6ccdc');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);
      const blossoms = [
        [110, 120, 34, 0.2, 0.42], [W - 110, 140, 40, -0.3, 0.38],
        [95, H * 0.48, 28, 0.5, 0.32], [W - 90, H * 0.54, 30, 0.9, 0.32],
        [130, H - 110, 38, -0.4, 0.4], [W - 120, H - 125, 36, 0.3, 0.38]
      ];
      for (const [bx, by, bs, ba, balpha] of blossoms) {
        drawSakuraPetal(ctx, bx, by, bs, ba, balpha);
      }
    } else if (preset === 'christmas') {
      grad.addColorStop(0, '#fdf5ed');
      grad.addColorStop(0.5, '#f4e0d8');
      grad.addColorStop(1, '#dfebe1');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);
      const flakes = [
        [105, 110, 26, 0.85], [W - 105, 115, 28, 0.85],
        [95, H - 115, 24, 0.8], [W - 110, H - 105, 26, 0.8],
        [84, H * 0.5, 20, 0.65], [W - 84, H * 0.52, 20, 0.65]
      ];
      for (const [fx, fy, fr, fa] of flakes) drawSnowflake(ctx, fx, fy, fr, fa);
    } else if (preset === 'halloween') {
      grad.addColorStop(0, '#36234d');
      grad.addColorStop(0.55, '#241835');
      grad.addColorStop(1, '#171022');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);
      const sparks = [
        [110, 110, 18, 'rgba(245, 174, 102, 0.55)'],
        [160, 165, 10, 'rgba(220, 176, 255, 0.45)'],
        [W - 120, H - 120, 18, 'rgba(245, 174, 102, 0.5)'],
        [115, H - 125, 15, 'rgba(220, 176, 255, 0.4)']
      ];
      for (const [sx, sy, sr, sc] of sparks) drawSparkle(ctx, sx, sy, sr, sc);
    }
  }

  function drawSolidBackground(ctx, W, H) {
    ctx.fillStyle = /^#[0-9a-f]{6}$/i.test(prefs.solidColor) ? prefs.solidColor : '#1c1918';
    ctx.fillRect(0, 0, W, H);
  }

  function drawUploadedBackground(ctx, W, H) {
    if (!uploadedBitmap) {
      // 尚未選擇照片時呈現乾淨霧面素底，不強套模板漸層
      const matte = ctx.createLinearGradient(0, 0, 0, H);
      matte.addColorStop(0, '#221e1d');
      matte.addColorStop(1, '#151211');
      ctx.fillStyle = matte;
      ctx.fillRect(0, 0, W, H);
      return;
    }
    ctx.fillStyle = '#141110';
    ctx.fillRect(0, 0, W, H);

    const iw = uploadedBitmap.width;
    const ih = uploadedBitmap.height;
    const baseScale = prefs.photoFit === 'contain'
      ? Math.min(W / iw, H / ih)
      : Math.max(W / iw, H / ih);
    const scale = baseScale * (prefs.photoZoom / 100);
    const dw = iw * scale;
    const dh = ih * scale;
    const dx = (W - dw) * (prefs.photoX / 100);
    const dy = (H - dh) * (prefs.photoY / 100);
    ctx.drawImage(uploadedBitmap, dx, dy, dw, dh);
  }

  function truncateText(ctx, text, maxWidth) {
    if (ctx.measureText(text).width <= maxWidth) return text;
    let out = String(text);
    while (out.length > 1 && ctx.measureText(out + '…').width > maxWidth) {
      out = out.slice(0, -1);
    }
    return out + '…';
  }

  function fillTextWithOptionalGlow(ctx, text, x, y, ink, inkLight) {
    if (!prefs.textGlow) {
      ctx.fillStyle = ink;
      ctx.fillText(text, x, y);
      return;
    }
    ctx.save();
    ctx.fillStyle = ink;
    ctx.shadowColor = inkLight ? 'rgba(0, 0, 0, 0.72)' : 'rgba(255, 255, 255, 0.9)';
    ctx.shadowBlur = 12;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 2;
    ctx.fillText(text, x, y);

    ctx.shadowColor = inkLight ? 'rgba(255, 255, 255, 0.55)' : 'rgba(255, 255, 255, 0.85)';
    ctx.shadowBlur = 20;
    ctx.shadowOffsetY = 0;
    ctx.fillText(text, x, y);
    ctx.restore();
  }

  function drawCard() {
    if (!currentCtx) return;
    const canvas = document.getElementById('cardCanvas');
    if (!canvas) return;

    const isStory = prefs.size === 'story';
    const W = 1080;
    const H = isStory ? 1920 : 1080;
    if (canvas.width !== W || canvas.height !== H) {
      canvas.width = W;
      canvas.height = H;
    }

    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, W, H);

    // 1. Background
    if (prefs.bgType === 'upload') {
      drawUploadedBackground(ctx, W, H);
    } else if (prefs.bgType === 'solid') {
      drawSolidBackground(ctx, W, H);
    } else {
      drawPresetBackground(ctx, W, H, prefs.bgPreset);
    }

    // 2. Theme & Typography
    const fontFamily = FONT_STACKS[prefs.fontStyle] || FONT_STACKS.serif;
    const titleScale = TITLE_SCALES[prefs.titleSize] || 1.0;
    const bodyScale = BODY_SCALES[prefs.bodySize] || 1.0;
    const ink = getActiveTextColor();
    const inkLight = isLightColor(ink);
    const [ir, ig, ib] = hexToRgb(ink);
    const softInk = `rgba(${ir}, ${ig}, ${ib}, 0.78)`;
    const subtleBorder = `rgba(${ir}, ${ig}, ${ib}, 0.22)`;
    const chipBg = inkLight ? 'rgba(255, 255, 255, 0.14)' : 'rgba(75, 51, 41, 0.08)';
    const accentBg = inkLight ? 'rgba(255, 255, 255, 0.24)' : 'rgba(75, 51, 41, 0.14)';
    const accentInk = ink;

    const items = getActiveItems();
    const activeWeek = getActiveWeek();
    const isWeekly = prefs.scope === 'week' && !!activeWeek;

    // 3. Translucent Content Panel
    const padX = isStory ? 68 : 56;
    const padY = isStory ? 112 : 52;
    const panelX = padX;
    const panelY = padY;
    const panelW = W - padX * 2;
    const panelH = H - padY * 2;
    const panelAlpha = prefs.panelOpacity / 100;

    if (panelAlpha > 0) {
      ctx.save();
      ctx.fillStyle = inkLight
        ? `rgba(18, 15, 14, ${panelAlpha})`
        : `rgba(255, 253, 249, ${panelAlpha})`;
      roundRectPath(ctx, panelX, panelY, panelW, panelH, 32);
      ctx.fill();
      ctx.strokeStyle = subtleBorder;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
    }

    const innerPadX = isStory ? 54 : 44;
    const innerPadY = isStory ? 54 : 38;
    const contentX = panelX + innerPadX;
    const contentW = panelW - innerPadX * 2;
    let cursorY = panelY + innerPadY;

    // 4. Optional Header Section（去英文模板字、去強制 emoji）
    const periodTitle = isWeekly
      ? `${currentCtx.year}.${activeWeek.label.replace('–', ' – ')}`
      : `${currentCtx.year}.${String(currentCtx.month + 1).padStart(2, '0')}`;
    const isFan = prefs.cardMode === 'fan';

    if (prefs.showHeader) {
      const headerAlign = prefs.layout === 'minimal' ? 'center' : 'left';
      const headerAnchorX = headerAlign === 'center' ? contentX + contentW / 2 : contentX;
      ctx.textAlign = headerAlign;
      ctx.textBaseline = 'top';

      ctx.font = `500 ${Math.round((isStory ? 24 : 20) * bodyScale)}px ${fontFamily}`;
      fillTextWithOptionalGlow(ctx, periodTitle, headerAnchorX, cursorY, softInk, inkLight);
      cursorY += Math.round((isStory ? 42 : 32) * bodyScale);

      const baseTitlePx = isStory ? 70 : 54;
      let titlePx = Math.round(baseTitlePx * titleScale);
      ctx.font = `700 ${titlePx}px ${fontFamily}`;
      while (titlePx > 32 && ctx.measureText(currentCtx.maid).width > contentW) {
        titlePx -= 2;
        ctx.font = `700 ${titlePx}px ${fontFamily}`;
      }
      fillTextWithOptionalGlow(ctx, currentCtx.maid, headerAnchorX, cursorY, ink, inkLight);
      cursorY += titlePx + (isStory ? 20 : 14);

      const metaParts = [];
      const unitLabel = isWeekly ? '本週' : '本月';
      if (isFan) {
        metaParts.push(items.length ? `${unitLabel}見她 ${items.length} 次` : `期待${unitLabel}排班`);
      } else if (prefs.layout !== 'minimal') {
        metaParts.push(`${unitLabel} ${items.length} 天`);
      }
      if (prefs.showAnimal && currentCtx.animal) metaParts.push(currentCtx.animal);
      if (prefs.showIg && currentCtx.ig) metaParts.push(`@${currentCtx.ig}`);

      if (metaParts.length) {
        ctx.font = `500 ${Math.round((isStory ? 24 : 20) * bodyScale)}px ${fontFamily}`;
        fillTextWithOptionalGlow(ctx, metaParts.join('  ·  '), headerAnchorX, cursorY, softInk, inkLight);
        cursorY += Math.round((isStory ? 44 : 34) * bodyScale);
      }

      if (prefs.layout !== 'minimal') {
        ctx.strokeStyle = subtleBorder;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(contentX, cursorY);
        ctx.lineTo(contentX + contentW, cursorY);
        ctx.stroke();
        cursorY += isStory ? 26 : 18;
      }
    }

    // 5. Footer Zone Calculation
    const qrSize = prefs.showQr ? (isStory ? 160 : 122) : 0;
    const footerH = prefs.showQr
      ? qrSize + 24
      : (prefs.showBrand ? (isStory ? 62 : 48) : 0);
    const footerTopY = panelY + panelH - innerPadY - footerH;
    const bodyTopY = cursorY;
    const bodyH = Math.max(160, footerTopY - bodyTopY - (footerH ? (isStory ? 20 : 14) : 0));

    const theme = {
      isStory, isWeekly, fontFamily, bodyScale, ink, inkLight, softInk, subtleBorder, chipBg, accentBg, accentInk
    };

    // 6. Body Section
    if (prefs.layout === 'minimal') {
      drawMinimalBody(ctx, contentX, bodyTopY, contentW, bodyH, items, theme);
    } else if (prefs.layout === 'calendar') {
      drawCalendarBody(ctx, contentX, bodyTopY, contentW, bodyH, getActiveDays(), theme);
    } else {
      drawListBody(ctx, contentX, bodyTopY, contentW, bodyH, items, theme);
    }

    // 7. Optional Footer Section（無強制 emoji）
    if (prefs.showBrand || prefs.showQr) {
      if (prefs.layout !== 'minimal' || panelAlpha > 0.05) {
        ctx.strokeStyle = subtleBorder;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(contentX, footerTopY - 8);
        ctx.lineTo(contentX + contentW, footerTopY - 8);
        ctx.stroke();
      }

      const textMaxW = prefs.showQr ? contentW - qrSize - 28 : contentW;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      let fy = footerTopY + 12;

      if (prefs.showBrand) {
        ctx.font = `700 ${Math.round((isStory ? 24 : 20) * bodyScale)}px ${fontFamily}`;
        fillTextWithOptionalGlow(ctx, '沫芙班表手帳', contentX, fy, ink, inkLight);
        fy += Math.round((isStory ? 34 : 28) * bodyScale);
        ctx.font = `400 ${Math.round((isStory ? 19 : 16) * bodyScale)}px ${fontFamily}`;
        fillTextWithOptionalGlow(ctx, truncateText(ctx, 'mofumaidcafe-unimade.com', textMaxW), contentX, fy, softInk, inkLight);
        fy += Math.round((isStory ? 28 : 22) * bodyScale);
      }

      if (prefs.layout === 'calendar' && prefs.showTimes && currentCtx.ruleSummary) {
        ctx.font = `400 ${Math.round((isStory ? 17 : 15) * bodyScale)}px ${fontFamily}`;
        for (const line of currentCtx.ruleSummary.slice(0, 2)) {
          if (fy + 22 <= panelY + panelH - innerPadY) {
            fillTextWithOptionalGlow(ctx, truncateText(ctx, line, textMaxW), contentX, fy, softInk, inkLight);
            fy += isStory ? 24 : 20;
          }
        }
      }

      if (prefs.showQr && globalThis.MofuQR) {
        const qx = contentX + contentW - qrSize;
        const qy = footerTopY + 8;
        ctx.save();
        ctx.fillStyle = '#ffffff';
        roundRectPath(ctx, qx - 8, qy - 8, qrSize + 16, qrSize + 16, 14);
        ctx.fill();
        globalThis.MofuQR.drawToCanvas(ctx, currentCtx.shareUrl, qx, qy, qrSize, '#2c1e19', '#ffffff');
        ctx.restore();
      }
    }

    // 8. Sync <img> preview for iOS Safari long-press save
    const previewImg = document.getElementById('cardPreviewImg');
    if (previewImg) {
      try {
        previewImg.src = canvas.toDataURL('image/png');
      } catch (e) {}
    }
  }

  // 極簡限動版型（純淨日期＋曜日＋時間，無 emoji 裝飾）
  function drawMinimalBody(ctx, x, y, w, h, items, theme) {
    const centerX = x + w / 2;
    if (!items.length) {
      ctx.save();
      ctx.font = `500 ${Math.round(34 * theme.bodyScale)}px ${theme.fontFamily}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      fillTextWithOptionalGlow(
        ctx,
        theme.isWeekly ? '本週尚無排班' : '本月尚無排班',
        centerX,
        y + h / 2,
        theme.softInk,
        theme.inkLight
      );
      ctx.restore();
      return;
    }

    const lines = items.map(item => {
      const m = currentCtx.month + 1;
      const wd = getWeekdayText(item);
      const timePart = prefs.showTimes && item.compactTimeText
        ? item.compactTimeText
        : `${item.shiftLabel}班`;
      const evPart = prefs.showEvents && item.events && item.events.length
        ? `  ${item.events[0].name}`
        : '';
      return `${m}/${item.dayNum} ${wd} ${timePart}${evPart}`;
    });

    const maxLinesSingleCol = theme.isStory ? 12 : 8;
    const cols = lines.length > maxLinesSingleCol ? 2 : 1;
    const colGap = 28;
    const colW = (w - colGap * (cols - 1)) / cols;
    const rowsPerCol = Math.ceil(lines.length / cols);

    const idealFont = cols === 1
      ? (lines.length <= 5 ? (theme.isStory ? 56 : 46) : (theme.isStory ? 42 : 34))
      : (theme.isStory ? 32 : 24);
    let fontPx = Math.round(idealFont * theme.bodyScale);

    ctx.font = `600 ${fontPx}px ${theme.fontFamily}`;
    for (const line of lines) {
      while (fontPx > 20 && ctx.measureText(line).width > colW - 12) {
        fontPx -= 2;
        ctx.font = `600 ${fontPx}px ${theme.fontFamily}`;
      }
    }

    const maxLineStep = Math.floor(h / rowsPerCol);
    const desiredStep = Math.round(fontPx * (lines.length <= 5 ? 2.15 : 1.75));
    const lineStep = Math.min(maxLineStep, desiredStep);
    if (lineStep < fontPx * 1.25) {
      fontPx = Math.max(18, Math.floor(lineStep / 1.25));
      ctx.font = `600 ${fontPx}px ${theme.fontFamily}`;
    }

    const totalBlockH = lineStep * rowsPerCol;
    const startY = y + Math.max(0, (h - totalBlockH) / 2) + lineStep / 2;

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    lines.forEach((line, idx) => {
      const col = cols === 1 ? 0 : (idx < rowsPerCol ? 0 : 1);
      const row = cols === 1 ? idx : (idx < rowsPerCol ? idx : idx - rowsPerCol);
      const lx = cols === 1 ? centerX : x + col * (colW + colGap) + colW / 2;
      const ly = startY + row * lineStep;
      fillTextWithOptionalGlow(ctx, truncateText(ctx, line, colW), lx, ly, theme.ink, theme.inkLight);
    });
  }

  function drawListBody(ctx, x, y, w, h, items, theme) {
    if (!items.length) {
      ctx.save();
      ctx.fillStyle = theme.softInk;
      ctx.font = `500 ${Math.round(30 * theme.bodyScale)}px ${theme.fontFamily}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(theme.isWeekly ? '本週尚無排班' : '本月尚無排班', x + w / 2, y + h / 2);
      ctx.restore();
      return;
    }

    const singleColMax = theme.isStory ? 11 : 6;
    const cols = items.length > singleColMax ? 2 : 1;
    const colGap = 20;
    const colW = (w - colGap * (cols - 1)) / cols;
    const rowsPerCol = Math.ceil(items.length / cols);
    const rowGap = rowsPerCol > 12 ? 8 : 12;
    const maxRowH = cols === 1 ? (theme.isStory ? 116 : 92) : (theme.isStory ? 92 : 68);
    const rowH = Math.max(40, Math.min(maxRowH, Math.floor((h - rowGap * (rowsPerCol - 1)) / rowsPerCol)));

    const compact = cols === 2 || rowH < 64;
    const dateFontPx = Math.round(Math.min(rowH * 0.36, (compact ? 23 : 30) * theme.bodyScale));
    const subFontPx = Math.round(Math.min(rowH * 0.27, (compact ? 17 : 22) * theme.bodyScale));

    items.forEach((item, idx) => {
      const col = cols === 1 ? 0 : (idx < rowsPerCol ? 0 : 1);
      const row = cols === 1 ? idx : (idx < rowsPerCol ? idx : idx - rowsPerCol);
      const rx = x + col * (colW + colGap);
      const ry = y + row * (rowH + rowGap);

      ctx.fillStyle = theme.chipBg;
      roundRectPath(ctx, rx, ry, colW, rowH, Math.min(18, rowH * 0.3));
      ctx.fill();

      const hasEvent = prefs.showEvents && item.events && item.events.length > 0;
      const padL = 18;
      const padR = 14;
      const innerW = colW - padL - padR;

      ctx.font = `700 ${Math.max(15, dateFontPx - 2)}px ${theme.fontFamily}`;
      const shiftText = `${item.shiftLabel}班`;
      const shiftPillW = Math.min(innerW * 0.44, ctx.measureText(shiftText).width + 24);
      const shiftPillH = Math.min(rowH - 12, Math.round(dateFontPx * 1.45));

      const showSecondLine = (prefs.showTimes && item.timesText) || hasEvent;
      const line1Y = showSecondLine ? ry + rowH * 0.34 : ry + rowH * 0.5;

      ctx.font = `700 ${dateFontPx}px ${theme.fontFamily}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      const dateStr = `${currentCtx.month + 1}/${item.dayNum}（${getWeekdayText(item)}）`;
      fillTextWithOptionalGlow(ctx, truncateText(ctx, dateStr, innerW - shiftPillW - 10), rx + padL, line1Y, theme.ink, theme.inkLight);

      const spx = rx + colW - padR - shiftPillW;
      const spy = line1Y - shiftPillH / 2;
      ctx.fillStyle = theme.accentBg;
      roundRectPath(ctx, spx, spy, shiftPillW, shiftPillH, shiftPillH / 2);
      ctx.fill();
      ctx.fillStyle = theme.accentInk;
      ctx.textAlign = 'center';
      ctx.font = `700 ${Math.max(14, dateFontPx - 3)}px ${theme.fontFamily}`;
      ctx.fillText(truncateText(ctx, shiftText, shiftPillW - 10), spx + shiftPillW / 2, line1Y + 1);

      if (showSecondLine && rowH >= 48) {
        const parts = [];
        if (prefs.showTimes && item.timesText) parts.push(item.timesText);
        if (hasEvent) parts.push(item.events.map(e => e.name).join(' / '));
        ctx.textAlign = 'left';
        ctx.font = `500 ${Math.max(13, subFontPx)}px ${theme.fontFamily}`;
        fillTextWithOptionalGlow(ctx, truncateText(ctx, parts.join(' · '), innerW), rx + padL, ry + rowH * 0.72, theme.softInk, theme.inkLight);
      }
    });
  }

  function drawCalendarBody(ctx, x, y, w, h, days, theme) {
    if (!days.length) return;

    const headH = Math.round(38 * theme.bodyScale);
    const gap = 8;
    const cellW = (w - gap * 6) / 7;
    const firstDow = days[0].dow;
    const totalSlots = firstDow + days.length;
    const numRows = Math.ceil(totalSlots / 7);
    const availH = h - headH - 10;
    const maxCellH = numRows === 1 ? Math.min(availH, theme.isStory ? 280 : 210) : availH;
    const cellH = Math.max(54, Math.min(maxCellH, Math.floor((availH - gap * (numRows - 1)) / numRows)));
    const gridTotalH = headH + 10 + cellH * numRows + gap * (numRows - 1);
    const topOffset = numRows === 1 ? Math.max(0, Math.floor((h - gridTotalH) / 2)) : 0;

    const weekLabels = prefs.weekdayStyle === 'jp'
      ? ['日', '月', '火', '水', '木', '金', '土']
      : ['日', '一', '二', '三', '四', '五', '六'];
    ctx.font = `600 ${Math.round(22 * theme.bodyScale)}px ${theme.fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let c = 0; c < 7; c++) {
      ctx.fillStyle = c === 3 ? theme.softInk : theme.ink;
      ctx.fillText(weekLabels[c], x + c * (cellW + gap) + cellW / 2, y + topOffset + headH / 2);
    }

    const gridTop = y + topOffset + headH + 10;
    const dayNumPx = Math.round(Math.min(cellH * 0.28, 24 * theme.bodyScale));
    const shiftPx = Math.round(Math.min(cellH * 0.28, 22 * theme.bodyScale));
    const subPx = Math.round(Math.min(cellH * 0.19, 15 * theme.bodyScale));

    days.forEach((day, idx) => {
      const slot = firstDow + idx;
      const r = Math.floor(slot / 7);
      const c = slot % 7;
      const cx = x + c * (cellW + gap);
      const cy = gridTop + r * (cellH + gap);
      const hasShift = !day.closed && day.shiftCodes.length > 0;
      const hasEvent = prefs.showEvents && day.events.length > 0;

      ctx.save();
      if (hasShift) {
        ctx.fillStyle = theme.accentBg;
      } else if (day.closed) {
        ctx.fillStyle = theme.chipBg;
        ctx.globalAlpha = 0.45;
      } else {
        ctx.fillStyle = theme.chipBg;
        ctx.globalAlpha = 0.72;
      }
      roundRectPath(ctx, cx, cy, cellW, cellH, 14);
      ctx.fill();
      ctx.restore();

      if (hasEvent) {
        ctx.strokeStyle = theme.subtleBorder;
        ctx.lineWidth = 2;
        roundRectPath(ctx, cx + 1, cy + 1, cellW - 2, cellH - 2, 13);
        ctx.stroke();
        ctx.fillStyle = theme.ink;
        ctx.beginPath();
        ctx.arc(cx + cellW - 14, cy + 14, 4, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = hasShift ? theme.accentInk : theme.softInk;
      ctx.font = `700 ${dayNumPx}px ${theme.fontFamily}`;
      ctx.fillText(String(day.dayNum), cx + 10, cy + 8);

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      if (day.closed) {
        ctx.fillStyle = theme.softInk;
        ctx.font = `500 ${Math.max(14, shiftPx - 3)}px ${theme.fontFamily}`;
        ctx.fillText('公休', cx + cellW / 2, cy + cellH * 0.62);
      } else if (hasShift) {
        ctx.fillStyle = theme.accentInk;
        ctx.font = `800 ${shiftPx}px ${theme.fontFamily}`;
        const label = day.shiftCodes.join('+');
        ctx.fillText(truncateText(ctx, label, cellW - 12), cx + cellW / 2, cy + cellH * (hasEvent && cellH >= 86 ? 0.56 : 0.62));
        if (hasEvent && cellH >= 86) {
          ctx.font = `500 ${Math.max(12, subPx)}px ${theme.fontFamily}`;
          ctx.fillText(truncateText(ctx, day.events[0].name, cellW - 12), cx + cellW / 2, cy + cellH * 0.82);
        }
      } else if (hasEvent && cellH >= 74) {
        ctx.fillStyle = theme.softInk;
        ctx.font = `500 ${Math.max(12, subPx)}px ${theme.fontFamily}`;
        ctx.fillText(truncateText(ctx, day.events[0].name, cellW - 12), cx + cellW / 2, cy + cellH * 0.68);
      }
    });
  }

  function scheduleRender(immediate = false) {
    if (renderTimer) {
      clearTimeout(renderTimer);
      renderTimer = null;
    }
    if (immediate) {
      drawCard();
      return;
    }
    renderTimer = setTimeout(() => {
      renderTimer = null;
      drawCard();
    }, 35);
  }

  async function handlePhotoUpload(file) {
    const statusEl = document.getElementById('cardPhotoStatus');
    if (!file || !file.type.startsWith('image/')) {
      if (statusEl) statusEl.textContent = '請選擇圖片檔案（JPG / PNG / WebP 等）';
      return;
    }
    if (statusEl) statusEl.textContent = '正在本機處理照片…';
    try {
      let source = null;
      if (typeof createImageBitmap === 'function') {
        try {
          source = await createImageBitmap(file, { imageOrientation: 'from-image' });
        } catch (e) {
          source = await createImageBitmap(file);
        }
      } else {
        source = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onerror = () => reject(new Error('讀取圖片失敗'));
          reader.onload = () => {
            const img = new Image();
            img.onload = () => resolve(img);
            img.onerror = () => reject(new Error('解析圖片失敗'));
            img.src = reader.result;
          };
          reader.readAsDataURL(file);
        });
      }

      const maxDim = 2200;
      let finalBitmap = source;
      if (source.width > maxDim || source.height > maxDim) {
        const ratio = Math.min(maxDim / source.width, maxDim / source.height);
        const off = document.createElement('canvas');
        off.width = Math.round(source.width * ratio);
        off.height = Math.round(source.height * ratio);
        off.getContext('2d').drawImage(source, 0, 0, off.width, off.height);
        if (typeof source.close === 'function') source.close();
        finalBitmap = off;
      }

      clearUploadedPhoto();
      uploadedBitmap = finalBitmap;
      uploadedFilename = file.name || '已選照片';
      prefs.bgType = 'upload';
      prefs.hadCustomPhoto = true;
      prefs.photoX = 50;
      prefs.photoY = 50;
      prefs.photoZoom = 100;
      savePrefs();
      syncControlsFromPrefs();
      if (statusEl) statusEl.textContent = `已載入：${uploadedFilename}（可直接在預覽圖拖曳位置）`;
      scheduleRender(true);
    } catch (err) {
      if (statusEl) statusEl.textContent = '圖片讀取失敗，請換一張再試';
    }
  }

  function downloadPng() {
    if (!currentCtx) return;
    const canvas = document.getElementById('cardCanvas');
    if (!canvas) return;
    drawCard();
    const sizeTag = prefs.size === 'story' ? '9x16' : '1x1';
    const modeTag = prefs.cardMode === 'fan' ? '推活卡' : '班表卡';
    const mStr = String(currentCtx.month + 1).padStart(2, '0');
    const scopeTag = prefs.scope === 'week' ? `_W${selectedWeekIdx + 1}` : '';
    const filename = `MOFU_${modeTag}_${currentCtx.maid}_${currentCtx.year}-${mStr}${scopeTag}_${sizeTag}.png`;

    const triggerDownload = (href, revokeLater) => {
      const a = document.createElement('a');
      a.href = href;
      a.download = filename;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      a.remove();
      if (revokeLater) setTimeout(() => URL.revokeObjectURL(href), 5000);
    };

    if (canvas.toBlob) {
      canvas.toBlob(blob => {
        if (!blob) {
          triggerDownload(canvas.toDataURL('image/png'), false);
          return;
        }
        triggerDownload(URL.createObjectURL(blob), true);
      }, 'image/png');
    } else {
      triggerDownload(canvas.toDataURL('image/png'), false);
    }
  }

  function renderWeekPicker() {
    const wrap = document.getElementById('cardWeekPicker');
    if (!wrap) return;
    wrap.classList.toggle('hidden', prefs.scope !== 'week');
    if (prefs.scope !== 'week') return;
    wrap.innerHTML = monthWeeks.map(w => {
      const active = w.index === selectedWeekIdx ? 'active' : '';
      const badge = w.shifts.length ? ` (${w.shifts.length})` : '';
      return `<button type="button" class="small ${active}" data-card-week="${w.index}">${w.label}${badge}</button>`;
    }).join('');
  }

  function syncControlsFromPrefs() {
    const setActiveGroup = (attr, value) => {
      document.querySelectorAll(`#cardModal [${attr}]`).forEach(btn => {
        btn.classList.toggle('active', btn.getAttribute(attr) === String(value));
      });
    };

    setActiveGroup('data-card-mode', prefs.cardMode);
    setActiveGroup('data-card-scope', prefs.scope);
    setActiveGroup('data-card-size', prefs.size);
    setActiveGroup('data-card-layout', prefs.layout);
    setActiveGroup('data-card-weekday', prefs.weekdayStyle);
    setActiveGroup('data-card-bgtype', prefs.bgType);
    setActiveGroup('data-card-preset', prefs.bgPreset);
    setActiveGroup('data-card-photofit', prefs.photoFit);
    setActiveGroup('data-card-textcolor', prefs.textColorMode);
    setActiveGroup('data-card-font', prefs.fontStyle);
    setActiveGroup('data-card-titlesize', prefs.titleSize);
    setActiveGroup('data-card-bodysize', prefs.bodySize);

    renderWeekPicker();

    const togglePanel = (id, show) => {
      const el = document.getElementById(id);
      if (el) el.classList.toggle('hidden', !show);
    };
    togglePanel('cardUploadOptions', prefs.bgType === 'upload');
    togglePanel('cardSolidOptions', prefs.bgType === 'solid');
    togglePanel('cardPresetOptions', prefs.bgType === 'preset');

    const solidInput = document.getElementById('cardSolidColor');
    if (solidInput) solidInput.value = prefs.solidColor;
    const customTextInput = document.getElementById('cardCustomTextColor');
    if (customTextInput) customTextInput.value = getActiveTextColor();

    const opacitySlider = document.getElementById('cardOpacitySlider');
    const opacityLabel = document.getElementById('cardOpacityVal');
    if (opacitySlider) opacitySlider.value = String(prefs.panelOpacity);
    if (opacityLabel) opacityLabel.textContent = `${prefs.panelOpacity}%`;

    const zoomSlider = document.getElementById('cardPhotoZoom');
    const zoomLabel = document.getElementById('cardPhotoZoomVal');
    if (zoomSlider) zoomSlider.value = String(prefs.photoZoom);
    if (zoomLabel) zoomLabel.textContent = `${prefs.photoZoom}%`;

    const xSlider = document.getElementById('cardPhotoX');
    const ySlider = document.getElementById('cardPhotoY');
    if (xSlider) xSlider.value = String(prefs.photoX);
    if (ySlider) ySlider.value = String(prefs.photoY);

    const statusEl = document.getElementById('cardPhotoStatus');
    if (statusEl) {
      if (prefs.bgType === 'upload' && uploadedBitmap) {
        statusEl.textContent = `已載入：${uploadedFilename}（可直接在預覽圖拖曳位置）`;
      } else if (prefs.bgType === 'upload' && prefs.hadCustomPhoto) {
        statusEl.textContent = '上次使用了自訂照片（僅本機處理不儲存），請重新選擇照片';
      } else {
        statusEl.textContent = '照片僅於本機處理，不上傳伺服器';
      }
    }

    const checks = ['showHeader', 'showTimes', 'showAnimal', 'showIg', 'showEvents', 'showBrand', 'showQr', 'textGlow'];
    for (const key of checks) {
      const el = document.getElementById('cardOpt_' + key);
      if (el) el.checked = !!prefs[key];
    }

    const previewWrap = document.getElementById('cardPreviewWrap');
    if (previewWrap) {
      previewWrap.classList.toggle('is-square', prefs.size === 'square');
      previewWrap.classList.toggle('is-draggable', prefs.bgType === 'upload' && !!uploadedBitmap);
    }
  }

  function bindEventsOnce() {
    if (isBound) return;
    isBound = true;

    const modal = document.getElementById('cardModal');
    if (!modal) return;

    modal.addEventListener('click', event => {
      if (event.target === modal) {
        modal.close();
        return;
      }
      const btn = event.target.closest('button');
      if (!btn) return;

      if (btn.dataset.cardAction === 'download') {
        downloadPng();
        return;
      }
      if (btn.dataset.cardAction === 'reset') {
        resetPrefs();
        return;
      }
      if (btn.dataset.cardAction === 'close') {
        modal.close();
        return;
      }

      let changed = false;
      if (btn.hasAttribute('data-card-mode')) { prefs.cardMode = btn.getAttribute('data-card-mode'); changed = true; }
      if (btn.hasAttribute('data-card-scope')) { prefs.scope = btn.getAttribute('data-card-scope'); changed = true; }
      if (btn.hasAttribute('data-card-week')) {
        selectedWeekIdx = Number(btn.getAttribute('data-card-week')) || 0;
        changed = true;
      }
      if (btn.hasAttribute('data-card-size')) { prefs.size = btn.getAttribute('data-card-size'); changed = true; }
      if (btn.hasAttribute('data-card-layout')) {
        const nextLayout = btn.getAttribute('data-card-layout');
        const prevLayout = prefs.layout;
        prefs.layout = nextLayout;
        if (nextLayout !== 'minimal' && prevLayout === 'minimal' && prefs.panelOpacity === 0) {
          prefs.panelOpacity = 68;
          prefs.showHeader = true;
        } else if (nextLayout === 'minimal' && prevLayout !== 'minimal') {
          prefs.panelOpacity = 0;
          prefs.textGlow = true;
        }
        changed = true;
      }
      if (btn.hasAttribute('data-card-weekday')) { prefs.weekdayStyle = btn.getAttribute('data-card-weekday'); changed = true; }
      if (btn.hasAttribute('data-card-bgtype')) {
        prefs.bgType = btn.getAttribute('data-card-bgtype');
        if (prefs.bgType === 'upload') {
          prefs.textColorMode = 'light';
        }
        changed = true;
      }
      if (btn.hasAttribute('data-card-preset')) {
        prefs.bgPreset = btn.getAttribute('data-card-preset');
        prefs.bgType = 'preset';
        prefs.textColorMode = DARK_PRESETS.has(prefs.bgPreset) ? 'light' : 'dark';
        changed = true;
      }
      if (btn.hasAttribute('data-card-photofit')) { prefs.photoFit = btn.getAttribute('data-card-photofit'); changed = true; }
      if (btn.hasAttribute('data-card-textcolor')) { prefs.textColorMode = btn.getAttribute('data-card-textcolor'); changed = true; }
      if (btn.hasAttribute('data-card-font')) { prefs.fontStyle = btn.getAttribute('data-card-font'); changed = true; }
      if (btn.hasAttribute('data-card-titlesize')) { prefs.titleSize = btn.getAttribute('data-card-titlesize'); changed = true; }
      if (btn.hasAttribute('data-card-bodysize')) { prefs.bodySize = btn.getAttribute('data-card-bodysize'); changed = true; }
      if (btn.hasAttribute('data-card-solidswatch')) {
        prefs.solidColor = btn.getAttribute('data-card-solidswatch');
        prefs.bgType = 'solid';
        prefs.textColorMode = isLightColor(prefs.solidColor) ? 'dark' : 'light';
        changed = true;
      }

      if (changed) {
        savePrefs();
        syncControlsFromPrefs();
        scheduleRender(true);
      }
    });

    modal.addEventListener('input', event => {
      const el = event.target;
      if (el.id === 'cardOpacitySlider') {
        prefs.panelOpacity = Number(el.value);
        const lbl = document.getElementById('cardOpacityVal');
        if (lbl) lbl.textContent = `${prefs.panelOpacity}%`;
        savePrefs();
        scheduleRender();
      } else if (el.id === 'cardPhotoZoom') {
        prefs.photoZoom = Number(el.value);
        const lbl = document.getElementById('cardPhotoZoomVal');
        if (lbl) lbl.textContent = `${prefs.photoZoom}%`;
        savePrefs();
        scheduleRender();
      } else if (el.id === 'cardPhotoX') {
        prefs.photoX = Number(el.value);
        savePrefs();
        scheduleRender();
      } else if (el.id === 'cardPhotoY') {
        prefs.photoY = Number(el.value);
        savePrefs();
        scheduleRender();
      } else if (el.id === 'cardSolidColor') {
        prefs.solidColor = el.value;
        prefs.bgType = 'solid';
        savePrefs();
        scheduleRender();
      } else if (el.id === 'cardCustomTextColor') {
        prefs.textColor = el.value;
        prefs.textColorMode = 'custom';
        savePrefs();
        syncControlsFromPrefs();
        scheduleRender();
      }
    });

    modal.addEventListener('change', event => {
      const el = event.target;
      if (el.id === 'cardPhotoInput' && el.files && el.files[0]) {
        handlePhotoUpload(el.files[0]);
        return;
      }
      if (el.id && el.id.startsWith('cardOpt_')) {
        const key = el.id.slice('cardOpt_'.length);
        if (key in prefs) {
          prefs[key] = el.checked;
          savePrefs();
          scheduleRender(true);
        }
      }
    });

    const wrap = document.getElementById('cardPreviewWrap');
    if (wrap) {
      wrap.addEventListener('pointerdown', event => {
        if (prefs.bgType !== 'upload' || !uploadedBitmap) return;
        dragState = {
          id: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          origX: prefs.photoX,
          origY: prefs.photoY
        };
        wrap.setPointerCapture?.(event.pointerId);
      });
      wrap.addEventListener('pointermove', event => {
        if (!dragState || event.pointerId !== dragState.id) return;
        const rect = wrap.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const dx = ((event.clientX - dragState.startX) / rect.width) * 100;
        const dy = ((event.clientY - dragState.startY) / rect.height) * 100;
        prefs.photoX = Math.max(0, Math.min(100, Math.round(dragState.origX - dx)));
        prefs.photoY = Math.max(0, Math.min(100, Math.round(dragState.origY - dy)));
        const xSlider = document.getElementById('cardPhotoX');
        const ySlider = document.getElementById('cardPhotoY');
        if (xSlider) xSlider.value = String(prefs.photoX);
        if (ySlider) ySlider.value = String(prefs.photoY);
        scheduleRender();
      });
      const endDrag = () => {
        if (!dragState) return;
        dragState = null;
        savePrefs();
      };
      wrap.addEventListener('pointerup', endDrag);
      wrap.addEventListener('pointercancel', endDrag);
    }
  }

  function open(context) {
    currentCtx = context;
    prefs = loadPrefs();
    monthWeeks = buildMonthWeeks(context);
    selectedWeekIdx = pickInitialWeekIndex(monthWeeks, context.todayStr || '');
    bindEventsOnce();
    const titleEl = document.getElementById('cardModalTitle');
    if (titleEl) titleEl.textContent = `${context.maid} · 個人班表卡`;
    syncControlsFromPrefs();
    const modal = document.getElementById('cardModal');
    if (modal && !modal.open) modal.showModal();
    scheduleRender(true);
  }

  globalThis.MofuCardGenerator = { open, drawCard, resetPrefs, FONT_STACKS };
})();
