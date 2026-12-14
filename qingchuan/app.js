import { joinRoom } from 'trystero';
import qrcode from 'qrcode-generator';

/* ------------------------------------------------------------------ *
 *  轻传 —— 一个约 100 KB 的四端点对点文件投递应用
 *  - 房间码 + 公共信令中继完成 WebRTC 握手
 *  - 文件走 DataChannel 直传，不经过任何服务器
 *  - 依赖：trystero（MIT）、qrcode-generator（MIT）
 * ------------------------------------------------------------------ */

const APP_ID = 'uation.github.io/qingchuan';
const APP_VERSION = 'v1.1';
const APP_SIZE_LABEL = '100 KB';
const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const CODE_LENGTH = 6;
const CODE_RE = /^[2-9A-HJ-KM-NP-Z]{6}$/;
const MAX_RECEIVE = 512 * 1024 * 1024; // 单次接收预算：512 MiB（浏览器内存内重组）
const MAX_NAME = 24;
const STORE_NAME = 'qc.name';
const STORE_IOS_HINT = 'qc.iosHintDismissed';

const PLATFORMS = {
  ios: { label: 'iOS', emoji: '📱', name: 'iPhone' },
  ipados: { label: 'iPadOS', emoji: '📱', name: 'iPad' },
  android: { label: 'Android', emoji: '📱', name: 'Android 手机' },
  mac: { label: 'macOS', emoji: '💻', name: 'Mac' },
  windows: { label: 'Windows', emoji: '🖥️', name: 'Windows 电脑' },
  linux: { label: 'Linux', emoji: '🐧', name: 'Linux 电脑' },
  web: { label: '浏览器', emoji: '🌐', name: '浏览器' }
};

/* ------------------------------- utils ----------------------------- */

const store = {
  get(key) {
    try { return localStorage.getItem(key); } catch { return null; }
  },
  set(key, value) {
    try { localStorage.setItem(key, value); } catch { /* ignore */ }
  }
};

const $ = (selector) => document.querySelector(selector);

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[ch]));
}

function fmtBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = n;
  let index = -1;
  do {
    value /= 1024;
    index += 1;
  } while (value >= 1024 && index < units.length - 1);
  const digits = value >= 100 ? 0 : value >= 10 ? 1 : 2;
  return `${value.toFixed(digits).replace(/\.0+$|(\.\d*[1-9])0+$/, '$1')} ${units[index]}`;
}

function uid() {
  try {
    if (crypto && crypto.randomUUID) return crypto.randomUUID();
  } catch { /* ignore */ }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function detectPlatform() {
  const ua = navigator.userAgent || '';
  const touchMac = /Macintosh/.test(ua) && (navigator.maxTouchPoints || 0) > 1;
  if (/iPhone|iPod/.test(ua)) return PLATFORMS.ios;
  if (/iPad/.test(ua) || touchMac) return PLATFORMS.ipados;
  if (/Android/.test(ua)) return PLATFORMS.android;
  if (/Macintosh|Mac OS X/.test(ua)) return PLATFORMS.mac;
  if (/Windows/.test(ua)) return PLATFORMS.windows;
  if (/Linux/.test(ua)) return PLATFORMS.linux;
  return PLATFORMS.web;
}

function platformByKey(key) {
  return Object.prototype.hasOwnProperty.call(PLATFORMS, key) ? PLATFORMS[key] : PLATFORMS.web;
}

function platformKeyOf(info) {
  return Object.keys(PLATFORMS).find((key) => PLATFORMS[key] === info) || 'web';
}

function cleanCode(raw) {
  return String(raw || '').toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, CODE_LENGTH);
}

function validCode(code) {
  return CODE_RE.test(code);
}

function randomCode() {
  const bytes = new Uint8Array(CODE_LENGTH);
  if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  let code = '';
  for (const byte of bytes) code += CODE_ALPHABET[byte % CODE_ALPHABET.length];
  return code;
}

function codeFromHash() {
  const hash = String(location.hash || '').replace(/^#/, '');
  const params = new URLSearchParams(hash);
  const code = cleanCode(params.get('r') || '');
  return validCode(code) ? code : '';
}

function safeFileName(raw) {
  const value = String(raw || 'file')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180);
  return value || 'file';
}

