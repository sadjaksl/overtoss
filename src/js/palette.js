/**
 * 叠抛 OVERTOSS — 6 支情绪剑玉色系与全部 15 组两两叠印诗意混色词典
 */

export const KENDAMAS = [
  {
    id: 'coral',
    num: '01',
    name: '珊瑚粉橘',
    mood: '微暖 · 悸动',
    hex: '#F28E70',
    ballLight: '#FFC0A8',
    ballDark: '#DF6E4F',
    stemColor: '#D6B189',
    noteFreq: 261.63, // C4
    hsvTarget: { h: 14, s: 0.54, v: 0.95 },
    preferredShapes: ['puffedStar', 'softTicketRect', 'spikyBurst', 'organicCircle']
  },
  {
    id: 'butter',
    num: '02',
    name: '奶油鹅黄',
    mood: '松弛 · 轻盈',
    hex: '#F6DB74',
    ballLight: '#FFF0AD',
    ballDark: '#E1BD43',
    stemColor: '#D6B189',
    noteFreq: 293.66, // D4
    hsvTarget: { h: 48, s: 0.53, v: 0.96 },
    preferredShapes: ['organicCircle', 'puffedStar', 'uArch', 'softTriangle']
  },
  {
    id: 'mist',
    num: '03',
    name: '雾蓝海盐',
    mood: '抽离 · 静谧',
    hex: '#89C2D6',
    ballLight: '#BDE2EE',
    ballDark: '#62A3BA',
    stemColor: '#D6B189',
    noteFreq: 329.63, // E4
    hsvTarget: { h: 196, s: 0.36, v: 0.84 },
    preferredShapes: ['softTriangle', 'wavyRibbon', 'organicCircle', 'puffedStar']
  },
  {
    id: 'mint',
    num: '04',
    name: '嫩芽薄荷',
    mood: '生长 · 呼吸',
    hex: '#B1DE91',
    ballLight: '#D8F2C4',
    ballDark: '#87BF63',
    stemColor: '#D6B189',
    noteFreq: 392.0, // G4
    hsvTarget: { h: 95, s: 0.35, v: 0.87 },
    preferredShapes: ['uArch', 'softTriangle', 'organicCircle', 'wavyRibbon']
  },
  {
    id: 'wisteria',
    num: '05',
    name: '紫藤微风',
    mood: '温柔 · 梦游',
    hex: '#A99EDD',
    ballLight: '#D5CEFA',
    ballDark: '#8577C4',
    stemColor: '#D6B189',
    noteFreq: 440.0, // A4
    hsvTarget: { h: 251, s: 0.28, v: 0.87 },
    preferredShapes: ['organicCircle', 'wavyRibbon', 'puffedStar', 'uArch']
  },
  {
    id: 'berry',
    num: '06',
    name: '莓果粉红',
    mood: '热烈 · 心动',
    hex: '#F3759C',
    ballLight: '#FFB0C9',
    ballDark: '#DB4F7A',
    stemColor: '#D6B189',
    noteFreq: 523.25, // C5
    hsvTarget: { h: 341, s: 0.52, v: 0.95 },
    preferredShapes: ['organicCircle', 'spikyBurst', 'softTicketRect', 'puffedStar']
  }
];

export const KENDAMA_MAP = Object.fromEntries(KENDAMAS.map((k) => [k.id, k]));

export function hexToRgb(hex) {
  const clean = hex.replace('#', '');
  const full = clean.length === 3
    ? clean.split('').map((c) => c + c).join('')
    : clean;
  const num = parseInt(full, 16);
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255
  };
}

export function rgbToHex({ r, g, b }) {
  const toHex = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
}

/**
 * 真实正片叠底（Multiply）混色计算，轻微模拟棉纸透底亮度
 */
export function multiplyHex(hexA, hexB, lift = 0.04) {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  const mix = (c1, c2) => {
    const raw = (c1 * c2) / 255;
    return raw + (255 - raw) * lift;
  };
  return rgbToHex({
    r: mix(a.r, b.r),
    g: mix(a.g, b.g),
    b: mix(a.b, b.b)
  });
}

export function makePairKey(idA, idB) {
  return [idA, idB].sort().join('+');
}

const RAW_MIX_RECIPES = [
  { pair: ['wisteria', 'mist'], name: '星夜靛蓝', mood: '深呼吸', swatch: '#5E79B8' },
  { pair: ['coral', 'butter'], name: '蜜桃日落', mood: '暖融融', swatch: '#EA813D' },
  { pair: ['coral', 'mist'], name: '浮木可可', mood: '沉静', swatch: '#8D7265' },
  { pair: ['coral', 'mint'], name: '焦糖苔原', mood: '慢生长', swatch: '#AE824B' },
  { pair: ['coral', 'wisteria'], name: '晚霞砖红', mood: '拥抱', swatch: '#A65F6B' },
  { pair: ['coral', 'berry'], name: '朱砂心动', mood: '炙热', swatch: '#E84A52' },
  { pair: ['butter', 'mist'], name: '青苹果风', mood: '轻快', swatch: '#86AA66' },
  { pair: ['butter', 'mint'], name: '青柠草坪', mood: '舒展', swatch: '#B0C24A' },
  { pair: ['butter', 'wisteria'], name: '燕麦奶咖', mood: '放空', swatch: '#A68D6A' },
  { pair: ['butter', 'berry'], name: '柿子汽水', mood: '冒泡', swatch: '#EC6A4E' },
  { pair: ['mist', 'mint'], name: '松影青岚', mood: '澄澈', swatch: '#62A87E' },
  { pair: ['mist', 'berry'], name: '葡萄雾霭', mood: '微醺', swatch: '#875D89' },
  { pair: ['mint', 'wisteria'], name: '鼠尾草雾', mood: '疗愈', swatch: '#788E81' },
  { pair: ['mint', 'berry'], name: '无花果茶', mood: '柔和', swatch: '#AE695E' },
  { pair: ['wisteria', 'berry'], name: '梅子暮色', mood: '偏爱', swatch: '#A44F8C' }
];

export const MIX_RECIPES = Object.fromEntries(
  RAW_MIX_RECIPES.map((entry) => [makePairKey(entry.pair[0], entry.pair[1]), entry])
);

/**
 * 查询两支剑玉的叠印配方（对称支持 A+B 与 B+A）
 */
export function getMixRecipe(idA, idB) {
  if (!idA || !idB || idA === idB) return null;
  const kA = KENDAMA_MAP[idA];
  const kB = KENDAMA_MAP[idB];
  if (!kA || !kB) return null;

  const key = makePairKey(idA, idB);
  const found = MIX_RECIPES[key];
  if (!found) return null;

  return {
    key,
    fromA: kA,
    fromB: kB,
    name: found.name,
    mood: found.mood,
    swatch: found.swatch || multiplyHex(kA.hex, kB.hex),
    label: `${found.name} · ${found.mood}`
  };
}

export function getAllMixRecipes() {
  return RAW_MIX_RECIPES.map((r) => getMixRecipe(r.pair[0], r.pair[1]));
}
