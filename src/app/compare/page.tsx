import Link from 'next/link';
import type { Metadata } from 'next';
import { getMatchups } from '@/lib/compare';
import { MatchupLinks } from '@/components/MatchupLinks';
import { CATEGORY_ORDER, CATEGORY_PLURAL } from '@/lib/format';
import { JsonLd } from '@/components/JsonLd';
import { breadcrumbLd, itemListLd, socialMeta } from '@/lib/seo';

const TITLE = 'Tech comparisons: head-to-head critic scores';
const DESCRIPTION =
  'Phones, laptops, earbuds, watches and more compared side by side: which one critics prefer, what is different, and how each outlet scored both.';

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: '/compare/' },
  ...socialMeta(TITLE, DESCRIPTION, '/compare/'),
};

export default function CompareIndex() {
  const all = getMatchups();
  const groups = CATEGORY_ORDER.map((c) => ({ c, items: all.filter((m) => m.a.category === c) })).filter(
    (g) => g.items.length > 0,
  );
  return (
    <div className="mx-auto max-w-3xl px-4 pb-4 pt-6 sm:px-6">
      <JsonLd
        data={[
          breadcrumbLd([
            { name: 'Home', path: '/' },
            { name: 'Compare', path: '/compare/' },
          ]),
          itemListLd(
            'Tech comparisons',
            all.map((m) => ({ name: `${m.a.name} vs ${m.b.name}`, path: `/compare/${m.slug}/` })),
          ),
        ]}
      />
      <nav aria-label="Breadcrumb" className="mb-4 text-sm text-ink-faint">
        <Link href="/" className="hover:text-ink">
          Home
        </Link>
        <span className="mx-2">/</span>
        <span className="text-ink">Compare</span>
      </nav>
      <h1 className="text-3xl font-extrabold leading-tight sm:text-4xl sm:leading-10">Head-to-head comparisons</h1>
      <p className="mt-3 max-w-[65ch] leading-relaxed text-ink-muted">
        {all.length} pairs people weigh against each other, each with which one critics prefer, what is different, and
        how every outlet that reviewed both scored them.
      </p>
      {groups.map(({ c, items }) => (
        <section key={c} className="mt-8" aria-labelledby={`cmp-${c}`}>
          <h2 id={`cmp-${c}`} className="mb-3 text-lg font-bold">
            {CATEGORY_PLURAL[c]}
          </h2>
          <MatchupLinks items={items} />
        </section>
      ))}
    </div>
  );
}
