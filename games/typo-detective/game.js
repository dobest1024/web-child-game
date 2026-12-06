// 错别字与「的地得」大侦探 (typo-detective) — 糊涂镇文字侦探局主交互控制器

import {
  ALL_QUESTIONS,
  CASES,
  CHAPTERS,
  DEDIDE_RULES,
  SICK_SYMPTOMS,
} from './levels.js';
import {
  calculateCaseStars,
  createBlitzDeck,
  evaluateDedideChoice,
  evaluateSickDiagnosis,
  evaluateSickPrescription,
  evaluateTypoCatch,
  evaluateTypoFix,
  getBlitzRank,
  getMistakeQuestions,
  inspectDedideHint,
  recordMistakeInVault,
  resolveMistakeInVault,
  sanitizeCaseStars,
  sanitizeMistakeVault,
  scoreBlitzResult,
  splitSickSentence,
  tokenizeSentence,
} from './engine.js';
import { sound } from './audio.js';

const STORAGE_KEY = 'lpi:typo-detective';

const BADGE_SUBTITLES = {
  的: '白勺的 · 名词前',
  地: '土也地 · 动词前',
  得: '双人得 · 补程度',
};

const state = {
  // 存档数据
  caseStars: {},
  vault: {},
  bestBlitzScore: 0,
  bestBlitzSolved: 0,

  // 运行模式：'story' | 'vault' | 'blitz'
  runMode: 'story',
  currentCaseId: 1,
  qIndex: 0,
  activeQuestions: [],

  // 当前单题交互状态
  subStep: 1, // typo: 1=抓错字, 2=选正字; sick: 1=诊病因, 2=开处方; dedide: 1
  solved: false,
  lensActive: false,
  questionMistakes: 0,
  caseMistakes: 0,
  caseHints: 0,

  // 第1章临时回显
  chosenDedide: '',
  dedideWrong: false,

  // 第2章扫描记录
  scannedOkIndices: new Set(),
  kbTileCursor: 0,

  // 错题箱特训统计
  vaultClearedCount: 0,

  // 60秒闪电挑战状态
  blitzSeconds: 60,
  blitzScore: 0,
  blitzCombo: 0,
  blitzSolved: 0,
  blitzTimerId: null,
  blitzAutoNextId: null,
};

// DOM 引用
const els = {
  totalStars: document.getElementById('total-stars'),
  vaultBtn: document.getElementById('vault-btn'),
  vaultCount: document.getElementById('vault-count'),
  blitzBtn: document.getElementById('blitz-btn'),
  muteBtn: document.getElementById('mute-btn'),

  storyNav: document.getElementById('story-nav'),
  chapterStrip: document.getElementById('chapter-strip'),
  caseStrip: document.getElementById('case-strip'),

  specialBanner: document.getElementById('special-banner'),
  specialBadge: document.getElementById('special-badge'),
  specialDesc: document.getElementById('special-desc'),
  blitzTimer: document.getElementById('blitz-timer'),
  blitzCombo: document.getElementById('blitz-combo'),
  blitzScore: document.getElementById('blitz-score'),
  exitSpecialBtn: document.getElementById('exit-special-btn'),
  blitzProgressWrap: document.getElementById('blitz-progress-wrap'),
  blitzProgressBar: document.getElementById('blitz-progress-bar'),

  caseTag: document.getElementById('case-tag'),
  caseTitle: document.getElementById('case-title'),
  speakBtn: document.getElementById('speak-btn'),
  lensBtn: document.getElementById('lens-btn'),

  sceneObject: document.getElementById('scene-object'),
  sceneObjectTitle: document.getElementById('scene-object-title'),
  questionProgressTag: document.getElementById('question-progress-tag'),
  sceneEmoji: document.getElementById('scene-emoji'),
  sentenceStage: document.getElementById('sentence-stage'),
  lensCallout: document.getElementById('lens-callout'),
  lensCalloutText: document.getElementById('lens-callout-text'),

  stepBadge: document.getElementById('step-badge'),
  stepPrompt: document.getElementById('step-prompt'),
  optionsGrid: document.getElementById('options-grid'),
  feedbackBanner: document.getElementById('feedback-banner'),
  nextBar: document.getElementById('next-bar'),
  nextBtn: document.getElementById('next-btn'),

  shibaCard: document.getElementById('shiba-card'),
  detectiveSpeech: document.getElementById('detective-speech'),
  caseStamps: document.getElementById('case-stamps'),
  mnemonicTitle: document.getElementById('mnemonic-title'),
  mnemonicBody: document.getElementById('mnemonic-body'),

  vaultModal: document.getElementById('vault-modal'),
  vaultSummaryText: document.getElementById('vault-summary-text'),
  vaultList: document.getElementById('vault-list'),
  startVaultDrillBtn: document.getElementById('start-vault-drill-btn'),
  closeVaultBtn: document.getElementById('close-vault-btn'),
  closeVaultFooterBtn: document.getElementById('close-vault-footer-btn'),

  summaryModal: document.getElementById('summary-modal'),
  summaryIcon: document.getElementById('summary-icon'),
  summaryTitle: document.getElementById('summary-modal-title'),
  summaryStars: document.getElementById('summary-stars'),
  summaryDesc: document.getElementById('summary-desc'),
  summaryPrimaryBtn: document.getElementById('summary-primary-btn'),
  summarySecondaryBtn: document.getElementById('summary-secondary-btn'),
};

