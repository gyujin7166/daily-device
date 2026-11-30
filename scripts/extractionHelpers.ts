import { readFile, writeFile } from 'node:fs/promises';

import { getCloudinaryImageUrl } from '../src/shared/lib/utils/cloudinaryImage';

import type { Interactions } from '@google/genai';

// Stays under 10 requests a minute, below the free-tier limit of Flash models.
export const REQUEST_INTERVAL_MS = 6500;

export type ExtractionFile<Entry> = {
  category: string;
  products: Record<string, Entry>;
};

export function parseExtractionArgs(argv: string[]) {
  const getValue = (name: string) =>
    argv.find((arg) => arg.startsWith(`--${name}=`))?.split('=')[1];
  const limit = Number(getValue('limit'));
  const only = getValue('only')
    ?.split(',')
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);

  return {
    limit: Number.isInteger(limit) && limit > 0 ? limit : undefined,
    only: only && only.length > 0 ? only : undefined,
    force: argv.includes('--force'),
  };
}

export async function readExtractionFile<Entry>(
  filePath: string,
  category: string,
): Promise<ExtractionFile<Entry>> {
  try {
    return JSON.parse(
      await readFile(filePath, 'utf8'),
    ) as ExtractionFile<Entry>;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return { category, products: {} };
    }

    throw error;
  }
}

export async function writeExtractionFile<Entry>(
  filePath: string,
  file: ExtractionFile<Entry>,
) {
  const products = Object.fromEntries(
    Object.entries(file.products).sort(([left], [right]) =>
      left.localeCompare(right),
    ),
  );

  await writeFile(
    filePath,
    `${JSON.stringify({ ...file, products }, null, 2)}\n`,
  );
}

export async function fetchImage(
  imageUrl: string,
): Promise<Interactions.Content | null> {
  const response = await fetch(
    getCloudinaryImageUrl(imageUrl, 'productDetail'),
  );
  const mimeType = response.headers.get('content-type')?.split(';')[0] ?? '';

  if (!response.ok || !mimeType.startsWith('image/')) {
    console.warn(`  Image skipped (${response.status} ${mimeType}).`);
    return null;
  }

  const data = Buffer.from(await response.arrayBuffer()).toString('base64');

  return { type: 'image', data, mime_type: mimeType };
}

export function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
