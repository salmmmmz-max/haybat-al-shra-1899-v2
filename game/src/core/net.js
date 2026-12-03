/** The static preview runs offline. An enabled production build can attach an anonymous counter after loading. */
export function createNet(G) {
  const net = { status: 'offline', checkpoint() {}, flag() {}, complete() {} };
  if (navigator.globalPrivacyControl === true) {
    import('../systems/count-preference.js').catch(() => {});
  } else if (typeof __COUNTS__ !== 'undefined' && __COUNTS__ && __COUNT_HOSTS__.includes(location.host)) {
    const off = G.events.on('state:mode', ({mode}) => {
      if (mode !== 'title' && !G.sys.world) return;
      off();
      import('../systems/telemetry.js').then(m => m.startCounts(G)).catch(() => {});
    });
  }
  return net;
}
