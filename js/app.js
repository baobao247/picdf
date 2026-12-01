/**
 * PicDF Studio — Main UI Controller, State, Drag-Drop Reorder, Clipboard Paste & Theme Sync
 */
(function (global) {
  'use strict';

  const PicDF = (global.PicDF = global.PicDF || {});
  const THEME_KEY = 'bari_theme';
  const PREFS_KEY = 'picdf_prefs_v1';

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const ICON_PATHS = {
    left: ['M19 12H5', 'm12 19-7-7 7-7'],
    right: ['M5 12h14', 'm12 5 7 7-7 7'],
    rotate: ['M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8', 'M21 3v5h-5'],
    eye: ['M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z', 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z'],
    trash: ['M3 6h18', 'M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6', 'M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2'],
    pdfDoc: ['M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z', 'M14 2v6h6', 'M8 13h8', 'M8 17h5']
  };

  function createSvgIcon(name, className) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('class', className || 'icon');

    const paths = ICON_PATHS[name] || [];
    for (const d of paths) {
      const path = document.createElementNS(SVG_NS, 'path');
      path.setAttribute('d', d);
      svg.appendChild(path);
    }
    return svg;
  }

  function formatLocalDateTag(date) {
    const d = date || new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}${m}${day}`;
  }

  function formatLocalTimestamp(date) {
    const d = date || new Date();
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    const ss = String(d.getSeconds()).padStart(2, '0');
    return `${formatLocalDateTag(d)}_${hh}${mm}${ss}`;
  }

  function formatFileSize(bytes) {
    if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }

  function sanitizeFilename(rawName) {
    let clean = String(rawName || '').trim();
    clean = clean.replace(/(\.pdf)+$/gi, '').trim();
    clean = clean.replace(/[<>:"/\\|?*\x00-\x1F]+/g, '_').replace(/\s+/g, ' ').trim();
    clean = clean.replace(/^\.+|\.+$/g, '');
    if (!clean) clean = `PicDF_${formatLocalDateTag()}`;
    return `${clean}.pdf`;
  }

  function initHubLink() {
    const hubLink = document.getElementById('hubBackLink');
    if (!hubLink) return;
    const isLocal =
      location.protocol === 'file:' ||
      location.hostname === 'localhost' ||
      location.hostname === '127.0.0.1' ||
      /\/github\//i.test(location.pathname);
    hubLink.href = isLocal ? '../in4/index.html' : 'https://baobao247.github.io/in4/';
  }

  function initThemeManager() {
    const meta = document.querySelector('meta[name="color-scheme"]');
    const toggleBtn = document.getElementById('themeToggleBtn');
    const mq = global.matchMedia ? global.matchMedia('(prefers-color-scheme: dark)') : null;

    const getSystemTheme = () => (mq && mq.matches ? 'dark' : 'light');

    const readStoredTheme = () => {
      try {
        const val = localStorage.getItem(THEME_KEY) || localStorage.getItem('picdf_theme');
        return (val === 'dark' || val === 'light') ? val : null;
      } catch (_e) {
        return null;
      }
    };

    const applyTheme = (explicit) => {
      const resolved = explicit || getSystemTheme();
      if (meta) meta.content = explicit || 'light dark';
      document.documentElement.dataset.theme = resolved;
      if (toggleBtn) {
        const nextLabel = resolved === 'dark' ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối';
        toggleBtn.setAttribute('aria-label', nextLabel);
        toggleBtn.title = nextLabel;
      }
    };

    applyTheme(readStoredTheme());

    if (toggleBtn) {
      toggleBtn.addEventListener('click', () => {
        const current = document.documentElement.dataset.theme || getSystemTheme();
        const target = current === 'dark' ? 'light' : 'dark';
        const sys = getSystemTheme();

        try {
          if (target === sys) {
            localStorage.removeItem(THEME_KEY);
            localStorage.removeItem('picdf_theme');
            applyTheme(null);
          } else {
            localStorage.setItem(THEME_KEY, target);
            applyTheme(target);
          }
        } catch (_e) {
          applyTheme(target);
        }
      });
    }

    global.addEventListener('storage', (ev) => {
      if (ev.key === THEME_KEY || ev.key === null) {
        applyTheme(readStoredTheme());
      }
    });

    if (mq) {
      const handleOsChange = () => {
        // Never remove an explicit stored preference when OS changes
        if (!readStoredTheme()) {
          applyTheme(null);
        }
      };
      if (mq.addEventListener) mq.addEventListener('change', handleOsChange);
      else if (mq.addListener) mq.addListener(handleOsChange);
    }
  }

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    const allowed =
      location.protocol === 'https:' ||
      location.hostname === 'localhost' ||
      location.hostname === '127.0.0.1';
    if (!allowed) return;
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  function initApp() {
    initHubLink();
    initThemeManager();
    registerServiceWorker();

    // DOM References
    const dom = {
      dropzone: document.getElementById('dropzone'),
      fileInput: document.getElementById('fileInput'),
      addMoreBtn: document.getElementById('addMoreBtn'),
      workspaceToolbar: document.getElementById('workspaceToolbar'),
      emptyStateHint: document.getElementById('emptyStateHint'),
      fileStats: document.getElementById('fileStats'),
      pageEstimateBadge: document.getElementById('pageEstimateBadge'),
      headerStatsBadge: document.getElementById('headerStatsBadge'),
      headerStatsText: document.getElementById('headerStatsText'),
      sortAscBtn: document.getElementById('sortAscBtn'),
      reverseOrderBtn: document.getElementById('reverseOrderBtn'),
      clearAllBtn: document.getElementById('clearAllBtn'),
      previewGrid: document.getElementById('previewGrid'),

      pageSizeSelect: document.getElementById('pageSizeSelect'),
      layoutPerPageSelect: document.getElementById('layoutPerPageSelect'),
      pageOrientationSelect: document.getElementById('pageOrientationSelect'),
      pageMarginSelect: document.getElementById('pageMarginSelect'),
      docFilterSelect: document.getElementById('docFilterSelect'),
      imgQualitySelect: document.getElementById('imgQualitySelect'),
      watermarkInput: document.getElementById('watermarkInput'),
      watermarkOptionsPanel: document.getElementById('watermarkOptionsPanel'),
      watermarkColorSelect: document.getElementById('watermarkColorSelect'),
      watermarkAngleSelect: document.getElementById('watermarkAngleSelect'),
      watermarkSizeSelect: document.getElementById('watermarkSizeSelect'),
      watermarkOpacityRange: document.getElementById('watermarkOpacityRange'),
      watermarkOpacityVal: document.getElementById('watermarkOpacityVal'),
      watermarkTiledCheck: document.getElementById('watermarkTiledCheck'),
      addPageNumbersCheck: document.getElementById('addPageNumbersCheck'),
      pageNumberPosSelect: document.getElementById('pageNumberPosSelect'),
      fileNameInput: document.getElementById('fileNameInput'),

      progressContainer: document.getElementById('progressContainer'),
      progressBarFill: document.getElementById('progressBarFill'),
      progressText: document.getElementById('progressText'),
      progressPercent: document.getElementById('progressPercent'),

      exportResultBanner: document.getElementById('exportResultBanner'),
      exportResultTitle: document.getElementById('exportResultTitle'),
      exportResultInfo: document.getElementById('exportResultInfo'),
      redownloadBtn: document.getElementById('redownloadBtn'),

      previewBtn: document.getElementById('previewBtn'),
      generateBtn: document.getElementById('generateBtn'),
      mobilePreviewBtn: document.getElementById('mobilePreviewBtn'),
      mobileGenerateBtn: document.getElementById('mobileGenerateBtn'),
      mobilePageBadge: document.getElementById('mobilePageBadge'),

      confirmDialog: document.getElementById('confirmDialog'),
      confirmDialogTitle: document.getElementById('confirmDialogTitle'),
      confirmDialogMessage: document.getElementById('confirmDialogMessage'),
      confirmCancelBtn: document.getElementById('confirmCancelBtn'),
      confirmOkBtn: document.getElementById('confirmOkBtn'),

      toastContainer: document.getElementById('toastContainer')
    };

    // App State
    let items = [];
    let isCompiling = false;
    let draggedId = null;
    let lastExportUrl = null;
    let lastExportFilename = '';

    // Native Confirm Dialog Setup
    PicDF.PreviewModal.attachSafariLightDismiss(dom.confirmDialog);

    function showConfirm(opts) {
      return new Promise((resolve) => {
        dom.confirmDialogTitle.textContent = opts.title || 'Xác nhận thao tác';
        dom.confirmDialogMessage.textContent = opts.message || '';
        dom.confirmOkBtn.textContent = opts.confirmLabel || 'Xác nhận';

        let settled = false;
        const cleanup = (result) => {
          if (settled) return;
          settled = true;
          dom.confirmOkBtn.removeEventListener('click', onOk);
          dom.confirmCancelBtn.removeEventListener('click', onCancel);
          dom.confirmDialog.removeEventListener('close', onClose);
          dom.confirmDialog.returnValue = '';
          resolve(result);
        };

        const onOk = () => {
          dom.confirmDialog.close('ok');
          cleanup(true);
        };
        const onCancel = () => {
          dom.confirmDialog.close('cancel');
          cleanup(false);
        };
        const onClose = () => cleanup(dom.confirmDialog.returnValue === 'ok');

        dom.confirmOkBtn.addEventListener('click', onOk);
        dom.confirmCancelBtn.addEventListener('click', onCancel);
        dom.confirmDialog.addEventListener('close', onClose);
        dom.confirmDialog.showModal();
      });
    }

    function showToast(message, type) {
      const toast = document.createElement('div');
      toast.className = `toast${type ? ` is-${type}` : ''}`;
      toast.textContent = message;
      dom.toastContainer.appendChild(toast);

      setTimeout(() => {
        toast.classList.add('is-leaving');
        setTimeout(() => toast.remove(), 220);
      }, 3400);
    }

    function readOptions() {
      return {
        pageFormat: dom.pageSizeSelect.value,
        layoutPerPage: Number(dom.layoutPerPageSelect.value) || 1,
        orientation: dom.pageOrientationSelect.value,
        margin: Number(dom.pageMarginSelect.value) || 0,
        filterType: dom.docFilterSelect.value,
        quality: dom.imgQualitySelect.value,
        watermark: {
          text: dom.watermarkInput.value || '',
          color: dom.watermarkColorSelect.value,
          angle: Number(dom.watermarkAngleSelect.value),
          size: dom.watermarkSizeSelect.value,
          opacity: (Number(dom.watermarkOpacityRange.value) || 20) / 100,
          tiled: dom.watermarkTiledCheck.checked
        },
        addPageNumbers: dom.addPageNumbersCheck.checked,
        pageNumberPos: dom.pageNumberPosSelect.value,
        title: sanitizeFilename(dom.fileNameInput.value).replace(/\.pdf$/i, '')
      };
    }

    function savePrefs() {
      try {
        const opts = readOptions();
        localStorage.setItem(PREFS_KEY, JSON.stringify({
          pageFormat: opts.pageFormat,
          layoutPerPage: opts.layoutPerPage,
          orientation: opts.orientation,
          margin: opts.margin,
          filterType: opts.filterType,
          quality: opts.quality,
          watermarkColor: opts.watermark.color,
          watermarkAngle: opts.watermark.angle,
          watermarkSize: opts.watermark.size,
          watermarkOpacity: dom.watermarkOpacityRange.value,
          watermarkTiled: opts.watermark.tiled,
          addPageNumbers: opts.addPageNumbers,
          pageNumberPos: opts.pageNumberPos
        }));
      } catch (_e) {
        // Ignore private browsing quota errors
      }
    }

    function loadPrefs() {
      try {
        const raw = localStorage.getItem(PREFS_KEY);
        if (!raw) return;
        const p = JSON.parse(raw);
        if (p.pageFormat) dom.pageSizeSelect.value = p.pageFormat;
        if (p.layoutPerPage) dom.layoutPerPageSelect.value = String(p.layoutPerPage);
        if (p.orientation) dom.pageOrientationSelect.value = p.orientation;
        if (p.margin !== undefined) dom.pageMarginSelect.value = String(p.margin);
        if (p.filterType) dom.docFilterSelect.value = p.filterType;
        if (p.quality) dom.imgQualitySelect.value = String(p.quality);
        if (p.watermarkColor) dom.watermarkColorSelect.value = p.watermarkColor;
        if (p.watermarkAngle !== undefined) dom.watermarkAngleSelect.value = String(p.watermarkAngle);
        if (p.watermarkSize) dom.watermarkSizeSelect.value = p.watermarkSize;
        if (p.watermarkOpacity) dom.watermarkOpacityRange.value = String(p.watermarkOpacity);
        if (typeof p.watermarkTiled === 'boolean') dom.watermarkTiledCheck.checked = p.watermarkTiled;
        if (typeof p.addPageNumbers === 'boolean') dom.addPageNumbersCheck.checked = p.addPageNumbers;
        if (p.pageNumberPos) dom.pageNumberPosSelect.value = p.pageNumberPos;
      } catch (_e) {
        // Ignore invalid JSON
      }
    }

    function syncSettingsUi() {
      const hasWm = dom.watermarkInput.value.trim().length > 0;
      dom.watermarkOptionsPanel.classList.toggle('is-dimmed', !hasWm);
      dom.watermarkOpacityVal.textContent = `${dom.watermarkOpacityRange.value}%`;
      dom.pageNumberPosSelect.disabled = !dom.addPageNumbersCheck.checked;

      // Disable Fit option hint when 2-up or 4-up is active
      const multiUp = Number(dom.layoutPerPageSelect.value) > 1;
      const fitOpt = dom.pageSizeSelect.querySelector('option[value="fit"]');
      if (fitOpt) {
        fitOpt.disabled = multiUp;
        if (multiUp && dom.pageSizeSelect.value === 'fit') {
          dom.pageSizeSelect.value = 'a4';
        }
      }
      updateStatsAndButtons();
    }

    function revokeItemResources(item) {
      if (item && item.objectUrl) {
        URL.revokeObjectURL(item.objectUrl);
        item.objectUrl = '';
      }
    }

    function revokeExportUrl() {
      if (lastExportUrl) {
        URL.revokeObjectURL(lastExportUrl);
        lastExportUrl = null;
      }
    }

    function updateStatsAndButtons() {
      const totalItems = items.length;
      const hasItems = totalItems > 0;
      const plannedCount = hasItems ? PicDF.PdfBuilder.planPages(items, readOptions()).length : 0;

      const imgCount = items.filter((it) => it.type === 'image').length;
      const pdfCount = totalItems - imgCount;
      const parts = [];
      if (imgCount) parts.push(`${imgCount} ảnh`);
      if (pdfCount) parts.push(`${pdfCount} tệp PDF`);

      dom.fileStats.textContent = hasItems ? parts.join(' + ') : '0 mục';
      dom.pageEstimateBadge.textContent = `${plannedCount} trang PDF`;
      dom.headerStatsText.textContent = `${plannedCount} trang PDF`;

      dom.workspaceToolbar.hidden = !hasItems;
      dom.emptyStateHint.hidden = hasItems;
      dom.headerStatsBadge.hidden = !hasItems;
      dom.dropzone.classList.toggle('is-compact', hasItems);

      dom.clearAllBtn.disabled = !hasItems || isCompiling;
      dom.previewBtn.disabled = !hasItems || isCompiling;
      dom.generateBtn.disabled = !hasItems || isCompiling;
      dom.mobilePreviewBtn.disabled = !hasItems || isCompiling;
      dom.mobileGenerateBtn.disabled = !hasItems || isCompiling;

      dom.mobilePageBadge.hidden = !hasItems;
      dom.mobilePageBadge.textContent = String(plannedCount);
    }

    function buildCardTransform(item) {
      const transforms = [];
      if (item.flipH) transforms.push('scaleX(-1)');
      if (item.rotation) transforms.push(`rotate(${item.rotation}deg)`);
      return transforms.join(' ');
    }

    function createActionButton(iconName, title, extraClass, disabled, onClick) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `btn-card-action${extraClass ? ` ${extraClass}` : ''}`;
      btn.title = title;
      btn.setAttribute('aria-label', title);
      btn.disabled = Boolean(disabled);
      btn.appendChild(createSvgIcon(iconName, 'icon'));
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        onClick();
      });
      return btn;
    }

    function moveItem(fromIdx, toIdx) {
      if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0 || fromIdx >= items.length || toIdx >= items.length) {
        return;
      }
      const [moved] = items.splice(fromIdx, 1);
      items.splice(toIdx, 0, moved);
      renderGrid();
    }

    function renderGrid() {
      dom.previewGrid.textContent = '';
      const total = items.length;
      const frag = document.createDocumentFragment();

      items.forEach((item, index) => {
        const card = document.createElement('article');
        card.className = 'card-item';
        card.draggable = true;
        card.dataset.id = item.id;
        card.setAttribute('role', 'listitem');

        // Thumbnail region
        const thumbWrap = document.createElement('div');
        thumbWrap.className = 'card-thumb-wrap';

        if (item.type === 'pdf') {
          const poster = document.createElement('div');
          poster.className = 'card-pdf-poster';
          const iconBox = document.createElement('div');
          iconBox.className = 'pdf-icon-box';
          iconBox.appendChild(createSvgIcon('pdfDoc', 'icon icon-xl'));
          const pagesLbl = document.createElement('span');
          pagesLbl.className = 'pdf-pages-label';
          pagesLbl.textContent = `${item.pageCount} trang PDF`;
          poster.appendChild(iconBox);
          poster.appendChild(pagesLbl);
          thumbWrap.appendChild(poster);
        } else {
          const img = document.createElement('img');
          img.className = 'card-thumb-img';
          img.src = item.objectUrl;
          img.alt = item.name;
          img.loading = 'lazy';
          img.decoding = 'async';
          const tf = buildCardTransform(item);
          if (tf) img.style.transform = tf;
          if (item.brightness || item.contrast) {
            const bPct = 100 + (item.brightness || 0) * 1.4;
            const cPct = 100 + (item.contrast || 0) * 1.4;
            img.style.filter = `brightness(${bPct}%) contrast(${cPct}%)`;
          }
          thumbWrap.appendChild(img);
        }

        const badge = document.createElement('span');
        badge.className = 'card-badge';
        badge.textContent = `#${index + 1}`;
        thumbWrap.appendChild(badge);

        const isEdited = Boolean(item.rotation || item.flipH || item.brightness || item.contrast);
        if (item.type === 'pdf') {
          const pill = document.createElement('span');
          pill.className = 'card-type-pill is-pdf';
          pill.textContent = item.rotation ? `PDF · ${item.rotation}°` : 'PDF';
          thumbWrap.appendChild(pill);
        } else if (isEdited) {
          const pill = document.createElement('span');
          pill.className = 'card-type-pill is-edited';
          pill.textContent = item.rotation ? `${item.rotation}°` : 'Đã chỉnh';
          thumbWrap.appendChild(pill);
        }

        // Click thumbnail to open WYSIWYG preview directly on this item
        thumbWrap.addEventListener('dblclick', () => previewModal.openForItem(item.id));

        // Body region (100% textContent — ZERO XSS!)
        const body = document.createElement('div');
        body.className = 'card-body';

        const titleEl = document.createElement('div');
        titleEl.className = 'card-title';
        titleEl.title = item.name;
        titleEl.textContent = item.name;

        const metaEl = document.createElement('div');
        metaEl.className = 'card-meta';
        metaEl.textContent = item.type === 'pdf'
          ? `PDF · ${item.pageCount} trang · ${formatFileSize(item.size)}`
          : `${item.width}×${item.height} · ${formatFileSize(item.size)}`;

        body.appendChild(titleEl);
        body.appendChild(metaEl);

        // Card Actions Bar (5 crisp accessible buttons)
        const actions = document.createElement('div');
        actions.className = 'card-actions';
        actions.appendChild(createActionButton('left', 'Di chuyển lên trước', '', index === 0, () => moveItem(index, index - 1)));
        actions.appendChild(createActionButton('right', 'Di chuyển về sau', '', index === total - 1, () => moveItem(index, index + 1)));
        actions.appendChild(createActionButton('rotate', 'Xoay 90 độ', '', false, () => {
          item.rotation = ((item.rotation || 0) + 90) % 360;
          renderGrid();
        }));
        actions.appendChild(createActionButton('eye', 'Xem trước & chỉnh sửa', '', false, () => {
          previewModal.openForItem(item.id);
        }));
        actions.appendChild(createActionButton('trash', 'Xóa mục này', 'btn-delete', false, () => {
          const [removed] = items.splice(index, 1);
          revokeItemResources(removed);
          renderGrid();
        }));

        // HTML5 Drag & Drop Reordering
        card.addEventListener('dragstart', (ev) => {
          draggedId = item.id;
          card.classList.add('is-dragging');
          if (ev.dataTransfer) {
            ev.dataTransfer.effectAllowed = 'move';
            ev.dataTransfer.setData('text/plain', item.id);
          }
        });

        card.addEventListener('dragover', (ev) => {
          if (!draggedId || draggedId === item.id) return;
          ev.preventDefault();
          if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'move';
          const rect = card.getBoundingClientRect();
          const before = ev.clientX < rect.left + rect.width / 2;
          card.classList.toggle('drag-over-before', before);
          card.classList.toggle('drag-over-after', !before);
        });

        card.addEventListener('dragleave', () => {
          card.classList.remove('drag-over-before', 'drag-over-after');
        });

        card.addEventListener('drop', (ev) => {
          if (!draggedId || draggedId === item.id) return;
          ev.preventDefault();
          ev.stopPropagation();
          const rect = card.getBoundingClientRect();
          const insertBefore = ev.clientX < rect.left + rect.width / 2;
          card.classList.remove('drag-over-before', 'drag-over-after');

          const fromIdx = items.findIndex((it) => it.id === draggedId);
          const targetIdx = items.findIndex((it) => it.id === item.id);
          if (fromIdx === -1 || targetIdx === -1) return;

          const [moved] = items.splice(fromIdx, 1);
          let nextIdx = items.findIndex((it) => it.id === item.id);
          if (!insertBefore) nextIdx += 1;
          items.splice(nextIdx, 0, moved);
          draggedId = null;
          renderGrid();
        });

        card.addEventListener('dragend', () => {
          draggedId = null;
          card.classList.remove('is-dragging');
          dom.previewGrid.querySelectorAll('.drag-over-before, .drag-over-after').forEach((el) => {
            el.classList.remove('drag-over-before', 'drag-over-after');
          });
        });

        card.appendChild(thumbWrap);
        card.appendChild(body);
        card.appendChild(actions);
        frag.appendChild(card);
      });

      dom.previewGrid.appendChild(frag);
      updateStatsAndButtons();
    }

    function updateCardVisual(item) {
      const card = dom.previewGrid.querySelector(`.card-item[data-id="${item.id}"]`);
      if (!card) return;
      const img = card.querySelector('.card-thumb-img');
      if (img) {
        img.style.transform = buildCardTransform(item);
        if (item.brightness || item.contrast) {
          const bPct = 100 + (item.brightness || 0) * 1.4;
          const cPct = 100 + (item.contrast || 0) * 1.4;
          img.style.filter = `brightness(${bPct}%) contrast(${cPct}%)`;
        } else {
          img.style.filter = '';
        }
      }
      const thumbWrap = card.querySelector('.card-thumb-wrap');
      if (thumbWrap && item.type !== 'pdf') {
        const isEdited = Boolean(item.rotation || item.flipH || item.brightness || item.contrast);
        let pill = thumbWrap.querySelector('.card-type-pill');
        if (isEdited) {
          if (!pill) {
            pill = document.createElement('span');
            pill.className = 'card-type-pill is-edited';
            thumbWrap.appendChild(pill);
          }
          pill.textContent = item.rotation ? `${item.rotation}°` : 'Đã chỉnh';
        } else if (pill) {
          pill.remove();
        }
      }
    }

    // Preview Modal Controller
    const previewModal = PicDF.PreviewModal.createController({
      getItems: () => items,
      getOptions: readOptions,
      onItemMutated: (item, lightOnly) => {
        if (lightOnly) {
          updateCardVisual(item);
        } else {
          renderGrid();
        }
      }
    });

    async function loadSingleFile(file, idx) {
      const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
      const isImage = file.type.startsWith('image/') && file.type !== 'image/svg+xml';

      if (!isPdf && !isImage) {
        throw new Error(`Định dạng không hỗ trợ: ${file.name}`);
      }

      const uid = `item_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 7)}`;

      if (isPdf) {
        const info = await PicDF.PdfBuilder.inspectPdfFile(file);
        return {
          id: uid,
          type: 'pdf',
          file,
          objectUrl: '',
          name: file.name || `Document_${idx + 1}.pdf`,
          size: file.size || 0,
          pageCount: info.pageCount,
          widthPt: info.widthPt,
          heightPt: info.heightPt,
          inspected: info.inspected,
          rotation: 0,
          flipH: false,
          brightness: 0,
          contrast: 0
        };
      }

      const objectUrl = URL.createObjectURL(file);
      try {
        const dims = await PicDF.ImageProcessor.getImageDimensions(objectUrl);
        return {
          id: uid,
          type: 'image',
          file,
          objectUrl,
          name: file.name || `Image_${idx + 1}.png`,
          size: file.size || 0,
          width: dims.width,
          height: dims.height,
          rotation: 0,
          flipH: false,
          brightness: 0,
          contrast: 0
        };
      } catch (err) {
        URL.revokeObjectURL(objectUrl);
        throw err;
      }
    }

    async function handleFiles(fileList, sourceTag) {
      if (!fileList || !fileList.length) return;
      const rawFiles = Array.from(fileList);

      // Preserve exact input batch order while isolating broken files
      const settled = await Promise.allSettled(
        rawFiles.map((file, idx) => loadSingleFile(file, idx))
      );

      const added = [];
      let failedCount = 0;
      let offlinePdfWarn = false;

      for (const res of settled) {
        if (res.status === 'fulfilled' && res.value) {
          added.push(res.value);
          if (res.value.type === 'pdf' && !res.value.inspected) {
            offlinePdfWarn = true;
          }
        } else {
          failedCount++;
        }
      }

      if (added.length) {
        items.push(...added);
        renderGrid();
        const originText = sourceTag === 'clipboard' ? ' từ bộ nhớ tạm (Ctrl+V)' : '';
        showToast(`Đã thêm ${added.length} tệp${originText}`, 'success');
      }

      if (offlinePdfWarn) {
        showToast('Đang ngoại tuyến: cần kết nối mạng 1 lần để nạp pdf-lib khi ghép tệp PDF.', 'warning');
      }

      if (failedCount > 0) {
        showToast(`Đã bỏ qua ${failedCount} tệp bị lỗi hoặc không đúng định dạng ảnh/PDF.`, 'warning');
      }
    }

    function triggerDownload(url, filename) {
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
    }

    async function handleGeneratePdf() {
      if (!items.length || isCompiling) return;

      isCompiling = true;
      updateStatsAndButtons();
      dom.progressContainer.hidden = false;
      dom.progressBarFill.style.width = '4%';
      dom.progressPercent.textContent = '0%';
      dom.progressText.textContent = 'Đang khởi tạo bộ biên dịch PDF...';

      try {
        const options = readOptions();
        const result = await PicDF.PdfBuilder.generate(items, options, (prog) => {
          const pct = Math.min(99, Math.round((prog.current / Math.max(1, prog.total)) * 100));
          dom.progressBarFill.style.width = `${pct}%`;
          dom.progressPercent.textContent = `${pct}%`;
          dom.progressText.textContent = prog.text || `Đang xử lý trang ${prog.current} / ${prog.total}...`;
        });

        dom.progressBarFill.style.width = '100%';
        dom.progressPercent.textContent = '100%';
        dom.progressText.textContent = 'Hoàn tất biên dịch!';

        const filename = sanitizeFilename(dom.fileNameInput.value);
        revokeExportUrl();
        lastExportUrl = URL.createObjectURL(result.blob);
        lastExportFilename = filename;

        triggerDownload(lastExportUrl, filename);

        dom.exportResultTitle.textContent = `Đã xuất thành công: ${filename}`;
        const engineNote = result.engine === 'native-offline' ? ' · Chế độ ngoại tuyến' : '';
        dom.exportResultInfo.textContent = `${result.pageCount} trang · ${formatFileSize(result.sizeBytes)}${engineNote}`;
        dom.exportResultBanner.hidden = false;

        showToast(`Đã xuất ${filename} (${formatFileSize(result.sizeBytes)})`, 'success');
      } catch (err) {
        console.error('PicDF Export Error:', err);
        showToast(err && err.message ? err.message : 'Lỗi khi biên dịch tệp PDF.', 'error');
      } finally {
        isCompiling = false;
        updateStatsAndButtons();
        setTimeout(() => {
          if (!isCompiling) dom.progressContainer.hidden = true;
        }, 1200);
      }
    }

    // Dropzone & File Input Bindings
    const openPicker = () => dom.fileInput.click();
    dom.dropzone.addEventListener('click', openPicker);
    dom.dropzone.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        openPicker();
      }
    });
    dom.addMoreBtn.addEventListener('click', openPicker);

    dom.fileInput.addEventListener('change', () => {
      handleFiles(dom.fileInput.files, 'picker');
      dom.fileInput.value = '';
    });

    const isFileDrag = (ev) => {
      if (draggedId) return false;
      const types = ev.dataTransfer && ev.dataTransfer.types;
      return types && Array.from(types).includes('Files');
    };

    ['dragenter', 'dragover'].forEach((name) => {
      dom.dropzone.addEventListener(name, (ev) => {
        if (!isFileDrag(ev)) return;
        ev.preventDefault();
        dom.dropzone.classList.add('dragover');
      });
    });

    ['dragleave', 'drop'].forEach((name) => {
      dom.dropzone.addEventListener(name, (ev) => {
        if (!isFileDrag(ev)) return;
        ev.preventDefault();
        dom.dropzone.classList.remove('dragover');
      });
    });

    dom.dropzone.addEventListener('drop', (ev) => {
      if (!isFileDrag(ev)) return;
      ev.stopPropagation();
      handleFiles(ev.dataTransfer.files, 'drop');
    });

    // Also allow dropping external files anywhere on workspace stage
    const mainStage = document.getElementById('mainContent');
    if (mainStage) {
      mainStage.addEventListener('dragover', (ev) => {
        if (!isFileDrag(ev)) return;
        ev.preventDefault();
        dom.dropzone.classList.add('dragover');
      });
      mainStage.addEventListener('dragleave', (ev) => {
        if (!mainStage.contains(ev.relatedTarget)) {
          dom.dropzone.classList.remove('dragover');
        }
      });
      mainStage.addEventListener('drop', (ev) => {
        if (!isFileDrag(ev)) return;
        ev.preventDefault();
        dom.dropzone.classList.remove('dragover');
        handleFiles(ev.dataTransfer.files, 'drop');
      });
    }

    // Global Ctrl+V Clipboard Paste (Images / Screenshots)
    global.addEventListener('paste', (ev) => {
      const cd = ev.clipboardData;
      if (!cd) return;

      const pastedFiles = [];
      if (cd.items && cd.items.length) {
        let imgSeq = 1;
        for (const entry of Array.from(cd.items)) {
          if (entry.kind === 'file') {
            const blob = entry.getAsFile();
            if (blob && (blob.type.startsWith('image/') || blob.type === 'application/pdf')) {
              const ext = blob.type === 'application/pdf'
                ? 'pdf'
                : (blob.type.split('/')[1] || 'png').replace('jpeg', 'jpg');
              const namedFile = blob.name && !/^image\./i.test(blob.name)
                ? blob
                : new File([blob], `Clipboard_${formatLocalTimestamp()}_${imgSeq++}.${ext}`, { type: blob.type });
              pastedFiles.push(namedFile);
            }
          }
        }
      } else if (cd.files && cd.files.length) {
        pastedFiles.push(...Array.from(cd.files));
      }

      if (pastedFiles.length) {
        ev.preventDefault();
        handleFiles(pastedFiles, 'clipboard');
      }
    });

    // Toolbar Actions
    dom.sortAscBtn.addEventListener('click', () => {
      if (items.length < 2) return;
      items.sort((a, b) => a.name.localeCompare(b.name, 'vi', { numeric: true, sensitivity: 'base' }));
      renderGrid();
      showToast('Đã sắp xếp danh sách theo tên A → Z.', 'success');
    });

    dom.reverseOrderBtn.addEventListener('click', () => {
      if (items.length < 2) return;
      items.reverse();
      renderGrid();
      showToast('Đã đảo ngược thứ tự trang.', 'success');
    });

    dom.clearAllBtn.addEventListener('click', async () => {
      if (!items.length || isCompiling) return;
      const confirmed = await showConfirm({
        title: 'Xóa toàn bộ danh sách?',
        message: `Bạn có chắc chắn muốn xóa toàn bộ ${items.length} tệp đang chờ biên dịch? Thao tác này không ảnh hưởng đến tệp gốc trên máy của bạn.`,
        confirmLabel: 'Xóa tất cả'
      });
      if (!confirmed) return;

      items.forEach(revokeItemResources);
      items = [];
      dom.exportResultBanner.hidden = true;
      renderGrid();
      showToast('Đã dọn sạch không gian làm việc.', 'success');
    });

    // Export & Preview Triggers
    dom.previewBtn.addEventListener('click', () => previewModal.openAtPage(0));
    dom.mobilePreviewBtn.addEventListener('click', () => previewModal.openAtPage(0));
    dom.generateBtn.addEventListener('click', handleGeneratePdf);
    dom.mobileGenerateBtn.addEventListener('click', handleGeneratePdf);

    dom.redownloadBtn.addEventListener('click', () => {
      if (lastExportUrl && lastExportFilename) {
        triggerDownload(lastExportUrl, lastExportFilename);
      }
    });

    // Settings Listeners
    const settingControls = [
      dom.pageSizeSelect,
      dom.layoutPerPageSelect,
      dom.pageOrientationSelect,
      dom.pageMarginSelect,
      dom.docFilterSelect,
      dom.imgQualitySelect,
      dom.watermarkInput,
      dom.watermarkColorSelect,
      dom.watermarkAngleSelect,
      dom.watermarkSizeSelect,
      dom.watermarkOpacityRange,
      dom.watermarkTiledCheck,
      dom.addPageNumbersCheck,
      dom.pageNumberPosSelect
    ];

    settingControls.forEach((ctrl) => {
      const evName = ctrl.tagName === 'INPUT' && (ctrl.type === 'text' || ctrl.type === 'range')
        ? 'input'
        : 'change';
      ctrl.addEventListener(evName, () => {
        syncSettingsUi();
        savePrefs();
        previewModal.refreshIfOpen();
      });
    });

    // Release all ObjectURLs on page unload
    global.addEventListener('pagehide', () => {
      items.forEach(revokeItemResources);
      revokeExportUrl();
    });

    // Initial Boot
    loadPrefs();
    if (!dom.fileNameInput.value) {
      dom.fileNameInput.value = `PicDF_${formatLocalDateTag()}`;
    }
    syncSettingsUi();
    renderGrid();
  }

  document.addEventListener('DOMContentLoaded', initApp);
})(window);
