// One session owns its stream, worker and timers. All late results are discarded.
function stopGestures() {
  if (!gestureCtrl) return;
  const session = gestureCtrl;
  gestureCtrl = null;
  lastHandX = null;
  handVelocityX = 0;
  clearTimeout(session.limit);
  clearTimeout(session.tick);
  session.worker?.terminate();
  session.stream?.getTracks().forEach((track) => track.stop());
  $('webcam-video').srcObject = null;
  $('camera-panel').hidden = true;
  document.body.classList.remove('hands');
  $('btn-hand').setAttribute('aria-pressed', 'false');
  $('btn-hand').querySelector('span').textContent = '手势';
  applyQuality();
}

async function toggleGestures() {
  if (gestureCtrl) return stopGestures();
  if (
    !window.isSecureContext ||
    !navigator.mediaDevices?.getUserMedia ||
    location.protocol === 'file:' ||
    window.standalone
  ) {
    return notify('手势需要 HTTPS 网站或 localhost，仍可点击拆礼物');
  }
  if (!window.Worker || !window.createImageBitmap || !window.OffscreenCanvas) {
    return notify('此浏览器不支持后台识别，请用点击或拖动');
  }
  const session = (gestureCtrl = { pending: null, count: 0, held: null, lastAction: -1000 });
  const active = () => gestureCtrl === session;
  const video = $('webcam-video');
  const badge = $('gesture-badge');
  $('camera-panel').hidden = false;
  document.body.classList.add('hands');
  $('btn-hand').setAttribute('aria-pressed', 'true');
  $('btn-hand').querySelector('span').textContent = '关闭手势';
  badge.textContent = '等待摄像头授权';
  applyQuality();
  function fail(message, error) {
    if (!active()) return;
    if (error) console.warn('手势', error);
    stopGestures();
    notify(message);
  }
  function timeout(ms, message) {
    clearTimeout(session.limit);
    session.limit = setTimeout(() => fail(message), ms);
  }
  // Backpressure: one frame at a time, no backlog even on slower devices.
  async function sendFrame() {
    if (!active()) return;
    if (video.readyState < 2 || video.currentTime === session.videoTime) {
      session.tick = setTimeout(sendFrame, 100);
      return;
    }
    session.videoTime = video.currentTime;
    session.sent = performance.now();
    try {
      const frame = await createImageBitmap(video);
      if (!active()) return frame.close();
      session.worker.postMessage({ frame, timestamp: session.sent }, [frame]);
    } catch (e) {
      fail('识别中断，可继续点按操作', e);
    }
  }
  try {
    timeout(25000, '摄像头请求超时，可重新开启');
    const stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: 'user',
        width: { ideal: 320 },
        height: { ideal: 240 },
        frameRate: { ideal: 12, max: 16 },
      },
      audio: false,
    });
    if (!active()) return stream.getTracks().forEach((track) => track.stop());
    session.stream = stream;
    stream.getVideoTracks()[0].onended = () => fail('摄像头已关闭');
    video.srcObject = stream;
    await video.play();
    if (!active()) return;
    badge.textContent = '正在加载手势模型';
    timeout(60000, '模型加载超时，可继续点击拆礼物');
    const worker = (session.worker = new Worker('./hand-worker.js'));
    worker.onerror = (e) => fail('手势模型未能启动，可直接点按', e.message);
    worker.onmessage = ({ data }) => {
      if (!active()) return;
      if (data.error) return fail('手势识别失败，请使用点按', data.error);
      timeout(10000, '手势检测暂停，请重新开启');
      if (data.ready) {
        badge.textContent = '请伸出手掌';
        return sendFrame();
      }
      if (!document.querySelector('dialog[open]')) recognize(session, data.points, badge);
      const cost = performance.now() - session.sent;
      const interval = focusedPhotoIdx < 0 ? 145 : 200;
      session.tick = setTimeout(sendFrame, Math.max(65, interval - cost, cost * 0.7));
    };
    worker.postMessage({ init: true });
  } catch (e) {
    fail('摄像头不可用，仍可点击拆礼物', e);
  }
}

