/* MOFU Personal Schedule Card & Fan Oshi Card Canvas Generator (Stage B)
 * Pure frontend Canvas rendering, zero uploads, zero external CDNs/fonts.
 */
(() => {
  'use strict';

  const PREFS_KEY = 'mofu-card-prefs-v1';

  const DEFAULT_PREFS = {
    cardMode: 'maid',       // 'maid' | 'fan'
    size: 'story',          // 'story' (1080x1920) | 'square' (1080x1080)
    layout: 'list',         // 'list' | 'calendar'
    bgType: 'preset',       // 'preset' | 'solid' | 'upload'
    bgPreset: 'milk-tea',   // 'milk-tea' | 'strawberry' | 'lavender' | 'night-cocoa' | 'sakura' | 'christmas' | 'halloween'
    solidColor: '#f6ede4',
    photoFit: 'cover',      // 'cover' | 'contain'
    photoZoom: 100,         // 100..250
    photoX: 50,             // 0..100
    photoY: 50,             // 0..100
    panelOpacity: 72,       // 0..80
    textColorMode: 'dark',  // 'dark' | 'light' | 'custom'
    textColor: '#5a3c31',
    fontStyle: 'sans',      // 'sans' | 'serif' | 'rounded' | 'hand'
    titleSize: 'm',         // 's' | 'm' | 'l'
    bodySize: 'm',          // 's' | 'm' | 'l'
    showTimes: true,
    showAnimal: true,
    showIg: true,
    showEvents: true,
    showBrand: true,
    showQr: true
  };

  const FONT_STACKS = {
    sans: '"Noto Sans TC", "PingFang TC", "Microsoft JhengHei", "Roboto", system-ui, sans-serif',
    serif: '"Noto Serif TC", "Songti TC", "PMingLiU", "Noto Serif CJK TC", Georgia, serif',
    rounded: '"Hiragino Maru Gothic ProN", "Yuanti TC", "SF Pro Rounded", "Arial Rounded MT Bold", "Noto Sans TC", sans-serif',
    hand: '"Kaiti TC", "DFKai-SB", "BiauKai", "STKaiti", "Apple Chancery", "Noto Serif TC", cursive, serif'
  };

  const TITLE_SCALES = { s: 0.88, m: 1.0, l: 1.14 };
  const BODY_SCALES = { s: 0.88, m: 1.0, l: 1.12 };

  const DARK_PRESETS = new Set(['night-cocoa', 'halloween']);

  let prefs = loadPrefs();
  let currentCtx = null;
  let uploadedBitmap = null;
  let uploadedFilename = '';
  let renderTimer = null;
  let isBound = false;
  let dragState = null;

  function loadPrefs() {
    try {
      const raw = JSON.parse(localStorage.getItem(PREFS_KEY));
      if (raw && typeof raw === 'object') {
        const merged = { ...DEFAULT_PREFS, ...raw };
        merged.panelOpacity = Math.max(0, Math.min(80, Number(merged.panelOpacity) || 0));
        merged.photoZoom = Math.max(100, Math.min(250, Number(merged.photoZoom) || 100));
        merged.photoX = Math.max(0, Math.min(100, Number(merged.photoX) || 50));
        merged.photoY = Math.max(0, Math.min(100, Number(merged.photoY) || 50));
        if (!FONT_STACKS[merged.fontStyle]) merged.fontStyle = 'sans';
        if (!TITLE_SCALES[merged.titleSize]) merged.titleSize = 'm';
        if (!BODY_SCALES[merged.bodySize]) merged.bodySize = 'm';
        return merged;
      }
    } catch (e) {}
    return { ...DEFAULT_PREFS };
  }

  function savePrefs() {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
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
    const clean = String(hex || '#5a3c31').replace('#', '').trim();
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
    return [90, 60, 49];
  }

  function isLightColor(hex) {
    const [r, g, b] = hexToRgb(hex);
    return (0.299 * r + 0.587 * g + 0.114 * b) > 150;
  }

  function getActiveTextColor() {
    if (prefs.textColorMode === 'light') return '#fffdf9';
    if (prefs.textColorMode === 'dark') return '#5a3c31';
    return /^#[0-9a-f]{6}$/i.test(prefs.textColor) ? prefs.textColor : '#5a3c31';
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
      drawSparkle(ctx, 90, 90, 18, 'rgba(183, 143, 130, 0.55)');
      drawSparkle(ctx, W - 90, 90, 18, 'rgba(183, 143, 130, 0.55)');
      drawSparkle(ctx, 90, H - 90, 18, 'rgba(183, 143, 130, 0.55)');
      drawSparkle(ctx, W - 90, H - 90, 18, 'rgba(183, 143, 130, 0.55)');
    } else if (preset === 'strawberry') {
      grad.addColorStop(0, '#fff5f8');
      grad.addColorStop(0.5, '#fce1ec');
      grad.addColorStop(1, '#f3c6d8');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);
      // Soft polka dots
      ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
      for (let y = 40; y < H; y += 90) {
        for (let x = ((y / 90) % 2) * 45; x < W; x += 90) {
          ctx.beginPath();
          ctx.arc(x, y, 14, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.strokeStyle = 'rgba(212, 141, 168, 0.45)';
      ctx.lineWidth = 4;
      roundRectPath(ctx, 30, 30, W - 60, H - 60, 36);
      ctx.stroke();
    } else if (preset === 'lavender') {
      grad.addColorStop(0, '#f7f2fc');
      grad.addColorStop(0.55, '#e9def8');
      grad.addColorStop(1, '#d9c8ef');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);
      // Subtle diamond lattice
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
      drawSparkle(ctx, 96, 96, 20, 'rgba(155, 130, 196, 0.5)');
      drawSparkle(ctx, W - 96, H - 96, 20, 'rgba(155, 130, 196, 0.5)');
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
        drawSparkle(ctx, sx, sy, sr, 'rgba(232, 197, 152, 0.55)');
      }
      ctx.strokeStyle = 'rgba(212, 174, 136, 0.42)';
      ctx.lineWidth = 3;
      roundRectPath(ctx, 30, 30, W - 60, H - 60, 36);
      ctx.stroke();
    } else if (preset === 'sakura') {
      grad.addColorStop(0, '#fff7f9');
      grad.addColorStop(0.55, '#fde4ee');
      grad.addColorStop(1, '#f6ccdc');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);
      const blossoms = [
        [110, 120, 34, 0.2, 0.42], [W - 110, 140, 40, -0.3, 0.38],
        [95, H * 0.48, 28, 0.5, 0.32], [W - 90, H * 0.54, 30, 0.9, 0.32],
        [130, H - 110, 38, -0.4, 0.4], [W - 120, H - 125, 36, 0.3, 0.38],
        [W * 0.48, 72, 24, 0.1, 0.28], [W * 0.55, H - 72, 24, 0.6, 0.28]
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
      // Festive border frame
      ctx.strokeStyle = 'rgba(184, 86, 98, 0.42)';
      ctx.lineWidth = 5;
      roundRectPath(ctx, 28, 28, W - 56, H - 56, 36);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(92, 138, 106, 0.35)';
      ctx.lineWidth = 2.5;
      roundRectPath(ctx, 42, 42, W - 84, H - 84, 28);
      ctx.stroke();
      const flakes = [
        [105, 110, 26, 0.85], [W - 105, 115, 28, 0.85],
        [95, H - 115, 24, 0.8], [W - 110, H - 105, 26, 0.8],
        [W * 0.5, 76, 18, 0.7], [84, H * 0.5, 20, 0.65], [W - 84, H * 0.52, 20, 0.65]
      ];
      for (const [fx, fy, fr, fa] of flakes) drawSnowflake(ctx, fx, fy, fr, fa);
      drawSparkle(ctx, 165, 86, 14, 'rgba(212, 164, 72, 0.65)');
      drawSparkle(ctx, W - 165, H - 86, 14, 'rgba(212, 164, 72, 0.65)');
    } else if (preset === 'halloween') {
      grad.addColorStop(0, '#36234d');
      grad.addColorStop(0.55, '#241835');
      grad.addColorStop(1, '#171022');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);
      // Subtle crescent moon top right
      ctx.save();
      ctx.fillStyle = 'rgba(255, 214, 128, 0.42)';
      ctx.beginPath();
      ctx.arc(W - 130, 125, 42, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#2d1e41';
      ctx.beginPath();
      ctx.arc(W - 112, 115, 36, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      const sparks = [
        [110, 110, 18, 'rgba(245, 174, 102, 0.6)'],
        [160, 165, 10, 'rgba(220, 176, 255, 0.5)'],
        [W - 120, H - 120, 18, 'rgba(245, 174, 102, 0.55)'],
        [115, H - 125, 15, 'rgba(220, 176, 255, 0.45)'],
        [W * 0.5, 75, 12, 'rgba(255, 218, 138, 0.5)']
      ];
      for (const [sx, sy, sr, sc] of sparks) drawSparkle(ctx, sx, sy, sr, sc);
      ctx.strokeStyle = 'rgba(232, 158, 92, 0.4)';
      ctx.lineWidth = 3;
      roundRectPath(ctx, 30, 30, W - 60, H - 60, 36);
      ctx.stroke();
    }
  }

  function drawSolidBackground(ctx, W, H, icon) {
    ctx.fillStyle = /^#[0-9a-f]{6}$/i.test(prefs.solidColor) ? prefs.solidColor : '#f6ede4';
    ctx.fillRect(0, 0, W, H);
    const darkSolid = !isLightColor(prefs.solidColor);
    ctx.strokeStyle = darkSolid ? 'rgba(255,255,255,0.22)' : 'rgba(110,77,65,0.2)';
    ctx.lineWidth = 4;
    roundRectPath(ctx, 30, 30, W - 60, H - 60, 36);
    ctx.stroke();

    // Giant maid icon watermark
    if (icon) {
      ctx.save();
      ctx.globalAlpha = darkSolid ? 0.14 : 0.16;
      const isKaomoji = [...String(icon).replace(/[\uFE0E\uFE0F\u200D]/g, '')].length > 2;
      const fontSize = isKaomoji ? Math.round(W * 0.18) : Math.round(W * 0.44);
      ctx.font = `700 ${fontSize}px ${FONT_STACKS.sans}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = darkSolid ? '#ffffff' : '#6e4d41';
      ctx.translate(W * 0.72, H * 0.28);
      ctx.rotate(-0.14);
      ctx.fillText(icon, 0, 0);
      ctx.restore();
    }
  }

  function drawUploadedBackground(ctx, W, H) {
    if (!uploadedBitmap) {
      drawPresetBackground(ctx, W, H, prefs.bgPreset);
      return;
    }
    // Neutral backdrop for contain mode
    ctx.fillStyle = '#241b18';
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
      drawSolidBackground(ctx, W, H, currentCtx.icon);
    } else {
      drawPresetBackground(ctx, W, H, prefs.bgPreset);
    }

    // 2. Colors & Typography
    const fontFamily = FONT_STACKS[prefs.fontStyle] || FONT_STACKS.sans;
    const titleScale = TITLE_SCALES[prefs.titleSize] || 1.0;
    const bodyScale = BODY_SCALES[prefs.bodySize] || 1.0;
    const ink = getActiveTextColor();
    const inkLight = isLightColor(ink);
    const [ir, ig, ib] = hexToRgb(ink);
    const softInk = `rgba(${ir}, ${ig}, ${ib}, 0.74)`;
    const subtleBorder = `rgba(${ir}, ${ig}, ${ib}, 0.22)`;
    const chipBg = inkLight ? 'rgba(255, 255, 255, 0.16)' : 'rgba(183, 143, 130, 0.16)';
    const accentBg = inkLight ? 'rgba(244, 168, 198, 0.28)' : 'rgba(246, 210, 224, 0.85)';
    const accentInk = inkLight ? '#ffe3ee' : '#8c4260';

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
        ? `rgba(26, 19, 17, ${panelAlpha})`
        : `rgba(255, 253, 249, ${panelAlpha})`;
      roundRectPath(ctx, panelX, panelY, panelW, panelH, 36);
      ctx.fill();
      ctx.strokeStyle = subtleBorder;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }

    const innerPadX = isStory ? 54 : 44;
    const innerPadY = isStory ? 54 : 38;
    const contentX = panelX + innerPadX;
    const contentW = panelW - innerPadX * 2;
    let cursorY = panelY + innerPadY;

    // 4. Header Section
    const monthTitle = `${currentCtx.year} 年 ${currentCtx.month + 1} 月`;
    const isFan = prefs.cardMode === 'fan';
    const eyebrowText = isFan
      ? `MOFU 推活手帳 · ${monthTitle}`
      : `MOFU MAID CAFÉ · ${monthTitle} 出勤班表`;

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = softInk;
    ctx.font = `700 ${Math.round((isStory ? 24 : 20) * bodyScale)}px ${fontFamily}`;
    ctx.fillText(eyebrowText, contentX, cursorY);
    cursorY += Math.round((isStory ? 44 : 34) * bodyScale);

    // Maid Name + Icon
    const baseTitlePx = isStory ? 74 : 56;
    let titlePx = Math.round(baseTitlePx * titleScale);
    const fullNameLine = `${currentCtx.icon ? currentCtx.icon + ' ' : ''}${currentCtx.maid}`;
    ctx.font = `800 ${titlePx}px ${fontFamily}`;
    while (titlePx > 32 && ctx.measureText(fullNameLine).width > contentW) {
      titlePx -= 2;
      ctx.font = `800 ${titlePx}px ${fontFamily}`;
    }
    ctx.fillStyle = ink;
    ctx.fillText(fullNameLine, contentX, cursorY);
    cursorY += titlePx + (isStory ? 22 : 14);

    // Metadata Pills (count + optional animal + optional IG)
    const shiftCount = currentCtx.shiftsByDate.length;
    const pills = [
      {
        text: isFan
          ? (shiftCount ? `♡ 本月見她 ${shiftCount} 次` : '♡ 期待本月排班')
          : `📅 本月 ${shiftCount} 個出勤日`,
        accent: true
      }
    ];
    if (prefs.showAnimal && currentCtx.animal) {
      pills.push({ text: `🐾 ${currentCtx.animal}`, accent: false });
    }
    if (prefs.showIg && currentCtx.ig) {
      pills.push({ text: `IG @${currentCtx.ig}`, accent: false });
    }

    const pillFontPx = Math.round((isStory ? 24 : 20) * bodyScale);
    ctx.font = `700 ${pillFontPx}px ${fontFamily}`;
    const pillH = Math.round(pillFontPx * 1.75);
    let pxCursor = contentX;
    let pyCursor = cursorY;
    for (const pill of pills) {
      const tw = ctx.measureText(pill.text).width;
      const pw = Math.min(contentW, tw + 34);
      if (pxCursor + pw > contentX + contentW + 2 && pxCursor > contentX) {
        pxCursor = contentX;
        pyCursor += pillH + 10;
      }
      ctx.fillStyle = pill.accent ? accentBg : chipBg;
      roundRectPath(ctx, pxCursor, pyCursor, pw, pillH, pillH / 2);
      ctx.fill();
      ctx.fillStyle = pill.accent ? accentInk : ink;
      ctx.textBaseline = 'middle';
      ctx.fillText(truncateText(ctx, pill.text, pw - 28), pxCursor + 17, pyCursor + pillH / 2 + 1);
      pxCursor += pw + 12;
    }
    cursorY = pyCursor + pillH + (isStory ? 26 : 18);

    // Divider
    ctx.strokeStyle = subtleBorder;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(contentX, cursorY);
    ctx.lineTo(contentX + contentW, cursorY);
    ctx.stroke();
    cursorY += isStory ? 28 : 18;

    // 5. Footer Zone Calculation (reserve exact height so body NEVER overlaps footer!)
    const qrSize = prefs.showQr ? (isStory ? 168 : 126) : 0;
    const footerH = prefs.showQr
      ? qrSize + 24
      : (prefs.showBrand ? (isStory ? 66 : 52) : 12);
    const footerTopY = panelY + panelH - innerPadY - footerH;
    const bodyTopY = cursorY;
    const bodyH = Math.max(160, footerTopY - bodyTopY - (isStory ? 24 : 16));

    // 6. Body Section (List OR Mini-Calendar)
    if (prefs.layout === 'calendar') {
      drawCalendarBody(ctx, contentX, bodyTopY, contentW, bodyH, {
        isStory, fontFamily, bodyScale, ink, softInk, subtleBorder, chipBg, accentBg, accentInk
      });
    } else {
      drawListBody(ctx, contentX, bodyTopY, contentW, bodyH, {
        isStory, fontFamily, bodyScale, ink, softInk, subtleBorder, chipBg, accentBg, accentInk
      });
    }

    // 7. Footer Section (Brand + QR)
    if (prefs.showBrand || prefs.showQr) {
      ctx.strokeStyle = subtleBorder;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(contentX, footerTopY - 8);
      ctx.lineTo(contentX + contentW, footerTopY - 8);
      ctx.stroke();

      const textMaxW = prefs.showQr ? contentW - qrSize - 28 : contentW;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      let fy = footerTopY + 12;

      if (prefs.showBrand) {
        ctx.fillStyle = ink;
        ctx.font = `800 ${Math.round((isStory ? 26 : 22) * bodyScale)}px ${fontFamily}`;
        ctx.fillText('🎀 沫芙班表手帳', contentX, fy);
        fy += Math.round((isStory ? 38 : 30) * bodyScale);
        ctx.fillStyle = softInk;
        ctx.font = `500 ${Math.round((isStory ? 20 : 17) * bodyScale)}px ${fontFamily}`;
        ctx.fillText(truncateText(ctx, 'mofumaidcafe-unimade.com', textMaxW), contentX, fy);
        fy += Math.round((isStory ? 30 : 24) * bodyScale);
      }

      if (prefs.layout === 'calendar' && prefs.showTimes && currentCtx.ruleSummary) {
        ctx.fillStyle = softInk;
        ctx.font = `500 ${Math.round((isStory ? 18 : 15) * bodyScale)}px ${fontFamily}`;
        for (const line of currentCtx.ruleSummary.slice(0, 2)) {
          if (fy + 22 <= panelY + panelH - innerPadY) {
            ctx.fillText(truncateText(ctx, line, textMaxW), contentX, fy);
            fy += isStory ? 24 : 20;
          }
        }
      } else if (prefs.showQr && fy + 24 <= panelY + panelH - innerPadY) {
        ctx.fillStyle = softInk;
        ctx.font = `500 ${Math.round((isStory ? 18 : 16) * bodyScale)}px ${fontFamily}`;
        ctx.fillText(truncateText(ctx, '掃描右側 QR 查看最新即時班表', textMaxW), contentX, fy + 4);
      }

      if (prefs.showQr && globalThis.MofuQR) {
        const qx = contentX + contentW - qrSize;
        const qy = footerTopY + 8;
        ctx.save();
        ctx.fillStyle = '#ffffff';
        roundRectPath(ctx, qx - 8, qy - 8, qrSize + 16, qrSize + 16, 16);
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

  function drawListBody(ctx, x, y, w, h, theme) {
    const items = currentCtx.shiftsByDate;
    if (!items.length) {
      ctx.save();
      ctx.fillStyle = theme.softInk;
      ctx.font = `600 ${Math.round(30 * theme.bodyScale)}px ${theme.fontFamily}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('本月尚未登錄出勤班次', x + w / 2, y + h / 2);
      ctx.restore();
      return;
    }

    const singleColMax = theme.isStory ? 11 : 6;
    const cols = items.length > singleColMax ? 2 : 1;
    const colGap = 20;
    const colW = (w - colGap * (cols - 1)) / cols;
    const rowsPerCol = Math.ceil(items.length / cols);
    const rowGap = rowsPerCol > 12 ? 8 : 12;
    const maxRowH = cols === 1 ? (theme.isStory ? 104 : 84) : (theme.isStory ? 92 : 68);
    const rowH = Math.max(40, Math.min(maxRowH, Math.floor((h - rowGap * (rowsPerCol - 1)) / rowsPerCol)));

    const compact = cols === 2 || rowH < 64;
    const dateFontPx = Math.round(Math.min(rowH * 0.38, (compact ? 23 : 28) * theme.bodyScale));
    const subFontPx = Math.round(Math.min(rowH * 0.28, (compact ? 17 : 21) * theme.bodyScale));

    items.forEach((item, idx) => {
      const col = cols === 1 ? 0 : (idx < rowsPerCol ? 0 : 1);
      const row = cols === 1 ? idx : (idx < rowsPerCol ? idx : idx - rowsPerCol);
      const rx = x + col * (colW + colGap);
      const ry = y + row * (rowH + rowGap);

      // Row card background
      ctx.fillStyle = theme.chipBg;
      roundRectPath(ctx, rx, ry, colW, rowH, Math.min(18, rowH * 0.3));
      ctx.fill();

      const hasEvent = prefs.showEvents && item.events && item.events.length > 0;
      if (hasEvent) {
        ctx.fillStyle = theme.accentBg;
        roundRectPath(ctx, rx, ry, 8, rowH, 4);
        ctx.fill();
      }

      const padL = hasEvent ? 20 : 16;
      const padR = 14;
      const innerW = colW - padL - padR;

      // Shift pill on the right of line 1
      ctx.font = `800 ${Math.max(15, dateFontPx - 2)}px ${theme.fontFamily}`;
      const shiftText = `${item.shiftLabel}班`;
      const shiftPillW = Math.min(innerW * 0.44, ctx.measureText(shiftText).width + 24);
      const shiftPillH = Math.min(rowH - 12, Math.round(dateFontPx * 1.45));

      const showSecondLine = (prefs.showTimes && item.timesText) || hasEvent;
      const line1Y = showSecondLine ? ry + rowH * 0.34 : ry + rowH * 0.5;

      // Date text
      ctx.fillStyle = theme.ink;
      ctx.font = `800 ${dateFontPx}px ${theme.fontFamily}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      const dateStr = `${currentCtx.month + 1}/${item.dayNum}（${item.weekday}）`;
      ctx.fillText(truncateText(ctx, dateStr, innerW - shiftPillW - 10), rx + padL, line1Y);

      // Shift pill
      const spx = rx + colW - padR - shiftPillW;
      const spy = line1Y - shiftPillH / 2;
      ctx.fillStyle = theme.accentBg;
      roundRectPath(ctx, spx, spy, shiftPillW, shiftPillH, shiftPillH / 2);
      ctx.fill();
      ctx.fillStyle = theme.accentInk;
      ctx.textAlign = 'center';
      ctx.font = `800 ${Math.max(14, dateFontPx - 3)}px ${theme.fontFamily}`;
      ctx.fillText(truncateText(ctx, shiftText, shiftPillW - 10), spx + shiftPillW / 2, line1Y + 1);

      // Second line: times + event name
      if (showSecondLine && rowH >= 48) {
        const parts = [];
        if (prefs.showTimes && item.timesText) parts.push(item.timesText);
        if (hasEvent) parts.push(`✦ ${item.events.map(e => e.name).join(' / ')}`);
        ctx.textAlign = 'left';
        ctx.fillStyle = theme.softInk;
        ctx.font = `600 ${Math.max(13, subFontPx)}px ${theme.fontFamily}`;
        ctx.fillText(truncateText(ctx, parts.join(' · '), innerW), rx + padL, ry + rowH * 0.72);
      }
    });
  }

  function drawCalendarBody(ctx, x, y, w, h, theme) {
    const days = currentCtx.allDaysInMonth;
    if (!days.length) return;

    const headH = Math.round(38 * theme.bodyScale);
    const gap = 8;
    const cellW = (w - gap * 6) / 7;
    const firstDow = days[0].dow;
    const totalSlots = firstDow + days.length;
    const numRows = Math.ceil(totalSlots / 7);
    const availH = h - headH - 10;
    const cellH = Math.max(54, Math.floor((availH - gap * (numRows - 1)) / numRows));

    // Weekday headers
    const weekLabels = ['日', '一', '二', '三', '四', '五', '六'];
    ctx.font = `700 ${Math.round(22 * theme.bodyScale)}px ${theme.fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let c = 0; c < 7; c++) {
      ctx.fillStyle = c === 3 ? theme.softInk : theme.ink;
      ctx.fillText(weekLabels[c], x + c * (cellW + gap) + cellW / 2, y + headH / 2);
    }

    const gridTop = y + headH + 10;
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
        ctx.globalAlpha = 0.48;
      } else {
        ctx.fillStyle = theme.chipBg;
        ctx.globalAlpha = 0.72;
      }
      roundRectPath(ctx, cx, cy, cellW, cellH, 14);
      ctx.fill();
      ctx.restore();

      if (hasEvent) {
        ctx.strokeStyle = theme.accentInk;
        ctx.lineWidth = 2;
        roundRectPath(ctx, cx + 1, cy + 1, cellW - 2, cellH - 2, 13);
        ctx.stroke();
      }

      // Day number top-left
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = hasShift ? theme.accentInk : theme.softInk;
      ctx.font = `800 ${dayNumPx}px ${theme.fontFamily}`;
      ctx.fillText(String(day.dayNum), cx + 10, cy + 8);

      // Event star top-right
      if (hasEvent) {
        ctx.textAlign = 'right';
        ctx.fillStyle = theme.accentInk;
        ctx.font = `700 ${Math.max(13, dayNumPx - 4)}px ${theme.fontFamily}`;
        ctx.fillText('✦', cx + cellW - 9, cy + 8);
      }

      // Center status
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      if (day.closed) {
        ctx.fillStyle = theme.softInk;
        ctx.font = `600 ${Math.max(14, shiftPx - 3)}px ${theme.fontFamily}`;
        ctx.fillText('公休', cx + cellW / 2, cy + cellH * 0.62);
      } else if (hasShift) {
        ctx.fillStyle = theme.accentInk;
        ctx.font = `900 ${shiftPx}px ${theme.fontFamily}`;
        const label = day.shiftCodes.join('+');
        ctx.fillText(truncateText(ctx, label, cellW - 12), cx + cellW / 2, cy + cellH * (hasEvent && cellH >= 86 ? 0.56 : 0.62));
        if (hasEvent && cellH >= 86) {
          ctx.font = `600 ${Math.max(12, subPx)}px ${theme.fontFamily}`;
          ctx.fillText(truncateText(ctx, day.events[0].name, cellW - 12), cx + cellW / 2, cy + cellH * 0.82);
        }
      } else if (hasEvent && cellH >= 74) {
        ctx.fillStyle = theme.softInk;
        ctx.font = `600 ${Math.max(12, subPx)}px ${theme.fontFamily}`;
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
      if (statusEl) statusEl.textContent = '請選擇圖片檔案（JPG / PNG / WebP 等）。';
      return;
    }
    if (statusEl) statusEl.textContent = '正在於本機處理圖片（不會上傳至伺服器）…';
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

      // Downscale oversized mobile photos locally so canvas stays fast & smooth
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
      prefs.photoX = 50;
      prefs.photoY = 50;
      prefs.photoZoom = 100;
      savePrefs();
      syncControlsFromPrefs();
      if (statusEl) statusEl.textContent = `✓ 已載入本機圖片：${uploadedFilename}（可拖曳預覽圖或用滑桿微調位置）`;
      scheduleRender(true);
    } catch (err) {
      if (statusEl) statusEl.textContent = '圖片讀取失敗，請換一張圖片再試。';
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
    const filename = `MOFU_${modeTag}_${currentCtx.maid}_${currentCtx.year}-${mStr}_${sizeTag}.png`;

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

  function syncControlsFromPrefs() {
    const setActiveGroup = (attr, value) => {
      document.querySelectorAll(`#cardModal [${attr}]`).forEach(btn => {
        btn.classList.toggle('active', btn.getAttribute(attr) === String(value));
      });
    };

    setActiveGroup('data-card-mode', prefs.cardMode);
    setActiveGroup('data-card-size', prefs.size);
    setActiveGroup('data-card-layout', prefs.layout);
    setActiveGroup('data-card-bgtype', prefs.bgType);
    setActiveGroup('data-card-preset', prefs.bgPreset);
    setActiveGroup('data-card-photofit', prefs.photoFit);
    setActiveGroup('data-card-textcolor', prefs.textColorMode);
    setActiveGroup('data-card-font', prefs.fontStyle);
    setActiveGroup('data-card-titlesize', prefs.titleSize);
    setActiveGroup('data-card-bodysize', prefs.bodySize);

    const togglePanel = (id, show) => {
      const el = document.getElementById(id);
      if (el) el.classList.toggle('hidden', !show);
    };
    togglePanel('cardPresetOptions', prefs.bgType === 'preset');
    togglePanel('cardSolidOptions', prefs.bgType === 'solid');
    togglePanel('cardUploadOptions', prefs.bgType === 'upload');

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
        statusEl.textContent = `✓ 已載入本機圖片：${uploadedFilename}（可拖曳預覽圖或用滑桿微調位置）`;
      } else if (prefs.bgType === 'upload') {
        statusEl.textContent = '📷 上次使用了自訂背景照片（基於隱私不存於瀏覽器，請重新選擇圖片）';
      } else {
        statusEl.textContent = '圖片僅於本機瀏覽器處理，絕不上傳伺服器。';
      }
    }

    const checks = ['showTimes', 'showAnimal', 'showIg', 'showEvents', 'showBrand', 'showQr'];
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
      if (btn.hasAttribute('data-card-size')) { prefs.size = btn.getAttribute('data-card-size'); changed = true; }
      if (btn.hasAttribute('data-card-layout')) { prefs.layout = btn.getAttribute('data-card-layout'); changed = true; }
      if (btn.hasAttribute('data-card-bgtype')) { prefs.bgType = btn.getAttribute('data-card-bgtype'); changed = true; }
      if (btn.hasAttribute('data-card-preset')) {
        prefs.bgPreset = btn.getAttribute('data-card-preset');
        prefs.bgType = 'preset';
        // 自動搭配深淺字色方便閱讀，使用者仍可手動切換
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

    // Drag to reposition uploaded photo on preview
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
    bindEventsOnce();
    const titleEl = document.getElementById('cardModalTitle');
    if (titleEl) titleEl.textContent = `🎨 ${context.maid} · 個人班表卡`;
    syncControlsFromPrefs();
    const modal = document.getElementById('cardModal');
    if (modal && !modal.open) modal.showModal();
    scheduleRender(true);
  }

  globalThis.MofuCardGenerator = { open, drawCard, resetPrefs, FONT_STACKS };
})();
