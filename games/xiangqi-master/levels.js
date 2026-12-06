// 中国象棋大师 (xiangqi-master) — 8 关互动教学残局库（全部经 engine.js 严格校验）
import { BLACK, RED, createBoardFromList, getGameStatus } from './engine.js';

function hasPiece(board, code) {
  for (let r = 0; r < board.length; r++) {
    for (let c = 0; c < board[r].length; c++) {
      if (board[r][c] === code) return true;
    }
  }
  return false;
}

function makeLesson(def) {
  const board = createBoardFromList(def.setup.pieces);
  return {
    ...def,
    board,
    createBoard: () => createBoardFromList(def.setup.pieces),
  };
}

export const LESSONS = [
  makeLesson({
    id: 1,
    category: '基础棋子',
    shortTitle: '车炮威风',
    title: '第 1 关：车与炮的威力',
    goal: '用红炮「隔山打子」，借助中间的黑卒当炮架，一步吃掉黑车！',
    voiceKey: 'lesson_pieces',
    maxMoves: 1,
    setup: {
      turn: RED,
      pieces: [
        { r: 0, c: 4, piece: 'bK' },
        { r: 1, c: 4, piece: 'bA' },
        { r: 0, c: 1, piece: 'bR' },
        { r: 3, c: 1, piece: 'bP' },
        { r: 7, c: 1, piece: 'rC' },
        { r: 9, c: 7, piece: 'rR' },
        { r: 8, c: 4, piece: 'rA' },
        { r: 9, c: 4, piece: 'rK' },
      ],
    },
    hintMove: { from: [7, 1], to: [0, 1] },
    sampleMoves: [{ from: [7, 1], to: [0, 1] }],
    checkWin(state) {
      const used = state.redMoves ?? 1;
      return used <= 1 && !hasPiece(state.board, 'bR');
    },
    hint: '点中左下方的红「炮」，沿着竖线跳过中间的黑「卒」炮架，直接轰掉最上面的黑「车」！',
    explain: '车走直线没有阻挡就能吃子；而炮平时走法和车一样，但吃子时必须「隔山打子」——中间恰好隔着 1 个棋子（敌我棋子都能当炮架）！',
  }),

  makeLesson({
    id: 2,
    category: '基础棋子',
    shortTitle: '马走日字',
    title: '第 2 关：马走日与蹩马腿',
    goal: '红马正前方被黑卒「蹩住马腿」了！绕开阻碍，向右跳「日」字吃掉黑炮！',
    voiceKey: 'lesson_pieces',
    maxMoves: 1,
    setup: {
      turn: RED,
      pieces: [
        { r: 0, c: 4, piece: 'bK' },
        { r: 1, c: 4, piece: 'bA' },
        { r: 4, c: 3, piece: 'bR' },
        { r: 5, c: 4, piece: 'bP' },
        { r: 5, c: 6, piece: 'bC' },
        { r: 6, c: 4, piece: 'rN' },
        { r: 8, c: 4, piece: 'rA' },
        { r: 9, c: 4, piece: 'rK' },
      ],
    },
    hintMove: { from: [6, 4], to: [5, 6] },
    sampleMoves: [{ from: [6, 4], to: [5, 6] }],
    checkWin(state) {
      const used = state.redMoves ?? 1;
      return used <= 1 && !hasPiece(state.board, 'bC');
    },
    hint: '红马正上方的黑「卒」堵住了马腿，所以跳不到左上方黑车那里；向右走一格再向右上斜跳，就能吃掉黑「炮」！',
    explain: '「马走日，怕蹩腿」：马每次先沿直线走 1 格，再沿斜线走 1 格。如果紧挨着的那 1 格有棋子挡住，这个方向就被「蹩马腿」不能跳啦！',
  }),

  makeLesson({
    id: 3,
    category: '基础棋子',
    shortTitle: '象士过河兵',
    title: '第 3 关：象走田、士护宫与过河兵',
    goal: '红相不能过河，红仕守在九宫；快指挥已经过河的小红「兵」，横向出击吃掉黑「象」！',
    voiceKey: 'lesson_pieces',
    maxMoves: 1,
    setup: {
      turn: RED,
      pieces: [
        { r: 0, c: 4, piece: 'bK' },
        { r: 1, c: 4, piece: 'bA' },
        { r: 4, c: 2, piece: 'bB' },
        { r: 4, c: 3, piece: 'rP' },
        { r: 6, c: 6, piece: 'rP' },
        { r: 7, c: 4, piece: 'rB' },
        { r: 8, c: 4, piece: 'rA' },
        { r: 9, c: 4, piece: 'rK' },
      ],
    },
    hintMove: { from: [4, 3], to: [4, 2] },
    sampleMoves: [{ from: [4, 3], to: [4, 2] }],
    checkWin(state) {
      const used = state.redMoves ?? 1;
      return used <= 1 && !hasPiece(state.board, 'bB');
    },
    hint: '点中已经跨过楚河汉界（在黑方半区）的那颗红「兵」，向左平走一格就能吃掉黑「象」啦！也可以点点红「相」和红「仕」看看它们的活动范围哦！',
    explain: '「象走田不过河，仕护九宫斜一格，小兵未过河只前进，过了河就能向前、向左、向右冲锋，永不后退！」过河小兵战斗力翻倍！',
  }),

  makeLesson({
    id: 4,
    category: '基础棋子',
    shortTitle: '白脸将绝杀',
    title: '第 4 关：将帅不能照面',
    goal: '利用「将帅不能照面」规则：让红兵贴脸将军，红帅在底线远程助攻，一招绝杀！',
    voiceKey: 'lesson_tactics',
    maxMoves: 1,
    setup: {
      turn: RED,
      pieces: [
        { r: 0, c: 3, piece: 'bC' },
        { r: 0, c: 4, piece: 'bK' },
        { r: 0, c: 5, piece: 'bC' },
        { r: 2, c: 4, piece: 'rP' },
        { r: 9, c: 4, piece: 'rK' },
      ],
    },
    hintMove: { from: [2, 4], to: [1, 4] },
    sampleMoves: [{ from: [2, 4], to: [1, 4] }],
    checkWin(state) {
      const used = state.redMoves ?? 1;
      return used <= 1 && getGameStatus(state.board, BLACK) === 'checkmate';
    },
    hint: '把中线的红「兵」向前推一格贴近黑「将」！红兵不能左右走，因为那样红帅黑将会直接照面；往前贴脸后，黑将反而不敢吃兵啦！',
    explain: '这就是象棋大名鼎鼎的「白脸将」！因为红帅站在同一条中线上盯着黑将，如果黑将吃掉红兵就会导致「将帅照面」（违例禁手），黑将进退两难直接被将死！',
  }),

  makeLesson({
    id: 5,
    category: '经典杀法',
    shortTitle: '卧槽马',
    title: '第 5 关：经典杀法 · 卧槽马',
    goal: '让红马一跃跳进黑方九宫前角外侧的「卧槽位」，配合红车封锁二路，一步绝杀！',
    voiceKey: 'lesson_tactics',
    maxMoves: 1,
    setup: {
      turn: RED,
      pieces: [
        { r: 0, c: 3, piece: 'bA' },
        { r: 0, c: 4, piece: 'bK' },
        { r: 0, c: 5, piece: 'bA' },
        { r: 1, c: 7, piece: 'rR' },
        { r: 3, c: 1, piece: 'rN' },
        { r: 9, c: 3, piece: 'rK' },
      ],
    },
    hintMove: { from: [3, 1], to: [1, 2] },
    sampleMoves: [{ from: [3, 1], to: [1, 2] }],
    checkWin(state) {
      const used = state.redMoves ?? 1;
      return used <= 1 && getGameStatus(state.board, BLACK) === 'checkmate';
    },
    hint: '点中左侧的红「马」，向右上跳进「卧槽位」（第 2 行第 3 路交叉点），既直接将军又卡死黑将！',
    explain: '「卧槽马」是最凶猛的经典杀法！马跳到敌方底二线三/七路的卧槽位将军，黑将左右被双士塞满、下方又被红车牢牢封死，无路可逃一招绝杀！',
  }),

  makeLesson({
    id: 6,
    category: '经典杀法',
    shortTitle: '马后炮',
    title: '第 6 关：经典杀法 · 马后炮',
    goal: '红马已经在黑将正前方站好岗位！把红炮平到红马正后方，发动「马后炮」一步将死！',
    voiceKey: 'lesson_tactics',
    maxMoves: 1,
    setup: {
      turn: RED,
      pieces: [
        { r: 0, c: 4, piece: 'bK' },
        { r: 2, c: 4, piece: 'rN' },
        { r: 5, c: 1, piece: 'rC' },
        { r: 9, c: 5, piece: 'rK' },
      ],
    },
    hintMove: { from: [5, 1], to: [5, 4] },
    sampleMoves: [{ from: [5, 1], to: [5, 4] }],
    checkWin(state) {
      const used = state.redMoves ?? 1;
      return used <= 1 && getGameStatus(state.board, BLACK) === 'checkmate';
    },
    hint: '点中红「炮」，向右平走到中路（红马正后方），隔着红马炮架轰击黑「将」！',
    explain: '「马后炮」威力无穷：红马既当红炮的炮架，又用两只「马脚」同时封住了黑将左右逃跑的两个格子；黑将就算往前走一格也依然在红炮的射程里，直接绝杀！',
  }),

  makeLesson({
    id: 7,
    category: '经典杀法',
    shortTitle: '双车错',
    title: '第 7 关：经典杀法 · 双车错',
    goal: '用两辆红车「交替将军」（2 步连将）：先由下方的红车上二线将军，再用另一辆红车顶底绝杀！',
    voiceKey: 'lesson_tactics',
    maxMoves: 2,
    setup: {
      turn: RED,
      pieces: [
        { r: 1, c: 4, piece: 'bK' },
        { r: 2, c: 1, piece: 'rR' },
        { r: 3, c: 7, piece: 'rR' },
        { r: 9, c: 3, piece: 'rK' },
      ],
    },
    hintMove: { from: [3, 7], to: [1, 7] },
    getHintMove(board) {
      // 第一步完成后提示第二步
      if (board[1][7] === 'rR' && board[0][4] === 'bK' && board[2][1] === 'rR') {
        return { from: [2, 1], to: [0, 1] };
      }
      return { from: [3, 7], to: [1, 7] };
    },
    sampleMoves: [
      { from: [3, 7], to: [1, 7] },
      { from: [2, 1], to: [0, 1] },
    ],
    checkWin(state) {
      const used = state.redMoves ?? 2;
      return used <= 2 && getGameStatus(state.board, BLACK) === 'checkmate';
    },
    hint: '第一步把右侧下方的红「车」直上 2 格到黑将同一行将军（左边红车留着封住退路）；黑将被迫退到底线后，再用左侧红「车」冲到底线绝杀！',
    explain: '「双车错」就像两人交替爬楼梯：一辆红车稳稳封住一整行退路，另一辆红车向前一步将军把黑将逼到底线，接着两车交替封锁，无解绝杀！',
  }),

  makeLesson({
    id: 8,
    category: '经典杀法',
    shortTitle: '重炮绝杀',
    title: '第 8 关：经典杀法 · 重炮绝杀',
    goal: '前炮已经占据中线！快把第二门红炮也移到中路，摆出「重炮」阵型隔山轰击一招将死！',
    voiceKey: 'lesson_tactics',
    maxMoves: 1,
    setup: {
      turn: RED,
      pieces: [
        { r: 0, c: 3, piece: 'bR' },
        { r: 0, c: 4, piece: 'bK' },
        { r: 0, c: 5, piece: 'bR' },
        { r: 2, c: 4, piece: 'rC' },
        { r: 5, c: 1, piece: 'rC' },
        { r: 9, c: 4, piece: 'rK' },
      ],
    },
    hintMove: { from: [5, 1], to: [5, 4] },
    sampleMoves: [{ from: [5, 1], to: [5, 4] }],
    checkWin(state) {
      const used = state.redMoves ?? 1;
      return used <= 1 && getGameStatus(state.board, BLACK) === 'checkmate';
    },
    hint: '把左侧第 6 行的红「炮」向右平到中路，和前面的红「炮」叠成一条直线，后炮隔着前炮直接轰杀黑将！',
    explain: '「重炮绝杀」把两门炮叠在一条直线上：后炮借前炮当炮架直接将军，就算黑将往前走一格也依然被后炮隔着前炮打中，两旁又有己方棋子堵死，一招定乾坤！',
  }),
];
