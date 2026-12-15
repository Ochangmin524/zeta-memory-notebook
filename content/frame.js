// 채팅 iframe(frame.pingpong.ai) 안에서 실행된다.
// 1) 메시지마다 핀 버튼을 붙인다.
// 2) 패널이 보낸 기억 문장을 입력창에 넣는다.
// 3) 보낸 메시지를 세어, 자동 리마인드 차례면 다음 입력창에 기억을 미리 채운다.
const SEL = globalThis.ZETA_SEL;
let pinnedIds = new Set();

// 줄마다 마지막으로 글자가 바뀐 시각. 답장이 흘러나오는 중엔 핀을 막는다(중간까지만 저장되는 것 방지).
const changedAt = new WeakMap();
const SETTLE_MS = 1500;

// 확장을 새로고침하면 이미 열린 페이지의 스크립트는 확장과 연결이 끊긴다.
function send(msg, onResponse) {
  try {
    if (!chrome.runtime || !chrome.runtime.id) throw new Error('context invalidated');
    chrome.runtime.sendMessage(msg, onResponse);
    return true;
  } catch {
    return false;
  }
}

function flash(btn, label, title) {
  btn.textContent = label;
  btn.title = title;
  setTimeout(() => {
    btn.textContent = '📌';
    btn.title = '기억 수첩에 핀';
  }, 1500);
}

function toast(text) {
  document.querySelectorAll('.zmp-toast').forEach((old) => old.remove()); // 하나만 보이게
  const el = document.createElement('div');
  el.className = 'zmp-toast';
  el.textContent = text;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 3500);
}

// ---------- 핀 버튼 ----------
// 제타의 메시지 줄(row) 하나는 AI 한 턴 전체라서 말풍선·나레이션이 여러 개 들어 있다.
// 그래서 핀 단위는 본문 블록(.chat) 하나, 즉 말풍선 하나 또는 나레이션 하나로 한다.

function speakerOf(block, row) {
  const inRow = (sel) => {
    const el = block.closest(sel);
    return el && row.contains(el);
  };
  if (inRow(SEL.userBubble)) return 'user';
  if (inRow(SEL.characterBubble)) return 'character';
  return 'narration';
}

function readBlock(block, row) {
  const text = block.innerText.trim();
  const speaker = speakerOf(block, row);
  return { id: globalThis.ZetaCore.pinKey(speaker, text), messageKey: row.dataset.key, speaker, text };
}

// 버튼을 블록 바로 옆에 둔다. 유저 말풍선은 오른쪽 정렬이라 왼쪽에 둔다.
// 제타 내부 요소에 끼워 넣지 않고 줄(row)에 붙인 뒤 좌표로만 옮겨서, 제타 화면 구조를 건드리지 않는다.
const BUBBLE_PAD = 12; // 말풍선 안쪽 여백(px-3)
const GAP = 6;
function placeButton(row, btn) {
  const rowRect = row.getBoundingClientRect();
  const r = btn._block.getBoundingClientRect();
  if (btn._speaker === 'user') {
    btn.style.left = `${Math.max(0, r.left - rowRect.left - BUBBLE_PAD - GAP - btn.offsetWidth)}px`;
  } else if (btn._speaker === 'narration') {
    // 나레이션은 가로로 꽉 차서 오른쪽에 자리가 없다. 왼쪽 ≡ 아이콘 자리에 겹쳐 둔다.
    btn.style.left = `${Math.max(0, r.left - rowRect.left - btn.offsetWidth - 2)}px`;
  } else {
    btn.style.left = `${Math.min(r.right - rowRect.left + BUBBLE_PAD + GAP, rowRect.width - btn.offsetWidth)}px`;
  }
  btn.style.top = `${Math.max(0, r.top - rowRect.top - 4)}px`;
  btn.style.right = 'auto';
}

function pinThis(btn, pin, isPartial) {
  const ok = send({ type: 'toggle-pin', pin }, (res) => {
    applyState(res);
    if (!res) return;
    const on = res.pinnedIds.includes(pin.id);
    toast(on ? `${isPartial ? '그 줄을 ' : ''}수첩에 담았어요 · 이 방 핀 ${res.count}개` : `수첩에서 뺐어요 · 이 방 핀 ${res.count}개`);
  });
  if (!ok) {
    if (btn) flash(btn, '⟳', '확장이 업데이트됐어요. 페이지를 새로고침해 주세요');
    else toast('확장이 업데이트됐어요. 페이지를 새로고침해 주세요');
  }
}

