import type { BossKey } from './config';
import { blank, tex, type Tex } from './gfx';

const tau = Math.PI * 2;

/** POWER 5 has its own airframe. Each row runs from the spine to the right tip. */
export function evolvedFighter(): Tex {
  const palette: Record<string, string> = {
    '#': '#10121f', n: '#17204d', b: '#2546bb', l: '#729bff',
    s: '#909ab7', w: '#f3f6ff', r: '#d62e42', g: '#ffc338',
    t: '#0291dc', c: '#6df5ff',
  };
  const rows = [
    '#',
    'g#',
    'wg#',
    'wg#........#',
    'wwg#.......g#',
    'wws#......#w#',
    '##ws#.....#r#',
    'cb#w#..#..#r#',
    'lc#wg##g#.#ws#',
    'lc#wg#ss##swg#',
    'ctb#gswwgswws#',
    'ctb#gswwwwrrs##',
    'btb#g#ggsrrwwg#',
    'bb#w#lbb#swwwsg#',
    'n#wg#lbbs#ssssg#',
    '#wwg#lbbs#nnnnn#',
    'wwsg#bnnn#..###',
    'wsgs#gggg#####',
    'wsgs#lbbb#swgs#',
    'wsgs#llbb#wwrrs#',
    'wwss#lbbn#wrrws#',
    'ws#g#bbbn#rrwws#',
    'ws#g#bbbn#wwss##',
    'ss#n#gggg#ss##',
    'gg#n#ssss###',
    '##..#nnnn#',
    '....#tctb#',
    '.....####',
  ];
  const { canvas, ctx } = blank(64, rows.length * 2);
  rows.forEach((row, y) => {
    [...row].forEach((pixel, x) => {
      if (pixel === '.') return;
      ctx.fillStyle = palette[pixel];
      ctx.fillRect(32 + x * 2, y * 2, 2, 2);
      ctx.fillRect(30 - x * 2, y * 2, 2, 2);
      if ('#ctn'.includes(pixel) || (x < 3 && y < 16)) return;
      // One-pixel highlights and shadows at panel boundaries.
      for (const left of [32 + x * 2, 30 - x * 2]) {
        if (rows[y - 1]?.[x] !== pixel) {
          ctx.fillStyle = pixel === 'b' ? '#5375eb' : pixel === 'g' ? '#fff39d' : palette[pixel];
          ctx.fillRect(left, y * 2, 2, 1);
        }
        if (rows[y + 1]?.[x] !== pixel) {
          ctx.fillStyle = pixel === 'g' ? '#b47212' : pixel === 'w' ? '#c7cfe2' :
            pixel === 'r' ? '#901332' : pixel === 's' ? '#505675' : '#1b328c';
          ctx.fillRect(left, y * 2 + 1, 2, 1);
        }
      }
    });
  });
  return tex(canvas);
}

// Keep the original pickup footprint while the coin turns edge-on.
export function coinFrames(): Tex[] {
  return [8, 7, 5, 2, 1, 3, 6, 8].map((radius, i) => {
    const { canvas, ctx } = blank(20, 32);
    const oval = (x: number, y: number, w: number, h: number, color: string) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.ellipse(x,y,w,h,0,0,tau);
      ctx.fill();
    };
    oval(10,16,radius+2,11,'#401d0c');
    oval(10,16,radius+1,10,'#bb580b');
    const x = i < 4 ? 9 : 11;
    oval(x,15,radius,9,'#ffdf49');
    if (radius >= 5) {
      oval(x,15,radius-1,7,'#ed8d12');
      ctx.fillStyle = '#fff4a8';
      ctx.beginPath();
      for (let k=0; k<10; k++) {
        const a=k*tau/10, r=k%2 ? 0.38 : 0.83;
        ctx.lineTo(x+Math.sin(a)*r*(radius-1),15-Math.cos(a)*r*7);
      }
      ctx.fill();
    }
    ctx.fillStyle = '#fffbe2';
    ctx.fillRect(x-Math.round(radius/2),8,2,3);
    return tex(canvas);
  });
}

