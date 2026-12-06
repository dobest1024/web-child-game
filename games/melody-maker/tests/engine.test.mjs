import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  STEP_COUNT,
  BEATS_PER_BAR,
  BAR_COUNT,
  PITCH_COUNT,
  DRUM_COUNT,
  TEMPO_MIN,
  TEMPO_MAX,
  PITCHES,
  PITCH_ROWS_TOP_DOWN,
  DRUM_LANES,
  INSTRUMENTS,
  BAND_MUSICIANS,
  CHORD_PROGRESSION,
  clampTempo,
  getBeatDurationSec,
  getPitchFrequency,
  getChordForStep,
  createEmptySequence,
  cloneSequence,
  buildSequenceFromSpec,
  toggleNoteCell,
  toggleDrumCell,
  clearUnlockedCells,
  computeSequenceStats,
  encodeSongCode,
  decodeSongCode,
  generateInspirationSequence,
  evaluateMission,
  calculateStars,
  sanitizeProgress,
} from '../engine.js';
import { CHAPTERS, LEVELS, STUDIO_TEMPLATES } from '../levels.js';
import { VOICE_MAP, VOICE_SCRIPTS } from '../voice-map.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const GAME_ROOT = path.resolve(__dirname, '..');

test('1. C-Major 8-pitch scale frequencies, Jianpu & Solfege notation are accurate', () => {
  assert.equal(PITCHES.length, 8);
  assert.deepEqual(PITCH_ROWS_TOP_DOWN, [7, 6, 5, 4, 3, 2, 1, 0]);

  const expectedJianpu = ['1', '2', '3', '4', '5', '6', '7', '1̇'];
  const expectedSolfege = ['do', 're', 'mi', 'fa', 'sol', 'la', 'si', "do'"];
  assert.deepEqual(PITCHES.map((p) => p.jianpu), expectedJianpu);
  assert.deepEqual(PITCHES.map((p) => p.solfege), expectedSolfege);

  let prevFreq = 0;
  const colors = new Set();
  for (let i = 0; i < PITCHES.length; i++) {
    const f = getPitchFrequency(i);
    assert.ok(f > prevFreq, `Pitch ${i} (${f} Hz) should exceed previous (${prevFreq} Hz)`);
    prevFreq = f;
    colors.add(PITCHES[i].color);
  }

  // 标准音 A4 = 440 Hz，高音 C5 恰为中音 C4 两倍频
  assert.equal(getPitchFrequency(5), 440.0);
  assert.ok(Math.abs(getPitchFrequency(7) / getPitchFrequency(0) - 2.0) < 0.001);
  assert.equal(colors.size, 8);
});

test('2. Instruments, 4 animal musicians, 3 drum lanes, tempo & C-G-Am-F chords', () => {
  assert.equal(DRUM_LANES.length, 3);
  assert.deepEqual(DRUM_LANES.map((d) => d.id), ['kick', 'snare', 'hihat']);
  assert.deepEqual(Object.keys(INSTRUMENTS), ['piano', 'xylophone', 'brass', 'ukulele']);
  assert.equal(BAND_MUSICIANS.length, 4);

  assert.equal(clampTempo(30), TEMPO_MIN);
  assert.equal(clampTempo(220), TEMPO_MAX);
  assert.equal(clampTempo(120), 120);
  assert.equal(getBeatDurationSec(120), 0.5);

  assert.deepEqual(CHORD_PROGRESSION.map((c) => c.symbol), ['C', 'G', 'Am', 'F']);
  assert.equal(getChordForStep(0).symbol, 'C');
  assert.equal(getChordForStep(3).symbol, 'C');
  assert.equal(getChordForStep(4).symbol, 'G');
  assert.equal(getChordForStep(9).symbol, 'Am');
  assert.equal(getChordForStep(15).symbol, 'F');
});

test('3. Sequencer cell toggle, polyphony, lock protection & clearUnlockedCells', () => {
  // 以第 9 关（3-1 三度双音和声）测试同列锁定底音 + 未锁定上方和声格
  const lv9 = LEVELS.find((l) => l.id === 9);
  let seq = cloneSequence(lv9.initialState);

  // 第 0 拍底音 1(index 0) 已锁定，不可擦除
  const lockedTry = toggleNoteCell(seq, 0, 0);
  assert.equal(lockedTry.locked, true);
  assert.equal(lockedTry.changed, false);
  assert.equal(lockedTry.state.notes[0][0], true);

  // 第 0 拍上方三度音 3(index 2) 未锁定，可自由点亮构成双音和声
  const addHarmony = toggleNoteCell(seq, 2, 0);
  assert.equal(addHarmony.locked, false);
  assert.equal(addHarmony.changed, true);
  assert.equal(addHarmony.active, true);
  seq = addHarmony.state;
  assert.equal(seq.notes[0][0], true);
  assert.equal(seq.notes[2][0], true);

  // clearUnlockedCells 清除玩家新点的三度音，但完整保留原曲锁定底音
  const resetSeq = clearUnlockedCells(seq);
  assert.equal(resetSeq.notes[0][0], true);
  assert.equal(resetSeq.notes[2][0], false);
});

