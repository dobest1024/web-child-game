// 彩虹光学实验室 (laser-mirror) - 纯物理 2D 光学光线追踪引擎（零 DOM 依赖）
// 涵盖：光的直线传播、平面镜反射（入射角 = 反射角）、凸透镜会聚与凹透镜发散（真折射）、
// 三棱镜牛顿七彩色散（双界面斯涅尔折射）、滤色片透射与 RGB 三原色加色混合

export const BENCH_WIDTH = 640;
export const BENCH_HEIGHT = 380;

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const EPS = 1e-4;
const MAX_RAY_DEPTH = 16;
const MAX_SEGMENTS = 260;

export const COLOR_INFO = {
  black: { key: 'black', name: '未照亮', shortName: '无光', hex: '#1e293b', rgb: [0, 0, 0], formula: '无光输入' },
  red: { key: 'red', name: '红光', shortName: '红', hex: '#ff3b30', rgb: [1, 0, 0], formula: 'R 红' },
  green: { key: 'green', name: '绿光', shortName: '绿', hex: '#22c55e', rgb: [0, 1, 0], formula: 'G 绿' },
  blue: { key: 'blue', name: '蓝光', shortName: '蓝', hex: '#3b82f6', rgb: [0, 0, 1], formula: 'B 蓝' },
  yellow: { key: 'yellow', name: '黄光', shortName: '黄', hex: '#facc15', rgb: [1, 1, 0], formula: 'R 红 + G 绿 = 黄' },
  cyan: { key: 'cyan', name: '青光', shortName: '青', hex: '#06b6d4', rgb: [0, 1, 1], formula: 'G 绿 + B 蓝 = 青' },
  magenta: { key: 'magenta', name: '品红光', shortName: '品红', hex: '#ec4899', rgb: [1, 0, 1], formula: 'R 红 + B 蓝 = 品红' },
  white: { key: 'white', name: '白光', shortName: '白', hex: '#ffffff', rgb: [1, 1, 1], formula: 'R 红 + G 绿 + B 蓝 = 白' },
  rainbow: { key: 'rainbow', name: '七色彩虹', shortName: '七彩', hex: '#f59e0b', rgb: [1, 1, 1], formula: '白光色散 → 红橙黄绿青蓝紫' },
};

// 牛顿七色光谱（按折射率从小到大排列：红光偏折最小，紫光偏折最大）
export const SPECTRUM_COLORS = [
  { key: 'red', name: '红', hex: '#ff3b30', n: 1.26, rgb: [1, 0, 0] },
  { key: 'orange', name: '橙', hex: '#ff8c00', n: 1.29, rgb: [1, 1, 0] },
  { key: 'yellow', name: '黄', hex: '#ffd60a', n: 1.32, rgb: [1, 1, 0] },
  { key: 'green', name: '绿', hex: '#22c55e', n: 1.35, rgb: [0, 1, 0] },
  { key: 'cyan', name: '青', hex: '#06b6d4', n: 1.38, rgb: [0, 1, 1] },
  { key: 'blue', name: '蓝', hex: '#3b82f6', n: 1.41, rgb: [0, 0, 1] },
  { key: 'violet', name: '紫', hex: '#a855f7', n: 1.44, rgb: [1, 0, 1] },
];

const SPECTRUM_BY_KEY = Object.fromEntries(SPECTRUM_COLORS.map((s) => [s.key, s]));

export function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

export function normalizeAngle(deg) {
  const num = Number(deg);
  if (!Number.isFinite(num)) return 0;
  return ((num % 360) + 360) % 360;
}

function normalizeVec(x, y) {
  const len = Math.hypot(x, y);
  if (len < 1e-12) return { x: 1, y: 0 };
  return { x: x / len, y: y / len };
}

function dot(a, b) {
  return a.x * b.x + a.y * b.y;
}

/**
 * 光的三原色（RGB）加色混合定律
 * R+G = 黄，G+B = 青，R+B = 品红，R+G+B = 白光
 */
export function mixRGBColors(r = 0, g = 0, b = 0) {
  const R = r > 0 ? 1 : 0;
  const G = g > 0 ? 1 : 0;
  const B = b > 0 ? 1 : 0;

  if (R && G && B) return { ...COLOR_INFO.white };
  if (R && G && !B) return { ...COLOR_INFO.yellow };
  if (!R && G && B) return { ...COLOR_INFO.cyan };
  if (R && !G && B) return { ...COLOR_INFO.magenta };
  if (R && !G && !B) return { ...COLOR_INFO.red };
  if (!R && G && !B) return { ...COLOR_INFO.green };
  if (!R && !G && B) return { ...COLOR_INFO.blue };
  return { ...COLOR_INFO.black };
}

