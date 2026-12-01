/**
 * PicDF Studio — Native <dialog> WYSIWYG Live Preview & Quick Adjust Controller
 * Features request-token cancellation, exact paper aspect ratio rendering,
 * per-image rotate/flip/brightness/contrast controls, and Safari light-dismiss fallback.
 */
(function (global) {
  'use strict';

  const PicDF = (global.PicDF = global.PicDF || {});

  function attachSafariLightDismiss(dialogEl) {
    if (!dialogEl) return;
    if ('closedBy' in HTMLDialogElement.prototype) return;

    let pointerStartedOutside = false;

    const isInsideDialog = (ev) => {
      const rect = dialogEl.getBoundingClientRect();
      return (
        ev.clientX >= rect.left &&
        ev.clientX <= rect.right &&
        ev.clientY >= rect.top &&
        ev.clientY <= rect.bottom
      );
    };

    dialogEl.addEventListener('pointerdown', (ev) => {
      pointerStartedOutside = ev.target === dialogEl && !isInsideDialog(ev);
    });

    dialogEl.addEventListener('pointerup', (ev) => {
      if (pointerStartedOutside && ev.target === dialogEl && !isInsideDialog(ev)) {
        dialogEl.close('backdrop');
      }
      pointerStartedOutside = false;
    });
  }

  function createController(config) {
    const getItems = config.getItems;
    const getOptions = config.getOptions;
    const onItemMutated = config.onItemMutated || (() => {});

    const dialog = document.getElementById('previewDialog');
    const metaBadge = document.getElementById('previewMetaBadge');
    const closeBtn = document.getElementById('closePreviewBtn');
    const canvas = document.getElementById('previewCanvas');
    const spinner = document.getElementById('previewSpinner');

    const adjustBar = document.getElementById('previewAdjustBar');
    const slotWrap = document.getElementById('modalSlotWrap');
    const slotSelect = document.getElementById('modalSlotSelect');
    const rotateBtn = document.getElementById('modalRotateBtn');
    const flipBtn = document.getElementById('modalFlipBtn');
    const brightnessRange = document.getElementById('modalBrightnessRange');
    const brightnessVal = document.getElementById('modalBrightnessVal');
    const contrastRange = document.getElementById('modalContrastRange');
    const contrastVal = document.getElementById('modalContrastVal');
    const resetAdjustBtn = document.getElementById('modalResetAdjustBtn');

    const prevBtn = document.getElementById('prevPageBtn');
    const nextBtn = document.getElementById('nextPageBtn');
    const navIndicator = document.getElementById('pageNavIndicator');

    let plannedPages = [];
    let currentPageIdx = 0;
    let activeSlotIdx = 0;
    let renderToken = 0;
    let sliderTimer = null;

    attachSafariLightDismiss(dialog);

    function getActivePage() {
      return plannedPages[currentPageIdx] || null;
    }

    function getActiveImageItem() {
      const page = getActivePage();
      if (!page || page.kind !== 'image-group' || !page.items.length) return null;
      const idx = Math.max(0, Math.min(activeSlotIdx, page.items.length - 1));
      return page.items[idx] || null;
    }

    function syncAdjustControls() {
      const page = getActivePage();
      if (!page || page.kind !== 'image-group' || !page.items.length) {
        adjustBar.hidden = true;
        return;
      }

      adjustBar.hidden = false;
      if (page.items.length > 1) {
        slotWrap.hidden = false;
        slotSelect.textContent = '';
        page.items.forEach((item, idx) => {
          const opt = document.createElement('option');
          opt.value = String(idx);
          const shortName = item.name.length > 18 ? `${item.name.slice(0, 15)}...` : item.name;
          opt.textContent = `Ô ${idx + 1}: ${shortName}`;
          slotSelect.appendChild(opt);
        });
        activeSlotIdx = Math.max(0, Math.min(activeSlotIdx, page.items.length - 1));
        slotSelect.value = String(activeSlotIdx);
      } else {
        slotWrap.hidden = true;
        activeSlotIdx = 0;
      }

      const activeItem = getActiveImageItem();
      if (!activeItem) return;

      const b = Number(activeItem.brightness) || 0;
      const c = Number(activeItem.contrast) || 0;
      brightnessRange.value = String(b);
      brightnessVal.textContent = b > 0 ? `+${b}` : String(b);
      contrastRange.value = String(c);
      contrastVal.textContent = c > 0 ? `+${c}` : String(c);
      flipBtn.classList.toggle('is-active', Boolean(activeItem.flipH));
    }

    function updateNavState() {
      const total = plannedPages.length;
      navIndicator.textContent = `Trang ${total ? currentPageIdx + 1 : 0} / ${total}`;
      prevBtn.disabled = currentPageIdx <= 0;
      nextBtn.disabled = currentPageIdx >= total - 1;
    }

    async function renderCurrentPage(replan) {
      const items = getItems();
      const options = getOptions();

      if (replan) {
        plannedPages = PicDF.PdfBuilder.planPages(items, options);
        if (!plannedPages.length) {
          if (dialog.open) dialog.close();
          return;
        }
        currentPageIdx = Math.max(0, Math.min(currentPageIdx, plannedPages.length - 1));
      }

      const planPage = getActivePage();
      if (!planPage) return;

      updateNavState();
      syncAdjustControls();

      const wMm = Math.round(planPage.pageWmm);
      const hMm = Math.round(planPage.pageHmm);
      metaBadge.textContent = `${planPage.formatLabel} · ${planPage.orientationLabel} · ${wMm} × ${hMm} mm`;

      const myToken = ++renderToken;
      spinner.hidden = false;

      try {
        const rendered = await PicDF.PdfBuilder.renderCompositePageCanvas(planPage, options, 1100);
        if (myToken !== renderToken || !dialog.open) {
          PicDF.ImageProcessor.releaseCanvas(rendered);
          return;
        }

        canvas.width = rendered.width;
        canvas.height = rendered.height;
        const ctx = canvas.getContext('2d');
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(rendered, 0, 0);
        PicDF.ImageProcessor.releaseCanvas(rendered);
      } catch (err) {
        if (myToken === renderToken) {
          console.error('PicDF Preview render error:', err);
        }
      } finally {
        if (myToken === renderToken) {
          spinner.hidden = true;
        }
      }
    }

    function goToPage(index) {
      if (!plannedPages.length) return;
      const clamped = Math.max(0, Math.min(index, plannedPages.length - 1));
      if (clamped === currentPageIdx) return;
      currentPageIdx = clamped;
      activeSlotIdx = 0;
      renderCurrentPage(false);
    }

    function openAtPage(pageIndex) {
      const items = getItems();
      if (!items.length) return;
      const options = getOptions();
      plannedPages = PicDF.PdfBuilder.planPages(items, options);
      if (!plannedPages.length) return;

      currentPageIdx = Math.max(0, Math.min(Number(pageIndex) || 0, plannedPages.length - 1));
      activeSlotIdx = 0;

      if (!dialog.open) {
        dialog.showModal();
      }
      renderCurrentPage(false);
    }

    function openForItem(itemId) {
      const items = getItems();
      if (!items.length) return;
      const options = getOptions();
      plannedPages = PicDF.PdfBuilder.planPages(items, options);
      let targetPageIdx = 0;
      let targetSlotIdx = 0;

      for (let i = 0; i < plannedPages.length; i++) {
        const page = plannedPages[i];
        if (page.kind === 'image-group') {
          const foundSlot = page.items.findIndex((it) => it.id === itemId);
          if (foundSlot !== -1) {
            targetPageIdx = i;
            targetSlotIdx = foundSlot;
            break;
          }
        } else if (page.item && page.item.id === itemId) {
          targetPageIdx = i;
          targetSlotIdx = 0;
          break;
        }
      }

      currentPageIdx = targetPageIdx;
      activeSlotIdx = targetSlotIdx;

      if (!dialog.open) {
        dialog.showModal();
      }
      renderCurrentPage(false);
    }

    function scheduleLiveReRender(replan) {
      clearTimeout(sliderTimer);
      sliderTimer = setTimeout(() => {
        if (dialog.open) renderCurrentPage(Boolean(replan));
      }, 55);
    }

    // Event bindings
    closeBtn.addEventListener('click', () => dialog.close('button'));
    prevBtn.addEventListener('click', () => goToPage(currentPageIdx - 1));
    nextBtn.addEventListener('click', () => goToPage(currentPageIdx + 1));

    slotSelect.addEventListener('change', () => {
      activeSlotIdx = Number(slotSelect.value) || 0;
      syncAdjustControls();
    });

    rotateBtn.addEventListener('click', () => {
      const item = getActiveImageItem();
      if (!item) return;
      item.rotation = ((item.rotation || 0) + 90) % 360;
      onItemMutated(item);
      renderCurrentPage(true);
    });

    flipBtn.addEventListener('click', () => {
      const item = getActiveImageItem();
      if (!item) return;
      item.flipH = !item.flipH;
      onItemMutated(item);
      renderCurrentPage(false);
    });

    brightnessRange.addEventListener('input', () => {
      const item = getActiveImageItem();
      if (!item) return;
      const val = Number(brightnessRange.value) || 0;
      item.brightness = val;
      brightnessVal.textContent = val > 0 ? `+${val}` : String(val);
      onItemMutated(item, true);
      scheduleLiveReRender(false);
    });

    contrastRange.addEventListener('input', () => {
      const item = getActiveImageItem();
      if (!item) return;
      const val = Number(contrastRange.value) || 0;
      item.contrast = val;
      contrastVal.textContent = val > 0 ? `+${val}` : String(val);
      onItemMutated(item, true);
      scheduleLiveReRender(false);
    });

    resetAdjustBtn.addEventListener('click', () => {
      const item = getActiveImageItem();
      if (!item) return;
      item.rotation = 0;
      item.flipH = false;
      item.brightness = 0;
      item.contrast = 0;
      onItemMutated(item);
      renderCurrentPage(true);
    });

    dialog.addEventListener('keydown', (ev) => {
      if (!dialog.open) return;
      const tag = ev.target && ev.target.tagName ? ev.target.tagName.toLowerCase() : '';
      if (tag === 'input' || tag === 'select' || tag === 'textarea') return;
      if (ev.key === 'ArrowLeft') {
        ev.preventDefault();
        goToPage(currentPageIdx - 1);
      } else if (ev.key === 'ArrowRight') {
        ev.preventDefault();
        goToPage(currentPageIdx + 1);
      }
    });

    dialog.addEventListener('close', () => {
      clearTimeout(sliderTimer);
      renderToken++;
      dialog.returnValue = '';
      spinner.hidden = true;
    });

    return {
      openAtPage,
      openForItem,
      refreshIfOpen: () => {
        if (dialog.open) renderCurrentPage(true);
      }
    };
  }

  PicDF.PreviewModal = {
    attachSafariLightDismiss,
    createController
  };
})(window);
