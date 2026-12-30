import { adminFetch } from '@shared/api/adminApi';

import type {
  AdminProduct,
  AdminProductListParams,
  AdminProductPayload,
  ProductFormState,
} from '../model/types';

/**
 * 관리자 폼은 현재 화면 언어의 문구만 입력받는다.
 * 새 상품에서 입력하지 않은 언어는 비어 있어 서버 검증에 걸리므로 보내지 않는다.
 */
const getProductTranslations = (form: ProductFormState) =>
  [
    { locale: 'ko' as const, ...form.translations.ko },
    { locale: 'en' as const, ...form.translations.en },
  ].filter(({ name, description }) => name.trim() || description.trim());

/** 기본 문구 중 현재 화면에서 입력할 수 없어 비어 있는 값은 입력한 번역으로 채운다. */
const getProductBaseText = (form: ProductFormState) => {
  const entered = getProductTranslations(form)[0];
  const name_en = form.name_en.trim() ? form.name_en : (entered?.name ?? '');
  const search_keyword = form.search_keyword.trim()
    ? form.search_keyword
    : name_en;

  // 설명, 상세 설명, 비고는 함께 입력되므로 언어가 섞이지 않게 한 번에 고른다.
  const { description, detailed_description, note } = form.description.trim()
    ? form
    : (entered ?? form);

  return { name_en, search_keyword, description, detailed_description, note };
};

const createProductPayload = (form: ProductFormState) => ({
  ...getProductBaseText(form),
  slug: form.slug,
  name_ko: form.name_ko,
  price: form.price,
  discountRate: form.discountRate,
  productLine: form.productLine,
  categoryId: Number(form.categoryId),
  colorIds: form.colorIds.map(Number),
  defaultColorId: form.defaultColorId ? Number(form.defaultColorId) : null,
  images: form.images
    .filter((image) => image.image_url.trim())
    .map((image) => ({
      id: image.id,
      image_url: image.image_url,
      colorId: image.colorId ? Number(image.colorId) : null,
      order: Number(image.order || 0),
      isMain: image.isMain,
    })),
  translations: getProductTranslations(form),
});

export const getAdminProducts = (params: AdminProductListParams) => {
  const searchParams = new URLSearchParams({
    page: String(params.page),
    limit: String(params.limit),
  });

  if (params.keyword.trim()) {
    searchParams.set('keyword', params.keyword.trim());
  }

  if (params.categoryId) {
    searchParams.set('categoryId', params.categoryId);
  }

  return adminFetch<AdminProductPayload>(
    `/api/admin/products?${searchParams.toString()}`,
  );
};

export const saveAdminProduct = (form: ProductFormState) =>
  adminFetch<AdminProduct>(
    form.id ? `/api/admin/products/${form.id}` : '/api/admin/products',
    {
      method: form.id ? 'PUT' : 'POST',
      body: JSON.stringify(createProductPayload(form)),
    },
  );

export const deleteAdminProduct = (productId: number) =>
  adminFetch<{ id: number }>(`/api/admin/products/${productId}`, {
    method: 'DELETE',
  });
