import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { adminHeroBodySchema } from '../model/schema';
import { createEmptyHeroForm } from '../model/types';

import { saveAdminHero } from './adminHero';

const fetchMock = vi.fn();

const getRequestBody = () => JSON.parse(fetchMock.mock.calls[0][1].body);

const newHero = createEmptyHeroForm([{ id: 1, name: 'main' }], []);

describe('saveAdminHero', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(Response.json({ items: { id: 10 } }));
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    ['ko' as const, 'name_ko' as const, '새 Hero'],
    ['en' as const, 'name_en' as const, 'New hero'],
  ])(
    '한 언어(%s)만 입력한 새 Hero를 서버가 받을 수 있는 값으로 보낸다',
    async (locale, nameField, name) => {
      await saveAdminHero({
        ...newHero,
        [nameField]: name,
        translations: {
          ...newHero.translations,
          [locale]: { ...newHero.translations[locale], name },
        },
      });

      const result = adminHeroBodySchema.safeParse(getRequestBody());

      expect(result.error?.issues).toBeUndefined();
      expect(result.data).toMatchObject({ name_en: name, name_ko: name });
      expect(result.data?.translations).toEqual([
        expect.objectContaining({ locale, name }),
      ]);
    },
  );

  it.each([
    ['테스트', false],
    ['https://image.example/photo.jpg', false],
    ['', true],
    ['/images/fallback/image-fallback.png', true],
    ['https://res.cloudinary.com/demo/image/upload/hero.jpg', true],
  ])(
    '서버는 Hero 이미지 주소 "%s"의 허용 여부를 %s로 판단한다',
    (url, isValid) => {
      const result = adminHeroBodySchema.safeParse({
        ...newHero,
        name_en: 'Hero',
        name_ko: 'Hero',
        image_url: url,
        translations: [],
      });

      expect(result.success).toBe(isValid);
    },
  );
});
