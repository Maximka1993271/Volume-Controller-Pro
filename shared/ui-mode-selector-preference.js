/*
 * EN: Controls visibility of the UI-level selector without changing the selected mode.
 * RU: Управляет видимостью панели выбора уровня интерфейса, не меняя выбранный режим.
 * UK: Керує видимістю панелі вибору рівня інтерфейсу, не змінюючи вибраний режим.
 */
(() => {
  const normalize = (value) => value !== false;

  function apply(element, enabled, forceVisible = false) {
    if (!element) return false;
    const visible = normalize(enabled) || forceVisible === true;
    element.hidden = !visible;
    return visible;
  }

  function normalizeExpanded(value) {
    return value !== false;
  }

  function applyExpanded(optionsElement, button, expanded, forceExpanded = false, labels = {}) {
    const isExpanded = normalizeExpanded(expanded) || forceExpanded === true;
    if (optionsElement) optionsElement.hidden = !isExpanded;
    if (button) {
      const candidateLabel = labels && typeof labels === 'object' ? labels[isExpanded ? 'collapse' : 'expand'] : null;
      const fallbackLabel = isExpanded ? 'Collapse' : 'Expand';
      const label = typeof candidateLabel === 'string' && candidateLabel.trim()
        ? candidateLabel.trim()
        : fallbackLabel;
      button.setAttribute('aria-expanded', String(isExpanded));
      button.setAttribute('aria-label', label);
      button.setAttribute('title', label);
      button.classList.toggle('is-expanded', isExpanded);
      const labelNode = button.querySelector('.ui-mode-selector-disclosure-label');
      if (labelNode) labelNode.textContent = label;
    }
    return isExpanded;
  }

  globalThis.VCPUiModeSelectorPreference = Object.freeze({ normalize, apply, normalizeExpanded, applyExpanded });
})();