// The two original propeller pods are part of the hull. One texture gives
// the entire assembly a single collision mask, movement path and health pool.
export const POD_OFFSET = 44;
export function dreadnoughtFrame(hull: Tex, pod: Tex): Tex {
  const width = 2 * POD_OFFSET + pod.w;
  const { canvas, ctx } = blank(width, hull.h);
  const cx = width / 2, cy = Math.floor(hull.h / 2);
  for (const dy of [-15, 4]) {
    ctx.fillStyle = '#14151a';
    ctx.fillRect(cx - POD_OFFSET, cy + dy, 2 * POD_OFFSET, 10);
    ctx.fillStyle = '#767277';
    ctx.fillRect(cx - POD_OFFSET, cy + dy + 2, 2 * POD_OFFSET, 5);
    ctx.fillStyle = '#b79e75';
    ctx.fillRect(cx - POD_OFFSET, cy + dy + 2, 2 * POD_OFFSET, 1);
  }
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.translate(cx + side * POD_OFFSET, cy);
    ctx.scale(side, 1);
    ctx.drawImage(pod.canvas, -pod.w / 2, -Math.floor(pod.h / 2));
    ctx.restore();
  }
  ctx.drawImage(hull.canvas, cx - hull.w / 2, 0);
  return tex(canvas);
}

// Build each animation once, so gameplay only changes the current frame.
export function bossFrames(key: BossKey, base: Tex): Tex[] {
  return Array.from({length: 8}, (_, i) => {
    const { canvas, ctx: c } = blank(base.w, base.h);
    c.drawImage(base.canvas, 0, 0);
    const phase = tau * i / 8;
    const pulse = (1 - Math.cos(phase)) / 2;
    const disk = (x: number, y: number, r: number, color: string) => {
      c.fillStyle = color;
      c.beginPath();
      c.arc(x, y, r, 0, tau);
      c.fill();
    };
    function glow(x: number, y: number, size: number, color: string) {
      const r = size * (0.65 + pulse * 0.45);
      const gradient = c.createRadialGradient(x,y,0,x,y,r);
      gradient.addColorStop(0, '#fffde8');
      gradient.addColorStop(0.3, color);
      gradient.addColorStop(1, color + '00');
      c.fillStyle = gradient;
      c.fillRect(x-r, y-r, 2*r, 2*r);
    }
    function turbine(x: number, y: number, r: number, direction: number) {
      c.save();
      c.translate(x, y);
      disk(0,0,r,'#10121e');
      c.rotate(direction * phase / 6);
      for (let k = 0; k < 6; k++) {
        c.rotate(tau/6);
        c.fillStyle = k % 2 ? '#8292aa' : '#405575';
        c.beginPath();
        c.moveTo(0,0); c.lineTo(r-1,0); c.lineTo(r*0.66,r*0.51); c.fill();
      }
      disk(0,0,r*0.35,'#101622');
      glow(0,0,r*0.5,'#7eefff');
      c.restore();
    }
    switch (key) {
      case 'rotor':
        for (const [x, direction] of [[85,1],[306,-1]]) {
          c.save();
          c.translate(x,62);
          // Bearing, shroud and separately rotating blades over the fixed supports.
          c.scale(1,0.67);
          disk(0,0,94,'#221919');
          disk(0,0,91,'#b99460');
          disk(0,0,87,'#59412b');
          disk(0,0,83,'#13151b');
          for (let k=0;k<32;k++) {
            c.rotate(tau/32);
            c.fillStyle=k%2 ? '#323137' : '#4a4646';
            c.fillRect(28,-3,53,6);
            if (k%2===0) disk(89,0,2,'#382d26');
          }
          disk(0,0,52,'#181820');
          disk(0,0,48,'#3b3636');
          disk(0,0,44,'#1c1c22');
          for (let k=0;k<8;k++) {
            c.rotate(tau/8);
            c.fillStyle='#92633b'; c.fillRect(26,-4,15,8);
            c.fillStyle='#fcb454'; c.fillRect(30,-2,9,4);
          }
          c.rotate(direction * phase / 4);
          for (let blade=0; blade<4; blade++) {
            c.rotate(Math.PI/2);
            c.fillStyle='#0f1016'; c.fillRect(8,-13,77,26);
            c.fillStyle='#5a606b'; c.fillRect(8,-10,75,20);
            c.fillStyle='#989ba0'; c.fillRect(10,-9,62,4);
            c.fillStyle='#33343d'; c.fillRect(10,4,62,5);
            c.fillStyle='#ffc458'; c.fillRect(73,-10,10,20);
          }
          disk(0,0,18,'#24222a'); disk(0,0,12,'#908474'); disk(0,0,6,'#493c30');
          c.restore();
        }
        glow(196,139,27,'#ff6817');
        break;
      case 'manta':
        for (const side of [-1,1]) {
          for (let j=0; j<8; j++) {
            const x=206+side*(56+j*16);
            const y=123-j*6;
            const strength=(i-j+8)%8;
            glow(x,y,strength===0 ? 21 : strength===1 ? 13 : 5,'#35fffa');
          }
          turbine(206+side*24,78,10,side);
        }
        break;
      case 'eclipse':
        // Moving shutters reveal the central eye.
        c.save();
        c.translate(203,159); c.scale(0.48,1);
        disk(0,0,37,'#f49125');
        disk(0,0,30,'#ffec62');
        c.save(); c.scale(0.28+pulse*0.32,1);
        disk(0,0,28,'#290d3e'); c.restore();
        glow(0,-6,12,'#ff71ab'); c.restore();
        for (const side of [-1,1]) glow(200+side*(140+16*pulse),110+25*pulse,25,'#ff5dbb');
        break;
      case 'blizzard':
        for (const [x,y] of [[95,205],[150,212],[268,212],[320,205]]) {
          turbine(x,y,15,x<207?1:-1);
        }
        break;
      case 'furnace':
        for (const x of [125,298]) {
          for (let k=0;k<4;k++) {
            const height=5+Math.round(10*(1+Math.cos(phase+1.5*k)));
            c.fillStyle='#ff6417'; c.fillRect(x-13+7*k,184-height,5,height);
            c.fillStyle='#fff487'; c.fillRect(x-13+7*k,184-height,5,4);
          }
        }
        glow(212,114,47,'#ff9e1b');
        break;
      case 'phoenix':
        for (const side of [-1,1]) {
          // Articulated gold feathers open out in a travelling wave.
          for (let k=0;k<5;k++) {
            c.save();
            c.translate(215+side*(89+k*19),158-k*16);
            c.scale(side,1);
            c.rotate(-0.42+0.22*Math.sin(phase-0.7*k));
            c.fillStyle='#6d3616'; c.strokeStyle='#2d1620'; c.lineWidth=2;
            c.beginPath(); c.moveTo(0,0); c.lineTo(44,-6); c.lineTo(28,7); c.lineTo(0,9);
            c.closePath(); c.fill(); c.stroke();
            c.fillStyle='#ffc34b'; c.beginPath(); c.moveTo(1,1); c.lineTo(41,-5); c.lineTo(14,5); c.fill();
            c.restore();
          }
          glow(217+side*97,167,15,'#ff3224');
        }
        glow(218,144+20*Math.sin(phase),26,'#ff2b27');
        break;
    }
    return tex(canvas);
  });
}

