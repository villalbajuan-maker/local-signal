# LocalSignal

LocalSignal is a portfolio demo for an AI-assisted local content pipeline. It collects RSS items from Lebanon, Pennsylvania news sources, filters them by local relevance, balances the final selection by category and tone, generates editorial summaries, and stages the output in Airtable for human review.

The project was built as a compact client demo: small enough to understand quickly, but complete enough to show the full workflow from source ingestion to editorial output.

## What it demonstrates

- RSS ingestion from multiple local and regional sources
- Locality scoring, deduplication, category balancing, and tone constraints
- OpenAI-powered summaries and editorial hooks
- Airtable insertion with duplicate checks
- A polished React dashboard for triggering and visualizing the pipeline
- Portfolio-friendly demo mode when private backend credentials are not configured

## Tech stack

- React 18
- TypeScript
- Vite
- Tailwind CSS
- Supabase Edge Functions
- OpenAI API
- Airtable API

## Getting started

```bash
npm install
npm run dev
```

The app will run in demo mode without environment variables, so reviewers can still click through the pipeline experience locally.

To connect the live pipeline, copy `.env.example` to `.env.local` and set:

```bash
VITE_SUPABASE_URL=
VITE_SUPABASE_ANON_KEY=
```

The Supabase Edge Function also expects these secrets:

```bash
OPENAI_API_KEY=
AIRTABLE_API_KEY=
AIRTABLE_BASE_ID=
AIRTABLE_TABLE_NAME=
```

## Available scripts

```bash
npm run dev        # Start the local Vite server
npm run build      # Type-check and build for production
npm run preview    # Preview the production build
npm run lint       # Run ESLint
npm run typecheck  # Run TypeScript checks
```

## Architecture

```mermaid
flowchart LR
  A[RSS sources] --> B[Supabase Edge Function]
  B --> C[Relevance filter]
  C --> D[Deduplication and scoring]
  D --> E[Balanced selection]
  E --> F[OpenAI summaries and hooks]
  F --> G[Airtable review table]
  G --> H[React dashboard]
```

## Notes

This repo intentionally keeps the implementation compact. The emphasis is on showing product judgment, a clear workflow, and a polished end-to-end demo rather than over-engineering a small automation.
