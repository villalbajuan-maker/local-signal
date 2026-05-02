import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

// Source priority tiers — used in scoring
// 0 = hyperlocal, 1 = local/regional, 2 = broader regional/national
const SOURCE_PRIORITY: Record<string, number> = {
  "lebtown.com": 0,
  "ldnews.com": 0,
  "pennlive.com": 1,
  "abc27.com": 1,
  "fox43.com": 1,
  "pa.gov": 1,
  "npr.org": 2,
};
const SOURCE_SCORE_BONUS: Record<number, number> = { 0: 4, 1: 2, 2: 0 };

const RSS_SOURCES = [
  "https://lebtown.com/feed/",
  "https://www.ldnews.com/rss/",
  "https://www.pennlive.com/rss/",
  "https://www.abc27.com/feed/",
  "https://www.fox43.com/feeds/syndication/rss/news",
  "https://www.pa.gov/rss.xml",
  "https://feeds.npr.org/1001/rss.xml",
];

// Locality tiers for filtering and spillover cap
// Tier 0 = strong local (lebanon mention)
// Tier 1 = regional PA
// Tier 2 = spillover (nearby counties not Lebanon)
const NEARBY_COUNTIES = /\byork\b|\blancaster\b|\bdauphin\b|\bcumberland\b|\bberks\b|\bschuylkill\b/i;
const STRONG_LOCAL = /\blebanon\b/i;
const REGIONAL_PA = /pennsylvania|\bpa\b|harrisburg|county|borough|township/i;
const GEO_FILTER = /lebanon|pennsylvania|\bpa\b|harrisburg|county|borough|township|community|school/i;

// Max fraction of final output that can be spillover (nearby-county) items
const SPILLOVER_CAP = 0.22; // ~22% of TARGET_TOTAL

// Scoring rules applied to title (cumulative)
const SCORE_RULES: Array<{ pattern: RegExp; score: number }> = [
  { pattern: STRONG_LOCAL, score: 6 },
  { pattern: /pennsylvania|\bpa\b/i, score: 3 },
  { pattern: /harrisburg/i, score: 3 },
  { pattern: /community|local|neighborhood|resident/i, score: 2 },
  { pattern: /county|borough|township/i, score: 2 },
  { pattern: /school|district/i, score: 1 },
  { pattern: /event|festival|fair|parade/i, score: 1 },
];

const MAX_PER_FEED = 30;

// Target article counts per category; sum = TARGET_TOTAL
const CATEGORY_TARGETS: Record<string, number> = {
  News: 10,
  Government: 8,
  Events: 8,
  Business: 6,
  Sports: 6,
};
const TARGET_TOTAL = Object.values(CATEGORY_TARGETS).reduce((a, b) => a + b, 0); // 38

// Tone targets: hard/soft/neutral balance
// hard ≤ 35%, soft ≥ 25% of final output
const TONE_HARD_MAX_RATIO = 0.35;
const TONE_SOFT_MIN_RATIO = 0.25;

interface RawItem {
  title: string;
  link: string;
  pubDate: string;
  feedSource: string;
  feedHostname: string;
  localityTier: 0 | 1 | 2; // 0=strong local, 1=regional, 2=spillover
  tone: "hard" | "soft" | "neutral";
  score: number;
}

interface Article {
  title: string;
  link: string;
  pubDate: string;
  category: string;
  summary: string;
  hook: string;
}

function decodeEntities(str: string): string {
  return str
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .trim();
}

function cleanHostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "RSS Feed";
  }
}

function categorize(title: string): string {
  const lower = title.toLowerCase();
  if (/game|team|score|match|player|coach|league|tournament/.test(lower)) return "Sports";
  if (/city|council|mayor|election|policy|senate|congress|trump|biden|white house|government/.test(lower)) return "Government";
  if (/event|festival|community|concert|fair|parade|gathering/.test(lower)) return "Events";
  if (/business|economy|market|stock|trade|company|startup|finance/.test(lower)) return "Business";
  return "News";
}

function classifyTone(title: string): "hard" | "soft" | "neutral" {
  const lower = title.toLowerCase();
  if (/crash|accident|fire|shooting|crime|arrest|death|kill|murder|assault|flood|emergency|danger|threat|violence|fatal|injury|injur/.test(lower)) return "hard";
  if (/festival|concert|fair|parade|celebration|award|honor|volunteer|community|culture|art|music|garden|charity|fundraiser|school|student|youth/.test(lower)) return "soft";
  return "neutral";
}

