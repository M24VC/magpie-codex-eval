const $ = (id) => document.getElementById(id);
const token = document.querySelector('meta[name="codex-eval-token"]')?.content || '';
const LANGUAGE_KEY = 'codex-eval-language';
const PREF_KEY = 'codex-eval-preferences';

const MESSAGES = {
  en: {
    title: 'Codex Eval', subtitle: 'Per-account model evaluation inside Magpie', language: 'Language', refresh: 'Refresh', ready: 'Ready',
    targetSection: 'Target', account: 'Account', model: 'Model', testSection: 'Evaluation', candy: 'Candy', fingerprint: 'Fingerprint', pelican: 'Pelican',
    runs: 'Rounds', variant: 'Version', original: 'Original', combined: 'All-in-one', effort: 'Reasoning', defaultEffort: 'Default', minimal: 'Minimal', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high',
    requestMode: 'Protocol', responses: 'Responses API', chat: 'Chat Completions', start: 'Start test', cancel: 'Cancel',
    pinHint: 'Requests stay pinned to the selected account and never fall back to another. Each request consumes that account’s quota.',
    verdict: 'Verdict', accuracy: 'Accuracy', validAnswers: 'Valid answers', answerBreakdown: 'Answer breakdown', waitingChart: 'The chart appears after a test', rawDetails: 'Raw details',
    loading: 'Loading…', running: 'Running…', completed: 'Complete', canceled: 'Canceled', failed: 'Failed', refreshing: 'Refreshing…',
    noAccounts: 'No accounts found. Add a provider or sign in through Magpie first.', noModels: 'This account has no text models available.',
    selectModel: 'Select an available model first.',
    accountMeta: '{provider} · {kind} · {state}', accountOn: 'On', accountOff: 'Off', kindKey: 'API key', kindAccount: 'Subscription',
    loadingCatalog: 'Reading Magpie accounts and models…', catalogFailed: 'Could not load the Magpie catalog', noValidAnswers: 'No valid answers',
    correctOfValid: '{correct} correct / {graded} valid', attribution: 'Attribution probability', validSamples: 'Valid samples', testModel: 'Test model',
    candidateProbabilities: 'Candidate attribution probabilities', generatedArtwork: 'Generated artwork', artworkLabel: 'Artwork', noChart: 'No chart data for this result',
    noChartPartial: 'Three valid samples are required for attribution probabilities.', previewTitle: 'Model-generated HTML or SVG', rawAnswer: 'Raw response',
    round: 'Round {n}', statusCorrect: 'Correct', statusWrong: 'Incorrect', statusFailed: 'Failed', statusCanceled: 'Canceled', statusRunning: 'Running',
    fpMatch: 'Matches test model', fpDiffers: 'Differs from test model', fpPartial: 'Partial sample', fpNotModel: 'Not model-like', fpNoSamples: 'No valid number sequences',
    fpClosest: 'Closest model: {model}', fpFamily: 'Family: {family}', fpUsed: 'Valid samples: {used} / {total}', fpSample: 'Challenge {n}',
    fpParsed: '{count} valid numbers', fpAttempts: '{n} attempts', fpRoute: 'Actual route: {provider} / {model}', fpError: 'Error: {error}', fpSampleRaw: 'Raw numbers',
    fingerprintBank: 'Fingerprint bank', bankModels: '{count} models', updateBank: 'Update bank', checkingBank: 'Checking…',
    bankUpdated: 'Fingerprint bank updated', bankLatest: 'Fingerprint bank is up to date',
    pelicanGenerated: 'Artwork generated', pelicanFailed: 'No artwork returned', pelicanPreviewError: 'No preview available', pelicanVariant: 'Version: {variant}',
    testFailed: 'Test failed', route: 'Actual route: {provider} / {model}', usage: 'Tokens in {input} / out {output} / reasoning {reasoning}', duration: '{seconds}s · {attempts} requests',
  },
  'zh-Hant': {
    title: 'Codex 降智測試', subtitle: '在 Magpie 裡逐帳號測試模型表現', language: '介面語言', refresh: '重新整理', ready: '就緒',
    targetSection: '測試對象', account: '帳號', model: '模型', testSection: '測試項目', candy: '糖果題', fingerprint: '指紋檢測', pelican: '畫鵜鶘',
    runs: '測試次數', variant: '圖片版本', original: '原版', combined: '多合一版', effort: '推理強度', defaultEffort: '預設', minimal: '最低', low: '低', medium: '中', high: '高', xhigh: '極高',
    requestMode: '請求模式', responses: 'Responses API', chat: 'Chat Completions', start: '開始測試', cancel: '取消',
    pinHint: '測試固定使用所選帳號，失敗不會自動換號。每次請求會消耗該帳號的額度。',
    verdict: '測試判定', accuracy: '正確率', validAnswers: '有效回答', answerBreakdown: '作答分布', waitingChart: '完成測試後顯示圖表', rawDetails: '原始明細',
    loading: '載入中…', running: '測試中…', completed: '測試完成', canceled: '已取消', failed: '請求失敗', refreshing: '正在重新整理…',
    noAccounts: '找不到可用帳號。請先在 Magpie 新增供應商或登入帳號。', noModels: '這個帳號沒有可用的文字模型。',
    selectModel: '請先選擇這個帳號可用的模型。',
    accountMeta: '{provider} · {kind} · {state}', accountOn: '啟用', accountOff: '停用', kindKey: 'API Key', kindAccount: '訂閱帳號',
    loadingCatalog: '正在讀取 Magpie 帳號與模型…', catalogFailed: '無法讀取 Magpie 目錄', noValidAnswers: '未取得有效回答',
    correctOfValid: '答對 {correct} / 有效回答 {graded}', attribution: '歸因機率', validSamples: '有效題數', testModel: '測試模型',
    candidateProbabilities: '候選模型歸因機率', generatedArtwork: '生成圖片', artworkLabel: '圖片版本', noChart: '此結果沒有可繪製的資料',
    noChartPartial: '需要 3 題有效樣本才能計算歸因機率。', previewTitle: '模型生成的 HTML 或 SVG', rawAnswer: '原始回答',
    round: '第 {n} 次', statusCorrect: '答對', statusWrong: '答錯', statusFailed: '請求失敗', statusCanceled: '已取消', statusRunning: '進行中',
    fpMatch: '與測試模型一致', fpDiffers: '與測試模型不一致', fpPartial: '部分樣本', fpNotModel: '不像語言模型回答', fpNoSamples: '未取得有效的數字序列',
    fpClosest: '最接近模型：{model}', fpFamily: '模型家族：{family}', fpUsed: '有效題數：{used} / {total}', fpSample: '第 {n} 題',
    fpParsed: '{count} 個有效數字', fpAttempts: '嘗試 {n} 次', fpRoute: '實際路由：{provider} / {model}', fpError: '錯誤：{error}', fpSampleRaw: '原始數字',
    fingerprintBank: '指紋參考庫', bankModels: '{count} 個模型', updateBank: '更新參考庫', checkingBank: '正在檢查…',
    bankUpdated: '指紋參考庫已更新', bankLatest: '指紋參考庫已是最新版',
    pelicanGenerated: '圖片已生成', pelicanFailed: '未取得圖片', pelicanPreviewError: '沒有可顯示的預覽', pelicanVariant: '版本：{variant}',
    testFailed: '測試失敗', route: '實際路由：{provider} / {model}', usage: 'Token 輸入 {input} / 輸出 {output} / 推理 {reasoning}', duration: '{seconds} 秒 · {attempts} 次請求',
  },
  'zh-Hans': {
    title: 'Codex 降智测试', subtitle: '在 Magpie 里逐账号测试模型表现', language: '界面语言', refresh: '刷新', ready: '就绪',
    targetSection: '测试对象', account: '账号', model: '模型', testSection: '测试项目', candy: '糖果题', fingerprint: '指纹检测', pelican: '画鹈鹕',
    runs: '测试次数', variant: '图片版本', original: '原版', combined: '多合一版', effort: '推理强度', defaultEffort: '默认', minimal: '最低', low: '低', medium: '中', high: '高', xhigh: '极高',
    requestMode: '请求模式', responses: 'Responses API', chat: 'Chat Completions', start: '开始测试', cancel: '取消',
    pinHint: '测试固定使用所选账号，失败不会自动换号。每次请求会消耗该账号的额度。',
    verdict: '测试判定', accuracy: '正确率', validAnswers: '有效回答', answerBreakdown: '答题分布', waitingChart: '完成测试后显示图表', rawDetails: '原始明细',
    loading: '加载中…', running: '测试中…', completed: '测试完成', canceled: '已取消', failed: '请求失败', refreshing: '正在刷新…',
    noAccounts: '找不到可用账号。请先在 Magpie 添加供应商或登录账号。', noModels: '这个账号没有可用的文字模型。',
    selectModel: '请先选择这个账号可用的模型。',
    accountMeta: '{provider} · {kind} · {state}', accountOn: '启用', accountOff: '停用', kindKey: 'API Key', kindAccount: '订阅账号',
    loadingCatalog: '正在读取 Magpie 账号与模型…', catalogFailed: '无法读取 Magpie 目录', noValidAnswers: '未取得有效回答',
    correctOfValid: '答对 {correct} / 有效回答 {graded}', attribution: '归因概率', validSamples: '有效题数', testModel: '测试模型',
    candidateProbabilities: '候选模型归因概率', generatedArtwork: '生成图片', artworkLabel: '图片版本', noChart: '此结果没有可绘制的数据',
    noChartPartial: '需要 3 题有效样本才能计算归因概率。', previewTitle: '模型生成的 HTML 或 SVG', rawAnswer: '原始回答',
    round: '第 {n} 次', statusCorrect: '答对', statusWrong: '答错', statusFailed: '请求失败', statusCanceled: '已取消', statusRunning: '进行中',
    fpMatch: '与测试模型一致', fpDiffers: '与测试模型不一致', fpPartial: '部分样本', fpNotModel: '不像语言模型回答', fpNoSamples: '未取得有效的数字序列',
    fpClosest: '最接近模型：{model}', fpFamily: '模型家族：{family}', fpUsed: '有效题数：{used} / {total}', fpSample: '第 {n} 题',
    fpParsed: '{count} 个有效数字', fpAttempts: '尝试 {n} 次', fpRoute: '实际路由：{provider} / {model}', fpError: '错误：{error}', fpSampleRaw: '原始数字',
    fingerprintBank: '指纹参考库', bankModels: '{count} 个模型', updateBank: '更新参考库', checkingBank: '正在检查…',
    bankUpdated: '指纹参考库已更新', bankLatest: '指纹参考库已是最新版',
    pelicanGenerated: '图片已生成', pelicanFailed: '未取得图片', pelicanPreviewError: '没有可显示的预览', pelicanVariant: '版本：{variant}',
    testFailed: '测试失败', route: '实际路由：{provider} / {model}', usage: 'Token 输入 {input} / 输出 {output} / 推理 {reasoning}', duration: '{seconds} 秒 · {attempts} 次请求',
  },
};

