import { describe, expect, it } from 'vitest';

import { portfolioProducts } from '../prisma/seeds/data/portfolio-catalog';
import {
  normalizeEnglishProductDetailSpecification,
  normalizeEnglishProductDetailTitle,
} from '../prisma/seeds/data/product-detail-i18n';
import { productSpecEnglishByKorean } from '../prisma/seeds/data/product-spec-english';

const HANGUL = /[가-힣]/;

// Keyboards have their own reviewed English in reviewed-keyboard-specs.ts.
const products = portfolioProducts.filter(
  ({ categoryName }) => categoryName !== 'keyboards',
);

const getSpecLines = (specification: string[] | null) => specification ?? [];

describe('키보드 외 상품 사양의 영어 번역', () => {
  it('모든 제목과 사양 줄이 영어로 번역된다', () => {
    const untranslated = new Set<string>();

    products.forEach(({ details }) => {
      details.forEach(({ title_middle, title_sub, specification }) => {
        [title_middle, title_sub].forEach((title) => {
          const english = normalizeEnglishProductDetailTitle(title);

          if (english && HANGUL.test(english)) untranslated.add(english);
        });

        const lines = getSpecLines(specification);
        const english: string[] = JSON.parse(
          normalizeEnglishProductDetailSpecification(JSON.stringify(lines)) ??
            '[]',
        );

        expect(english).toHaveLength(lines.length);
        english
          .filter((line) => HANGUL.test(line))
          .forEach((line) => untranslated.add(line));
      });
    });

    expect([...untranslated]).toEqual([]);
  });

  it('번역표에는 시드 사양에 없는 문장이 없다', () => {
    const lines = new Set(
      products.flatMap(({ details }) =>
        details.flatMap(({ specification }) => getSpecLines(specification)),
      ),
    );

    expect(
      Object.keys(productSpecEnglishByKorean).filter(
        (line) => !lines.has(line),
      ),
    ).toEqual([]);
  });
});
