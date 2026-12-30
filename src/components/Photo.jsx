// 고기 사진 <img> — 화면 크기에 맞는 WebP 파생본을 고르고, 못 쓰는 브라우저에서만 원본 JPEG 로 되돌아간다.
// 파생본은 scripts/build-photo-webp.py 가 public/photos/*.jpg 원본에서 만든다(원본 보존).
//
//   card   카드(16:9)        srcset 800w/1200w, 화면 폭에 맞춰 선택
//   detail 상세 모달(16:9)   srcset 800w/1200w, 기본 1200w
//   thumb  목록 썸네일(38~54px) 200px 단일 파일
const RENDITIONS = {
  card: {
    src: (stem) => `./photos/${stem}-800.webp`,
    srcSet: (stem) => `./photos/${stem}-800.webp 800w, ./photos/${stem}-1200.webp 1200w`,
    sizes: '(max-width: 600px) 100vw, (max-width: 980px) 50vw, 400px',
    loading: 'lazy',
  },
  detail: {
    src: (stem) => `./photos/${stem}-1200.webp`,
    srcSet: (stem) => `./photos/${stem}-800.webp 800w, ./photos/${stem}-1200.webp 1200w`,
    sizes: '(max-width: 600px) 100vw, 640px',
    loading: 'eager',
  },
  thumb: {
    src: (stem) => `./photos/${stem}-thumb.webp`,
    loading: 'lazy',
  },
};

function photoStem(file) {
  return String(file).replace(/\.jpe?g$/i, '');
}

export default function Photo({ file, variant = 'card', alt, ...rest }) {
  const rendition = RENDITIONS[variant] || RENDITIONS.card;
  const stem = photoStem(file);
  const handleError = (event) => {
    const img = event.currentTarget;
    if (img.dataset.photoFallback === '1') return;
    img.dataset.photoFallback = '1';
    img.removeAttribute('srcset');
    img.removeAttribute('sizes');
    img.src = `./photos/${file}`;
  };
  return (
    <img
      src={rendition.src(stem)}
      srcSet={rendition.srcSet ? rendition.srcSet(stem) : undefined}
      sizes={rendition.sizes}
      alt={alt}
      loading={rendition.loading}
      decoding="async"
      onError={handleError}
      {...rest}
    />
  );
}
