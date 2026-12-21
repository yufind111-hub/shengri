// 全局 Three.js 对象
let scene, camera, renderer, composer, bloomPass;
let masterGroup, cakeGroup, bgStars, ambientStars, deepStarfield;
let cakePoints, candlePoints, flamePoints, introCoreSprite;
let introTrailSprites = [];
let introTrailHistory = [];
let glowTex, starTex;

// 预分配临时向量，避免在 animate 循环中频繁创建导致 GC 抖动
const _tmpCamFwd = new THREE.Vector3();
const _tmpFocusWorld = new THREE.Vector3();
const _tmpScaleVec = new THREE.Vector3();
const _tmpFocusScale = new THREE.Vector3(1.6, 1.6, 1.6);

// 蛋糕粒子构建数据
let cakeMeta = [];
let elapsedSeq = 0;
let morphState = 'cake'; // 'cake' | 'toGift' | 'gift' | 'toCake' | 'openGift'
let morphTimer = 0;
let typingStarted = false;
let typingFinished = false;
let typingTimer = null;
let fireworks = [];
let fireworkTimers = [];

// 打开礼盒后的照片墙与 3D 装饰配件
let giftSurpriseGroup = null;
let surprisePhotos = [];
let surpriseOrnaments = [];
let focusedPhotoIdx = -1;
let dragMoved = false;
let raycaster = null;
let pointer = null;

// 视角拖拽与双指缩放交互
let isDragging = false;
let prevMouse = { x: 0, y: 0 };
let prevPinchDist = null;
let rotY = 0;
let rotX = 0.24;
const DEFAULT_CAM_Z = 680;
const DEFAULT_ROT_X = 0.24;
// 摄像头手势识别状态
let handVelocityX = 0;
let lastHandX = null;

let gestureCtrl = null;

// 星空背景、火焰与礼盒变形元数据
let introBgDirs = [];
let ambientStarPhases = [];
let ambientStarBaseCol = [];
let deepStarPhases = [];
let deepStarBaseCol = [];
let flameMeta = [];
let giftMeta = [];

/**
 * 初始化 Three.js 场景、相机、渲染器、泛光管线与所有元素
 */
function init() {
  const container = document.getElementById('canvas-container');

  scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x060402, 0.00018);

  camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 1, 3500);
  camera.position.set(0, 120, DEFAULT_CAM_Z);
  camera.lookAt(0, 20, 0);

  renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true, powerPreference: 'default' });
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.setPixelRatio(1);
  renderer.toneMapping = THREE.NoToneMapping;

  container.appendChild(renderer.domElement);

  if (THREE.EffectComposer && THREE.UnrealBloomPass) {
    composer = new THREE.EffectComposer(renderer);
    composer.addPass(new THREE.RenderPass(scene, camera));
    bloomPass = new THREE.UnrealBloomPass(new THREE.Vector2(4, 4), 0.53, 0.45, 0.32);
    composer.addPass(bloomPass);
  }
  createTextures();

  masterGroup = new THREE.Group();
  scene.add(masterGroup);

  cakeGroup = new THREE.Group();
  masterGroup.add(cakeGroup);

  buildIntroStars();
  buildAmbientStars();
  buildDeepStarfield();
  buildStarlightCake();
  buildGiftSurpriseWorld();

  resizeScene();
}

const compact = matchMedia('(pointer:coarse)').matches || innerWidth < 700;
let autoTier = compact ? 1 : 2;
let tier = -1,
  frameCount = 0,
  budgetStart = 0,
  zoom = 1;
let lastFrame = 0,
  sceneTime = 0,
  cover = true,
  candleLit = true,
  heartTime = -10;
const modes = ['low', 'mid', 'high'];
function applyQuality(force = false) {
  const selected = modes.indexOf(document.getElementById('quality').value);
  const next = selected < 0 ? (gestureCtrl ? 0 : autoTier) : selected;
  if (!force && tier === next) return;
  tier = next;
  const ratio = Math.min(
    devicePixelRatio || 1,
    [1, 1.4, 2][tier],
    Math.sqrt([1300000, 2100000, 3900000][tier] / (innerWidth * innerHeight)),
  );
  renderer.setPixelRatio(ratio);
  renderer.setSize(innerWidth, innerHeight, false);
  if (composer && tier > 0) {
    composer.setPixelRatio(ratio);
    composer.setSize(innerWidth, innerHeight);
    bloomPass.setSize(
      Math.round(innerWidth * ratio * (tier === 1 ? 0.5 : 0.85)),
      Math.round(innerHeight * ratio * (tier === 1 ? 0.5 : 0.85)),
    );
  }
  surpriseOrnaments.forEach((orb, i) => (orb.visible = i < [18, 32, 48][tier]));
  frameCount = budgetStart = 0;
}
function resizeScene() {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  applyQuality(true);
  positionCamera();
}
function positionCamera() {
  const portrait = camera.aspect < 0.72;
  const base = Math.max(
    innerHeight < 610 ? 790 : DEFAULT_CAM_Z,
    (morphState === 'openGift' ? 338 : 284) / camera.aspect / 0.828,
  );
  camera.position.set(0, 102, base * zoom);
  camera.lookAt(0, cover ? (portrait ? 34 : 44) : portrait ? 64 : 56, 0);
  if (morphState === 'openGift') camera.lookAt(0, 20, 0);
  _tmpFocusScale.setScalar(
    Math.min(innerHeight < 740 && innerWidth <= 680 ? 1.43 : 1.64, 2.85 * camera.aspect),
  );
}

// Four static attributes and three blend weights keep per-frame uploads constant.
const uniforms = {
  timeV6: { value: 0 },
  revealV6: { value: 0 },
  weightsV6: { value: new THREE.Vector3(1, 0, 0) },
  fadeV6: { value: 1 },
};
const cakeWeight = new THREE.Vector3(1, 0, 0),
  giftWeight = new THREE.Vector3(0, 1, 0);
const scatterWeight = new THREE.Vector3(0, 0, 1),
  fromWeight = new THREE.Vector3();
