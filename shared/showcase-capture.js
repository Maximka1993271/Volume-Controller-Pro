/*
 * EN: Full-panel PNG export and deterministic demo visuals for the showcase page.
 * RU: Экспорт всей панели в PNG и детерминированные демонстрационные графики для страницы презентации.
 * UK: Експорт усієї панелі в PNG та детерміновані демонстраційні графіки для сторінки презентації.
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
    const requested = Number.isFinite(Number(requestedScale)) ? Math.max(1, Math.min(3, Number(requestedScale))) : 2;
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

  async function inlineImages(sourceRoot, cloneRoot, win, warnings = []) {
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
        const response = await win.fetch(sourceUrl);
        if (!response.ok) {
          warnings.push('An image could not be embedded; the export may omit it.');
          return;
        }
        clone.setAttribute('src', await blobToDataUrl(await response.blob(), win));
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

  function buildSvgDocument(sourceRoot, cloneRoot, width, height, doc, warnings = []) {
    const win = doc.defaultView;
    const captureHtml = doc.createElementNS(XHTML_NS, 'html');
    // Preserve document-level classes and attributes (notably html.showcase-page),
    // otherwise page-scoped showcase CSS is lost inside the SVG foreignObject.
    copyAttributes(doc.documentElement, captureHtml);
    captureHtml.setAttribute('xmlns', XHTML_NS);
    const captureHead = doc.createElementNS(XHTML_NS, 'head');
    const style = doc.createElementNS(XHTML_NS, 'style');
    style.textContent = stylesheetText(doc, warnings);
    captureHead.appendChild(style);
    const captureBody = doc.createElementNS(XHTML_NS, 'body');
    copyAttributes(doc.body, captureBody);
    captureBody.style.cssText = `margin:0!important;padding:0!important;width:${width}px!important;min-width:${width}px!important;max-width:${width}px!important;height:${height}px!important;max-height:none!important;overflow:visible!important;`;
    const svgDefinitions = doc.querySelector('.vcp-svg-defs');
    if (svgDefinitions) captureBody.appendChild(svgDefinitions.cloneNode(true));
    cloneRoot.classList.add('vcp-capture-static');
    cloneRoot.style.width = `${width}px`;
    cloneRoot.style.minWidth = `${width}px`;
    cloneRoot.style.maxWidth = `${width}px`;
    cloneRoot.style.margin = '0';
    cloneRoot.style.overflow = 'visible';
    captureBody.appendChild(cloneRoot);
    captureHtml.append(captureHead, captureBody);

    const serializedHtml = new win.XMLSerializer().serializeToString(captureHtml);
    return `<svg xmlns="${SVG_NS}" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><foreignObject x="0" y="0" width="${width}" height="${height}">${serializedHtml}</foreignObject></svg>`;
  }

  async function captureElementToPng(sourceRoot, options = {}) {
    if (!sourceRoot || !sourceRoot.ownerDocument) throw new TypeError('A valid panel element is required');
    const doc = sourceRoot.ownerDocument;
    const win = doc.defaultView;
    if (!win || !win.Blob || !win.URL) throw new Error('PNG export is not supported in this browser context');

    if (doc.fonts && doc.fonts.ready) await doc.fonts.ready.catch(() => {});
    const rect = sourceRoot.getBoundingClientRect();
    // scrollWidth/scrollHeight exclude borders in some layout cases; use the
    // larger outer dimension so rounded panel edges are not clipped in the PNG.
    const width = Math.max(1, Math.ceil(Math.max(sourceRoot.scrollWidth || 0, rect.width || 0)));
    const height = Math.max(1, Math.ceil(Math.max(sourceRoot.scrollHeight || 0, rect.height || 0)));
    if (width > MAX_SOURCE_WIDTH || height > MAX_SOURCE_HEIGHT) throw new RangeError('The panel is too large to export safely');

    const clone = sourceRoot.cloneNode(true);
    const warnings = [];
    syncFormState(sourceRoot, clone);
    await inlineImages(sourceRoot, clone, win, warnings);
    inlineCanvases(sourceRoot, clone, win, warnings);
    const svgMarkup = buildSvgDocument(sourceRoot, clone, width, height, doc, warnings);
    // A data URL (rather than blob:) keeps the SVG's foreignObject origin-clean
    // when Chromium rasterizes it into the final canvas.
    const svgUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgMarkup)}`;
    let pngUrl = null;
    try {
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
      const pngBlob = await new Promise((resolve, reject) => {
        canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('Could not encode PNG')), 'image/png');
      });
      pngUrl = win.URL.createObjectURL(pngBlob);
      const anchor = doc.createElement('a');
      anchor.href = pngUrl;
      anchor.download = sanitizeFilename(options.filename || 'volume-controller-pro-showcase') + '.png';
      anchor.hidden = true;
      doc.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      return Object.freeze({ width: raster.width, height: raster.height, scale: raster.scale, bytes: pngBlob.size, warnings: Object.freeze([...warnings]) });
    } finally {
      if (pngUrl) win.setTimeout(() => win.URL.revokeObjectURL(pngUrl), 60_000);
    }
  }

  function drawDemoVisualizations(doc) {
    const frequency = doc.getElementById('frequencyCanvas');
    const spectrogram = doc.getElementById('spectrogramCanvas');
    if (frequency) {
      const ctx = frequency.getContext('2d');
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
      const gap = 2;
      const barWidth = (width - gap * (count - 1)) / count;
      for (let i = 0; i < count; i += 1) {
        const x = i * (barWidth + gap);
        const low = 0.18 + 0.54 * Math.exp(-Math.pow((i - 13) / 11, 2));
        const mid = 0.25 + 0.49 * Math.exp(-Math.pow((i - 44) / 15, 2));
        const high = 0.15 + 0.52 * Math.exp(-Math.pow((i - 75) / 12, 2));
        const ripple = 0.08 * (Math.sin(i * 1.73) + 1) + 0.05 * (Math.cos(i * 0.41) + 1);
        const amplitude = Math.min(0.94, low * 0.42 + mid * 0.34 + high * 0.24 + ripple);
        const barHeight = Math.max(5, amplitude * (height - 20));
        const gradient = ctx.createLinearGradient(0, height - barHeight, 0, height);
        gradient.addColorStop(0, '#f0abfc');
        gradient.addColorStop(0.45, '#a78bfa');
        gradient.addColorStop(1, '#38bdf8');
        ctx.fillStyle = gradient;
        ctx.shadowColor = 'rgba(167,139,250,.42)';
        ctx.shadowBlur = 7;
        ctx.fillRect(x, height - barHeight, barWidth, barHeight);
      }
      ctx.shadowBlur = 0;
      const baseline = ctx.createLinearGradient(0, 0, width, 0);
      baseline.addColorStop(0, '#38bdf8'); baseline.addColorStop(.52, '#a78bfa'); baseline.addColorStop(1, '#f0abfc');
      ctx.fillStyle = baseline;
      ctx.fillRect(0, height - 2, width, 2);
    }
    if (spectrogram) {
      const ctx = spectrogram.getContext('2d');
      const width = spectrogram.width;
      const height = spectrogram.height;
      const imageData = ctx.createImageData(width, height);
      for (let y = 0; y < height; y += 1) {
        const time = y / Math.max(1, height - 1);
        for (let x = 0; x < width; x += 1) {
          const frequency = x / Math.max(1, width - 1);
          const bass = Math.exp(-Math.pow((frequency - .12) / .12, 2));
          const vocal = Math.exp(-Math.pow((frequency - .47) / .16, 2));
          const high = Math.exp(-Math.pow((frequency - .82) / .11, 2));
          const rhythm = .5 + .5 * Math.sin(time * 29 + frequency * 11 + Math.sin(time * 9) * 1.8);
          const harmonics = .5 + .5 * Math.sin(frequency * 66 + time * 8);
          const energy = Math.min(1, .08 + bass * .38 + vocal * .24 * rhythm + high * .19 * harmonics + .12 * rhythm);
          const hue = 190 + energy * 112;
          const saturation = 70 + energy * 24;
          const lightness = 7 + energy * 54;
          const c = hslToRgb(hue / 360, saturation / 100, lightness / 100);
          const offset = (y * width + x) * 4;
          imageData.data[offset] = c[0];
          imageData.data[offset + 1] = c[1];
          imageData.data[offset + 2] = c[2];
          imageData.data[offset + 3] = 255;
        }
      }
      ctx.putImageData(imageData, 0, 0);
      ctx.strokeStyle = 'rgba(210,235,255,.12)';
      ctx.lineWidth = 1;
      for (let line = 1; line <= 4; line += 1) {
        const x = Math.round((width * line) / 5) + .5;
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, height); ctx.stroke();
      }
    }
    const frequencyEmpty = doc.getElementById('visualizerEmpty');
    const spectrogramEmpty = doc.getElementById('spectrogramEmpty');
    if (frequencyEmpty) frequencyEmpty.hidden = true;
    if (spectrogramEmpty) spectrogramEmpty.hidden = true;
    const rms = doc.getElementById('visualizerRmsValue');
    const peak = doc.getElementById('visualizerPeakValue');
    const rmsFill = doc.getElementById('visualizerRmsFill');
    const peakFill = doc.getElementById('visualizerPeakFill');
    if (rms) rms.textContent = '−14.2 dBFS';
    if (peak) peak.textContent = '−3.4 dBFS';
    if (rmsFill) rmsFill.style.width = '76%';
    if (peakFill) peakFill.style.width = '94%';
  }

  function hslToRgb(h, s, l) {
    const hueToRgb = (p, q, t) => {
      let value = t;
      if (value < 0) value += 1;
      if (value > 1) value -= 1;
      if (value < 1 / 6) return p + (q - p) * 6 * value;
      if (value < 1 / 2) return q;
      if (value < 2 / 3) return p + (q - p) * (2 / 3 - value) * 6;
      return p;
    };
    if (s === 0) {
      const gray = Math.round(l * 255);
      return [gray, gray, gray];
    }
    const q = l < .5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    return [
      Math.round(hueToRgb(p, q, h + 1 / 3) * 255),
      Math.round(hueToRgb(p, q, h) * 255),
      Math.round(hueToRgb(p, q, h - 1 / 3) * 255)
    ];
  }

  globalThis.VCPShowcaseTools = Object.freeze({
    isShowcaseMode: globalThis.VCPShowcaseMode?.isActive === true,
    isSettingsShowcaseMode: globalThis.VCPShowcaseMode?.isSettingsActive === true,
    computeRasterSize,
    sanitizeFilename,
    captureElementToPng,
    drawDemoVisualizations,
    // Exposed as small DOM helpers so regression tests can exercise failure reporting.
    stylesheetText,
    inlineImages,
    inlineCanvases
  });
})();
