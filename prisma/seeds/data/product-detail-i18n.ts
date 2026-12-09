/**
 * English text for ProductDetail rows. Titles, lines in the reviewed keyboard
 * and product spec tables, and "label: value" lines with a known Korean label
 * are translated; other lines are kept as they are.
 */
import { productSpecEnglishByKorean } from './product-spec-english';
import { translateKeyboardSpecLine } from './reviewed-keyboard-specs';

const productDetailEnglishTitleByKorean: Record<string, string> = {
  구성품: 'In the Box',
  규격: 'Dimensions',
  기술: 'Technology',
  기술사양: 'Technical Specifications',
  지원: 'Support',
  주요기능: 'Key Features',
  제품크기: 'Product Size',
  호환성: 'Compatibility',
  '기술 사양': 'Technical Specifications',
  '제품 크기': 'Product Size',
  '주요 기능': 'Key Features',
  '배열과 키': 'Layout & Keys',
  '연결과 전원': 'Connection & Power',
  '디자인과 편의': 'Design & Convenience',
};

const productDetailEnglishSpecByKorean: Record<string, string> = {
  구성품: 'Included items',
  길이: 'Length',
  깊이: 'Depth',
  너비: 'Width',
  높이: 'Height',
  두께: 'Thickness',
  무게: 'Weight',
  지원: 'Support',
  호환성: 'Compatibility',
  기술사양: 'Technical specifications',
  주요기능: 'Key features',
  제품크기: 'Product dimensions',
  케이스너비: 'Case width',
  케이스높이: 'Case height',
  위성스피커높이: 'Satellite speaker height',
  '기술 사양': 'Technical specifications',
  '주요 기능': 'Key features',
  '제품 크기': 'Product dimensions',
  '케이스 너비': 'Case width',
  '케이스 높이': 'Case height',
  '위성 스피커 높이': 'Satellite speaker height',
};

const compactKoreanKey = (value: string) => value.replace(/\s+/g, '');

export const normalizeEnglishProductDetailTitle = (value: string | null) => {
  if (!value) {
    return null;
  }

  return (
    productDetailEnglishTitleByKorean[value] ??
    productDetailEnglishTitleByKorean[compactKoreanKey(value)] ??
    value
  );
};

export const normalizeEnglishProductDetailSpecification = (
  specification: string | null,
) => {
  if (!specification) {
    return null;
  }

  try {
    const parsed = JSON.parse(specification);

    if (!Array.isArray(parsed)) {
      return specification;
    }

    return JSON.stringify(
      parsed.map((item) => {
        if (typeof item !== 'string') {
          return item;
        }

        const englishLine =
          translateKeyboardSpecLine(item) ?? productSpecEnglishByKorean[item];

        if (englishLine) {
          return englishLine;
        }

        const separatorIndex = item.indexOf(':');

        if (separatorIndex === -1) {
          return (
            productDetailEnglishSpecByKorean[item] ??
            productDetailEnglishSpecByKorean[compactKoreanKey(item)] ??
            item
          );
        }

        const label = item.slice(0, separatorIndex).trim();
        const value = item.slice(separatorIndex + 1).trim();
        const translatedLabel =
          productDetailEnglishSpecByKorean[label] ??
          productDetailEnglishSpecByKorean[compactKoreanKey(label)] ??
          label;

        return `${translatedLabel}: ${value}`;
      }),
    );
  } catch {
    return specification;
  }
};
