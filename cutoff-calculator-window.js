(() => {
  const origin = window.location.origin;
  const targetOrigin = origin === 'null' || window.location.protocol === 'file:' ? '*' : origin;
  const operationId = new URLSearchParams(window.location.search).get('operationId');
  const draftKey = `mtp_cutoff_window_draft_v1:${operationId}`;
  const transferTimeoutMs = 5000;
  const frame = document.getElementById('calculator-app');
  const status = document.getElementById('transfer-status');
  const transferButton = document.getElementById('transfer-calculation');
  const cancelButton = document.getElementById('cancel-calculation');
  const themeIds = ['chertezh', 'sinka', 'okalina', 'ceh', 'latun', 'mel', 'azot', 'noch', 'kumach', 'arktika', 'tropiki', 'sliva', 'siren', 'yarmarka', 'neon'];
  const darkThemeIds = new Set(['sinka', 'okalina', 'mel', 'noch', 'sliva', 'neon']);
  const hostTheme = (() => {
    try {
      const theme = window.opener?.localStorage.getItem('norma-theme') || 'chertezh';
      return themeIds.includes(theme) ? theme : 'chertezh';
    } catch (_error) { return 'chertezh'; }
  })();
  document.documentElement.dataset.theme = hostTheme;
  document.documentElement.classList.toggle('host-dark', darkThemeIds.has(hostTheme));
  let ready = false;
  let seeded = false;
  let edited = false;
  let transferred = false;
  let transferPending = false;
  let transferAttemptSequence = 0;
  let pendingTransferId = null;
  let transferTimeout = null;
  let unsupportedMaterial = false;
  let automaticModes = { productivity: true, sawStep: true };
  let substituteRequired = false;
  let detailMaterialLabel = '';
  let confirmedSubstituteMaterial = '';
  let substituteSelectionRevision = 0;
  let routeNormalized = false;
  let baseline = '';

  const sendReady = () => {
    if (window.opener && !window.opener.closed) {
      window.opener.postMessage({ type: 'mtp-cutoff-calculator-ready', operationId }, targetOrigin);
    }
  };
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const calculatorDocument = () => frame.contentDocument;
  const syncWrapperColors = (themeId) => {
    const doc = calculatorDocument();
    if (!doc) return;
    const colors = doc.defaultView.getComputedStyle(doc.documentElement);
    const variables = {
      '--host-bg': '--n-bg',
      '--host-surface': '--n-surface',
      '--host-surface2': '--n-surface2',
      '--host-ink': '--n-ink',
      '--host-muted': '--n-muted',
      '--host-line': '--n-line',
      '--host-accent': '--n-accent',
      '--host-accent-ink': '--n-accent-ink',
    };
    Object.entries(variables).forEach(([target, source]) => {
      const value = colors.getPropertyValue(source).trim();
      if (value) document.documentElement.style.setProperty(target, value);
    });
    document.documentElement.dataset.theme = themeId;
    document.documentElement.classList.toggle('host-dark', darkThemeIds.has(themeId));
  };
  const applyCalculatorTheme = async (themeId) => {
    const id = themeIds.includes(themeId) ? themeId : 'chertezh';
    const doc = calculatorDocument();
    if (!doc) return;
    let lockStyle = doc.getElementById('mtp-host-theme-lock');
    if (!lockStyle) {
      lockStyle = doc.createElement('style');
      lockStyle.id = 'mtp-host-theme-lock';
      lockStyle.textContent = '[data-testid="button-theme"],.tpick-pop{display:none!important}';
      doc.head.append(lockStyle);
    }
    const themeOptionSelector = `[data-testid="button-theme-${id}"]`;
    let option = doc.querySelector(themeOptionSelector);
    if (!option || option.getAttribute('aria-pressed') !== 'true') {
      const chooser = doc.querySelector('[data-testid="button-theme"]');
      if (chooser) chooser.click();
      for (let attempt = 0; attempt < 40; attempt += 1) {
        option = doc.querySelector(themeOptionSelector);
        if (option) break;
        await wait(25);
      }
      if (option) option.click();
      await wait(30);
    }
    syncWrapperColors(id);
  };
  const currentMaterial = (doc = calculatorDocument()) =>
    doc?.querySelector('[data-testid="button-material"]')
      ?.querySelector('.mpick-name')?.textContent.trim()
      || doc?.querySelector('[data-testid="button-material"]')?.innerText.trim().split('\n')[0]
      || '';
  const setInput = (doc, id, value) => {
    const input = doc.querySelector(`[data-testid="input-${id}"]`);
    if (!input || value == null) return;
    const rawValue = String(value);
    const invalidNumeric = input.type === 'number' && rawValue.trim() !== ''
      && !Number.isFinite(Number(rawValue.trim().replace(',', '.')));
    const safeValue = rawValue.trim().toLowerCase() === 'nan' || invalidNumeric ? '' : rawValue;
    const setter = Object.getOwnPropertyDescriptor(input.constructor.prototype, 'value')?.set;
    if (setter) setter.call(input, safeValue);
    else input.value = safeValue;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const selectMaterial = async (doc, name) => {
    const names = [...new Set((Array.isArray(name) ? name : [name])
      .map((value) => String(value || '').trim())
      .filter(Boolean))];
    if (!names.length) return false;
    const trigger = doc.querySelector('[data-testid="button-material"]');
    if (!trigger) return false;
    const normalize = (value) => String(value || '').toLocaleLowerCase('ru-RU')
      .replace(/ё/g, 'е').replace(/[^a-zа-я0-9]/gi, '');
    const getCurrent = () => trigger.querySelector('.mpick-name')?.textContent.trim()
      || trigger.innerText.trim().split('\n')[0];
    const matches = (value) => names.some((candidate) =>
      value === candidate || normalize(value) === normalize(candidate));
    if (matches(getCurrent())) return true;
    trigger.click();
    for (let attempt = 0; attempt < 30; attempt += 1) {
      await wait(50);
      const option = [...doc.querySelectorAll('[data-testid^="option-material-"]')]
        .find((item) => matches(item.innerText.trim().split('\n')[0]));
      if (!option) continue;
      option.click();
      await wait(80);
      if (matches(getCurrent())) return true;
      return false;
    }
    trigger.click();
    return false;
  };
  const configureSubstitutePanel = async (doc, originalLabel, suggestedMaterial = '') => {
    const panel = document.getElementById('substitute-panel');
    const detail = document.getElementById('detail-material');
    const picker = document.getElementById('substitute-material');
    const confirm = document.getElementById('confirm-substitute');
    const confirmation = document.getElementById('substitute-confirmation');
    const trigger = doc.querySelector('[data-testid="button-material"]');
    if (!panel || !picker || !trigger) return false;
    detailMaterialLabel = originalLabel || 'материал детали';
    detail.textContent = detailMaterialLabel;
    trigger.click();
    let options = [];
    for (let attempt = 0; attempt < 30 && !options.length; attempt += 1) {
      await wait(50);
      options = [...doc.querySelectorAll('[data-testid^="option-material-"]')]
        .map((item) => item.innerText.trim().split('\n')[0])
        .filter((name, index, all) => name && all.indexOf(name) === index);
    }
    if (doc.querySelectorAll('[data-testid^="option-material-"]').length) trigger.click();
    picker.replaceChildren(new Option('Выберите материал калькулятора', ''));
    options.forEach((name) => picker.add(new Option(name, name)));
    panel.hidden = false;
    picker.value = options.includes(suggestedMaterial) ? suggestedMaterial : '';
    confirmedSubstituteMaterial = '';
    confirmation.textContent = '';
    confirm.disabled = true;
    confirm.textContent = 'Подтвердить замену';
    return options.length > 0;
  };
  const revokeSubstituteConfirmation = (message = '') => {
    confirmedSubstituteMaterial = '';
    document.getElementById('substitute-confirmation').textContent = message;
    document.getElementById('confirm-substitute').disabled = !document
      .getElementById('substitute-material').value;
    document.getElementById('confirm-substitute').textContent = 'Подтвердить замену';
    transferButton.disabled = true;
  };
  const currentSnapshot = (doc) => ({
    shape: [...doc.querySelectorAll('[data-testid^="button-sort-"]')]
      .find((button) => button.getAttribute('aria-pressed') === 'true'
        || button.classList.contains('active') || button.classList.contains('on'))
      ?.innerText.trim() || '',
    material: doc.querySelector('[data-testid="button-material"]')
      ?.querySelector('.mpick-name')?.textContent.trim() || '',
    inputs: Object.fromEntries([...doc.querySelectorAll('input[data-testid^="input-"]')]
      .map((input) => [input.dataset.testid.slice('input-'.length), input.value])),
    autoModes: { ...automaticModes },
  });
  const readDraft = () => {
    try {
      const draft = JSON.parse(localStorage.getItem(draftKey) || 'null');
      return draft?.version === 1 && draft.operationId != null && draft.snapshot?.inputs
        ? draft
        : null;
    } catch (_error) {
      return null;
    }
  };
  const saveDraft = (doc) => {
    if (!seeded || !edited || transferred || !baseline) return;
    try {
      localStorage.setItem(draftKey, JSON.stringify({
        version: 1,
        operationId,
        baseline,
        snapshot: currentSnapshot(doc),
      }));
    } catch (_error) {}
  };
  const seedCalculator = async (payload) => {
    const doc = calculatorDocument();
    if (!doc?.querySelector('[data-testid="button-material"]')) return false;
    automaticModes = {
      productivity: payload.calc?.productivityMode !== 'manual',
      sawStep: payload.calc?.sawStepMode !== 'manual',
    };
    baseline = JSON.stringify({
      materialName: payload.materialName,
      weight: payload.weight,
      calc: payload.calc,
    });
    const shape = [...doc.querySelectorAll('[data-testid^="button-sort-"]')]
      .find((button) => button.innerText.trim() === payload.calc?.shape);
    if (shape && !shape.classList.contains('on')) shape.click();
    detailMaterialLabel = payload.materialLabel || 'материал детали';
    setInput(doc, 'massa', payload.weight);
    const fields = {
      diam: 'diameter', stenka: 'wall', stenkaRect: 'wall', sideA: 'sideA', sideB: 'sideB',
      partLen: 'partLength', barLen: 'barLength', rez: 'allowance', shir: 'kerf',
      kolvo: 'parts', shP: 'bundleWidth', vP: 'bundleHeight',
    };
    for (const [control, key] of Object.entries(fields)) setInput(doc, control, payload.calc?.[key]);
    if (!automaticModes.productivity) setInput(doc, 'prod', payload.calc?.productivity);
    if (!automaticModes.sawStep) setInput(doc, 'step', payload.calc?.sawStep);
    // Select the calculator material after dimensions so its automatic speed
    // recommendation is recalculated from the final stock profile.
    const materialNames = Array.isArray(payload.materialNames) && payload.materialNames.length
      ? payload.materialNames
      : [payload.materialName];
    const materialSelected = materialNames.some(Boolean)
      && await selectMaterial(doc, materialNames);
    substituteRequired = !materialSelected;
    if (!materialSelected && payload.suggestedMaterialName) {
      await selectMaterial(doc, payload.suggestedMaterialName);
    }
    unsupportedMaterial = false;
    const profileShape = payload.calc?.shape;
    const refreshControl = ['Лист', 'Полоса', 'Лента'].includes(profileShape)
      ? 'sideB'
      : profileShape === 'Труба' ? 'stenka' : 'diam';
    const refreshValue = refreshControl === 'sideB'
      ? payload.calc?.sideB
      : refreshControl === 'stenka' ? payload.calc?.wall : payload.calc?.diameter;
    if (refreshValue != null && String(refreshValue).trim() !== '') {
      setInput(doc, refreshControl, refreshValue);
    }
    // An empty saved speed means “use the calculator's automatic value”.
    if (payload.calc?.speed != null && String(payload.calc.speed).trim() !== '') {
      setInput(doc, 'speed', payload.calc.speed);
    }
    await wait(100);
    const draft = readDraft();
    let restoredDraft = false;
    let restoredMaterial = '';
    if (draft && String(draft.operationId) === String(operationId) && draft.baseline === baseline) {
      if (draft.snapshot.shape) {
        const savedShape = [...doc.querySelectorAll('[data-testid^="button-sort-"]')]
          .find((button) => button.innerText.trim() === draft.snapshot.shape);
        if (savedShape && !savedShape.classList.contains('on')) savedShape.click();
      }
      restoredMaterial = draft.snapshot.material || '';
      if (restoredMaterial && !await selectMaterial(doc, restoredMaterial)) {
        await selectMaterial(doc, materialNames);
      }
       if (draft.snapshot.autoModes) automaticModes = {
         productivity: Boolean(draft.snapshot.autoModes.productivity),
         sawStep: Boolean(draft.snapshot.autoModes.sawStep),
       };
       for (const [id, value] of Object.entries(draft.snapshot.inputs)) {
         if (id === 'prod' && automaticModes.productivity) continue;
         if (id === 'step' && automaticModes.sawStep) continue;
          if (id === 'speed' && String(value ?? '').trim() === '') continue;
         setInput(doc, id, value);
       }
      await wait(100);
      restoredDraft = true;
    } else if (draft) {
      try { localStorage.removeItem(draftKey); } catch (_error) {}
    }
    seeded = true;
    edited = restoredDraft;
    if (substituteRequired) {
      const choicesLoaded = await configureSubstitutePanel(doc, detailMaterialLabel,
        restoredDraft ? restoredMaterial : payload.suggestedMaterialName || '');
      if (!choicesLoaded) {
        status.textContent = `Материал детали «${detailMaterialLabel}» не поддерживается калькулятором, а список материалов не загрузился. Перенос заблокирован.`;
      } else {
        status.textContent = `Материал детали «${detailMaterialLabel}» недоступен в калькуляторе. Выберите материал для расчёта и явно подтвердите замену.`;
      }
      transferButton.disabled = true;
    } else {
      document.getElementById('substitute-panel').hidden = true;
      transferButton.disabled = false;
    }
    if (!substituteRequired) {
      status.textContent = restoredDraft
        ? 'Восстановлен черновик калькулятора. После проверки нажмите «Перенести в операцию».'
        : 'Параметры операции загружены. После проверки нажмите «Перенести в операцию».';
    }
    return true;
  };
  const signalReady = async () => {
    for (let attempt = 0; attempt < 100 && !ready; attempt += 1) {
      const doc = calculatorDocument();
      if (!routeNormalized && doc?.body?.innerText.includes('404 Page Not Found')) {
        try {
          const appRootPath = new URL('./', window.location.href).pathname;
          frame.contentWindow.history.replaceState(null, '', appRootPath);
          frame.contentWindow.dispatchEvent(new frame.contentWindow.PopStateEvent('popstate'));
          routeNormalized = true;
        } catch (_error) {}
      }
      if (doc?.querySelector('[data-testid="button-material"]')) {
        ready = true;
        await applyCalculatorTheme(hostTheme);
        sendReady();
      } else await wait(100);
    }
  };

  frame.addEventListener('load', signalReady);
  signalReady();
  window.addEventListener('message', async (event) => {
    const fileOriginMessage = window.location.protocol === 'file:' && event.origin === 'null';
    if ((!fileOriginMessage && event.origin !== origin) || event.source !== window.opener) return;
    if (event.data?.type === 'mtp-cutoff-theme-change') {
      await applyCalculatorTheme(event.data.theme);
      return;
    }
    if (event.data?.type === 'mtp-cutoff-calculator-applied'
      && String(event.data.operationId) === String(operationId)) {
      if (!transferPending || String(event.data.transferId) !== String(pendingTransferId)) return;
      clearTimeout(transferTimeout);
      transferTimeout = null;
      pendingTransferId = null;
      transferred = Boolean(event.data.success);
      transferPending = false;
      status.textContent = event.data.message || 'Расчёт обработан.';
      transferButton.disabled = transferred || unsupportedMaterial
        || (substituteRequired && !confirmedSubstituteMaterial);
      if (transferred) {
        try { localStorage.removeItem(draftKey); } catch (_error) {}
        setTimeout(() => window.close(), 100);
      }
      return;
    }
    if (event.data?.type === 'mtp-cutoff-calculator-seed'
      && String(event.data.operationId) === String(operationId)) {
      const success = await seedCalculator(event.data.payload || {});
      window.opener?.postMessage({
        type: 'mtp-cutoff-calculator-seeded',
        operationId,
        success,
        message: status.textContent,
      }, targetOrigin);
    }
  });
  transferButton.addEventListener('click', () => {
    const doc = calculatorDocument();
    if (transferPending || transferred || unsupportedMaterial
      || (substituteRequired && confirmedSubstituteMaterial !== currentMaterial())) return;
    if (!window.opener || window.opener.closed) {
      status.textContent = 'Исходное окно конструктора закрыто; перенести расчёт не удалось.';
      return;
    }
    if (!doc?.querySelector('[data-testid="button-material"]')) {
      status.textContent = 'Калькулятор ещё загружается.';
      return;
    }
    transferPending = true;
    pendingTransferId = `${operationId}:${++transferAttemptSequence}`;
    transferButton.disabled = true;
    const inputIds = [
      'diam', 'stenka', 'stenkaRect', 'sideA', 'sideB', 'partLen', 'barLen',
      'rez', 'shir', 'kolvo', 'shP', 'vP', 'prod', 'speed', 'step',
    ];
    const resultIds = [
      'norma', 'lom', 'struz', 'blanks-per-bar', 'details-per-blank',
      'total-details', 'pila', 'schetka', 'tmash', 'sozh', 'norma-next', 'struz-next',
    ];
    const calculatorData = {
      calculatorMaterial: currentMaterial(doc),
      shape: [...doc.querySelectorAll('[data-testid^="button-sort-"]')]
        .find((button) => button.getAttribute('aria-pressed') === 'true'
          || button.classList.contains('active')
          || button.classList.contains('on'))?.innerText.trim() || '',
      inputs: Object.fromEntries(inputIds.map((id) => [
        id,
        doc.querySelector(`[data-testid="input-${id}"]`)?.value ?? '',
      ])),
      results: Object.fromEntries(resultIds.map((id) => [
        id,
        doc.querySelector(`[data-testid="text-${id}"]`)?.innerText || '',
      ])),
    };
    window.opener.postMessage({
      type: 'mtp-cutoff-calculator-transfer',
      operationId,
      transferId: pendingTransferId,
      detailMaterial: detailMaterialLabel,
      calculatorMaterial: calculatorData.calculatorMaterial,
      calculatorData,
      autoModes: { ...automaticModes },
      substituteConfirmed: !substituteRequired
        || confirmedSubstituteMaterial === currentMaterial(doc),
    }, targetOrigin);
    status.textContent = 'Передаю расчёт в конструктор…';
    const attemptId = pendingTransferId;
    transferTimeout = setTimeout(() => {
      if (!transferPending || pendingTransferId !== attemptId) return;
      transferPending = false;
      pendingTransferId = null;
      transferTimeout = null;
      transferButton.disabled = transferred || unsupportedMaterial
        || (substituteRequired && !confirmedSubstituteMaterial);
      status.textContent = 'Конструктор не ответил на перенос. Расчёт и черновик сохранены; попробуйте ещё раз.';
    }, transferTimeoutMs);
  });
  frame.addEventListener('load', () => {
    const doc = calculatorDocument();
    if (!doc) return;
    const markEdited = () => { edited = true; };
    doc.addEventListener('input', (event) => {
      markEdited();
      if (event.target?.dataset?.testid === 'input-prod') automaticModes.productivity = false;
      if (event.target?.dataset?.testid === 'input-step') automaticModes.sawStep = false;
    });
    doc.addEventListener('change', markEdited);
    doc.addEventListener('input', () => saveDraft(doc));
    doc.addEventListener('change', () => saveDraft(doc));
    doc.addEventListener('click', () => saveDraft(doc));
    doc.addEventListener('click', () => setTimeout(() => {
      if (substituteRequired && confirmedSubstituteMaterial
        && confirmedSubstituteMaterial !== currentMaterial(doc)) {
        revokeSubstituteConfirmation('Материал изменён. Подтвердите замену ещё раз.');
      }
    }, 100));
  });
  cancelButton.addEventListener('click', () => {
    if (transferPending || transferred) return;
    window.close();
    setTimeout(() => {
      if (!window.closed) status.textContent = 'Расчёт закрыт без переноса. Закройте вкладку вручную.';
    }, 120);
  });
  document.getElementById('substitute-material').addEventListener('change', async (event) => {
    const selected = event.target.value;
    const revision = ++substituteSelectionRevision;
    revokeSubstituteConfirmation();
    if (!selected) return;
    status.textContent = `Предлагаемый материал калькулятора: «${selected}». Проверьте его и подтвердите замену.`;
    const selectedInCalculator = await selectMaterial(calculatorDocument(), selected);
    if (revision !== substituteSelectionRevision) return;
    if (!selectedInCalculator || currentMaterial() !== selected) {
      revokeSubstituteConfirmation('Не удалось выбрать этот материал в калькуляторе.');
      return;
    }
    document.getElementById('confirm-substitute').disabled = false;
  });
  document.getElementById('confirm-substitute').addEventListener('click', () => {
    const selected = document.getElementById('substitute-material').value;
    if (!substituteRequired || !selected || currentMaterial() !== selected) {
      revokeSubstituteConfirmation('Сначала выберите материал калькулятора.');
      return;
    }
    confirmedSubstituteMaterial = selected;
    document.getElementById('substitute-confirmation').textContent =
      `Подтверждено: «${selected}» вместо «${detailMaterialLabel}».`;
    document.getElementById('confirm-substitute').disabled = true;
    document.getElementById('confirm-substitute').textContent = 'Замена подтверждена';
    transferButton.disabled = false;
  });
  window.addEventListener('beforeunload', (event) => {
    if (edited && !transferred) {
      event.preventDefault();
      event.returnValue = '';
    }
  });
  if (!operationId) {
    status.textContent = 'Калькулятор открыт отдельно: нет выбранной операции для переноса.';
    transferButton.disabled = true;
  }
})();
