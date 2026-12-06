// Fotka z Wikimedia Commons s atribúciou (T3-13). Používa ju stránka miesta aj príbehová karta (T4-09).
// Foto sa načíta až po rozbalení: lazy obrázok v zatvorenom <details> prehliadač nesťahuje, takže pri
// načítaní stránky nejde žiadna požiadavka na Wikimedia (cookies tretej strany – Lighthouse best practices).
import { T, type Locale } from '@/lib/i18n';
import type { PoiImage } from '@/lib/pois';

type Props = { image: PoiImage; large?: PoiImage | null; alt: string; locale: Locale; className?: string };

export default function CommonsPhoto({ image, large, alt, locale, className = 'place-image' }: Props) {
  const t = T[locale];
  return (
    <figure className={className}>
      <details>
        <summary><span className="show">{t.showPhoto}</span><span className="hide">{t.hidePhoto}</span></summary>
        {/* statický export: obrázok ide priamo z Commons, next/image by ho aj tak neoptimalizoval */}
        <picture>
          {/* na mobile 500 px, na širšej obrazovke ostrejších 960 px */}
          {large && <source media="(min-width: 600px)" srcSet={large.src} />}
          <img src={image.src} alt={alt} width={960} height={640} loading="lazy" decoding="async" />
        </picture>
      </details>
      <figcaption>
        {t.photo}{image.author && <>: {image.author}</>}
        {image.licence && (
          <> · {image.licenceUrl
            ? <a href={image.licenceUrl} rel="license noopener noreferrer">{image.licence}</a>
            : image.licence}</>
        )}
        {' · '}<a href={image.page} rel="noopener noreferrer">Wikimedia Commons</a>
      </figcaption>
    </figure>
  );
}
