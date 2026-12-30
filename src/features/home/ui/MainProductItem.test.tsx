import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { HomeSection } from '@entities/home/model/types';

import { IMAGE_FALLBACK_URL } from '@shared/constants/images';

import MainProductItem from './MainProductItem';

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}));

vi.mock('@shared/lib/i18n/navigation', () => ({
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

const createSection = (imageUrls: string[]): HomeSection => ({
  id: 1,
  key: 'featured-products',
  eyebrow: null,
  title: '추천 상품',
  subtitle: null,
  displayOrder: 1,
  items: imageUrls.map((imageUrl, index) => ({
    id: index + 1,
    label: null,
    title: `카드 ${index + 1}`,
    description: null,
    cta: null,
    href: '/products',
    image_url: imageUrl,
    imageAlt: null,
    displayOrder: index,
    layoutGroup: 0,
    layoutGroupClassName: null,
    layoutAreaClassName: null,
    labelPosition: null,
    imageClassName: null,
  })),
});

describe('MainProductItem', () => {
  it('저장된 이미지 주소가 잘못된 카드는 기본 이미지로 보여주고 나머지 카드도 유지한다', () => {
    render(
      <MainProductItem
        section={createSection([
          '테',
          'https://res.cloudinary.com/demo/image/upload/card.jpg',
        ])}
      />,
    );

    expect(
      decodeURIComponent(
        screen.getByRole('img', { name: '카드 1' }).getAttribute('src') ?? '',
      ),
    ).toContain(IMAGE_FALLBACK_URL);
    expect(screen.getByRole('img', { name: '카드 2' })).toHaveAttribute(
      'src',
      expect.stringContaining('res.cloudinary.com/demo/image/upload/'),
    );
  });
});