const state = {
  language: 'zh-Hant', test: 'candy', accounts: [], models: [], job: null, busy: false, polling: 0,
  statusKey: 'ready', statusTone: '', statusProgress: '', previewUrl: null,
  fingerprint: null, fingerprintBusy: false, fingerprintNotice: '', fingerprintNoticeTone: '', fingerprintPoll: null,
};

function t(key, vars = {}) {
  const dictionary = MESSAGES[state.language] || MESSAGES.en;
  const template = dictionary[key] ?? MESSAGES.en[key] ?? key;
  return template.replace(/\{(\w+)\}/g, (_, name) => vars[name] ?? '');
}

function normalizeLanguage(value) {
  if (value === 'zh-Hans' || value === 'zh-CN' || value === 'zh') return 'zh-Hans';
  if (value === 'zh-Hant' || value === 'zh-TW' || value === 'zh-HK') return 'zh-Hant';
  return 'en';
}

function loadPreferences() {
  try { return JSON.parse(localStorage.getItem(PREF_KEY) || '{}'); }
  catch { return {}; }
}

function savePreferences() {
  try {
    localStorage.setItem(PREF_KEY, JSON.stringify({
      account: $('account').value, model: $('model').value, test: state.test,
      runs: $('runs').value, variant: $('variant').value, effort: $('effort').value, requestMode: $('requestMode').value,
    }));
  } catch { /* localStorage may be unavailable in a sandboxed frame. */ }
}

