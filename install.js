// "Add to home screen": one-tap prompt where the browser allows it (Android / desktop Chrome),
// a step-by-step guide where it doesn't (iPhone Safari), "open in browser" inside in-app browsers.
const Install = (() => {
  const ua = navigator.userAgent;
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const ios = !/Android/i.test(ua) && (/iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
  const inApp = /MicroMessenger|QQ\/|Weibo|xhsdiscover|XiaoHongShu|DingTalk|Lark|AlipayClient/i.test(ua);
  const mobile = ios || /Android/i.test(ua);
  const canInstall = () => mobile && !standalone;
  let deferred = null;
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e; });
  addEventListener('appinstalled', () => { deferred = null; document.querySelector('.ibanner')?.remove(); });

  function guide() {
    if (inApp) return `<h2>先用浏览器打开</h2>
      <p class="muted">微信、小红书等 App 里没法添加到桌面。点右上角 <b>···</b>，选「在浏览器打开」${ios ? '（Safari）' : ''}，再点一次「添加到桌面」。</p>`;
    if (ios) return `<h2>添加到主屏幕</h2><p class="muted">iPhone 需要手动加一次，三步：</p>
      <ol class="steps">
        <li><i>${ic('share')}</i><div>点 Safari 的<b>分享</b>按钮<small>新版 iOS 在地址栏旁的 <b>···</b> 菜单里</small></div></li>
        <li><i>${ic('plussq')}</i><div>往下找到<b>添加到主屏幕</b></div></li>
        <li><i>${ic('check')}</i><div>点<b>添加</b><small>有「作为 Web App 打开」的开关就保持打开</small></div></li>
      </ol>
      <p class="muted small">之后从桌面图标打开：没有地址栏，看剧可以全屏。第一次打开要重新登录一次。</p>
      <button class="btn primary wide" data-close>知道了</button>`;
    return `<h2>添加到桌面</h2><p class="muted">打开浏览器菜单（右上角 ⋮ 或 ···），选「添加到主屏幕」或「安装应用」。</p>
      <button class="btn primary wide" data-close>知道了</button>`;
  }
  async function open() {
    if (deferred && !inApp) {
      deferred.prompt();
      await deferred.userChoice.catch(() => {});
      deferred = null;
      return;
    }
    Auth.modal(guide());
  }

  // library page: a dismissible reminder for phone users not yet on the home screen
  function banner() {
    const nav = document.querySelector('.lib .nav');
    if (!nav || !canInstall()) return;
    try { if (localStorage.getItem('ec_noinstall')) return; } catch {}
    const b = document.createElement('div');
    b.className = 'banner ibanner';
    b.innerHTML = `${ic('download')}<span>添加到桌面，像 App 一样全屏看剧</span><button data-b="go">添加</button><button data-b="no" class="muted">不再提醒</button>`;
    b.onclick = e => {
      const x = e.target.closest('[data-b]');
      if (!x) return;
      if (x.dataset.b === 'go') open();
      else { try { localStorage.setItem('ec_noinstall', '1'); } catch {} b.remove(); }
    };
    document.querySelectorAll('.lib > .banner').forEach(x => x.remove());   // one banner at a time; phone reminder waits
    nav.after(b);
  }
  // after Auth has mounted its own banner (it also waits for DOMContentLoaded)
  Auth.ready.then(() => setTimeout(banner, 0));
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});

  return { open, canInstall, ios, standalone };
})();