function localityTier(title: string): 0 | 1 | 2 {
  if (STRONG_LOCAL.test(title)) return 0;
  if (NEARBY_COUNTIES.test(title) && !REGIONAL_PA.test(title)) return 2;
  return 1;
}

function scoreItem(title: string, feedHostname: string): number {
  const titleScore = SCORE_RULES.reduce((total, rule) => total + (rule.pattern.test(title) ? rule.score : 0), 0);
  const tier = SOURCE_PRIORITY[feedHostname] ?? 2;
  const sourceBonus = SOURCE_SCORE_BONUS[tier] ?? 0;
  return titleScore + sourceBonus;
}

function titleKey(title: string): string {
  return title.toLowerCase().replace(/[^a-z0-9 ]/g, "").trim().slice(0, 60);
}

async function fetchFeed(url: string): Promise<RawItem[]> {
  try {
    const response = await fetch(url, {
      headers: { "User-Agent": "LebanonPANewsBot/1.0" },
    });
    if (!response.ok) {
      console.log(`[feed] FAILED ${url} — status ${response.status}`);
      return [];
    }
    const xml = await response.text();
    const items = parseRSS(xml, url);
    console.log(`[feed] ${cleanHostname(url)} → ${items.length} items`);
    return items;
  } catch (err) {
    console.log(`[feed] ERROR ${url} — ${err}`);
    return [];
  }
}

function parseRSS(xml: string, feedUrl: string): RawItem[] {
  const items: RawItem[] = [];
  const feedHostname = cleanHostname(feedUrl);
  const itemRegex = /<item>([\s\S]*?)<\/item>/g;
  let match;

  while ((match = itemRegex.exec(xml)) !== null && items.length < MAX_PER_FEED) {
    const block = match[1];

    const titleMatch = block.match(/<title[^>]*>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/);
    const guidMatch = block.match(/<guid[^>]*>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/guid>/);
    const linkTagMatch = block.match(/<link[^>]*>\s*(https?:\/\/[^\s<]+)\s*<\/link>/);
    const linkAttrMatch = block.match(/<link[^>]+href="(https?:\/\/[^"]+)"/);
    const dateMatch =
      block.match(/<pubDate[^>]*>([\s\S]*?)<\/pubDate>/) ||
      block.match(/<published[^>]*>([\s\S]*?)<\/published>/);

    const title = decodeEntities(titleMatch?.[1] ?? "");
    const rawLink = [guidMatch?.[1], linkTagMatch?.[1], linkAttrMatch?.[1]]
      .map((v) => v?.trim() ?? "")
      .find((v) => v.startsWith("http")) ?? "";
    const pubDate = dateMatch?.[1]?.trim() ?? new Date().toISOString();

    if (title && rawLink) {
      const tier = localityTier(title);
      const tone = classifyTone(title);
      const score = scoreItem(title, feedHostname);
      items.push({ title, link: rawLink, pubDate, feedSource: feedHostname, feedHostname, localityTier: tier, tone, score });
    }
  }

  return items;
}

async function generateAI(title: string, source: string, openaiKey: string): Promise<{ summary: string; hook: string }> {
  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${openaiKey}`,
    },
    body: JSON.stringify({
      model: "gpt-4o-mini",
      messages: [
        {
          role: "system",
          content:
            "You are a careful, factual editor for a local newsletter serving Lebanon, Pennsylvania. " +
            "Given an article title and its source, write:\n" +
            "1) SUMMARY: 2–3 sentences. State what the story is about, based strictly on the title. " +
            "Do not infer outcomes, speculate about benefits, or add context not clearly supported by the title. " +
            "If information is limited, stay neutral and brief.\n" +
            "2) HOOK: 1–2 sentences. Be direct and factual. " +
            "Do NOT use phrases like 'Imagine if...', 'As a Lebanon resident...', or 'You should care because...'. " +
            "Do NOT editorialize or tell readers why they should care. " +
            "Simply lead with the most newsworthy fact in plain, engaging language.\n" +
            'Respond ONLY with valid JSON: { "summary": "...", "hook": "..." }',
        },
        { role: "user", content: `Article title: "${title}"\nSource: ${source}` },
      ],
      max_tokens: 350,
      temperature: 0.4,
    }),
  });

  if (!response.ok) {
    const err = await response.text();
    throw new Error(`OpenAI error: ${response.status} ${err}`);
  }

  const data = await response.json();
  const content = data.choices?.[0]?.message?.content ?? "{}";

  try {
    const parsed = JSON.parse(content);
    return {
      summary: parsed.summary ?? "No summary available.",
      hook: parsed.hook ?? "",
    };
  } catch {
    return { summary: content.slice(0, 250), hook: "" };
  }
}

async function urlExistsInAirtable(
  url: string,
  airtableKey: string,
  baseId: string,
  tableName: string
): Promise<boolean> {
  const filterFormula = encodeURIComponent(`{URL} = "${url}"`);
  const endpoint = `https://api.airtable.com/v0/${baseId}/${encodeURIComponent(tableName)}?filterByFormula=${filterFormula}&fields[]=URL&maxRecords=1`;

  const response = await fetch(endpoint, {
    headers: { Authorization: `Bearer ${airtableKey}` },
  });

  if (!response.ok) return false;
  const data = await response.json();
  return (data.records?.length ?? 0) > 0;
}