/* ------------------------------- state ----------------------------- */

const state = {
  platform: detectPlatform(),
  name: '',
  room: null,
  roomId: '',
  selfId: null,
  profileState: null,
  fileAction: null,
  profiles: new Map(),
  transfers: new Map(),
  pendingTarget: null,
  dragDepth: 0,
  installPrompt: null,
  renderScheduled: false
};

state.name = (store.get(STORE_NAME) || '').trim().slice(0, MAX_NAME) || state.platform.name;

const ui = {
  homeView: $('#homeView'),
  roomView: $('#roomView'),
  createBtn: $('#createBtn'),
  joinForm: $('#joinForm'),
  codeInput: $('#codeInput'),
  nameBtn: $('#nameBtn'),
  myAvatar: $('#myAvatar'),
  myName: $('#myName'),
  installBtn: $('#installBtn'),
  heroSize: $('#heroSize'),
  footVersion: $('#footVersion'),
  roomCode: $('#roomCode'),
  roomStatus: $('#roomStatus'),
  copyLinkBtn: $('#copyLinkBtn'),
  qrBtn: $('#qrBtn'),
  leaveBtn: $('#leaveBtn'),
  peerHint: $('#peerHint'),
  peerGrid: $('#peerGrid'),
  emptyPeers: $('#emptyPeers'),
  sendAllBtn: $('#sendAllBtn'),
  showQrBtn: $('#showQrBtn'),
  transferList: $('#transferList'),
  emptyTransfers: $('#emptyTransfers'),
  clearBtn: $('#clearBtn'),
  fileInput: $('#fileInput'),
  dropOverlay: $('#dropOverlay'),
  dropTargetLabel: $('#dropTargetLabel'),
  toasts: $('#toasts'),
  qrDialog: $('#qrDialog'),
  qrBox: $('#qrBox'),
  qrLink: $('#qrLink'),
  qrClose: $('#qrClose'),
  qrCopyBtn: $('#qrCopyBtn'),
  nameDialog: $('#nameDialog'),
  nameForm: $('#nameForm'),
  nameInput: $('#nameInput'),
  nameCancel: $('#nameCancel'),
  nameClose: $('#nameClose'),
  iosHint: $('#iosHint'),
  iosHintClose: $('#iosHintClose')
};

/* ------------------------------- toast ----------------------------- */

function toast(message, kind = '') {
  if (!ui.toasts) return;
  const node = document.createElement('div');
  node.className = `toast ${kind}`.trim();
  node.textContent = message;
  ui.toasts.appendChild(node);
  while (ui.toasts.children.length > 3) ui.toasts.firstElementChild.remove();
  window.setTimeout(() => {
    node.classList.add('out');
    window.setTimeout(() => node.remove(), 300);
  }, 3800);
}

async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* fall through */ }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', 'readonly');
    area.style.position = 'fixed';
    area.style.top = '-1000px';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

/* ---------------------------- views / routing ---------------------- */

function inviteLink(code = state.roomId) {
  const url = new URL(location.href);
  url.hash = `r=${code}`;
  return url.toString();
}

let sessionToken = 0;

function teardownRoom() {
  const room = state.room;
  state.room = null;
  state.roomId = '';
  state.selfId = null;
  state.profileState = null;
  state.fileAction = null;
  state.profiles.clear();
  state.pendingTarget = null;
  state.dragDepth = 0;
  hideDropOverlay();

  for (const transfer of state.transfers.values()) {
    try { transfer.controller && transfer.controller.abort(); } catch { /* ignore */ }
    if (transfer.url) URL.revokeObjectURL(transfer.url);
  }
  state.transfers.clear();

  if (room) {
    Promise.resolve().then(() => room.leave()).catch(() => {});
  }
}

async function leaveRoom() {
  sessionToken += 1;
  teardownRoom();
  const url = new URL(location.href);
  url.hash = '';
  history.replaceState(null, '', url.toString());
  ui.roomView.hidden = true;
  ui.homeView.hidden = false;
  ui.codeInput.value = '';
  document.title = '轻传 · 四端直传';
  renderPeers();
  renderTransfers();
  window.scrollTo({ top: 0, behavior: 'auto' });
}