test('4. All 12 progressive missions start unsolved and pass cleanly with targetState', () => {
  const missionChapters = CHAPTERS.filter((c) => !c.isStudio);
  assert.equal(missionChapters.length, 3);
  assert.equal(LEVELS.length, 12);

  for (const ch of missionChapters) {
    const chLevels = LEVELS.filter((l) => l.chapterId === ch.id);
    assert.equal(chLevels.length, 4, `Chapter ${ch.id} should contain 4 levels`);
  }

  for (const lv of LEVELS) {
    const initEval = evaluateMission(lv, lv.initialState, { attempts: 1, usedHint: false });
    assert.equal(initEval.passed, false, `Level ${lv.code} (${lv.title}) must not start pre-solved`);

    const targetEval = evaluateMission(lv, lv.targetState, { attempts: 1, usedHint: false });
    assert.equal(
      targetEval.passed,
      true,
      `Level ${lv.code} (${lv.title}) targetState failed: ${targetEval.feedback}`,
    );
    assert.equal(targetEval.stars, 3);
  }
});

test('5. Zero answer spoilers in mission prompts and hints', () => {
  const forbiddenAnswerPatterns = [
    /1\s*1\s*5\s*5/,
    /6\s*6\s*5/,
    /1\s*2\s*3\s*1/,
    /3\s*3\s*4\s*5/,
    /5\s*4\s*3\s*2/,
    /5\s*3\s*5\s*3/,
    /5\s*3\s*1/,
    /4\s*5\s*6\s*7/,
  ];

  for (const lv of LEVELS) {
    const combinedText = `${lv.title} ${lv.prompt} ${lv.hint}`;
    for (const pat of forbiddenAnswerPatterns) {
      assert.equal(
        pat.test(combinedText),
        false,
        `Level ${lv.code} leaked spoiler pattern ${pat} in text: ${combinedText}`,
      );
    }
  }
});

test('6. Exact drums & directional ear-training feedback work accurately', () => {
  // 1-1 四拍子强拍心跳：多点一个弱拍底鼓应判错并指出拍位
  const lv1 = LEVELS[0];
  let wrongDrum = cloneSequence(lv1.targetState);
  wrongDrum = toggleDrumCell(wrongDrum, 0, 1, true).state;
  const res1 = evaluateMission(lv1, wrongDrum);
  assert.equal(res1.passed, false);
  assert.deepEqual(res1.wrongSteps, [1]);

  // 2-1 小星星补全：把第 5 拍（index 4，应为 6=la）填成偏低的 4=fa（index 3）
  const lv5 = LEVELS.find((l) => l.code === '2-1');
  let lowAttempt = cloneSequence(lv5.targetState);
  lowAttempt.notes[5][4] = false;
  lowAttempt.notes[3][4] = true;
  const resLow = evaluateMission(lv5, lowAttempt);
  assert.equal(resLow.passed, false);
  assert.ok(resLow.feedback.includes('偏低'), `Expected low-pitch hint, got: ${resLow.feedback}`);
});

