# LocalSignal

LocalSignal is a portfolio demo for a local newsletter content sourcing engine. It was built in response to a client brief for a weekly Beehiiv newsletter serving a 130,000+ member community.

The system collects local RSS items, filters them by relevance, deduplicates repeated stories, tags each item by category, generates editorial summaries and hooks, and stages everything in Airtable for human review.

The goal is simple: reduce the weekly manual research burden while keeping an editor or assistant in control of the final newsletter.

## Client Brief

The original request was for a content sourcing engine that could:

- Pull from 5-10 RSS feeds, public events calendars, and recurring community sources
- Send all items into Airtable
- Deduplicate stories before review
- Tag items as news, sports, events, business, or government
- Create a "for review" workflow for an assistant
- Optionally generate a short summary and suggested hook with an AI API
- Be documented clearly enough for a non-technical team to manage
- Be reusable for additional counties later

## What it demonstrates

- RSS ingestion from multiple local and regional sources
- Locality scoring, deduplication, category balancing, and tone constraints
- OpenAI-powered summaries and editorial hooks
- Airtable insertion with duplicate checks
- A polished React dashboard for triggering and visualizing the pipeline
- Portfolio-friendly demo mode when private backend credentials are not configured
- Plain-English documentation for handoff and future replication

## Tech stack

- React 18
- TypeScript
- Vite
- Tailwind CSS
- Supabase Edge Functions
- OpenAI API
- Airtable API

## Product Decisions

This demo uses a small custom pipeline instead of a no-code automation chain because the requested workflow depends on editorial rules: locality scoring, duplicate detection, category balance, and tone balance. Those decisions are easier to test, explain, and replicate when they live in one documented function.

Airtable remains the operational source of truth because it gives a non-technical assistant a familiar review queue. The AI step is deliberately limited to summary and hook generation; story selection still belongs to the human editorial workflow.

The same pattern can be replicated for another county by changing the source list, locality rules, category targets, and Airtable base.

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
  A[Local sources] --> B[Supabase Edge Function]
  B --> C[Relevance filter]
  C --> D[Deduplication and scoring]
  D --> E[Balanced selection]
  E --> F[OpenAI summaries and hooks]
  F --> G[Airtable review table]
  G --> H[React dashboard]
```

## Handoff Docs

- [System overview](./docs/SYSTEM_OVERVIEW.md)

## Portfolio Notes

This repo intentionally keeps the implementation compact. The emphasis is on showing product judgment, a clear workflow, and a polished end-to-end demo rather than over-engineering a small automation.
