// 标点小剧场 (punctuation-theater) - 纯标点规则与演出评判引擎（零 DOM）

export const PUNCTUATION_CATALOG = [
  {
    mark: '。',
    name: '句号',
    role: '陈述句尾',
    category: 'end',
    color: '#0284c7',
    bg: '#e0f2fe',
    rhyme: '小圆圈，把话完，平平静静说完啦。',
  },
  {
    mark: '？',
    name: '问号',
    role: '疑问句尾',
    category: 'end',
    color: '#7c3aed',
    bg: '#ede9fe',
    rhyme: '像耳朵，爱发问，心里疑惑找问号。',
  },
  {
    mark: '！',
    name: '感叹号',
    role: '感叹句尾',
    category: 'end',
    color: '#e11d48',
    bg: '#ffe4e6',
    rhyme: '小竹竿，情绪高，惊喜赞叹大声叫。',
  },
  {
    mark: '，',
    name: '逗号',
    role: '句中停顿',
    category: 'pause',
    color: '#ea580c',
    bg: '#ffedd5',
    rhyme: '小蝌蚪，游一游，话没说完歇口气。',
  },
  {
    mark: '、',
    name: '顿号',
    role: '并列列举',
    category: 'pause',
    color: '#0d9488',
    bg: '#ccfbf1',
    rhyme: '小芝麻，停得短，并列词语手拉手。',
  },
  {
    mark: '；',
    name: '分号',
    role: '分句对比',
    category: 'pause',
    color: '#2563eb',
    bg: '#dbeafe',
    rhyme: '点加逗，分两半，并列分句层次清。',
  },
  {
    mark: '……',
    name: '省略号',
    role: '意犹未尽',
    category: 'end',
    color: '#6366f1',
    bg: '#e0e7ff',
    rhyme: '六个点，排排站，还有好多没说完。',
  },
  {
    mark: '：',
    name: '冒号',
    role: '引出话语',
    category: 'dialogue',
    color: '#d97706',
    bg: '#fef3c7',
    rhyme: '两小点，上下排，提示大家听话来。',
  },
  {
    mark: '“',
    name: '前引号',
    role: '开启对话',
    category: 'dialogue',
    color: '#db2777',
    bg: '#fce7f3',
    rhyme: '前引号，把门开，人物说话请进来。',
  },
  {
    mark: '”',
    name: '后引号',
    role: '结束对话',
    category: 'dialogue',
    color: '#be185d',
    bg: '#fbcfe8',
    rhyme: '后引号，把门关，句尾标点装里边。',
  },
];

const CATALOG_MAP = new Map(PUNCTUATION_CATALOG.map((item) => [item.mark, item]));

export function getPunctuationInfo(mark) {
  return CATALOG_MAP.get(mark) || null;
}

/**
 * 将文本分段与已放入的标点数组拼接为完整句子。
 * segments.length 应为 slotCount + 1。
 * options 支持字符串（占位符）或 { placeholder } 对象，默认空字符串。
 */
export function renderSentence(segments, placedMarks = [], options = '') {
  if (!Array.isArray(segments) || segments.length === 0) return '';
  const placeholder = typeof options === 'string'
    ? options
    : (options && typeof options.placeholder === 'string' ? options.placeholder : '');
  const marks = Array.isArray(placedMarks) ? placedMarks : [];

  let out = String(segments[0] ?? '');
  for (let i = 1; i < segments.length; i += 1) {
    const mark = marks[i - 1];
    const token = (mark !== null && mark !== undefined && mark !== '') ? String(mark) : placeholder;
    out += token + String(segments[i] ?? '');
  }
  return out;
}

function matchesPattern(pattern, placedMarks) {
  if (!Array.isArray(pattern) || pattern.length !== placedMarks.length) return false;
  for (let i = 0; i < pattern.length; i += 1) {
    const rule = pattern[i];
    const actual = placedMarks[i];
    if (rule === '*' || rule === null) {
      if (!actual) return false;
      continue;
    }
    if (Array.isArray(rule)) {
      if (!rule.includes(actual)) return false;
      continue;
    }
    if (actual !== rule) return false;
  }
  return true;
}

