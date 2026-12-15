const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../lib/core.js');

const ROOM = 'd19def3d-b812-445e-afe3-aa9e383ef074';
const pin = (id, speaker, text, pinnedAt, roomId = ROOM) => ({ id, roomId, speaker, text, pinnedAt });

test('roomIdFromUrl: 채팅방 주소에서 방 id를 꺼낸다', () => {
  assert.equal(core.roomIdFromUrl(`https://zeta-ai.io/ko/rooms/${ROOM}`), ROOM);
  assert.equal(core.roomIdFromUrl(`https://zeta-ai.io/ja/rooms/${ROOM}?x=1`), ROOM);
});

test('roomIdFromUrl: 채팅방이 아니면 null', () => {
  assert.equal(core.roomIdFromUrl('https://zeta-ai.io/ko/plots/4b997cc5-70b6-4f1f-be91-93178aa63d37/profile'), null);
  assert.equal(core.roomIdFromUrl('https://zeta-ai.io/ko/rooms'), null);
  assert.equal(core.roomIdFromUrl(undefined), null);
});

test('pinKey: 같은 화자·본문이면 공백 차이와 상관없이 같은 값', () => {
  const a = core.pinKey('character', '야 Guest~!');
  assert.equal(a, core.pinKey('character', '  야   Guest~!\n'));
  assert.notEqual(a, core.pinKey('user', '야 Guest~!'));
  assert.notEqual(a, core.pinKey('character', '야 Guest~?'));
});

test('togglePin: 없으면 넣고 있으면 뺀다', () => {
  const a = pin('message-MESSAGE-8202667657684-H11m', 'character', '야 Guest~!', 1);
  const once = core.togglePin([], a);
  assert.equal(once.length, 1);
  const twice = core.togglePin(once, a);
  assert.equal(twice.length, 0);
});

test('togglePin: 다른 방의 같은 id는 별개로 본다', () => {
  const a = pin('m1', 'user', 'x', 1);
  const b = pin('m1', 'user', 'x', 2, 'other-room');
  assert.equal(core.togglePin([a], b).length, 2);
});

test('pinsForRoom: 해당 방만, 꽂은 순서대로', () => {
  const pins = [pin('m2', 'user', 'b', 20), pin('m9', 'user', 'z', 5, 'other'), pin('m1', 'character', 'a', 10)];
  assert.deepEqual(core.pinsForRoom(pins, ROOM).map((p) => p.id), ['m1', 'm2']);
});

test('formatMemory: 화자 이름을 붙이고 줄바꿈을 한 줄로 편다', () => {
  const text = core.formatMemory([
    pin('m1', 'character', '야 Guest~!', 1),
    pin('m2', 'narration', '그렇게 5분뒤 Guest은\n약속장소에 도착했다', 2),
    pin('m3', 'user', 'ㅈㄴ 가지가지하네 어디라고?', 3),
  ]);
  assert.equal(
    text,
    '[기억]\n캐릭터: 야 Guest~!\n상황: 그렇게 5분뒤 Guest은 약속장소에 도착했다\n나: ㅈㄴ 가지가지하네 어디라고?\n[/기억]\n'
  );
});

test('formatMemory: 핀이 없으면 빈 문자열', () => {
  assert.equal(core.formatMemory([]), '');
});

test('formatMemory: 다듬은 문장(note)과 태그를 쓴다', () => {
  const p = { ...pin('m1', 'character', '파랗게 물든 단발 끝을 손가락으로 탁탁 튕기며 ... 다시. 제대로 쳐.', 1), note: '내 점수 8점에 삐짐', tag: '관계' };
  assert.equal(core.formatMemory([p]), '[기억]\n캐릭터(관계): 내 점수 8점에 삐짐\n[/기억]\n');
});

test('formatMemory: 형식별 출력 (ooc, list, 모르는 값은 block)', () => {
  const pins = [{ ...pin('m1', 'character', '내일 바다 가자', 1), tag: '약속' }, pin('m2', 'user', '좋아', 2)];
  assert.equal(core.formatMemory(pins, 'ooc'), '(OOC: 아래 내용을 기억하고 이어가 줘. 캐릭터(약속): 내일 바다 가자 / 나: 좋아)\n');
  assert.equal(core.formatMemory(pins, 'list'), '- 캐릭터(약속): 내일 바다 가자\n- 나: 좋아\n');
  assert.equal(core.formatMemory(pins, 'unknown'), core.formatMemory(pins, 'block'));
  assert.equal(core.formatMemory([], 'ooc'), '');
});

