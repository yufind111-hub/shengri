'use strict';
// Capture a pristine copy before the offline preview adds its canvas and UI state.
const offlineTemplate = window.standalone ? document.documentElement.cloneNode(true) : null;
const $ = (id) => document.getElementById(id);
const song = $('song');
const defaults = window.BIRTHDAY || {};
let lines = defaults.lines?.filter((s) => typeof s === 'string' && s.trim()) || [];
if (!lines.length) lines = ['生日快乐，愿你岁岁常欢愉！'];
let photos = (defaults.photos || [])
  .map((p) => (typeof p === 'string' ? { file: p } : p))
  .filter((p) => p?.file);
let slideTimer = null,
  messageTimer,
  albumGeneration = 0;
function notify(msg, ms = 3200) {
  clearTimeout(messageTimer);
  $('message').textContent = msg;
  $('message').hidden = false;
  messageTimer = setTimeout(() => ($('message').hidden = true), ms);
}

// One continuous PCM recording. UI events never schedule individual notes.
function currentTrack() {
  let i = 0;
  while (i < tracks.length - 1 && song.currentTime >= tracks[i + 1][1]) i++;
  return i;
}
function updateSong() {
  const playing = !song.paused;
  $('btn-music').setAttribute('aria-pressed', String(playing));
  const label = playing ? tracks[currentTrack()][0] : '开启音乐';
  if ($('music-label').textContent !== label) $('music-label').textContent = label;
}
function playMusic() {
  song.play().catch((e) => {
    if (e.name !== 'AbortError') notify('音乐未能播放，请点右上角重试');
  });
}
for (const e of ['play', 'pause', 'timeupdate', 'loadedmetadata']) song.addEventListener(e, updateSong);
let soundChosen = false;
$('btn-music').onclick = () => {
  soundChosen = true;
  if (song.paused) playMusic();
  else song.pause();
};
$('next-song').onclick = () => {
  soundChosen = true;
  song.currentTime = tracks[(currentTrack() + 1) % tracks.length][1];
  playMusic();
};

function startTypewriter() {
  const container = $('type-lines-container');
  container.replaceChildren();
  $('wishes-panel').classList.add('visible');
  const segmenter = window.Intl?.Segmenter && new Intl.Segmenter('zh', { granularity: 'grapheme' });
  const targets = lines.map((text) => {
    const el = document.createElement('p');
    container.append(el);
    const letters = segmenter ? Array.from(segmenter.segment(text), (s) => s.segment) : Array.from(text);
    return { el, letters };
  });
  let i = 0,
    j = 0;
  clearInterval(typingTimer);
  typingTimer = setInterval(
    () => {
      const row = targets[i];
      if (!row) {
        clearInterval(typingTimer);
        typingFinished = true;
        if (morphState === 'cake') launchFireworkShow();
        return;
      }
      if (j === 0) row.el.className = 'typing';
      row.el.textContent += row.letters[j++];
      container.scrollTop = container.scrollHeight;
      if (j >= row.letters.length) {
        row.el.className = '';
        j = 0;
        i++;
      }
    },
    Math.min(90, 11000 / lines.join('').length),
  );
}

function syncControls() {
  const open = morphState === 'openGift',
    cake = morphState === 'cake' || morphState === 'toCake';
  $('gift-label').textContent = open ? '回蛋糕' : cake ? '变礼盒' : '拆礼盒';
  $('album').hidden = !open;
  document.body.classList.toggle('viewing', open);
  document.body.classList.toggle('focused', focusedPhotoIdx >= 0);
  $('put-back').hidden = focusedPhotoIdx < 0;
  $('btn-mic').querySelector('span').textContent = candleLit ? '许愿' : '点亮';
  $('wishes-panel').classList.toggle('visible', typingStarted && !open);
}
function skipIntro() {
  if (elapsedSeq < 8.25) {
    elapsedSeq = 8.25;
    introCoreSprite.material.opacity = 0;
    introTrailSprites.forEach((s) => (s.material.opacity = 0));
  }
}
function changeScene(target) {
  skipIntro();
  stopSlide();
  focusCard(-1);
  fromWeight.copy(uniforms.weightsV6.value);
  morphState = target;
  morphTimer = 0;
  heartTime = -10;
  giftSurpriseGroup.visible = target === 'openGift';
  zoom = 1;
  positionCamera();
  if (target === 'openGift') {
    layoutSurprisePhotos();
    surpriseOrnaments.forEach((o) => o.position.set(0, 10, 0));
    surprisePhotos.forEach((p) => {
      if (p.parent !== giftSurpriseGroup) giftSurpriseGroup.attach(p);
      p.position.set(0, 10, 0);
    });
    if (!gestureCtrl) launchFireworkShow();
  }
  if (target === 'toCake') stopGestures();
  syncControls();
}
function focusCard(index) {
  focusedPhotoIdx = index;
  $('put-back').hidden = index < 0;
  document.body.classList.toggle('focused', index >= 0);
  if (index >= 0) handVelocityX = 0;
}
function stepPhoto(dir) {
  const n = surprisePhotos.length;
  if (n) focusCard(focusedPhotoIdx < 0 ? (dir > 0 ? 0 : n - 1) : (focusedPhotoIdx + dir + n) % n);
}
function stopSlide() {
  clearInterval(slideTimer);
  slideTimer = null;
  $('play-photos').textContent = '自动播放';
}
$('play-photos').onclick = () => {
  if (slideTimer) return stopSlide();
  if (focusedPhotoIdx < 0) stepPhoto(1);
  slideTimer = setInterval(() => stepPhoto(1), 3600);
  $('play-photos').textContent = '暂停';
};
$('prev').onclick = () => {
  stopSlide();
  stepPhoto(-1);
};
$('next').onclick = () => {
  stopSlide();
  stepPhoto(1);
};
$('put-back').onclick = () => {
  stopSlide();
  focusCard(-1);
};
$('btn-gift').onclick = () =>
  changeScene(
    morphState === 'openGift' ? 'toCake' : ['cake', 'toCake'].includes(morphState) ? 'toGift' : 'openGift',
  );
