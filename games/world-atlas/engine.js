// 环游世界大冒险 (world-atlas) - 纯地理引擎（无 DOM 依赖）

export const MAP_WIDTH = 900;
export const MAP_HEIGHT = 480;

// 七大洲：在 900×480 归一化世界地图坐标系下的简洁风格化多边形与地理数据
// 面积由大到小口诀：亚非北南美，南极欧大洋
export const CONTINENTS = [
  {
    id: 'asia',
    name: '亚洲',
    enName: 'Asia',
    type: 'continent',
    color: '#ef6f6c',
    stroke: '#b83b38',
    areaRank: 1,
    emoji: '🐼',
    centroid: [672, 146],
    polygon: [
      [538, 72],
      [614, 58],
      [710, 56],
      [816, 66],
      [844, 80],
      [812, 114],
      [774, 118],
      [768, 146],
      [756, 174],
      [734, 208],
      [722, 238],
      [702, 250],
      [692, 226],
      [664, 218],
      [642, 252],
      [622, 216],
      [600, 198],
      [582, 222],
      [554, 224],
      [536, 192],
      [532, 166],
      [532, 150],
      [538, 114],
    ],
    polygons: [
      // 亚洲大陆主体（西缘与欧洲乌拉尔山脉衔接）
      [
        [538, 72],
        [614, 58],
        [710, 56],
        [816, 66],
        [844, 80],
        [812, 114],
        [774, 118],
        [768, 146],
        [756, 174],
        [734, 208],
        [722, 238],
        [702, 250],
        [692, 226],
        [664, 218],
        [642, 252],
        [622, 216],
        [600, 198],
        [582, 222],
        [554, 224],
        [536, 192],
        [532, 166],
        [532, 150],
        [538, 114],
      ],
      // 日本列岛
      [
        [786, 146],
        [802, 138],
        [806, 164],
        [786, 178],
        [778, 168],
      ],
      // 东南亚群岛
      [
        [724, 258],
        [766, 260],
        [774, 278],
        [728, 276],
      ],
    ],
    funFact: '世界上面积最大、人口最多的大洲！中国就在亚洲，这里有国宝大熊猫和世界最高峰珠穆朗玛峰。',
    cardFacts: [
      '面积排名：第 1 大洲（约 4458 万平方千米）',
      '代表动物与地标：大熊猫、万里长城、珠穆朗玛峰、富士雪山',
      '趣味冷知识：地球上超过一半的人口都生活在亚洲！',
    ],
  },
  {
    id: 'africa',
    name: '非洲',
    enName: 'Africa',
    type: 'continent',
    color: '#f2c14e',
    stroke: '#b58319',
    areaRank: 2,
    emoji: '🦁',
    centroid: [466, 254],
    polygon: [
      [406, 182],
      [452, 178],
      [504, 184],
      [524, 214],
      [544, 236],
      [526, 266],
      [514, 304],
      [492, 354],
      [466, 364],
      [452, 326],
      [446, 286],
      [432, 256],
      [402, 250],
      [390, 224],
      [396, 198],
    ],
    polygons: [
      // 非洲大陆主体
      [
        [406, 182],
        [452, 178],
        [504, 184],
        [524, 214],
        [544, 236],
        [526, 266],
        [514, 304],
        [492, 354],
        [466, 364],
        [452, 326],
        [446, 286],
        [432, 256],
        [402, 250],
        [390, 224],
        [396, 198],
      ],
      // 马达加斯加岛
      [
        [530, 302],
        [542, 298],
        [540, 332],
        [528, 330],
      ],
    ],
    funFact: '世界上面积第 2 大洲！赤道穿过非洲中部，有撒哈拉大沙漠、埃及金字塔和奔腾的野生动物大草原。',
    cardFacts: [
      '面积排名：第 2 大洲（约 3037 万平方千米）',
      '代表动物与地标：非洲狮、长颈鹿、埃及金字塔、尼罗河',
      '趣味冷知识：非洲被称为“热带大陆”，撒哈拉沙漠是世界最大的热带沙漠！',
    ],
  },
  {
    id: 'north_america',
    name: '北美洲',
    enName: 'North America',
    type: 'continent',
    color: '#52b788',
    stroke: '#267350',
    areaRank: 3,
    emoji: '🗽',
    centroid: [190, 132],
    polygon: [
      [45, 76],
      [98, 58],
      [168, 56],
      [232, 64],
      [268, 86],
      [294, 108],
      [266, 134],
      [246, 158],
      [236, 186],
      [220, 178],
      [202, 188],
      [206, 208],
      [226, 224],
      [216, 233],
      [186, 214],
      [158, 184],
      [138, 152],
      [120, 118],
      [86, 102],
      [48, 96],
    ],
    polygons: [
      // 北美洲大陆主体
      [
        [45, 76],
        [98, 58],
        [168, 56],
        [232, 64],
        [268, 86],
        [294, 108],
        [266, 134],
        [246, 158],
        [236, 186],
        [220, 178],
        [202, 188],
        [206, 208],
        [226, 224],
        [216, 233],
        [186, 214],
        [158, 184],
        [138, 152],
        [120, 118],
        [86, 102],
        [48, 96],
      ],
      // 格陵兰岛（世界最大岛屿）
      [
        [280, 42],
        [340, 36],
        [362, 54],
        [344, 86],
        [312, 92],
        [286, 70],
      ],
    ],
    funFact: '世界上面积第 3 大洲！西临太平洋、东临大西洋，拥有世界最大岛屿格陵兰岛和自由女神像。',
    cardFacts: [
      '面积排名：第 3 大洲（约 2471 万平方千米）',
      '代表动物与地标：白头海雕、美洲野牛、自由女神像、尼亚加拉瀑布',
      '趣味冷知识：北美洲的格陵兰岛大部分被冰雪覆盖，是地球上最大的岛屿！',
    ],
  },
  {
    id: 'south_america',
    name: '南美洲',
    enName: 'South America',
    type: 'continent',
    color: '#f4a261',
    stroke: '#b55d1c',
    areaRank: 4,
    emoji: '🦜',
    centroid: [286, 304],
    polygon: [
      [230, 238],
      [268, 236],
      [308, 250],
      [348, 274],
      [344, 306],
      [320, 340],
      [302, 376],
      [284, 404],
      [268, 392],
      [264, 348],
      [244, 304],
      [224, 266],
    ],
    polygons: [
      [
        [230, 238],
        [268, 236],
        [308, 250],
        [348, 274],
        [344, 306],
        [320, 340],
        [302, 376],
        [284, 404],
        [268, 392],
        [264, 348],
        [244, 304],
        [224, 266],
      ],
    ],
    funFact: '世界上面积第 4 大洲！拥有“地球之肺”亚马逊热带雨林，还有漫长的安第斯山脉和可爱的羊驼。',
    cardFacts: [
      '面积排名：第 4 大洲（约 1784 万平方千米）',
      '代表动物与地标：金刚鹦鹉、羊驼、亚马逊雨林、马丘比丘',
      '趣味冷知识：亚马逊雨林制造了地球上大量的氧气，生活着数万种神奇动植物！',
    ],
  },
  {
    id: 'antarctica',
    name: '南极洲',
    enName: 'Antarctica',
    type: 'continent',
    color: '#e2f1fb',
    stroke: '#5a99c7',
    areaRank: 5,
    emoji: '🐧',
    centroid: [460, 450],
    polygon: [
      [118, 444],
      [206, 434],
      [246, 422],
      [276, 434],
      [386, 432],
      [514, 428],
      [654, 430],
      [770, 438],
      [796, 456],
      [760, 470],
      [144, 470],
      [108, 458],
    ],
    polygons: [
      [
        [118, 444],
        [206, 434],
        [246, 422],
        [276, 434],
        [386, 432],
        [514, 428],
        [654, 430],
        [770, 438],
        [796, 456],
        [760, 470],
        [144, 470],
        [108, 458],
      ],
    ],
    funFact: '地球最南端、最寒冷的大陆！终年冰天雪地，是憨态可掬的帝企鹅的家园和科学考察圣地。',
    cardFacts: [
      '面积排名：第 5 大洲（约 1420 万平方千米）',
      '代表动物与地标：帝企鹅、长城站与中山站、冰川冰架',
      '趣味冷知识：南极洲没有常住居民，却储存了地球上约 90% 的冰雪！',
    ],
  },
  {
    id: 'europe',
    name: '欧洲',
    enName: 'Europe',
    type: 'continent',
    color: '#8b7be8',
    stroke: '#5343b0',
    areaRank: 6,
    emoji: '🗼',
    centroid: [468, 120],
    polygon: [
      [392, 152],
      [396, 134],
      [414, 126],
      [428, 108],
      [432, 82],
      [456, 62],
      [490, 68],
      [538, 72],
      [538, 114],
      [532, 150],
      [502, 156],
      [488, 168],
      [466, 164],
      [454, 150],
      [422, 158],
    ],
    polygons: [
      // 欧洲大陆主体（东缘沿乌拉尔山脉与亚洲相连）
      [
        [392, 152],
        [396, 134],
        [414, 126],
        [428, 108],
        [432, 82],
        [456, 62],
        [490, 68],
        [538, 72],
        [538, 114],
        [532, 150],
        [502, 156],
        [488, 168],
        [466, 164],
        [454, 150],
        [422, 158],
      ],
      // 不列颠群岛
      [
        [396, 100],
        [412, 96],
        [416, 118],
        [398, 120],
      ],
    ],
    funFact: '世界上面积第 6 大洲！与亚洲紧紧相连组成亚欧大陆，有浪漫的埃菲尔铁塔和童话般的城堡。',
    cardFacts: [
      '面积排名：第 6 大洲（约 1018 万平方千米）',
      '代表地标与风光：埃菲尔铁塔、阿尔卑斯山、比萨斜塔、大本钟',
      '趣味冷知识：欧洲海岸线非常曲折，有许多深入内陆的海湾和半岛！',
    ],
  },
  {
    id: 'oceania',
    name: '大洋洲',
    enName: 'Oceania',
    type: 'continent',
    color: '#38b6b8',
    stroke: '#1d7577',
    areaRank: 7,
    emoji: '🦘',
    centroid: [782, 336],
    polygon: [
      [742, 306],
      [784, 296],
      [816, 306],
      [836, 338],
      [824, 372],
      [788, 366],
      [742, 368],
      [726, 340],
    ],
    polygons: [
      // 澳大利亚大陆
      [
        [742, 306],
        [784, 296],
        [816, 306],
        [836, 338],
        [824, 372],
        [788, 366],
        [742, 368],
        [726, 340],
      ],
      // 新西兰
      [
        [852, 368],
        [866, 364],
        [862, 396],
        [846, 392],
      ],
    ],
    funFact: '世界上面积最小的大洲！四面被太平洋和印度洋环抱，是袋鼠、考拉和悉尼歌剧院的家园。',
    cardFacts: [
      '面积排名：第 7 大洲，最小的大洲（约 852 万平方千米）',
      '代表动物与地标：袋鼠、考拉、鸭嘴兽、悉尼歌剧院、大堡礁',
      '趣味冷知识：澳大利亚独占一块大陆，那里有许多世界独一无二的珍稀动物！',
    ],
  },
];

