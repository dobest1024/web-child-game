import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  GRID_SIZES,
  SYMMETRY_MODES,
  TILE_SHAPES,
  PALETTES,
  createEmptyGrid,
  cloneGrid,
  normalizeCell,
  cellsEqual,
  rotateTriCW,
  flipTriH,
  flipTriV,
  flipTriDiagMain,
  flipTriDiagAnti,
  getSymmetricTargets,
  applySymmetryStroke,
  verifyGridSymmetry,
  computeAxisDistance,
  evaluateBlueprint,
  formatCoord,
  buildCoordinateClues,
  calculateStars,
  sanitizeProgress,
} from '../engine.js';
import { CHAPTERS, LEVELS } from '../levels.js';
import { VOICE_MAP, VOICE_SCRIPTS } from '../voice-map.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const GAME_ROOT = path.resolve(__dirname, '..');

test('Mosaic Weaver Engine & Assets', async (t) => {
  await t.test('1. mirror_v transforms coordinates and flips diagonal triangles horizontally', () => {
    const targets = getSymmetricTargets(2, 1, 8, 'mirror_v', 0);
    assert.deepEqual(targets, [
      { r: 2, c: 1, rot: 0 },
      { r: 2, c: 6, rot: 1 }, // ◢(0) 镜像翻转成 ◣(1)
    ]);

    const targetsTopLeft = getSymmetricTargets(3, 0, 10, 'mirror_v', 2);
    assert.deepEqual(targetsTopLeft, [
      { r: 3, c: 0, rot: 2 },
      { r: 3, c: 9, rot: 3 }, // ◤(2) 镜像翻转成 ◥(3)
    ]);
  });

  await t.test('2. mirror_h transforms coordinates and flips diagonal triangles vertically', () => {
    const targets = getSymmetricTargets(1, 5, 8, 'mirror_h', 0);
    assert.deepEqual(targets, [
      { r: 1, c: 5, rot: 0 },
      { r: 6, c: 5, rot: 3 }, // ◢(0) 上下倒影翻转成 ◥(3)
    ]);

    const targetsBL = getSymmetricTargets(0, 2, 12, 'mirror_h', 1);
    assert.deepEqual(targetsBL, [
      { r: 0, c: 2, rot: 1 },
      { r: 11, c: 2, rot: 2 }, // ◣(1) 上下倒影翻转成 ◤(2)
    ]);
  });

  await t.test('3. quad 4-way cross symmetry forms a 4-quadrant symmetric diamond with tri tiles', () => {
    // 在 8x8 中心左上格 (3,3) 落 ◢(0)，四向联动应生成 ◢(0), ◣(1), ◥(3), ◤(2)
    const targets = getSymmetricTargets(3, 3, 8, 'quad', 0);
    assert.equal(targets.length, 4);
    assert.deepEqual(targets, [
      { r: 3, c: 3, rot: 0 },
      { r: 3, c: 4, rot: 1 },
      { r: 4, c: 3, rot: 3 },
      { r: 4, c: 4, rot: 2 },
    ]);
  });

  await t.test('4. kaleidoscope 8-way dihedral D4 yields 8 targets off-diagonal and 4 on-diagonal', () => {
    // 非对角线坐标 (1, 3) 在 10x10 网格上应展开为 8 个不重复坐标
    const offDiag = getSymmetricTargets(1, 3, 10, 'kaleidoscope', 0);
    assert.equal(offDiag.length, 8);
    const coords = new Set(offDiag.map((item) => `${item.r},${item.c}`));
    assert.equal(coords.size, 8);
    assert.ok(coords.has('1,3'));
    assert.ok(coords.has('3,8'));
    assert.ok(coords.has('8,6'));
    assert.ok(coords.has('6,1'));
    assert.ok(coords.has('1,6'));
    assert.ok(coords.has('8,3'));
    assert.ok(coords.has('3,1'));
    assert.ok(coords.has('6,8'));

    // 主对角线坐标 (2, 2) 在 10x10 网格上应折叠为 4 个对称角点
    const onDiag = getSymmetricTargets(2, 2, 10, 'kaleidoscope', 0);
    assert.equal(onDiag.length, 4);

    // 越界坐标安全返回空数组
    assert.deepEqual(getSymmetricTargets(-1, 2, 8, 'kaleidoscope', 0), []);
    assert.deepEqual(getSymmetricTargets(2, 8, 8, 'kaleidoscope', 0), []);
  });

  await t.test('5. D4 triangle orientation algebra satisfies reflection involution and 4-fold rotation', () => {
    for (let rot = 0; rot < 4; rot++) {
      assert.equal(rotateTriCW(rot, 4), rot);
      assert.equal(flipTriH(flipTriH(rot)), rot);
      assert.equal(flipTriV(flipTriV(rot)), rot);
      assert.equal(flipTriDiagMain(flipTriDiagMain(rot)), rot);
      assert.equal(flipTriDiagAnti(flipTriDiagAnti(rot)), rot);
      assert.equal(flipTriH(flipTriV(rot)), rotateTriCW(rot, 2));
    }
  });

  await t.test('6. applySymmetryStroke paints, erases, and protects locked preset cells', () => {
    let grid = createEmptyGrid(8);
    const locked = new Set(['2,6']); // 锁定右侧镜像格

    const res1 = applySymmetryStroke(
      grid,
      2,
      1,
      { color: '#2563EB', shape: 'diamond' },
      'mirror_v',
      locked,
    );
    assert.equal(res1.changed.length, 1);
    assert.equal(res1.grid[2][1].color, '#2563EB');
    assert.equal(res1.grid[2][1].shape, 'diamond');
    assert.equal(res1.grid[2][6], null, 'locked cell [2,6] must not be overwritten');

    // 擦除同样尊重锁定格
    const res2 = applySymmetryStroke(res1.grid, 2, 1, null, 'mirror_v', new Set(['2,1']));
    assert.equal(res2.changed.length, 0);
    assert.notEqual(res2.grid[2][1], null);

    const res3 = applySymmetryStroke(res1.grid, 2, 1, null, 'mirror_v', locked);
    assert.equal(res3.changed.length, 1);
    assert.equal(res3.grid[2][1], null);
  });

  await t.test('7. computeAxisDistance confirms equal axial distance for mirrored pairs', () => {
    for (const size of GRID_SIZES) {
      for (let c = 0; c < size; c++) {
        const dLeft = computeAxisDistance(0, c, size, 'mirror_v');
        const dRight = computeAxisDistance(0, size - 1 - c, size, 'mirror_v');
        assert.equal(dLeft.colDist, dRight.colDist);
        assert.equal(dLeft.mirrorC, size - 1 - c);
      }
      for (let r = 0; r < size; r++) {
        const dTop = computeAxisDistance(r, 0, size, 'mirror_h');
        const dBot = computeAxisDistance(size - 1 - r, 0, size, 'mirror_h');
        assert.equal(dTop.rowDist, dBot.rowDist);
        assert.equal(dTop.mirrorR, size - 1 - r);
      }
    }
  });

  await t.test('8. evaluateBlueprint distinguishes missing, wrong_color, wrong_shape, wrong_rot, and extra cells', () => {
    let target = createEmptyGrid(8);
    target[1][1] = normalizeCell({ color: '#1E3A8A', shape: 'pixel' });
    target[2][2] = normalizeCell({ color: '#F59E0B', shape: 'diamond' });
    target[3][3] = normalizeCell({
      color: '#2563EB',
      bgColor: '#EFF6FF',
      shape: 'tri',
      rot: 2,
    });

    const cur = createEmptyGrid(8);
    // [1,1] 留空 -> missing
    // [2,2] 涂成 pixel -> wrong_shape
    cur[2][2] = normalizeCell({ color: '#F59E0B', shape: 'pixel' });
    // [3,3] 方向涂成 0 -> wrong_rot
    cur[3][3] = normalizeCell({
      color: '#2563EB',
      bgColor: '#EFF6FF',
      shape: 'tri',
      rot: 0,
    });
    // [5,5] 多涂一格 -> extra
    cur[5][5] = normalizeCell({ color: '#1E3A8A', shape: 'pixel' });

    const rep = evaluateBlueprint(cur, target);
    assert.equal(rep.perfect, false);
    assert.equal(rep.totalTarget, 3);
    assert.equal(rep.matched, 0);
    assert.equal(rep.missingCells.length, 1);
    assert.equal(rep.mismatchedCells.length, 2);
    assert.equal(rep.mismatchedCells[0].reason, 'wrong_shape');
    assert.equal(rep.mismatchedCells[1].reason, 'wrong_rot');
    assert.equal(rep.extraCells.length, 1);

    // 全部涂对但保留多涂格 [5,5] 时，progressPct 不得虚标为 100%
    cur[1][1] = normalizeCell({ color: '#1E3A8A', shape: 'pixel' });
    cur[2][2] = normalizeCell({ color: '#F59E0B', shape: 'diamond' });
    cur[3][3] = normalizeCell({
      color: '#2563EB',
      bgColor: '#EFF6FF',
      shape: 'tri',
      rot: 2,
    });
    const repExtra = evaluateBlueprint(cur, target);
    assert.equal(repExtra.perfect, false);
    assert.equal(repExtra.progressPct, 99);

    // 擦除多涂格后达成 100% 完美匹配
    cur[5][5] = null;
    const repPerfect = evaluateBlueprint(cur, target);
    assert.equal(repPerfect.perfect, true);
    assert.equal(repPerfect.progressPct, 100);
  });

  await t.test('9. verifyGridSymmetry detects symmetric vs broken symmetry grids', () => {
    const kGrid = applySymmetryStroke(
      createEmptyGrid(10),
      1,
      4,
      { color: '#B91C1C', shape: 'diamond' },
      'kaleidoscope',
    ).grid;
    assert.equal(verifyGridSymmetry(kGrid, 'kaleidoscope'), true);
    assert.equal(verifyGridSymmetry(kGrid, 'quad'), true);
    assert.equal(verifyGridSymmetry(kGrid, 'mirror_v'), true);

    // 破坏其中一格后不再满足对称
    kGrid[1][4] = null;
    assert.equal(verifyGridSymmetry(kGrid, 'kaleidoscope'), false);
    assert.equal(verifyGridSymmetry(kGrid, 'mirror_v'), false);
  });

  await t.test('10. exports 4 curated Eastern/Nature palettes, 3 tile shapes, and 4+1 symmetry modes', () => {
    assert.deepEqual(GRID_SIZES, [8, 10, 12]);
    assert.deepEqual(Object.keys(TILE_SHAPES), ['pixel', 'diamond', 'tri']);
    assert.deepEqual(Object.keys(PALETTES), [
      'porcelain',
      'dunhuang',
      'forest',
      'neon',
    ]);
    for (const pal of Object.values(PALETTES)) {
      assert.equal(pal.colors.length, 6, `Palette ${pal.id} should have 6 swatches`);
      for (const c of pal.colors) {
        assert.match(c.hex, /^#[0-9A-F]{6}$/);
        assert.ok(c.name.length >= 2);
      }
    }
    for (const reqMode of ['mirror_v', 'mirror_h', 'quad', 'kaleidoscope']) {
      assert.ok(SYMMETRY_MODES[reqMode], `Missing symmetry mode ${reqMode}`);
    }
  });

  await t.test('11. all 12 levels across 3 chapters obey symmetry laws and are 100% solvable from preset state', () => {
    assert.equal(CHAPTERS.length, 3);
    assert.equal(LEVELS.length, 12);

    for (let i = 0; i < LEVELS.length; i++) {
      const lv = LEVELS[i];
      assert.equal(lv.id, i + 1);
      assert.ok(GRID_SIZES.includes(lv.size), `Invalid size on level ${lv.id}`);
      assert.ok(PALETTES[lv.paletteId], `Invalid palette on level ${lv.id}`);

      // 目标蓝图必须严格满足本关声明的几何对称群
      assert.equal(
        verifyGridSymmetry(lv.targetGrid, lv.symmetryAxis),
        true,
        `Level ${lv.id} (${lv.title}) targetGrid violates ${lv.symmetryAxis} symmetry`,
      );

      // 预设锁定格必须是目标蓝图的精确子集
      const lockedSet = new Set(lv.lockedKeys);
      for (const key of lockedSet) {
        const [r, c] = key.split(',').map(Number);
        assert.equal(
          cellsEqual(lv.presetGrid[r][c], lv.targetGrid[r][c]),
          true,
          `Level ${lv.id} preset cell [${r},${c}] mismatches targetGrid`,
        );
      }

      // 初始未作答时不得直接过关
      const initRep = evaluateBlueprint(lv.presetGrid, lv.targetGrid);
      assert.equal(
        initRep.perfect,
        false,
        `Level ${lv.id} should require player strokes before passing`,
      );

      // 从 presetGrid 出发模拟真实玩家通关
      let simGrid = cloneGrid(lv.presetGrid);
      if (lv.brushMode !== 'none') {
        for (const s of lv.solutionStrokes) {
          simGrid = applySymmetryStroke(
            simGrid,
            s.r,
            s.c,
            {
              color: s.color,
              bgColor: s.bgColor,
              shape: s.shape,
              rot: s.rot || 0,
            },
            lv.brushMode,
            lockedSet,
          ).grid;
        }
      } else {
        for (let r = 0; r < lv.size; r++) {
          for (let c = 0; c < lv.size; c++) {
            const tgt = lv.targetGrid[r][c];
            if (tgt && !lockedSet.has(`${r},${c}`)) {
              simGrid = applySymmetryStroke(
                simGrid,
                r,
                c,
                tgt,
                'none',
                lockedSet,
              ).grid;
            }
          }
        }
      }

      const finalRep = evaluateBlueprint(simGrid, lv.targetGrid);
      assert.equal(
        finalRep.perfect,
        true,
        `Level ${lv.id} (${lv.title}) failed solvability simulation`,
      );
      assert.equal(finalRep.progressPct, 100);
    }
  });

  await t.test('12. Level 12 coordinate cipher clues reconstruct the exact hidden dinosaur pixel art', () => {
    const lv12 = LEVELS[11];
    assert.equal(lv12.isCipher, true);
    assert.ok(Array.isArray(lv12.cipherRows));
    const clues = buildCoordinateClues(lv12.targetGrid, PALETTES[lv12.paletteId]);

    const rebuilt = createEmptyGrid(lv12.size);
    for (const rowObj of clues) {
      for (const run of rowObj.runs) {
        const expectedLabel =
          run.startCol === run.endCol
            ? formatCoord(run.row, run.startCol)
            : `${formatCoord(run.row, run.startCol)}-${formatCoord(run.row, run.endCol)}`;
        assert.equal(run.coordLabel, expectedLabel);
        for (let c = run.startCol; c <= run.endCol; c++) {
          rebuilt[run.row][c] = normalizeCell({
            color: run.colorHex,
            shape: run.shape,
            rot: run.rot,
          });
        }
      }
    }

    const rep = evaluateBlueprint(rebuilt, lv12.targetGrid);
    assert.equal(rep.perfect, true);
    assert.ok(rep.totalTarget >= 35, 'Dinosaur cipher should have rich pixel detail');
  });

  await t.test('13. calculateStars and sanitizeProgress handle boundary inputs cleanly', () => {
    assert.equal(calculateStars(0, 0), 3);
    assert.equal(calculateStars(1, 0), 2);
    assert.equal(calculateStars(2, 1), 2);
    assert.equal(calculateStars(3, 0), 1);
    assert.equal(calculateStars(0, 2), 1);

    assert.deepEqual(
      sanitizeProgress({ 1: 3, 2: '2', 5: 9, 0: 3, 13: 2, bad: 1 }, 12),
      { 1: 3, 2: 2, 5: 3 },
    );
    assert.deepEqual(sanitizeProgress(null, 12), {});
    assert.deepEqual(sanitizeProgress([1, 2], 12), {});
  });

  await t.test('14. all 12 neural TTS voiceover MP3s exist on disk (>1KB), zero .raw.mp3 remain, and CREDITS.txt exists', () => {
    assert.equal(VOICE_SCRIPTS.length, 12);
    assert.equal(Object.keys(VOICE_MAP).length, 12);

    for (const { key, text } of VOICE_SCRIPTS) {
      assert.ok(text.length >= 10, `Voice script ${key} text too short`);
      const relPath = VOICE_MAP[key];
      assert.ok(relPath, `VOICE_MAP missing key ${key}`);
      const fullPath = path.join(GAME_ROOT, relPath);
      assert.equal(fs.existsSync(fullPath), true, `Missing MP3 file: ${relPath}`);
      const stat = fs.statSync(fullPath);
      assert.ok(
        stat.size > 1024,
        `MP3 file ${relPath} must be >1KB (got ${stat.size} bytes)`,
      );
    }

    const voiceDir = path.join(GAME_ROOT, 'audio/voice');
    const rawLeftovers = fs
      .readdirSync(voiceDir)
      .filter((f) => f.endsWith('.raw.mp3'));
    assert.deepEqual(rawLeftovers, [], 'Temporary .raw.mp3 files must be deleted');

    const creditsPath = path.join(GAME_ROOT, 'audio/CREDITS.txt');
    assert.equal(fs.existsSync(creditsPath), true);
    const creditsText = fs.readFileSync(creditsPath, 'utf8');
    assert.match(creditsText, /zh-CN-XiaoyiNeural/);
  });

  await t.test('15. HTML/CSS/JS meet offline portal standards with zero external URLs', () => {
    const html = fs.readFileSync(path.join(GAME_ROOT, 'index.html'), 'utf8');
    const css = fs.readFileSync(path.join(GAME_ROOT, 'style.css'), 'utf8');

    assert.match(html, /<a\s+href="\/"\s+target="_top"/);
    assert.match(css, /overscroll-behavior:\s*none/);
    assert.match(css, /prefers-reduced-motion:\s*reduce/);

    const sourceFiles = [
      'index.html',
      'style.css',
      'engine.js',
      'levels.js',
      'audio.js',
      'voice-map.js',
      'game.js',
    ];
    for (const file of sourceFiles) {
      const content = fs.readFileSync(path.join(GAME_ROOT, file), 'utf8');
      assert.doesNotMatch(
        content,
        /https?:\/\//i,
        `${file} must not reference external http/https URLs`,
      );
    }
  });
});