async function api(path, options = {}) {
  const headers = { 'x-codex-eval-token': token, ...(options.body ? { 'content-type': 'application/json' } : {}), ...(options.headers || {}) };
  // Magpie web serves a page's local service under a path prefix. Keep API
  // calls relative so they stay inside that prefix instead of hitting the
  // Magpie server's own root.
  const url = path.startsWith('./') || path.startsWith('../') ? path : `./${path.replace(/^\/+/, '')}`;
  const response = await fetch(url, { ...options, headers });
  let payload = null;
  try { payload = await response.json(); } catch { /* non-JSON error */ }
  if (!response.ok) throw new Error(payload?.error || `HTTP ${response.status}`);
  return payload;
}

function setStatus(key, tone = '', progress = '') {
  state.statusKey = key;
  state.statusTone = tone;
  state.statusProgress = progress;
  renderStatus();
}

function renderStatus() {
  $('status').textContent = t(state.statusKey) + (state.statusProgress ? ` ${state.statusProgress}` : '');
  $('status').dataset.tone = state.statusTone;
}

function formatBankDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value || '—';
  return date.toISOString().slice(0, 10);
}

function scheduleFingerprintPoll() {
  if (state.fingerprintPoll) return;
  state.fingerprintPoll = setInterval(async () => {
    try {
      state.fingerprint = await api('/api/fingerprint');
      renderFingerprintBank();
      if (!state.fingerprint.checking && !state.fingerprintBusy) {
        clearInterval(state.fingerprintPoll);
        state.fingerprintPoll = null;
      }
    } catch {
      clearInterval(state.fingerprintPoll);
      state.fingerprintPoll = null;
    }
  }, 2000);
}