function loadSave() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    state.caseStars = sanitizeCaseStars(raw.caseStars || raw.stars);
    state.vault = sanitizeMistakeVault(raw.vault);
    state.bestBlitzScore = Math.max(0, Math.floor(Number(raw.bestBlitzScore) || 0));
    state.bestBlitzSolved = Math.max(0, Math.floor(Number(raw.bestBlitzSolved) || 0));
  } catch {
    state.caseStars = {};
    state.vault = {};
    state.bestBlitzScore = 0;
    state.bestBlitzSolved = 0;
  }
}

function persistSave() {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        stars: state.caseStars,
        caseStars: state.caseStars,
        vault: state.vault,
        bestBlitzScore: state.bestBlitzScore,
        bestBlitzSolved: state.bestBlitzSolved,
      }),
    );
  } catch {
    // 忽略无痕/受限存储异常
  }
}

function clearBlitzTimers() {
  if (state.blitzTimerId) {
    clearInterval(state.blitzTimerId);
    state.blitzTimerId = null;
  }
  if (state.blitzAutoNextId) {
    clearTimeout(state.blitzAutoNextId);
    state.blitzAutoNextId = null;
  }
}

function getCurrentQuestion() {
  return state.activeQuestions[state.qIndex] || ALL_QUESTIONS[0];
}

function getCurrentCase() {
  return CASES.find((c) => c.id === state.currentCaseId) || CASES[0];
}

function updateTopBadges() {
  const earned = Object.values(state.caseStars).reduce((s, n) => s + n, 0);
  const maxStars = CASES.length * 3;
  els.totalStars.textContent = `⭐ ${earned} / ${maxStars}`;
  const vaultItems = Object.keys(state.vault).length;
  els.vaultCount.textContent = String(vaultItems);
}

function renderStoryNavigation() {
  if (state.runMode !== 'story') {
    els.storyNav.hidden = true;
    els.specialBanner.hidden = false;
    return;
  }
  els.storyNav.hidden = false;
  els.specialBanner.hidden = true;

  const activeCase = getCurrentCase();
  const activeChapId = activeCase.chapter;

  // 篇章按钮
  els.chapterStrip.innerHTML = '';
  for (const ch of CHAPTERS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `chap-tab${ch.id === activeChapId ? ' active' : ''}`;
    btn.style.setProperty('--chap-color', ch.color);
    btn.textContent = `第${ch.id}章 · ${ch.shortTitle}`;
    btn.addEventListener('click', () => {
      sound.playClick();
      startStoryCase(ch.range[0], true);
    });
    els.chapterStrip.appendChild(btn);
  }

  // 本章 5 个案件胶囊
  els.caseStrip.innerHTML = '';
  const chapterCases = CASES.filter((c) => c.chapter === activeChapId);
  chapterCases.forEach((c, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `case-pill${c.id === state.currentCaseId ? ' active' : ''}`;
    const stars = state.caseStars[c.id] || 0;
    const starText = '★'.repeat(stars) + '☆'.repeat(3 - stars);

    const nameEl = document.createElement('span');
    nameEl.className = 'case-pill-name';
    nameEl.textContent = `案件 ${String(c.id).padStart(2, '0')}`;
    btn.title = c.title;

    const starEl = document.createElement('span');
    starEl.className = 'case-pill-stars';
    starEl.textContent = starText;

    btn.append(nameEl, starEl);
    btn.addEventListener('click', () => {
      sound.playClick();
      startStoryCase(c.id, idx === 0 && c.id !== state.currentCaseId);
    });
    els.caseStrip.appendChild(btn);
  });
}

function renderSpecialBanner() {
  if (state.runMode === 'story') return;
  if (state.runMode === 'vault') {
    const remaining = state.activeQuestions.length - state.qIndex;
    els.specialBadge.textContent = '📒 错题证物箱 · 专项销案';
    els.specialDesc.textContent = `本轮剩余 ${remaining} 题 · 零失误答对即自动从证物箱销案！`;
    els.blitzTimer.hidden = true;
    els.blitzCombo.hidden = true;
    els.blitzScore.hidden = true;
    els.blitzProgressWrap.hidden = true;
  } else if (state.runMode === 'blitz') {
    els.specialBadge.textContent = '⚡ 60秒闪电挑战';
    els.specialDesc.textContent = `历史最高 ${state.bestBlitzScore} 分`;
    els.blitzTimer.hidden = false;
    els.blitzCombo.hidden = false;
    els.blitzScore.hidden = false;
    els.blitzProgressWrap.hidden = false;
    updateBlitzHud();
  }
}

function updateBlitzHud() {
  els.blitzTimer.textContent = `⏱️ ${state.blitzSeconds}s`;
  els.blitzTimer.classList.toggle('urgent', state.blitzSeconds <= 10);
  els.blitzCombo.textContent = `🔥 连击 ×${state.blitzCombo}`;
  els.blitzScore.textContent = `🏆 ${state.blitzScore} 分`;
  const pct = Math.max(0, Math.min(100, (state.blitzSeconds / 60) * 100));
  els.blitzProgressBar.style.width = `${pct}%`;
}

function setFeedback(text, tone = 'neutral') {
  els.feedbackBanner.textContent = text;
  els.feedbackBanner.dataset.tone = tone;
}

function setDetectiveMood(mood, speech) {
  els.shibaCard.dataset.mood = mood;
  if (speech) {
    els.detectiveSpeech.textContent = speech;
  }
}

function resetQuestionState() {
  state.subStep = 1;
  state.solved = false;
  state.lensActive = false;
  state.questionMistakes = 0;
  state.chosenDedide = '';
  state.dedideWrong = false;
  state.scannedOkIndices = new Set();

  const q = getCurrentQuestion();
  if (q && q.type === 'typo') {
    const tokens = tokenizeSentence(q.wrongSentence);
    const firstClickable = tokens.find((t) => t.clickable);
    state.kbTileCursor = firstClickable ? firstClickable.index : 0;
  } else {
    state.kbTileCursor = 0;
  }
}