function makeButton(row, block) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'zmp-pin';
  btn.title = '기억 수첩에 핀';
  btn.setAttribute('aria-label', '기억 수첩에 핀');
  btn.textContent = '📌';
  btn._block = block;
  btn._speaker = speakerOf(block, row);
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (Date.now() - (changedAt.get(row) || 0) < SETTLE_MS) {
      flash(btn, '⏳', '답장이 끝난 뒤에 핀할 수 있어요');
      return;
    }
    pinThis(btn, readBlock(block, row), false);
  });
  row.appendChild(btn);
  return btn;
}

// 줄 하나를 맞춘다: 사라진 블록의 버튼은 지우고, 새 블록엔 버튼을 붙이고, 위치를 다시 잡는다.
function syncRow(row) {
  const buttons = [...row.querySelectorAll(':scope > .zmp-pin')];
  buttons.filter((b) => !b._block.isConnected || !row.contains(b._block)).forEach((b) => b.remove());
  const blocks = [...row.querySelectorAll(SEL.messageText)].filter((b) => b.innerText.trim());
  for (const block of blocks) {
    const btn = buttons.find((b) => b._block === block) || makeButton(row, block);
    placeButton(row, btn);
  }
  if (!row._zmpHover) {
    row._zmpHover = true;
    row.addEventListener('mouseenter', () => syncRow(row)); // 글자가 늘어 말풍선이 커졌으면 위치를 다시 잡는다
  }
}

// ---------- 줄 단위 핀 ----------
// 제타 채팅 본문은 글자 선택(드래그)이 막혀 있다. 그래서 말풍선 안의 한 줄(<p>)에 마우스를 올리면
// 그 줄 옆에 작은 핀을 띄워 그 줄만 담게 한다. 줄이 하나뿐인 말풍선은 말풍선 핀과 같으므로 띄우지 않는다.

const lineBtn = document.createElement('button');
lineBtn.type = 'button';
lineBtn.className = 'zmp-line';
lineBtn.textContent = '📌 이 줄';
lineBtn.title = '이 줄만 기억 수첩에 핀';
lineBtn.hidden = true;
let linePin = null;
let hideTimer = null;

function lineAt(target) {
  const line = target.closest && target.closest(`${SEL.messageText} > ${SEL.messageLine}`);
  if (!line || !line.innerText.trim()) return null;
  const block = line.closest(SEL.messageText);
  const row = block.closest(SEL.messageRow);
  if (!row) return null;
  const lines = [...block.querySelectorAll(`:scope > ${SEL.messageLine}`)].filter((l) => l.innerText.trim());
  if (lines.length < 2) return null;
  return { line, block, row };
}

function showLineButton(found) {
  clearTimeout(hideTimer);
  const text = found.line.innerText.replace(/\s+/g, ' ').trim();
  const speaker = speakerOf(found.block, found.row);
  linePin = {
    id: globalThis.ZetaCore.pinKey(speaker, text),
    messageKey: found.row.dataset.key,
    speaker,
    text,
    partial: true,
  };
  linePin._row = found.row;
  lineBtn.classList.toggle('zmp-on', pinnedIds.has(linePin.id));
  // <p>는 말풍선 폭만큼 넓으므로, 글자가 실제로 끝나는 곳(마지막 줄의 끝) 옆에 둔다
  const range = document.createRange();
  range.selectNodeContents(found.line);
  const rects = range.getClientRects();
  const r = rects.length ? rects[rects.length - 1] : found.line.getBoundingClientRect();
  lineBtn.hidden = false;
  lineBtn.style.top = `${r.top + r.height / 2 - lineBtn.offsetHeight / 2}px`;
  lineBtn.style.left = `${Math.min(r.right + 6, window.innerWidth - lineBtn.offsetWidth - 4)}px`;
}

function hideLineButtonSoon() {
  clearTimeout(hideTimer);
  hideTimer = setTimeout(() => (lineBtn.hidden = true), 300); // 줄에서 버튼으로 옮겨 갈 시간을 준다
}

document.addEventListener('mouseover', (e) => {
  if (e.target === lineBtn) return clearTimeout(hideTimer);
  const found = lineAt(e.target);
  if (found) showLineButton(found);
  else if (!lineBtn.hidden) hideLineButtonSoon();
});
document.addEventListener('scroll', () => (lineBtn.hidden = true), true);
lineBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  if (!linePin) return;
  if (Date.now() - (changedAt.get(linePin._row) || 0) < SETTLE_MS) {
    toast('답장이 끝난 뒤에 핀할 수 있어요');
    return;
  }
  const { _row, ...pin } = linePin;
  pinThis(null, pin, true);
  lineBtn.hidden = true;
});
document.body.appendChild(lineBtn);

