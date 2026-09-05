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

const nextConfig: NextConfig = {
  turbopack: {
    root: path.resolve(__dirname),
    resolveAlias: {
      tailwindcss: path.resolve(__dirname, "node_modules/tailwindcss"),
    },
  },
  async redirects() {
    return SLUG_FIXES.map(([source, destination]) => ({
      source,
      destination,
      statusCode: 301,
    }));
  },
};

export default nextConfig;
