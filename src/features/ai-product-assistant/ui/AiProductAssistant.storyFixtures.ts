import type { ProductAssistantResult } from '../model/productAssistantResult';

const intent: ProductAssistantResult['intent'] = {
  categoryHint: 'mouse',
  hardRequirements: ['wireless'],
  preferences: ['quiet clicks'],
  priority: ['wireless', 'quiet clicks'],
  priceRange: { min: null, max: 100000, currency: 'KRW' },
  summary: 'A quiet wireless mouse under 100,000 KRW.',
};

const mapping: ProductAssistantResult['mapping'] = {
  category: { id: 2, slug: 'mice' },
  hardRequirements: [
    { requirement: 'wireless', filterId: 3, filterOptionId: 11 },
  ],
  preferences: [
    { requirement: 'quiet clicks', filterId: 4, filterOptionId: 15 },
  ],
  colors: [],
  unavailableColors: [],
  similarOptions: [],
  unmatchedHardRequirements: [],
  unmatchedPreferences: [],
};

const candidates: ProductAssistantResult['candidates'] = [
  {
    id: 102,
    name: 'Daily Device Wireless Mouse',
    slug: 'daily-device-wireless-mouse',
    description: 'A lightweight wireless mouse for everyday productivity.',
    categorySlug: 'mice',
    originalPrice: 79000,
    discountedPrice: 59250,
    discountRate: 25,
    matchedPreferences: ['quiet clicks'],
  },
  {
    id: 104,
    name: 'Breeze Silent Mouse',
    slug: 'breeze-silent-mouse',
    description: 'A silent-click mouse for shared offices.',
    categorySlug: 'mice',
    originalPrice: 45000,
    discountedPrice: 45000,
    discountRate: 0,
    matchedPreferences: ['quiet clicks'],
  },
];

const noConditionSuggestions: ProductAssistantResult['conditionSuggestions'] = {
  categories: [],
  filters: [],
};

export const recommendedResult: ProductAssistantResult = {
  intent,
  mapping,
  candidates,
  recommendation: {
    answer:
      '무선 연결과 조용한 클릭을 모두 확인할 수 있는 마우스 2개를 골랐어요. 할인 중인 제품을 먼저 살펴보세요.',
    recommendations: [
      {
        productId: 102,
        reason:
          '무선 연결을 지원하고, 현재 할인 중이라 예산 안에서 구매할 수 있어요.',
        specEvidence: [],
      },
      {
        productId: 104,
        reason: '저소음 클릭을 지원해 조용한 사무실에서 쓰기 좋아요.',
        specEvidence: [],
      },
    ],
  },
  conditionSuggestions: noConditionSuggestions,
};

export const resultWithNotices: ProductAssistantResult = {
  ...recommendedResult,
  intent: {
    ...intent,
    hardRequirements: ['wireless', 'ergonomic for small hands'],
    priceRange: { min: null, max: 80, currency: 'USD' },
  },
  mapping: {
    ...mapping,
    unmatchedHardRequirements: ['ergonomic for small hands'],
  },
};

export const noCandidatesResult: ProductAssistantResult = {
  intent,
  mapping,
  candidates: [],
  recommendation: null,
  conditionSuggestions: noConditionSuggestions,
};

export const similarColorResult: ProductAssistantResult = {
  ...recommendedResult,
  intent: {
    ...intent,
    hardRequirements: ['wireless', 'navy color'],
    priority: ['navy color', 'wireless'],
  },
  mapping: {
    ...mapping,
    colors: [
      {
        requirement: 'navy color',
        colorId: 7,
        match: 'similar',
        name_ko: '블루',
        name_en: 'Blue',
      },
    ],
  },
  recommendation: {
    answer:
      '네이비와 가까운 블루 색상의 무선 마우스를 골랐어요. 조용한 클릭도 함께 확인했어요.',
    recommendations: [
      {
        productId: 104,
        reason: '블루 색상이고 저소음 클릭을 지원해요.',
        specEvidence: [],
      },
    ],
  },
};

export const unavailableColorResult: ProductAssistantResult = {
  intent: {
    ...intent,
    hardRequirements: ['wireless', 'gold color'],
    priority: ['gold color', 'wireless'],
  },
  mapping: { ...mapping, unavailableColors: ['gold color'] },
  candidates: [],
  recommendation: null,
  conditionSuggestions: noConditionSuggestions,
};

export const specEvidenceResult: ProductAssistantResult = {
  ...recommendedResult,
  intent: {
    ...intent,
    hardRequirements: ['wireless', 'macOS support'],
    priority: ['wireless', 'macOS support'],
  },
  mapping: { ...mapping, unmatchedHardRequirements: ['macOS support'] },
  recommendation: {
    answer:
      '무선 연결을 확인했고, 상품 사양에서 macOS 지원도 확인한 마우스를 골랐어요.',
    recommendations: [
      {
        productId: 102,
        reason: '무선 연결을 지원하고 사양에 macOS 지원이 적혀 있어요.',
        specEvidence: [
          { requirement: 'macOS support', quote: 'macOS 12 이상' },
        ],
      },
    ],
  },
};

// A question with no condition to check, so the result offers the mouse filters.
export const conditionSuggestionsResult: ProductAssistantResult = {
  ...recommendedResult,
  intent: {
    ...intent,
    hardRequirements: [],
    preferences: [],
    priority: [],
    priceRange: { min: null, max: null, currency: null },
  },
  mapping: { ...mapping, hardRequirements: [], preferences: [] },
  conditionSuggestions: {
    categories: [],
    filters: [
      { name: '연결 방식', options: ['Bluetooth', 'USB 수신기', '유선'] },
      { name: '손 크기', options: ['작음', '보통', '큼'] },
      { name: '주 사용손', options: ['오른손', '왼손', '양손'] },
    ],
  },
};
