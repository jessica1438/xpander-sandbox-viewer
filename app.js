// xpander.ai Sandbox Explorer - client-side only
// Calls api.xpander.ai directly from the browser with the visitor's own key.

const API = 'https://api.xpander.ai';
const STORAGE_KEY = 'xpander_api_key_v1';

const state = {
  apiKey: null,
  agents: [],
  selectedAgent: null,
  files: [],
  query: '',
  selectedFile: null,
};

const $ = (sel) => document.querySelector(sel);

// ---------------- Utilities ----------------

function fmtBytes(n) {
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
  return (n / 1024 / 1024).toFixed(2) + ' MB';
}

function escapeHTML(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[c]);
}

async function xpFetch(path, opts = {}) {
  const res = await fetch(API + path, {
    ...opts,
    headers: {
      'x-api-key': state.apiKey,
      'Content-Type': 'application/json',
      ...(opts.headers || {}),
    },
  });
  if (!res.ok) {
    const body = await res.text();
    const err = new Error(`HTTP ${res.status}: ${body.slice(0, 300)}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

function categorize(path) {
  const lower = path.toLowerCase();
  if (lower.includes('/playbook')) return 'playbook';
  if (lower.endsWith('.md')) return 'playbook';
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'dashboard';
  if (lower.includes('/context_optimization') || lower.endsWith('.xp')) return 'context';
  return 'other';
}

// ---------------- Auth ----------------

async function login() {
  const key = $('#api-key').value.trim();
  if (!key) {
    showLoginError('Please paste an API key.');
    return;
  }
  const btn = $('#login-btn');
  btn.disabled = true;
  btn.innerHTML = '<span class="spinner"></span> Verifying&hellip;';
  hideLoginError();

  state.apiKey = key;
  try {
    const data = await xpFetch('/v1/agents?limit=200');
    const agents = data.items || [];
    if (!agents.length) {
      showLoginError('Key works, but no agents are accessible.');
      btn.disabled = false;
      btn.textContent = 'Continue';
      return;
    }
    if ($('#remember').checked) {
      localStorage.setItem(STORAGE_KEY, key);
    } else {
      sessionStorage.setItem(STORAGE_KEY, key);
    }
    state.agents = agents.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
    enterApp();
  } catch (e) {
    state.apiKey = null;
    if (e.status === 401 || e.status === 403) {
      showLoginError('Invalid API key. Double-check and try again.');
    } else {
      showLoginError('Could not verify key: ' + e.message);
    }
    btn.disabled = false;
    btn.textContent = 'Continue';
  }
}

function showLoginError(msg) {
  const el = $('#login-error');
  el.textContent = msg;
  el.classList.remove('hidden');
}

function hideLoginError() {
  $('#login-error').classList.add('hidden');
}

function logout() {
  localStorage.removeItem(STORAGE_KEY);
  sessionStorage.removeItem(STORAGE_KEY);
  state.apiKey = null;
  state.agents = [];
  state.selectedAgent = null;
  state.files = [];
  state.query = '';
  state.selectedFile = null;
  $('#app-view').classList.add('hidden');
  $('#login-view').classList.remove('hidden');
  $('#api-key').value = '';
  const btn = $('#login-btn');
  btn.disabled = false;
  btn.textContent = 'Continue';
}

async function tryAutoLogin() {
  const key = localStorage.getItem(STORAGE_KEY) || sessionStorage.getItem(STORAGE_KEY);
  if (!key) return;
  state.apiKey = key;
  try {
    const data = await xpFetch('/v1/agents?limit=200');
    state.agents = (data.items || []).sort((a, b) =>
      (a.name || '').localeCompare(b.name || '')
    );
    enterApp();
  } catch (e) {
    state.apiKey = null;
    localStorage.removeItem(STORAGE_KEY);
    sessionStorage.removeItem(STORAGE_KEY);
  }
}

// ---------------- App ----------------

function enterApp() {
  $('#login-view').classList.add('hidden');
  $('#app-view').classList.remove('hidden');

  const sel = $('#agent-select');
  sel.innerHTML =
    '<option value="">Select an agent&hellip;</option>' +
    state.agents
      .map((a) => {
        const suffix = a.model_name ? ' · ' + escapeHTML(a.model_name) : '';
        return `<option value="${a.id}">${escapeHTML(a.name || a.id)}${suffix}</option>`;
      })
      .join('');
  renderWelcome();
}

function renderWelcome() {
  $('#crumbs').innerHTML = '<span class="crumb active">Home</span>';
  $('#content').innerHTML = `
    <div class="welcome">
      <h1>Welcome</h1>
      <p class="lede">Signed in with your xpander.ai API key. Pick an agent from the dropdown on the left
      to load its sandbox filesystem &mdash; the agent's persistent workspace where it stores playbooks,
      generated dashboards, and runtime memory.</p>
      <div class="kpi-grid">
        <div class="kpi">
          <div class="kpi-num">${state.agents.length}</div>
          <div class="kpi-label">Accessible agents</div>
          <div class="kpi-bar"><div style="width:100%;background:var(--accent)"></div></div>
        </div>
        <div class="kpi">
          <div class="kpi-num" style="color:var(--playbook)">${state.agents.filter((a) => a.status === 'ACTIVE').length}</div>
          <div class="kpi-label">Active</div>
          <div class="kpi-bar"><div style="width:100%;background:var(--playbook)"></div></div>
        </div>
      </div>
      <div class="cat-section">
        <h2><span class="dot" style="background:var(--accent)"></span>How this works</h2>
        <p>Each agent has an isolated workspace on xpander's infrastructure. This viewer calls
        <code>POST /v1/agents/&#123;id&#125;/workspace/glob</code> to list files and
        <code>POST /workspace/file_read</code> to fetch contents &mdash; all straight from your browser using your key.
        Markdown playbooks render as formatted text, HTML dashboards render live in an iframe,
        and opaque runtime files get a byte-frequency signature view.</p>
      </div>
    </div>`;
}

async function onAgentChange() {
  const id = $('#agent-select').value;
  if (!id) {
    state.selectedAgent = null;
    state.files = [];
    state.selectedFile = null;
    $('#agent-badge').innerHTML = '';
    renderWelcome();
    renderTree();
    return;
  }
  const agent = state.agents.find((a) => a.id === id);
  state.selectedAgent = agent;
  state.selectedFile = null;
  $('#agent-badge').innerHTML =
    `<span class="dot"></span>${escapeHTML(agent.status || '')} · ${escapeHTML(agent.type || '')} · ${escapeHTML(agent.model_name || '')}`;
  await loadSandbox(id);
}

async function loadSandbox(agentId) {
  $('#tree').innerHTML = '<div class="empty-state"><span class="spinner"></span> Loading files&hellip;</div>';
  $('#crumbs').innerHTML = `
    <span class="crumb link" id="crumb-home">Home</span>
    <span class="sep">/</span>
    <span class="crumb active">${escapeHTML(state.selectedAgent.name)}</span>`;
  $('#crumb-home').onclick = renderWelcome;
  $('#content').innerHTML = '<div class="loading-block"><span class="spinner"></span><br><br>Fetching sandbox&hellip;</div>';

  try {
    const res = await xpFetch(`/v1/agents/${agentId}/workspace/glob`, {
      method: 'POST',
      body: JSON.stringify({ pattern: '**/*', max_results: 50000 }),
    });
    const matches = res.matches || [];
    state.files = matches.map((p) => ({
      path: p,
      name: p.split('/').pop(),
      dir: p.replace(/^\//, '').split('/').slice(0, -1).join('/') || '/',
      category: categorize(p),
    }));
    renderTree();
    renderAgentOverview();
  } catch (e) {
    $('#tree').innerHTML = '';
    $('#content').innerHTML = `<div class="error-card"><strong>Couldn't load sandbox</strong>${escapeHTML(e.message)}</div>`;
  }
}

function renderTree() {
  const tree = $('#tree');
  if (!state.files.length) {
    tree.innerHTML = '<div class="empty-state">This sandbox is empty.</div>';
    return;
  }
  const groups = { playbook: [], dashboard: [], context: [], other: [] };
  const q = state.query.toLowerCase();
  for (const f of state.files) {
    if (q && !f.name.toLowerCase().includes(q) && !f.path.toLowerCase().includes(q)) continue;
    groups[f.category].push(f);
  }
  const labels = {
    playbook: 'Playbooks',
    dashboard: 'Dashboards',
    context: 'Runtime state',
    other: 'Other',
  };

  tree.innerHTML = '';
  let anyShown = false;
  for (const k of ['playbook', 'dashboard', 'context', 'other']) {
    if (!groups[k].length) continue;
    anyShown = true;

    const header = document.createElement('div');
    header.className = 'group-header';
    header.innerHTML = `<span>${labels[k]}</span><span class="count">${groups[k].length}</span>`;
    tree.appendChild(header);

    for (const f of groups[k]) {
      const el = document.createElement('div');
      el.className = 'file-item' + (state.selectedFile === f.path ? ' active' : '');
      el.innerHTML = `<span class="dot ${f.category}"></span><span class="name">${escapeHTML(f.name)}</span>`;
      el.onclick = () => selectFile(f.path);
      tree.appendChild(el);
    }
  }
  if (!anyShown) tree.innerHTML = '<div class="empty-state">No matches.</div>';
}

function renderAgentOverview() {
  const buckets = { playbook: [], dashboard: [], context: [], other: [] };
  for (const f of state.files) buckets[f.category].push(f);

  const labels = {
    playbook: ['Playbooks', "Markdown runbooks &mdash; the agent's learned investigation patterns."],
    dashboard: ['Dashboards', 'Generated HTML reports &mdash; click to render them live.'],
    context: ['Runtime state', 'Opaque xpander runtime checkpoints (typically encrypted).'],
    other: ['Other', 'Everything else the agent has written to disk.'],
  };
  const colors = {
    playbook: 'var(--playbook)',
    dashboard: 'var(--dashboard)',
    context: 'var(--context)',
    other: 'var(--other)',
  };

  let sectionHtml = '';
  for (const k of ['playbook', 'dashboard', 'context', 'other']) {
    if (!buckets[k].length) continue;
    sectionHtml += `
      <div class="cat-section">
        <h2><span class="dot" style="background:${colors[k]}"></span>${labels[k][0]}
          <span style="color:var(--text-faint);font-weight:400;margin-left:6px">${buckets[k].length}</span>
        </h2>
        <p>${labels[k][1]}</p>
        <div class="cat-files">
          ${buckets[k]
            .map((f) => `
              <div class="cat-file" data-path="${escapeHTML(f.path)}">
                <div class="fname">${escapeHTML(f.name)}</div>
                <div class="fmeta">${escapeHTML(f.dir)}</div>
              </div>`)
            .join('')}
        </div>
      </div>`;
  }

  const a = state.selectedAgent;
  const total = state.files.length || 1;
  $('#content').innerHTML = `
    <div class="welcome">
      <h1>${escapeHTML(a.name)}</h1>
      <p class="lede">${escapeHTML(a.description || 'No description set.')}</p>
      <div class="kpi-grid">
        <div class="kpi"><div class="kpi-num">${state.files.length}</div><div class="kpi-label">Files in sandbox</div><div class="kpi-bar"><div style="width:100%;background:var(--accent)"></div></div></div>
        <div class="kpi"><div class="kpi-num" style="color:var(--playbook)">${buckets.playbook.length}</div><div class="kpi-label">Playbooks</div><div class="kpi-bar"><div style="width:${(buckets.playbook.length / total) * 100}%;background:var(--playbook)"></div></div></div>
        <div class="kpi"><div class="kpi-num" style="color:var(--dashboard)">${buckets.dashboard.length}</div><div class="kpi-label">Dashboards</div><div class="kpi-bar"><div style="width:${(buckets.dashboard.length / total) * 100}%;background:var(--dashboard)"></div></div></div>
        <div class="kpi"><div class="kpi-num" style="color:var(--context)">${buckets.context.length}</div><div class="kpi-label">Runtime state</div><div class="kpi-bar"><div style="width:${(buckets.context.length / total) * 100}%;background:var(--context)"></div></div></div>
      </div>
      ${sectionHtml}
    </div>`;

  // Wire up overview tile clicks
  document.querySelectorAll('.cat-file').forEach((el) => {
    el.addEventListener('click', () => selectFile(el.dataset.path));
  });
}

async function selectFile(path) {
  state.selectedFile = path;
  renderTree();
  const f = state.files.find((x) => x.path === path);
  if (!f) return;

  const crumbs = $('#crumbs');
  crumbs.innerHTML = `
    <span class="crumb link" id="crumb-home">Home</span>
    <span class="sep">/</span>
    <span class="crumb link" id="crumb-agent">${escapeHTML(state.selectedAgent.name)}</span>
    <span class="sep">/</span>
    <span class="crumb active">${escapeHTML(f.name)}</span>
    <span class="badge ${f.category}">${f.category}</span>`;
  $('#crumb-home').onclick = renderWelcome;
  $('#crumb-agent').onclick = renderAgentOverview;

  $('#content').innerHTML = `<div class="loading-block"><span class="spinner"></span><br><br>Reading ${escapeHTML(f.name)}&hellip;</div>`;

  try {
    const body = await xpFetch(`/v1/agents/${state.selectedAgent.id}/workspace/file_read`, {
      method: 'POST',
      body: JSON.stringify({ path: path.replace(/^\//, '') }),
    });
    const content = body.content || '';

    const metaChips = document.createElement('div');
    metaChips.className = 'meta-chips';
    metaChips.innerHTML = `<span>${fmtBytes(content.length)}</span><span>${body.lines_count || content.split('\n').length} lines</span>`;
    crumbs.parentElement.appendChild(metaChips);

    if (f.category === 'playbook') {
      $('#content').innerHTML = `<div class="md">${marked.parse(content)}</div>`;
    } else if (f.category === 'dashboard') {
      const iframe = document.createElement('iframe');
      iframe.className = 'dash-frame';
      iframe.srcdoc = content;
      $('#content').innerHTML = '';
      $('#content').appendChild(iframe);
    } else if (f.category === 'context') {
      renderContextFile(content);
    } else {
      $('#content').innerHTML = `<pre class="md"><code>${escapeHTML(content.slice(0, 100000))}</code></pre>`;
    }
  } catch (e) {
    $('#content').innerHTML = `<div class="error-card"><strong>Couldn't read file</strong>${escapeHTML(e.message)}</div>`;
  }
}

function renderContextFile(content) {
  const buckets = new Array(32).fill(0);
  for (let i = 0; i < content.length; i++) buckets[content.charCodeAt(i) % 32]++;
  const maxB = Math.max(...buckets) || 1;
  const bars = buckets
    .map((b) => `<div class="bar" style="height:${(b / maxB) * 100}%" title="${b}"></div>`)
    .join('');
  const total = state.files.filter((x) => x.category === 'context').length;

  $('#content').innerHTML = `
    <div class="ctx">
      <div class="ctx-info">
        <h3>Runtime context checkpoint</h3>
        <p>Managed by the xpander agent runtime &mdash; one of ${total} state snapshots in this sandbox.</p>
        <p>Content is base64-encoded, almost certainly encrypted at rest. Not intended for direct reading.</p>
      </div>
      <div>
        <h3 class="ctx-section-title">Byte frequency signature</h3>
        <div class="ctx-viz">${bars}</div>
      </div>
      <div>
        <h3 class="ctx-section-title">Raw preview</h3>
        <div class="ctx-preview">${escapeHTML(content.slice(0, 1400))}</div>
      </div>
    </div>`;
}

// ---------------- Event wiring ----------------

document.addEventListener('DOMContentLoaded', () => {
  $('#login-btn').addEventListener('click', login);
  $('#api-key').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') login();
  });
  $('#logout-btn').addEventListener('click', logout);
  $('#agent-select').addEventListener('change', onAgentChange);
  $('#q').addEventListener('input', (e) => {
    state.query = e.target.value;
    renderTree();
  });
  tryAutoLogin();
});
