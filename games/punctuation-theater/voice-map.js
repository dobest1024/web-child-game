// 标点小剧场 (punctuation-theater) - 预生成的 Gemini TTS 中文配音映射

export const VOICE_MAP = {
  "welcome": "audio/voice/welcome.mp3",
  "ch1": "audio/voice/ch1.mp3",
  "ch2": "audio/voice/ch2.mp3",
  "ch3": "audio/voice/ch3.mp3",
  "ch4": "audio/voice/ch4.mp3",
  "rhyme_end": "audio/voice/rhyme_end.mp3",
  "rhyme_pause": "audio/voice/rhyme_pause.mp3",
  "rhyme_quote": "audio/voice/rhyme_quote.mp3",
  "win_3star": "audio/voice/win_3star.mp3",
  "win_good": "audio/voice/win_good.mp3",
  "comic_alt": "audio/voice/comic_alt.mp3",
  "retry": "audio/voice/retry.mp3"
};

export const VOICE_SCRIPTS = [
  {
    "key": "welcome",
    "text": "欢迎来到标点小剧场！选好标点放进句子里，看看小演员会演出什么表情吧！",
    "note": "开场欢迎语"
  },
  {
    "key": "ch1",
    "text": "第一篇章，句尾三兄弟！句号平静、问号发问、感叹号惊喜，换个标点表情立刻变！",
    "note": "第一章介绍"
  },
  {
    "key": "ch2",
    "text": "第二篇章，句中节奏师！逗号停一拍，顿号停得短，分号分两半，省略号意犹未尽！",
    "note": "第二章介绍"
  },
  {
    "key": "ch3",
    "text": "第三篇章，对话魔法屋！看清提示语在前、在后还是在中间，冒号引号再也不丢分！",
    "note": "第三章介绍"
  },
  {
    "key": "ch4",
    "text": "第四篇章，标点变身秀！一字不改，换几个标点，故事结局就会大逆转哦！",
    "note": "第四章介绍"
  },
  {
    "key": "rhyme_end",
    "text": "记住小口诀：陈述句尾画圆圈，疑问发问小耳朵，惊喜赞叹感叹号！",
    "note": "句尾标点口诀"
  },
  {
    "key": "rhyme_pause",
    "text": "句中停顿小口诀：并列词语用顿号，分句停顿用逗号，两半对比用分号！",
    "note": "句中停顿口诀"
  },
  {
    "key": "rhyme_quote",
    "text": "对话标点小口诀：提示在前用冒号，提示在后用句号，提示在中间只用逗号！",
    "note": "对话标点口诀"
  },
  {
    "key": "win_3star",
    "text": "太精彩啦！全场掌声雷动，你拿到了三颗大星星，真棒！",
    "note": "三星通关祝贺"
  },
  {
    "key": "win_good",
    "text": "演出成功！标点放得准准的，继续挑战下一幕好戏吧！",
    "note": "通关祝贺"
  },
  {
    "key": "comic_alt",
    "text": "哈哈，演出了搞笑彩蛋！听听意思是不是变样啦，换个标点再试试吧！",
    "note": "触发搞笑分支提示"
  },
  {
    "key": "retry",
    "text": "差一点点哦，仔细读一读句子语气，或者点开语法小口诀看看提示吧！",
    "note": "错题鼓励提示"
  }
];