async function openRoom(rawCode) {
  const code = cleanCode(rawCode);
  if (!validCode(code)) {
    toast('房间码是 6 位字母和数字（不含 0、1、I、L、O）', 'warn');
    return;
  }

  sessionToken += 1;
  const token = sessionToken;
  teardownRoom();

  const url = new URL(location.href);
  url.hash = `r=${code}`;
  history.replaceState(null, '', url.toString());

  state.roomId = code;
  ui.homeView.hidden = true;
  ui.roomView.hidden = false;
  ui.roomCode.textContent = code;
  ui.roomStatus.textContent = '正在进入房间…';
  ui.roomStatus.dataset.state = '';
  ui.peerGrid.innerHTML = '';
  ui.emptyPeers.hidden = false;
  ui.peerHint.textContent = '让另一台设备输入房间码加入。';
  ui.sendAllBtn.disabled = true;
  document.title = `${code} · 轻传`;
  renderTransfers();
  renderPeers();
  window.scrollTo({ top: 0, behavior: 'auto' });

  let room;
  try {
    room = joinRoom(
      {
        appId: APP_ID,
        password: `qingchuan:${code}`,
        identity: 'none',
        maxUsers: 8,
        maxReceiveBytes: MAX_RECEIVE,
        relayConfig: { redundancy: 8, warnOnRelayFailure: false }
      },
      code
    );
  } catch (error) {
    console.error(error);
    toast('创建房间失败，请刷新页面后重试', 'warn');
    return;
  }

  if (token !== sessionToken) {
    Promise.resolve().then(() => room.leave()).catch(() => {});
    return;
  }

  state.room = room;

  const profileState = room.makeUserState('profile', { name: '', platform: '' });
  const fileAction = room.makeAction('file');
  state.profileState = profileState;
  state.fileAction = fileAction;

  bindRoom(room, profileState, fileAction);

  try {
    await profileState.set({ name: state.name, platform: platformKeyOf(state.platform) });
  } catch (error) {
    console.warn('profile', error);
  }

  try {
    const self = await room.getSelf();
    if (token !== sessionToken || state.room !== room) return;
    state.selfId = self.userId;
    renderPeers();
  } catch (error) {
    console.warn('self', error);
  }
}

