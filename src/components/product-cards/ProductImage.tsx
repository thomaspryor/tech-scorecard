import type { Product } from '@/lib/data-types';
import { DeviceIcon } from './DeviceIcon';

type Variant = 'hero' | 'thumb';

// Every tile is 3:4 on the studio background (#f3f3f5, the color scripts/lib/product-studio.js bakes into each
// photo), so photos and the no-photo tile look like one set.
// `sizes` is the slot's rendered width: the hero is w-28 (112px) on phones and sm:w-44 (176px)
// on the product page, so small screens can take the 300px thumbnail.
const SIZE: Record<Variant, { width: number; height: number; sizes?: string }> = {
  hero: { width: 600, height: 800, sizes: '(min-width: 640px) 176px, 112px' },
  thumb: { width: 300, height: 400 },
};

/**
 * The brand's press photo when the product has one, otherwise a tile with a drawing of the kind of device and the brand.
 * `priority` loads the image straight away (the product page hero); everything else loads lazily.
 */
export function ProductImage({
  product,
  variant = 'thumb',
  priority = false,
  className = 'h-full w-full',
}: {
  product: Pick<Product, 'brand' | 'name' | 'image'> & { art?: Pick<Product['art'], 'kind'> };
  variant?: Variant;
  priority?: boolean;
  className?: string;
}) {
  const { image } = product;
  if (!image)
    return (
      <div
        role="img"
        aria-label={`${product.name}, no photo yet`}
        className={`${className} flex flex-col items-center justify-center gap-[6%] bg-[#f3f3f5] p-2 text-center`}
      >
        <DeviceIcon kind={product.art?.kind} className="w-[42%] max-w-24 text-[#b9b9c2]" />
        <span className="max-w-full truncate text-[10px] font-semibold uppercase tracking-[0.12em] text-[#8e8e98]">
          {product.brand}
        </span>
      </div>
    );
  const { width, height, sizes } = SIZE[variant];
  const img = (
    // eslint-disable-next-line @next/next/no-img-element -- static export, files are pre-sized WebP
    <img
      src={variant === 'hero' ? image.src : image.thumb}
      srcSet={sizes ? `${image.thumb} 300w, ${image.src} 800w` : undefined}
      sizes={sizes}
      alt={image.alt}
      width={width}
      height={height}
      loading={priority ? 'eager' : 'lazy'}
      decoding={priority ? 'sync' : 'async'}
      className="h-full w-full object-contain"
    />
  );
  return (
    <div className={`${className} bg-[#f3f3f5]`}>
      {/* React turns an eager <img> into a preload hint in the page's prefetch data, so every product link
          scrolled past would download that product's photo. Inside <picture> it emits no hint. */}
      {priority ? <picture className="contents">{img}</picture> : img}
    </div>
  );
}