function setupParticles(geo, mat) {
  const attr = (name, data, size) => geo.setAttribute(name, new THREE.Float32BufferAttribute(data, size));
  attr(
    'giftPosition',
    giftMeta.flatMap((g) => [g.x, g.y, g.z]),
    3,
  );
  attr(
    'giftColor',
    giftMeta.flatMap((g) => [g.r, g.g, g.b]),
    3,
  );
  attr(
    'spreadPosition',
    giftMeta.flatMap((g) => [g.sx, g.sy, g.sz]),
    3,
  );
  attr(
    'revealPhase',
    cakeMeta.flatMap((m, i) => [m.revealTime, i * 0.15]),
    2,
  );
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader =
      `
            attribute vec3 giftPosition,giftColor,spreadPosition;
            attribute vec2 revealPhase;
            uniform vec3 weightsV6;
            uniform float timeV6,revealV6,fadeV6;
        ` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
            vec3 transformed = position * weightsV6.x + giftPosition * weightsV6.y + spreadPosition * weightsV6.z;
            float age = revealV6-revealPhase.x;
            float light = .88+.14*sin(timeV6*3.5+revealPhase.y);
            light = mix(1.4,light,smoothstep(0.,.28,age))*smoothstep(0.,.07,age);
            float glint = pow(max(0.,sin(revealPhase.y*12.55+timeV6*2.2)),40.);
            vColor = mix(color,giftColor,weightsV6.y)*light*fadeV6*(.78+glint*1.35);
        `,
      );
  };
  cakeMeta = [];
  giftMeta = [];
}
function updateParticles(dt, t) {
  const weights = uniforms.weightsV6.value;
  const ease = (p) => p * p * (3 - 2 * p);
  morphTimer += dt;
  if (morphState === 'toCake' || morphState === 'toGift') {
    const toCake = morphState === 'toCake';
    if (morphTimer < 0.58) {
      weights.lerpVectors(fromWeight, scatterWeight, 1 - (1 - morphTimer / 0.58) ** 2);
    } else {
      const p = Math.min(1, (morphTimer - 0.58) / 0.84);
      weights.lerpVectors(scatterWeight, toCake ? cakeWeight : giftWeight, ease(p));
      if (p === 1) morphState = toCake ? 'cake' : 'gift';
    }
  } else if (morphState === 'openGift') {
    weights.lerpVectors(fromWeight, scatterWeight, ease(Math.min(1, morphTimer / 0.9)));
  }
  uniforms.timeV6.value = t;
  uniforms.revealV6.value = elapsedSeq;
  uniforms.fadeV6.value =
    (1 - 0.986 * weights.z) * (1 + 0.55 * (1 - ease(Math.min(1, Math.max(0, elapsedSeq - 8.4)))));
  cakePoints.visible =
    elapsedSeq > 1.8 && focusedPhotoIdx < 0 && !(morphState === 'openGift' && morphTimer > 1.1);
  cakePoints.material.size = tier === 0 ? 4.35 : 4.25;
}
function createWishHeart() {
  const pts = [];
  for (let i = 0; i < 950; i++) {
    const a = (i * 2 * Math.PI) / 950,
      r = 7.7 + Math.random() * 0.8;
    pts.push(
      16 * r * Math.sin(a) ** 3,
      r * (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)),
      (Math.random() - 0.5) * 12,
    );
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  const heart = new THREE.Points(
    geo,
    new THREE.PointsMaterial({
      map: glowTex,
      transparent: true,
      size: 7,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      color: 0xff647f,
    }),
  );
  scene.add(heart);
  return heart;
}
let heart;
/**
 * 创建柔光粒子贴图与四芒星贴图
 */
function createTextures() {
  const c1 = document.createElement('canvas');
  c1.width = 64;
  c1.height = 64;
  const ctx1 = c1.getContext('2d');
  const g1 = ctx1.createRadialGradient(32, 32, 0, 32, 32, 32);
  g1.addColorStop(0, 'rgba(255, 255, 255, 1)');
  g1.addColorStop(0.28, 'rgba(255, 244, 214, 0.85)');
  g1.addColorStop(0.62, 'rgba(245, 200, 110, 0.25)');
  g1.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx1.fillStyle = g1;
  ctx1.fillRect(0, 0, 64, 64);
  glowTex = new THREE.CanvasTexture(c1);

  const c2 = document.createElement('canvas');
  c2.width = 128;
  c2.height = 128;
  const ctx2 = c2.getContext('2d');
  const g2 = ctx2.createRadialGradient(64, 64, 0, 64, 64, 64);
  g2.addColorStop(0, 'rgba(255, 255, 255, 1)');
  g2.addColorStop(0.18, 'rgba(255, 250, 225, 0.9)');
  g2.addColorStop(0.45, 'rgba(255, 225, 150, 0.22)');
  g2.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx2.fillStyle = g2;
  ctx2.fillRect(0, 0, 128, 128);

  ctx2.save();
  ctx2.translate(64, 64);
  for (let i = 0; i < 2; i++) {
    ctx2.rotate((i * Math.PI) / 2);
    const beam = ctx2.createLinearGradient(-62, 0, 62, 0);
    beam.addColorStop(0, 'rgba(255,255,255,0)');
    beam.addColorStop(0.5, 'rgba(255,255,255,0.95)');
    beam.addColorStop(1, 'rgba(255,255,255,0)');
    ctx2.fillStyle = beam;
    ctx2.beginPath();
    ctx2.ellipse(0, 0, 62, 3.0, 0, 0, Math.PI * 2);
    ctx2.fill();
  }
  ctx2.restore();
  starTex = new THREE.CanvasTexture(c2);
}

/**
 * 开场汇聚星尘 + 中心绘制光点及拖尾
 */
function buildIntroStars() {
  const count = 900;
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  introBgDirs = [];

  for (let i = 0; i < count; i++) {
    const r = 180 + Math.random() * 420;
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    const x = r * Math.sin(phi) * Math.cos(theta);
    const y = r * Math.cos(phi) + 10;
    const z = r * Math.sin(phi) * Math.sin(theta);
    introBgDirs.push({ x, y, z });
    pos[i * 3] = x;
    pos[i * 3 + 1] = y;
    pos[i * 3 + 2] = z;

    const c = new THREE.Color(i % 2 === 0 ? 0xfef3c7 : 0xfbbf24);
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  bgStars = new THREE.Points(
    geo,
    new THREE.PointsMaterial({
      size: 5.5,
      map: glowTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  scene.add(bgStars);

  introCoreSprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: starTex,
      color: 0xfffbeb,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  introCoreSprite.position.set(0, 10, 0);
  cakeGroup.add(introCoreSprite);

  introTrailSprites = [];
  for (let i = 0; i < 16; i++) {
    const sp = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTex,
        color: 0xfde68a,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    cakeGroup.add(sp);
    introTrailSprites.push(sp);
  }
}

/**
 * 近景/中景持续闪烁的环境繁星
 */
function buildAmbientStars() {
  const count = 900;
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  ambientStarPhases = [];
  ambientStarBaseCol = [];
  const palette = [0xffffff, 0xfef08a, 0xbae6fd, 0xfbcfe8];

  for (let i = 0; i < count; i++) {
    const r = 680 + Math.random() * 880;
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    pos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    pos[i * 3 + 1] = r * Math.cos(phi);
    pos[i * 3 + 2] = -Math.abs(r * Math.sin(phi) * Math.sin(theta)) - 180;

    const c = new THREE.Color(palette[i % palette.length]);
    col[i * 3] = ambientStarBaseCol[i * 3] = c.r;
    col[i * 3 + 1] = ambientStarBaseCol[i * 3 + 1] = c.g;
    col[i * 3 + 2] = ambientStarBaseCol[i * 3 + 2] = c.b;
    ambientStarPhases.push(Math.random() * Math.PI * 2);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  ambientStars = new THREE.Points(
    geo,
    new THREE.PointsMaterial({
      size: 7.5,
      map: glowTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.88,
      fog: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  scene.add(ambientStars);
}

/**
 * 远景四芒星深空星野
 */
function buildDeepStarfield() {
  const count = 420;
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  deepStarPhases = [];
  deepStarBaseCol = [];
  const palette = [0xffffff, 0xfef3c7, 0xe0f2fe];

  for (let i = 0; i < count; i++) {
    const r = 900 + Math.random() * 1100;
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    pos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    pos[i * 3 + 1] = r * Math.cos(phi);
    pos[i * 3 + 2] = -Math.abs(r * Math.sin(phi) * Math.sin(theta)) - 220;

    const c = new THREE.Color(palette[i % palette.length]);
    col[i * 3] = deepStarBaseCol[i * 3] = c.r;
    col[i * 3 + 1] = deepStarBaseCol[i * 3 + 1] = c.g;
    col[i * 3 + 2] = deepStarBaseCol[i * 3 + 2] = c.b;
    deepStarPhases.push(Math.random() * Math.PI * 2);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  deepStarfield = new THREE.Points(
    geo,
    new THREE.PointsMaterial({
      size: 16.0,
      map: starTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.92,
      fog: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  scene.add(deepStarfield);
}

/**
 * 辅助函数：生成单层蛋糕的奶油侧面、珍珠边、花边与玫瑰装饰
 */
function buildTier(radius, yBottom, yTop, startTime, duration, roseCount, addPt) {
  const h = yTop - yBottom;
  const ringPts = Math.floor(radius * 7.5);

  for (let i = 0; i < ringPts; i++) {
    const norm = i / ringPts;
    const a = norm * Math.PI * 2;
    const rt = startTime + norm * duration;
    const x = Math.cos(a) * radius;
    const z = Math.sin(a) * radius;

    addPt(x, yTop, z, 0xfffbeb, rt, 1.5);
    addPt(x, yBottom, z, 0xfde68a, rt, 1.25);

    const colSteps = 3;
    for (let s = 0; s < colSteps; s++) {
      const yFrac = Math.random();
      const y = yBottom + yFrac * h;
      const wave = Math.sin(a * 14) * 1.6;
      const rSide = radius + wave * 0.4;
      const colHex = yFrac > 0.72 ? 0xfff1f2 : yFrac > 0.35 ? 0xf67387 : 0xfdbd54;
      addPt(Math.cos(a) * rSide, y, Math.sin(a) * rSide, colHex, rt, 0.78);
    }

    if (i % 2 === 0) {
      const laceDrop = Math.abs(Math.sin(a * 12)) * 9.5;
      addPt(Math.cos(a) * (radius + 0.8), yTop - laceDrop, Math.sin(a) * (radius + 0.8), 0xfff8dc, rt, 1.1);
    }

    if (i % 3 === 0) {
      const rr = Math.sqrt(Math.random()) * (radius - 2.5);
      addPt(Math.cos(a) * rr, yTop + 0.3, Math.sin(a) * rr, 0xfff8dc, rt, 0.68);
    }
  }

  for (let r = 0; r < roseCount; r++) {
    const a = (r / roseCount) * Math.PI * 2;
    const rt = startTime + (r / roseCount) * duration;
    const rx = Math.cos(a) * (radius - 4.5);
    const rz = Math.sin(a) * (radius - 4.5);
    for (let p = 0; p < 20; p++) {
      const pa = (p / 20) * Math.PI * 2;
      const pr = 1.6 + Math.random() * 4.2;
      addPt(
        rx + Math.cos(pa) * pr,
        yTop + 2.2 + Math.random() * 4.2,
        rz + Math.sin(pa) * pr,
        p % 2 === 0 ? 0xfda4af : 0xf43f5e,
        rt,
        1.35,
      );
    }
  }
}
/**
 * 构建三层星光粒子生日蛋糕 + 居中七彩蜡烛 + 立体礼盒变形目标
 */
function buildStarlightCake() {
  if (cakePoints) {
    cakeGroup.remove(cakePoints);
    cakePoints.geometry.dispose();
    cakePoints.material.dispose();
  }
  if (candlePoints) {
    cakeGroup.remove(candlePoints);
    candlePoints.geometry.dispose();
    candlePoints.material.dispose();
  }
  if (flamePoints) {
    cakeGroup.remove(flamePoints);
    flamePoints.geometry.dispose();
    flamePoints.material.dispose();
  }

  cakeMeta = [];
  flameMeta = [];
  const positions = [];
  const colors = [];

  const addPt = (x, y, z, hex, revealTime, intensity = 1.0) => {
    const c = new THREE.Color(hex).multiplyScalar(intensity * 1.68);
    positions.push(x, y, z);
    colors.push(c.r, c.g, c.b);
    cakeMeta.push({ x, y, z, r: c.r, g: c.g, b: c.b, revealTime });
  };

  // 1. 底部托盘 (1.8s ~ 3.0s)
  for (let i = 0; i < 650; i++) {
    const a = (i / 650) * Math.PI * 2;
    const norm = i / 650;
    addPt(Math.cos(a) * 122, -58, Math.sin(a) * 122, 0xffffff, 1.8 + norm * 1.2, 1.8);
    if (i % 2 === 0) {
      const r = Math.sqrt(Math.random()) * 118;
      addPt(Math.cos(a) * r, -58, Math.sin(a) * r, 0xfde68a, 1.8 + norm * 1.2, 0.9);
    }
  }

  // 2. 第一层蛋糕 (3.0s ~ 4.6s)
  buildTier(98, -56, -4, 3.0, 1.6, 12, addPt);
  // 3. 第二层蛋糕 (4.6s ~ 6.0s)
  buildTier(70, -4, 42, 4.6, 1.4, 9, addPt);
  // 4. 第三层蛋糕 (6.0s ~ 7.2s)
  buildTier(44, 42, 76, 6.0, 1.2, 6, addPt);

  // 生成与蛋糕粒子数量一一对应的 3D 立体礼盒目标坐标
  giftMeta = [];
  const boxHalf = 68;
  const boxBottom = -62;
  const boxTop = 48;
  const boxHeight = boxTop - boxBottom;
  const totalPts = cakeMeta.length;
  const scatterR = 260;

  for (let i = 0; i < totalPts; i++) {
    const p = i / totalPts;
    let gx = 0,
      gy = 0,
      gz = 0,
      gr = 1,
      gg = 0.85,
      gb = 0.55;

    if (p < 0.22) {
      const edgeIdx = i % 12;
      const t = Math.random();
      const j = () => (Math.random() - 0.5) * 2.2;
      if (edgeIdx < 4) {
        if (edgeIdx === 0) {
          gx = -boxHalf + t * 2 * boxHalf;
          gy = boxBottom + j();
          gz = -boxHalf + j();
        } else if (edgeIdx === 1) {
          gx = -boxHalf + t * 2 * boxHalf;
          gy = boxBottom + j();
          gz = boxHalf + j();
        } else if (edgeIdx === 2) {
          gx = -boxHalf + j();
          gy = boxBottom + j();
          gz = -boxHalf + t * 2 * boxHalf;
        } else {
          gx = boxHalf + j();
          gy = boxBottom + j();
          gz = -boxHalf + t * 2 * boxHalf;
        }
      } else if (edgeIdx < 8) {
        if (edgeIdx === 4) {
          gx = -boxHalf + t * 2 * boxHalf;
          gy = boxTop + j();
          gz = -boxHalf + j();
        } else if (edgeIdx === 5) {
          gx = -boxHalf + t * 2 * boxHalf;
          gy = boxTop + j();
          gz = boxHalf + j();
        } else if (edgeIdx === 6) {
          gx = -boxHalf + j();
          gy = boxTop + j();
          gz = -boxHalf + t * 2 * boxHalf;
        } else {
          gx = boxHalf + j();
          gy = boxTop + j();
          gz = -boxHalf + t * 2 * boxHalf;
        }
      } else {
        const sx = edgeIdx === 8 || edgeIdx === 9 ? -boxHalf : boxHalf;
        const sz = edgeIdx === 8 || edgeIdx === 10 ? -boxHalf : boxHalf;
        gx = sx + j();
        gy = boxBottom + t * boxHeight;
        gz = sz + j();
      }
      const c = new THREE.Color(0xffd700).multiplyScalar(3.6);
      gr = c.r;
      gg = c.g;
      gb = c.b;
    } else if (p < 0.62) {
      const face = i % 6;
      const u = (Math.random() - 0.5) * 2 * boxHalf;
      const v = (Math.random() - 0.5) * 2 * boxHalf;
      const h = boxBottom + Math.random() * boxHeight;
      if (face === 0) {
        gx = boxHalf;
        gy = h;
        gz = u;
      } else if (face === 1) {
        gx = -boxHalf;
        gy = h;
        gz = u;
      } else if (face === 2) {
        gx = u;
        gy = h;
        gz = boxHalf;
      } else if (face === 3) {
        gx = u;
        gy = h;
        gz = -boxHalf;
      } else if (face === 4) {
        gx = u;
        gy = boxTop;
        gz = v;
      } else {
        gx = u;
        gy = boxBottom;
        gz = v;
      }

      const c = new THREE.Color(0xffd700).multiplyScalar(1.45);
      gr = c.r;
      gg = c.g;
      gb = c.b;
    } else if (p < 0.8) {
      const face = i % 6;
      const onX = Math.floor(i / 6) % 2 === 0;
      const ribbonW = (Math.random() - 0.5) * 14;
      if (face === 0) {
        gx = onX ? ribbonW : (Math.random() - 0.5) * 2 * (boxHalf + 2);
        gy = boxTop + 2;
        gz = onX ? (Math.random() - 0.5) * 2 * (boxHalf + 2) : ribbonW;
      } else if (face === 1) {
        gx = onX ? ribbonW : (Math.random() - 0.5) * 2 * (boxHalf + 2);
        gy = boxBottom - 2;
        gz = onX ? (Math.random() - 0.5) * 2 * (boxHalf + 2) : ribbonW;
      } else if (face === 2) {
        gx = ribbonW;
        gy = boxBottom + Math.random() * (boxHeight + 4) - 2;
        gz = boxHalf + 2;
      } else if (face === 3) {
        gx = ribbonW;
        gy = boxBottom + Math.random() * (boxHeight + 4) - 2;
        gz = -boxHalf - 2;
      } else if (face === 4) {
        gx = boxHalf + 2;
        gy = boxBottom + Math.random() * (boxHeight + 4) - 2;
        gz = ribbonW;
      } else {
        gx = -boxHalf - 2;
        gy = boxBottom + Math.random() * (boxHeight + 4) - 2;
        gz = ribbonW;
      }
      const c = new THREE.Color(0xff2a4b).multiplyScalar(5.2);
      gr = c.r;
      gg = c.g;
      gb = c.b;
    } else {
      const sub = (p - 0.8) / 0.2;
      if (sub < 0.12) {
        const r = Math.random() * 8;
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(2 * Math.random() - 1);
        gx = r * Math.sin(phi) * Math.cos(theta);
        gy = boxTop + 10 + r * Math.cos(phi) * 0.8;
        gz = r * Math.sin(phi) * Math.sin(theta);
      } else if (sub < 0.72) {
        const loopSide = i % 2 === 0 ? 1 : -1;
        const t = Math.random() * Math.PI;
        const loopLen = 40;
        const loopHeight = Math.sin(t) * 20;
        const width = (Math.random() - 0.5) * 10;
        gx = loopSide * (Math.sin(t) * loopLen);
        gy = boxTop + 10 + Math.sin(t * 2) * 8 + loopHeight * 0.65 + (Math.random() - 0.5) * 3;
        gz = width + (Math.random() - 0.5) * 4;
      } else {
        const tailSide = i % 2 === 0 ? 1 : -1;
        const u = Math.random();
        gx = tailSide * (8 + u * 34 + Math.sin(u * Math.PI) * 5);
        gy = boxTop + 8 - u * 16;
        gz = 16 + u * 28 + (Math.random() - 0.5) * 6;
      }
      const c = new THREE.Color(0xff2a4b).multiplyScalar(5.4);
      gr = c.r;
      gg = c.g;
      gb = c.b;
    }

    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    const sr = scatterR * (0.45 + Math.random() * 0.9);
    giftMeta.push({
      x: gx,
      y: gy,
      z: gz,
      r: gr,
      g: gg,
      b: gb,
      sx: sr * Math.sin(phi) * Math.cos(theta),
      sy: sr * Math.cos(phi) + 10,
      sz: sr * Math.sin(phi) * Math.sin(theta),
    });
  }

  const cakeGeo = new THREE.BufferGeometry();
  cakeGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  cakeGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));

  cakePoints = new THREE.Points(
    cakeGeo,
    new THREE.PointsMaterial({
      size: 4.0,
      map: glowTex,
      vertexColors: true,
      transparent: true,
      opacity: 1.0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  setupParticles(cakeGeo, cakePoints.material);
  cakePoints.frustumCulled = false;
  cakeGroup.add(cakePoints);

  // 5. 顶层居中七彩螺旋粒子蜡烛
  const cPos = [];
  const cCol = [];
  const candleHeight = 36;
  const candleRadius = 5.0;
  const candleBaseY = 76;
  const candleTopY = candleBaseY + candleHeight;
  const tempColor = new THREE.Color();

  for (let i = 0; i < 680; i++) {
    const p = i / 680;
    const y = candleBaseY + p * candleHeight;
    const a = Math.random() * Math.PI * 2;
    const r = candleRadius + (Math.random() - 0.5) * 0.85;
    cPos.push(Math.cos(a) * r, y, Math.sin(a) * r);

    const hue = (p * 1.8 + a / (Math.PI * 2)) % 1.0;
    tempColor.setHSL(hue, 0.95, 0.65).multiplyScalar(2.6);
    cCol.push(tempColor.r, tempColor.g, tempColor.b);
  }

  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2;
    cPos.push(Math.cos(a) * candleRadius, candleTopY, Math.sin(a) * candleRadius);
    cCol.push(4.8, 4.4, 3.6);
  }
  for (let i = 0; i < 24; i++) {
    cPos.push((Math.random() - 0.5) * 1.0, candleTopY + (i / 24) * 5.5, (Math.random() - 0.5) * 1.0);
    cCol.push(4.5, 4.0, 2.8);
  }

  const cGeo = new THREE.BufferGeometry();
  cGeo.setAttribute('position', new THREE.Float32BufferAttribute(cPos, 3));
  cGeo.setAttribute('color', new THREE.Float32BufferAttribute(cCol, 3));
  candlePoints = new THREE.Points(
    cGeo,
    new THREE.PointsMaterial({
      size: 4.0,
      map: glowTex,
      vertexColors: true,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  cakeGroup.add(candlePoints);

  // 6. 水滴状摇曳火焰粒子
  const fPos = [];
  const fCol = [];
  const flameBaseY = candleTopY + 4;
  for (let i = 0; i < 200; i++) {
    fPos.push(0, flameBaseY, 0);
    const c =
      i < 65 ? new THREE.Color(0xffffff) : i < 140 ? new THREE.Color(0xffe066) : new THREE.Color(0xff8c1a);
    fCol.push(c.r * 2.8, c.g * 2.4, c.b * 1.9);
    flameMeta.push({
      baseX: 0,
      baseY: flameBaseY,
      h: Math.pow(Math.random(), 0.9),
      angle: Math.random() * Math.PI * 2,
      rFactor: Math.sqrt(Math.random()),
      phase: Math.random() * Math.PI * 2,
      speed: 2.4 + Math.random() * 2.2,
    });
  }
  const fGeo = new THREE.BufferGeometry();
  fGeo.setAttribute('position', new THREE.Float32BufferAttribute(fPos, 3));
  fGeo.setAttribute('color', new THREE.Float32BufferAttribute(fCol, 3));
  flamePoints = new THREE.Points(
    fGeo,
    new THREE.PointsMaterial({
      size: 4.4,
      map: glowTex,
      vertexColors: true,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  cakeGroup.add(flamePoints);
}
/**
 * 生成拍立得相框纹理
 */
function drawPolaroidFrame(ctx, w, h, caption, date) {
  const paperGrad = ctx.createLinearGradient(0, 0, w, h);
  paperGrad.addColorStop(0, '#ffffff');
  paperGrad.addColorStop(1, '#faf6ee');
  ctx.fillStyle = paperGrad;
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = '#efe6d5';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, w - 4, h - 4);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#292524';
  ctx.font = 'italic bold 28px Georgia, serif';
  ctx.fillText(caption, w / 2, 535, 384);

  ctx.fillStyle = '#78716c';
  ctx.font = '500 17px Georgia, serif';
  ctx.fillText(date, w / 2, 578, 384);

  ctx.fillStyle = '#d97706';
  ctx.font = '18px serif';
  ctx.fillText('✦', 54, 556);
  ctx.fillText('✦', w - 54, 556);
}

function createDefaultPolaroidTex(cfg) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 620;
  const ctx = canvas.getContext('2d');
  drawPolaroidFrame(ctx, canvas.width, canvas.height, cfg.caption, cfg.date);

  const pad = 32,
    imgW = canvas.width - pad * 2,
    imgH = 440;
  ctx.save();
  ctx.beginPath();
  ctx.rect(pad, pad, imgW, imgH);
  ctx.clip();

  const grad = ctx.createLinearGradient(pad, pad, pad + imgW, pad + imgH);
  grad.addColorStop(0, cfg.colors[0]);
  grad.addColorStop(0.5, cfg.colors[1]);
  grad.addColorStop(1, cfg.colors[2]);
  ctx.fillStyle = grad;
  ctx.fillRect(pad, pad, imgW, imgH);

  for (let i = 0; i < 24; i++) {
    ctx.beginPath();
    ctx.arc(pad + Math.random() * imgW, pad + Math.random() * imgH, 8 + Math.random() * 24, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(255, 240, 190, ${0.08 + Math.random() * 0.16})`;
    ctx.fill();
  }

  ctx.textAlign = 'center';
  ctx.fillStyle = '#fef3c7';
  ctx.font = '96px serif';
  ctx.fillText(cfg.emoji, canvas.width / 2, pad + 205);
  ctx.font = 'bold 32px Georgia, serif';
  ctx.fillStyle = '#fde68a';
  ctx.fillText(cfg.title, canvas.width / 2, pad + 285);
  ctx.font = '21px "Noto Serif SC", sans-serif';
  ctx.fillStyle = 'rgba(254, 243, 199, 0.9)';
  ctx.fillText(cfg.subtitle, canvas.width / 2, pad + 330);
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function createImagePolaroidTex(img, caption, date) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 620;
  const ctx = canvas.getContext('2d');
  drawPolaroidFrame(ctx, canvas.width, canvas.height, caption, date);

  const pad = 32,
    boxW = canvas.width - pad * 2,
    boxH = 440;
  ctx.save();
  ctx.beginPath();
  ctx.rect(pad, pad, boxW, boxH);
  ctx.clip();

  ctx.fillStyle = '#f2ebe3';
  ctx.fillRect(pad, pad, boxW, boxH);
  const imgRatio = img.width / img.height;
  const boxRatio = boxW / boxH;
  let drawW, drawH, offsetX, offsetY;
  if (imgRatio < boxRatio) {
    drawH = boxH;
    drawW = boxH * imgRatio;
    offsetX = pad - (drawW - boxW) / 2;
    offsetY = pad;
  } else {
    drawW = boxW;
    drawH = boxW / imgRatio;
    offsetX = pad;
    offsetY = pad - (drawH - boxH) / 2;
  }
  ctx.drawImage(img, offsetX, offsetY, drawW, drawH);
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * 释放拍立得卡片的几何体、材质与纹理资源
 */