// 四大洋：覆盖全部海洋区域（命中检测优先检测大洲，再检测大洋）
// 太平洋因地球球面展开，同时出现在平面地图的西缘和东缘
export const OCEANS = [
  {
    id: 'pacific',
    name: '太平洋',
    enName: 'Pacific Ocean',
    type: 'ocean',
    color: '#0ea5e9',
    stroke: '#0369a1',
    areaRank: 1,
    emoji: '🌊',
    centroid: [94, 266],
    anchors: [
      [94, 266],
      [848, 228],
    ],
    polygons: [
      // 地图西侧太平洋（美洲大陆分水岭以西）
      [
        [0, 74],
        [200, 74],
        [200, 180],
        [228, 236],
        [284, 340],
        [278, 480],
        [0, 480],
      ],
      // 地图东侧太平洋（马来半岛与澳大利亚以东）
      [
        [710, 74],
        [900, 74],
        [900, 480],
        [785, 480],
        [785, 335],
        [750, 270],
        [710, 235],
      ],
    ],
    funFact: '世界上面积最大、海水最深的大洋！因为地球是圆的，在平面地图左右两侧都能看到它。',
    cardFacts: [
      '面积排名：第 1 大洋（几乎占全球海洋总面积的一半！）',
      '地理之最：马里亚纳海沟深约 1.1 万米，是地球最深的地方',
      '趣味冷知识：从亚洲一直向东跨过太平洋，就能到达北美洲！',
    ],
  },
  {
    id: 'atlantic',
    name: '大西洋',
    enName: 'Atlantic Ocean',
    type: 'ocean',
    color: '#2563eb',
    stroke: '#1d4ed8',
    areaRank: 2,
    emoji: '⛵',
    centroid: [348, 206],
    anchors: [[348, 206]],
    polygons: [
      [
        [200, 74],
        [536, 74],
        [536, 184],
        [475, 240],
        [475, 355],
        [470, 480],
        [278, 480],
        [284, 340],
        [228, 236],
        [200, 180],
      ],
    ],
    funFact: '世界第 2 大洋，轮廓像一个大大的字母“S”，夹在美洲与欧洲、非洲之间！',
    cardFacts: [
      '面积排名：第 2 大洋（约占全球海洋面积的五分之一）',
      '轮廓特征：东西岸轮廓相互呼应，整体呈独特的“S”形',
      '趣味冷知识：大西洋海底绵延着壮观的大西洋中脊海底山脉！',
    ],
  },
  {
    id: 'indian',
    name: '印度洋',
    enName: 'Indian Ocean',
    type: 'ocean',
    color: '#0d9488',
    stroke: '#0f766e',
    areaRank: 3,
    emoji: '🐠',
    centroid: [628, 316],
    anchors: [[628, 316]],
    polygons: [
      [
        [536, 74],
        [710, 74],
        [710, 235],
        [750, 270],
        [785, 335],
        [785, 480],
        [470, 480],
        [475, 355],
        [475, 240],
        [536, 184],
      ],
    ],
    funFact: '世界第 3 大洋，大部分位于温暖的热带海域，位于亚洲南边、非洲和大洋洲之间！',
    cardFacts: [
      '面积排名：第 3 大洋，全部位于东半球',
      '历史航海：中国古代郑和下西洋曾多次扬帆穿越印度洋抵达非洲',
      '趣味冷知识：印度洋是四大洋中海水最温暖的大洋之一！',
    ],
  },
  {
    id: 'arctic',
    name: '北冰洋',
    enName: 'Arctic Ocean',
    type: 'ocean',
    color: '#38bdf8',
    stroke: '#0284c7',
    areaRank: 4,
    emoji: '🧊',
    centroid: [505, 30],
    anchors: [[505, 30]],
    polygons: [
      [
        [0, 0],
        [900, 0],
        [900, 74],
        [0, 74],
      ],
    ],
    funFact: '四大洋中面积最小、最浅、最寒冷的大洋，位于地球最北端，常年漂浮着厚厚的海冰！',
    cardFacts: [
      '面积排名：第 4 大洋（最小、最浅的大洋）',
      '代表动物：北极熊、北极狐、海象和独角鲸',
      '趣味冷知识：北极点正处在北冰洋的茫茫冰海之中！',
    ],
  },
];

