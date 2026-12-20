/*
 * EN: Full-panel PNG/GIF export with synchronized canvas and CSS animation snapshots.
 * RU: Экспорт панели в статичный PNG или анимированный GIF с синхронизацией canvas и CSS-анимаций.
 * UK: Експорт панелі у статичний PNG або анімований GIF із синхронізацією canvas і CSS-анімацій.
 */
(() => {
  'use strict';

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const XHTML_NS = 'http://www.w3.org/1999/xhtml';
  const MAX_PIXELS = 22_000_000;
  const MAX_SIDE = 16_384;
  // Source DOM dimensions are bounded separately from the final raster limits.
  // They protect cloning/serialization before the raster can be downscaled.
  const MAX_SOURCE_WIDTH = 12_000;
  const MAX_SOURCE_HEIGHT = 20_000;

  function computeRasterSize(width, height, requestedScale = 2) {
    const rawWidth = Number(width);
    const rawHeight = Number(height);
    if (!Number.isFinite(rawWidth) || !Number.isFinite(rawHeight) || rawWidth <= 0 || rawHeight <= 0) {
      throw new RangeError('Raster source dimensions must be finite positive numbers');
    }
    const safeWidth = Math.max(1, Math.ceil(rawWidth));
    const safeHeight = Math.max(1, Math.ceil(rawHeight));
    const requested = Number.isFinite(Number(requestedScale)) ? Math.max(0.1, Math.min(3, Number(requestedScale))) : 2;
    // Compute the pixel limit without multiplying width * height first, which
    // could overflow for unusually large but finite caller-supplied dimensions.
    const pixelScale = Math.sqrt(MAX_PIXELS) / Math.sqrt(safeWidth) / Math.sqrt(safeHeight);
    const sideScale = MAX_SIDE / Math.max(safeWidth, safeHeight);
    // Do not impose a 0.25 lower bound: it could violate MAX_SIDE/MAX_PIXELS
    // for very large inputs. Any finite positive scale is valid for PNG export.
    const scale = Math.min(requested, pixelScale, sideScale);
    return Object.freeze({
      width: Math.max(1, Math.floor(safeWidth * scale)),
      height: Math.max(1, Math.floor(safeHeight * scale)),
      scale
    });
  }

  function sanitizeFilename(value) {
    const cleaned = String(value || 'volume-controller-pro-showcase')
      .normalize('NFKC')
      .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^[-.]+|[-.]+$/g, '')
      .slice(0, 100);
    return cleaned || 'volume-controller-pro-showcase';
  }

  function stylesheetText(doc, warnings = []) {
    const chunks = [];
    for (const sheet of Array.from(doc.styleSheets || [])) {
      try {
        const rules = sheet.cssRules;
        if (!rules) continue;
        for (const rule of Array.from(rules)) chunks.push(rule.cssText);
      } catch (_) {
        warnings.push('A stylesheet could not be inlined; some exported styles may be missing.');
      }
    }
    return chunks.join('\n');
  }

  function copyAttributes(source, target) {
    for (const attribute of Array.from(source.attributes || [])) {
      if (attribute.name === 'style') continue;
      try { target.setAttribute(attribute.name, attribute.value); } catch (_) {}
    }
  }

  function syncFormState(sourceRoot, cloneRoot) {
    const sourceNodes = [sourceRoot, ...sourceRoot.querySelectorAll('*')];
    const cloneNodes = [cloneRoot, ...cloneRoot.querySelectorAll('*')];
    const count = Math.min(sourceNodes.length, cloneNodes.length);
    for (let index = 0; index < count; index += 1) {
      const source = sourceNodes[index];
      const clone = cloneNodes[index];
      if (!source || !clone || source.nodeType !== 1 || clone.nodeType !== 1) continue;
      const tag = source.tagName;
      if (tag === 'INPUT') {
        clone.setAttribute('value', source.value);
        if (source.checked) clone.setAttribute('checked', '');
        else clone.removeAttribute('checked');
        if (source.disabled) clone.setAttribute('disabled', '');
        else clone.removeAttribute('disabled');
      } else if (tag === 'TEXTAREA') {
        clone.textContent = source.value;
      } else if (tag === 'SELECT') {
        const sourceOptions = Array.from(source.options || []);
        const cloneOptions = Array.from(clone.options || []);
        sourceOptions.forEach((option, optionIndex) => {
          const copy = cloneOptions[optionIndex];
          if (!copy) return;
          if (option.selected) copy.setAttribute('selected', '');
          else copy.removeAttribute('selected');
        });
      }
      if (tag === 'DETAILS' && source.open) clone.setAttribute('open', '');
    }
  }

  async function blobToDataUrl(blob, win) {
    return new Promise((resolve, reject) => {
      const reader = new win.FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(reader.error || new Error('Could not read image data'));
      reader.readAsDataURL(blob);
    });
  }

  async function inlineImages(sourceRoot, cloneRoot, win, warnings = [], imageCache = null) {
    const sourceImages = Array.from(sourceRoot.querySelectorAll('img'));
    const cloneImages = Array.from(cloneRoot.querySelectorAll('img'));
    await Promise.all(sourceImages.map(async (source, index) => {
      const clone = cloneImages[index];
      if (!clone) {
        warnings.push('An image node could not be copied into the export.');
        return;
      }
      const sourceUrl = source.currentSrc || source.src;
      if (!sourceUrl || sourceUrl.startsWith('data:')) return;
      try {
        let dataUrl = imageCache?.get(sourceUrl);
        if (!dataUrl) {
          const response = await win.fetch(sourceUrl);
          if (!response.ok) {
            warnings.push('An image could not be embedded; the export may omit it.');
            return;
          }
          dataUrl = await blobToDataUrl(await response.blob(), win);
          imageCache?.set(sourceUrl, dataUrl);
        }
        clone.setAttribute('src', dataUrl);
      } catch (_) {
        // Keep the original URL as a best-effort fallback, but tell the user
        // that the renderer may not be able to load it inside the SVG snapshot.
        warnings.push('An external image could not be embedded (possibly blocked by CORS); it may be missing from the exported PNG.');
        clone.setAttribute('src', sourceUrl);
      }
    }));
  }

  function inlineCanvases(sourceRoot, cloneRoot, win, warnings = []) {
    const sourceCanvases = Array.from(sourceRoot.querySelectorAll('canvas'));
    const cloneCanvases = Array.from(cloneRoot.querySelectorAll('canvas'));
    sourceCanvases.forEach((source, index) => {
      const clone = cloneCanvases[index];
      if (!clone) {
        warnings.push('A canvas node could not be copied into the export.');
        return;
      }
      try {
        const image = source.ownerDocument.createElement('img');
        image.id = clone.id;
        image.className = clone.className;
        image.alt = '';
        image.setAttribute('src', source.toDataURL('image/png'));
        const rect = source.getBoundingClientRect();
        const computed = win.getComputedStyle(source);
        image.style.cssText = [
          `display:${computed.display}`,
          `width:${Math.max(1, rect.width)}px`,
          `height:${Math.max(1, rect.height)}px`,
          `max-width:${computed.maxWidth}`,
          `object-fit:fill`,
          `border-radius:${computed.borderRadius}`,
          `opacity:${computed.opacity}`
        ].join(';');
        clone.replaceWith(image);
      } catch (_) {
        warnings.push(`A canvas${source.id ? ` (#${source.id})` : ''} could not be captured.`);
      }
    });
  }

  function syncAnimationSnapshot(sourceRoot, cloneRoot, doc) {
    if (!doc || typeof doc.getAnimations !== 'function') return;
    let animations = [];
    try { animations = doc.getAnimations({ subtree: true }) || []; } catch (_) { return; }
    const byTarget = new Map();
    for (const animation of animations) {
      const target = animation?.effect?.target;
      if (!target) continue;
      const list = byTarget.get(target) || [];
      list.push(animation);
      byTarget.set(target, list);
    }
    const sourceNodes = [sourceRoot, ...sourceRoot.querySelectorAll('*')];
    const cloneNodes = [cloneRoot, ...cloneRoot.querySelectorAll('*')];
    const count = Math.min(sourceNodes.length, cloneNodes.length);
    const win = doc.defaultView;
    for (let index = 0; index < count; index += 1) {
      const source = sourceNodes[index];
      const clone = cloneNodes[index];
      const active = byTarget.get(source);
      if (!clone || !active?.length || !clone.style) continue;
      const properties = new Set();
      for (const animation of active) {
        // WAAPI animations, CSS keyframes and CSS transitions expose their
        // animated properties differently. Collect the properties from both
        // the keyframes and the transition API when available.
        try {
          const transitionProperty = animation.transitionProperty;
          if (typeof transitionProperty === 'string' && transitionProperty && transitionProperty !== 'all') {
            properties.add(transitionProperty);
          }
          const keyframes = animation.effect?.getKeyframes?.() || [];
          for (const frame of keyframes) {
            for (const property of Object.keys(frame || {})) {
              if (['offset', 'easing', 'composite', 'computedOffset'].includes(property)) continue;
              properties.add(property);
            }
          }
        } catch (_) {
          // The computed-style fallback below still captures known transition properties.
        }
      }
      if (properties.size) {
        const computed = win.getComputedStyle(source);
        for (const property of properties) {
          const cssProperty = property.startsWith('--')
            ? property
            : property.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
          const value = computed.getPropertyValue(cssProperty);
          if (value) clone.style.setProperty(cssProperty, value);
        }
      }
      // Freeze all animated properties at their current computed values. This
      // preserves CSS transitions and JS/WAAPI animations in PNG as one frame,
      // and lets each GIF frame sample the next live animation state.
      clone.style.animation = 'none';
      clone.style.transition = 'none';
      clone.style.caretColor = 'transparent';
    }
  }

  function buildSvgDocument(sourceRoot, cloneRoot, width, height, doc, warnings = [], options = {}) {
    const win = doc.defaultView;
    const captureHtml = doc.createElementNS(XHTML_NS, 'html');
    // Preserve document-level classes and attributes (notably html.showcase-page),
    // otherwise page-scoped showcase CSS is lost inside the SVG foreignObject.
    copyAttributes(doc.documentElement, captureHtml);
    captureHtml.setAttribute('xmlns', XHTML_NS);
    const captureHead = doc.createElementNS(XHTML_NS, 'head');
    const style = doc.createElementNS(XHTML_NS, 'style');
    style.textContent = `${stylesheetText(doc, warnings)}
      .vcp-capture-brand{display:flex;align-items:center;justify-content:space-between;gap:18px;margin:0 0 18px;padding:18px 22px;border:1px solid rgba(148,163,255,.25);border-radius:16px;color:#f2f5ff;background:linear-gradient(115deg,#172747 0%,#35285d 58%,#542d59 100%);font-family:Inter,Segoe UI,Arial,sans-serif}
      .vcp-capture-brand-copy{display:grid;gap:4px}.vcp-capture-brand-kicker{font-size:10px;font-weight:850;letter-spacing:.15em;text-transform:uppercase;color:#9fc6ff}.vcp-capture-brand-title{font-size:23px;font-weight:850;line-height:1.15}.vcp-capture-brand-subtitle{font-size:12px;color:#c1cce5}.vcp-capture-brand-version{padding:7px 10px;border:1px solid rgba(255,255,255,.18);border-radius:9px;color:#d8e4ff;background:rgba(255,255,255,.07);font-size:10px;font-weight:800;white-space:nowrap}
      .vcp-capture-animated,.vcp-capture-animated *,.vcp-capture-animated *::before,.vcp-capture-animated *::after{caret-color:transparent!important;scroll-behavior:auto!important}
    `;
    captureHead.appendChild(style);
    const captureBody = doc.createElementNS(XHTML_NS, 'body');
    copyAttributes(doc.body, captureBody);
    captureBody.style.cssText = `margin:0!important;padding:0!important;width:${width}px!important;min-width:${width}px!important;max-width:${width}px!important;height:${height}px!important;max-height:none!important;overflow:visible!important;`;
    const svgDefinitions = doc.querySelector('.vcp-svg-defs');
    if (svgDefinitions) captureBody.appendChild(svgDefinitions.cloneNode(true));
    cloneRoot.classList.add(options.animated === true ? 'vcp-capture-animated' : 'vcp-capture-static');
    cloneRoot.style.width = `${width}px`;
    cloneRoot.style.minWidth = `${width}px`;
    cloneRoot.style.maxWidth = `${width}px`;
    cloneRoot.style.margin = '0';
    cloneRoot.style.overflow = 'visible';

    if (options.title) {
      const wrapper = doc.createElementNS(XHTML_NS, 'div');
      wrapper.style.cssText = `width:${width}px;max-width:${width}px;box-sizing:border-box;padding:0;margin:0;`;
      const brand = doc.createElementNS(XHTML_NS, 'header');
      brand.setAttribute('class', 'vcp-capture-brand');
      const copy = doc.createElementNS(XHTML_NS, 'div');
      copy.setAttribute('class', 'vcp-capture-brand-copy');
      const kicker = doc.createElementNS(XHTML_NS, 'span');
      kicker.setAttribute('class', 'vcp-capture-brand-kicker');
      kicker.textContent = 'VOLUME CONTROLLER PRO · GITHUB SHOWCASE';
      const title = doc.createElementNS(XHTML_NS, 'strong');
      title.setAttribute('class', 'vcp-capture-brand-title');
      title.textContent = String(options.title);
      const subtitle = doc.createElementNS(XHTML_NS, 'span');
      subtitle.setAttribute('class', 'vcp-capture-brand-subtitle');
      subtitle.textContent = String(options.subtitle || 'Professional audio control for Microsoft Edge');
      copy.append(kicker, title, subtitle);
      brand.appendChild(copy);
      if (options.version) {
        const version = doc.createElementNS(XHTML_NS, 'span');
        version.setAttribute('class', 'vcp-capture-brand-version');
        version.textContent = `VERSION ${String(options.version)}`;
        brand.appendChild(version);
      }
      wrapper.append(brand, cloneRoot);
      captureBody.appendChild(wrapper);
    } else {
      captureBody.appendChild(cloneRoot);
    }
    captureHtml.append(captureHead, captureBody);

    const serializedHtml = new win.XMLSerializer().serializeToString(captureHtml);
    return `<svg xmlns="${SVG_NS}" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><foreignObject x="0" y="0" width="${width}" height="${height}">${serializedHtml}</foreignObject></svg>`;
  }

  function triggerDownload(doc, blob, filename) {
    const win = doc.defaultView;
    const url = win.URL.createObjectURL(blob);
    const anchor = doc.createElement('a');
    anchor.href = url;
    anchor.download = `${sanitizeFilename(filename)}.${blob.type === 'image/gif' ? 'gif' : 'png'}`;
    anchor.hidden = true;
    doc.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    win.setTimeout(() => win.URL.revokeObjectURL(url), 60_000);
  }

  function getCaptureDimensions(sourceRoot) {
    const rect = sourceRoot.getBoundingClientRect();
    const width = Math.max(1, Math.ceil(Math.max(sourceRoot.scrollWidth || 0, rect.width || 0)));
    const height = Math.max(1, Math.ceil(Math.max(sourceRoot.scrollHeight || 0, rect.height || 0)));
    if (width > MAX_SOURCE_WIDTH || height > MAX_SOURCE_HEIGHT) throw new RangeError('The panel is too large to export safely');
    return { width, height };
  }

  function normalizeFixedDimensions(value) {
    const width = Math.ceil(Number(value?.width));
    const height = Math.ceil(Number(value?.height));
    if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1 || width > MAX_SOURCE_WIDTH || height > MAX_SOURCE_HEIGHT) {
      throw new RangeError('Fixed capture dimensions must be positive and within the export limits');
    }
    return { width, height };
  }

  async function renderElementToCanvas(sourceRoot, options = {}, shared = {}) {
    const doc = sourceRoot.ownerDocument;
    const win = doc.defaultView;
    const dimensions = options.fixedDimensions ? normalizeFixedDimensions(options.fixedDimensions) : getCaptureDimensions(sourceRoot);
    const headerHeight = options.title ? 92 : 0;
    const width = dimensions.width;
    const height = dimensions.height + headerHeight;
    const clone = sourceRoot.cloneNode(true);
    const warnings = [];
    syncFormState(sourceRoot, clone);
    await inlineImages(sourceRoot, clone, win, warnings, shared.imageCache || null);
    inlineCanvases(sourceRoot, clone, win, warnings);
    // Always freeze the current animated state: PNG gets one faithful frame,
    // while GIF repeats this snapshot on every frame to preserve motion.
    syncAnimationSnapshot(sourceRoot, clone, doc);
    const svgMarkup = buildSvgDocument(sourceRoot, clone, width, height, doc, warnings, options);
    const svgUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`;
    const image = new win.Image();
    image.src = svgUrl;
    if (typeof image.decode === 'function') await image.decode();
    else await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = () => reject(new Error('Could not render the full panel'));
    });

    const raster = computeRasterSize(width, height, options.scale || 2);
    const canvas = doc.createElement('canvas');
    canvas.width = raster.width;
    canvas.height = raster.height;
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) throw new Error('Could not create an image canvas');
    context.fillStyle = options.background || '#15182a';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return { canvas, width: raster.width, height: raster.height, scale: raster.scale, warnings };
  }

  async function captureElementToPng(sourceRoot, options = {}) {
    if (!sourceRoot || !sourceRoot.ownerDocument) throw new TypeError('A valid panel element is required');
    const doc = sourceRoot.ownerDocument;
    const win = doc.defaultView;
    if (!win || !win.Blob || !win.URL) throw new Error('PNG export is not supported in this browser context');
    if (doc.fonts && doc.fonts.ready) await doc.fonts.ready.catch(() => {});
    if (typeof options.beforeFrame === 'function') await options.beforeFrame(0, 1);
    await waitForPaint(win);
    const rendered = await renderElementToCanvas(sourceRoot, { ...options, animated: false });
    const pngBlob = await new Promise((resolve, reject) => {
      rendered.canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('Could not encode PNG')), 'image/png');
    });
    triggerDownload(doc, pngBlob, options.filename || 'volume-controller-pro-showcase');
    return Object.freeze({ width: rendered.width, height: rendered.height, scale: rendered.scale, bytes: pngBlob.size, warnings: Object.freeze([...rendered.warnings]) });
  }

  function waitForFrame(win, delayMs) {
    return new Promise((resolve) => win.setTimeout(resolve, delayMs));
  }

  function waitForPaint(win) {
    return new Promise((resolve) => {
      win.requestAnimationFrame(() => win.requestAnimationFrame(resolve));
    });
  }

  async function captureElementToGif(sourceRoot, options = {}) {
    if (!sourceRoot || !sourceRoot.ownerDocument) throw new TypeError('A valid panel element is required');
    const doc = sourceRoot.ownerDocument;
    const win = doc.defaultView;
    const encoder = globalThis.VCPGifEncoder;
    if (!win || !win.Blob || !win.URL || !encoder?.encode) throw new Error('Animated GIF export is not available');
    if (doc.fonts && doc.fonts.ready) await doc.fonts.ready.catch(() => {});

    const frameCount = Math.max(2, Math.min(24, Math.round(Number(options.frameCount) || 12)));
    const frameDelayMs = Math.max(60, Math.min(500, Math.round(Number(options.frameDelayMs) || 120)));

    // Prepare frame zero before measuring the source. Showcase presets may
    // temporarily reveal a panel that the user's normal preferences hide; its
    // pre-reveal dimensions are zero and must never become the GIF dimensions.
    if (typeof options.beforeFrame === 'function') await options.beforeFrame(0, frameCount);
    await waitForPaint(win);

    const dimensions = getCaptureDimensions(sourceRoot);
    const headerHeight = options.title ? 92 : 0;
    const sourceWidth = dimensions.width;
    const sourceHeight = dimensions.height + headerHeight;
    const requestedScale = Number.isFinite(Number(options.scale)) ? Math.max(.2, Math.min(2, Number(options.scale))) : 1;
    const maxFramePixels = Math.max(250_000, Math.min(4_000_000, Number(options.maxFramePixels) || 2_800_000));
    const gifSafeScale = Math.min(requestedScale, Math.sqrt(maxFramePixels / sourceWidth / sourceHeight));
    const imageCache = new Map();
    const warnings = new Set();
    const frames = [];
    let outputWidth = 0;
    let outputHeight = 0;

    const fixedDimensions = Object.freeze({ width: dimensions.width, height: dimensions.height });
    for (let frameIndex = 0; frameIndex < frameCount; frameIndex += 1) {
      if (frameIndex > 0) {
        await waitForFrame(win, frameDelayMs);
        if (typeof options.beforeFrame === 'function') await options.beforeFrame(frameIndex, frameCount);
        await waitForPaint(win);
      }
      const rendered = await renderElementToCanvas(sourceRoot, {
        ...options,
        fixedDimensions,
        scale: gifSafeScale,
        animated: true
      }, { imageCache });
      if (frameIndex === 0) {
        outputWidth = rendered.width;
        outputHeight = rendered.height;
      } else if (rendered.width !== outputWidth || rendered.height !== outputHeight) {
        throw new RangeError(`GIF frame ${frameIndex + 1} raster changed size (${rendered.width}×${rendered.height}; expected ${outputWidth}×${outputHeight})`);
      }
      for (const warning of rendered.warnings) warnings.add(warning);
      const context = rendered.canvas.getContext('2d', { willReadFrequently: true });
      frames.push({ width: outputWidth, height: outputHeight, data: context.getImageData(0, 0, outputWidth, outputHeight).data });
      if (typeof options.onProgress === 'function') options.onProgress(frameIndex + 1, frameCount);
    }

    const gifBytes = encoder.encode(frames, { delayMs: frameDelayMs });
    const gifBlob = new win.Blob([gifBytes], { type: 'image/gif' });
    triggerDownload(doc, gifBlob, options.filename || 'volume-controller-pro-showcase-animated');
    return Object.freeze({
      width: outputWidth,
      height: outputHeight,
      scale: gifSafeScale,
      bytes: gifBlob.size,
      frameCount,
      durationMs: frameCount * frameDelayMs,
      warnings: Object.freeze([...warnings])
    });
  }

  function sizeShowcaseCanvas(canvas, doc, maxDpr = 1.8) {
    if (!canvas) return false;
    const rect = typeof canvas.getBoundingClientRect === 'function' ? canvas.getBoundingClientRect() : null;
    if (!rect || !(rect.width > 0) || !(rect.height > 0)) return canvas.width > 0 && canvas.height > 0;
    const deviceDpr = Number(doc?.defaultView?.devicePixelRatio) || 1;
    const dpr = Math.max(1, Math.min(maxDpr, deviceDpr));
    const width = Math.max(1, Math.min(1800, Math.round(rect.width * dpr)));
    const height = Math.max(1, Math.min(900, Math.round(rect.height * dpr)));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    return true;
  }

  // Preview bars are intentionally limited to the frequency visualizer.
  // The spectrogram is always the extension's real live-history canvas and is
  // never painted with fabricated showcase data.
  function drawDemoFrequencyVisualizer(doc, phase = 0) {
    const frequency = doc.getElementById('frequencyCanvas');
    const safePhase = Number.isFinite(Number(phase)) ? Number(phase) : 0;
    if (!frequency || !sizeShowcaseCanvas(frequency, doc)) return;

    const ctx = frequency.getContext('2d');
    if (!ctx) return;
    const width = frequency.width;
    const height = frequency.height;
    const bg = ctx.createLinearGradient(0, 0, 0, height);
    bg.addColorStop(0, '#101b37');
    bg.addColorStop(1, '#080e1f');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = 'rgba(170,190,255,.13)';
    ctx.lineWidth = 1;
    for (let line = 1; line <= 4; line += 1) {
      const y = Math.round((height * line) / 5) + 0.5;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(width, y); ctx.stroke();
    }
    const count = 96;
    const gap = Math.max(1, Math.round(width / 420));
    const barWidth = (width - gap * (count - 1)) / count;
    for (let i = 0; i < count; i += 1) {
      const x = i * (barWidth + gap);
      const low = 0.18 + 0.54 * Math.exp(-Math.pow((i - 13) / 11, 2));
      const mid = 0.25 + 0.49 * Math.exp(-Math.pow((i - 44) / 15, 2));
      const high = 0.15 + 0.52 * Math.exp(-Math.pow((i - 75) / 12, 2));
      const ripple = 0.09 * (Math.sin(i * 1.73 + safePhase * 3.1) + 1)
        + 0.06 * (Math.cos(i * 0.41 - safePhase * 2.4) + 1)
        + 0.08 * (Math.sin(safePhase * 4.2 + i * 0.17) + 1);
      const amplitude = Math.min(0.96, low * 0.42 + mid * 0.34 + high * 0.24 + ripple);
      const barHeight = Math.max(5, amplitude * (height - 20));
      const gradient = ctx.createLinearGradient(0, height - barHeight, 0, height);
      gradient.addColorStop(0, '#f0abfc');
      gradient.addColorStop(0.45, '#a78bfa');
      gradient.addColorStop(1, '#38bdf8');
      ctx.fillStyle = gradient;
      ctx.shadowColor = 'rgba(167,139,250,.42)';
      ctx.shadowBlur = 7;
      ctx.fillRect(x, height - barHeight, Math.max(1, barWidth), barHeight);
    }
    ctx.shadowBlur = 0;
    const baseline = ctx.createLinearGradient(0, 0, width, 0);
    baseline.addColorStop(0, '#38bdf8'); baseline.addColorStop(.52, '#a78bfa'); baseline.addColorStop(1, '#f0abfc');
    ctx.fillStyle = baseline;
    ctx.fillRect(0, height - 2, width, 2);

    const frequencyEmpty = doc.getElementById('visualizerEmpty');
    if (frequencyEmpty) frequencyEmpty.hidden = true;
  }

  globalThis.VCPShowcaseTools = Object.freeze({
    isShowcaseMode: globalThis.VCPShowcaseMode?.isActive === true,
    isSettingsShowcaseMode: globalThis.VCPShowcaseMode?.isSettingsActive === true,
    computeRasterSize,
    normalizeFixedDimensions,
    sanitizeFilename,
    captureElementToPng,
    captureElementToGif,
    renderElementToCanvas,
    drawDemoFrequencyVisualizer,
    // Exposed as small DOM helpers so regression tests can exercise failure reporting.
    stylesheetText,
    inlineImages,
    inlineCanvases,
    syncAnimationSnapshot
  });
})();
