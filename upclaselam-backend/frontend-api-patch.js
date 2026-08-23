// ==================================================================
// PATCH: Ganti localStorage jadi panggilan API backend (realtime, sinkron semua user)
// Tempel script ini di HTML kamu, GANTI fungsi lama (handleAuthSubmit,
// loginWithGoogle, adminGrantVip, renderAdminUsersTable, dll) dengan versi ini.
// ==================================================================

// GANTI dengan URL backend Railway kamu setelah deploy, contoh:
// const API_BASE = 'https://web-production-02ffa.up.railway.app/api';
const API_BASE = 'https://GANTI-DENGAN-URL-BACKEND-KAMU.up.railway.app/api';

async function apiCall(path, options = {}) {
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    credentials: 'include', // WAJIB supaya cookie JWT ikut terkirim
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Terjadi kesalahan.');
  return data;
}

// ---- Ganti handleAuthSubmit (Email/Password) ----
async function handleAuthSubmit(e) {
  e.preventDefault();
  const email = document.getElementById('authEmail').value;
  const password = document.getElementById('authPassword')?.value || '';
  const isRegister = document.getElementById('tabRegisterBtn')?.classList.contains('bg-[var(--accent)]');

  try {
    const data = await apiCall(isRegister ? '/auth/register' : '/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    state.user = data.user;
    applyUserPermissions();
    closeAuthModal();
    showToast(`Selamat datang, ${data.user.email}!`);
  } catch (err) {
    showToast(err.message);
  }
}

// ---- Ganti loginWithGoogle (redirect asli, bukan prompt simulasi) ----
function loginWithGoogle() {
  window.location.href = `${API_BASE}/auth/google`;
}

// ---- Panggil ini saat halaman load, untuk cek apakah user sudah login (cookie masih valid) ----
async function checkExistingSession() {
  try {
    const data = await apiCall('/auth/me');
    state.user = data.user;
    applyUserPermissions();
  } catch (err) {
    // belum login, biarkan saja
  }
}
window.addEventListener('DOMContentLoaded', checkExistingSession);

// ---- Ganti adminGrantVip ----
async function adminGrantVip(e) {
  e.preventDefault();
  const email = document.getElementById('adminTargetEmail').value.trim();
  const pkg = document.getElementById('adminSelectPackage').value;
  const days = document.getElementById('adminDurationDays').value;

  try {
    await apiCall('/admin/grant-vip', {
      method: 'POST',
      body: JSON.stringify({ email, package: pkg, days }),
    });
    await renderAdminUsersTable();
    showToast(`Akun ${email} berhasil dijadikan ${pkg.toUpperCase()}!`);
  } catch (err) {
    showToast(err.message);
  }
}

// ---- Ganti revokeVip ----
async function revokeVip(email) {
  try {
    await apiCall('/admin/revoke-vip', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
    await renderAdminUsersTable();
    showToast(`Paket VIP untuk ${email} dicabut.`);
  } catch (err) {
    showToast(err.message);
  }
}

// ---- Ganti renderAdminUsersTable (ambil dari server, bukan localStorage) ----
async function renderAdminUsersTable() {
  const tbody = document.getElementById('adminUserTableBody');
  try {
    const data = await apiCall('/admin/users');
    tbody.innerHTML = '';
    if (data.users.length === 0) {
      tbody.innerHTML = '<tr><td colspan="4" class="p-3 text-center text-gray-500">Belum ada user VIP aktif.</td></tr>';
      return;
    }
    data.users.forEach((u) => {
      const daysLeft = Math.max(0, Math.ceil((new Date(u.vip_expires_at) - Date.now()) / 86400000));
      const tr = document.createElement('tr');
      tr.className = 'border-b border-gray-200';
      tr.innerHTML = `
        <td class="p-2 font-bold">${u.email}</td>
        <td class="p-2 uppercase text-[10px] font-extrabold text-[var(--accent)]">${u.package}</td>
        <td class="p-2">${daysLeft} Hari</td>
        <td class="p-2 text-right"><button onclick="revokeVip('${u.email}')" class="text-red-600 hover:underline text-[10px]">Hapus</button></td>
      `;
      tbody.appendChild(tr);
    });
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="4" class="p-3 text-center text-red-500">${err.message}</td></tr>`;
  }
}

// ---- Ganti renderAdminStats ----
async function renderAdminStats() {
  try {
    const stats = await apiCall('/admin/stats');
    const historyData = await apiCall('/admin/login-history');
    document.getElementById('statTotalUsers').innerText = stats.totalUsers;
    document.getElementById('statTotalLogins').innerText = stats.totalLogins;

    const tbody = document.getElementById('adminLoginHistoryBody');
    tbody.innerHTML = '';
    historyData.history.forEach((entry) => {
      const tr = document.createElement('tr');
      tr.className = 'border-b border-gray-200';
      const waktu = new Date(entry.logged_in_at).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
      tr.innerHTML = `<td class="p-2 font-bold">${entry.email}</td><td class="p-2 text-[10px] uppercase font-extrabold text-[var(--accent)]">${entry.method}</td><td class="p-2 text-[10px]">${waktu}</td>`;
      tbody.appendChild(tr);
    });
  } catch (err) {
    console.error(err.message);
  }
}

// ---- Ganti handleQrisUpload (simpan ke server, bukan localStorage) ----
async function handleQrisUpload(e) {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async function (evt) {
    try {
      await apiCall('/admin/settings/qris', {
        method: 'POST',
        body: JSON.stringify({ qrisImage: evt.target.result }),
      });
      await loadQrisImage();
      showToast('Foto QRIS Pembayaran Berhasil Diperbarui!');
    } catch (err) {
      showToast(err.message);
    }
  };
  reader.readAsDataURL(file);
}

// ---- Ganti loadQrisImage ----
async function loadQrisImage() {
  try {
    const data = await apiCall('/settings/qris');
    const preview = document.getElementById('adminQrisPreview');
    const userQrisImg = document.getElementById('userQrisImage');
    if (preview) preview.src = data.qrisImage;
    if (userQrisImg) userQrisImg.src = data.qrisImage;
  } catch (err) {
    console.error(err.message);
  }
}