test('restorePin: 지운 핀을 그대로(같은 pinnedAt) 되돌리고, 있으면 중복으로 넣지 않는다', () => {
  const a = { ...pin('m1', 'user', 'a', 10), note: '다듬음' };
  const removed = core.removePin([a], ROOM, 'm1');
  const back = core.restorePin(removed, a);
  assert.deepEqual(back, [a]);
  assert.equal(core.restorePin(back, a).length, 1);
});

test('updatePin: 해당 핀만 바꾸고, 빈 값이면 필드를 지운다', () => {
  const pins = [pin('m1', 'user', 'a', 1), pin('m2', 'user', 'b', 2)];
  const edited = core.updatePin(pins, ROOM, 'm1', { note: '짧게', tag: '약속' });
  assert.equal(edited[0].note, '짧게');
  assert.equal(edited[0].tag, '약속');
  assert.equal(edited[1].note, undefined);
  assert.equal(pins[0].note, undefined, '원본 배열은 그대로');

  const cleared = core.updatePin(edited, ROOM, 'm1', { note: '', tag: null });
  assert.equal('note' in cleared[0], false);
  assert.equal('tag' in cleared[0], false);
});

test('pinsForRoom: 태그로 거른다', () => {
  const pins = [{ ...pin('m1', 'user', 'a', 1), tag: '약속' }, pin('m2', 'user', 'b', 2)];
  assert.deepEqual(core.pinsForRoom(pins, ROOM, '약속').map((p) => p.id), ['m1']);
  assert.equal(core.pinsForRoom(pins, ROOM, '').length, 2);
});

test('exportText: 제목, 개수, 다듬은 문장과 원문을 남긴다', () => {
  const pins = [{ ...pin('m1', 'character', '원래 긴 대사', 1), note: '짧은 대사', tag: '약속' }, pin('m2', 'narration', '상황 설명', 2)];
  const text = core.exportText(pins, '여사친이 여자로 느껴진다', '2026-12-15 20:00');
  assert.equal(
    text,
    '제타 기억 수첩 — 여사친이 여자로 느껴진다\n내보낸 때: 2026-12-15 20:00\n핀 2개\n\n' +
      '1. [캐릭터 · 약속] 짧은 대사\n   원문: 원래 긴 대사\n2. [상황] 상황 설명\n'
  );
});

test('shouldRemind: 켜져 있고 보낸 수가 every의 배수일 때만', () => {
  const on = { enabled: true, every: 3 };
  assert.deepEqual([1, 2, 3, 4, 5, 6].map((n) => core.shouldRemind(n, on)), [false, false, true, false, false, true]);
  assert.equal(core.shouldRemind(3, { enabled: false, every: 3 }), false);
  assert.equal(core.shouldRemind(0, on), false);
  assert.equal(core.shouldRemind(5, { enabled: true }), true, 'every 기본값 5');
});

test('exportText → parseExport: 다시 읽으면 같은 핀이 나온다', () => {
  const pins = [
    { ...pin('m1', 'character', '원래 긴\n대사', 1), note: '짧은 대사', tag: '약속', auto: true },
    { ...pin('m2', 'user', '나는 고양이를 키워', 2), partial: true },
    pin('m3', 'narration', '비가 온다', 3),
  ];
  const back = core.parseExport(core.exportText(pins, '제목', '지금'));
  assert.deepEqual(back, [
    { id: core.pinKey('character', '원래 긴 대사'), speaker: 'character', text: '원래 긴 대사', note: '짧은 대사', tag: '약속', auto: true },
    { id: core.pinKey('user', '나는 고양이를 키워'), speaker: 'user', text: '나는 고양이를 키워', partial: true },
    { id: core.pinKey('narration', '비가 온다'), speaker: 'narration', text: '비가 온다' },
  ]);
  assert.equal(back[0].id, core.pinKey('character', '원래 긴\n대사'), '줄바꿈이 달라도 같은 핀으로 본다');
  assert.deepEqual(core.parseExport('아무 텍스트\n1) 형식 아님'), []);
});

test('importPins: 이미 있는 핀과 파일 안 중복은 건너뛴다', () => {
  const have = [{ id: 'a', roomId: ROOM, speaker: 'user', text: 'x', pinnedAt: 1 }];
  const incoming = [
    { id: 'a', speaker: 'user', text: 'x' },
    { id: 'b', speaker: 'user', text: 'y' },
    { id: 'b', speaker: 'user', text: 'y' },
  ];
  const r = core.importPins(have, ROOM, incoming, 100);
  assert.equal(r.added, 1);
  assert.equal(r.skipped, 2);
  assert.deepEqual(r.pins[1], { id: 'b', speaker: 'user', text: 'y', roomId: ROOM, pinnedAt: 100 });
});