function diagnoseMistake(level, placedMarks, wrongIndices) {
  const expected = level.expected;

  // 检查前后引号是否倒置或不成对
  const openCount = placedMarks.filter((m) => m === '“').length;
  const closeCount = placedMarks.filter((m) => m === '”').length;
  if (expected.includes('“') || expected.includes('”')) {
    const firstOpen = placedMarks.indexOf('“');
    const firstClose = placedMarks.indexOf('”');
    if (firstClose !== -1 && (firstOpen === -1 || firstClose < firstOpen)) {
      return {
        mood: 'comic',
        reactionText: '哎呀！前引号（“）应该先开门，后引号（”）最后关门，引号戴反啦！',
      };
    }
    if (openCount !== closeCount) {
      return {
        mood: 'puzzled',
        reactionText: '引号喜欢成双成对出现哦！检查一下前引号（“）和后引号（”）配对了吗？',
      };
    }
  }

  // 检查是否把句尾标点放到了后引号外面
  for (let i = 0; i < expected.length - 1; i += 1) {
    if (
      expected[i + 1] === '”' &&
      placedMarks[i] === '”' &&
      placedMarks[i + 1] === expected[i]
    ) {
      return {
        mood: 'comic',
        reactionText: `小标点（${expected[i]}）被关在后引号门外啦！完整话语的句尾标点要放进后引号（”）里面哦！`,
      };
    }
  }

  // 检查提示语在中间误用冒号、或在前面漏用冒号
  for (const idx of wrongIndices) {
    if (expected[idx] === '：' && placedMarks[idx] === '，') {
      return {
        mood: 'sweat',
        reactionText: '提示语在最前面时，“说/问”字后面要用冒号（：）引出话语，不能只用逗号哦！',
      };
    }
    if (expected[idx] === '，' && placedMarks[idx] === '：') {
      return {
        mood: 'comic',
        reactionText: '提示语在对话中间时，“说”字后面要用逗号（，），不能用冒号（：）哦！',
      };
    }
    if (expected[idx] === '、' && placedMarks[idx] === '，') {
      return {
        mood: 'sweat',
        reactionText: '并列词语之间停顿要更短更干脆，试试把逗号换成小水滴顿号（、）吧！',
      };
    }
    if (expected[idx] === '，' && placedMarks[idx] === '、') {
      return {
        mood: 'puzzled',
        reactionText: '这里不是并列词语而是分句停顿，需要停得稍微长一点，用逗号（，）更合适！',
      };
    }
    if (expected[idx] === '；' && placedMarks[idx] === '，') {
      return {
        mood: 'puzzled',
        reactionText: '并列的分句里面已经有逗号啦，两大半中间用分号（；）能让层次更清楚哦！',
      };
    }
  }

  if (wrongIndices.length === 1) {
    const pos = wrongIndices[0] + 1;
    return {
      mood: 'puzzled',
      reactionText: `就差一点点啦！第 ${pos} 个空位的标点不太符合剧本语气，听听朗读再调一调吧！`,
    };
  }

  return {
    mood: 'puzzled',
    reactionText: `还有 ${wrongIndices.length} 个空位的小标点站错位置啦，点击“语法小口诀”看看提示吧！`,
  };
}

/**
 * 评判当前关卡放置的标点数组。
 * 返回 { correct, wrongIndices, mood, reactionText, matchedEnding }
 */