function disposePhotoCard(card) {
  if (!card) return;
  if (card.parent) card.parent.remove(card);
  if (card.geometry) card.geometry.dispose();
  if (Array.isArray(card.material)) {
    new Set(card.material).forEach((mat) => {
      if (mat.map) mat.map.dispose();
      mat.dispose();
    });
  } else if (card.material) {
    if (card.material.map) card.material.map.dispose();
    card.material.dispose();
  }
}

/**
 * 构建打开礼盒后的惊喜世界：立体拍立得照片墙 + 48 个金属质感 3D 装饰配件
 */
function buildGiftSurpriseWorld() {
  if (giftSurpriseGroup) {
    cakeGroup.remove(giftSurpriseGroup);
  }
  giftSurpriseGroup = new THREE.Group();
  giftSurpriseGroup.visible = false;
  cakeGroup.add(giftSurpriseGroup);

  surprisePhotos = [];
  surpriseOrnaments = [];
  raycaster = new THREE.Raycaster();
  pointer = new THREE.Vector2();

  if (!scene.getObjectByName('giftWarmLight')) {
    const amb = new THREE.AmbientLight(0xfff1d6, 0.9);
    amb.name = 'giftWarmLight';
    scene.add(amb);
    const dir = new THREE.DirectionalLight(0xffe8b3, 1.35);
    dir.position.set(160, 220, 240);
    scene.add(dir);
  }

  const sphereGeo = new THREE.SphereGeometry(7.2, 20, 20);
  const diamondGeo = new THREE.OctahedronGeometry(8.5, 0);
  const giftGeo = new THREE.BoxGeometry(10.5, 10.5, 10.5);
  const bellGeo = new THREE.ConeGeometry(6.8, 11.5, 16);

  const mats = [
    new THREE.MeshStandardMaterial({
      color: 0xffd700,
      metalness: 0.95,
      roughness: 0.1,
      emissive: 0xb45309,
      emissiveIntensity: 0.55,
    }),
    new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      metalness: 0.95,
      roughness: 0.08,
      emissive: 0xd97706,
      emissiveIntensity: 0.6,
    }),
    new THREE.MeshStandardMaterial({
      color: 0xe11d48,
      metalness: 0.82,
      roughness: 0.16,
      emissive: 0x9f1239,
      emissiveIntensity: 0.5,
    }),
    new THREE.MeshStandardMaterial({
      color: 0x059669,
      metalness: 0.85,
      roughness: 0.16,
      emissive: 0x065f46,
      emissiveIntensity: 0.45,
    }),
    new THREE.MeshStandardMaterial({
      color: 0xfb923c,
      metalness: 0.9,
      roughness: 0.12,
      emissive: 0x9a3412,
      emissiveIntensity: 0.5,
    }),
  ];

  const giftCanvas = document.createElement('canvas');
  giftCanvas.width = 128;
  giftCanvas.height = 128;
  const gCtx = giftCanvas.getContext('2d');
  gCtx.fillStyle = '#dc2626';
  gCtx.fillRect(0, 0, 128, 128);
  gCtx.fillStyle = '#ffd700';
  gCtx.fillRect(52, 0, 24, 128);
  gCtx.fillRect(0, 52, 128, 24);
  const giftBoxMat = new THREE.MeshStandardMaterial({
    map: new THREE.CanvasTexture(giftCanvas),
    metalness: 0.65,
    roughness: 0.22,
    emissive: 0x7f1d1d,
    emissiveIntensity: 0.42,
  });

  const ornamentCount = 48;
  for (let i = 0; i < ornamentCount; i++) {
    let geo = sphereGeo;
    let mat = mats[i % mats.length];
    if (i % 6 === 0) {
      geo = giftGeo;
      mat = giftBoxMat;
    } else if (i % 4 === 0) {
      geo = diamondGeo;
      mat = mats[i % 2];
    } else if (i % 5 === 0) {
      geo = bellGeo;
      mat = mats[0];
    }

    const mesh = new THREE.Mesh(geo, mat);
    mesh.scale.setScalar(0.38 + Math.random() * 0.42);
    const sPhi = Math.acos(2 * Math.random() - 1);
    const sTheta = Math.random() * Math.PI * 2;
    const sR = 95 + Math.random() * 105;
    const scatterPos = new THREE.Vector3(
      sR * Math.sin(sPhi) * Math.cos(sTheta),
      sR * Math.cos(sPhi) + 15,
      sR * Math.sin(sPhi) * Math.sin(sTheta),
    );
    mesh.position.set(0, 10, 0);
    mesh.userData = {
      scatterPos,
      phase: Math.random() * Math.PI * 2,
      rotSpeed: (Math.random() - 0.5) * 0.035,
    };
    giftSurpriseGroup.add(mesh);
    surpriseOrnaments.push(mesh);
  }

  const presetCards = [
    {
      caption: 'Happy Birthday',
      date: 'Special Day',
      emoji: '🎂',
      title: 'SWEET WISHES',
      subtitle: '愿你岁岁常欢愉',
      colors: ['#3b1d36', '#6b2158', '#1f0d1c'],
    },
    {
      caption: 'Starlight Night',
      date: 'Memory #2',
      emoji: '✨',
      title: 'SHINING STAR',
      subtitle: '每一刻都闪闪发光',
      colors: ['#0c4a6e', '#0284c7', '#082f49'],
    },
    {
      caption: 'Forever Young',
      date: 'Memory #3',
      emoji: '💐',
      title: 'ROSES & LOVE',
      subtitle: '被温柔与鲜花围绕',
      colors: ['#3f1d28', '#702940', '#210d14'],
    },
    {
      caption: 'Golden Time',
      date: 'Memory #4',
      emoji: '🎁',
      title: 'BEST SURPRISE',
      subtitle: '所有美好如期而至',
      colors: ['#2b1d0e', '#4a3219', '#170f07'],
    },
    {
      caption: 'Ocean Breeze',
      date: 'Memory #5',
      emoji: '🌊',
      title: 'FREE & HAPPY',
      subtitle: '奔赴山海与自由',
      colors: ['#1e3a8a', '#2563eb', '#172554'],
    },
    {
      caption: 'Make A Wish',
      date: 'Memory #6',
      emoji: '🕯️',
      title: 'LIGHT & HOPE',
      subtitle: '点亮心底所有愿望',
      colors: ['#0f2922', '#1e3a2f', '#091512'],
    },
  ];
  presetCards.forEach((cfg) => {
    addSurprisePhotoCard(createDefaultPolaroidTex(cfg), true);
  });
  layoutSurprisePhotos();
}

