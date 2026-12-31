/**
 * 叠抛 OVERTOSS V2 — 4 把原木剑玉主色 + 3 扩展惊喜色 + 叠色诗意配方 + 4 种手工版画暗纹
 * 完整承袭「重叠demo」色彩美学与 9 种手绘有机形态库
 */

export const KENDAMA_PALETTES = [
  {
    id: 'coral',
    slot: 0,
    num: '01',
    name: '珊瑚粉橘',
    en: 'Coral Apricot',
    mood: '微暖 · 悸动',
    solid: '#FF7262',
    stops: ['#FF5D8F', '#FF8B3D', '#FFAF47'],
    pvcBg: 'linear-gradient(145deg, rgba(255,93,143,0.72), rgba(255,147,68,0.74))',
    hsvDefault: { h: 8, s: 0.65, v: 0.85 },
    preferredShapes: ['softRect', 'sunburst', 'circle']
  },
  {
    id: 'yellow',
    slot: 1,
    num: '02',
    name: '奶油鹅黄',
    en: 'Butter Sun',
    mood: '松弛 · 轻盈',
    solid: '#E9CF38',
    stops: ['#F5DC3C', '#DFC628', '#C8BE39'],
    pvcBg: 'linear-gradient(145deg, rgba(245,220,60,0.76), rgba(206,192,48,0.72))',
    hsvDefault: { h: 52, s: 0.62, v: 0.88 },
    preferredShapes: ['softSquare', 'sunburst', 'circle']
  },
  {
    id: 'blue',
    slot: 2,
    num: '03',
    name: '雾蓝海盐',
    en: 'Misty Cobalt',
    mood: '抽离 · 静谧',
    solid: '#3886C6',
    stops: ['#2A62BE', '#3694C9', '#74C7C9'],
    pvcBg: 'linear-gradient(145deg, rgba(42,98,190,0.72), rgba(100,192,201,0.74))',
    hsvDefault: { h: 205, s: 0.62, v: 0.78 },
    preferredShapes: ['amoeba', 'softTriangle', 'waveRibbon']
  },
  {
    id: 'mint',
    slot: 3,
    num: '04',
    name: '嫩芽薄荷',
    en: 'Sage Sprout',
    mood: '生长 · 呼吸',
    solid: '#74C59E',
    stops: ['#67C2A2', '#8DD197', '#B8DF8E'],
    pvcBg: 'linear-gradient(145deg, rgba(103,194,162,0.72), rgba(176,220,140,0.74))',
    hsvDefault: { h: 145, s: 0.45, v: 0.78 },
    preferredShapes: ['hillCluster', 'amoeba', 'uArch']
  }
];

export const BONUS_PALETTES = [
  {
    id: 'lavender',
    slot: -1,
    num: 'EX',
    name: '紫藤微风',
    en: 'Lilac Drift',
    mood: '轻梦 · 漫游',
    solid: '#9A8CE2',
    stops: ['#8576DA', '#B69CE8', '#E6B8E5'],
    pvcBg: 'linear-gradient(145deg, rgba(133,118,218,0.70), rgba(226,180,228,0.72))',
    preferredShapes: ['uArch', 'waveRibbon', 'sunburst']
  },
  {
    id: 'berry',
    slot: -1,
    num: 'EX',
    name: '莓果桃粉',
    en: 'Berry Rose',
    mood: '雀跃 · 甜意',
    solid: '#FF529B',
    stops: ['#FF4298', '#FF6B8A', '#FF957A'],
    pvcBg: 'linear-gradient(145deg, rgba(255,66,152,0.72), rgba(255,144,122,0.72))',
    preferredShapes: ['circle', 'hillCluster', 'softRect']
  },
  {
    id: 'persimmon',
    slot: -1,
    num: 'EX',
    name: '柿陶暖砂',
    en: 'Persimmon Sand',
    mood: '温厚 · 余韵',
    solid: '#F06B46',
    stops: ['#F25F38', '#E88B5D', '#C8BA96'],
    pvcBg: 'linear-gradient(145deg, rgba(242,95,56,0.74), rgba(206,182,140,0.72))',
    preferredShapes: ['circle', 'sunburst', 'softSquare']
  }
];

export const ALL_PALETTES = [...KENDAMA_PALETTES, ...BONUS_PALETTES];

