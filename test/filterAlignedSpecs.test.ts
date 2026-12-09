import { describe, expect, it } from 'vitest';

import { filterCatalog } from '../prisma/seeds/data/filter-catalog';
import { portfolioProducts } from '../prisma/seeds/data/portfolio-catalog';

// Text in the specification that shows a product has the option. Within one
// filter, a product's text names its own options and none of the others.
const optionEvidence: Record<string, Record<string, Record<string, string>>> = {
  mice: {
    '연결 방식': {
      wireless: '무선',
      bluetooth: 'Bluetooth',
      'usb-receiver': 'USB 수신기',
    },
  },
  headsets: {
    '연결 방식': {
      wired: '3.5mm 유선',
      usb: 'USB 유선',
      wireless: '무선 연결',
    },
  },
  microphones: {
    '연결 방식': { usb: 'USB 연결', xlr: 'XLR', wireless: '무선' },
    '마이크 형태': {
      desktop: '데스크형',
      studio: '스튜디오형',
      lavalier: '핀마이크',
    },
  },
  webcams: {
    해상도: { 'full-hd': 'Full HD', '2k': '2K', '4k': '4K' },
  },
  'streaming-gear': {
    '장비 유형': {
      'audio-interface': '오디오 인터페이스',
      'capture-card': '캡처 카드',
      'stream-deck': '스트림 덱',
      'mic-arm': '마이크 암',
    },
    '연결 방식': { 'usb-c': 'USB-C', hdmi: 'HDMI', xlr: 'XLR' },
  },
  cables: {
    '케이블 유형': {
      'usb-c': 'USB-C',
      hdmi: 'HDMI',
      audio: '3.5mm',
      'cable-management': '정리 액세서리',
    },
    길이: {
      'under-1m': '길이: 0.8m',
      '1-2m': '길이: 1.5m',
      'over-2m': '길이: 2.5m',
    },
  },
  'computer-speakers': {
    '채널 구성': {
      '2-channel': '스테레오',
      '2-1-channel': '2.1채널',
      soundbar: '사운드바',
    },
    '연결 방식': { usb: 'USB', bluetooth: 'Bluetooth', '3-5mm': '3.5mm' },
  },
  'security-cameras': {
    '설치 위치': { indoor: '실내', outdoor: '실외', doorway: '현관' },
  },
};

const getFilters = (categoryName: string) =>
  filterCatalog.find((category) => category.categoryName === categoryName)
    ?.filters ?? [];

const getSpecText = (details: (typeof portfolioProducts)[number]['details']) =>
  details.flatMap(({ specification }) => specification ?? []).join('\n');

describe('필터에 맞춘 상품 사양 시드', () => {
  it.each(Object.entries(optionEvidence))(
    '%s 상품의 사양은 붙은 필터 옵션만 말한다',
    (categoryName, evidenceByFilter) => {
      const products = portfolioProducts.filter(
        (product) => product.categoryName === categoryName,
      );
      const filters = getFilters(categoryName);

      expect(products.length).toBeGreaterThan(0);

      products.forEach(({ slug, filterOptions, details }) => {
        const text = getSpecText(details);

        Object.entries(evidenceByFilter).forEach(([filterName, evidence]) => {
          const filter = filters.find(({ name }) => name === filterName);
          const options = filter?.options.map(({ name_en }) => name_en) ?? [];

          expect(Object.keys(evidence).sort(), filterName).toEqual(
            [...options].sort(),
          );
          options.forEach((option) => {
            expect(
              text.includes(evidence[option]),
              `${slug} ${filterName} ${option}`,
            ).toBe(filterOptions.includes(option));
          });
        });
      });
    },
  );

  it('무선 연결을 지원하는 마우스는 모두 무선 필터가 있다', () => {
    portfolioProducts
      .filter(({ categoryName }) => categoryName === 'mice')
      .forEach(({ slug, filterOptions }) => {
        expect(filterOptions, slug).toContain('wireless');
      });
  });

  it('블루투스로 연결하는 이어폰은 모두 Bluetooth와 무선 필터가 있다', () => {
    const earphones = portfolioProducts.filter(
      ({ categoryName }) => categoryName === 'earphones',
    );

    expect(earphones.length).toBeGreaterThan(0);
    earphones.forEach(({ slug, filterOptions }) => {
      expect(filterOptions, slug).toEqual(
        expect.arrayContaining(['bluetooth', 'wireless']),
      );
    });
  });

  it('스트리밍 장비의 연결 방식은 장비 유형에 맞는다', () => {
    const connectionsByType: Record<string, string[]> = {
      'capture-card': ['hdmi', 'usb-c'],
      'stream-deck': ['usb-c'],
      'audio-interface': ['usb-c', 'xlr'],
      'mic-arm': [],
    };
    const connections = ['usb-c', 'hdmi', 'xlr'];

    portfolioProducts
      .filter(({ categoryName }) => categoryName === 'streaming-gear')
      .forEach(({ slug, filterOptions }) => {
        const type = filterOptions.find(
          (option) => option in connectionsByType,
        );

        expect(type, slug).toBeDefined();
        expect(
          filterOptions.filter((option) => connections.includes(option)).sort(),
          slug,
        ).toEqual(connectionsByType[type ?? '']);
      });
  });

  it('필터 옵션은 모두 카탈로그에 있다', () => {
    Object.keys(optionEvidence).forEach((categoryName) => {
      const catalogOptions = getFilters(categoryName).flatMap(({ options }) =>
        options.map(({ name_en }) => name_en),
      );

      portfolioProducts
        .filter((product) => product.categoryName === categoryName)
        .forEach(({ slug, filterOptions }) => {
          expect(catalogOptions, slug).toEqual(
            expect.arrayContaining(filterOptions),
          );
        });
    });
  });
});
