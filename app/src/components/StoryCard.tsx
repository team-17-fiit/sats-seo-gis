// Príbehová karta na stránke miesta (S4-4, US-3, T4-09): krátky príbeh o histórii miesta
// so zdrojom a licenciou textu, voliteľne s vlastným obrázkom z Wikimedia Commons.
import CommonsPhoto from '@/components/CommonsPhoto';
import { T, type Locale } from '@/lib/i18n';
import { poiStory, type Poi } from '@/lib/pois';

export default function StoryCard({ poi, name, locale }: { poi: Poi; name: string; locale: Locale }) {
  const story = poiStory(poi, locale);
  if (!story) return null;
  const t = T[locale];
  const { source } = story;
  return (
    <section className="story-card" aria-labelledby="story-heading" id="story">
      <h2 id="story-heading">{t.storyHeading}</h2>
      {/* text je z nášho data/seed/stories.json (nie od používateľov), preto sa vypíše ako HTML */}
      {/* chýbajúci preklad: text ostane slovenský a čítačka ho prečíta po slovensky */}
      <div lang={story.lang !== locale ? story.lang : undefined}>
        {story.paragraphs.map((text, i) => <p key={i} dangerouslySetInnerHTML={{ __html: text }} />)}
      </div>
      {story.image && (
        <CommonsPhoto
          image={story.image}
          large={poiStory(poi, locale, 960)?.image}
          alt={name}
          locale={locale}
          className="place-image story-image"
        />
      )}
      <p className="note story-source">
        {source.links.length > 1 ? t.sources : t.source}:{' '}
        {source.links.map((link, i) => (
          <span key={link.url}>
            {i > 0 && ', '}
            <a href={link.url} rel="noopener noreferrer">{link.title}</a>
          </span>
        ))}
        {source.author && <> · {source.author}</>}
        {' · '}<a href={source.licenceUrl} rel="license noopener noreferrer">{source.licence}</a>
      </p>
    </section>
  );
}
