import * as THREE from 'three';

export interface ProceduralTextures {
  terrainMap: THREE.CanvasTexture;
  terrainNormalMap: THREE.CanvasTexture;
  terrainRoughnessMap: THREE.CanvasTexture;
  terrainBumpMap: THREE.CanvasTexture;
  barkMap: THREE.CanvasTexture;
  barkNormalMap: THREE.CanvasTexture;
  barkRoughnessMap: THREE.CanvasTexture;
  stoneMap: THREE.CanvasTexture;
  stoneNormalMap: THREE.CanvasTexture;
  stoneRoughnessMap: THREE.CanvasTexture;
  foliageMap: THREE.CanvasTexture;
  foliageNormalMap: THREE.CanvasTexture;
  fabricNormalMap: THREE.CanvasTexture;
  leatherNormalMap: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
  hearthGlowMap: THREE.CanvasTexture;
  softParticleMap: THREE.CanvasTexture;
  footprintMap: THREE.CanvasTexture;
  dungeonFloorMap: THREE.CanvasTexture;
  dungeonFloorNormalMap: THREE.CanvasTexture;
  dungeonFloorRoughnessMap: THREE.CanvasTexture;
  dungeonWallMap: THREE.CanvasTexture;
  dungeonWallNormalMap: THREE.CanvasTexture;
  dungeonWallRoughnessMap: THREE.CanvasTexture;
  dungeonRuneMap: THREE.CanvasTexture;
  dungeonMetalNormalMap: THREE.CanvasTexture;
  dispose: () => void;
}

