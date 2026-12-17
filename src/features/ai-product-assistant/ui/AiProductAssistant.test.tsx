import { QueryClientProvider } from '@tanstack/react-query';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';

import { routing } from '@shared/config/i18n/routing';

import enMessages from '../../../../messages/en.json';
import koMessages from '../../../../messages/ko.json';
import { TEST_API_URL } from '../../../../test/mocks/handlers';
import { server } from '../../../../test/mocks/server';
import {
  createTestQueryClient,
  TestIntlProvider,
} from '../../../../test/render';

import AiProductAssistant from './AiProductAssistant';

import type { ProductAssistantResult } from '../model/productAssistantResult';
import type { Locale } from 'next-intl';

const messagesByLocale = { ko: koMessages, en: enMessages };
const endpoint = `${TEST_API_URL}/api/ai/product-assistant`;
const t = koMessages.AiProductAssistant;

function recommendationResponse(
  answer: string,
  overrides: Partial<ProductAssistantResult> = {},
) {
  return HttpResponse.json({
    items: {
      intent: {
        categoryHint: 'mouse',
        hardRequirements: ['large hand size'],
        preferences: [],
        priority: ['large hand size'],
        priceRange: { min: null, max: null, currency: null },
        summary: 'Internal intent summary',
      },
      mapping: {
        category: { id: 1, slug: 'mice' },
        hardRequirements: [
          { requirement: 'large hand size', filterId: 2, filterOptionId: 9 },
        ],
        preferences: [],
        colors: [],
        unavailableColors: [],
        unmatchedHardRequirements: [],
        similarOptions: [],
        unmatchedPreferences: [],
      },
      candidates: [
        {
          id: 20,
          name: 'Recommended mouse',
          slug: 'large-mouse',
          description: 'Candidate description',
          categorySlug: 'mice',
          originalPrice: 120000,
          discountedPrice: 90000,
          discountRate: 25,
          matchedPreferences: [],
        },
        {
          id: 21,
          name: 'Unselected mouse',
          slug: 'unselected-mouse',
          description: 'Other candidate',
          categorySlug: 'mice',
          originalPrice: 60000,
          discountedPrice: 60000,
          discountRate: 0,
          matchedPreferences: [],
        },
      ],
      recommendation: {
        answer,
        recommendations: [
          {
            productId: 20,
            reason: 'Matches the verified hand size.',
            specEvidence: [],
          },
        ],
      },
      conditionSuggestions: { categories: [], filters: [] },
      ...overrides,
    },
    message: 'Success',
  });
}

function renderAssistant(locale: Locale = 'ko') {
  const queryClient = createTestQueryClient();
  const user = userEvent.setup();

  render(
    <TestIntlProvider
      locale={locale}
      messages={{
        AiProductAssistant: messagesByLocale[locale].AiProductAssistant,
      }}
    >
      <QueryClientProvider client={queryClient}>
        <AiProductAssistant />
      </QueryClientProvider>
    </TestIntlProvider>,
  );

  return { user, input: screen.getByRole('textbox') };
}