function renderDefaultMnemonic(q) {
  if (q.type === 'dedide') {
    els.mnemonicTitle.textContent = '📖 「的地得」三大黄金铁律';
    els.mnemonicBody.innerHTML =
      '🍎 <b>名词前</b>用「白勺的」（红彤彤的苹果）<br>' +
      '🏃 <b>动词前</b>用「土也地」（开心地跳）<br>' +
      '🌟 <b>动作/状态后补程度</b>用「双人得」（跳得真高）';
  } else if (q.type === 'typo') {
    els.mnemonicTitle.textContent = `📖 形近同音辨析组：${q.pairTag}`;
    els.mnemonicBody.textContent =
      '第1步：在句子方块中揪出伪装的错字小妖；第2步：观察部首与字义，换上正确的汉字！';
  } else {
    els.mnemonicTitle.textContent = '📖 病句急诊四大病因口诀';
    els.mnemonicBody.innerHTML =
      '🧩 <b>成分残缺</b>：通过……使……（丢了主语）<br>' +
      '⚡ <b>前后矛盾</b>：断定……可能……（自己打架）<br>' +
      '🔧 <b>搭配不当</b>：热烈的歌声（配错搭档）<br>' +
      '🔁 <b>重复/词序</b>：首先第一个 / 先讨论后听取';
  }
}

function renderStamps() {
  els.caseStamps.innerHTML = '';
  const total = state.runMode === 'blitz' ? 4 : state.activeQuestions.length;
  const modIndex = state.runMode === 'blitz' ? state.blitzSolved % 4 : state.qIndex;

  for (let i = 0; i < Math.min(total, 6); i += 1) {
    const dot = document.createElement('span');
    let cls = 'stamp-dot';
    if (i < modIndex || (i === modIndex && state.solved && state.runMode !== 'blitz')) {
      cls += ' done';
      dot.textContent = '★';
    } else if (i === modIndex) {
      cls += ' current';
      dot.textContent = String(i + 1);
    } else {
      dot.textContent = String(i + 1);
    }
    dot.className = cls;
    els.caseStamps.appendChild(dot);
  }
}

function renderQuestion() {
  const q = getCurrentQuestion();
  if (!q) return;

  renderStoryNavigation();
  renderSpecialBanner();
  updateTopBadges();

  if (state.runMode === 'story') {
    const c = getCurrentCase();
    els.caseTag.textContent = `案件 ${String(c.id).padStart(2, '0')} / ${CASES.length}`;
    els.caseTitle.textContent = c.title.replace(/^案件\d+\s*·\s*/, '');
    els.questionProgressTag.textContent = `第 ${state.qIndex + 1} / ${state.activeQuestions.length} 题`;
  } else if (state.runMode === 'vault') {
    els.caseTag.textContent = '📒 错题销案';
    els.caseTitle.textContent = `证物编号 ${q.id.toUpperCase()}`;
    els.questionProgressTag.textContent = `第 ${state.qIndex + 1} / ${state.activeQuestions.length} 题`;
  } else {
    els.caseTag.textContent = '⚡ 闪电挑战';
    els.caseTitle.textContent = `已破获 ${state.blitzSolved} 题`;
    els.questionProgressTag.textContent = `连击 ×${state.blitzCombo}`;
  }

  els.sceneObject.dataset.scene = q.sceneType;
  els.sceneObject.dataset.healed = q.type === 'sick' && state.solved ? 'true' : 'false';
  els.sceneObjectTitle.textContent = q.sceneTitle;
  els.sceneEmoji.textContent = q.emoji;
  els.lensBtn.classList.toggle('active', state.lensActive);

  renderSentenceStage(q);
  renderLensCallout(q);
  renderOptionsPanel(q);
  renderStamps();

  if (!state.solved) {
    renderDefaultMnemonic(q);
  }

  els.nextBar.hidden = !state.solved || state.runMode === 'blitz';
  if (state.solved && state.runMode !== 'blitz') {
    const isLast = state.qIndex >= state.activeQuestions.length - 1;
    els.nextBtn.innerHTML = isLast
      ? '🏅 查看结案报告 ➔ <kbd>Enter</kbd>'
      : '下一个线索 ➔ <kbd>Enter</kbd>';
  }
}