function bindRoom(room, profileState, fileAction) {
  const alive = () => state.room === room;

  room.onPeerJoin(() => { if (alive()) renderPeers(); });
  room.onPeerLeave(() => { if (alive()) renderPeers(); });
  room.onUserJoin(() => { if (alive()) renderPeers(); });
  room.onUserLeave(({ userId }) => {
    if (!alive()) return;
    state.profiles.delete(userId);
    for (const transfer of state.transfers.values()) {
      if (transfer.peerId !== userId) continue;
      if (transfer.status === 'sending') {
        transfer.status = 'failed';
        transfer.error = '设备已离开房间';
        try { transfer.controller && transfer.controller.abort(); } catch { /* ignore */ }
      } else if (transfer.status === 'receiving') {
        transfer.status = 'failed';
        transfer.error = '发送方已离开';
      }
    }
    renderPeers();
    scheduleTransferRender();
  });
  room.onError((error) => {
    console.warn('[room]', error);
    if (!alive()) return;
    if (error && (error.code === 'peer-connect-failed' || error.code === 'handshake-failed')) {
      toast('有一台设备没能建立直连。试试让双方连同一个 Wi-Fi，或退出后换个房间重试。', 'warn');
    }
  });

  profileState.onChange((value, context) => {
    if (!alive()) return;
    if (!context || context.removed || !value) {
      if (context) state.profiles.delete(context.userId);
    } else {
      state.profiles.set(context.userId, {
        name: typeof value.name === 'string' ? value.name.slice(0, MAX_NAME) : '',
        platform: typeof value.platform === 'string' ? value.platform : 'web'
      });
    }
    renderPeers();
  });

  fileAction.onReceive((context) => {
    if (!alive()) return false;
    const meta = normalizeMeta(context.metadata);
    if (!meta) return false;
    if (context.byteLength > MAX_RECEIVE) {
      toast(`对方想发来超过 ${fmtBytes(MAX_RECEIVE)} 的文件，已拒绝`, 'warn');
      return false;
    }
    const key = incomingKey(context.userId, meta.id);
    const existing = state.transfers.get(key);
    const transfer = existing || {
      key,
      id: meta.id,
      dir: 'in',
      name: safeFileName(meta.name),
      size: context.byteLength,
      peerId: context.userId,
      status: 'receiving',
      progress: 0,
      at: Date.now()
    };
    transfer.status = 'receiving';
    transfer.progress = 0;
    transfer.size = context.byteLength;
    state.transfers.set(key, transfer);
    scheduleTransferRender();
    return true;
  });

  fileAction.onReceiveProgress((progress, context) => {
    if (!alive()) return;
    const meta = normalizeMeta(context.metadata);
    if (!meta) return;
    const transfer = state.transfers.get(incomingKey(context.userId, meta.id));
    if (!transfer || transfer.dir !== 'in') return;
    transfer.progress = Math.min(1, Math.max(0, Number(progress) || 0));
    transfer.status = 'receiving';
    scheduleTransferRender();
  });

  fileAction.onMessage((bytes, context) => {
    if (!alive()) return;
    const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (data.byteLength > MAX_RECEIVE) {
      toast('文件超过大小上限，已忽略', 'warn');
      return;
    }
    const meta = normalizeMeta(context.metadata) || {
      id: uid(),
      name: 'file',
      type: 'application/octet-stream'
    };
    const key = incomingKey(context.userId, meta.id);
    let transfer = state.transfers.get(key);
    if (!transfer) {
      transfer = {
        key,
        id: meta.id,
        dir: 'in',
        name: safeFileName(meta.name),
        size: data.byteLength,
        peerId: context.userId,
        status: 'receiving',
        progress: 0,
        at: Date.now()
      };
      state.transfers.set(key, transfer);
    }
    try {
      const blob = new Blob([data], { type: meta.type || 'application/octet-stream' });
      if (transfer.url) URL.revokeObjectURL(transfer.url);
      transfer.url = URL.createObjectURL(blob);
      transfer.size = blob.size;
      transfer.progress = 1;
      transfer.status = 'done';
      delete transfer.error;
    } catch (error) {
      console.error(error);
      transfer.status = 'failed';
      transfer.error = '保存失败，可能是设备内存不足';
    }
    scheduleTransferRender();
    if (transfer.status === 'done') {
      saveTransfer(transfer, true);
      toast(`已收到「${transfer.name}」，若没有自动保存请点“保存”`, 'ok');
    } else {
      toast(`接收「${transfer.name}」失败：${transfer.error}`, 'warn');
    }
  });
}

function normalizeMeta(meta) {
  if (!meta || typeof meta !== 'object') return null;
  const id = typeof meta.id === 'string' && meta.id ? meta.id.slice(0, 80) : '';
  const name = typeof meta.name === 'string' ? meta.name : '';
  if (!name) return null;
  return {
    id: id || uid(),
    name: name.slice(0, 240),
    type: typeof meta.type === 'string' ? meta.type.slice(0, 120) : 'application/octet-stream'
  };
}

function incomingKey(userId, id) {
  return `in:${userId}:${id}`;
}

/* ------------------------------ peers ------------------------------ */

function peerDisplayName(userId) {
  const profile = state.profiles.get(userId);
  const name = profile && typeof profile.name === 'string' ? profile.name.trim().slice(0, MAX_NAME) : '';
  return name || '新设备';
}

function peerPlatform(userId) {
  const profile = state.profiles.get(userId);
  return platformByKey(profile && profile.platform);
}

function currentPeers() {
  const room = state.room;
  if (!room || !state.selfId) return [];
  let users;
  try { users = room.getUsers(); } catch { return []; }
  return Object.keys(users)
    .filter((id) => id !== state.selfId)
    .map((id) => ({ id, name: peerDisplayName(id), platform: peerPlatform(id) }))
    .sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'));
}