describe('AiProductAssistant', () => {
  it.each(routing.locales)(
    '%s 제목, 입력 이름, 개인정보·Gemini 전송 안내를 표시한다',
    (locale) => {
      const messages = messagesByLocale[locale].AiProductAssistant;
      const { input } = renderAssistant(locale);

      expect(
        screen.getByRole('region', { name: messages.title }),
      ).toBeVisible();
      expect(
        screen.getByRole('heading', { name: messages.title }),
      ).toBeVisible();
      expect(input).toHaveAccessibleName(messages.promptLabel);
      expect(input).toHaveAttribute('maxlength', '500');
      expect(input).toHaveAccessibleDescription(messages.privacy);
      expect(screen.getByText(messages.privacy)).toBeVisible();
      expect(screen.getByText(messages.description)).toBeVisible();
      expect(
        screen.getByRole('button', { name: messages.submit }),
      ).toBeDisabled();
    },
  );

  it.each(['', '   ', 'a'.repeat(501)])(
    '유효하지 않은 질문은 전송하지 않는다',
    async (prompt) => {
      const request = vi.fn(() => recommendationResponse('Unexpected answer'));
      server.use(http.post(endpoint, request));
      const { input } = renderAssistant();
      fireEvent.change(input, { target: { value: prompt } });

      fireEvent.submit(input.closest('form')!);

      expect(screen.getByRole('button', { name: t.submit })).toBeDisabled();
      expect(request).not.toHaveBeenCalled();
    },
  );

  it('중복 submit을 막고 검증된 상품명, 판매가, 이유와 영어 상세 링크를 표시한다', async () => {
    let resolveResponse!: () => void;
    let sentBody: unknown;
    const responseReady = new Promise<void>((resolve) => {
      resolveResponse = resolve;
    });
    const request = vi.fn(async ({ request }: { request: Request }) => {
      sentBody = await request.json();
      await responseReady;
      return recommendationResponse(
        'Try this verified option.\n<script>not executable</script>',
      );
    });
    server.use(http.post(endpoint, request));
    const { user, input } = renderAssistant('en');
    const t = enMessages.AiProductAssistant;

    try {
      await user.type(input, '  A comfortable mouse for small hands?  ');
      await user.click(screen.getByRole('button', { name: t.submit }));

      await waitFor(() => expect(request).toHaveBeenCalledOnce());
      expect(await screen.findByText(t.loading)).toBeVisible();
      expect(screen.getByRole('button', { name: t.submit })).toBeDisabled();
      fireEvent.submit(input.closest('form')!);
      expect(request).toHaveBeenCalledOnce();
      expect(sentBody).toEqual({
        prompt: 'A comfortable mouse for small hands?',
        locale: 'en',
      });
    } finally {
      resolveResponse();
    }

    expect(
      await screen.findByText(/Try this verified option\./),
    ).toHaveTextContent('<script>not executable</script>');
    expect(
      screen.getByRole('heading', { name: 'AI recommendations' }),
    ).toBeVisible();
    expect(
      screen.getByRole('heading', { name: 'Recommended mouse' }),
    ).toBeVisible();
    expect(screen.getByText('Matches the verified hand size.')).toBeVisible();
    expect(screen.getByText('₩90,000')).toBeVisible();
    expect(screen.getByRole('link', { name: /View product/i })).toHaveAttribute(
      'href',
      '/en/products/mice/large-mouse',
    );
    expect(
      screen.queryByText('Internal intent summary'),
    ).not.toBeInTheDocument();
    expect(screen.queryByText('Unselected mouse')).not.toBeInTheDocument();
    expect(document.querySelector('script')).toBeNull();
    expect(screen.getByRole('button', { name: t.submit })).toBeEnabled();
  });

  it('키보드로 submit하고 새 답변으로 교체하며 이전 대화는 전송하지 않는다', async () => {
    const bodies: unknown[] = [];
    server.use(
      http.post(endpoint, async ({ request }) => {
        bodies.push(await request.json());
        return recommendationResponse(
          bodies.length === 1 ? 'First answer' : 'Second answer',
        );
      }),
    );
    const { user, input } = renderAssistant();
    await user.type(input, 'First question');
    await user.tab();
    await user.keyboard('{Enter}');
    expect(await screen.findByText('First answer')).toBeVisible();

    await user.clear(input);
    await user.type(input, 'Second question');
    await user.click(screen.getByRole('button', { name: t.submit }));

    expect(await screen.findByText('Second answer')).toBeVisible();
    expect(screen.queryByText('First answer')).not.toBeInTheDocument();
    expect(bodies).toEqual([
      { prompt: 'First question', locale: 'ko' },
      { prompt: 'Second question', locale: 'ko' },
    ]);
  });

  it.each([
    { status: 401, expected: t.loginRequired },
    { status: 429, expected: t.rateLimited },
    { status: 500, expected: t.error },
  ])(
    '$status 오류를 번역된 안내로 표시하고 내부 오류는 숨긴다',
    async ({ status, expected }) => {
      server.use(
        http.post(endpoint, () =>
          HttpResponse.json({ message: 'private-provider-error' }, { status }),
        ),
      );
      const { user, input } = renderAssistant();
      await user.type(input, 'A comfortable mouse?');
      await user.click(screen.getByRole('button', { name: t.submit }));

      expect(await screen.findByRole('alert')).toHaveTextContent(expected);
      expect(
        screen.queryByText('private-provider-error'),
      ).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: t.submit })).toBeEnabled();
    },
  );

  it('네트워크 오류 뒤 같은 질문을 다시 시도할 수 있다', async () => {
    server.use(http.post(endpoint, () => HttpResponse.error()));
    const { user, input } = renderAssistant();
    await user.type(input, 'A comfortable mouse?');
    await user.click(screen.getByRole('button', { name: t.submit }));
    expect(await screen.findByRole('alert')).toHaveTextContent(t.error);

    server.use(
      http.post(endpoint, () => recommendationResponse('Recovered answer')),
    );
    await user.click(screen.getByRole('button', { name: t.submit }));
    expect(await screen.findByText('Recovered answer')).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it.each([
    { category: null, message: /상품 종류를 조금 더 구체적으로/ },
    {
      category: { id: 1, slug: 'mice' },
      message: /조건에 맞는 상품을 찾지 못했습니다/,
    },
  ])(
    '추천이 없을 때 상황에 맞는 안내를 표시한다 (%j)',
    async ({ category, message }) => {
      server.use(
        http.post(endpoint, () =>
          recommendationResponse('Unused answer', {
            candidates: [],
            recommendation: null,
            mapping: {
              category,
              hardRequirements: [],
              preferences: [],
              colors: [],
              unavailableColors: [],
              unmatchedHardRequirements: [],
              similarOptions: [],
              unmatchedPreferences: [],
            },
          }),
        ),
      );
      const { user, input } = renderAssistant();
      await user.type(input, '업무용 제품');
      await user.click(screen.getByRole('button', { name: t.submit }));

      expect(await screen.findByText(message)).toBeVisible();
      expect(
        screen.queryByText('Internal intent summary'),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('link', { name: /상품 보기/ }),
      ).not.toBeInTheDocument();
    },
  );

  const noConditionIntent = {
    categoryHint: 'mouse',
    hardRequirements: [],
    preferences: [],
    priority: [],
    priceRange: { min: null, max: null, currency: null },
    summary: 'Internal intent summary',
  };

  it.each([
    { case: '조건이 없으면', intent: noConditionIntent, shown: true },
    {
      case: '필수 조건이 있으면',
      intent: { ...noConditionIntent, hardRequirements: ['large hand size'] },
      shown: false,
    },
    {
      case: '선호 조건만 있어도',
      intent: { ...noConditionIntent, preferences: ['asymmetric shape'] },
      shown: false,
    },
    {
      case: '예산만 있어도',
      intent: {
        ...noConditionIntent,
        priceRange: { min: null, max: 50000, currency: 'KRW' },
      },
      shown: false,
    },
  ])(
    '$case 조건 없이 추천했다는 안내 표시 여부가 $shown이다',
    async ({ intent, shown }) => {
      server.use(
        http.post(endpoint, () =>
          recommendationResponse('Picked choices', { intent }),
        ),
      );
      const { user, input } = renderAssistant();
      await user.type(input, '마우스 추천해줘');
      await user.click(screen.getByRole('button', { name: t.submit }));

      expect(await screen.findByText('Picked choices')).toBeVisible();
      if (shown) {
        expect(screen.getByText(t.noConditions)).toBeVisible();
      } else {
        expect(screen.queryByText(t.noConditions)).not.toBeInTheDocument();
      }
    },
  );

  it('조건이 없어도 추천 결과가 없으면 조건 없음 안내 대신 결과 없음 안내만 표시한다', async () => {
    server.use(
      http.post(endpoint, () =>
        recommendationResponse('Unused answer', {
          intent: noConditionIntent,
          candidates: [],
          recommendation: null,
        }),
      ),
    );
    const { user, input } = renderAssistant();
    await user.type(input, '마우스 추천해줘');
    await user.click(screen.getByRole('button', { name: t.submit }));

    expect(await screen.findByText(t.noCandidates)).toBeVisible();
    expect(screen.queryByText(t.noConditions)).not.toBeInTheDocument();
  });

  it('조건 제안을 누르면 질문 끝에 한 번만 덧붙이고, 질문하기를 눌러야 다시 질문한다', async () => {
    const bodies: unknown[] = [];
    server.use(
      http.post(endpoint, async ({ request }) => {
        bodies.push(await request.json());
        return recommendationResponse('Picked choices', {
          conditionSuggestions: {
            categories: [],
            filters: [
              { name: '연결 방식', options: ['Bluetooth', '유선'] },
              { name: '손 크기', options: ['큼', '작음'] },
            ],
          },
        });
      }),
    );
    const { user, input } = renderAssistant();
    await user.type(input, '마우스 추천해줘');
    await user.click(screen.getByRole('button', { name: t.submit }));

    const suggestions = await screen.findByRole('region', {
      name: t.conditionSuggestionsTitle,
    });
    const connection = within(suggestions).getByRole('group', {
      name: '연결 방식',
    });
    await user.click(
      within(connection).getByRole('button', { name: 'Bluetooth' }),
    );
    await user.click(within(suggestions).getByRole('button', { name: '작음' }));
    await user.click(
      within(connection).getByRole('button', { name: 'Bluetooth' }),
    );

    expect(input).toHaveValue('마우스 추천해줘 Bluetooth 작음');
    expect(input).toHaveFocus();
    expect(bodies).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: t.submit }));

    await waitFor(() => expect(bodies).toHaveLength(2));
    expect(bodies[1]).toEqual({
      prompt: '마우스 추천해줘 Bluetooth 작음',
      locale: 'ko',
    });
  });

  it('상품 종류를 찾지 못하면 상품 종류를 제안하고, 제안이 없으면 영역을 표시하지 않는다', async () => {
    server.use(
      http.post(endpoint, () =>
        recommendationResponse('Unused answer', {
          mapping: {
            category: null,
            hardRequirements: [],
            preferences: [],
            colors: [],
            unavailableColors: [],
            unmatchedHardRequirements: [],
            similarOptions: [],
            unmatchedPreferences: [],
          },
          candidates: [],
          recommendation: null,
          conditionSuggestions: {
            categories: ['마우스', '키보드'],
            filters: [],
          },
        }),
      ),
    );
    const { user, input } = renderAssistant();
    await user.type(input, '선물로 좋은 거 추천해줘');
    await user.click(screen.getByRole('button', { name: t.submit }));

    expect(await screen.findByText(t.clarifyProductType)).toBeVisible();
    const productTypes = screen.getByRole('group', {
      name: t.suggestedProductTypes,
    });
    await user.click(
      within(productTypes).getByRole('button', { name: '키보드' }),
    );
    expect(input).toHaveValue('선물로 좋은 거 추천해줘 키보드');

    server.use(
      http.post(endpoint, () => recommendationResponse('Keyboard answer')),
    );
    await user.click(screen.getByRole('button', { name: t.submit }));

    expect(await screen.findByText('Keyboard answer')).toBeVisible();
    expect(
      screen.queryByRole('region', { name: t.conditionSuggestionsTitle }),
    ).not.toBeInTheDocument();
  });

  it('조건을 덧붙이면 최대 길이를 넘는 경우에는 덧붙이지 않는다', async () => {
    server.use(
      http.post(endpoint, () =>
        recommendationResponse('Picked choices', {
          conditionSuggestions: {
            categories: [],
            filters: [{ name: '연결 방식', options: ['Bluetooth'] }],
          },
        }),
      ),
    );
    const { user, input } = renderAssistant();
    const longQuestion = '마'.repeat(495);
    fireEvent.change(input, { target: { value: longQuestion } });
    await user.click(screen.getByRole('button', { name: t.submit }));

    await user.click(await screen.findByRole('button', { name: 'Bluetooth' }));

    expect(input).toHaveValue(longQuestion);
  });

  it('미확인 조건과 적용되지 않은 비원화 가격을 안내한다', async () => {
    server.use(
      http.post(endpoint, () =>
        recommendationResponse('Verified choices', {
          intent: {
            categoryHint: 'mouse',
            hardRequirements: ['solar charging'],
            preferences: [],
            priority: ['solar charging'],
            summary: 'Internal intent summary',
            priceRange: { min: null, max: 100, currency: 'USD' },
          },
          mapping: {
            category: { id: 1, slug: 'mice' },
            hardRequirements: [],
            preferences: [],
            colors: [],
            unavailableColors: [],
            unmatchedHardRequirements: ['solar charging'],
            similarOptions: [],
            unmatchedPreferences: [],
          },
        }),
      ),
    );
    const { user, input } = renderAssistant();
    await user.type(input, '100달러 이하 태양광 마우스');
    await user.click(screen.getByRole('button', { name: t.submit }));

    expect(
      await screen.findByText(
        /일부 요청 조건은 현재 상품 데이터에서 확인할 수 없어/,
      ),
    ).toBeVisible();
    expect(screen.getByText(/원화로 확인되지 않은 가격 조건/)).toBeVisible();
    expect(screen.queryByText('solar charging')).not.toBeInTheDocument();
    expect(screen.getByText('90,000원')).toBeVisible();
    expect(screen.getByRole('link', { name: /상품 보기/ })).toHaveAttribute(
      'href',
      '/ko/products/mice/large-mouse',
    );
  });

  const colorMapping = {
    category: { id: 1, slug: 'mice' },
    hardRequirements: [],
    preferences: [],
    unmatchedHardRequirements: [],
    similarOptions: [],
    unmatchedPreferences: [],
  };
  const lilac = { colorId: 7, name_ko: '라일락', name_en: 'Lilac' };

  it('비슷한 계열 색상으로 찾은 결과임을 안내한다', async () => {
    server.use(
      http.post(endpoint, () =>
        recommendationResponse('Similar color choices', {
          mapping: {
            ...colorMapping,
            colors: [
              { requirement: 'purple color', match: 'similar', ...lilac },
            ],
            unavailableColors: [],
          },
        }),
      ),
    );
    const { user, input } = renderAssistant();
    await user.type(input, '보라색 마우스');
    await user.click(screen.getByRole('button', { name: t.submit }));

    expect(await screen.findByText(t.similarColors)).toBeVisible();
    expect(screen.getByText('Similar color choices')).toBeVisible();
    expect(
      screen.queryByText(t.partlyUnavailableColors),
    ).not.toBeInTheDocument();
  });

  it('정확한 옵션이 없어 가장 가까운 옵션으로 찾은 결과임을 안내한다', async () => {
    server.use(
      http.post(endpoint, () =>
        recommendationResponse('Nearest layout choices', {
          mapping: {
            ...colorMapping,
            colors: [],
            unavailableColors: [],
            similarOptions: [
              {
                requirement: '75% 배열',
                filterId: 6,
                filterOptionId: 40,
                name_ko: '65% 배열',
                name_en: '65-percent',
              },
            ],
          },
        }),
      ),
    );
    const { user, input } = renderAssistant();
    await user.type(input, '75% 배열 키보드');
    await user.click(screen.getByRole('button', { name: t.submit }));

    expect(await screen.findByText(t.similarOptions)).toBeVisible();
    expect(screen.getByText('Nearest layout choices')).toBeVisible();
    expect(
      screen.queryByText(t.unverifiedRequirements),
    ).not.toBeInTheDocument();
  });

  it('같거나 비슷한 색상이 없으면 결과 없이 색상 안내를 표시한다', async () => {
    server.use(
      http.post(endpoint, () =>
        recommendationResponse('Unexpected answer', {
          mapping: {
            ...colorMapping,
            colors: [],
            unavailableColors: ['gold color'],
          },
          candidates: [],
          recommendation: null,
        }),
      ),
    );
    const { user, input } = renderAssistant();
    await user.type(input, '금색 마우스');
    await user.click(screen.getByRole('button', { name: t.submit }));

    expect(await screen.findByText(t.unavailableColors)).toBeVisible();
    expect(screen.queryByText(t.noCandidates)).not.toBeInTheDocument();
    expect(
      screen.queryByText(t.partlyUnavailableColors),
    ).not.toBeInTheDocument();
    expect(screen.queryByText('gold color')).not.toBeInTheDocument();
  });

  it('일부 색상만 없으면 남은 색상의 추천과 함께 안내한다', async () => {
    server.use(
      http.post(endpoint, () =>
        recommendationResponse('Lilac choices', {
          mapping: {
            ...colorMapping,
            colors: [{ requirement: 'lilac color', match: 'exact', ...lilac }],
            unavailableColors: ['gold color'],
          },
        }),
      ),
    );
    const { user, input } = renderAssistant();
    await user.type(input, '금색이나 라일락 마우스');
    await user.click(screen.getByRole('button', { name: t.submit }));

    expect(await screen.findByText(t.partlyUnavailableColors)).toBeVisible();
    expect(screen.getByText('Lilac choices')).toBeVisible();
    expect(screen.queryByText(t.similarColors)).not.toBeInTheDocument();
  });

  const macMapping = {
    category: { id: 1, slug: 'mice' },
    hardRequirements: [],
    preferences: [],
    colors: [],
    unavailableColors: [],
    unmatchedHardRequirements: ['macOS support'],
    similarOptions: [],
    unmatchedPreferences: [],
  };
  const macRecommendation = (
    specEvidence: { requirement: string; quote: string }[],
  ) => ({
    answer: 'Spec choices',
    recommendations: [
      { productId: 20, reason: 'Listed for macOS.', specEvidence },
    ],
  });

  it('사양에서 확인한 문구를 보여주고 모든 추천이 확인하면 미확인 안내를 숨긴다', async () => {
    server.use(
      http.post(endpoint, () =>
        recommendationResponse('Spec choices', {
          mapping: macMapping,
          recommendation: macRecommendation([
            { requirement: 'macOS support', quote: 'macOS 12 이상' },
          ]),
        }),
      ),
    );
    const { user, input } = renderAssistant();
    await user.type(input, '맥에서 쓸 마우스');
    await user.click(screen.getByRole('button', { name: t.submit }));

    expect(
      await screen.findByText('사양에서 확인: “macOS 12 이상”'),
    ).toBeVisible();
    expect(
      screen.queryByText(t.unverifiedRequirements),
    ).not.toBeInTheDocument();
  });

  it('사양 근거가 없는 추천이 있으면 미확인 안내를 유지한다', async () => {
    server.use(
      http.post(endpoint, () =>
        recommendationResponse('Spec choices', {
          mapping: macMapping,
          recommendation: macRecommendation([]),
        }),
      ),
    );
    const { user, input } = renderAssistant();
    await user.type(input, '맥에서 쓸 마우스');
    await user.click(screen.getByRole('button', { name: t.submit }));

    expect(await screen.findByText(t.unverifiedRequirements)).toBeVisible();
    expect(screen.queryByText(/사양에서 확인/)).not.toBeInTheDocument();
  });
});