$('btn-hand').onclick = toggleGestures;
$('btn-firework').onclick = launchFireworkShow;
$('btn-more').onclick = () => $('options').showModal();
$('btn-replay').onclick = () => {
  $('options').close();
  replay();
};
$('quality').onchange = () => {
  autoTier = compact ? 1 : 2;
  applyQuality();
};
for (const d of document.querySelectorAll('dialog')) {
  d.querySelector('.close').onclick = () => d.close();
  d.onclick = (e) => {
    const r = d.getBoundingClientRect();
    if (
      e.target === d &&
      (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
    )
      d.close();
  };
}
$('btn-mic').onclick = () => {
  if (!['cake', 'toCake'].includes(morphState)) changeScene('toCake');
  skipIntro();
  if (!candleLit) {
    candleLit = true;
    heartTime = -10;
    syncControls();
    return;
  }
  $('wish').showModal();
};
$('listen').onclick = listenForBreath;
$('wish').onclose = resetMic;
function blowOut() {
  $('wish').close();
  resetMic();
  candleLit = false;
  if (!heart) heart = createWishHeart();
  heartTime = sceneTime;
  launchFireworkShow();
  syncControls();
  notify('愿你所愿，皆能如愿 ✦');
}
$('blow').onclick = blowOut;

function photoURL(p) {
  return p.data || (p.local ? URL.createObjectURL(p.local) : 'photos/' + encodeURIComponent(p.file));
}
function readPhoto(p) {
  return new Promise((resolve, reject) => {
    const img = new Image(),
      url = photoURL(p);
    img.decoding = 'async';
    const finish = (ok) => {
      clearTimeout(timeout);
      img.onload = img.onerror = null;
      if (p.local) URL.revokeObjectURL(url);
      if (ok) resolve(img);
      else {
        img.removeAttribute('src');
        reject(Error(p.file));
      }
    };
    const timeout = setTimeout(() => finish(false), 15000);
    img.onload = () => finish(true);
    img.onerror = () => finish(false);
    img.src = url;
  });
}
// Limit decoded surfaces in memory and keep the order from the manifest.
async function loadAlbum(list) {
  const id = ++albumGeneration;
  if (!list.length) return;
  const textures = [];
  let skipped = 0;
  for (const p of list.slice(0, 24)) {
    if (id !== albumGeneration) break;
    try {
      const img = await readPhoto(p);
      const title = p.caption || p.file.replace(/\.[^.]+$/, '').slice(0, 24);
      const tex = createImagePolaroidTex(img, title, p.date || 'Birthday Memories');
      if (id === albumGeneration) renderer.initTexture(tex);
      textures.push(tex);
      await new Promise((resolve) => setTimeout(resolve, 35));
    } catch (e) {
      skipped++;
      console.warn('照片未加载', p.file, e);
    }
  }
  if (id !== albumGeneration) return textures.forEach((t) => t.dispose());
  if (textures.length) {
    stopSlide();
    focusCard(-1);
    surprisePhotos.forEach(disposePhotoCard);
    surprisePhotos = [];
    textures.forEach((tex) => addSurprisePhotoCard(tex));
    layoutSurprisePhotos();
  }
  if (skipped) notify('跳过 ' + skipped + ' 张无法加载的照片，请检查文件名及格式', 4500);
  else if (list.length > 24) notify('已展示前 24 张照片');
}

function setupTouch() {
  const dom = renderer.domElement;
  const held = new Map();
  let origin;
  const dist = () => {
    const [a, b] = held.values();
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  const scale = (value) => {
    zoom = Math.min(1.38, Math.max(0.68, value));
    positionCamera();
  };
  dom.addEventListener('pointerdown', (e) => {
    dom.setPointerCapture(e.pointerId);
    const pt = { x: e.clientX, y: e.clientY };
    held.set(e.pointerId, pt);
    if (held.size === 1) {
      isDragging = true;
      origin = prevMouse = pt;
      rotY = cakeGroup.rotation.y;
      dragMoved = false;
    } else {
      dragMoved = true;
      prevPinchDist = dist();
    }
  });
  dom.addEventListener('pointermove', (e) => {
    if (!held.has(e.pointerId)) return;
    const pt = { x: e.clientX, y: e.clientY };
    held.set(e.pointerId, pt);
    if (held.size > 1) {
      const d = dist();
      if (prevPinchDist && d > 4) scale((zoom * prevPinchDist) / d);
      prevPinchDist = d;
    } else {
      if (Math.hypot(pt.x - origin.x, pt.y - origin.y) > 6) dragMoved = true;
      rotY += (pt.x - prevMouse.x) * 0.008;
      rotX = Math.max(-0.4, Math.min(0.65, rotX + (pt.y - prevMouse.y) * 0.004));
      prevMouse = pt;
    }
  });
  function end(e) {
    if (!held.delete(e.pointerId)) return;
    if (held.size) {
      prevMouse = held.values().next().value;
      return;
    }
    isDragging = false;
    prevPinchDist = null;
    if (dragMoved || e.type !== 'pointerup' || morphState !== 'openGift') return;
    const box = dom.getBoundingClientRect();
    pointer.set((2 * (e.clientX - box.left)) / box.width - 1, 1 - (2 * (e.clientY - box.top)) / box.height);
    raycaster.setFromCamera(pointer, camera);
    const hit = raycaster.intersectObjects(surprisePhotos)[0];
    const idx = hit ? surprisePhotos.indexOf(hit.object) : -1;
    stopSlide();
    focusCard(idx === focusedPhotoIdx ? -1 : idx);
  }
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) dom.addEventListener(name, end);
  dom.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      scale(zoom + e.deltaY * 0.00055);
    },
    { passive: false },
  );
  window.addEventListener('resize', resizeScene);
  document.addEventListener('keydown', (e) => {
    if (document.querySelector('dialog[open]') || morphState !== 'openGift') return;
    if (e.key === 'Escape') $('put-back').click();
    if (e.key === 'ArrowLeft') $('prev').click();
    if (e.key === 'ArrowRight') $('next').click();
  });
}

