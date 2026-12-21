import * as THREE from 'three';

/** Procedural default print in ivory and sapphire. */
export function createDefaultPrintTexture(): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d')!;

  const gradient = context.createLinearGradient(0, 0, size, size);
  gradient.addColorStop(0, '#f3ead8');
  gradient.addColorStop(0.45, '#e2d1b3');
  gradient.addColorStop(1, '#c8b28e');
  context.fillStyle = gradient;
  context.fillRect(0, 0, size, size);

  for (const [inset, width, color] of [[42, 14, '#1e3a5f'], [62, 4, '#b45309']] as const) {
    context.strokeStyle = color;
    context.lineWidth = width;
    context.strokeRect(inset, inset, size - inset * 2, size - inset * 2);
  }

  context.lineWidth = 5;
  for (let i = 0; i < 6; i++) {
    context.beginPath();
    for (let x = 80; x <= 944; x += 16) {
      context.lineTo(x, 180 + i * 130 + Math.sin(x * 0.012 + i * 0.9) * 34);
    }
    context.strokeStyle = i % 2 === 0 ? 'rgba(30, 58, 95, 0.32)' : 'rgba(180, 83, 9, 0.26)';
    context.stroke();
  }

  const medallions = [[260, 260], [764, 260], [512, 512], [260, 764], [764, 764]] as const;
  medallions.forEach(([x, y], index) => {
    context.save();
    context.translate(x, y);
    context.fillStyle = index === 2 ? 'rgba(15, 118, 110, 0.34)' : 'rgba(30, 58, 95, 0.28)';
    for (let petal = 0; petal < 8; petal++) {
      context.rotate(Math.PI / 4);
      context.beginPath();
      context.ellipse(0, 38, 14, 30, 0, 0, Math.PI * 2);
      context.fill();
    }
    context.beginPath();
    context.arc(0, 0, 14, 0, Math.PI * 2);
    context.fillStyle = '#d97706';
    context.fill();
    context.restore();
  });

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}