function renderFingerprintBank() {
  const strip = $('fingerprint-bank');
  if (!strip) return;
  strip.hidden = state.test !== 'fingerprint';
  const info = state.fingerprint;
  $('bank-text').textContent = info
    ? `${t('fingerprintBank')}\n${formatBankDate(info.built_at)} · ${t('bankModels', { count: info.model_count })}`
    : t('fingerprintBank');
  const checking = state.fingerprintBusy || Boolean(info?.checking);
  $('bank-update').textContent = t(checking ? 'checkingBank' : 'updateBank');
  $('bank-update').disabled = state.busy || checking;
  $('bank-note').textContent = state.fingerprintNotice ? t(state.fingerprintNotice) : '';
  $('bank-note').className = `bank-note${state.fingerprintNoticeTone === 'error' ? ' error' : ''}`;
  if (checking) scheduleFingerprintPoll();
}

async function loadFingerprintInfo() {
  try {
    state.fingerprint = await api('/api/fingerprint');
  } catch { /* The catalog request reports connectivity errors already. */ }
  renderFingerprintBank();
}

async function updateFingerprintBank() {
  if (state.fingerprintBusy || state.busy) return;
  state.fingerprintBusy = true;
  state.fingerprintNotice = '';
  state.fingerprintNoticeTone = '';
  renderFingerprintBank();
  try {
    const result = await api('/api/fingerprint/refresh', { method: 'POST' });
    state.fingerprint = result.fingerprint;
    state.fingerprintNotice = result.updated ? 'bankUpdated' : 'bankLatest';
    state.fingerprintNoticeTone = 'ok';
  } catch (error) {
    state.fingerprintNotice = error.message;
    state.fingerprintNoticeTone = 'error';
  } finally {
    state.fingerprintBusy = false;
    renderFingerprintBank();
  }
}

function showNotice(text = '') {
  $('notice').hidden = !text;
  $('notice').textContent = text;
}

function clearPreview() {
  if (state.previewUrl) {
    URL.revokeObjectURL(state.previewUrl);
    state.previewUrl = null;
  }
  const frame = $('preview');
  frame.hidden = true;
  frame.removeAttribute('src');
  $('preview-wrap').hidden = true;
}

function setText(id, value) { $(id).textContent = value; }

function selectedAccount() {
  return state.accounts.find((account) => account.pin === $('account').value) || null;
}

function currentTest() { return state.test; }

function syncControls() {
  const busy = state.busy;
  const account = selectedAccount();
  $('account').disabled = busy || state.accounts.length === 0;
  $('model').disabled = busy || !account || account.models.length === 0;
  $('refresh').disabled = busy;
  $('start').disabled = busy || !account || !$('model').value;
  $('cancel').disabled = !busy;
  $('runs').disabled = busy;
  $('variant').disabled = busy;
  $('effort').disabled = busy;
  $('requestMode').disabled = busy;
  $('bank-update').disabled = busy || state.fingerprintBusy || Boolean(state.fingerprint?.checking);
  for (const tab of document.querySelectorAll('.tab')) tab.disabled = busy;
}

function setBusy(value) {
  state.busy = value;
  syncControls();
}

function updateAccountMeta() {
  const account = selectedAccount();
  if (!account) { setText('account-meta', ''); return; }
  const kind = account.kind === 'key' ? t('kindKey') : t('kindAccount');
  const stateLabel = account.on ? t('accountOn') : t('accountOff');
  setText('account-meta', t('accountMeta', { provider: account.providerName || account.provider, kind, state: stateLabel }));
}

function renderAccounts() {
  const select = $('account');
  const previous = select.value || loadPreferences().account || '';
  select.replaceChildren();
  if (state.accounts.length === 0) {
    const option = new Option(t('noAccounts'), '');
    option.disabled = true;
    select.add(option);
    updateAccountMeta();
    renderModels();
    return;
  }
  const groups = new Map();
  for (const account of state.accounts) {
    const key = account.provider;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(account);
  }
  for (const [provider, rows] of groups) {
    const group = document.createElement('optgroup');
    group.label = rows[0].providerName || provider;
    rows.sort((a, b) => a.label.localeCompare(b.label));
    for (const account of rows) {
      const kind = account.kind === 'key' ? t('kindKey') : t('kindAccount');
      const suffix = account.on ? '' : ` · ${t('accountOff')}`;
      group.append(new Option(`${account.label} · ${kind}${suffix}`, account.pin));
    }
    select.append(group);
  }
  const preferred = state.accounts.find((account) => account.pin === previous);
  const chosen = preferred || state.accounts.find((account) => account.on) || state.accounts[0];
  select.value = chosen.pin;
  updateAccountMeta();
  renderModels();
}

