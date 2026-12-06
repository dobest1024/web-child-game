// 自然拼读小火车 (phonics-train) - 双语神经网络语音资源映射表
// 中文引导配音：zh-CN-XiaoyiNeural（8 条）
// 美式英语单词标准发音：en-US-AnaNeural（48 个核心拼读词）

export const VOICE_MAP = {
  welcome: 'audio/voice/welcome.mp3',
  world1: 'audio/voice/world1.mp3',
  world2: 'audio/voice/world2.mp3',
  world3: 'audio/voice/world3.mp3',
  world4: 'audio/voice/world4.mp3',
  win_station: 'audio/voice/win_station.mp3',
  alien_word: 'audio/voice/alien_word.mp3',
  retry: 'audio/voice/retry.mp3',
};

export const VOICE_SCRIPTS = [
  {
    key: 'welcome',
    text: '欢迎登上自然拼读彩虹小火车！先点点车厢听音素，再推动滑杆合体发车吧！',
    note: '进入游戏欢迎引导',
  },
  {
    key: 'world1',
    text: '第一站，短元音大家族！车头辅音加短元音再加车尾，咔嚓一下拼出单词！',
    note: '第1世界：短元音 CVC 介绍',
  },
  {
    key: 'world2',
    text: '第二站，双辅音好朋友！两个辅音肩并肩，听清它们合体发出的声音哦！',
    note: '第2世界：双辅音组合介绍',
  },
  {
    key: 'world3',
    text: '第三站，魔法静音e！句尾小e静悄悄不说话，却能让前面的元音读出字母本音！',
    note: '第3世界：魔法静音 e 介绍',
  },
  {
    key: 'world4',
    text: '第四站，元音组合双人舞！两个元音手拉手，一起唱出响亮的长元音！',
    note: '第4世界：元音字母组合介绍',
  },
  {
    key: 'win_station',
    text: '呜呜——太棒啦！这一站的小火车全部准点发车，快收下闪亮的大星星！',
    note: '车站通关欢呼',
  },
  {
    key: 'alien_word',
    text: '哈哈，转出了搞笑外星词！虽然地球词典里没有它，但你能拼读出来就超厉害！',
    note: '摩天轮外星假词趣味反馈',
  },
  {
    key: 'retry',
    text: '噗嗤，有一节车厢没对上号哦！再听听单词发音，换一节车厢试试看！',
    note: '拼错车厢温和鼓励',
  },
];

export const CORE_WORD_LIST = [
  // World 1: Short Vowels CVC (12)
  'cat', 'hat', 'map', 'fan',
  'pig', 'big', 'fin', 'ship',
  'dog', 'hop', 'bug', 'sun',
  // World 2: Digraphs & Blends (12)
  'fish', 'shop', 'chip', 'bath',
  'star', 'stop', 'spin', 'frog',
  'duck', 'sock', 'king', 'sing',
  // World 3: Magic-e Long Vowels (12)
  'cape', 'cake', 'kite', 'bike',
  'hope', 'nose', 'cube', 'cute',
  'cane', 'pine', 'note', 'tube',
  // World 4: Vowel Teams (12)
  'rain', 'train', 'tail', 'play',
  'bee', 'tree', 'sea', 'read',
  'boat', 'moon', 'book', 'snow',
];

export const WORD_AUDIO_MAP = Object.fromEntries(
  CORE_WORD_LIST.map((w) => [w, `audio/words/${w}.mp3`]),
);