test('7. Creative Chapter 3 rules validate drum arrangement, cadence & graduation theme', () => {
  // 3-2 双鼓配器：自定义创作（每小节首拍底鼓 + 第4拍军鼓 + 6声沙锤）同样可过关
  const lv10 = LEVELS.find((l) => l.code === '3-2');
  const customDrums = buildSequenceFromSpec({
    melody: ['5', '6', '5', '3', '2', '3', '5', '-', '6', '8', '6', '5', '3', '2', '1', '-'],
    drums: {
      kick: 'x---x-x-x---x---',
      snare: '---x---x---x---x',
      hihat: 'x--xx--xx--x----',
    },
  });
  assert.equal(evaluateMission(lv10, customDrums).passed, true);

  // 3-3 回到主音终止式：结尾停在 2 (re) 不可过关；结尾落在 1 (do) 可过关
  const lv11 = LEVELS.find((l) => l.code === '3-3');
  let unresolved = cloneSequence(lv11.initialState);
  unresolved = toggleNoteCell(unresolved, 3, 12, true).state; // 4
  unresolved = toggleNoteCell(unresolved, 2, 13, true).state; // 3
  unresolved = toggleNoteCell(unresolved, 1, 14, true).state; // 2 (未回主音)
  assert.equal(evaluateMission(lv11, unresolved).passed, false);

  const resolved = toggleNoteCell(unresolved, 0, 15, true).state; // 最后一拍回到 1 (do)
  assert.equal(evaluateMission(lv11, resolved).passed, true);

  // 3-4 毕业公演：随机灵感生成器生成的作品符合全部主题曲标准
  const lv12 = LEVELS.find((l) => l.code === '3-4');
  let seed = 42;
  const deterministicRng = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  const inspired = generateInspirationSequence(deterministicRng);
  const stats = computeSequenceStats(inspired);
  assert.ok(stats.noteCount >= 10);
  assert.ok(stats.distinctPitchCount >= 4);
  assert.ok(stats.drumCount >= 6);
  assert.equal(evaluateMission(lv12, inspired).passed, true);
});

test('8. Song code encodeSongCode / decodeSongCode round-trips polyphony, drums & settings', () => {
  for (const tpl of STUDIO_TEMPLATES) {
    const code = encodeSongCode(tpl.state);
    const decoded = decodeSongCode(code);
    assert.equal(decoded.ok, true, `Failed to decode template ${tpl.id}: ${code}`);
    assert.equal(decoded.state.instrument, tpl.state.instrument);
    assert.equal(decoded.state.bpm, tpl.state.bpm);
    assert.equal(decoded.state.chordsEnabled, tpl.state.chordsEnabled);
    assert.deepEqual(decoded.state.notes, tpl.state.notes);
    assert.deepEqual(decoded.state.drums, tpl.state.drums);
  }

  // 测试双音和声 + 三鼓同响复杂编曲无损往返
  const polySeq = buildSequenceFromSpec({
    melody: [['1', '3', '5'], '-', ['2', '4'], '-', ['6', '8'], '-', '-', '-', '5', '4', '3', '2', ['1', '8'], '-', '-', '-'],
    drums: {
      kick: 'x---x---x---x---',
      snare: '----x-------x---',
      hihat: 'xxxxxxxxxxxxxxxx',
    },
    instrument: 'brass',
    bpm: 136,
    chordsEnabled: false,
  });
  const polyCode = encodeSongCode(polySeq);
  const polyDecoded = decodeSongCode(polyCode);
  assert.equal(polyDecoded.ok, true);
  assert.deepEqual(polyDecoded.state.notes, polySeq.notes);
  assert.deepEqual(polyDecoded.state.drums, polySeq.drums);
  assert.equal(polyDecoded.state.instrument, 'brass');
  assert.equal(polyDecoded.state.bpm, 136);
  assert.equal(polyDecoded.state.chordsEnabled, false);

  // 非法口令安全拦截
  assert.equal(decodeSongCode('').ok, false);
  assert.equal(decodeSongCode('MM1-violin-120-1-00-00').ok, false);
  assert.equal(decodeSongCode('HELLO-WORLD').ok, false);
});

test('9. Star calculation & progress sanitization', () => {
  assert.equal(calculateStars({ attempts: 1, usedHint: false }), 3);
  assert.equal(calculateStars({ attempts: 2, usedHint: false }), 3);
  assert.equal(calculateStars({ attempts: 1, usedHint: true }), 2);
  assert.equal(calculateStars({ attempts: 5, usedHint: true }), 2);

  const clean = sanitizeProgress({ starsByLevel: { 1: 3, 2: 9, 3: -2, 99: 3 } }, 12);
  assert.deepEqual(clean.starsByLevel, { 1: 3, 2: 3 });
  assert.equal(clean.totalStars, 6);
});

