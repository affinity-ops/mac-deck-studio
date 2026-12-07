"use strict";

/**
 * Pure zero-dependency ISO/IEC 18004 QR Code encoder (Byte mode, EC Level M, Versions 1..6).
 * Returns a boolean module matrix so callers can render crisp SVG via createElementNS (zero innerHTML).
 */

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(function initGalois() {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(ecLen) {
  let poly = [1];
  for (let i = 0; i < ecLen; i++) {
    const next = new Array(poly.length + 1).fill(0);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEc(dataBytes, ecLen) {
  const gen = rsGeneratorPoly(ecLen);
  const rem = new Uint8Array(ecLen);
  for (let i = 0; i < dataBytes.length; i++) {
    const factor = dataBytes[i] ^ rem[0];
    for (let j = 0; j < ecLen - 1; j++) rem[j] = rem[j + 1];
    rem[ecLen - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecLen; j++) {
        rem[j] ^= gfMul(gen[j + 1], factor);
      }
    }
  }
  return Array.from(rem);
}

// EC Level M table (Versions 1..6: up to 106 UTF-8 bytes)
const VERSION_SPECS_M = [
  { version: 1, size: 21, dataCodewords: 16, blocks: 1, ecPerBlock: 10, align: [] },
  { version: 2, size: 25, dataCodewords: 28, blocks: 1, ecPerBlock: 16, align: [6, 18] },
  { version: 3, size: 29, dataCodewords: 44, blocks: 1, ecPerBlock: 26, align: [6, 22] },
  { version: 4, size: 33, dataCodewords: 64, blocks: 2, ecPerBlock: 18, align: [6, 26] },
  { version: 5, size: 37, dataCodewords: 86, blocks: 2, ecPerBlock: 24, align: [6, 30] },
  { version: 6, size: 41, dataCodewords: 108, blocks: 4, ecPerBlock: 16, align: [6, 34] }
];

function computeFormatBits(maskPattern) {
  // EC Level M = 00
  const data = (0b00 << 3) | (maskPattern & 0x07);
  let rem = data << 10;
  const poly = 0x537;
  for (let i = 14; i >= 10; i--) {
    if ((rem >> i) & 1) rem ^= poly << (i - 10);
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function buildCodewords(bytes, spec) {
  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
  };

  // Mode indicator: Byte (0100)
  pushBits(0b0100, 4);
  // Character count (8 bits for versions 1..9)
  pushBits(bytes.length, 8);
  for (let i = 0; i < bytes.length; i++) pushBits(bytes[i], 8);

  const maxBits = spec.dataCodewords * 8;
  const termLen = Math.min(4, maxBits - bits.length);
  pushBits(0, termLen);
  while (bits.length % 8 !== 0) bits.push(0);

  const data = [];
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
    data.push(b);
  }
  const padBytes = [0xec, 0x11];
  let padIdx = 0;
  while (data.length < spec.dataCodewords) {
    data.push(padBytes[padIdx & 1]);
    padIdx++;
  }

  // Split into equal blocks (all EC-M versions 1..6 have uniform block sizes)
  const blockDataLen = spec.dataCodewords / spec.blocks;
  const dataBlocks = [];
  const ecBlocks = [];
  for (let b = 0; b < spec.blocks; b++) {
    const slice = data.slice(b * blockDataLen, (b + 1) * blockDataLen);
    dataBlocks.push(slice);
    ecBlocks.push(rsComputeEc(slice, spec.ecPerBlock));
  }

  const finalCodewords = [];
  for (let i = 0; i < blockDataLen; i++) {
    for (let b = 0; b < spec.blocks; b++) finalCodewords.push(dataBlocks[b][i]);
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (let b = 0; b < spec.blocks; b++) finalCodewords.push(ecBlocks[b][i]);
  }
  return finalCodewords;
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

function createMatrix(spec) {
  const n = spec.size;
  const mod = Array.from({ length: n }, () => new Array(n).fill(false));
  const isFunc = Array.from({ length: n }, () => new Array(n).fill(false));

  const setFunc = (r, c, dark) => {
    if (r < 0 || c < 0 || r >= n || c >= n) return;
    mod[r][c] = Boolean(dark);
    isFunc[r][c] = true;
  };

  const drawFinder = (top, left) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = top + dr;
        const c = left + dc;
        if (r < 0 || c < 0 || r >= n || c >= n) continue;
        const dist = Math.max(Math.abs(dr - 3), Math.abs(dc - 3));
        const dark = dist === 0 || dist === 1 || dist === 3;
        setFunc(r, c, dark);
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, n - 7);
  drawFinder(n - 7, 0);

  // Timing patterns
  for (let i = 8; i < n - 8; i++) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  // Alignment patterns
  const pos = spec.align;
  for (let i = 0; i < pos.length; i++) {
    for (let j = 0; j < pos.length; j++) {
      const cr = pos[i];
      const cc = pos[j];
      if ((cr === 6 && cc === 6) || (cr === 6 && cc === n - 7) || (cr === n - 7 && cc === 6)) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dist = Math.max(Math.abs(dr), Math.abs(dc));
          setFunc(cr + dr, cc + dc, dist === 0 || dist === 2);
        }
      }
    }
  }

  // Reserve format info areas + dark module
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      isFunc[8][i] = true;
      isFunc[i][8] = true;
    }
  }
  for (let i = n - 8; i < n; i++) {
    isFunc[8][i] = true;
    isFunc[i][8] = true;
  }
  setFunc(n - 8, 8, true);

  return { mod, isFunc };
}

