// 서비스 워커. 핀과 설정의 저장을 한곳에서 맡고, 아이콘 배지와 단축키를 처리한다.
// iframe 안 스크립트는 자기가 어느 방인지 모르므로, 보낸 탭의 주소(sender.tab.url)로 방을 정한다.
//
// storage.local
//   pins:   핀 배열 (lib/core.js 위쪽 주석 참고)
//   remind: { [roomId]: { enabled, every } }  자동 리마인드 설정
//   sent:   { [roomId]: number }               이 확장이 본 '보낸 메시지' 수
//   format: 'block' | 'ooc' | 'list'           기억 문장 형식 (모든 방 공통)
importScripts('lib/core.js');
const {
  roomIdFromUrl,
  togglePin,
  removePin,
  restorePin,
  updatePin,
  importPins,
  pinsForRoom,
  formatMemory,
  shouldRemind,
  DEFAULT_REMIND,
  DEFAULT_FORMAT,
} = globalThis.ZetaCore;

chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
chrome.action.setBadgeBackgroundColor({ color: '#7c3aed' });

async function load() {
  const s = await chrome.storage.local.get(['pins', 'remind', 'sent', 'format']);
  return { pins: s.pins || [], remind: s.remind || {}, sent: s.sent || {}, format: s.format || DEFAULT_FORMAT };
}

// 빠르게 여러 번 눌러도 저장이 꼬이지 않게 읽기-쓰기를 순서대로 처리한다.
let queue = Promise.resolve();
function update(fn) {
  queue = queue.then(async () => {
    const state = await load();
    const changes = fn(state);
    if (changes) await chrome.storage.local.set(changes);
    return { ...state, ...changes };
  });
  return queue;
}

// iframe 스크립트가 쓰는 방 상태
function roomState({ pins, remind, format }, roomId) {
  const roomPins = pinsForRoom(pins, roomId);
  return {
    pinnedIds: roomPins.map((p) => p.id),
    count: roomPins.length,
    remind: { ...DEFAULT_REMIND, ...remind[roomId] },
    autoMemory: formatMemory(roomPins.filter((p) => p.auto), format),
  };
}

// ---------- 아이콘 배지: 이 탭에서 보고 있는 방의 핀 수 ----------

async function refreshBadge(tabId, url) {
  const roomId = roomIdFromUrl(url);
  const count = roomId ? pinsForRoom((await load()).pins, roomId).length : 0;
  chrome.action.setBadgeText({ tabId, text: count ? String(count) : '' }).catch(() => {}); // 탭이 닫혔으면 무시
}

chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
  if (info.url || info.status === 'complete') refreshBadge(tabId, tab.url);
});
chrome.storage.onChanged.addListener(async (changes) => {
  if (!changes.pins) return;
  const tabs = await chrome.tabs.query({ url: 'https://zeta-ai.io/*' });
  tabs.forEach((t) => refreshBadge(t.id, t.url));
});

// ---------- 단축키 (manifest의 commands) ----------
// _execute_action(패널 열기)은 크롬이 처리한다. 여기서는 '🔁 켠 핀 넣기'만 처리한다.

chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command !== 'insert-auto-pins' || !tab) return;
  const roomId = roomIdFromUrl(tab.url);
  if (!roomId) return;
  const { autoMemory } = roomState(await load(), roomId);
  chrome.tabs.sendMessage(tab.id, { type: 'insert-memory', text: autoMemory, source: 'shortcut' }).catch(() => {});
});

// ---------- 메시지 ----------

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  // 전역 설정
  if (msg.type === 'set-format') {
    update(() => ({ format: msg.format })).then(() => sendResponse({ ok: true }));
    return true;
  }

  // 패널은 탭이 아니므로 roomId를 직접 보낸다. iframe 스크립트는 탭 주소로 정한다.
  const roomId = msg.roomId || roomIdFromUrl(sender.tab && sender.tab.url);
  if (!roomId) return;

  // ----- 패널에서 오는 변경 -----
  if (msg.type === 'update-pin') {
    update(({ pins }) => ({ pins: updatePin(pins, roomId, msg.id, msg.patch) })).then(() => sendResponse({ ok: true }));
    return true;
  }
  if (msg.type === 'remove-pin') {
    update(({ pins }) => ({ pins: removePin(pins, roomId, msg.id) })).then(() => sendResponse({ ok: true }));
    return true;
  }
  if (msg.type === 'restore-pin') {
    update(({ pins }) => ({ pins: restorePin(pins, msg.pin) })).then(() => sendResponse({ ok: true }));
    return true;
  }
  if (msg.type === 'import-pins') {
    let result;
    update(({ pins }) => {
      result = importPins(pins, roomId, msg.pins, Date.now());
      return { pins: result.pins };
    }).then(() => sendResponse({ added: result.added, skipped: result.skipped }));
    return true;
  }
  if (msg.type === 'set-remind') {
    update(({ remind }) => ({ remind: { ...remind, [roomId]: msg.remind } })).then(() => sendResponse({ ok: true }));
    return true;
  }

  // ----- iframe 스크립트에서 오는 요청 -----
  if (msg.type === 'toggle-pin') {
    const pin = { ...msg.pin, roomId, pinnedAt: Date.now() };
    update(({ pins }) => ({ pins: togglePin(pins, pin) })).then((s) => sendResponse(roomState(s, roomId)));
    return true; // 비동기 응답
  }

  if (msg.type === 'get-state') {
    load().then((s) => sendResponse(roomState(s, roomId)));
    return true;
  }

  // 사용자가 메시지를 하나 보냈다. 수를 세고, 자동 리마인드 차례인지 알려 준다.
  if (msg.type === 'sent') {
    update(({ sent }) => ({ sent: { ...sent, [roomId]: (sent[roomId] || 0) + 1 } })).then((s) => {
      const state = roomState(s, roomId);
      const count = s.sent[roomId];
      sendResponse({ ...state, sentCount: count, due: shouldRemind(count, state.remind) && !!state.autoMemory });
    });
    return true;
  }
});
