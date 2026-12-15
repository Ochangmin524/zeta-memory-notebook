// 사이드 패널. 지금 보고 있는 제타 채팅방의 핀을 보여 주고 다듬고, 고른 핀을 입력창에 넣는다.
// 저장은 모두 서비스 워커(background.js)에 맡긴다. 화면은 storage 변화가 오면 다시 그린다.
const {
  roomIdFromUrl,
  pinsForRoom,
  formatMemory,
  memoryOf,
  exportText,
  parseExport,
  SPEAKER_LABEL,
  TAGS,
  DEFAULT_REMIND,
  FORMATS,
  DEFAULT_FORMAT,
} = globalThis.ZetaCore;

const $ = (id) => document.getElementById(id);
let current = { tabId: null, roomId: null, title: '', pins: [], remind: DEFAULT_REMIND, sent: 0, format: DEFAULT_FORMAT };
const selected = new Set();
const expanded = new Set(); // '더 보기'로 펼친 핀
let tagFilter = ''; // '' = 전체
let editingId = null;

const bg = (msg) => chrome.runtime.sendMessage({ ...msg, roomId: current.roomId });

async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function render() {
  const tab = await activeTab();
  const roomId = roomIdFromUrl(tab && tab.url);
  const { pins = [], remind = {}, sent = {}, format = DEFAULT_FORMAT } = await chrome.storage.local.get([
    'pins',
    'remind',
    'sent',
    'format',
  ]);

  if (roomId !== current.roomId) {
    selected.clear();
    tagFilter = '';
    editingId = null;
  }
  current = {
    tabId: tab && tab.id,
    roomId,
    title: roomId === current.roomId ? current.title : '',
    pins: roomId ? pinsForRoom(pins, roomId) : [],
    remind: { ...DEFAULT_REMIND, ...remind[roomId] },
    sent: sent[roomId] || 0,
    format,
  };
  // 지워진 핀은 선택에서도 뺀다
  for (const id of [...selected]) if (!current.pins.some((p) => p.id === id)) selected.delete(id);

  if (roomId) loadTitle();
  else $('room-title').textContent = '';

  renderTags();
  renderList();
  renderRemind();
  $('format').value = current.format;

  const has = current.pins.length > 0;
  $('empty').hidden = has;
  $('empty-title').textContent = roomId ? '아직 이 방에 핀이 없어요' : '제타 채팅방을 열어 주세요';
  $('empty-steps').hidden = !roomId;
  $('actions').hidden = !has;
  $('export').hidden = !has;
  $('import').hidden = !roomId;
  $('settings').hidden = !roomId;
  syncButtons();
}

function loadTitle() {
  chrome.tabs.sendMessage(current.tabId, { type: 'get-plot-title' }, (res) => {
    void chrome.runtime.lastError; // 제타 탭을 새로고침하기 전이면 응답이 없다
    current.title = (res && res.title) || '';
    $('room-title').textContent = current.title;
  });
}

// ---------- 태그 필터 ----------

function renderTags() {
  const nav = $('tags');
  nav.replaceChildren();
  nav.hidden = current.pins.length === 0;
  for (const tag of ['', ...TAGS]) {
    const count = tag ? current.pins.filter((p) => p.tag === tag).length : current.pins.length;
    if (tag && count === 0) continue;
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = `chip${tagFilter === tag ? ' on' : ''}`;
    chip.textContent = `${tag || '전체'} ${count}`;
    chip.addEventListener('click', () => {
      tagFilter = tag;
      render();
    });
    nav.appendChild(chip);
  }
}

const visiblePins = () => (tagFilter ? current.pins.filter((p) => p.tag === tagFilter) : current.pins);

// ---------- 핀 목록 ----------

function renderList() {
  const list = $('pins');
  list.replaceChildren();
  for (const p of visiblePins()) list.appendChild(editingId === p.id ? editItem(p) : pinItem(p));
}