export type Ammo = 'bolt' | 'lance' | 'wave' | 'burst';
export type Hazard = 'shard' | 'blade' | 'ember';

// Pixel art is drawn at game resolution. Friendly shots point up, hazards right.
export function projectiles() {
  const shape = (w: number,h: number, palette: string[], points: number[][]) => {
    const {canvas,ctx} = blank(w,h);
    for (let i=0;i<points.length;i++) {
      const path=points[i];
      ctx.beginPath(); ctx.moveTo(path[0],path[1]);
      for(let j=2;j<path.length;j+=2) ctx.lineTo(path[j],path[j+1]);
      ctx.closePath();
      ctx.fillStyle=palette[i]; ctx.fill();
      if(i===0){ctx.strokeStyle='#241135';ctx.lineWidth=1.5;ctx.stroke();}
    }
    return tex(canvas);
  };
  return {
    lance: shape(10,31,['#18dcff','#ffffff'],[[5,1,9,13,6,30,4,30,1,13],[5,4,7,13,5,25,3,13]]),
    wave: shape(14,17,['#a26cff','#f7f2ff'],[[7,1,13,9,10,16,7,12,4,16,1,9],[7,4,10,10,7,8,4,10]]),
    burst: shape(17,18,['#ff8d19','#fff685','#ffffff'],[[8,1,16,8,13,16,4,16,1,8],[8,3,14,9,8,15,3,9],[8,5,11,9,8,12,6,9]]),
    shard: shape(22,12,['#e42877','#fff8b7'],[[1,6,10,1,21,6,10,11],[5,6,10,3,18,6,10,9]]),
    blade: shape(15,25,['#ff2666','#fff2bf'],[[1,1,10,5,14,12,10,20,1,24,7,12],[5,5,12,12,5,20,9,12]]),
    ember: shape(18,18,['#ff3542','#ffb13a','#ffffff'],[[1,4,9,1,17,5,17,13,9,17,1,13],[3,6,9,3,15,6,15,12,9,15,3,12],[6,7,12,7,12,11,6,11]]),
  };
}