export const ALL_REGIONS = [...CONTINENTS, ...OCEANS];

const REGION_MAP = new Map(ALL_REGIONS.map((r) => [r.id, r]));

export function getRegionById(id) {
  return REGION_MAP.get(id) || null;
}

// 射线法判断点 (x, y) 是否在简单多边形 poly 内部
export function pointInPolygon(x, y, poly) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
  if (!Array.isArray(poly) || poly.length < 3) return false;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0];
    const yi = poly[i][1];
    const xj = poly[j][0];
    const yj = poly[j][1];
    const intersect = (yi > y) !== (yj > y)
      && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

// 根据地图坐标 (x, y) 判定命中的大洲或大洋（优先判定大洲陆地）
export function hitTestRegion(x, y) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  if (x < 0 || x > MAP_WIDTH || y < 0 || y > MAP_HEIGHT) return null;

  for (const continent of CONTINENTS) {
    const polys = continent.polygons || [continent.polygon];
    for (const poly of polys) {
      if (pointInPolygon(x, y, poly)) {
        return continent;
      }
    }
  }

  for (const ocean of OCEANS) {
    for (const poly of ocean.polygons) {
      if (pointInPolygon(x, y, poly)) {
        return ocean;
      }
    }
  }

  return null;
}

// 判定玩家在某一关中的选择结果
// 支持三种任务类型：'findRegion' | 'matchItem' | 'voyageRoute'
export function evaluateAnswer(level, selection) {
  if (!level || !level.type) {
    throw new Error('Invalid level object');
  }

  if (level.type === 'findRegion' || level.type === 'matchItem') {
    const targets = Array.isArray(level.targetIds) ? level.targetIds : [];
    const selectedList = Array.isArray(selection)
      ? selection.filter(Boolean)
      : (selection ? [selection] : []);

    if (selectedList.length === 0) {
      return {
        correct: false,
        complete: false,
        selectedIds: [],
        expectedIds: targets,
        reason: 'empty',
      };
    }

    if (targets.length === 1) {
      const picked = selectedList[selectedList.length - 1];
      const matched = picked === targets[0];
      return {
        correct: matched,
        complete: matched,
        selectedId: picked,
        selectedIds: [picked],
        expectedIds: targets,
        reason: matched ? 'matched' : 'wrong_region',
      };
    }

    // 多目标无序匹配（预留扩展）
    const uniqueSelected = [...new Set(selectedList)];
    const allValid = uniqueSelected.every((id) => targets.includes(id));
    if (!allValid) {
      return {
        correct: false,
        complete: false,
        selectedIds: uniqueSelected,
        expectedIds: targets,
        reason: 'wrong_region',
      };
    }
    const complete = uniqueSelected.length === targets.length;
    return {
      correct: true,
      complete,
      selectedIds: uniqueSelected,
      expectedIds: targets,
      reason: complete ? 'matched' : 'partial',
    };
  }

  if (level.type === 'voyageRoute') {
    const route = Array.isArray(level.route) ? level.route : [];
    const steps = Array.isArray(selection)
      ? selection.filter(Boolean)
      : (selection ? [selection] : []);

    if (steps.length === 0) {
      return {
        correct: false,
        complete: false,
        progress: 0,
        totalSteps: route.length,
        nextExpected: route[0] || null,
        reason: 'empty',
      };
    }

    if (steps.length > route.length) {
      return {
        correct: false,
        complete: false,
        progress: route.length,
        totalSteps: route.length,
        reason: 'too_many_steps',
      };
    }

    for (let i = 0; i < steps.length; i++) {
      if (steps[i] !== route[i]) {
        return {
          correct: false,
          complete: false,
          stepIndex: i,
          expectedStep: route[i],
          actualStep: steps[i],
          progress: i,
          totalSteps: route.length,
          reason: 'wrong_step',
        };
      }
    }

    const complete = steps.length === route.length;
    return {
      correct: true,
      complete,
      progress: steps.length,
      totalSteps: route.length,
      nextExpected: complete ? null : route[steps.length],
      route: steps,
      reason: complete ? 'voyage_complete' : 'step_ok',
    };
  }

  throw new Error(`Unknown mission type: ${level.type}`);
}

