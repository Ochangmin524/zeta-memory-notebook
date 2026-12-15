// 제타 페이지(zeta-ai.io)에서 실행된다.
// iframe이 보낸 진단 결과를 <html data-zeta-probe>에 적어 둔다.
window.addEventListener('message', (e) => {
  if (e.origin !== 'https://frame.pingpong.ai') return;
  if (!e.data || e.data.type !== 'zeta-probe') return;
  document.documentElement.dataset.zetaProbe = JSON.stringify(e.data.dump);
  console.log('[zeta-probe] received', e.data.dump);
});
console.log('[zeta-probe] top loaded');