function renderSentenceStage(q) {
  els.sentenceStage.innerHTML = '';

  if (q.type === 'dedide') {
    const beforeSpan = document.createElement('span');
    if (q.ruleType === 'de3' && q.beforeAnchor && q.before.endsWith(q.beforeAnchor)) {
      const prefix = q.before.slice(0, q.before.length - q.beforeAnchor.length);
      beforeSpan.append(document.createTextNode(prefix));
      const anchor = document.createElement('span');
      anchor.className = `anchor-before${state.lensActive || state.solved ? ' lens-on' : ''}`;
      anchor.textContent = q.beforeAnchor;
      beforeSpan.appendChild(anchor);
    } else {
      beforeSpan.textContent = q.before;
    }

    const slot = document.createElement('span');
    slot.className = 'dedide-slot';
    if (state.solved) {
      slot.classList.add('solved');
      slot.textContent = q.answer;
    } else if (state.dedideWrong && state.chosenDedide) {
      slot.classList.add('wrong');
      slot.textContent = state.chosenDedide;
    } else {
      slot.textContent = '？';
    }

    const afterWord = document.createElement('span');
    afterWord.className = `after-word${state.lensActive || state.solved ? ' lens-on' : ''}`;
    afterWord.textContent = q.afterWord;

    const restSpan = document.createElement('span');
    restSpan.textContent = q.afterRest;

    els.sentenceStage.append(beforeSpan, slot, afterWord);
    if (state.lensActive || state.solved) {
      const posPill = document.createElement('span');
      posPill.className = 'pos-pill';
      posPill.textContent = q.wordClass;
      els.sentenceStage.appendChild(posPill);
    }
    els.sentenceStage.appendChild(restSpan);
    return;
  }

  if (q.type === 'typo') {
    const wrap = document.createElement('div');
    wrap.className = 'typo-tiles-wrap';
    const tokens = tokenizeSentence(q.wrongSentence);

    tokens.forEach((tok) => {
      if (!tok.clickable) {
        const p = document.createElement('span');
        p.className = 'punct-span';
        p.textContent = tok.char;
        wrap.appendChild(p);
        return;
      }

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'char-tile';
      btn.dataset.charIndex = String(tok.index);

      if (state.solved && tok.index === q.typoIndex) {
        btn.classList.add('healed-char');
        btn.textContent = q.correctChar;
        btn.disabled = true;
      } else if (state.subStep === 2 && tok.index === q.typoIndex) {
        btn.classList.add('caught-monster');
        btn.textContent = q.wrongChar;
        btn.disabled = true;
      } else {
        btn.textContent = tok.char;
        if (state.scannedOkIndices.has(tok.index)) {
          btn.classList.add('scanned-ok');
        }
        if (
          state.lensActive &&
          state.subStep === 1 &&
          Math.abs(tok.index - q.typoIndex) <= 1
        ) {
          btn.classList.add('lens-suspect');
        }
        if (state.subStep === 1 && tok.index === state.kbTileCursor) {
          btn.classList.add('kb-focus');
        }
        if (state.subStep !== 1 || state.solved) {
          btn.disabled = true;
        }
        btn.addEventListener('click', () => handleTypoTileTap(tok.index));
      }

      wrap.appendChild(btn);
    });

    els.sentenceStage.appendChild(wrap);
    return;
  }

  // 第3章：病句急诊室
  const box = document.createElement('div');
  box.className = 'sick-scroll-box';

  if (state.solved) {
    const chip = document.createElement('span');
    chip.className = 'sick-status-chip healed';
    chip.textContent = '✨ 妙手回春 · 句子已恢复健康';

    const healedP = document.createElement('div');
    healedP.className = 'healed-sentence-text';
    healedP.textContent = q.correctSentence;

    const noteP = document.createElement('div');
    noteP.className = 'old-sick-note';
    noteP.textContent = `原病灶：「${q.sickSpan}」`;

    box.append(chip, healedP, noteP);
  } else {
    const chip = document.createElement('span');
    chip.className = 'sick-status-chip';
    chip.textContent =
      state.subStep === 1 ? '🤒 待诊病历卷轴' : '💊 已锁定病因 · 请选处方胶囊';

    const sentDiv = document.createElement('div');
    if (state.lensActive || state.subStep === 2) {
      const parts = splitSickSentence(q);
      sentDiv.append(document.createTextNode(parts.head));
      const hl = document.createElement('span');
      hl.className = 'sick-span-highlight';
      hl.textContent = parts.sick;
      sentDiv.appendChild(hl);
      sentDiv.append(document.createTextNode(parts.tail));
    } else {
      sentDiv.textContent = q.wrongSentence;
    }

    box.append(chip, sentDiv);
  }

  els.sentenceStage.appendChild(box);
}

function renderLensCallout(q) {
  if (!state.lensActive || state.solved) {
    els.lensCallout.hidden = true;
    return;
  }
  els.lensCallout.hidden = false;
  if (q.type === 'dedide') {
    const info = inspectDedideHint(q);
    els.lensCalloutText.textContent = info ? info.detail : '';
  } else if (q.type === 'typo') {
    els.lensCalloutText.textContent =
      state.subStep === 1
        ? `已用金框缩小可疑范围！线索：${q.radicalHint}`
        : `部首透视：${q.radicalHint}`;
  } else {
    els.lensCalloutText.textContent = `听诊器已标出病灶「${q.sickSpan}」，仔细读读哪里别扭！`;
  }
}