function pinItem(p) {
  const li = document.createElement('li');
  li.className = `pin ${p.speaker}${selected.has(p.id) ? ' selected' : ''}`;
  const toggle = (on) => {
    on ? selected.add(p.id) : selected.delete(p.id);
    li.classList.toggle('selected', on);
    box.checked = on;
    syncButtons();
  };
  // 카드 아무 데나 눌러도 고를 수 있게 한다. 버튼·태그 같은 조작 요소는 제외.
  li.addEventListener('click', (e) => {
    if (!e.target.closest('button, select, input')) toggle(!selected.has(p.id));
  });

  const box = document.createElement('input');
  box.type = 'checkbox';
  box.checked = selected.has(p.id);
  box.title = '기억 넣기에 포함';
  box.addEventListener('change', () => toggle(box.checked));

  const body = document.createElement('div');
  body.className = 'body';

  const meta = document.createElement('div');
  meta.className = 'meta';
  const who = document.createElement('span');
  who.className = `badge ${p.speaker}`;
  who.textContent = SPEAKER_LABEL[p.speaker] || '기타';
  meta.append(who, tagSelect(p));
  if (p.partial) meta.append(mark('한 줄', '말풍선에서 한 줄만 핀했어요'));
  if (p.note) meta.append(mark('다듬음', `원문: ${p.text}`));
  if (p.auto) meta.append(mark('🔁 자동', '자동 리마인드 때 입력창에 채워지는 핀이에요'));

  const text = document.createElement('p');
  text.textContent = memoryOf(p);
  body.append(meta, text);
  // 긴 핀은 3줄까지만 보이고 '더 보기'로 펼친다
  if (!expanded.has(p.id)) {
    text.classList.add('clamp');
    requestAnimationFrame(() => {
      if (text.scrollHeight <= text.clientHeight + 1) return;
      const more = textButton('더 보기', () => {
        expanded.add(p.id);
        renderList();
      });
      more.className = 'more';
      body.append(more);
    });
  }

  const tools = document.createElement('div');
  tools.className = 'tools';
  tools.append(
    iconButton('⤵', '이 핀만 입력창에 넣기', () => insert([p])),
    iconButton('✎', '다듬기', () => {
      editingId = p.id;
      renderList();
    }),
    iconButton('🔁', p.auto ? '자동 리마인드에서 빼기' : '자동 리마인드에 넣기', () =>
      bg({ type: 'update-pin', id: p.id, patch: { auto: p.auto ? null : true } }),
      p.auto ? 'on' : ''
    ),
    iconButton('✕', '핀 빼기', () => removeWithUndo(p), 'danger')
  );
  meta.append(tools);

  li.append(box, body);
  return li;
}

function mark(label, title) {
  const m = document.createElement('span');
  m.className = label.startsWith('🔁') ? 'mark auto' : 'mark';
  m.textContent = label;
  m.title = title;
  return m;
}

function tagSelect(p) {
  const sel = document.createElement('select');
  sel.className = `tag${p.tag ? ' has' : ''}`;
  sel.title = '태그';
  for (const t of ['', ...TAGS]) {
    const o = document.createElement('option');
    o.value = t;
    o.textContent = t || '# 태그';
    o.selected = (p.tag || '') === t;
    sel.appendChild(o);
  }
  sel.addEventListener('change', () => bg({ type: 'update-pin', id: p.id, patch: { tag: sel.value } }));
  return sel;
}

function editItem(p) {
  const li = document.createElement('li');
  li.className = `pin editing ${p.speaker}`;

  const area = document.createElement('textarea');
  area.value = memoryOf(p);
  area.rows = 4;

  const original = document.createElement('p');
  original.className = 'original';
  original.textContent = `원문: ${p.text}`;

  const save = textButton('저장', () => {
    const v = area.value.trim();
    // 원문과 같거나 비우면 다듬은 문장을 지운다
    const note = v && v !== p.text.replace(/\s+/g, ' ').trim() ? v : null;
    editingId = null;
    bg({ type: 'update-pin', id: p.id, patch: { note } }).then(render);
  });
  save.classList.add('primary');
  const reset = textButton('원문으로', () => {
    editingId = null;
    bg({ type: 'update-pin', id: p.id, patch: { note: null } }).then(render);
  });
  const cancel = textButton('취소', () => {
    editingId = null;
    renderList();
  });
  const row = document.createElement('div');
  row.className = 'edit-actions';
  row.append(save, reset, cancel);

  const body = document.createElement('div');
  body.className = 'body';
  body.append(area, original, row);
  li.append(body);
  setTimeout(() => area.focus(), 0);
  return li;
}

function iconButton(label, title, onClick, extra = '') {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `icon ${extra}`;
  b.textContent = label;
  b.title = title;
  b.setAttribute('aria-label', title);
  b.addEventListener('click', onClick);
  return b;
}

function textButton(label, onClick) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'ghost';
  b.textContent = label;
  b.addEventListener('click', onClick);
  return b;
}

// ---------- 기억 넣기 ----------

function chosenPins() {
  return current.pins.filter((p) => selected.has(p.id));
}

function syncButtons() {
  const n = selected.size;
  const chars = formatMemory(chosenPins(), current.format).length;
  $('insert').disabled = n === 0;
  $('insert').textContent = n ? `기억 넣기 (${n}개 · ${chars}자)` : '기억 넣기';
  const shown = visiblePins();
  $('select-all').checked = shown.length > 0 && shown.every((p) => selected.has(p.id));
}

$('select-all').addEventListener('change', (e) => {
  for (const p of visiblePins()) e.target.checked ? selected.add(p.id) : selected.delete(p.id);
  renderList();
  syncButtons();
});

function insert(chosen) {
  const text = formatMemory(chosen, current.format);
  chrome.tabs.sendMessage(current.tabId, { type: 'insert-memory', text }, (res) => {
    void chrome.runtime.lastError;
    if (res && res.ok) {
      showStatus(`${chosen.length}개를 입력창에 넣었어요. 이어서 쓰고 보내면 돼요.`);
    } else if (res && res.reason === 'too-long') {
      showStatus(`입력창 글자 수 제한(${res.limit}자)을 넘어요(${res.total}자). 핀을 빼거나 다듬어 주세요.`);
    } else {
      // 입력창 주입이 안 되면 클립보드로 대신한다.
      navigator.clipboard.writeText(text).then(() => {
        showStatus('입력창을 못 찾아 클립보드에 복사했어요. 입력창에 붙여 넣으세요.');
      });
    }
  });
}
$('insert').addEventListener('click', () => insert(chosenPins()));

