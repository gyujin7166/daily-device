import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { adminProductBodySchema } from '../model/schema';
import { emptyProductForm } from '../model/types';

import { saveAdminProduct } from './adminProduct';

import type { ProductFormState } from '../model/types';

const fetchMock = vi.fn();

const getRequestBody = () => JSON.parse(fetchMock.mock.calls[0][1].body);

const newProduct: ProductFormState = {
  ...emptyProductForm,
  slug: 'new-mouse',
  price: '10000',
  categoryId: '1',
};

describe('saveAdminProduct', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(Response.json({ items: { id: 10 } }));
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('한국어만 입력한 새 상품을 서버가 받을 수 있는 값으로 보낸다', async () => {
    await saveAdminProduct({
      ...newProduct,
      name_ko: '새 마우스',
      search_keyword: '마우스',
      description: '설명',
      translations: {
        ...newProduct.translations,
        ko: {
          ...newProduct.translations.ko,
          name: '새 마우스',
          description: '설명',
        },
      },
    });

    const result = adminProductBodySchema.safeParse(getRequestBody());

    expect(result.error?.issues).toBeUndefined();
    expect(result.data).toMatchObject({
      name_en: '새 마우스',
      name_ko: '새 마우스',
      search_keyword: '마우스',
      description: '설명',
    });
    expect(result.data?.translations).toEqual([
      expect.objectContaining({ locale: 'ko', name: '새 마우스' }),
    ]);
  });

  it('영어만 입력한 새 상품은 영어 값을 기본값으로 함께 보낸다', async () => {
    await saveAdminProduct({
      ...newProduct,
      name_en: 'New mouse',
      translations: {
        ...newProduct.translations,
        en: {
          name: 'New mouse',
          description: 'A mouse',
          detailed_description: 'Details',
          note: 'Note',
        },
      },
    });

    const result = adminProductBodySchema.safeParse(getRequestBody());

    expect(result.error?.issues).toBeUndefined();
    expect(result.data).toMatchObject({
      name_en: 'New mouse',
      name_ko: null,
      search_keyword: 'New mouse',
      description: 'A mouse',
      detailed_description: 'Details',
      note: 'Note',
    });
    expect(result.data?.translations).toEqual([
      expect.objectContaining({ locale: 'en', name: 'New mouse' }),
    ]);
  });

  it('두 언어가 모두 있으면 입력한 값을 그대로 보낸다', async () => {
    await saveAdminProduct({
      ...newProduct,
      id: 10,
      name_en: 'Mouse',
      name_ko: '마우스',
      search_keyword: '검색어',
      description: '설명',
      translations: {
        ko: {
          ...newProduct.translations.ko,
          name: '마우스',
          description: '설명',
        },
        en: {
          ...newProduct.translations.en,
          name: 'Mouse',
          description: 'Desc',
        },
      },
    });

    expect(getRequestBody()).toMatchObject({
      name_en: 'Mouse',
      name_ko: '마우스',
      search_keyword: '검색어',
      description: '설명',
      detailed_description: '',
      translations: [
        { locale: 'ko', name: '마우스', description: '설명' },
        { locale: 'en', name: 'Mouse', description: 'Desc' },
      ],
    });
  });

  it.each([
    ['테스트', false],
    ['https://image.example/photo.jpg', false],
    ['/images/fallback/image-fallback.png', true],
    ['https://res.cloudinary.com/demo/image/upload/mouse.jpg', true],
  ])(
    '서버는 상품 이미지 주소 %s의 허용 여부를 %s로 판단한다',
    (url, isValid) => {
      const result = adminProductBodySchema.safeParse({
        ...newProduct,
        name_en: 'Mouse',
        search_keyword: 'mouse',
        description: 'A mouse',
        images: [{ image_url: url }],
        translations: [],
      });

      expect(result.success).toBe(isValid);
    },
  );
});