export function colorToRGB(colorKey) {
  const info = COLOR_INFO[colorKey];
  if (info) return [...info.rgb];
  const spec = SPECTRUM_BY_KEY[colorKey];
  if (spec) return [...spec.rgb];
  return [1, 1, 1];
}

export function filterRGB(rgb, filterColor) {
  const mask = filterColor === 'red'
    ? [1, 0, 0]
    : filterColor === 'green'
      ? [0, 1, 0]
      : filterColor === 'blue'
        ? [0, 0, 1]
        : [1, 1, 1];
  return [
    rgb[0] > 0 && mask[0] ? 1 : 0,
    rgb[1] > 0 && mask[1] ? 1 : 0,
    rgb[2] > 0 && mask[2] ? 1 : 0,
  ];
}

/**
 * 获取平面镜 / 透镜 / 滤色片两端点坐标
 * 约定：angleDeg 为元件所在平面方向（0° 水平 —，45° \，90° 竖直 |，135° /）
 */
export function getSegmentEndpoints(el) {
  const len = el.length ?? el.height ?? 76;
  const half = len / 2;
  const rad = normalizeAngle(el.angleDeg ?? 90) * DEG2RAD;
  const tx = Math.cos(rad);
  const ty = Math.sin(rad);
  return {
    ax: el.x - tx * half,
    ay: el.y - ty * half,
    bx: el.x + tx * half,
    by: el.y + ty * half,
    tangent: { x: tx, y: ty },
  };
}

/**
 * 获取等边三棱镜的 3 个顶点与 3 条边（屏幕坐标系下顺时针排列）
 * angleDeg = 0 时顶角朝上（-Y），厚底边在下（+Y）
 */
export function getPrismVertices(prism) {
  const r = prism.radius ?? 42;
  const base = normalizeAngle(prism.angleDeg ?? 0);
  const angles = [base - 90, base + 30, base + 150];
  return angles.map((deg) => {
    const rad = deg * DEG2RAD;
    return {
      x: prism.x + Math.cos(rad) * r,
      y: prism.y + Math.sin(rad) * r,
    };
  });
}

function getPrismEdges(prism) {
  const [v0, v1, v2] = getPrismVertices(prism);
  const pairs = [
    [v0, v1],
    [v1, v2],
    [v2, v0],
  ];
  return pairs.map(([a, b], edgeIndex) => {
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    // 顺时针多边形在屏幕坐标系 (+X 右, +Y 下) 的外法线为 (ey, -ex)
    const outwardNormal = normalizeVec(ey, -ex);
    return { edgeIndex, a, b, outwardNormal };
  });
}

/**
 * 射线与线段求交：P + t * D = A + u * (B - A)
 */
function intersectRaySegment(ox, oy, dx, dy, ax, ay, bx, by, minT = EPS) {
  const sx = bx - ax;
  const sy = by - ay;
  const denom = dx * sy - dy * sx;
  if (Math.abs(denom) < 1e-9) return null;

  const qpx = ax - ox;
  const qpy = ay - oy;
  const t = (qpx * sy - qpy * sx) / denom;
  const u = (qpx * dy - qpy * dx) / denom;

  if (t >= minT && u >= -1e-6 && u <= 1 + 1e-6) {
    return {
      t,
      u: clamp(u, 0, 1),
      x: ox + dx * t,
      y: oy + dy * t,
    };
  }
  return null;
}

/**
 * 射线与轴对齐矩形（不透明障碍墙）求交
 */
function intersectRayRect(ox, oy, dx, dy, rect, minT = EPS) {
  const minX = rect.x;
  const maxX = rect.x + rect.w;
  const minY = rect.y;
  const maxY = rect.y + rect.h;

  let tmin = -Infinity;
  let tmax = Infinity;

  if (Math.abs(dx) < 1e-9) {
    if (ox < minX || ox > maxX) return null;
  } else {
    let tx1 = (minX - ox) / dx;
    let tx2 = (maxX - ox) / dx;
    if (tx1 > tx2) [tx1, tx2] = [tx2, tx1];
    tmin = Math.max(tmin, tx1);
    tmax = Math.min(tmax, tx2);
  }

  if (Math.abs(dy) < 1e-9) {
    if (oy < minY || oy > maxY) return null;
  } else {
    let ty1 = (minY - oy) / dy;
    let ty2 = (maxY - oy) / dy;
    if (ty1 > ty2) [ty1, ty2] = [ty2, ty1];
    tmin = Math.max(tmin, ty1);
    tmax = Math.min(tmax, ty2);
  }

  if (tmax < Math.max(minT, tmin)) return null;
  const t = tmin >= minT ? tmin : tmax;
  if (t < minT) return null;
  return { t, x: ox + dx * t, y: oy + dy * t };
}