function renderOptionsPanel(q) {
  els.optionsGrid.innerHTML = '';
  els.optionsGrid.className = 'options-grid';

  if (q.type === 'dedide') {
    els.stepBadge.textContent = '🎖️ 选择魔法勋章';
    els.stepPrompt.textContent = '点选「的、地、得」勋章（键盘 1–3），或按 H 开启口诀镜透视词性：';
    els.optionsGrid.classList.add('cols-3-mobile');

    q.options.forEach((mark, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'opt-btn';
      if (state.solved && mark === q.answer) btn.classList.add('correct');
      if (!state.solved && state.dedideWrong && mark === state.chosenDedide) {
        btn.classList.add('wrong');
      }
      btn.disabled = state.solved;

      btn.innerHTML = `
        <span class="opt-key">${idx + 1}</span>
        <span class="opt-main">
          <span class="opt-char">${mark}</span>
          <span class="opt-sub">${BADGE_SUBTITLES[mark] || ''}</span>
        </span>
      `;
      btn.addEventListener('click', () => handleDedideSelect(mark));
      els.optionsGrid.appendChild(btn);
    });
    return;
  }

  if (q.type === 'typo') {
    if (state.subStep === 1 && !state.solved) {
      els.stepBadge.textContent = '🔍 第1步：搜查错字小妖';
      els.stepPrompt.textContent = '直接点击上方句子里的错别字方块（或 ←/→ 移动放大镜按 Enter）：';
      els.optionsGrid.classList.add('cols-1');

      const guide = document.createElement('div');
      guide.className = 'scan-guide-bar';
      guide.textContent = `🕵️ 本题藏着 1 个伪装错字（考察组：${q.pairTag}），在上方句子中点击它完成抓捕！`;
      els.optionsGrid.appendChild(guide);
      return;
    }

    els.stepBadge.textContent = '🪪 第2步：换回正确汉字';
    els.stepPrompt.textContent = `已抓获错字「${q.wrongChar}」！请从下面选出正确的字（键盘 1–4）：`;
    els.optionsGrid.classList.add('cols-4');

    q.options.forEach((ch, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'opt-btn';
      if (state.solved && ch === q.correctChar) btn.classList.add('correct');
      btn.disabled = state.solved;

      btn.innerHTML = `
        <span class="opt-key">${idx + 1}</span>
        <span class="opt-main">
          <span class="opt-char">${ch}</span>
          <span class="opt-sub">${ch === q.wrongChar ? '被抓错字' : '候选正字'}</span>
        </span>
      `;
      btn.addEventListener('click', () => handleTypoOptionSelect(idx, btn));
      els.optionsGrid.appendChild(btn);
    });
    return;
  }

  // 第3章：病句急诊室
  if (state.subStep === 1 && !state.solved) {
    els.stepBadge.textContent = '🩺 第1步：望闻问切诊病因';
    els.stepPrompt.textContent = '先判断这句病句属于哪一种病因（键盘 1–4）：';
    els.optionsGrid.classList.add('cols-2');

    SICK_SYMPTOMS.forEach((sym, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'opt-btn';
      btn.innerHTML = `
        <span class="opt-key">${idx + 1}</span>
        <span class="opt-main">
          <span class="opt-text">${sym.label}</span>
          <span class="opt-sub">${sym.desc}</span>
        </span>
      `;
      btn.addEventListener('click', () => handleSickSymptomSelect(sym.id, btn));
      els.optionsGrid.appendChild(btn);
    });
    return;
  }

  els.stepBadge.textContent = '💊 第2步：点选处方胶囊';
  els.stepPrompt.textContent = '选出能治好这句病句的正确修改处方（键盘 1–4）：';
  els.optionsGrid.classList.add('cols-2');

  q.options.forEach((optText, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'opt-btn';
    if (state.solved && idx === q.answerIndex) btn.classList.add('correct');
    btn.disabled = state.solved;

    btn.innerHTML = `
      <span class="opt-key">${idx + 1}</span>
      <span class="opt-main">
        <span class="opt-text">💊 ${optText}</span>
      </span>
    `;
    btn.addEventListener('click', () => handleSickPrescriptionSelect(idx, btn));
    els.optionsGrid.appendChild(btn);
  });
}

function recordMistakeForCurrentQuestion(q, speakEncourage = false) {
  const isFirstMissOnQuestion = state.questionMistakes === 0;
  state.questionMistakes += 1;
  state.caseMistakes += 1;
  state.vault = recordMistakeInVault(state.vault, q.id);
  persistSave();
  updateTopBadges();

  if (speakEncourage && isFirstMissOnQuestion && state.runMode !== 'blitz') {
    sound.speak('mistake_saved');
  }
}

function completeCurrentQuestion(q, successFeedback) {
  state.solved = true;
  sound.playCorrect();

  els.mnemonicTitle.textContent = '✨ 本题破案金口诀';
  els.mnemonicBody.textContent = q.mnemonic;

  let finalFeedback = successFeedback;

  if (state.runMode === 'vault' && state.questionMistakes === 0) {
    state.vault = resolveMistakeInVault(state.vault, q.id);
    state.vaultClearedCount += 1;
    persistSave();
    finalFeedback = `✅ 成功从错题证物箱销案！${q.mnemonic}`;
  }

  if (state.runMode === 'blitz') {
    const res = scoreBlitzResult({
      combo: state.blitzCombo,
      mistakesOnQuestion: state.questionMistakes,
    });
    state.blitzCombo = res.nextCombo;
    state.blitzScore += res.pointsEarned;
    state.blitzSolved += 1;
    updateBlitzHud();
    finalFeedback = `⚡ +${res.pointsEarned} 分（连击 ×${state.blitzCombo}）！`;
  }

  setFeedback(finalFeedback, 'good');
  setDetectiveMood('happy', q.mnemonic);
  renderQuestion();

  if (state.runMode === 'blitz') {
    state.blitzAutoNextId = setTimeout(() => {
      if (state.runMode === 'blitz' && state.blitzSeconds > 0) {
        advanceBlitzQuestion();
      }
    }, 520);
  }
}

function handleDedideSelect(mark) {
  const q = getCurrentQuestion();
  if (!q || state.solved) return;

  const res = evaluateDedideChoice(q, mark);
  state.chosenDedide = mark;

  if (res.correct) {
    state.dedideWrong = false;
    completeCurrentQuestion(q, res.feedback);
  } else {
    state.dedideWrong = true;
    sound.playWrong();
    recordMistakeForCurrentQuestion(q, true);
    setFeedback(res.feedback, 'warn');
    setDetectiveMood('oops', res.feedback);
    renderQuestion();
  }
}

function handleTypoTileTap(charIndex) {
  const q = getCurrentQuestion();
  if (!q || state.solved || state.subStep !== 1) return;

  state.kbTileCursor = charIndex;
  const res = evaluateTypoCatch(q, charIndex);

  if (res.caught) {
    state.subStep = 2;
    sound.playCatch();
    if (state.runMode !== 'blitz') {
      sound.speak('catch_typo');
    }
    setFeedback(res.feedback, 'info');
    setDetectiveMood('lens', `抓获错字小妖「${q.wrongChar}」！${q.radicalHint}`);
    renderQuestion();
  } else if (res.validTap) {
    state.scannedOkIndices.add(charIndex);
    sound.playWrong();
    recordMistakeForCurrentQuestion(q, false);
    setFeedback(res.feedback, 'warn');
    setDetectiveMood('oops', res.feedback);
    renderQuestion();
  }
}

