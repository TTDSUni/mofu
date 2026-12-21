/* Pure-JS ISO/IEC 18004 QR Code Generator (Byte Mode, ECC Level M, Versions 1-10)
 * Zero external dependencies, CSP script-src 'self' safe.
 */
(() => {
  'use strict';

  // GF(256) with primitive polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11d)
  const EXP = new Uint8Array(512);
  const LOG = new Uint8Array(256);
  {
    let x = 1;
    for (let i = 0; i < 255; i++) {
      EXP[i] = x;
      LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
  }

  function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return EXP[LOG[a] + LOG[b]];
  }

  function rsGeneratorPoly(degree) {
    let poly = [1];
    for (let i = 0; i < degree; i++) {
      const next = new Array(poly.length + 1).fill(0);
      const factor = EXP[i];
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], factor);
      }
      poly = next;
    }
    return poly;
  }

  function rsEncode(data, ecCount) {
    const gen = rsGeneratorPoly(ecCount);
    const rem = new Uint8Array(ecCount);
    for (let i = 0; i < data.length; i++) {
      const factor = data[i] ^ rem[0];
      rem.copyWithin(0, 1);
      rem[ecCount - 1] = 0;
      if (factor !== 0) {
        for (let j = 0; j < ecCount; j++) {
          rem[j] ^= gfMul(gen[j + 1], factor);
        }
      }
    }
    return rem;
  }

  // ECC Level M table for Versions 1..10:
  // [version, totalCodewords, ecPerBlock, blocksGroup1, dataPerBlockG1, blocksGroup2, dataPerBlockG2]
  const VERSION_M = [
    null,
    [1, 26, 10, 1, 16, 0, 0],
    [2, 44, 16, 1, 28, 0, 0],
    [3, 70, 26, 1, 44, 0, 0],
    [4, 100, 18, 2, 32, 0, 0],
    [5, 134, 24, 2, 43, 0, 0],
    [6, 172, 16, 4, 27, 0, 0],
    [7, 196, 18, 4, 31, 0, 0],
    [8, 242, 22, 2, 38, 2, 39],
    [9, 292, 22, 3, 36, 2, 37],
    [10, 346, 26, 4, 43, 1, 44]
  ];

  const ALIGN_POS = [
    null,
    [],
    [6, 18],
    [6, 22],
    [6, 26],
    [6, 30],
    [6, 34],
    [6, 22, 38],
    [6, 24, 42],
    [6, 26, 46],
    [6, 28, 50]
  ];

  // Precomputed 18-bit version info for versions 7..10 (Golay (18,6))
  const VERSION_INFO = {
    7: 0x07c94,
    8: 0x085bc,
    9: 0x09a99,
    10: 0x0a4d3
  };

  function calcFormatBits(mask) {
    // ECC Level M = 00 (2 bits), followed by 3-bit mask
    const data = (0b00 << 3) | (mask & 7);
    let rem = data << 10;
    for (let i = 14; i >= 10; i--) {
      if ((rem >>> i) & 1) rem ^= 0x537 << (i - 10);
    }
    return ((data << 10) | rem) ^ 0x5412;
  }

  function pickVersion(byteLen) {
    for (let v = 1; v <= 10; v++) {
      const info = VERSION_M[v];
      const totalData = info[3] * info[4] + info[5] * info[6];
      const countBits = v <= 9 ? 8 : 16;
      const neededBits = 4 + countBits + byteLen * 8;
      if (neededBits <= totalData * 8) return v;
    }
    throw new Error('QR payload too long');
  }

  function buildCodewords(bytes, version) {
    const [, , ecPerBlock, g1Count, g1Data, g2Count, g2Data] = VERSION_M[version];
    const totalData = g1Count * g1Data + g2Count * g2Data;
    const bits = [];
    const pushBits = (val, len) => {
      for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
    };

    // Mode: Byte (0100)
    pushBits(0b0100, 4);
    pushBits(bytes.length, version <= 9 ? 8 : 16);
    for (const b of bytes) pushBits(b, 8);

    // Terminator (up to 4 zeros)
    const maxBits = totalData * 8;
    const termLen = Math.min(4, maxBits - bits.length);
    for (let i = 0; i < termLen; i++) bits.push(0);
    // Pad to byte boundary
    while (bits.length % 8 !== 0) bits.push(0);

    const dataCodewords = [];
    for (let i = 0; i < bits.length; i += 8) {
      let b = 0;
      for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
      dataCodewords.push(b);
    }
    // Pad alternating 0xEC, 0x11
    let padToggle = true;
    while (dataCodewords.length < totalData) {
      dataCodewords.push(padToggle ? 0xec : 0x11);
      padToggle = !padToggle;
    }

    // Split blocks & generate RS ECC
    const blocks = [];
    const ecBlocks = [];
    let offset = 0;
    for (let i = 0; i < g1Count; i++) {
      const blk = dataCodewords.slice(offset, offset + g1Data);
      offset += g1Data;
      blocks.push(blk);
      ecBlocks.push(rsEncode(blk, ecPerBlock));
    }
    for (let i = 0; i < g2Count; i++) {
      const blk = dataCodewords.slice(offset, offset + g2Data);
      offset += g2Data;
      blocks.push(blk);
      ecBlocks.push(rsEncode(blk, ecPerBlock));
    }

    // Interleave data then ECC
    const out = [];
    const maxDataLen = Math.max(g1Data, g2Data);
    for (let i = 0; i < maxDataLen; i++) {
      for (const blk of blocks) {
        if (i < blk.length) out.push(blk[i]);
      }
    }
    for (let i = 0; i < ecPerBlock; i++) {
      for (const ec of ecBlocks) out.push(ec[i]);
    }
    return out;
  }

  function createMatrix(version) {
    const size = version * 4 + 17;
    const modules = Array.from({ length: size }, () => new Uint8Array(size));
    const isFunc = Array.from({ length: size }, () => new Uint8Array(size));

    const setFunc = (r, c, dark) => {
      if (r < 0 || c < 0 || r >= size || c >= size) return;
      modules[r][c] = dark ? 1 : 0;
      isFunc[r][c] = 1;
    };

    const drawFinder = (r0, c0) => {
      for (let dr = -1; dr <= 7; dr++) {
        for (let dc = -1; dc <= 7; dc++) {
          const r = r0 + dr, c = c0 + dc;
          if (r < 0 || c < 0 || r >= size || c >= size) continue;
          const dark =
            dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6 &&
            (dr === 0 || dr === 6 || dc === 0 || dc === 6 ||
              (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
          setFunc(r, c, dark);
        }
      }
    };

    drawFinder(0, 0);
    drawFinder(0, size - 7);
    drawFinder(size - 7, 0);

    // Alignment patterns
    const aligns = ALIGN_POS[version];
    for (const r of aligns) {
      for (const c of aligns) {
        if (isFunc[r][c]) continue;
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
            setFunc(r + dr, c + dc, dark);
          }
        }
      }
    }

    // Timing patterns
    for (let i = 8; i < size - 8; i++) {
      if (!isFunc[6][i]) setFunc(6, i, i % 2 === 0);
      if (!isFunc[i][6]) setFunc(i, 6, i % 2 === 0);
    }

    // Dark module + reserve format info areas
    setFunc(size - 8, 8, true);
    for (let i = 0; i < 9; i++) {
      if (!isFunc[8][i]) setFunc(8, i, false);
      if (!isFunc[i][8]) setFunc(i, 8, false);
    }
    for (let i = 0; i < 8; i++) {
      if (!isFunc[8][size - 1 - i]) setFunc(8, size - 1 - i, false);
      if (!isFunc[size - 1 - i][8]) setFunc(size - 1 - i, 8, false);
    }

    // Version info for versions >= 7
    if (version >= 7) {
      const vbits = VERSION_INFO[version];
      for (let i = 0; i < 18; i++) {
        const dark = ((vbits >>> i) & 1) === 1;
        const a = Math.floor(i / 3);
        const b = size - 11 + (i % 3);
        setFunc(a, b, dark);
        setFunc(b, a, dark);
      }
    }

    return { size, modules, isFunc };
  }

  function placeDataBits(size, modules, isFunc, codewords) {
    let bitIdx = 0;
    const totalBits = codewords.length * 8;
    let upward = true;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let step = 0; step < size; step++) {
        const r = upward ? size - 1 - step : step;
        for (let dx = 0; dx < 2; dx++) {
          const c = right - dx;
          if (isFunc[r][c]) continue;
          let dark = 0;
          if (bitIdx < totalBits) {
            dark = (codewords[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1;
            bitIdx++;
          }
          modules[r][c] = dark;
        }
      }
      upward = !upward;
    }
  }

  function maskBit(mask, r, c) {
    switch (mask) {
      case 0: return (r + c) % 2 === 0;
      case 1: return r % 2 === 0;
      case 2: return c % 3 === 0;
      case 3: return (r + c) % 3 === 0;
      case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
      case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
      case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
      case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
      default: return false;
    }
  }

  function applyMaskAndFormat(size, baseModules, isFunc, mask) {
    const m = baseModules.map((row, r) => {
      const next = new Uint8Array(row);
      for (let c = 0; c < size; c++) {
        if (!isFunc[r][c] && maskBit(mask, r, c)) next[c] ^= 1;
      }
      return next;
    });

    const fbits = calcFormatBits(mask);
    // Around top-left finder
    for (let i = 0; i <= 5; i++) m[8][i] = (fbits >>> (14 - i)) & 1;
    m[8][7] = (fbits >>> 8) & 1;
    m[8][8] = (fbits >>> 7) & 1;
    m[7][8] = (fbits >>> 6) & 1;
    for (let i = 0; i <= 5; i++) m[5 - i][8] = (fbits >>> (5 - i)) & 1;

    // Top-right & bottom-left
    for (let i = 0; i < 8; i++) m[8][size - 1 - i] = (fbits >>> i) & 1;
    for (let i = 0; i < 7; i++) m[size - 7 + i][8] = (fbits >>> (14 - i)) & 1;

    return m;
  }

  function penaltyScore(size, m) {
    let score = 0;
    // Rule 1: adjacent same-color runs
    for (let r = 0; r < size; r++) {
      let run = 1;
      for (let c = 1; c < size; c++) {
        if (m[r][c] === m[r][c - 1]) {
          run++;
          if (run === 5) score += 3;
          else if (run > 5) score += 1;
        } else run = 1;
      }
    }
    for (let c = 0; c < size; c++) {
      let run = 1;
      for (let r = 1; r < size; r++) {
        if (m[r][c] === m[r - 1][c]) {
          run++;
          if (run === 5) score += 3;
          else if (run > 5) score += 1;
        } else run = 1;
      }
    }
    // Rule 2: 2x2 blocks
    for (let r = 0; r < size - 1; r++) {
      for (let c = 0; c < size - 1; c++) {
        const v = m[r][c];
        if (v === m[r][c + 1] && v === m[r + 1][c] && v === m[r + 1][c + 1]) score += 3;
      }
    }
    // Rule 3: finder-like patterns
    const matchFinder = (arr) => {
      let count = 0;
      for (let i = 0; i <= arr.length - 11; i++) {
        if (
          (arr[i] === 1 && arr[i + 1] === 0 && arr[i + 2] === 1 && arr[i + 3] === 1 && arr[i + 4] === 1 && arr[i + 5] === 0 && arr[i + 6] === 1 &&
            arr[i + 7] === 0 && arr[i + 8] === 0 && arr[i + 9] === 0 && arr[i + 10] === 0) ||
          (arr[i] === 0 && arr[i + 1] === 0 && arr[i + 2] === 0 && arr[i + 3] === 0 &&
            arr[i + 4] === 1 && arr[i + 5] === 0 && arr[i + 6] === 1 && arr[i + 7] === 1 && arr[i + 8] === 1 && arr[i + 9] === 0 && arr[i + 10] === 1)
        ) count++;
      }
      return count * 40;
    };
    for (let r = 0; r < size; r++) score += matchFinder(m[r]);
    const colArr = new Uint8Array(size);
    for (let c = 0; c < size; c++) {
      for (let r = 0; r < size; r++) colArr[r] = m[r][c];
      score += matchFinder(colArr);
    }
    // Rule 4: dark ratio balance
    let darkCount = 0;
    for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) darkCount += m[r][c];
    const k = Math.floor(Math.abs(darkCount * 20 - size * size * 10) / (size * size));
    score += k * 10;
    return score;
  }

  function encode(text) {
    const bytes = new TextEncoder().encode(String(text));
    const version = pickVersion(bytes.length);
    const codewords = buildCodewords(bytes, version);
    const { size, modules, isFunc } = createMatrix(version);
    placeDataBits(size, modules, isFunc, codewords);

    let bestMatrix = null;
    let bestScore = Infinity;
    for (let mask = 0; mask < 8; mask++) {
      const candidate = applyMaskAndFormat(size, modules, isFunc, mask);
      const s = penaltyScore(size, candidate);
      if (s < bestScore) {
        bestScore = s;
        bestMatrix = candidate;
      }
    }
    return { size, modules: bestMatrix };
  }

  function drawToCanvas(ctx, text, x, y, pixelSize, fg = '#2c1e19', bg = '#ffffff') {
    const { size, modules } = encode(text);
    const quiet = 2;
    const total = size + quiet * 2;
    const cell = pixelSize / total;
    ctx.save();
    ctx.fillStyle = bg;
    ctx.fillRect(x, y, pixelSize, pixelSize);
    ctx.fillStyle = fg;
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (modules[r][c]) {
          const rx = Math.floor(x + (c + quiet) * cell);
          const ry = Math.floor(y + (r + quiet) * cell);
          const rw = Math.ceil(x + (c + quiet + 1) * cell) - rx;
          const rh = Math.ceil(y + (r + quiet + 1) * cell) - ry;
          ctx.fillRect(rx, ry, rw, rh);
        }
      }
    }
    ctx.restore();
  }

  globalThis.MofuQR = { encode, drawToCanvas };
})();