test('10. 12 Mandarin Neural TTS voiceover MP3s exist (>1KB), zero .raw.mp3 leftovers, CREDITS present', () => {
  const keys = Object.keys(VOICE_MAP);
  assert.equal(keys.length, 12);
  assert.equal(VOICE_SCRIPTS.length, 12);

  for (const item of VOICE_SCRIPTS) {
    assert.ok(VOICE_MAP[item.key], `Missing VOICE_MAP entry for ${item.key}`);
    const mp3Path = path.join(GAME_ROOT, VOICE_MAP[item.key]);
    assert.ok(fs.existsSync(mp3Path), `Missing voice MP3 file: ${mp3Path}`);
    const stat = fs.statSync(mp3Path);
    assert.ok(stat.size > 1024, `Voice MP3 too small (${stat.size}B): ${mp3Path}`);
  }

  const voiceDir = path.join(GAME_ROOT, 'audio', 'voice');
  const voiceFiles = fs.readdirSync(voiceDir);
  const rawLeftovers = voiceFiles.filter((f) => f.endsWith('.raw.mp3'));
  assert.deepEqual(rawLeftovers, [], 'Temporary .raw.mp3 files must be deleted');

  const creditsPath = path.join(GAME_ROOT, 'audio', 'CREDITS.txt');
  assert.ok(fs.existsSync(creditsPath));
  assert.ok(fs.readFileSync(creditsPath, 'utf8').includes('zh-CN-XiaoyiNeural'));
});

test('11. HTML/CSS/JS meet offline & portal standards (back link, reduced motion, zero external URLs)', () => {
  const html = fs.readFileSync(path.join(GAME_ROOT, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(GAME_ROOT, 'style.css'), 'utf8');

  assert.match(html, /<a[^>]+href="\/"[^>]+target="_top"/);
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
  for (const rel of sourceFiles) {
    const content = fs.readFileSync(path.join(GAME_ROOT, rel), 'utf8');
    assert.equal(
      /https?:\/\//i.test(content),
      false,
      `External URL found in ${rel} — all assets must be local!`,
    );
  }
});

test('12. Sequence dimensions & bar structure invariants', () => {
  assert.equal(STEP_COUNT, 16);
  assert.equal(BEATS_PER_BAR, 4);
  assert.equal(BAR_COUNT, 4);
  assert.equal(PITCH_COUNT, 8);
  assert.equal(DRUM_COUNT, 3);
  const empty = createEmptySequence();
  assert.equal(empty.notes.length, 8);
  assert.equal(empty.notes[0].length, 16);
  assert.equal(empty.drums.length, 3);
  assert.equal(empty.drums[0].length, 16);
});

test('13. Chapter 2 classic songs match authentic school Jianpu melodies', () => {
  const getStepJianpu = (seq) =>
    Array.from({ length: STEP_COUNT }, (_, s) => {
      for (let p = 0; p < PITCH_COUNT; p++) {
        if (seq.notes[p][s]) return PITCHES[p].jianpu;
      }
      return '-';
    });

  const twinkle = LEVELS.find((l) => l.code === '2-1');
  assert.deepEqual(getStepJianpu(twinkle.targetState).slice(0, 7), ['1', '1', '5', '5', '6', '6', '5']);

  const tigers = LEVELS.find((l) => l.code === '2-2');
  assert.deepEqual(getStepJianpu(tigers.targetState).slice(0, 8), ['1', '2', '3', '1', '1', '2', '3', '1']);

  const ode = LEVELS.find((l) => l.code === '2-3');
  assert.deepEqual(getStepJianpu(ode.targetState).slice(0, 8), ['3', '3', '4', '5', '5', '4', '3', '2']);

  const painter = LEVELS.find((l) => l.code === '2-4');
  assert.deepEqual(getStepJianpu(painter.targetState).slice(0, 7), ['5', '3', '5', '3', '5', '3', '1']);
});

test('14. Locked preset notes across all 12 missions survive clearUnlockedCells untouched', () => {
  for (const lv of LEVELS) {
    const before = cloneSequence(lv.initialState);
    const cleared = clearUnlockedCells(lv.initialState);
    assert.deepEqual(cleared.notes, before.notes, `Level ${lv.code} initial locked notes should remain intact`);
    assert.deepEqual(cleared.drums, before.drums, `Level ${lv.code} initial locked drums should remain intact`);
  }
});

test('15. Studio templates include 5 classic melodies plus a clean blank canvas', () => {
  assert.equal(STUDIO_TEMPLATES.length, 6);
  const blank = STUDIO_TEMPLATES.find((t) => t.id === 'blank');
  assert.ok(blank);
  assert.equal(computeSequenceStats(blank.state).noteCount, 0);
  assert.equal(computeSequenceStats(blank.state).drumCount, 0);

  for (const tpl of STUDIO_TEMPLATES.filter((t) => t.id !== 'blank')) {
    const stats = computeSequenceStats(tpl.state);
    assert.ok(stats.noteCount >= 10, `Template ${tpl.id} should have rich melody notes`);
    assert.ok(stats.drumCount >= 4, `Template ${tpl.id} should include drum accompaniment`);
  }
});