function handleTypoOptionSelect(optionIdx, btnEl) {
  const q = getCurrentQuestion();
  if (!q || state.solved || state.subStep !== 2) return;

  const res = evaluateTypoFix(q, optionIdx);
  if (res.correct) {
    completeCurrentQuestion(q, res.feedback);
  } else {
    sound.playWrong();
    if (btnEl) btnEl.classList.add('wrong');
    recordMistakeForCurrentQuestion(q, true);
    setFeedback(res.feedback, 'warn');
    setDetectiveMood('oops', res.feedback);
  }
}

function handleSickSymptomSelect(symptomId, btnEl) {
  const q = getCurrentQuestion();
  if (!q || state.solved || state.subStep !== 1) return;

  const res = evaluateSickDiagnosis(q, symptomId);
  if (res.correct) {
    state.subStep = 2;
    sound.playCatch();
    setFeedback(res.feedback, 'info');
    setDetectiveMood('lens', res.feedback);
    renderQuestion();
  } else {
    sound.playWrong();
    if (btnEl) btnEl.classList.add('wrong');
    recordMistakeForCurrentQuestion(q, true);
    setFeedback(res.feedback, 'warn');
    setDetectiveMood('oops', res.feedback);
  }
}

function handleSickPrescriptionSelect(optionIdx, btnEl) {
  const q = getCurrentQuestion();
  if (!q || state.solved || state.subStep !== 2) return;

  const res = evaluateSickPrescription(q, optionIdx);
  if (res.correct) {
    completeCurrentQuestion(q, res.feedback);
  } else {
    sound.playWrong();
    if (btnEl) btnEl.classList.add('wrong');
    recordMistakeForCurrentQuestion(q, true);
    setFeedback(res.feedback, 'warn');
    setDetectiveMood('oops', res.feedback);
  }
}

function toggleDetectiveLens() {
  const q = getCurrentQuestion();
  if (!q || state.solved) return;

  if (!state.lensActive) {
    state.lensActive = true;
    state.caseHints += 1;
    sound.playLens();

    if (q.type === 'dedide') {
      const info = inspectDedideHint(q);
      if (info) {
        if (state.runMode !== 'blitz') sound.speak(info.voiceKey);
        setFeedback(`🔍 口诀镜透视：${info.detail}`, 'info');
        setDetectiveMood('lens', info.detail);
      }
    } else if (q.type === 'typo') {
      setFeedback(`🔍 放大镜线索：${q.radicalHint}`, 'info');
      setDetectiveMood('lens', q.radicalHint);
    } else {
      setFeedback(`🔍 听诊器已锁定病灶：「${q.sickSpan}」！`, 'info');
      setDetectiveMood('lens', `仔细看看高亮部分「${q.sickSpan}」，病因就藏在这里！`);
    }
  } else {
    state.lensActive = false;
    sound.playClick();
  }

  renderQuestion();
}

function speakCurrentQuestion() {
  const q = getCurrentQuestion();
  if (!q) return;
  sound.playClick();
  if (state.solved) {
    sound.speakSentence(q.correctSentence);
    return;
  }
  if (q.type === 'dedide') {
    sound.speakSentence(`${q.before}什么${q.afterWord}${q.afterRest}`);
  } else {
    sound.speakSentence(q.wrongSentence);
  }
}

function startStoryCase(caseId, announceChapter = false) {
  clearBlitzTimers();
  const target = CASES.find((c) => c.id === caseId) || CASES[0];
  state.runMode = 'story';
  state.currentCaseId = target.id;
  state.activeQuestions = [...target.questions];
  state.qIndex = 0;
  state.caseMistakes = 0;
  state.caseHints = 0;

  resetQuestionState();
  setFeedback(target.brief, 'neutral');
  setDetectiveMood('idle', `${target.title}：${target.brief}`);
  renderQuestion();

  if (announceChapter) {
    const ch = CHAPTERS.find((item) => item.id === target.chapter);
    if (ch && ch.voiceKey) sound.speak(ch.voiceKey);
  }
}

function handleNext() {
  if (!state.solved) return;
  sound.playClick();

  if (state.qIndex < state.activeQuestions.length - 1) {
    state.qIndex += 1;
    resetQuestionState();
    const q = getCurrentQuestion();
    setFeedback('新线索已呈上，仔细观察句子开始破案吧！', 'neutral');
    setDetectiveMood('idle', `正在调查：${q.sceneTitle}`);
    renderQuestion();
    return;
  }

  // 本轮题目全部结束
  if (state.runMode === 'story') {
    finishStoryCase();
  } else if (state.runMode === 'vault') {
    finishVaultDrill();
  }
}