export function evaluateSlots(level, placedMarks = []) {
  if (!level || !Array.isArray(level.expected)) {
    throw new Error('Invalid level definition');
  }

  const expected = level.expected;
  const slotCount = expected.length;
  const normalized = Array.from({ length: slotCount }, (_, i) => {
    const val = placedMarks[i];
    return val !== null && val !== undefined && val !== '' ? String(val) : '';
  });

  const wrongIndices = [];
  let missingCount = 0;
  for (let i = 0; i < slotCount; i += 1) {
    if (!normalized[i]) {
      missingCount += 1;
      wrongIndices.push(i);
    } else if (normalized[i] !== expected[i]) {
      wrongIndices.push(i);
    }
  }

  const rendered = renderSentence(level.segments, normalized);

  if (missingCount > 0) {
    return {
      correct: false,
      wrongIndices,
      mood: 'waiting',
      reactionText: `还有 ${missingCount} 个空位没放标点小演员哦，全部填满就能开演啦！`,
      matchedEnding: null,
    };
  }

  if (wrongIndices.length === 0) {
    return {
      correct: true,
      wrongIndices: [],
      mood: level.successMood || 'celebrate',
      reactionText: level.successReaction || level.explain,
      matchedEnding: {
        id: 'expected',
        title: level.successTitle || '完美演出！',
        isFunnyAlt: false,
        sentence: rendered,
        propMode: level.successProp || 'normal',
      },
    };
  }

  // 检查是否触发关卡专属“搞笑彩蛋/换标点变意思”分支
  if (Array.isArray(level.altReactions)) {
    for (const alt of level.altReactions) {
      if (matchesPattern(alt.marks, normalized)) {
        return {
          correct: false,
          wrongIndices,
          mood: alt.mood || 'comic',
          reactionText: alt.reactionText,
          matchedEnding: {
            id: alt.id || 'alt',
            title: alt.title || '触发搞笑彩蛋！',
            isFunnyAlt: true,
            sentence: rendered,
            propMode: alt.propMode || 'comic',
          },
        };
      }
    }
  }

  const diag = diagnoseMistake(level, normalized, wrongIndices);
  return {
    correct: false,
    wrongIndices,
    mood: diag.mood,
    reactionText: diag.reactionText,
    matchedEnding: null,
  };
}

/**
 * 实时预览舞台演员的表情（玩家每放入一个标点，演员表情立刻动态切换）
 */
export function previewStageMood(level, placedMarks = []) {
  if (!Array.isArray(placedMarks)) return 'waiting';
  const filled = placedMarks.filter((m) => Boolean(m));
  if (filled.length === 0) return 'waiting';

  // 若全部填满且命中某个搞笑分支，先预览它的戏剧表情
  if (level && Array.isArray(level.expected) && filled.length === level.expected.length) {
    if (Array.isArray(level.altReactions)) {
      for (const alt of level.altReactions) {
        if (matchesPattern(alt.marks, placedMarks)) {
          return alt.mood || 'comic';
        }
      }
    }
  }

  // 根据最新/末尾的有效标点实时切换小演员语气表情
  const last = filled[filled.length - 1];
  const lastEnd = [...filled].reverse().find((m) => m === '？' || m === '！' || m === '。' || m === '……');
  const keyMark = (last === '“' || last === '”' || last === '：') && lastEnd ? lastEnd : last;

  switch (keyMark) {
    case '？':
      return 'puzzled';
    case '！':
      return 'excited';
    case '。':
      return 'happy';
    case '……':
      return 'dreamy';
    case '、':
    case '，':
    case '；':
      return 'rhythm';
    case '：':
    case '“':
    case '”':
      return 'chat';
    default:
      return 'waiting';
  }
}

export function calculateStars(wrongAttempts, hintsUsed) {
  const w = Math.max(0, Number(wrongAttempts) || 0);
  const h = Math.max(0, Number(hintsUsed) || 0);
  if (w === 0 && h === 0) return 3;
  if (w <= 1 && h <= 1) return 2;
  return 1;
}

export function sanitizeProgress(raw, totalLevels = 16) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const maxLv = Math.max(1, Math.floor(Number(totalLevels) || 16));
  const clean = {};
  for (const [k, v] of Object.entries(raw)) {
    const id = Number(k);
    const stars = Number(v);
    if (Number.isInteger(id) && id >= 1 && id <= maxLv && Number.isFinite(stars) && stars >= 1) {
      clean[id] = Math.max(1, Math.min(3, Math.floor(stars)));
    }
  }
  return clean;
}
