// 핀 데이터를 다루는 순수 함수 모음. DOM과 chrome API를 쓰지 않아 Node에서 바로 테스트한다.
// 확장(iframe 스크립트, 패널, 서비스 워커)에서는 <script>/importScripts로 읽어 globalThis.ZetaCore로 쓴다.
//
// 핀 하나: { id, roomId, speaker, text, pinnedAt, messageKey?, note?, tag?, auto? }
//   text: 원문, note: 사용자가 다듬은 문장(있으면 이걸 넣는다), tag: TAGS 중 하나, auto: 자동 리마인드 대상

(function (root) {
  const SPEAKER_LABEL = { character: '캐릭터', user: '나', narration: '상황' };
  const TAGS = ['약속', '관계', '설정', '사건'];
  const DEFAULT_REMIND = { enabled: false, every: 5 };

  // https://zeta-ai.io/ko/rooms/{roomId} → roomId, 채팅방이 아니면 null
  function roomIdFromUrl(url) {
    const m = /^https:\/\/zeta-ai\.io\/[a-z-]+\/rooms\/([0-9a-f-]{36})/i.exec(url || '');
    return m ? m[1] : null;
  }

  // 핀 식별자. 제타의 data-key는 막 도착한 답장에서 local-reply-1 같은 임시값이고
  // 새로고침하면 message-MESSAGE-…로 바뀌므로, 화자와 본문으로 만든다(같은 방에서 똑같은 대사는 하나로 본다).
  function pinKey(speaker, text) {
    const s = `${speaker}|${String(text).replace(/\s+/g, ' ').trim()}`;
    let h = 5381;
    for (let i = 0; i < s.length; i++) h = (h * 33 + s.charCodeAt(i)) >>> 0;
    return `p${h.toString(36)}-${s.length}`;
  }

  const same = (p, roomId, id) => p.roomId === roomId && p.id === id;

  // 같은 방의 같은 메시지가 있으면 빼고, 없으면 넣는다. 원본 배열은 바꾸지 않는다.
  function togglePin(pins, pin) {
    if (pins.some((p) => same(p, pin.roomId, pin.id))) return removePin(pins, pin.roomId, pin.id);
    return [...pins, pin];
  }

  function removePin(pins, roomId, id) {
    return pins.filter((p) => !same(p, roomId, id));
  }

  // note, tag, auto 같은 필드를 바꾼다. 값이 빈 문자열·null이면 그 필드를 지운다.
  function updatePin(pins, roomId, id, patch) {
    return pins.map((p) => {
      if (!same(p, roomId, id)) return p;
      const next = { ...p, ...patch };
      for (const k of Object.keys(patch)) if (patch[k] === '' || patch[k] == null) delete next[k];
      return next;
    });
  }

  // 한 방의 핀을 꽂은 순서대로. tag를 주면 그 태그만.
  function pinsForRoom(pins, roomId, tag) {
    return pins
      .filter((p) => p.roomId === roomId && (!tag || p.tag === tag))
      .sort((a, b) => a.pinnedAt - b.pinnedAt);
  }

  // 입력창에 넣을 때 쓰는 문장: 다듬은 문장이 있으면 그것, 없으면 원문
  function memoryOf(pin) {
    return (pin.note || pin.text).replace(/\s+/g, ' ').trim();
  }

  // 입력창에 넣는 기억 문장의 형식. 패널 설정에서 고른다.
  const FORMATS = {
    block: '[기억] … [/기억]',
    ooc: '(OOC: …)',
    list: '- 목록만',
  };
  const DEFAULT_FORMAT = 'block';

  // 입력창에 넣을 문장. 끝에 줄바꿈을 붙여 사용자가 바로 이어 쓰게 한다.
  //   block: [기억]\n캐릭터(약속): 내일 바다 가자\n[/기억]\n
  //   ooc:   (OOC: 아래 내용을 기억하고 이어가 줘. 캐릭터(약속): 내일 바다 가자 / 나: …)\n
  //   list:  - 캐릭터(약속): 내일 바다 가자\n- 나: …\n
  function formatMemory(pins, format = DEFAULT_FORMAT) {
    if (pins.length === 0) return '';
    const lines = pins.map((p) => {
      const who = SPEAKER_LABEL[p.speaker] || '기타';
      return `${who}${p.tag ? `(${p.tag})` : ''}: ${memoryOf(p)}`;
    });
    if (format === 'ooc') return `(OOC: 아래 내용을 기억하고 이어가 줘. ${lines.join(' / ')})\n`;
    if (format === 'list') return `${lines.map((l) => `- ${l}`).join('\n')}\n`;
    return `[기억]\n${lines.join('\n')}\n[/기억]\n`;
  }

  // 지운 핀을 되돌린다. 이미 있으면 그대로.
  function restorePin(pins, pin) {
    return pins.some((p) => same(p, pin.roomId, pin.id)) ? pins : [...pins, pin];
  }

  // 내보내기용 텍스트. 다듬은 문장과 원문을 둘 다 남기고, 다시 불러올 수 있게 표시도 남긴다.
  // 한 핀 = "1. [캐릭터 · 약속 · 자동] 기억 문장" + (다듬었으면) "   원문: 원래 문장"
  function exportText(pins, title, exportedAt) {
    const head = `제타 기억 수첩 — ${title || '제목 없음'}\n내보낸 때: ${exportedAt}\n핀 ${pins.length}개\n`;
    const body = pins.map((p, i) => {
      const marks = [SPEAKER_LABEL[p.speaker] || '기타', p.tag, p.auto && '자동', p.partial && '한 줄'].filter(Boolean);
      const lines = [`${i + 1}. [${marks.join(' · ')}] ${memoryOf(p)}`];
      if (p.note) lines.push(`   원문: ${p.text.replace(/\s+/g, ' ').trim()}`);
      return lines.join('\n');
    });
    return `${head}\n${body.join('\n')}\n`;
  }

  // exportText로 만든 텍스트를 다시 핀으로 읽는다. 형식에 안 맞는 줄은 건너뛴다.
  function parseExport(text) {
    const speakerOf = Object.fromEntries(Object.entries(SPEAKER_LABEL).map(([k, v]) => [v, k]));
    const pins = [];
    for (const line of String(text).split(/\r?\n/)) {
      const item = line.match(/^\d+\. \[([^\]]+)\] (.+)$/);
      const orig = line.match(/^ {3}원문: (.+)$/);
      if (item) {
        const [label, ...marks] = item[1].split(' · ');
        const pin = { speaker: speakerOf[label] || 'narration', text: item[2].trim() };
        for (const m of marks) {
          if (TAGS.includes(m)) pin.tag = m;
          else if (m === '자동') pin.auto = true;
          else if (m === '한 줄') pin.partial = true;
        }
        pins.push(pin);
      } else if (orig && pins.length) {
        const last = pins[pins.length - 1];
        last.note = last.text;
        last.text = orig[1].trim();
      }
    }
    return pins.map((p) => ({ id: pinKey(p.speaker, p.text), ...p }));
  }

  // 불러온 핀을 방에 더한다. 이미 있는 핀(같은 id)은 건너뛴다.
  function importPins(pins, roomId, incoming, now) {
    const fresh = incoming
      .filter((p, i) => !pins.some((q) => same(q, roomId, p.id)) && incoming.findIndex((q) => q.id === p.id) === i)
      .map((p, i) => ({ ...p, roomId, pinnedAt: now + i }));
    return { pins: [...pins, ...fresh], added: fresh.length, skipped: incoming.length - fresh.length };
  }

  // 보낸 메시지 수(count)가 every의 배수가 될 때 자동 리마인드
  function shouldRemind(count, remind) {
    const r = { ...DEFAULT_REMIND, ...remind };
    return r.enabled && r.every > 0 && count > 0 && count % r.every === 0;
  }

  const ZetaCore = {
    SPEAKER_LABEL,
    TAGS,
    DEFAULT_REMIND,
    FORMATS,
    DEFAULT_FORMAT,
    restorePin,
    roomIdFromUrl,
    pinKey,
    togglePin,
    removePin,
    updatePin,
    pinsForRoom,
    memoryOf,
    formatMemory,
    exportText,
    parseExport,
    importPins,
    shouldRemind,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = ZetaCore;
  else root.ZetaCore = ZetaCore;
})(typeof globalThis !== 'undefined' ? globalThis : this);