function finishStoryCase() {
  const c = getCurrentCase();
  const stars = calculateCaseStars(state.caseMistakes, state.caseHints);
  const prev = state.caseStars[c.id] || 0;
  if (stars > prev) {
    state.caseStars[c.id] = stars;
    persistSave();
  }
  updateTopBadges();
  renderStoryNavigation();

  sound.playCaseClear();
  sound.speak(stars === 3 ? 'case_3star' : 'case_clear');

  els.summaryIcon.textContent = stars === 3 ? '🏆' : '🎖️';
  els.summaryTitle.textContent = `${c.title} · 结案！`;
  els.summaryStars.textContent = '⭐'.repeat(stars) + '☆'.repeat(3 - stars);
  els.summaryDesc.textContent =
    stars === 3
      ? '零失误火眼金睛！福尔摩汪探长授予你最高三星金质勋章！'
      : `成功破获全部 4 道线索（失误 ${state.caseMistakes} 次），错题已同步收录进「📒 错题箱」！`;

  const nextCaseId = c.id < CASES.length ? c.id + 1 : 1;
  els.summaryPrimaryBtn.textContent =
    c.id < CASES.length ? `下一案：案件 ${String(nextCaseId).padStart(2, '0')} ➔` : '🎉 从头巡逻糊涂镇';
  els.summaryPrimaryBtn.onclick = () => {
    closeSummaryModal();
    const nextCase = CASES.find((item) => item.id === nextCaseId);
    const crossChap = nextCase && nextCase.chapter !== c.chapter;
    startStoryCase(nextCaseId, Boolean(crossChap));
  };

  els.summarySecondaryBtn.textContent = '↺ 重闯本案冲三星';
  els.summarySecondaryBtn.onclick = () => {
    closeSummaryModal();
    startStoryCase(c.id, false);
  };

  els.summaryModal.hidden = false;
}

function openVaultModal() {
  sound.playClick();
  const list = getMistakeQuestions(state.vault);
  els.vaultList.innerHTML = '';

  if (list.length === 0) {
    els.vaultSummaryText.textContent =
      '✨ 太棒啦！目前错题证物箱零积压！平时破案或闪电挑战中答错的题目会自动收进这里，方便你随时专项攻克。';
    els.startVaultDrillBtn.disabled = true;
  } else {
    els.vaultSummaryText.textContent =
      `📂 证物箱当前收录了 ${list.length} 道易错真题。开启「错题重练销案」并一次答对，即可将该题彻底销案！`;
    els.startVaultDrillBtn.disabled = false;

    list.forEach(({ question, wrongCount }) => {
      const card = document.createElement('div');
      card.className = 'vault-item';
      const chapName = CHAPTERS.find((c) => c.id === question.chapter)?.shortTitle || '';
      card.innerHTML = `
        <div class="vault-item-top">
          <span>${chapName} · ${question.sceneTitle}</span>
          <span>失误 ${wrongCount} 次</span>
        </div>
        <div class="vault-item-sentence">✅ 正解：${question.correctSentence}</div>
        <div class="vault-item-rule">${question.mnemonic}</div>
      `;
      els.vaultList.appendChild(card);
    });
  }

  els.vaultModal.hidden = false;
}

function closeVaultModal() {
  els.vaultModal.hidden = true;
}

function closeSummaryModal() {
  els.summaryModal.hidden = true;
}

function startVaultDrill() {
  const list = getMistakeQuestions(state.vault);
  if (list.length === 0) return;

  closeVaultModal();
  clearBlitzTimers();

  state.runMode = 'vault';
  state.activeQuestions = list.map((item) => item.question);
  state.qIndex = 0;
  state.vaultClearedCount = 0;
  state.caseMistakes = 0;
  state.caseHints = 0;

  resetQuestionState();
  setFeedback('📒 错题销案特训开始：零失误答对即可把错题彻底销案！', 'info');
  setDetectiveMood('lens', '把曾经绊倒你的易混字一个个攻克掉吧！');
  renderQuestion();
}

function finishVaultDrill() {
  sound.playCaseClear();
  sound.speak(state.vaultClearedCount > 0 ? 'case_3star' : 'case_clear');
  const remaining = Object.keys(state.vault).length;

  els.summaryIcon.textContent = '📒';
  els.summaryTitle.textContent = '错题证物箱特训完成！';
  els.summaryStars.textContent = `✅ 本轮成功销案 ${state.vaultClearedCount} 题`;
  els.summaryDesc.textContent =
    remaining === 0
      ? '🎉 证物箱里的错题已全部清空销案！你已经是真正的文字大神探啦！'
      : `证物箱还剩 ${remaining} 道顽固错题，可以继续攻克或返回案件大厅！`;

  els.summaryPrimaryBtn.textContent =
    remaining > 0 ? '🎯 继续攻克剩余错题' : '🕵️ 返回侦探大厅';
  els.summaryPrimaryBtn.onclick = () => {
    closeSummaryModal();
    if (Object.keys(state.vault).length > 0) {
      startVaultDrill();
    } else {
      startStoryCase(state.currentCaseId, false);
    }
  };

  els.summarySecondaryBtn.textContent = '↩ 返回案件闯关';
  els.summarySecondaryBtn.onclick = () => {
    closeSummaryModal();
    startStoryCase(state.currentCaseId, false);
  };

  els.summaryModal.hidden = false;
}

function startBlitzMode() {
  closeVaultModal();
  closeSummaryModal();
  clearBlitzTimers();

  state.runMode = 'blitz';
  state.activeQuestions = createBlitzDeck();
  state.qIndex = 0;
  state.blitzSeconds = 60;
  state.blitzScore = 0;
  state.blitzCombo = 0;
  state.blitzSolved = 0;

  resetQuestionState();
  sound.playLens();
  sound.speak('blitz_start');
  setFeedback('⚡ 60秒闪电纠错开始！三大题型随机登场，连击越高加分越多！', 'info');
  setDetectiveMood('lens', '倒计时开始啦！数字键 1–4 配合鼠标点击更快哦！');
  renderQuestion();

  state.blitzTimerId = setInterval(() => {
    state.blitzSeconds -= 1;
    if (state.blitzSeconds <= 5 && state.blitzSeconds > 0) {
      sound.playTick();
    }
    updateBlitzHud();
    if (state.blitzSeconds <= 0) {
      finishBlitzMode();
    }
  }, 1000);
}