function recognize(state, lm, badge) {
  if (!lm) {
    lastHandX = null;
    state.pending = null;
    state.count = 0;
    state.held = null;
    badge.textContent = '请伸出手掌';
    return;
  }
  const dist = (a, b) => Math.hypot(lm[a].x - lm[b].x, lm[a].y - lm[b].y);
  const fingers = [8, 12, 16, 20].map((t) => dist(t, 0) > dist(t - 2, 0) * 1.15);
  const count = fingers.filter(Boolean).length;
  const ratio = dist(4, 8) / Math.max(0.01, dist(9, 0));
  let action = '挥手';
  if (!count) action = '握拳';
  else if (ratio < (state.held === '捏合' ? 0.4 : 0.29) && fingers.slice(1).filter(Boolean).length >= 2)
    action = '捏合';
  else if (count === 4) action = '张开';
  if (action !== '捏合' && focusedPhotoIdx < 0 && lastHandX !== null) {
    const dx = lm[0].x - lastHandX;
    if (Math.abs(dx) > 0.014) handVelocityX = Math.max(-0.12, Math.min(0.12, -dx * 0.8));
  }
  lastHandX = lm[0].x;
  if (state.pending === action) state.count++;
  else {
    state.pending = action;
    state.count = 1;
  }
  const now = performance.now();
  if (state.count < 2 || state.held === action || now - state.lastAction < 460) return;
  state.held = action;
  state.lastAction = now;
  badge.textContent = '已识别 · ' + action;
  if (action === '挥手') return;
  stopSlide();
  if (action === '握拳') {
    if (morphState !== 'gift' && morphState !== 'toGift') changeScene('toGift');
  } else if (action === '张开') {
    if (morphState !== 'openGift') changeScene('openGift');
    else focusCard(-1);
  } else {
    if (morphState !== 'openGift') changeScene('openGift');
    let closest = 0,
      min = Infinity;
    for (let i = 0; i < surprisePhotos.length; i++) {
      const d = surprisePhotos[i].getWorldPosition(_tmpFocusWorld).distanceToSquared(camera.position);
      if (d < min) {
        min = d;
        closest = i;
      }
    }
    focusCard(closest);
  }
}

let micSession;
function resetMic() {
  const m = micSession;
  micSession = null;
  if (m) {
    cancelAnimationFrame(m.raf);
    clearTimeout(m.limit);
    m.stream?.getTracks().forEach((track) => track.stop());
    m.context?.close().catch(() => {});
  }
  $('listen').disabled = false;
  $('mic-state').textContent = '只在本机检测音量，不录音。开启麦克风可能短暂影响音乐。';
}
async function listenForBreath() {
  if (micSession) return;
  const m = (micSession = {});
  const failed = () => {
    if (micSession !== m) return;
    resetMic();
    $('mic-state').textContent = '未检测到吹气或无法使用麦克风，试试点一下吹灭。';
  };
  $('listen').disabled = true;
  $('mic-state').textContent = '正在申请麦克风权限…';
  m.limit = setTimeout(failed, 18000);
  try {
    m.context = new (window.AudioContext || window.webkitAudioContext)();
    await m.context.resume();
    if (micSession !== m) return;
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, autoGainControl: false, noiseSuppression: false },
    });
    if (micSession !== m) return stream.getTracks().forEach((t) => t.stop());
    m.stream = stream;
    const analyser = m.context.createAnalyser();
    analyser.fftSize = 1024;
    m.source = m.context.createMediaStreamSource(stream);
    m.source.connect(analyser);
    const buf = new Float32Array(1024);
    const start = performance.now();
    let baseline = 0,
      samples = 0,
      first = 0;
    $('mic-state').textContent = '正在检测环境音，请稍候…';
    function check(now) {
      if (micSession !== m) return;
      analyser.getFloatTimeDomainData(buf);
      let sum = 0;
      for (const x of buf) sum += x * x;
      const rms = Math.sqrt(sum / buf.length);
      if (now - start < 700) {
        baseline += rms;
        samples++;
      } else {
        if (!m.ready) {
          $('mic-state').textContent = '现在，朝麦克风轻轻吹气吧';
          m.ready = true;
        }
        if (rms > Math.max(0.038, (baseline / Math.max(samples, 1)) * 2.5)) {
          if (!first) first = now;
          if (now - first > 180) return blowOut();
        } else first = 0;
      }
      m.raf = requestAnimationFrame(check);
    }
    m.raf = requestAnimationFrame(check);
  } catch (e) {
    failed();
  }
}