/**
 * 射线与圆形传感器求交
 */
function intersectRayCircle(ox, oy, dx, dy, cx, cy, radius, minT = EPS) {
  const fx = ox - cx;
  const fy = oy - cy;
  const b = 2 * (fx * dx + fy * dy);
  const c = fx * fx + fy * fy - radius * radius;
  const disc = b * b - 4 * c;
  if (disc < 0) return null;

  const sqrtD = Math.sqrt(disc);
  const t1 = (-b - sqrtD) / 2;
  const t2 = (-b + sqrtD) / 2;
  let t = null;
  if (t1 >= minT) t = t1;
  else if (t2 >= minT) t = t2;
  if (t === null) return null;

  return { t, x: ox + dx * t, y: oy + dy * t };
}

/**
 * 射线与实验台外边框求交（保证光线不会无限延伸）
 */
function intersectRayBounds(ox, oy, dx, dy) {
  const candidates = [];
  if (dx > 1e-9) candidates.push((BENCH_WIDTH - ox) / dx);
  if (dx < -1e-9) candidates.push((0 - ox) / dx);
  if (dy > 1e-9) candidates.push((BENCH_HEIGHT - oy) / dy);
  if (dy < -1e-9) candidates.push((0 - oy) / dy);
  let best = 1000;
  for (const t of candidates) {
    if (t > EPS && t < best) best = t;
  }
  return {
    t: best,
    x: clamp(ox + dx * best, 0, BENCH_WIDTH),
    y: clamp(oy + dy * best, 0, BENCH_HEIGHT),
  };
}

/**
 * 光的反射定律（严格遵循：入射角 = 反射角，法线垂直于平面镜表面）
 */
export function reflectRay(dir, mirrorAngleDeg) {
  const d = normalizeVec(dir.x, dir.y);
  const rad = normalizeAngle(mirrorAngleDeg) * DEG2RAD;
  const tx = Math.cos(rad);
  const ty = Math.sin(rad);

  // 取指向入射半空间的法线（使 dot(d, n) <= 0）
  let nx = -ty;
  let ny = tx;
  if (d.x * nx + d.y * ny > 0) {
    nx = -nx;
    ny = -ny;
  }
  const n = { x: nx, y: ny };
  const dn = dot(d, n);
  const outDir = normalizeVec(d.x - 2 * dn * nx, d.y - 2 * dn * ny);

  const cosI = clamp(-dot(d, n), 0, 1);
  const cosR = clamp(dot(outDir, n), 0, 1);
  const incidenceDeg = Math.acos(cosI) * RAD2DEG;
  const reflectionDeg = Math.acos(cosR) * RAD2DEG;

  return {
    outDir,
    normal: n,
    incidenceDeg,
    reflectionDeg,
  };
}

/**
 * 凸透镜与凹透镜薄透镜精确折射定律（真折射）
 * - 凸透镜（convexLens）：平行光折射后精确会聚至实焦点 F（距光心 +f）
 * - 凹透镜（concaveLens）：平行光折射后精确发散，反向延长线交于虚焦点 F'（距光心 -f）
 * - 经过光心（h = 0）的光线传播方向不变
 */
export function refractThroughLens(dir, hitPoint, lens) {
  const d = normalizeVec(dir.x, dir.y);
  const rad = normalizeAngle(lens.angleDeg ?? 90) * DEG2RAD;
  const tangent = { x: Math.cos(rad), y: Math.sin(rad) };

  // 光轴垂直于透镜平面，指向光线前进方向
  let axis = { x: -tangent.y, y: tangent.x };
  if (dot(d, axis) < 0) {
    axis = { x: -axis.x, y: -axis.y };
  }

  const dA = dot(d, axis);
  if (dA < 0.15) {
    // 几乎平行于透镜面掠过时直接透射，防止除零
    return {
      outDir: d,
      focalPoint: null,
      virtualOrigin: null,
      opticalAxis: axis,
    };
  }

  const f = Math.max(40, Number(lens.focalLength) || 140);
  const rel = { x: hitPoint.x - lens.x, y: hitPoint.y - lens.y };
  const h = dot(rel, tangent);
  const dT = dot(d, tangent);
  const slopeIn = dT / dA;

  const isConvex = lens.type === 'convexLens';
  const slopeOut = isConvex ? slopeIn - h / f : slopeIn + h / f;
  const outDir = normalizeVec(axis.x + slopeOut * tangent.x, axis.y + slopeOut * tangent.y);

  const focalPoint = isConvex
    ? { x: lens.x + axis.x * f, y: lens.y + axis.y * f }
    : { x: lens.x - axis.x * f, y: lens.y - axis.y * f };

  const virtualOrigin = !isConvex
    ? { x: lens.x - axis.x * f, y: lens.y - axis.y * f }
    : null;

  return {
    outDir,
    focalPoint,
    virtualOrigin,
    opticalAxis: axis,
  };
}

