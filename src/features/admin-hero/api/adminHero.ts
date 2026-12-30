import { adminFetch } from '@shared/api/adminApi';

import type {
  AdminHero,
  AdminHeroPayload,
  HeroFormState,
} from '../model/types';

/**
 * 관리자 폼은 현재 화면 언어의 문구만 입력받는다.
 * 새 Hero에서 입력하지 않은 언어는 이름이 비어 서버 검증에 걸리므로 보내지 않는다.
 */
const getHeroTranslations = (form: HeroFormState) =>
  [
    { locale: 'ko' as const, ...form.translations.ko },
    { locale: 'en' as const, ...form.translations.en },
  ].filter((translation) => translation.name.trim());

const createHeroPayload = (form: HeroFormState) => ({
  name_en: form.name_en.trim() ? form.name_en : form.name_ko,
  name_ko: form.name_ko.trim() ? form.name_ko : form.name_en,
  heroTypeId: Number(form.heroTypeId),
  targetCategoryId: form.targetCategoryId
    ? Number(form.targetCategoryId)
    : null,
  image_url: form.image_url,
  image_width: form.image_width,
  image_height: form.image_height,
  description: form.description,
  detailed_description: form.detailed_description,
  position: form.position,
  isDefault: form.isDefault,
  textTone: form.textTone,
  navTone: form.navTone,
  overlayTone: form.overlayTone,
  translations: getHeroTranslations(form),
});

export const getAdminHeroes = () =>
  adminFetch<AdminHeroPayload>('/api/admin/heroes');

export const saveAdminHero = (form: HeroFormState) =>
  adminFetch<AdminHero>(
    form.id ? `/api/admin/heroes/${form.id}` : '/api/admin/heroes',
    {
      method: form.id ? 'PUT' : 'POST',
      body: JSON.stringify(createHeroPayload(form)),
    },
  );

export const deleteAdminHero = (heroId: number) =>
  adminFetch<{ id: number }>(`/api/admin/heroes/${heroId}`, {
    method: 'DELETE',
  });
