/**
 * Asks Gemini which physical features are visible on each keyboard, from all of
 * its images, and saves the answers to a JSON file for review. It only reads
 * the database in .env.local and never writes to it.
 *
 *   npm run ai:extract:keyboard-features
 *   npm run ai:extract:keyboard-features -- --limit=3
 *   npm run ai:extract:keyboard-features -- --only=aster-keys-mini
 *   npm run ai:extract:keyboard-features -- --force
 *
 * Products already in the file are skipped unless --force is given. Each
 * analyzed product costs one Gemini request.
 */
import '../prisma/seeds/load-env';

import path from 'node:path';

import { z } from 'zod';

import prisma from '../prisma/prismaClientSingleton';
import { GeminiError } from '../src/shared/lib/gemini/geminiError';
import { generateGeminiStructuredOutput } from '../src/shared/lib/gemini/generateGeminiText';

import {
  fetchImage,
  parseExtractionArgs,
  readExtractionFile,
  REQUEST_INTERVAL_MS,
  sleep,
  writeExtractionFile,
} from './extractionHelpers';

import type { ExtractionFile } from './extractionHelpers';
import type { Interactions } from '@google/genai';

const CATEGORY_SLUG = 'keyboards';
const OUTPUT_PATH = path.resolve(
  __dirname,
  '../prisma/seeds/data/keyboard-features.json',
);

const visibilitySchema = z.enum(['yes', 'no', 'unknown']);

const featuresAnswerSchema = z.object({
  keyProfile: z.enum(['high', 'low', 'unknown']),
  attachedCable: visibilitySchema,
  usbCPort: visibilitySchema,
  tiltFeet: visibilitySchema,
  knob: visibilitySchema,
  statusLights: visibilitySchema,
  keyLegends: visibilitySchema,
  keyBacklight: visibilitySchema,
  woodAccents: visibilitySchema,
  evidence: z
    .string()
    .describe('Two to four Korean sentences naming what was seen.'),
});

type FeaturesEntry = z.infer<typeof featuresAnswerSchema> & {
  name: string;
  imageCount: number;
  model: string;
  analyzedAt: string;
  // Set to true by hand after checking the entry.
  reviewed: boolean;
};

const PROMPT = `You list the physical features visible on one keyboard sold in a shop. All images show the same product, sometimes in several colors and from several sides.

Features:
- keyProfile: high for tall sculpted keycaps that stand well above the case, like most desktop mechanical keyboards. low for thin flat keys like a laptop.
- attachedCable: a cable fixed to or plugged into the keyboard.
- usbCPort: a USB-C style port (small oval opening) on the case, usually in a rear view.
- tiltFeet: fold-out height feet on the bottom. Flat rubber pads are not feet.
- knob: a rotary knob.
- statusLights: indicator lights or their marks (Num, Caps, Scroll).
- keyLegends: letters printed on the keycaps.
- keyBacklight: light shining through or between the keys.
- woodAccents: wooden parts on the keyboard itself, not the desk.

Rules:
- yes only when you can see it. no only when the images clearly show the place where it would be and it is not there.
- unknown when no image shows that place. Without a rear view usbCPort is unknown. Without a bottom or side view tiltFeet is unknown.
- Judge only the keyboard, not other objects on the desk.
- Never guess from typical products.
- Write evidence in Korean.`;

function findKeyboards() {
  return prisma.product.findMany({
    where: { category: { slug: CATEGORY_SLUG } },
    orderBy: { id: 'asc' },
    select: {
      slug: true,
      name_en: true,
      ProductImage: {
        orderBy: [{ isMain: 'desc' }, { order: 'asc' }],
        select: { image_url: true },
      },
    },
  });
}

async function analyzeProduct(
  product: Awaited<ReturnType<typeof findKeyboards>>[number],
) {
  const images: Interactions.Content[] = [];
  for (const { image_url } of product.ProductImage) {
    const image = await fetchImage(image_url);
    if (image) {
      images.push(image);
    }
  }

  if (images.length === 0) {
    throw new Error('No images to analyze.');
  }

  // The name is left out because names such as "Slim" are not evidence.
  const answer = await generateGeminiStructuredOutput(
    [{ type: 'text', text: PROMPT }, ...images],
    featuresAnswerSchema,
    { thinkingLevel: 'low' },
  );

  return { answer, imageCount: images.length };
}

async function main() {
  const { limit, only, force } = parseExtractionArgs(process.argv.slice(2));
  const model = process.env.GEMINI_MODEL?.trim() || 'gemini-3.5-flash-lite';
  const file: ExtractionFile<FeaturesEntry> = await readExtractionFile(
    OUTPUT_PATH,
    CATEGORY_SLUG,
  );
  const keyboards = (await findKeyboards()).filter(
    (product) =>
      !only ||
      only.includes(product.slug.toLowerCase()) ||
      only.includes(product.name_en.toLowerCase()),
  );
  const pending = keyboards
    .filter((product) => force || !file.products[product.slug])
    .slice(0, limit);

  console.log(
    `${keyboards.length} keyboards found, ${pending.length} to analyze with ${model}.`,
  );

  for (const [index, product] of pending.entries()) {
    if (index > 0) {
      await sleep(REQUEST_INTERVAL_MS);
    }

    console.log(`[${index + 1}/${pending.length}] ${product.name_en}`);

    try {
      const { answer, imageCount } = await analyzeProduct(product);
      file.products[product.slug] = {
        name: product.name_en,
        ...answer,
        imageCount,
        model,
        analyzedAt: new Date().toISOString(),
        reviewed: false,
      };
      // Save after each product so a stopped run keeps its results.
      await writeExtractionFile(OUTPUT_PATH, file);
      const { evidence, ...features } = answer;
      console.log(`  ${JSON.stringify(features)}\n  ${evidence}`);
    } catch (error) {
      if (error instanceof GeminiError && error.status === 429) {
        console.error('  Rate limit reached. Run again later to continue.');
        break;
      }

      const message = error instanceof Error ? error.message : String(error);
      console.error(`  Failed: ${message}`);
      process.exitCode = 1;
    }
  }

  console.log(`\nSaved to ${path.relative(process.cwd(), OUTPUT_PATH)}`);
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