let draftPhotos = [];
$('btn-edit').onclick = () => {
  $('options').close();
  $('input-lines').value = lines.join('\n');
  $('gift-photo-upload').value = '';
  draftPhotos = photos;
  $('photo-info').textContent = photos.length
    ? '已配置 ' + photos.length + ' 张照片'
    : '当前使用 6 张默认祝福卡';
  $('editor').showModal();
};
$('gift-photo-upload').onchange = (e) => {
  if (!e.target.files.length) return;
  draftPhotos = Array.from(e.target.files)
    .slice(0, 24)
    .map((local) => ({ file: local.name, local }));
  $('photo-info').textContent = '已选 ' + draftPhotos.length + ' 张照片（最多 24 张），预览时替换相册';
};
function draftLines() {
  const value = $('input-lines')
    .value.split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
  return value.length ? value : lines;
}
function saveAs(blob, name) {
  const a = document.createElement('a');
  a.download = name;
  a.href = URL.createObjectURL(blob);
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
$('apply').onclick = () => {
  $('editor').close();
  lines = draftLines();
  replay();
  if (draftPhotos !== photos) {
    photos = draftPhotos;
    loadAlbum(photos);
  }
};
$('download-config').onclick = () => {
  const config = { lines: draftLines(), photos: draftPhotos.map(({ local, data, ...item }) => item) };
  saveAs(
    new Blob(['window.BIRTHDAY = ' + JSON.stringify(config, null, 2) + ';\n'], {
      type: 'text/javascript;charset=utf-8',
    }),
    'config.js',
  );
};

// Optional portable copy. Keep the GitHub deployment separate from this export.
async function fetchLocal(path) {
  const r = await fetch(path);
  if (!r.ok) throw Error(path);
  return r;
}
async function dataURL(path) {
  const blob = await (await fetchLocal(path)).blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}
async function exportPage() {
  const btn = $('export');
  btn.disabled = true;
  const status = $('photo-info');
  status.textContent = '正在打包祝福、照片和音乐…';
  try {
    const config = { lines: draftLines(), photos: [] };
    const requested = draftPhotos.slice(0, 24);
    for (const p of requested) {
      const img = await readPhoto(p);
      const scale = Math.min(1, 1100 / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      const { local, ...entry } = p;
      config.photos.push({ ...entry, data: canvas.toDataURL('image/jpeg', 0.88) });
    }
    const configCode =
      'window.standalone=true;window.BIRTHDAY=' + JSON.stringify(config).replace(/</g, '\\u003c') + ';';
    if (offlineTemplate) {
      offlineTemplate.querySelector('#birthday-config').textContent = configCode;
      saveAs(
        new Blob(['<!doctype html>\n', offlineTemplate.outerHTML], { type: 'text/html;charset=utf-8' }),
        '星光来信.html',
      );
      status.textContent = '已导出可离线打开的单页。';
      return;
    }
    const doc = new DOMParser().parseFromString(await (await fetchLocal('index.html')).text(), 'text/html');
    const licenses = await Promise.all(
      ['vendor/three-LICENSE.txt', 'vendor/OFL.txt'].map(async (path) => (await fetchLocal(path)).text()),
    );
    const notice = doc.createElement('script');
    notice.type = 'text/plain';
    notice.textContent = licenses.join('\n');
    doc.head.appendChild(notice);
    const style = doc.createElement('style');
    const font = await dataURL('vendor/great-vibes.woff2');
    style.textContent = (await (await fetchLocal('style.css')).text()).replace(
      'vendor/great-vibes.woff2',
      font,
    );
    doc.querySelector('link[rel="stylesheet"]').replaceWith(style);
    doc.querySelector('#song').src = await dataURL('assets/birthday.wav');
    for (const script of doc.querySelectorAll('script[src]')) {
      const src = script.getAttribute('src');
      if (src === 'config.js') script.id = 'birthday-config';
      const code = src === 'config.js' ? configCode : await (await fetchLocal(src)).text();
      script.removeAttribute('src');
      script.textContent = code.replace(/<\/script/gi, '<\\/script');
    }
    saveAs(
      new Blob(['<!doctype html>\n', doc.documentElement.outerHTML], { type: 'text/html;charset=utf-8' }),
      '星光来信.html',
    );
    status.textContent = '已导出可离线打开的单页。手势识别请使用 GitHub Pages 版本。';
  } catch (e) {
    status.textContent = '导出未完成，请检查照片名称和网络，并在网站上操作。';
    console.warn(e);
  } finally {
    btn.disabled = false;
  }
}
$('export').onclick = exportPage;
if (window.standalone || location.protocol === 'file:') {
  $('export').hidden = !window.standalone;
  $('btn-hand').hidden = true;
}

function releaseMedia() {
  stopGestures();
  resetMic();
  stopSlide();
  if ($('wish').open) $('wish').close();
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) releaseMedia();
});
window.addEventListener('pagehide', releaseMedia);
function boot() {
  const sky = $('sky');
  for (let i = 0; i < 245; i++) {
    const star = document.createElement('i'),
      big = i % 13 === 0;
    const size = big ? 6 + Math.random() * 11 : Math.random() * 1.9 + 0.6;
    if (big) star.className = 'star';
    star.style.cssText =
      'width:' +
      size +
      'px;height:' +
      size +
      'px;top:' +
      Math.random() * 99 +
      '%;left:' +
      Math.random() * 99 +
      '%;opacity:' +
      (Math.random() * 0.58 + 0.22);
    sky.appendChild(star);
  }
  init();
  setupTouch();
  elapsedSeq = 12;
  $('type-lines-container').textContent = '生日快乐，今天你是主角';
  animate(performance.now());
  $('start').innerHTML = '开启祝福 <svg><use href="#arrow"/></svg>';
  $('start').disabled = false;
  $('start').onclick = () => {
    if (!soundChosen) playMusic();
    cover = false;
    document.body.classList.remove('cover');
    $('welcome').hidden = true;
    $('dock').hidden = false;
    replay();
  };
  loadAlbum(photos);
}
try {
  boot();
} catch (e) {
  console.error(e);
  $('start').textContent = '重新加载';
  $('start').disabled = false;
  $('start').onclick = () => location.reload();
  $('begin-tip').textContent = '3D 画面加载失败，请使用支持 WebGL 的浏览器';
}