function renderPeers() {
  const peers = currentPeers();
  ui.peerGrid.innerHTML = peers.map((peer) => `
    <article class="peer-card" data-user="${escapeHtml(peer.id)}">
      <div class="peer-avatar" aria-hidden="true">${peer.platform.emoji}</div>
      <div class="peer-meta">
        <strong title="${escapeHtml(peer.name)}">${escapeHtml(peer.name)}</strong>
        <span>${escapeHtml(peer.platform.label)} · 在线</span>
      </div>
      <button class="btn soft small peer-send" type="button" data-id="${escapeHtml(peer.id)}">发文件</button>
    </article>
  `).join('');
  ui.emptyPeers.hidden = peers.length > 0;
  ui.peerHint.textContent = peers.length
    ? `已连接 ${peers.length} 台设备，点“发文件”，或把文件拖到设备卡片上。`
    : '让另一台设备输入房间码加入。';
  ui.sendAllBtn.disabled = peers.length === 0;
  updateRoomStatus();
  scheduleTransferRender();
}

function updateRoomStatus() {
  if (!state.room) return;
  if (!state.selfId) {
    ui.roomStatus.textContent = '正在进入房间…';
    ui.roomStatus.dataset.state = '';
    return;
  }
  const peers = currentPeers();
  if (peers.length > 0) {
    ui.roomStatus.textContent = `已连接 ${peers.length} 台设备 · 直连中`;
    ui.roomStatus.dataset.state = 'ok';
  } else if (!navigator.onLine) {
    ui.roomStatus.textContent = '当前离线 · 连上网络后才能发现新设备';
    ui.roomStatus.dataset.state = '';
  } else {
    ui.roomStatus.textContent = '等待另一台设备加入…';
    ui.roomStatus.dataset.state = '';
  }
}

/* ----------------------------- sending ----------------------------- */

function pickFiles(targetId) {
  if (!state.room) return;
  if (currentPeers().length === 0) {
    toast('还没有设备加入，先把房间码或链接给对方', 'warn');
    return;
  }
  state.pendingTarget = targetId || null;
  ui.fileInput.value = '';
  ui.fileInput.click();
}

function sendFiles(rawFiles, targetId = null) {
  const room = state.room;
  if (!room) return;
  const files = Array.from(rawFiles || []);
  if (files.length === 0) return;

  const peers = currentPeers();
  const targets = targetId ? peers.filter((peer) => peer.id === targetId) : peers;
  if (targets.length === 0) {
    toast('对方已离开房间', 'warn');
    return;
  }

  let accepted = 0;
  for (const target of targets) {
    for (const file of files) {
      if (file.size > MAX_RECEIVE) {
        toast(`「${file.name}」超过 ${fmtBytes(MAX_RECEIVE)}，浏览器内存装不下`, 'warn');
        continue;
      }
      accepted += 1;
      sendOne(file, target, room);
    }
  }
  if (accepted === 0) return;
}

function sendOne(file, target, room) {
  const id = uid();
  const key = `out:${target.id}:${id}`;
  const controller = new AbortController();
  const name = file.name || '未命名文件';
  if (!state.fileAction) return;

  const transfer = {
    key,
    id,
    dir: 'out',
    name,
    size: file.size,
    peerId: target.id,
    peerName: target.name,
    status: 'sending',
    progress: 0,
    at: Date.now(),
    controller
  };
  state.transfers.set(key, transfer);
  scheduleTransferRender();

  const metadata = {
    id,
    name,
    type: file.type || 'application/octet-stream',
    size: file.size
  };

  state.fileAction.send(file, {
    target: target.id,
    metadata,
    signal: controller.signal,
    onProgress: (progress) => {
      if (transfer.status !== 'sending') return;
      transfer.progress = Math.min(1, Math.max(0, Number(progress) || 0));
      scheduleTransferRender();
    }
  }).then(() => {
    if (state.room !== room) return;
    if (transfer.status === 'failed' || transfer.status === 'canceled') return;
    transfer.progress = 1;
    transfer.status = 'done';
    scheduleTransferRender();
    toast(`已送达「${name}」→ ${target.name}`, 'ok');
  }).catch((error) => {
    if (state.room !== room) return;
    if (transfer.status === 'failed' || transfer.status === 'canceled') return;
    if (error && error.kind === 'rejected') {
      transfer.status = 'failed';
      transfer.error = '对方拒绝接收（可能超出对方上限）';
    } else if (error && error.kind === 'disconnected') {
      transfer.status = 'failed';
      transfer.error = '设备离线，连接中断';
    } else if (error && error.kind === 'aborted') {
      transfer.status = 'canceled';
      transfer.error = '';
    } else {
      console.warn('send', error);
      transfer.status = 'failed';
      transfer.error = '发送失败';
    }
    scheduleTransferRender();
    if (transfer.status === 'failed') {
      toast(`发送失败：${name}（${transfer.error}）`, 'warn');
    }
  });
}

