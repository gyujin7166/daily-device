import { PrismaClient } from '@prisma/client';
import { config } from 'dotenv';

config({ path: '.env.local' });

import {
  normalizeEnglishProductDetailSpecification,
  normalizeEnglishProductDetailTitle,
} from './data/product-detail-i18n';

const prisma = new PrismaClient();

async function seedProductDetailI18n() {
  const details = await prisma.productDetail.findMany({
    select: {
      id: true,
      title_middle: true,
      title_sub: true,
      specification: true,
      note: true,
    },
  });

  const detailIds = details.map((detail) => detail.id);
  const translations = details.flatMap((detail) => [
    {
      detailId: detail.id,
      locale: 'ko',
      title_middle: detail.title_middle,
      title_sub: detail.title_sub,
      specification: detail.specification,
      note: detail.note,
    },
    {
      detailId: detail.id,
      locale: 'en',
      title_middle: normalizeEnglishProductDetailTitle(detail.title_middle),
      title_sub: normalizeEnglishProductDetailTitle(detail.title_sub),
      specification: normalizeEnglishProductDetailSpecification(
        detail.specification,
      ),
      note: detail.note,
    },
  ]);

  if (detailIds.length === 0) {
    console.log('No ProductDetail rows found.');
    return;
  }

  await prisma.$transaction([
    prisma.productDetailTranslation.deleteMany({
      where: {
        detailId: { in: detailIds },
      },
    }),
    prisma.productDetailTranslation.createMany({
      data: translations,
    }),
  ]);

  console.log(`Synced ProductDetail translations: ${details.length}`);
}

seedProductDetailI18n()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (error) => {
    console.error('ProductDetail i18n seeding failed:', error);
    await prisma.$disconnect();
    process.exit(1);
  });