function renderModels() {
  const account = selectedAccount();
  const select = $('model');
  const previous = select.value || loadPreferences().model || '';
  select.replaceChildren();
  if (!account) {
    select.add(new Option('—', ''));
    setText('model-hint', '');
    syncControls();
    return;
  }
  const catalog = new Map(state.models.map((model) => [model.id, model]));
  const available = account.models || [];
  if (available.length === 0) {
    select.add(new Option('—', ''));
    setText('model-hint', t('noModels'));
    syncControls();
    return;
  }
  for (const id of available) {
    const meta = catalog.get(id);
    const label = meta && meta.name && meta.name !== id ? `${meta.name} (${id})` : id;
    select.add(new Option(label, id));
  }
  if (available.includes(previous)) select.value = previous;
  else select.selectedIndex = 0;
  setText('model-hint', '');
  syncControls();
}

function testLabels(test) {
  if (test === 'fingerprint') return { chart: 'candidateProbabilities', metric: 'attribution', sample: 'validSamples' };
  if (test === 'pelican') return { chart: 'generatedArtwork', metric: 'artworkLabel', sample: 'testModel' };
  return { chart: 'answerBreakdown', metric: 'accuracy', sample: 'validAnswers' };
}

function updateTestOptions() {
  for (const tab of document.querySelectorAll('.tab')) {
    const active = tab.dataset.test === state.test;
    tab.classList.toggle('active', active);
    tab.setAttribute('aria-pressed', String(active));
  }
  $('runs-field').hidden = state.test !== 'candy';
  $('variant-field').hidden = state.test !== 'pelican';
  $('effort-field').hidden = state.test === 'fingerprint';
  renderFingerprintBank();
}

function renderBlank() {
  clearPreview();
  showNotice('');
  setText('verdict', '—');
  setText('metric', '—');
  setText('sample', '—');
  const labels = testLabels(state.test);
  setText('metric-label', t(labels.metric));
  setText('sample-label', t(labels.sample));
  setText('chart-title', t(labels.chart));
  $('chart').hidden = true;
  $('chart').replaceChildren();
  $('axis').hidden = true;
  $('empty').hidden = false;
  $('empty').querySelector('span').textContent = t('waitingChart');
  $('notes').hidden = true;
  $('route').hidden = true;
  $('details').hidden = true;
  $('raw').replaceChildren();
}

function renderChart(items) {
  const chart = $('chart');
  chart.replaceChildren();
  for (const item of items) {
    const row = document.createElement('div');
    row.className = 'chart-row';
    const label = document.createElement('span');
    label.className = 'bar-label';
    label.textContent = item.label;
    const track = document.createElement('div');
    track.className = 'bar-track';
    const fill = document.createElement('div');
    fill.className = 'bar';
    fill.style.width = `${Math.min(100, Math.max(0, item.fraction * 100))}%`;
    track.append(fill);
    const value = document.createElement('span');
    value.className = 'bar-value';
    value.textContent = item.value;
    row.append(label, track, value);
    chart.append(row);
  }
  const hasBars = items.length > 0;
  chart.hidden = !hasBars;
  $('axis').hidden = !hasBars;
  $('empty').hidden = hasBars;
}

function setEmptyMessage(key) {
  $('empty').hidden = false;
  $('empty').querySelector('span').textContent = t(key);
}

function formatUsage(usage) {
  return t('usage', { input: usage?.inputTokens || 0, output: usage?.outputTokens || 0, reasoning: usage?.reasoningTokens || 0 });
}

function formatDuration(ms, attempts) {
  return t('duration', { seconds: ((ms || 0) / 1000).toFixed(1), attempts: attempts || 0 });
}

function routeText(route) {
  if (!route || (!route.provider && !route.model)) return '';
  return t('route', { provider: route.provider || '—', model: route.model || '—' });
}

function rawItem({ head, badge, badgeClass, body, meta }) {
  const item = document.createElement('div');
  item.className = 'raw-item';
  const header = document.createElement('div');
  header.className = 'raw-head';
  if (badge) {
    const mark = document.createElement('span');
    mark.className = `badge ${badgeClass || ''}`;
    mark.textContent = badge;
    header.append(mark);
  }
  const title = document.createElement('span');
  title.textContent = head;
  header.append(title);
  item.append(header);
  if (body) {
    const pre = document.createElement('pre');
    pre.textContent = body;
    item.append(pre);
  }
  if (meta) {
    const footer = document.createElement('div');
    footer.className = 'raw-meta';
    footer.textContent = meta;
    item.append(footer);
  }
  return item;
}

