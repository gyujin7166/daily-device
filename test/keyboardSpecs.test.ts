import { describe, expect, it } from 'vitest';

import { filterCatalog } from '../prisma/seeds/data/filter-catalog';
import { portfolioProducts } from '../prisma/seeds/data/portfolio-catalog';
import { getReviewedKeyboardLayout } from '../prisma/seeds/data/reviewed-keyboard-layouts';
import {
  getReviewedKeyboardSpec,
  translateKeyboardSpecLine,
} from '../prisma/seeds/data/reviewed-keyboard-specs';

const keyboards = portfolioProducts.filter(
  ({ categoryName }) => categoryName === 'keyboards',
);

const getSpecLines = (slug: string) =>
  getReviewedKeyboardSpec(slug)?.details.flatMap(({ lines }) =>
    lines.map(({ ko }) => ko),
  ) ?? [];

describe('키보드 사양 시드', () => {
  it('모든 키보드의 시드 사양이 검토된 사양과 같고 상품마다 다르다', () => {
    expect(keyboards).toHaveLength(15);

    keyboards.forEach(({ slug, details }) => {
      const spec = getReviewedKeyboardSpec(slug);

      expect(spec, slug).toBeDefined();
      expect(
        details.flatMap(({ specification }) => specification ?? []),
        slug,
      ).toEqual(getSpecLines(slug));
    });

    expect(
      new Set(keyboards.map(({ details }) => JSON.stringify(details))).size,
    ).toBe(keyboards.length);
  });

  it('필터 옵션은 카탈로그에 있고 사양 문구와 서로 맞는다', () => {
    const catalogOptions = filterCatalog
      .find(({ categoryName }) => categoryName === 'keyboards')
      ?.filters.flatMap(({ options }) => options.map(({ name_en }) => name_en));

    keyboards.forEach(({ slug, filterOptions }) => {
      const lines = getSpecLines(slug).join('\n');
      const layout = getReviewedKeyboardLayout(slug);

      expect(catalogOptions, slug).toEqual(
        expect.arrayContaining(filterOptions),
      );
      expect(filterOptions, slug).toContain(layout);
      expect(filterOptions.includes('wireless'), slug).toBe(
        lines.includes('무선 연결 지원'),
      );
      expect(filterOptions.includes('bluetooth'), slug).toBe(
        lines.includes('Bluetooth'),
      );
      expect(filterOptions.includes('usb-receiver'), slug).toBe(
        lines.includes('2.4GHz USB 수신기 연결'),
      );
      expect(filterOptions.includes('mechanical-keys'), slug).toBe(
        lines.includes('기계식'),
      );
      expect(filterOptions.includes('deep-profile-keys'), slug).toBe(
        lines.includes('딥 프로파일'),
      );
      expect(filterOptions, slug).not.toContain('laptop-like-keys');
    });
  });

  it('연결 방식 문구는 연결과 전원 항목에만 있다', () => {
    keyboards.forEach(({ slug }) => {
      getReviewedKeyboardSpec(slug)?.details.forEach(({ sub, lines }) => {
        const hasConnectionLine = lines.some(({ ko }) =>
          /무선 연결|Bluetooth|수신기 연결/.test(ko),
        );

        expect(hasConnectionLine, `${slug} ${sub.ko}`).toBe(
          sub.ko === '연결과 전원',
        );
      });
    });
  });

  it('한 항목의 사양은 DB 컬럼 길이(191자)를 넘지 않는다', () => {
    keyboards.forEach(({ slug }) => {
      getReviewedKeyboardSpec(slug)?.details.forEach(({ sub, lines }) => {
        (['ko', 'en'] as const).forEach((locale) => {
          expect(
            JSON.stringify(lines.map((line) => line[locale])).length,
            `${slug} ${sub[locale]}`,
          ).toBeLessThanOrEqual(191);
        });
      });
    });
  });

  it('한국어 사양 문구를 영문으로 옮기고 모르는 문구는 옮기지 않는다', () => {
    expect(translateKeyboardSpecLine('USB-C 충전 단자')).toBe(
      'USB-C charging port',
    );
    expect(translateKeyboardSpecLine('없는 문구')).toBeUndefined();

    keyboards.forEach(({ slug }) => {
      getReviewedKeyboardSpec(slug)?.details.forEach(({ lines }) => {
        lines.forEach(({ ko, en }) => {
          expect(translateKeyboardSpecLine(ko), ko).toBe(en);
          expect(en, ko).not.toMatch(/[가-힣]/);
        });
      });
    });
  });
});