/**
 * 斯涅尔折射矢量公式（支持安全夹限，避免演示级三棱镜在大偏角下意外丢失彩虹光线）
 */
function snellRefract(dir, surfaceNormalAgainstRay, n1, n2) {
  const I = normalizeVec(dir.x, dir.y);
  let N = normalizeVec(surfaceNormalAgainstRay.x, surfaceNormalAgainstRay.y);
  if (dot(I, N) > 0) {
    N = { x: -N.x, y: -N.y };
  }
  const cosI = clamp(-dot(I, N), 0, 1);
  const eta = n1 / n2;
  const sin2I = Math.max(0, 1 - cosI * cosI);
  let sin2T = eta * eta * sin2I;
  if (sin2T > 0.94) {
    sin2T = 0.94;
  }
  const cosT = Math.sqrt(Math.max(0, 1 - sin2T));
  const outX = eta * I.x + (eta * cosI - cosT) * N.x;
  const outY = eta * I.y + (eta * cosI - cosT) * N.y;
  return normalizeVec(outX, outY);
}

/**
 * 玻璃三棱镜双界面折射与牛顿七彩色散
 * 白光进入三棱镜 → 折射并色散为红橙黄绿青蓝紫 7 条独立色光
 * 单色光进入三棱镜 → 仅按对应折射率折射偏折，不会伪造七彩
 */
export function disperseThroughPrism(dir, entryPoint, entryEdgeIndex, prism, rayRGB, existingSpectrumColor = null) {
  const edges = getPrismEdges(prism);
  const entryEdge = edges[entryEdgeIndex];
  if (!entryEdge) return [];

  let bands = [];
  if (existingSpectrumColor && SPECTRUM_BY_KEY[existingSpectrumColor]) {
    bands = [SPECTRUM_BY_KEY[existingSpectrumColor]];
  } else if (rayRGB[0] && rayRGB[1] && rayRGB[2]) {
    // 白光包含全光谱：牛顿色散为七彩光
    bands = SPECTRUM_COLORS;
  } else {
    // 非白光：按包含的原色通道分别折射
    if (rayRGB[0]) bands.push(SPECTRUM_BY_KEY.red);
    if (rayRGB[1]) bands.push(SPECTRUM_BY_KEY.green);
    if (rayRGB[2]) bands.push(SPECTRUM_BY_KEY.blue);
  }

  const results = [];
  for (const band of bands) {
    // 第一次折射：空气 (n=1.0) → 玻璃 (n = band.n)
    const internalDir = snellRefract(dir, entryEdge.outwardNormal, 1.0, band.n);
    const startX = entryPoint.x + internalDir.x * 0.25;
    const startY = entryPoint.y + internalDir.y * 0.25;

    // 寻找玻璃内部光线射出的另一条棱边
    let exitHit = null;
    let exitEdge = null;
    for (const edge of edges) {
      if (edge.edgeIndex === entryEdgeIndex) continue;
      const hit = intersectRaySegment(startX, startY, internalDir.x, internalDir.y, edge.a.x, edge.a.y, edge.b.x, edge.b.y, 0.2);
      if (hit && (!exitHit || hit.t < exitHit.t)) {
        exitHit = hit;
        exitEdge = edge;
      }
    }

    if (!exitHit || !exitEdge) continue;

    // 第二次折射：玻璃 (n = band.n) → 空气 (n=1.0)
    const inwardNormal = { x: -exitEdge.outwardNormal.x, y: -exitEdge.outwardNormal.y };
    const outDir = snellRefract(internalDir, inwardNormal, band.n, 1.0);

    results.push({
      internalSegment: {
        x1: entryPoint.x,
        y1: entryPoint.y,
        x2: exitHit.x,
        y2: exitHit.y,
        rgb: [...band.rgb],
        colorKey: band.key,
        spectrumColor: existingSpectrumColor || (bands.length === 7 ? band.key : null),
        hex: band.hex,
        isInternal: true,
      },
      exitPoint: { x: exitHit.x, y: exitHit.y },
      outDir,
      rgb: [...band.rgb],
      colorKey: band.key,
      spectrumColor: existingSpectrumColor || (bands.length === 7 ? band.key : null),
      hex: band.hex,
      refractiveIndex: band.n,
    });
  }

  return results;
}

/**
 * 展开所有光源发射的初始光线（支持单光束激光 & 3/5 束平行光）
 */