function setDetails(items) {
  const raw = $('raw');
  raw.replaceChildren(...items);
  $('details').hidden = items.length === 0;
}

function renderCandy(result, job) {
  const headline = result.graded > 0 ? t('correctOfValid', { correct: result.correct, graded: result.graded }) : t('noValidAnswers');
  setText('verdict', headline);
  setText('metric-label', t('accuracy'));
  setText('metric', result.accuracy == null ? '—' : `${Math.round(result.accuracy * 100)}%`);
  setText('sample-label', t('validAnswers'));
  setText('sample', `${result.graded} / ${result.planned}`);
  setText('chart-title', t('answerBreakdown'));
  const total = result.finished || result.planned || 1;
  const bars = (result.finished || 0) === 0 ? [] : [
    { label: t('statusCorrect'), value: String(result.correct || 0), fraction: (result.correct || 0) / total },
    { label: t('statusWrong'), value: String(result.wrong || 0), fraction: (result.wrong || 0) / total },
    { label: t('statusFailed'), value: String(result.failed || 0), fraction: (result.failed || 0) / total },
  ];
  renderChart(bars);
  if (bars.length === 0) setEmptyMessage('noChart');
  $('notes').hidden = true;
  const route = (result.records || []).find((record) => record.route?.provider || record.route?.model)?.route || {};
  const routeLine = routeText(route);
  $('route').hidden = !routeLine;
  $('route').textContent = routeLine;
  const items = (result.records || []).map((record) => {
    const statusKey = record.status === 'correct' ? 'statusCorrect' : record.status === 'wrong' ? 'statusWrong' : record.status === 'canceled' ? 'statusCanceled' : record.status === 'running' ? 'statusRunning' : 'statusFailed';
    const meta = [record.attempts ? t('fpAttempts', { n: record.attempts }) : '', record.durationMs ? formatDuration(record.durationMs, record.attempts) : '', formatUsage(record.usage), routeText(record.route)].filter(Boolean).join(' · ');
    return rawItem({ head: t('round', { n: record.round }), badge: t(statusKey), badgeClass: record.status, body: record.answer || record.error || '', meta });
  });
  setDetails(items);
}

function renderFingerprint(result) {
  const attribution = result.attribution;
  const code = result.verdict?.code || 'no_samples';
  const headlineKey = code === 'match' ? 'fpMatch' : code === 'differs' ? 'fpDiffers' : code === 'partial' ? 'fpPartial' : code === 'not_model' ? 'fpNotModel' : 'fpNoSamples';
  setText('verdict', t(headlineKey));
  setText('metric-label', t('attribution'));
  setText('metric', attribution?.probability == null ? '—' : `${(attribution.probability * 100).toFixed(1)}%`);
  setText('sample-label', t('validSamples'));
  setText('sample', `${attribution?.used_outputs ?? 0} / 3`);
  setText('chart-title', t('candidateProbabilities'));
  const candidates = attribution?.results || [];
  const bars = candidates.filter((candidate) => candidate.probability != null).slice(0, 4).map((candidate) => ({
    label: candidate.display_name || candidate.model, value: `${(candidate.probability * 100).toFixed(1)}%`, fraction: candidate.probability,
  }));
  renderChart(bars);
  if (bars.length === 0) setEmptyMessage(attribution ? 'noChartPartial' : 'noChart');
  const notes = [];
  if (attribution) {
    notes.push(t('fpClosest', { model: attribution.prediction_name || attribution.prediction || '—' }));
    notes.push(t('fpFamily', { family: attribution.family_prediction_name || '—' }));
    notes.push(t('fpUsed', { used: attribution.used_outputs, total: 3 }));
  }
  $('notes').hidden = notes.length === 0;
  $('notes').textContent = notes.join('\n');
  const route = (result.samples || []).find((sample) => sample.route?.provider || sample.route?.model)?.route || {};
  const routeLine = routeText(route);
  $('route').hidden = !routeLine;
  $('route').textContent = routeLine;
  const items = (result.samples || []).map((sample) => {
    const badge = sample.valid ? t('statusCorrect') : sample.error ? t('statusFailed') : t('statusWrong');
    const meta = [t('fpParsed', { count: sample.parsed || 0 }), t('fpAttempts', { n: sample.attempts || 0 }), formatDuration(sample.durationMs, sample.attempts), formatUsage(sample.usage), routeText(sample.route)].filter(Boolean).join(' · ');
    return rawItem({ head: t('fpSample', { n: sample.index + 1 }), badge, badgeClass: sample.valid ? 'valid' : sample.error ? 'failed' : 'wrong', body: sample.text || sample.error || '', meta });
  });
  setDetails(items);
}