function addSurprisePhotoCard(tex, isDefault = false) {
  const geo = new THREE.BoxGeometry(48, 58, 1.5);
  const frontMat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.FrontSide });
  const backMat = new THREE.MeshStandardMaterial({ color: 0x3b181e, metalness: 0.7, roughness: 0.3 });
  const edgeMat = new THREE.MeshBasicMaterial({ color: 0xfffaf0 });
  const mesh = new THREE.Mesh(geo, [edgeMat, edgeMat, edgeMat, edgeMat, frontMat, backMat]);
  mesh.position.set(0, 10, 0);
  mesh.userData = {
    isDefault,
    scatterPos: new THREE.Vector3(),

    phase: Math.random() * Math.PI * 2,
  };
  giftSurpriseGroup.add(mesh);
  surprisePhotos.push(mesh);
}

function layoutSurprisePhotos() {
  const count = surprisePhotos.length;
  if (count === 0) return;

  surprisePhotos.forEach((card, idx) => {
    const angle = Math.PI / 2 - (idx / count) * Math.PI * 2 - cakeGroup.rotation.y;
    const r = 135 + (idx % 2) * 28;
    const y = (count > 10 ? (idx % 2 ? 52 : -45) : Math.sin(idx * 1.4) * 42) + 12;
    card.userData.scatterPos.set(Math.cos(angle) * r, y, Math.sin(angle) * r);
  });
}
/**
 * 发射一组不同颜色的彩色烟花
 */
