import type { ProductRecommendation } from './productRecommendation';
import type { ProductSearchCandidate } from './productSearchCandidate';
import type { ProductSearchIntent } from './productSearchIntent';
import type { ProductSearchMapping } from './productSearchMapping';

// Names the user can add to the question, offered when it gave nothing to check:
// product types when none was found, otherwise the options of its filters.
export type ConditionSuggestions = {
  categories: string[];
  filters: { name: string; options: string[] }[];
};

export type ProductAssistantResult = {
  intent: ProductSearchIntent;
  mapping: ProductSearchMapping;
  candidates: ProductSearchCandidate[];
  recommendation: ProductRecommendation | null;
  conditionSuggestions: ConditionSuggestions;
};
