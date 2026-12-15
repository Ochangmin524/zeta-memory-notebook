// 제타 페이지(zeta-ai.io)에서 실행된다. 패널에 보여 줄 플롯 제목만 읽어 준다.
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.type !== 'get-plot-title') return;
  const el = document.querySelector(globalThis.ZETA_SEL.plotTitle);
  sendResponse({ title: el ? el.innerText.trim() : '' });
});
