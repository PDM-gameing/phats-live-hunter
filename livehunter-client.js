// Paste inside the existing <script type="module"> in index.html.
// Replace with the actual Render URL after deploying the scanner backend.
const SCANNER_API_BASE = 'https://YOUR-SCANNER-SERVICE.onrender.com';

async function refreshPhatsLiveHunter() {
  const stateEl = document.getElementById('phatsScannerState');
  const infoEl = document.getElementById('phatsScanInfo');
  const listEl = document.getElementById('phatsAutoLiveList');
  if (!stateEl || !infoEl || !listEl) return;
  try {
    const [statusRes, livesRes] = await Promise.all([
      fetch(`${SCANNER_API_BASE}/api/status`, { cache: 'no-store' }),
      fetch(`${SCANNER_API_BASE}/api/lives`, { cache: 'no-store' })
    ]);
    if (!statusRes.ok || !livesRes.ok) throw new Error('Máy chủ quét chưa sẵn sàng');
    const status = await statusRes.json();
    const data = await livesRes.json();
    const lives = Array.isArray(data.lives) ? data.lives : [];
    const withChest = lives.filter(x => x.chest);
    document.getElementById('phatsLiveCount').textContent = lives.length;
    document.getElementById('phatsChestCount').textContent = withChest.length;
    stateEl.textContent = status.running ? 'Đang quét' : 'Đã kết nối';
    infoEl.textContent = status.error || `Đã kiểm tra ${status.checked || 0}/${status.candidates || 0} tài khoản nguồn. Cập nhật: ${status.finishedAt ? new Date(status.finishedAt).toLocaleString('vi-VN') : 'chưa có'}.`;
    listEl.innerHTML = lives.length ? lives.map(item => {
      const chest = item.chest;
      const chestText = chest
        ? `Đã ghi nhận rương${chest.coins ? ` · ${Number(chest.coins).toLocaleString('vi-VN')} xu` : ''}${chest.recipients ? ` · ${chest.recipients} suất` : ''}`
        : 'Đang LIVE · chưa ghi nhận sự kiện rương';
      const title = String(item.title || item.username || 'TikTok LIVE').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
      const username = String(item.username || '').replace(/[^a-zA-Z0-9._]/g, '');
      const url = `https://www.tiktok.com/@${encodeURIComponent(username)}/live`;
      return `<div class="list-item" style="display:block;margin:10px 0;padding:14px;border:1px solid rgba(210,170,90,.35);border-radius:14px"><div class="row between"><b>${title}</b><span class="status">${chest ? 'Có tín hiệu rương' : 'Đang phát'}</span></div><p class="muted" style="margin:8px 0">@${username} · ${Number(item.viewers || 0).toLocaleString('vi-VN')} người xem</p><p style="margin:8px 0">${chestText}</p><a class="btn full" href="${url}" target="_blank" rel="noopener noreferrer" style="display:block;text-align:center;text-decoration:none">Vào LIVE trên TikTok</a></div>`;
    }).join('') : '<p class="muted">Chưa phát hiện LIVE trong danh sách nguồn. Kiểm tra creators.txt trên máy chủ quét hoặc thử lại sau.</p>';
  } catch (error) {
    stateEl.textContent = 'Chưa kết nối';
    infoEl.textContent = error.message || 'Không thể kết nối bộ quét.';
    listEl.innerHTML = '<p class="muted">Máy chủ quét chưa hoạt động hoặc chưa được cấu hình.</p>';
  }
}

refreshPhatsLiveHunter();
setInterval(refreshPhatsLiveHunter, 30000);
