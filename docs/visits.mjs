// Count a page visit only. The counter never sees the address, URL or results.
export function countVisit(win,privacy) {
  const {document,navigator}=win;
  if(win.location.origin!=='https://seattle.bariskasikci.org' || navigator.webdriver || privacy.checked) return;
  function schedule() {
    if(document.hidden) {
      document.addEventListener('visibilitychange',schedule,{once:true});
      return;
    }
    function send() {
      if(privacy.checked || navigator.globalPrivacyControl || navigator.doNotTrack==='1') return;
      if(document.hidden) return schedule();
      // Cross-origin no-cors requests require the default redirect mode.
      win.fetch('https://seattlescout.goatcounter.com/count?p=/',{
        mode:'no-cors',credentials:'omit',referrerPolicy:'no-referrer',
        priority:'low',cache:'no-store',
      }).catch(()=>{});
    }
    if(win.requestIdleCallback) win.requestIdleCallback(send);
    else win.setTimeout(send,1000);
  }
  win.addEventListener('load',schedule,{once:true});
}
