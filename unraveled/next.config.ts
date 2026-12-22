import type { NextConfig } from "next";
import path from "path";

// Slugs generated before slugify() transliterated accented Unicode (e.g. "chav-n-de-hu-ntar"
// instead of "chavin-de-huantar") — permanent redirects to the corrected slugs.
const SLUG_FIXES: Array<[string, string]> = [
  ["/people/ren-descartes", "/people/rene-descartes"],
  ["/people/erich-von-d-niken", "/people/erich-von-daniken"],
  ["/people/ale-hrdli-ka", "/people/ales-hrdlicka"],
  ["/people/ren-girard", "/people/rene-girard"],
  ["/people/semir-osmanagi", "/people/semir-osmanagic"],
  ["/people/jacques-vall-e", "/people/jacques-vallee"],
  ["/people/jos-gabriel-funes", "/people/jose-gabriel-funes"],
  ["/people/niccol-tartaglia", "/people/niccolo-tartaglia"],
  ["/institutions/h-k-le-a", "/institutions/hokule-a"],
  ["/institutions/g-bekli-tepe", "/institutions/gobekli-tepe"],
  ["/institutions/chav-n-de-hu-ntar", "/institutions/chavin-de-huantar"],
];

// Slugs generated before slugify() stripped apostrophes (e.g. "can-t-reproduce"
// instead of "cant-reproduce") — permanent redirects to the corrected slugs.
const APOSTROPHE_SLUG_FIXES: Array<[string, string]> = [
  ["/people/k-inich-janaab-pakal", "/people/kinich-janaab-pakal"],
  ["/people/pierre-d-arcis", "/people/pierre-darcis"],
  ["/people/jean-le-rond-d-alembert", "/people/jean-le-rond-dalembert"],
  ["/institutions/u-s-army-surgeon-general-s-office", "/institutions/u-s-army-surgeon-generals-office"],
  ["/institutions/smithsonian-institution-s-bureau-of-ethnology", "/institutions/bureau-of-american-ethnology"],
  ["/institutions/smithsonian-institution-s-bureau-of-american-ethnology", "/institutions/bureau-of-american-ethnology"],
  ["/institutions/l-osservatore-romano", "/institutions/losservatore-romano"],
  ["/topics/the-restrainer-and-the-mimic-peter-thiel-s-secret-antichrist-lectures-and-the-theology-of-silicon-valley-power", "/topics/the-restrainer-and-the-mimic-peter-thiels-secret-antichrist-lectures-and-the-theology-of-silicon-valley-power"],
  ["/topics/god-s-eye-on-the-universe-the-vatican-s-telescope-sacred-mountains-and-the-question-of-alien-baptism", "/topics/gods-eye-on-the-universe-the-vaticans-telescope-sacred-mountains-and-the-question-of-alien-baptism"],
  ["/topics/the-shroud-of-turin-the-artifact-that-physics-can-t-reproduce-and-history-can-t-explain", "/topics/the-shroud-of-turin-the-artifact-that-physics-cant-reproduce-and-history-cant-explain"],
  ["/topics/paperclip-s-shadow-nazi-science-american-rockets-and-the-anti-gravity-myth-machine", "/topics/paperclips-shadow-nazi-science-american-rockets-and-the-anti-gravity-myth-machine"],
  ["/topics/the-philadelphia-experiment-how-a-sailor-s-marginalia-became-america-s-most-durable-naval-myth", "/topics/the-philadelphia-experiment-how-a-sailors-marginalia-became-americas-most-durable-naval-myth"],
  ["/topics/the-smithsonian-s-buried-past-suppression-science-and-the-politics-of-american-archaeology", "/topics/the-smithsonians-buried-past-suppression-science-and-the-politics-of-american-archaeology"],
  ["/topics/nature-s-exit-protocol-darwin-s-wasp-predation-neurochemistry-the-mercy-problem", "/topics/natures-exit-protocol-darwins-wasp-predation-neurochemistry-the-mercy-problem"],
];

// Duplicate people/institution records merged into a single canonical row —
// permanent redirects from the deleted duplicate's slug to the survivor's.
const MERGED_DUPLICATE_REDIRECTS: Array<[string, string]> = [
  ["/institutions/pyramid-of-kukulcan-el-castillo-at-chichen-itza", "/institutions/pyramid-of-kukulcan-el-castillo-chichen-itza"],
  ["/people/carlos-miguel-allende", "/people/carl-m-allen"],
  ["/institutions/temple-of-the-feathered-serpent-at-teotihuacan", "/institutions/temple-feathered-serpent-teotihuacan"],
  ["/institutions/fda-food-and-drug-administration", "/institutions/fda-food-drug-administration"],
  ["/people/paul-apostle", "/people/paul"],
  ["/people/paul-the-apostle", "/people/paul"],
  ["/institutions/smithsonian-institutions-bureau-of-ethnology", "/institutions/bureau-of-american-ethnology"],
  ["/institutions/smithsonian-institutions-bureau-of-american-ethnology", "/institutions/bureau-of-american-ethnology"],
  ["/institutions/smithsonian-bureau-of-ethnology", "/institutions/bureau-of-american-ethnology"],
];

const nextConfig: NextConfig = {
  turbopack: {
    root: path.resolve(__dirname),
    resolveAlias: {
      tailwindcss: path.resolve(__dirname, "node_modules/tailwindcss"),
    },
  },
  async rewrites() {
    return [
      { source: '/admin/research/leads', destination: '/admin?view=thread' },
      { source: '/admin/research/projects', destination: '/admin/studio' },
      { source: '/admin/editorial/articles', destination: '/admin/dossiers' },
      { source: '/admin/editorial/checks', destination: '/admin?view=editorial' },
      { source: '/admin/editorial/citations', destination: '/admin/work' },
      { source: '/admin/editorial/entities', destination: '/admin/work' },
      { source: '/admin/library/people', destination: '/admin/knowledge' },
      { source: '/admin/library/media', destination: '/admin?view=media' },
      { source: '/admin/distribution/content', destination: '/admin/distribution?view=social' },
      { source: '/admin/distribution/generate', destination: '/admin/distribution?view=generate' },
      { source: '/admin/distribution/calendar', destination: '/admin/distribution?view=calendar' },
      { source: '/admin/distribution/engagement', destination: '/admin/distribution?view=replies' },
      { source: '/admin/distribution/performance', destination: '/admin/distribution?view=performance' },
      { source: '/admin/growth/promotions', destination: '/admin?view=promo' },
      { source: '/admin/system/health', destination: '/admin/services' },
      { source: '/admin/system/jobs', destination: '/admin/work?queue=jobs' },
      { source: '/admin/system/agents', destination: '/admin?view=agents' },
      { source: '/admin/system/analytics', destination: '/admin?view=analytics' },
      { source: '/admin/system/submissions', destination: '/admin?view=inbox' },
      { source: '/admin/editorial/articles/:topic', destination: '/admin/dossiers/:topic' },
    ];
  },
  async redirects() {
    return [...SLUG_FIXES, ...APOSTROPHE_SLUG_FIXES, ...MERGED_DUPLICATE_REDIRECTS].map(([source, destination]) => ({
      source,
      destination,
      statusCode: 301,
    }));
  },
};

export default nextConfig;