function buildInitialRays(sources = []) {
  const rays = [];
  for (const src of sources) {
    const rad = normalizeAngle(src.angleDeg ?? 0) * DEG2RAD;
    const dx = Math.cos(rad);
    const dy = Math.sin(rad);
    const px = -dy;
    const py = dx;
    const count = Math.max(1, Math.min(7, Number(src.beamCount) || 1));
    const spacing = Number(src.beamSpacing) || 18;
    const rgb = colorToRGB(src.color || 'white');
    const mixed = mixRGBColors(...rgb);

    for (let i = 0; i < count; i++) {
      const offset = (i - (count - 1) / 2) * spacing;
      rays.push({
        ox: src.x + px * offset,
        oy: src.y + py * offset,
        dx,
        dy,
        rgb,
        colorKey: mixed.key,
        spectrumColor: null,
        hex: mixed.hex,
        sourceId: src.id || 'src',
        rayIndex: i,
        depth: 0,
        lastElementId: null,
        passedLenses: new Set(),
      });
    }
  }
  return rays;
}

/**
 * 检测单个传感器的命中交点（支持圆形靶点与竖直七彩光谱接收屏）
 */
function intersectRaySensor(ox, oy, dx, dy, sensor, minT = EPS) {
  if (sensor.kind === 'spectrum') {
    const halfH = sensor.halfHeight ?? 68;
    return intersectRaySegment(
      ox,
      oy,
      dx,
      dy,
      sensor.x,
      sensor.y - halfH,
      sensor.x,
      sensor.y + halfH,
      minT,
    );
  }
  const radius = sensor.radius ?? 22;
  return intersectRayCircle(ox, oy, dx, dy, sensor.x, sensor.y, radius, minT);
}

/**
 * 完整 2D 光学光线追踪主入口
 * @param {object} scene { sources, elements, walls, sensors }
 */
