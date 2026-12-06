// 错别字与「的地得」大侦探 (typo-detective) — 预生成中文语音映射表

export const VOICE_MAP = {
  welcome: 'audio/voice/welcome.mp3',
  ch1_intro: 'audio/voice/ch1_intro.mp3',
  ch2_intro: 'audio/voice/ch2_intro.mp3',
  ch3_intro: 'audio/voice/ch3_intro.mp3',
  rule_de1: 'audio/voice/rule_de1.mp3',
  rule_de2: 'audio/voice/rule_de2.mp3',
  rule_de3: 'audio/voice/rule_de3.mp3',
  catch_typo: 'audio/voice/catch_typo.mp3',
  case_3star: 'audio/voice/case_3star.mp3',
  case_clear: 'audio/voice/case_clear.mp3',
  mistake_saved: 'audio/voice/mistake_saved.mp3',
  blitz_start: 'audio/voice/blitz_start.mp3',
};

export const VOICE_SCRIPTS = [
  {
    key: 'welcome',
    text: '欢迎来到糊涂镇文字侦探局！我是福尔摩汪探长，拿起语法放大镜，一起出发破案吧！',
    note: '开场欢迎语',
  },
  {
    key: 'ch1_intro',
    text: '第一章，的地得魔法勋章案！看清横线后面的词，白勺的、土也地、双人得，千万别戴错啦！',
    note: '第一章介绍',
  },
  {
    key: 'ch2_intro',
    text: '第二章，街头错别字抓捕行动！先用放大镜揪出混在句子里的错字小妖，再换上正确的双胞胎汉字！',
    note: '第二章介绍',
  },
  {
    key: 'ch3_intro',
    text: '第三章，病句急诊室！先给生病的句子找准病因，再选对处方胶囊，让句子恢复健康吧！',
    note: '第三章介绍',
  },
  {
    key: 'rule_de1',
    text: '侦探口诀：名词前面白勺的！修饰人或事物的名称，就选白勺的！',
    note: '白勺的口诀',
  },
  {
    key: 'rule_de2',
    text: '侦探口诀：动词前面土也地！说明动作是怎么做的，就选土也地！',
    note: '土也地口诀',
  },
  {
    key: 'rule_de3',
    text: '侦探口诀：动词形容词后面补程度，就用双人得！比如跳得高、跑得快！',
    note: '双人得口诀',
  },
  {
    key: 'catch_typo',
    text: '哈哈，抓到你啦，狡猾的错字小妖！快看看部首提示，选出正确的字吧！',
    note: '抓获错别字提示',
  },
  {
    key: 'case_3star',
    text: '太神啦！零失误完美结案，授予你三枚金闪闪的探长勋章！',
    note: '三星结案祝贺',
  },
  {
    key: 'case_clear',
    text: '成功结案！糊涂镇又恢复整洁啦，准备迎接下一个案件吧！',
    note: '结案祝贺',
  },
  {
    key: 'mistake_saved',
    text: '别灰心！这道题已经收进错题证物箱啦，仔细看看口诀再试一次吧！',
    note: '错题入库鼓励',
  },
  {
    key: 'blitz_start',
    text: '六十秒闪电纠错挑战开始！眼疾手快抓错字，看看你能连破多少题！',
    note: '闪电挑战开场',
  },
];
