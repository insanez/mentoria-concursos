import { describe, expect, it } from 'vitest';
import { clampCrop, cropSide, initialCrop, photoUrl } from './photo';

const retrato = { width: 600, height: 1000 };

describe('recorte da foto', () => {
  it('começa no meio da largura e mais para cima em foto em pé', () => {
    expect(initialCrop(retrato)).toEqual({ x: 300, y: 400, zoom: 1 });
    expect(initialCrop({ width: 1000, height: 600 })).toEqual({ x: 500, y: 300, zoom: 1 });
  });

  it('não deixa o quadrado sair da imagem nem passar do limite de aproximação', () => {
    expect(clampCrop(retrato, { x: -50, y: 5000, zoom: 1 })).toEqual({ x: 300, y: 700, zoom: 1 });
    expect(clampCrop(retrato, { x: 0, y: 0, zoom: 2 })).toEqual({ x: 150, y: 150, zoom: 2 });
    expect(clampCrop(retrato, { x: 300, y: 300, zoom: 99 }).zoom).toBe(4);
    expect(cropSide(retrato, 2)).toBe(300);
  });

  it('sem foto não há endereço', () => {
    expect(photoUrl(undefined)).toBeUndefined();
    expect(photoUrl('abc')).toBe('/api/photos/abc');
  });
});
