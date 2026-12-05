import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BENCH_WIDTH,
  BENCH_HEIGHT,
  COLOR_INFO,
  SPECTRUM_COLORS,
  mixRGBColors,
  filterRGB,
  reflectRay,
  refractThroughLens,
  traceOptics,
  evaluateMission,
  calculateStars,
  sanitizeProgress,
} from '../engine.js';
import { CHAPTERS, LEVELS, SANDBOX_MODE } from '../levels.js';
import { VOICE_MAP, VOICE_SCRIPTS } from '../voice-map.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const GAME_DIR = path.resolve(__dirname, '..');

test('Rainbow Optics Lab Physics & Mission Engine', async (t) => {
  await t.test('exact Law of Reflection (theta_i === theta_r) across all angles and labeled 光的反射', () => {
    assert.equal(BENCH_WIDTH, 640);
    assert.equal(BENCH_HEIGHT, 380);

    // 水平向右光束 (1, 0) 射向不同角度的平面镜
    const testAngles = [15, 30, 45, 60, 75, 120, 135, 150, 165];
    for (const mirrorAngle of testAngles) {
      const res = reflectRay({ x: 1, y: 0 }, mirrorAngle);
      assert.ok(
        Math.abs(res.incidenceDeg - res.reflectionDeg) < 1e-9,
        `Mirror ${mirrorAngle}°: expected theta_i (${res.incidenceDeg}) === theta_r (${res.reflectionDeg})`,
      );
      const len = Math.hypot(res.outDir.x, res.outDir.y);
      assert.ok(Math.abs(len - 1) < 1e-9, 'Reflected vector must be unit length');
    }

    // 45° 平面镜 (\)：向右光 (1, 0) 严格反射为竖直向下 (0, 1)，入射角 = 反射角 = 45°
    const r45 = reflectRay({ x: 1, y: 0 }, 45);
    assert.ok(Math.abs(r45.outDir.x) < 1e-9);
    assert.ok(Math.abs(r45.outDir.y - 1) < 1e-9);
    assert.ok(Math.abs(r45.incidenceDeg - 45) < 1e-9);
    assert.ok(Math.abs(r45.reflectionDeg - 45) < 1e-9);

    // 150° (-30°) 平面镜：向右光反射至 -60° (cos=-60°=0.5, sin=-60°=-0.866)，入射角 = 反射角 = 60°
    const r150 = reflectRay({ x: 1, y: 0 }, 150);
    assert.ok(Math.abs(r150.outDir.x - 0.5) < 1e-6);
    assert.ok(Math.abs(r150.outDir.y + Math.sqrt(3) / 2) < 1e-6);
    assert.ok(Math.abs(r150.incidenceDeg - 60) < 1e-6);
    assert.ok(Math.abs(r150.reflectionDeg - 60) < 1e-6);

    // 追踪结果中平面镜事件必须严格标注为「光的反射」，绝不是「折射」
    const trace = traceOptics({
      sources: [{ id: 's', x: 50, y: 120, angleDeg: 0, color: 'white', beamCount: 1 }],
      elements: [{ id: 'm', type: 'mirror', x: 250, y: 120, angleDeg: 45, length: 80 }],
      walls: [],
      sensors: [{ id: 't', x: 250, y: 300, radius: 20, requiredColor: 'white' }],
    });
    assert.equal(trace.interactions.length, 1);
    assert.equal(trace.interactions[0].type, 'reflection');
    assert.equal(trace.interactions[0].phenomenon, '光的反射');
    assert.ok(!trace.interactions[0].phenomenon.includes('折射'));
    assert.equal(trace.sensorStates.t.satisfied, true);
  });

  await t.test('convex lens converges parallel rays to exact real focus F (true refraction)', () => {
    const lens = { id: 'cvx', type: 'convexLens', x: 300, y: 190, angleDeg: 90, height: 120, focalLength: 150 };
    // 测试 5 束平行光经凸透镜后全部指向 (450, 190)
    const ys = [154, 172, 190, 208, 226];
    for (const y of ys) {
      const res = refractThroughLens({ x: 1, y: 0 }, { x: 300, y }, lens);
      assert.ok(Math.abs(res.focalPoint.x - 450) < 1e-6);
      assert.ok(Math.abs(res.focalPoint.y - 190) < 1e-6);
      // 从击中点沿出射方向前进 dx = 150 必精准经过 (450, 190)
      const t = 150 / res.outDir.x;
      const crossY = y + t * res.outDir.y;
      assert.ok(Math.abs(crossY - 190) < 1e-6, `Ray at y=${y} crossed focal plane at y=${crossY}, expected 190`);
    }

    // 经过光心 (y=190) 的光线方向完全不变
    const centerRay = refractThroughLens({ x: 1, y: 0 }, { x: 300, y: 190 }, lens);
    assert.ok(Math.abs(centerRay.outDir.x - 1) < 1e-9);
    assert.ok(Math.abs(centerRay.outDir.y) < 1e-9);

    // 端到端聚焦检验：透镜位于 x=300 时，焦点 (450,190) 捕获全部 5 束光线；透镜偏离至 x=180 时不聚焦
    const baseScene = {
      sources: [{ id: 'sun', x: 50, y: 190, angleDeg: 0, color: 'white', beamCount: 5, beamSpacing: 18 }],
      walls: [],
      sensors: [{ id: 'flower', x: 450, y: 190, radius: 15, requiredColor: 'white', minRays: 5, requiresLens: 'convexLens', kind: 'sunflower' }],
    };
    const focused = traceOptics({ ...baseScene, elements: [lens] });
    assert.equal(focused.sensorStates.flower.lensHitCount, 5);
    assert.equal(focused.sensorStates.flower.satisfied, true);
    assert.ok(focused.interactions.every((ev) => ev.phenomenon === '光的折射'));

    const unfocused = traceOptics({ ...baseScene, elements: [{ ...lens, x: 180 }] });
    assert.equal(unfocused.sensorStates.flower.satisfied, false);
  });

  await t.test('concave lens diverges parallel rays cleanly from virtual focus and lights dual sensors', () => {
    const lens = { id: 'ccv', type: 'concaveLens', x: 220, y: 190, angleDeg: 90, height: 112, focalLength: 105 };
    const topRefr = refractThroughLens({ x: 1, y: 0 }, { x: 220, y: 162 }, lens);
    const botRefr = refractThroughLens({ x: 1, y: 0 }, { x: 220, y: 218 }, lens);

    // 上方光线向上发散 (dy < 0)，下方光线向下发散 (dy > 0)，且虚焦点位于入射侧 (x = 220 - 105 = 115)
    assert.ok(topRefr.outDir.y < -0.15, 'Top ray should diverge upward');
    assert.ok(botRefr.outDir.y > 0.15, 'Bottom ray should diverge downward');
    assert.ok(Math.abs(topRefr.outDir.y + botRefr.outDir.y) < 1e-9, 'Divergence should be symmetric');
    assert.ok(Math.abs(topRefr.virtualOrigin.x - 115) < 1e-6);
    assert.ok(Math.abs(topRefr.virtualOrigin.y - 190) < 1e-6);

    // 反向延长线应精准指向虚焦点 (115, 190)
    const backT = -105 / topRefr.outDir.x;
    assert.ok(Math.abs((162 + backT * topRefr.outDir.y) - 190) < 1e-6);

    const trace = traceOptics({
      sources: [{ id: 'src', x: 55, y: 190, angleDeg: 0, color: 'white', beamCount: 5, beamSpacing: 14 }],
      elements: [lens],
      walls: [{ id: 'w', x: 355, y: 152, w: 30, h: 76 }],
      sensors: [
        { id: 'up', x: 535, y: 82, radius: 26, requiredColor: 'white' },
        { id: 'dn', x: 535, y: 298, radius: 26, requiredColor: 'white' },
      ],
    });
    assert.equal(trace.sensorStates.up.satisfied, true);
    assert.equal(trace.sensorStates.dn.satisfied, true);
    assert.ok(trace.virtualRays.length === 5, 'Should emit virtual focus extension lines');
  });

  await t.test('glass prism disperses white light into 7 distinct Newton spectrum colors monotonically', () => {
    assert.equal(SPECTRUM_COLORS.length, 7);
    const trace = traceOptics({
      sources: [{ id: 'sun', x: 55, y: 130, angleDeg: 0, color: 'white', beamCount: 1 }],
      elements: [{ id: 'p1', type: 'prism', x: 270, y: 130, angleDeg: 0, radius: 42 }],
      walls: [],
      sensors: [{ id: 'spec', x: 535, y: 268, halfHeight: 70, requiredColor: 'rainbow', kind: 'spectrum' }],
    });

    assert.equal(trace.stats.dispersionCount, 1);
    assert.equal(trace.sensorStates.spec.spectrumCount, 7);
    assert.equal(trace.sensorStates.spec.satisfied, true);
    assert.deepEqual(
      trace.sensorStates.spec.hitSpectrumList,
      ['red', 'orange', 'yellow', 'green', 'cyan', 'blue', 'violet'],
    );

    // 验证红光偏折最小（y 最小）到紫光偏折最大（y 最大）严格单调递增
    const yByColor = Object.fromEntries(
      trace.sensorStates.spec.hitPoints.map((pt) => [pt.spectrumColor, pt.y]),
    );
    const orderedKeys = SPECTRUM_COLORS.map((c) => c.key);
    for (let i = 1; i < orderedKeys.length; i++) {
      assert.ok(
        yByColor[orderedKeys[i]] > yByColor[orderedKeys[i - 1]],
        `Expected ${orderedKeys[i]} (${yByColor[orderedKeys[i]]}) to bend more than ${orderedKeys[i - 1]} (${yByColor[orderedKeys[i - 1]]})`,
      );
    }

    // 单色红光进入三棱镜只折射不伪造七彩色散
    const monoTrace = traceOptics({
      sources: [{ id: 'red', x: 55, y: 130, angleDeg: 0, color: 'red', beamCount: 1 }],
      elements: [{ id: 'p1', type: 'prism', x: 270, y: 130, angleDeg: 0, radius: 42 }],
      walls: [],
      sensors: [{ id: 'spec', x: 535, y: 268, halfHeight: 70, requiredColor: 'rainbow', kind: 'spectrum' }],
    });
    assert.equal(monoTrace.stats.dispersionCount, 0);
    assert.equal(monoTrace.sensorStates.spec.satisfied, false);
  });

  await t.test('mixRGBColors covers all 7 non-black additive light mixtures plus black', () => {
    assert.equal(mixRGBColors(0, 0, 0).key, 'black');
    assert.equal(mixRGBColors(1, 0, 0).key, 'red');
    assert.equal(mixRGBColors(0, 1, 0).key, 'green');
    assert.equal(mixRGBColors(0, 0, 1).key, 'blue');
    assert.equal(mixRGBColors(1, 1, 0).key, 'yellow');
    assert.equal(mixRGBColors(0, 1, 1).key, 'cyan');
    assert.equal(mixRGBColors(1, 0, 1).key, 'magenta');
    assert.equal(mixRGBColors(1, 1, 1).key, 'white');

    assert.equal(mixRGBColors(1, 1, 0).name, '黄光');
    assert.equal(mixRGBColors(0, 1, 1).name, '青光');
    assert.equal(mixRGBColors(1, 0, 1).name, '品红光');
    assert.equal(mixRGBColors(1, 1, 1).name, '白光');
    assert.ok(COLOR_INFO.yellow && COLOR_INFO.cyan && COLOR_INFO.magenta && COLOR_INFO.white);
  });

  await t.test('color filters transmit only matching RGB channel and block non-matching wavelengths', () => {
    assert.deepEqual(filterRGB([1, 1, 1], 'red'), [1, 0, 0]);
    assert.deepEqual(filterRGB([1, 1, 1], 'green'), [0, 1, 0]);
    assert.deepEqual(filterRGB([1, 1, 1], 'blue'), [0, 0, 1]);
    assert.deepEqual(filterRGB([1, 0, 0], 'blue'), [0, 0, 0]);
    assert.deepEqual(filterRGB([0, 1, 0], 'red'), [0, 0, 0]);
    assert.deepEqual(filterRGB([1, 1, 0], 'green'), [0, 1, 0]);

    // 白光过红滤片变红光；红光再过蓝滤片完全阻断
    const blockedTrace = traceOptics({
      sources: [{ id: 'w', x: 40, y: 180, angleDeg: 0, color: 'white', beamCount: 1 }],
      elements: [
        { id: 'fr', type: 'filter', filterColor: 'red', x: 180, y: 180, angleDeg: 90, length: 70 },
        { id: 'fb', type: 'filter', filterColor: 'blue', x: 320, y: 180, angleDeg: 90, length: 70 },
      ],
      walls: [],
      sensors: [{ id: 's', x: 500, y: 180, radius: 24, requiredColor: 'any' }],
    });
    assert.equal(blockedTrace.sensorStates.s.hitCount, 0);
    assert.equal(blockedTrace.sensorStates.s.satisfied, false);

    // 障碍墙阻挡直线光路
    const wallTrace = traceOptics({
      sources: [{ id: 'w', x: 40, y: 180, angleDeg: 0, color: 'white', beamCount: 1 }],
      elements: [],
      walls: [{ id: 'wall', x: 250, y: 120, w: 30, h: 120 }],
      sensors: [{ id: 's', x: 500, y: 180, radius: 24, requiredColor: 'white' }],
    });
    assert.equal(wallTrace.sensorStates.s.hitCount, 0);
  });

  await t.test('all 12 levels fail initialState, pass sampleSolution, require real setup, and have zero parameter spoilers', () => {
    assert.equal(CHAPTERS.length, 3);
    assert.equal(LEVELS.length, 12);
    assert.equal(SANDBOX_MODE.isSandbox, true);
    assert.ok(SANDBOX_MODE.initialState);
    assert.ok(Array.isArray(SANDBOX_MODE.presets) && SANDBOX_MODE.presets.length >= 4);

    const ids = new Set();
    for (const level of LEVELS) {
      assert.ok(!ids.has(level.id), `Duplicate level id ${level.id}`);
      ids.add(level.id);
      assert.ok(level.initialState && Array.isArray(level.initialState.elements), `Level ${level.id} missing initialState`);
      assert.ok(level.sampleSolution && Array.isArray(level.sampleSolution.elements), `Level ${level.id} missing sampleSolution`);
      assert.ok(level.hint && level.hint.length > 0, `Level ${level.id} missing hint`);
      assert.ok(
        level.scienceCard && level.scienceCard.title && level.scienceCard.body && level.scienceCard.formula,
        `Level ${level.id} missing complete scienceCard`,
      );

      // 严禁题干参数剧透（不出现具体角度数字、坐标、焦距数值或直接泄密混色配方）
      assert.doesNotMatch(level.question, /\d+\s*°|\d+\s*度/, `Level ${level.id} question spoils exact angle`);
      assert.doesNotMatch(level.question, /x\s*=\s*\d+|y\s*=\s*\d+|\d+\s*px/i, `Level ${level.id} question spoils coordinates`);
      assert.doesNotMatch(level.question, /红光?\s*[+＋和与]\s*绿光?|绿光?\s*[+＋和与]\s*蓝光?|红光?\s*[+＋和与]\s*蓝光?/, `Level ${level.id} question spoils RGB pair recipe`);

      // 初始状态必须未过关（零水关 / 零 0 步通关）
      const initRes = evaluateMission(level.initialState, level);
      assert.equal(initRes.passed, false, `Level ${level.id} (${level.title}) should fail at initialState`);

      // 参考解法必须 100% 通关
      const passRes = evaluateMission(level.sampleSolution, level);
      assert.equal(passRes.passed, true, `Level ${level.id} (${level.title}) failed sampleSolution: ${passRes.feedback}`);

      // 确保 sampleSolution 相对 initialState 进行了真实光学元件操作
      assert.notDeepEqual(
        level.initialState.elements,
        level.sampleSolution.elements,
        `Level ${level.id} must require moving or rotating optical elements`,
      );

      // 含科学结论题的关卡缺选或选错都不可过关
      if (level.goal && level.goal.requiredChoice) {
        const missing = evaluateMission({ ...level.sampleSolution, selectedChoice: '' }, level);
        assert.equal(missing.passed, false, `Level ${level.id} must fail when choice is missing`);
        assert.equal(missing.reason, 'choiceMissing');

        const wrongChoice = level.choices.find((c) => c.id !== level.goal.requiredChoice);
        assert.ok(wrongChoice, `Level ${level.id} needs distractor choices`);
        const wrongRes = evaluateMission({ ...level.sampleSolution, selectedChoice: wrongChoice.id }, level);
        assert.equal(wrongRes.passed, false, `Level ${level.id} must fail on wrong choice`);
        assert.equal(wrongRes.reason, 'choiceWrong');
      }
    }
  });

  await t.test('strict scientific terminology audit: plane mirrors are NEVER mistakenly called 折射', () => {
    const filesToAudit = ['levels.js', 'voice-map.js', 'index.html', 'game.js', 'engine.js'];
    for (const fileName of filesToAudit) {
      const content = fs.readFileSync(path.join(GAME_DIR, fileName), 'utf8');
      // 严禁出现旧版错误表述："光束折射照亮"、"Z字折射"、"找准折射角度"、"平面镜折射"
      assert.doesNotMatch(content, /光束折射照亮|Z字折射|找准折射角度|平面镜的?折射/, `${fileName} contains forbidden reflection/refraction terminology error`);
    }

    // 检查所有第 1 篇章（平面镜反射工坊）题干与提示均绝不把镜面反射误称“折射”
    for (const lv of LEVELS.filter((item) => item.chapter === 1)) {
      assert.doesNotMatch(lv.question, /折射/, `Chapter 1 Level ${lv.id} question should not say 折射`);
      assert.doesNotMatch(lv.hint, /折射/, `Chapter 1 Level ${lv.id} hint should not say 折射`);
    }
  });

  await t.test('calculateStars and sanitizeProgress enforce strict bounds', () => {
    assert.equal(calculateStars(0, 0), 3);
    assert.equal(calculateStars(1, 0), 2);
    assert.equal(calculateStars(0, 1), 2);
    assert.equal(calculateStars(1, 1), 2);
    assert.equal(calculateStars(2, 0), 1);
    assert.equal(calculateStars(0, 2), 1);
    assert.equal(calculateStars(-1, -1), 3);

    const clean = sanitizeProgress({
      1: 3,
      2: '2',
      12: 5,
      0: 3,
      13: 3,
      abc: 2,
      4: 'bad',
      5: 0,
      6: -2,
      7: 0.4,
      8: Number.NaN,
      cleared: { 1: 3 },
    }, 12);
    assert.deepEqual(clean, { 1: 3, 2: 2, 12: 3 });
    assert.deepEqual(sanitizeProgress(null, 12), {});
    assert.deepEqual(sanitizeProgress([1, 2, 3], 12), {});
  });

  await t.test('voice-map exports VOICE_MAP stub and 12 unique kid-friendly VOICE_SCRIPTS', () => {
    assert.equal(typeof VOICE_MAP, 'object');
    assert.ok(!Array.isArray(VOICE_MAP));
    assert.ok(Array.isArray(VOICE_SCRIPTS));
    assert.equal(VOICE_SCRIPTS.length, 12);

    const keys = new Set(VOICE_SCRIPTS.map((item) => item.key));
    assert.equal(keys.size, 12, 'VOICE_SCRIPTS keys must be unique');
    for (const required of ['chapter_1', 'chapter_2', 'chapter_3', 'reflection', 'convex_focus', 'concave_diverge', 'prism_rainbow', 'rgb_mix', 'sandbox', 'hint', 'wrong', 'win']) {
      assert.ok(keys.has(required), `VOICE_SCRIPTS missing required key: ${required}`);
    }
    for (const item of VOICE_SCRIPTS) {
      assert.ok(typeof item.key === 'string' && item.key.length > 0);
      assert.ok(typeof item.text === 'string' && item.text.length >= 12);
    }
  });
});