async function sendToAirtable(
  article: Article,
  source: string,
  airtableKey: string,
  baseId: string,
  tableName: string
): Promise<void> {
  const url = `https://api.airtable.com/v0/${baseId}/${encodeURIComponent(tableName)}`;

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${airtableKey}`,
    },
    body: JSON.stringify({
      fields: {
        Title: article.title,
        Source: source,
        URL: article.link,
        Selection: article.category,
        Summary: article.summary,
        Hook: article.hook,
        Status: "For Review",
      },
    }),
  });

  if (!response.ok) {
    const err = await response.text();
    throw new Error(`Airtable error: ${response.status} ${err}`);
  }
}

// Select a balanced set of candidates respecting:
// - category quotas
// - spillover cap (max ~22% of TARGET_TOTAL from nearby counties)
// - tone balance (hard ≤ 35%, soft ≥ 25%)
function selectCandidates(dedupedItems: RawItem[]): RawItem[] {
  const maxSpillover = Math.floor(TARGET_TOTAL * SPILLOVER_CAP); // ~8
  const maxHard = Math.floor(TARGET_TOTAL * TONE_HARD_MAX_RATIO);    // ~13
  const minSoft = Math.ceil(TARGET_TOTAL * TONE_SOFT_MIN_RATIO);     // ~10

  const groups: Record<string, RawItem[]> = {
    News: [], Government: [], Events: [], Business: [], Sports: [],
  };
  for (const item of dedupedItems) {
    const cat = categorize(item.title);
    if (groups[cat]) groups[cat].push(item);
  }

  for (const [cat, items] of Object.entries(groups)) {
    console.log(`[pipeline] Category "${cat}" before selection: ${items.length} items`);
  }

  const selected: RawItem[] = [];
  const remainders: RawItem[] = [];
  let spilloverCount = 0;
  let hardCount = 0;
  let softCount = 0;

  const tryAdd = (item: RawItem): boolean => {
    if (item.localityTier === 2 && spilloverCount >= maxSpillover) return false;
    if (item.tone === "hard" && hardCount >= maxHard) return false;
    selected.push(item);
    if (item.localityTier === 2) spilloverCount++;
    if (item.tone === "hard") hardCount++;
    if (item.tone === "soft") softCount++;
    return true;
  };

  // Pass 1: fill category quotas, respecting constraints
  for (const [cat, items] of Object.entries(groups)) {
    const quota = CATEGORY_TARGETS[cat] ?? 0;
    let catAdded = 0;
    for (const item of items) {
      if (catAdded >= quota) { remainders.push(item); continue; }
      if (tryAdd(item)) catAdded++;
      else remainders.push(item);
    }
    console.log(`[pipeline] Category "${cat}" selected: ${catAdded} / target ${quota}`);
  }

  // Pass 2: boost soft items to meet minimum if needed
  if (softCount < minSoft) {
    const softPool = remainders
      .filter((i) => i.tone === "soft")
      .sort((a, b) => b.score - a.score);
    for (const item of softPool) {
      if (softCount >= minSoft) break;
      if (selected.length >= TARGET_TOTAL) break;
      if (item.localityTier === 2 && spilloverCount >= maxSpillover) continue;
      selected.push(item);
      softCount++;
      if (item.localityTier === 2) spilloverCount++;
    }
    console.log(`[pipeline] Soft content boost applied: softCount now ${softCount}`);
  }

  // Pass 3: fill remaining slots from leftovers sorted by score
  const needed = TARGET_TOTAL - selected.length;
  if (needed > 0) {
    const selectedSet = new Set(selected.map((i) => i.link));
    const fallback = remainders
      .filter((i) => !selectedSet.has(i.link))
      .sort((a, b) => b.score - a.score)
      .slice(0, needed);
    for (const item of fallback) tryAdd(item);
    console.log(`[pipeline] Fallback filled ${fallback.length} additional items`);
  }

  console.log(`[pipeline] Tone distribution — hard: ${hardCount}, soft: ${softCount}, neutral: ${selected.length - hardCount - softCount}`);
  console.log(`[pipeline] Spillover (nearby counties): ${spilloverCount} / ${maxSpillover} max`);
  return selected;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const openaiKey = Deno.env.get("OPENAI_API_KEY") ?? "";
    const airtableKey = Deno.env.get("AIRTABLE_API_KEY") ?? "";
    const baseId = Deno.env.get("AIRTABLE_BASE_ID") ?? "";
    const tableName = Deno.env.get("AIRTABLE_TABLE_NAME") ?? "";

    if (!openaiKey) throw new Error("OPENAI_API_KEY is not configured");
    if (!airtableKey) throw new Error("AIRTABLE_API_KEY is not configured");
    if (!baseId) throw new Error("AIRTABLE_BASE_ID is not configured");
    if (!tableName) throw new Error("AIRTABLE_TABLE_NAME is not configured");

    // Step 1: Fetch all feeds in parallel
    console.log(`[pipeline] Fetching ${RSS_SOURCES.length} RSS feeds (max ${MAX_PER_FEED} items each)...`);
    const feedResults = await Promise.all(RSS_SOURCES.map(fetchFeed));
    const allItems = feedResults.flat();
    console.log(`[pipeline] Total merged items: ${allItems.length}`);

    if (allItems.length === 0) throw new Error("No articles found across all feeds");

    // Step 2: Geographic relevance filter
    const relevant = allItems.filter((item) => GEO_FILTER.test(item.title));
    console.log(`[pipeline] After geo relevance filtering: ${relevant.length} items`);

    // Step 3: Sort by score DESC (score already computed at parse time)
    const scored = [...relevant].sort((a, b) => b.score - a.score);

    // Step 4: Deduplicate by URL and normalized title
    const seenUrls = new Set<string>();
    const seenTitles = new Set<string>();
    const dedupedItems: RawItem[] = [];

    for (const item of scored) {
      const tk = titleKey(item.title);
      if (seenUrls.has(item.link) || seenTitles.has(tk)) continue;
      seenUrls.add(item.link);
      seenTitles.add(tk);
      dedupedItems.push(item);
    }
    console.log(`[pipeline] After deduplication: ${dedupedItems.length} items`);

    // Step 5: Balanced category + tone + locality selection
    const candidates = selectCandidates(dedupedItems);
    console.log(`[pipeline] Final candidates for AI processing: ${candidates.length}`);

    // Step 6: Generate AI content and insert into Airtable
    const processed: Article[] = [];
    let skippedCount = 0;

    for (const item of candidates) {
      const alreadyExists = await urlExistsInAirtable(item.link, airtableKey, baseId, tableName);
      if (alreadyExists) {
        console.log(`[pipeline] Skipped (already in Airtable): ${item.title}`);
        skippedCount++;
        continue;
      }

      const category = categorize(item.title);
      const { summary, hook } = await generateAI(item.title, item.feedSource, openaiKey);

      if (!item.title.trim() || !item.link.trim() || !summary.trim()) {
        console.log(`[pipeline] Skipped (incomplete data): ${item.title}`);
        skippedCount++;
        continue;
      }

      const article: Article = {
        title: item.title.trim(),
        link: item.link.trim(),
        pubDate: item.pubDate,
        category,
        summary: summary.trim(),
        hook: hook.trim(),
      };

      await sendToAirtable(article, item.feedSource, airtableKey, baseId, tableName);
      processed.push(article);
      console.log(`[pipeline] Inserted: ${article.title}`);
    }

    console.log(`[pipeline] Done — inserted: ${processed.length}, skipped: ${skippedCount}`);

    return new Response(
      JSON.stringify({ success: true, items: processed, skipped: skippedCount }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.log(`[pipeline] FATAL: ${message}`);
    return new Response(
      JSON.stringify({ success: false, error: message }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