function paintPinned() {
  document.querySelectorAll(`${SEL.messageRow} > .zmp-pin`).forEach((btn) => {
    const row = btn.parentElement;
    const on = pinnedIds.has(readBlock(btn._block, row).id);
    btn.classList.toggle('zmp-on', on);
    btn.setAttribute('aria-pressed', String(on));
  });
}

function applyState(res) {
  if (!res || !res.pinnedIds) return;
  pinnedIds = new Set(res.pinnedIds);
  paintPinned();
}

function scan() {
  document.querySelectorAll(SEL.messageRow).forEach(syncRow);
  paintPinned();
}

function refreshState() {
  send({ type: 'get-state' }, applyState);
}

// ---------- 입력창 ----------

// React textarea는 value만 바꾸면 화면 상태에 반영되지 않는다.
// 네이티브 setter로 값을 넣고 input 이벤트를 보내 React가 변경을 알게 한다.
// 입력창 maxlength(제타는 5000)를 넘기면 넣지 않는다. 코드로 넣는 값은 maxlength가 막아 주지 않는다.
function insertIntoInput(text) {
  const input = document.querySelector(SEL.input);
  if (!input) return { ok: false, reason: 'no-input' };
  const total = text.length + input.value.length;
  if (input.maxLength > 0 && total > input.maxLength) {
    return { ok: false, reason: 'too-long', total, limit: input.maxLength };
  }
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
  setter.call(input, text + input.value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.focus();
  return { ok: true };
}

// ---------- 보낸 메시지 세기 (자동 리마인드) ----------
// 보내기 버튼 선택자에 기대지 않으려고, Enter나 클릭 직후 입력창이 비면 '보냈다'로 본다.

function onSent() {
  send({ type: 'sent' }, (res) => {
    if (!res || !res.due) return;
    const result = insertIntoInput(res.autoMemory);
    if (result.ok) toast(`자동 리마인드: ${res.sentCount}번째 메시지라 다음 입력창에 기억을 채워 뒀어요`);
  });
}

function watchSend(e) {
  const input = document.querySelector(SEL.input);
  if (!input) return;
  if (e.type === 'keydown' && (e.key !== 'Enter' || e.shiftKey || e.isComposing || e.keyCode === 229)) return;
  if (e.type === 'click' && e.target.closest('.zmp-pin')) return;
  const before = input.value.trim();
  if (!before) return;
  setTimeout(() => {
    const now = document.querySelector(SEL.input);
    if (now && now.value.trim() === '') onSent();
  }, 400);
}
document.addEventListener('keydown', watchSend, true);
document.addEventListener('click', watchSend, true);

// ---------- 패널·서비스 워커에서 오는 요청 ----------

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.type !== 'insert-memory') return;
  if (msg.source === 'shortcut' && !msg.text) {
    toast('🔁 켠 핀이 없어요. 패널에서 핀 옆 🔁을 눌러 골라 주세요');
    return sendResponse({ ok: false, reason: 'empty' });
  }
  const result = insertIntoInput(msg.text);
  if (msg.source === 'shortcut') {
    toast(result.ok ? '🔁 켠 핀을 입력창에 넣었어요' : result.reason === 'too-long' ? `글자 수 제한(${result.limit}자)을 넘어요` : '입력창을 찾지 못했어요');
  }
  sendResponse(result);
});

// 패널이나 다른 탭에서 핀이 바뀌면 이 화면의 핀 표시도 맞춘다.
chrome.storage.onChanged.addListener((changes) => {
  if (changes.pins) refreshState();
});

// ---------- 화면 변화 감시 ----------
// 새 메시지·가상 스크롤로 다시 그려진 줄에 버튼을 붙인다. 변화가 몰리면 한 번만 처리.
let timer = null;
const isOurs = (n) => n.nodeType === 1 && /\bzmp-(pin|toast|line)\b/.test(n.className);
new MutationObserver((records) => {
  const now = Date.now();
  for (const r of records) {
    if ([...r.addedNodes].some(isOurs) || [...r.removedNodes].some(isOurs) || isOurs(r.target)) continue;
    const el = r.target.nodeType === 1 ? r.target : r.target.parentElement;
    const row = el && el.closest(SEL.messageRow);
    if (row) changedAt.set(row, now);
  }
  clearTimeout(timer);
  timer = setTimeout(scan, 200);
}).observe(document.body, { childList: true, subtree: true, characterData: true });

scan();
refreshState();
