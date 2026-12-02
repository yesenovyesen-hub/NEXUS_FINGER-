import * as THREE from 'three';

// 64 ASCII glyphs ordered from sparse (dark/shadow) to dense (bright/highlight)
export const ASCII_GLYPHS =
  " .,:;~-+*=?!/\\|()[]{}<>^17crvxzsoae0235694ACEFHKNXSBDGMQRW#%$&@";

export interface AsciiAtlas {
  texture: THREE.CanvasTexture;
  cols: number;
  rows: number;
  count: number;
}

export function createAsciiAtlas(): AsciiAtlas {
  const cols = 8;
  const rows = 8;
  const cellSize = 128;
  const size = cols * cellSize; // 1024x1024

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (!ctx) {
    throw new Error('Failed to acquire 2D context for ASCII atlas');
  }

  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '600 84px "JetBrains Mono", "Cascadia Code", Consolas, monospace';

  const glyphs = ASCII_GLYPHS.slice(0, cols * rows);

  for (let i = 0; i < glyphs.length; i++) {
    const ch = glyphs[i];
    const col = i % cols;
    const row = Math.floor(i / cols);
    const cx = col * cellSize + cellSize * 0.5;
    const cy = row * cellSize + cellSize * 0.54;

    if (ch !== ' ') {
      // Subtle crisp stroke + fill for luminous readability at small sizes
      ctx.fillText(ch, cx, cy);
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.NoColorSpace;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.flipY = false;
  texture.needsUpdate = true;

  return {
    texture,
    cols,
    rows,
    count: glyphs.length,
  };
}
