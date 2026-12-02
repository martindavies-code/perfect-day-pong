// Pixel-art UI icons (12x12 bitmaps, Amiga / Mega Drive / Grandstand palette).
// Each icon is drawn as crisp SVG rects, so it scales without blurring.
// Palette keys: K ink, W white, Y gold, O orange, R red, D deep red, B blue,
// N navy blue, C cyan, G green, L light green, P pink, S slate, T teal.
const PAL = {
  K: '#232a31', W: '#f7f7f7', Y: '#d3d9df', O: '#ff7a6e', R: '#e22319', D: '#8f130c',
  B: '#1c95da', N: '#0081cc', C: '#9fe6ff', G: '#01ae42', L: '#6fe39a', P: '#ff9a90',
  S: '#8aa0c8', T: '#7fc4ee',
};
const ICONS = {
  check: [
    '............', '..........GG', '.........GLL', '........GLL.', 'GG.....GLL..', 'LLG...GLL...',
    '.LLG.GLL....', '..LLGLL.....', '...LLL......', '....LL......', '............', '............'],
  // Bono's blue wraparounds: blue frame, navy lenses, cyan glints.
  shades: [
    '............', '............', '.BBBBBBBBBB.', 'BNNNNBBNNNNB', 'BNCNNBBNNCNB', '.BNNNBBNNNB.',
    '..BBB..BBB..', '............', '............', '............', '............', '............'],
  crown: [
    '............', '..Y..YY..Y..', '..YY.YY.YY..', '..YYYYYYYY..', '..YYYYYYYY..', '..YRYYYYRY..',
    '..OOOOOOOO..', '............', '............', '............', '............', '............'],
  gem: [
    '............', '...CCCCCC...', '..CWCCCCBC..', '.CCCCCCCBBC.', '.BBBBBBBBBB.', '..NBBBBBBN..',
    '...NBBBBN...', '....NBBN....', '.....NN.....', '............', '............', '............'],
  split: [
    '............', '.....YY.....', '.....YY.....', '....YYYY....', '...YY..YY...', '..YY....YY..',
    '.YY......YY.', '.Y........Y.', '............', '............', '............', '............'],
  tv: [
    '...B....B...', '....B..B....', '.....BB.....', '.NNNNNNNNNN.', '.NCCCCCCCBN.', '.NCWCCCCCBN.',
    '.NCCCCCCCBN.', '.NCCCCCCCBN.', '.NBBBBBBBBN.', '.NNNNNNNNNN.', '..KK....KK..', '............'],
  bolt: [
    '.......YY...', '......YY....', '.....YY.....', '....YYY.....', '...YYYYYYY..', '.....YYYY...',
    '....YYY.....', '...YY.......', '..YY........', '..Y.........', '............', '............'],
  flame: [
    '.....R......', '....RR......', '....RRR..R..', '...RRORRRR..', '..RROOORRR..', '..RROYOORR..',
    '..ROYYYORR..', '..ROYWYYOR..', '...OYYYYO...', '....OOOO....', '............', '............'],
  bat_size: [
    '............', '...OOOOOO...', '..OYYYYYYO..', '.OYYYYYYYYO.', '.OYYYYYYYYO.', '..OYYYYYYO..',
    '...OOOOOO...', '.....OO.....', '.....OO.....', '.....DD.....', '............', '............'],
  bat_speed: [
    '............', '.WW..OOOOO..', '..W.OYYYYYO.', '.WW.OYYYYYO.', '....OYYYYYO.', '.WW..OOOOO..',
    '..W...OO....', '.WW...OO....', '......DD....', '............', '............', '............'],
  tempo: [
    '.....KK.....', '....KRRK....', '...KRRRRK...', '..KRRRRRRK..', '..KRRSRRRK..', '..KRRSRRRK..',
    '.KRRRSRRRRK.', '.KRRRSRRRRK.', '.KKKKKKKKKK.', '............', '............', '............'],
  extra_life: [
    '...B....B...', '....B..B....', '.NNNNNNNNNN.', '.NCCCYYCCCN.', '.NCCCYYCCCN.', '.NCYYYYYYCN.',
    '.NCYYYYYYCN.', '.NCCCYYCCCN.', '.NCCCYYCCCN.', '.NNNNNNNNNN.', '............', '............'],
  curve: [
    '............', '...WWWWW....', '.WWWWWWWWW..', 'WWW.....WWW.', 'WW.......WW.', '.........WW.',
    '........WWW.', '..W...WWWW..', '.WW...WW....', '.W....W.....', '............', '............'],
  sight: [
    '............', '............', '....WWWW....', '..WWWCCWWW..', '.WWWCCKCWWW.', 'WWWCCKKKCWWW'.slice(0, 12),
    '.WWWCCKCWWW.', '..WWWCCWWW..', '....WWWW....', '............', '............', '............'],
  again: [
    '............', '...GGGGG....', '..GLLLLLG...', '.GL.....GL..', '.GL.....LLG.', '.G.......GL.',
    '.G......GGGG', '.GL......LL.', '..GLL...LL..', '...GGLLLL...', '............', '............'],
  sticky: [
    '............', '..B......B..', '..B......B..', '..BB....BB..', '..CB....CB..', '..CBB..BBB..',
    '...CBBBBB...', '....BBBB....', '.....CC.....', '............', '............', '............'],
  coin: [
    '............', '....YYYY....', '...YWYYYO...', '..YWYOOYYO..', '..YYYOYYYO..', '..YYYOYYYO..',
    '..YYYOOYYO..', '...YYYYYO...', '....OOOO....', '............', '............', '............'],
  arrow_l: [
    '............', '............', '....C.......', '...CC.......', '..CCCCCCCC..', '.CCCCCCCCCC.',
    '..CCCCCCCC..', '...CC.......', '....C.......', '............', '............', '............'],
  arrow_r: [
    '............', '............', '.......C....', '.......CC...', '..CCCCCCCC..', '.CCCCCCCCCC.',
    '..CCCCCCCC..', '.......CC...', '.......C....', '............', '............', '............'],
  arrow_u: [
    '............', '.....CC.....', '....CCCC....', '...CCCCCC...', '..CCCCCCCC..', '....CCCC....',
    '....CCCC....', '....CCCC....', '....CCCC....', '............', '............', '............'],
  arrow_d: [
    '............', '....CCCC....', '....CCCC....', '....CCCC....', '....CCCC....', '..CCCCCCCC..',
    '...CCCCCC...', '....CCCC....', '.....CC.....', '............', '............', '............'],
  vol_on: [
    '............', '.....W......', '....WW..W...', '.WWWWW...W..', '.WWWWW.W.W..', '.WWWWW.W.W..',
    '.WWWWW...W..', '....WW..W...', '.....W......', '............', '............', '............'],
  vol_off: [
    '............', '.....W......', '....WW..R.R.', '.WWWWW...R..', '.WWWWW..R.R.', '.WWWWW......',
    '.WWWWW......', '....WW......', '.....W......', '............', '............', '............'],
  fullscreen: [
    '............', '.WWWW..WWWW.', '.W........W.', '.W........W.', '.W........W.', '............',
    '............', '.W........W.', '.W........W.', '.W........W.', '.WWWW..WWWW.', '............'],
  // A proper cog, not a list: eight teeth, a ring and a hollow hub.
  settings: [
    '.....WW.....', '.....WW.....', '..W..WW..W..', '..WWWWWWWW..', '.WWWWWWWWWW.', 'WWWWWKKWWWWW',
    'WWWWWKKWWWWW', '.WWWWWWWWWW.', '..WWWWWWWW..', '..W..WW..W..', '.....WW.....', '.....WW.....'],
  pause: [
    '............', '..WWW..WWW..', '..WWW..WWW..', '..WWW..WWW..', '..WWW..WWW..', '..WWW..WWW..',
    '..WWW..WWW..', '..WWW..WWW..', '..WWW..WWW..', '............', '............', '............'],
};

export function pixelIcon(name, cls = '') {
  const rows = ICONS[name];
  if (!rows) return '';
  let rects = '';
  rows.forEach((row, y) => {
    for (let x = 0; x < 12; x++) {
      const c = row[x];
      if (c && c !== '.' && c !== ' ' && PAL[c]) rects += `<rect x="${x}" y="${y}" width="1" height="1" fill="${PAL[c]}"/>`;
    }
  });
  return `<svg class="px-ico ${cls}" viewBox="0 0 12 12" shape-rendering="crispEdges" aria-hidden="true" focusable="false">${rects}</svg>`;
}

// Replaces <i data-px="name" class="..."> placeholders with the pixel icon,
// keeping the element's classes.
export function hydratePixelIcons(root = document) {
  root.querySelectorAll('[data-px]').forEach((el) => {
    const svg = pixelIcon(el.dataset.px, el.className);
    if (svg) el.outerHTML = svg;
  });
}
export const PIXEL_ICON_NAMES = Object.keys(ICONS);