function hash2(ix: number, iy: number, seed: number): number {
  let n = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041)) | 0;
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177) | 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function periodicNoise(u: number, v: number, period: number, seed: number): number {
  const x = u * period;
  const y = v * period;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);

  const ix0 = ((x0 % period) + period) % period;
  const iy0 = ((y0 % period) + period) % period;
  const ix1 = (ix0 + 1) % period;
  const iy1 = (iy0 + 1) % period;

  const n00 = hash2(ix0, iy0, seed);
  const n10 = hash2(ix1, iy0, seed);
  const n01 = hash2(ix0, iy1, seed);
  const n11 = hash2(ix1, iy1, seed);

  const nx0 = n00 + (n10 - n00) * sx;
  const nx1 = n01 + (n11 - n01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

function periodicFbm(u: number, v: number, basePeriod: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let p = basePeriod;
  for (let o = 0; o < octaves; o++) {
    sum += periodicNoise(u, v, p, seed + o * 97) * amp;
    norm += amp;
    amp *= 0.5;
    p *= 2;
  }
  return sum / norm;
}

function heightToNormalCanvas(
  heights: Float32Array,
  size: number,
  strength: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;

      const hL = heights[y * size + xm];
      const hR = heights[y * size + xp];
      const hU = heights[ym * size + x];
      const hD = heights[yp * size + x];

      const dx = (hL - hR) * strength;
      const dy = (hU - hD) * strength;
      const dz = 1.0;
      const invLen = 1 / Math.hypot(dx, dy, dz);

      const idx = (y * size + x) * 4;
      data[idx] = Math.max(0, Math.min(255, Math.round((dx * invLen * 0.5 + 0.5) * 255)));
      data[idx + 1] = Math.max(0, Math.min(255, Math.round((dy * invLen * 0.5 + 0.5) * 255)));
      data[idx + 2] = Math.max(0, Math.min(255, Math.round((dz * invLen * 0.5 + 0.5) * 255)));
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function configureMap(
  tex: THREE.CanvasTexture,
  isColor: boolean,
  maxAnisotropy: number
): THREE.CanvasTexture {
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTextures {
  // ---------------------------------------------------------------------------
  // 1. Forest Floor PBR Suite (Albedo + Normal + Roughness + Bump, 512x512)
  // ---------------------------------------------------------------------------
  const tSize = 512;
  const terrainHeight = new Float32Array(tSize * tSize);
  const tAlbedoCanvas = document.createElement('canvas');
  tAlbedoCanvas.width = tSize;
  tAlbedoCanvas.height = tSize;
  const tCtx = tAlbedoCanvas.getContext('2d')!;
  const tImg = tCtx.createImageData(tSize, tSize);

  const tRoughCanvas = document.createElement('canvas');
  tRoughCanvas.width = tSize;
  tRoughCanvas.height = tSize;
  const trCtx = tRoughCanvas.getContext('2d')!;
  const trImg = trCtx.createImageData(tSize, tSize);

  const tBumpCanvas = document.createElement('canvas');
  tBumpCanvas.width = tSize;
  tBumpCanvas.height = tSize;
  const tbCtx = tBumpCanvas.getContext('2d')!;
  const tbImg = tbCtx.createImageData(tSize, tSize);

  for (let y = 0; y < tSize; y++) {
    const v = y / tSize;
    for (let x = 0; x < tSize; x++) {
      const u = x / tSize;
      const macro = periodicFbm(u, v, 4, 4, 11);
      const mid = periodicFbm(u, v, 12, 3, 47);
      const micro = periodicFbm(u, v, 32, 2, 103);
      const grit = hash2(x, y, 211);

      const h = macro * 0.45 + mid * 0.35 + micro * 0.14 + grit * 0.06;
      terrainHeight[y * tSize + x] = h;

      // Rich organic earth, moss & pine litter blending
      const mossMix = Math.max(0, Math.min(1, (macro - 0.38) * 2.4));
      const needleMix = Math.max(0, Math.min(1, (mid - 0.52) * 2.5));

      let r = 64 + h * 36;
      let g = 74 + h * 40;
      let b = 52 + h * 28;

      // Mossy tufts
      r = r * (1 - mossMix * 0.3) + 56 * mossMix * 0.3;
      g = g * (1 - mossMix * 0.2) + 92 * mossMix * 0.35;
      b = b * (1 - mossMix * 0.35) + 46 * mossMix * 0.25;

      // Warm fallen pine needles / humus contrast
      r = r * (1 - needleMix * 0.42) + 96 * needleMix * 0.48;
      g = g * (1 - needleMix * 0.42) + 74 * needleMix * 0.4;
      b = b * (1 - needleMix * 0.42) + 48 * needleMix * 0.32;

      // Micro pebbles / grit highlight
      if (grit > 0.94 && micro > 0.55) {
        r += 24;
        g += 24;
        b += 22;
      }

      const idx = (y * tSize + x) * 4;
      tImg.data[idx] = Math.max(0, Math.min(255, Math.round(r)));
      tImg.data[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
      tImg.data[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
      tImg.data[idx + 3] = 255;

      // Roughness: damp crevices are glossier (~145), raised moss/needles rougher (~235)
      const roughVal = Math.max(115, Math.min(248, Math.round(140 + h * 105)));
      trImg.data[idx] = roughVal;
      trImg.data[idx + 1] = roughVal;
      trImg.data[idx + 2] = roughVal;
      trImg.data[idx + 3] = 255;

      const bumpVal = Math.max(0, Math.min(255, Math.round(h * 255)));
      tbImg.data[idx] = bumpVal;
      tbImg.data[idx + 1] = bumpVal;
      tbImg.data[idx + 2] = bumpVal;
      tbImg.data[idx + 3] = 255;
    }
  }
  tCtx.putImageData(tImg, 0, 0);
  // Crisp organic pine needle strokes on top of terrain albedo
  for (let i = 0; i < 2200; i++) {
    const px = hash2(i, 1, 701) * tSize;
    const py = hash2(i, 2, 709) * tSize;
    const ang = hash2(i, 3, 719) * Math.PI * 2;
    const len = 3 + hash2(i, 4, 727) * 6;
    tCtx.strokeStyle =
      i % 3 === 0 ? 'rgba(98, 74, 46, 0.34)' : i % 2 === 0 ? 'rgba(42, 60, 36, 0.34)' : 'rgba(20, 24, 18, 0.3)';
    tCtx.lineWidth = 1.1;
    tCtx.beginPath();
    tCtx.moveTo(px, py);
    tCtx.lineTo(px + Math.cos(ang) * len, py + Math.sin(ang) * len);
    tCtx.stroke();
  }

  trCtx.putImageData(trImg, 0, 0);
  tbCtx.putImageData(tbImg, 0, 0);

  const terrainMap = configureMap(new THREE.CanvasTexture(tAlbedoCanvas), true, maxAnisotropy);
  const terrainNormalMap = configureMap(
    heightToNormalCanvas(terrainHeight, tSize, 4.6),
    false,
    maxAnisotropy
  );
  const terrainRoughnessMap = configureMap(
    new THREE.CanvasTexture(tRoughCanvas),
    false,
    maxAnisotropy
  );
  const terrainBumpMap = configureMap(new THREE.CanvasTexture(tBumpCanvas), false, maxAnisotropy);

  // ---------------------------------------------------------------------------
  // 2. Deep-Furrowed Pine Bark PBR Suite (512x512)
  // ---------------------------------------------------------------------------
  const bSize = 512;
  const barkHeight = new Float32Array(bSize * bSize);
  const barkCanvas = document.createElement('canvas');
  barkCanvas.width = bSize;
  barkCanvas.height = bSize;
  const bCtx = barkCanvas.getContext('2d')!;
  const bImg = bCtx.createImageData(bSize, bSize);

  const barkRoughCanvas = document.createElement('canvas');
  barkRoughCanvas.width = bSize;
  barkRoughCanvas.height = bSize;
  const brCtx = barkRoughCanvas.getContext('2d')!;
  const brImg = brCtx.createImageData(bSize, bSize);

  for (let y = 0; y < bSize; y++) {
    const v = y / bSize;
    for (let x = 0; x < bSize; x++) {
      const u = x / bSize;
      // Vertically elongated anisotropic bark ridges
      const warp = periodicFbm(u, v, 6, 3, 311) * 0.08;
      const ridge = periodicNoise((u + warp) % 1, v * 0.25, 22, 317);
      const plate = periodicFbm(u, v * 0.5, 14, 3, 331);
      const fiber = periodicNoise(u, v, 48, 347);
      const furrow = Math.pow(ridge, 1.35) * 0.62 + plate * 0.28 + fiber * 0.1;
      barkHeight[y * bSize + x] = furrow;

      const lichen = periodicFbm(u, v, 8, 2, 359);
      const isLichen = lichen > 0.72 && furrow > 0.55;

      let r = 44 + furrow * 68;
      let g = 32 + furrow * 48;
      let b = 24 + furrow * 34;
      if (isLichen) {
        r = r * 0.55 + 78 * 0.45;
        g = g * 0.55 + 94 * 0.45;
        b = b * 0.55 + 72 * 0.45;
      }

      const idx = (y * bSize + x) * 4;
      bImg.data[idx] = Math.max(0, Math.min(255, Math.round(r)));
      bImg.data[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
      bImg.data[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
      bImg.data[idx + 3] = 255;

      const rough = Math.max(150, Math.min(250, Math.round(238 - furrow * 52)));
      brImg.data[idx] = rough;
      brImg.data[idx + 1] = rough;
      brImg.data[idx + 2] = rough;
      brImg.data[idx + 3] = 255;
    }
  }
  bCtx.putImageData(bImg, 0, 0);
  brCtx.putImageData(brImg, 0, 0);

  const barkMap = configureMap(new THREE.CanvasTexture(barkCanvas), true, maxAnisotropy);
  const barkNormalMap = configureMap(
    heightToNormalCanvas(barkHeight, bSize, 6.2),
    false,
    maxAnisotropy
  );
  const barkRoughnessMap = configureMap(
    new THREE.CanvasTexture(barkRoughCanvas),
    false,
    maxAnisotropy
  );

  // ---------------------------------------------------------------------------
  // 3. Stratified Granite & Lichen Stone PBR Suite (512x512)
  // ---------------------------------------------------------------------------
  const sSize = 512;
  const stoneHeight = new Float32Array(sSize * sSize);
  const stoneCanvas = document.createElement('canvas');
  stoneCanvas.width = sSize;
  stoneCanvas.height = sSize;
  const sCtx = stoneCanvas.getContext('2d')!;
  const sImg = sCtx.createImageData(sSize, sSize);

  const stoneRoughCanvas = document.createElement('canvas');
  stoneRoughCanvas.width = sSize;
  stoneRoughCanvas.height = sSize;
  const srCtx = stoneRoughCanvas.getContext('2d')!;
  const srImg = srCtx.createImageData(sSize, sSize);

  for (let y = 0; y < sSize; y++) {
    const v = y / sSize;
    for (let x = 0; x < sSize; x++) {
      const u = x / sSize;
      const strata = periodicFbm(u, v * 1.8, 6, 4, 401);
      const crackNoise = Math.abs(periodicFbm(u, v, 10, 3, 409) - 0.5) * 2.0;
      const crack = Math.pow(Math.min(1, crackNoise * 3.2), 0.45);
      const grain = periodicNoise(u, v, 44, 419);
      const h = (strata * 0.62 + grain * 0.22) * crack + 0.14 * strata;
      stoneHeight[y * sSize + x] = h;

      const moss = periodicFbm(u, v, 7, 3, 431);
      const quartz = grain > 0.84 && crack > 0.55;

      let r = 74 + h * 72;
      let g = 80 + h * 74;
      let b = 88 + h * 78;

      if (moss > 0.63) {
        const m = Math.min(1, (moss - 0.63) * 3.2);
        r = r * (1 - m * 0.45) + 64 * m * 0.45;
        g = g * (1 - m * 0.25) + 92 * m * 0.35;
        b = b * (1 - m * 0.45) + 54 * m * 0.45;
      }
      if (quartz) {
        r += 32;
        g += 34;
        b += 36;
      }

      const idx = (y * sSize + x) * 4;
      sImg.data[idx] = Math.max(0, Math.min(255, Math.round(r)));
      sImg.data[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
      sImg.data[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
      sImg.data[idx + 3] = 255;

      // Cracks are matte, quartz mineral faces are semi-glossy
      const rough = quartz ? 105 : Math.max(130, Math.min(246, Math.round(230 - h * 75)));
      srImg.data[idx] = rough;
      srImg.data[idx + 1] = rough;
      srImg.data[idx + 2] = rough;
      srImg.data[idx + 3] = 255;
    }
  }
  sCtx.putImageData(sImg, 0, 0);
  srCtx.putImageData(srImg, 0, 0);

  const stoneMap = configureMap(new THREE.CanvasTexture(stoneCanvas), true, maxAnisotropy);
  const stoneNormalMap = configureMap(
    heightToNormalCanvas(stoneHeight, sSize, 5.8),
    false,
    maxAnisotropy
  );
  const stoneRoughnessMap = configureMap(
    new THREE.CanvasTexture(stoneRoughCanvas),
    false,
    maxAnisotropy
  );

  // ---------------------------------------------------------------------------
  // 4. Pine Bough & Foliage Needle Cluster Texture + Normal (512x512)
  // ---------------------------------------------------------------------------
  const fSize = 512;
  const fHeight = new Float32Array(fSize * fSize);
  const folCanvas = document.createElement('canvas');
  folCanvas.width = fSize;
  folCanvas.height = fSize;
  const fCtx = folCanvas.getContext('2d')!;
  fCtx.fillStyle = '#253d2a';
  fCtx.fillRect(0, 0, fSize, fSize);

  for (let i = 0; i < 4200; i++) {
    const x = hash2(i, 1, 503) * fSize;
    const y = hash2(i, 2, 509) * fSize;
    const ang = -Math.PI / 2 + (hash2(i, 3, 521) - 0.5) * 1.45;
    const len = 8 + hash2(i, 4, 523) * 16;
    const tone = hash2(i, 5, 541);
    fCtx.strokeStyle =
      tone > 0.68
        ? 'rgba(72, 112, 64, 0.72)'
        : tone > 0.3
          ? 'rgba(42, 74, 46, 0.78)'
          : 'rgba(18, 34, 24, 0.75)';
    fCtx.lineWidth = 1.6;
    fCtx.beginPath();
    fCtx.moveTo(x, y);
    fCtx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    fCtx.stroke();
  }
  const fImg = fCtx.getImageData(0, 0, fSize, fSize);
  for (let i = 0; i < fSize * fSize; i++) {
    const g = fImg.data[i * 4 + 1];
    fHeight[i] = g / 255;
  }
  const foliageMap = configureMap(new THREE.CanvasTexture(folCanvas), true, maxAnisotropy);
  const foliageNormalMap = configureMap(
    heightToNormalCanvas(fHeight, fSize, 4.2),
    false,
    maxAnisotropy
  );

  // ---------------------------------------------------------------------------
  // 5. Woven Fabric & Grained Leather Micro-Normal Maps (256x256)
  // ---------------------------------------------------------------------------
  const mSize = 256;
  const fabricHeight = new Float32Array(mSize * mSize);
  const leatherHeight = new Float32Array(mSize * mSize);
  for (let y = 0; y < mSize; y++) {
    const v = y / mSize;
    for (let x = 0; x < mSize; x++) {
      const u = x / mSize;
      const warp = Math.sin(u * Math.PI * 64) * 0.5 + 0.5;
      const weft = Math.sin(v * Math.PI * 64) * 0.5 + 0.5;
      fabricHeight[y * mSize + x] = warp * 0.5 + weft * 0.5;

      const cell = periodicFbm(u, v, 24, 2, 607);
      const crease = Math.abs(periodicFbm(u, v, 8, 2, 613) - 0.5);
      leatherHeight[y * mSize + x] = cell * 0.72 + crease * 0.28;
    }
  }
  const fabricNormalMap = configureMap(
    heightToNormalCanvas(fabricHeight, mSize, 2.2),
    false,
    maxAnisotropy
  );
  const leatherNormalMap = configureMap(
    heightToNormalCanvas(leatherHeight, mSize, 3.0),
    false,
    maxAnisotropy
  );

  // ---------------------------------------------------------------------------
  // 6. Soft Radial Contact Shadow
  // ---------------------------------------------------------------------------
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = 128;
  shadowCanvas.height = 128;
  const shCtx = shadowCanvas.getContext('2d')!;
  const sGrad = shCtx.createRadialGradient(64, 64, 8, 64, 64, 62);
  sGrad.addColorStop(0, 'rgba(6, 10, 14, 0.72)');
  sGrad.addColorStop(0.58, 'rgba(6, 10, 14, 0.3)');
  sGrad.addColorStop(1, 'rgba(6, 10, 14, 0)');
  shCtx.fillStyle = sGrad;
  shCtx.fillRect(0, 0, 128, 128);
  const contactShadowMap = new THREE.CanvasTexture(shadowCanvas);

  // ---------------------------------------------------------------------------
  // 7. Warm Radial Ground Glow Around Campfire
  // ---------------------------------------------------------------------------
  const glowCanvas = document.createElement('canvas');
  glowCanvas.width = 256;
  glowCanvas.height = 256;
  const gCtx = glowCanvas.getContext('2d')!;
  const gGrad = gCtx.createRadialGradient(128, 128, 6, 128, 128, 126);
  gGrad.addColorStop(0, 'rgba(255, 176, 82, 0.9)');
  gGrad.addColorStop(0.34, 'rgba(245, 114, 34, 0.45)');
  gGrad.addColorStop(0.7, 'rgba(190, 68, 18, 0.14)');
  gGrad.addColorStop(1, 'rgba(190, 68, 18, 0)');
  gCtx.fillStyle = gGrad;
  gCtx.fillRect(0, 0, 256, 256);
  const hearthGlowMap = new THREE.CanvasTexture(glowCanvas);
  hearthGlowMap.colorSpace = THREE.SRGBColorSpace;

  // ---------------------------------------------------------------------------
  // 8. Soft Radial Particle Sprite (Dust Motes, Fireflies, Mist, Smoke)
  // ---------------------------------------------------------------------------
  const ptCanvas = document.createElement('canvas');
  ptCanvas.width = 64;
  ptCanvas.height = 64;
  const pCtx = ptCanvas.getContext('2d')!;
  const pGrad = pCtx.createRadialGradient(32, 32, 1, 32, 32, 30);
  pGrad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  pGrad.addColorStop(0.32, 'rgba(255, 255, 255, 0.62)');
  pGrad.addColorStop(0.72, 'rgba(255, 255, 255, 0.15)');
  pGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  pCtx.fillStyle = pGrad;
  pCtx.fillRect(0, 0, 64, 64);
  const softParticleMap = new THREE.CanvasTexture(ptCanvas);
  softParticleMap.colorSpace = THREE.SRGBColorSpace;

  // ---------------------------------------------------------------------------
  // 9. Boot Footprint Decal Texture
  // ---------------------------------------------------------------------------
  const fpCanvas = document.createElement('canvas');
  fpCanvas.width = 64;
  fpCanvas.height = 64;
  const fppCtx = fpCanvas.getContext('2d')!;
  fppCtx.fillStyle = 'rgba(22, 16, 11, 0.72)';
  fppCtx.beginPath();
  fppCtx.ellipse(32, 24, 10, 15, 0, 0, Math.PI * 2);
  fppCtx.fill();
  fppCtx.beginPath();
  fppCtx.ellipse(32, 46, 8, 8, 0, 0, Math.PI * 2);
  fppCtx.fill();
  const footprintMap = new THREE.CanvasTexture(fpCanvas);

  // ---------------------------------------------------------------------------
  // 10. Dungeon Basalt Flagstone Floor PBR Suite (512x512)
  // ---------------------------------------------------------------------------
  const dfSize = 512;
  const dfHeight = new Float32Array(dfSize * dfSize);
  const dfCanvas = document.createElement('canvas');
  dfCanvas.width = dfSize;
  dfCanvas.height = dfSize;
  const dfCtx = dfCanvas.getContext('2d')!;
  const dfImg = dfCtx.createImageData(dfSize, dfSize);

  const dfRoughCanvas = document.createElement('canvas');
  dfRoughCanvas.width = dfSize;
  dfRoughCanvas.height = dfSize;
  const dfrCtx = dfRoughCanvas.getContext('2d')!;
  const dfrImg = dfrCtx.createImageData(dfSize, dfSize);

  const dfRows = 4;
  const dfCols = 4;
  for (let y = 0; y < dfSize; y++) {
    const v = y / dfSize;
    const rowF = v * dfRows;
    const rowIdx = Math.floor(rowF) % dfRows;
    const rowLocal = rowF - Math.floor(rowF);
    const stagger = (rowIdx % 2) * 0.5 + (hash2(rowIdx, 7, 811) - 0.5) * 0.16;

    for (let x = 0; x < dfSize; x++) {
      const u = x / dfSize;
      const colF = ((u + stagger + 1) % 1) * dfCols;
      const colIdx = Math.floor(colF) % dfCols;
      const colLocal = colF - Math.floor(colF);

      const tileHash = hash2(colIdx, rowIdx, 823);
      const tileTone = (tileHash - 0.5) * 0.22;
      const warp = (periodicFbm(u, v, 14, 2, 829) - 0.5) * 0.045;

      // Distance from mortar seam (bevelled slab edges)
      const edgeU = Math.min(colLocal, 1 - colLocal) + warp;
      const edgeV = Math.min(rowLocal, 1 - rowLocal) + warp * 0.8;
      const edgeDist = Math.min(edgeU, edgeV);
      const bevel = Math.max(0, Math.min(1, (edgeDist - 0.022) / 0.055));

      const stoneGrain = periodicFbm(u, v, 8, 4, 839);
      const chisel = Math.abs(periodicNoise(u * 2.2, v * 0.85, 18, 853) - 0.5) * 2;
      const puddleNoise = periodicFbm(u, v, 3, 3, 863);
      const crackNoise = Math.abs(periodicFbm(u + tileHash * 0.3, v, 9, 3, 877) - 0.5) * 2;
      const crack = crackNoise < 0.055 && bevel > 0.4 ? (0.055 - crackNoise) / 0.055 : 0;

      const slabH = (0.58 + tileTone + stoneGrain * 0.28 + chisel * 0.09) * bevel - crack * 0.25;
      const h = Math.max(0, Math.min(1, 0.14 + slabH * 0.86));
      dfHeight[y * dfSize + x] = h;

      // Cool slate-basalt base with subtle mossy/damp mineral shifts
      let r = 46 + h * 46 + tileTone * 38;
      let g = 52 + h * 48 + tileTone * 34;
      let b = 60 + h * 54 + tileTone * 32;

      // Deep dark mortar & recessed hairline cracks
      if (bevel < 0.45) {
        const m = 1 - bevel / 0.45;
        r *= 1 - m * 0.58;
        g *= 1 - m * 0.56;
        b *= 1 - m * 0.52;
      }
      if (crack > 0) {
        r *= 1 - crack * 0.52;
        g *= 1 - crack * 0.52;
        b *= 1 - crack * 0.5;
      }
      // Subtle damp lichen in mortar seams
      if (bevel < 0.5 && puddleNoise > 0.55) {
        g += 10;
        r -= 4;
      }

      const idx = (y * dfSize + x) * 4;
      dfImg.data[idx] = Math.max(0, Math.min(255, Math.round(r)));
      dfImg.data[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
      dfImg.data[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
      dfImg.data[idx + 3] = 255;

      // Roughness: polished/damp worn slate centers reflect torchlight (~82..145), mortar is matte (~238)
      const isDampPatch = puddleNoise > 0.62 && bevel > 0.45;
      const rough = isDampPatch
        ? Math.round(72 + stoneGrain * 36)
        : Math.max(105, Math.min(244, Math.round(236 - bevel * 96 + chisel * 18)));
      dfrImg.data[idx] = rough;
      dfrImg.data[idx + 1] = rough;
      dfrImg.data[idx + 2] = rough;
      dfrImg.data[idx + 3] = 255;
    }
  }
  dfCtx.putImageData(dfImg, 0, 0);
  dfrCtx.putImageData(dfrImg, 0, 0);

  const dungeonFloorMap = configureMap(new THREE.CanvasTexture(dfCanvas), true, maxAnisotropy);
  const dungeonFloorNormalMap = configureMap(
    heightToNormalCanvas(dfHeight, dfSize, 6.6),
    false,
    maxAnisotropy
  );
  const dungeonFloorRoughnessMap = configureMap(
    new THREE.CanvasTexture(dfRoughCanvas),
    false,
    maxAnisotropy
  );

  // ---------------------------------------------------------------------------
  // 11. Dungeon Crypt Ashlar Wall Masonry PBR Suite (512x512)
  // ---------------------------------------------------------------------------
  const dwSize = 512;
  const dwHeight = new Float32Array(dwSize * dwSize);
  const dwCanvas = document.createElement('canvas');
  dwCanvas.width = dwSize;
  dwCanvas.height = dwSize;
  const dwCtx = dwCanvas.getContext('2d')!;
  const dwImg = dwCtx.createImageData(dwSize, dwSize);

  const dwRoughCanvas = document.createElement('canvas');
  dwRoughCanvas.width = dwSize;
  dwRoughCanvas.height = dwSize;
  const dwrCtx = dwRoughCanvas.getContext('2d')!;
  const dwrImg = dwrCtx.createImageData(dwSize, dwSize);

  const dwCourses = 6;
  const dwBlocksPerCourse = 3;
  for (let y = 0; y < dwSize; y++) {
    const v = y / dwSize;
    const courseF = v * dwCourses;
    const courseIdx = Math.floor(courseF) % dwCourses;
    const courseLocal = courseF - Math.floor(courseF);
    const courseShift = (courseIdx % 2) * 0.5;
    // Lower wall dampness gradient + upper soot gradient (note v=0 is top on CanvasTexture)
    const dampGradient = Math.pow(Math.max(0, v - 0.55) / 0.45, 1.3);
    const sootGradient = Math.pow(Math.max(0, 0.35 - v) / 0.35, 1.2);

    for (let x = 0; x < dwSize; x++) {
      const u = x / dwSize;
      const blockF = ((u + courseShift + 1) % 1) * dwBlocksPerCourse;
      const blockIdx = Math.floor(blockF) % dwBlocksPerCourse;
      const blockLocal = blockF - Math.floor(blockF);
      const bSeed = hash2(blockIdx, courseIdx, 911);

      const warp = (periodicFbm(u, v, 12, 2, 919) - 0.5) * 0.032;
      const edgeU = Math.min(blockLocal, 1 - blockLocal) + warp;
      const edgeV = Math.min(courseLocal, 1 - courseLocal) + warp * 0.7;
      const edge = Math.min(edgeU, edgeV);
      const faceBevel = Math.max(0, Math.min(1, (edge - 0.024) / 0.065));

      const roughHewn = periodicFbm(u, v, 7, 4, 929);
      const striations = periodicNoise(u * 3.0, v, 16, 941);
      const drip = periodicFbm(u * 2.5, v * 0.35, 10, 3, 953);

      // Subtle carved diamond relief along course 1 (frieze band near top)
      let frieze = 0;
      if (courseIdx === 1 && courseLocal > 0.28 && courseLocal < 0.72) {
        const tri = Math.abs(((u * 12) % 1) - 0.5) + Math.abs(courseLocal - 0.5) * 1.1;
        if (tri < 0.36 && tri > 0.2) frieze = 0.14;
      }

      const h = Math.max(
        0,
        Math.min(
          1,
          0.12 +
            faceBevel * (0.52 + (bSeed - 0.5) * 0.16 + roughHewn * 0.28 + striations * 0.08) +
            frieze
        )
      );
      dwHeight[y * dwSize + x] = h;

      let r = 54 + h * 52 + (bSeed - 0.5) * 20;
      let g = 58 + h * 53 + (bSeed - 0.5) * 18;
      let b = 66 + h * 58 + (bSeed - 0.5) * 16;

      // Mortar & soot streaks
      if (faceBevel < 0.4) {
        const m = 1 - faceBevel / 0.4;
        r *= 1 - m * 0.58;
        g *= 1 - m * 0.58;
        b *= 1 - m * 0.55;
      }
      if (drip > 0.58) {
        const d = (drip - 0.58) * 1.4 * (0.35 + dampGradient * 0.65);
        r *= 1 - d * 0.42;
        g *= 1 - d * 0.34;
        b *= 1 - d * 0.38;
      }
      const darken = dampGradient * 0.24 + sootGradient * 0.28;
      r *= 1 - darken;
      g *= 1 - darken;
      b *= 1 - darken * 0.9;

      const idx = (y * dwSize + x) * 4;
      dwImg.data[idx] = Math.max(0, Math.min(255, Math.round(r)));
      dwImg.data[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
      dwImg.data[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
      dwImg.data[idx + 3] = 255;

      const rough = Math.max(
        118,
        Math.min(246, Math.round(234 - faceBevel * 66 - dampGradient * 45 + striations * 14))
      );
      dwrImg.data[idx] = rough;
      dwrImg.data[idx + 1] = rough;
      dwrImg.data[idx + 2] = rough;
      dwrImg.data[idx + 3] = 255;
    }
  }
  dwCtx.putImageData(dwImg, 0, 0);
  dwrCtx.putImageData(dwrImg, 0, 0);

  const dungeonWallMap = configureMap(new THREE.CanvasTexture(dwCanvas), true, maxAnisotropy);
  const dungeonWallNormalMap = configureMap(
    heightToNormalCanvas(dwHeight, dwSize, 6.8),
    false,
    maxAnisotropy
  );
  const dungeonWallRoughnessMap = configureMap(
    new THREE.CanvasTexture(dwRoughCanvas),
    false,
    maxAnisotropy
  );

  // ---------------------------------------------------------------------------
  // 12. Carved Nordic Medallion Texture & Hammered Metal Normal Map (256x256)
  // ---------------------------------------------------------------------------
  const drSize = 256;
  const drCanvas = document.createElement('canvas');
  drCanvas.width = drSize;
  drCanvas.height = drSize;
  const drCtx = drCanvas.getContext('2d')!;
  drCtx.fillStyle = '#252b34';
  drCtx.fillRect(0, 0, drSize, drSize);

  const cx = drSize / 2;
  const cy = drSize / 2;
  const radGrad = drCtx.createRadialGradient(cx, cy, 8, cx, cy, 124);
  radGrad.addColorStop(0, '#1d3242');
  radGrad.addColorStop(0.55, '#2b323d');
  radGrad.addColorStop(1, '#181c22');
  drCtx.fillStyle = radGrad;
  drCtx.beginPath();
  drCtx.arc(cx, cy, 124, 0, Math.PI * 2);
  drCtx.fill();

  // Concentric carved stone & bronze-inlay rings
  drCtx.strokeStyle = '#536275';
  drCtx.lineWidth = 6;
  drCtx.beginPath();
  drCtx.arc(cx, cy, 114, 0, Math.PI * 2);
  drCtx.stroke();

  drCtx.strokeStyle = '#38bdf8';
  drCtx.lineWidth = 2.5;
  drCtx.beginPath();
  drCtx.arc(cx, cy, 94, 0, Math.PI * 2);
  drCtx.stroke();

  drCtx.strokeStyle = '#9aa8ba';
  drCtx.lineWidth = 3;
  drCtx.beginPath();
  drCtx.arc(cx, cy, 66, 0, Math.PI * 2);
  drCtx.stroke();

  // 8-point Nordic compass star + rune ticks around outer band
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const innerR = i % 2 === 0 ? 72 : 82;
    const outerR = 110;
    drCtx.strokeStyle = i % 2 === 0 ? '#7dd3fc' : '#64748b';
    drCtx.lineWidth = i % 2 === 0 ? 2.5 : 1.8;
    drCtx.beginPath();
    drCtx.moveTo(cx + Math.cos(a) * innerR, cy + Math.sin(a) * innerR);
    drCtx.lineTo(cx + Math.cos(a) * outerR, cy + Math.sin(a) * outerR);
    drCtx.stroke();
  }
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    drCtx.strokeStyle = '#c29b4a';
    drCtx.lineWidth = 3;
    drCtx.beginPath();
    drCtx.moveTo(cx, cy);
    drCtx.lineTo(cx + Math.cos(a) * 58, cy + Math.sin(a) * 58);
    drCtx.stroke();
  }
  drCtx.fillStyle = '#38bdf8';
  drCtx.beginPath();
  drCtx.arc(cx, cy, 12, 0, Math.PI * 2);
  drCtx.fill();

  const dungeonRuneMap = configureMap(new THREE.CanvasTexture(drCanvas), true, maxAnisotropy);

  const dmSize = 256;
  const dmHeight = new Float32Array(dmSize * dmSize);
  for (let y = 0; y < dmSize; y++) {
    const v = y / dmSize;
    for (let x = 0; x < dmSize; x++) {
      const u = x / dmSize;
      const hammer = periodicFbm(u, v, 14, 3, 971);
      const brush = periodicNoise(u * 0.5, v * 2.5, 24, 983);
      dmHeight[y * dmSize + x] = hammer * 0.72 + brush * 0.28;
    }
  }
  const dungeonMetalNormalMap = configureMap(
    heightToNormalCanvas(dmHeight, dmSize, 3.8),
    false,
    maxAnisotropy
  );

  return {
    terrainMap,
    terrainNormalMap,
    terrainRoughnessMap,
    terrainBumpMap,
    barkMap,
    barkNormalMap,
    barkRoughnessMap,
    stoneMap,
    stoneNormalMap,
    stoneRoughnessMap,
    foliageMap,
    foliageNormalMap,
    fabricNormalMap,
    leatherNormalMap,
    contactShadowMap,
    hearthGlowMap,
    softParticleMap,
    footprintMap,
    dungeonFloorMap,
    dungeonFloorNormalMap,
    dungeonFloorRoughnessMap,
    dungeonWallMap,
    dungeonWallNormalMap,
    dungeonWallRoughnessMap,
    dungeonRuneMap,
    dungeonMetalNormalMap,
    dispose: () => {
      terrainMap.dispose();
      terrainNormalMap.dispose();
      terrainRoughnessMap.dispose();
      terrainBumpMap.dispose();
      barkMap.dispose();
      barkNormalMap.dispose();
      barkRoughnessMap.dispose();
      stoneMap.dispose();
      stoneNormalMap.dispose();
      stoneRoughnessMap.dispose();
      foliageMap.dispose();
      foliageNormalMap.dispose();
      fabricNormalMap.dispose();
      leatherNormalMap.dispose();
      contactShadowMap.dispose();
      hearthGlowMap.dispose();
      softParticleMap.dispose();
      footprintMap.dispose();
      dungeonFloorMap.dispose();
      dungeonFloorNormalMap.dispose();
      dungeonFloorRoughnessMap.dispose();
      dungeonWallMap.dispose();
      dungeonWallNormalMap.dispose();
      dungeonWallRoughnessMap.dispose();
      dungeonRuneMap.dispose();
      dungeonMetalNormalMap.dispose();
    },
  };
}
