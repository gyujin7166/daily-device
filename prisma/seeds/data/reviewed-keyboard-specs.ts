import keyboardSpecs from './keyboard-specs.json';

type KeyboardSpecLine = {
  ko: string;
  en: string;
  // image: seen in the product images. fictional: made up for this portfolio.
  source: string;
};

type KeyboardSpecOption = { option: string; source: string };

type KeyboardSpecEntry = {
  name: string;
  reviewed: boolean;
  filters: {
    connection: KeyboardSpecOption[];
    typingFeel: KeyboardSpecOption[];
  };
  details: Record<KeyboardSpecSectionKey, KeyboardSpecLine[]>;
};

type KeyboardSpecSectionKey = (typeof sections)[number]['key'];

// The key features of the category template are split into three sections, so
// that each one fits in the 191 characters of ProductDetail.specification. The
// English titles match the maps in seed-i18n.ts and seed-product-detail-i18n.ts.
const sections = [
  {
    key: 'dimensions',
    titleId: 1,
    middle: { ko: '규격', en: 'Dimensions' },
    sub: { ko: '제품 크기', en: 'Product Size' },
  },
  {
    key: 'keys',
    titleId: 1,
    middle: { ko: '기술 사양', en: 'Technical Specifications' },
    sub: { ko: '배열과 키', en: 'Layout & Keys' },
  },
  {
    key: 'connection',
    titleId: 1,
    middle: { ko: '기술 사양', en: 'Technical Specifications' },
    sub: { ko: '연결과 전원', en: 'Connection & Power' },
  },
  {
    key: 'design',
    titleId: 1,
    middle: { ko: '기술 사양', en: 'Technical Specifications' },
    sub: { ko: '디자인과 편의', en: 'Design & Convenience' },
  },
  {
    key: 'compatibility',
    titleId: 2,
    middle: null,
    sub: { ko: '호환성', en: 'Compatibility' },
  },
  {
    key: 'inTheBox',
    titleId: 3,
    middle: null,
    sub: { ko: '구성품', en: 'In the Box' },
  },
  {
    key: 'support',
    titleId: 4,
    middle: null,
    sub: { ko: '지원', en: 'Support' },
  },
] as const;

const specsBySlug: Record<string, KeyboardSpecEntry> = keyboardSpecs.products;

const englishByKorean = new Map(
  Object.values(specsBySlug).flatMap(({ details }) =>
    Object.values(details).flatMap((lines) =>
      lines.map(({ ko, en }): [string, string] => [ko, en]),
    ),
  ),
);

/**
 * Returns the keyboard's filter options and specifications only after a person
 * has reviewed them, so drafts never reach a database.
 */
export const getReviewedKeyboardSpec = (slug: string) => {
  const entry = specsBySlug[slug];

  if (!entry?.reviewed) {
    return undefined;
  }

  return {
    // FilterOption name_en values.
    connection: entry.filters.connection.map(({ option }) => option),
    typingFeel: entry.filters.typingFeel.map(({ option }) => option),
    details: sections.map(({ key, ...section }) => ({
      ...section,
      lines: entry.details[key],
    })),
  };
};

export const getReviewedKeyboardSpecSlugs = () =>
  Object.keys(specsBySlug).filter((slug) => getReviewedKeyboardSpec(slug));

export const translateKeyboardSpecLine = (line: string) =>
  englishByKorean.get(line);
