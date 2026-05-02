# LocalSignal System Overview

This document explains the system in plain English so a non-technical operator can understand what is happening and what would need to change for another county.

## What the System Does

LocalSignal gathers community content from trusted local sources and prepares it for newsletter review.

Each run follows the same path:

1. Fetch items from configured RSS feeds.
2. Keep only locally relevant items.
3. Remove duplicate stories by URL and normalized title.
4. Score stories by locality and source priority.
5. Select a balanced set across news, government, events, business, and sports.
6. Generate a short summary and suggested hook.
7. Send the final items to Airtable with a `For Review` status.

The assistant or editor still decides what goes into the newsletter. The automation is there to reduce sourcing time, not replace editorial judgment.

## Main Components

### React Dashboard

The dashboard gives the client a simple way to trigger and visualize the pipeline. It shows the stages of the run and embeds the Airtable review table.

If Supabase credentials are not configured, the app runs in demo mode so a portfolio reviewer can still click through the workflow.

### Supabase Edge Function

The Edge Function is the backend worker. It fetches feeds, applies editorial rules, calls the AI API, checks Airtable for duplicates, and inserts new records.

### Airtable

Airtable is the handoff point for the editorial team. The expected workflow is:

- New automation output lands with `Status = For Review`.
- An assistant reviews the table view.
- Approved items are selected for a Beehiiv issue.
- Rejected or duplicate items stay out of the final newsletter.

## Current Source Strategy

The demo currently focuses on Lebanon, Pennsylvania and includes a mix of hyperlocal, regional, government, and broader news feeds.

Sources are assigned priority tiers:

- Tier 0: hyperlocal sources
- Tier 1: local or regional sources
- Tier 2: broader sources used only when relevant

This prevents broad regional content from drowning out truly local stories.

## AI Usage

The AI step generates:

- A short factual summary
- A suggested newsletter hook

The prompt is intentionally conservative. It asks the model to avoid inventing details beyond the article title and source.

The original client mentioned Claude as a preference. This demo uses OpenAI, but the AI provider is isolated inside one function, so swapping to Claude would be straightforward.

## Replicating for Another County

To reuse the template for another county, update:

- RSS and calendar source list
- Locality keywords and nearby county rules
- Source priority tiers
- Airtable base and table
- Category targets if the newsletter has a different editorial mix
- AI prompt tone if the publication voice changes

The core workflow can remain the same.

## Tradeoffs

### Custom Function vs. Zapier or Make

Zapier or Make would be faster for a very simple RSS-to-Airtable workflow. A custom function is better here because the client asked for deduplication, category tagging, AI summaries, and future reuse across counties.

### Automation vs. Editorial Control

The system does not auto-publish to Beehiiv. That is intentional. For a local newsletter, human review protects quality, avoids awkward AI summaries, and lets the team choose the right mix for each issue.

### RSS First vs. Full Web Scraping

RSS is reliable, lightweight, and easier to maintain. Some event calendars may require custom connectors later, but the first version should use the most stable sources before adding brittle scraping.
