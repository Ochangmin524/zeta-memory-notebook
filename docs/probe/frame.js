// 채팅 iframe(frame.pingpong.ai) 안에서 실행된다.
// DOM 구조를 요약해 부모(zeta-ai.io)로 보낸다. 화면은 건드리지 않는다.

function describe(el) {
  if (!el || !el.tagName) return null;
  const attrs = [...el.attributes]
    .filter((a) => a.name !== 'class' && a.name !== 'style')
    .map((a) => `${a.name}=${a.value.slice(0, 40)}`);
  return `${el.tagName.toLowerCase()} .${String(el.className).slice(0, 80)} [${attrs.join(' ')}]`;
}

function ancestors(el, depth = 8) {
  const chain = [];
  for (let n = el; n && n !== document.body && chain.length < depth; n = n.parentElement) {
    chain.push(describe(n));
  }
  return chain;
}

function probe() {
  const inputs = [...document.querySelectorAll('textarea, input, [contenteditable]')].map((e) => ({
    el: describe(e),
    placeholder: e.getAttribute('placeholder'),
    chain: ancestors(e, 4),
  }));

  const scrollers = [...document.querySelectorAll('*')]
    .filter((e) => /(auto|scroll)/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 10)
    .map((e) => ({
      el: describe(e),
      scrollTop: Math.round(e.scrollTop),
      scrollHeight: e.scrollHeight,
      clientHeight: e.clientHeight,
      childCount: e.children.length,
    }));

  // 글자가 들어 있는 맨 안쪽 요소 몇 개와 그 조상 경로 (대사 요소 후보)
  const textLeaves = [...document.querySelectorAll('body *')]
    .filter((e) => e.children.length === 0 && e.textContent.trim().length >= 4)
    .slice(-6)
    .map((e) => ({ text: e.textContent.trim().slice(0, 30), chain: ancestors(e) }));

  return {
    url: location.origin + location.pathname,
    at: new Date().toISOString(),
    totalElements: document.querySelectorAll('*').length,
    inputs,
    scrollers,
    textLeaves,
  };
}

function report() {
  window.top.postMessage({ type: 'zeta-probe', dump: probe() }, 'https://zeta-ai.io');
}

// 부모 페이지가 다시 요청하면 새로 보낸다.
window.addEventListener('message', (e) => {
  if (e.data && e.data.type === 'zeta-probe-run') report();
});

setTimeout(report, 3000);
console.log('[zeta-probe] frame loaded', location.origin);
