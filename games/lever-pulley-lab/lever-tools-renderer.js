// 杠杆与滑轮实验室 - 精密弹簧测力计与三类杠杆实物工具 Canvas 渲染模块

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function fmtNum(n, digits = 1) {
  if (!Number.isFinite(n)) return '0';
  const rounded = Math.round(n * 100) / 100;
  if (Math.abs(rounded - Math.round(rounded)) < 1e-4) {
    return String(Math.round(rounded));
  }
  return rounded.toFixed(digits);
}

function roundRectPath(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

/**
 * 绘制精密手拉弹簧测力计（支持理想对照线、过载告警、动态拉伸线圈与拉手图标）。
 */
export function drawPrecisionSpringDynamometer(ctx, {
  cx,
  topY,
  forceN = 0,
  maxN = 10,
  idealForceN = null,
  pullDir = 'down',
  overloaded = false,
  compact = false,
  showHand = true,
  pulling = false,
  time = 0,
  reducedMotion = false,
} = {}) {
  const bodyW = compact ? 44 : 58;
  const bodyH = compact ? 70 : 94;
  const x = cx - bodyW / 2;
  const y = topY;
  const safeMax = Math.max(1, Number(maxN) || 10);
  const ratio = clamp(forceN / safeMax, 0, 1.12);
  const clampedRatio = Math.min(1, ratio);
  const scaleTop = y + (compact ? 10 : 12);
  const scaleSpan = compact ? 34 : 48;

  ctx.save();

  // 外壳微阴影
  ctx.fillStyle = 'rgba(15, 28, 46, 0.16)';
  roundRectPath(ctx, x + 2, y + 3, bodyW, bodyH, 10);
  ctx.fill();

  // 顶部金属挂环
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.arc(cx, y - 5, compact ? 4.5 : 5.5, 0, Math.PI * 2);
  ctx.stroke();

  // 底部挂钩 / 拉杆（向下拉时在底部；向上拉时在顶部）
  const pullBob = pulling && !reducedMotion ? Math.sin(time * 12) * 1.6 : 0;
  ctx.strokeStyle = overloaded ? '#b91c1c' : '#334155';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(cx, y + bodyH);
  ctx.lineTo(cx, y + bodyH + (compact ? 7 : 10) + pullBob);
  ctx.stroke();

  // 测力计金属/亚克力外壳
  const shellGrad = ctx.createLinearGradient(x, y, x + bodyW, y);
  if (overloaded) {
    shellGrad.addColorStop(0, '#fee2e2');
    shellGrad.addColorStop(0.5, '#fff5f5');
    shellGrad.addColorStop(1, '#fecaca');
  } else {
    shellGrad.addColorStop(0, '#e2e8f0');
    shellGrad.addColorStop(0.25, '#ffffff');
    shellGrad.addColorStop(0.75, '#f8fafc');
    shellGrad.addColorStop(1, '#cbd5e1');
  }
  ctx.fillStyle = shellGrad;
  ctx.strokeStyle = overloaded ? '#dc2626' : '#1e40af';
  ctx.lineWidth = 2.2;
  roundRectPath(ctx, x, y, bodyW, bodyH, 10);
  ctx.fill();
  ctx.stroke();

  // 内嵌透明玻璃视窗
  const winX = x + 6;
  const winW = bodyW - 12;
  const winH = scaleSpan + 10;
  ctx.fillStyle = overloaded ? '#fff1f2' : '#f1f5f9';
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 1;
  roundRectPath(ctx, winX, scaleTop - 4, winW, winH, 5);
  ctx.fill();
  ctx.stroke();

  // 安全量程色带（右侧边缘：绿→琥珀→红）
  const bandX = winX + winW - 4;
  ctx.fillStyle = '#22c55e';
  ctx.fillRect(bandX, scaleTop, 3, scaleSpan * 0.65);
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(bandX, scaleTop + scaleSpan * 0.65, 3, scaleSpan * 0.25);
  ctx.fillStyle = '#ef4444';
  ctx.fillRect(bandX, scaleTop + scaleSpan * 0.9, 3, scaleSpan * 0.1);

  // 精细刻度线
  const ticks = compact ? 5 : 6;
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 1.1;
  for (let i = 0; i <= ticks; i++) {
    const ty = scaleTop + (i / ticks) * scaleSpan;
    const isMajor = i === 0 || i === ticks || i % 2 === 0;
    ctx.beginPath();
    ctx.moveTo(winX + winW - (isMajor ? 11 : 8), ty);
    ctx.lineTo(winX + winW - 4, ty);
    ctx.stroke();
  }

  // 理想拉力参考虚线（仅真实物理模式且与实测有差值时显示）
  if (Number.isFinite(idealForceN) && idealForceN >= 0 && Math.abs(forceN - idealForceN) > 0.05) {
    const idealRatio = clamp(idealForceN / safeMax, 0, 1);
    const idealY = scaleTop + idealRatio * scaleSpan;
    ctx.save();
    ctx.strokeStyle = '#d97706';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([3, 2]);
    ctx.beginPath();
    ctx.moveTo(winX + 2, idealY);
    ctx.lineTo(winX + winW - 5, idealY);
    ctx.stroke();
    ctx.restore();
  }

  // 3D 螺旋钢丝弹簧（按实际拉力拉长）
  const springTopY = scaleTop - 1;
  const ptrY = scaleTop + clampedRatio * scaleSpan;
  const springLen = Math.max(8, ptrY - springTopY);
  const coils = compact ? 6 : 8;
  const springCx = winX + (compact ? 11 : 15);
  const coilAmp = compact ? 5 : 6.5;

  ctx.strokeStyle = overloaded ? '#b91c1c' : '#334155';
  ctx.lineWidth = 1.9;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  for (let i = 0; i <= coils; i++) {
    const py = springTopY + (i / coils) * springLen;
    const px = springCx + (i === 0 || i === coils ? 0 : (i % 2 === 0 ? -coilAmp : coilAmp));
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();

  // 醒目红色指针滑块与三角标头
  ctx.fillStyle = overloaded ? '#b91c1c' : '#ef4444';
  ctx.fillRect(winX + 2, ptrY - 2, winW - 11, 4);
  ctx.beginPath();
  ctx.moveTo(winX + winW - 5, ptrY);
  ctx.lineTo(winX + winW - 11, ptrY - 4);
  ctx.lineTo(winX + winW - 11, ptrY + 4);
  ctx.closePath();
  ctx.fill();

  // 底部 OLED 高对比数字读数窗
  const oledH = compact ? 17 : 20;
  ctx.fillStyle = overloaded ? '#b91c1c' : '#0f1c2e';
  roundRectPath(ctx, x + 4, y + bodyH - oledH - 4, bodyW - 8, oledH, 5);
  ctx.fill();
  ctx.fillStyle = overloaded ? '#fef2f2' : '#38bdf8';
  ctx.font = `bold ${compact ? 10.5 : 12}px ui-monospace, Menlo, Consolas, monospace`;
  ctx.textAlign = 'center';
  ctx.fillText(`${fmtNum(forceN)} N`, cx, y + bodyH - (compact ? 9 : 10));

  // 手拉 T 型拉手与手势图标
  if (showHand) {
    const gripY = pullDir === 'down' ? y + bodyH + (compact ? 10 : 14) + pullBob : y - 14 - pullBob;
    // 蓝色/橙色人体工学 T 型拉柄
    ctx.fillStyle = overloaded ? '#dc2626' : '#0284c7';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.5;
    roundRectPath(ctx, cx - (compact ? 13 : 16), gripY - 5, compact ? 26 : 32, 10, 5);
    ctx.fill();
    ctx.stroke();

    // 迷你手指扣握纹路
    ctx.fillStyle = '#fed7aa';
    ctx.strokeStyle = '#c2410c';
    ctx.lineWidth = 1.2;
    const handY = pullDir === 'down' ? gripY + 4 : gripY - 4;
    ctx.beginPath();
    ctx.arc(cx - 5, handY, compact ? 3.5 : 4.2, 0, Math.PI * 2);
    ctx.arc(cx + 1, handY + (pullDir === 'down' ? 1 : -1), compact ? 3.6 : 4.3, 0, Math.PI * 2);
    ctx.arc(cx + 7, handY, compact ? 3.4 : 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    if (!compact) {
      ctx.fillStyle = overloaded ? '#b91c1c' : '#0f1c2e';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      const dirLabel = overloaded
        ? '⚠️ 超量程！'
        : (pullDir === 'down' ? '⬇ 拖动手柄向下拉' : '⬆ 拖动手柄向上拉');
      const labelY = pullDir === 'down' ? gripY + 21 : gripY - 14;
      ctx.fillText(dirLabel, cx, labelY);
    }
  }

  ctx.restore();
  return {
    x: x - 8,
    y: y - 18,
    w: bodyW + 16,
    h: bodyH + 46,
  };
}

function drawGlowingFulcrumO(ctx, x, y, label = '支点 O') {
  ctx.save();
  // 琥珀金脉冲光环
  ctx.fillStyle = 'rgba(245, 158, 11, 0.28)';
  ctx.beginPath();
  ctx.arc(x, y, 16, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#f59e0b';
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(x, y, 8.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 10.5px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('O', x, y + 3.5);

  // 标签胶囊
  const bw = 54;
  ctx.fillStyle = '#fef3c7';
  ctx.strokeStyle = '#d97706';
  ctx.lineWidth = 1.5;
  roundRectPath(ctx, x - bw / 2, y + 18, bw, 18, 9);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#92400e';
  ctx.font = 'bold 10.5px sans-serif';
  ctx.fillText(label, x, y + 30.5);
  ctx.restore();
}

function drawForceVector(ctx, x, y, dirY, color, label) {
  // dirY: +1 向下箭头, -1 向上箭头
  const len = 38;
  const endY = y + dirY * len;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 3.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x, endY);
  ctx.stroke();

  // 箭头头部
  ctx.beginPath();
  ctx.moveTo(x, endY + dirY * 6);
  ctx.lineTo(x - 6.5, endY - dirY * 5.5);
  ctx.lineTo(x + 6.5, endY - dirY * 5.5);
  ctx.closePath();
  ctx.fill();

  // 标签（安全限位避免遮挡顶部力臂标尺或底部提示胶囊）
  ctx.font = 'bold 11px ui-monospace, Menlo, sans-serif';
  const tw = Math.max(72, ctx.measureText(label).width + 14);
  const bx = clamp(x - tw / 2, 12, 648 - tw);
  const rawBy = dirY > 0 ? endY + 9 : endY - 26;
  const by = clamp(rawBy, 134, 338);
  ctx.fillStyle = 'rgba(15, 28, 46, 0.94)';
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5;
  roundRectPath(ctx, bx, by, tw, 19, 8);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.fillText(label, bx + tw / 2, by + 13);
  ctx.restore();
}

function drawToolArmBracket(ctx, x1, x2, y, color, text) {
  if (Math.abs(x2 - x1) < 14) return;
  const left = Math.min(x1, x2);
  const right = Math.max(x1, x2);
  const mid = (left + right) * 0.5;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.2;
  ctx.setLineDash([5, 3]);
  ctx.beginPath();
  ctx.moveTo(left, y + 7);
  ctx.lineTo(left, y);
  ctx.lineTo(right, y);
  ctx.lineTo(right, y + 7);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.font = 'bold 11px sans-serif';
  const tw = Math.max(82, ctx.measureText(text).width + 16);
  const bx = clamp(mid - tw / 2, 12, 648 - tw);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.6;
  roundRectPath(ctx, bx, y - 20, tw, 19, 9);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.fillText(text, bx + tw / 2, y - 7);
  ctx.restore();
}

/**
 * 绘制三类杠杆实物交互工坊舞台（6 种真实生活工具 + 发光 O/F1/F2/L1/L2 标注 + 动态弹簧测力计）。
 */
export function drawLeverToolStage(ctx, ev, {
  W = 660,
  H = 400,
  showOverlay = true,
  time = 0,
  reducedMotion = false,
  ghostSnap = null,
} = {}) {
  const { tool, squeezeFrac } = ev;
  const squeeze = clamp(squeezeFrac, 0, 1);

  // 1. 洁净精密实验台蓝图背景
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#f8fbff');
  bg.addColorStop(1, '#eaf1f8');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // 精密毫米网格
  ctx.strokeStyle = 'rgba(29, 78, 216, 0.055)';
  ctx.lineWidth = 1;
  for (let gx = 20; gx < W; gx += 20) {
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, H);
    ctx.stroke();
  }
  for (let gy = 20; gy < H; gy += 20) {
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(W, gy);
    ctx.stroke();
  }

  // 2. 顶部工具类别 OLED 标题条
  const classColors = { 1: '#d97706', 2: '#15803d', 3: '#0284c7' };
  const accent = classColors[tool.leverClass] || '#1d4ed8';

  ctx.fillStyle = 'rgba(15, 28, 46, 0.94)';
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2;
  roundRectPath(ctx, 16, 12, W - 32, 46, 12);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = accent;
  roundRectPath(ctx, 26, 20, 110, 30, 8);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 12px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`第${['一', '二', '三'][tool.leverClass - 1]}类杠杆`, 81, 39);

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 14px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(`${tool.icon} ${tool.name}（${tool.arrangement}）`, 148, 33);

  ctx.fillStyle = '#94a3b8';
  ctx.font = 'bold 11px sans-serif';
  ctx.fillText(tool.tagline, 148, 50);

  // 右侧省力/费力结果胶囊
  const badgeText = ev.leverType === 'effortSaving'
    ? `省力 ${fmtNum(ev.mechanicalAdvantage, 2)}×`
    : (ev.leverType === 'equalArm' ? '等臂 1.0×' : `省距离 ${fmtNum(ev.distanceRatio, 2)}×`);
  ctx.fillStyle = ev.leverType === 'effortSaving' ? '#15803d' : (ev.leverType === 'equalArm' ? '#0284c7' : '#d97706');
  roundRectPath(ctx, W - 134, 21, 108, 28, 8);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 12px ui-monospace, Menlo, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(badgeText, W - 80, 39);

  // 3. 按具体实物工具绘制精细矢量结构与交互动画
  let fulcrum = { x: 240, y: 245 };
  let load = { x: 140, y: 245 };
  let effort = { x: 500, y: 245 };
  let pxPerCm = 3.5;
  let loadDirY = 1;
  let effortDirY = 1;
  let scaleMaxN = Math.max(12, Math.ceil(ev.effortForceN * 1.4 / 5) * 5);

  // 辅助地面台面
  ctx.fillStyle = '#dce6f2';
  ctx.fillRect(0, 322, W, H - 322);
  ctx.fillStyle = '#9fb7d0';
  ctx.fillRect(0, 322, W, 3);

  if (tool.id === 'crowbar') {
    // ===== 第一类：撬棍 (F2 — O — F1) =====
    pxPerCm = 4.2;
    const fx = 230;
    const fy = 246;
    const angle = (0.16 - squeeze * 0.34); // 下压手柄 -> 左端抬起巨石
    const l2Px = ev.loadArmCm * pxPerCm;
    const l1Px = ev.effortArmCm * pxPerCm;

    // 垫石支点
    ctx.fillStyle = '#b45309';
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(fx, fy + 4);
    ctx.lineTo(fx - 26, 322);
    ctx.lineTo(fx + 26, 322);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 旋转红钢撬棍
    ctx.save();
    ctx.translate(fx, fy);
    ctx.rotate(angle);
    const barGrad = ctx.createLinearGradient(0, -8, 0, 8);
    barGrad.addColorStop(0, '#f87171');
    barGrad.addColorStop(0.5, '#dc2626');
    barGrad.addColorStop(1, '#7f1d1d');
    ctx.fillStyle = barGrad;
    ctx.strokeStyle = '#450a0a';
    ctx.lineWidth = 2;
    roundRectPath(ctx, -l2Px - 26, -7, l2Px + Math.max(l1Px, 240) + 48, 14, 7);
    ctx.fill();
    ctx.stroke();
    // 握柄防滑黑胶套
    ctx.fillStyle = '#1e293b';
    roundRectPath(ctx, l1Px - 28, -9, 58, 18, 6);
    ctx.fill();
    ctx.restore();

    // 左侧巨石（随翘起升高）
    const rockX = fx - l2Px * Math.cos(angle);
    const rockY = fy - l2Px * Math.sin(angle);
    ctx.save();
    ctx.translate(rockX, rockY - 26);
    ctx.fillStyle = '#64748b';
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(-42, 24);
    ctx.lineTo(-48, -4);
    ctx.lineTo(-22, -30);
    ctx.lineTo(22, -28);
    ctx.lineTo(44, -2);
    ctx.lineTo(36, 24);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#94a3b8';
    ctx.beginPath();
    ctx.moveTo(-22, -22);
    ctx.lineTo(14, -20);
    ctx.lineTo(6, -4);
    ctx.lineTo(-26, -6);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`巨石 ${fmtNum(ev.loadN)}N`, 0, 10);
    ctx.restore();

    fulcrum = { x: fx, y: fy };
    load = { x: rockX, y: rockY };
    effort = {
      x: fx + l1Px * Math.cos(angle),
      y: fy + l1Px * Math.sin(angle),
    };
    loadDirY = 1;
    effortDirY = 1;
  } else if (tool.id === 'scissors') {
    // ===== 第一类：剪刀 (F2 — O — F1) =====
    pxPerCm = 14;
    const fx = 285;
    const fy = 228;
    const openAngle = 0.34 * (1 - squeeze * 0.85);
    const l2Px = ev.loadArmCm * pxPerCm;
    const l1Px = ev.effortArmCm * pxPerCm;

    // 被剪厚纸板
    const paperX = fx - l2Px;
    ctx.save();
    ctx.fillStyle = '#fde68a';
    ctx.strokeStyle = '#d97706';
    ctx.lineWidth = 2;
    roundRectPath(ctx, paperX - 36, fy - 42, 58, 84, 6);
    ctx.fill();
    ctx.stroke();
    // 剪开缺口动画
    if (squeeze > 0.35) {
      ctx.fillStyle = '#f1f5f9';
      const cutDepth = (squeeze - 0.35) * 76;
      ctx.beginPath();
      ctx.moveTo(paperX + 22, fy);
      ctx.lineTo(paperX + 22 - cutDepth, fy - 5);
      ctx.lineTo(paperX + 22 - cutDepth, fy + 5);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = '#92400e';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`厚卡纸`, paperX - 7, fy - 18);
    ctx.fillText(`${fmtNum(ev.loadN)}N`, paperX - 7, fy + 26);
    ctx.restore();

    // 上下两片金属剪刀刃 + 握环
    for (const sign of [-1, 1]) {
      ctx.save();
      ctx.translate(fx, fy);
      ctx.rotate(sign * openAngle);
      // 金属刀刃（向左）
      ctx.fillStyle = sign === -1 ? '#cbd5e1' : '#94a3b8';
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, -sign * 7);
      ctx.lineTo(-165, -sign * 2);
      ctx.lineTo(-150, sign * 10);
      ctx.lineTo(0, sign * 9);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // 握柄（向右）
      ctx.strokeStyle = sign === -1 ? '#1d4ed8' : '#0284c7';
      ctx.lineWidth = 10;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.max(130, l1Px + 18), sign * 18);
      ctx.stroke();
      // 指环
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.ellipse(Math.max(158, l1Px + 42), sign * 28, 28, 16, sign * 0.15, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    fulcrum = { x: fx, y: fy };
    load = { x: paperX, y: fy };
    effort = {
      x: fx + l1Px * Math.cos(openAngle),
      y: fy - l1Px * Math.sin(openAngle) - 18,
    };
    loadDirY = -1;
    effortDirY = 1;
  } else if (tool.id === 'nutcracker') {
    // ===== 第二类：核桃夹 (O — F2 — F1) =====
    pxPerCm = 16;
    const fx = 140;
    const fy = 228;
    const openAngle = 0.28 * (1 - squeeze * 0.72);
    const l2Px = ev.loadArmCm * pxPerCm;
    const l1Px = ev.effortArmCm * pxPerCm;

    // 中间核桃
    const nutX = fx + l2Px;
    const squash = 1 - squeeze * 0.18;
    ctx.save();
    ctx.translate(nutX, fy);
    ctx.scale(1 + squeeze * 0.08, squash);
    ctx.fillStyle = '#b45309';
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.ellipse(0, 0, 26, 22, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // 核桃纹路 / 裂纹
    ctx.strokeStyle = squeeze > 0.7 ? '#fef08a' : '#78350f';
    ctx.lineWidth = squeeze > 0.7 ? 2.4 : 1.5;
    ctx.beginPath();
    ctx.moveTo(-12, -14);
    ctx.lineTo(0, 0);
    ctx.lineTo(10, 14);
    if (squeeze > 0.7) {
      ctx.moveTo(0, 0);
      ctx.lineTo(16, -9);
      ctx.moveTo(0, 0);
      ctx.lineTo(-14, 10);
    }
    ctx.stroke();
    ctx.restore();

    // 上下双臂压杆
    for (const sign of [-1, 1]) {
      ctx.save();
      ctx.translate(fx, fy);
      ctx.rotate(sign * openAngle);
      const armGrad = ctx.createLinearGradient(0, -8, 0, 8);
      armGrad.addColorStop(0, '#e2e8f0');
      armGrad.addColorStop(1, '#64748b');
      ctx.fillStyle = armGrad;
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 2;
      roundRectPath(ctx, -10, sign * 10 - 8, 355, 16, 8);
      ctx.fill();
      ctx.stroke();
      // 蓝色手柄胶套
      ctx.fillStyle = '#15803d';
      roundRectPath(ctx, 210, sign * 10 - 10, 138, 20, 9);
      ctx.fill();
      ctx.restore();
    }

    fulcrum = { x: fx, y: fy };
    load = { x: nutX, y: fy - 20 };
    effort = {
      x: fx + l1Px * Math.cos(openAngle),
      y: fy - l1Px * Math.sin(openAngle) - 10,
    };
    loadDirY = -1;
    effortDirY = 1;
  } else if (tool.id === 'wheelbarrow') {
    // ===== 第二类：独轮车 (O — F2 — F1) =====
    pxPerCm = 2.7;
    const fx = 148;
    const fy = 286;
    const liftAngle = -squeeze * 0.24; // 逆时针抬起车把
    const l2Px = ev.loadArmCm * pxPerCm;
    const l1Px = ev.effortArmCm * pxPerCm;

    // 独轮车整体绕前轮轴 O 旋转
    ctx.save();
    ctx.translate(fx, fy);
    ctx.rotate(liftAngle);

    // 车架支撑腿
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(l2Px + 58, 0);
    ctx.lineTo(l2Px + 72, 34);
    ctx.stroke();

    // 长木手柄与主车梁
    ctx.strokeStyle = '#92400e';
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(378, -32);
    ctx.stroke();

    // 金属车斗
    ctx.fillStyle = '#0284c7';
    ctx.strokeStyle = '#0c4a6e';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(30, -10);
    ctx.lineTo(48, -68);
    ctx.lineTo(205, -74);
    ctx.lineTo(174, -14);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 砂石与红砖重物
    ctx.fillStyle = '#ea580c';
    ctx.strokeStyle = '#7c2d12';
    ctx.lineWidth = 1.6;
    for (let i = 0; i < 3; i++) {
      roundRectPath(ctx, 72 + i * 32, -88, 30, 16, 3);
      ctx.fill();
      ctx.stroke();
    }
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`砖沙 ${fmtNum(ev.loadN)}N`, 122, -34);

    // 防滑握把
    ctx.fillStyle = '#15803d';
    roundRectPath(ctx, 336, -42, 46, 16, 7);
    ctx.fill();
    ctx.restore();

    // 前轮橡胶轮胎（中心即支点 O）
    ctx.save();
    ctx.translate(fx, fy);
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.arc(0, 0, 34, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#cbd5e1';
    ctx.beginPath();
    ctx.arc(0, 0, 20, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 2.5;
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 4 + squeeze * 1.4;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 19, Math.sin(a) * 19);
      ctx.lineTo(-Math.cos(a) * 19, -Math.sin(a) * 19);
      ctx.stroke();
    }
    ctx.restore();

    fulcrum = { x: fx, y: fy };
    load = {
      x: fx + l2Px * Math.cos(liftAngle),
      y: fy + l2Px * Math.sin(liftAngle) - 36,
    };
    effort = {
      x: fx + l1Px * Math.cos(liftAngle),
      y: fy + l1Px * Math.sin(liftAngle) - 24,
    };
    loadDirY = 1;
    effortDirY = -1;
  } else if (tool.id === 'tweezers') {
    // ===== 第三类：镊子 (O — F1 — F2) =====
    pxPerCm = 30;
    const fx = 115;
    const fy = 228;
    const gap = 0.14 * (1 - squeeze * 0.72);
    const l1Px = ev.effortArmCm * pxPerCm;
    const l2Px = ev.loadArmCm * pxPerCm;

    // 尾部焊接弹性铰链
    ctx.fillStyle = '#64748b';
    ctx.beginPath();
    ctx.arc(fx, fy, 13, 0, Math.PI * 2);
    ctx.fill();

    // 上下不锈钢镊臂
    for (const sign of [-1, 1]) {
      ctx.save();
      ctx.translate(fx, fy);
      ctx.rotate(sign * gap);
      const grad = ctx.createLinearGradient(0, -6, 360, 6);
      grad.addColorStop(0, '#94a3b8');
      grad.addColorStop(0.5, '#e2e8f0');
      grad.addColorStop(1, '#64748b');
      ctx.fillStyle = grad;
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, sign * 6);
      ctx.lineTo(l2Px + 8, sign * 2);
      ctx.lineTo(l2Px + 14, -sign * 4);
      ctx.lineTo(0, -sign * 6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // 尖端夹取蓝色晶体标本
    const gemX = fx + l2Px + 10;
    const gemY = fy;
    ctx.save();
    ctx.translate(gemX, gemY);
    ctx.fillStyle = '#38bdf8';
    ctx.strokeStyle = '#0369a1';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -16);
    ctx.lineTo(15, 0);
    ctx.lineTo(0, 16);
    ctx.lineTo(-15, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    fulcrum = { x: fx, y: fy };
    effort = {
      x: fx + l1Px * Math.cos(gap),
      y: fy - l1Px * Math.sin(gap) - 8,
    };
    load = { x: gemX, y: gemY };
    effortDirY = 1;
    loadDirY = -1;
  } else {
    // ===== 第三类：钓鱼竿 (O — F1 — F2) =====
    pxPerCm = 2.4;
    const fx = 112;
    const fy = 282;
    const liftAngle = -0.14 - squeeze * 0.34;
    const l1Px = ev.effortArmCm * pxPerCm;
    const l2Px = ev.loadArmCm * pxPerCm;

    // 右侧波光河面
    ctx.fillStyle = '#bae6fd';
    ctx.fillRect(310, 322, W - 310, H - 322);
    ctx.strokeStyle = '#0284c7';
    ctx.lineWidth = 2;
    for (let i = 0; i < 6; i++) {
      const wx = 335 + i * 54 + (reducedMotion ? 0 : Math.sin(time * 2.4 + i) * 5);
      ctx.beginPath();
      ctx.arc(wx, 336, 16, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
    }

    // 竿尖世界坐标（带真实弹性弯曲弧度）
    const tipX = fx + l2Px * Math.cos(liftAngle);
    const tipY = fy + l2Px * Math.sin(liftAngle) + 18;
    const gripX = fx + l1Px * Math.cos(liftAngle);
    const gripY = fy + l1Px * Math.sin(liftAngle);
    const ctrlX = (gripX + tipX) * 0.55;
    const ctrlY = Math.min(gripY, tipY) - 34;

    // 碳纤维弹性钓竿
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 6.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(fx, fy);
    ctx.quadraticCurveTo(ctrlX, ctrlY, tipX, tipY);
    ctx.stroke();

    // 软木握把与渔轮
    ctx.strokeStyle = '#d97706';
    ctx.lineWidth = 11;
    ctx.beginPath();
    ctx.moveTo(fx, fy);
    ctx.lineTo(gripX + 12, gripY - 4);
    ctx.stroke();
    ctx.fillStyle = '#475569';
    ctx.beginPath();
    ctx.arc(gripX - 6, gripY + 12, 11, 0, Math.PI * 2);
    ctx.fill();

    // 鱼线与跃出水面小鱼
    const fishY = clamp(tipY + 95, 195, 312);
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(tipX, tipY);
    ctx.lineTo(tipX, fishY - 12);
    ctx.stroke();

    ctx.save();
    ctx.translate(tipX, fishY);
    ctx.fillStyle = '#0ea5e9';
    ctx.strokeStyle = '#0369a1';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(0, 0, 22, 13, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(19, 0);
    ctx.lineTo(31, -10);
    ctx.lineTo(31, 10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(-10, -3, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(-11, -3, 1.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    fulcrum = { x: fx, y: fy };
    effort = { x: gripX, y: gripY };
    load = { x: tipX, y: tipY };
    effortDirY = -1;
    loadDirY = 1;
  }

  // 4. 定格对照幽灵标注（若已定格）
  if (ghostSnap && ghostSnap.mode === 'leverTool' && ghostSnap.toolId === tool.id) {
    ctx.save();
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.85)';
    ctx.fillStyle = 'rgba(245, 158, 11, 0.14)';
    ctx.lineWidth = 1.8;
    ctx.setLineDash([5, 4]);
    roundRectPath(ctx, 18, 66, 222, 26, 8);
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#b45309';
    ctx.font = 'bold 11px ui-monospace, Menlo, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(
      `📌 定格对照：L₁=${ghostSnap.effortArmCm}cm → F₁=${fmtNum(ghostSnap.effortForceN)}N (MA ${fmtNum(ghostSnap.ma, 2)}×)`,
      26,
      83,
    );
    ctx.restore();
  }

  // 5. 在动力点 F1 处挂载实时动画迷你手拉弹簧测力计（与动力矢量箭头左右分置，杜绝重叠）
  const scaleOnRight = effortDirY > 0;
  const scaleCx = clamp(effort.x + (scaleOnRight ? 34 : -34), 48, W - 44);
  const scaleTopY = effortDirY > 0
    ? clamp(effort.y + 8, 128, H - 122)
    : clamp(effort.y - 84, 128, H - 134);
  const scaleRect = drawPrecisionSpringDynamometer(ctx, {
    cx: scaleCx,
    topY: scaleTopY,
    forceN: ev.effortForceN,
    maxN: scaleMaxN,
    pullDir: effortDirY > 0 ? 'down' : 'up',
    compact: true,
    showHand: true,
    pulling: squeeze > 0.05,
    time,
    reducedMotion,
  });

  // 6. 发光彩色 5 要素标注层（O / F1 / F2 / L1 / L2）
  if (showOverlay) {
    // 动力臂 L1 (青色) 与 阻力臂 L2 (橙红色) 分层置于工具上方
    const armY1 = 88;
    const armY2 = 120;
    drawToolArmBracket(ctx, fulcrum.x, effort.x, armY1, '#0891b2', `动力臂 L₁ = ${fmtNum(ev.effortArmCm, 0)} cm`);
    drawToolArmBracket(ctx, fulcrum.x, load.x, armY2, '#ea580c', `阻力臂 L₂ = ${fmtNum(ev.loadArmCm, 0)} cm`);

    drawForceVector(ctx, load.x, load.y, loadDirY, '#dc2626', `阻力 F₂ = ${fmtNum(ev.loadN)} N`);
    const f1ArrowX = clamp(effort.x + (scaleOnRight ? -34 : 38), 58, W - 58);
    drawForceVector(
      ctx,
      f1ArrowX,
      effort.y,
      effortDirY,
      '#1d4ed8',
      `动力 F₁ = ${fmtNum(ev.effortForceN)} N`,
    );
    drawGlowingFulcrumO(ctx, fulcrum.x, fulcrum.y);
  }

  return {
    fulcrum,
    load,
    effort,
    pxPerCm,
    scaleRect,
    dragRect: { x: 40, y: 80, w: W - 80, h: H - 120 },
  };
}
