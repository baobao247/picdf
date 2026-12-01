/**
 * PicDF Studio — PDF Layout Planner, pdf-lib Engine & Offline Native PDF 1.4 Fallback
 * Coordinates 1-up/2-up/4-up layouts, merging existing PDFs, Vietnamese PNG overlays,
 * non-blocking page compilation with progress updates, and offline fallback export.
 */
(function (global) {
  'use strict';

  const PicDF = (global.PicDF = global.PicDF || {});

  const MM_TO_PT = 72 / 25.4;
  const PT_TO_MM = 25.4 / 72;
  const PX_TO_MM = 25.4 / 96;
  const PAGE_NUM_BAND_MM = 9.5;

  const PAPER_SIZES_MM = {
    a4: { w: 210, h: 297, label: 'A4' },
    letter: { w: 215.9, h: 279.4, label: 'US Letter' }
  };

  const PDFLIB_URLS = [
    'https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js',
    'https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js'
  ];

  let pdfLibLoadPromise = null;

  function yieldToMain() {
    return new Promise((resolve) => {
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => setTimeout(resolve, 0));
      } else {
        setTimeout(resolve, 0);
      }
    });
  }

  function loadScript(url) {
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = url;
      script.async = true;
      script.crossOrigin = 'anonymous';
      script.onload = () => resolve();
      script.onerror = () => {
        script.remove();
        reject(new Error(`Không thể tải thư viện từ ${url}`));
      };
      document.head.appendChild(script);
    });
  }

  async function ensurePdfLib() {
    if (global.PDFLib && global.PDFLib.PDFDocument) {
      return global.PDFLib;
    }
    if (!pdfLibLoadPromise) {
      pdfLibLoadPromise = (async () => {
        let lastErr = null;
        for (const url of PDFLIB_URLS) {
          try {
            await loadScript(url);
            if (global.PDFLib && global.PDFLib.PDFDocument) {
              return global.PDFLib;
            }
          } catch (err) {
            lastErr = err;
          }
        }
        pdfLibLoadPromise = null;
        throw lastErr || new Error('Không thể tải thư viện pdf-lib khi ngoại tuyến');
      })();
    }
    return pdfLibLoadPromise;
  }

  async function inspectPdfFile(file) {
    try {
      const PDFLib = await ensurePdfLib();
      const buffer = await file.arrayBuffer();
      const doc = await PDFLib.PDFDocument.load(buffer, { ignoreEncryption: true });
      const pageCount = Math.max(1, doc.getPageCount());
      const firstPage = doc.getPage(0);
      const size = firstPage ? firstPage.getSize() : { width: 595.28, height: 841.89 };
      return {
        pageCount,
        widthPt: size.width,
        heightPt: size.height,
        inspected: true
      };
    } catch (err) {
      return {
        pageCount: 1,
        widthPt: 595.28,
        heightPt: 841.89,
        inspected: false,
        error: err && err.message ? err.message : 'Cần kết nối mạng để đọc tệp PDF'
      };
    }
  }

  function getOrientedImageDims(item) {
    const rot = (((item.rotation || 0) % 360) + 360) % 360;
    const rawW = Math.max(1, Number(item.width) || 1000);
    const rawH = Math.max(1, Number(item.height) || 1000);
    return (rot === 90 || rot === 270) ? { w: rawH, h: rawW } : { w: rawW, h: rawH };
  }

  function computeImagePageGeometry(groupItems, options) {
    const layout = Math.max(1, Number(options.layoutPerPage) || 1);
    const pageFormat = (layout > 1 && options.pageFormat === 'fit') ? 'a4' : (options.pageFormat || 'a4');
    const orientPref = options.orientation || 'auto';
    const marginMm = Math.max(0, Number(options.margin) || 0);
    const addPageNumbers = options.addPageNumbers !== false;
    const pageNumberPos = options.pageNumberPos || 'bottom-center';

    const marginTop = (addPageNumbers && pageNumberPos === 'top-right')
      ? Math.max(marginMm, PAGE_NUM_BAND_MM)
      : marginMm;
    const marginBottom = (addPageNumbers && pageNumberPos !== 'top-right')
      ? Math.max(marginMm, PAGE_NUM_BAND_MM)
      : marginMm;

    let pageWmm;
    let pageHmm;
    let formatLabel;

    if (pageFormat === 'fit' && groupItems.length === 1) {
      const dims = getOrientedImageDims(groupItems[0]);
      // Scale naturally at 96 DPI while ensuring tiny icons never collapse inside margins
      let imgWmm = dims.w * PX_TO_MM;
      let imgHmm = dims.h * PX_TO_MM;
      const minContent = 40;
      const maxContent = 320;
      const maxSide = Math.max(imgWmm, imgHmm);
      if (maxSide < minContent) {
        const up = minContent / Math.max(1, maxSide);
        imgWmm *= up;
        imgHmm *= up;
      } else if (maxSide > maxContent) {
        const down = maxContent / maxSide;
        imgWmm *= down;
        imgHmm *= down;
      }
      pageWmm = imgWmm + marginMm * 2;
      pageHmm = imgHmm + marginTop + marginBottom;
      formatLabel = 'Fit';
    } else {
      const base = PAPER_SIZES_MM[pageFormat] || PAPER_SIZES_MM.a4;
      let isLandscape = false;
      if (orientPref === 'landscape') {
        isLandscape = true;
      } else if (orientPref === 'portrait') {
        isLandscape = false;
      } else {
        // Auto orientation: evaluate aspect of first image (or majority in group)
        let landscapeVotes = 0;
        for (const it of groupItems) {
          const d = getOrientedImageDims(it);
          if (d.w > d.h * 1.04) landscapeVotes++;
        }
        isLandscape = landscapeVotes > groupItems.length / 2;
      }

      pageWmm = isLandscape ? base.h : base.w;
      pageHmm = isLandscape ? base.w : base.h;
      formatLabel = base.label;
    }

    // Clamp available content box safely so margins can never produce negative dims
    const effMarginX = Math.min(marginMm, Math.max(0, (pageWmm - 16) / 2));
    const maxVertMargin = Math.max(0, pageHmm - 20);
    let effTop = marginTop;
    let effBottom = marginBottom;
    if (effTop + effBottom > maxVertMargin) {
      const ratio = maxVertMargin / (effTop + effBottom);
      effTop *= ratio;
      effBottom *= ratio;
    }

    const availW = Math.max(12, pageWmm - effMarginX * 2);
    const availH = Math.max(12, pageHmm - effTop - effBottom);

    const slots = [];
    const gutter = Math.min(6, availW * 0.04, availH * 0.04);

    if (layout === 1) {
      slots.push({ x: effMarginX, y: effTop, w: availW, h: availH });
    } else if (layout === 2) {
      if (pageWmm >= pageHmm) {
        const sw = (availW - gutter) / 2;
        slots.push({ x: effMarginX, y: effTop, w: sw, h: availH });
        slots.push({ x: effMarginX + sw + gutter, y: effTop, w: sw, h: availH });
      } else {
        const sh = (availH - gutter) / 2;
        slots.push({ x: effMarginX, y: effTop, w: availW, h: sh });
        slots.push({ x: effMarginX, y: effTop + sh + gutter, w: availW, h: sh });
      }
    } else {
      // 4-up 2x2 grid
      const sw = (availW - gutter) / 2;
      const sh = (availH - gutter) / 2;
      slots.push({ x: effMarginX, y: effTop, w: sw, h: sh });
      slots.push({ x: effMarginX + sw + gutter, y: effTop, w: sw, h: sh });
      slots.push({ x: effMarginX, y: effTop + sh + gutter, w: sw, h: sh });
      slots.push({ x: effMarginX + sw + gutter, y: effTop + sh + gutter, w: sw, h: sh });
    }

    return {
      pageWmm,
      pageHmm,
      pageWpt: pageWmm * MM_TO_PT,
      pageHpt: pageHmm * MM_TO_PT,
      orientationLabel: pageWmm >= pageHmm ? 'Ngang' : 'Dọc',
      formatLabel,
      slots
    };
  }

  function planPages(items, options) {
    const opts = options || {};
    const layout = Math.max(1, Number(opts.layoutPerPage) || 1);
    const planned = [];
    let imgBuffer = [];

    const flushImages = () => {
      if (!imgBuffer.length) return;
      for (let i = 0; i < imgBuffer.length; i += layout) {
        const chunk = imgBuffer.slice(i, i + layout);
        const geom = computeImagePageGeometry(chunk, opts);
        planned.push({
          kind: 'image-group',
          items: chunk,
          ...geom
        });
      }
      imgBuffer = [];
    };

    for (const item of items) {
      if (item.type === 'pdf') {
        flushImages();
        const totalSrcPages = Math.max(1, Number(item.pageCount) || 1);
        const rot = (((item.rotation || 0) % 360) + 360) % 360;
        const swap = rot === 90 || rot === 270;
        const wPt = swap ? (item.heightPt || 841.89) : (item.widthPt || 595.28);
        const hPt = swap ? (item.widthPt || 595.28) : (item.heightPt || 841.89);

        for (let p = 0; p < totalSrcPages; p++) {
          planned.push({
            kind: 'pdf-page',
            item,
            sourcePageIndex: p,
            sourcePageCount: totalSrcPages,
            pageWpt: wPt,
            pageHpt: hPt,
            pageWmm: wPt * PT_TO_MM,
            pageHmm: hPt * PT_TO_MM,
            orientationLabel: wPt >= hPt ? 'Ngang' : 'Dọc',
            formatLabel: 'PDF gốc'
          });
        }
      } else {
        imgBuffer.push(item);
      }
    }
    flushImages();

    const totalPages = planned.length;
    planned.forEach((page, idx) => {
      page.pageNumber = idx + 1;
      page.totalPages = totalPages;
    });

    return planned;
  }

  async function renderCompositePageCanvas(planPage, options, targetMaxPx) {
    const ImageProcessor = PicDF.ImageProcessor;
    const maxEdge = targetMaxPx || 1100;
    const scale = maxEdge / Math.max(planPage.pageWmm, planPage.pageHmm);
    const cw = Math.max(180, Math.round(planPage.pageWmm * scale));
    const ch = Math.max(180, Math.round(planPage.pageHmm * scale));

    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d');

    // Pure white paper sheet
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, cw, ch);

    if (planPage.kind === 'image-group') {
      const slotMaxDim = Math.max(600, Math.round(maxEdge / (planPage.items.length > 1 ? 1.45 : 1)));

      for (let i = 0; i < planPage.items.length; i++) {
        const item = planPage.items[i];
        const slot = planPage.slots[i];
        if (!slot) continue;

        const processed = await ImageProcessor.renderProcessedCanvas(item, {
          quality: options.quality,
          filterType: options.filterType,
          maxDim: slotMaxDim
        });

        try {
          const sx = slot.x * scale;
          const sy = slot.y * scale;
          const sw = slot.w * scale;
          const sh = slot.h * scale;

          const fitScale = Math.min(sw / processed.width, sh / processed.height);
          const drawW = processed.width * fitScale;
          const drawH = processed.height * fitScale;
          const dx = sx + (sw - drawW) / 2;
          const dy = sy + (sh - drawH) / 2;

          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(processed.canvas, dx, dy, drawW, drawH);
        } finally {
          ImageProcessor.releaseCanvas(processed.canvas);
        }
      }
    } else if (planPage.kind === 'pdf-page') {
      // Honest visual representation of an existing merged PDF page
      const pad = Math.round(Math.min(cw, ch) * 0.08);
      ctx.save();
      ctx.fillStyle = '#f8fafc';
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = Math.max(1.5, cw * 0.003);
      ctx.fillRect(pad, pad, cw - pad * 2, ch - pad * 2);
      ctx.strokeRect(pad, pad, cw - pad * 2, ch - pad * 2);

      // Decorative wireframe text lines representing vector PDF content
      ctx.fillStyle = '#e2e8f0';
      const lineX = pad * 1.65;
      const lineW = cw - pad * 3.3;
      const lineH = Math.max(6, Math.round(ch * 0.012));
      for (let row = 0; row < 7; row++) {
        const factor = row === 0 ? 0.55 : (row === 6 ? 0.68 : 0.96 - (row % 3) * 0.08);
        const ly = pad * 2 + row * lineH * 2.5;
        if (ly < ch * 0.38) {
          ctx.fillRect(lineX, ly, lineW * factor, lineH);
        }
      }

      // Center PDF merge badge
      const centerX = cw / 2;
      const centerY = ch * 0.56;
      const badgeW = Math.min(cw * 0.72, 340);
      const badgeH = Math.max(96, ch * 0.17);
      ctx.fillStyle = '#eef2ff';
      ctx.strokeStyle = '#818cf8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      if (ctx.roundRect) {
        ctx.roundRect(centerX - badgeW / 2, centerY - badgeH / 2, badgeW, badgeH, 14);
      } else {
        ctx.rect(centerX - badgeW / 2, centerY - badgeH / 2, badgeW, badgeH);
      }
      ctx.fill();
      ctx.stroke();

      const fontBase = Math.max(13, Math.round(cw * 0.028));
      ctx.fillStyle = '#3730a3';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `700 ${fontBase}px "Plus Jakarta Sans", system-ui, sans-serif`;
      ctx.fillText('TỆP PDF GHÉP GỐC (VECTOR)', centerX, centerY - fontBase * 1.35);

      ctx.fillStyle = '#0f172a';
      ctx.font = `600 ${Math.round(fontBase * 0.92)}px "Plus Jakarta Sans", system-ui, sans-serif`;
      const safeName = planPage.item.name.length > 34
        ? `${planPage.item.name.slice(0, 31)}...`
        : planPage.item.name;
      ctx.fillText(safeName, centerX, centerY + fontBase * 0.15);

      ctx.fillStyle = '#475569';
      ctx.font = `600 ${Math.round(fontBase * 0.8)}px "JetBrains Mono", monospace`;
      const rotNote = planPage.item.rotation ? ` · Xoay ${planPage.item.rotation}°` : '';
      ctx.fillText(
        `Trang gốc ${planPage.sourcePageIndex + 1} / ${planPage.sourcePageCount}${rotNote}`,
        centerX,
        centerY + fontBase * 1.5
      );
      ctx.restore();
    }

    // Watermark overlay (100% WYSIWYG parity with PDF output)
    if (options.watermark && options.watermark.text && options.watermark.text.trim()) {
      ImageProcessor.drawWatermarkOnCanvas(ctx, cw, ch, options.watermark);
    }

    // Vietnamese page numbers in reserved safe band
    if (options.addPageNumbers) {
      const bandPx = PAGE_NUM_BAND_MM * scale;
      const label = `Trang ${planPage.pageNumber} / ${planPage.totalPages}`;
      ImageProcessor.drawPageNumberOnCanvas(ctx, cw, ch, label, options.pageNumberPos, bandPx);
    }

    return canvas;
  }

  function buildNativePdfFromJpegPages(jpegPages) {
    // Zero-dependency spec-compliant PDF 1.4 binary writer for 100% offline image exports
    const enc = new TextEncoder();
    const chunks = [];
    let offset = 0;

    const pushStr = (str) => {
      const bytes = enc.encode(str);
      chunks.push(bytes);
      offset += bytes.length;
    };
    const pushBytes = (bytes) => {
      chunks.push(bytes);
      offset += bytes.length;
    };

    const pageCount = jpegPages.length;
    // Object numbering: 1 = Catalog, 2 = Pages, then per page: Page, Image XObject, Content Stream
    const totalObjs = 2 + pageCount * 3;
    const offsets = new Array(totalObjs + 1).fill(0);

    pushStr('%PDF-1.4\n');
    pushBytes(new Uint8Array([0x25, 0xE2, 0xE3, 0xCF, 0xD3, 0x0A]));

    offsets[1] = offset;
    pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

    const kids = [];
    for (let i = 0; i < pageCount; i++) {
      kids.push(`${3 + i * 3} 0 R`);
    }
    offsets[2] = offset;
    pushStr(`2 0 obj\n<< /Type /Pages /Kids [ ${kids.join(' ')} ] /Count ${pageCount} >>\nendobj\n`);

    for (let i = 0; i < pageCount; i++) {
      const p = jpegPages[i];
      const pageId = 3 + i * 3;
      const imgId = pageId + 1;
      const contentId = pageId + 2;
      const wPt = p.pageWpt.toFixed(2);
      const hPt = p.pageHpt.toFixed(2);

      offsets[pageId] = offset;
      pushStr(
        `${pageId} 0 obj\n` +
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${wPt} ${hPt}] ` +
        `/Resources << /XObject << /Im0 ${imgId} 0 R >> >> /Contents ${contentId} 0 R >>\n` +
        `endobj\n`
      );

      offsets[imgId] = offset;
      pushStr(
        `${imgId} 0 obj\n` +
        `<< /Type /XObject /Subtype /Image /Width ${p.imgW} /Height ${p.imgH} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpegBytes.length} >>\n` +
        `stream\n`
      );
      pushBytes(p.jpegBytes);
      pushStr('\nendstream\nendobj\n');

      const streamText = `q\n${wPt} 0 0 ${hPt} 0 0 cm\n/Im0 Do\nQ\n`;
      const streamBytes = enc.encode(streamText);
      offsets[contentId] = offset;
      pushStr(`${contentId} 0 obj\n<< /Length ${streamBytes.length} >>\nstream\n`);
      pushBytes(streamBytes);
      pushStr('endstream\nendobj\n');
    }

    const xrefPos = offset;
    pushStr(`xref\n0 ${totalObjs + 1}\n0000000000 65535 f \n`);
    for (let id = 1; id <= totalObjs; id++) {
      pushStr(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`);
    }
    pushStr(
      `trailer\n<< /Size ${totalObjs + 1} /Root 1 0 R >>\n` +
      `startxref\n${xrefPos}\n%%EOF\n`
    );

    return new Blob(chunks, { type: 'application/pdf' });
  }

  async function generateWithNativeFallback(planned, options, onProgress) {
    const ImageProcessor = PicDF.ImageProcessor;
    const preset = ImageProcessor.getQualityPreset(options.quality);
    const hasPdfMerge = planned.some((p) => p.kind === 'pdf-page');
    if (hasPdfMerge) {
      throw new Error('Ghép tệp PDF có sẵn cần thư viện pdf-lib (vui lòng kết nối mạng một lần). Chuyển đổi ảnh sang PDF vẫn hoạt động 100% ngoại tuyến!');
    }

    const jpegPages = [];
    for (let i = 0; i < planned.length; i++) {
      const planPage = planned[i];
      if (onProgress) {
        onProgress({
          current: i + 1,
          total: planned.length,
          text: `Đang xử lý trang ${i + 1} / ${planned.length} (chế độ ngoại tuyến)...`
        });
      }
      await yieldToMain();

      const canvas = await renderCompositePageCanvas(planPage, options, preset.maxDim);
      try {
        const jpegBytes = await ImageProcessor.canvasToBytes(canvas, 'image/jpeg', preset.jpegQuality);
        jpegPages.push({
          jpegBytes,
          imgW: canvas.width,
          imgH: canvas.height,
          pageWpt: planPage.pageWpt,
          pageHpt: planPage.pageHpt
        });
      } finally {
        ImageProcessor.releaseCanvas(canvas);
      }
    }

    const blob = buildNativePdfFromJpegPages(jpegPages);
    return {
      blob,
      sizeBytes: blob.size,
      pageCount: planned.length,
      engine: 'native-offline'
    };
  }

  async function generate(items, options, onProgress) {
    if (!items || !items.length) {
      throw new Error('Danh sách tệp đang trống');
    }

    const opts = options || {};
    const planned = planPages(items, opts);
    if (!planned.length) {
      throw new Error('Không có trang nào để biên dịch');
    }

    let PDFLib = null;
    try {
      PDFLib = await ensurePdfLib();
    } catch (_offlineErr) {
      return generateWithNativeFallback(planned, opts, onProgress);
    }

    const ImageProcessor = PicDF.ImageProcessor;
    const pdfDoc = await PDFLib.PDFDocument.create();
    pdfDoc.setCreator('PicDF Studio');
    pdfDoc.setProducer('PicDF Studio Client-Side PDF Engine');
    if (opts.title) pdfDoc.setTitle(opts.title);

    const sourcePdfCache = new Map();
    const watermarkCache = new Map();
    const hasWatermark = Boolean(opts.watermark && opts.watermark.text && opts.watermark.text.trim());
    const bandHpt = PAGE_NUM_BAND_MM * MM_TO_PT;

    for (let i = 0; i < planned.length; i++) {
      const planPage = planned[i];
      if (onProgress) {
        onProgress({
          current: i + 1,
          total: planned.length,
          text: `Đang xử lý trang ${i + 1} / ${planned.length}...`
        });
      }
      await yieldToMain();

      let pdfPage;
      let actualWpt;
      let actualHpt;

      if (planPage.kind === 'image-group') {
        pdfPage = pdfDoc.addPage([planPage.pageWpt, planPage.pageHpt]);
        actualWpt = planPage.pageWpt;
        actualHpt = planPage.pageHpt;

        pdfPage.drawRectangle({
          x: 0,
          y: 0,
          width: actualWpt,
          height: actualHpt,
          color: PDFLib.rgb(1, 1, 1)
        });

        for (let s = 0; s < planPage.items.length; s++) {
          const item = planPage.items[s];
          const slot = planPage.slots[s];
          if (!slot) continue;

          const processed = await ImageProcessor.processImageToJpegBytes(item, {
            quality: opts.quality,
            filterType: opts.filterType
          });

          const embeddedJpg = await pdfDoc.embedJpg(processed.bytes);
          const fitScale = Math.min(slot.w / processed.width, slot.h / processed.height);
          const drawWmm = processed.width * fitScale;
          const drawHmm = processed.height * fitScale;
          const drawXmm = slot.x + (slot.w - drawWmm) / 2;
          const drawTopMm = slot.y + (slot.h - drawHmm) / 2;

          pdfPage.drawImage(embeddedJpg, {
            x: drawXmm * MM_TO_PT,
            y: (planPage.pageHmm - (drawTopMm + drawHmm)) * MM_TO_PT,
            width: drawWmm * MM_TO_PT,
            height: drawHmm * MM_TO_PT
          });
        }
      } else {
        // Merge page directly from existing PDF document
        let srcDoc = sourcePdfCache.get(planPage.item.id);
        if (!srcDoc) {
          const buf = await planPage.item.file.arrayBuffer();
          srcDoc = await PDFLib.PDFDocument.load(buf, { ignoreEncryption: true });
          sourcePdfCache.set(planPage.item.id, srcDoc);
        }
        const safeIdx = Math.min(planPage.sourcePageIndex, Math.max(0, srcDoc.getPageCount() - 1));
        const copiedPages = await pdfDoc.copyPages(srcDoc, [safeIdx]);
        pdfPage = copiedPages[0];
        pdfDoc.addPage(pdfPage);

        if (planPage.item.rotation) {
          const currentRot = pdfPage.getRotation() ? pdfPage.getRotation().angle : 0;
          pdfPage.setRotation(PDFLib.degrees((currentRot + planPage.item.rotation) % 360));
        }

        const sz = pdfPage.getSize();
        actualWpt = sz.width;
        actualHpt = sz.height;
      }

      // Overlay crisp Vietnamese Watermark PNG (cached by rounded page dimensions)
      if (hasWatermark) {
        const cacheKey = `${Math.round(actualWpt / 10)}x${Math.round(actualHpt / 10)}`;
        let wmEmbedded = watermarkCache.get(cacheKey);
        if (!wmEmbedded) {
          const wmBytes = await ImageProcessor.createWatermarkOverlayPng(actualWpt, actualHpt, opts.watermark);
          wmEmbedded = await pdfDoc.embedPng(wmBytes);
          watermarkCache.set(cacheKey, wmEmbedded);
        }
        pdfPage.drawImage(wmEmbedded, {
          x: 0,
          y: 0,
          width: actualWpt,
          height: actualHpt
        });
      }

      // Overlay crisp Vietnamese Page Number PNG in safe band
      if (opts.addPageNumbers) {
        const label = `Trang ${planPage.pageNumber} / ${planPage.totalPages}`;
        const numBytes = await ImageProcessor.createPageNumberOverlayPng(
          actualWpt,
          bandHpt,
          label,
          opts.pageNumberPos
        );
        const numEmbedded = await pdfDoc.embedPng(numBytes);
        const yPos = opts.pageNumberPos === 'top-right' ? Math.max(0, actualHpt - bandHpt) : 0;
        pdfPage.drawImage(numEmbedded, {
          x: 0,
          y: yPos,
          width: actualWpt,
          height: bandHpt
        });
      }
    }

    if (onProgress) {
      onProgress({
        current: planned.length,
        total: planned.length,
        text: 'Đang hoàn thiện và đóng gói tệp PDF...'
      });
    }
    await yieldToMain();

    const pdfBytes = await pdfDoc.save();
    const blob = new Blob([pdfBytes], { type: 'application/pdf' });
    return {
      blob,
      sizeBytes: blob.size,
      pageCount: planned.length,
      engine: 'pdf-lib'
    };
  }

  PicDF.PdfBuilder = {
    MM_TO_PT,
    PT_TO_MM,
    PAGE_NUM_BAND_MM,
    ensurePdfLib,
    inspectPdfFile,
    planPages,
    renderCompositePageCanvas,
    generate
  };

  // Compatibility alias
  global.PdfBuilder = PicDF.PdfBuilder;
})(window);
