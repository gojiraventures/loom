# UnraveledTruth

## Core checks for Codex and Claude

Run `npm run check:core` from `unraveled/` before handing off changes. It regenerates Next.js route types, type-checks the app, runs Vitest, checks changed JS/TS files under src and scripts for new ESLint errors against HEAD, then checks tracked code diffs for whitespace errors. A failure stops the command. New files get no lint baseline. Run before committing since the comparison uses the local working tree. Use `npm run lint` for the full backlog.

For independent review, give the reviewer the exact paths and expected behavior. Ask for a read-only check of API contracts, failure states and regression risks. Reproduce findings before editing and rerun the check after fixes. Use a signed-in staging browser separately to verify routes, refresh, Back and mobile layouts. The local checks do not validate production data, invoke a second agent or deploy anything.

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3001](http://localhost:3001) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