async function renderPelican(result, job) {
  const failed = Boolean(result.error);
  setText('verdict', t(failed ? 'pelicanFailed' : 'pelicanGenerated'));
  setText('metric-label', t('artworkLabel'));
  setText('sample-label', t('testModel'));
  setText('sample', job.model || '—');
  const label = result.label?.[state.language] || result.label?.en || result.variant || '';
  setText('metric', label || '—');
  setText('chart-title', t('generatedArtwork'));
  $('chart').hidden = true;
  $('axis').hidden = true;
  $('empty').hidden = true;
  $('notes').hidden = !failed;
  $('notes').textContent = failed ? result.error : '';
  const routeLine = routeText(result.route);
  $('route').hidden = !routeLine;
  $('route').textContent = routeLine;
  clearPreview();
  if (!failed && job.previewId) {
    try {
      const preview = await api(`/api/preview/${encodeURIComponent(job.previewId)}`);
      const csp = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">`;
      const documentText = `<!doctype html><meta charset="utf-8">${csp}<style>html,body{margin:0}body{pointer-events:none}</style>${preview.html}`;
      const frame = $('preview');
      frame.title = t('previewTitle');
      frame.src = `data:text/html;charset=utf-8,${encodeURIComponent(documentText)}`;
      frame.hidden = false;
      $('preview-wrap').hidden = false;
    } catch (error) {
      $('notes').hidden = false;
      $('notes').textContent = `${t('pelicanPreviewError')}：${error.message}`;
    }
  }
  const items = [rawItem({
    head: t('rawAnswer'), badge: failed ? t('pelicanFailed') : t('pelicanGenerated'), badgeClass: failed ? 'failed' : 'correct',
    body: result.answer || result.error || '', meta: [formatDuration(result.durationMs, result.attempts), formatUsage(result.usage), routeText(result.route)].filter(Boolean).join(' · '),
  })];
  setDetails(items);
}

function renderResult(result, job) {
  if (result.kind === 'candy') renderCandy(result, job);
  else if (result.kind === 'fingerprint') renderFingerprint(result, job);
  else if (result.kind === 'pelican') void renderPelican(result, job);
}

function renderProgress(job) {
  const progress = job.progress || { completed: 0, total: 0 };
  if (job.test === 'fingerprint') {
    const items = (job.samples || []).map((sample) => rawItem({
      head: t('fpSample', { n: sample.index + 1 }), badge: sample.valid ? t('statusCorrect') : sample.error ? t('statusFailed') : t('statusRunning'),
      badgeClass: sample.valid ? 'valid' : sample.error ? 'failed' : 'running', body: sample.text || sample.error || '', meta: formatUsage(sample.usage),
    }));
    setDetails(items);
  } else if (job.test === 'candy') {
    const items = (job.records || []).map((record) => rawItem({
      head: t('round', { n: record.round }), badge: t(record.status === 'correct' ? 'statusCorrect' : record.status === 'wrong' ? 'statusWrong' : record.status === 'running' ? 'statusRunning' : 'statusFailed'),
      badgeClass: record.status, body: record.answer || record.error || '', meta: formatUsage(record.usage),
    }));
    setDetails(items);
  }
}

function renderJob(job) {
  state.job = job;
  if (!job) return;
  if (job.running) {
    const progress = job.progress || { completed: 0, total: 0 };
    setStatus('running', 'running', progress.total ? `${progress.completed}/${progress.total}` : '');
    if (!job.result) renderProgress(job);
    return;
  }
  if (job.result) {
    showNotice('');
    renderResult(job.result, job);
  }
  if (job.error) {
    showNotice(`${t('testFailed')}：${job.error}`);
    setStatus('failed', 'error');
    if (!job.result) setText('verdict', t('failed'));
  } else if (job.canceled) {
    setStatus('canceled');
    if (!job.result) setText('verdict', t('canceled'));
  } else if (job.result) {
    const failed = (job.result.kind === 'pelican' && job.result.error) ||
      (job.result.kind === 'fingerprint' && !job.result.attribution) ||
      (job.result.kind === 'candy' && job.result.graded === 0 && job.result.finished > 0);
    setStatus(failed ? 'failed' : 'completed', failed ? 'error' : 'done');
  } else {
    setStatus('ready');
  }
}