export function traceOptics(scene = {}) {
  const sources = scene.sources || [];
  const elements = scene.elements || [];
  const walls = scene.walls || [];
  const sensors = scene.sensors || [];

  const segments = [];
  const virtualRays = [];
  const interactions = [];
  const stats = {
    totalSegments: 0,
    reflectionCount: 0,
    refractionCount: 0,
    dispersionCount: 0,
    filterCount: 0,
  };

  // 初始化每个传感器的接收统计
  const sensorStates = {};
  for (const s of sensors) {
    sensorStates[s.id] = {
      id: s.id,
      label: s.label || '目标传感器',
      kind: s.kind || 'crystal',
      requiredColor: s.requiredColor || 'white',
      minRays: s.minRays || 1,
      requiresLens: s.requiresLens || null,
      receivedRGB: [0, 0, 0],
      mixedColor: { ...COLOR_INFO.black },
      hitCount: 0,
      lensHitCount: 0,
      distinctSources: new Set(),
      hitSpectrumColors: new Set(),
      hitPoints: [],
      satisfied: false,
    };
  }

  const queue = buildInitialRays(sources);

  while (queue.length > 0 && segments.length < MAX_SEGMENTS) {
    const ray = queue.shift();
    if (ray.depth > MAX_RAY_DEPTH) continue;

    let closest = null;

    // 1. 检测不透明障碍墙
    for (const wall of walls) {
      const hit = intersectRayRect(ray.ox, ray.oy, ray.dx, ray.dy, wall, EPS);
      if (hit && (!closest || hit.t < closest.t)) {
        closest = { ...hit, hitType: 'wall', target: wall };
      }
    }

    // 2. 检测目标传感器
    for (const sensor of sensors) {
      const hit = intersectRaySensor(ray.ox, ray.oy, ray.dx, ray.dy, sensor, EPS);
      if (hit && (!closest || hit.t < closest.t)) {
        closest = { ...hit, hitType: 'sensor', target: sensor };
      }
    }

    // 3. 检测所有光学元件（平面镜、凸透镜、凹透镜、滤色片、三棱镜）
    for (const el of elements) {
      const minT = el.id === ray.lastElementId ? 1.8 : EPS;
      if (el.type === 'prism') {
        const edges = getPrismEdges(el);
        for (const edge of edges) {
          const hit = intersectRaySegment(ray.ox, ray.oy, ray.dx, ray.dy, edge.a.x, edge.a.y, edge.b.x, edge.b.y, minT);
          if (hit && (!closest || hit.t < closest.t)) {
            closest = { ...hit, hitType: 'element', target: el, edgeIndex: edge.edgeIndex };
          }
        }
      } else if (el.type === 'mirror' || el.type === 'convexLens' || el.type === 'concaveLens' || el.type === 'filter') {
        const seg = getSegmentEndpoints(el);
        const hit = intersectRaySegment(ray.ox, ray.oy, ray.dx, ray.dy, seg.ax, seg.ay, seg.bx, seg.by, minT);
        if (hit && (!closest || hit.t < closest.t)) {
          closest = { ...hit, hitType: 'element', target: el };
        }
      }
    }

    // 4. 若未击中任何物体，延伸至实验台边缘
    if (!closest) {
      const bound = intersectRayBounds(ray.ox, ray.oy, ray.dx, ray.dy);
      segments.push({
        x1: ray.ox,
        y1: ray.oy,
        x2: bound.x,
        y2: bound.y,
        rgb: [...ray.rgb],
        colorKey: ray.colorKey,
        spectrumColor: ray.spectrumColor,
        hex: ray.hex,
        isInternal: false,
        sourceId: ray.sourceId,
        depth: ray.depth,
      });
      continue;
    }

    // 记录当前光线段
    segments.push({
      x1: ray.ox,
      y1: ray.oy,
      x2: closest.x,
      y2: closest.y,
      rgb: [...ray.rgb],
      colorKey: ray.colorKey,
      spectrumColor: ray.spectrumColor,
      hex: ray.hex,
      isInternal: false,
      sourceId: ray.sourceId,
      depth: ray.depth,
    });

    if (closest.hitType === 'wall') {
      // 障碍物阻挡，光线终止（体现光的直线传播）
      continue;
    }

    if (closest.hitType === 'sensor') {
      const st = sensorStates[closest.target.id];
      if (st) {
        st.receivedRGB = [
          st.receivedRGB[0] | ray.rgb[0],
          st.receivedRGB[1] | ray.rgb[1],
          st.receivedRGB[2] | ray.rgb[2],
        ];
        st.hitCount += 1;
        st.distinctSources.add(ray.sourceId);
        if (ray.spectrumColor) {
          st.hitSpectrumColors.add(ray.spectrumColor);
        }
        if (st.requiresLens && ray.passedLenses.has(st.requiresLens)) {
          st.lensHitCount += 1;
        }
        st.hitPoints.push({ x: closest.x, y: closest.y, hex: ray.hex, spectrumColor: ray.spectrumColor });
      }
      continue;
    }

    // 处理光学元件交互
    const el = closest.target;
    const hitPt = { x: closest.x, y: closest.y };
    const inDir = { x: ray.dx, y: ray.dy };

    if (el.type === 'mirror') {
      const refl = reflectRay(inDir, el.angleDeg ?? 45);
      stats.reflectionCount += 1;
      interactions.push({
        type: 'reflection',
        phenomenon: '光的反射',
        elementId: el.id,
        x: hitPt.x,
        y: hitPt.y,
        normal: refl.normal,
        incoming: inDir,
        outgoing: refl.outDir,
        incidenceDeg: refl.incidenceDeg,
        reflectionDeg: refl.reflectionDeg,
      });
      queue.push({
        ox: hitPt.x + refl.outDir.x * 0.4,
        oy: hitPt.y + refl.outDir.y * 0.4,
        dx: refl.outDir.x,
        dy: refl.outDir.y,
        rgb: [...ray.rgb],
        colorKey: ray.colorKey,
        spectrumColor: ray.spectrumColor,
        hex: ray.hex,
        sourceId: ray.sourceId,
        rayIndex: ray.rayIndex,
        depth: ray.depth + 1,
        lastElementId: el.id,
        passedLenses: new Set(ray.passedLenses),
      });
    } else if (el.type === 'convexLens' || el.type === 'concaveLens') {
      const refr = refractThroughLens(inDir, hitPt, el);
      stats.refractionCount += 1;
      interactions.push({
        type: 'refraction',
        phenomenon: '光的折射',
        subtype: el.type,
        elementId: el.id,
        x: hitPt.x,
        y: hitPt.y,
        incoming: inDir,
        outgoing: refr.outDir,
        focalPoint: refr.focalPoint,
        virtualOrigin: refr.virtualOrigin,
      });

      if (el.type === 'concaveLens' && refr.virtualOrigin) {
        virtualRays.push({
          x1: hitPt.x,
          y1: hitPt.y,
          x2: refr.virtualOrigin.x,
          y2: refr.virtualOrigin.y,
          colorKey: ray.colorKey,
          hex: ray.hex,
        });
      }

      const nextLenses = new Set(ray.passedLenses);
      nextLenses.add(el.type);
      queue.push({
        ox: hitPt.x + refr.outDir.x * 0.4,
        oy: hitPt.y + refr.outDir.y * 0.4,
        dx: refr.outDir.x,
        dy: refr.outDir.y,
        rgb: [...ray.rgb],
        colorKey: ray.colorKey,
        spectrumColor: ray.spectrumColor,
        hex: ray.hex,
        sourceId: ray.sourceId,
        rayIndex: ray.rayIndex,
        depth: ray.depth + 1,
        lastElementId: el.id,
        passedLenses: nextLenses,
      });
    } else if (el.type === 'filter') {
      const nextRGB = filterRGB(ray.rgb, el.filterColor);
      stats.filterCount += 1;
      const blocked = nextRGB[0] === 0 && nextRGB[1] === 0 && nextRGB[2] === 0;
      const mixed = mixRGBColors(...nextRGB);
      interactions.push({
        type: 'filter',
        phenomenon: '滤色透射',
        elementId: el.id,
        filterColor: el.filterColor,
        blocked,
        x: hitPt.x,
        y: hitPt.y,
      });
      if (!blocked) {
        queue.push({
          ox: hitPt.x + inDir.x * 0.4,
          oy: hitPt.y + inDir.y * 0.4,
          dx: inDir.x,
          dy: inDir.y,
          rgb: nextRGB,
          colorKey: mixed.key,
          spectrumColor: null,
          hex: mixed.hex,
          sourceId: ray.sourceId,
          rayIndex: ray.rayIndex,
          depth: ray.depth + 1,
          lastElementId: el.id,
          passedLenses: new Set(ray.passedLenses),
        });
      }
    } else if (el.type === 'prism') {
      const dispersed = disperseThroughPrism(inDir, hitPt, closest.edgeIndex, el, ray.rgb, ray.spectrumColor);
      if (dispersed.length > 0) {
        stats.refractionCount += 1;
        if (dispersed.length >= 7) stats.dispersionCount += 1;
        interactions.push({
          type: 'dispersion',
          phenomenon: dispersed.length >= 7 ? '光的折射与色散' : '光的折射',
          elementId: el.id,
          x: hitPt.x,
          y: hitPt.y,
          bandCount: dispersed.length,
        });

        for (const band of dispersed) {
          if (segments.length < MAX_SEGMENTS) {
            segments.push({
              ...band.internalSegment,
              sourceId: ray.sourceId,
              depth: ray.depth + 1,
            });
          }
          queue.push({
            ox: band.exitPoint.x + band.outDir.x * 0.4,
            oy: band.exitPoint.y + band.outDir.y * 0.4,
            dx: band.outDir.x,
            dy: band.outDir.y,
            rgb: band.rgb,
            colorKey: band.colorKey,
            spectrumColor: band.spectrumColor,
            hex: band.hex,
            sourceId: ray.sourceId,
            rayIndex: ray.rayIndex,
            depth: ray.depth + 1,
            lastElementId: el.id,
            passedLenses: new Set(ray.passedLenses),
          });
        }
      }
    }
  }

  // 计算各传感器最终混合色与达标状态
  for (const s of sensors) {
    const st = sensorStates[s.id];
    st.mixedColor = mixRGBColors(...st.receivedRGB);
    st.distinctSourceCount = st.distinctSources.size;
    st.spectrumCount = st.hitSpectrumColors.size;
    st.hitSpectrumList = SPECTRUM_COLORS.filter((c) => st.hitSpectrumColors.has(c.key)).map((c) => c.key);

    if (st.requiredColor === 'rainbow') {
      // 七彩光谱屏需要捕获完整七色（至少 6 种且包含红、绿、紫或全部 7 种）
      st.satisfied = st.spectrumCount >= 7;
    } else {
      const colorOk = st.requiredColor === 'any'
        ? st.hitCount > 0
        : st.mixedColor.key === st.requiredColor;
      const raysOk = st.hitCount >= st.minRays;
      const lensOk = st.requiresLens ? st.lensHitCount >= st.minRays : true;
      const minSourcesOk = s.minDistinctSources ? st.distinctSourceCount >= s.minDistinctSources : true;
      st.satisfied = colorOk && raysOk && lensOk && minSourcesOk;
    }
  }

  stats.totalSegments = segments.length;

  return {
    segments,
    virtualRays,
    interactions,
    sensorStates,
    stats,
  };
}