function advanceBlitzQuestion() {
  if (state.qIndex < state.activeQuestions.length - 1) {
    state.qIndex += 1;
  } else {
    state.activeQuestions = createBlitzDeck();
    state.qIndex = 0;
  }
  resetQuestionState();
  renderQuestion();
}

function finishBlitzMode() {
  clearBlitzTimers();
  if (state.blitzScore > state.bestBlitzScore) {
    state.bestBlitzScore = state.blitzScore;
  }
  if (state.blitzSolved > state.bestBlitzSolved) {
    state.bestBlitzSolved = state.blitzSolved;
  }
  persistSave();

  const rank = getBlitzRank(state.blitzScore, state.blitzSolved);
  sound.playCaseClear();
  sound.speak(state.blitzSolved >= 8 ? 'case_3star' : 'case_clear');

  els.summaryIcon.textContent = rank.badge;
  els.summaryTitle.textContent = `闪电战报 · ${rank.title}`;
  els.summaryStars.textContent = `🏆 ${state.blitzScore} 分 · 破获 ${state.blitzSolved} 题`;
  els.summaryDesc.textContent = `${rank.comment}（历史最高：${state.bestBlitzScore} 分）`;

  els.summaryPrimaryBtn.textContent = '⚡ 再战一局刷新纪录';
  els.summaryPrimaryBtn.onclick = () => {
    closeSummaryModal();
    startBlitzMode();
  };

  els.summarySecondaryBtn.textContent = '↩ 返回案件大厅';
  els.summarySecondaryBtn.onclick = () => {
    closeSummaryModal();
    startStoryCase(state.currentCaseId, false);
  };

  els.summaryModal.hidden = false;
}

function handleKeyDown(e) {
  if (e.metaKey || e.ctrlKey || e.altKey) return;

  if (!els.vaultModal.hidden) {
    if (e.key === 'Escape') {
      e.preventDefault();
      closeVaultModal();
    }
    return;
  }

  if (!els.summaryModal.hidden) {
    if (e.key === 'Escape') {
      e.preventDefault();
      closeSummaryModal();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      els.summaryPrimaryBtn.click();
    }
    return;
  }

  const key = e.key;
  if (key === 'h' || key === 'H') {
    e.preventDefault();
    toggleDetectiveLens();
    return;
  }

  if (state.solved) {
    if (key === 'Enter' || key === ' ') {
      e.preventDefault();
      if (state.runMode !== 'blitz') handleNext();
    }
    return;
  }

  const q = getCurrentQuestion();
  if (!q) return;

  // 数字键 1-4 选择当前可见选项按钮
  if (key >= '1' && key <= '4') {
    const optionButtons = els.optionsGrid.querySelectorAll('.opt-btn:not(:disabled)');
    const idx = Number(key) - 1;
    if (idx < optionButtons.length) {
      e.preventDefault();
      optionButtons[idx].click();
    }
    return;
  }

  // 第2章第1步支持左右方向键移动放大镜 + 回车抓捕
  if (q.type === 'typo' && state.subStep === 1) {
    const clickableIndices = tokenizeSentence(q.wrongSentence)
      .filter((t) => t.clickable)
      .map((t) => t.index);
    if (clickableIndices.length === 0) return;

    const curPos = Math.max(0, clickableIndices.indexOf(state.kbTileCursor));
    if (key === 'ArrowRight') {
      e.preventDefault();
      state.kbTileCursor = clickableIndices[(curPos + 1) % clickableIndices.length];
      renderSentenceStage(q);
    } else if (key === 'ArrowLeft') {
      e.preventDefault();
      state.kbTileCursor =
        clickableIndices[(curPos - 1 + clickableIndices.length) % clickableIndices.length];
      renderSentenceStage(q);
    } else if (key === 'Enter' || key === ' ') {
      e.preventDefault();
      handleTypoTileTap(state.kbTileCursor);
    }
  }
}

function bindEvents() {
  els.muteBtn.addEventListener('click', () => {
    const muted = sound.toggleMute();
    els.muteBtn.textContent = muted ? '🔇 静音' : '🔊 声音';
  });

  els.lensBtn.addEventListener('click', toggleDetectiveLens);
  els.speakBtn.addEventListener('click', speakCurrentQuestion);
  els.nextBtn.addEventListener('click', handleNext);

  els.vaultBtn.addEventListener('click', openVaultModal);
  els.closeVaultBtn.addEventListener('click', closeVaultModal);
  els.closeVaultFooterBtn.addEventListener('click', closeVaultModal);
  els.startVaultDrillBtn.addEventListener('click', startVaultDrill);
  els.vaultModal.addEventListener('click', (e) => {
    if (e.target === els.vaultModal) closeVaultModal();
  });

  els.blitzBtn.addEventListener('click', startBlitzMode);
  els.exitSpecialBtn.addEventListener('click', () => {
    sound.playClick();
    startStoryCase(state.currentCaseId, false);
  });

  window.addEventListener('keydown', handleKeyDown);
}

function init() {
  loadSave();
  bindEvents();
  startStoryCase(1, false);
  // 首次用户点击时播报欢迎语音（避免浏览器自动播放拦截报错）
  const welcomeOnce = () => {
    sound.init();
    if (state.runMode === 'story' && state.qIndex === 0 && !state.solved) {
      sound.speak('welcome');
    }
    window.removeEventListener('pointerdown', welcomeOnce);
  };
  window.addEventListener('pointerdown', welcomeOnce, { once: true });
}

init();