// ---------- 상태 줄, 삭제 되돌리기 ----------

let statusTimer = null;
function showStatus(text, action) {
  const box = $('status');
  box.hidden = false;
  box.replaceChildren(document.createTextNode(text));
  if (action) {
    const b = textButton(action.label, () => {
      action.run();
      box.hidden = true;
    });
    b.classList.add('undo');
    box.append(b);
  }
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => (box.hidden = true), action ? 6000 : 4000);
}

function removeWithUndo(pin) {
  selected.delete(pin.id);
  bg({ type: 'remove-pin', id: pin.id });
  showStatus('핀을 뺐어요.', {
    label: '되돌리기',
    run: () => bg({ type: 'restore-pin', pin }),
  });
}

// ---------- 자동 리마인드 설정 ----------

function renderRemind() {
  const r = current.remind;
  $('remind-on').checked = r.enabled;
  $('remind-every').value = r.every;
  const autoCount = current.pins.filter((p) => p.auto).length;
  const left = r.every - (current.sent % r.every);
  $('remind-info').textContent = !r.enabled
    ? `꺼져 있어요. 켜면 🔁 켠 핀 ${autoCount}개를 N번째 메시지마다 입력창에 미리 채워요.`
    : autoCount === 0
      ? '핀 옆 🔁을 눌러 자동으로 넣을 핀을 골라 주세요.'
      : `🔁 켠 핀 ${autoCount}개 · 이 방에서 보낸 메시지 ${current.sent}개 · 다음 리마인드까지 ${left}개`;
}

function saveRemind() {
  const n = parseInt($('remind-every').value, 10);
  if (!n) return; // 지우고 새로 쓰는 중(빈 칸)에는 저장하지 않는다
  const every = Math.min(50, Math.max(1, n));
  bg({ type: 'set-remind', remind: { enabled: $('remind-on').checked, every } });
}
$('remind-on').addEventListener('change', saveRemind);
$('remind-every').addEventListener('input', saveRemind); // 칸 밖을 누르지 않아도 바로 저장

// ---------- 내보내기 ----------

$('export').addEventListener('click', () => {
  const now = new Date();
  const stamp = now.toLocaleString('ko-KR', { hour12: false });
  const text = exportText(current.pins, current.title, stamp);
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `zeta-memory-${(current.title || current.roomId).replace(/[\\/:*?"<>|]/g, '_')}.txt`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showStatus(`핀 ${current.pins.length}개를 텍스트 파일로 저장했어요.`);
});

// ---------- 불러오기: 내보낸 .txt를 다시 이 방의 핀으로 ----------

$('import').addEventListener('click', () => $('import-file').click());
$('import-file').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = ''; // 같은 파일을 다시 골라도 change가 오게 비운다
  if (!file) return;
  const pins = parseExport(await file.text());
  if (pins.length === 0) {
    showStatus('핀을 찾지 못했어요. 기억 수첩에서 내보낸 .txt 파일인지 확인해 주세요.');
    return;
  }
  const { added, skipped } = await bg({ type: 'import-pins', pins });
  showStatus(`핀 ${added}개를 불러왔어요.${skipped ? ` 이미 있던 ${skipped}개는 건너뛰었어요.` : ''}`);
});

// ---------- 기억 형식 ----------

for (const [value, label] of Object.entries(FORMATS)) {
  const o = document.createElement('option');
  o.value = value;
  o.textContent = label;
  $('format').appendChild(o);
}
$('format').addEventListener('change', (e) => chrome.runtime.sendMessage({ type: 'set-format', format: e.target.value }));

// ---------- 단축키 안내 ----------
// manifest의 추천 키는 크롬 기본 단축키와 겹치면 지정되지 않는다. 그래서 실제 지정된 키를 읽어 보여 준다.

chrome.commands.getAll((commands) => {
  const label = { _execute_action: '수첩 열기', 'insert-auto-pins': '🔁 켠 핀 넣기' };
  const parts = commands
    .filter((c) => label[c.name])
    .map((c) => `${c.shortcut || '지정 안 됨'} ${label[c.name]}`);
  $('shortcuts').textContent = `단축키: ${parts.join(' · ')} (chrome://extensions/shortcuts에서 변경)`;
});

// ---------- 다시 그리기 ----------

chrome.storage.onChanged.addListener((changes) => {
  if (editingId) return; // 다듬는 중엔 입력이 날아가지 않게 기다린다
  if (changes.pins || changes.remind || changes.sent || changes.format) render();
});
chrome.tabs.onActivated.addListener(render);
chrome.tabs.onUpdated.addListener((_id, info) => {
  if (info.url || info.status === 'complete') render();
});

render();
