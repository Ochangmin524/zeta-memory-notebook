// 제타 화면에 의존하는 선택자를 모두 여기에 둔다. 제타 화면이 바뀌면 이 파일만 고친다.
// 2026-12-15 확인. 디자인용 클래스보다 role, aria, data-* 속성을 우선한다.
globalThis.ZETA_SEL = {
  // 채팅 iframe(frame.pingpong.ai) 안
  messageList: '[role="log"][aria-label="Chat messages"]',
  // 가상 스크롤의 한 줄. data-key가 메시지 id.
  // 새로고침 후엔 message-MESSAGE-…지만 실시간으로 막 온 답장은 다른 형식이라 접두사로 거르지 않는다.
  messageRow: '[role="log"] [data-index][data-key]',
  messageText: '.chat', // 대사·나레이션 본문 블록(말풍선 하나, 나레이션 하나)
  messageLine: 'p', // 블록 안의 한 줄(대사 한 줄, 지문 한 줄). messageText의 바로 아래 자식
  userBubble: '.self-end', // 오른쪽 말풍선 = 유저
  characterBubble: '.self-start', // 왼쪽 말풍선 = 캐릭터. 둘 다 없으면 나레이션
  input: 'textarea[name="message"]',

  // 제타 페이지(zeta-ai.io)
  plotTitle: '[data-testid="chat-header-profile"]',
};