export const OVERLAP_RECIPES = {
  'coral+yellow': { name: '焦糖杏橘', mood: '余温 Afterglow', color: '#E07424' },
  'blue+yellow': { name: '苔藓草绿', mood: '放空 Meadow', color: '#3D8E62' },
  'blue+coral': { name: '烟熏梅紫', mood: '黄昏 Dusk', color: '#7B4A8B' },
  'mint+yellow': { name: '嫩芽抹茶', mood: '微风 Sprout', color: '#8DB546' },
  'blue+mint': { name: '深海松青', mood: '沉潜 Deep Tide', color: '#277B8B' },
  'coral+mint': { name: '陶土暖褐', mood: '落木 Earth', color: '#B87556' },
  'lavender+yellow': { name: '麦芽浅褐', mood: '午后 Amber', color: '#A78B63' },
  'blue+lavender': { name: '星夜靛蓝', mood: '深呼吸 Midnight', color: '#3A4E9E' },
  'coral+lavender': { name: '浆果玫瑰', mood: '微醺 Velvet', color: '#B44B86' },
  'berry+yellow': { name: '蜜桃暖橙', mood: '初晴 Peach', color: '#EB6A3A' },
  'berry+blue': { name: '葡萄微紫', mood: '梦境 Plum', color: '#6A3E8F' },
  'berry+mint': { name: '复古豆沙', mood: '轻柔 Mauve', color: '#9E6E7E' },
  'blue+persimmon': { name: '暮色灰青', mood: '潮汐 Slate', color: '#556878' },
  'persimmon+yellow': { name: '金秋琥珀', mood: '暖阳 Ochre', color: '#D48426' },
  'berry+coral': { name: '绯红蜜柚', mood: '热烈 Sunset', color: '#E6466A' },
  'berry+lavender': { name: '丁香莓露', mood: '微甜 Berry Mist', color: '#A854B8' },
  'berry+persimmon': { name: '石榴赤陶', mood: '浓烈 Garnet', color: '#D6484E' },
  'coral+persimmon': { name: '丹砂晚霞', mood: '炽暖 Vermilion', color: '#E2593B' },
  'lavender+mint': { name: '薄雾青瓷', mood: '清透 Celadon', color: '#688EAE' },
  'lavender+persimmon': { name: '暮紫琥珀', mood: '柔光 Plum Dusk', color: '#9E648E' },
  'mint+persimmon': { name: '橄榄暖陶', mood: '林间 Moss Clay', color: '#8F8456' }
};

export function getOverlapRecipe(palA, palB) {
  if (!palA || !palB) {
    return { name: '偶遇叠色', mood: '新色诞生 Blend', color: '#6E738E' };
  }
  if (palA.id === palB.id) {
    return { name: `双倍${palA.name}`, mood: '浓度加倍 Deepen', color: palA.solid };
  }
  const key = [palA.id, palB.id].sort().join('+');
  if (OVERLAP_RECIPES[key]) return OVERLAP_RECIPES[key];
  return { name: '偶遇叠色', mood: '新色诞生 Blend', color: '#6E738E' };
}

export const EASTER_PATTERNS = [
  { id: 'crosshatch', name: '手绘交叉排线', en: 'Cross-Hatch', icon: '▦' },
  { id: 'starburst', name: '微光小星芒', en: 'Starburst', icon: '✦' },
  { id: 'ripples', name: '柔和水波涟漪', en: 'Soft Ripples', icon: '◎' },
  { id: 'weave', name: '棉麻叶脉织纹', en: 'Linen Weave', icon: '⌘' }
];

export const ALL_SHAPES = [
  'amoeba',
  'sunburst',
  'softSquare',
  'softRect',
  'circle',
  'softTriangle',
  'uArch',
  'waveRibbon',
  'hillCluster'
];

export const REST_EXPRESSIONS = [
  'happy',
  'cheeky',
  'squiggle',
  'curious',
  'chill',
  'shy',
  'frownCute'
];

/**
 * 抛球时自动避开当前剑玉底色，从 4 主色 + 3 扩展惊喜色中抽取不同色块
 */
export function pickRandomThrowPalette(avoidPaletteId, rngFn = Math.random) {
  const candidates = ALL_PALETTES.filter((p) => p.id !== avoidPaletteId);
  return candidates[Math.floor(rngFn() * candidates.length)] || ALL_PALETTES[0];
}

export function pickRandomShapeType(pal, rngFn = Math.random) {
  if (rngFn() < 0.55 && pal && Array.isArray(pal.preferredShapes) && pal.preferredShapes.length > 0) {
    return pal.preferredShapes[Math.floor(rngFn() * pal.preferredShapes.length)];
  }
  return ALL_SHAPES[Math.floor(rngFn() * ALL_SHAPES.length)];
}
