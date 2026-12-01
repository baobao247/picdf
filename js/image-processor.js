/**
 * PicDF Studio — Image Processing & Vietnamese Canvas Overlay Engine
 * Handles rotation, flip, white-fill JPEG prep, document scan filters,
 * brightness/contrast, and high-DPI Unicode watermark / page-number overlays.
 */
(function (global) {
  'use strict';

  const PicDF = (global.PicDF = global.PicDF || {});

  const QUALITY_PRESETS = {
    '1.0': { maxDim: 3200, jpegQuality: 0.94, label: 'Sắc nét' },
    '0.82': { maxDim: 2400, jpegQuality: 0.82, label: 'Cân bằng' },
    '0.65': { maxDim: 1600, jpegQuality: 0.68, label: 'Nén nhẹ' }
  };

  const UNICODE_FONT_STACK = '"Plus Jakarta Sans", "Segoe UI", "Roboto", "Helvetica Neue", Arial, system-ui, sans-serif';

  function getQualityPreset(qualityKey) {
    const key = String(qualityKey || '0.82');
    return QUALITY_PRESETS[key] || QUALITY_PRESETS['0.82'];
  }

  function releaseCanvas(canvas) {
    if (!canvas) return;
    canvas.width = 0;
    canvas.height = 0;
  }

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Không thể giải mã hình ảnh'));
      img.src = src;
    });
  }

  async function getImageDimensions(objectUrl) {
    const img = await loadImage(objectUrl);
    return {
      width: img.naturalWidth || img.width || 1,
      height: img.naturalHeight || img.height || 1
    };
  }

  function canvasToBytes(canvas, mimeType, quality) {
    return new Promise((resolve, reject) => {
      if (canvas.toBlob) {
        canvas.toBlob((blob) => {
          if (!blob) {
            reject(new Error('Không thể mã hóa khung hình Canvas'));
            return;
          }
          blob.arrayBuffer()
            .then((buf) => resolve(new Uint8Array(buf)))
            .catch(reject);
        }, mimeType, quality);
        return;
      }
      try {
        const dataUrl = canvas.toDataURL(mimeType, quality);
        const base64 = dataUrl.split(',')[1] || '';
        const bin = atob(base64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        resolve(bytes);
      } catch (err) {
        reject(err);
      }
    });
  }

  function applyBrightnessContrast(data, brightness, contrast) {
    if (!brightness && !contrast) return;
    const bOffset = brightness * 2.2;
    const cVal = contrast * 2.1;
    const factor = (259 * (cVal + 255)) / (255 * (259 - cVal));
    const lut = new Uint8ClampedArray(256);

    for (let i = 0; i < 256; i++) {
      lut[i] = factor * (i + bOffset - 128) + 128;
    }

    for (let p = 0; p < data.length; p += 4) {
      data[p] = lut[data[p]];
      data[p + 1] = lut[data[p + 1]];
      data[p + 2] = lut[data[p + 2]];
    }
  }

  function applyGrayscaleFilter(data) {
    // Crisp grayscale with subtle S-curve document clarity
    const lut = new Uint8ClampedArray(256);
    for (let i = 0; i < 256; i++) {
      const n = i / 255;
      const curved = n < 0.5
        ? 0.5 * Math.pow(2 * n, 1.12)
        : 1 - 0.5 * Math.pow(2 * (1 - n), 1.12);
      lut[i] = Math.round(curved * 255);
    }

    for (let p = 0; p < data.length; p += 4) {
      const lum = (0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2] + 0.5) | 0;
      const out = lut[lum];
      data[p] = out;
      data[p + 1] = out;
      data[p + 2] = out;
    }
  }

  function applyAdaptiveScanFilter(data, w, h) {
    // O(W*H) integral-image adaptive thresholding for crisp white-paper B&W scan
    const total = w * h;
    const gray = new Uint8Array(total);
    const stride = w + 1;
    const integral = new Float64Array((w + 1) * (h + 1));

    for (let y = 0; y < h; y++) {
      let rowSum = 0;
      const rowOffset = y * w;
      const intRow = (y + 1) * stride;
      const prevIntRow = y * stride;

      for (let x = 0; x < w; x++) {
        const p = (rowOffset + x) * 4;
        const g = (0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2] + 0.5) | 0;
        gray[rowOffset + x] = g;
        rowSum += g;
        integral[intRow + x + 1] = integral[prevIntRow + x + 1] + rowSum;
      }
    }

    const radius = Math.max(8, Math.min(48, Math.round(Math.min(w, h) / 26)));

    for (let y = 0; y < h; y++) {
      const y1 = y - radius < 0 ? 0 : y - radius;
      const y2 = y + radius >= h ? h - 1 : y + radius;
      const intY1 = y1 * stride;
      const intY2 = (y2 + 1) * stride;
      const rowOffset = y * w;

      for (let x = 0; x < w; x++) {
        const x1 = x - radius < 0 ? 0 : x - radius;
        const x2 = x + radius >= w ? w - 1 : x + radius;
        const area = (x2 - x1 + 1) * (y2 - y1 + 1);
        const sum = integral[intY2 + x2 + 1]
          - integral[intY1 + x2 + 1]
          - integral[intY2 + x1]
          + integral[intY1 + x1];
        const mean = sum / area;
        const g = gray[rowOffset + x];

        let out;
        const lowCut = mean * 0.80;
        const highCut = mean * 0.94;
        if (g <= 38) {
          out = 0;
        } else if (g <= lowCut) {
          out = 10;
        } else if (g >= highCut && g >= 75) {
          out = 255;
        } else {
          const span = Math.max(8, highCut - lowCut);
          out = Math.round(((g - lowCut) / span) * 255);
          if (out < 0) out = 0;
          if (out > 255) out = 255;
        }

        const p = (rowOffset + x) * 4;
        data[p] = out;
        data[p + 1] = out;
        data[p + 2] = out;
      }
    }
  }

  function applyMagicEnhanceFilter(data) {
    // Percentile white-level paper lift + ink clarity preserving color stamps/pens
    const hist = new Uint32Array(256);
    const totalPixels = data.length / 4;
    const step = totalPixels > 250000 ? 4 : 1;
    let sampled = 0;

    for (let i = 0; i < totalPixels; i += step) {
      const p = i * 4;
      const lum = (0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2] + 0.5) | 0;
      hist[lum]++;
      sampled++;
    }

    let acc = 0;
    let pLow = 8;
    let pHigh = 242;
    const lowTarget = sampled * 0.02;
    const highTarget = sampled * 0.92;

    for (let i = 0; i < 256; i++) {
      acc += hist[i];
      if (acc >= lowTarget) {
        pLow = i;
        break;
      }
    }
    acc = 0;
    for (let i = 0; i < 256; i++) {
      acc += hist[i];
      if (acc >= highTarget) {
        pHigh = i;
        break;
      }
    }

    if (pHigh - pLow < 30) {
      pLow = 10;
      pHigh = 245;
    }

    const scale = 255 / (pHigh - pLow);
    const lut = new Uint8ClampedArray(256);
    for (let i = 0; i < 256; i++) {
      const stretched = (i - pLow) * scale;
      // Gentle brightness lift for paper tones
      const n = Math.max(0, Math.min(255, stretched)) / 255;
      lut[i] = Math.round(Math.pow(n, 0.90) * 255);
    }

    for (let p = 0; p < data.length; p += 4) {
      const r = lut[data[p]];
      const g = lut[data[p + 1]];
      const b = lut[data[p + 2]];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      // Subtle vibrance boost (1.12x) so pen ink & stamps stay crisp
      data[p] = Math.max(0, Math.min(255, lum + (r - lum) * 1.12));
      data[p + 1] = Math.max(0, Math.min(255, lum + (g - lum) * 1.12));
      data[p + 2] = Math.max(0, Math.min(255, lum + (b - lum) * 1.12));
    }
  }

  async function renderProcessedCanvas(item, options) {
    const opts = options || {};
    const preset = getQualityPreset(opts.quality);
    const maxDim = opts.maxDim || preset.maxDim;
    const filterType = opts.filterType || 'original';

    const src = item.objectUrl || item.src;
    const img = await loadImage(src);

    const rot = (((item.rotation || 0) % 360) + 360) % 360;
    const flipH = Boolean(item.flipH);
    const brightness = Number(item.brightness) || 0;
    const contrast = Number(item.contrast) || 0;

    const srcW = img.naturalWidth || img.width || 1;
    const srcH = img.naturalHeight || img.height || 1;
    const swapAxes = rot === 90 || rot === 270;
    const rawOutW = swapAxes ? srcH : srcW;
    const rawOutH = swapAxes ? srcW : srcH;

    let scale = 1;
    const longest = Math.max(rawOutW, rawOutH);
    if (maxDim && longest > maxDim) {
      scale = maxDim / longest;
    }

    const outW = Math.max(1, Math.round(rawOutW * scale));
    const outH = Math.max(1, Math.round(rawOutH * scale));
    const drawW = Math.max(1, Math.round(srcW * scale));
    const drawH = Math.max(1, Math.round(srcH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d', { willReadFrequently: filterType !== 'original' || brightness !== 0 || contrast !== 0 });

    // CRITICAL FIX: Always fill white background before drawing so transparent PNG/WEBP never turn black in JPEG!
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, outW, outH);

    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.translate(outW / 2, outH / 2);
    if (flipH) ctx.scale(-1, 1);
    if (rot) ctx.rotate((rot * Math.PI) / 180);
    ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
    ctx.restore();

    const needsPixelPass = filterType !== 'original' || brightness !== 0 || contrast !== 0;
    if (needsPixelPass) {
      const imgData = ctx.getImageData(0, 0, outW, outH);
      const data = imgData.data;

      if (brightness !== 0 || contrast !== 0) {
        applyBrightnessContrast(data, brightness, contrast);
      }

      if (filterType === 'grayscale') {
        applyGrayscaleFilter(data);
      } else if (filterType === 'scan') {
        applyAdaptiveScanFilter(data, outW, outH);
      } else if (filterType === 'enhance') {
        applyMagicEnhanceFilter(data);
      }

      ctx.putImageData(imgData, 0, 0);
    }

    return { canvas, width: outW, height: outH };
  }

  async function processImageToJpegBytes(item, options) {
    const opts = options || {};
    const preset = getQualityPreset(opts.quality);
    const jpegQuality = opts.jpegQuality || preset.jpegQuality;
    const result = await renderProcessedCanvas(item, opts);

    try {
      const bytes = await canvasToBytes(result.canvas, 'image/jpeg', jpegQuality);
      return {
        bytes,
        width: result.width,
        height: result.height
      };
    } finally {
      releaseCanvas(result.canvas);
    }
  }

  function drawWatermarkOnCanvas(ctx, width, height, wmOpts) {
    const text = (wmOpts && wmOpts.text ? String(wmOpts.text) : '').trim();
    if (!text) return;

    const opacity = Math.max(0.05, Math.min(0.65, Number(wmOpts.opacity) || 0.2));
    const angleDeg = Number.isFinite(Number(wmOpts.angle)) ? Number(wmOpts.angle) : -35;
    const color = wmOpts.color || '#64748b';
    const sizeKey = wmOpts.size || 'md';
    const tiled = Boolean(wmOpts.tiled);

    const minDim = Math.min(width, height);
    const sizeMultiplier = sizeKey === 'sm' ? 0.042 : sizeKey === 'lg' ? 0.088 : 0.062;
    let fontPx = Math.max(14, Math.round(minDim * sizeMultiplier));
    if (tiled) {
      fontPx = Math.max(12, Math.round(fontPx * 0.68));
    }

    ctx.save();
    ctx.globalAlpha = opacity;
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 ${fontPx}px ${UNICODE_FONT_STACK}`;

    if (!tiled) {
      // Auto-fit single centered watermark so long Vietnamese text never clips
      const diag = Math.hypot(width, height) * 0.72;
      const measured = ctx.measureText(text).width || 1;
      if (measured > diag) {
        fontPx = Math.max(12, Math.floor(fontPx * (diag / measured)));
        ctx.font = `700 ${fontPx}px ${UNICODE_FONT_STACK}`;
      }

      ctx.translate(width / 2, height / 2);
      ctx.rotate((angleDeg * Math.PI) / 180);
      ctx.fillText(text, 0, 0);
    } else {
      const textWidth = Math.max(ctx.measureText(text).width, fontPx * 3);
      const stepX = Math.round(textWidth + fontPx * 2.2);
      const stepY = Math.round(fontPx * 4.4);
      const diag = Math.ceil(Math.hypot(width, height));

      ctx.translate(width / 2, height / 2);
      ctx.rotate((angleDeg * Math.PI) / 180);

      let rowIdx = 0;
      for (let y = -diag; y <= diag; y += stepY) {
        const xOffset = (rowIdx % 2 === 0) ? 0 : stepX / 2;
        for (let x = -diag; x <= diag; x += stepX) {
          ctx.fillText(text, x + xOffset, y);
        }
        rowIdx++;
      }
    }

    ctx.restore();
  }

  function drawPageNumberOnCanvas(ctx, width, height, labelText, position, bandPx) {
    if (!labelText) return;
    const pos = position || 'bottom-center';
    const safeBand = Math.max(18, bandPx || Math.round(height * 0.035));
    const fontPx = Math.max(11, Math.min(26, Math.round(safeBand * 0.44)));
    const sidePad = Math.max(16, Math.round(width * 0.04));

    let x = width / 2;
    let y = height - safeBand * 0.5;
    let align = 'center';

    if (pos === 'bottom-right') {
      x = width - sidePad;
      y = height - safeBand * 0.5;
      align = 'right';
    } else if (pos === 'top-right') {
      x = width - sidePad;
      y = safeBand * 0.5;
      align = 'right';
    }

    ctx.save();
    ctx.font = `600 ${fontPx}px ${UNICODE_FONT_STACK}`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    // Subtle white halo ensures readability over dark or full-bleed merged pages
    ctx.lineWidth = Math.max(2, fontPx * 0.22);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.88)';
    ctx.lineJoin = 'round';
    ctx.strokeText(labelText, x, y);
    ctx.fillStyle = '#334155';
    ctx.fillText(labelText, x, y);
    ctx.restore();
  }

  async function createWatermarkOverlayPng(pageWpt, pageHpt, wmOpts) {
    const scale = Math.min(2.2, 1600 / Math.max(pageWpt, pageHpt));
    const w = Math.max(200, Math.round(pageWpt * scale));
    const h = Math.max(200, Math.round(pageHpt * scale));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, w, h);

    drawWatermarkOnCanvas(ctx, w, h, wmOpts);

    try {
      return await canvasToBytes(canvas, 'image/png');
    } finally {
      releaseCanvas(canvas);
    }
  }

  async function createPageNumberOverlayPng(pageWpt, bandHpt, labelText, position) {
    const scale = 3;
    const w = Math.max(300, Math.round(pageWpt * scale));
    const h = Math.max(36, Math.round(bandHpt * scale));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, w, h);

    const effectivePos = position === 'top-right' ? 'top-right' : (position || 'bottom-center');
    drawPageNumberOnCanvas(ctx, w, h, labelText, effectivePos, h);

    try {
      return await canvasToBytes(canvas, 'image/png');
    } finally {
      releaseCanvas(canvas);
    }
  }

  PicDF.ImageProcessor = {
    QUALITY_PRESETS,
    getQualityPreset,
    releaseCanvas,
    loadImage,
    getImageDimensions,
    canvasToBytes,
    renderProcessedCanvas,
    processImageToJpegBytes,
    drawWatermarkOnCanvas,
    drawPageNumberOnCanvas,
    createWatermarkOverlayPng,
    createPageNumberOverlayPng
  };

  // Compatibility alias
  global.ImageProcessor = PicDF.ImageProcessor;
})(window);