async function loadCatalog() {
  if (state.busy) return;
  setStatus('refreshing', 'running');
  showNotice('');
  try {
    const catalog = await api('/api/catalog');
    state.accounts = catalog.accounts || [];
    state.models = catalog.models || [];
    if (catalog.fingerprint) state.fingerprint = catalog.fingerprint;
    renderAccounts();
    renderFingerprintBank();
    renderBlank();
    setStatus('ready');
    savePreferences();
  } catch (error) {
    showNotice(`${t('catalogFailed')}：${error.message}`);
    setStatus('failed', 'error');
  } finally {
    syncControls();
  }
}

function chooseTest(test) {
  if (state.busy) return;
  state.test = test;
  updateTestOptions();
  renderBlank();
  savePreferences();
}

async function startTest() {
  if (state.busy) return;
  const account = selectedAccount();
  const model = $('model').value;
  if (!account || !model) {
    showNotice(t(!account ? 'noAccounts' : 'selectModel'));
    return;
  }
  showNotice('');
  renderBlank();
  $('details').open = false;
  const body = {
    account: account.pin, model, test: state.test, runs: Number($('runs').value),
    variant: $('variant').value, effort: $('effort').value, requestMode: $('requestMode').value,
  };
  setBusy(true);
  setStatus('running', 'running');
  const pollId = ++state.polling;
  try {
    const job = await api('/api/run', { method: 'POST', body: JSON.stringify(body) });
    state.job = job;
    renderJob(job);
    while (state.polling === pollId) {
      await new Promise((resolve) => setTimeout(resolve, 300));
      if (state.polling !== pollId) return;
      const current = await api('/api/state');
      renderJob(current);
      if (!current.running) break;
    }
  } catch (error) {
    showNotice(`${t('testFailed')}：${error.message}`);
    setStatus('failed', 'error');
  } finally {
    if (state.polling === pollId) setBusy(false);
  }
}

async function cancelTest() {
  if (!state.busy) return;
  try { await api('/api/cancel', { method: 'POST' }); }
  catch (error) { showNotice(error.message); }
}

function applyLanguage() {
  document.documentElement.lang = state.language;
  document.title = t('title');
  $('language').value = state.language;
  for (const element of document.querySelectorAll('[data-i18n]')) element.textContent = t(element.dataset.i18n);
  renderStatus();
  updateAccountMeta();
  updateTestOptions();
  if (state.job && !state.job.running && state.job.result) renderJob(state.job);
  else if (state.job && state.job.running) renderProgress(state.job);
  else {
    const labels = testLabels(state.test);
    setText('metric-label', t(labels.metric));
    setText('sample-label', t(labels.sample));
    setText('chart-title', t(labels.chart));
    if (!$('empty').hidden) $('empty').querySelector('span').textContent = t('waitingChart');
  }
  renderAccounts();
  syncControls();
  renderFingerprintBank();
}

function init() {
  const theme = new URLSearchParams(location.search).get('theme');
  if (theme === 'dark' || theme === 'light') document.documentElement.dataset.theme = theme;
  let savedLanguage = '';
  try { savedLanguage = localStorage.getItem(LANGUAGE_KEY) || ''; } catch { /* ignore */ }
  state.language = normalizeLanguage(savedLanguage || navigator.language || 'zh-Hant');
  for (let count = 1; count <= 10; count++) $('runs').add(new Option(String(count), String(count)));
  const prefs = loadPreferences();
  if (prefs.runs) $('runs').value = prefs.runs;
  if (prefs.variant) $('variant').value = prefs.variant;
  if (prefs.effort) $('effort').value = prefs.effort;
  if (prefs.requestMode) $('requestMode').value = prefs.requestMode;
  if (['candy', 'fingerprint', 'pelican'].includes(prefs.test)) state.test = prefs.test;
  $('language').onchange = () => {
    state.language = normalizeLanguage($('language').value);
    try { localStorage.setItem(LANGUAGE_KEY, state.language); } catch { /* ignore */ }
    applyLanguage();
  };
  $('account').onchange = () => { renderModels(); savePreferences(); if (!state.busy) renderBlank(); };
  $('model').onchange = savePreferences;
  $('refresh').onclick = loadCatalog;
  $('bank-update').onclick = updateFingerprintBank;
  $('start').onclick = startTest;
  $('cancel').onclick = cancelTest;
  for (const tab of document.querySelectorAll('.tab')) tab.onclick = () => chooseTest(tab.dataset.test);
  for (const id of ['runs', 'variant', 'effort', 'requestMode']) $(id).onchange = savePreferences;
  applyLanguage();
  void loadCatalog();
  void loadFingerprintInfo();
}

init();
