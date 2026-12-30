import { IMAGE_FALLBACK_URL } from '@shared/constants/images';

export type CloudinaryImageVariant =
  | 'categoryThumbnail'
  | 'hero'
  | 'homeCard'
  | 'orderThumbnail'
  | 'productCard'
  | 'productDetail'
  | 'productThumbnail'
  | 'reviewPreview'
  | 'reviewDetail'
  | 'reviewBlurPlaceholder';
export type CloudinaryReviewImageVariant = 'preview' | 'detail';

const CLOUDINARY_UPLOAD_PATH = '/image/upload/';

const CLOUDINARY_IMAGE_TRANSFORMATIONS: Record<CloudinaryImageVariant, string> =
  {
    categoryThumbnail: 'c_limit,w_480,q_auto,f_auto',
    hero: 'c_limit,w_1920,q_auto,f_auto',
    homeCard: 'c_limit,w_1200,q_auto,f_auto',
    orderThumbnail: 'c_limit,w_320,q_auto,f_auto',
    productCard: 'c_limit,w_640,q_auto,f_auto',
    productDetail: 'c_limit,w_1200,q_auto,f_auto',
    productThumbnail: 'c_limit,w_240,q_auto,f_auto',
    reviewPreview: 'c_fill,g_auto,w_320,h_320,q_auto,f_auto',
    reviewDetail: 'c_limit,w_1200,q_auto,f_auto',
    reviewBlurPlaceholder: 'c_fill,g_auto,w_48,h_48,q_50,f_auto',
  };

const REVIEW_IMAGE_VARIANT_MAP: Record<
  CloudinaryReviewImageVariant,
  CloudinaryImageVariant
> = {
  preview: 'reviewPreview',
  detail: 'reviewDetail',
};

export const isCloudinaryImageUrl = (imageUrl: string) => {
  try {
    const url = new URL(imageUrl);

    return (
      url.hostname === 'res.cloudinary.com' &&
      url.pathname.includes(CLOUDINARY_UPLOAD_PATH)
    );
  } catch {
    return false;
  }
};

/**
 * 우리 Cloudinary 계정에 업로드된 이미지인지 확인한다.
 * 서버가 이 주소로 직접 요청을 보내므로 호스트뿐 아니라 계정과 업로드 경로까지 제한한다.
 */
export const isOwnCloudinaryUploadUrl = (imageUrl: string) => {
  const cloudName = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;

  if (!cloudName) {
    return false;
  }

  try {
    const url = new URL(imageUrl);

    return (
      url.origin === 'https://res.cloudinary.com' &&
      url.pathname.startsWith(`/${cloudName}${CLOUDINARY_UPLOAD_PATH}`)
    );
  } catch {
    return false;
  }
};

/**
 * 관리자가 입력한 주소를 next/image로 표시할 수 있는지 확인한다.
 * 허용되지 않은 주소는 렌더링 중 예외를 던져 페이지 전체를 실패시키므로 저장 전에 막는다.
 */
export const isDisplayableImageUrl = (imageUrl: string) =>
  /^\/(?!\/)[^?\\]*$/.test(imageUrl) ||
  (imageUrl.startsWith('https://') && isCloudinaryImageUrl(imageUrl));

/**
 * 이미 저장된 주소를 렌더링해도 예외가 나지 않는지 확인한다.
 * 저장 검증보다 넓게, 예전에 저장된 http Cloudinary 주소와 업로드 전 미리보기(blob, data)도 허용한다.
 */
export const isRenderableImageUrl = (imageUrl: string) =>
  isDisplayableImageUrl(imageUrl) ||
  isCloudinaryImageUrl(imageUrl) ||
  /^(blob|data):/.test(imageUrl);

const hasCloudinaryTransformation = (imageUrl: string) => {
  const [, pathAfterUpload] = imageUrl.split(CLOUDINARY_UPLOAD_PATH);
  const firstPathSegment = pathAfterUpload?.split('/')[0] ?? '';

  return firstPathSegment.includes(',') || /^[a-z]_.+/.test(firstPathSegment);
};

/**
 * Cloudinary URL인 경우에만 transformation을 삽입한다.
 * DB에는 원본 URL을 유지하고, 화면의 표시 크기에 맞는 변환 URL만 렌더링 단계에서 사용한다.
 * 표시할 수 없는 주소는 페이지 전체가 실패하지 않도록 기본 이미지로 대체한다.
 */
export const getCloudinaryImageUrl = (
  imageUrl: string,
  variant: CloudinaryImageVariant,
) => {
  if (!isRenderableImageUrl(imageUrl)) {
    return IMAGE_FALLBACK_URL;
  }

  if (
    !isCloudinaryImageUrl(imageUrl) ||
    hasCloudinaryTransformation(imageUrl)
  ) {
    return imageUrl;
  }

  const transformation = CLOUDINARY_IMAGE_TRANSFORMATIONS[variant];

  return imageUrl.replace(
    CLOUDINARY_UPLOAD_PATH,
    `${CLOUDINARY_UPLOAD_PATH}${transformation}/`,
  );
};

export const getCloudinaryReviewImageUrl = (
  imageUrl: string,
  variant: CloudinaryReviewImageVariant,
) => {
  return getCloudinaryImageUrl(imageUrl, REVIEW_IMAGE_VARIANT_MAP[variant]);
};
