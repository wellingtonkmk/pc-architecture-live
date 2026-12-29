// Honest browser-exposed device capability detection (Windows, Linux, macOS, iPhone, Android).
// Never fabricates OS-private telemetry (CPU %, temps, clocks, VRAM usage, or process lists).

export function detectOsFamily() {
  const ua = (navigator.userAgent || '').toLowerCase();
  const plat = ((navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || '').toLowerCase();
  if (/iphone|ipad|ipod/.test(ua) || (plat.includes('mac') && navigator.maxTouchPoints > 1)) return 'ios';
  if (/android/.test(ua)) return 'android';
  if (plat.includes('win') || ua.includes('windows')) return 'windows';
  if (plat.includes('linux') || ua.includes('linux')) return 'linux';
  if (plat.includes('mac') || ua.includes('mac os')) return 'macos';
  return 'other';
}

export function detectGpuRenderer() {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl') || c.getContext('experimental-webgl');
    if (!gl) return null;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const raw = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    if (!raw) return null;
    const cleaned = String(raw).replace(/^ANGLE \((?:[^,]+,\s*)?/i, '').replace(/\s*\([^)]*OpenGL[^)]*\)$/i, '').replace(/\s*Direct3D.*$/i, '').replace(/\)$/, '').trim();
    return (cleaned || String(raw)).slice(0, 48);
  } catch {
    return null;
  }
}

export function measureRefreshHz(samples = 24) {
  return new Promise(resolve => {
    if (typeof requestAnimationFrame !== 'function') { resolve(null); return; }
    let count = 0;
    let start = 0;
    function step(ts) {
      if (!start) start = ts;
      count++;
      if (count >= samples) {
        const elapsed = ts - start;
        if (elapsed > 20) {
          const hz = ((count - 1) * 1000) / elapsed;
          // Snap close to standard panel rates when very near
          const std = [60, 75, 90, 120, 144, 165, 240];
          const near = std.find(s => Math.abs(hz - s) <= 4);
          resolve(near || Math.round(hz));
        } else {
          resolve(null);
        }
        return;
      }
      requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  });
}

export async function detectBrowserDevice() {
  const os = detectOsFamily();
  const isMobile = os === 'ios' || os === 'android';
  const osLabels = {
    windows: 'Windows PC',
    linux: 'Linux PC',
    macos: 'macOS',
    ios: 'iPhone / iPad (iOS)',
    android: 'Android',
    other: 'Browser',
  };
  const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  let battery = null;
  if (typeof navigator.getBattery === 'function') {
    try {
      const b = await navigator.getBattery();
      battery = { pct: Math.round(b.level * 100), charging: !!b.charging };
    } catch {}
  }

  return {
    os,
    osLabel: osLabels[os] || 'Browser',
    isMobile,
    cores: navigator.hardwareConcurrency || null,
    approxRamGb: navigator.deviceMemory || null,
    gpuRenderer: detectGpuRenderer(),
    screen: `${window.screen.width}×${window.screen.height} (${(window.devicePixelRatio || 1).toFixed(1)}×)`,
    touch: navigator.maxTouchPoints > 0,
    network: conn && conn.effectiveType ? `${conn.effectiveType.toUpperCase()}${conn.downlink ? ` · ~${conn.downlink} Mb/s` : ''}` : null,
    battery,
    hz: null,
  };
}
