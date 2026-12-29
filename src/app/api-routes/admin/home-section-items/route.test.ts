import { beforeEach, describe, expect, it, vi } from 'vitest';

import { POST } from './route';

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  userFindUnique: vi.fn(),
  sectionFindUnique: vi.fn(),
  itemCreate: vi.fn(),
  revalidatePath: vi.fn(),
}));

vi.mock('server-only', () => ({}));

vi.mock('auth', () => ({ auth: mocks.auth }));

vi.mock('next/cache', () => ({ revalidatePath: mocks.revalidatePath }));

vi.mock('prisma/prismaClientSingleton', () => {
  const client = {
    user: { findUnique: mocks.userFindUnique },
    homeSection: { findUnique: mocks.sectionFindUnique },
    homeSectionItem: { create: mocks.itemCreate },
  };

  return {
    default: {
      ...client,
      $transaction: (callback: (tx: typeof client) => unknown) =>
        callback(client),
    },
  };
});

const createItem = (imageUrl = '/images/new-card.jpg') =>
  POST(
    new Request('http://localhost/api/admin/home-section-items', {
      method: 'POST',
      body: JSON.stringify({
        sectionId: 3,
        title: '새 카드',
        image_url: imageUrl,
        targetCategoryId: null,
        targetProductId: null,
        translations: [
          { locale: 'ko', title: '새 카드' },
          { locale: 'en', title: 'New card' },
        ],
      }),
    }),
  );

describe('POST /api/admin/home-section-items', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.auth.mockResolvedValue({ user: { id: 'user-1' } });
    mocks.userFindUnique.mockResolvedValue({ role: 'ADMIN' });
    mocks.sectionFindUnique.mockResolvedValue({ id: 3, key: 'featured' });
    mocks.itemCreate.mockResolvedValue({ id: 10, title: '새 카드' });
  });

  it('ADMIN이 요청하면 번역과 함께 카드를 만들고 상점 화면을 갱신한다', async () => {
    const response = await createItem();

    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({
      items: { id: 10, title: '새 카드' },
    });
    expect(mocks.itemCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          sectionId: 3,
          title: '새 카드',
          translations: {
            create: [
              expect.objectContaining({ locale: 'ko', title: '새 카드' }),
              expect.objectContaining({ locale: 'en', title: 'New card' }),
            ],
          },
        }),
      }),
    );
    expect(mocks.revalidatePath).toHaveBeenCalled();
  });

  it('ADMIN이 아니면 403으로 거부하고 카드를 만들지 않는다', async () => {
    mocks.userFindUnique.mockResolvedValue({ role: 'USER' });

    const response = await createItem();

    expect(response.status).toBe(403);
    expect(mocks.itemCreate).not.toHaveBeenCalled();
  });

  it('홈 화면에 표시할 수 없는 이미지 주소는 400으로 거부한다', async () => {
    const response = await createItem('테스트');

    expect(response.status).toBe(400);
    expect(mocks.itemCreate).not.toHaveBeenCalled();
  });
});
