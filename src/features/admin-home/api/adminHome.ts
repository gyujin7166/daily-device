import { adminFetch } from '@shared/api/adminApi';

import type {
  AdminHomePayload,
  AdminHomeSection,
  AdminHomeSectionItem,
  HomeSectionFormState,
  HomeSectionItemFormState,
} from '../model/types';

const createSectionPayload = (form: HomeSectionFormState) => ({
  eyebrow: form.eyebrow,
  title: form.title,
  subtitle: form.subtitle,
  displayOrder: Number(form.displayOrder || 0),
  isVisible: form.isVisible,
  translations: [
    { locale: 'ko' as const, ...form.translations.ko },
    { locale: 'en' as const, ...form.translations.en },
  ],
});

/**
 * 관리자 폼은 현재 화면 언어의 문구만 입력받는다.
 * 새 카드에서 입력하지 않은 언어는 제목이 비어 서버 검증에 걸리므로 보내지 않는다.
 */
const getItemTranslations = (form: HomeSectionItemFormState) =>
  [
    { locale: 'ko' as const, ...form.translations.ko },
    { locale: 'en' as const, ...form.translations.en },
  ].filter((translation) => translation.title.trim());

/** 기본 문구는 한국어 화면에서만 채워지므로, 비어 있으면 입력한 번역을 쓴다. */
const getItemBaseText = (form: HomeSectionItemFormState) => {
  const { label, title, description, cta, imageAlt } = form.title.trim()
    ? form
    : (getItemTranslations(form)[0] ?? form);

  return { label, title, description, cta, imageAlt };
};

const createItemPayload = (form: HomeSectionItemFormState) => ({
  sectionId: form.sectionId,
  ...getItemBaseText(form),
  href: form.targetType === 'custom' ? form.href : null,
  targetCategoryId:
    form.targetType === 'category' && form.targetCategoryId
      ? Number(form.targetCategoryId)
      : null,
  targetProductId:
    form.targetType === 'product' && form.targetProductId
      ? Number(form.targetProductId)
      : null,
  image_url: form.image_url,
  displayOrder: Number(form.displayOrder || 0),
  isVisible: form.isVisible,
  layoutGroup: Number(form.layoutGroup || 0),
  layoutGroupClassName: form.layoutGroupClassName,
  layoutAreaClassName: form.layoutAreaClassName,
  labelPosition: form.labelPosition || null,
  imageClassName: form.imageClassName,
  translations: getItemTranslations(form),
});

export const getAdminHomeSections = () =>
  adminFetch<AdminHomePayload>('/api/admin/home-sections');

export const updateAdminHomeSection = (form: HomeSectionFormState) =>
  adminFetch<AdminHomeSection>(`/api/admin/home-sections/${form.id}`, {
    method: 'PUT',
    body: JSON.stringify(createSectionPayload(form)),
  });

export const saveAdminHomeSectionItem = (form: HomeSectionItemFormState) =>
  adminFetch<AdminHomeSectionItem>(
    form.id
      ? `/api/admin/home-section-items/${form.id}`
      : '/api/admin/home-section-items',
    {
      method: form.id ? 'PUT' : 'POST',
      body: JSON.stringify(createItemPayload(form)),
    },
  );
