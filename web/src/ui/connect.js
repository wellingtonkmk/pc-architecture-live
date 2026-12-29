import { dom } from '../dom.js';
import { esc } from '../helpers.js';

const RELEASES_URL = 'https://github.com/wellingtonkmk/pc-architecture-live/releases';
const REPO_URL = 'https://github.com/wellingtonkmk/pc-architecture-live';

let currentDevice = null;

export function renderDevicePanel(info) {
  currentDevice = info;
  if (!dom.deviceSpecsGrid || !info) return;
  const rows = [
    ['Device', info.osLabel],
    ['Logical Cores', info.cores ? `${info.cores} threads` : 'Hidden'],
    ['Approx. RAM', info.approxRamGb ? `~${info.approxRamGb} GB` : (info.os === 'ios' ? 'iOS hides' : 'OS private')],
    ['WebGL GPU', info.gpuRenderer || 'Hidden'],
    ['Display', info.hz ? `${info.screen} · ${info.hz} Hz` : info.screen],
  ];
  if (info.battery) rows.push(['Battery', `${info.battery.pct}%${info.battery.charging ? ' ⚡' : ''}`]);
  if (info.network) rows.push(['Network', info.network]);

  dom.deviceSpecsGrid.innerHTML = rows.map(([k, v]) => `
    <div class="rounded bg-[var(--background)] border border-[var(--border)] px-2 py-1.5 min-w-0">
      <div class="text-[var(--muted-foreground)]">${esc(k)}</div>
      <div class="font-mono font-medium truncate" title="${esc(v)}">${esc(v)}</div>
    </div>
  `).join('');
}

export function updateConnectModalContent(statusText) {
  if (dom.connectStatus && statusText) {
    dom.connectStatus.textContent = statusText;
  }
  if (!dom.connectOsBody) return;
  const os = currentDevice ? currentDevice.os : 'windows';
  const isMobile = os === 'ios' || os === 'android';

  if (isMobile) {
    dom.connectOsBody.innerHTML = `
      <div class="space-y-2.5 text-xs leading-relaxed">
        <div class="rounded-lg border border-[var(--border)] bg-[var(--background)] p-3">
          <div class="font-semibold text-[var(--foreground)] mb-1">Mobile Browser Sandbox (${esc(currentDevice ? currentDevice.osLabel : 'Phone')})</div>
          <p class="text-[var(--muted-foreground)]">
            iOS and Android block all websites from reading CPU %, GPU %, temperatures, clocks, or running apps.
            Your real browser-exposed specs (cores, WebGL GPU, display Hz) are shown in the <strong>This Device</strong> panel.
          </p>
        </div>
        <div class="rounded-lg border border-[var(--border)] bg-[var(--background)] p-3 space-y-1">
          <div class="font-semibold text-[var(--foreground)]">Install as an App (PWA)</div>
          <p class="text-[var(--muted-foreground)]">
            ${os === 'ios'
              ? 'In Safari, tap <strong>Share → Add to Home Screen</strong> for a full-screen offline-ready learning app.'
              : 'In Chrome, tap <strong>⋮ → Install app</strong> (or Add to Home Screen) for full-screen access.'}
          </p>
        </div>
        <p class="text-[var(--muted-foreground)]">
          To see real live hardware telemetry, open <strong>pc.idihome.net</strong> on your <strong>Windows 10/11</strong> or <strong>Linux</strong> PC with the localhost-only agent running.
        </p>
      </div>
    `;
    return;
  }

  const winBlock = `
    <div class="rounded-lg border ${os === 'windows' ? 'border-[var(--primary)]' : 'border-[var(--border)]'} bg-[var(--background)] p-3 space-y-1.5">
      <div class="font-semibold text-[var(--foreground)]">Windows 10 / 11 (Zero telemetry leaves your PC)</div>
      <ol class="list-decimal pl-4 space-y-1 text-[var(--muted-foreground)]">
        <li>Download <code>pc-architecture-agent.exe</code> from <a class="underline text-[var(--primary)]" href="${RELEASES_URL}" target="_blank" rel="noopener">GitHub Releases</a> (no Python needed) — or run <code>python win11_collector.py</code>.</li>
        <li>Keep it running on <code>127.0.0.1:8765</code> (localhost only).</li>
        <li>Click <strong>Retry Local Agent</strong> below (Chrome/Edge), or <strong>Open Local Direct</strong> (Firefox/Safari).</li>
      </ol>
    </div>
  `;
  const macBlock = `
    <div class="rounded-lg border ${os === 'macos' ? 'border-[var(--primary)]' : 'border-[var(--border)]'} bg-[var(--background)] p-3 space-y-1.5">
      <div class="font-semibold text-[var(--foreground)]">macOS (Apple Silicon &amp; Intel — zero sudo)</div>
      <ol class="list-decimal pl-4 space-y-1 text-[var(--muted-foreground)]">
        <li>Download <code>pc-architecture-agent-macos</code> from <a class="underline text-[var(--primary)]" href="${RELEASES_URL}" target="_blank" rel="noopener">GitHub Releases</a>, run <code>chmod +x pc-architecture-agent-macos &amp;&amp; ./pc-architecture-agent-macos</code> (or run <code>python3 win11_collector.py</code>).</li>
        <li>Reads CPU/RAM/Disk/Net via <code>psutil</code>, specs via <code>system_profiler</code>, and GPU load via <code>ioreg IOAccelerator</code>.</li>
        <li>On Safari, use <strong>Open Local Direct (127.0.0.1:8765)</strong> to avoid HTTPS→HTTP loopback blocking.</li>
      </ol>
    </div>
  `;
  const linuxBlock = `
    <div class="rounded-lg border ${os === 'linux' ? 'border-[var(--primary)]' : 'border-[var(--border)]'} bg-[var(--background)] p-3 space-y-1.5">
      <div class="font-semibold text-[var(--foreground)]">Linux (NVIDIA / AMD / Intel + hwmon)</div>
      <pre class="rounded bg-[var(--card)] border border-[var(--border)] p-2 font-mono overflow-x-auto text-[var(--foreground)]">git clone ${REPO_URL}.git
cd pc-architecture-live
python3 -m pip install psutil
python3 win11_collector.py</pre>
      <p class="text-[var(--muted-foreground)]">Or download standalone <code>pc-architecture-agent-linux</code> from <a class="underline text-[var(--primary)]" href="${RELEASES_URL}" target="_blank" rel="noopener">GitHub Releases</a>. Reads <code>pynvml</code>/<code>nvidia-smi</code>, <code>/sys/class/drm</code>, and <code>/sys/class/hwmon</code> — zero root needed.</p>
    </div>
  `;

  const ordered = os === 'macos' ? macBlock + winBlock + linuxBlock : (os === 'linux' ? linuxBlock + winBlock + macBlock : winBlock + macBlock + linuxBlock);
  dom.connectOsBody.innerHTML = `<div class="space-y-2.5 text-xs leading-relaxed">${ordered}</div>`;
}

export function openConnectModal(statusText) {
  updateConnectModalContent(statusText);
  if (dom.connectModal) dom.connectModal.classList.remove('hidden');
}

export function closeConnectModal() {
  if (dom.connectModal) dom.connectModal.classList.add('hidden');
}