// 为环球航线生成绘图路径段（当跨太平洋连接东西半球时自动从地图右边缘绕回左边缘！）
export function buildVoyageSegments(routeIds) {
  if (!Array.isArray(routeIds) || routeIds.length < 2) return [];

  const isEast = (id) => id === 'asia' || id === 'oceania';
  const isWest = (id) => id === 'north_america' || id === 'south_america';

  // 检测是否包含「东半球 ↔ 太平洋 ↔ 西半球」的跨日界线航线
  const pacificIndex = routeIds.indexOf('pacific');
  const hasCrossPacific = pacificIndex > 0 && pacificIndex < routeIds.length - 1
    && ((isEast(routeIds[pacificIndex - 1]) && isWest(routeIds[pacificIndex + 1]))
      || (isWest(routeIds[pacificIndex - 1]) && isEast(routeIds[pacificIndex + 1])));

  if (hasCrossPacific) {
    const startRegion = getRegionById(routeIds[pacificIndex - 1]);
    const endRegion = getRegionById(routeIds[pacificIndex + 1]);
    if (startRegion && endRegion) {
      const goingEast = isEast(startRegion.id);
      const midY = Math.round((startRegion.centroid[1] + endRegion.centroid[1]) / 2 + 24);
      if (goingEast) {
        // 如：亚洲 -> 东侧太平洋 -> 右边界绕回左边界 -> 西侧太平洋 -> 北美洲
        return [
          [startRegion.centroid, [848, midY], [MAP_WIDTH, midY]],
          [[0, midY], [94, midY], endRegion.centroid],
        ];
      }
      // 反向：北美洲 -> 左边界绕回右边界 -> 亚洲
      return [
        [startRegion.centroid, [94, midY], [0, midY]],
        [[MAP_WIDTH, midY], [848, midY], endRegion.centroid],
      ];
    }
  }

  // 普通连续航线
  const points = [];
  for (const id of routeIds) {
    const region = getRegionById(id);
    if (region) points.push(region.centroid);
  }
  return points.length >= 2 ? [points] : [];
}

export function calculateStars(wrongAttempts, hintsUsed) {
  if (wrongAttempts === 0 && hintsUsed === 0) return 3;
  if (wrongAttempts <= 1 && hintsUsed <= 1) return 2;
  return 1;
}

export function sanitizeProgress(raw, totalLevels = 16) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const clean = {};
  for (const [k, v] of Object.entries(raw)) {
    const id = Number(k);
    const stars = Number(v);
    if (
      Number.isInteger(id)
      && id >= 1
      && id <= totalLevels
      && Number.isFinite(stars)
      && stars >= 1
    ) {
      clean[id] = Math.max(1, Math.min(3, Math.floor(stars)));
    }
  }
  return clean;
}