function applyFormat(mod, n, mask) {
  const bits = computeFormatBits(mask);
  const getBit = (i) => ((bits >> i) & 1) !== 0;

  // Around top-left finder
  for (let i = 0; i <= 5; i++) mod[8][i] = getBit(14 - i);
  mod[8][7] = getBit(8);
  mod[8][8] = getBit(7);
  mod[7][8] = getBit(6);
  for (let i = 0; i <= 5; i++) mod[5 - i][8] = getBit(5 - i);

  // Bottom-left and top-right
  for (let i = 0; i < 7; i++) mod[n - 1 - i][8] = getBit(14 - i);
  for (let i = 0; i < 8; i++) mod[8][n - 8 + i] = getBit(7 - i);
}

function penaltyScore(mod, n) {
  let score = 0;
  for (let r = 0; r < n; r++) {
    let run = 1;
    for (let c = 1; c < n; c++) {
      if (mod[r][c] === mod[r][c - 1]) {
        run++;
        if (run === 5) score += 3;
        else if (run > 5) score += 1;
      } else {
        run = 1;
      }
    }
  }
  for (let c = 0; c < n; c++) {
    let run = 1;
    for (let r = 1; r < n; r++) {
      if (mod[r][c] === mod[r - 1][c]) {
        run++;
        if (run === 5) score += 3;
        else if (run > 5) score += 1;
      } else {
        run = 1;
      }
    }
  }
  for (let r = 0; r < n - 1; r++) {
    for (let c = 0; c < n - 1; c++) {
      const v = mod[r][c];
      if (v === mod[r][c + 1] && v === mod[r + 1][c] && v === mod[r + 1][c + 1]) {
        score += 3;
      }
    }
  }
  return score;
}

function encodeQrMatrix(text) {
  const bytes = Buffer.from(String(text || ""), "utf8");
  const spec = VERSION_SPECS_M.find((s) => bytes.length <= s.dataCodewords - 2);
  if (!spec) {
    throw new Error("QR payload too long (max 106 UTF-8 bytes)");
  }

  const codewords = buildCodewords(bytes, spec);
  const totalBits = codewords.length * 8;
  const n = spec.size;
  const base = createMatrix(spec);

  // Place data bits in zigzag columns
  let bitIdx = 0;
  let upward = true;
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < n; step++) {
      const r = upward ? n - 1 - step : step;
      for (let dx = 0; dx < 2; dx++) {
        const c = right - dx;
        if (base.isFunc[r][c]) continue;
        let dark = false;
        if (bitIdx < totalBits) {
          dark = ((codewords[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1) !== 0;
          bitIdx++;
        }
        base.mod[r][c] = dark;
      }
    }
    upward = !upward;
  }

  // Pick mask pattern with lowest penalty score
  let bestMask = 0;
  let bestScore = Infinity;
  let bestMod = null;

  for (let mask = 0; mask < 8; mask++) {
    const candidate = base.mod.map((row) => row.slice());
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (!base.isFunc[r][c] && maskBit(mask, r, c)) {
          candidate[r][c] = !candidate[r][c];
        }
      }
    }
    applyFormat(candidate, n, mask);
    const sc = penaltyScore(candidate, n);
    if (sc < bestScore) {
      bestScore = sc;
      bestMask = mask;
      bestMod = candidate;
    }
  }

  return {
    version: spec.version,
    size: n,
    mask: bestMask,
    modules: bestMod
  };
}

module.exports = {
  encodeQrMatrix
};