function saveTransfer(transfer, auto = false) {
  if (!transfer || !transfer.url) return false;
  try {
    const link = document.createElement('a');
    link.href = transfer.url;
    link.download = transfer.name;
    link.rel = 'noopener';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
    return true;
  } catch (error) {
    console.warn('save', error);
    if (!auto) toast('保存失败，请重试', 'warn');
    return false;
  }
}

/* ---------------------------- transfers ---------------------------- */

function scheduleTransferRender() {
  if (state.renderScheduled) return;
  state.renderScheduled = true;
  const schedule = window.requestAnimationFrame || window.setTimeout;
  schedule(() => {
    state.renderScheduled = false;
    renderTransfers();
  });
}

function statusInfo(transfer) {
  if (transfer.status === 'done') {
    return { cls: 'done', text: transfer.dir === 'out' ? '已送达' : '已接收' };
  }
  if (transfer.status === 'failed') {
    return { cls: 'failed', text: transfer.error || '失败' };
  }
  if (transfer.status === 'canceled') {
    return { cls: 'canceled', text: '已取消' };
  }
  const percent = Math.round((transfer.progress || 0) * 100);
  return { cls: 'active', text: `${transfer.dir === 'out' ? '发送中' : '接收中'} ${percent}%` };
}

function renderTransfers() {
  const items = Array.from(state.transfers.values()).sort((a, b) => b.at - a.at);
  ui.transferList.innerHTML = items.map((transfer) => {
    const status = statusInfo(transfer);
    const who = transfer.dir === 'out'
      ? `发给 ${transfer.peerName || peerDisplayName(transfer.peerId)}`
      : `来自 ${peerDisplayName(transfer.peerId)}`;
    const percent = Math.round((transfer.progress || 0) * 100);
    const active = transfer.status === 'sending' || transfer.status === 'receiving';
    let action = '';
    if (transfer.status === 'done' && transfer.url) {
      action = `<button class="btn soft small" type="button" data-save="${escapeHtml(transfer.key)}">保存</button>`;
    } else if (transfer.status === 'sending') {
      action = `<button class="btn text small" type="button" data-cancel="${escapeHtml(transfer.key)}">取消</button>`;
    }
    return `
      <div class="transfer ${transfer.dir} ${status.cls}">
        <div class="t-icon" aria-hidden="true">${transfer.dir === 'out' ? '↗' : '↙'}</div>
        <div class="t-body">
          <div class="t-line">
            <strong title="${escapeHtml(transfer.name)}">${escapeHtml(transfer.name)}</strong>
            <span class="t-size">${fmtBytes(transfer.size)}</span>
          </div>
          <div class="t-meta"><span>${escapeHtml(who)}</span><span class="t-status">${escapeHtml(status.text)}</span></div>
          ${active ? `<div class="t-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}"><i style="width:${percent}%"></i></div>` : ''}
        </div>
        <div class="t-actions">${action}</div>
      </div>
    `;
  }).join('');
  ui.emptyTransfers.hidden = items.length > 0;
  ui.clearBtn.disabled = !items.some((transfer) => ['done', 'failed', 'canceled'].includes(transfer.status));
}

function clearTransfers() {
  for (const [key, transfer] of state.transfers) {
    if (transfer.status === 'done' || transfer.status === 'failed' || transfer.status === 'canceled') {
      if (transfer.url) URL.revokeObjectURL(transfer.url);
      state.transfers.delete(key);
    }
  }
  renderTransfers();
}

/* ------------------------------- QR --------------------------------- */

function showQrDialog() {
  if (!state.roomId) return;
  const link = inviteLink();
  ui.qrLink.textContent = link;
  try {
    const qr = qrcode(0, 'M');
    qr.addData(link);
    qr.make();
    ui.qrBox.innerHTML = qr.createSvgTag({ cellSize: 8, margin: 2, scalable: true });
  } catch (error) {
    console.warn('qr', error);
    ui.qrBox.textContent = '二维码生成失败，请复制链接';
  }
  if (!ui.qrDialog.open) ui.qrDialog.showModal();
}