/**
 * 评估关卡实验任务是否达成
 */
export function evaluateMission(labState, level) {
  const elements = [
    ...(level.fixedElements || []),
    ...((labState && labState.elements) || []),
  ];
  const trace = traceOptics({
    sources: level.sources || [],
    walls: level.walls || [],
    sensors: level.sensors || [],
    elements,
  });

  const sensors = level.sensors || [];
  let sensorsMet = 0;
  let firstUnmet = null;

  for (const s of sensors) {
    const st = trace.sensorStates[s.id];
    if (st && st.satisfied) {
      sensorsMet += 1;
    } else if (!firstUnmet) {
      firstUnmet = { sensor: s, state: st };
    }
  }

  if (firstUnmet) {
    const { sensor, state } = firstUnmet;
    const targetName = COLOR_INFO[sensor.requiredColor]?.name || sensor.requiredColor;

    if (sensor.requiredColor === 'rainbow') {
      if (state.spectrumCount === 0) {
        return {
          passed: false,
          reason: 'noRainbow',
          feedback: '七彩光谱屏还没有接收到色散彩虹！试试把三棱镜放到白光路径中，并调整它的方向。',
          trace,
          sensorsMet,
          totalSensors: sensors.length,
        };
      }
      return {
        passed: false,
        reason: 'partialRainbow',
        feedback: `光谱屏目前只收到了 ${state.spectrumCount} / 7 种色光！微调三棱镜的位置或角度，让红橙黄绿青蓝紫七彩完整落在光谱屏上。`,
        trace,
        sensorsMet,
        totalSensors: sensors.length,
      };
    }

    if (sensor.requiresLens === 'convexLens') {
      if (state.lensHitCount === 0) {
        return {
          passed: false,
          reason: 'needConvexFocus',
          feedback: '光线还没有经过凸透镜折射会聚到向日葵靶心！把凸透镜放进平行光束中并前后移动寻找焦点。',
          trace,
          sensorsMet,
          totalSensors: sensors.length,
        };
      }
      return {
        passed: false,
        reason: 'notFocusedEnough',
        feedback: `只有 ${state.lensHitCount} 束会聚光线击中了向日葵，能量还不够集中！前后微调凸透镜，让多束光线正好聚焦在靶心上。`,
        trace,
        sensorsMet,
        totalSensors: sensors.length,
      };
    }

    if (state.hitCount === 0) {
      return {
        passed: false,
        reason: 'sensorUnlit',
        feedback: `「${sensor.label || '目标传感器'}」还没有被光束照亮！继续调整光学元件的位置和角度试试看。`,
        trace,
        sensorsMet,
        totalSensors: sensors.length,
      };
    }

    if (state.mixedColor.key !== sensor.requiredColor && sensor.requiredColor !== 'any') {
      return {
        passed: false,
        reason: 'wrongColor',
        feedback: `「${sensor.label || '接收屏'}」当前收到的是${state.mixedColor.name}，目标需要${targetName}哦！调整滤色片或叠加其他色光试一试。`,
        trace,
        sensorsMet,
        totalSensors: sensors.length,
      };
    }

    return {
      passed: false,
      reason: 'insufficientBeams',
      feedback: `光束条件还差一点点！确保所有需要的光束都准确汇聚到了「${sensor.label || '目标'}」。`,
      trace,
      sensorsMet,
      totalSensors: sensors.length,
    };
  }

  // 检查是否包含科学结论选择题
  if (level.goal && level.goal.requiredChoice) {
    const selected = labState?.selectedChoice || '';
    if (!selected) {
      return {
        passed: false,
        reason: 'choiceMissing',
        feedback: '光路已经完全点亮啦！别忘了在右侧选出对应的科学结论再点击验证哦！',
        trace,
        sensorsMet,
        totalSensors: sensors.length,
      };
    }
    if (selected !== level.goal.requiredChoice) {
      return {
        passed: false,
        reason: 'choiceWrong',
        feedback: '光路很棒，但科学结论再仔细想想哦！结合刚才的实验现象与法线角度重新判断吧。',
        trace,
        sensorsMet,
        totalSensors: sensors.length,
      };
    }
  }

  return {
    passed: true,
    reason: 'solved',
    feedback: level.winMessage || '实验成功！光路精准命中目标！',
    trace,
    sensorsMet,
    totalSensors: sensors.length,
  };
}

/**
 * 星级评定：零失误零提示 3 星，失误或提示 ≤ 1 次 2 星，其余 1 星
 */
export function calculateStars(wrongAttempts = 0, hintsUsed = 0) {
  const wrong = Math.max(0, Number(wrongAttempts) || 0);
  const hints = Math.max(0, Number(hintsUsed) || 0);
  if (wrong === 0 && hints === 0) return 3;
  if (wrong <= 1 && hints <= 1) return 2;
  return 1;
}

/**
 * 进度数据清洗（仅保留 1..totalLevels 合法整数关号与 1..3 星级）
 */
export function sanitizeProgress(raw, totalLevels = 12) {
  const clean = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return clean;

  for (const [k, v] of Object.entries(raw)) {
    const id = Number(k);
    if (!Number.isInteger(id) || id < 1 || id > totalLevels || String(id) !== k) continue;
    const stars = Number(v);
    if (!Number.isFinite(stars) || stars < 1) continue;
    clean[id] = Math.min(3, Math.floor(stars));
  }
  return clean;
}
