import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { adminHomeSectionItemCreateBodySchema } from '../model/schema';
import { createEmptyHomeSectionItemForm } from '../model/types';

import { saveAdminHomeSectionItem } from './adminHome';

const fetchMock = vi.fn();

const getRequestBody = () => JSON.parse(fetchMock.mock.calls[0][1].body);

describe('saveAdminHomeSectionItem', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(Response.json({ items: { id: 10 } }));
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('한국어만 입력한 새 카드를 서버가 받을 수 있는 값으로 보낸다', async () => {
    const form = createEmptyHomeSectionItemForm(3, 4);
    const korean = { ...form.translations.ko, title: '새 카드', cta: '보기' };

    await saveAdminHomeSectionItem({
      ...form,
      title: '새 카드',
      cta: '보기',
      image_url: 'https://res.cloudinary.com/demo/image/upload/card.jpg',
      translations: { ...form.translations, ko: korean },
    });

    const result =
      adminHomeSectionItemCreateBodySchema.safeParse(getRequestBody());

    expect(result.error?.issues).toBeUndefined();
    expect(result.data).toMatchObject({
      sectionId: 3,
      title: '새 카드',
      cta: '보기',
      translations: [{ locale: 'ko', title: '새 카드', cta: '보기' }],
    });
    expect(result.data?.translations).toHaveLength(1);
  });

  it('영어만 입력한 새 카드는 영어 값을 기본값으로 함께 보낸다', async () => {
    const form = createEmptyHomeSectionItemForm(3, 4);
    const english = { ...form.translations.en, title: 'New card', cta: 'View' };

    await saveAdminHomeSectionItem({
      ...form,
      image_url: 'https://res.cloudinary.com/demo/image/upload/card.jpg',
      translations: { ...form.translations, en: english },
    });

    const result =
      adminHomeSectionItemCreateBodySchema.safeParse(getRequestBody());

    expect(result.error?.issues).toBeUndefined();
    expect(result.data).toMatchObject({
      title: 'New card',
      cta: 'View',
      translations: [{ locale: 'en', title: 'New card', cta: 'View' }],
    });
    expect(result.data?.translations).toHaveLength(1);
  });

  it('두 언어가 모두 있으면 번역을 그대로 보낸다', async () => {
    const form = createEmptyHomeSectionItemForm(3, 4);

    await saveAdminHomeSectionItem({
      ...form,
      id: 10,
      title: '카드',
      image_url: 'https://res.cloudinary.com/demo/image/upload/card.jpg',
      translations: {
        ko: { ...form.translations.ko, title: '카드' },
        en: { ...form.translations.en, title: 'Card' },
      },
    });

    expect(getRequestBody()).toMatchObject({
      title: '카드',
      translations: [
        { locale: 'ko', title: '카드' },
        { locale: 'en', title: 'Card' },
      ],
    });
  });
});