/* ------------------------------ events ----------------------------- */

function bindEvents() {
  ui.createBtn.addEventListener('click', () => openRoom(randomCode()));

  ui.joinForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const code = cleanCode(ui.codeInput.value);
    if (!validCode(code)) {
      toast('房间码是 6 位字母和数字（不含 0、1、I、L、O）', 'warn');
      ui.codeInput.focus();
      return;
    }
    openRoom(code);
  });

  ui.codeInput.addEventListener('input', () => {
    const cleaned = cleanCode(ui.codeInput.value);
    if (ui.codeInput.value !== cleaned) ui.codeInput.value = cleaned;
  });

  ui.copyLinkBtn.addEventListener('click', async () => {
    const ok = await copyText(inviteLink());
    toast(ok ? '邀请链接已复制' : '复制失败，请手动选择链接', ok ? 'ok' : 'warn');
  });

  ui.qrBtn.addEventListener('click', showQrDialog);
  ui.showQrBtn.addEventListener('click', showQrDialog);

  ui.leaveBtn.addEventListener('click', () => { leaveRoom(); });

  ui.sendAllBtn.addEventListener('click', () => pickFiles(null));

  ui.fileInput.addEventListener('change', () => {
    const files = Array.from(ui.fileInput.files || []);
    const target = state.pendingTarget;
    state.pendingTarget = null;
    if (files.length) sendFiles(files, target);
  });

  ui.peerGrid.addEventListener('click', (event) => {
    const button = event.target.closest('.peer-send');
    if (!button) return;
    pickFiles(button.dataset.id || null);
  });

  ui.transferList.addEventListener('click', (event) => {
    const saveButton = event.target.closest('[data-save]');
    if (saveButton) {
      const transfer = state.transfers.get(saveButton.dataset.save || '');
      if (transfer) saveTransfer(transfer, false);
      return;
    }
    const cancelButton = event.target.closest('[data-cancel]');
    if (cancelButton) {
      const transfer = state.transfers.get(cancelButton.dataset.cancel || '');
      if (transfer && transfer.controller) {
        try { transfer.controller.abort(); } catch { /* ignore */ }
      }
    }
  });

  ui.clearBtn.addEventListener('click', clearTransfers);

  /* name */
  ui.nameBtn.addEventListener('click', () => {
    ui.nameInput.value = state.name;
    if (!ui.nameDialog.open) ui.nameDialog.showModal();
    window.setTimeout(() => { try { ui.nameInput.select(); } catch { /* ignore */ } }, 40);
  });

  ui.nameCancel.addEventListener('click', () => ui.nameDialog.close());
  ui.nameClose.addEventListener('click', () => ui.nameDialog.close());

  ui.nameForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const next = (ui.nameInput.value || '').trim().slice(0, MAX_NAME) || state.platform.name;
    state.name = next;
    store.set(STORE_NAME, next);
    ui.myName.textContent = next;
    ui.nameDialog.close();
    if (state.profileState) {
      try {
        await state.profileState.set({ name: next, platform: platformKeyOf(state.platform) });
      } catch { /* ignore */ }
    }
  });

  /* QR dialog */
  ui.qrClose.addEventListener('click', () => ui.qrDialog.close());
  ui.qrCopyBtn.addEventListener('click', async () => {
    const ok = await copyText(inviteLink());
    toast(ok ? '邀请链接已复制' : '复制失败，请手动选择链接', ok ? 'ok' : 'warn');
  });

  for (const dialog of [ui.qrDialog, ui.nameDialog]) {
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) dialog.close();
    });
  }

  /* install prompt */
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    state.installPrompt = event;
    ui.installBtn.hidden = false;
  });

  ui.installBtn.addEventListener('click', async () => {
    const prompt = state.installPrompt;
    if (!prompt) return;
    try {
      await prompt.prompt();
      await prompt.userChoice;
    } catch { /* ignore */ }
    state.installPrompt = null;
    ui.installBtn.hidden = true;
  });

  window.addEventListener('appinstalled', () => {
    ui.installBtn.hidden = true;
    toast('已安装到主屏幕', 'ok');
  });

  /* online / offline */
  window.addEventListener('online', () => {
    updateRoomStatus();
    toast('网络已恢复', 'ok');
  });
  window.addEventListener('offline', () => {
    updateRoomStatus();
    toast('网络已断开；已经建立的直连仍然可用，但无法发现新设备', 'warn');
  });

  window.addEventListener('hashchange', () => {
    const code = codeFromHash();
    if (code && code !== state.roomId) openRoom(code);
    else if (!code && state.room) leaveRoom();
  });

  /* drag & drop */
  window.addEventListener('dragenter', (event) => {
    if (ui.roomView.hidden || !hasFiles(event)) return;
    event.preventDefault();
    state.dragDepth += 1;
    showDropOverlay(event);
  });
  window.addEventListener('dragover', (event) => {
    if (ui.roomView.hidden || !hasFiles(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    updateDropOverlay(event);
  });
  window.addEventListener('dragleave', (event) => {
    if (ui.roomView.hidden || !hasFiles(event)) return;
    state.dragDepth = Math.max(0, state.dragDepth - 1);
    if (state.dragDepth === 0) hideDropOverlay();
  });
  window.addEventListener('drop', (event) => {
    if (ui.roomView.hidden || !hasFiles(event)) return;
    event.preventDefault();
    const targetId = dropTargetAt(event.clientX, event.clientY);
    state.dragDepth = 0;
    hideDropOverlay();
    const files = event.dataTransfer && event.dataTransfer.files ? Array.from(event.dataTransfer.files) : [];
    if (files.length) sendFiles(files, targetId);
  });
}

function hasFiles(event) {
  const types = event.dataTransfer && event.dataTransfer.types;
  if (!types) return false;
  for (let i = 0; i < types.length; i += 1) {
    if (types[i] === 'Files') return true;
  }
  return false;
}

function dropTargetAt(x, y) {
  const element = document.elementFromPoint(x, y);
  if (!element || !element.closest) return null;
  const card = element.closest('.peer-card');
  if (card && card.dataset.user) return card.dataset.user;
  return null;
}

function updateDropOverlay(event) {
  const targetId = dropTargetAt(event.clientX, event.clientY);
  const label = targetId ? peerDisplayName(targetId) : '所有人';
  ui.dropTargetLabel.textContent = label;
  ui.dropOverlay.hidden = false;
  for (const card of ui.peerGrid.querySelectorAll('.peer-card')) {
    card.classList.toggle('drop-target', card.dataset.user === targetId);
  }
}

function showDropOverlay(event) {
  updateDropOverlay(event);
}

function hideDropOverlay() {
  ui.dropOverlay.hidden = true;
  for (const card of ui.peerGrid.querySelectorAll('.peer-card.drop-target')) {
    card.classList.remove('drop-target');
  }
}

/* -------------------------------- PWA ------------------------------ */

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((error) => {
      console.warn('service worker', error);
    });
  });
}

function showIosHintIfNeeded() {
  const ua = navigator.userAgent || '';
  const ios = /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && (navigator.maxTouchPoints || 0) > 1);
  const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  if (ios && !standalone && store.get(STORE_IOS_HINT) !== '1') ui.iosHint.hidden = false;
}

/* -------------------------------- init ----------------------------- */

function init() {
  ui.myName.textContent = state.name;
  ui.myAvatar.textContent = state.platform.emoji;
  ui.heroSize.textContent = `≈ ${APP_SIZE_LABEL}`;
  ui.footVersion.textContent = `轻传 ${APP_VERSION}`;

  bindEvents();
  registerServiceWorker();
  showIosHintIfNeeded();

  window.addEventListener('resize', () => {
    if (!ui.roomView.hidden) hideDropOverlay();
  });

  ui.iosHintClose.addEventListener('click', () => {
    ui.iosHint.hidden = true;
    store.set(STORE_IOS_HINT, '1');
  });

  const initialCode = codeFromHash();
  if (initialCode) {
    openRoom(initialCode);
  } else {
    ui.homeView.hidden = false;
    ui.roomView.hidden = true;
    renderTransfers();
  }
}

init();