function spawnFirework(x, y, z) {
  if (fireworks.length >= (tier === 0 ? 4 : 9)) return;
  const palettes = [
    [0xffffff, 0xffd700, 0xf59e0b],
    [0xfda4af, 0xf43f5e, 0xfef08a],
    [0x7dd3fc, 0x38bdf8, 0xe0f2fe],
    [0xd8b4fe, 0xa855f7, 0xfbcfe8],
    [0x6ee7b7, 0x34d399, 0xfef08a],
  ];
  const palette = palettes[Math.floor(Math.random() * palettes.length)];
  const count = 160;
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const baseCol = new Float32Array(count * 3);
  const vel = [];

  for (let i = 0; i < count; i++) {
    pos[i * 3] = x;
    pos[i * 3 + 1] = y;
    pos[i * 3 + 2] = z;

    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    const speed = 2.4 + Math.random() * 2.6;
    vel.push({
      x: speed * Math.sin(phi) * Math.cos(theta),
      y: speed * Math.sin(phi) * Math.sin(theta),
      z: speed * Math.cos(phi),
    });

    const c = new THREE.Color(palette[i % palette.length]).multiplyScalar(1.8);
    col[i * 3] = baseCol[i * 3] = c.r;
    col[i * 3 + 1] = baseCol[i * 3 + 1] = c.g;
    col[i * 3 + 2] = baseCol[i * 3 + 2] = c.b;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mesh = new THREE.Points(
    geo,
    new THREE.PointsMaterial({
      size: 8.5,
      map: starTex,
      vertexColors: true,
      transparent: true,
      opacity: 1.0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  scene.add(mesh);
  fireworks.push({ mesh, vel, baseCol, life: 1.0 });
}

function launchFireworkShow() {
  fireworkTimers.forEach(clearTimeout);
  fireworkTimers = [];
  const spots = [
    [-190, 140, -120],
    [170, 165, -140],
    [0, 195, -180],
    [-110, 110, -100],
  ];
  spots.forEach((p, idx) => {
    const tid = setTimeout(() => spawnFirework(p[0], p[1], p[2]), idx * 240);
    fireworkTimers.push(tid);
  });
}

/**
 * 重播完整动画序列
 */
function replay() {
  elapsedSeq = 0;
  morphState = 'cake';
  morphTimer = 0;
  focusedPhotoIdx = -1;

  // 清理未触发的烟花定时器
  fireworkTimers.forEach((id) => clearTimeout(id));
  fireworkTimers = [];

  // 重置视角
  rotY = 0;
  rotX = DEFAULT_ROT_X;
  camera.position.z = DEFAULT_CAM_Z;
  cakeGroup.rotation.set(DEFAULT_ROT_X, 0, 0);

  if (bgStars) bgStars.visible = true;

  if (giftSurpriseGroup) {
    surprisePhotos.forEach((card) => {
      if (card.parent !== giftSurpriseGroup) giftSurpriseGroup.attach(card);
    });
    giftSurpriseGroup.visible = false;
  }

  stopGestures();
  stopSlide();
  resetMic();
  zoom = 1;
  candleLit = true;
  heartTime = -10;
  syncControls();
  uniforms.weightsV6.value.copy(cakeWeight);
  positionCamera();
  fireworks.forEach((f) => (f.life = 0));
  typingStarted = false;
  typingFinished = false;
  clearInterval(typingTimer);
  const panel = document.getElementById('wishes-panel');
  if (panel) panel.classList.remove('visible');
  const container = document.getElementById('type-lines-container');
  if (container) container.innerHTML = '';

  cakeGroup.position.set(0, 0, 0);
  candlePoints.material.opacity = 0;
  flamePoints.material.opacity = 0;
  introTrailHistory = [];
  introTrailSprites.forEach((sp) => {
    sp.material.opacity = 0;
  });

  introCoreSprite.material.opacity = 0;
  bgStars.material.opacity = 0.72;
}
function animate(now) {
  requestAnimationFrame(animate);
  if (document.hidden) return;
  const interval = tier === 0 || cover ? 1000 / 30 : 1000 / 60;
  if (now - lastFrame < interval - 1.5) return;
  const dt = Math.min(0.09, (now - lastFrame) / 1000);
  lastFrame = now;
  if (!budgetStart) budgetStart = now;
  frameCount++;
  if (now - budgetStart > 2800) {
    const fps = (frameCount * 1000) / (now - budgetStart);
    if (!gestureCtrl && fps < (cover ? 22 : 28) && autoTier > 0) {
      autoTier--;
      applyQuality();
    }
    frameCount = 0;
    budgetStart = now;
  }
  sceneTime += dt;
  const tNow = sceneTime;
  if (!cover) elapsedSeq += dt;
  // --- 阶段 1 (0.0s ~ 1.55s)：星尘坍缩淡出（淡出后不再每帧上传 GPU） ---
  if (elapsedSeq < 1.55) {
    const bPos = bgStars.geometry.attributes.position.array;
    if (elapsedSeq < 1.1) {
      const gather = Math.pow(elapsedSeq / 1.1, 1.35);
      const pull = gather * 0.96;
      for (let i = 0; i < introBgDirs.length; i++) {
        const d = introBgDirs[i];
        bPos[i * 3] = d.x * (1 - pull);
        bPos[i * 3 + 1] = (d.y - 10) * (1 - pull) + 10;
        bPos[i * 3 + 2] = d.z * (1 - pull);
      }
      bgStars.material.opacity = 0.72;
      bgStars.geometry.attributes.position.needsUpdate = true;
    } else {
      const fadeOut = Math.max(0, 1 - (elapsedSeq - 1.1) / 0.45);
      bgStars.material.opacity = fadeOut * 0.72;
    }
    bgStars.rotation.y = tNow * 0.03;
  } else if (bgStars.visible) {
    bgStars.visible = false;
  }

  if (ambientStars) {
    ambientStars.rotation.y = tNow * 0.055;
    ambientStars.rotation.x = Math.sin(tNow * 0.18) * 0.06;

    const aCol = ambientStars.geometry.attributes.color.array;
    for (let i = 0; i < ambientStarPhases.length; i++) {
      const tw = 0.72 + 0.28 * Math.sin(tNow * 3.6 + ambientStarPhases[i]);
      aCol[i * 3] = ambientStarBaseCol[i * 3] * tw;
      aCol[i * 3 + 1] = ambientStarBaseCol[i * 3 + 1] * tw;
      aCol[i * 3 + 2] = ambientStarBaseCol[i * 3 + 2] * tw;
    }
    ambientStars.geometry.attributes.color.needsUpdate = true;
  }
  if (deepStarfield) {
    deepStarfield.rotation.y = -tNow * 0.042;
    const dCol = deepStarfield.geometry.attributes.color.array;
    for (let i = 0; i < deepStarPhases.length; i++) {
      const tw = 0.62 + 0.38 * Math.sin(tNow * 3.2 + deepStarPhases[i]);
      dCol[i * 3] = deepStarBaseCol[i * 3] * tw;
      dCol[i * 3 + 1] = deepStarBaseCol[i * 3 + 1] * tw;
      dCol[i * 3 + 2] = deepStarBaseCol[i * 3 + 2] * tw;
    }
    deepStarfield.geometry.attributes.color.needsUpdate = true;
  }

  // --- 计算“绘制光点”的连续平滑轨迹 ---
  if (elapsedSeq < 8.5) {
    const getGuidePos = (t) => {
      if (t < 1.4) return { x: 0, y: 10, z: 0 };
      if (t < 1.8) {
        const p = (t - 1.4) / 0.4;
        const e = p * p * (3 - 2 * p);
        return { x: 122 * e, y: 10 + (-58 - 10) * e, z: 0 };
      }
      if (t < 3.0) {
        const a = ((t - 1.8) / 1.2) * Math.PI * 2;
        return { x: Math.cos(a) * 122, y: -58, z: Math.sin(a) * 122 };
      }
      if (t < 4.6) {
        const a = ((t - 3.0) / 1.6) * Math.PI * 2;
        return { x: Math.cos(a) * 98, y: -4, z: Math.sin(a) * 98 };
      }
      if (t < 6.0) {
        const a = ((t - 4.6) / 1.4) * Math.PI * 2;
        return { x: Math.cos(a) * 70, y: 42, z: Math.sin(a) * 70 };
      }
      if (t < 7.2) {
        const a = ((t - 6.0) / 1.2) * Math.PI * 2;
        return { x: Math.cos(a) * 44, y: 76, z: Math.sin(a) * 44 };
      }
      return { x: 0, y: 105, z: 0 };
    };

    const gp = getGuidePos(elapsedSeq);
    if (elapsedSeq < 0.85) {
      introCoreSprite.material.opacity = 0;
      introCoreSprite.scale.set(1, 1, 1);
      introCoreSprite.position.set(0, 10, 0);
      introTrailHistory = [];
      introTrailSprites.forEach((sp) => {
        sp.material.opacity = 0;
      });
    } else if (elapsedSeq < 1.4) {
      const formP = (elapsedSeq - 0.85) / 0.55;
      const easeForm = formP * formP * (3 - 2 * formP);
      introCoreSprite.material.opacity = easeForm * 1.0;
      const cs = 10 + easeForm * 46 + Math.sin(tNow * 6) * 4 * easeForm;
      introCoreSprite.scale.set(cs, cs, 1);
      introCoreSprite.position.set(0, 10, 0);
      introTrailSprites.forEach((sp) => {
        sp.material.opacity = 0;
      });
    } else if (elapsedSeq < 7.2) {
      const headOpacity = Math.max(0.45, 1.0 * (1 - Math.max(0, (elapsedSeq - 6.9) / 0.3)));
      introCoreSprite.material.opacity = headOpacity;
      introCoreSprite.scale.set(32, 32, 1);
      introCoreSprite.position.set(gp.x, gp.y, gp.z);

      introTrailHistory.unshift({ x: gp.x, y: gp.y, z: gp.z });
      const maxHistory = introTrailSprites.length * 2 + 1;
      if (introTrailHistory.length > maxHistory) {
        introTrailHistory.length = maxHistory;
      }
      for (let i = 0; i < introTrailSprites.length; i++) {
        const hIdx = Math.min(introTrailHistory.length - 1, (i + 1) * 2);
        const pt = introTrailHistory[hIdx];
        const sp = introTrailSprites[i];
        if (pt) {
          const frac = 1 - i / introTrailSprites.length;
          sp.position.set(pt.x, pt.y, pt.z);
          const sz = 26 * Math.pow(frac, 1.15);
          sp.scale.set(sz, sz, 1);
          sp.material.opacity = headOpacity * 0.78 * Math.pow(frac, 1.35);
        }
      }
    } else {
      introCoreSprite.material.opacity *= 0.85;
      introTrailSprites.forEach((sp) => {
        sp.material.opacity *= 0.82;
      });
    }
  }

  updateParticles(dt, tNow);
  // --- 阶段 3 (7.1s 起)：七彩螺旋蜡烛亮起 + 动态水滴形摇曳火焰 ---
  if (elapsedSeq > 7.1) {
    const hideForGift = morphState === 'cake' || (morphState === 'toCake' && morphTimer > 1.0) ? 1 : 0;
    candlePoints.material.opacity = Math.min(1, (elapsedSeq - 7.1) / 0.8) * hideForGift;
    flamePoints.material.opacity = Math.min(1, (elapsedSeq - 7.4) / 0.5) * hideForGift;

    if (hideForGift > 0) {
      const fPos = flamePoints.geometry.attributes.position.array;
      const fCol = flamePoints.geometry.attributes.color.array;
      const flamePulse = 0.82 + 0.28 * Math.sin(tNow * 9.5) + 0.12 * Math.sin(tNow * 19.0);
      const heightPulse = 1.0 + 0.14 * Math.sin(tNow * 7.2);
      for (let i = 0; i < flameMeta.length; i++) {
        const fm = flameMeta[i];
        const h = fm.h;
        const profile = Math.pow(h, 0.45) * Math.pow(1 - h, 1.35) * 2.25;
        const r = 4.6 * profile * fm.rFactor;
        const sway = Math.sin(tNow * fm.speed + fm.phase) * h * 2.8;
        const flickerY = Math.cos(tNow * 6.5 + fm.phase) * h * 1.4;
        fPos[i * 3] = fm.baseX + Math.cos(fm.angle) * r + sway;
        fPos[i * 3 + 1] = fm.baseY + h * 18 * heightPulse + flickerY;
        fPos[i * 3 + 2] = Math.sin(fm.angle) * r + sway * 0.4;

        const core = 1 - fm.rFactor;
        fCol[i * 3] = (2.6 + core * 1.4) * flamePulse;
        fCol[i * 3 + 1] = (1.35 + core * 1.9 - h * 0.5) * flamePulse;
        fCol[i * 3 + 2] = (0.35 + core * 1.8 - h * 0.3) * flamePulse;
      }
      flamePoints.geometry.attributes.position.needsUpdate = true;
      flamePoints.geometry.attributes.color.needsUpdate = true;
    }
  }

  if (elapsedSeq > 1.8 && !isDragging && focusedPhotoIdx < 0) {
    cakeGroup.rotation.y += dt * (0.25 + handVelocityX * 60);
  }
  handVelocityX *= Math.pow(0.92, dt * 60);
  cakeGroup.rotation.x = rotX;
  if (isDragging) {
    cakeGroup.rotation.y = rotY;
  }

  if (!candleLit) flamePoints.material.opacity = 0;
  flamePoints.visible = flamePoints.material.opacity > 0;
  candlePoints.visible = candlePoints.material.opacity > 0;
  const age = tNow - heartTime;
  if (heart) {
    heart.visible = age < 3.3;
    if (heart.visible) {
      heart.position.set(0, 20 + age * 28, 0);
      heart.scale.setScalar(0.12 + 1.1 * (1 - Math.exp(-age * 3)));
      heart.material.opacity = Math.min(1, age * 5, (3.3 - age) * 0.7);
    }
  }
  // 更新打开礼盒后的立体拍立得照片墙与 48 个 3D 装饰配件动画
  if (morphState === 'openGift' && giftSurpriseGroup && giftSurpriseGroup.visible) {
    const lerpF = Math.min(1, dt * 3.8);
    surpriseOrnaments.forEach((orb) => {
      orb.position.lerp(orb.userData.scatterPos, lerpF);
      orb.position.y += Math.sin(tNow * 2.2 + orb.userData.phase) * 0.12;
      orb.rotation.y += orb.userData.rotSpeed;
      if (orb.material && orb.material.emissiveIntensity !== undefined) {
        orb.material.emissiveIntensity = 0.5 + Math.sin(tNow * 3.2 + orb.userData.phase) * 0.25;
      }
    });

    camera.getWorldDirection(_tmpCamFwd);
    _tmpFocusWorld.copy(camera.position).addScaledVector(_tmpCamFwd, 210);

    const nonFocusScale = focusedPhotoIdx >= 0 ? 0.68 : 1.0;
    _tmpScaleVec.set(nonFocusScale, nonFocusScale, nonFocusScale);

    surprisePhotos.forEach((card, idx) => {
      if (idx === focusedPhotoIdx) {
        if (card.parent !== scene) {
          scene.attach(card);
        }
        card.position.lerp(_tmpFocusWorld, Math.min(1, dt * 7.5));
        card.quaternion.slerp(camera.quaternion, Math.min(1, dt * 7.5));
        card.scale.lerp(_tmpFocusScale, Math.min(1, dt * 7.5));
      } else {
        if (card.parent !== giftSurpriseGroup) {
          giftSurpriseGroup.attach(card);
        }
        card.position.lerp(card.userData.scatterPos, lerpF);
        card.position.y += Math.sin(tNow * 1.6 + card.userData.phase) * 0.1;
        card.lookAt(camera.position);
        card.scale.lerp(_tmpScaleVec, lerpF);
      }
    });
  } else {
    surprisePhotos.forEach((card) => {
      if (giftSurpriseGroup && card.parent !== giftSurpriseGroup) {
        giftSurpriseGroup.attach(card);
      }
    });
  }

  if (!cover && elapsedSeq > 8.2 && !typingStarted && morphState !== 'openGift') {
    typingStarted = true;
    startTypewriter();
  }
  if (typingFinished && !cover && morphState === 'cake' && Math.random() < dt * 0.24) {
    spawnFirework((Math.random() - 0.5) * 410, 120 + Math.random() * 85, -210);
  }
  for (let f = fireworks.length - 1; f >= 0; f--) {
    const fw = fireworks[f];
    fw.life -= dt * 0.58;
    if (fw.life <= 0) {
      scene.remove(fw.mesh);
      fw.mesh.geometry.dispose();
      fw.mesh.material.dispose();
      fireworks.splice(f, 1);
      continue;
    }
    const fPos = fw.mesh.geometry.attributes.position.array;
    const fCol = fw.mesh.geometry.attributes.color.array;
    const damp = Math.pow(0.965, dt * 60);
    for (let i = 0; i < fw.vel.length; i++) {
      fw.vel[i].x *= damp;
      fw.vel[i].y = fw.vel[i].y * damp - (1 - damp);
      fw.vel[i].z *= damp;
      fPos[i * 3] += fw.vel[i].x * dt * 60;
      fPos[i * 3 + 1] += fw.vel[i].y * dt * 60;
      fPos[i * 3 + 2] += fw.vel[i].z * dt * 60;

      const tw = fw.life < 0.6 ? 0.6 + 0.4 * Math.sin(tNow * 16 + i) : 1.0;
      fCol[i * 3] = fw.baseCol[i * 3] * tw;
      fCol[i * 3 + 1] = fw.baseCol[i * 3 + 1] * tw;
      fCol[i * 3 + 2] = fw.baseCol[i * 3 + 2] * tw;
    }
    fw.mesh.geometry.attributes.position.needsUpdate = true;
    fw.mesh.geometry.attributes.color.needsUpdate = true;
    fw.mesh.material.opacity = Math.pow(fw.life, 0.7);
  }

  if (composer && tier > 0 && morphState !== 'openGift') composer.render();
  else renderer.render(scene, camera);
}
