/** 挂载全局 CRT 滤镜层；URL 加 `?crt=0` 可关闭（便于截图/对比） */
export function mountCrtOverlay(): void {
  if (new URLSearchParams(window.location.search).get('crt') === '0') return;
  if (document.querySelector('.crt-overlay')) return;
  const el = document.createElement('div');
  el.className = 'crt-overlay';
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = '<div class="crt-light"></div><div class="crt-scan"></div><div class="crt-roll"></div><div class="crt-vignette"></div>';
  document.body.appendChild(el);
}
